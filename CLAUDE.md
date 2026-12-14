# CLAUDE.md

Commands and rules for AI coding sessions in this repository.
For what PadhAI is and how it works, read [docs/PROJECT_CONTEXT.md](docs/PROJECT_CONTEXT.md) first; this file does not repeat it.

## Layout

- `backend/`: FastAPI app (`app/`), Alembic migrations (`alembic/`), tests (`tests/`).
- `frontend/`: React + Vite + TypeScript app (`src/`).
- `scripts/`: evaluation, load-test, re-embed and embedding-check scripts.
- `eval/`: evaluation datasets; `eval/results/` is gitignored.
- Docs: [README.md](README.md) and the seven files in [docs/](docs/). Each fact lives in one doc; link to it instead of copying it.
- Code comments that cite "README Section N" or `BUILD_PLAYBOOK.md` mean the original design docs, now only in git history: see [ARCHITECTURE.md §6](docs/ARCHITECTURE.md#6-old-references-in-code-comments).

## Commands

Windows paths shown; on macOS use `.venv/bin/...`.

```powershell
# Backend (from backend/)
.venv\Scripts\python.exe -m pytest -q          # all backend tests, includes the brand lint
.venv\Scripts\ruff.exe check . ..\scripts      # lint backend and scripts
.venv\Scripts\python.exe -m alembic upgrade head

# Frontend (from frontend/)
npm test            # vitest run
npm run lint        # tsc --noEmit
npm run build       # tsc && vite build
```

- On Windows, run vitest from a path that starts with an uppercase `C:\` (for example `Set-Location C:\PROJECTS\PadhAi\frontend`). With a lowercase `c:\`, vitest reports "No test suite found in file".
- Use `python -m <tool>` rather than the `.exe` shims if `.venv` was copied or renamed.
- CI (`.github/workflows/ci.yml`) runs a secret-file scan and the brand lint, then `ruff check backend` and pytest, and the frontend build (`tsc && vite build`). **CI does not run vitest or lint `scripts/`**, so run those yourself.
- `ruff format` is not a gate; many files are not formatted. Do not reformat files you are not otherwise changing.
- Full setup and test instructions: [docs/SETUP.md](docs/SETUP.md).

## Rules

**Secrets**
- Never print, log or commit `.env` values, API keys or the Firebase service-account file. If you see one exposed, tell the user.

**Truth**
- Base every claim in code comments, docs and replies on the code, with file paths.
- If you cannot confirm something, write "UNKNOWN - ask me". Never invent features, metrics, users or results.
- Results from `FakeEmbedder` or a scripted fake gateway do not measure quality. Label them as such (see [docs/EVALUATION.md](docs/EVALUATION.md)).

**Git**
- One commit per fix, with a clear message. End each commit message with the co-author trailer the session asks for.
- Do not include the user's own uncommitted changes in your commits unless they approve.
- No force push. Do not push to the upstream repository directly; push to the fork branch and use a PR. Never merge a PR.
- Do not weaken, skip or delete tests to make them pass.

**Design rules the code depends on**
- Code decides; the LLM writes. Mastery, weak topics, SM-2, the plan, tone and focus scores are computed in code. The LLM only writes text from those results.
- Show real errors. Do not add silent fallbacks. In particular, there is no silent fallback to the fake embedder: it needs `ALLOW_FAKE_EMBEDDER=true`.
- The user ID comes only from the verified Firebase token (`get_current_user`). Never take it from the request body, query parameters or model output.
- Every database query on user data filters by `user_id` (and `course_id` where relevant) in SQL.
- Uploaded document text is untrusted. It goes through the injection scan, is wrapped in data tags in prompts, and is never treated as instructions.
- Never log message text or document text (`backend/app/core/logging.py` enforces this). Logs carry IDs, model, provider, timing, tokens and guardrail results.
- Model output shown to users has external URLs, images and HTML stripped. Only `[doc p.N]` citations stay.
- Fail closed: if validation fails or the budget runs out, return a clear "could not verify" reply, never an unchecked answer.
- Camera frames never leave the browser. Only derived numbers are sent or stored.
- All LLM calls go through `LLMGateway`. All embeddings go through `get_embedder()`. No local LLMs; local BGE-M3 on CPU is the only local model, and `torch` stays in the optional `[local-embeddings]` extra.
- Read new model names, limits and provider URLs from config; do not hard-code them.
- Persona changes wording, never facts. Tone is chosen by code rules, never by the LLM. Buddy lines come from the reviewed line bank (`lines.json`) and never diagnose ("you might be getting tired", not "you are sleepy").
- Brand: the product is `PadhAI` and the mascot is `Parama-AI`. The names may appear only in `frontend/src/brand.ts`, the backend settings (`PRODUCT_NAME`, `MASCOT_NAME`), `backend/app/persona/`, tests, the docs and a few config files. Everywhere else, import them. `backend/tests/test_brand_lint.py` enforces this.
- Before using a library API you are not sure about, read its official docs. Never invent function names or parameters.
- Changing `EMBED_MODEL` or `EMBED_MODEL_REVISION` changes the vectors, and there is no script that re-embeds every chunk for a model change: documents must be uploaded again. `scripts/reembed_chunks.py` only replaces fake or missing vectors. It is a dry run by default; run `--apply --yes` only with the user's yes.

**Safety with the user's environment**
- If a login blocks you, ask the user to sign in. Do not bypass auth.
- Do not read the user's tokens, cookies or browser storage.
- Do not spend the user's AI quota on tests such as rate-limit checks.
- Stop only processes you started.
