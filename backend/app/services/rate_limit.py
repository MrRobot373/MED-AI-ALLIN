"""Rate limits for sign-in, signing and the public verify pages.

On SQLite (one app process) attempts are counted in memory. On PostgreSQL, where several processes or machines may
serve the same hospitals, they are counted in the shared ``rate_limit_hits`` table so a limit means the same thing
however many processes there are.
"""

from __future__ import annotations

import threading
import time
from collections import defaultdict, deque
from datetime import timedelta

from sqlalchemy import delete, func, select

from app.db import utcnow


def _shared() -> bool:
    from app.db import engine

    return engine.dialect.name != "sqlite"


class SlidingWindowLimiter:
    def __init__(self) -> None:
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    # ------------------------------------------------------------------ in memory (one process)
    def _hit_memory(self, key: str, limit: int, window_seconds: int) -> bool:
        now = time.monotonic()
        with self._lock:
            q = self._hits[key]
            while q and now - q[0] > window_seconds:
                q.popleft()
            if len(q) >= limit:
                return False
            q.append(now)
            return True

    # ------------------------------------------------------------------ shared (database)
    @staticmethod
    def _hit_shared(key: str, limit: int, window_seconds: int) -> bool:
        from app.db import engine
        from app.models import RateLimitHit

        now = utcnow()
        with engine.begin() as conn:
            conn.execute(
                delete(RateLimitHit).where(
                    RateLimitHit.key == key, RateLimitHit.at < now - timedelta(seconds=window_seconds)
                )
            )
            used = conn.scalar(select(func.count()).select_from(RateLimitHit).where(RateLimitHit.key == key)) or 0
            if used >= limit:
                return False
            conn.execute(RateLimitHit.__table__.insert().values(key=key[:300], at=now))
            return True

    def hit(self, key: str, limit: int, window_seconds: int) -> bool:
        """Record an attempt; returns False when the key is over its limit."""
        if _shared():
            try:
                return self._hit_shared(key, limit, window_seconds)
            except Exception:  # the database is the source of truth; if it is unreachable sign-in fails anyway
                return self._hit_memory(key, limit, window_seconds)
        return self._hit_memory(key, limit, window_seconds)

    def reset(self, key: str) -> None:
        with self._lock:
            self._hits.pop(key, None)
        if _shared():
            from app.db import engine
            from app.models import RateLimitHit

            with engine.begin() as conn:
                conn.execute(delete(RateLimitHit).where(RateLimitHit.key == key))

    def reset_prefix(self, prefix: str) -> None:
        with self._lock:
            for k in [k for k in self._hits if k.startswith(prefix)]:
                self._hits.pop(k, None)
        if _shared():
            from app.db import engine
            from app.models import RateLimitHit

            with engine.begin() as conn:
                conn.execute(delete(RateLimitHit).where(RateLimitHit.key.startswith(prefix, autoescape=True)))

    def clear(self) -> None:
        """Forget every attempt (tests, and the console's "unlock everyone")."""
        with self._lock:
            self._hits.clear()
        if _shared():
            from app.db import engine
            from app.models import RateLimitHit

            with engine.begin() as conn:
                conn.execute(delete(RateLimitHit))

    def prune(self, older_than_seconds: int = 86400) -> int:
        """Removes shared rows older than any window (the daily maintenance pass)."""
        if not _shared():
            return 0
        from app.db import engine
        from app.models import RateLimitHit

        with engine.begin() as conn:
            r = conn.execute(
                delete(RateLimitHit).where(RateLimitHit.at < utcnow() - timedelta(seconds=older_than_seconds))
            )
            return r.rowcount or 0


login_limiter = SlidingWindowLimiter()
