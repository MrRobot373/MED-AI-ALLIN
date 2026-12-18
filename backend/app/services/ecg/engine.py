"""The ECG engine, loaded once per process and shared by every hospital.

The ONNX models are loaded and checked against their manifest once. Each hospital may have its own signed-off
statement thresholds (``EcgSiteConfig``) and its own AF operating point; those are light variants of the shared engine
that reuse the same model sessions, so a hospital's settings never change another hospital's results.
"""

from __future__ import annotations

import copy
import json
import threading
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.core.logging import get_logger
from app.models import EcgSiteConfig
from app.services import runtime_config

logger = get_logger(__name__)

STATEMENT_NAMES: dict[str, str] = json.loads((Path(__file__).parent / "statements.json").read_text(encoding="utf-8"))

_lock = threading.Lock()
_base = None
_variants: dict[tuple[str | None, str], object] = {}
_MAX_VARIANTS = 16


def statement_name(code: str) -> str:
    text = STATEMENT_NAMES.get(code, code)
    return text[:1].upper() + text[1:]


def base():
    """The shared engine (models verified and loaded on first use)."""
    global _base
    if _base is None:
        with _lock:
            if _base is None:
                from ecg_engine.api import Engine

                try:
                    _base = Engine()
                except Exception as exc:  # IntegrityError: a model file was changed
                    logger.error("ECG engine refused to start: %s", exc)
                    raise AppError(
                        "The ECG analysis is not available: its model files did not pass the integrity check.",
                        status_code=503,
                    ) from exc
    return _base


def _variant(engine, raw: bytes | None, af_mode: str):
    from ecg_engine.api import _Loaded

    e = copy.copy(engine)
    site = e.check_site_config(raw) if raw else None
    e._m = _Loaded(engine._m.manifest, engine._build12(site), copy.copy(engine._m.single))
    e._site_info = engine._info_of(site, raw) if site else None
    e.af_mode = "balanced"
    if af_mode != "balanced" and af_mode in e.af_modes():
        e.set_af_mode(af_mode)
    return e


def active_site_config(db: Session) -> EcgSiteConfig | None:
    return db.scalars(select(EcgSiteConfig).where(EcgSiteConfig.is_active.is_(True))).first()


def for_hospital(db: Session):
    """The engine with this hospital's thresholds and AF operating point."""
    engine = base()
    site = active_site_config(db)
    af_mode = runtime_config.load(db).ecg.af_mode
    key = (site.sha256 if site else None, af_mode)
    if key == (None, "balanced"):
        return engine
    with _lock:
        hit = _variants.get(key)
        if hit is None:
            if len(_variants) >= _MAX_VARIANTS:
                _variants.pop(next(iter(_variants)))
            hit = _variants[key] = _variant(engine, site.raw.encode() if site else None, af_mode)
    return hit


def af_modes() -> list[str]:
    return sorted({"balanced", *base().af_modes()})
