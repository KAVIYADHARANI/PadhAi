"""Make chunks.tsv a generated column so keyword search has something to read.

The column existed since 002 but nothing ever filled it. Existing chunks are filled by this
migration: Postgres rewrites the table and locks it while it does.

Revision ID: 012_chunks_tsv_generated
Revises: 011_chat_grounding_status
Create Date: 2026-12-13 10:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import TSVECTOR

from alembic import op

revision: str = "012_chunks_tsv_generated"
down_revision: str | None = "011_chat_grounding_status"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _replace_tsv(*column_args: sa.Computed) -> None:
    # Dropping the column also drops its index.
    op.drop_column("chunks", "tsv")
    op.add_column("chunks", sa.Column("tsv", TSVECTOR(), *column_args, nullable=True))
    op.create_index("ix_chunks_tsv", "chunks", ["tsv"], postgresql_using="gin")


def upgrade() -> None:
    _replace_tsv(
        sa.Computed(
            "to_tsvector('english'::regconfig, coalesce(heading_path, '') || ' ' || text)",
            persisted=True,
        )
    )


def downgrade() -> None:
    _replace_tsv()
