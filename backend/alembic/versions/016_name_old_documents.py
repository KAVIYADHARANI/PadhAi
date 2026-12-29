"""Name PDFs uploaded before migration 014 after their course.

Their real names were never kept, so sources showed the random storage name. That
name was also copied into lessons and saved chat replies, so it is replaced there too.

Revision ID: 016_name_old_documents
Revises: 015_lesson_notes
Create Date: 2026-12-29 20:00:00.000000

"""

import json
import re
from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "016_name_old_documents"
down_revision: str | None = "015_lesson_notes"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

documents = sa.table(
    "documents", sa.column("id"), sa.column("course_id"), sa.column("file_uri"), sa.column("original_name")
)
courses = sa.table("courses", sa.column("id"), sa.column("name"))
lessons = sa.table("lessons", sa.column("id"), sa.column("course_id"), sa.column("sources", sa.JSON))
messages = sa.table("chat_messages", sa.column("id"), sa.column("course_id"), sa.column("content"))


def upgrade() -> None:
    db = op.get_bind()
    unnamed = db.execute(
        sa.select(documents.c.id, documents.c.course_id, documents.c.file_uri, courses.c.name)
        .join_from(documents, courses, courses.c.id == documents.c.course_id)
        .where(documents.c.original_name.is_(None))
        .order_by(documents.c.id)
    ).all()
    count: dict[int, int] = {}
    for doc_id, course_id, file_uri, course_name in unnamed:
        count[course_id] = n = count.get(course_id, 0) + 1
        name = course_name[:240] + (f" ({n})" if n > 1 else "") + ".pdf"
        stored = re.split(r"[\\/]", file_uri)[-1]
        db.execute(documents.update().where(documents.c.id == doc_id).values(original_name=name))

        for lesson_id, sources in db.execute(
            sa.select(lessons.c.id, lessons.c.sources).where(lessons.c.course_id == course_id)
        ).all():
            old = json.dumps(sources)
            new = old.replace(stored, json.dumps(name)[1:-1])
            if new != old:
                db.execute(lessons.update().where(lessons.c.id == lesson_id).values(sources=json.loads(new)))
        db.execute(
            messages.update()
            .where(messages.c.course_id == course_id, messages.c.content.contains(stored, autoescape=True))
            .values(content=sa.func.replace(messages.c.content, stored, name))
        )


def downgrade() -> None:
    """The names stay: they are ordinary names now, and the storage names are still in file_uri."""
