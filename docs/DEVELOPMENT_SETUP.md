# PadhAI — Development Setup Guide

## 1. Prerequisites

- **Python:** `3.11+` (tested on `3.11.15`)
- **Node.js:** `20+` and `npm`
- **PostgreSQL 16 + pgvector:** Local Docker (`docker compose up -d postgres`) or hosted Neon instance
- **Package manager:** `uv` (recommended) or `pip`
- **Firebase CLI** *(optional, for Auth Emulator)*: `npm install -g firebase-tools`

---

## 2. Environment Configuration (Single Root `.env`)

PadhAI uses **one shared `.env` file at the repository root**.
- Backend reads it in [`backend/app/core/config.py`](../backend/app/core/config.py) regardless of working directory.
- Frontend reads `VITE_*` variables from the repo root via `envDir: path.resolve(__dirname, "..")` in [`frontend/vite.config.ts`](../frontend/vite.config.ts).

```powershell
Copy-Item .env.example .env
```

Key settings in `.env`:
1. **Database:** `DATABASE_URL=postgresql+psycopg://padhai:padhai@localhost:5433/padhai` (matches Docker Postgres host port `5433`; use `5432` if running native local Postgres).
2. **Auth (pick Option A or Option B, never both):**
   - *Option A (Real Firebase):* Set `FIREBASE_PROJECT_ID`, `GOOGLE_APPLICATION_CREDENTIALS` (absolute path outside the repo), and `VITE_FIREBASE_*` keys; leave `FIREBASE_AUTH_EMULATOR_HOST` and `VITE_FIREBASE_AUTH_EMULATOR_HOST` empty.
   - *Option B (Auth Emulator):* Set `FIREBASE_AUTH_EMULATOR_HOST=localhost:9099` and `VITE_FIREBASE_AUTH_EMULATOR_HOST=localhost:9099`, and run `firebase emulators:start --only auth`.
3. **LLM Providers:** Set at least one of `GROQ_API_KEY`, `OPENROUTER_API_KEY`, `GOOGLE_API_KEY`, or `CEREBRAS_API_KEY` matching `LLM_CHAIN`.
4. **Embeddings:** Development uses local `BAAI/bge-m3` on CPU (`EMBED_PROVIDER=local`, revision pinned by `EMBED_MODEL_REVISION`, `EMBED_DIM=1024`). Install CPU torch then the extra: `uv pip install --index-url https://download.pytorch.org/whl/cpu torch` and `uv pip install -e ".[local-embeddings]"`; verify with `scripts/check_embeddings.py`. `EMBED_PROVIDER=huggingface` (+ `HF_TOKEN`) uses hosted Hugging Face Inference. `fake` is refused unless `ALLOW_FAKE_EMBEDDER=true` (tests only); the backend will not start without a working embedding configuration.

---

## 3. Dependency Installation

### Backend (`backend/pyproject.toml` is the single dependency manifest)
```powershell
cd backend
uv venv --python 3.11
uv pip install -e ".[dev]"
```
*(Without `uv`: `python -m venv .venv` then `.\.venv\Scripts\python.exe -m pip install -e ".[dev]"`.)*

Optional runtime packages not installed by default:
- `indra-ocr`: CPU-only OCR for scanned PDF pages (`pip install indra-ocr`).
- `sentry-sdk`: Error monitoring when `SENTRY_DSN` is set (`pip install "sentry-sdk[fastapi]"`).

### Frontend
```powershell
cd frontend
npm install
```

---

## 4. Running Locally

### Option A: Unified Windows PowerShell Launcher (Recommended)
From the repository root:
```powershell
.\start_dev.ps1
```
This checks `.venv` and `node_modules`, starts Docker Postgres (`pgvector/pgvector:pg16` on port `5433`), runs `alembic upgrade head` inside `backend/`, and launches Uvicorn (`127.0.0.1:8000`) and Vite (`localhost:5173`) in separate PowerShell windows (or pass `-Background`).

### Option B: Manual Two-Terminal Startup
```powershell
# Start database
docker compose up -d postgres

# Terminal 1 — Backend
cd backend
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000

# Terminal 2 — Frontend
cd frontend
npm run dev
```

Local URLs:
- Frontend UI: `http://localhost:5173`
- Backend API & Swagger Docs: `http://127.0.0.1:8000/docs`
- Health Check: `http://127.0.0.1:8000/health` (or `http://localhost:5173/health` via Vite proxy)

---

## 5. Running Tests & Linters (Offline, Zero Network)

```powershell
# Backend (uses FakeLLM, FakeEmbedder, SQLite variants, and mocked auth)
cd backend
.\.venv\Scripts\python.exe -m pytest -v tests
.\.venv\Scripts\ruff.exe check .

# Frontend
cd frontend
npm test
npm run lint
npm run build
```

---

## 6. Windows Troubleshooting

- **`error: uv trampoline failed to canonicalize script path`:**
  Console wrappers in `.venv\Scripts\` embed the original venv path. Invoke tools via the interpreter (`.\.venv\Scripts\python.exe -m uvicorn ...`, `-m pytest`, `-m alembic`), or recreate wrappers with `uv venv --allow-existing --python 3.11 .venv`.
- **`[vite] http proxy error: /api/... — connect ECONNREFUSED 127.0.0.1:8000`:**
  FastAPI is not listening on `127.0.0.1:8000`. Verify `http://127.0.0.1:8000/health` and restart Uvicorn.
- **`database: "disconnected"` on `/health`:**
  Verify `docker compose up -d postgres` is healthy and `DATABASE_URL` in root `.env` matches the exposed port (`5433` for Docker, `5432` for local Postgres).
