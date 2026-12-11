# Deployment Guide: Google Cloud Run & Firebase Hosting

This document provides step-by-step instructions for deploying the backend API to **Google Cloud Run** and the frontend to **Firebase Hosting**.

> [!IMPORTANT]
> **Safety Rule**: Deployment commands in this document are to be executed by the operator. Automated agents do not run deployment or destructive commands directly.

---

## Architecture Overview

```text
       Users / Mobile Browsers
                 │
                 ▼
       ┌──────────────────┐
       │ Firebase Hosting │ (SPA Static Assets)
       └─────────┬────────┘
                 │ API calls (Bearer token)
                 ▼
       ┌──────────────────┐
       │ Google Cloud Run │ (FastAPI Backend, min 0, max 2 instances)
       └────┬────────┬────┘
            │        │
            ▼        ▼
   ┌─────────────┐ ┌──────────────────┐
   │ Neon DB     │ │ Cloudflare R2 /  │
   │ (pgvector)  │ │ Supabase Storage │
   └─────────────┘ └──────────────────┘
```

---

## Step 0: Set Google Cloud Billing Budget Alert (Mandatory)

Cloud Run automatically scales instances based on demand. To avoid surprise costs, set a budget alert **before** deploying:

1. Open the [Google Cloud Billing Console](https://console.cloud.google.com/billing).
2. Select your Billing Account -> **Budgets & alerts** -> **Create budget**.
3. **Scope**: Select your Google Cloud Project.
4. **Amount**: Set a target budget (e.g. `$10.00` or `$25.00` USD / month).
5. **Actions & Thresholds**: 50%, 90%, and 100%.
6. Enable email alerts to billing account administrators and click **Finish**.

---

## Step 1: External Services & Secrets Setup

### 1. Neon PostgreSQL with `pgvector`
1. Log in to [Neon Console](https://console.neon.tech) and create a project (`padhai-prod`) in your nearest region.
2. Copy the connection string using the synchronous `psycopg` driver (`postgresql+psycopg://...`):
   ```bash
   DATABASE_URL="postgresql+psycopg://user:password@ep-xyz.region.aws.neon.tech/neondb?sslmode=require"
   ```

### 2. Store Secrets in Google Secret Manager
```bash
gcloud services enable secretmanager.googleapis.com run.googleapis.com cloudbuild.googleapis.com

# Database URL secret
echo -n "postgresql+psycopg://user:password@ep-xyz.neon.tech/neondb?sslmode=require" | \
  gcloud secrets create padhai-db-url --data-file=-

# LLM Provider API keys
echo -n "sk-or-v1-..." | gcloud secrets create padhai-openrouter-key --data-file=-
echo -n "gsk_..." | gcloud secrets create padhai-groq-key --data-file=-
echo -n "csk_..." | gcloud secrets create padhai-cerebras-key --data-file=-
echo -n "AIzaSy..." | gcloud secrets create padhai-google-key --data-file=-

# Firebase Admin service account JSON (for non-ADC environments; on Cloud Run ADC works if IAM roles are granted)
gcloud secrets create FIREBASE_ADMIN_CREDENTIALS --data-file=path/to/service-account.json
```

---

## Step 2: Build & Deploy Backend API to Cloud Run

### 1. Build and push container using Cloud Build
From the repository root:
```bash
export PROJECT_ID=$(gcloud config get-value project)
export REGION="asia-south1"

gcloud builds submit backend \
  --tag gcr.io/$PROJECT_ID/padhai-backend:v0.1.0
```
*(For the OCR worker image, build `backend/Dockerfile.worker`, which pre-bakes Indra OCR weights into `/opt/indra_models`.)*

### 2. Deploy to Cloud Run
Deploy with strict instance caps (`--min-instances=0 --max-instances=2`):
```bash
gcloud run deploy padhai-backend \
  --image gcr.io/$PROJECT_ID/padhai-backend:v0.1.0 \
  --region $REGION \
  --platform managed \
  --allow-unauthenticated \
  --min-instances 0 \
  --max-instances 2 \
  --memory 512Mi \
  --cpu 1 \
  --port 8000 \
  --set-env-vars "SENTRY_ENVIRONMENT=production,LLM_CHAIN=groq,openrouter,cerebras,google,REQUEST_MAX_LLM_CALLS=6,USER_DAILY_LLM_CALLS=25,EMBED_PROVIDER=openrouter" \
  --set-secrets "DATABASE_URL=padhai-db-url:latest,OPENROUTER_API_KEY=padhai-openrouter-key:latest,GROQ_API_KEY=padhai-groq-key:latest,CEREBRAS_API_KEY=padhai-cerebras-key:latest,GOOGLE_API_KEY=padhai-google-key:latest"
```
> Note: On a `512Mi` Cloud Run container, use hosted embeddings (`EMBED_PROVIDER=openrouter` or `groq`) rather than loading local `BAAI/bge-m3` PyTorch weights in-memory. Also set `CORS_ORIGINS` to include your deployed Firebase Hosting origin.

### 3. Verify Backend Deployment
```bash
export BACKEND_URL=$(gcloud run services describe padhai-backend --region $REGION --format='value(status.url)')
curl -s "${BACKEND_URL}/health"
# Expected output: {"status":"ok","database":"connected","product":"PadhAI","mascot":"Parama-AI"}
```

---

## Step 3: Run Database Migrations

```bash
cd backend
DATABASE_URL="postgresql+psycopg://user:password@ep-xyz.neon.tech/neondb?sslmode=require" \
  uv run alembic upgrade head
```

---

## Step 4: Deploy Frontend to Firebase Hosting

1. Set the production `VITE_*` variables (`VITE_API_BASE_URL`, `VITE_FIREBASE_*`) in your root `.env` or CI build environment (never commit `.env` or secret files).
2. Build and deploy using root [`firebase.json`](../firebase.json):
```bash
cd frontend
npm ci
npm run build
cd ..

firebase deploy --only hosting
```

---

## Step 5: Add Deployed Domain to Firebase Authorized Domains

1. Open [Firebase Console](https://console.firebase.google.com) -> **Authentication** -> **Settings** -> **Authorized domains**.
2. Add your deployed frontend domain (e.g. `<project>.web.app` or custom domain).

---

## Step 6: Post-Deploy Verification Checklist

- [ ] `/health` returns HTTP 200 with `"status": "ok"` and `"database": "connected"`.
- [ ] Login screen renders with configured `PRODUCT_NAME` brand title.
- [ ] Sign in with Google or Email/Password succeeds and `/api/me` returns 200.
- [ ] Creating a course and uploading a PDF transitions document status (`queued` -> `processing` -> `ready`).
- [ ] Cloud Run scales down to `0` instances after inactivity.
