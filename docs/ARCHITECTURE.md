# PadhAI — System Architecture

## 1. Architectural Style

PadhAI is implemented as a **modular monolith** with a React 18 SPA frontend, a FastAPI backend API, an in-process background ingestion pipeline (`ingest_worker.py` triggered via FastAPI `BackgroundTasks` or standalone CLI), and PostgreSQL 16 + `pgvector`.

Core design principles:
1. **Code decides, the LLM writes.** Mastery scoring, weak-topic ranking, SM-2 spaced repetition, deterministic roadmap scheduling, sufficiency gating, and break/attention policies are deterministic Python or TypeScript code.
2. **Bounded agentic tutor.** Only the RAG tutor performs multi-step retrieval (at most one query-rewrite second round); quiz, flashcard, roadmap, lesson, and recap generators use single structured calls with Pydantic validation and DB persistence.
3. **UI intent beats routing.** Explicit intents bypass LLM routing; deterministic regex rules run before `MODEL_FAST` routing.
4. **Documents are untrusted data.** Document chunks are scanned for prompt-injection phrases during ingestion and wrapped in `<study_material>` / `<document_chunk untrusted="...">` delimiters in prompts.
5. **Strict user isolation.** `user_id` is derived exclusively from the verified Firebase ID token in `get_current_user` (`backend/app/core/auth.py`) and enforced in SQL queries.
6. **Client-side privacy for webcam monitoring.** Camera frames are processed locally inside a Web Worker (`face-signals.worker.ts`) using vendored MediaPipe WASM and closed immediately; only numeric session aggregates (`focus_avg`, `drowsy_minutes`, `pomodoros`, break outcomes) are sent to the backend.

---

## 2. High-Level Architecture

```text
Browser (React 18 + Vite 5 + Tailwind CSS + Firebase JS SDK)
├── Pages: LoginPage · DashboardPage · CoursePage · PrivacyPage
├── Course Views: DocumentUpload · RoadmapView · LessonView · ChatView · QuizView · FlashcardsView · ProgressView
└── Study Buddy & Monitoring Bot (Client-Side)
    ├── UI: Buddy · PlaceholderMascot · MascotPlaceholder · CompanionChat · CameraMonitor · ScreenNotificationBanner
    ├── Worker: face-signals.worker.ts (MediaPipe FaceLandmarker WASM -> EAR, blendshapes, Euler pose)
    └── Rule Stack: SignalManager -> SessionCalibrator -> QualityGate -> Drowsiness/Attention -> FocusEvaluator -> BuddyEngine + RestTimerService
        │
        │ REST / SSE (Authorization: Bearer <Firebase ID token>, Vite dev proxy /api -> 127.0.0.1:8000)
        ▼
FastAPI Backend (backend/app/main.py)
├── Auth & Core: get_current_user (Firebase Admin SDK) · quota/rate-limits · Structured Logging · Sentry hook
├── 12 API Routers + /health: me · courses · documents · chat · quizzes · progress · roadmap (+alias) · lessons · flashcards · sessions · buddy
├── Agent Harness (backend/app/ai/harness/): LLMGateway · StructuredCall · RequestBudget/DailyUserBudget · InMemoryCache · Tracer · GuardrailHooks · FakeLLM
├── LangGraph Orchestrator (backend/app/ai/tutor/graph.py):
│     START -> guard_in -> router -> {tutor | insights | quiz_gen | flashcards | roadmap | confirm_chip} -> guard_out -> END
├── Domain Generators: quiz_gen · flashcard_gen · roadmap_gen · lesson_gen · topic_grouping · insights_gen · recap_gen
├── Research Adapters: web_search (DuckDuckGo / Tavily / Mock) · youtube (YouTube Data API v3 / Direct fallback)
├── Learning Engine (backend/app/learning/): mastery · weak_topics · srs (SM-2) · planner
├── Persona & Tone: loader · prompt_builder · buddy/tone.py · persona/{tanglish,english}
└── Ingestion & Retrieval: pypdf / Indra OCR · chunker · injection_scan · BGE-M3 embedder · hybrid RRF search · sufficiency gate
        │
        ▼
PostgreSQL 16 + pgvector (halfvec(1024) + tsvector GIN + HNSW) · Local/S3 File Storage
```

---

## 3. Backend Module Map (`backend/app/`)

| Package | Key Files | Responsibility |
|---|---|---|
| `core/` | `config.py`, `auth.py`, `logging.py`, `observability.py`, `quota.py`, `storage.py` | Root `.env` settings (`pydantic-settings`), Firebase token verification, secret-redacting JSON logs, Sentry PII scrubbing, per-user RPM rate limits & daily call quota check, `LocalStorageBackend` (`S3StorageBackend` stubbed) |
| `db/` | `session.py`, `models.py` | SQLAlchemy 2 engine/session and 20 ORM models (plus SQLite variant types for offline tests) |
| `api/` | `me.py`, `courses.py`, `documents.py`, `chat.py`, `quizzes.py`, `progress.py`, `roadmap.py`, `lessons.py`, `flashcards.py`, `sessions.py`, `buddy.py`, `schemas.py` | FastAPI routers and Pydantic v2 request/response contracts |
| `ingestion/` | `loader.py`, `chunker.py`, `injection_scan.py` | Native PDF text extraction (`pypdf`), optional `indra-ocr` page conversion, heading-aware chunking (400–800 tokens), prompt-injection flagging |
| `worker/` | `ingest_worker.py` | Async/sync pipeline (`queued -> processing -> ready/failed`): load -> chunk -> embed -> injection scan -> `group_chunks_into_topics` |
| `retrieval/` | `search.py`, `sufficiency.py` | Hybrid search (pgvector cosine + Postgres `tsvector` with SQLite fallback), Reciprocal Rank Fusion (`k=60`), broad-query sampling, deterministic sufficiency gate |
| `ai/harness/` | `gateway.py`, `structured.py`, `budget.py`, `cache.py`, `tracer.py`, `guardrails.py`, `models.py`, `exceptions.py`, `fake.py` | OpenAI-compatible multi-provider failover (`LLMGateway`), circuit breaker, retry/backoff, Pydantic `StructuredCall`, in-memory cache, text-free `Tracer` |
| `ai/guardrails/` | `input_guard.py`, `output_guard.py`, `integrity_guard.py`, `wellbeing_copy.md` | Length limits, distress/self-harm routing, injection detection, `[doc p.N]` citation verification, URL/HTML/image stripping, academic integrity directive |
| `ai/router/` | `router.py`, `rules.py`, `schemas.py` | UI intent -> deterministic regex rules -> cache -> `MODEL_FAST` structured classifier + write-agent confirmation chips |
| `ai/tutor/` | `graph.py` | Compiled LangGraph `StateGraph` (`tutor_app`) wiring `guard_in`, `router`, specialist nodes, and `guard_out` |
| `ai/` (generators) | `embedding/embedder.py`, `topics/topic_grouping.py`, `quiz/quiz_gen.py`, `flashcards/flashcard_gen.py`, `roadmap/roadmap_gen.py`, `lesson/lesson_gen.py`, `insights/insights_gen.py`, `recap/recap_gen.py`, `research/{web_search,youtube}.py` | BGE-M3 embeddings (`HuggingFaceBGEEmbedder`, `BGEEmbedder`, `FakeEmbedder`) and domain generators |
| `learning/` | `mastery.py`, `weak_topics.py`, `srs.py`, `planner.py` | Exponential-decay mastery scoring, weak-topic urgency ranking, SM-2 scheduling, deterministic roadmap planner & re-planner |
| `buddy/` & `persona/` | `buddy/tone.py`, `persona/loader.py`, `persona/prompt_builder.py`, `persona/{tanglish,english}/` | Deterministic tone selector (`playful`, `patient`, `serious`, `hype`, `checkin`, `off`), persona style blocks (`{{mascot_name}}`, `{{address_term}}`), reviewed line banks (`lines.json`) |

---

## 4. Database Schema (20 Application Tables + `alembic_version`, Alembic `001`–`008`)

Defined in [`backend/app/db/models.py`](../backend/app/db/models.py) and migrated via `backend/alembic/versions/`:

- **Identity & Courses:** `users`, `courses`
- **Documents & RAG:** `documents`, `chunks` (`embedding halfvec(1024)` HNSW, `tsv tsvector` GIN, `low_conf`, `injection_flag`), `topics`, `chunk_topics`
- **Assessment & Mastery:** `questions`, `attempts`, `mastery`, `flashcards`
- **Roadmap & Lessons:** `roadmap_items`, `lessons`, `lesson_progress`
- **Chat & Companion:** `chat_threads`, `chat_messages`, `study_sessions`, `break_events`, `buddy_state`
- **Governance & Accounting:** `llm_usage`, `guardrail_events` (no message/document text), `alembic_version`

---

## 5. Known Disconnected / Partial Subsystem Wiring

During the repository audit, the following wiring gaps were verified and left unimplemented as out-of-scope feature work (see [Audit Report](REPOSITORY_AUDIT.md)):
1. **Chat specialist nodes (`quiz_gen_node`, `flashcards_node`, `roadmap_node`)** in `graph.py` return static UI tab-redirect prompts rather than invoking `quiz_gen`, `flashcard_gen`, or `roadmap_gen` in-chat.
2. **`DailyUserBudget.record_usage`** is defined in `budget.py` and checked via `check_daily_llm_quota` in `quota.py`, but live `LLMGateway` / API paths do not yet write rows to `llm_usage`.
3. **`DashboardPage.tsx`** displays static demo arrays for the 7-day Focus/Fatigue trend, topic mastery chart, streak badge, and focus average.
4. **`S3StorageBackend`** in `storage.py` is a `NotImplementedError` stub.
5. **Image uploads** (`.png`, `.jpg`, `.jpeg`, `.tiff`) are accepted by `courses.py` and the frontend dropzone, while `loader.py` currently opens files with `pypdf.PdfReader`.
