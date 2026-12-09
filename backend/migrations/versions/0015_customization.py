"""Site customization per hospital (M2.10): what a package may customize, and the hospital's own fields.

Revision ID: 0015
Revises: 0014
Create Date: 2026-12-09 21:00:00
"""

import json

import sqlalchemy as sa
from alembic import op

revision = "0015"
down_revision = "0014"
branch_labels = None
depends_on = None

ALL = ["white_label", "menus", "custom_fields"]
# The starting packages get what they would get on a new installation; any other package keeps everything.
DEFAULTS = {
    "clinic_basic": [],
    "clinic_ai": ["menus", "custom_fields"],
    "imaging_centre": ["menus", "custom_fields"],
    "lab": ["menus", "custom_fields"],
}


def upgrade() -> None:
    with op.batch_alter_table("packages") as batch:
        batch.add_column(sa.Column("customization", sa.JSON(), nullable=False, server_default="[]"))
    with op.batch_alter_table("patients") as batch:
        batch.add_column(sa.Column("extra", sa.JSON(), nullable=False, server_default="{}"))
    with op.batch_alter_table("encounters") as batch:
        batch.add_column(sa.Column("extra", sa.JSON(), nullable=False, server_default="{}"))
    conn = op.get_bind()
    for pid, code in conn.execute(sa.text("SELECT id, code FROM packages")).fetchall():
        conn.execute(
            sa.text("UPDATE packages SET customization = :c WHERE id = :i"),
            {"c": json.dumps(DEFAULTS.get(code, ALL)), "i": pid},
        )


def downgrade() -> None:
    with op.batch_alter_table("encounters") as batch:
        batch.drop_column("extra")
    with op.batch_alter_table("patients") as batch:
        batch.drop_column("extra")
    with op.batch_alter_table("packages") as batch:
        batch.drop_column("customization")
