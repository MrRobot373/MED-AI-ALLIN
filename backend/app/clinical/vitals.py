"""Vitals that can be true (Round 1, T-RX-01: 'abc' was kept as a blood pressure). The screen checks the same."""

from __future__ import annotations

import re

RANGES = {  # key: (name, lowest possible, highest possible)
    "hr": ("Pulse", 20, 250),
    "temp_f": ("Temperature (°F)", 86, 110),
    "temp_c": ("Temperature (°C)", 30, 43.5),
    "spo2": ("SpO₂", 40, 100),
    "weight_kg": ("Weight", 0.3, 400),
    "rr": ("Respiratory rate", 4, 80),
}


def clean(vitals: dict | None) -> dict:
    """The vitals with blanks dropped, or ValueError naming the first value that cannot be right."""
    out: dict = {}
    for k, v in (vitals or {}).items():
        if v is None or str(v).strip() == "":
            continue
        text = str(v).strip()
        if k == "bp":
            m = re.fullmatch(r"(\d{2,3})\s*/\s*(\d{2,3})", text)
            if not m or not (50 <= int(m[1]) <= 300 and 20 <= int(m[2]) <= 200 and int(m[2]) < int(m[1])):
                raise ValueError(
                    f"Blood pressure '{text}' cannot be right: write it as systolic/diastolic, e.g. 120/80."
                )
            out[k] = f"{int(m[1])}/{int(m[2])}"
        elif k in RANGES:
            name, lo, hi = RANGES[k]
            try:
                n = float(text)
            except ValueError:
                raise ValueError(f"{name} must be a number (got '{text}').") from None
            if not lo <= n <= hi:
                raise ValueError(f"{name} {text} cannot be right. Check it.")
            out[k] = n if not n.is_integer() else int(n)
        else:
            out[k] = v
    return out
