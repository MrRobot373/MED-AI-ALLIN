"""SMS / WhatsApp outbox.

Revision ID: 0026
Revises: 0025
"""

import sqlalchemy as sa
from alembic import op

import app.db

revision = "0026"
down_revision = "0025"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "outgoing_messages",
        sa.Column("id", sa.String(length=32), nullable=False),
        sa.Column("patient_id", sa.String(length=32), nullable=True),
        sa.Column("event", sa.String(length=40), nullable=False),
        sa.Column("ref_id", sa.String(length=64), nullable=True),
        sa.Column("to", sa.String(length=40), nullable=False),
        sa.Column("text", sa.String(length=600), nullable=False),
        sa.Column("status", sa.String(length=12), nullable=False),
        sa.Column("attempts", sa.Integer(), nullable=False),
        sa.Column("next_attempt_at", app.db.UTCDateTime(timezone=True), nullable=False),
        sa.Column("sent_at", app.db.UTCDateTime(timezone=True), nullable=True),
        sa.Column("error", sa.String(length=300), nullable=True),
        sa.Column("provider_ref", sa.String(length=120), nullable=True),
        sa.Column("hospital_id", sa.String(length=32), nullable=False),
        sa.Column("created_at", app.db.UTCDateTime(timezone=True), nullable=False),
        sa.Column("updated_at", app.db.UTCDateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["hospital_id"], ["hospitals.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["patient_id"], ["patients.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    for col in ("patient_id", "event", "ref_id", "status", "next_attempt_at", "hospital_id"):
        op.create_index(f"ix_outgoing_messages_{col}", "outgoing_messages", [col])


def downgrade() -> None:
    for col in ("patient_id", "event", "ref_id", "status", "next_attempt_at", "hospital_id"):
        op.drop_index(f"ix_outgoing_messages_{col}", table_name="outgoing_messages")
    op.drop_table("outgoing_messages")
