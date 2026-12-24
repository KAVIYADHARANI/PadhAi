# PadhAI: operations

How to host PadhAI, what it costs, how to back up and restore the database, and how to handle keys, models, outages and cost alerts.
Nothing has been deployed yet. Every step here is a manual step for a person: automated agents do not deploy or run destructive commands.

---

## Contents

1. [What has to run](#1-what-has-to-run)
2. [Limits of the current code that affect hosting](#2-limits-of-the-current-code-that-affect-hosting)
3. [Hosting options and cost](#3-hosting-options-and-cost)
4. [Deploying option A, step by step](#4-deploying-option-a-step-by-step)
5. [Backup and restore](#5-backup-and-restore)
6. [Day-to-day tasks](#6-day-to-day-tasks)
7. [Before a public launch](#7-before-a-public-launch)

---

## 1. What has to run

| Part | What it is | Memory | Notes |
|---|---|---|---|
| Frontend | Static React build (`frontend/dist`) | n/a | Any static host. Firebase Hosting is configured (`firebase.json`). |
| Backend API | FastAPI + Uvicorn (`backend/Dockerfile`) | Not measured without local embeddings | Also runs document processing as a background task after the upload request returns. |
| Embeddings | BGE-M3, 1024 dimensions | **About 2.9 GB peak** in the backend process with local BGE-M3 on CPU (measured 2026-12-12) | Either inside the backend (local) or a separate hosted endpoint. |
| Database | PostgreSQL 16 + `vector` extension | Provider-managed | Migrations: `alembic upgrade head` (currently `014`). One backend process opens at most 50 connections (`backend/app/db/session.py`); check the plan's limit. |
| Auth | Firebase Authentication | n/a | The backend needs `FIREBASE_PROJECT_ID`. |
| AI models | OpenRouter / Groq / Cerebras / Google AI Studio | n/a | Free tiers or pay per use, per provider. |

Measured speed (local, AMD Ryzen AI 7 350, CPU only, 2026-12-12):

- About 3.3–3.5 s per PDF page for the first document in a fresh process. This includes loading the model.
- About 72 ms per sentence once the model is loaded.

Details: [EVALUATION.md](EVALUATION.md#22-embedding-check-valid).

## 2. Limits of the current code that affect hosting

Fix or accept these before a public deployment.

1. **Uploaded files are stored on local disk** (`STORAGE_BACKEND=local`).
   - S3/R2 is not built, and the backend refuses to start with `STORAGE_BACKEND=s3`.
   - On Cloud Run the disk is temporary, so an uploaded PDF disappears when the instance stops.
   - Chunks and embeddings are already in Postgres by then, so chat, quizzes and flashcards keep working. Only "reprocess document" fails for those files.
2. **Processing runs after the HTTP response.** On Cloud Run with request-based billing, the CPU is throttled outside requests, so processing can stall. Use **instance-based billing** (`--no-cpu-throttling`).
3. **The backend Docker image has no local embeddings.**
   - `backend/Dockerfile` installs `-e .` without the `[local-embeddings]` extra, so a container with `EMBED_PROVIDER=local` refuses to start.
   - Either use a hosted embedding endpoint (option A), or extend the Dockerfile to install CPU torch and the extra. That change is not done; the image would be about 1.5–2 GB.
4. **Hosted embeddings.**
   - `EMBED_PROVIDER=huggingface` posts `{"inputs": [...]}` to `HF_INFERENCE_URL`.
   - The shared Hugging Face Inference API returned **HTTP 402** on 2026-12-12 for an account without credits.
   - A dedicated Hugging Face Inference Endpoint running BGE-M3 should accept the same request. **This is untested.**
   - Whether OpenRouter or Groq serve BGE-M3 embeddings is **not verified**. Check any provider with `scripts/check_embeddings.py` before relying on it.
5. **Rate limits and AI quotas are stored in Postgres** (`rate_limit_events`, `llm_usage`), so they hold across several backend instances.
6. **Each AI provider is capped at 60 requests per minute in code**, per backend process. This is not read from settings.

## 3. Hosting options and cost

### Option A (recommended): Cloud Run backend + hosted embedding endpoint + Neon + Firebase Hosting

- **Backend:** Cloud Run, 1 vCPU, 1 GiB, instance-based billing, `min-instances 0`, `max-instances 2`.
- **Embeddings:** a Hugging Face Inference Endpoint running `BAAI/bge-m3` on CPU, with scale-to-zero. Set `EMBED_PROVIDER=huggingface`, `HF_INFERENCE_URL=<endpoint URL>`, and `HF_TOKEN` in Secret Manager.
- **Database:** Neon (Postgres with the `vector` extension).
- **Frontend:** Firebase Hosting.

### Option B: one bigger backend with local embeddings

- Cloud Run with **2 vCPU / 4 GiB** (the model peaks near 3 GB), instance-based billing.
- Needs the Dockerfile change from [limit 3](#2-limits-of-the-current-code-that-affect-hosting).
- Cold starts are slower: 20–60 s to import PyTorch, plus loading the model on first use.
- Simpler (no separate endpoint), but you pay for 4 GiB whenever an instance runs.

### Option C: one small VM (for example 2 vCPU / 4–8 GB)

- Run Postgres with `docker compose`, plus the backend and a static file server, on one machine.
- This is the cheapest predictable monthly cost. But you handle OS updates, TLS and backups ([§5](#5-backup-and-restore)) yourself.
- Prices vary by provider; not estimated here.

### Estimated monthly cost

Prices are from the providers' pages as seen on 2026-12-12 (Cloud Run: us-central1, tier 1). They change, so check them again before deciding.

| Item | Price used | Low-traffic estimate |
|---|---|---|
| Cloud Run, instance-based | $0.000018 per vCPU-second and $0.000002 per GiB-second. The first 240,000 vCPU-s and 450,000 GiB-s per month are free per billing account ([pricing](https://cloud.google.com/run/pricing)). | **Option A** (1 vCPU / 1 GiB, about 2 h/day): about 216,000 vCPU-s, within the free tier, so **about $0**. **Option B always on** (2 vCPU / 4 GiB, 24/7): (5.18M − 0.24M) × $0.000018 + (10.37M − 0.45M) × $0.000002 ≈ **$109/month**. Option B at about 2 h/day: about **$2–3/month**. |
| Hugging Face Inference Endpoint (CPU) | From $0.033/h (1 vCPU / 2 GB) to $0.536/h (16 vCPU / 32 GB), billed per minute. Not billed while scaled to zero ([pricing](https://huggingface.co/docs/inference-endpoints/en/pricing)). | BGE-M3 probably needs at least 4 GB of RAM, so a bigger instance than the cheapest. At about $0.07/h × 2 h/day ≈ **$4/month**, or ≈ **$50/month** if always on. Confirm the size BGE-M3 needs. |
| Neon Postgres | Free: 100 CU-hours of compute and 1 GB of storage per project. Launch plan: $0.106 per CU-hour and $0.35 per GB-month ([free-plan limits](https://neon.com/faqs/free-plan-limits-and-quotas)). | **$0** under 1 GB. Rough storage per chunk: 2 KB vector + up to about 3 KB text + index overhead ≈ 6–8 KB, so about 125,000+ chunks per GB. This is an estimate, not measured. |
| Firebase Hosting + Auth | The Spark (free) plan covers small apps. | **$0** at low traffic. |
| AI models | Per provider; free tiers have rate and quality limits. | **$0** on free tiers. `USER_DAILY_LLM_CALLS` caps each user. |

**Total at classroom scale (low traffic):**

- Option A: about **$0–5/month**, mostly the embedding endpoint.
- Option B kept always on (no cold starts): about **$110/month**.

## 4. Deploying option A, step by step

### Step 0: budget alert (do this first)

Go to [Google Cloud Billing](https://console.cloud.google.com/billing) → **Budgets & alerts** → **Create budget**.

- Scope it to the project.
- Set an amount (for example $10/month).
- Set alert thresholds at 50/90/100%, with email alerts.

### Step 1: database (Neon)

1. Create a project in the [Neon Console](https://console.neon.tech). Copy the connection string in `postgresql+psycopg://…?sslmode=require` form.
2. Run the migrations from your machine. This enables `vector` and creates all tables:
   ```bash
   cd backend
   DATABASE_URL="postgresql+psycopg://USER:PASSWORD@HOST/DB?sslmode=require" .venv/bin/python -m alembic upgrade head
   ```

### Step 2: embedding endpoint

1. In [Hugging Face Inference Endpoints](https://endpoints.huggingface.co/), create an endpoint for `BAAI/bge-m3` on CPU with scale-to-zero. Note its URL.
2. Locally, set `EMBED_PROVIDER=huggingface`, `HF_INFERENCE_URL=<endpoint URL>` and `HF_TOKEN=<token>`. Then run `scripts/check_embeddings.py`.
   - It must print `dims=[1024]` and `RESULT: OK`. **Do not deploy until it does.**

### Step 3: secrets

```bash
gcloud services enable secretmanager.googleapis.com run.googleapis.com cloudbuild.googleapis.com
printf %s "postgresql+psycopg://..."  | gcloud secrets create padhai-db-url   --data-file=-
printf %s "<groq key>"                | gcloud secrets create padhai-groq-key --data-file=-
printf %s "<hf token>"                | gcloud secrets create padhai-hf-token --data-file=-
# add other AI keys the same way
```

On Cloud Run, Firebase Admin uses the service's own identity (Application Default Credentials), so no key file is needed; leave `GOOGLE_APPLICATION_CREDENTIALS` unset. The service account must be allowed to verify tokens for the Firebase project. Check this with `/api/me` in step 6.

### Step 4: backend on Cloud Run

```bash
export PROJECT_ID=$(gcloud config get-value project) REGION=asia-south1
gcloud builds submit backend --tag gcr.io/$PROJECT_ID/padhai-backend:v0.2.0

gcloud run deploy padhai-backend \
  --image gcr.io/$PROJECT_ID/padhai-backend:v0.2.0 \
  --region $REGION --allow-unauthenticated \
  --min-instances 0 --max-instances 2 \
  --cpu 1 --memory 1Gi --no-cpu-throttling \
  --port 8000 \
  --set-env-vars "^@^FIREBASE_PROJECT_ID=<firebase project id>@EMBED_PROVIDER=huggingface@HF_INFERENCE_URL=<endpoint URL>@STORAGE_BACKEND=local@LLM_CHAIN=groq,openrouter,google,cerebras@USER_DAILY_LLM_CALLS=50@CORS_ORIGINS=[\"https://<project>.web.app\"]@SENTRY_ENVIRONMENT=production" \
  --set-secrets "DATABASE_URL=padhai-db-url:latest,GROQ_API_KEY=padhai-groq-key:latest,HF_TOKEN=padhai-hf-token:latest"
```

The `^@^` prefix makes `@` the separator, because `LLM_CHAIN` and `CORS_ORIGINS` contain commas.

The backend refuses to start if the embedding or storage settings are invalid. If the deploy fails health checks, read the service logs first.

### Step 5: frontend on Firebase Hosting

1. In the build environment, set `VITE_API_BASE_URL=<Cloud Run URL>` and the six `VITE_FIREBASE_*` values. Leave both `*_AUTH_EMULATOR_HOST` values empty.
2. Build and deploy:
   ```bash
   cd frontend && npm ci && npm run build && cd ..
   firebase deploy --only hosting
   ```
3. In Firebase Console → **Authentication → Settings → Authorized domains**, add the hosting domain.

### Step 6: verify

- [ ] `GET <backend>/health` returns `{"status":"ok","database":"connected",…}`.
- [ ] Sign-in works and `/api/me` returns 200.
- [ ] A small PDF reaches `ready`, and the log line `Document N processed successfully … (embed …s/page …)` appears.
- [ ] A chat answer shows `[doc p.N]` sources; a quiz and flashcards generate.
- [ ] `llm_usage` gains rows.
- [ ] Instances scale to 0 after inactivity, and the budget alert is active.

## 5. Backup and restore

Tested on 2026-12-12 against the local Docker container `padhai-postgres`. The backup was restored into a scratch database, and the restored copy matched exactly (Alembic revision and row counts). Commands are for PowerShell.

**Keep backups outside the repository.** They contain user data.

### 5.1 Back up (safe, read-only)

```powershell
$backupDir = "$env:USERPROFILE\PadhAI-backups"; New-Item -ItemType Directory -Force $backupDir | Out-Null
$file = Join-Path $backupDir ("padhai-{0}.dump" -f (Get-Date -Format "yyyyMMdd-HHmmss"))
docker exec padhai-postgres pg_dump -U padhai -d padhai -Fc -f /tmp/padhai.dump
docker cp padhai-postgres:/tmp/padhai.dump $file
docker exec padhai-postgres rm /tmp/padhai.dump
Get-Item $file
```

### 5.2 Restore into a scratch database first (always, to check a backup)

```powershell
$file   = "$env:USERPROFILE\PadhAI-backups\padhai-YYYYMMDD-HHMMSS.dump"   # pick the file
$target = "padhai_restore_test"
docker cp $file padhai-postgres:/tmp/restore.dump
docker exec padhai-postgres dropdb -U padhai --if-exists $target
docker exec padhai-postgres createdb -U padhai $target
docker exec padhai-postgres pg_restore -U padhai -d $target --no-owner --exit-on-error /tmp/restore.dump
docker exec padhai-postgres rm /tmp/restore.dump
docker exec padhai-postgres psql -U padhai -d $target -At -c "SELECT version_num FROM alembic_version; SELECT count(*) FROM users;"
docker exec padhai-postgres dropdb -U padhai $target    # clean up when done
```

### 5.3 Restore over the real database (destructive: replaces current data)

Stop the backend first and take a fresh backup (5.1). Then:

```powershell
$file = "$env:USERPROFILE\PadhAI-backups\padhai-YYYYMMDD-HHMMSS.dump"
docker cp $file padhai-postgres:/tmp/restore.dump
docker exec padhai-postgres pg_restore -U padhai -d padhai --clean --if-exists --no-owner --exit-on-error /tmp/restore.dump
docker exec padhai-postgres rm /tmp/restore.dump
```

- `--clean --if-exists` drops each object before recreating it.
- If the backup is from an older Alembic revision, run `alembic upgrade head` afterwards.

### 5.4 Hosted database (Neon)

- Neon keeps point-in-time history within its retention window.
- For your own copies, run `pg_dump -Fc` with the Neon connection string (`?sslmode=require`) from any machine with the Postgres client tools.
- Restoring a Neon backup: **not tested.**

## 6. Day-to-day tasks

### 6.1 Rotate keys

- **AI provider keys** (`OPENROUTER_API_KEY`, `GROQ_API_KEY`, `CEREBRAS_API_KEY`, `GOOGLE_API_KEY`):
  1. Create the new key in the provider's console.
  2. Update the secret and redeploy (or edit `.env` and restart locally).
  3. Send one chat question to check it works.
  4. Revoke the old key.

  Each of these settings may hold **several keys separated by commas**. Calls take turns through the keys, across requests; a retry after HTTP 429 uses the next key.
- **Firebase Admin key** (only where `GOOGLE_APPLICATION_CREDENTIALS` is used, for example locally):
  1. Firebase Console → Project settings → Service accounts → Generate new private key.
  2. Replace the file, and restart.
  3. Delete the old key in the console.

  On Cloud Run no key file is used.
- **`HF_TOKEN`:** create a new token on Hugging Face, update the secret, redeploy, run `scripts/check_embeddings.py`, then revoke the old token.

### 6.2 Change a model

`MODEL_SMART` and `MODEL_FAST` hold `provider:model` pairs separated by `|`, for example:

```env
MODEL_SMART=groq:openai/gpt-oss-120b|openrouter:meta-llama/llama-3.3-70b-instruct|google:gemini-pro-latest|cerebras:llama3.3-70b
MODEL_FAST=groq:openai/gpt-oss-20b|openrouter:meta-llama/llama-3.1-8b-instruct|google:gemini-flash-latest|cerebras:llama3.1-8b
```

These are the values in `.env.example`. The code defaults still name the shut-down `gemini-1.5-*` models ([PROJECT_CONTEXT.md §5](PROJECT_CONTEXT.md#5-ai-models-used)), so keep these two lines in `.env`.

1. Check that the new model exists and can return JSON at temperature 0.
2. Edit the setting and restart or redeploy.
3. Run `scripts/eval_router.py --live`, plus a few chat questions and one quiz.

### 6.3 Providers and outages

- Only four providers are built in: `openrouter`, `groq`, `cerebras`, `google` (`backend/app/ai/harness/gateway.py`). **Adding another provider needs a code change.** Listing it in `LLM_CHAIN` is not enough.
- **Automatic failover:**
  - Each call times out after 30 s (`LLM_TIMEOUT_S`) and is retried up to 2 times (`LLM_MAX_RETRIES`).
  - After **3** failures in a row, a provider is tried last for **30 s**: the other providers in `LLM_CHAIN` go first. All requests of one backend process share this.
- **Long outage:** reorder `LLM_CHAIN` to put a healthy provider first (for example `LLM_CHAIN=openrouter,groq,cerebras,google`), redeploy, then check `/health` and the logs.

### 6.4 Cost alerts

1. **Cloud Run:**
   - Check that `max-instances` is still 2: `gcloud run services update padhai-backend --max-instances=2`.
   - Look at the request logs for unusual spikes.
2. **Tighten the limits** if needed, through environment variables:
   - `USER_DAILY_LLM_CALLS`, default 150
   - `RATE_LIMIT_CHAT_RPM`, default 20
   - `RATE_LIMIT_GENERATE_RPM`, default 10
3. **Neon storage:**
   - Check chunk counts.
   - Deleting unused courses or documents removes their chunks.
   - Run `VACUUM ANALYZE` to reclaim space.
4. **AI credits:**
   - Check usage per provider in the `llm_usage` table, or in the provider's console.
   - Move a provider with free allowance left to the front of `LLM_CHAIN`.

### 6.5 Logs

The backend writes JSON logs to standard output:

- one line per request (method, route, status, `latency_ms`)
- one line per processed document (stage timings and seconds per page)

Message and document text are not logged.

## 7. Before a public launch

Formerly tracked in `docs/BRAND.md` (removed; see git history for the blank clearance tables).

- [ ] **Brand clearance (trademark, domains, social handles)** for the names "PadhAI" and "Parama-AI". Status: **not done.**
  - All checks were "Pending", and the `padhai.ai` domain is known to be taken by another service.
  - A sign-off section in the old `BRAND.md` said "Signed off for production deployment". That statement was **not true**: no clearance had been recorded. Whether any check was ever done is unknown; treat it as not done.
- [ ] **Native-speaker review of every buddy line** (`backend/app/persona/*/lines.json`). All lines are `reviewed_by: "pending"`. The project rule is never to ship unreviewed Tanglish.
- [ ] **Mascot artwork.** Parama-AI must be an original character, with no meme likeness. The current mascot is a placeholder drawing; the Rive artwork and its licence record do not exist yet.
- [ ] The privacy page (`frontend/src/pages/PrivacyPage.tsx`) matches what the app really does ([PROJECT_CONTEXT.md §6](PROJECT_CONTEXT.md#6-privacy)).
- [ ] The limits in [§2](#2-limits-of-the-current-code-that-affect-hosting) are fixed or accepted.
