"""Order routing, the order catalogue and department worklists (M4).

Revision ID: 0018
Revises: 0017
Create Date: 2026-12-10 16:00:00
"""

import sqlalchemy as sa
from alembic import op

from app.db import UTCDateTime

revision = "0018"
down_revision = "0017"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "order_catalogue",
        sa.Column("id", sa.String(length=32), primary_key=True),
        sa.Column("hospital_id", sa.String(length=32), sa.ForeignKey("hospitals.id", ondelete="CASCADE"), nullable=False),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("category", sa.String(length=20), nullable=False),
        sa.Column(
            "department_id", sa.String(length=32), sa.ForeignKey("departments.id", ondelete="SET NULL"), nullable=True
        ),
        sa.Column("modality", sa.String(length=20), nullable=True),
        sa.Column("body_part", sa.String(length=80), nullable=True),
        sa.Column("preparation", sa.Text(), nullable=True),
        sa.Column("aliases", sa.String(length=300), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column("created_at", UTCDateTime(), nullable=False),
        sa.Column("updated_at", UTCDateTime(), nullable=False),
        sa.UniqueConstraint("hospital_id", "name", name="uq_order_catalogue_hospital_name"),
    )
    op.create_index("ix_order_catalogue_hospital_id", "order_catalogue", ["hospital_id"])

    with op.batch_alter_table("orders", schema=None) as batch_op:
        batch_op.add_column(sa.Column("number", sa.String(length=40), nullable=True))
        batch_op.add_column(sa.Column("catalogue_id", sa.String(length=32), nullable=True))
        batch_op.add_column(sa.Column("modality", sa.String(length=20), nullable=True))
        batch_op.add_column(sa.Column("body_part", sa.String(length=80), nullable=True))
        batch_op.add_column(sa.Column("preparation", sa.Text(), nullable=True))
        batch_op.add_column(sa.Column("assigned_to", sa.String(length=32), nullable=True))
        batch_op.add_column(sa.Column("scheduled_for", UTCDateTime(), nullable=True))
        batch_op.add_column(sa.Column("started_at", UTCDateTime(), nullable=True))
        batch_op.add_column(sa.Column("verified_at", UTCDateTime(), nullable=True))
        batch_op.add_column(sa.Column("verified_by", sa.String(length=32), nullable=True))
        batch_op.add_column(sa.Column("status_note", sa.String(length=500), nullable=True))
        batch_op.create_index(batch_op.f("ix_orders_number"), ["number"], unique=False)
        batch_op.create_foreign_key(
            "fk_orders_catalogue_id", "order_catalogue", ["catalogue_id"], ["id"], ondelete="SET NULL"
        )
        batch_op.create_foreign_key("fk_orders_assigned_to", "users", ["assigned_to"], ["id"], ondelete="SET NULL")
        batch_op.create_foreign_key("fk_orders_verified_by", "users", ["verified_by"], ["id"], ondelete="SET NULL")

    # A result attached before M4 had reached the doctor: that is "verified" now.
    op.execute("UPDATE orders SET status = 'verified', verified_at = result_at WHERE status = 'result_received'")


def downgrade() -> None:
    op.execute("UPDATE orders SET status = 'result_received' WHERE status IN ('result_ready', 'verified')")
    op.execute("UPDATE orders SET status = 'ordered' WHERE status IN ('scheduled', 'in_progress')")
    with op.batch_alter_table("orders", schema=None) as batch_op:
        batch_op.drop_constraint("fk_orders_verified_by", type_="foreignkey")
        batch_op.drop_constraint("fk_orders_assigned_to", type_="foreignkey")
        batch_op.drop_constraint("fk_orders_catalogue_id", type_="foreignkey")
        batch_op.drop_index(batch_op.f("ix_orders_number"))
        for col in (
            "status_note",
            "verified_by",
            "verified_at",
            "started_at",
            "scheduled_for",
            "assigned_to",
            "preparation",
            "body_part",
            "modality",
            "catalogue_id",
            "number",
        ):
            batch_op.drop_column(col)

    op.drop_index("ix_order_catalogue_hospital_id", "order_catalogue")
    op.drop_table("order_catalogue")
