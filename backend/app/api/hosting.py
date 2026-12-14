"""Hosted-install plumbing (D1): which addresses may get a TLS certificate, and installation-wide metrics.

Neither endpoint uses a sign-in: the first is asked by the web server (Caddy on-demand TLS), the second is read by
Prometheus. Each is refused unless its token (HOSTING_ASK_TOKEN, PLATFORM_METRICS_TOKEN) is set and given.
"""

from __future__ import annotations

import hmac
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import PlainTextResponse
from sqlalchemy import func, select

from app.core import metrics
from app.core.config import get_settings
from app.db import system_session
from app.tenancy import unscoped

router = APIRouter(prefix="/api/hosting", tags=["hosting"])


def _token_ok(given: str | None, expected: str | None) -> bool:
    return bool(expected) and bool(given) and hmac.compare_digest(given, expected)


@router.get("/tls-allowed")
def tls_allowed(domain: str, token: str | None = None):
    """200 when the address belongs to a hospital here (its own domain, or <code>.HOSTED_BASE_DOMAIN), else 404.
    Keeps the web server from requesting certificates for any name pointed at it."""
    if not _token_ok(token, get_settings().hosting_ask_token):
        raise HTTPException(404)
    from app.services import hospitals

    db = system_session()
    try:
        with unscoped(db):
            h = hospitals.by_host(db, domain)
        if h is None or h.status == "deleted":
            raise HTTPException(404)
        return {"ok": True}
    finally:
        db.close()


@router.get("/metrics", response_class=PlainTextResponse)
def platform_metrics(request: Request):
    """Prometheus text format for the whole installation (every hospital), for the provider's monitoring."""
    auth = (request.headers.get("authorization") or "").removeprefix("Bearer ").strip()
    if not _token_ok(auth, get_settings().platform_metrics_token):
        raise HTTPException(401, "A metrics token is required.")
    from app.models import AIRun, AppSetting, Document, GatewayUsage, Hospital, Patient, User, WebhookDelivery

    now = datetime.now(UTC)
    lines = ["# HELP medai_up The application is running.", "# TYPE medai_up gauge", "medai_up 1"]
    db = system_session()
    try:
        with unscoped(db):
            hospitals = db.execute(select(Hospital.id, Hospital.code, Hospital.status)).all()
            lines.append("# TYPE medai_hospitals gauge")
            by_status: dict[str, int] = {}
            for _, _, st in hospitals:
                by_status[st] = by_status.get(st, 0) + 1
            lines += [f'medai_hospitals{{status="{st}"}} {n}' for st, n in sorted(by_status.items())]
            codes = {hid: code for hid, code, _ in hospitals}
            lines.append("# TYPE medai_patients gauge")
            for hid, n in db.execute(select(Patient.hospital_id, func.count()).group_by(Patient.hospital_id)):
                lines.append(f'medai_patients{{hospital="{codes.get(hid, hid)}"}} {n}')
            lines.append("# TYPE medai_active_users gauge")
            for hid, n in db.execute(
                select(User.hospital_id, func.count()).where(User.is_active.is_(True)).group_by(User.hospital_id)
            ):
                lines.append(f'medai_active_users{{hospital="{codes.get(hid, hid)}"}} {n}')
            hour = now - timedelta(hours=1)
            lines.append("# TYPE medai_ai_runs_last_hour gauge")
            for hid, status, n in db.execute(
                select(AIRun.hospital_id, AIRun.status, func.count())
                .where(AIRun.created_at >= hour)
                .group_by(AIRun.hospital_id, AIRun.status)
            ):
                lines.append(f'medai_ai_runs_last_hour{{hospital="{codes.get(hid, hid)}",status="{status}"}} {n}')
            stuck = db.scalar(
                select(func.count())
                .select_from(Document)
                .where(Document.status.in_(("queued", "processing")), Document.created_at < now - timedelta(minutes=30))
            )
            lines += ["# HELP medai_documents_stuck Documents waiting over 30 minutes.", "# TYPE medai_documents_stuck gauge",
                      f"medai_documents_stuck {stuck or 0}"]  # fmt: skip
            pending = db.scalar(
                select(func.count()).select_from(WebhookDelivery).where(WebhookDelivery.status == "pending")
            )
            lines += ["# TYPE medai_webhooks_pending gauge", f"medai_webhooks_pending {pending or 0}"]
            today = now.strftime("%Y-%m-%d")
            g = db.execute(
                select(func.sum(GatewayUsage.requests), func.sum(GatewayUsage.errors),
                       func.sum(GatewayUsage.prompt_tokens + GatewayUsage.completion_tokens))
                .where(GatewayUsage.day == today)
            ).one()  # fmt: skip
            lines += ["# TYPE medai_gateway_requests_today gauge", f"medai_gateway_requests_today {int(g[0] or 0)}",
                      "# TYPE medai_gateway_errors_today gauge", f"medai_gateway_errors_today {int(g[1] or 0)}",
                      "# TYPE medai_gateway_tokens_today gauge", f"medai_gateway_tokens_today {int(g[2] or 0)}"]  # fmt: skip
            beat = db.get(AppSetting, "jobs.heartbeat")
            if beat and beat.value.get("at"):
                at = datetime.fromisoformat(beat.value["at"])
                at = at if at.tzinfo else at.replace(tzinfo=UTC)
                lines += ["# HELP medai_jobs_heartbeat_age_seconds Seconds since the background-jobs process checked in.",
                          "# TYPE medai_jobs_heartbeat_age_seconds gauge",
                          f"medai_jobs_heartbeat_age_seconds {int((now - at).total_seconds())}"]  # fmt: skip
    finally:
        db.close()
    return "\n".join(lines + metrics.exposition()) + "\n"
