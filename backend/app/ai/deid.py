"""De-identification of text sent to a language model outside the hospital (hosted models, the AI gateway).

The server knows which patient a request is about, so it replaces that patient's identifiers — name, record number,
phone, e-mail, address — with placeholders before the text leaves, and puts them back in the answer the doctor sees.
Numbers that look like phone numbers, e-mail addresses and Aadhaar-style IDs of anyone else are masked too (those are
not restored). Clinical content (ages, results, diagnoses, medicines) is kept: the model needs it.

Limits, stated plainly: images are sent as they are (a name burned into a scan or a photographed report is not
removed), and a name the patient's record spells differently from the registration is not caught.

Switched on per model connection (Settings → AI models → "De-identify") or for every connection with
``AI_DEIDENTIFY=true`` (hosted installs).
"""

from __future__ import annotations

import re
from contextvars import ContextVar

_identifiers: ContextVar[tuple[tuple[str, str], ...]] = ContextVar("deid_identifiers", default=())
_patients: ContextVar[tuple[str, ...]] = ContextVar("deid_patients", default=())
# placeholder -> the spelling shown when it is put back (the first registered: the full name as registered)
_shown: ContextVar[tuple[tuple[str, str], ...]] = ContextVar("deid_shown", default=())

PHONE = re.compile(r"(?<!\d)(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}(?!\d)")
EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
AADHAAR = re.compile(r"(?<!\d)\d{4}[\s-]\d{4}[\s-]\d{4}(?!\d)")
PLACEHOLDER = re.compile(r"\[(?:PATIENT|RELATIVE)_[A-Z]+(?:_\d+)?\]")


def register_patient(patient) -> None:
    """Called wherever a patient's record is put into a prompt (clinical/context.py)."""
    pid = str(getattr(patient, "id", "") or id(patient))
    seen = _patients.get()
    if pid in seen:
        return
    _patients.set((*seen, pid))
    current = dict(_identifiers.get())
    tag = "" if not seen else f"_{len(seen) + 1}"  # a second patient in the same request: [PATIENT_NAME_2]
    pairs: list[tuple[str, str]] = []
    full = (getattr(patient, "full_name", None) or "").strip()
    first = (getattr(patient, "first_name", None) or "").strip()
    last = (getattr(patient, "last_name", None) or "").strip()
    for value, label in (
        (full, "NAME"),
        (f"{last} {first}".strip(), "NAME"),
        (f"{last}, {first}".strip(", "), "NAME"),
        (first, "FIRSTNAME"),
        (last, "LASTNAME"),
        (getattr(patient, "mrn", None), "MRN"),
        (getattr(patient, "phone", None), "PHONE"),
        (getattr(patient, "email", None), "EMAIL"),
        (getattr(patient, "address", None), "ADDRESS"),
    ):
        v = (value or "").strip()
        if len(v) >= 3 and v not in current:
            pairs.append((v, f"[PATIENT_{label}{tag}]"))
    if pairs:
        shown = dict(_shown.get())
        for value, placeholder in pairs:
            shown.setdefault(placeholder, value)
        _shown.set(tuple(shown.items()))
        current.update(pairs)
        # longest first, so "Rohit Verma" is replaced before "Rohit"
        _identifiers.set(tuple(sorted(current.items(), key=lambda kv: -len(kv[0]))))


def registered() -> tuple[tuple[str, str], ...]:
    return _identifiers.get()


def clear() -> None:
    _identifiers.set(())
    _patients.set(())
    _shown.set(())


def redact(text: str) -> str:
    if not text:
        return text
    for value, placeholder in _identifiers.get():
        text = re.sub(r"(?<![\w])" + re.escape(value) + r"(?![\w])", placeholder, text, flags=re.IGNORECASE)
    text = EMAIL.sub("[EMAIL]", text)
    text = AADHAAR.sub("[ID]", text)
    return PHONE.sub("[PHONE]", text)


def scrub_generic(text: str) -> str:
    """The second layer the gateway applies to whatever reaches it: e-mails, phone numbers, Aadhaar-style IDs."""
    return PHONE.sub("[PHONE]", AADHAAR.sub("[ID]", EMAIL.sub("[EMAIL]", text or "")))


class Restorer:
    """Puts the patient's identifiers back into streamed output (a placeholder may be split across chunks)."""

    def __init__(self) -> None:
        self.back = dict(_shown.get())  # the first spelling registered for each placeholder is the one shown
        self.buffer = ""

    def _apply(self, text: str) -> str:
        return PLACEHOLDER.sub(lambda m: self.back.get(m.group(0), m.group(0)), text)

    def feed(self, piece: str) -> str:
        self.buffer += piece
        cut = self.buffer.rfind("[")
        if cut != -1 and "]" not in self.buffer[cut:] and len(self.buffer) - cut < 24:
            ready, self.buffer = self.buffer[:cut], self.buffer[cut:]
        else:
            ready, self.buffer = self.buffer, ""
        return self._apply(ready)

    def flush(self) -> str:
        rest, self.buffer = self.buffer, ""
        return self._apply(rest)
