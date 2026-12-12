# PadhAI: setup

How to run PadhAI on your own Windows or macOS laptop, from a fresh machine to a working app in the browser, plus fixes for common errors.
These steps were tested from a clean clone into an empty database on 2026-12-12 (Windows 11). The macOS steps are written but have not been run on a Mac.

Plan for 30–45 minutes, most of it downloads.

---

## 1. What you need

| | Minimum | Notes |
|---|---|---|
| OS | Windows 10/11 or macOS 13+ | Linux should work with the macOS commands (not tested). |
| RAM | 8 GB (16 GB comfortable) | The embedding model uses about 3 GB while running. |
| Disk | 10 GB free | PyTorch and the BGE-M3 model are about 5 GB together. |
| Internet | Needed for setup | You also need at least one free AI key (step 4b). |

Install these first:

1. **Git**: <https://git-scm.com/downloads>
2. **Python 3.11** and **uv** (the Python package manager this project uses): <https://docs.astral.sh/uv/getting-started/installation/>. `uv venv --python 3.11` below downloads Python if it is missing.
3. **Node.js 20 or newer**: <https://nodejs.org/> (LTS).
4. **Docker Desktop**: <https://www.docker.com/products/docker-desktop/>. It runs the database. On Windows it needs WSL 2; the installer offers to set it up.

Check them in a new terminal:

```bash
git --version
uv --version
node --version     # v20 or newer
docker --version
```

Ports used on your machine:

| Service | Port | Notes |
|---|---|---|
| Frontend (Vite) | 5173 | <http://localhost:5173> |
| Backend (FastAPI) | 8000 | <http://127.0.0.1:8000/docs> |
| Postgres + pgvector (Docker) | 5433 | Container port 5432. Change it with `POSTGRES_PORT`. |
| Firebase Auth emulator (optional) | 9099 | |

## 2. Get the code

```bash
git clone <repository URL>
cd PadhAi
git checkout <branch name you were given>
```

Create the Python environment on **this** machine. Do not copy a `.venv` folder from another computer, and do not rename the project folder after creating it: `uv` stores exact paths inside `.venv`.

## 3. Install dependencies

**Windows (PowerShell):**

```powershell
cd backend
uv venv --python 3.11
uv pip install --index-url https://download.pytorch.org/whl/cpu torch
uv pip install -e ".[dev,local-embeddings]"
cd ..\frontend
npm install
cd ..
```

**macOS (Terminal):**

```bash
cd backend
uv venv --python 3.11
uv pip install -e ".[dev,local-embeddings]"
cd ../frontend
npm install
cd ..
```

Notes:

- The CPU-only PyTorch line on Windows avoids a much larger GPU download. You do not need a graphics card. (macOS PyTorch builds are CPU builds already.)
- `npm install` may print `allow-scripts` warnings about `esbuild` and `protobufjs`. You can ignore them.
- Without `uv`: run `python -m venv .venv`, then `.venv\Scripts\python.exe -m pip install -e ".[dev,local-embeddings]"` (Windows) or `.venv/bin/python -m pip install …` (macOS).
- Optional packages that are not installed by default:
  - `indra-ocr`: OCR for scanned PDFs (untested).
  - `sentry-sdk[fastapi]`: error reports when `SENTRY_DSN` is set.

## 4. Configure `.env`

PadhAI uses **one** `.env` file in the **repository root**. Both the backend (`backend/app/core/config.py`) and the frontend (`frontend/vite.config.ts`, `envDir: ".."`) read it. Do not create `backend/.env` or `frontend/.env`.

```powershell
copy .env.example .env      # Windows
```
```bash
cp .env.example .env        # macOS
```

Open `.env` in an editor. Every key has a comment saying whether it is required and where to get it. Never commit `.env`. You need to make two choices.

### 4a. Sign-in: emulator or real Firebase

**Option 1: Firebase emulator (easiest).**

- No Google account or key files.
- Accounts exist only on your laptop and disappear when the emulator container is recreated.

Set these four lines and leave the other Firebase values empty:

```ini
FIREBASE_PROJECT_ID=demo-padhai
FIREBASE_AUTH_EMULATOR_HOST=localhost:9099
VITE_FIREBASE_PROJECT_ID=demo-padhai
VITE_FIREBASE_AUTH_EMULATOR_HOST=localhost:9099
```

Both project IDs must be exactly `demo-padhai`.

**Option 2: your own Firebase project** (Google sign-in, accounts that persist).

1. Go to <https://console.firebase.google.com/> and choose **Add project**. Google Analytics is not needed.
2. Go to **Build → Authentication → Get started**. Enable **Email/Password**, and **Google** if you want it. Check that `localhost` is listed under **Settings → Authorized domains**.
3. Go to **Project settings (gear) → General → Your apps → Web (`</>`)** and register an app. Copy the six config values into:
   - `VITE_FIREBASE_API_KEY`
   - `VITE_FIREBASE_AUTH_DOMAIN`
   - `VITE_FIREBASE_PROJECT_ID`
   - `VITE_FIREBASE_STORAGE_BUCKET`
   - `VITE_FIREBASE_MESSAGING_SENDER_ID`
   - `VITE_FIREBASE_APP_ID`

   These are public identifiers, not passwords.
4. Set `FIREBASE_PROJECT_ID` to the same project ID.
5. Go to **Project settings → Service accounts → Generate new private key**. Save the JSON file **outside** the project folder. Put its full path in `GOOGLE_APPLICATION_CREDENTIALS`.
   - On Windows, use a Windows path such as `C:\keys\firebase-admin.json`. Never use a Linux path like `/run/secrets/…`.
   - Treat this file like a password.
6. Leave both `*_AUTH_EMULATOR_HOST` lines empty.

### 4b. An AI key (needed for chat, quizzes and flashcards)

Get at least one free key and paste it after the `=`:

| Key | Where |
|---|---|
| `OPENROUTER_API_KEY` | <https://openrouter.ai/keys> |
| `GROQ_API_KEY` | <https://console.groq.com/keys> |
| `GOOGLE_API_KEY` | <https://aistudio.google.com/app/apikey> |
| `CEREBRAS_API_KEY` | <https://cloud.cerebras.ai/> |

Without a key, the app still starts and uploads work. But asking a question or making a quiz shows "No LLM provider API key configured".

### 4c. Leave the rest as it is

- **Database:** `DATABASE_URL=postgresql+psycopg://padhai:padhai@localhost:5433/padhai` matches `docker-compose.yml`. Use port `5432` only if you run your own Postgres instead of Docker.
- **Embeddings:** `EMBED_PROVIDER=local` runs BGE-M3 on your CPU with no key. The model revision is pinned by `EMBED_MODEL_REVISION`. Details: [PROJECT_CONTEXT.md §4.2](PROJECT_CONTEXT.md#42-embeddings-bge-m3).
  - If your `.env` also has the older `EMBEDDING_PROVIDER` key, it overrides `EMBED_PROVIDER`. Set both to `local`.
- **Proxy:** leave `VITE_API_BASE_URL` empty. Vite then forwards `/api` and `/health` to `127.0.0.1:8000`.

## 5. First run

**Windows: one command.**

```powershell
.\start_dev.ps1
```

It starts Docker Desktop if needed, then Postgres, runs the database migrations, and opens the backend and frontend in two new windows. Add `-Background` to run them as background jobs instead.

- If PowerShell refuses to run the script, allow local scripts once: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.
- If you chose the emulator, also start it (the first start takes about a minute): `docker compose up -d firebase-emulator`

**macOS (or Windows by hand): three terminals.**

```bash
# Terminal 1: database (+ emulator if you chose option 1)
docker compose up -d postgres firebase-emulator

# Terminal 2: backend
cd backend
.venv/bin/python -m alembic upgrade head          # Windows: .venv\Scripts\python -m alembic upgrade head
.venv/bin/python -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000

# Terminal 3: frontend
cd frontend
npm run dev
```

Do not run a plain `docker compose up` for development. Its `backend` service is set up for the emulator only, does not run the frontend or the migrations, and its image has no local embeddings. It uses `EMBED_PROVIDER=huggingface`, so it refuses to start without `HF_TOKEN` in `.env`.

Wait for `Application startup complete` in the backend window. The first start takes 20–60 seconds while PyTorch loads. Then:

1. Open <http://localhost:5173> and create an account.
2. Create a course and upload a PDF with selectable text. Scanned pages need OCR, and images are rejected.
3. The first upload downloads the embedding model: about 2.3 GB, a few minutes. After that, a few pages take seconds.
4. Ask a question in **Ask Parama-AI**, then try **Practice Quiz** and **Flashcards**.

Optional checks:

- <http://127.0.0.1:8000/health> should show `"database":"connected"`.
- To check embeddings, run `backend\.venv\Scripts\python.exe scripts\check_embeddings.py` (macOS: `backend/.venv/bin/python scripts/check_embeddings.py`). It should end with `RESULT: OK`.

To stop, close the backend and frontend windows (or press Ctrl+C), then run `docker compose stop`.

## 6. Common errors

| What you see | Cause | Fix |
|---|---|---|
| `failed to connect to the docker API at npipe:////./pipe/dockerDesktopLinuxEngine` (Windows) or `Cannot connect to the Docker daemon` (macOS) | Docker Desktop is not running. | Start Docker Desktop and wait for "Engine running". On Windows, if it never starts, run `wsl --update` in an admin terminal and restart Docker Desktop. |
| `Bind for 0.0.0.0:5433 failed: port is already allocated` | Another Postgres uses port 5433. | Stop it, or set `POSTGRES_PORT=5434` in your shell before `docker compose up` and change the port in `DATABASE_URL`. |
| `Conflict. The container name "/padhai-postgres" is already in use` | A container from an older copy of the project exists. | `docker rm -f padhai-postgres` (this removes the container, not its data volume). |
| Backend exits with `EMBED_PROVIDER=local needs the optional 'local-embeddings' extra` | The embedding packages are not installed. | Run the `uv pip install … local-embeddings` lines from step 3. |
| `Hugging Face embedding endpoint returned HTTP 402` | `.env` says `EMBED_PROVIDER=huggingface` and that account has no inference credits. | Use `EMBED_PROVIDER=local`. |
| Backend exits mentioning `GOOGLE_APPLICATION_CREDENTIALS` or "file does not exist" | Real-Firebase mode, but the key-file path is wrong or empty. | Use the full path to the JSON file, or switch to the emulator (4a). |
| Sign-in works but every page then fails with 401 / "Invalid token" | Frontend and backend use different Firebase projects, or the emulator is set on only one side. | `FIREBASE_PROJECT_ID` and `VITE_FIREBASE_PROJECT_ID` must be identical, and both emulator lines set or both empty. |
| Sign-in page cannot reach the emulator | The emulator is not started or still installing. | `docker compose up -d firebase-emulator`; wait about a minute; `docker logs padhai-firebase-emulator` should say "All emulators ready". |
| "No LLM provider API key configured" | No AI key in `.env`. | Add one key from step 4b and restart the backend. |
| "Image uploads (PNG, JPG…) are not supported yet" | Images need OCR, which is not built. | Upload a PDF with selectable text. |
| `alembic` error `connection refused`, or `/health` says `"database":"disconnected"` | Database not running, or wrong port in `DATABASE_URL`. | `docker compose up -d postgres`; use port 5433 for Docker. |
| `[vite] http proxy error … ECONNREFUSED 127.0.0.1:8000` | The backend is not running. | Check the backend window for errors and open <http://127.0.0.1:8000/health>. |
| `error: uv trampoline failed to canonicalize script path` (Windows) | `.venv` was copied or the folder was renamed. | Run tools through Python (`.venv\Scripts\python.exe -m uvicorn …`, `-m pytest`, `-m alembic`), or recreate the environment with `uv venv --python 3.11`. |
| Windows: "To support symlinks on Windows…" during the model download | Windows without Developer Mode. | Harmless; the model is copied instead of linked. |
| Windows: frontend tests say "No test suite found in file" | The terminal's path starts with a lowercase `c:\`. | `cd C:\path\to\PadhAi\frontend` with a capital `C:` and run `npm test` again. |
| Backend window shows nothing for a while after starting | PyTorch is loading. | Wait up to a minute for `Application startup complete`. |

## 7. Updating an existing setup

After pulling new code:

```bash
cd backend
uv pip install -e ".[dev,local-embeddings]"
.venv/bin/python -m alembic upgrade head      # Windows: .venv\Scripts\python -m alembic upgrade head
cd ../frontend
npm install
```

Documents uploaded before commit `ff5c861` (2026-12-12) may have wrong citation pages. Delete and upload them again.

## 8. Running the tests and evals

The tests need no keys, database or internet. They use fake AI and embedding components.

```bash
cd backend
.venv/bin/python -m pytest -q          # Windows: .venv\Scripts\python -m pytest -q
.venv/bin/ruff check . ../scripts      # Windows: .venv\Scripts\ruff check . ..\scripts
cd ../frontend
npm test            # vitest
npm run lint        # tsc --noEmit
npm run build       # tsc && vite build
```

Evaluation scripts, run from the repository root:

```bash
backend/.venv/bin/python scripts/eval_retrieval.py
backend/.venv/bin/python scripts/eval_router.py            # add --live to call a real model
backend/.venv/bin/python scripts/eval_nightly.py --budget 50
backend/.venv/bin/python scripts/check_embeddings.py
```

The Paper 1 scripts (`eval_paper1.py`, `analyse_paper1.py`) need Postgres, `EMBED_PROVIDER=local` and, for figures, `uv pip install -e ".[paper-eval]"` in `backend/`. See [EVALUATION.md](EVALUATION.md#7-paper-1-evaluation).

Read [EVALUATION.md](EVALUATION.md) before using any eval number. Several scripts use fake components, and their results are not quality measurements.
