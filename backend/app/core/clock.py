"""The clinic's calendar day (Round 1, T-TOKENS-04 / S04-3).

`date.today()` is the server's day. A server kept on UTC is still on "yesterday" until 05:30 in India, so the day
list, the queues and the token numbers split across two days. Every "today" in the product is the clinic's."""

from __future__ import annotations

from datetime import UTC, date, datetime
from zoneinfo import ZoneInfo

from app.core.config import get_settings


def today() -> date:
    return datetime.now(UTC).astimezone(ZoneInfo(get_settings().timezone)).date()
