# PadhAI

[![CI](https://github.com/NANDAVELAN/PadhAi/actions/workflows/ci.yml/badge.svg)](https://github.com/NANDAVELAN/PadhAi/actions/workflows/ci.yml)

PadhAI is a study app that turns a student's own PDFs into a tutor that cites its pages, plus quizzes, flashcards and a study plan, with an optional study buddy called Parama-AI.
This page is the starting point; the full story is in [docs/PROJECT_CONTEXT.md](docs/PROJECT_CONTEXT.md).

> **Study smart.** · *Padikka vaa. Progress panna po!*

**Status:** a working prototype. Upload, chat and quizzes were tested end to end in a browser on 2026-12-12. Flashcards, the study plan, lessons, the dashboard after real use and the camera have not been tested in a browser yet. See [what works and what doesn't](docs/PROJECT_CONTEXT.md#3-features-and-their-status).

---

## Features

- **Tutor that cites pages.** Ask questions about your notes and get answers with `[doc p.N]` sources. It works in English or Tanglish, and the AI is told to decline when the notes don't cover the question.
- **Hybrid search.** Combines meaning-based search (pgvector) with Postgres keyword search, merged by reciprocal rank fusion.
- **Document processing.** Upload a PDF; it is split into chunks with exact page numbers, embedded with BGE-M3 and grouped into topics.
- **Quizzes and mastery.** Multiple-choice questions from your notes. Each answer updates a per-topic mastery score; topics below 60% become weak topics.
- **Flashcards.** Cards from your notes, scheduled with the SM-2 spaced-repetition rule.
- **Study plan and lessons.** A day-by-day plan with weak topics first, and a lesson for each task.
- **Dashboard and weekly recap.** Due cards, a 7-day focus trend, a streak and topic mastery, all from real data.
- **Study buddy.** A Pomodoro timer and mascot. Optional camera-based focus and drowsiness hints, computed entirely in the browser.
- **Provider failover.** All AI text calls go through one gateway that retries and switches provider when one fails.
- **Safety.** Every query is scoped to your own data. Uploaded documents are treated as untrusted. Distress messages get a fixed supportive reply. Rate limits and a daily AI quota apply.

How each part works, with formulas and thresholds: [PROJECT_CONTEXT.md §4](docs/PROJECT_CONTEXT.md#4-methods-in-detail).

## Tech stack

- **Frontend:** React 18, TypeScript, Vite, Tailwind CSS, Recharts, MediaPipe (in a Web Worker).
- **Backend:** Python 3.11, FastAPI, SQLAlchemy 2, Alembic, Pydantic v2, LangGraph.
- **Database:** PostgreSQL 16 with pgvector.
- **Auth:** Firebase Authentication.
- **AI:** OpenRouter, Groq, Cerebras or Google AI Studio for text; BGE-M3 for embeddings, on your CPU by default.

## Quick start

You need Git, Python 3.11 with [uv](https://docs.astral.sh/uv/), Node.js 20+, Docker Desktop, about 10 GB of free disk and 8 GB of RAM. The full guide, with macOS steps, Firebase setup and common errors, is [docs/SETUP.md](docs/SETUP.md).

**1. Install** (Windows PowerShell):

```powershell
cd backend
uv venv --python 3.11
uv pip install --index-url https://download.pytorch.org/whl/cpu torch
uv pip install -e ".[dev,local-embeddings]"
cd ..\frontend
npm install
cd ..
```

**2. Configure:** run `copy .env.example .env`, then:

- Choose a sign-in option: the Firebase emulator or a real Firebase project. See [SETUP.md §4a](docs/SETUP.md#4a-sign-in-emulator-or-real-firebase).
- Add at least one AI key. See [SETUP.md §4b](docs/SETUP.md#4b-an-ai-key-needed-for-chat-quizzes-and-flashcards).

**3. Run:**

```powershell
.\start_dev.ps1
```

**4. Open the app:**

| | URL |
|---|---|
| App | <http://localhost:5173> |
| API docs | <http://127.0.0.1:8000/docs> |
| Health check | <http://127.0.0.1:8000/health> |

## Tests

```powershell
cd backend
.venv\Scripts\python.exe -m pytest -q
cd ..\frontend
npm test
```

What has been measured about answer quality, and what hasn't, is in [docs/EVALUATION.md](docs/EVALUATION.md).

## Documentation

| Doc | Read it for |
|---|---|
| [docs/PROJECT_CONTEXT.md](docs/PROJECT_CONTEXT.md) | The problem, a student's journey, every feature and its status, exact methods, AI models, privacy, limitations, glossary |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Components, upload and chat flows (diagrams), database, key decisions |
| [docs/API.md](docs/API.md) | Every endpoint, chat request and streaming events |
| [docs/SETUP.md](docs/SETUP.md) | Windows and macOS setup, common errors, running tests |
| [docs/OPERATIONS.md](docs/OPERATIONS.md) | Hosting options and cost, backup and restore, keys, outages, launch checklist |
| [docs/EVALUATION.md](docs/EVALUATION.md) | What has been measured, what is invalid, what is missing for a paper |
| [CLAUDE.md](CLAUDE.md) | Commands and rules for AI coding sessions |

## Contributors

A two-person project. The [original repository](https://github.com/KAVIYADHARANI/PadhAi) is Kaviya's; this is Nandavelan's fork.

- **Nandavelan**: backend architecture, chat graph and AI harness, document processing and search, learning engine, lessons, UI integration.
- **Kaviya**: the Parama-AI study buddy, the MediaPipe focus and drowsiness monitor, screen notifications and rest timer.
