"""M10.2: every API route needs a signed-in person, except a short, reviewed list. A new route without a sign-in
check fails here until someone adds it to PUBLIC on purpose (and says why)."""

from __future__ import annotations

import re

from app.main import app

# path → why it may be called without a signed-in hospital user
PUBLIC = {
    "/api/health": "liveness probe, no data",
    "/api/auth/login": "signing in",
    "/api/auth/mfa/verify": "second step of signing in (short-lived signed token)",
    "/api/auth/logout": "ends the caller's own session",
    "/api/branding": "login page logo and name",
    "/api/verify/rx/{rx_id}": "QR check printed on a prescription: valid / not valid, no clinical content",
    "/api/verify/letter/{letter_id}": "QR check printed on a letter",
    "/api/verify/imaging/{report_id}": "QR check printed on an imaging report",
    "/api/verify/ecg/{version_id}": "QR check printed on an ECG report",
    "/api/display/{key}": "waiting-room screen, by its secret key: token numbers only",
    "/api/ecg/live/ingest": "bedside monitor gateway, by its device key (X-Device-Token)",
    "/api/hosting/tls-allowed": "web server's certificate check, by HOSTING_ASK_TOKEN; answers yes/no only",
    "/api/hosting/metrics": "provider monitoring, by PLATFORM_METRICS_TOKEN; counts only",
    "/api/phone/{token}": "phone upload page, by a signed 20-minute link: hospital name and patient initials",
    "/api/phone/{token}/pages": "phone upload, by the same signed link: adds photos to that one patient",
}
PARTNER = re.compile(r"^/(api/integration/v1|gateway/v1)/")  # partner API (scoped key); AI gateway (gateway key)
PLATFORM_LOGIN = {"/api/platform/auth/login", "/api/platform/auth/mfa/verify", "/api/platform/auth/logout"}


def _routes(routes):
    for r in routes:
        if type(r).__name__ == "_IncludedRouter":
            # FastAPI 0.170+ gives each included route's effective context (full path, merged dependencies)
            if hasattr(r, "effective_route_contexts"):
                yield from (c for c in r.effective_route_contexts() if c.path.startswith("/api"))
            else:
                yield from _routes(r.effective_candidates())
        elif hasattr(r, "dependant") and getattr(r, "path", "").startswith("/api"):
            yield r


def _calls(dependant, out: set[str]) -> set[str]:
    for d in dependant.dependencies:
        out.add(getattr(d.call, "__qualname__", str(d.call)))
        _calls(d, out)
    return out


def test_every_route_checks_who_is_calling():
    routes = list(_routes(app.routes))
    assert len(routes) > 300
    unguarded = []
    for r in routes:
        deps = _calls(r.dependant, set())
        if "current_user" in deps or "platform_user" in deps:
            continue
        if r.path in PUBLIC or r.path in PLATFORM_LOGIN or PARTNER.match(r.path):
            continue
        unguarded.append(f"{sorted(r.methods)} {r.path}")
    assert not unguarded, "Routes without a sign-in check: " + ", ".join(unguarded)


def test_key_protected_routes_refuse_callers_without_a_key(client):
    assert client.get("/api/integration/v1/visits").status_code == 401
    assert client.post("/api/integration/v1/hl7", content=b"MSH|").status_code == 401
    assert client.get("/api/integration/v1/visits", headers={"Authorization": "Bearer nope"}).status_code == 401
    assert client.post("/api/ecg/live/ingest", json={"fs": 250, "samples": [0.0]}).status_code == 401
    assert client.get("/api/display/not-a-key").status_code == 404
    for kind in ("rx", "letter", "imaging", "ecg"):
        r = client.get(f"/api/verify/{kind}/not-an-id")
        assert r.status_code in (404, 422), r.text  # unknown or malformed: nothing about anyone


def test_api_description_is_not_served_in_production(monkeypatch):
    from app.core.config import get_settings
    from app.main import create_app

    assert create_app(skip_migrations=True).openapi_url == "/api/openapi.json"
    monkeypatch.setattr(get_settings(), "app_env", "production")
    prod = create_app(skip_migrations=True)
    assert prod.openapi_url is None and prod.docs_url is None
