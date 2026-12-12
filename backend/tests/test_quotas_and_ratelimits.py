"""Unit tests for per-user quotas and sliding-window rate limits.

Implements BUILD_PLAYBOOK.md Phase 8 Task 8B:
- Verifies sliding window rate limits for chat, upload, and Buddy-line endpoints.
- Verifies daily total LLM quota enforcement against USER_DAILY_LLM_CALLS.
- Verifies HTTP 429 responses with Retry-After header and user-facing error copy.
"""

from datetime import UTC, datetime

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.core.config import settings
from app.core.quota import (
    check_daily_llm_quota,
    check_rate_limit,
    reset_rate_limits,
)
from app.db.models import Course, LLMUsage, RateLimitEvent, Topic, User


def _user(db_session, uid: str) -> User:
    user = User(email=f"{uid}@example.com", firebase_uid=uid)
    db_session.add(user)
    db_session.commit()
    return user


def test_sliding_window_rate_limit_allows_under_threshold(db_session):
    """Requests below limit succeed without raising exceptions."""
    user_id = _user(db_session, "rl_under").id
    # Limit is 20 for chat, send 5 requests
    for _ in range(5):
        check_rate_limit(db_session, user_id, "chat")


def test_sliding_window_rate_limit_blocks_exceeded(db_session):
    """Requests exceeding RPM threshold raise HTTP 429 with Retry-After header."""
    user_id = _user(db_session, "rl_block").id
    limit = settings.RATE_LIMIT_UPLOAD_RPM  # Default 5

    for _ in range(limit):
        check_rate_limit(db_session, user_id, "upload")

    # The next request must raise 429
    with pytest.raises(HTTPException) as exc_info:
        check_rate_limit(db_session, user_id, "upload")

    assert exc_info.value.status_code == 429
    assert "Rate limit exceeded for document uploads" in exc_info.value.detail
    assert "Retry-After" in exc_info.value.headers
    retry_after = int(exc_info.value.headers["Retry-After"])
    assert 1 <= retry_after <= 60


def test_daily_llm_quota_allows_within_budget(db_session):
    """Users with call count below USER_DAILY_LLM_CALLS proceed without error."""
    user = User(email="quota_ok@example.com", firebase_uid="uid_quota_ok")
    db_session.add(user)
    db_session.commit()

    today_utc = datetime.now(UTC).date()
    usage = LLMUsage(
        user_id=user.id,
        day=today_utc,
        provider="groq",
        model="llama-3.1-8b-instant",
        calls=10,
    )
    db_session.add(usage)
    db_session.commit()

    # Must not raise
    check_daily_llm_quota(db_session, user.id)


def test_daily_llm_quota_blocks_at_limit(db_session):
    """Users hitting USER_DAILY_LLM_CALLS receive 429 with reset time until midnight UTC."""
    user = User(email="quota_max@example.com", firebase_uid="uid_quota_max")
    db_session.add(user)
    db_session.commit()

    today_utc = datetime.now(UTC).date()
    usage = LLMUsage(
        user_id=user.id,
        day=today_utc,
        provider="groq",
        model="llama-3.1-8b-instant",
        calls=settings.USER_DAILY_LLM_CALLS,
    )
    db_session.add(usage)
    db_session.commit()

    with pytest.raises(HTTPException) as exc_info:
        check_daily_llm_quota(db_session, user.id)

    assert exc_info.value.status_code == 429
    assert f"Daily AI study assistant quota reached ({settings.USER_DAILY_LLM_CALLS} calls/day)" in exc_info.value.detail
    assert "Retry-After" in exc_info.value.headers
    retry_after = int(exc_info.value.headers["Retry-After"])
    assert retry_after > 0


def test_buddy_line_rate_limit_endpoint(client: TestClient, db_session):
    """GET /api/buddy/line enforces per-user rate limit."""
    user = User(email="buddy_rate@example.com", firebase_uid="firebase_uid_1")
    db_session.add(user)
    db_session.commit()

    headers = {"Authorization": "Bearer token_user_1"}

    # Rapidly call up to limit
    limit = settings.RATE_LIMIT_BUDDY_RPM
    for _ in range(limit):
        res = client.get("/api/buddy/line", headers=headers)
        assert res.status_code == 200

    # Limit exceeded call
    res_exceeded = client.get("/api/buddy/line", headers=headers)
    assert res_exceeded.status_code == 429
    assert "Rate limit exceeded" in res_exceeded.json()["detail"]
    assert "retry-after" in res_exceeded.headers


def test_chat_daily_quota_endpoint(client: TestClient, db_session):
    """POST /api/courses/{id}/chat returns 429 when user daily quota is exhausted."""
    user = User(email="chat_quota@example.com", firebase_uid="firebase_uid_1")
    db_session.add(user)
    db_session.commit()

    course = Course(user_id=user.id, name="Quota Test Course", goal_days=5)
    db_session.add(course)
    db_session.commit()

    # Exhaust quota
    usage = LLMUsage(
        user_id=user.id,
        day=datetime.now(UTC).date(),
        provider="groq",
        model="llama",
        calls=settings.USER_DAILY_LLM_CALLS + 1,
    )
    db_session.add(usage)
    db_session.commit()

    res = client.post(
        f"/api/courses/{course.id}/chat",
        json={"message": "Hello tutor!"},
        headers={"Authorization": "Bearer token_user_1"},
    )
    assert res.status_code == 429
    assert "Daily AI study assistant quota reached" in res.json()["detail"]


@pytest.mark.parametrize(
    "method,path_tpl,body",
    [
        ("post", "/api/quizzes", {"course_id": "{cid}", "topic_id": 1, "count": 3}),
        ("post", "/api/flashcards/generate", {"course_id": "{cid}", "topic_id": 1}),
        ("post", "/api/courses/{cid}/roadmap", None),
        ("post", "/api/courses/{cid}/roadmap/replan", None),
        ("post", "/api/courses/{cid}/roadmap/1/tasks/t1/lesson", None),
        ("post", "/api/courses/{cid}/roadmap/1/tasks/t1/lesson/chat", {"message": "hi"}),
    ],
)
def test_generation_endpoints_enforce_daily_quota(
    client: TestClient, db_session, method, path_tpl, body
):
    """Regression (I8): every AI generation endpoint returns 429 once the daily quota is used."""
    user = User(email="gen_quota@example.com", firebase_uid="firebase_uid_1")
    db_session.add(user)
    db_session.commit()
    course = Course(user_id=user.id, name="Gen Quota Course", goal_days=5)
    db_session.add(course)
    db_session.commit()
    topic = Topic(course_id=course.id, name="Quota Topic")
    db_session.add(topic)
    db_session.commit()
    db_session.add(
        LLMUsage(
            user_id=user.id,
            day=datetime.now(UTC).date(),
            provider="groq",
            model="llama",
            calls=settings.USER_DAILY_LLM_CALLS,
        )
    )
    db_session.commit()

    path = path_tpl.format(cid=course.id)
    json_body = None
    if body is not None:
        json_body = {k: (course.id if v == "{cid}" else v) for k, v in body.items()}
        if "topic_id" in json_body:
            json_body["topic_id"] = topic.id
    res = getattr(client, method)(
        path, json=json_body, headers={"Authorization": "Bearer token_user_1"}
    )
    assert res.status_code == 429, (path, res.status_code, res.text[:200])
    assert "Daily AI study assistant quota reached" in res.json()["detail"]


def test_generate_rate_limit_blocks_exceeded(db_session):
    """Regression (I8): the 'generate' bucket uses RATE_LIMIT_GENERATE_RPM."""
    user_id = _user(db_session, "rl_generate").id
    for _ in range(settings.RATE_LIMIT_GENERATE_RPM):
        check_rate_limit(db_session, user_id, "generate")
    with pytest.raises(HTTPException) as exc_info:
        check_rate_limit(db_session, user_id, "generate")
    assert exc_info.value.status_code == 429
    assert "AI study material generation" in exc_info.value.detail


def test_rate_limit_is_shared_across_sessions_like_workers(db_session):
    """Regression (N2): the limit lives in the database, so a second 'worker' session
    (a different Session object on the same database) sees the same window."""
    from sqlalchemy.orm import Session

    user_id = _user(db_session, "rl_shared").id
    limit = settings.RATE_LIMIT_UPLOAD_RPM
    other_worker = Session(bind=db_session.get_bind())
    try:
        for i in range(limit):
            check_rate_limit(db_session if i % 2 == 0 else other_worker, user_id, "upload")
        with pytest.raises(HTTPException) as exc_info:
            check_rate_limit(other_worker, user_id, "upload")
        assert exc_info.value.status_code == 429
    finally:
        other_worker.close()
    assert db_session.query(RateLimitEvent).filter_by(user_id=user_id).count() == limit


def test_rate_limit_window_expires_and_prunes_old_rows(db_session):
    """Regression (N2): rows older than 60 s no longer count and are deleted."""
    from datetime import timedelta

    user_id = _user(db_session, "rl_expire").id
    old = datetime.now(UTC).replace(tzinfo=None) - timedelta(seconds=61)
    db_session.add_all(
        RateLimitEvent(user_id=user_id, bucket="upload", created_at=old)
        for _ in range(settings.RATE_LIMIT_UPLOAD_RPM)
    )
    db_session.commit()

    check_rate_limit(db_session, user_id, "upload")  # must not raise
    assert db_session.query(RateLimitEvent).filter_by(user_id=user_id).count() == 1


def test_rate_limit_buckets_and_users_are_independent(db_session):
    a = _user(db_session, "rl_a").id
    b = _user(db_session, "rl_b").id
    for _ in range(settings.RATE_LIMIT_UPLOAD_RPM):
        check_rate_limit(db_session, a, "upload")
    check_rate_limit(db_session, a, "chat")  # other bucket unaffected
    check_rate_limit(db_session, b, "upload")  # other user unaffected
    reset_rate_limits(db_session, a)
    check_rate_limit(db_session, a, "upload")  # reset clears the window
