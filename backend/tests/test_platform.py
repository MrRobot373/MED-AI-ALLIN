"""The MED-AI provider's console: its own sign-in, hospitals, packages, support sessions, export and delete."""

from __future__ import annotations

import io
import json
import zipfile

import pytest
from sqlalchemy import func, select

from app import db as app_db
from app.core import totp
from app.core.security import hash_password
from app.models import AuditLog, Hospital, Patient, PlatformUser, User
from tests.conftest import create_patient, lab_pdf, login, upload

PPW = "Console-Pass-2026!x"


@pytest.fixture
def console(client):
    db = app_db.system_session()
    try:
        db.add(PlatformUser(email="owner@med-ai.test", full_name="Owner", password_hash=hash_password(PPW)))
        db.commit()
    finally:
        db.close()
    r = client.post("/api/platform/auth/login", json={"email": "owner@med-ai.test", "password": PPW})
    assert r.status_code == 200, r.text
    return client


def _package(c, code):
    return next(p for p in c.get("/api/platform/packages").json() if p["code"] == code)


def _new_hospital(c, code="CITY", package="clinic_ai", **kw):
    r = c.post(
        "/api/platform/hospitals",
        json={
            "code": code,
            "name": f"{code.title()} Hospital",
            "kind": "hospital",
            "package_id": _package(c, package)["id"],
            "admin_email": f"admin@{code.lower()}.test",
            "admin_name": "First Admin",
            **kw,
        },
    )
    assert r.status_code == 201, r.text
    return r.json()


def _hospital_login(c, email, password, new_password="Brand-New-Pass-77"):
    c.cookies.pop("medai_session", None)
    r = c.post("/api/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    if r.json().get("must_change_password"):
        r2 = c.post("/api/auth/me/password", json={"current_password": password, "new_password": new_password})
        assert r2.status_code == 204, r2.text
    return r.json()


def test_console_and_hospital_sign_ins_are_separate(console):
    assert console.get("/api/platform/auth/me").json()["email"] == "owner@med-ai.test"
    assert console.get("/api/patients").status_code == 401  # a console account is not a hospital account
    login(console)  # hospital administrator in the same browser
    console.cookies.pop("medai_platform")
    assert console.get("/api/platform/hospitals").status_code == 401  # …and the reverse
    r = console.post("/api/platform/auth/login", json={"email": "admin@test.local", "password": "Admin@12345"})
    assert r.status_code == 401


def test_default_packages_and_editing(console):
    codes = [p["code"] for p in console.get("/api/platform/packages").json()]
    assert codes == ["clinic_basic", "clinic_ai", "imaging_centre", "lab", "hospital", "hospital_cardiac"]
    basic = _package(console, "clinic_basic")
    assert "core" in basic["modules"] and "medicine_ai" not in basic["modules"]
    r = console.patch(
        f"/api/platform/packages/{basic['id']}",
        json={"modules": ["consult", "medicine_ai"], "limits": {"clinicians": 3}},
    )
    assert r.status_code == 200 and r.json()["modules"] == ["core", "consult", "medicine_ai"]
    assert console.patch(f"/api/platform/packages/{basic['id']}", json={"modules": ["teleport"]}).status_code == 422
    assert console.patch(f"/api/platform/packages/{basic['id']}", json={"limits": {"beds": 3}}).status_code == 422
    made = console.post(
        "/api/platform/packages",
        json={"code": "derma", "name": "Dermatology", "modules": ["imaging"], "limits": {"clinicians": 2}},
    )
    assert made.status_code == 201 and made.json()["modules"] == ["core", "imaging"]
    assert console.get("/api/platform/modules").json()["always_on"] == ["core"]


def test_creating_a_hospital_gives_a_working_first_administrator(console):
    h = _new_hospital(console)
    assert h["status"] == "active" and h["package"]["name"] == "Clinic AI"
    tmp = h["admin"]["temporary_password"]
    assert (
        console.post("/api/platform/hospitals", json={**_hospital_body("CITY"), "package_id": None}).status_code == 409
    )
    assert console.post("/api/platform/hospitals", json={**_hospital_body("bad code!")}).status_code == 422
    me = _hospital_login(console, "admin@city.test", tmp)
    assert me["must_change_password"] is True and me["hospital"]["code"] == "CITY"
    assert (
        "medicine_ai" not in console.get("/api/auth/me").json()["modules"]
    )  # medicine suggestions start off until the hospital turns them on
    assert console.get("/api/branding").json()["organization"] == "City Hospital"
    assert console.get("/api/patients").json() == []  # nothing from the first hospital
    db = app_db.system_session()
    try:
        assert db.get(Hospital, h["id"]).storage_key.startswith("h")
    finally:
        db.close()
    assert any(r["action"] == "hospital.created" for r in console.get("/api/platform/audit").json())


def _hospital_body(code):
    return {"code": code, "name": "X", "kind": "clinic", "admin_email": "a@x.test", "admin_name": "A"}


def test_dashboard_counts_and_flags_hospitals_near_their_limits(console):
    pkg = _package(console, "clinic_basic")
    console.patch(f"/api/platform/packages/{pkg['id']}", json={"limits": {"clinicians": 1, "patients": 1}})
    h = _new_hospital(console, "SMALL", "clinic_basic")
    _hospital_login(console, "admin@small.test", h["admin"]["temporary_password"])
    create_patient(console, mrn="S-1")
    create_patient(console, mrn="S-2")
    d = console.get("/api/platform/dashboard").json()
    assert d["totals"]["hospitals"] == 2 and d["totals"]["patients"] >= 2
    flagged = next(a for a in d["attention"] if a["code"] == "SMALL")
    over = {x["key"]: x for x in flagged["limits"]}
    assert over["patients"]["over"] is True and over["patients"]["used"] == 2


def test_suspend_and_reactivate(console):
    h = _new_hospital(console)
    _hospital_login(console, "admin@city.test", h["admin"]["temporary_password"])
    assert console.post(f"/api/platform/hospitals/{h['id']}/suspend", json={"reason": "Unpaid"}).status_code == 200
    r = console.get("/api/patients")
    assert r.status_code == 403 and r.json()["code"] == "hospital_suspended"
    assert console.post(f"/api/platform/hospitals/{h['id']}/reactivate").status_code == 200
    assert console.get("/api/patients").status_code == 200


def test_reset_admin_access(console):
    h = _new_hospital(console)
    r = console.post(f"/api/platform/hospitals/{h['id']}/reset-admin", json={})
    assert r.status_code == 200 and r.json()["email"] == "admin@city.test" and not r.json()["created"]
    console.cookies.pop("medai_session", None)
    old = console.post(
        "/api/auth/login", json={"email": "admin@city.test", "password": h["admin"]["temporary_password"]}
    )
    assert old.status_code == 401
    _hospital_login(console, "admin@city.test", r.json()["temporary_password"])
    made = console.post(
        f"/api/platform/hospitals/{h['id']}/reset-admin", json={"email": "second@city.test", "full_name": "Second"}
    )
    assert made.json()["created"] is True


def test_support_session_is_visible_time_limited_and_hidden_from_staff_lists(console):
    h = _new_hospital(console)
    assert (
        console.post(f"/api/platform/hospitals/{h['id']}/support", json={"reason": "short", "minutes": 30}).status_code
        == 422
    )
    r = console.post(
        f"/api/platform/hospitals/{h['id']}/support", json={"reason": "Ticket 42: printing problem", "minutes": 30}
    )
    assert r.status_code == 200, r.text
    me = console.get("/api/auth/me").json()
    assert me["is_support"] is True and me["support_until"] and me["hospital"]["code"] == "CITY"
    assert [u["email"] for u in console.get("/api/users").json()] == ["admin@city.test"]
    db = app_db.hospital_session(h["id"])
    try:
        entry = db.scalars(select(AuditLog).where(AuditLog.action == "support.start")).one()
        assert "Ticket 42" in entry.summary and "Owner" in entry.summary
        support = db.scalars(select(User).where(User.is_support.is_(True))).one()
        assert support.role == "admin"
        from app.models import UserSession

        sess = db.scalars(select(UserSession).where(UserSession.user_id == support.id)).one()
        sess.not_after = sess.not_after.replace(year=2020)
        db.commit()
    finally:
        db.close()
    assert console.get("/api/auth/me").status_code == 401  # the agreed time is over
    # The support account cannot sign in with a password.
    r = console.post("/api/auth/login", json={"email": support.email, "password": "anything-at-all"})
    assert r.status_code == 401


def test_export_then_delete_a_hospital(console):
    h = _new_hospital(console)
    _hospital_login(console, "admin@city.test", h["admin"]["temporary_password"])
    pid = create_patient(console, mrn="C-1", first="Cara", last="City")["id"]
    assert upload(console, pid, lab_pdf("Cara City", "C-1", [("Hb", "11", "g/dL", "12-16")])).status_code == 201
    body = {"confirm_code": "CITY"}
    assert console.request("DELETE", f"/api/platform/hospitals/{h['id']}", json=body).status_code == 409  # active
    console.post(f"/api/platform/hospitals/{h['id']}/suspend", json={"reason": "Leaving"})
    assert console.request("DELETE", f"/api/platform/hospitals/{h['id']}", json=body).status_code == 409  # no export
    z = console.post(f"/api/platform/hospitals/{h['id']}/export")
    assert z.status_code == 200
    with zipfile.ZipFile(io.BytesIO(z.content)) as zf:
        names = zf.namelist()
        assert "tables/patients.jsonl" in names and any(n.startswith("files/") for n in names)
        assert "Cara" in zf.read("tables/patients.jsonl").decode()
        assert "password_hash" not in zf.read("tables/users.jsonl").decode()
        assert json.loads(zf.read("manifest.json"))["tables"]["patients"] == 1
    wrong = console.request("DELETE", f"/api/platform/hospitals/{h['id']}", json={"confirm_code": "MAIN"})
    assert wrong.status_code == 422
    gone = console.request("DELETE", f"/api/platform/hospitals/{h['id']}", json=body)
    assert gone.status_code == 200, gone.text
    db = app_db.system_session()
    try:
        assert db.get(Hospital, h["id"]) is None
        assert db.scalar(select(func.count()).select_from(Patient).where(Patient.hospital_id == h["id"])) == 0
        assert db.scalar(select(func.count()).select_from(User).where(User.hospital_id == h["id"])) == 0
    finally:
        db.close()
    assert console.get("/api/platform/audit/verify").json()["ok"] is True
    main = next(x for x in console.get("/api/platform/hospitals").json() if x["code"] == "MAIN")
    console.post(f"/api/platform/hospitals/{main['id']}/suspend", json={"reason": "test"})
    console.post(f"/api/platform/hospitals/{main['id']}/export")
    last = console.request("DELETE", f"/api/platform/hospitals/{main['id']}", json={"confirm_code": "MAIN"})
    assert last.status_code == 409  # never the last hospital


def test_two_step_verification_is_required_in_production(console, monkeypatch):
    from app.api import platform as api

    monkeypatch.setattr(api, "_mfa_required", lambda: True)
    r = console.get("/api/platform/hospitals")
    assert r.status_code == 403 and r.json()["code"] == "mfa_enrolment_required"
    secret = console.post("/api/platform/auth/mfa/setup").json()["secret"]
    code = totp.code_at(secret, totp.current_step())
    assert console.post("/api/platform/auth/mfa/enable", json={"code": code}).status_code == 200
    assert console.get("/api/platform/hospitals").status_code == 200
    console.cookies.clear()
    step1 = console.post("/api/platform/auth/login", json={"email": "owner@med-ai.test", "password": PPW}).json()
    assert step1["mfa_required"] is True
    assert (
        console.post(
            "/api/platform/auth/mfa/verify", json={"mfa_token": step1["mfa_token"], "code": "000000"}
        ).status_code
        == 401
    )
    # A hospital's second-step endpoint does not accept a console token.
    assert (
        console.post("/api/auth/mfa/verify", json={"mfa_token": step1["mfa_token"], "code": "123456"}).status_code
        == 401
    )


def test_console_accounts(console):
    made = console.post("/api/platform/users", json={"email": "ops@med-ai.test", "full_name": "Ops"})
    assert made.status_code == 201 and made.json()["temporary_password"]
    me = console.get("/api/platform/auth/me").json()
    assert console.patch(f"/api/platform/users/{me['id']}", json={"is_active": False}).status_code == 409
    assert (
        console.patch(f"/api/platform/users/{made.json()['id']}", json={"is_active": False}).json()["is_active"]
        is False
    )


def test_subscription_dates_are_shown_and_change_nothing(console):
    h = _new_hospital(console)
    r = console.patch(
        f"/api/platform/hospitals/{h['id']}",
        json={"subscription_start": "2025-01-01", "subscription_end": "2025-12-31"},
    )
    assert r.status_code == 200 and r.json()["subscription_end"] == "2025-12-31"
    bad = console.patch(f"/api/platform/hospitals/{h['id']}", json={"subscription_end": "2024-01-01"})
    assert bad.status_code == 422
    tmp = h["admin"]["temporary_password"]
    _hospital_login(console, "admin@city.test", tmp)
    console.post("/api/auth/me/password", json={"current_password": tmp, "new_password": "Silver-Comet-Lake-82"})
    plan = console.get("/api/plan").json()
    assert plan["subscription"] == {"start": "2025-01-01", "end": "2025-12-31"}  # long past: still works
    assert console.get("/api/patients").status_code == 200
