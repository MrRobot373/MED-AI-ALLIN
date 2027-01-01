"""Lab units: one unit per test in trends and comparisons (Round 1, D-23).

A creatinine of 106 µmol/L and one of 1.2 mg/dL are the same test in two units; plotted on one line they looked
like a fall of 105. Known SI units are converted to the conventional unit used by most Indian laboratories; an
unknown unit is kept apart as its own line, never mixed in."""

from __future__ import annotations

import re

# test code → (conventional unit, {other unit: factor to multiply by})
CONVERSIONS: dict[str, tuple[str, dict[str, float]]] = {
    "creatinine": ("mg/dL", {"umol/l": 1 / 88.4}),
    "glucose_fasting": ("mg/dL", {"mmol/l": 18.016}),
    "glucose_pp": ("mg/dL", {"mmol/l": 18.016}),
    "glucose_random": ("mg/dL", {"mmol/l": 18.016}),
    "glucose": ("mg/dL", {"mmol/l": 18.016}),
    "cholesterol": ("mg/dL", {"mmol/l": 38.67}),
    "cholesterol_total": ("mg/dL", {"mmol/l": 38.67}),
    "ldl": ("mg/dL", {"mmol/l": 38.67}),
    "hdl": ("mg/dL", {"mmol/l": 38.67}),
    "triglycerides": ("mg/dL", {"mmol/l": 88.57}),
    "urea": ("mg/dL", {"mmol/l": 6.006}),
    "bun": ("mg/dL", {"mmol/l": 2.801}),
    "uric_acid": ("mg/dL", {"umol/l": 1 / 59.48}),
    "bilirubin": ("mg/dL", {"umol/l": 1 / 17.1}),
    "bilirubin_total": ("mg/dL", {"umol/l": 1 / 17.1}),
    "calcium": ("mg/dL", {"mmol/l": 4.008}),
    "hemoglobin": ("g/dL", {"g/l": 0.1}),
    "haemoglobin": ("g/dL", {"g/l": 0.1}),
}


def norm_unit(unit: str | None) -> str:
    """A comparable spelling: 'µmol/L', 'umol/l' and 'micromol/L' are one unit."""
    u = (unit or "").strip().lower().replace("µ", "u").replace("μ", "u").replace("micro", "u")
    return re.sub(r"\s+", "", u)


def to_conventional(code: str, value: float | None, unit: str | None) -> tuple[float | None, str | None, bool]:
    """(value, unit, converted) in the test's conventional unit when the unit is a known other one."""
    conv = CONVERSIONS.get(code)
    if conv is None or value is None:
        return value, unit, False
    target, others = conv
    u = norm_unit(unit)
    if u == norm_unit(target) or not u:
        return value, unit or target, False
    factor = others.get(u)
    if factor is None:
        return value, unit, False
    return round(value * factor, 2 if value * factor < 10 else 1), target, True


def same_unit(a: str | None, b: str | None) -> bool:
    return norm_unit(a) == norm_unit(b)
