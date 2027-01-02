from __future__ import annotations

import asyncio
import time

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ValidationError

from app.ai.embeddings import Embedder
from app.ai.llm import LLMClient, list_models, vision_llm_config
from app.ai.reranker import Reranker
from app.api.deps import AI_SECTIONS, DB, AdminUser, AISettingsAdmin, ai_settings_admin, ai_settings_locked
from app.core.errors import AppError, ServiceUnavailable
from app.db import hospital_session
from app.rag import indexing
from app.rag.vector_store import VectorStore, reset_clients
from app.services import audit, runtime_config

router = APIRouter(prefix="/api/settings", tags=["settings"])

# One re-index at a time per hospital.
_reindex: dict[str, dict] = {}


def _reindex_state_for(hospital_id: str) -> dict:
    return _reindex.setdefault(
        hospital_id, {"running": False, "done": 0, "total": 0, "result": None, "error": None, "started_at": None}
    )


def _plain_error(exc: Exception) -> str:
    """The field and the reason in words, not the validation library's text (which ends in a documentation link)."""
    if isinstance(exc, ValidationError):
        parts = []
        for e in exc.errors():
            field = ".".join(str(x) for x in e.get("loc", ()) if x != "__root__")
            msg = str(e.get("msg", "is not valid")).removeprefix("Value error, ")
            parts.append(f"{field.replace('_', ' ')}: {msg}" if field else msg)
        return "; ".join(parts)[:300] or "The settings are not valid."
    return str(exc).split("\n")[0][:300]


@router.get("")
def get_settings_view(db: DB, admin: AdminUser):
    from app.services import dedupe, site

    data = runtime_config.public_view(runtime_config.load(db))
    data["profiles"] = runtime_config.RETRIEVAL_PROFILES
    data["customization"] = {
        "allowed": sorted(site.allowed(db)),
        "menu_items": list(site.MENU_ITEMS),
        "hideable": list(site.HIDEABLE),
        "next_mrn": dedupe.peek_mrn(db),
    }
    data["ai_settings_locked"] = ai_settings_locked(db, admin)
    return data


@router.put("/{section}")
def update_section(section: str, body: dict, db: DB, admin: AdminUser):
    from app.services import site

    if section in AI_SECTIONS:
        ai_settings_admin(admin, db)
    cfg = runtime_config.load(db)
    site.check_update(db, section, body)
    if section == "menus":
        body = site.clean_menus(body)
    try:
        updated = runtime_config.apply_section_update(cfg, section, body)
    except ValidationError as exc:  # must precede ValueError (it is a subclass)
        raise HTTPException(
            422, "; ".join(f"{'.'.join(map(str, e['loc']))}: {e['msg']}" for e in exc.errors())
        ) from exc
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    if section == "vector_store":
        reset_clients()
    runtime_config.save(db, updated, admin.id)
    changed = sorted(k for k in body if not k.endswith("api_key") or body[k] is not None)
    audit.record(
        db,
        admin,
        "settings.update",
        f"Updated {section} settings",
        entity_type="settings",
        entity_id=section,
        details={"fields": changed},
    )
    out = runtime_config.public_view(updated)
    if section == "numbering":
        from app.services import dedupe

        out["next_mrn"] = dedupe.peek_mrn(db)
    return out


class MailTestIn(BaseModel):
    to: str
    overrides: dict = {}


@router.post("/mail/test")
def test_mail(body: MailTestIn, db: DB, admin: AdminUser):
    """Send a test e-mail with the saved (or the form's unsaved) mail settings."""
    from app.services import mail

    try:
        cfg = _with_overrides(db, "mail", {**body.overrides, "enabled": True}).mail
        to = runtime_config._addresses([body.to])
    except (ValidationError, ValueError) as exc:
        raise HTTPException(422, _plain_error(exc)) from exc
    msg = mail.message(cfg, to, "MED-AI test e-mail", "This is a test e-mail from MED-AI. Mail settings work.\n")
    try:
        mail.sender(cfg, msg)
    except mail.MailError as exc:
        return {"ok": False, "error": str(exc)}
    audit.record(
        db, admin, "settings.mail_test", f"Sent a test e-mail to {to[0]}", entity_type="settings", entity_id="mail"
    )
    return {"ok": True}


class MessageTestIn(BaseModel):
    to: str
    overrides: dict = {}


@router.post("/messaging/test")
def test_message(body: MessageTestIn, db: DB, admin: AdminUser):
    """Send a test SMS / WhatsApp with the saved (or the form's unsaved) settings, straight away."""
    from app.services import messaging

    try:
        cfg = _with_overrides(db, "messaging", {**body.overrides, "enabled": True}).messaging
    except (ValidationError, ValueError) as exc:
        raise HTTPException(422, _plain_error(exc)) from exc
    number = messaging.mobile(body.to, cfg.country_code)
    if not number:
        raise HTTPException(422, "Enter a mobile number (10 digits).")
    from app.models import OutgoingMessage

    msg = OutgoingMessage(event="test", to=number, text=f"{cfg.templates['test'].text}"[:600], status="pending")
    msg.text = messaging._render(msg.text, {"hospital": "", "phone": cfg.hospital_phone})
    from app.db import utcnow

    msg.attempts = 1
    try:
        ref = messaging.send(cfg, msg)
    except Exception as exc:
        # kept in the outbox too, so the failure can be seen there (Round 1, BUG-015)
        msg.status, msg.error = "failed", str(exc)[:300]
        db.add(msg)
        db.commit()
        return {"ok": False, "error": str(exc)[:300]}
    msg.status = "logged" if cfg.provider == "log" else "sent"
    msg.sent_at, msg.provider_ref = utcnow(), (str(ref)[:120] if ref else None)
    db.add(msg)
    db.commit()
    audit.record(db, admin, "settings.messaging_test", f"Sent a test message to …{number[-4:]}",
                 entity_type="settings", entity_id="messaging")  # fmt: skip
    return {"ok": True, "provider_ref": ref, "logged_only": cfg.provider == "log"}


@router.get("/messaging/outbox")
def message_outbox(db: DB, _: AdminUser, status: str | None = None, limit: int = 100):
    """The last messages: to whom (last digits only), what, and whether the provider took them."""
    from sqlalchemy import select

    from app.models import OutgoingMessage

    q = select(OutgoingMessage).order_by(OutgoingMessage.created_at.desc()).limit(max(1, min(limit, 500)))
    if status:
        q = q.where(OutgoingMessage.status == status)
    return [
        {"id": m.id, "event": m.event, "to": "…" + m.to[-4:], "text": m.text, "status": m.status,
         "attempts": m.attempts, "error": m.error, "created_at": m.created_at, "sent_at": m.sent_at}
        for m in db.scalars(q)
    ]  # fmt: skip


class TestIn(BaseModel):
    # Unsaved values from the form; secrets omitted fall back to the stored ones.
    overrides: dict = {}


def _with_overrides(db, section: str, overrides: dict):
    cfg = runtime_config.load(db)
    return runtime_config.apply_section_update(cfg, section, overrides) if overrides else cfg


@router.post("/test/{component}")
async def test_component(component: str, body: TestIn, db: DB, admin: AISettingsAdmin):
    section = {
        "llm": "llm",
        "vision": "vision",
        "clinical": "clinical",
        "embeddings": "embeddings",
        "reranker": "reranker",
        "vector_store": "vector_store",
    }.get(component)
    if section is None:
        raise HTTPException(404, "Unknown component")
    try:
        cfg = _with_overrides(db, section, body.overrides)
    except ValidationError as exc:
        raise HTTPException(422, str(exc)) from exc
    started = time.perf_counter()
    try:
        if component == "llm":
            result = await LLMClient(cfg.llm).test()
        elif component == "clinical":
            from app.ai import registry

            result = await registry.clinical_llm(cfg).test()
        elif component == "vision":
            vcfg = vision_llm_config(cfg.llm, cfg.vision)
            models = await list_models(vcfg.provider, vcfg.base_url, vcfg.api_key)
            result = {
                "ok": True,
                "detail": f"Endpoint reachable; {len(models)} models listed",
                "model_listed": vcfg.model in models or any(m.split(":")[0] == vcfg.model for m in models),
            }
        elif component == "embeddings":
            dim = await Embedder(cfg.embeddings).dimension()
            result = {"ok": True, "dimension": dim, "detail": f"{dim}-dimensional vectors"}
            if cfg.index_dimension and cfg.index_dimension != dim:
                result["warning"] = (
                    f"The library is indexed with {cfg.index_dimension}-d vectors; saving this model requires a re-index."
                )
        elif component == "reranker":
            rr = Reranker(cfg.reranker, cfg.llm)
            if not rr.enabled:
                result = {"ok": True, "detail": "Reranking disabled — fusion order is used."}
            else:
                scores = await rr.score(
                    "blood sugar control",
                    ["HbA1c reflects average glucose over three months.", "The knee joint has menisci."],
                )
                result = {
                    "ok": True,
                    "scores": scores,
                    "detail": "Relevant passage ranked first"
                    if scores[0] > scores[1]
                    else "Warning: ranking looks inverted",
                }
        else:
            if section == "vector_store" and body.overrides:
                reset_clients()
            stats = await VectorStore(cfg.vector_store).stats()
            result = {
                "ok": True,
                "detail": f"{stats['knowledge']} knowledge vectors, {stats['patient']} patient vectors",
                "stats": stats,
            }
    except (ServiceUnavailable, AppError) as exc:
        result = {"ok": False, "error": exc.message}
    except Exception as exc:  # report anything — this is a diagnostic endpoint
        result = {"ok": False, "error": f"{exc.__class__.__name__}: {exc}"}
    result["latency_ms"] = int((time.perf_counter() - started) * 1000)
    return result


class ModelsIn(BaseModel):
    section: str = "llm"
    provider: str | None = None
    base_url: str | None = None
    api_key: str | None = None


@router.post("/models")
async def discover_models(body: ModelsIn, db: DB, _: AISettingsAdmin):
    cfg = runtime_config.load(db)
    sec = getattr(cfg, body.section, None)
    if sec is None or not hasattr(sec, "base_url"):
        raise HTTPException(400, "Unknown section")
    provider = body.provider or getattr(sec, "provider", "openai")
    provider = "ollama" if provider == "ollama" else "openai"
    try:
        models = await list_models(
            provider, body.base_url or sec.base_url, body.api_key or getattr(sec, "api_key", None)
        )
    except ServiceUnavailable as exc:
        return {"ok": False, "error": exc.message, "models": []}
    return {"ok": True, "models": models}


@router.post("/reindex")
async def start_reindex(admin: AISettingsAdmin, db: DB):
    _reindex_state = _reindex_state_for(admin.hospital_id)
    hospital_id = admin.hospital_id
    if _reindex_state["running"]:
        raise HTTPException(409, "A re-index is already running")
    _reindex_state.update(running=True, done=0, total=0, result=None, error=None, started_at=time.time())
    audit.record(db, admin, "settings.reindex", "Started full re-index")

    async def job():
        sdb = hospital_session(hospital_id)
        try:

            def progress(done, total):
                _reindex_state.update(done=done, total=total)

            _reindex_state["result"] = await indexing.reindex_all(sdb, progress)
        except Exception as exc:
            _reindex_state["error"] = getattr(exc, "message", None) or str(exc)
        finally:
            _reindex_state["running"] = False
            sdb.close()

    asyncio.get_running_loop().create_task(job())
    return _reindex_state


@router.get("/reindex")
def reindex_status(admin: AdminUser):
    return _reindex_state_for(admin.hospital_id)


class PrintPreviewIn(BaseModel):
    overrides: dict = {}
    branch_id: str | None = None


@router.post("/print/preview")
def print_preview(body: PrintPreviewIn, db: DB, admin: AdminUser):
    """First page of a sample prescription rendered with the (unsaved) print settings, as a PNG."""
    from fastapi.responses import Response

    from app.models import Branch
    from app.services import branches, pdfgen, printing

    cfg = runtime_config.load(db).print
    try:
        trial = runtime_config.PrintConfig(
            **{**cfg.model_dump(), **{k: v for k, v in body.overrides.items() if k in cfg.model_dump()}}
        )
    except ValidationError as exc:
        raise HTTPException(
            422, "; ".join(f"{'.'.join(map(str, e['loc']))}: {e['msg']}" for e in exc.errors())
        ) from exc
    branch = db.get(Branch, body.branch_id) if body.branch_id else branches.ensure_default(db)
    sheet = printing.sheet_for(db, branch, admin, trial)
    pdf = pdfgen.prescription_pdf(printing.sample_view(trial), sheet)
    return Response(pdfgen.render_first_page_png(pdf), media_type="image/png")
