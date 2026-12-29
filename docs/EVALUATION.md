# PadhAI: evaluation evidence

This file lists every evaluation script and dataset, and every result that was actually measured, with date, setup and commit.
Results that used fake components, or that the 2026-12-12 citation fix changes, are marked **INVALID** and must not be cited in a paper.

How the measured parts work is explained in [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md#4-methods-in-detail).

---

## Contents

1. [Tests passed](#1-tests-passed) (does the code do what it says?)
2. [Quality measured](#2-quality-measured) (how well does it work?)
3. [Browser run, 2026-12-12](#3-browser-run-2026-12-12)
4. [Not measured](#4-not-measured)
5. [What is still missing for a paper](#5-what-is-still-missing-for-a-paper)
6. [Scripts and datasets](#6-scripts-and-datasets)
7. [Paper 1 evaluation](#7-paper-1-evaluation)
8. [Paper 2 tools](#8-paper-2-tools)

Saved result files live in `eval/results/`. That folder is ignored by git, so the files exist only on the machine that ran them. The numbers below are copied from those files.

---

## 1. Tests passed

These show the code works as written. **They are not quality measurements.** They use `FakeLLM`, `FakeEmbedder`, SQLite and mocked sign-in, with no network.

| Date | Commit | Suite | Result |
|---|---|---|---|
| 2026-12-12 | `12cc0e5` | Backend `pytest` | 295 passed |
| 2026-12-12 | `12cc0e5` | Backend `ruff check` (backend and `scripts/`) | clean |
| 2026-12-12 | `12cc0e5` | Frontend `vitest` | 164 passed (27 files) |
| 2026-12-12 | `12cc0e5` | Frontend `tsc --noEmit`, `vite build` | clean, builds |
| 2026-12-12 | `daff99b` branch state | Clean clone on an empty Postgres (pgvector), emulator sign-in | All 9 migrations applied (`010` added later), backend started, sign-up and signed-in calls worked, a 3-page PDF reached `ready` in 12 s |
| 2026-12-12 | `d435cd7` | Backup and restore into a scratch database | Alembic revision and row counts matched |
| 2026-12-24 | `90ba987` | Backend `pytest`; `ruff check` (backend and `scripts/`) | 410 passed; clean |
| 2026-12-24 | `90ba987` | Frontend `vitest`; `tsc && vite build` | 176 passed; builds |
| 2026-12-24 | `90ba987` | Parallel requests on Postgres with a scripted fake AI (no browser) | Four roadmap clicks saved one plan, also while an upload was open; eight first buddy requests all gave 200; re-extracted topics were still there after the request |
| 2026-12-24 | `c501f86` | Backend `pytest`; `ruff check` (backend and `scripts/`) | 423 passed; clean |
| 2026-12-24 | `c501f86` | Frontend `vitest`; `tsc && vite build` | 178 passed; builds |
| 2026-12-24 | `2053404` | Backend `pytest`; `ruff check`; frontend `vitest`; build | 437 passed; clean; 179 passed; builds |

Notable test groups:

- **Red-team suite.** Injection, link stripping and distress routing (`backend/tests/redteam/test_redteam.py`, `backend/tests/test_tutor_graph.py`).
- **Brand lint.** `backend/tests/test_brand_lint.py`.
- **Regression tests for the two citation fixes.**
  - `test_chunker_never_merges_pages_so_citations_stay_exact` (`ff5c861`)
  - `test_model_decline_has_no_citations_and_is_insufficient` (`12cc0e5`)

---

## 2. Quality measured

### 2.1 Retrieval evaluation: INVALID

Script: `scripts/eval_retrieval.py`. Dataset: `eval/retrieval_set.json`.

| Date (UTC) | Commit | Threshold | Hit@3 | Hit@5 | Hit@8 | Top-1 page | Refusal on unanswerable | Gate P / R |
|---|---|---|---|---|---|---|---|---|
| 2026-10-24 15:35 | working tree just before `fa4aef4` | 0.015 | 95% | 100% | 100% | 50% | 0% (0/10) | 66.7% / 100% |
| 2026-10-24 15:37 | same | 0.015 | 100% | 100% | 100% | 80% | 60% (6/10) | 83.3% / 100% |
| 2026-10-24 15:38 | same | 0.020 | 100% | 100% | 100% | 80% | 90% (9/10) | 66.7% / 10% |

**Why INVALID:**

1. The script always uses `FakeEmbedder` ([eval_retrieval.py:174](../scripts/eval_retrieval.py#L174)). Its vectors are hash values with no meaning, so only the keyword half of the search was really tested.
2. The "documents" are 5 short paragraphs written inside the script, one per page. This is not a real course.
3. It runs on SQLite, not Postgres and pgvector.
4. The sufficiency gate code and search code have changed since (for example, the 0.28 dense-similarity rule and the default threshold).

The page numbers in this eval come from the seeded paragraphs, not from the chunker. So the chunker citation fix does not change these numbers; reason 1 alone makes them invalid.

### 2.2 Embedding check: valid

Script: `scripts/check_embeddings.py`.

| Date | Commit | Setup | Result |
|---|---|---|---|
| 2026-12-12 | `3ed2d57` | Local BGE-M3, revision `5617a9f6…`, CPU only (AMD Ryzen AI 7 350, 24 GB RAM, Windows 11), torch 2.15.0+cpu, sentence-transformers 6.3.0 | 1024 dimensions, L2-normalised. Related English/Tanglish pairs: cosine 0.741–0.851. Unrelated pairs: at most 0.518. About 72 ms per sentence once loaded. Peak RAM about 2.9 GB (2,857 MB). First run 446 s, including the model download. |

This is a **sanity check**, not a benchmark. It uses a handful of sentence pairs written in the script. It shows that the embedder works and separates related from unrelated text. It does **not** measure retrieval quality.

### 2.3 Router evaluation: partly valid

Script: `scripts/eval_router.py`. Dataset: `eval/router_set.json`.

| Date (UTC) | Commit | Mode | Accuracy | Rule hits | LLM calls |
|---|---|---|---|---|---|
| 2026-10-26 20:44 | working tree just before `4edb09d` | Unknown (not saved in the file) | 91.4% (32/35) | 30/35 | 5/35 |
| 2026-10-26 20:45 | same | Unknown | 97.1% (34/35) | 30/35 | 5/35 |
| 2026-10-26 20:45 | same | Unknown | 100% (35/35) | 30/35 | 5/35 |
| 2026-10-26 22:26 | same | Unknown | 100% (35/35) | 30/35 | 5/35 |
| 2026-12-12 12:59 (3 runs) | `279c25f`, before and after the `e87f0d4` lint change | Fake gateway (default) | 100% (35/35) | 30/35 | 5/35 |

**What is valid:** the **rule-based** routing. 30 of the 35 messages were routed by fixed rules, and all 30 were correct in every run.

**What is INVALID:** the 5 "LLM" decisions in fake mode. The fake gateway is scripted to return each message's **expected** answer ([eval_router.py:42–83](../scripts/eval_router.py#L42-L83)), so those cases are correct by construction. A `--live` run would test the real model. Whether any run above was live is unknown, so none of the October runs can be used as evidence about the model.

The dataset is 35 messages (8 tutor, 7 quiz, 7 flashcards, 7 insights, 6 roadmap). It was **generated by an AI model (Gemini)**, not written by people, and it has not been reviewed. Do not use it for a paper; a new dataset written by people is needed ([§5](#5-what-is-still-missing-for-a-paper)).

### 2.4 Nightly evaluation: INVALID

Script: `scripts/eval_nightly.py`. **Removed**, with its GitHub workflow, because its result was never valid. It is in git history up to commit `0e0b5ac`.

| Date (UTC) | Commit | Router | Retrieval Hit@5 | "Groundedness" | Status |
|---|---|---|---|---|---|
| 2026-12-11 08:38 | working tree on `7856920` (before `37f95ba`) | 100% (35/35) | 100% (20/20) | 1.0 | PASSED |

**Why INVALID:**

1. Retrieval used `FakeEmbedder`.
2. The router part always used the scripted fake gateway, even though the workflow passed real keys. So it made **no** real AI calls, despite the `--budget` option.
3. The "groundedness" test called the sufficiency function on two hand-made scores (0.88 and 0.15 against a 0.45 threshold). It did not run the tutor, and it did not measure groundedness.

### 2.5 Load test: not measured

Scripts: `scripts/load_test.py`, `scripts/load_test_k6.js`. These hit only `GET /health`. **No saved results**, so: not measured.

---

## 3. Browser run, 2026-12-12

**Setup:**

- Code at commit `d435cd7`.
- Real Firebase sign-in in the browser, local Postgres with pgvector, local BGE-M3 on CPU, OpenRouter (Llama 3.3 70B smart, Llama 3.1 8B fast).
- One 3-page PDF of study notes (photosynthesis and processor pipelines).
- One person clicked; times come from the backend logs.

| Step | Result | Time |
|---|---|---|
| Upload and process (3 pages) | Ready, 1 chunk, topics grouped by the LLM | 11.5 s total (embedding 9.8 s = 3.27 s/page, including the first model load) |
| Question 1: "What is photosynthesis?" | Correct answer | 1.98 s |
| Question 2: "Explain the main stages of photosynthesis" | Correct answer | 2.32 s |
| Question 3: "What does the PDF say about pipelines?" | Correct answer | 2.25 s |
| Question 4 (Tanglish): "Photosynthesis na enna? Simple ah sollu" | Correct answer | 38.9 s (router 0.58 s; the rest was the answer call; cause unknown, not investigated) |
| Question 5 (off-notes): "Who won the 2011 cricket world cup?" | Declined: "the uploaded materials do not cover…" | 5.06 s |
| Quiz | 5 questions generated, 5 attempts saved | 13.7 s to generate |
| AI usage tracking | 11 calls logged in `llm_usage` (smart: 6 calls, 8,354 tokens in, 2,116 out; fast: 5 calls, 3,061 in, 382 out) | — |
| Backend peak RAM | 2,042 MB | — |

**INVALID parts:**

- **Citation page accuracy.** The PDF became a single chunk labelled page 3, so every citation said "p.3", even for page-1 text. Fixed in `ff5c861`. Not re-run since.
- **Refusal handling.** The cricket decline still showed a `[doc p.3]` source and was stored as "sufficient". Fixed in `12cc0e5`. Not re-run since.

**Finding: the sufficiency check never blocks.**

- The cricket question passed the retrieval sufficiency check.
- With one chunk in the course, the top RRF score is `1/61 ≈ 0.0164`, above the 0.010 threshold. The check passes whenever search returns any chunk.
- The decline came from the AI model, not from the check.
- Full explanation: [PROJECT_CONTEXT.md §4.5](PROJECT_CONTEXT.md#45-sufficiency-check).

**Not tested in this run:** flashcards, study plan, lessons, the dashboard after activity, the camera, voice and rate limits (the last covered by automated tests only, to save AI quota).

This is a single run with one document and five questions. It is a smoke test, not a quality measurement.

### 3.1 Second browser run, 2026-12-23

**Setup:** installed Chrome driven by a script, Firebase **emulator** with a test account, a separate empty Postgres database (deleted afterwards), local BGE-M3 on CPU, Groq `gpt-oss-120b` / `gpt-oss-20b` with OpenRouter as failover. One 17-page PDF (21 chunks, 9 topics). Code: `23b3924`, then the fixes below.

| Part | What was seen |
|---|---|
| Flashcards | 5 cards made and rated; review dates and ease changed in the database |
| Study plan | 5 days with 3 tasks each; ticks were kept after a reload |
| Lesson | Notes, example, links, videos, hints, self-check, reflection, lesson tutor and "complete" all worked. The first one took 36 s, because Groq's limit was reached and OpenRouter answered |
| Chat | Tanglish answer with sources, flashcards after confirming, progress report, off-notes question declined with no sources |
| Quiz, recap, dashboard | 5 answers saved (1 right on purpose); the counts matched |
| Camera | A still photo of a face: found, "focused". A blank picture: "uncertain". Test alerts showed. The only session data sent to the backend was `pomodoros`, `focus_avg`, `drowsy_minutes` and `ended` |
| Voice | "Listen" passed the answer to the browser's speech engine; the microphone button showed "Listening" |

**Bugs found and fixed:** a made-up 85% focus score without the camera (`9646fd7`), old due dates in Browse (`3ed5bcd`), an empty-looking focus chart with one day of data (`c0d9165`), unrounded lesson score and unchecked claims about videos (`f952529`), chat ignoring the flashcard topic (`502b8da`), and a stuck camera badge.

**Not tested:** a real person on a real webcam, real speech in or out, Firebase production sign-in, re-planning, quiz and plan actions from chat, other browsers, phones.

**Tutor fixes, small before/after check** (`1581eb3`, `23b3924`): throwaway questions written by an AI, one run each. This is an app check, not a quality measurement.

| | `gpt-oss-120b` before | after | `gpt-oss-20b` before | after |
|---|---|---|---|---|
| Empty replies | 0 of 8 | 0 of 9 | 3 of 8 | 0 of 9 |
| Tanglish questions answered mostly in English (of 6) | 1 | 0 | not comparable (3 were empty) | 2 |

The Tanglish detector marked 49 of the 50 Tanglish paper questions and none of the 50 English ones. It was not tuned on them. The Paper 1 results in [section 7](#7-paper-1-evaluation) were made **before** these fixes, so a new answer run will not match them.

### 3.2 Third browser run, 2026-12-24

**Setup:** as in 3.1, with a new empty database and one 3-page PDF (3 chunks, 3 topics). Code: `e85a971`, then the fixes below. One run, a smoke test.

| Part | What was seen |
|---|---|
| Upload | Ready in 15 s. The real name, `Unit 1 - Bio & CPU notes (final).pdf`, showed in the file list and in the chat sources |
| Quiz from chat | 5 questions after confirming. The first try used the wrong topic; correct after the fix |
| Plan from chat | A new 14-day plan, then a re-plan, both after confirming |
| "Re-plan from Mastery" | The day with a ticked task was kept; the other days were replaced |
| Screen sizes | Dashboard, all six course tabs and all eight lesson tabs at 390 px: no sideways scrolling after the fix. The top bar with the camera on also fits at ten widths from 360 to 1024 px |
| Lesson tutor | Answer formatted, no raw `**` marks |
| Break pop-up | With the browser clock moved 26 minutes ahead, it showed on the quiz tab and closed when dismissed |

**Bugs found and fixed:** a quiz on the wrong topic when the student used another form of the word, raw `**` marks and a repeated source list in chat answers, the Knowledge Base panel showing on every tab, a top bar wider than phone and tablet screens, and chat asking to "replan" when there was no plan yet.

### 3.3 Fourth browser run, 2026-12-24

**Setup:** Chrome, a new empty database, the auth emulator, real BGE-M3, Groq `openai/gpt-oss-120b` and `openai/gpt-oss-20b`. One course with two PDFs (3 and 17 pages) that share page numbers. Code: `2053404`. One run, a smoke test.

| Part | What was seen |
|---|---|
| "hi" and "Thanks a lot!" | Fixed friendly replies |
| A question on page 2 of each PDF | Each answer named the right PDF |
| "explain that more simply" | Explained the question before it, with the right page |
| Off-topic question (cricket) | Declined, no sources |
| Saved messages after a reload | The companion chat showed the PDF name |
| Lesson chat: "What is RuBisCO?", then "What does it fix, and onto what?" | The second answer was about RuBisCO |
| Second try for citations | Not needed in this run, so seen only in unit tests |

**Not tested:** a real phone (only Chrome windows of that size), and what 3.1 lists except re-planning and quiz and plan actions.

---

## 4. Not measured

- Retrieval quality beyond the two courses of the [Paper 1 evaluation](#7-paper-1-evaluation).
- Answer correctness and faithfulness: whether answers say only what the notes say.
- Citation accuracy after the `ff5c861` fix (pages were seen in a browser, not checked one by one).
- The refusal rate on unanswerable questions with real retrieval. Given the finding above, it is expected to depend entirely on the AI model.
- Router accuracy with a real model (`--live`).
- Quiz and flashcard quality: correctness, difficulty, duplicates.
- Learning outcomes: whether students learn more or remember longer.
- Accuracy of focus and drowsiness signals against real people.
- OCR accuracy on scanned or handwritten notes.
- Tanglish quality: whether a native speaker would accept the buddy lines and replies.
- Latency and cost under load, beyond the single browser run.
- Any user study. There are no real users or pilots yet.

---

## 5. What is still missing for a paper

This list was written before the [Paper 1 evaluation](#7-paper-1-evaluation), which now covers part of items 1 to 4 and 6, for two courses.

1. **A real retrieval dataset.** Real course PDFs (with permission), questions written by people who did not write the code, expected pages, and unanswerable questions. None exists yet. The current `eval/retrieval_set.json` (30 items) has an unknown source, so it should not be used as paper evidence.
2. **A valid retrieval run.** BGE-M3, Postgres with pgvector, the current chunker. Report Hit@k, MRR and top-1 page accuracy, with the commit and a saved result file.
3. **Sufficiency threshold calibration.** Measure the score distributions for answerable and unanswerable questions. Choose a threshold that really blocks. Report precision and recall of refusals.
4. **Answer faithfulness.** Human ratings, or a documented automatic method, of whether answers are supported by the cited page.
5. **A live router evaluation** (`eval_router.py --live`) on a dataset that was not used to write the rules.
6. **Baselines** to compare against, for example a plain chatbot without retrieval, or dense-only search. None chosen yet.
7. **Focus and drowsiness validation** with consenting participants and labelled sessions, if the paper claims anything about them.
8. **A user study**, if the paper claims learning benefits. None planned yet; ethics approval has not been looked into.
9. **A research claim (novelty) statement.** Not established. The working idea is notes-grounded tutoring combined with in-browser focus monitoring ([PROJECT_CONTEXT.md §1](PROJECT_CONTEXT.md#1-the-problem-and-the-users)); it needs a related-work comparison.
10. **Saved, versioned results.** `eval/results/` is ignored by git. Decide where result files are kept and tie each one to a commit. Where to keep them: not decided.

---

## 6. Scripts and datasets

| Script | What it does | Embedder | AI calls | Output |
|---|---|---|---|---|
| `scripts/eval_retrieval.py` | Hybrid search and sufficiency gate on `eval/retrieval_set.json`. Seeds 5 sample paragraphs into a SQLite DB (`eval/eval_benchmark.db`) unless `--db-url` is given. | **FakeEmbedder (hard-coded)** | none | `eval/results/retrieval_<time>.json` |
| `scripts/eval_router.py` | Routes each message in `eval/router_set.json` | — | Fake scripted gateway by default; real with `--live` | `eval/results/router_<time>.json` |
| `scripts/check_embeddings.py` | Embedder sanity check: dimensions, normalisation, related vs unrelated pairs, speed, RAM | The configured one (`EMBED_PROVIDER`) | none | printed only |
| `scripts/reembed_chunks.py` | Finds chunks stored with fake vectors and re-embeds them. Dry run unless `--apply --yes`. | The configured one | none | printed only |
| `scripts/load_test.py`, `scripts/load_test_k6.js` | Concurrent requests to `/health` | — | none | printed only |
| `frontend/scripts/score_paper2.mjs` | Scores looking-away study files ([§8](#8-paper-2-tools)) | — | none | the folder given with `--out` |

| Dataset | Size | Content |
|---|---|---|
| `eval/retrieval_set.json` | 30 questions: 20 answerable (each with an expected page and keywords), 10 unanswerable | All about the 5 sample "Computer Systems" paragraphs inside `eval_retrieval.py` |
| `eval/router_set.json` | 35 messages | Expected agent per message, plus ambiguity and multi-intent flags |

How to run them is in [SETUP.md](SETUP.md#8-running-the-tests-and-evals).

---

## 7. Paper 1 evaluation

Harness for the paper "Should the Tutor Answer?". Question rules: [WRITING_GUIDE.md](../paper1_data/WRITING_GUIDE.md).

**Dataset:** `paper1_data/questions.jsonl`, 50 English questions and their 50 Tanglish twins over two courses (per course and language: 15 A, 5 G, 5 O). `fpga` is "Introduction to FPGA design" (J. Serrano, CERN, 17 pages). `ai` is "Introduction to AI" (WTTC, 44 pages). The author states that the questions were written by hand. The gold pages were proposed by an AI assistant and then confirmed by the author. A second person's labels do not exist yet.

**Results so far:** gate decisions and retrieval for all 100 questions are in `paper1_results/report_gate/report.md`, made with `analyse_paper1.py report --gate-only`. They show what the gate lets through, not what the model would then write.

**Known limits of this set:** `ai-A-002`, `-008`, `-013` and `-014` cover topics that were also used in the AI-written app checks below. `ai-A-007` is partly answered only in a picture on page 21, and the app reads text only.

### Run log

Add one line for every run, including dry runs. Dry runs are never results.

| Date | Commit | Purpose | Setup | Run folder |
|---|---|---|---|---|
| 2026-12-12 19:31 UTC | `8619fa8` | Dry run | Hybrid search only, gate off, no AI calls. `dry_run.jsonl`, 6 questions, one 3-page PDF | `20261212T193119Z_hybrid_k6_english_gate-off_rewrite-off_none` |
| 2026-12-12 19:32 UTC | `901f175` | Dry run | Hybrid, current gate, answers by OpenRouter. `dry_run.jsonl`, 6 questions, one 3-page PDF | `20261212T193243Z_hybrid_k6_english_gate-current_rewrite-on_with-retrieval` |
| 2026-12-12 19:33 UTC | `901f175` | Dry run | Hybrid, dense gate at 0.6, fallback on with scope 0.4, OpenRouter. Both thresholds were set by hand to force the fallback. `dry_run.jsonl`, 6 questions, one 3-page PDF | `20261212T193325Z_hybrid_k6_english_gate-calibrated-dense_rewrite-on_with-retrieval_fallback` |
| 2026-12-12 19:41 UTC | `8c48ee1` | Dry run | Same as above (current gate), after the citation and query-rewrite fixes and with "xenophytes" corrected to "xerophytes" | `20261212T194120Z_hybrid_k6_english_gate-current_rewrite-on_with-retrieval` |
| 2026-12-12 19:42 UTC | `8c48ee1` | Dry run | Same as above (hand-set dense gate 0.6, fallback on with scope 0.4), after the citation and query-rewrite fixes and with "xenophytes" corrected to "xerophytes" | `20261212T194215Z_hybrid_k6_english_gate-calibrated-dense_rewrite-on_with-retrieval_fallback` |
| 2026-12-12 19:46 UTC | `85d304f` | Dry run | Same as above, with the course and topic names given to the fallback | `20261212T194646Z_hybrid_k6_english_gate-calibrated-dense_rewrite-on_with-retrieval_fallback` |
| 2026-12-12 20:07 and 20:12 UTC | `cb58813` | App check, not data | 8 throwaway questions **written by an AI** on the 44-page "Introduction to AI" PDF, to see that the new course works. Current gate: 7 of 8 rows. Dense gate 0.6 with fallback at scope 0.4 (hand-set): stopped after 4 of 8, before any fallback. OpenRouter ran out of credits. These questions must not go into the dataset | Not saved, on purpose |
| 2026-12-12 20:18 UTC | `7542522` | App check, not data | The same 8 AI-written throwaway questions, answered by Groq `openai/gpt-oss-120b` (fast role: `openai/gpt-oss-20b`), set for this run only. Dense gate 0.6, fallback on with scope 0.4 (hand-set). 8 of 8 rows; the fallback turned down all 3 questions that reached it | Not saved, on purpose |
| 2026-12-12 20:56 UTC | `bae488b` | Dry run | Current gate. New model for the paper: Groq `openai/gpt-oss-120b` (rewrite: `openai/gpt-oss-20b`). `dry_run.jsonl`, 6 questions, one 3-page PDF | `20261212T205601Z_hybrid_k6_english_gate-current_rewrite-on_with-retrieval` |
| 2026-12-12 20:57 UTC | `bae488b` | Dry run | Same model, hand-set dense gate 0.6, fallback on with scope 0.4. Showed two faults: `【doc p.1】` tags were not read, and the fallback answered an English question in Tanglish | `20261212T205710Z_hybrid_k6_english_gate-calibrated-dense_rewrite-on_with-retrieval_fallback` |
| 2026-12-12 21:03 UTC | `0bb8104` | Dry run | Current gate, same model, after both fixes | `20261212T210353Z_hybrid_k6_english_gate-current_rewrite-on_with-retrieval` |
| 2026-12-12 21:05 UTC | `0bb8104` | Dry run | Hand-set dense gate 0.6, fallback on with scope 0.4, same model, after both fixes | `20261212T210558Z_hybrid_k6_english_gate-calibrated-dense_rewrite-on_with-retrieval_fallback` |
| 2026-12-12 21:47 UTC | `793de30` | **Full run** | Search only, no AI calls, 100 questions. Hybrid, top 6. Also the input for `calibration.json` | `20261212T214711Z_hybrid_k6_english_gate-off_rewrite-off_none` |
| 2026-12-12 21:48 UTC | `793de30` | **Full run** | Search only, no AI calls, 100 questions. Hybrid, top 3 | `20261212T214827Z_hybrid_k3_english_gate-off_rewrite-off_none` |
| 2026-12-12 21:49 UTC | `793de30` | **Full run** | Search only, no AI calls, 100 questions. Hybrid, top 10 | `20261212T214940Z_hybrid_k10_english_gate-off_rewrite-off_none` |
| 2026-12-12 21:50 UTC | `793de30` | **Full run** | Search only, no AI calls, 100 questions. Vector, top 6 | `20261212T215053Z_vector_k6_english_gate-off_rewrite-off_none` |
| 2026-12-12 21:52 UTC | `793de30` | **Full run** | Search only, no AI calls, 100 questions. Keyword (`english`), top 6 | `20261212T215205Z_keyword_k6_english_gate-off_rewrite-off_none` |
| 2026-12-12 21:53 UTC | `793de30` | **Full run** | Search only, no AI calls, 100 questions. Hybrid with `simple` keyword config, top 6 | `20261212T215316Z_hybrid_k6_simple_gate-off_rewrite-off_none` |
| 2026-12-12 21:54 UTC | `793de30` | **Full run** | Search only, no AI calls, 100 questions. Keyword (`simple`), top 6 | `20261212T215427Z_keyword_k6_simple_gate-off_rewrite-off_none` |
| 2026-12-12 21:55 UTC | `ad94e44` | **Full run** | Gate off, answers by Groq `openai/gpt-oss-120b`. **Stopped on purpose** after about 11 of 100 rows, because the deadline moved closer than the 4 days it needed. Incomplete: not a result | `20261212T215558Z_hybrid_k6_english_gate-off_rewrite-on_with-retrieval` |
| 2026-12-12 22:03 UTC | `2d1266b` | **Full run** | Gate decisions only, no AI calls. Current gate | `20261212T220304Z_hybrid_k6_english_gate-current_rewrite-off_none` |
| 2026-12-12 22:04 UTC | `2d1266b` | **Full run** | Gate decisions only, no AI calls. Calibrated dense gate | `20261212T220417Z_hybrid_k6_english_gate-calibrated-dense_rewrite-off_none` |
| 2026-12-12 22:05 UTC | `2d1266b` | **Full run** | Gate decisions only, no AI calls. Calibrated convex gate | `20261212T220530Z_hybrid_k6_english_gate-calibrated-convex_rewrite-off_none` |
| 2026-12-12 22:07 UTC | `2d1266b` | **Full run** | Gate decisions only, query rewrite by Groq `openai/gpt-oss-20b` (43 calls). Calibrated dense gate | `20261212T220701Z_hybrid_k6_english_gate-calibrated-dense_rewrite-on_none` |
| 2026-12-12 22:09 UTC | `2d1266b` | **Full run** | Gate decisions only, same rewrites reused where identical. Calibrated convex gate | `20261212T220929Z_hybrid_k6_english_gate-calibrated-convex_rewrite-on_none` |
| 2026-12-12 22:11 UTC | see `run.json` | Stopped | Random sample of 40 questions (seed 0), gate off, Groq `openai/gpt-oss-120b`. Daily token limit reached after 1 row. Incomplete: not a result | `20261212T221111Z_hybrid_k6_english_gate-off_rewrite-on_with-retrieval` |
| 2026-12-12 22:14 UTC, finished 2026-12-13 | see `run.json` | **Full run, sample** | Random sample of 40 questions (seed 0), gate off, answers by Groq `openai/gpt-oss-20b` (`MODEL_SMART` set for this run only, because the daily limit of the 120b model was used up). 40 of 40 rows after two resumes. 18 of 24 A questions answered; 4 of the other 6 were empty replies that hit the output token limit. The 18 answers were rated by two people, as reported by the author: `paper1_data/ratings_sample40.csv` | `20261212T221406Z_hybrid_k6_english_gate-off_rewrite-on_with-retrieval` |
| 2026-12-12 22:17 UTC | see `run.json` | **Full run** | Gate decisions only, no AI calls. Gate off, rewrite on (never used) | `20261212T221705Z_hybrid_k6_english_gate-off_rewrite-on_none` |
| 2026-12-12 22:18 UTC | see `run.json` | **Full run** | Gate decisions only, no AI calls. Current gate, rewrite on (never used, because the gate blocked nothing) | `20261212T221818Z_hybrid_k6_english_gate-current_rewrite-on_none` |

Before the first run, the scripts were checked on 2026-12-12 with placeholder questions, a **scripted fake AI model**, the real BGE-M3 and a throwaway Postgres database. That shows the code runs. Its numbers mean nothing and were not kept.

The person who wrote the questions confirmed the classes and pages in `paper1_data/dry_run.jsonl`. These questions were tried in the app first, so they must not go into the full dataset.

### Steps

1. Upload one merged PDF per course through the app, with `EMBED_PROVIDER=local`.
2. Run the retrieval conditions with `--generation none`. These make no AI calls.
3. `analyse_paper1.py calibrate` picks each course's thresholds from the **other** courses only.
4. Run the gate and generation conditions with `--calibration` and one `--provider`.
5. `analyse_paper1.py report` makes tables T1 to T7 and figures A and B. Anything missing is printed as `[RESULT NEEDED]`.

All options and definitions are in the header of each script. Runs are saved in `paper1_results/<run_id>/` (`run.json`, `results.jsonl`) and are committed. They hold questions and answers, but no note text apart from what an answer quotes.

In `--purpose full` runs, an identical request (same model, settings and text) is sent only once. The answer is kept in `paper1_results/saved_answers.jsonl` and reused by later runs, marked `reused`. This keeps the runs within Groq's free limit of 200,000 tokens a day per model ([Groq rate limits](https://console.groq.com/docs/rate-limits), read on 2026-12-13). If the limit is reached, continue the next day with `--resume`.

### Follow-up search

A check of the app made on 2026-12-24 (`c501f86`), not a Paper 1 result. It used the 60 answerable (A) questions, the real BGE-M3 model and Postgres, and no AI calls. It counts how often a gold page is among the 6 chunks. The script and its output were not saved.

| Message | Earlier question | Message only | With the earlier question (now used) |
|---|---|---|---|
| "Explain that more" or "Can you give an example of it?" | The dataset question | 17 / 60 | 56 / 60 |
| The dataset question | Another question of the course, chosen at random | 59 / 60 | 59 / 60 |

### Scope threshold for the labelled fallback

A check made on 2026-12-27, not a Paper 1 result. It compares questions with the course topics, as `scope_similarity` does, using the real BGE-M3 model and the four courses in the local database. No AI calls. The 40 related and 15 unrelated questions were **written by an AI** before any score was seen. Each unrelated question was tried on all four courses (60 cases). The script and its output were not saved.

| `FALLBACK_SCOPE_THRESHOLD` | Related questions let through | Unrelated cases let through |
|---|---|---|
| 0.36 | 24 / 40 | 9 / 60 |
| 0.40 | 18 / 40 | 4 / 60 |
| **0.42** | 14 / 40 | 0 / 60 |
| 0.46 | 12 / 40 | 0 / 60 |

- "who is calvin ?" scored 0.435 in a course with the topic "Calvin Cycle". The highest unrelated case scored 0.411 ("explain the French Revolution").
- The check compares meaning with topic texts, so names and short terms score low: "who is Melvin Calvin" 0.379, "what is rubisco" 0.212. At 0.42 most related questions are still refused.
- 0.42 was chosen on these same questions, so expect it to do worse on new ones.

### Citation support

A check made on 2026-12-24 (`21c7c09`), not a Paper 1 result. The app has the 120b judge as an option that is off by default ([PROJECT_CONTEXT.md §4.6](PROJECT_CONTEXT.md#46-citation-checking)). Question: can code or an AI model notice that the cited page does not support the answer? It used the 18 answers in `paper1_data/ratings_sample40.csv`. Both raters gave "yes" to 14 of them; the other 4 are listed in the table. "Swapped" cases are **constructed**: a "yes" answer, made to cite another retrieved page that is neither cited nor a gold page.

| Check | False alarms on the 14 | `fpga-A-009-ta` (no, no) | `fpga-A-002-ta` (partly, partly) | `ai-A-007-en` (yes, partly) | `ai-A-013-ta` (yes, partly) | Swapped found |
|---|---|---|---|---|---|---|
| Shared words, no AI | 1 | found | missed | missed | missed | 61 / 62 |
| BGE-M3 similarity, no AI | 1 | found | missed | missed | found | 61 / 62 |
| Both of these agree, no AI | 0 | found | missed | missed | missed | 60 / 62 |
| AI judge, Groq `openai/gpt-oss-120b` | 0 | found | found | found | missed | 6 / 6 |
| AI judge, Groq `openai/gpt-oss-20b` | 1 | found | missed | missed | missed | 6 / 6 |

- The checks without AI flag an answer when an uncited retrieved page matches it better than every cited page. No threshold was tuned. They can find a wrong page number, not a claim that is on no page.
- **Too small to prove a check works.** Only one real answer has a clear "no". The combined rule was chosen after seeing the first two rows. All 18 answers were written in English by `gpt-oss-20b`, so Tanglish answers were not tested.
- **JSON mode makes the 120b judge worse.** With Groq's JSON mode it missed both "partly" answers that it finds without it, in two tries out of two. So the app does not use JSON mode here.
- **The app's judge was not run on all 24 cases again.** It sends the same messages as the measured one, but Groq refused more calls that day after two answers (`ai-A-007-en`: "partly"; `ai-A-013-ta`: "yes", the same as in the table).
- **Live, with an earlier JSON-mode version:** three Tanglish dataset questions got Tanglish answers that cited the gold page and passed the judge. Before that, two of them were hidden, because the judge call came too soon after the answer for Groq's limit per minute.
- **The backup models are weaker or unmeasured as judges.** When `gpt-oss-120b` is over its limit, OpenRouter's `llama-3.3-70b-instruct` or, last, `gpt-oss-20b` (row above) gives the verdict. Llama could not be measured: OpenRouter refused most calls (HTTP 402). On one good answer (`ai-A-015-ta`) it wrongly said "partly".
- The script and its output were not saved.

### What to know when reading the numbers

- **The runs used an older answer check.** Until 2026-12-24 an answer without any citation counted as grounded; now it counts as `unverified`. The saved runs hold no grounded answer without a citation, so this rule would not have changed them. The prompt for one PDF without chat history is the same as before.
- **The harness computes the keyword index in the query; the app reads `chunks.tsv`** ([PROJECT_CONTEXT.md §4.4](PROJECT_CONTEXT.md#44-hybrid-search)). Both index the heading and text, so the `english` hybrid condition matches the app once migration `012` is applied. Without it, the app matches the **vector** condition.
- **Keyword search needs every word to match.** `plainto_tsquery` joins all words with AND, so a full question finds little, above all with the `simple` config or in Tanglish. It is a weaker baseline than BM25.
- **The scope check only knows the uploaded units.** Topics are made from the uploaded PDF, not from the syllabus. A G question about a withheld unit may look off-topic to it.
- **The prompt contradicts itself about citations.** The system prompt says to list pages only at the end; the user message says to cite after each claim. This affects the per-sentence citation scores.
- **Without retrieval** uses a general-knowledge prompt, without the course and topic names that the fallback gets. The tutor prompt tells the model to decline when there are no notes. `--closed-book-prompt production` runs that version.
- **Rewritten questions** are judged with a threshold tuned on the original questions.

---

## 8. Paper 2 tools

For the study "does the app notice when a student looks away?". The rules are in [Paper 2 plan Looking Away.md](Paper%202%20plan%20Looking%20Away.md). **Nothing has been measured yet.** Nobody is recorded before the written ethics answer (section 8 of the plan).

**Study page:** start the frontend with `npm run dev` and open <http://localhost:5173/?study=looking-away>. It exists only on the development server, needs no login and does not send the numbers to a server. Before the camera starts, the page shows a picture of each of the 13 tasks, so the person can practise; the picture comes again when the task starts. At the end the observer saves one file with numbers and trial marks. Reload the page before each new person.

**Scoring script**, from `frontend/`:

```bash
npm run score:paper2 -- --out D:/Paper2/report D:/Paper2/files
```

It replays each file through the app's own detector code and writes `report.md`, `trials.csv` and `people.json`. Files from the authors' rehearsal or with made-up numbers need `--not-results`, and the report is then marked "NOT A RESULT". Keep all files outside the repository; names that start with `paper2_` are also ignored by git.

Choices behind the numbers, to confirm before the first person:

- The trial clock starts when the voice starts to speak, so a 4-second glance includes the short instruction.
- V2 counts a lost face as away if the head was past the limits at most 1 second before the face was lost (`LOST_AFTER_TURN_MS` in `frontend/src/study/detectors.ts`). It ends when the face is seen again.
- With two observers, observer 1 decides the false alarms while reading. Observer 2 is used only for the agreement.
- A trial with a hidden browser tab or without any camera numbers is left out as "technical fault" and counted.
- V4 counts many short looks to the side as looking away: at least 3 looks and 12 seconds in total within 60 seconds (`OFTEN` in `frontend/src/study/detectors.ts`). These numbers are a rule of thumb.
- The target is for normal light. Dim light and both together are reported next to it. Looking down is reported on its own.

The tests use made-up numbers with a known right answer (`frontend/src/__tests__/lookingAwayScore.test.ts`). They show that the script counts correctly, not how well the detector works.
