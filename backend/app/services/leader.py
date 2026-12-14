"""One process runs the background jobs.

An installation may run several app processes (``uvicorn --workers``, or several machines on one PostgreSQL). Jobs
that must happen once — the nightly backup, webhook deliveries, ECG folder feeds and network receivers, Live Assist,
alert e-mails, daily maintenance — run only in the process that holds the *leader* lock:

- PostgreSQL: a session-level advisory lock held on a dedicated connection. If that process dies, its connection
  closes, PostgreSQL releases the lock and another process takes over within one check interval.
- SQLite: an exclusive lock on ``DATA_DIR/.jobs.lock`` (one machine), released by the operating system when the
  process ends. Windows, which has no ``fcntl``, runs one process per installation and is always the leader.
"""

from __future__ import annotations

import logging
from typing import Any

from sqlalchemy import text

from app.core.config import get_settings

logger = logging.getLogger("app.leader")
LOCK_KEY = 7310043  # distinct from the start-up lock (7310042)


class Leadership:
    def __init__(self) -> None:
        self._conn: Any = None
        self._fh: Any = None

    @property
    def held(self) -> bool:
        return self._conn is not None or self._fh is not None

    def try_acquire(self) -> bool:
        """Non-blocking. True when this process is (still) the leader."""
        if self.held:
            return self.check()
        from app.db import engine

        if engine.dialect.name == "postgresql":
            conn = engine.connect()
            try:
                got = bool(conn.execute(text("SELECT pg_try_advisory_lock(:k)"), {"k": LOCK_KEY}).scalar())
                conn.commit()
            except Exception:
                conn.close()
                raise
            if not got:
                conn.close()
                return False
            self._conn = conn
            return True
        try:
            import fcntl
        except ImportError:
            self._fh = True
            return True
        path = get_settings().data_dir / ".jobs.lock"
        path.parent.mkdir(parents=True, exist_ok=True)
        fh = open(path, "w")  # noqa: SIM115 - kept open for the life of the process
        try:
            fcntl.flock(fh, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            fh.close()
            return False
        self._fh = fh
        return True

    def check(self) -> bool:
        """Leadership is lost when the PostgreSQL connection that holds the lock breaks."""
        if self._conn is None:
            return self._fh is not None
        try:
            self._conn.execute(text("SELECT 1"))
            self._conn.commit()
            return True
        except Exception:
            logger.warning("Lost the background-jobs lock (database connection closed).")
            self.release()
            return False

    def release(self) -> None:
        if self._conn is not None:
            try:
                self._conn.execute(text("SELECT pg_advisory_unlock(:k)"), {"k": LOCK_KEY})
                self._conn.commit()
            except Exception:
                pass
            try:
                self._conn.close()
            except Exception:
                pass
            self._conn = None
        if self._fh is not None and self._fh is not True:
            try:
                import fcntl

                fcntl.flock(self._fh, fcntl.LOCK_UN)
            finally:
                self._fh.close()
        self._fh = None


leadership = Leadership()


def mode() -> str:
    m = (get_settings().background_jobs or "auto").strip().lower()
    return m if m in {"auto", "on", "off"} else "auto"
