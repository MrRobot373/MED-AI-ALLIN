from __future__ import annotations

from collections.abc import Iterator
from datetime import UTC, datetime

from sqlalchemy import DateTime, create_engine, event, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, sessionmaker
from sqlalchemy.pool import StaticPool
from sqlalchemy.types import TypeDecorator

from app.core.config import get_settings


def utcnow() -> datetime:
    return datetime.now(UTC)


class UTCDateTime(TypeDecorator):
    """Timezone-aware UTC datetimes on every backend (SQLite stores them naive)."""

    impl = DateTime(timezone=True)
    cache_ok = True

    def process_bind_param(self, value, dialect):
        if value is not None and value.tzinfo is not None:
            value = value.astimezone(UTC)
        return value

    def process_result_value(self, value, dialect):
        if value is not None and value.tzinfo is None:
            value = value.replace(tzinfo=UTC)
        return value


class Base(DeclarativeBase):
    pass


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow, onupdate=utcnow, nullable=False)


def _make_engine(url: str) -> Engine:
    kwargs: dict = {}
    if url.startswith("sqlite"):
        kwargs["connect_args"] = {"check_same_thread": False}
        if ":memory:" in url:
            kwargs["poolclass"] = StaticPool
    engine = create_engine(url, **kwargs)
    if url.startswith("sqlite"):

        @event.listens_for(engine, "connect")
        def _sqlite_pragmas(dbapi_conn, _record):  # pragma: no cover - trivial
            cur = dbapi_conn.cursor()
            cur.execute("PRAGMA foreign_keys=ON")
            cur.execute("PRAGMA journal_mode=WAL")
            cur.execute("PRAGMA synchronous=NORMAL")
            cur.execute("PRAGMA cache_size=-65536")  # 64 MB page cache per connection
            cur.execute("PRAGMA temp_store=MEMORY")
            cur.execute("PRAGMA busy_timeout=15000")  # wait for a writer instead of failing
            cur.close()

    return engine


engine = _make_engine(get_settings().resolved_database_url)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


def configure_engine(url: str) -> None:
    """Re-point the app at another database (tests use an in-memory one)."""
    global engine
    engine = _make_engine(url)
    SessionLocal.configure(bind=engine)


def get_db() -> Iterator[Session]:
    # Starts unbound: the signed-in user (or partner token) binds it to their hospital (see app.tenancy).
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def hospital_session(hospital_id: str) -> Session:
    """A session that reads and writes only this hospital's data (background work, CLI)."""
    return SessionLocal(info={"hospital_id": hospital_id})


def system_session() -> Session:
    """A session for platform work across hospitals (workers, backups, superadmin). Use sparingly."""
    return SessionLocal(info={"unscoped": True})


# Lexical (BM25) index over chunk text. Kept outside the ORM metadata: an FTS5 virtual table on SQLite, a table with
# a generated tsvector and a GIN index on PostgreSQL; `chunk_id` is the join key back to `chunks`.
FTS_DDL = (
    "CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(text, chunk_id UNINDEXED, tokenize='porter unicode61')"
)
FTS_DDL_POSTGRES = (
    "CREATE TABLE IF NOT EXISTS chunks_fts (chunk_id VARCHAR(36) PRIMARY KEY, text TEXT NOT NULL, "
    "tsv tsvector GENERATED ALWAYS AS (to_tsvector('english', text)) STORED)",
    "CREATE INDEX IF NOT EXISTS ix_chunks_fts_tsv ON chunks_fts USING gin (tsv)",
)


def fts_ddl(dialect: str) -> tuple[str, ...]:
    return FTS_DDL_POSTGRES if dialect == "postgresql" else (FTS_DDL,)


def init_db() -> None:
    from app import models  # noqa: F401  (register mappers)

    Base.metadata.create_all(engine)
    with engine.begin() as conn:
        for ddl in fts_ddl(engine.dialect.name):
            conn.execute(text(ddl))
