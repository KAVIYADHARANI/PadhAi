# PadhAI — API Documentation

All endpoints under `/api/*` require a valid Firebase ID token in the `Authorization: Bearer <token>` header. `GET /health` is public. FastAPI also exposes interactive OpenAPI / Swagger docs at `http://127.0.0.1:8000/docs` when running locally.

---

## 1. Health & Account

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/health` | Public | Returns `{"status": "ok", "database": "connected" \| "disconnected", "product": ..., "mascot": ...}` |
| `GET` | `/api/me` | Bearer | Returns the authenticated `User` profile (creates row on first sign-in from verified `firebase_uid`) |
| `DELETE` | `/api/me` | Bearer | Permanently deletes user account and cascades all courses, files, chunks, chats, flashcards, sessions, `buddy_state`, `llm_usage`, and `guardrail_events` |

---

## 2. Courses, Documents & Topics

| Method | Path | Description |
|---|---|---|
| `POST` | `/api/courses` | Create a course (`name`, `goal_days`, `hours_per_day`, `level`) — `201 Created` |
| `GET` | `/api/courses` | List all courses owned by the authenticated user |
| `DELETE` | `/api/courses/{course_id}` | Cascade-delete a course, stored files, chunks, topics, quizzes, attempts, roadmap, lessons, flashcards, chats, and sessions (`204`) |
| `POST` | `/api/courses/{course_id}/documents` | Multipart file upload (`file`). Validates extension (`.pdf`, `.png`, `.jpg`, `.jpeg`, `.tiff`), MIME type, non-empty body, and `MAX_UPLOAD_MB` (default `25`). Enforces `RATE_LIMIT_UPLOAD_RPM`. Queues background ingestion (`201 Created`) |
| `GET` | `/api/courses/{course_id}/documents` | List documents in a course with `status`, `pages`, `pages_ocr`, `ocr_avg_conf`, `chunks_count`, `is_indexed` |
| `DELETE` | `/api/courses/{course_id}/documents/{document_id}` | Delete a document, its stored file, its chunks, and `chunk_topics` links (`204`) |
| `POST` | `/api/courses/{course_id}/documents/{document_id}/reprocess` | Re-queue ingestion for an existing document |
| `GET` | `/api/documents/{document_id}` | Poll ingestion status for a document owned by the user |
| `GET` | `/api/courses/{course_id}/topics` | List extracted syllabus topics with `module_name`, `description`, `learning_objective`, `chunks_count`, and `pages` |
| `POST` | `/api/courses/{course_id}/reprocess-topics` | Re-run conceptual topic grouping (`MODEL_FAST`) across existing course chunks |
| `GET` | `/api/courses/{course_id}/recap` | Generate a weekly study recap over numeric session/quiz/flashcard/mastery aggregates (uses `LLMGateway` with deterministic fallback) |

---

## 3. Orchestrated Chat & SSE Streaming

### `GET /api/courses/{course_id}/chat/history`
Returns persisted `ChatHistoryResponse` (`course_id`, `thread_id`, ordered `messages`).

### `DELETE /api/courses/{course_id}/chat/history`
Deletes the course `ChatThread` and all persisted `ChatMessageRecord` rows (`204`).

### `POST /api/courses/{course_id}/chat`
Enforces `RATE_LIMIT_CHAT_RPM` and `USER_DAILY_LLM_CALLS`, persists the user message, runs `tutor_app` (`guard_in -> router -> specialist -> guard_out`), and persists the assistant reply.

**Request body (`ChatRequest`):**
```json
{
  "message": "Explain cache associativity",
  "intent": null,
  "stream": false,
  "academic_integrity": true,
  "minutes_since_last_session": null,
  "recent_miss_count": 0,
  "quiz_active": false,
  "mastery_event": false,
  "break_prompt": false,
  "teased_this_session": false,
  "user_tone_setting": "balanced"
}
```

**Standard JSON Response (`stream: false`):**
Returns `ChatResponse` (`reply`, `clean_answer`, `sources`, `citations`, `tone`, `is_sufficient`, `grounding_status`, `agent`, `route_source`, `route_confidence`, `confirmation_chip`, `follow_up_chip`).

**SSE Streaming Response (`stream: true` or `Accept: text/event-stream`):**
Emits ordered Server-Sent Events:
1. `event: agent` -> `{"agent": "tutor", "confidence": 1.0}`
2. `event: route_source` -> `{"source": "rule" | "ui" | "llm" | "cache"}`
3. `event: chip` *(optional)* -> `{"confirmation_chip": ..., "follow_up_chip": ...}`
4. `event: token` *(repeated)* -> `{"token": "... "}`
5. `event: replace` *(if `grounding_status` is `"unverified"` or `"failed"`)* -> `{"reply": "I could not verify this from your uploaded course documents.", "reason": "unverified_grounding"}`
6. `event: citations` -> `{"citations": ["[doc p.3]"], "sources": [...]}`
7. `event: done` -> `{"status": "completed", "tone": "...", "is_sufficient": true, "grounding_status": "grounded"}`

---

## 4. Quizzes, Attempts & Progress

| Method | Path | Description |
|---|---|---|
| `POST` | `/api/quizzes` | Generate or retrieve grounded MCQs (`course_id`, `topic_id`, `count` 1–20) |
| `POST` | `/api/attempts` | Submit `question_id`, `selected_answer`, `time_ms`; grades deterministically and updates `mastery` (`201 Created`) |
| `GET` | `/api/progress/{course_id}` | Returns per-topic mastery scores and ranked `weak_topics` IDs (threshold `0.60`) |

---

## 5. Study Roadmap & Interactive Task Lessons

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/courses/{course_id}/roadmap` | Get course roadmap and completion metrics (alias: `GET /api/roadmap/{course_id}`) |
| `POST` | `/api/courses/{course_id}/roadmap?overwrite=false` | Generate roadmap using deterministic planner + `MODEL_FAST` wording |
| `PATCH` | `/api/courses/{course_id}/roadmap/{item_id}` | Update `completed`, or `task_id` + `task_completed` (auto-updates day completion) |
| `POST` | `/api/courses/{course_id}/roadmap/replan` | Re-plan uncompleted days from updated mastery while preserving completed days (alias: `POST /api/roadmap/{course_id}/replan`) |
| `GET` | `/api/courses/{course_id}/roadmap/{item_id}/tasks/{task_id}/lesson` | Retrieve generated interactive lesson for a task |
| `POST` | `/api/courses/{course_id}/roadmap/{item_id}/tasks/{task_id}/lesson?overwrite=false` | Generate lesson notes, key terms, worked examples, misconceptions, exercises, self-checks, web docs, and YouTube tutorials |
| `GET` | `/api/courses/{course_id}/roadmap/{item_id}/tasks/{task_id}/lesson/progress` | Retrieve or initialize `LessonProgress` |
| `PATCH` | `/api/courses/{course_id}/roadmap/{item_id}/tasks/{task_id}/lesson/progress` | Update sections, exercises, reflection, time spent, completion (syncs `RoadmapItem`), and quiz score (syncs `Mastery`) |
| `POST` | `/api/courses/{course_id}/roadmap/{item_id}/tasks/{task_id}/lesson/chat` | Context-aware lesson tutor scoped to the active lesson, section, or exercise |

---

## 6. Flashcards (SM-2 Spaced Repetition)

| Method | Path | Description |
|---|---|---|
| `POST` | `/api/flashcards/generate` | Generate deduplicated active-recall flashcards (`course_id`, optional `topic_id`, `count` 1–20) |
| `GET` | `/api/flashcards/due?course_id=...` | List flashcards where `due_date <= now` |
| `GET` | `/api/flashcards?course_id=...&topic_id=...` | List course flashcards with `total_count` and `due_count` |
| `POST` | `/api/flashcards/{card_id}/review` | Submit SM-2 quality rating (`0`–`5`) and return updated `reps`, `interval_days`, `ease_factor`, `next_due_date` |
| `DELETE` | `/api/flashcards/{card_id}` | Delete a flashcard (`204`) |

---

## 7. Study Sessions & Buddy Settings

| Method | Path | Description |
|---|---|---|
| `POST` | `/api/sessions` | Start a study session (`course_id`) — `201 Created` |
| `PATCH` | `/api/sessions/{session_id}` | Update `pomodoros`, `focus_avg`, `drowsy_minutes`, and/or `ended: true` |
| `POST` | `/api/sessions/{session_id}/breaks` | Record break outcome (`break_type`, `outcome`: `accepted \| dismissed \| ignored`, `cooldown_at_time_s`) — `201 Created` |
| `GET` | `/api/buddy/settings` | Get user `BuddyState` preferences (creates defaults if missing) |
| `PATCH` | `/api/buddy/settings` | Update `persona_pack`, `tone_mode`, `address_term`, `sensitivity`, `camera_enabled` |
| `GET` | `/api/buddy/line?trigger=...&tone=...` | Retrieve a reviewed line-bank dialogue line interpolated with the user's `address_term` |
