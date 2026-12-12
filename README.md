# PadhAI (ஆசான்): AI Personalized Learning Companion

> **Study smart.** · *Padikka vaa. Progress panna po!*

An adaptive study platform that turns a student's own materials (PDFs, scans, notes) into a personal tutor, quiz engine, flashcard deck, and study roadmap, paired with **Parama-AI** — an interactive Study Buddy mascot and client-side Focus & Drowsiness Monitoring Bot that studies alongside you, notices when you are tired or drifting, and suggests non-guilt-tripping breaks.

> **Status: Core Platform Implemented (Phases 0–8 Active · Brand Clearance Pending Gate A).** All core backend services, LangGraph orchestrator/guardrails, interactive React UI (Light & Dark themes), and **Kaviya's client-side Study Buddy + MediaPipe Monitoring Bot** are implemented and test-covered. See [Build Phases](#build-phases) and [`docs/BRAND.md`](docs/BRAND.md).

---

## Table of Contents

1. [Introduction & Brand Identity](#1-introduction--brand-identity)
2. [Problem Statement](#2-problem-statement)
3. [Project Objectives](#3-project-objectives)
4. [Key Features](#4-key-features)
5. [Technology Stack](#5-technology-stack)
6. [System Architecture](#6-system-architecture)
7. [Application Workflow](#7-application-workflow)
8. [Repository Structure](#8-repository-structure)
9. [Installation Instructions](#9-installation-instructions)
10. [Environment Configuration](#10-environment-configuration)
11. [Running the Frontend and Backend](#11-running-the-frontend-and-backend)
12. [API Documentation](#12-api-documentation)
13. [Testing & Evaluation Instructions](#13-testing--evaluation-instructions)
14. [Deployment Guidance](#14-deployment-guidance)
15. [Contributors](#15-contributors)
16. [Future Enhancements](#16-future-enhancements)

---

## 1. Introduction & Brand Identity

- **Platform:** **PadhAI** (*padhai* = study in Hindi + *padi* = study/read in Tamil + AI).
- **Bot / Mascot:** **Parama-AI** (always hyphenated, capital AI) — one character across the tutor's voice in chat and the Study Buddy mascot on screen (*the college senior* persona: playful when procrastinating, patient when struggling, serious during active quiz questions, persona OFF on distress).
- **Taglines:** *"Study smart."* · *"Padikka vaa. Progress panna po!"*
- **Single Source of Truth:** Brand strings live only in `frontend/src/brand.ts`, `backend/app/core/config.py`, `backend/app/persona/**`, `docs/BRAND.md`, `README.md`, and tests, enforced in CI by [`backend/tests/test_brand_lint.py`](backend/tests/test_brand_lint.py). Gate A trademark/domain clearance is tracked in [`docs/BRAND.md`](docs/BRAND.md).

---

## 2. Problem Statement

Students studying from dense textbooks, lecture slides, and scanned notes often face three compounding bottlenecks:
1. Generic AI chatbots hallucinate outside syllabus bounds and hand out unverified answers instead of grounded explanations.
2. Static study schedules fail to adapt when a learner struggles with specific topics or falls behind.
3. Long solo study sessions cause fatigue and silent distraction, while webcam-based proctoring tools are intrusive and compromise student privacy.

---

## 3. Project Objectives

1. **Course-Grounded RAG Tutoring:** Answer questions strictly from the student's uploaded materials with verified `[doc p.N]` citations and fail-closed sufficiency gating.
2. **Deterministic Adaptive Learning:** Separate deterministic learning logic (`mastery`, `weak_topics`, `SM-2` spaced repetition, `planner`) from LLM wording generation (*"Code decides, the LLM writes"*).
3. **Privacy-First Focus & Fatigue Support:** Detect eye closure (EAR), slow blinks, yawns, head nods, and gaze pose 100% locally in a browser Web Worker (`face-signals.worker.ts`) with zero raw frames leaving the device.
4. **Resilient Free-Tier Operation:** Route all LLM calls through `LLMGateway` with multi-provider failover, circuit breakers, per-user rate limits, and zero-network offline tests (`FakeLLM` / `FakeEmbedder`).

---

## 4. Key Features

| Area | What Is Implemented |
|---|---|
| **Document Ingestion** | Upload PDFs (`pypdf` text-layer extraction for `>= 20` chars/page, optional `indra-ocr` fallback for scanned pages), per-line confidence flags, heuristic prompt-injection scanning (`injection_flag`), heading-aware chunking (400–800 tokens), `1024`-dim `BAAI/bge-m3` embeddings, and conceptual topic grouping (`MODEL_FAST`). |
| **RAG Tutor (`Ask Parama-AI`)** | Hybrid dense (`pgvector` `halfvec`) + lexical (`tsvector`) retrieval with RRF, sufficiency gate + 1-round query rewrite, `[doc p.N]` citation verification, URL/HTML/image stripping, SSE streaming, Academic Integrity scaffolding toggle, Web Speech voice I/O, and collapsible `CompanionChat` drawer. |
| **Adaptive Roadmap & Lessons** | Deterministic day-by-day schedule from `goal_days`, `hours_per_day`, and `level`, re-planned from updated mastery while preserving completed days. Each task opens an interactive `LessonView` combining course chunks, DuckDuckGo/Tavily web docs, YouTube tutorials, exercises, and mastery sync. |
| **Quizzes & Weak Topics** | Grounded `MODEL_SMART` MCQs validated against retrieved chunks, deterministic grading, exponential-decay mastery scoring, and ranked weak-topic detection. |
| **Flashcards (SM-2)** | Deduplicated active-recall cards generated from weak or selected topics and scheduled via SM-2 (`reps`, `interval_days`, `ease_factor`, `due_date`). |
| **Dashboard & Weekly Recap** | Course management, Recharts progress charts, Light/Dark theme toggle (`ThemeContext`), privacy settings, full cascade deletion (`course` and `/api/me`), and numeric-aggregate weekly recaps. |
| **Study Buddy & Monitoring Bot (Parama-AI)** | Interactive `PlaceholderMascot` (Rive state-machine prop contract), cursor-following eyes, Pomodoro timer, reviewed Tanglish/English line banks, plus **Kaviya's MediaPipe Monitoring Bot** (`SessionCalibrator`, `QualityGate`, `DrowsinessDetector`, `AttentionDetector`, `FocusEvaluator`, global `ScreenNotificationBanner`, and `RestTimerService`). |
| **Guardrails & Security** | Token-derived `user_id` (`get_current_user`), SQL-level `(user_id, course_id)` scoping, untrusted `<study_material>` delimiters, wellbeing distress routing (`wellbeing_copy.md`), text-free `guardrail_events` and `Tracer` logs, and red-team test suite. |

---

## 5. Technology Stack

- **Frontend:** React 18, TypeScript, Vite 5, Tailwind CSS, Recharts, Lucide React, Web Speech API, `@mediapipe/tasks-vision ^1.2.3` (Web Worker + vendored WASM)
- **Backend:** Python 3.11+, FastAPI, Uvicorn, SQLAlchemy 2, Alembic (`001`–`008`), Pydantic v2 (`pydantic-settings`), LangGraph, `pypdf`, optional `indra-ocr`
- **Database:** PostgreSQL 16 + `pgvector` (`halfvec(1024)` HNSW + `tsvector` GIN); SQLite column variants for offline tests
- **Authentication:** Firebase Authentication (Email/Password + Google) verified server-side with `firebase-admin` + Auth Emulator support
- **AI & Search:** `LLMGateway` (Groq, OpenRouter, Google AI Studio, Cerebras), `BAAI/bge-m3` (local `sentence-transformers` on CPU by default; hosted Hugging Face Inference or OpenRouter/Groq optional), DuckDuckGo / Tavily, YouTube Data API v3

---

## 6. System Architecture

```text
Browser (React 18 + Vite 5 + Firebase Auth SDK)
  ├─ Study Buddy UI (PlaceholderMascot, CompanionChat, ScreenNotificationBanner, RestTimerService, CameraMonitor)
  └─ Signal Worker (face-signals.worker.ts + /mediapipe/wasm -> SessionCalibrator -> QualityGate -> FocusEvaluator)
       │  REST / SSE  (Authorization: Bearer <Firebase ID token>, Vite /api proxy -> 127.0.0.1:8000)
FastAPI (backend/app/main.py) ── get_current_user ── rate limits + quotas ── 12 routers + /health
  ├─ Agent Harness (LLMGateway · StructuredCall · Budget · Cache · Tracer · GuardrailHooks · FakeLLM)
  ├─ LangGraph App: START -> guard_in -> router -> {tutor | insights | quiz_gen | flashcards | roadmap | confirm_chip} -> guard_out -> END
  ├─ Lesson & Research Engine (lesson_gen + DuckDuckGo/Tavily + YouTube v3)
  ├─ Learning Engine (mastery · weak_topics · SM-2 srs · planner)
  └─ Ingestion & Retrieval (pypdf / Indra OCR -> chunker -> injection_scan -> BGE-M3 -> RRF hybrid search)
       │
PostgreSQL 16 + pgvector (20 app tables + alembic_version) · Local / S3 File Storage
```

For deep architectural details, module tables, and known partial/unwired items, see [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) and [`docs/REPOSITORY_AUDIT.md`](docs/REPOSITORY_AUDIT.md).

---

## 7. Application Workflow

```text
Sign In (Firebase) -> Create Course -> Upload PDF -> pypdf / Indra OCR -> Chunk + Injection Scan + BGE-M3 Embed
  -> Conceptual Topic Grouping -> Adaptive Roadmap -> Interactive Task Lessons -> RAG Tutor (SSE + Citations)
  -> Practice Quizzes -> Exponential-Decay Mastery & Weak Topics -> SM-2 Flashcards -> Progress & Weekly Recap
                                          ▲
                Parama-AI Study Buddy & Local MediaPipe Monitoring Bot
```

---

## 8. Repository Structure

```text
PadhAi/
├── .env.example                    # Single shared root env template (backend + Vite)
├── .gitignore                      # Secret, cache, runtime DB/storage ignores
├── docker-compose.yml              # pgvector/pgvector:pg16 (:5433), firebase-emulator (:9099), backend
├── firebase.json                   # Firebase Hosting & Auth Emulator config
├── pytest.ini                      # Root pytest discovery & pythonpath config
├── start_dev.ps1                   # Unified Windows PowerShell dev launcher
├── README.md                       # Authoritative project documentation (this file)
├── backend/
│   ├── alembic.ini                 # Alembic config
│   ├── alembic/                    # Migrations 001_phase0_initial .. 008_flashcards
│   ├── pyproject.toml              # Single Python dependency & ruff/pytest config
│   ├── Dockerfile / Dockerfile.worker
│   ├── app/
│   │   ├── main.py                 # FastAPI entrypoint, /health, 12 routers
│   │   ├── core/                   # auth, config, logging, observability, quota, storage
│   │   ├── db/                     # models.py (20 ORM models), session.py
│   │   ├── api/                    # 12 FastAPI routers + schemas.py
│   │   ├── ingestion/              # chunker.py, injection_scan.py, loader.py
│   │   ├── retrieval/              # search.py (RRF), sufficiency.py
│   │   ├── ai/                     # harness, guardrails, router, tutor, embedding, topics, quiz, flashcards, roadmap, lesson, research, insights, recap
│   │   ├── learning/               # mastery.py, srs.py, weak_topics.py, planner.py
│   │   ├── buddy/                  # tone.py (deterministic tone selector)
│   │   ├── persona/                # loader.py, prompt_builder.py, tanglish/, english/
│   │   └── worker/                 # ingest_worker.py
│   └── tests/                      # Pytest unit, integration, brand lint, and red-team suites
├── frontend/
│   ├── package.json                # React 18, Vite 5, Tailwind, Recharts, Firebase, MediaPipe
│   ├── vite.config.ts              # Port 5173, envDir '..', /api & /health proxy -> 127.0.0.1:8000
│   ├── public/mediapipe/wasm/      # Vendored MediaPipe FaceLandmarker WASM runtime
│   └── src/
│       ├── brand.ts                # PRODUCT_NAME, MASCOT_NAME, TAGLINE, TAGLINE_TA
│       ├── contexts/               # AuthContext.tsx, ThemeContext.tsx
│       ├── hooks/                  # useBuddyEngine.ts
│       ├── services/               # api.ts, firebase.ts, voice.ts
│       ├── workers/                # face-signals.worker.ts
│       ├── buddy/                  # attention, calibration, drowsiness, engine, focusEvaluator, lines, qualityGate, recorder, reminderManager, replay, restTimer, rewards, signalManager, types
│       ├── pages/                  # LoginPage, DashboardPage, CoursePage, PrivacyPage
│       ├── components/             # Core UI views + buddy/ (Buddy, CameraMonitor, CompanionChat, MascotPlaceholder, PlaceholderMascot, ScreenNotificationBanner)
│       └── __tests__/              # Vitest test suites
├── docs/                           # ARCHITECTURE.md, API_DOCUMENTATION.md, DEVELOPMENT_SETUP.md, DEPLOYMENT.md, RESEARCH_OVERVIEW.md, BRAND.md, PRIVACY_TEXT.md, ROADMAP_SPEC.md, RUNBOOK.md, REPOSITORY_AUDIT.md, REFACTORING_REPORT.md, archive/
├── eval/                           # retrieval_set.json, router_set.json
├── scripts/                        # eval_retrieval.py, eval_router.py, eval_nightly.py, load_test.py, load_test_k6.js
└── .github/workflows/              # ci.yml, nightly-eval.yml
```

---

## 9. Installation Instructions

New to the project? Follow [`docs/SETUP_FOR_FRIENDS.md`](docs/SETUP_FOR_FRIENDS.md): it walks through every step on Windows and macOS, including Firebase and common errors.

**Prerequisites:** Git, Python 3.11, [`uv`](https://docs.astral.sh/uv/), Node.js 20+, Docker Desktop (runs Postgres + pgvector), about 10 GB free disk and 8 GB RAM (the local embedding model uses ~3 GB).

**Windows (PowerShell):**
```powershell
# 1. Backend: virtual environment, dependencies and local embeddings (CPU-only torch)
cd backend
uv venv --python 3.11
uv pip install --index-url https://download.pytorch.org/whl/cpu torch
uv pip install -e ".[dev,local-embeddings]"
cd ..

# 2. Frontend
cd frontend
npm install
cd ..
```

**macOS (Terminal):**
```bash
cd backend
uv venv --python 3.11
uv pip install -e ".[dev,local-embeddings]"   # macOS torch wheels are CPU builds already
cd ../frontend
npm install
cd ..
```

`npm install` on npm 11 may print `allow-scripts` warnings for `esbuild` and `protobufjs`; they are harmless (the build does not need those install scripts).

See [`docs/DEVELOPMENT_SETUP.md`](docs/DEVELOPMENT_SETUP.md) for non-`uv` setup and optional packages (`indra-ocr`, `sentry-sdk`).

---

## 10. Environment Configuration

Copy `.env.example` to `.env` in the **repository root** (`copy .env.example .env` on Windows, `cp .env.example .env` on macOS). Both FastAPI (`pydantic-settings`) and Vite (`envDir: ".."`) read this single file. Every key in `.env.example` has a comment saying whether it is required and where to get it. Never commit `.env` or Firebase service-account JSONs.

- **Database:** `DATABASE_URL=postgresql+psycopg://padhai:padhai@localhost:5433/padhai` (matches `docker-compose.yml`).
- **Auth, choose one:**
  - *Emulator (easiest, no Firebase account):* `docker compose up -d firebase-emulator`, then set `FIREBASE_PROJECT_ID=demo-padhai`, `FIREBASE_AUTH_EMULATOR_HOST=localhost:9099`, `VITE_FIREBASE_PROJECT_ID=demo-padhai`, `VITE_FIREBASE_AUTH_EMULATOR_HOST=localhost:9099`. Sign up with any email and password in the app; accounts are local and reset when the container is recreated.
  - *Real Firebase:* `FIREBASE_PROJECT_ID`, `GOOGLE_APPLICATION_CREDENTIALS` (service-account JSON stored outside the repo) and the six `VITE_FIREBASE_*` web-app values. See the setup guide.
- **LLM Gateway:** at least one of `GROQ_API_KEY`, `OPENROUTER_API_KEY`, `GOOGLE_API_KEY`, `CEREBRAS_API_KEY` (free tiers exist). Without one, the app starts and uploads work, but chat, quizzes and flashcards fail.
- **Embeddings (development default: local, CPU):** `EMBED_PROVIDER=local`, `EMBED_MODEL=BAAI/bge-m3`, `EMBED_MODEL_REVISION=5617a9f61b028005a4858fdac845db406aefb181` (pinned), `EMBED_DIM=1024`, `USE_HALFVEC=true`. Needs the `local-embeddings` extra from step 9; without it the backend refuses to start with a message saying so. Check it with:
  ```powershell
  backend\.venv\Scripts\python.exe scripts\check_embeddings.py     # macOS: backend/.venv/bin/python scripts/check_embeddings.py
  ```
  The first run downloads about 2.3 GB; the process peaks near 3 GB RAM. `torch` and `sentence-transformers` are **not** required dependencies of the package.
- **Embeddings (hosted, for deployment):** `EMBED_PROVIDER=huggingface` + `HF_TOKEN` (Hugging Face Inference; needs a plan with inference credits, an exhausted account returns HTTP 402). Providers are never switched automatically; a misconfigured provider stops the backend at startup.

---

## 11. Running the Frontend and Backend

**Option A — Windows launcher** (starts Docker Desktop if needed, Postgres, migrations, backend and frontend):
```powershell
.\start_dev.ps1
```

**Option B — Manual (Windows or macOS), three steps:**
```bash
docker compose up -d postgres            # add firebase-emulator if you use the emulator
cd backend
.venv/Scripts/python -m alembic upgrade head      # macOS: .venv/bin/python -m alembic upgrade head
.venv/Scripts/python -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
# In a second terminal:
cd frontend
npm run dev
```

The backend takes 20 to 60 seconds to start the first time (it loads PyTorch); wait for `Application startup complete`.

| Service | URL |
|---|---|
| Frontend (Vite) | `http://localhost:5173` |
| Backend Swagger UI | `http://127.0.0.1:8000/docs` |
| Health Check | `http://127.0.0.1:8000/health` (and `http://localhost:5173/health`) |

---

## 12. API Documentation

All `/api/*` endpoints require `Authorization: Bearer <Firebase ID token>`. See [`docs/API_DOCUMENTATION.md`](docs/API_DOCUMENTATION.md) for full REST and SSE event schemas, or browse interactive OpenAPI docs at `http://127.0.0.1:8000/docs`.

---

## 13. Testing & Evaluation Instructions

All backend and frontend unit suites run offline using `FakeLLM`, `FakeEmbedder`, SQLite type variants, and mocked auth:

```powershell
# Backend tests & linter
cd backend
.\.venv\Scripts\python.exe -m pytest -v tests
.\.venv\Scripts\ruff.exe check .

# Frontend tests, typecheck & production build
cd frontend
npm test
npm run lint
npm run build
```

Offline evaluation & load scripts (from repo root):
```powershell
backend\.venv\Scripts\python.exe scripts/eval_retrieval.py
backend\.venv\Scripts\python.exe scripts/eval_router.py
backend\.venv\Scripts\python.exe scripts/eval_nightly.py --budget 50
```

---

## 14. Deployment Guidance

Deployment targets free/low-cost tiers: **Google Cloud Run** (API + optional OCR worker Job), **Neon** (`pgvector`), **Firebase Hosting** (SPA), and **Cloudflare R2 / Supabase Storage** (once S3 backend is wired). See [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) and [`docs/RUNBOOK.md`](docs/RUNBOOK.md).

---

## 15. Contributors

- **Nandavelan** (`NANDAVELAN/PadhAi`) — Core backend architecture, LangGraph orchestrator, agent harness, RAG ingestion/retrieval, learning engine, interactive lesson engine, and UI integration.
- **Kaviya** (`Kaviyadharani/PadhAi`) — Interactive **Parama-AI** Study Buddy, client-side MediaPipe FaceLandmarker Monitoring Bot (`face-signals.worker.ts`), global `ScreenNotificationBanner`, and `RestTimerService`.

---

## 16. Future Enhancements & Build Phases

<details>
<summary>Build Phases 0–8 Checklist (Implemented Core)</summary>

- [x] **Phase 0:** Backend skeleton, Firebase auth, `LLMGateway`, `StructuredCall`, `Tracer`, brand base, CI (`FakeLLM` + Auth Emulator).
- [x] **Phase 1:** `pypdf` + optional Indra OCR worker, heading-aware chunking, BGE-M3 embeddings, hybrid RRF search, topic grouping.
- [x] **Phase 2:** LangGraph tutor, Parama-AI persona packs, sufficiency gate, citation checker, output sanitizer, red-team suite.
- [x] **Phase 3:** Grounded quiz generation, deterministic grading, exponential-decay mastery, weak-topic ranking.
- [x] **Phase 4:** Study Buddy v1 (`PlaceholderMascot`, Pomodoro, nudge ladder, break engine, replay tests, reviewed line bank).
- [x] **Phase 5:** SM-2 flashcards, deterministic roadmap planner/re-planner, interactive `LessonView` with DuckDuckGo/Tavily & YouTube.
- [x] **Phase 6:** Multi-agent router, confirmation chips, SSE streaming, wellbeing & academic-integrity guardrails.
- [x] **Phase 7:** Study Buddy v2 & Monitoring Bot (MediaPipe Web Worker, EAR/yawn/pose, calibration, quality gate, alerts, rest timer, weekly recap).
- [x] **Phase 8:** Dashboard, Light/Dark theme, rate limits/quotas, Sentry scrubbing hook, cascade deletion, privacy page, runbook.

</details>

Known pending items and next development milestones:
- **Gate A Brand Clearance:** Complete trademark/domain checks in [`docs/BRAND.md`](docs/BRAND.md) before public launch.
- **Rive Artwork Integration:** Swap `PlaceholderMascot.tsx` SVG with commissioned `.riv` asset behind `MascotRendererProps`.
- **In-Chat Specialist Execution & Usage Accounting:** Wire `quiz_gen_node`, `flashcards_node`, and `roadmap_node` in `graph.py` to execute generation directly, and wire `DailyUserBudget.record_usage` into live LLM calls.
- **Live Dashboard Metrics & Cloud Storage:** Replace static `DashboardPage.tsx` charts with real session/progress APIs, implement `S3StorageBackend` (`boto3`), and add direct image decoding in `loader.py` for `.png`/`.jpg`/`.tiff` uploads.
- **FSRS Upgrade & Handwriting OCR Eval:** Benchmark Indra OCR CER on handwritten student notes and evaluate replacing SM-2 with FSRS behind `srs.py`.
