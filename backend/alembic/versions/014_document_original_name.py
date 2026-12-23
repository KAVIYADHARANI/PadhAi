"""Keep the name a document was uploaded with, to show it in the file list and sources.

Revision ID: 014_document_original_name
Revises: 013_long_quiz_answers
Create Date: 2026-12-23 16:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "014_document_original_name"
down_revision: str | None = "013_long_quiz_answers"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("documents", sa.Column("original_name", sa.String(255), nullable=True))


def downgrade() -> None:
    op.drop_column("documents", "original_name")
