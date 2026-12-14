"""Record how each topic was grouped (LLM or heuristic fallback).

Revision ID: 010_topic_grouping_method
Revises: 009_rate_limit_events
Create Date: 2026-12-12 15:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "010_topic_grouping_method"
down_revision: str | None = "009_rate_limit_events"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("topics", sa.Column("grouping_method", sa.String(length=16), nullable=True))


def downgrade() -> None:
    op.drop_column("topics", "grouping_method")
