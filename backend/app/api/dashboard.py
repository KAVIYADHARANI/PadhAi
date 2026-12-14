"""Dashboard summary across all of the user's courses.

GET /api/dashboard returns only measured numbers:
- due_cards: flashcards whose due_date <= now, across all courses
- focus_avg_7d: mean of recorded session focus_avg over 7 days (null if none recorded)
- streak_days: consecutive local days with study activity, ending today (or yesterday)
- trend: 7 local days of focus % / drowsy minutes (null on days with nothing recorded)
- mastery: topics with at least one quiz attempt, highest score first

"Days" are calendar days in the student's timezone: the client sends its IANA zone
(?tz=Asia/Kolkata, from the browser). Without tz, days are UTC. An unknown tz is a 422,
not a silent fallback.
"""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta, tzinfo
from typing import Annotated
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.auth import get_current_user
from app.db.models import Attempt, Course, Flashcard, Mastery, StudySession, Topic, User
from app.db.session import get_db

router = APIRouter(prefix="/api/dashboard", tags=["dashboard"])

TREND_DAYS = 7
STREAK_LOOKBACK_DAYS = 366
MAX_MASTERY_TOPICS = 6


class TrendDay(BaseModel):
    date: date
    focus_pct: float | None = None
    drowsy_minutes: float | None = None
    sessions: int = 0


class MasteryEntry(BaseModel):
    topic_id: int
    topic: str
    course_id: int
    course_name: str
    mastery_pct: float
    attempts: int


class DashboardSummary(BaseModel):
    timezone: str
    course_count: int
    due_cards: int
    focus_avg_7d: float | None
    streak_days: int
    trend: list[TrendDay]
    mastery: list[MasteryEntry]


def _as_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    return dt.replace(tzinfo=UTC) if dt.tzinfo is None else dt.astimezone(UTC)


def compute_streak(active_days: set[date], today: date) -> int:
    """Consecutive active days ending today; if today has nothing yet, ending yesterday."""
    day = today if today in active_days else today - timedelta(days=1)
    streak = 0
    while day in active_days:
        streak += 1
        day -= timedelta(days=1)
    return streak


def resolve_timezone(name: str | None) -> tzinfo:
    """IANA zone name -> tzinfo. None/empty means UTC; anything unknown raises ValueError."""
    if not name:
        return UTC
    try:
        return ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError) as exc:
        raise ValueError(f"Unknown timezone {name!r}") from exc


def build_dashboard_summary(
    db: Session, user_id: int, now: datetime | None = None, tz: tzinfo = UTC
) -> DashboardSummary:
    now = _as_utc(now) or datetime.now(UTC)
    today = now.astimezone(tz).date()

    def _day(dt: datetime | None) -> date | None:
        d = _as_utc(dt)
        return d.astimezone(tz).date() if d else None

    course_count = db.query(Course).filter(Course.user_id == user_id).count()

    due_cards = sum(
        1
        for (due,) in db.query(Flashcard.due_date).filter(Flashcard.user_id == user_id)
        if (d := _as_utc(due)) is not None and d <= now
    )

    lookback_start = now - timedelta(days=STREAK_LOOKBACK_DAYS)
    sessions = (
        db.query(StudySession)
        .filter(StudySession.user_id == user_id, StudySession.started_at >= lookback_start)
        .all()
    )

    # Trend over the last 7 UTC days (oldest first).
    trend_start = today - timedelta(days=TREND_DAYS - 1)
    by_day: dict[date, list[StudySession]] = {}
    for s in sessions:
        started_day = _day(s.started_at)
        if started_day and started_day >= trend_start:
            by_day.setdefault(started_day, []).append(s)

    trend: list[TrendDay] = []
    for i in range(TREND_DAYS):
        d = trend_start + timedelta(days=i)
        day_sessions = by_day.get(d, [])
        focus = [s.focus_avg for s in day_sessions if s.focus_avg is not None]
        drowsy = [s.drowsy_minutes for s in day_sessions if s.drowsy_minutes is not None]
        trend.append(
            TrendDay(
                date=d,
                focus_pct=round(sum(focus) / len(focus) * 100, 1) if focus else None,
                drowsy_minutes=round(sum(drowsy), 1) if drowsy else None,
                sessions=len(day_sessions),
            )
        )

    week_focus = [s.focus_avg for ss in by_day.values() for s in ss if s.focus_avg is not None]
    focus_avg_7d = round(sum(week_focus) / len(week_focus), 3) if week_focus else None

    # Streak: any session, quiz attempt or flashcard review counts as activity that day.
    active_days: set[date] = {d for s in sessions if (d := _day(s.started_at))}
    for (created,) in db.query(Attempt.created_at).filter(
        Attempt.user_id == user_id, Attempt.created_at >= lookback_start
    ):
        if (d := _day(created)) is not None:
            active_days.add(d)
    for (reviewed,) in db.query(Flashcard.last_reviewed_at).filter(
        Flashcard.user_id == user_id, Flashcard.last_reviewed_at.isnot(None)
    ):
        if (d := _day(reviewed)) is not None:
            active_days.add(d)

    rows = (
        db.query(Mastery, Topic.name, Course.name)
        .join(Topic, Topic.id == Mastery.topic_id)
        .join(Course, Course.id == Mastery.course_id)
        .filter(Mastery.user_id == user_id, Course.user_id == user_id, Mastery.attempts_count > 0)
        .order_by(Mastery.score.desc(), Topic.name.asc())
        .limit(MAX_MASTERY_TOPICS)
        .all()
    )
    mastery = [
        MasteryEntry(
            topic_id=m.topic_id,
            topic=topic_name,
            course_id=m.course_id,
            course_name=course_name,
            mastery_pct=round(m.score * 100, 1),
            attempts=m.attempts_count,
        )
        for m, topic_name, course_name in rows
    ]

    return DashboardSummary(
        timezone=str(getattr(tz, "key", "UTC")),
        course_count=course_count,
        due_cards=due_cards,
        focus_avg_7d=focus_avg_7d,
        streak_days=compute_streak(active_days, today),
        trend=trend,
        mastery=mastery,
    )


@router.get("", response_model=DashboardSummary)
def get_dashboard_summary(
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
    tz: Annotated[str | None, Query(max_length=64, description="IANA timezone, e.g. Asia/Kolkata")] = None,
) -> DashboardSummary:
    try:
        zone = resolve_timezone(tz)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
    return build_dashboard_summary(db, current_user.id, tz=zone)
