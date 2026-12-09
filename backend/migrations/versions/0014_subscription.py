"""Subscription period of a hospital, shown to the hospital (M2.9). Informational only.

Revision ID: 0014
Revises: 0013
Create Date: 2026-12-09 19:00:00
"""

import sqlalchemy as sa
from alembic import op

revision = "0014"
down_revision = "0013"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("hospitals") as batch:
        batch.add_column(sa.Column("subscription_start", sa.Date(), nullable=True))
        batch.add_column(sa.Column("subscription_end", sa.Date(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("hospitals") as batch:
        batch.drop_column("subscription_end")
        batch.drop_column("subscription_start")
