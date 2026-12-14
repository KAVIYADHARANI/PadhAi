"""Rate limiting and user quota management.

Implements BUILD_PLAYBOOK.md Phase 8 Task 8B and README Section 10 & 14:
- Per-user sliding-window rate limits (chat, upload, generate, buddy), stored in PostgreSQL
  (rate_limit_events) so limits hold across multiple workers. No Redis.
- User daily LLM call quota check against USER_DAILY_LLM_CALLS.
- Returns clean, user-friendly 429 Too Many Requests errors with Retry-After headers.
"""

import hashlib
import math
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta

from fastapi import HTTPException, status
from sqlalchemy import Connection, delete, func, insert, select, text
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.models import LLMUsage, RateLimitEvent

RATE_LIMIT_WINDOW_S = 60.0


def _bucket_config(endpoint_type: str) -> tuple[int, str]:
    if endpoint_type == "chat":
        return settings.RATE_LIMIT_CHAT_RPM, "AI chat and tutoring"
    if endpoint_type == "upload":
        return settings.RATE_LIMIT_UPLOAD_RPM, "document uploads"
    if endpoint_type == "generate":
        return settings.RATE_LIMIT_GENERATE_RPM, "AI study material generation"
    if endpoint_type == "buddy":
        return settings.RATE_LIMIT_BUDDY_RPM, "companion updates"
    return 60, endpoint_type


def _advisory_key(user_id: int, bucket: str) -> int:
    digest = hashlib.sha256(f"rl:{user_id}:{bucket}".encode()).digest()
    return int.from_bytes(digest[:8], "big", signed=True)


def reset_rate_limits(db: Session, user_id: int | None = None) -> None:
    """Delete stored rate-limit events (all, or for one user). Used by tests and admin tools."""
    stmt = delete(RateLimitEvent)
    if user_id is not None:
        stmt = stmt.where(RateLimitEvent.user_id == user_id)
    db.execute(stmt)
    db.commit()


@contextmanager
def _own_transaction(db: Session) -> Iterator[Connection]:
    """A short transaction on the same database as ``db`` that never commits ``db``'s work.

    In production ``db`` is bound to the Engine, so this opens its own connection. When ``db``
    is bound to a Connection that is already in a transaction (tests), use a SAVEPOINT on it.
    """
    bind = db.get_bind()
    if isinstance(bind, Connection):
        with bind.begin_nested():
            yield bind
    else:
        with bind.begin() as conn:
            yield conn


def check_rate_limit(db: Session, user_id: int, endpoint_type: str) -> None:
    """Enforce a per-user sliding 60 s window, shared across all workers via the database.

    Runs in its own short transaction so it never commits endpoint work. On PostgreSQL a
    transaction-scoped advisory lock per (user, bucket) serialises concurrent requests, so
    two workers cannot both slip past the limit.

    Raises:
        HTTPException 429 with Retry-After when the limit is reached.
    """
    limit, friendly_name = _bucket_config(endpoint_type)
    now = datetime.now(UTC).replace(tzinfo=None)
    cutoff = now - timedelta(seconds=RATE_LIMIT_WINDOW_S)
    table = RateLimitEvent.__table__
    key_filter = (table.c.user_id == user_id, table.c.bucket == endpoint_type)

    with _own_transaction(db) as conn:
        if conn.dialect.name == "postgresql":
            conn.execute(
                text("SELECT pg_advisory_xact_lock(:k)"),
                {"k": _advisory_key(user_id, endpoint_type)},
            )
        conn.execute(delete(table).where(*key_filter, table.c.created_at <= cutoff))
        count, oldest = conn.execute(
            select(func.count(table.c.id), func.min(table.c.created_at)).where(*key_filter)
        ).one()
        allowed = count < limit
        if allowed:
            conn.execute(insert(table).values(user_id=user_id, bucket=endpoint_type, created_at=now))

    if not allowed:
        retry_after = 1
        if oldest is not None:
            retry_after = max(1, math.ceil(RATE_LIMIT_WINDOW_S - (now - oldest).total_seconds()))
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Rate limit exceeded for {friendly_name}. You have reached the maximum of {limit} requests per minute. Please try again in {retry_after} second{'s' if retry_after != 1 else ''}.",
            headers={"Retry-After": str(retry_after)},
        )


def check_daily_llm_quota(db: Session, user_id: int) -> None:
    """Enforces daily total LLM call quota per user per README Section 17.

    Args:
        db: SQLAlchemy database session.
        user_id: The authenticated user's ID.

    Raises:
        HTTPException 429 if the user has reached or exceeded USER_DAILY_LLM_CALLS today.
    """
    today_utc = datetime.now(UTC).date()
    max_daily_calls = settings.USER_DAILY_LLM_CALLS

    # Query sum of calls today for user
    total_calls = (
        db.query(func.coalesce(func.sum(LLMUsage.calls), 0))
        .filter(LLMUsage.user_id == user_id, LLMUsage.day == today_utc)
        .scalar()
        or 0
    )

    if total_calls >= max_daily_calls:
        # Calculate seconds until midnight UTC
        now_utc = datetime.now(UTC)
        tomorrow_utc = datetime.combine(today_utc + timedelta(days=1), datetime.min.time(), tzinfo=UTC)
        seconds_until_reset = max(1, int((tomorrow_utc - now_utc).total_seconds()))

        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Daily AI study assistant quota reached ({max_daily_calls} calls/day). Your allowance resets at midnight UTC.",
            headers={"Retry-After": str(seconds_until_reset)},
        )
