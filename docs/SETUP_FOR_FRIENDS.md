# Running PadhAI on your own laptop

This guide takes you from a fresh laptop to a working PadhAI in your browser. It was tested by following it from a clean clone into an empty database. Plan for about 30–45 minutes, most of it downloads.

## 1. What you need

| | Minimum | Notes |
|---|---|---|
| OS | Windows 10/11 or macOS 13+ | Linux works with the macOS commands. |
| RAM | 8 GB (16 GB comfortable) | The embedding model uses about 3 GB while running. |
| Disk | 10 GB free | PyTorch and the BGE-M3 model are about 5 GB together. |
| Internet | Needed for setup | Plus at least one free LLM API key (step 4). |

Install these first:

1. **Git**: <https://git-scm.com/downloads>
2. **Python 3.11** and **uv** (the Python package manager this project uses): <https://docs.astral.sh/uv/getting-started/installation/>. `uv` can install Python for you; the `uv venv --python 3.11` step below downloads it if it is missing.
3. **Node.js 20 or newer**: <https://nodejs.org/> (LTS).
4. **Docker Desktop**: <https://www.docker.com/products/docker-desktop/>. It runs the database. On Windows it needs WSL 2; the installer offers to set it up.

Check them in a new terminal:

```bash
git --version
uv --version
node --version     # v20 or newer
docker --version
```

## 2. Get the code

```bash
git clone <repository URL>
cd PadhAi
git checkout <branch name you were given>
```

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

The CPU-only PyTorch line on Windows avoids a much larger GPU download; you do not need a graphics card. `npm install` may print `allow-scripts` warnings about `esbuild` and `protobufjs`; you can ignore them.

## 4. Configure `.env`

Copy the template into the **repository root** (not into `backend/` or `frontend/`):

```powershell
copy .env.example .env      # Windows
```
```bash
cp .env.example .env        # macOS
```

Open `.env` in an editor. Every key has a comment saying whether it is required and where to get it. You need to make two decisions.

### 4a. Sign-in: emulator or real Firebase

**Option 1: Firebase emulator (recommended for trying the app).** No Google account or key files. Sign-ups exist only on your laptop. Set these four lines and leave the other Firebase values empty:

```ini
FIREBASE_PROJECT_ID=demo-padhai
FIREBASE_AUTH_EMULATOR_HOST=localhost:9099
VITE_FIREBASE_PROJECT_ID=demo-padhai
VITE_FIREBASE_AUTH_EMULATOR_HOST=localhost:9099
```

Both project IDs must be exactly `demo-padhai`.

**Option 2: Your own Firebase project** (Google sign-in, accounts that persist).

1. Go to <https://console.firebase.google.com/>, then **Add project** (Google Analytics is not needed).
2. **Build → Authentication → Get started**, then enable **Email/Password** (and **Google** if you want it).
3. **Project settings (gear) → General → Your apps → Web (`</>`)**: register an app. Copy the six config values into `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`. These are public identifiers, not passwords.
4. Set `FIREBASE_PROJECT_ID` to the same project ID.
5. **Project settings → Service accounts → Generate new private key**. Save the JSON file **outside** the project folder, for example in `Documents/keys/`. Put its full path in `GOOGLE_APPLICATION_CREDENTIALS`. Treat this file like a password: never commit it or send it to anyone.
6. Leave both `*_AUTH_EMULATOR_HOST` lines empty.

### 4b. An LLM key (required for chat, quizzes and flashcards)

Get at least one free key and paste it after the `=`:

| Key | Where |
|---|---|
| `GROQ_API_KEY` | <https://console.groq.com/keys> |
| `OPENROUTER_API_KEY` | <https://openrouter.ai/keys> |
| `GOOGLE_API_KEY` | <https://aistudio.google.com/app/apikey> |
| `CEREBRAS_API_KEY` | <https://cloud.cerebras.ai/> |

Without a key the app still starts and uploads work, but asking a question or making a quiz shows "No LLM provider API key configured".

Leave everything else as it is. Embeddings run locally with no key.

## 5. First run

**Windows: one command.** It starts Docker Desktop if needed, then the database, migrations, backend and frontend:

```powershell
.\start_dev.ps1
```

If you chose the emulator, also start it once (the first start takes about a minute):

```powershell
docker compose up -d firebase-emulator
```

**macOS (or Windows, manually):** use three terminals.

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

Wait for `Application startup complete` in the backend window; the first start takes 20–60 seconds. Then:

1. Open <http://localhost:5173> and create an account.
2. Create a course and upload a PDF that has selectable text. Scanned images are not supported yet.
3. The first upload downloads the embedding model (about 2.3 GB, a few minutes). After that, a few pages take seconds.
4. Ask a question in **Ask Parama-AI**, then try **Practice Quiz** and **Flashcards**.

Optional checks: <http://127.0.0.1:8000/health> should show `"database":"connected"`. To check embeddings, run `backend/.venv/bin/python scripts/check_embeddings.py` (Windows: `backend\.venv\Scripts\python.exe scripts\check_embeddings.py`). It should end with `RESULT: OK`.

To stop: close the backend and frontend windows (or press Ctrl+C), then `docker compose stop`.

## 6. Common errors

| What you see | Cause | Fix |
|---|---|---|
| `failed to connect to the docker API at npipe:////./pipe/dockerDesktopLinuxEngine` (Windows) or `Cannot connect to the Docker daemon` (macOS) | Docker Desktop is not running. | Start Docker Desktop and wait for "Engine running", then retry. On Windows, if it never starts, run `wsl --update` in an admin terminal and restart Docker Desktop. |
| `Bind for 0.0.0.0:5433 failed: port is already allocated` | Another Postgres uses port 5433. | Stop it, or set `POSTGRES_PORT=5434` in your shell before `docker compose up` and change the port in `DATABASE_URL`. |
| `Conflict. The container name "/padhai-postgres" is already in use` | A container from an older copy of the project exists. | `docker rm -f padhai-postgres` (this deletes that container, not its data volume). |
| Backend exits with `EMBED_PROVIDER=local needs the optional 'local-embeddings' extra` | The embeddings packages were not installed. | Run the `uv pip install ... local-embeddings` lines from step 3. |
| `Hugging Face embedding endpoint returned HTTP 402` | `.env` says `EMBED_PROVIDER=huggingface` and that account has no inference credits. | Use `EMBED_PROVIDER=local` (the default). |
| Backend exits mentioning `GOOGLE_APPLICATION_CREDENTIALS` or "could not find credentials" | Real-Firebase mode, but the key-file path is wrong or empty. | Use the full path to the JSON file, or switch to the emulator (4a). |
| Sign-in works but every page then fails with 401 / "Invalid token" | Frontend and backend use different Firebase projects. | `FIREBASE_PROJECT_ID` and `VITE_FIREBASE_PROJECT_ID` must be identical (`demo-padhai` for the emulator). |
| Sign-in page cannot reach the emulator | Emulator not started or still installing. | `docker compose up -d firebase-emulator`; wait about a minute; `docker logs padhai-firebase-emulator` should say "All emulators ready". |
| "No LLM provider API key configured" | No LLM key in `.env`. | Add one key from step 4b and restart the backend. |
| "Image uploads (PNG, JPG…) are not supported yet" | Images need OCR, which is not set up. | Upload a PDF with selectable text. |
| `alembic` error `connection refused` | Database not running, or wrong port in `DATABASE_URL`. | `docker compose up -d postgres`, then retry. |
| Windows: "To support symlinks on Windows…" warning during the model download | Windows without Developer Mode. | Harmless; the model is copied instead of linked and uses a bit more disk. |
| Windows: frontend tests say "No test suite found in file" | The terminal's path starts with a lowercase `c:\`. | `cd C:\path\to\PadhAi\frontend` with a capital `C:` and run `npm test` again. |
| Backend window shows nothing for a while after starting | PyTorch is loading. | Wait up to a minute for `Application startup complete`. |

## 7. Running the tests (optional)

```bash
cd backend
.venv/bin/python -m pytest -q          # Windows: .venv\Scripts\python -m pytest -q
.venv/bin/ruff check .
cd ../frontend
npm test
npm run lint
npm run build
```

The tests need no keys, database or internet. They use fake LLM and embedding components.
