"""Postgres-backed per-user rate limit events (shared across workers).

Revision ID: 009_rate_limit_events
Revises: 008_flashcards
Create Date: 2026-12-12 12:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "009_rate_limit_events"
down_revision: str | None = "008_flashcards"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "rate_limit_events",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("bucket", sa.String(length=32), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=False), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_rate_limit_events_user_bucket_time",
        "rate_limit_events",
        ["user_id", "bucket", "created_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_rate_limit_events_user_bucket_time", table_name="rate_limit_events")
    op.drop_table("rate_limit_events")
