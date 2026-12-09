"""Keyed audit chain: which algorithm each entry's hash uses (M2.6).

Revision ID: 0013
Revises: 0012
Create Date: 2026-12-09 18:00:00
"""

import sqlalchemy as sa
from alembic import op

revision = "0013"
down_revision = "0012"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("audit_logs") as batch:
        batch.add_column(sa.Column("alg", sa.String(length=8), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("audit_logs") as batch:
        batch.drop_column("alg")
