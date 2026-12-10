"""Tokens and queue on appointments, waiting-room screens, a doctor's room (M3.1–M3.3).

Revision ID: 0016
Revises: 0015
Create Date: 2026-12-10 09:00:00
"""

import sqlalchemy as sa
from alembic import op

revision = "0016"
down_revision = "0015"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("appointments") as batch:
        batch.add_column(sa.Column("token_no", sa.Integer(), nullable=True))
        batch.add_column(sa.Column("queue_status", sa.String(length=20), nullable=True))
        batch.add_column(sa.Column("queue_position", sa.Float(), nullable=True))
        batch.add_column(sa.Column("queue_note", sa.String(length=300), nullable=True))
        batch.add_column(sa.Column("arrived_at", sa.DateTime(timezone=True), nullable=True))
        batch.add_column(sa.Column("called_at", sa.DateTime(timezone=True), nullable=True))
        batch.add_column(sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True))
        batch.create_index("ix_appointments_queue_status", ["queue_status"])
    with op.batch_alter_table("users") as batch:
        batch.add_column(sa.Column("room", sa.String(length=40), nullable=True))
    op.create_table(
        "display_screens",
        sa.Column("id", sa.String(length=32), primary_key=True),
        sa.Column("hospital_id", sa.String(length=32), sa.ForeignKey("hospitals.id", ondelete="CASCADE"), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("key_hash", sa.String(length=64), nullable=False, unique=True),
        sa.Column("prefix", sa.String(length=12), nullable=False),
        sa.Column("doctor_ids", sa.JSON(), nullable=False),
        sa.Column("department_ids", sa.JSON(), nullable=False),
        sa.Column("branch_id", sa.String(length=32), sa.ForeignKey("branches.id", ondelete="SET NULL"), nullable=True),
        sa.Column("show_names", sa.Boolean(), nullable=False),
        sa.Column("message", sa.String(length=300), nullable=True),
        sa.Column("created_by", sa.String(length=32), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("last_seen_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_display_screens_hospital_id", "display_screens", ["hospital_id"])


def downgrade() -> None:
    op.drop_index("ix_display_screens_hospital_id", "display_screens")
    op.drop_table("display_screens")
    with op.batch_alter_table("users") as batch:
        batch.drop_column("room")
    with op.batch_alter_table("appointments") as batch:
        batch.drop_index("ix_appointments_queue_status")
        for c in ("finished_at", "called_at", "arrived_at", "queue_note", "queue_position", "queue_status", "token_no"):
            batch.drop_column(c)
