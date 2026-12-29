"""FastAPI application entrypoint."""

import time
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import Connection, text, update
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.ai.embedding.embedder import validate_embedding_config
from app.ai.harness.exceptions import AuthenticationError, HarnessError
from app.ai.harness.usage import llm_usage_scope
from app.api import buddy as api_buddy
from app.api import chat as api_chat
from app.api import courses as api_courses
from app.api import dashboard as api_dashboard
from app.api import documents as api_documents
from app.api import flashcards as api_flashcards
from app.api import lessons as api_lessons
from app.api import me as api_me
from app.api import notes as api_notes
from app.api import progress as api_progress
from app.api import quizzes as api_quizzes
from app.api import roadmap as api_roadmap
from app.api import sessions as api_sessions
from app.core.config import settings
from app.core.logging import get_logger, setup_logging
from app.core.observability import setup_observability
from app.core.storage import validate_storage_config
from app.db.models import Document
from app.db.session import engine, get_db

# Configure structured logging
setup_logging()
logger = get_logger(__name__)


def fail_interrupted_documents(conn: Connection) -> None:
    """Uploads are processed inside this process, so a restart stops them for good."""
    # shortcut: assumes one backend process, use a job queue before running several
    conn.execute(
        update(Document)
        .where(Document.status.in_(("queued", "processing")))
        .values(
            status="failed",
            error="The server restarted while this file was being processed. Press Reprocess.",
        )
    )


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    """Verify startup dependencies cleanly and dispose SQLAlchemy pool on shutdown."""
    # Fail fast: refuse to start without real (semantic) embeddings configured.
    validate_embedding_config()
    validate_storage_config()

    db_status = "disconnected"
    try:
        with engine.begin() as conn:
            conn.execute(text("SELECT 1"))
            db_status = "connected"
            fail_interrupted_documents(conn)
    except SQLAlchemyError as exc:
        logger.warning("Startup database check failed: %s", type(exc).__name__)

    logger.info("Backend application started (database=%s)", db_status)
    try:
        yield
    finally:
        engine.dispose()
        logger.info("Backend application stopped; database engine disposed")


app = FastAPI(
    title=settings.PRODUCT_NAME,
    description="Adaptive Learning Platform API",
    version="0.1.0",
    lifespan=lifespan,
)

# Initialize error monitoring hook
setup_observability(app)

_request_log = get_logger("app.request")


@app.middleware("http")
async def log_request_timing(request: Request, call_next):
    """One log line per request: method, route template, status and latency (no query/body)."""
    start = time.perf_counter()
    response = await call_next(request)
    route = request.scope.get("route")
    path = getattr(route, "path", None) or "unmatched"
    # For streaming (SSE) responses this is time-to-headers; the stream itself logs nothing here.
    _request_log.info(
        "%s %s -> %d",
        request.method,
        path,
        response.status_code,
        extra={"latency_ms": round((time.perf_counter() - start) * 1000, 1)},
    )
    return response


@app.exception_handler(HarnessError)
async def ai_call_failed(request: Request, exc: HarnessError) -> JSONResponse:
    """Without a handler the 500 has no CORS headers and the browser shows a network error."""
    logger.error("AI call failed: %s", type(exc).__name__)
    if isinstance(exc, AuthenticationError):  # no API key set: waiting does not help
        return JSONResponse(status_code=400, content={"detail": str(exc)})
    return JSONResponse(
        status_code=503,
        content={"detail": "The AI could not answer just now. Please try again in a minute."},
    )


# CORS configuration
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health", tags=["health"])
def health_check(db: Session = Depends(get_db)) -> dict:
    """Public healthcheck endpoint. Confirms API availability and reports live database status."""
    db_status = "disconnected"
    try:
        db.execute(text("SELECT 1"))
        db_status = "connected"
    except SQLAlchemyError as exc:
        logger.warning("Health check database probe failed: %s", type(exc).__name__)

    return {
        "status": "ok",
        "database": db_status,
        "product": settings.PRODUCT_NAME,
        "mascot": settings.MASCOT_NAME,
    }


# Include API routers
# Routers that can trigger LLM calls bind the authenticated user for central usage
# accounting (llm_usage). All of their routes already require auth.
_llm_usage_deps = [Depends(llm_usage_scope)]

app.include_router(api_me.router)
app.include_router(api_courses.router, dependencies=_llm_usage_deps)
app.include_router(api_documents.router)
app.include_router(api_chat.router, dependencies=_llm_usage_deps)
app.include_router(api_quizzes.router, dependencies=_llm_usage_deps)
app.include_router(api_progress.router)
app.include_router(api_dashboard.router)
app.include_router(api_roadmap.router, dependencies=_llm_usage_deps)
app.include_router(api_roadmap.alias_router, dependencies=_llm_usage_deps)
app.include_router(api_lessons.router, dependencies=_llm_usage_deps)
app.include_router(api_notes.router)
app.include_router(api_flashcards.router, dependencies=_llm_usage_deps)
app.include_router(api_sessions.router)
app.include_router(api_buddy.router)
