"""Request counters for monitoring, kept by each app process (Prometheus scrapes each process or adds them up)."""

from __future__ import annotations

import threading

BUCKETS = (0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 5.0, 10.0)
_lock = threading.Lock()
_requests: dict[tuple[str, str], int] = {}  # (area, status class) -> count
_latency: dict[str, list[int]] = {}  # area -> counts per bucket (+Inf last)
_latency_sum: dict[str, float] = {}


def area(path: str) -> str:
    """A small fixed set of labels (never the path itself: it carries ids)."""
    for prefix, name in (("/api/platform", "platform"), ("/api/integration", "partner"), ("/gateway/", "gateway"),
                         ("/api/ecg/live/ingest", "ecg_ingest"), ("/api/", "api")):  # fmt: skip
        if path.startswith(prefix):
            return name
    return "web"


def observe(path: str, status: int, seconds: float) -> None:
    a = area(path)
    cls = f"{status // 100}xx"
    with _lock:
        _requests[(a, cls)] = _requests.get((a, cls), 0) + 1
        counts = _latency.setdefault(a, [0] * (len(BUCKETS) + 1))
        i = next((n for n, b in enumerate(BUCKETS) if seconds <= b), len(BUCKETS))
        counts[i] += 1
        _latency_sum[a] = _latency_sum.get(a, 0.0) + seconds


def exposition() -> list[str]:
    lines = ["# TYPE medai_http_requests_total counter"]
    with _lock:
        for (a, cls), n in sorted(_requests.items()):
            lines.append(f'medai_http_requests_total{{area="{a}",status="{cls}"}} {n}')
        lines.append("# TYPE medai_http_request_seconds histogram")
        for a, counts in sorted(_latency.items()):
            running = 0
            for b, c in zip((*BUCKETS, "+Inf"), counts, strict=True):
                running += c
                lines.append(f'medai_http_request_seconds_bucket{{area="{a}",le="{b}"}} {running}')
            lines.append(f'medai_http_request_seconds_sum{{area="{a}"}} {_latency_sum.get(a, 0.0):.3f}')
            lines.append(f'medai_http_request_seconds_count{{area="{a}"}} {running}')
    return lines
