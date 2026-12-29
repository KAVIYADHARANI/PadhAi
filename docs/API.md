# PadhAI: API

Every HTTP endpoint of the backend, read from the running app's OpenAPI schema (35 paths, 41 operations) on 2026-12-12.
When the backend runs locally, interactive docs are at `http://127.0.0.1:8000/docs`; that page is always up to date, this file is a guide.

---

## Rules for all endpoints

- **Sign-in.** Everything under `/api/` needs the header `Authorization: Bearer <Firebase ID token>`. `GET /health` is public.
- **Who you are.** The user comes only from the token. A request can only see its own user's data. Every course query also checks that the course belongs to that user (404 otherwise).
- **Rate limits.** These are per user per minute ([PROJECT_CONTEXT.md §4.13](PROJECT_CONTEXT.md#413-rate-limits-and-ai-usage)):
  - **chat**: chat and lesson chat
  - **upload**: document upload
  - **generate**: quizzes, flashcards, roadmap, lessons
  - **buddy**: buddy settings and lines

  Over the limit, the reply is `429` with a `Retry-After` header.
- **Daily AI quota.** AI endpoints also check the daily cap on AI calls (`429` when reached).
- **AI keys.** Endpoints that need an AI model return `400` with a clear message if no provider key is set, and mostly `503` if the AI fails.

---

## Health and account

| Method | Path | What it does |
|---|---|---|
| GET | `/health` | `{"status": "ok", "database": "connected" or "disconnected", "product": …, "mascot": …}` |
| GET | `/api/me` | The signed-in user. Creates the user row on first sign-in. |
| DELETE | `/api/me` | Deletes the account and everything linked to it: courses, files, chunks, chats, flashcards, sessions, buddy settings, usage rows. |

## Dashboard

| Method | Path | What it does |
|---|---|---|
| GET | `/api/dashboard?tz=Asia/Kolkata` | Numbers for the dashboard: `course_count`, `due_cards`, `focus_avg_7d`, `streak_days`, `trend` (7 days of `focus_pct`, `drowsy_minutes`, `sessions`), `mastery` (up to 6 topics). Days and streaks use the `tz` time zone (an IANA name); the reply echoes it as `timezone`. An unknown zone returns `422`. Without `tz`, UTC is used. |

## Courses, documents and topics

| Method | Path | What it does |
|---|---|---|
| POST | `/api/courses` | Create a course: `name`, `goal_days`, `hours_per_day`, `level` → `201` |
| GET | `/api/courses` | List your courses |
| DELETE | `/api/courses/{course_id}` | Delete a course and everything in it, including stored files → `204` |
| POST | `/api/courses/{course_id}/documents` | Upload one file (multipart field `file`). **PDF only.** Images return `400` ("not supported yet"). Max `MAX_UPLOAD_MB` (25). Starts background processing → `201` with status `queued`. |
| GET | `/api/courses/{course_id}/documents` | List documents with `status`, `pages`, `pages_ocr`, `ocr_avg_conf`, `chunks_count`, `is_indexed` |
| GET | `/api/documents/{document_id}` | One document's status (`queued`, `processing`, `ready`, `failed` with `error`). The UI polls this. |
| DELETE | `/api/courses/{course_id}/documents/{document_id}` | Delete a document, its file, chunks, and the topics that nothing else uses → `204` |
| POST | `/api/courses/{course_id}/documents/{document_id}/reprocess` | Process a stored document again (needs the original file on disk). `409` while a run is active |
| GET | `/api/courses/{course_id}/topics` | Topics with `module_name`, `description`, `learning_objective`, `chunks_count`, `pages`, `grouping_method` (`llm` or `heuristic`) |
| POST | `/api/courses/{course_id}/reprocess-topics` | Group the course's chunks into topics again. Replaces the old grouping; topics with student work stay. `503` if the AI is down, and nothing changes. |
| GET | `/api/courses/{course_id}/recap` | Weekly recap: numbers (`stats`, `has_activity`) plus a short summary. There is no AI call when there was no activity or the numbers did not change. |

## Chat

| Method | Path | What it does |
|---|---|---|
| GET | `/api/courses/{course_id}/chat/history` | Saved messages for the course |
| DELETE | `/api/courses/{course_id}/chat/history` | Delete the course's chat history → `204` |
| POST | `/api/courses/{course_id}/chat` | Ask the tutor (the flow is in [ARCHITECTURE.md §3](ARCHITECTURE.md#3-chat-flow)) |

**Request body** (`ChatRequest`, `backend/app/api/chat.py`):

```json
{
  "message": "Explain cache associativity",
  "intent": null,
  "stream": false,
  "academic_integrity": true,
  "action": null,
  "minutes_since_last_session": null,
  "recent_miss_count": 0,
  "quiz_active": false,
  "mastery_event": false,
  "break_prompt": false,
  "teased_this_session": false,
  "user_tone_setting": "balanced"
}
```

- `message`: 1 to 4000 characters.
- `intent`: an explicit UI intent; it skips the router.
- `intent: "confirm"` together with `action` (`{"agent": …, "topic_hint": …}`) runs a write action the student confirmed: quiz, flashcards or roadmap.
- `user_tone_setting`: one of `full`, `balanced`, `serious`, `english_only`.

**JSON reply** (`stream: false`), fields of `ChatResponse`:

| Field | Meaning |
|---|---|
| `reply` | The answer, with a "Sources" list appended |
| `clean_answer` | The answer without the "Sources" list |
| `sources` | Each source has `document_id`, `document_name`, `page`, `chunk_id`, `heading`, `excerpt` (up to 280 characters) |
| `citations` | For example `["[doc p.3]"]`. The PDF is named in `sources` |
| `tone` | The chosen tone |
| `is_sufficient` | `false` for refusals and model declines |
| `grounding_status` | One of `grounded`, `unverified`, `insufficient`, `blocked`, `fallback` (labelled general-knowledge answer, only with `FALLBACK_ENABLED=true`). In chat history it is `null` for user messages and for replies saved before migration `011` |
| `agent`, `route_source`, `route_confidence` | Which helper answered, and how it was chosen |
| `confirmation_chip`, `follow_up_chip`, `follow_up_agent`, `pending_action`, `action_result` | Confirmation and follow-up data for write actions |

**Streaming reply** (`stream: true`, or the header `Accept: text/event-stream`). Server-Sent Events, in this order:

1. `agent`: `{"agent", "confidence"}`
2. `route_source`: `{"source": "ui" | "rule" | "cache" | "llm"}`
3. `chip` (optional): `{"confirmation_chip", "follow_up_chip", "follow_up_agent", "pending_action"}`
4. `token` (repeated): `{"token"}`. The full answer is made first, then sent word by word.
5. `replace` (only when grounding failed): `{"reply": "I could not verify this from your uploaded course documents.", "reason": "unverified_grounding"}`
6. `citations`: `{"citations", "sources"}`
7. `action_result` (only after a confirmed write action): a link to the result's tab
8. `done`: `{"status": "completed", "tone", "is_sufficient", "grounding_status"}`

## Quizzes and progress

| Method | Path | What it does |
|---|---|---|
| POST | `/api/quizzes` | Get or generate questions: `course_id`, `topic_id`, `count` (1–20). Without `topic_id`: one question from every topic; `topics_without_question` names those that got none |
| POST | `/api/attempts` | Submit `question_id`, `selected_answer`, `time_ms`. Graded by code; updates mastery → `201` with `correct` and `new_mastery_score`. |
| GET | `/api/progress/{course_id}` | Mastery per topic and ranked `weak_topics` (below 0.60) |

## Roadmap and lessons

| Method | Path | What it does |
|---|---|---|
| GET | `/api/courses/{course_id}/roadmap` | The plan and completion numbers (alias: `GET /api/roadmap/{course_id}`) |
| POST | `/api/courses/{course_id}/roadmap?overwrite=false` | Make the plan (planner + AI wording) |
| PATCH | `/api/courses/{course_id}/roadmap/{item_id}` | Mark a day or a task (`task_id`, `task_completed`) done |
| POST | `/api/courses/{course_id}/roadmap/replan` | Re-plan the remaining days and keep completed and started ones (alias: `POST /api/roadmap/{course_id}/replan`) |
| GET | `/api/courses/{course_id}/roadmap/{item_id}/tasks/{task_id}/lesson` | A task's lesson |
| POST | `/api/courses/{course_id}/roadmap/{item_id}/tasks/{task_id}/lesson?overwrite=false` | Make the lesson: notes, key terms, examples, misconceptions, exercises, self-checks, web and YouTube links |
| GET | `…/lesson/progress` | Lesson progress (created if missing) |
| PATCH | `…/lesson/progress` | Update sections, exercises, reflection, time, completion, quiz score |
| POST | `…/lesson/chat` | Ask the tutor about this lesson (same chat graph, lesson context added). Optional `history`: up to 6 earlier messages, each `{"role", "content"}` |

**The student's own lesson notes** (one note per lesson, up to 50,000 characters; no AI is used):

| Method | Path | What it does |
|---|---|---|
| GET | `/api/courses/{course_id}/notes` | All the student's notes in the course, last changed first. `item_id` and `task_id` say where the lesson opens; they are null once the lesson is gone. `sources` are the lesson's sources |
| PUT | `/api/courses/{course_id}/notes` | Create or replace the note of a lesson: `{"lesson_id", "body"}` |
| DELETE | `/api/courses/{course_id}/notes/{note_id}` | Delete a note |

## Flashcards

| Method | Path | What it does |
|---|---|---|
| POST | `/api/flashcards/generate` | Make cards: `course_id`, optional `topic_id`, `count` (1–20). Duplicates are skipped. `404` for a topic of another course. |
| GET | `/api/flashcards/due?course_id=…` | Cards due now |
| GET | `/api/flashcards?course_id=…&topic_id=…` | All cards, with `total_count` and `due_count` |
| POST | `/api/flashcards/{card_id}/review` | Rate recall 0–5; returns the new `reps`, `interval_days`, `ease_factor`, `next_due_date` (SM-2) |
| DELETE | `/api/flashcards/{card_id}` | Delete a card → `204` |

## Study sessions and buddy

| Method | Path | What it does |
|---|---|---|
| POST | `/api/sessions` | Start a study session (`course_id`) → `201` |
| PATCH | `/api/sessions/{session_id}` | Update `pomodoros`, `focus_avg`, `drowsy_minutes`, or `ended: true` |
| POST | `/api/sessions/{session_id}/breaks` | Record a break: `break_type`, `outcome` (`accepted`, `dismissed`, `ignored`), `cooldown_at_time_s` → `201` |
| GET | `/api/buddy/settings` | Buddy settings (created with defaults if missing) |
| PATCH | `/api/buddy/settings` | Update `persona_pack`, `tone_mode`, `address_term`, `sensitivity`, `camera_enabled` |
| GET | `/api/buddy/line?trigger=…&tone=…` | One line from the line bank. Unknown triggers get the pack's fallback line. |
