from __future__ import annotations

import platform
import time
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter
from sqlalchemy import func, select, text

from app.ai import registry
from app.ai.llm import list_models
from app.api.deps import DB, AdminUser, ClinicalUser, CurrentUser, InstallationAdmin
from app.core.config import get_settings
from app.core.errors import AppError, ServiceUnavailable
from app.models import (
    AIRun,
    AuditLog,
    Conversation,
    Department,
    Document,
    Encounter,
    Message,
    Observation,
    Patient,
    User,
)
from app.services import audit, runtime_config

router = APIRouter(prefix="/api", tags=["system"])
_health_cache: dict = {"at": 0.0, "data": None}
APP_VERSION = "3.0.0"


async def _check(name: str, fn) -> dict:
    started = time.perf_counter()
    try:
        detail = await fn()
        status = detail.pop("status", "online")
        return {
            "component": name,
            "status": status,
            **detail,
            "latency_ms": int((time.perf_counter() - started) * 1000),
        }
    except (ServiceUnavailable, AppError) as exc:
        return {
            "component": name,
            "status": "offline",
            "error": exc.message,
            "latency_ms": int((time.perf_counter() - started) * 1000),
        }
    except Exception as exc:
        return {
            "component": name,
            "status": "offline",
            "error": f"{exc.__class__.__name__}: {exc}",
            "latency_ms": int((time.perf_counter() - started) * 1000),
        }


@router.get("/system/health")
async def health(db: DB, _: CurrentUser, refresh: bool = False):
    if not refresh and _health_cache["data"] and time.time() - _health_cache["at"] < 20:
        return {**_health_cache["data"], "server_time": datetime.now(UTC)}
    cfg = runtime_config.load(db)

    async def database():
        db.execute(text("SELECT 1"))
        return {"detail": "SQLite" if get_settings().resolved_database_url.startswith("sqlite") else "SQL database"}

    async def llm():
        models = await list_models(cfg.llm.provider, cfg.llm.base_url, cfg.llm.api_key)
        found = cfg.llm.model in models or (cfg.llm.provider == "ollama" and f"{cfg.llm.model}:latest" in models)
        if not found and models:
            return {
                "status": "degraded",
                "detail": f"Endpoint reachable, but model '{cfg.llm.model}' is not listed",
                "model": cfg.llm.model,
            }
        return {"detail": f"{cfg.llm.model} via {cfg.llm.provider}", "model": cfg.llm.model}

    async def clinical():
        if cfg.clinical.use_main_llm:
            # it is only as up as the language model it uses (Round 1, S25-1: "Online" while that was down)
            out = await llm()
            return {**out, "detail": f"Uses the language model — {out.get('detail', cfg.llm.model)}"}
        c = cfg.clinical
        models = await list_models(c.provider, c.base_url, c.api_key)
        found = c.model in models or (c.provider == "ollama" and f"{c.model}:latest" in models)
        if not found and models:
            hint = f" — run: ollama pull {c.model}" if c.provider == "ollama" else ""
            return {"status": "degraded", "detail": f"Model '{c.model}' not available{hint}", "model": c.model}
        return {"detail": f"{c.model} via {c.provider}", "model": c.model}

    async def embeddings():
        dim = await registry.embedder(cfg).dimension()
        st = runtime_config.index_status(cfg)
        if st["reindex_required"]:
            return {
                "status": "degraded",
                "detail": "Embedding model changed — re-index required",
                "model": cfg.embeddings.model,
            }
        return {"detail": f"{cfg.embeddings.model} · {dim}-d", "model": cfg.embeddings.model}

    async def reranker():
        rr = registry.reranker(cfg)
        if not rr.enabled:
            return {"status": "disabled", "detail": "Reranking off — fusion order used"}
        if cfg.reranker.provider == "llm":
            return {"detail": rr.label}
        await rr.score("test", ["test passage"])
        return {"detail": rr.label, "model": cfg.reranker.model}

    async def vectors():
        stats = await registry.vector_store(cfg).stats()
        mode = "embedded" if cfg.vector_store.mode == "embedded" else cfg.vector_store.url
        return {"detail": f"Qdrant ({mode}) · {stats['knowledge'] + stats['patient']} vectors", "stats": stats}

    import asyncio

    components = await asyncio.gather(
        _check("database", database),
        _check("llm", llm),
        _check("clinical", clinical),
        _check("embeddings", embeddings),
        _check("reranker", reranker),
        _check("vector_store", vectors),
    )
    critical = [c for c in components if c["component"] in ("database", "llm", "embeddings", "vector_store")]
    overall = (
        "online"
        if all(c["status"] == "online" for c in critical)
        else "offline"
        if any(c["status"] == "offline" for c in critical)
        else "degraded"
    )
    data = {"status": overall, "checked_at": datetime.now(UTC), "components": components}
    _health_cache.update(at=time.time(), data=data)
    # the browser compares this with its own clock and warns when they disagree (Round 1, D-45)
    return {**data, "server_time": datetime.now(UTC)}


def _content_item(db) -> dict:
    from app.api import clinical_content

    state = clinical_content.overall(db)
    return {
        "id": "clinical_content",
        "label": "Clinical content signed off",
        "ok": state == "signed",
        "detail": "A clinical lead and a pharmacist have approved this exact version of the rules and reference library."
        if state == "signed"
        else "The prescription rules and reference library have not been fully approved for this version. Settings → Clinical content.",
    }


def _backup_items(db, s) -> list[dict]:
    from app.services import backup

    st = backup.status(db)
    now = datetime.now(UTC)
    last = datetime.fromisoformat(st["last_ok_at"]) if st.get("last_ok_at") else None
    verified = datetime.fromisoformat(st["last_verify_at"]) if st.get("last_verify_at") else None
    fresh = bool(last) and (now - last) < timedelta(hours=30)
    tested = bool(verified) and st.get("last_verify_ok") is True and (now - verified) < timedelta(days=35)
    return [
        {
            "id": "backup",
            "label": "Recent backup",
            "ok": fresh,
            "detail": f"Last backup {last:%d %b %Y %H:%M} UTC."
            if last
            else "No backup has been taken yet. Settings → Backup.",
        },
        {
            "id": "backup_encrypted",
            "label": "Backups encrypted",
            "ok": st["encrypted"],
            "detail": "Backups are encrypted (AES-256-GCM)."
            if st["encrypted"]
            else "Set BACKUP_ENCRYPTION_KEY so backups cannot be read if the copy is lost or stolen.",
        },
        {
            "id": "backup_tested",
            "label": "Backup restore tested",
            "ok": tested,
            "detail": f"A backup was opened and checked on {verified:%d %b %Y}."
            if tested and verified
            else "Verify a backup at least monthly: an untested backup is only a hope.",
        },
    ]


@router.get("/system/security")
def security_posture(db: DB, _: AdminUser):
    """A plain checklist of the protections that matter, for the administrator's status page."""
    from app.core import storage

    s = get_settings()
    cfg = runtime_config.load(db).security
    users = db.scalars(select(User).where(User.is_active.is_(True), User.is_support.is_(False))).all()
    must = [u for u in users if u.role in cfg.mfa_required_roles]
    chain = audit.verify_chain(db)
    items = [
        {
            "id": "https",
            "label": "Encrypted connection (HTTPS)",
            "ok": s.cookie_secure,
            "detail": "Sign-in cookies are marked Secure."
            if s.cookie_secure
            else "Sign-in cookies can travel unencrypted. Serve the app over HTTPS and set COOKIE_SECURE=true.",
        },
        {
            "id": "secret",
            "label": "Strong application secret",
            "ok": not s.production_problems() and s.secret_key != "change-me-in-production",
            "detail": "APP_SECRET_KEY is set."
            if s.secret_key != "change-me-in-production"
            else "APP_SECRET_KEY still has its default value.",
        },
        {
            "id": "mfa",
            "label": "Two-step verification for required roles",
            "ok": all(u.mfa_enabled for u in must),
            "detail": f"{sum(u.mfa_enabled for u in must)} of {len(must)} people in {', '.join(cfg.mfa_required_roles) or 'no'} roles have it on"
            + ("" if s.is_production else " (enforced only in production)"),
        },
        {
            "id": "uploads",
            "label": "Uploaded files encrypted",
            "ok": storage.encryption_enabled(),
            "detail": "New uploads are encrypted (AES-256-GCM)."
            if storage.encryption_enabled()
            else "Set DATA_ENCRYPTION_KEY to encrypt uploaded files.",
        },
        {
            "id": "disk",
            "label": "Disk or volume encryption",
            "ok": s.encryption_at_rest_attested,
            "detail": "The installer recorded that the data volume is encrypted."
            if s.encryption_at_rest_attested
            else "The database and search index are protected only by an encrypted disk. Encrypt the data volume (LUKS / BitLocker) and set ENCRYPTION_AT_REST_ATTESTED=true.",
        },
        {
            "id": "scan",
            "label": "Virus scanning of uploads",
            "ok": bool(s.clamav_host),
            "detail": f"Scanner at {s.clamav_host}:{s.clamav_port}."
            if s.clamav_host
            else "No scanner configured (CLAMAV_HOST).",
        },
        *_backup_items(db, s),
        _content_item(db),
        {
            "id": "audit",
            "label": "Audit log intact",
            "ok": chain.ok,
            "detail": chain.message,
        },
        {
            "id": "lockout",
            "label": "Account lockout",
            "ok": True,
            "detail": f"Locks for {cfg.lockout_minutes} min after {cfg.max_failed_attempts} wrong passwords.",
        },
    ]
    return {"environment": s.app_env, "items": items, "ok": all(i["ok"] for i in items)}


@router.get("/system/info")
def info(db: DB, _: CurrentUser):
    cfg = runtime_config.load(db)
    return {
        "version": APP_VERSION,
        "python": platform.python_version(),
        "platform": platform.platform(),
        "llm": {"provider": cfg.llm.provider, "model": cfg.llm.model},
        "embeddings": {
            "provider": cfg.embeddings.provider,
            "model": cfg.embeddings.model,
            "dimension": cfg.index_dimension,
        },
        "reranker": {"provider": cfg.reranker.provider, "model": cfg.reranker.model},
        "vector_store": cfg.vector_store.mode,
        "counts": {
            "patients": db.scalar(select(func.count()).select_from(Patient)),
            "documents": db.scalar(select(func.count()).select_from(Document)),
            "users": db.scalar(select(func.count()).select_from(User).where(User.is_support.is_(False))),
        },
    }


@router.get("/dashboard")
def dashboard(db: DB, user: ClinicalUser):
    now = datetime.now(UTC)
    week = now - timedelta(days=7)

    def count(stmt):
        return db.scalar(stmt) or 0

    stats = {
        "active_patients": count(select(func.count()).select_from(Patient).where(Patient.status == "active")),
        "new_documents_7d": count(
            select(func.count()).select_from(Document).where(Document.scope == "patient", Document.created_at >= week)
        ),
        "documents_needing_review": count(
            select(func.count())
            .select_from(Document)
            .where(Document.scope == "patient", Document.review_status == "pending", Document.status == "ready")
        ),
        "abnormal_unacknowledged": count(
            select(func.count())
            .select_from(Observation)
            .where(Observation.flag.in_(["high", "low", "abnormal"]), Observation.acknowledged.is_(False))
        ),
        "ai_runs_7d": count(select(func.count()).select_from(AIRun).where(AIRun.created_at >= week)),
        "questions_7d": count(
            select(func.count()).select_from(Message).where(Message.role == "user", Message.created_at >= week)
        ),
        "drafts_pending": count(
            select(func.count())
            .select_from(AIRun)
            .where(AIRun.status == "draft", AIRun.tool.in_(["summary", "soap", "differential"]))
        ),
        "knowledge_documents": count(
            select(func.count()).select_from(Document).where(Document.scope == "knowledge", Document.status == "ready")
        ),
        "encounters_today": count(
            select(func.count())
            .select_from(Encounter)
            .where(Encounter.started_at >= now.replace(hour=0, minute=0, second=0, microsecond=0))
        ),
    }
    recent_patients = []
    seen = set()
    for log in db.scalars(
        select(AuditLog)
        .where(AuditLog.user_id == user.id, AuditLog.action == "patient.view")
        .order_by(AuditLog.at.desc())
        .limit(80)
    ):
        if log.patient_id in seen:
            continue
        p = db.get(Patient, log.patient_id)
        if p:
            seen.add(p.id)
            recent_patients.append({"id": p.id, "full_name": p.full_name, "mrn": p.mrn, "at": log.at})
        if len(recent_patients) >= 6:
            break
    activity = [
        {"at": a.at, "user": a.user_email, "action": a.action, "summary": a.summary, "patient_id": a.patient_id}
        for a in db.scalars(
            select(AuditLog)
            .where(AuditLog.action.not_in(["patient.view", "document.view", "auth.login", "auth.logout"]))
            .order_by(AuditLog.at.desc())
            .limit(10)
        )
    ]
    days = []
    for i in range(13, -1, -1):
        start = (now - timedelta(days=i)).replace(hour=0, minute=0, second=0, microsecond=0)
        end = start + timedelta(days=1)
        days.append(
            {
                "date": start.date().isoformat(),
                "questions": count(
                    select(func.count())
                    .select_from(Message)
                    .where(Message.role == "user", Message.created_at >= start, Message.created_at < end)
                ),
                "tools": count(
                    select(func.count()).select_from(AIRun).where(AIRun.created_at >= start, AIRun.created_at < end)
                ),
                "documents": count(
                    select(func.count())
                    .select_from(Document)
                    .where(Document.created_at >= start, Document.created_at < end)
                ),
            }
        )
    recent_conversations = [
        {"id": c.id, "title": c.title, "patient_id": c.patient_id, "updated_at": c.updated_at}
        for c in db.scalars(
            select(Conversation)
            .where(Conversation.user_id == user.id)
            .order_by(Conversation.updated_at.desc())
            .limit(5)
        )
    ]
    return {
        "stats": stats,
        "recent_patients": recent_patients,
        "activity": activity,
        "usage": days,
        "recent_conversations": recent_conversations,
    }


@router.get("/inbox")
def inbox(db: DB, user: ClinicalUser):
    """Clinical work queue: everything that needs a human decision."""
    items = []

    def pname(pid):
        p = db.get(Patient, pid) if pid else None
        return (p.full_name, p.mrn) if p else (None, None)

    for d in db.scalars(select(Document).where(Document.scope == "patient", Document.identity_status == "mismatch")):
        n, m = pname(d.patient_id)
        items.append(
            {
                "id": f"id-{d.id}",
                "type": "identity",
                "priority": "high",
                "title": "Possible wrong-patient document",
                "detail": d.identity_detail,
                "patient_id": d.patient_id,
                "patient_name": n,
                "mrn": m,
                "ref_id": d.id,
                "at": d.created_at,
            }
        )
    for d in db.scalars(select(Document).where(Document.status == "failed")):
        n, m = pname(d.patient_id)
        items.append(
            {
                "id": f"fail-{d.id}",
                "type": "ingestion",
                "priority": "high",
                "title": f"Processing failed: {d.title}",
                "detail": d.error,
                "patient_id": d.patient_id,
                "patient_name": n,
                "mrn": m,
                "ref_id": d.id,
                "at": d.updated_at,
            }
        )
    for o in db.scalars(
        select(Observation)
        .where(Observation.flag.in_(["high", "low", "abnormal"]), Observation.acknowledged.is_(False))
        .order_by(Observation.observed_at.desc())
        .limit(100)
    ):
        n, m = pname(o.patient_id)
        value = f"{o.value_num:g}" if o.value_num is not None else (o.value_text or "")
        items.append(
            {
                "id": f"lab-{o.id}",
                "type": "lab",
                "priority": "medium",
                "title": f"{o.name} {o.flag}: {value} {o.unit or ''}".strip(),
                "detail": f"Reference {o.ref_text}" if o.ref_text else o.source_excerpt,
                "patient_id": o.patient_id,
                "patient_name": n,
                "mrn": m,
                "ref_id": o.id,
                "at": o.observed_at,
            }
        )
    for d in db.scalars(
        select(Document).where(
            Document.scope == "patient",
            Document.status == "ready",
            Document.review_status == "pending",
            Document.identity_status != "mismatch",
        )
    ):
        n, m = pname(d.patient_id)
        items.append(
            {
                "id": f"rev-{d.id}",
                "type": "review",
                "priority": "low",
                "title": f"New document to review: {d.title}",
                "detail": d.kind.replace("_", " "),
                "patient_id": d.patient_id,
                "patient_name": n,
                "mrn": m,
                "ref_id": d.id,
                "at": d.created_at,
            }
        )
    for r in db.scalars(
        select(AIRun)
        .where(
            AIRun.status == "draft",
            AIRun.tool.in_(["summary", "soap", "differential", "comparison", "med_reconciliation"]),
        )
        .order_by(AIRun.created_at.desc())
        .limit(50)
    ):
        n, m = pname(r.patient_id)
        items.append(
            {
                "id": f"draft-{r.id}",
                "type": "draft",
                "priority": "low",
                "title": f"AI draft awaiting review: {r.tool.replace('_', ' ')}",
                "detail": None,
                "patient_id": r.patient_id,
                "patient_name": n,
                "mrn": m,
                "ref_id": r.id,
                "at": r.created_at,
            }
        )
    from app.models import Order, Prescription

    # Results back (M4.5): a treating doctor sees the results of their own orders; others see the hospital's.
    results = select(Order).where(Order.status == "verified")
    if user.can("clinical.treating"):
        results = results.where(Order.clinician_id == user.id)
    for o in db.scalars(results.order_by(Order.verified_at.desc(), Order.result_at.desc())):
        n, m = pname(o.patient_id)
        dept = db.get(Department, o.department_id) if o.department_id and o.verified_by else None
        items.append(
            {
                "id": f"result-{o.id}",
                "type": "result",
                "priority": "high" if o.urgency in ("urgent", "stat") else "medium",
                "title": f"Result back: {o.test_name}",
                "detail": " · ".join(
                    x
                    for x in (
                        f"Asked: {o.reason}" if o.reason else None,
                        f"Verified by {dept.name}" if dept else None,
                    )
                    if x
                )
                or None,
                "patient_id": o.patient_id,
                "patient_name": n,
                "mrn": m,
                "ref_id": o.id,
                "at": o.result_at or o.updated_at,
            }
        )
    # Critical ECGs (M7.7): open until someone acknowledges them or the report is signed.
    from app.services import entitlements

    if user.can("ecg.view") and entitlements.is_on(db, user, "ecg"):
        from app.models import EcgAlert, EcgRecording

        for a in db.scalars(
            select(EcgAlert).where(EcgAlert.acknowledged_at.is_(None)).order_by(EcgAlert.created_at.desc()).limit(50)
        ):
            rec = db.get(EcgRecording, a.recording_id)
            if rec is None:
                continue
            n, m = pname(a.patient_id)
            title = {"critical": "Critical ECG", "urgent": "Urgent ECG", "identity": "ECG may be another patient's"}
            items.append(
                {
                    "id": f"ecg-{a.id}",
                    "type": "ecg_alert",
                    "priority": "low" if a.level == "identity" else "high",
                    "title": f"{title.get(a.level, 'ECG alert')}: {a.reason}",
                    "detail": " · ".join(x for x in (rec.number, a.location) if x) or None,
                    "patient_id": a.patient_id,
                    "patient_name": n,
                    "mrn": m,
                    "ref_id": rec.id,
                    "at": a.created_at,
                }
            )
    items += _department_work(db, user, pname)
    items += _unfinished(db, user, pname)
    today = datetime.now(UTC).date()
    for rx in db.scalars(
        select(Prescription).where(
            Prescription.status == "final",
            Prescription.follow_up_date.is_not(None),
            Prescription.follow_up_date <= today,
        )
    ):
        later = db.scalar(
            select(func.count())
            .select_from(Encounter)
            .where(Encounter.patient_id == rx.patient_id, Encounter.started_at > rx.finalized_at)
        )
        if later:
            continue
        n, m = pname(rx.patient_id)
        overdue = (today - rx.follow_up_date).days
        items.append(
            {
                "id": f"fu-{rx.id}",
                "type": "follow_up",
                "priority": "medium" if overdue > 7 else "low",
                "title": "Follow-up overdue" if overdue > 0 else "Follow-up due today",
                "detail": f"Due {rx.follow_up_date.isoformat()} after treatment for {rx.diagnosis or 'last visit'}"
                + (f" — {overdue} days overdue" if overdue > 0 else ""),
                "patient_id": rx.patient_id,
                "patient_name": n,
                "mrn": m,
                "ref_id": rx.id,
                "at": datetime.combine(rx.follow_up_date, datetime.min.time(), tzinfo=UTC),
            }
        )
    order = {"high": 0, "medium": 1, "low": 2}

    def ts(v):
        return v if v.tzinfo else v.replace(tzinfo=UTC)

    items.sort(key=lambda i: (order[i["priority"]], -ts(i["at"]).timestamp()))
    return items


def _item(type_, key, priority, title, detail, patient_id, pname, ref_id, at, module=None) -> dict:
    n, m = pname(patient_id)
    return {
        "id": f"{type_}-{key}",
        "type": type_,
        "priority": priority,
        "title": title,
        "detail": detail or None,
        "patient_id": patient_id,
        "patient_name": n,
        "mrn": m,
        "ref_id": ref_id,
        "at": at,
        "module": module,
    }


def _department_work(db, user, pname) -> list[dict]:
    """M9.3: what the person's departments are waiting on them for — results to verify, scan reports to sign,
    ECGs to read, and critical scan findings. Department members only: administrators step in from the worklist,
    the reading lists, not from their inbox."""
    from app.models import EcgRecording, ImagingAlert, ImagingStudy, Order, UserDepartment
    from app.services import entitlements

    mine = set(db.scalars(select(UserDepartment.department_id).where(UserDepartment.user_id == user.id)))
    out: list[dict] = []
    if mine and user.can("results.verify") and entitlements.is_on(db, user, "orders"):
        for o in db.scalars(
            select(Order)
            .where(Order.status == "result_ready", Order.department_id.in_(mine))
            .order_by(Order.result_at)
            .limit(50)
        ):
            dept = db.get(Department, o.department_id)
            out.append(
                _item(
                    "to_verify", o.id, "high" if o.urgency in ("urgent", "stat") else "medium",
                    f"Result to verify: {o.test_name}", " · ".join(x for x in (o.number, dept.name if dept else None) if x),
                    o.patient_id, pname, o.id, o.result_at or o.updated_at, "orders",
                )
            )  # fmt: skip
    imaging_on = user.can("imaging.view") and entitlements.is_on(db, user, "imaging")
    if imaging_on:
        for a in db.scalars(
            select(ImagingAlert)
            .where(ImagingAlert.severity == "critical", ImagingAlert.acknowledged_at.is_(None))
            .order_by(ImagingAlert.created_at.desc())
            .limit(50)
        ):
            st = db.get(ImagingStudy, a.study_id)
            if st is None or st.status == "signed":
                continue
            out.append(
                _item("imaging_alert", a.id, "high", f"Critical scan finding: {a.title}", st.number or st.title,
                      a.patient_id, pname, st.id, a.created_at, "imaging")
            )  # fmt: skip
    if imaging_on and mine and user.can("imaging.verify"):
        for st in db.scalars(
            select(ImagingStudy)
            .where(ImagingStudy.status == "draft_ready", ImagingStudy.department_id.in_(mine))
            .order_by(ImagingStudy.created_at)
            .limit(50)
        ):
            out.append(
                _item(
                    "to_sign", st.id, "high" if st.has_red_flag else "medium", f"Scan report to sign: {st.title}",
                    " · ".join(x for x in (st.number, (st.modality or "").upper() or None) if x),
                    st.patient_id, pname, st.id, st.updated_at or st.created_at, "imaging",
                )
            )  # fmt: skip
    if mine and user.can("ecg.sign") and user.can("ecg.view") and entitlements.is_on(db, user, "ecg"):
        for rec in db.scalars(
            select(EcgRecording)
            .where(EcgRecording.status.in_(("new", "in_review")), EcgRecording.department_id.in_(mine))
            .order_by(EcgRecording.created_at)
            .limit(50)
        ):
            label = "Holter" if rec.kind == "holter" else "ECG"
            out.append(
                _item(
                    "to_sign", rec.id, "high" if rec.priority in ("critical", "urgent") else "medium",
                    f"{label} to read: {rec.number}", rec.priority_reason, rec.patient_id, pname, rec.id,
                    rec.recorded_at or rec.created_at, "ecg",
                )
            )  # fmt: skip
    return out


def _unfinished(db, user, pname) -> list[dict]:
    """Prescriptions and letters the person started on an earlier day and never finished."""
    from app.models import Letter, Prescription
    from app.services import entitlements

    start = datetime.now(UTC).replace(hour=0, minute=0, second=0, microsecond=0)
    out: list[dict] = []
    if entitlements.is_on(db, user, "consult"):
        for rx in db.scalars(
            select(Prescription)
            .where(
                Prescription.clinician_id == user.id, Prescription.status == "draft", Prescription.created_at < start
            )
            .limit(30)
        ):
            if not rx.items:
                continue
            out.append(
                _item("unfinished", rx.id, "low", "Prescription not finalised", rx.diagnosis, rx.patient_id, pname,
                      rx.id, rx.created_at, "consult")
            )  # fmt: skip
    if entitlements.is_on(db, user, "letters"):
        from app.services.letters import KINDS

        for lt in db.scalars(
            select(Letter)
            .where(Letter.author_id == user.id, Letter.status == "draft", Letter.created_at < start)
            .limit(30)
        ):
            out.append(
                _item("unfinished", lt.id, "low", f"{KINDS.get(lt.kind, (lt.kind,))[0]} not issued", None,
                      lt.patient_id, pname, lt.id, lt.created_at, "letters")
            )  # fmt: skip
    return out


@router.get("/dashboard/review-queue")
def review_queue(db: DB, _: ClinicalUser, limit: int = 12):
    """Patient documents awaiting clinician review (newest first), for the home viewer.
    Quarantined documents come first so a suspected wrong-patient file is never missed."""
    from app.api.documents import doc_out

    rows = db.execute(
        select(Document, Patient)
        .join(Patient, Patient.id == Document.patient_id)
        .where(
            Document.scope == "patient",
            Document.review_status == "pending",
            Document.status.in_(["ready", "processing"]),
        )
        .order_by(Document.created_at.desc())
        .limit(min(limit, 50))
    ).all()
    out = [{**doc_out(d), "patient_name": p.full_name, "patient_mrn": p.mrn} for d, p in rows]
    out.sort(key=lambda d: d["identity_status"] != "mismatch")
    return out


@router.get("/dashboard/attention")
def attention(db: DB, _: ClinicalUser, limit: int = 6):
    """Active patients ranked by what needs a clinician: unacknowledged abnormal results,
    identity mismatches, pending documents and the most concerning applicable score."""
    from app.clinical import scores as scores_mod
    from app.clinical.context import age, latest_observations

    ranked = []
    for p in db.scalars(select(Patient).where(Patient.status == "active")):
        latest = latest_observations(db, p.id, limit_codes=60)
        abnormal = [o for o in latest if o.flag in ("high", "low", "abnormal") and not o.acknowledged]
        mismatches = (
            db.scalar(
                select(func.count())
                .select_from(Document)
                .where(Document.patient_id == p.id, Document.identity_status == "mismatch")
            )
            or 0
        )
        pending = (
            db.scalar(
                select(func.count())
                .select_from(Document)
                .where(Document.patient_id == p.id, Document.review_status == "pending", Document.status == "ready")
            )
            or 0
        )
        scored = scores_mod.compute(db, p)
        top_score = scored[0] if scored else None
        severity = len(abnormal) + 5 * mismatches + pending + (3 * top_score["level"] if top_score else 0)
        if not severity:
            continue

        def deviation(o):
            if o.value_num is None:
                return 0
            span = (o.ref_high or 0) - (o.ref_low or 0) or abs(o.ref_high or o.ref_low or 1)
            ref = (
                o.ref_high
                if o.flag == "high" and o.ref_high is not None
                else o.ref_low
                if o.ref_low is not None
                else o.value_num
            )
            return abs(o.value_num - ref) / (span or 1)

        marker = max(abnormal, key=deviation, default=None)
        ranked.append(
            {
                "id": p.id,
                "full_name": p.full_name,
                "mrn": p.mrn,
                "age": age(p.date_of_birth),
                "sex": p.sex,
                "abnormal": len(abnormal),
                "mismatches": mismatches,
                "pending_documents": pending,
                "severity": severity,
                "marker": {
                    "name": marker.name,
                    "value": marker.value_num,
                    "unit": marker.unit,
                    "ref_low": marker.ref_low,
                    "ref_high": marker.ref_high,
                    "flag": marker.flag,
                    "observed_at": marker.observed_at,
                }
                if marker
                else None,
                "score": {k: top_score[k] for k in ("name", "value", "category", "level", "levels")}
                if top_score
                else None,
            }
        )
    ranked.sort(key=lambda r: r["severity"], reverse=True)
    return ranked[: min(limit, 50)]


# ---- licence and usage ---------------------------------------------------------------------------------------------
@router.get("/system/licence")
def licence_state(db: DB, _: InstallationAdmin):
    from app.services import licensing

    return licensing.state(db)


@router.post("/system/licence")
def install_licence(body: dict, db: DB, admin: InstallationAdmin):
    from app.services import licensing

    payload = licensing.save(db, body, admin)
    audit.record(
        db, admin, "licence.install", f"Installed licence {payload.get('licence_id')} for {payload.get('customer')}"
    )
    return licensing.state(db)


@router.delete("/system/licence", status_code=204)
def remove_licence(db: DB, admin: InstallationAdmin):
    from app.services import licensing

    licensing.remove(db)
    audit.record(db, admin, "licence.remove", "Removed the installed licence")


@router.get("/system/usage-report")
def usage_report(db: DB, admin: InstallationAdmin):
    """Counts only (people, branches, patients, storage, AI runs) — nothing identifying — for the supplier."""
    from fastapi.responses import JSONResponse

    from app.services import licensing

    return JSONResponse(
        licensing.usage_report(db), headers={"Content-Disposition": 'attachment; filename="usage-report.json"'}
    )


# ---- backups --------------------------------------------------------------------------------------------------------
@router.get("/system/backup")
def backup_status(db: DB, _: InstallationAdmin):
    from app.services import backup

    return backup.status(db)


@router.post("/system/backup/run")
def backup_now(db: DB, admin: InstallationAdmin):
    from app.services import backup

    cfg = runtime_config.load(db).backup
    r = backup.run_and_record(db, include_vectors=cfg.include_vectors, keep=cfg.keep, by=admin.email)
    audit.record(
        db,
        admin,
        "backup.create",
        f"Took a backup ({r['file']})",
        details={"size": r["size"], "encrypted": r["encrypted"]},
    )
    return backup.status(db)


@router.post("/system/backup/verify")
def backup_verify(body: dict, db: DB, admin: InstallationAdmin):
    from app.services import backup

    r = backup.verify_and_record(db, str(body.get("file", "")))
    audit.record(db, admin, "backup.verify", f"Verified backup {r['file']}")
    return r


@router.get("/system/backup/download/{name}")
def backup_download(name: str, db: DB, admin: InstallationAdmin):
    from fastapi.responses import FileResponse

    from app.services import backup

    path = backup.path_of(name)
    audit.record(db, admin, "backup.download", f"Downloaded backup {name}")
    return FileResponse(path, media_type="application/octet-stream", filename=name)


@router.delete("/system/backup/{name}", status_code=204)
def backup_delete(name: str, db: DB, admin: InstallationAdmin):
    from app.services import backup

    backup.path_of(name).unlink()
    audit.record(db, admin, "backup.delete", f"Deleted backup {name}")
