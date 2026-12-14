"""Allow quiz answers longer than 255 characters.

The AI writes the options, and a sentence-long option made the insert fail.

Revision ID: 013_long_quiz_answers
Revises: 012_chunks_tsv_generated
Create Date: 2026-12-13 11:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "013_long_quiz_answers"
down_revision: str | None = "012_chunks_tsv_generated"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

COLUMNS = (("questions", "answer"), ("attempts", "selected_answer"))


def upgrade() -> None:
    for table, column in COLUMNS:
        op.alter_column(table, column, type_=sa.Text(), existing_nullable=False)


def downgrade() -> None:
    # Fails if a longer answer is stored, rather than cutting it.
    for table, column in COLUMNS:
        op.alter_column(table, column, type_=sa.String(255), existing_nullable=False)
