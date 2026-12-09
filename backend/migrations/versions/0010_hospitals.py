"""hospitals: every hospital's data kept apart

An existing installation's data moves into one hospital (code MAIN, named after the clinic in Settings →
Branding). Its files and search indexes stay where they are (empty storage key).

Revision ID: 0010
Revises: 0009
Create Date: 2026-12-09 00:00:00
"""

import uuid
from datetime import UTC, datetime

import sqlalchemy as sa
from alembic import op

revision = "0010"
down_revision = "0009"
branch_labels = None
depends_on = None

# Every table that holds a hospital's data (counters and hospital_settings are created with it).
SCOPED = (
    "users",
    "user_sessions",
    "roles",
    "branches",
    "user_branches",
    "patients",
    "encounters",
    "conditions",
    "allergies",
    "medications",
    "observations",
    "documents",
    "chunks",
    "conversations",
    "messages",
    "ai_runs",
    "appointments",
    "prescriptions",
    "prescription_items",
    "orders",
    "rx_templates",
    "drug_favourites",
    "letters",
    "api_tokens",
    "webhooks",
    "webhook_deliveries",
    "content_signoffs",
    "audit_logs",
)
# Single-column unique constraints created without a name (0005, 0006, 0009) that become per hospital.
UNNAMED_UNIQUE = {"branches": "code", "letters": "number", "roles": "name"}
SQLITE_UQ = {"uq": "uq_%(table_name)s_%(column_0_name)s"}


def _default_name(conn) -> str:
    try:
        row = conn.execute(sa.text("SELECT value FROM app_settings WHERE key = 'runtime'")).first()
    except Exception:
        row = None
    if row is not None:
        import json

        value = row[0] if isinstance(row[0], dict) else json.loads(row[0] or "{}")
        name = ((value or {}).get("branding") or {}).get("organization")
        if name:
            return str(name)[:200]
    return "My hospital"


def upgrade() -> None:
    conn = op.get_bind()
    sqlite = conn.dialect.name == "sqlite"
    now = datetime.now(UTC)

    op.create_table(
        "hospitals",
        sa.Column("id", sa.String(length=32), nullable=False),
        sa.Column("code", sa.String(length=20), nullable=False),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("kind", sa.String(length=20), nullable=False),
        sa.Column("status", sa.String(length=12), nullable=False),
        sa.Column("status_reason", sa.String(length=300), nullable=True),
        sa.Column("storage_key", sa.String(length=24), nullable=False),
        sa.Column("contact_name", sa.String(length=200), nullable=True),
        sa.Column("contact_email", sa.String(length=200), nullable=True),
        sa.Column("contact_phone", sa.String(length=60), nullable=True),
        sa.Column("city", sa.String(length=120), nullable=True),
        sa.Column("country", sa.String(length=80), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("code"),
    )
    with op.batch_alter_table("hospitals", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_hospitals_status"), ["status"], unique=False)

    hid = uuid.uuid4().hex
    hospitals = sa.table(
        "hospitals",
        sa.column("id", sa.String),
        sa.column("code", sa.String),
        sa.column("name", sa.String),
        sa.column("kind", sa.String),
        sa.column("status", sa.String),
        sa.column("storage_key", sa.String),
        sa.column("created_at", sa.DateTime(timezone=True)),
        sa.column("updated_at", sa.DateTime(timezone=True)),
    )
    op.bulk_insert(
        hospitals,
        [
            {
                "id": hid,
                "code": "MAIN",
                "name": _default_name(conn),
                "kind": "hospital",
                "status": "active",
                "storage_key": "",
                "created_at": now,
                "updated_at": now,
            }
        ],
    )

    # A hospital's own settings documents; the runtime configuration moves here.
    op.create_table(
        "hospital_settings",
        sa.Column("hospital_id", sa.String(length=32), nullable=False),
        sa.Column("key", sa.String(length=64), nullable=False),
        sa.Column("value", sa.JSON(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_by", sa.String(length=32), nullable=True),
        sa.ForeignKeyConstraint(["hospital_id"], ["hospitals.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("hospital_id", "key"),
    )
    conn.execute(
        sa.text(
            "INSERT INTO hospital_settings (hospital_id, key, value, updated_at, updated_by) "
            "SELECT :h, key, value, COALESCE(updated_at, :now), updated_by FROM app_settings WHERE key = 'runtime'"
        ),
        {"h": hid, "now": now},
    )
    conn.execute(sa.text("DELETE FROM app_settings WHERE key = 'runtime'"))

    # Counters: one sequence per hospital.
    op.create_table(
        "counters_new",
        sa.Column("hospital_id", sa.String(length=32), nullable=False),
        sa.Column("key", sa.String(length=40), nullable=False),
        sa.Column("value", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(["hospital_id"], ["hospitals.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("hospital_id", "key"),
    )
    conn.execute(
        sa.text("INSERT INTO counters_new (hospital_id, key, value) SELECT :h, key, value FROM counters"), {"h": hid}
    )
    op.drop_table("counters")
    op.rename_table("counters_new", "counters")

    for table in SCOPED:
        with op.batch_alter_table(table, schema=None) as batch_op:
            batch_op.add_column(sa.Column("hospital_id", sa.String(length=32), nullable=True))
        conn.execute(sa.text(f"UPDATE {table} SET hospital_id = :h"), {"h": hid})
        kwargs = {"naming_convention": SQLITE_UQ} if sqlite and table in UNNAMED_UNIQUE else {}
        with op.batch_alter_table(table, schema=None, **kwargs) as batch_op:
            batch_op.alter_column("hospital_id", existing_type=sa.String(length=32), nullable=False)
            batch_op.create_index(batch_op.f(f"ix_{table}_hospital_id"), ["hospital_id"], unique=False)
            batch_op.create_foreign_key(
                f"fk_{table}_hospital_id", "hospitals", ["hospital_id"], ["id"], ondelete="CASCADE"
            )
            if table in UNNAMED_UNIQUE:
                col = UNNAMED_UNIQUE[table]
                batch_op.drop_constraint(f"uq_{table}_{col}" if sqlite else f"{table}_{col}_key", type_="unique")
                batch_op.create_unique_constraint(f"uq_{table}_hospital_{col}", ["hospital_id", col])
            if table == "patients":
                batch_op.drop_index("ix_patients_mrn")
                batch_op.create_index("ix_patients_mrn", ["mrn"], unique=False)
                batch_op.create_unique_constraint("uq_patients_hospital_mrn", ["hospital_id", "mrn"])
            if table == "users":
                batch_op.drop_index("ix_users_email")
                batch_op.create_index("ix_users_email", ["email"], unique=False)
                batch_op.create_unique_constraint("uq_users_hospital_email", ["hospital_id", "email"])


def downgrade() -> None:
    conn = op.get_bind()
    if (conn.execute(sa.text("SELECT COUNT(*) FROM hospitals")).scalar() or 0) > 1:
        raise RuntimeError("Cannot downgrade an installation that holds more than one hospital.")
    for table in reversed(SCOPED):
        with op.batch_alter_table(table, schema=None) as batch_op:
            if table == "users":
                batch_op.drop_constraint("uq_users_hospital_email", type_="unique")
                batch_op.drop_index("ix_users_email")
                batch_op.create_index("ix_users_email", ["email"], unique=True)
            if table == "patients":
                batch_op.drop_constraint("uq_patients_hospital_mrn", type_="unique")
                batch_op.drop_index("ix_patients_mrn")
                batch_op.create_index("ix_patients_mrn", ["mrn"], unique=True)
            if table in UNNAMED_UNIQUE:
                col = UNNAMED_UNIQUE[table]
                batch_op.drop_constraint(f"uq_{table}_hospital_{col}", type_="unique")
                batch_op.create_unique_constraint(f"uq_{table}_{col}", [col])
            batch_op.drop_constraint(f"fk_{table}_hospital_id", type_="foreignkey")
            batch_op.drop_index(batch_op.f(f"ix_{table}_hospital_id"))
            batch_op.drop_column("hospital_id")
    op.create_table(
        "counters_old",
        sa.Column("key", sa.String(length=40), nullable=False),
        sa.Column("value", sa.Integer(), nullable=False),
        sa.PrimaryKeyConstraint("key"),
    )
    conn.execute(sa.text("INSERT INTO counters_old (key, value) SELECT key, value FROM counters"))
    op.drop_table("counters")
    op.rename_table("counters_old", "counters")
    conn.execute(
        sa.text(
            "INSERT INTO app_settings (key, value, updated_at, updated_by) "
            "SELECT key, value, updated_at, updated_by FROM hospital_settings WHERE key = 'runtime'"
        )
    )
    op.drop_table("hospital_settings")
    with op.batch_alter_table("hospitals", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_hospitals_status"))
    op.drop_table("hospitals")
