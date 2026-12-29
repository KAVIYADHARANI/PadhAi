# PadhAI: project context

PadhAI is a study app. A student uploads their own notes, and the app answers questions from those notes, makes quizzes, flashcards and a study plan, and offers an optional on-screen study buddy.
This file explains the whole project in plain words for someone who cannot read the code. Each fact is explained once here; other docs link to it.

---

## Contents

1. [The problem and the users](#1-the-problem-and-the-users)
2. [What PadhAI does: one student's journey](#2-what-padhai-does-one-students-journey)
3. [Features and their status](#3-features-and-their-status)
4. [Methods in detail](#4-methods-in-detail)
5. [AI models used](#5-ai-models-used)
6. [Privacy](#6-privacy)
7. [Known limitations](#7-known-limitations)
8. [Future work](#8-future-work)
9. [Open questions](#9-open-questions)
10. [Glossary](#10-glossary)

How the parts connect is in [ARCHITECTURE.md](ARCHITECTURE.md). How well things work, with numbers, is in [EVALUATION.md](EVALUATION.md).

---

## 1. The problem and the users

**The problem.** Students study from long textbooks, slides and notes. General AI chatbots answer from the whole internet, so their answers may not match the syllabus, and they can make things up. Fixed study timetables do not change when a student struggles. Long study sessions are tiring, and webcam "proctoring" tools feel like surveillance.

**What PadhAI tries to do.**

- Answer only from the student's own uploaded material, and show the page each answer came from.
- Decide study plans, scores and review dates with fixed rules (code), and use AI only for wording. The project calls this "code decides, the LLM writes".
- Notice tiredness or lost focus with the webcam, but process every video frame inside the browser so that no image leaves the device.
- Run on free or cheap AI services, switching provider when one fails.

**Who the users are.** The app is written for students. The study buddy speaks "Tanglish" (Tamil words in English letters) by default, with an English option. **There are no real users yet.** No pilots or classes have been run.

**What is new compared with other tools (novelty).** Not established. The team's working idea is the combination: a tutor that answers only from the student's own notes, together with camera-based focus and tiredness monitoring that runs entirely in the browser. This has not been compared with related work or existing products, so these docs make no novelty claim.

---

## 2. What PadhAI does: one student's journey

This example uses the test PDF from the browser run on 2026-12-12 (3 pages of study notes on photosynthesis and processor pipelines). The timings are from that run.

1. **Sign in.** The student signs in with email or Google (Firebase).
2. **Create a course.** They create a course called "E2E Test" and set a goal: number of days, hours per day and level (beginner, intermediate or advanced).
3. **Upload notes.** They upload the PDF. The app reads the text of each page, cuts it into pieces ("chunks"), turns each chunk into a list of numbers that captures its meaning ("embedding"), and groups chunks into topics. The PDF was ready in 11.5 s.
4. **Ask questions.** They ask "What is photosynthesis?". The app finds the most relevant chunks, sends them with the question to an AI model, checks that the page numbers in the answer are real, and shows the answer with its sources. They ask in Tanglish ("Photosynthesis na enna? Simple ah sollu") and get an answer too. They ask "Who won the 2011 cricket world cup?" and the app says the notes do not cover it.
5. **Practice.** They take a 5-question quiz on a lesson's topic, or a quiz on the whole subject with one question from every topic. Each answer updates their "mastery" score for that topic. Topics below 60% become "weak topics".
6. **Review.** They make flashcards, for the whole subject or for a lesson's topic. A spaced-repetition rule (SM-2) decides when each card comes back.
7. **Plan.** They generate a day-by-day study plan. Weak topics come first. Each task can open a lesson with notes, exercises and web links.
8. **Study with the buddy.** A Pomodoro timer and the mascot Parama-AI keep them company. If they turn on the camera, the browser estimates focus and tiredness and the buddy suggests a break. Only numbers (for example, average focus) are saved.
9. **See progress.** The dashboard shows due cards, a 7-day focus trend, a streak and topic mastery. A weekly recap summarises their week.

---

## 3. Features and their status

Status words:

- **Working**: used end to end in the browser with real services, or fully covered by tests that use the real logic.
- **Partly working**: works, but with a known gap (listed).
- **Untested**: code and unit tests exist, but nobody has used it in a browser with real services.

"Browser run" means the manual test on 2026-12-12 with real Firebase sign-in, real AI keys (OpenRouter) and local embeddings, reported in [EVALUATION.md](EVALUATION.md#3-browser-run-2026-12-12).

| Feature | What it does | How it works (short) | Status | Main code |
|---|---|---|---|---|
| Sign-in | Accounts and login | Firebase Authentication in the browser; the backend checks the Firebase ID token on every request and takes the user ID only from the token. | Working (browser run with real Firebase; emulator tested in a clean clone) | `backend/app/core/auth.py`, `frontend/src/contexts/AuthContext.tsx` |
| Courses | Create, list and delete courses | Plain database records; deleting a course deletes everything in it. | Working | `backend/app/api/courses.py` |
| PDF upload and processing | Turn a PDF into searchable chunks | Page text extraction, chunking, prompt-injection scan, embeddings, topic grouping. See [4.1](#41-reading-and-chunking-documents) to [4.3](#43-topic-grouping). | Working for PDFs with selectable text. Scanned PDFs need the optional OCR package (untested). Image files are rejected with a clear message. | `backend/app/worker/ingest_worker.py`, `backend/app/ingestion/` |
| Topic grouping | Group chunks into syllabus topics | A fast AI model groups chunks; if it fails, a rule groups them by heading and the UI shows a notice. | Working (browser run used the AI path; fallback covered by unit tests) | `backend/app/ai/topics/topic_grouping.py` |
| Tutor chat ("Ask Parama-AI") | Answer questions from the notes, with page citations | Hybrid search, sufficiency check, AI answer, citation check. See [4.4](#44-hybrid-search) to [4.6](#46-citation-checking). | Partly working. Answers and the off-notes decline worked in the browser run. The sufficiency check never blocks in practice ([4.5](#45-sufficiency-check)). Citations from a 17-page PDF and the source-free decline were seen in the [second browser run](EVALUATION.md#31-second-browser-run-2026-12-23). | `backend/app/ai/tutor/graph.py`, `backend/app/api/chat.py` |
| Chat routing and actions | Send a chat message to the right helper; let chat create quizzes, flashcards or plans after the student confirms | Rules first, then a fast AI classifier. "Write" actions always ask for confirmation. | Working ([second browser run](EVALUATION.md#31-second-browser-run-2026-12-23): flashcards made from chat after confirming, progress report; [third run](EVALUATION.md#32-third-browser-run-2026-12-24): quiz and plan). If a topic name does not match a course topic, the weakest topic is used and the reply says so. | `backend/app/ai/router/`, `backend/app/ai/tutor/graph.py` |
| Quiz | Multiple-choice questions from the notes | A smart AI model writes questions from 10 of a topic's chunks; the next new questions use the chunks after those. The whole-subject quiz takes one unanswered question per topic and writes the missing ones in calls of 5 topics with 2 chunks each; code checks that each answer is one of the options and each question cites real chunks. | Working (browser run: 5 questions in 13.7 s, attempts saved) | `backend/app/ai/quiz/quiz_gen.py`, `backend/app/api/quizzes.py` |
| Mastery and weak topics | Score each topic and rank weak ones | Fixed formulas ([4.7](#47-mastery-score), [4.8](#48-weak-topics)). | Working in tests; scores were saved in the browser run | `backend/app/learning/mastery.py`, `weak_topics.py` |
| Flashcards | Question/answer cards with review dates | AI writes cards; duplicates are removed; SM-2 schedules reviews ([4.9](#49-sm-2-spaced-repetition)). | Working ([second browser run](EVALUATION.md#31-second-browser-run-2026-12-23)) | `backend/app/ai/flashcards/flashcard_gen.py`, `backend/app/learning/srs.py` |
| Study plan (roadmap) | Day-by-day plan | A fixed planner decides days, topics and minutes ([4.10](#410-study-planner)); AI only writes titles and descriptions. | Working ([second browser run](EVALUATION.md#31-second-browser-run-2026-12-23)) | `backend/app/learning/planner.py`, `backend/app/ai/roadmap/roadmap_gen.py` |
| Lessons | Notes, exercises and links for one plan task | Smart AI model plus optional web search (DuckDuckGo or Tavily) and YouTube search. | Working ([second browser run](EVALUATION.md#31-second-browser-run-2026-12-23)) | `backend/app/ai/lesson/lesson_gen.py`, `backend/app/api/lessons.py` |
| My lesson notes | The student's own copy of a lesson's notes, to change, add to and read later | Starts from the lesson text; saved as plain text, separate from the lesson, so "Regenerate Notes" or a new plan never changes it. Listed in the course's Notes tab. | Working in tests only | `backend/app/api/notes.py`, `frontend/src/components/LessonNotes.tsx` |
| Dashboard | Due cards, focus trend, streak, mastery | Real numbers from `GET /api/dashboard`, using the student's browser time zone. Empty states when there is no data. | Working ([second browser run](EVALUATION.md#31-second-browser-run-2026-12-23)) | `backend/app/api/dashboard.py`, `frontend/src/pages/DashboardPage.tsx` |
| Weekly recap | Short summary of the week | Counts from the database; AI writes the wording only if there was activity. | Working ([second browser run](EVALUATION.md#31-second-browser-run-2026-12-23): the counts matched the activity) | `backend/app/ai/recap/recap_gen.py` |
| Study buddy and Pomodoro | Timer, mascot, short messages, break suggestions | Rule engine in the browser; lines come from a fixed line bank. | Partly working. Sessions were saved in the browser run. All line-bank lines are still marked "review pending". | `frontend/src/buddy/engine.ts`, `frontend/src/components/buddy/` |
| Camera focus and drowsiness | Estimate focus and tiredness | Face landmarks in a browser worker ([4.11](#411-focus-and-drowsiness-detection)). | Partly working. A photo of a face as a fake webcam was tracked in the [second browser run](EVALUATION.md#31-second-browser-run-2026-12-23). Untested with a real person moving. | `frontend/src/workers/face-signals.worker.ts`, `frontend/src/buddy/` |
| Voice | Speak questions and hear answers | Browser Web Speech API | Partly working. Buttons and states work in the [second browser run](EVALUATION.md#31-second-browser-run-2026-12-23); nobody has listened to it or spoken to it. It has no Tamil voice, so Tanglish is read by an English one. | `frontend/src/services/voice.ts` |
| Safety checks | Block harmful input, handle distress, clean output | Input checks, distress reply, academic-integrity hint, output cleaning ([4.6](#46-citation-checking)). | Working in tests (`backend/tests/redteam/test_redteam.py`) | `backend/app/ai/guardrails/` |
| Rate limits and daily AI quota | Stop overuse | Per-user limits per minute and a daily cap on AI calls, stored in Postgres ([4.13](#413-rate-limits-and-ai-usage)). | Working in tests; usage rows were recorded in the browser run. Limits were not hit on purpose. | `backend/app/core/quota.py` |
| Delete account | Remove all of a user's data | `DELETE /api/me` deletes the user and everything linked to them. | Working in tests only | `backend/app/api/me.py` |

---

## 4. Methods in detail

All numbers below are read from the code. The file is named in each section.

### 4.1 Reading and chunking documents

Files: `backend/app/ingestion/loader.py`, `backend/app/ingestion/chunker.py`, `backend/app/ingestion/injection_scan.py`.

**Reading pages.**

- Each PDF page is read with `pypdf`.
- A page with at least **20 characters** of text counts as a text page.
- A page with less text is treated as scanned. It needs the optional `indra-ocr` package (`OCR_MODE=auto`). Without that package the page is skipped, the document stays usable, and the document list says which pages had no text. OCR lines with confidence below **0.80** (`OCR_MIN_LINE_CONF`) are marked "low confidence".
- Limits: **25 MB** per upload (`MAX_UPLOAD_MB`) and **300 pages** per document (`MAX_PAGES_PER_DOC`).

**Chunking rules.**

1. Token count is estimated as `characters / 4`.
2. Lines are added to a buffer. A line starting with `#` to `######` is a heading and updates the heading path (for example `Unit 1 > Caches`). Plain PDF text rarely has `#` headings, so most PDF chunks have no heading path.
3. The buffer is cut into a chunk when the next line would push it above **800 tokens** and it already holds at least **400 tokens**.
4. **A chunk never spans two pages.** The buffer is always cut at the end of a page, so the page number stored with a chunk is exact. Short pages therefore give chunks smaller than 400 tokens. (Changed on 2026-12-12 in commit `ff5c861`. Before that, short pages were merged and the chunk took the *last* page's number.)
5. A buffer above 800 tokens is split at blank lines.

**Prompt-injection scan.** Each chunk is checked against 13 patterns, such as "ignore previous instructions", "system prompt" and "jailbreak". A match sets `injection_flag`. The chunk is **kept** (it may be real study text). It is marked `untrusted="true"` when sent to the AI.

### 4.2 Embeddings (BGE-M3)

File: `backend/app/ai/embedding/embedder.py`. Settings: `backend/app/core/config.py`.

| Setting | Value |
|---|---|
| Model | `BAAI/bge-m3` (dense vectors only) |
| Pinned revision | `5617a9f61b028005a4858fdac845db406aefb181` (`EMBED_MODEL_REVISION`) |
| Dimensions | 1024, stored as `halfvec(1024)` (16-bit floats) |
| Normalisation | L2-normalised, so cosine similarity = dot product |
| Development provider | `EMBED_PROVIDER=local`: `sentence-transformers` on CPU (`EMBED_LOCAL_DEVICE=cpu`), **8 texts per batch** (`EMBED_LOCAL_BATCH_SIZE`). The model loads once per process. |
| Hosted provider | `EMBED_PROVIDER=huggingface`: Hugging Face Inference, needs `HF_TOKEN` |
| Other providers in code | `openrouter`, `groq` (not verified to serve BGE-M3) |
| Test-only provider | `fake`: hash-based vectors with no meaning. Refused unless `ALLOW_FAKE_EMBEDDER=true`. |

- The same text always gets the same vector, and vectors are cached in memory.
- The backend **refuses to start** if embeddings are not set up correctly. It never switches provider by itself.
- The question is embedded the same way as the chunks, with no extra instruction text.

Measured on 2026-12-12 (local, CPU): related sentence pairs scored 0.74 to 0.85, unrelated pairs at most 0.52. Speed was about 72 ms per sentence, and the backend process peaked near 2.9 GB of RAM. Details: [EVALUATION.md](EVALUATION.md#22-embedding-check-valid).

### 4.3 Topic grouping

File: `backend/app/ai/topics/topic_grouping.py`.

1. A **fast** AI model receives a short preview of every chunk (up to 120 characters, with its page and heading) and returns topics in a fixed JSON format. Each topic has a name, a module, a description, a learning objective and its chunk numbers.
2. Code then cleans the result:
   - It rejects names that look like commands or code (for example `pip install`, `.py`, `()`).
   - It rejects names shorter than 3 or longer than 80 characters, and names over 12 words.
   - It puts any chunk the model forgot into a topic called "General Concepts".
3. If the AI call fails, a rule groups chunks by their last heading. Each topic stores `grouping_method` (`llm` or `heuristic`), and the Quiz tab shows a notice when the heuristic was used.

### 4.4 Hybrid search

File: `backend/app/retrieval/search.py`.

Every search is limited in SQL to the current user **and** course.

1. **Dense search.** Cosine similarity between the question vector and chunk vectors (pgvector, HNSW index). Keep the top **25** with similarity **≥ 0.20**.
2. **Keyword search.** Postgres full-text search: `plainto_tsquery('english', question)` ranked with `ts_rank_cd`. Keep the top **25**.
3. **Merge with Reciprocal Rank Fusion (RRF).** For each chunk:

   ```
   RRF score = 1 / (60 + dense_rank) + 1 / (60 + keyword_rank)
   ```

   A chunk missing from one list gets no term from that list. `k = 60`.
4. Sort by RRF score. The tutor keeps the top **6**.

**Broad questions.** Phrases such as "summarize the course" or "what are the main concepts" skip the search. They take up to **10** chunks sampled evenly across the course instead.

On SQLite (used only in tests), the same steps run in Python with a simple word-count score.

Postgres builds the keyword index itself: `chunks.tsv` is a generated column (migration `012`), in the `english` config, over the heading and text. Before that migration the column was always empty, so search was dense only. `plainto_tsquery` needs **every** word of the question to be in the chunk, so long questions still often get no keyword hit. The SQLite tests do not use the column.

### 4.5 Sufficiency check

Files: `backend/app/retrieval/sufficiency.py`, `backend/app/ai/tutor/graph.py`.

The idea is to refuse **before** calling the AI when the notes do not contain the answer.

```
sufficient = (best RRF score >= RETRIEVAL_MIN_SCORE) OR (best dense similarity >= 0.28)
```

- `RETRIEVAL_MIN_SCORE` is empty by default, which means **0.010**.
- If the first search is not sufficient:
  1. The fast model rewrites the question into 2 to 4 keywords.
  2. The search runs once more.
  3. If it is still not sufficient, the app replies with a fixed refusal ("The uploaded materials do not cover this topic…") and makes **no** smart-model call.

**Finding: this check never blocks in practice.**

- The top chunk in any result list has RRF score at least `1 / (60 + 1) ≈ 0.0164`, which is above 0.010.
- So the check passes whenever search returns *any* chunk. That happens when one chunk has cosine similarity ≥ 0.20 or shares a keyword with the question.
- With BGE-M3, unrelated sentences scored up to 0.52 in the embedding check, far above 0.20.
- In the browser run, the off-notes cricket question passed this check. It was declined only because the AI model itself said the notes did not cover it.
- Since commit `12cc0e5`, such a model decline is stored as "insufficient", with no citations ([4.6](#46-citation-checking)). The threshold itself has **not** been recalibrated; that needs an evaluation run first ([EVALUATION.md](EVALUATION.md#5-what-is-still-missing-for-a-paper)).

**Optional labelled fallback** (`backend/app/ai/tutor/fallback.py`, off by default). With `FALLBACK_ENABLED=true`, when the check says "not sufficient", or when the AI model itself says the notes do not cover the question:

1. The question vector is compared with each course topic (name, description and learning objective).
2. If the best similarity reaches `FALLBACK_SCOPE_THRESHOLD`, the smart model answers from general knowledge, without web search. It is told the course name and topic names, so that "pipelines" means the right thing. Code adds the label "Not from your notes:" and removes every citation. The reply is stored with `grounding_status` `fallback`.
3. Otherwise the app sends the refusal as before. It also does so for broad requests such as "summarise the course", and if the extra AI call after a model refusal fails.

There is no default threshold: the app refuses to start if the fallback is on without one. Because the check above never blocks, in practice the fallback runs after a model refusal, which costs one extra AI call. A small measurement points to 0.42 ([EVALUATION.md](EVALUATION.md#scope-threshold-for-the-labelled-fallback)).

**Follow-up questions.** The last 3 questions and replies of the course chat (at most 600 characters each) go into the prompt as context, not as evidence. The search also runs a second time with the earlier questions added, and its best 2 new chunks take the last 2 of the 6 places. So "explain that more" finds the pages of the question before it ([check](EVALUATION.md#follow-up-search)). Blocked messages are left out. The chat inside a lesson is not stored, so the browser sends its last 6 messages; the server scans them like new messages and drops flagged ones. In a lesson, the text of the open section is also searched and takes the last 3 of the 6 places (2 when there are earlier questions), and it goes into the prompt as context. So "explain this" finds the pages of the section on the screen.

### 4.6 Citation checking

File: `backend/app/ai/guardrails/output_guard.py` (plus `guard_out_node` in `backend/app/ai/tutor/graph.py`).

The tutor prompt asks the model to cite pages as `[doc p.N]`. Each chunk is sent inside `<document_chunk … page="N" untrusted="…">` tags. If the chunks come from several PDFs, each PDF gets a number and the model cites `[doc K p.N]` instead. The output check then works like this:

1. **Clean.** Remove Markdown images, web links (the link text is kept), bare URLs and HTML tags.
2. **Find citations.** Match `[doc p.N]` or `[p.N]`, and ranges and lists such as `[doc p.1-2]` and `[doc p.1, doc p.2]`.
3. **Compare pages.** Compare the cited pages (and PDF numbers) with the retrieved chunks. A citation without a PDF number matches every PDF that has the page.
   - If the answer cites **nothing**, replace it with the same "could not verify" text. A decline (step 5) needs no citation.
   - If the answer cites pages and **none** of them were retrieved, replace the whole answer with "I could not verify this answer against the source documents."
   - If **some** cited pages were not retrieved, drop those and keep the rest.
4. **Build sources.** List one source per PDF and page: document name, page, chunk ID and a 280-character excerpt. A "Sources" list is added to the reply.
5. **Model decline.** If the answer starts with "The uploaded materials do not cover/contain…", remove all citations and sources and mark it "insufficient" (commit `12cc0e5`).

An answer that fails step 3 is not shown at once: the tutor asks the model **one** more time to cite its pages or to decline, and checks that reply the same way. This costs a second AI call.

Greetings, thanks and goodbyes ("hi", "thanks a lot") get a fixed reply from `backend/app/persona/small_talk.py`, without an AI call.

**Optional support check** (`backend/app/ai/guardrails/support_check.py`, off by default). With `SUPPORT_CHECK_ENABLED=true`, the smart model reads the answer and the text of the cited pages, and says "yes", "partly" or "no" ([check on 18 rated answers](EVALUATION.md#citation-support)):

- **yes:** the answer is shown as it is.
- **partly:** the answer is shown with a fixed note at the top.
- **no:** the tutor asks the model once more, as above. If the second answer also gets "no", the student sees the "could not verify" text.
- **No verdict** (for example, the provider's limit is reached): the student sees the "could not verify" text, never an unchecked answer.

It costs one more AI call per answer, or two more when an answer gets a "no".

**What this check does not do:**

- Without the optional support check, it does not check that the page really says what the answer says.
- One correct citation is enough for the whole answer. Other sentences without a citation are not marked.

**Other safety checks** (`backend/app/ai/guardrails/`):

- A message length limit.
- A distress check: the reply is a fixed supportive message from `wellbeing_copy.md`, no AI call is made, and the persona is turned off.
- An injection check.
- An academic-integrity hint for graded-work questions, which asks the AI to guide rather than give the answer.
- Safety events are logged **without** message text (`guardrail_events` table).

### 4.7 Mastery score

File: `backend/app/learning/mastery.py`, called from `backend/app/api/quizzes.py`.

For one student and one topic, using **all** quiz attempts on that topic:

```
weight_i = max(0.01, difficulty_i) × 2^(−days_ago_i / 7)
mastery  = Σ (weight_i × correct_i) / Σ weight_i
```

- `correct_i` is 1 or 0.
- `difficulty_i` is the question's difficulty number, written by the AI when the question is made (default 1.0).
- The half-life is **7 days**: an attempt from a week ago counts half as much as one today.
- No attempts gives 0. The result is rounded to 4 decimals and kept between 0 and 1.

### 4.8 Weak topics

File: `backend/app/learning/weak_topics.py`, called from `backend/app/api/progress.py`.

A topic is weak if `mastery < 0.60`. Weak topics are ranked by:

```
priority = (0.60 − mastery) × relevance × (1 + 0.05 × min(days_since_practice, 30))
```

- `relevance` is always 1.0 today; no caller sets it.
- `days_since_practice` comes from the last mastery update. A topic never practised counts as 30 days.

### 4.9 SM-2 spaced repetition

File: `backend/app/learning/srs.py`.

After each review the student rates recall from 0 (blackout) to 5 (perfect).

```
new_ease = max(1.3, ease + 0.1 − (5 − q) × (0.08 + (5 − q) × 0.02))
```

- **q ≥ 3 (remembered):**
  - first success: 1 day
  - second success: 6 days
  - after that: `round(previous_interval × new_ease)` days
  - The repetition count goes up by 1.
- **q < 3 (forgotten):** the repetition count goes back to 0, and the interval is 1 day.
- New cards start with ease **2.5**. Ease never goes below **1.3**.
- The card is due on `review_time + interval`.

### 4.10 Study planner

File: `backend/app/learning/planner.py`. The AI only rewords titles and tasks (`backend/app/ai/roadmap/roadmap_gen.py`).

**Inputs:** number of days, hours per day, level, the course topics and mastery scores.

**Rules:**

1. Daily minutes = `max(15, round(hours_per_day × 60))`. Every day gets exactly this budget.
2. Topics are sorted by mastery, lowest first. A topic with no score counts as 0.
3. Each normal day takes the next topic. When all topics are used, the list repeats.
4. Some days are **review days**. They revisit the most recent topic.

   | Level | Review ratio | Review day every | Task length target |
   |---|---|---|---|
   | beginner | 0.30 | 3rd day | 25 min |
   | intermediate | 0.20 | 5th day | 40 min |
   | advanced | 0.10 | 10th day | 50 min |

   The review day is every `max(3, round(1 / ratio))` days, never on day 1.
5. A day is split into **2 to 4 tasks**: `clamp(round(daily_minutes / task_target), 2, 4)`. Minutes are shared evenly.
6. **Re-planning** keeps completed and started days unchanged (a day is started once a task is ticked or it has a lesson) and re-plans the other days with the new mastery scores. Topics of kept days are skipped unless every topic is in one.

### 4.11 Focus and drowsiness detection

All of this runs **in the browser**. Files are in `frontend/src/workers/` and `frontend/src/buddy/`.

**Capture** (`signalManager.ts`, `face-signals.worker.ts`):

- The camera is off by default.
- When on, about **8 frames per second** (one every 125 ms) at an ideal 640×480 go to a Web Worker.
- The worker runs MediaPipe FaceLandmarker. The WASM files are bundled with the app.
- Each frame is closed right after use. No image is stored or sent.

**Signals per frame:**

- **Eye closure** = `max(blink score, EAR closure)`:
  - The blink score is the average of MediaPipe's `eyeBlinkLeft` and `eyeBlinkRight` scores.
  - The EAR (eye aspect ratio) uses 6 landmarks per eye: `EAR = (|p2−p6| + |p3−p5|) / (2 × |p1−p4|)`, averaged over both eyes.
  - EAR closure = `clamp((0.24 − EAR) / 0.11, 0, 1)` when EAR < 0.22, otherwise 0.
- **Yawn signal:** MediaPipe's `jawOpen` score.
- **Head pose:** pitch, yaw and roll, from MediaPipe's face transform. Negative pitch means looking down (until 2026-12-28 the sign was the wrong way round).
- **Quality score** (0–100) = `60 × share of landmarks inside the frame + 40 × min(1, face_area / 0.08)`.

**Calibration** (`calibration.ts`; the live camera path in `signalManager.ts` uses **15 s**, the buddy engine's own copy uses 20 s):

- Collect frames where a face is present and quality ≥ 40.
- After 15 s **and** at least 30 such frames, compute the student's normal eye closure. The 15 s start when the face is first seen, and start again if it is lost for more than 1 s.
- Then set:
  - `closed_threshold = clamp(mean + max(0.25, 3 × std), 0.55, 0.75)`
  - yawn threshold 0.65
  - nod threshold = mean pitch − 20°
- Before calibration the defaults are 0.55, 0.45 and −25°.

**Quality gate** (`qualityGate.ts`). If a face is present but quality < 40, the buddy switches to "presence only", stops judging drowsiness, and says it cannot see well.

**Drowsiness score** (`drowsiness.ts`), 0–100, over a rolling **60 s** window:

```
perclos_score = clamp((PERCLOS − 0.08) / 0.22 × 100, 0, 100)    # PERCLOS = share of frames with eyes closed
closure_score = min(100, 50 × long_closures)                    # closures ≥ 1200 ms
yawn_score    = min(100, 40 × yawns)                            # jawOpen ≥ yawn threshold for ≥ 1000 ms
nod_score     = min(100, 40 × nods)                             # pitch dip below nod threshold, then recovery; off in "book notes" mode
raw   = 0.60 × perclos_score + 0.20 × closure_score + 0.10 × yawn_score + 0.10 × nod_score
raw   = raw × sensitivity        # relaxed 0.75, balanced 1.0, strict 1.25 (the live path uses balanced)
score = EMA(raw, alpha = 0.15)
```

**Focus states** (`focusEvaluator.ts`):

| State | When |
|---|---|
| disabled | camera off |
| paused | browser tab hidden |
| uncertain | no face, or quality < 35. This is **never** counted as distraction. If a face was seen and is then missing for 8 s, a `left_frame` reminder is shown and, unless muted, spoken (at most one per absence, 60 s apart); the state stays uncertain and nothing is counted |
| drowsy | any of: yawn ≥ 900 ms; eye closure ≥ 850 ms; 3 slow blinks (≥ 280 ms) within 12 s; drowsiness score ≥ 60 |
| looking away | head turned past the limits for ≥ **8 s** |
| focused | otherwise |

- Head-turn limits: in screen mode, yaw > 28° or pitch outside ±25°. In "book notes" mode, yaw > 40° or pitch > 30°.
- Alerts repeat at most once every **60 s**.

**Attention and the saved focus number** (`attention.ts`, `engine.ts`):

- The attention score is a smoothed (EMA, alpha 0.2) mix of:
  - face present: +30
  - looking at the screen: +50
  - keyboard or mouse used in the last 45 s: +20
  - no input for over 3 min: −15
- A hidden tab cuts attention quickly.
- The session's `focus_avg` = average attention score / 100 over work-phase study time **while the camera runs**. Without the camera nothing is saved. Sessions saved before 2026-12-23 can hold a made-up 0.85.
- `drowsy_minutes` counts time with a drowsiness score ≥ 50.
- Only these numbers, the Pomodoro count and break outcomes are sent to the backend.

These thresholds are rules of thumb, **not** clinical measures. The buddy says "you might be getting tired", never "you are sleepy". Accuracy on real people: **not measured** ([EVALUATION.md](EVALUATION.md#4-not-measured)).

### 4.12 Tone of the buddy and tutor

File: `backend/app/buddy/tone.py`.

The tone is chosen by fixed rules, never by the AI. The first rule that matches wins:

1. Distress: persona **off**.
2. Quiz in progress, or the student chose "serious": **serious**.
3. Break prompt: **check-in**.
4. Mastery milestone: **hype**.
5. 2 or more recent misses: **patient**.
6. Returning after 24 hours or more, not yet teased this session, and the tone setting is "full" or "balanced": **playful**.
7. Otherwise: **patient**.

The persona changes wording only. Grounding rules come first in the prompt, and citations stay `[doc p.N]`.

### 4.13 Rate limits and AI usage

File: `backend/app/core/quota.py`.

- **Per-user limits per minute**, over a sliding 60 s window stored in Postgres (`rate_limit_events`, shared by all backend workers):

  | Limit | Default |
  |---|---|
  | chat | 20 |
  | uploads | 5 |
  | generation (quiz, flashcards, plan, lessons) | 10 |
  | buddy | 60 |

  Over the limit, the reply is HTTP 429 with a `Retry-After` header.
- **Daily cap:** each user may make **150** AI calls a day (`USER_DAILY_LLM_CALLS`).
- Every AI call that is served is counted once in `llm_usage` (per user, day, provider and model; calls and tokens).
- A single request may make at most **6** AI calls (`REQUEST_MAX_LLM_CALLS`).

---

## 5. AI models used

| Job | Model role | Default models (provider: model) |
|---|---|---|
| Tutor answers, quiz questions, flashcards, lessons | **smart** (`MODEL_SMART`) | groq: `openai/gpt-oss-120b`; openrouter: `meta-llama/llama-3.3-70b-instruct`; google: `gemini-1.5-pro`; cerebras: `llama3.3-70b` |
| Chat routing, query rewrite, topic grouping, plan wording, insights, weekly recap | **fast** (`MODEL_FAST`) | groq: `openai/gpt-oss-20b`; openrouter: `meta-llama/llama-3.1-8b-instruct`; google: `gemini-1.5-flash`; cerebras: `llama3.1-8b` |
| Embeddings | — | `BAAI/bge-m3`, revision `5617a9f6…` ([4.2](#42-embeddings-bge-m3)) |
| Face landmarks (browser) | — | MediaPipe FaceLandmarker (`@mediapipe/tasks-vision`) |

**How providers are chosen.**

- Providers are tried in the order of `LLM_CHAIN`. The default order is `groq, openrouter, cerebras, google`; only providers with a key are used.
- Failed calls are retried (`LLM_MAX_RETRIES=2`, with a short random back-off). An empty reply counts as a failed call.
- The next provider is tried at once, without a retry, when a provider is over its limit or out of credit (HTTP 429, 402; other keys of that provider first) or refuses the request, for example because it is too long for the model (HTTP 400, 413, 422). Broken JSON from Groq (`json_validate_failed`) is retried.
- Groq `gpt-oss` models think before they write, and that uses up the output limit. `GPT_OSS_REASONING_EFFORT` (default `low`) keeps it short.
- OpenRouter sets credit aside for the longest possible reply and answers HTTP 402 if the balance is too small. `OPENROUTER_MAX_TOKENS` (default 4096) limits the reply.
- When the smart model of every provider fails, the fast model answers (`LLM_SMART_FALLS_BACK_TO_FAST`, on by default). Groq counts its limits per model, so this often works when `gpt-oss-120b` is over its limit. The answer can be weaker. The Paper 1 script turns this off.
- After **3** failures in a row, a provider is tried last for **30 s** (circuit breaker). All requests of one backend process share this. A request that a provider rejects (HTTP 400, 413, 422) or answers with an empty reply does not count.
- Each call times out after **30 s**.
- **Groq's free limit is small.** On 2026-12-13 the project's key allowed 8,000 tokens a minute and 1,000 requests a day per model. One tutor answer uses about 5,000 tokens and a quiz can use more, so two in the same minute can reach the limit. The next provider is then tried.

The browser run used OpenRouter's Llama 3.3 70B and Llama 3.1 8B. Groq moved to the `gpt-oss` models on 2026-12-13, because its API no longer offered the Llama models named before. The Google models in the code defaults (`gemini-1.5-pro`, `gemini-1.5-flash`, in `config.py` and `gateway.py`) are listed as shut down (September 2025) in Google's Gemini API release notes. `.env.example` therefore sets Google's "latest" aliases instead: `gemini-pro-latest` (smart) and `gemini-flash-latest` (fast). These follow Google's newest release, so the exact model can change without notice. A `.env` without `MODEL_SMART` / `MODEL_FAST` falls back to the shut-down names, and Google calls then fail over to the next provider. The aliases have not been tried in a live run.

---

## 6. Privacy

**Stays on the student's device:**

- Camera frames and face landmarks (processed in the browser worker, then closed).
- Voice input and speech output (the browser's Web Speech API). Some browsers may send speech to their own cloud service; that depends on the browser, not on PadhAI.

**Sent to and stored by the PadhAI backend (your server and database):**

- Account details from Firebase (user ID, email, display name).
- Uploaded files (on the server's disk), their text chunks and embeddings.
- Chat messages (**full text** is stored, so the history can be shown), quiz questions and answers, flashcards, plans, lessons, and the student's own lesson notes.
- Study-session numbers only: Pomodoro count, `focus_avg`, `drowsy_minutes`, break outcomes.
- AI usage counts (no text). Safety events (no text).
- Request logs: method, route, status and time taken. Message text and document text are not logged.

**Sent to outside services:**

| Service | What it receives |
|---|---|
| AI providers (Groq, OpenRouter, Google AI Studio, Cerebras) | The question, the retrieved chunk text, recent chat turns, and the text needed for quizzes, flashcards, plans, lessons, topic names and recaps |
| Firebase Authentication (Google) | Sign-in details |
| Hugging Face (only if `EMBED_PROVIDER=huggingface`) | Chunk text and questions, for embeddings. With the default `local` setting, embeddings are computed on your server. |
| DuckDuckGo or Tavily, YouTube Data API (lessons only) | Topic and lesson search words |
| Sentry (only if `SENTRY_DSN` is set) | Error reports, with keys and text fields removed |

**Deleting data.**

- Deleting a course deletes its documents, files, chunks, topics, quizzes, flashcards, plans, lessons, lesson notes, chats and sessions.
- `DELETE /api/me` deletes the account and everything linked to it.
- Copies already sent to AI providers are under those providers' policies.

The in-app privacy page is `frontend/src/pages/PrivacyPage.tsx`.

---

## 7. Known limitations

**Retrieval and answers**

1. The sufficiency check never blocks in practice ([4.5](#45-sufficiency-check)), and keyword search needs every word of the question to match ([4.4](#44-hybrid-search)).
2. By default the citation check looks at pages, not at meaning. The optional support check does, but it is off, and on Groq's free limit (8,000 tokens a minute) questions asked quickly one after another can lose their check and be hidden ([4.6](#46-citation-checking)). If the model leaves out its citations twice, a correct answer is hidden.
3. Documents uploaded before commit `ff5c861` keep their old chunks, which can carry the wrong page number. Re-upload them.

4. Tanglish questions are found by a word list (`TANGLISH_WORDS` in `backend/app/persona/prompt_builder.py`). A spelling that is not in the list can still get an English answer.

**Upload and storage**

5. Scanned PDFs need the optional `indra-ocr` package; it has not been tested. Image uploads are rejected.
6. The real name of a PDF uploaded before migration `014` was not kept; migration `016` names it after its course (for example `Biology.pdf`). Upload it again to see the real name.
7. Uploaded files are stored on local disk only. S3/R2 storage is not built; the backend refuses to start with `STORAGE_BACKEND=s3`.

**Chat**

8. Chat "streaming" is simulated. The full answer is made first, then sent word by word.

**Learning features**

9. Lesson self-check scores update the lesson's progress, not topic mastery (the browser calculates them).

**Buddy**

10. All buddy lines are marked `reviewed_by: "pending"`. A native-speaker review is not done.
11. The mascot is a placeholder drawing. The Rive artwork is not made.
12. Focus and drowsiness thresholds have not been checked against real people.

**Operations**

13. Each AI provider is limited to 60 requests per minute in code, not read from settings.
14. The backend Docker image does not include local embeddings ([OPERATIONS.md](OPERATIONS.md#2-limits-of-the-current-code-that-affect-hosting)).
15. Brand name clearance (trademark, domains) is not done ([OPERATIONS.md](OPERATIONS.md#7-before-a-public-launch)).

---

## 8. Future work

Taken from the limitations above. **No plans or order have been decided.** This is a list of options, not a roadmap.

- Calibrate the sufficiency threshold on a real embedder and dataset, then fix it.
- Measure the support check on more rated answers, then decide whether to turn it on.
- Build OCR for scanned notes and images, and measure its error rate on handwriting.
- Implement S3/R2 storage.
- Real token streaming for chat.
- Native-speaker review of all buddy lines.
- Commission the Rive mascot artwork.
- Validate focus and drowsiness signals with real users, with consent.
- Consider FSRS instead of SM-2 (`srs.py` is built so it can be swapped).

---

## 9. Open questions

Answered by the team on 2026-12-12:

- Real users: none yet.
- Novelty: not established ([§1](#1-the-problem-and-the-users)).
- Future work: no plans or order decided.
- Google models: the code-default `gemini-1.5-*` names are shut down; `.env.example` uses the `-latest` aliases ([§5](#5-ai-models-used)).

Still open:

- Where should evaluation results be kept under version control ([EVALUATION.md §5](EVALUATION.md#5-what-is-still-missing-for-a-paper))?
- The items the team does not know are listed in [EVALUATION.md](EVALUATION.md) and [OPERATIONS.md](OPERATIONS.md) as "Unknown".

---

## 10. Glossary

| Word | Meaning |
|---|---|
| **Chunk** | A short piece of a document (about one page or less), stored with its page number. |
| **Embedding** | A list of 1024 numbers that captures what a text means. Similar texts get similar lists. |
| **BGE-M3** | The open embedding model PadhAI uses, made by BAAI. |
| **Cosine similarity** | A number from −1 to 1 saying how alike two embeddings are. Higher means more alike. |
| **pgvector / halfvec** | A Postgres add-on that stores embeddings and searches them quickly. `halfvec` stores each number in 16 bits to save space. |
| **Hybrid search** | Searching by meaning (embeddings) and by words (keywords) together. |
| **RRF (Reciprocal Rank Fusion)** | A way to merge two ranked lists. A chunk near the top of either list scores high. |
| **Sufficiency check** | The test that decides whether the notes contain enough to answer. |
| **Citation** | A page reference like `[doc p.3]` that shows where an answer came from. |
| **Grounded** | Based on the student's own notes, not on outside knowledge. |
| **LLM** | Large language model: the AI that writes answers, questions and plans. |
| **Smart / fast model** | A larger, slower model for important text, and a smaller, quicker model for simple jobs. |
| **Router** | The part that decides which helper (tutor, quiz, flashcards, plan, insights) handles a chat message. |
| **Mastery** | A 0–1 score of how well a student knows a topic, from quiz results, with recent results counting more. |
| **Weak topic** | A topic with mastery below 0.60. |
| **SM-2** | A classic rule for spacing flashcard reviews: well-remembered cards come back later. |
| **Pomodoro** | A study method: work for a set time, then take a short break. |
| **EAR (eye aspect ratio)** | Eye height divided by eye width, from face landmarks. It drops when the eye closes. |
| **PERCLOS** | The share of time the eyes are closed. A common sign of tiredness. |
| **EMA** | Exponential moving average: a running average that changes slowly, so one odd frame does not matter. |
| **Calibration** | The first seconds of a camera session, used to learn the student's normal eye openness. |
| **Prompt injection** | Text inside a document that tries to give orders to the AI. |
| **Tanglish** | Tamil written in English letters, mixed with English. |
| **Persona** | The buddy's character and way of speaking (Parama-AI, a friendly college senior). |
| **FakeEmbedder / FakeLLM** | Stand-ins used in tests. They give fixed, meaningless output, so results from them say nothing about quality. |
