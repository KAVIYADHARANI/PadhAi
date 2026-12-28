"""Interactive Lesson and Learning Companion API router.

Strict Security & Design Requirements:
- Strictly scoped to current_user.id and course_id at the SQL level.
- Uploaded materials and external resources treated as untrusted data.
- Automatically synchronizes lesson completion with RoadmapItem task and day completion.
- Context-aware companion lesson tutor.
"""

from __future__ import annotations

import logging
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from sqlalchemy.orm.attributes import flag_modified

from app.ai.guardrails.input_guard import check_input_guardrails
from app.ai.guardrails.output_guard import CITATION_PATTERN
from app.ai.lesson.lesson_gen import generate_lesson_for_task
from app.ai.tutor.graph import tutor_app
from app.api.schemas import (
    LessonChatRequest,
    LessonChatResponse,
    LessonProgressResponse,
    LessonProgressUpdateRequest,
    LessonResponse,
    SourceReference,
)
from app.buddy.tone import ToneContext
from app.core.auth import get_current_user
from app.core.quota import check_daily_llm_quota, check_rate_limit
from app.db.models import Lesson, LessonProgress, RoadmapItem, User
from app.db.session import get_db

logger = logging.getLogger(__name__)

LESSON_TEXT_MAX_CHARS = 1000  # of the open section, for the tutor's search and prompt

router = APIRouter(
    prefix="/api/courses/{course_id}/roadmap/{item_id}/tasks/{task_id}/lesson",
    tags=["lessons"],
)


@router.get("", response_model=LessonResponse)
def get_lesson(
    course_id: int,
    item_id: int,
    task_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> LessonResponse:
    """Retrieve an existing generated lesson for a roadmap task."""
    lesson = (
        db.query(Lesson)
        .filter(
            Lesson.course_id == course_id,
            Lesson.roadmap_item_id == item_id,
            Lesson.task_id == task_id,
            Lesson.user_id == current_user.id,
        )
        .first()
    )
    if not lesson:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Lesson not found for this study task. Click 'Start Learning' to generate it.",
        )

    return LessonResponse.model_validate(lesson)


@router.post("", response_model=LessonResponse)
async def generate_lesson_endpoint(
    course_id: int,
    item_id: int,
    task_id: str,
    overwrite: bool = Query(default=False, description="Set True to regenerate study notes"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> LessonResponse:
    """Generate or retrieve complete structured lesson notes, resources, videos, and exercises."""
    # Fast path: Return existing ready lesson immediately if not explicitly overwriting
    if not overwrite:
        existing = (
            db.query(Lesson)
            .filter(
                Lesson.course_id == course_id,
                Lesson.roadmap_item_id == item_id,
                Lesson.task_id == task_id,
                Lesson.user_id == current_user.id,
            )
            .first()
        )
        if existing:
            if existing.status == "ready":
                return LessonResponse.model_validate(existing)
            elif existing.status == "generating":
                now = datetime.now(UTC)
                updated_at = existing.updated_at
                if updated_at and updated_at.tzinfo is None:
                    updated_at = updated_at.replace(tzinfo=UTC)
                age = (now - updated_at).total_seconds() if updated_at else 999.0
                if age < 60.0:
                    return LessonResponse.model_validate(existing)

    # Only a real generation is charged against the rate limit and daily LLM quota.
    check_rate_limit(db, current_user.id, "generate")
    check_daily_llm_quota(db, current_user.id)

    try:
        lesson = await generate_lesson_for_task(
            course_id=course_id,
            roadmap_item_id=item_id,
            task_id=task_id,
            user_id=current_user.id,
            db=db,
            overwrite=overwrite,
        )
        return LessonResponse.model_validate(lesson)
    except IntegrityError:
        db.rollback()
        existing = (
            db.query(Lesson)
            .filter(
                Lesson.course_id == course_id,
                Lesson.roadmap_item_id == item_id,
                Lesson.task_id == task_id,
                Lesson.user_id == current_user.id,
            )
            .first()
        )
        if existing:
            return LessonResponse.model_validate(existing)
        raise


@router.get("/progress", response_model=LessonProgressResponse)
def get_lesson_progress(
    course_id: int,
    item_id: int,
    task_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> LessonProgressResponse:
    """Retrieve learner progress, exercise attempts, and quiz score for this lesson."""
    lesson = (
        db.query(Lesson)
        .filter(
            Lesson.course_id == course_id,
            Lesson.roadmap_item_id == item_id,
            Lesson.task_id == task_id,
            Lesson.user_id == current_user.id,
        )
        .first()
    )
    if not lesson:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Lesson not found",
        )

    progress = (
        db.query(LessonProgress)
        .filter(
            LessonProgress.lesson_id == lesson.id,
            LessonProgress.user_id == current_user.id,
        )
        .first()
    )
    if not progress:
        # Create initial record if missing
        progress = LessonProgress(
            lesson_id=lesson.id,
            user_id=current_user.id,
            course_id=course_id,
            sections_completed=[],
            exercises_completed={},
            completed=False,
            time_spent_seconds=0,
        )
        db.add(progress)
        db.commit()
        db.refresh(progress)

    return LessonProgressResponse.model_validate(progress)


@router.patch("/progress", response_model=LessonProgressResponse)
def update_lesson_progress(
    course_id: int,
    item_id: int,
    task_id: str,
    payload: LessonProgressUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> LessonProgressResponse:
    """Update section reading progress, exercise attempts, knowledge check scores, or completion state."""
    lesson = (
        db.query(Lesson)
        .filter(
            Lesson.course_id == course_id,
            Lesson.roadmap_item_id == item_id,
            Lesson.task_id == task_id,
            Lesson.user_id == current_user.id,
        )
        .first()
    )
    if not lesson:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Lesson not found",
        )

    progress = (
        db.query(LessonProgress)
        .filter(
            LessonProgress.lesson_id == lesson.id,
            LessonProgress.user_id == current_user.id,
        )
        .first()
    )
    if not progress:
        progress = LessonProgress(
            lesson_id=lesson.id,
            user_id=current_user.id,
            course_id=course_id,
            sections_completed=[],
            exercises_completed={},
            completed=False,
            time_spent_seconds=0,
        )
        db.add(progress)
        db.commit()
        db.refresh(progress)

    # 1. Update completed sections
    if payload.section_id is not None:
        sections = list(progress.sections_completed or [])
        if payload.section_completed:
            if payload.section_id not in sections:
                sections.append(payload.section_id)
        else:
            if payload.section_id in sections:
                sections.remove(payload.section_id)
        progress.sections_completed = sections
        flag_modified(progress, "sections_completed")

    # 2. Update exercise attempt
    if payload.exercise_id is not None and payload.exercise_attempt is not None:
        exercises = dict(progress.exercises_completed or {})
        exercises[payload.exercise_id] = payload.exercise_attempt
        progress.exercises_completed = exercises
        flag_modified(progress, "exercises_completed")

    # 3. Update quiz score
    if payload.quiz_score is not None:
        progress.quiz_score = payload.quiz_score
        progress.quiz_completed = True
        # Not mastery: that is computed only from graded quiz attempts (api/quizzes.py), and this
        # score is calculated in the browser.

    # 4. Update time spent
    if payload.add_time_seconds and payload.add_time_seconds > 0:
        progress.time_spent_seconds = (progress.time_spent_seconds or 0) + payload.add_time_seconds

    # 5. Update reflection
    if payload.reflection is not None:
        progress.reflection = payload.reflection

    # 6. Update completion state & propagate to RoadmapItem
    if payload.completed is not None:
        progress.completed = payload.completed

        roadmap_item = (
            db.query(RoadmapItem)
            .filter(
                RoadmapItem.id == item_id,
                RoadmapItem.course_id == course_id,
                RoadmapItem.user_id == current_user.id,
            )
            .first()
        )
        if roadmap_item:
            tasks = list(roadmap_item.tasks or [])
            for t in tasks:
                if t.get("id") == task_id:
                    t["completed"] = payload.completed
                    break
            roadmap_item.tasks = tasks
            flag_modified(roadmap_item, "tasks")

            # Check if all tasks for the day are complete
            if tasks and all(t.get("completed", False) for t in tasks):
                roadmap_item.completed = True
            elif not payload.completed:
                roadmap_item.completed = False

    progress.updated_at = datetime.now(UTC)
    db.commit()
    db.refresh(progress)

    return LessonProgressResponse.model_validate(progress)


def _open_lesson_text(lesson: Lesson, section_title: str | None) -> str | None:
    """What the student sees, so the tutor knows what "explain this" means. None if it looks unsafe."""
    content = lesson.content or {}
    section = next(
        (s for s in content.get("sections") or [] if section_title and s.get("title") == section_title),
        None,
    )
    title, body = (
        (section["title"], section.get("content"))
        if section
        else (lesson.title, content.get("introduction"))
    )
    # The page tags belong to the lesson's own sources, so the tutor must not copy them.
    text = CITATION_PATTERN.sub("", f"{title}\n{body or ''}").strip()[:LESSON_TEXT_MAX_CHARS]
    checked = check_input_guardrails(text)
    return None if checked.is_blocked or checked.injection_flag else text


@router.post("/chat", response_model=LessonChatResponse)
async def lesson_chat_tutor(
    course_id: int,
    item_id: int,
    task_id: str,
    payload: LessonChatRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> LessonChatResponse:
    """Companion tutor with targeted, grounded context from this lesson and course materials."""
    check_rate_limit(db, current_user.id, "chat")
    check_daily_llm_quota(db, current_user.id)
    lesson = (
        db.query(Lesson)
        .filter(
            Lesson.course_id == course_id,
            Lesson.roadmap_item_id == item_id,
            Lesson.task_id == task_id,
            Lesson.user_id == current_user.id,
        )
        .first()
    )
    if not lesson:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Lesson not found",
        )

    # Inject targeted lesson context into message
    context_prefix = (
        f"[Context: Lesson '{lesson.title}', Topic '{lesson.topic.name if lesson.topic else lesson.title}']"
    )
    if payload.current_section_title:
        context_prefix += f" [Active Section: '{payload.current_section_title}']"
    if payload.current_exercise_id:
        context_prefix += f" [Active Exercise: '{payload.current_exercise_id}']"

    enriched_query = f"{context_prefix} {payload.message}"

    tone_ctx = ToneContext(
        quiz_active=(payload.current_exercise_id is not None),
        user_tone_setting=payload.user_tone_setting,
    )

    # Lesson chats are not stored, so the browser sends the earlier messages: scan them like new ones.
    history = []
    for turn in payload.history:
        checked = check_input_guardrails(turn.content)
        if not (checked.is_blocked or checked.injection_flag):
            history.append(turn.model_dump())

    result = await tutor_app.ainvoke(
        {
            "db": db,
            "user_id": current_user.id,
            "course_id": course_id,
            "message": enriched_query,
            "student_words": payload.message,
            # Fixed, because a section title such as "Practice Questions" would pick the quiz.
            "intent": "tutor",
            "history": history,
            "lesson_text": _open_lesson_text(lesson, payload.current_section_title),
            "tone_context": tone_ctx,
        }
    )

    sources = [
        SourceReference(
            document_id=s.get("document_id", 0),
            document_name=s.get("document_name", ""),
            page=s.get("page", 1),
            chunk_id=s.get("chunk_id"),
            heading=s.get("heading"),
        )
        for s in result.get("sources", [])
    ]

    return LessonChatResponse(
        reply=result.get("final_reply", ""),
        clean_answer=result.get("clean_answer"),
        sources=sources,
        citations=result.get("citations", []),
        tone=result.get("tone", "patient"),
    )
