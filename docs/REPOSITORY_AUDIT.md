# PadhAI — Repository Audit Report

**Branch:** `refactor/repo-audit-cleanup`  
**Audit Scope:** Full recursive inspection of backend (`backend/`), frontend (`frontend/`), documentation (`docs/`, root markdown/PDFs), evaluation harness (`eval/`, `scripts/`), Docker/CI configs, and Git state.

---

## 1. Original Repository Baseline

### Baseline Checks (Before Refactoring)
- **Backend `pytest -q tests`:** `200 passed, 1 failed` (`test_brand_lint.py` failed because `backend/.mypy_cache/3.11/cache.*.db` embedded workspace paths containing `PadhAi` and `.mypy_cache` was omitted from `IGNORED_DIR_PARTS`).
- **Backend `ruff check .`:** Passed (exit `0`).
- **Frontend `npm test` (Vitest):** `21 test files, 139 passed` (exit `0`).
- **Frontend `npm run lint` (`tsc --noEmit`):** Passed (exit `0`).

### Uncommitted Working-Tree State Observed at Audit Start
- Modified: `Readme.md`, `frontend/package-lock.json`
- Untracked: `docs/PadhAI_Setup_Guide.pdf`

---

## 2. Audit Findings by Category

### 2.1 Broken / Mismatched Frontend–Backend Contracts
1. **Break-events route mismatch:** `frontend/src/services/api.ts` posted to `/api/sessions/${sessionId}/break-events`, while `backend/app/api/sessions.py` exposes `POST /api/sessions/{session_id}/breaks`.
2. **SSE `route_source` and `replace` payload key mismatch:** `backend/app/api/chat.py` emitted `event: route_source` with `{"source": ...}` and `event: replace` with `{"reply": ...}`, whereas `frontend/src/services/api.ts` read `data.route_source` and `data.text` (both `undefined`), and could invoke `onDone` twice (both on `event: done` and at stream EOF).
3. **Upload file-type mismatch:** `frontend/src/components/DocumentUpload.tsx` and `frontend/src/services/api.ts` allowed `.pdf` and `.txt` (`application/pdf`, `text/plain`), while `backend/app/api/courses.py` accepts `{.pdf, .png, .jpg, .jpeg, .tiff}` and rejects `text/plain` with HTTP `400`.
4. **Weekly recap ORM attribute & disconnected gateway:** `backend/app/ai/recap/recap_gen.py` referenced `a.is_correct` instead of `Attempt.correct` (`models.py`), and `backend/app/api/courses.py` hardcoded `gateway=None` on `GET /api/courses/{course_id}/recap`.

### 2.2 Duplicate Implementations, Configs & Clutter
1. **Dual mascot components:** `frontend/src/components/MascotPlaceholder.tsx` (used on `DashboardPage.tsx`) duplicated an avatar slot with a static `<Bot>` icon alongside `frontend/src/components/buddy/PlaceholderMascot.tsx`.
2. **Dual dialogue line banks:** `frontend/src/buddy/lines.ts` embeds 6 lines locally in TypeScript, while `backend/app/persona/tanglish/lines.json` and `GET /api/buddy/line` (`backend/app/api/buddy.py`) expose 4 backend lines unused by the UI.
3. **Duplicate embedding env vars:** `.env.example` and `backend/app/core/config.py` declared both `EMBED_PROVIDER`/`EMBED_MODEL`/`EMBED_DIM` and `EMBEDDING_PROVIDER`/`EMBEDDING_MODEL_NAME`/`EMBEDDING_DIMENSION`; `BGEEmbedder` read `EMBED_*` directly while `HuggingFaceBGEEmbedder` and `get_embedder()` used `effective_embed_*`.
4. **Duplicate exception in tuple:** `backend/app/ai/harness/gateway.py` caught `(TimeoutError, TimeoutError, httpx.TimeoutException)`.
5. **Duplicate config & manifest files:** Root `alembic.ini` duplicated `backend/alembic.ini`; `backend/requirements.txt` duplicated `backend/pyproject.toml` `[project.dependencies]`; `start.ps1` was a 10-line wrapper over `start_dev.ps1`.
6. **Obsolete / template / empty files:** `hello.md` (0 bytes), empty `test_storage/` and `backend/test_storage/`, `frontend/README.md` (unmodified Vite template), `frontend/public/icons.svg`, `frontend/src/assets/{react.svg,vite.svg,hero.png}`, and a broken favicon link (`/vite.svg`) in `frontend/index.html`.

### 2.3 Git Hygiene & Security Findings
- `.gitignore` contained a blanket `*.json` rule that inadvertently hid `backend/app/persona/{tanglish,english}/tone_rules.json` and `frontend/.oxlintrc.json` from `git ls-files`, and did not ignore `.vite/`.
- `backend/.mypy_cache` was not in `IGNORED_DIR_PARTS` in `backend/tests/test_brand_lint.py`.
- No hardcoded secrets or private keys were found in tracked source files.

### 2.4 Documentation Drift
- `docs/DEPLOY.md` referenced `postgresql+asyncpg://` (backend uses `psycopg`), expected `/health` to return `{"status":"healthy","version":"0.1.0"}` (actual `/health` returns `{"status":"ok","database":...,"product":...,"mascot":...}`), and suggested `frontend/.env.production` instead of the shared root `.env`.
- `docs/BRAND.md` marked Phase 8 sign-off checkboxes `[x]` while Gate A trademark/domain tables remained `Pending`.

---

## 3. AI Subsystem & Feature Wiring Classification

Per project audit rules, unfinished features were inspected and classified without inventing implementations:

| Subsystem / Component | Classification | Verified Code Evidence |
|---|---|---|
| RAG Tutor (`tutor_node`), `guard_in`, `guard_out`, `router` | **Implemented** | `backend/app/ai/tutor/graph.py`, `router/router.py`, `guardrails/*.py` |
| `insights_node` (in chat graph) | **Implemented** | `insights_gen.py` computes SQL aggregates + `MODEL_FAST` tip |
| `quiz_gen_node` (in chat graph) | **Partial (Navigation-Only)** | `graph.py` returns static text redirecting to the Practice Quiz tab instead of invoking `quiz_gen.py` |
| `flashcards_node` (in chat graph) | **Partial (Navigation-Only)** | `graph.py` returns static text redirecting to the Flashcards tab instead of invoking `flashcard_gen.py` |
| `roadmap_node` (in chat graph) | **Partial (Navigation-Only)** | `graph.py` returns static text redirecting to the Roadmap tab instead of invoking `roadmap_gen.py` |
| Daily LLM usage accounting (`llm_usage`) | **Disconnected** | `DailyUserBudget.record_usage` (`budget.py`) is never called by `LLMGateway` or API handlers; `check_daily_llm_quota` (`quota.py`) reads `llm_usage` which stays `0` |
| Gateway provider RPM limiter | **Hardcoded Config** | `gateway.py` initializes `ProviderRateLimiter(rpm_limit=60)` instead of reading per-provider RPM from `config.py` |
| Tutor citation prompt instruction | **Conflicting** | `tutor_node` (`graph.py` line 381) instructs `"without inline citation brackets"`, while `style_block.md` and `output_guard.py` expect `[doc p.N]` |
| Dashboard analytics (`DashboardPage.tsx`) | **Partial / Static** | `trendData`, `masteryData`, `"4-Day Streak"`, and `"89%"` Focus Avg are hardcoded client constants |
| `S3StorageBackend` (`storage.py`) | **Stubbed** | All 4 methods raise `NotImplementedError` |
| Image ingestion (`.png`, `.jpg`, `.jpeg`, `.tiff`) | **Partial** | Accepted by `courses.py` upload validation, but `loader.py` opens uploaded files with `pypdf.PdfReader` |
| `eval_retrieval.py` | **Offline Benchmark** | Seeds `eval@learnos.internal` sample course with `FakeEmbedder` in SQLite unless live DB/embedder is configured |
