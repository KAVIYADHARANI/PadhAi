"""Tests for Weekly Recap Generator and API endpoint."""

import pytest
from fastapi.testclient import TestClient

from app.ai.harness.fake import FakeLLM
from app.ai.harness.gateway import LLMGateway
from app.ai.recap.recap_gen import (
    compute_weekly_aggregates,
    deterministic_recap_fallback,
    generate_weekly_recap,
)
from app.db.models import Attempt, Course, Question, StudySession, Topic, User


def test_compute_weekly_aggregates_empty(db_session):
    """Empty sessions and attempts return valid 0-default numeric aggregates."""
    user = User(email="recap_empty@example.com", firebase_uid="uid_recap_empty")
    db_session.add(user)
    db_session.commit()

    course = Course(user_id=user.id, name="Recap Test 1")
    db_session.add(course)
    db_session.commit()

    aggs = compute_weekly_aggregates(course.id, user.id, db_session)
    assert aggs["session_count"] == 0
    assert aggs["total_minutes"] == 0.0
    assert aggs["quizzes_taken"] == 0
    assert aggs["accuracy_pct"] == 0.0


def test_compute_weekly_aggregates_with_attempts(db_session):
    """Real Attempt rows use Attempt.correct and compute accurate quiz percentage."""
    user = User(email="recap_att@example.com", firebase_uid="uid_recap_att")
    db_session.add(user)
    db_session.commit()

    course = Course(user_id=user.id, name="Recap Attempts Course")
    db_session.add(course)
    db_session.commit()

    topic = Topic(course_id=course.id, name="Pipelines")
    db_session.add(topic)
    db_session.commit()

    question = Question(
        course_id=course.id,
        topic_id=topic.id,
        stem="What is IF?",
        question_type="mcq",
        options=["Instruction Fetch", "Integer Flag"],
        answer="Instruction Fetch",
        explanation="IF stands for Instruction Fetch.",
        source_chunk_ids=[1],
        difficulty=1.0,
    )
    db_session.add(question)
    db_session.commit()

    db_session.add_all(
        [
            Attempt(
                user_id=user.id,
                question_id=question.id,
                course_id=course.id,
                topic_id=topic.id,
                selected_answer="Instruction Fetch",
                correct=True,
                time_ms=1200,
            ),
            Attempt(
                user_id=user.id,
                question_id=question.id,
                course_id=course.id,
                topic_id=topic.id,
                selected_answer="Integer Flag",
                correct=False,
                time_ms=900,
            ),
        ]
    )
    db_session.commit()

    aggs = compute_weekly_aggregates(course.id, user.id, db_session)
    assert aggs["quizzes_taken"] == 2
    assert aggs["accuracy_pct"] == 50.0


def test_deterministic_recap_fallback():
    """Fallback produces inspiring, guilt-free copy with no LLM."""
    aggs = {
        "session_count": 3,
        "total_minutes": 75.0,
        "avg_focus": 0.88,
        "drowsy_minutes": 4.0,
        "quizzes_taken": 12,
        "accuracy_pct": 83.3,
        "flashcards_reviewed": 15,
        "mastered_topics": 2,
    }
    recap = deterministic_recap_fallback(aggs)
    assert recap.is_fallback is True
    assert "75.0 minutes" in recap.headline
    assert "88%" in recap.focus_highlight
    assert "Pomodoro" not in recap.headline  # Clean copy


@pytest.mark.asyncio
async def test_generate_weekly_recap_with_llm(db_session):
    """LLM gateway correctly structures weekly recap from aggregates."""
    user = User(email="recap_llm@example.com", firebase_uid="uid_recap_llm")
    db_session.add(user)
    db_session.commit()

    course = Course(user_id=user.id, name="Recap Test 2")
    db_session.add(course)
    db_session.commit()

    # Seed study session
    sess = StudySession(
        course_id=course.id,
        user_id=user.id,
        pomodoros=2,
        focus_avg=0.92,
        drowsy_minutes=1.0,
    )
    db_session.add(sess)
    db_session.commit()

    fake = FakeLLM()
    fake.add_response(
        """{
            "headline": "Incredible focus this week!",
            "summary": "You logged 50 minutes of high-quality study. Consistency is paying off.",
            "focus_highlight": "Average focus of 92% shows deep concentration.",
            "next_week_goal": "Keep reviewing due cards to reinforce weak topics."
        }"""
    )
    gateway = LLMGateway(caller=fake.complete, base_backoff_s=0.0)

    recap = await generate_weekly_recap(course.id, user.id, db_session, gateway=gateway)
    assert recap.is_fallback is False
    assert "Incredible focus" in recap.headline
    assert "92%" in recap.focus_highlight


def test_recap_api_cross_user_isolation(client: TestClient, db_session, auth_headers_user1, auth_headers_user2):
    """User 2 cannot access course recap for User 1's course (returns 404)."""
    # 1. Create User 1's course via user 1
    resp_create = client.post(
        "/api/courses",
        headers=auth_headers_user1,
        json={"name": "User 1 Course", "goal_days": 14, "hours_per_day": 1.5, "level": "intermediate"},
    )
    assert resp_create.status_code == 201
    course_id = resp_create.json()["id"]

    # 2. Access as User 2 (authenticated) -> Must return 404
    resp = client.get(
        f"/api/courses/{course_id}/recap",
        headers=auth_headers_user2,
    )
    assert resp.status_code == 404

    # 3. Access as User 1 (authenticated) -> Must return 200
    resp_ok = client.get(
        f"/api/courses/{course_id}/recap",
        headers=auth_headers_user1,
    )
    assert resp_ok.status_code == 200
    assert "headline" in resp_ok.json()


def test_open_session_without_data_does_not_invent_minutes_or_focus(db_session):
    """Regression (I5): unclosed 0-pomodoro session counts 0 min; missing focus is None, not 0.85."""
    from datetime import UTC, datetime

    user = User(email="recap_open@example.com", firebase_uid="uid_recap_open")
    db_session.add(user)
    db_session.commit()
    course = Course(user_id=user.id, name="Recap Open")
    db_session.add(course)
    db_session.commit()
    db_session.add(
        StudySession(
            user_id=user.id, course_id=course.id, started_at=datetime.now(UTC), pomodoros=0
        )
    )
    db_session.commit()

    aggs = compute_weekly_aggregates(course.id, user.id, db_session)
    assert aggs["session_count"] == 1
    assert aggs["total_minutes"] == 0.0
    assert aggs["avg_focus"] is None

    recap = deterministic_recap_fallback(aggs)
    assert "85%" not in recap.focus_highlight
    assert recap.headline == "Ready to kickstart your study week!"

    # Minutes logged but no focus data: the copy must say so instead of inventing a %.
    recap2 = deterministic_recap_fallback({**aggs, "total_minutes": 50.0, "session_count": 1})
    assert "not recorded" in recap2.focus_highlight
    assert "%" not in recap2.focus_highlight


@pytest.mark.asyncio
async def test_recap_without_activity_reports_empty_state_and_skips_llm(db_session):
    """Regression (I3): no recorded activity -> has_activity False, zero stats, no LLM call."""
    user = User(email="recap_none@example.com", firebase_uid="uid_recap_none")
    db_session.add(user)
    db_session.commit()
    course = Course(user_id=user.id, name="Recap None")
    db_session.add(course)
    db_session.commit()

    fake = FakeLLM()
    gateway = LLMGateway(caller=fake.complete, base_backoff_s=0.0)
    recap = await generate_weekly_recap(course.id, user.id, db_session, gateway=gateway)

    assert recap.has_activity is False
    assert recap.stats is not None
    assert recap.stats.session_count == 0
    assert recap.stats.avg_focus is None
    assert recap.stats.accuracy_pct is None  # no attempts: unknown, not 0%
    assert fake.call_count == 0


@pytest.mark.asyncio
async def test_recap_returns_measured_stats_with_llm_text(db_session):
    """Regression (I3): the response carries the real aggregates the text was written from."""
    user = User(email="recap_stats@example.com", firebase_uid="uid_recap_stats")
    db_session.add(user)
    db_session.commit()
    course = Course(user_id=user.id, name="Recap Stats")
    db_session.add(course)
    db_session.commit()
    db_session.add(StudySession(course_id=course.id, user_id=user.id, pomodoros=2, focus_avg=0.7))
    db_session.commit()

    fake = FakeLLM()
    fake.add_response(
        '{"headline": "h", "summary": "s", "focus_highlight": "f", "next_week_goal": "g"}'
    )
    gateway = LLMGateway(caller=fake.complete, base_backoff_s=0.0)
    recap = await generate_weekly_recap(course.id, user.id, db_session, gateway=gateway)

    assert recap.has_activity is True
    assert recap.stats.session_count == 1
    assert recap.stats.total_minutes == 50.0
    assert recap.stats.avg_focus == 0.7


@pytest.mark.asyncio
async def test_recap_is_reused_until_the_numbers_change_and_logs_no_model_text(db_session, caplog):
    user = User(email="recap_cache@example.com", firebase_uid="uid_recap_cache")
    db_session.add(user)
    db_session.commit()
    course = Course(user_id=user.id, name="Recap Cache")
    db_session.add(course)
    db_session.commit()
    db_session.add(StudySession(user_id=user.id, course_id=course.id, pomodoros=1))
    db_session.commit()

    calls = []
    reply = '{"headline": ["SECRET REPLY"]}'

    async def caller(request, provider, model):
        calls.append(1)
        return await FakeLLM(default_response=reply).complete(request, provider, model)

    gateway = LLMGateway(caller=caller, base_backoff_s=0.0)
    assert (await generate_weekly_recap(course.id, user.id, db_session, gateway)).is_fallback
    assert "SECRET REPLY" not in caplog.text

    reply = '{"headline": "h", "summary": "s", "focus_highlight": "f", "next_week_goal": "g"}'
    for _ in range(2):  # a failed recap was not kept; a good one is
        assert (await generate_weekly_recap(course.id, user.id, db_session, gateway)).headline == "h"
    assert len(calls) == 2

    db_session.add(StudySession(user_id=user.id, course_id=course.id, pomodoros=1))
    db_session.commit()
    await generate_weekly_recap(course.id, user.id, db_session, gateway)
    assert len(calls) == 3
