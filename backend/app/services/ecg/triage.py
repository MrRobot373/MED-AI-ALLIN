"""Arrival triage (ported unchanged from Cardiotic AI): which ECG to read first, and when to raise a critical-result
alert. A reading-order aid, never a diagnosis."""

from __future__ import annotations

import math
import re

URGENT = ("AFIB", "AFLT", "2AVB", "LNGQT", "SVTAC", "PSVT", "WPW", "CLBBB")
_MI = re.compile(r"MI$")


def triage(statements: list[dict], m: dict, names: dict[str, str] | None = None) -> dict:
    names = names or {}
    codes = [s["statement"] for s in statements]
    have = set(codes)
    hr = float(m.get("heart_rate_bpm") or 0)
    qtc = float(m.get("qtc_bazett_ms") or 0)

    def name(c: str) -> str:
        t = names.get(c, c)
        return t[:1].upper() + t[1:]

    if "3AVB" in have:
        return {"priority": "critical", "reason": "Complete heart block suggested"}
    if ("AFIB" in have or "AFLT" in have) and hr >= 120:
        return {"priority": "critical", "reason": f"AF/flutter with rate {_r(hr)} bpm"}
    wide = float(m.get("qrs_ms") or 0) >= 120 or "PACE" in have  # QTc is not interpretable with a wide QRS
    if qtc >= 500 and not wide:
        return {"priority": "critical", "reason": f"QTc {_r(qtc)} ms"}
    if hr >= 150 or 0 < hr < 40:
        return {"priority": "critical", "reason": f"Rate {_r(hr)} bpm"}
    mi = next((c for c in codes if _MI.search(c) and not c.startswith("SUPER_")), None)
    if mi:
        return {"priority": "urgent", "reason": name(mi)}
    u = next((c for c in codes if c in URGENT), None)
    if u:
        return {"priority": "urgent", "reason": name(u)}
    abnormal = [c for c in codes if not c.startswith("SUPER_") and c not in ("NORM", "SR")]
    if abnormal or "NORM" not in have:
        return {"priority": "routine", "reason": name(abnormal[0]) if abnormal else "Not classified normal"}
    return {"priority": "normal", "reason": "Normal ECG"}


def holter_triage(findings: list[str], m: dict) -> dict:
    """A Holter has no statements: rate extremes and AF in its findings decide the reading order."""
    text = " ".join(findings).lower()
    hr = float(m.get("heart_rate_bpm") or 0)
    if hr >= 150 or 0 < hr < 40:
        return {"priority": "critical", "reason": f"Mean rate {_r(hr)} bpm"}
    if "fibrillation" in text or "pause" in text:
        return {
            "priority": "urgent",
            "reason": findings[0][:1].upper() + findings[0][1:] if findings else "Rhythm finding",
        }
    if findings:
        return {"priority": "routine", "reason": findings[0][:1].upper() + findings[0][1:]}
    return {"priority": "normal", "reason": "No rhythm finding"}


def _r(x: float) -> int:
    return int(math.floor(x + 0.5))
