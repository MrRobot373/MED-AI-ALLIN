"""Round 1 testing: who may change a hospital's AI settings; radiologists no longer prescribe or order.

Revision ID: 0027
Revises: 0026
"""

import json

import sqlalchemy as sa
from alembic import op

revision = "0027"
down_revision = "0026"
branch_labels = None
depends_on = None

# The radiologist template before Round 1: it could write prescriptions and order tests (BUG-017).
OLD_RADIOLOGIST = {
    "clinical.read",
    "clinical.write",
    "clinical.treating",
    "ai.use",
    "imaging.view",
    "imaging.upload",
    "imaging.report",
    "imaging.verify",
    "ecg.view",
    "worklist.work",
    "results.verify",
}
NEW_RADIOLOGIST = sorted(OLD_RADIOLOGIST - {"clinical.write", "clinical.treating"} | {"results.review"})


def upgrade() -> None:
    with op.batch_alter_table("hospitals") as batch:
        batch.add_column(sa.Column("ai_settings_by_admin", sa.Boolean(), nullable=False, server_default=sa.true()))
    # Roles made from the radiologist template and never changed get the new permissions; edited ones are left alone.
    conn = op.get_bind()
    for rid, perms in conn.execute(sa.text("SELECT id, permissions FROM roles")).fetchall():
        value = json.loads(perms) if isinstance(perms, str) else perms
        if value and set(value) == OLD_RADIOLOGIST:
            cast = "CAST(:p AS JSON)" if conn.dialect.name == "postgresql" else ":p"
            conn.execute(
                sa.text(f"UPDATE roles SET permissions = {cast} WHERE id = :i"),
                {"p": json.dumps(NEW_RADIOLOGIST), "i": rid},
            )


def downgrade() -> None:
    with op.batch_alter_table("hospitals") as batch:
        batch.drop_column("ai_settings_by_admin")
