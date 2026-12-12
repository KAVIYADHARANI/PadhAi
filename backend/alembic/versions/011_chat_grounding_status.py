"""Store the grounding status of each assistant chat reply.

Rows created before this migration keep NULL: their status was never recorded.

Revision ID: 011_chat_grounding_status
Revises: 010_topic_grouping_method
Create Date: 2026-12-12 20:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "011_chat_grounding_status"
down_revision: str | None = "010_topic_grouping_method"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "chat_messages", sa.Column("grounding_status", sa.String(length=16), nullable=True)
    )


def downgrade() -> None:
    op.drop_column("chat_messages", "grounding_status")
