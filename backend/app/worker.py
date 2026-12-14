"""Runs only the background jobs, without serving requests (hosted installs).

Run the web processes with ``BACKGROUND_JOBS=off`` and one or more ``python -m app.worker`` beside them: only one
worker is active at a time (the leader lock), the others wait to take over. On a single-machine install this is not
needed: the app process runs the jobs itself.
"""

from __future__ import annotations

import asyncio
import os

from app.core.config import get_settings
from app.core.logging import configure_logging


def main() -> None:
    os.environ["BACKGROUND_JOBS"] = "on"
    get_settings.cache_clear()
    s = get_settings()
    configure_logging(s.log_level)
    from app.main import bootstrap, run_background_jobs, run_migrations, startup_lock

    s.data_dir.mkdir(parents=True, exist_ok=True)
    with startup_lock():
        run_migrations()
        bootstrap()
    asyncio.run(run_background_jobs())


if __name__ == "__main__":
    main()
