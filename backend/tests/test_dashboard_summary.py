"""Regression tests (I2): the dashboard summary uses only recorded data."""

from datetime import UTC, date, datetime, timedelta

from fastapi.testclient import TestClient

from app.api.dashboard import build_dashboard_summary, compute_streak
from app.db.models import Attempt, Course, Flashcard, Mastery, Question, StudySession, Topic, User

NOW = datetime(2026, 12, 10, 15, 0, tzinfo=UTC)


def _user(db, uid="firebase_uid_1"):
    u = User(email=f"{uid}@example.com", firebase_uid=uid)
    db.add(u)
    db.commit()
    return u


def _course(db, user, name="C"):
    c = Course(user_id=user.id, name=name)
    db.add(c)
    db.commit()
    return c


def test_empty_user_gets_zeros_and_nulls_not_demo_numbers(db_session):
    user = _user(db_session)
    s = build_dashboard_summary(db_session, user.id, now=NOW)
    assert s.course_count == 0
    assert s.due_cards == 0
    assert s.focus_avg_7d is None
    assert s.streak_days == 0
    assert s.mastery == []
    assert len(s.trend) == 7
    assert all(d.focus_pct is None and d.drowsy_minutes is None and d.sessions == 0 for d in s.trend)
    assert s.trend[-1].date == NOW.date()


def test_due_cards_counted_across_all_courses_only_for_this_user(db_session):
    user = _user(db_session)
    other = _user(db_session, "firebase_uid_other")
    c1, c2 = _course(db_session, user, "A"), _course(db_session, user, "B")
    oc = _course(db_session, other, "O")
    past, future = NOW - timedelta(hours=1), NOW + timedelta(days=2)
    db_session.add_all(
        [
            Flashcard(user_id=user.id, course_id=c1.id, front="f", back="b", due_date=past),
            Flashcard(user_id=user.id, course_id=c2.id, front="f", back="b", due_date=past),
            Flashcard(user_id=user.id, course_id=c2.id, front="f", back="b", due_date=future),
            Flashcard(user_id=other.id, course_id=oc.id, front="f", back="b", due_date=past),
        ]
    )
    db_session.commit()
    assert build_dashboard_summary(db_session, user.id, now=NOW).due_cards == 2


def test_focus_trend_and_mastery_come_from_recorded_rows(db_session):
    user = _user(db_session)
    course = _course(db_session, user, "Arch")
    topic = Topic(course_id=course.id, name="Pipelines")
    untouched = Topic(course_id=course.id, name="Caches")
    db_session.add_all([topic, untouched])
    db_session.commit()
    db_session.add_all(
        [
            StudySession(user_id=user.id, course_id=course.id, started_at=NOW - timedelta(hours=2),
                         focus_avg=0.8, drowsy_minutes=2.0),
            StudySession(user_id=user.id, course_id=course.id, started_at=NOW - timedelta(days=1),
                         focus_avg=None),  # focus not recorded: must not become a number
            Mastery(user_id=user.id, course_id=course.id, topic_id=topic.id, score=0.62, attempts_count=3),
            Mastery(user_id=user.id, course_id=course.id, topic_id=untouched.id, score=0.0, attempts_count=0),
        ]
    )
    db_session.commit()

    s = build_dashboard_summary(db_session, user.id, now=NOW)
    assert s.focus_avg_7d == 0.8
    assert s.trend[-1].focus_pct == 80.0
    assert s.trend[-1].drowsy_minutes == 2.0
    assert s.trend[-2].sessions == 1 and s.trend[-2].focus_pct is None
    assert [m.topic for m in s.mastery] == ["Pipelines"]  # topics never attempted are left out
    assert s.mastery[0].mastery_pct == 62.0
    assert s.streak_days == 2


def test_streak_counts_attempts_and_reviews_and_breaks_on_gaps(db_session):
    user = _user(db_session)
    course = _course(db_session, user)
    topic = Topic(course_id=course.id, name="T")
    db_session.add(topic)
    db_session.commit()
    q = Question(course_id=course.id, topic_id=topic.id, stem="s", question_type="mcq",
                 options=["a", "b"], answer="a", explanation="e", source_chunk_ids=[], difficulty=1.0)
    db_session.add(q)
    db_session.commit()
    db_session.add_all(
        [
            Attempt(user_id=user.id, question_id=q.id, course_id=course.id, topic_id=topic.id,
                    selected_answer="a", correct=True, time_ms=1000, created_at=NOW - timedelta(days=1)),
            Flashcard(user_id=user.id, course_id=course.id, front="f", back="b",
                      due_date=NOW + timedelta(days=3), last_reviewed_at=NOW - timedelta(days=2)),
            # Gap on day -3, older activity on day -4 must not count.
            StudySession(user_id=user.id, course_id=course.id, started_at=NOW - timedelta(days=4)),
        ]
    )
    db_session.commit()
    # Nothing today yet: the streak still counts back from yesterday.
    assert build_dashboard_summary(db_session, user.id, now=NOW).streak_days == 2


def test_compute_streak_rules():
    today = date(2026, 12, 10)
    assert compute_streak(set(), today) == 0
    assert compute_streak({today}, today) == 1
    assert compute_streak({today - timedelta(days=2)}, today) == 0


def test_dashboard_endpoint_requires_auth_and_returns_summary(client: TestClient, db_session):
    assert client.get("/api/dashboard").status_code in (401, 403)
    _user(db_session)
    res = client.get("/api/dashboard", headers={"Authorization": "Bearer token_user_1"})
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["due_cards"] == 0 and body["focus_avg_7d"] is None and len(body["trend"]) == 7


def test_days_follow_the_students_timezone_near_midnight(db_session):
    """Regression: 23:30 local in India is still 'today' there, though UTC is a different day."""
    from zoneinfo import ZoneInfo

    user = _user(db_session)
    course = _course(db_session, user)
    ist = ZoneInfo("Asia/Kolkata")  # UTC+05:30
    # 2026-12-10 23:30 IST == 2026-12-10 18:00 UTC; and 2026-12-11 00:15 IST == 2026-12-10 18:45 UTC.
    # Stored in UTC, as the app writes them (datetime.now(UTC)).
    db_session.add_all(
        [
            StudySession(user_id=user.id, course_id=course.id, focus_avg=0.5,
                         started_at=datetime(2026, 12, 9, 23, 30, tzinfo=ist).astimezone(UTC)),
            StudySession(user_id=user.id, course_id=course.id, focus_avg=0.9,
                         started_at=datetime(2026, 12, 10, 0, 15, tzinfo=ist).astimezone(UTC)),
        ]
    )
    db_session.commit()
    # "now" is 00:20 IST on 11 Dec (18:50 UTC on 10 Dec).
    now = datetime(2026, 12, 11, 0, 20, tzinfo=ist)

    local = build_dashboard_summary(db_session, user.id, now=now, tz=ist)
    assert local.timezone == "Asia/Kolkata"
    assert local.trend[-1].date == date(2026, 12, 11)
    # Sessions at 23:30 on the 9th and 00:15 on the 10th (IST) land on separate local days.
    assert local.trend[-2].date == date(2026, 12, 10) and local.trend[-2].focus_pct == 90.0
    assert local.trend[-3].date == date(2026, 12, 9) and local.trend[-3].focus_pct == 50.0
    # Nothing yet on the 11th: streak counts back from yesterday -> 10th and 9th.
    assert local.streak_days == 2

    utc = build_dashboard_summary(db_session, user.id, now=now)
    assert utc.trend[-1].date == date(2026, 12, 10)
    # In UTC both sessions fall on 9 Dec (18:00 and 18:45 UTC).
    assert utc.trend[-2].sessions == 2


def test_unknown_timezone_is_rejected_not_silently_utc(client: TestClient, db_session):
    _user(db_session)
    headers = {"Authorization": "Bearer token_user_1"}
    bad = client.get("/api/dashboard?tz=Mars/Olympus", headers=headers)
    assert bad.status_code == 422
    assert "Unknown timezone" in bad.text
    ok = client.get("/api/dashboard?tz=Asia/Kolkata", headers=headers)
    assert ok.status_code == 200 and ok.json()["timezone"] == "Asia/Kolkata"
