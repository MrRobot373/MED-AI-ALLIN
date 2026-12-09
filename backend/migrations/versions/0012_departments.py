"""Departments, staff membership, "works for" links to doctors, scope on users, routing of
appointments and orders to departments (M2.1, M2.2).

Revision ID: 0012
Revises: 0011
Create Date: 2026-12-09 16:46:30.920966
"""

import sqlalchemy as sa
from alembic import op

from app.db import UTCDateTime


revision = "0012"
down_revision = "0011"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "departments",
        sa.Column("id", sa.String(length=32), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("kind", sa.String(length=20), nullable=False),
        sa.Column("branch_id", sa.String(length=32), nullable=True),
        sa.Column("rooms", sa.String(length=300), nullable=True),
        sa.Column("hours", sa.String(length=200), nullable=True),
        sa.Column("phone", sa.String(length=60), nullable=True),
        sa.Column("modules_off", sa.JSON(), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column("hospital_id", sa.String(length=32), nullable=False),
        sa.Column("created_at", UTCDateTime(timezone=True), nullable=False),
        sa.Column("updated_at", UTCDateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["branch_id"], ["branches.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["hospital_id"], ["hospitals.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("hospital_id", "name", name="uq_departments_hospital_name"),
    )
    with op.batch_alter_table("departments", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_departments_branch_id"), ["branch_id"], unique=False)
        batch_op.create_index(batch_op.f("ix_departments_hospital_id"), ["hospital_id"], unique=False)

    op.create_table(
        "user_departments",
        sa.Column("user_id", sa.String(length=32), nullable=False),
        sa.Column("department_id", sa.String(length=32), nullable=False),
        sa.Column("hospital_id", sa.String(length=32), nullable=False),
        sa.ForeignKeyConstraint(["department_id"], ["departments.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["hospital_id"], ["hospitals.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("user_id", "department_id"),
    )
    with op.batch_alter_table("user_departments", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_user_departments_hospital_id"), ["hospital_id"], unique=False)

    op.create_table(
        "user_doctors",
        sa.Column("user_id", sa.String(length=32), nullable=False),
        sa.Column("doctor_id", sa.String(length=32), nullable=False),
        sa.Column("hospital_id", sa.String(length=32), nullable=False),
        sa.ForeignKeyConstraint(["doctor_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["hospital_id"], ["hospitals.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("user_id", "doctor_id"),
    )
    with op.batch_alter_table("user_doctors", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_user_doctors_hospital_id"), ["hospital_id"], unique=False)

    with op.batch_alter_table("appointments", schema=None) as batch_op:
        batch_op.add_column(sa.Column("department_id", sa.String(length=32), nullable=True))
        batch_op.create_index(batch_op.f("ix_appointments_department_id"), ["department_id"], unique=False)
        batch_op.create_foreign_key(
            "fk_appointments_department_id", "departments", ["department_id"], ["id"], ondelete="SET NULL"
        )

    with op.batch_alter_table("orders", schema=None) as batch_op:
        batch_op.add_column(sa.Column("department_id", sa.String(length=32), nullable=True))
        batch_op.create_index(batch_op.f("ix_orders_department_id"), ["department_id"], unique=False)
        batch_op.create_foreign_key(
            "fk_orders_department_id", "departments", ["department_id"], ["id"], ondelete="SET NULL"
        )

    with op.batch_alter_table("users", schema=None) as batch_op:
        batch_op.add_column(sa.Column("scope", sa.String(length=16), server_default="hospital", nullable=False))


def downgrade() -> None:
    with op.batch_alter_table("users", schema=None) as batch_op:
        batch_op.drop_column("scope")

    with op.batch_alter_table("orders", schema=None) as batch_op:
        batch_op.drop_constraint("fk_orders_department_id", type_="foreignkey")
        batch_op.drop_index(batch_op.f("ix_orders_department_id"))
        batch_op.drop_column("department_id")

    with op.batch_alter_table("appointments", schema=None) as batch_op:
        batch_op.drop_constraint("fk_appointments_department_id", type_="foreignkey")
        batch_op.drop_index(batch_op.f("ix_appointments_department_id"))
        batch_op.drop_column("department_id")

    with op.batch_alter_table("user_doctors", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_user_doctors_hospital_id"))

    op.drop_table("user_doctors")
    with op.batch_alter_table("user_departments", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_user_departments_hospital_id"))

    op.drop_table("user_departments")
    with op.batch_alter_table("departments", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_departments_hospital_id"))
        batch_op.drop_index(batch_op.f("ix_departments_branch_id"))

    op.drop_table("departments")
