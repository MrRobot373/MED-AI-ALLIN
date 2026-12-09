"""
Hospital operating hours & queue timing helper.
Evaluates whether the patient intake queue is open based on configured
morning/evening windows and the `autoCloseQueue` flag.
"""

from datetime import datetime, time
from typing import Any, Dict, Optional

DEFAULT_OPERATING_HOURS: Dict[str, Any] = {
    "morningStart": "08:00",
    "morningEnd": "14:00",
    "eveningStart": "16:00",
    "eveningEnd": "21:00",
    "autoCloseQueue": True,
}


def normalize_operating_hours(raw: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """Merge partial/legacy operating hours dict with safe defaults."""
    base = dict(DEFAULT_OPERATING_HOURS)
    if isinstance(raw, dict):
        for key in ("morningStart", "morningEnd", "eveningStart", "eveningEnd"):
            val = raw.get(key)
            if isinstance(val, str) and len(val.strip()) >= 4:
                base[key] = val.strip()[:5]
        if "autoCloseQueue" in raw:
            base["autoCloseQueue"] = bool(raw["autoCloseQueue"])
    return base


def _parse_hhmm(value: str) -> Optional[time]:
    try:
        parts = value.strip().split(":")
        return time(int(parts[0]), int(parts[1]))
    except Exception:
        return None


def _in_window(now_t: time, start_s: str, end_s: str) -> bool:
    start_t = _parse_hhmm(start_s)
    end_t = _parse_hhmm(end_s)
    if start_t is None or end_t is None:
        return False
    if start_t <= end_t:
        return start_t <= now_t <= end_t
    # Overnight window (e.g. 20:00 -> 04:00)
    return now_t >= start_t or now_t <= end_t


def _format_12h(hhmm: str) -> str:
    parsed = _parse_hhmm(hhmm)
    if not parsed:
        return hhmm
    return parsed.strftime("%I:%M %p")


def evaluate_queue_status(
    raw_hours: Optional[Dict[str, Any]],
    now: Optional[datetime] = None,
) -> Dict[str, Any]:
    """Return whether the hospital queue is currently open for admissions."""
    cfg = normalize_operating_hours(raw_hours)
    auto_close = bool(cfg.get("autoCloseQueue", True))
    current_dt = now or datetime.now()
    now_t = current_dt.time()

    in_morning = _in_window(now_t, cfg["morningStart"], cfg["morningEnd"])
    in_evening = _in_window(now_t, cfg["eveningStart"], cfg["eveningEnd"])
    within_hours = in_morning or in_evening
    is_open = True if not auto_close else within_hours

    hours_label = (
        f"Morning {_format_12h(cfg['morningStart'])} – {_format_12h(cfg['morningEnd'])}, "
        f"Evening {_format_12h(cfg['eveningStart'])} – {_format_12h(cfg['eveningEnd'])}"
    )

    if is_open:
        message = (
            f"Queue is open ({hours_label})."
            if auto_close
            else "Queue is open (24/7 — after-hours auto-close disabled)."
        )
    else:
        message = f"Queue is closed after hospital operating hours ({hours_label})."

    return {
        "is_open": is_open,
        "within_operating_hours": within_hours,
        "auto_close_queue": auto_close,
        "operating_hours": cfg,
        "current_time": current_dt.strftime("%H:%M"),
        "hours_label": hours_label,
        "message": message,
    }
