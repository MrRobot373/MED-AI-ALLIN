"""Lexical index on PostgreSQL (M10.3): chunk text with a generated tsvector and a GIN index. Nothing on SQLite,
which keeps its FTS5 table from 0001.

Revision ID: 0022
Revises: 0021
"""

from alembic import op

import app.db

revision = "0022"
down_revision = "0021"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        for ddl in app.db.FTS_DDL_POSTGRES:
            op.execute(ddl)


def downgrade() -> None:
    if op.get_bind().dialect.name == "postgresql":
        op.execute("DROP TABLE IF EXISTS chunks_fts")
