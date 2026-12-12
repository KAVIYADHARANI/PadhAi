"""Central LLM usage accounting.

Every successful ``LLMGateway.complete`` call is recorded exactly once into ``llm_usage``
(attributed to the provider/model that actually served it after failover). The daily quota
check in ``app.core.quota.check_daily_llm_quota`` reads these rows.

Which user a call belongs to is resolved from:
1. ``LLMRequest.user_id`` when the caller sets it, otherwise
2. the per-request usage scope bound by :func:`llm_usage_scope` (a FastAPI dependency on
   every router that can trigger LLM calls) or by :func:`bind_usage_scope` (worker code).

Usage is written in its own short-lived session bound to the same engine/connection as the
request session, so it never commits half-finished endpoint work. Recording failures are
logged (without any prompt or document text) and never break the user's reply.
"""

from __future__ import annotations

import logging
import sys
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass, field
from typing import TYPE_CHECKING

from fastapi import Depends
from sqlalchemy.orm import Session

from app.ai.harness.budget import DailyUserBudget, RequestBudget
from app.db.session import SessionLocal, get_db

if TYPE_CHECKING:
    from app.ai.harness.models import LLMRequest, LLMResponse
    from app.db.models import User

logger = logging.getLogger("app.usage")


def _call_budget() -> RequestBudget:
    """Only the call cap applies per request; a long lesson may exceed the other defaults."""
    return RequestBudget(max_tokens=sys.maxsize, max_wall_time_s=float("inf"))


@dataclass(frozen=True)
class UsageScope:
    user_id: int
    db: Session | None = None
    budget: RequestBudget = field(default_factory=_call_budget)


_usage_scope: ContextVar[UsageScope | None] = ContextVar("llm_usage_scope", default=None)


def current_usage_scope() -> UsageScope | None:
    return _usage_scope.get()


@contextmanager
def bind_usage_scope(user_id: int, db: Session | None = None) -> Iterator[None]:
    """Attribute LLM calls made inside this block to ``user_id`` (used by workers)."""
    token = _usage_scope.set(UsageScope(user_id=user_id, db=db))
    try:
        yield
    finally:
        _usage_scope.reset(token)


def _current_user_dep():  # imported lazily to avoid an import cycle with app.core.auth
    from app.core.auth import get_current_user

    return get_current_user


async def llm_usage_scope(
    current_user: User = Depends(_current_user_dep()),
    db: Session = Depends(get_db),
) -> None:
    """FastAPI dependency: bind the authenticated user for usage accounting.

    It is ``async`` on purpose: async dependencies run in the request's own context, so the
    ContextVar is visible to the endpoint, to sync endpoints (threadpool copies the context),
    and to SSE generators that run in the same request task. FastAPI caches
    ``get_current_user``/``get_db`` per request, so this adds no extra auth or DB work.
    """
    _usage_scope.set(UsageScope(user_id=current_user.id, db=db))


def record_llm_call(request: LLMRequest, response: LLMResponse) -> None:
    """Record one successful LLM call. Never raises."""
    scope = _usage_scope.get()
    user_id = request.user_id or (scope.user_id if scope else None)
    if user_id is None:
        logger.debug("LLM call without user scope; usage not attributed (role=%s)", request.role)
        return

    bind = None
    if scope is not None and scope.db is not None:
        try:
            bind = scope.db.get_bind()
        except Exception:  # pragma: no cover - defensive
            bind = None

    session: Session = Session(bind=bind) if bind is not None else SessionLocal()
    try:
        DailyUserBudget.record_usage(
            session,
            user_id=user_id,
            provider=response.provider,
            model=response.model,
            calls=1,
            tokens_in=response.tokens_in or 0,
            tokens_out=response.tokens_out or 0,
            prompt_chars=sum(len(m.content) for m in request.messages),
            completion_chars=len(response.content or ""),
        )
    except Exception as exc:
        session.rollback()
        logger.warning(
            "Failed to record LLM usage (user_id=%s, provider=%s): %s",
            user_id,
            response.provider,
            type(exc).__name__,
        )
    finally:
        session.close()
