"""Patient consent for record use and AI (M3.4).

Revision ID: 0017
Revises: 0016
Create Date: 2026-12-10 12:00:00
"""

import sqlalchemy as sa
from alembic import op

revision = "0017"
down_revision = "0016"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "consents",
        sa.Column("id", sa.String(length=32), primary_key=True),
        sa.Column("hospital_id", sa.String(length=32), sa.ForeignKey("hospitals.id", ondelete="CASCADE"), nullable=False),
        sa.Column("patient_id", sa.String(length=32), sa.ForeignKey("patients.id", ondelete="CASCADE"), nullable=False),
        sa.Column("purpose", sa.String(length=16), nullable=False),
        sa.Column("decision", sa.String(length=16), nullable=False),
        sa.Column("method", sa.String(length=16), nullable=False),
        sa.Column("given_by", sa.String(length=120), nullable=True),
        sa.Column("relation", sa.String(length=40), nullable=True),
        sa.Column("witness", sa.String(length=120), nullable=True),
        sa.Column("signature", sa.Text(), nullable=True),
        sa.Column("document_id", sa.String(length=32), sa.ForeignKey("documents.id", ondelete="SET NULL"), nullable=True),
        sa.Column("wording", sa.Text(), nullable=True),
        sa.Column("note", sa.String(length=300), nullable=True),
        sa.Column("recorded_by", sa.String(length=32), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_consents_hospital_id", "consents", ["hospital_id"])
    op.create_index("ix_consents_patient_id", "consents", ["patient_id"])


def downgrade() -> None:
    op.drop_index("ix_consents_patient_id", "consents")
    op.drop_index("ix_consents_hospital_id", "consents")
    op.drop_table("consents")
