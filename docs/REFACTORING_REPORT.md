# PadhAI — Refactoring & Verification Report

**Branch:** `refactor/repo-audit-cleanup`  
**Execution Scope:** Phases 3–7 (repository hygiene, documentation consolidation, safe duplicate removal, configuration consolidation, API contract & bug fixes, AI wiring audit, and QA verification).

---

## 1. Files Moved / Renamed

| Original Path | New Path | Reason |
|---|---|---|
| `Readme.md` | `README.md` | Canonical case + consolidated root documentation preserving user edits |
| `BUILD_PLAYBOOK.md` | `docs/archive/BUILD_PLAYBOOK.md` | Preserved historical build playbook outside active root |
| `docs/PadhAI_Setup_Guide.pdf` | `docs/archive/PadhAI_Setup_Guide.pdf` | Preserved untracked PDF guide inside archive |
| `docs/DEPLOY.md` | `docs/DEPLOYMENT.md` | Standardized doc naming and corrected stale deployment details |
| `frontend/src/components/MascotPlaceholder.tsx` | `frontend/src/components/buddy/MascotPlaceholder.tsx` | Consolidated under `components/buddy/` and updated to render `PlaceholderMascot` |

---

## 2. Files Deleted and Justification

| Deleted File / Directory | Justification |
|---|---|
| `hello.md` | 0-byte leftover commit artifact (`00a6012`) |
| `test_storage/` & `backend/test_storage/` | Empty runtime test directories |
| `frontend/README.md` | Unmodified Vite + React + TypeScript + Oxlint starter template (zero PadhAI content) |
| `backend/README.md` | Setup and Windows troubleshooting consolidated into `docs/DEVELOPMENT_SETUP.md`; `readme` metadata removed from `backend/pyproject.toml` and `backend/Dockerfile` |
| `alembic.ini` (root) | Duplicate of canonical `backend/alembic.ini` |
| `backend/requirements.txt` | Exact duplicate of `backend/pyproject.toml` `[project.dependencies]`; verified unused by `Dockerfile`, `Dockerfile.worker`, `ci.yml`, and `nightly-eval.yml` |
| `start.ps1` | 10-line redundant wrapper calling `start_dev.ps1` |
| `frontend/public/icons.svg`, `frontend/src/assets/react.svg`, `frontend/src/assets/vite.svg`, `frontend/src/assets/hero.png` | Unused Vite starter template assets; `frontend/index.html` favicon updated to existing `/favicon.svg` |

Preserved untouched: `.env` (gitignored), `backend/storage/449d328015544d099b73d158c9ac023d.pdf` (gitignored local upload), `backend/test.db` & `eval/eval_benchmark.db` (gitignored SQLite DBs), `frontend/package-lock.json` (existing working-tree modification), `docs/BRAND.md`, `docs/PRIVACY_TEXT.md`, `docs/ROADMAP_SPEC.md`, `docs/RUNBOOK.md`.

---

## 3. Bug Fixes & Contract Alignments Performed

1. **Break-events endpoint (`frontend/src/services/api.ts`):** Updated `recordBreakEvent` from `/api/sessions/${sessionId}/break-events` to `/api/sessions/${sessionId}/breaks` to match `backend/app/api/sessions.py`.
2. **SSE streaming payload parsing (`frontend/src/services/api.ts`):** Fixed `route_source` (`data.source ?? data.route_source`) and `replace` (`data.reply ?? data.text`) to match `backend/app/api/chat.py`, and guarded `onDone` with `doneCalled` so it fires once.
3. **Upload format alignment (`frontend/src/services/api.ts`, `frontend/src/components/DocumentUpload.tsx`):** Aligned client `ALLOWED_EXTENSIONS` / `ALLOWED_MIME_TYPES` with `backend/app/api/courses.py` (`.pdf`, `.png`, `.jpg`, `.jpeg`, `.tiff`).
4. **Weekly recap ORM bug & gateway wiring (`backend/app/ai/recap/recap_gen.py`, `backend/app/api/courses.py`):** Fixed `a.is_correct` -> `a.correct` on `Attempt` rows and passed `LLMGateway()` instead of `None` in `/api/courses/{course_id}/recap` (preserving deterministic fallback when keys are absent).
5. **Gateway exception tuple (`backend/app/ai/harness/gateway.py`):** Removed duplicate `TimeoutError` in `except (TimeoutError, httpx.TimeoutException)`.
6. **Mascot consolidation (`frontend/src/components/buddy/MascotPlaceholder.tsx`):** Replaced static `<Bot>` placeholder icon with `PlaceholderMascot` while preserving dashboard layout and test assertions.
7. **Test updates:** Updated `frontend/src/__tests__/api.test.ts`, `frontend/src/__tests__/QuizAndProgress.test.tsx`, `backend/tests/test_weekly_recap.py`, `backend/tests/test_chat_streaming.py`, and `backend/tests/test_brand_lint.py` (added `.mypy_cache` and `.vite` to `IGNORED_DIR_PARTS`, updated `ALLOWED_EXACT_FILES` for consolidated `docs/`).

---

## 4. Configuration & Documentation Changes

- **`.gitignore`:** Added `!tone_rules.json` and `!.oxlintrc.json` to the JSON whitelist, added `*-firebase-adminsdk-*.json` and `credentials*.json` secret patterns, and added `.vite/`.
- **`.env.example` & `backend/app/ai/embedding/embedder.py`:** Removed duplicate `EMBEDDING_*` lines from `.env.example` (keeping canonical `EMBED_PROVIDER`, `EMBED_MODEL`, `EMBED_DIM`), aligned `DATABASE_URL` port to `5433` matching `docker-compose.yml`, and updated `BGEEmbedder` to read `settings.effective_embed_*`.
- **Documentation created/consolidated:** Root `README.md` (16 sections) plus `docs/ARCHITECTURE.md`, `docs/API_DOCUMENTATION.md`, `docs/DEVELOPMENT_SETUP.md`, `docs/DEPLOYMENT.md`, `docs/RESEARCH_OVERVIEW.md`, `docs/REPOSITORY_AUDIT.md`, and `docs/REFACTORING_REPORT.md`.

---

## 5. QA Verification Results vs. Baseline

| Check | Baseline | Post-Refactoring | Notes |
|---|---|---|---|
| Backend `pytest` | 200 passed, **1 failed** (`test_brand_lint.py`) | **202 passed, 0 failed** | Offline `FakeLLM`, `FakeEmbedder`, SQLite variants, mocked auth |
| Backend `ruff check .` | Passed (exit `0`) | **Passed (exit `0`)** | Zero lint errors |
| FastAPI startup & OpenAPI | Not checked | **Passed** (`34` paths, `/health` registered) | `from app.main import app` |
| Alembic head check | Not checked | **Passed** (`008_flashcards (head)`) | Verified `alembic.ini` & migration graph; live Postgres DB not started in QA |
| Frontend `vitest run` | 139 passed (21 files) | **141 passed (21 files)** | Added break-events & SSE contract tests |
| Frontend `tsc --noEmit` | Passed (exit `0`) | **Passed (exit `0`)** | Strict TypeScript check |
| Frontend `vite build` | Not checked | **Passed (exit `0`)** | Production bundle built cleanly |
| `docker compose config --quiet` | Not checked | **Passed (exit `0`)** | Validated compose YAML syntax |
| `scripts/eval_nightly.py --budget 50` | Not checked | **Passed (exit `0`)** | Offline mode (`FakeLLM` + `FakeEmbedder`): Router 100%, Hit@5 100%, Groundedness True |

**Checks not executed against external services (credentials/daemons unavailable in sandbox):** Live Firebase Auth token verification, live PostgreSQL `pgvector` integration queries, live hosted LLM API evals, live `indra-ocr` inference, and `docker build` image compilation.

---

## 6. Remaining Technical Debt & Next Development Roadmap

1. **Wire in-chat specialist execution:** Implement real quiz/flashcard/roadmap invocation or confirmation execution in `quiz_gen_node`, `flashcards_node`, and `roadmap_node` (`backend/app/ai/tutor/graph.py`).
2. **Wire `DailyUserBudget.record_usage`:** Persist per-call token/call records into `llm_usage` from `LLMGateway` / API endpoints so `check_daily_llm_quota` enforces real usage.
3. **Align tutor citation prompt with `output_guard.py`:** Reconcile `tutor_node` (`"without inline citation brackets"`) with `style_block.md` (`[doc p.N]`) and add interactive follow-up handling for `"yes"` after `INSUFFICIENT_REFUSAL`.
4. **Live Dashboard metrics:** Replace hardcoded demo arrays in `frontend/src/pages/DashboardPage.tsx` with a backend dashboard summary endpoint over `study_sessions`, `mastery`, and `flashcards`.
5. **Image ingestion & S3 storage:** Add image-to-OCR handling in `backend/app/ingestion/loader.py` for `.png`/`.jpg`/`.tiff` uploads and implement `S3StorageBackend` (`boto3`) for production Cloudflare R2 / Supabase Storage.
6. **Externalize Gateway RPM limits & clean Vitest `act(...)` warnings:** Read per-provider RPM limits from `config.py` in `LLMGateway`, and wrap async state updates in `ScreenNotificationBanner.test.tsx` and `BuddyMascot.test.tsx` in `act(...)`.
7. **Gate A brand clearance & `.riv` mascot:** Complete legal/domain clearance in `docs/BRAND.md` and swap `PlaceholderMascot.tsx` with commissioned Rive artwork.
