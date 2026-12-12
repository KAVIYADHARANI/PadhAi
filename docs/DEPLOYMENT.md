# Deployment Guide

How to host PadhAI: the options, how much memory each part needs, what it is likely to cost, and the limits of the current code. Nothing here has been deployed yet; every step is a manual operator step.

> [!IMPORTANT]
> **Safety rule:** the operator runs the deployment commands. Automated agents do not deploy or run destructive commands.

---

## 1. What has to run

| Part | What it is | Memory measured locally | Notes |
|---|---|---|---|
| Frontend | Static React build (`frontend/dist`) | n/a | Any static host; Firebase Hosting is configured (`firebase.json`). |
| Backend API | FastAPI + Uvicorn (`backend/Dockerfile`) | about 300–500 MB without local embeddings (not measured separately) | Also runs document ingestion as an in-process background task after the upload request returns. |
| Embeddings | BGE-M3, 1024-dim | **about 2.9 GB peak** in the backend process with local BGE-M3 on CPU (`scripts/check_embeddings.py`, 2026-12-12) | Either inside the backend (local) or as a separate hosted endpoint. |
| Database | PostgreSQL 16 + `pgvector` | Provider-managed | Tables include `halfvec(1024)` vectors. Migrations: `alembic upgrade head` (currently `010`). |
| Auth | Firebase Authentication | n/a | Backend verifies ID tokens; needs `FIREBASE_PROJECT_ID`. |
| LLMs | Groq / OpenRouter / Google AI Studio / Cerebras APIs | n/a | Pay-per-use or free tiers, per provider. |

Measured speed (local, Ryzen AI 7 350, CPU only): about 3.5 s per PDF page for the first document in a fresh process (this includes loading the model). Once loaded, about 72 ms per sentence.

## 2. Limits of the current code that affect hosting

Fix or accept these before a public deployment:

1. **Uploaded files are stored on local disk** (`STORAGE_BACKEND=local`). S3/R2 is not implemented, and the backend refuses to start with `STORAGE_BACKEND=s3`. On Cloud Run the disk is temporary: an uploaded PDF disappears when the instance stops. Chunks and embeddings are already in Postgres by then, so chat, quizzes and flashcards keep working, but "reprocess document" will fail for those files.
2. **Ingestion runs after the HTTP response.** On Cloud Run with the default request-based billing, CPU is throttled outside requests, so ingestion can stall. Use **instance-based billing** (`--no-cpu-throttling`) for the backend.
3. **The backend Docker image does not include local embeddings.** `backend/Dockerfile` installs `-e .` without the `[local-embeddings]` extra. So a container started with `EMBED_PROVIDER=local` will refuse to start, with a clear error. Use a hosted embedding endpoint (option A below), or extend the Dockerfile to install CPU torch plus the extra (not done; that would make an image of about 1.5–2 GB).
4. **Hosted embeddings:** the backend supports `EMBED_PROVIDER=huggingface`, which posts `{"inputs": [...]}` to `HF_INFERENCE_URL`. The shared Hugging Face Inference API returned **HTTP 402** on 2026-12-12 for an account without credits. A dedicated Hugging Face Inference Endpoint running BGE-M3 should accept the same request format, but **this is untested**. Whether OpenRouter or Groq serve BGE-M3 embeddings is **unverified**: do not rely on `EMBED_PROVIDER=openrouter|groq` until you have checked with `scripts/check_embeddings.py`.
5. **Rate limits and quotas are stored in Postgres** (`rate_limit_events`, `llm_usage`), so they hold across several backend instances.

## 3. Hosting options

### Option A (recommended): Cloud Run backend + hosted embedding endpoint + Neon + Firebase Hosting

- **Backend:** Cloud Run, 1 vCPU, 1 GiB, instance-based billing, `min-instances 0`, `max-instances 2`.
- **Embeddings:** a Hugging Face Inference Endpoint running `BAAI/bge-m3` on CPU, with scale-to-zero enabled. Set `EMBED_PROVIDER=huggingface`, set `HF_INFERENCE_URL` to the endpoint URL, and put `HF_TOKEN` in Secret Manager.
- **Database:** Neon (Postgres with the `vector` extension).
- **Frontend:** Firebase Hosting.

### Option B: everything in one bigger backend (local embeddings)

- Cloud Run with **2 vCPU / 4 GiB** (the model peaks near 3 GB), instance-based billing.
- Needs the Dockerfile change from limit 3.
- Cold starts take longer: about 20–60 s to import PyTorch, plus model load on first use.
- Simpler (no separate endpoint), but you pay for 4 GiB whenever an instance is running.

### Option C: one small VM (e.g. 2 vCPU / 4–8 GB)

Run `docker compose` (Postgres) plus the backend and a static file server on one machine. This is the cheapest predictable monthly cost, but you are responsible for OS updates, TLS and backups (see `docs/RUNBOOK.md` §6). Prices vary by provider; not estimated here.

## 4. Estimated monthly cost (check the live price pages)

Prices are from the providers' pages as seen on 2026-12-12 (Cloud Run: us-central1 tier 1). They change, so recheck them before deciding.

| Item | Price used | Low-traffic estimate |
|---|---|---|
| Cloud Run, instance-based | $0.000018 per vCPU-second, $0.000002 per GiB-second; first 240,000 vCPU-s and 450,000 GiB-s free per month per billing account ([pricing](https://cloud.google.com/run/pricing)) | **Option A** (1 vCPU / 1 GiB, about 2 h/day of instances): about 216,000 vCPU-s, within the free tier, so **about $0**. **Option B always-on** (2 vCPU / 4 GiB, 24/7): about (5.18M − 0.24M) × $0.000018 + (10.37M − 0.45M) × $0.000002 ≈ **$109/month**. Option B at about 2 h/day: about **$2–3/month**. |
| Hugging Face Inference Endpoint (CPU) | from $0.033/h (AWS, 1 vCPU / 2 GB) to $0.536/h (16 vCPU / 32 GB), billed per minute; not billed while scaled to zero ([pricing](https://huggingface.co/docs/inference-endpoints/en/pricing)) | BGE-M3 probably needs at least 4 GB of RAM, which means a larger instance than the cheapest. At about $0.07/h × 2 h/day ≈ **$4/month**, or ≈ **$50/month** if always on. Confirm the instance size BGE-M3 needs. |
| Neon Postgres | Free: 100 CU-hours compute and 1 GB storage per project, suspended (not billed) beyond that; Launch plan $0.106 per CU-hour and $0.35 per GB-month ([free-plan limits](https://neon.com/faqs/free-plan-limits-and-quotas)) | **$0** while under 1 GB. Rough storage per chunk: 2 KB vector + up to about 3 KB text + index overhead ≈ 6–8 KB. That is about 125,000+ chunks (several thousand PDF pages) per GB; this is an estimate, not measured. |
| Firebase Hosting + Auth | Spark (free) plan covers small apps | **$0** at low traffic. |
| LLM APIs | Per provider; free tiers exist with rate limits | **$0** on free tiers, which have rate and quality limits. `USER_DAILY_LLM_CALLS` caps each user. |

**Total at classroom scale (low traffic):** Option A comes to about **$0–5/month**, mostly the embedding endpoint. Option B kept always on (no cold starts) is about **$110/month**.

Set a billing budget alert before deploying anything (step 0).

## 5. Steps (Option A)

### Step 0: Budget alert (mandatory)

[Google Cloud Billing](https://console.cloud.google.com/billing) → **Budgets & alerts** → **Create budget**. Scope it to the project, set an amount (e.g. $10/month) and thresholds at 50/90/100%, with email alerts.

### Step 1: Database (Neon)

1. Create a project in the [Neon Console](https://console.neon.tech) and copy the connection string in `postgresql+psycopg://…?sslmode=require` form.
2. Run the migrations from your machine (this enables `vector` and creates all tables):
   ```bash
   cd backend
   DATABASE_URL="postgresql+psycopg://USER:PASSWORD@HOST/DB?sslmode=require" .venv/bin/python -m alembic upgrade head
   ```

### Step 2: Embedding endpoint

1. In [Hugging Face Inference Endpoints](https://endpoints.huggingface.co/), create an endpoint for `BAAI/bge-m3` on CPU with scale-to-zero, and note its URL.
2. Locally, set `EMBED_PROVIDER=huggingface`, `HF_INFERENCE_URL=<endpoint URL>` and `HF_TOKEN=<token>`, then run `scripts/check_embeddings.py`. It must print `dims=[1024]` and `RESULT: OK`. **Do not deploy until it does.**

### Step 3: Secrets

```bash
gcloud services enable secretmanager.googleapis.com run.googleapis.com cloudbuild.googleapis.com
printf %s "postgresql+psycopg://..."  | gcloud secrets create padhai-db-url   --data-file=-
printf %s "<groq key>"                | gcloud secrets create padhai-groq-key --data-file=-
printf %s "<hf token>"                | gcloud secrets create padhai-hf-token --data-file=-
# add other LLM keys the same way
```

On Cloud Run, Firebase Admin uses the service's own identity (ADC), so no key file is needed. The service account needs permission to verify tokens for the Firebase project; verify this with the `/api/me` check in step 6.

### Step 4: Backend on Cloud Run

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

The backend refuses to start if the embedding or storage configuration is invalid. If the deploy fails health checks, read the service logs first.

### Step 5: Frontend on Firebase Hosting

1. Set `VITE_API_BASE_URL=<Cloud Run URL>` and the six `VITE_FIREBASE_*` values in the build environment. Leave both `*_AUTH_EMULATOR_HOST` values empty.
2. Build and deploy:
   ```bash
   cd frontend && npm ci && npm run build && cd ..
   firebase deploy --only hosting
   ```
3. In Firebase Console → **Authentication → Settings → Authorized domains**, add the hosting domain.

### Step 6: Verify

- [ ] `GET <backend>/health` returns `{"status":"ok","database":"connected",…}`.
- [ ] Sign-in works and `/api/me` returns 200.
- [ ] Uploading a small PDF reaches `ready`; the backend log line `Document N processed successfully … (embed …s/page …)` appears.
- [ ] A chat answer cites `[doc p.N]`; a quiz and flashcards generate.
- [ ] `llm_usage` gains rows, and the rate limits reply 429 after the configured requests per minute.
- [ ] Instances scale to 0 after inactivity, and the budget alert is active.

### Backups

Neon keeps point-in-time history within its retention window. For your own copies, see `docs/RUNBOOK.md` §6 (local Docker procedure; for Neon use `pg_dump` with the Neon URL).
