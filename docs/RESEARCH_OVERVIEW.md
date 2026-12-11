# PadhAI — Research Overview

This document summarizes the pedagogical, retrieval, and human-computer interaction mechanisms implemented in PadhAI, along with the offline evaluation datasets and benchmarks in `eval/` and `scripts/`.

---

## 1. Hybrid Retrieval & Grounding Verification

- **Ingestion (`backend/app/ingestion/`):**
  - Native PDF pages with `>= 20` characters of extractable text bypass OCR via `pypdf`; scanned pages fall back to `DefaultIndraOCREngine` (`indra-ocr`).
  - Per-line OCR confidence below `OCR_MIN_LINE_CONF` (`0.80`) sets `low_conf=True`.
  - Heuristic prompt-injection scan (`injection_scan.py`) sets `injection_flag=True` without dropping legitimate study text, marking those chunks `untrusted="true"` inside `<study_material>` delimiters.
  - Chunks target 400–800 tokens (`chunker.py`) while preserving `page` and `heading_path`.
- **Embeddings & Search (`backend/app/ai/embedding/`, `backend/app/retrieval/`):**
  - Uses `BAAI/bge-m3` (`1024`-dim) stored in `halfvec(1024)` (HNSW cosine index) alongside PostgreSQL `tsvector` GIN full-text search.
  - `hybrid_search` fuses dense and lexical ranks with Reciprocal Rank Fusion (`k_rrf = 60`), strictly scoped by `user_id` and `course_id` in SQL.
  - Deterministic `check_sufficiency` gate blocks generation when neither fused RRF score (`>= 0.010` default) nor dense cosine similarity (`>= 0.28`) passes—after at most one `MODEL_FAST` keyword rewrite—returning a safe refusal with zero `MODEL_SMART` calls.
- **Output Guardrails (`backend/app/ai/guardrails/output_guard.py`):**
  - Validates `[doc p.N]` citations against retrieved chunk pages, strips raw URLs, Markdown links/images, and HTML tags, and falls back to `"I could not verify this answer against the source documents."` if cited pages are ungrounded.

---

## 2. Deterministic Learning Engine (`backend/app/learning/`)

1. **Mastery Scoring (`mastery.py`):**
   - Computes per-topic mastery in `[0.0, 1.0]` using exponential recency decay (`half_life_days = 7.0`) weighted by question difficulty (`easy=1.0`, `medium=1.5`, `hard=2.0`):
     $$w_i = \text{difficulty}_i \cdot 2^{-\text{days\_ago}_i / \text{half\_life}}, \quad \text{mastery} = \frac{\sum w_i \cdot \mathbb{I}[\text{correct}_i]}{\sum w_i}$$
2. **Weak-Topic Ranking (`weak_topics.py`):**
   - Ranks topics below threshold (`0.60`) by `urgency = (threshold - score) * relevance * (1 + 0.05 * min(days_unpracticed, 30))`.
3. **Spaced Repetition (`srs.py`):**
   - Implements deterministic SuperMemo-2 (SM-2) over `reps`, `interval_days`, `ease_factor` (floor `1.3`, default `2.5`), and `due_date`, behind `SRSState` / `SRSReviewResult` dataclasses so FSRS can be swapped in cleanly later.
4. **Roadmap Planning (`planner.py`):**
   - Schedules weakest topics first, enforces daily and total minute budgets (`hours_per_day * 60`), adapts review ratios and task sizes by learner level (`beginner` 30% review / 25m tasks, `intermediate` 20% / 40m, `advanced` 10% / 50m), and preserves completed items on `replan_roadmap`. (See [`ROADMAP_SPEC.md`](ROADMAP_SPEC.md).)

---

## 3. Client-Side Attention & Drowsiness Monitoring (`frontend/src/buddy/` & `workers/`)

- **Local Processing:** `SignalManager` captures `640x480` frames at ~8 FPS, transfers `ImageBitmap` to `face-signals.worker.ts` (running vendored `@mediapipe/tasks-vision ^1.2.3` `FaceLandmarker`), and immediately closes the bitmap. No images leave the browser.
- **Signal Extraction:** Combines `eyeBlinkLeft`, `eyeBlinkRight`, and `jawOpen` blendshapes with 6-point 3D Eye Aspect Ratio (`calculateEAR`) and Euler angles (`pitchDeg`, `yawDeg`, `rollDeg`) from the facial transformation matrix. Includes an offline `OffscreenCanvas` skin-tone presence fallback that fails closed (`eyeClosure=0`, `jawOpen=0`).
- **Calibration & Quality Gate:** `SessionCalibrator` builds a 15–20 s baseline (`>= 30` samples, `qualityScore >= 40`). If lighting or framing drops `qualityScore < 40`, `evaluateQualityGate` switches to `presence_only` and silences drowsiness alerts.
- **Dual Heuristic Scores:**
  - `DrowsinessDetector` (`0–100`): rolling 60 s weighted PERCLOS (60%) + closures `>= 1200 ms` (20%) + yawns `>= 1000 ms` (10%) + head nods (10%, disabled in `book_notes`), scaled by sensitivity (`0.75x / 1.0x / 1.25x`) and EMA-smoothed (`alpha = 0.15`).
  - `AttentionDetector` (`0–100`): EMA-smoothed (`alpha = 0.2`) from tab visibility, input recency, face presence, and head pose alignment.
- **Non-Diagnostic Guardrail:** Thresholds are non-clinical heuristics. All prompts use non-diagnostic phrasing ("you might be getting tired") and honor the 4-step nudge ladder and adaptive break cooldowns.

---

## 4. Evaluation Harness (`eval/` and `scripts/`)

| Script | Dataset | Metrics |
|---|---|---|
| `scripts/eval_retrieval.py` | `eval/retrieval_set.json` | Hit@3, Hit@5, Hit@8, Top-1 citation page accuracy, sufficiency gate precision/recall on unanswerable queries |
| `scripts/eval_router.py` | `eval/router_set.json` | Routing accuracy, deterministic rule hit rate, LLM call rate, confirmation-chip rate |
| `scripts/eval_nightly.py` | Both eval sets | Enforces regression thresholds (`router >= 0.85`, `hit@5 >= 0.80`, `groundedness >= 0.85`) under `--budget 50` in `.github/workflows/nightly-eval.yml` |
| `scripts/load_test.py` & `load_test_k6.js` | `/health` | Free-tier concurrency and p50/p95/p99 latency checks |
