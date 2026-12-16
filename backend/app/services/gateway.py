"""The AI gateway (D2): one OpenAI-compatible endpoint the provider runs in front of its models.

Site installs (pattern 2) and hosted hospitals point their model connection at ``https://<provider>/gateway/v1``
with a gateway key from the console. The gateway:

- checks the key, its requests-per-minute and its monthly token allowance;
- removes e-mail addresses, phone numbers and Aadhaar-style numbers from every message (a second layer: the MED-AI
  server that sends the request has already replaced the patient's own identifiers, app/ai/deid.py);
- forwards to the upstream model server (``GATEWAY_UPSTREAM_URL``, with ``GATEWAY_UPSTREAM_KEY``, which never leaves
  the gateway);
- counts requests and tokens per key per day for billing (console → AI gateway).

Prompts and answers are not stored.
"""

from __future__ import annotations

import json
import secrets
from datetime import UTC, datetime

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.ai import deid
from app.core.config import get_settings
from app.core.security import hash_token
from app.db import utcnow
from app.models import GatewayKey, GatewayUsage
from app.services.rate_limit import login_limiter

KEY_PREFIX = "mgw_"


class GatewayRefused(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status, self.message = status, message


def issue(
    db: Session, name: str, *, hospital_id: str | None, monthly_token_limit: int | None, rpm: int, by: str | None
):
    plain = KEY_PREFIX + secrets.token_urlsafe(32)
    row = GatewayKey(name=name.strip()[:200], key_hash=hash_token(plain), key_hint=plain[-6:], hospital_id=hospital_id,
                     monthly_token_limit=monthly_token_limit, requests_per_minute=rpm, created_by=by)  # fmt: skip
    db.add(row)
    db.commit()
    return row, plain


def month_tokens(db: Session, key_id: str) -> int:
    month = datetime.now(UTC).strftime("%Y-%m")
    total = db.scalar(
        select(func.coalesce(func.sum(GatewayUsage.prompt_tokens + GatewayUsage.completion_tokens), 0)).where(
            GatewayUsage.key_id == key_id, GatewayUsage.day.startswith(month)
        )
    )
    return int(total or 0)


def authenticate(db: Session, authorization: str | None) -> GatewayKey:
    token = (authorization or "").removeprefix("Bearer ").strip()
    if not token:
        raise GatewayRefused(401, "A gateway key is required (Authorization: Bearer mgw_…).")
    row = db.scalars(select(GatewayKey).where(GatewayKey.key_hash == hash_token(token))).first()
    if row is None or not row.is_active:
        raise GatewayRefused(401, "This gateway key is not valid or was switched off.")
    if not login_limiter.hit(f"gateway|{row.id}", max(1, row.requests_per_minute), 60):
        raise GatewayRefused(429, "Too many requests for this key; try again in a minute.")
    if row.monthly_token_limit is not None and month_tokens(db, row.id) >= row.monthly_token_limit:
        raise GatewayRefused(429, "This key has used its monthly allowance. Contact your MED-AI provider.")
    row.last_used_at = utcnow()
    db.commit()
    return row


def record(
    db: Session, key: GatewayKey, kind: str, *, prompt: int = 0, completion: int = 0, error: bool = False
) -> None:
    day = datetime.now(UTC).strftime("%Y-%m-%d")
    row = db.scalars(
        select(GatewayUsage).where(GatewayUsage.key_id == key.id, GatewayUsage.day == day, GatewayUsage.kind == kind)
    ).first()
    if row is None:
        row = GatewayUsage(
            key_id=key.id, day=day, kind=kind, requests=0, errors=0, prompt_tokens=0, completion_tokens=0
        )
        db.add(row)
    row.requests += 1
    row.errors += int(error)
    row.prompt_tokens += int(prompt or 0)
    row.completion_tokens += int(completion or 0)
    db.commit()


def scrub_messages(body: dict) -> dict:
    """The second de-identification layer over an OpenAI-style chat body (text parts only)."""
    out = dict(body)
    msgs = []
    for m in body.get("messages") or []:
        m = dict(m)
        c = m.get("content")
        if isinstance(c, str):
            m["content"] = deid.scrub_generic(c)
        elif isinstance(c, list):
            m["content"] = [
                {**p, "text": deid.scrub_generic(p.get("text", ""))}
                if isinstance(p, dict) and p.get("type") == "text"
                else p
                for p in c
            ]
        msgs.append(m)
    out["messages"] = msgs
    return out


def scrub_input(body: dict) -> dict:
    out = dict(body)
    v = body.get("input")
    if isinstance(v, str):
        out["input"] = deid.scrub_generic(v)
    elif isinstance(v, list):
        out["input"] = [deid.scrub_generic(x) if isinstance(x, str) else x for x in v]
    return out


def upstream(kind: str) -> tuple[str, dict[str, str]]:
    s = get_settings()
    base = (
        s.gateway_embeddings_url if kind == "embeddings" and s.gateway_embeddings_url else s.gateway_upstream_url
    ) or ""
    if not base:
        raise GatewayRefused(503, "The AI gateway has no model server configured (GATEWAY_UPSTREAM_URL).")
    key = s.gateway_embeddings_key if kind == "embeddings" and s.gateway_embeddings_key else s.gateway_upstream_key
    headers = {"Content-Type": "application/json"}
    if key:
        headers["Authorization"] = f"Bearer {key}"
    return base.rstrip("/"), headers


def usage_of(payload: dict) -> tuple[int, int]:
    u = payload.get("usage") or {}
    return int(u.get("prompt_tokens") or 0), int(u.get("completion_tokens") or 0)


def estimate_tokens(text: str) -> int:
    """About four characters a token: used when the model server reports no usage, so limits and billing still count."""
    return max(1, len(text) // 4) if text else 0


def request_text(body: dict) -> str:
    parts = []
    for m in body.get("messages") or []:
        c = m.get("content")
        parts.append(c if isinstance(c, str) else " ".join(p.get("text", "") for p in c or [] if isinstance(p, dict)))
    v = body.get("input")
    parts += [v] if isinstance(v, str) else [x for x in v or [] if isinstance(x, str)]
    return "\n".join(parts)


def answer_text(payload: dict) -> str:
    return "".join(
        ((ch.get("message") or ch.get("delta") or {}).get("content") or "") for ch in payload.get("choices") or []
    )


def usage_from_sse(line: str) -> tuple[int, int] | None:
    if not line.startswith("data:"):
        return None
    data = line[5:].strip()
    if not data or data == "[DONE]":
        return None
    try:
        obj = json.loads(data)
    except ValueError:
        return None
    return usage_of(obj) if obj.get("usage") else None


def summary(db: Session, days: int = 31) -> list[dict]:
    """Requests and tokens per key per day, for the last `days` days."""
    from datetime import timedelta

    since = (datetime.now(UTC).date() - timedelta(days=days)).isoformat()
    rows = db.execute(
        select(GatewayUsage.key_id, GatewayUsage.day, func.sum(GatewayUsage.requests), func.sum(GatewayUsage.errors),
               func.sum(GatewayUsage.prompt_tokens), func.sum(GatewayUsage.completion_tokens))
        .where(GatewayUsage.day >= since)
        .group_by(GatewayUsage.key_id, GatewayUsage.day)
        .order_by(GatewayUsage.day)
    ).all()  # fmt: skip
    return [
        {"key_id": k, "day": d, "requests": int(r or 0), "errors": int(e or 0), "prompt_tokens": int(p or 0),
         "completion_tokens": int(c or 0)}
        for k, d, r, e, p, c in rows
    ]  # fmt: skip
