"""Regression tests (C2): every served LLM call is recorded once in llm_usage, centrally."""

from __future__ import annotations

import json

import pytest
from fastapi.testclient import TestClient

from app.ai.harness.budget import DailyUserBudget
from app.ai.harness.exceptions import BudgetExhaustedError, ProviderUnavailableError
from app.ai.harness.fake import FakeLLM
from app.ai.harness.gateway import LLMGateway
from app.ai.harness.models import ChatMessage, LLMRequest, LLMResponse, ModelRole
from app.ai.harness.usage import bind_usage_scope
from app.core.config import settings
from app.core.quota import check_daily_llm_quota
from app.db.models import Course, LLMUsage, StudySession, User


def _resp(provider: str, model: str, content: str = "ok") -> LLMResponse:
    return LLMResponse(
        content=content,
        provider=provider,
        model=model,
        role="fast",
        tokens_in=11,
        tokens_out=7,
        latency_ms=1.0,
    )


def _make_user(db_session, uid: str = "firebase_uid_1") -> User:
    user = User(email=f"{uid}@example.com", firebase_uid=uid)
    db_session.add(user)
    db_session.commit()
    return user


def _req() -> LLMRequest:
    return LLMRequest(messages=[ChatMessage(role="user", content="hi")], role=ModelRole.FAST)


@pytest.mark.asyncio
async def test_successful_call_records_one_usage_row(db_session):
    user = _make_user(db_session, "uid_usage_1")

    async def caller(request, provider, model):
        return _resp(provider, model)

    gw = LLMGateway(caller=caller, base_backoff_s=0)
    with bind_usage_scope(user.id, db_session):
        await gw.complete(_req())
        await gw.complete(_req())

    rows = db_session.query(LLMUsage).filter(LLMUsage.user_id == user.id).all()
    assert len(rows) == 1
    assert rows[0].calls == 2
    assert rows[0].tokens_in == 22 and rows[0].tokens_out == 14


@pytest.mark.asyncio
async def test_failover_records_only_the_serving_provider(db_session, monkeypatch):
    user = _make_user(db_session, "uid_usage_2")
    monkeypatch.setattr(settings, "LLM_MAX_RETRIES", 0)

    async def caller(request, provider, model):
        if provider == gw.chain[0]:
            raise ProviderUnavailableError("down")
        return _resp(provider, model)

    gw = LLMGateway(caller=caller, base_backoff_s=0)
    if len(gw.chain) < 2:
        gw.chain = ["groq", "openrouter"]
    with bind_usage_scope(user.id, db_session):
        res = await gw.complete(_req())

    rows = db_session.query(LLMUsage).filter(LLMUsage.user_id == user.id).all()
    assert [(r.provider, r.calls) for r in rows] == [(res.provider, 1)]
    assert res.provider != gw.chain[0]


@pytest.mark.asyncio
async def test_total_failure_records_nothing(db_session, monkeypatch):
    user = _make_user(db_session, "uid_usage_3")
    monkeypatch.setattr(settings, "LLM_MAX_RETRIES", 0)

    async def caller(request, provider, model):
        raise ProviderUnavailableError("down")

    gw = LLMGateway(caller=caller, base_backoff_s=0)
    with bind_usage_scope(user.id, db_session), pytest.raises(ProviderUnavailableError):
        await gw.complete(_req())
    assert db_session.query(LLMUsage).filter(LLMUsage.user_id == user.id).count() == 0


@pytest.mark.asyncio
async def test_no_scope_and_no_user_id_does_not_record(db_session):
    async def caller(request, provider, model):
        return _resp(provider, model)

    before = db_session.query(LLMUsage).count()
    await LLMGateway(caller=caller).complete(_req())
    assert db_session.query(LLMUsage).count() == before


def _patch_http(monkeypatch, content: str) -> None:
    async def fake_http(self, request, provider, model):
        return _resp(provider, model, content)

    monkeypatch.setattr(LLMGateway, "_execute_http_call", fake_http)
    monkeypatch.setattr(settings, "GROQ_API_KEY", "test-key")


def test_api_request_records_usage_via_router_scope(client: TestClient, db_session, monkeypatch):
    """An HTTP endpoint that calls the LLM is attributed to the authenticated user."""
    user = _make_user(db_session)
    course = Course(user_id=user.id, name="Usage Course", goal_days=5)
    db_session.add(course)
    db_session.commit()
    # Recorded activity, so the recap actually calls the LLM (it skips the call for an empty week).
    db_session.add(StudySession(user_id=user.id, course_id=course.id, pomodoros=1))
    db_session.commit()

    recap_json = json.dumps(
        {"headline": "h", "summary": "s", "focus_highlight": "f", "next_week_goal": "g"}
    )
    _patch_http(monkeypatch, recap_json)

    res = client.get(
        f"/api/courses/{course.id}/recap", headers={"Authorization": "Bearer token_user_1"}
    )
    assert res.status_code == 200, res.text
    total = sum(r.calls for r in db_session.query(LLMUsage).filter_by(user_id=user.id))
    assert total == 1


def test_streaming_chat_records_usage(client: TestClient, db_session, monkeypatch):
    """SSE chat (insights route) records its LLM call against the user."""
    user = _make_user(db_session)
    course = Course(user_id=user.id, name="Usage Stream Course", goal_days=5)
    db_session.add(course)
    db_session.commit()
    _patch_http(monkeypatch, "Keep going!")

    res = client.post(
        f"/api/courses/{course.id}/chat",
        json={"message": "/insights", "stream": True},
        headers={"Authorization": "Bearer token_user_1"},
    )
    assert res.status_code == 200
    _ = res.text  # drain the stream
    total = sum(r.calls for r in db_session.query(LLMUsage).filter_by(user_id=user.id))
    assert total >= 1


def test_recorded_usage_trips_daily_quota(db_session, monkeypatch):
    """Recorded rows are what check_daily_llm_quota reads, so the quota now really triggers."""
    from fastapi import HTTPException

    from app.ai.harness.budget import DailyUserBudget

    user = _make_user(db_session, "uid_usage_quota")
    monkeypatch.setattr(settings, "USER_DAILY_LLM_CALLS", 3)
    for _ in range(3):
        DailyUserBudget.record_usage(db_session, user_id=user.id, provider="groq", model="m")
    with pytest.raises(HTTPException) as exc:
        check_daily_llm_quota(db_session, user.id)
    assert exc.value.status_code == 429


@pytest.mark.asyncio
async def test_one_request_cannot_exceed_the_call_cap(db_session):
    user = User(firebase_uid="uid_call_cap")
    db_session.add(user)
    db_session.commit()
    fake = FakeLLM(default_response="ok")
    gateway = LLMGateway(caller=fake.complete)
    message = [{"role": "user", "content": "hi"}]
    with bind_usage_scope(user.id, db_session):
        for _ in range(settings.REQUEST_MAX_LLM_CALLS):
            await gateway.chat_completion(message)
        with pytest.raises(BudgetExhaustedError):
            await gateway.chat_completion(message)
    with bind_usage_scope(user.id, db_session):
        await gateway.chat_completion(message)  # the next request starts at zero


def test_parallel_calls_are_all_counted(session_per_request):
    """Two requests read the same row, then both add their call to it."""
    with session_per_request() as db:
        user_id = _make_user(db).id

    def record(db):
        DailyUserBudget.record_usage(db, user_id=user_id, provider="groq", model="m")

    with session_per_request() as db:
        record(db)
    with session_per_request() as first:
        row = first.query(LLMUsage).one()  # loaded before the other request writes
        with session_per_request() as second:
            record(second)
        record(first)
        first.refresh(row)
        assert row.calls == 3
