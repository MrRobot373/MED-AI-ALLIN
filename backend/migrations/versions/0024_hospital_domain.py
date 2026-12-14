"""A hospital's own web address on hosted installs.

Revision ID: 0024
Revises: 0023
"""

import sqlalchemy as sa
from alembic import op

revision = "0024"
down_revision = "0023"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("hospitals") as batch:
        batch.add_column(sa.Column("domain", sa.String(length=200), nullable=True))
        batch.create_unique_constraint("uq_hospitals_domain", ["domain"])


def downgrade() -> None:
    with op.batch_alter_table("hospitals") as batch:
        batch.drop_constraint("uq_hospitals_domain", type_="unique")
        batch.drop_column("domain")
