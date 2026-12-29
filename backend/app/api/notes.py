"""The student's own lesson notes. Every query is scoped to the user and the course; note text is never logged."""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.api.schemas import LessonNoteResponse, LessonNoteSave
from app.core.auth import get_current_user
from app.db.models import Course, Lesson, LessonNote, User
from app.db.session import get_db

router = APIRouter(prefix="/api/courses/{course_id}/notes", tags=["notes"])


def _response(
    note: LessonNote, item_id: int | None, task_id: str | None, sources: list[dict] | None
) -> LessonNoteResponse:
    return LessonNoteResponse(
        id=note.id,
        lesson_id=note.lesson_id,
        item_id=item_id,
        task_id=task_id,
        title=note.title,
        body=note.body,
        sources=sources or [],
        updated_at=note.updated_at,
    )


@router.get("", response_model=list[LessonNoteResponse])
def list_notes(
    course_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> list[LessonNoteResponse]:
    """The student's notes in this course, last changed first."""
    if not db.query(Course.id).filter(Course.id == course_id, Course.user_id == current_user.id).first():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Course not found")
    rows = (
        db.query(LessonNote, Lesson.roadmap_item_id, Lesson.task_id, Lesson.sources)
        .outerjoin(Lesson, Lesson.id == LessonNote.lesson_id)
        .filter(LessonNote.course_id == course_id, LessonNote.user_id == current_user.id)
        .order_by(LessonNote.updated_at.desc(), LessonNote.id.desc())
        .all()
    )
    return [_response(*row) for row in rows]


@router.put("", response_model=LessonNoteResponse)
def save_note(
    course_id: int,
    payload: LessonNoteSave,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> LessonNoteResponse:
    """Create or replace the student's note for one lesson."""
    lesson = (
        db.query(Lesson)
        .filter(
            Lesson.id == payload.lesson_id, Lesson.course_id == course_id, Lesson.user_id == current_user.id
        )
        .with_for_update()  # two saves at once would both try to create the note
        .first()
    )
    if not lesson:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lesson not found")
    note = (
        db.query(LessonNote)
        .filter(
            LessonNote.lesson_id == lesson.id,
            LessonNote.course_id == course_id,
            LessonNote.user_id == current_user.id,
        )
        .first()
    )
    if not note:
        note = LessonNote(user_id=current_user.id, course_id=course_id, lesson_id=lesson.id)
        db.add(note)
    note.title = lesson.title
    note.body = payload.body
    db.commit()
    return _response(note, lesson.roadmap_item_id, lesson.task_id, lesson.sources)


@router.delete("/{note_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_note(
    course_id: int,
    note_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    deleted = (
        db.query(LessonNote)
        .filter(
            LessonNote.id == note_id, LessonNote.course_id == course_id, LessonNote.user_id == current_user.id
        )
        .delete(synchronize_session=False)
    )
    if not deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Note not found")
    db.commit()
