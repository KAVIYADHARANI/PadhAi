# PadhAI: architecture

How the parts of PadhAI fit together: the components, how data moves on upload and in chat, the database, and the main design decisions.
The methods inside each part (formulas, thresholds) are explained once in [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md#4-methods-in-detail); this file links there.

---

## 1. Components

PadhAI is one backend service (a "modular monolith") plus a single-page web app and a Postgres database.

```mermaid
flowchart TB
    subgraph Browser["Browser (React 18 + Vite + TypeScript)"]
        UI["Pages: Login, Dashboard, Course, Privacy<br/>Course tabs: Materials, Chat, Quiz, Flashcards, Roadmap, Progress"]
        Buddy["Study buddy: mascot, Pomodoro, rule engine"]
        Worker["Web Worker: MediaPipe face landmarks<br/>(frames never leave the browser)"]
        Worker -->|numbers only| Buddy
    end

    Firebase["Firebase Authentication"]
    UI -->|sign in| Firebase
    UI -->|"REST + SSE, Bearer ID token<br/>(Vite proxies /api to :8000 in development)"| API

    subgraph Backend["FastAPI backend (backend/app)"]
        API["13 routers + /health<br/>auth, rate limits, request timing log"]
        Graph["LangGraph chat graph<br/>guard_in → router → helper → guard_out"]
        Gen["Generators: quiz, flashcards, roadmap,<br/>lesson, topics, insights, recap"]
        Learn["Learning engine (no AI):<br/>mastery, weak topics, SM-2, planner"]
        Ingest["Ingestion (background task):<br/>pypdf / OCR → chunker → injection scan → embed → topics"]
        Retr["Retrieval: hybrid search + sufficiency check"]
        GW["LLMGateway: provider failover,<br/>retries, circuit breaker, usage accounting"]
        Emb["Embedder: BGE-M3<br/>(local CPU or hosted)"]
        API --> Graph & Gen & Learn & Ingest
        Graph --> Retr
        Graph --> GW
        Gen --> GW
        Ingest --> Emb
        Retr --> Emb
    end

    GW -->|HTTPS| LLMs["LLM providers:<br/>OpenRouter, Groq, Cerebras, Google AI Studio"]
    Gen -.->|lessons only| Web["DuckDuckGo / Tavily, YouTube Data API"]
    Backend --> DB[("PostgreSQL 16 + pgvector<br/>22 tables")]
    Ingest --> Disk[("Local file storage<br/>STORAGE_LOCAL_DIR")]
```

### Backend packages (`backend/app/`)

| Package | Responsibility | Key files |
|---|---|---|
| `core/` | Settings from the root `.env`, Firebase token check, rate limits and daily quota, logging, Sentry hook, file storage | `config.py`, `auth.py`, `quota.py`, `logging.py`, `observability.py`, `storage.py` |
| `api/` | HTTP routes and request/response schemas ([API.md](API.md)) | `courses.py`, `chat.py`, `quizzes.py`, `dashboard.py`, `schemas.py`, … |
| `worker/` | Document processing pipeline | `ingest_worker.py` |
| `ingestion/` | PDF reading, chunking, injection scan | `loader.py`, `chunker.py`, `injection_scan.py` |
| `retrieval/` | Hybrid search, sufficiency check | `search.py`, `sufficiency.py` |
| `ai/harness/` | `LLMGateway`, structured (JSON) calls, budgets, cache, tracer, fake LLM for tests | `gateway.py`, `structured.py`, `budget.py`, `fake.py` |
| `ai/tutor/` | The chat graph | `graph.py` |
| `ai/router/` | Chat routing rules and classifier | `router.py`, `rules.py` |
| `ai/guardrails/` | Input checks, output and citation checks, academic integrity, distress text | `input_guard.py`, `output_guard.py`, `integrity_guard.py`, `wellbeing_copy.md` |
| `ai/embedding/` | Embedders | `embedder.py` |
| `ai/` (other) | Generators | `topics/`, `quiz/`, `flashcards/`, `roadmap/`, `lesson/`, `research/`, `insights/`, `recap/` |
| `learning/` | Rules with no AI | `mastery.py`, `weak_topics.py`, `srs.py`, `planner.py` |
| `buddy/`, `persona/` | Tone rules, persona packs (Tanglish, English) | `buddy/tone.py`, `persona/loader.py`, `persona/*/lines.json` |
| `db/` | SQLAlchemy models and session | `models.py`, `session.py` |

### Frontend (`frontend/src/`)

| Folder | Responsibility |
|---|---|
| `pages/` | `LoginPage`, `DashboardPage`, `CoursePage`, `PrivacyPage` |
| `components/` | Course tab views (chat, quiz, flashcards, roadmap, lesson, progress, upload) and `buddy/` UI |
| `buddy/` | Buddy rule engine, Pomodoro, focus and drowsiness logic ([PROJECT_CONTEXT.md §4.11](PROJECT_CONTEXT.md#411-focus-and-drowsiness-detection)) |
| `workers/` | `face-signals.worker.ts` (MediaPipe) |
| `services/` | `api.ts` (all backend calls, SSE parsing), `firebase.ts`, `voice.ts` |
| `hooks/` | `useBuddyEngine.ts`, `useStudySessionSync.ts` |
| `brand.ts` | Product and mascot names (see [§5](#5-key-decisions)) |

---

## 2. Upload flow

```mermaid
sequenceDiagram
    actor S as Student
    participant FE as Browser
    participant API as FastAPI (courses.py)
    participant W as Ingest worker (background task)
    participant E as Embedder (BGE-M3)
    participant L as LLM (fast)
    participant DB as Postgres

    S->>FE: choose PDF
    FE->>API: POST /api/courses/{id}/documents (multipart)
    API->>API: check auth, upload rate limit, type, size (≤ 25 MB)
    API->>DB: documents row, status "queued"
    API-->>FE: 201 Created
    API->>W: start background task
    W->>DB: status "processing"
    W->>W: read pages (pypdf; OCR only for scanned pages)
    W->>W: chunk per page, scan for injection
    W->>E: embed chunks (batches of 8)
    E-->>W: 1024-dim vectors
    W->>DB: chunks (text, page, heading, vector, flags)
    W->>L: group chunks into topics
    L-->>W: topics (or heuristic fallback)
    W->>DB: topics, chunk_topics, status "ready" (or "failed" + error)
    loop every few seconds
        FE->>API: GET /api/documents/{id}
        API-->>FE: status
    end
```

The worker logs stage timings, for example `extract 0.14s, embed 9.82s = 3.27s/page … topics 1.52s`. Method details: [PROJECT_CONTEXT.md §4.1–4.3](PROJECT_CONTEXT.md#41-reading-and-chunking-documents).

---

## 3. Chat flow

```mermaid
flowchart TD
    A["POST /api/courses/{id}/chat"] --> B["Rate limit (chat) + daily AI quota<br/>save the student's message"]
    B --> C["guard_in: length, distress, injection,<br/>academic-integrity hint"]
    C -->|distress or blocked| Z["Fixed reply<br/>(no AI call)"]
    C --> D{"router: UI intent → rules →<br/>cache → fast LLM"}
    D -->|tutor| E["Embed question<br/>hybrid search (top 6)"]
    D -->|insights| I["SQL numbers + fast LLM tip"]
    D -->|"quiz / flashcards / roadmap<br/>(not yet confirmed)"| K["Confirmation chip<br/>'Generate a quiz on X?'"]
    D -->|"intent = confirm"| G["Run the real generator,<br/>return a link to its tab"]
    E --> F{"Sufficiency check"}
    F -->|"not sufficient"| R["Fast LLM rewrites to keywords,<br/>search once more"]
    R -->|"still not sufficient"| Y["Fixed refusal<br/>(no smart-model call)"]
    R -->|sufficient| H
    F -->|sufficient| H["Smart LLM answers from the chunks,<br/>asked to cite [doc p.N]"]
    H --> O["guard_out: strip links/HTML, check cited pages,<br/>build Sources; model decline → no sources"]
    I --> O
    K --> O
    G --> O
    Y --> O
    Z --> O
    O --> P["Save reply → JSON, or SSE events:<br/>agent, route_source, chip, token…, replace, citations, action_result, done"]
```

Notes:

- The answer is made in full before streaming starts. "Streaming" sends it word by word.
- The sufficiency check almost never fails in practice. See [PROJECT_CONTEXT.md §4.5](PROJECT_CONTEXT.md#45-sufficiency-check).
- Citation checking: [PROJECT_CONTEXT.md §4.6](PROJECT_CONTEXT.md#46-citation-checking).
- Lesson chat (`POST …/lesson/chat`) runs the same graph, with the lesson title and section added to the question.

---

## 4. Database

PostgreSQL 16 with the `vector` extension. **22 application tables** plus `alembic_version`, created by Alembic migrations `001` to `015` (`backend/alembic/versions/`). Models: `backend/app/db/models.py`.

| Group | Tables | Notes |
|---|---|---|
| Users and courses | `users`, `courses` | `users.firebase_uid` links to Firebase. A course holds `goal_days`, `hours_per_day`, `level`. |
| Documents and search | `documents`, `chunks`, `topics`, `chunk_topics` | `chunks.embedding` is `halfvec(1024)` with an HNSW cosine index; `chunks.tsv` is a `tsvector` with a GIN index that Postgres generates from the heading and text; `chunks.page` is exact (one page per chunk); `topics.grouping_method` is `llm` or `heuristic`. |
| Practice | `questions`, `attempts`, `mastery`, `flashcards` | `questions.source_chunk_ids` links each question to its chunks; `flashcards` hold SM-2 state (`reps`, `interval_days`, `ease_factor`, `due_date`). |
| Plans and lessons | `roadmap_items`, `lessons`, `lesson_progress`, `lesson_notes` | One `roadmap_items` row per day, with its tasks as JSON. `lesson_notes` hold the student's own text; `lesson_id` becomes null when a new plan removes the lesson, so the note stays. |
| Chat and buddy | `chat_threads`, `chat_messages`, `study_sessions`, `break_events`, `buddy_state` | `chat_messages` store full message text and citations; `study_sessions` store only numbers. |
| Accounting and safety | `llm_usage`, `rate_limit_events`, `guardrail_events` | No message or document text in any of these. |

Every query that reads course data filters by **both** `user_id` and `course_id`. Deleting a course or a user cascades to all linked rows and stored files.

Tests use SQLite with replacement column types, so no Postgres is needed to run them.

---

## 5. Key decisions

1. **Code decides, the LLM writes.**
   - Mastery, weak topics, SM-2, the study planner, the sufficiency check, tone selection and break rules are plain code.
   - The AI only writes wording, or answers inside limits that code checks afterwards (JSON schemas, citation checks).
2. **One bounded agent.**
   - Only the tutor does multi-step work (search, at most one rewrite, answer).
   - Every generator is a single structured call validated with Pydantic.
3. **UI intent beats routing.** An explicit intent from the UI skips the router. Fixed rules run before the AI classifier.
4. **Write actions need confirmation.** Chat never creates a quiz, flashcards or a plan without the student confirming first.
5. **Documents are untrusted.** Chunks are scanned for injection phrases and wrapped in `<study_material>` / `<document_chunk untrusted="…">` tags in every prompt.
6. **The user ID comes only from the token.** It is taken from the verified Firebase ID token (`get_current_user`), never from the request body or the AI.
7. **The camera stays in the browser.** Frames are processed in a Web Worker and closed. Only numbers reach the server ([PROJECT_CONTEXT.md §6](PROJECT_CONTEXT.md#6-privacy)).
8. **There is no silent fallback for embeddings.**
   - The backend refuses to start without a working embedder, and it never switches provider by itself.
   - Local BGE-M3 on CPU is the one approved exception to the "no local models" rule. No local LLMs are used.
9. **Free-tier friendly.**
   - All AI calls go through `LLMGateway`, which handles failover across providers, retries and a circuit breaker.
   - Per-user limits are stored in Postgres so they hold across workers.
10. **Brand names in one place.**
    - The names "PadhAI" and "Parama-AI" may appear only in `frontend/src/brand.ts`, the backend settings (`PRODUCT_NAME`, `MASCOT_NAME`), `backend/app/persona/**`, the docs, the tests and a few config files.
    - `backend/tests/test_brand_lint.py` enforces this, so a rename stays a small change.

---

## 6. Old references in code comments

Many code comments say "Follows README Section 9" or "BUILD_PLAYBOOK.md Phase 5 Task 5A". These point to the **original design documents**, not to the current README:

- the design `Readme.md` (22 numbered sections, for example §6 Ingestion and RAG, §9 Orchestrator, §11 Study Buddy, §12 Learning Engine, §17 Configuration);
- `BUILD_PLAYBOOK.md` (the build phases and tasks).

Neither is in the working tree any more. Read them from git history: `git show 37f95ba^:Readme.md` and `git show 37f95ba^:BUILD_PLAYBOOK.md`. They describe the plan, not the current code. Where they differ, the code and these docs are correct.
