"""Modules: package → hospital switches → person (AI helpers). Off at any layer means 403 from the API and
gone from /auth/me. Package limits only warn."""

from __future__ import annotations

from sqlalchemy import select

from app import db as app_db
from app.models import Hospital, Package, User
from app.services import entitlements, platform
from tests.conftest import create_patient, hdb, login, main_hospital_id, make_user


def _set_package(code: str | None, limits: dict | None = None) -> None:
    db = app_db.system_session()
    try:
        platform.ensure_default_packages(db)
        h = db.get(Hospital, main_hospital_id())
        if code is None:
            h.package_id = None
        else:
            pkg = db.scalars(select(Package).where(Package.code == code)).one()
            if limits is not None:
                pkg.limits = limits
            h.package_id = pkg.id
        db.commit()
    finally:
        db.close()


def _user_id(email: str) -> str:
    db = hdb()
    try:
        return db.scalars(select(User.id).where(User.email == email)).one()
    finally:
        db.close()


def _off(body: dict) -> None:
    db = hdb()
    try:
        entitlements.save_switches(db, body.get("off", []), body.get("people", {}), None)
    finally:
        db.close()


def test_without_a_package_everything_is_on(admin):
    me = admin.get("/api/auth/me").json()
    assert "medicine_ai" in me["modules"] and "letters" in me["modules"] and "core" in me["modules"]
    assert {p["key"] for p in me["personal_modules"]} == set(entitlements.PERSONAL)


def test_package_decides_what_the_api_allows(admin):
    pid = create_patient(admin, mrn="M-1")["id"]
    _set_package("clinic_basic")
    me = admin.get("/api/auth/me").json()
    assert "letters" in me["modules"] and "consult" in me["modules"]
    assert "ai_assistant" not in me["modules"] and "medicine_ai" not in me["modules"]

    r = admin.get("/api/conversations")
    assert r.status_code == 403 and r.json()["code"] == "module_disabled"
    assert "not part of your hospital's MED-AI package" in r.json()["detail"]
    assert admin.get("/api/knowledge").status_code == 403
    assert admin.get(f"/api/patients/{pid}/orders").status_code == 403
    assert admin.get("/api/integrations/tokens").status_code == 403
    assert admin.get("/api/tools").json() == []  # every AI tool belongs to a module the package lacks
    assert admin.post("/api/tools/summary/run", json={"patient_id": pid}).status_code == 403
    # What the package has keeps working.
    assert admin.get(f"/api/patients/{pid}/letters").status_code == 200
    enc = admin.post(f"/api/patients/{pid}/consultations", json={}).json()
    rx = admin.post(f"/api/consultations/{enc['id']}/prescription")
    assert rx.status_code == 201
    assert admin.post(f"/api/prescriptions/{rx.json()['id']}/review").status_code == 403  # medicine AI
    # Core is never affected.
    assert admin.get(f"/api/patients/{pid}").status_code == 200


def test_hospital_switches_narrow_the_package(admin):
    pid = create_patient(admin, mrn="M-2")["id"]
    plan = admin.get("/api/plan").json()
    assert plan["source"] == "licence" and all(m["allowed"] for m in plan["modules"])

    r = admin.put("/api/plan/modules", json={"off": ["letters", "medicine_ai"]})
    assert r.status_code == 200, r.text
    r = admin.get(f"/api/patients/{pid}/letters")
    assert r.status_code == 403 and "switched off for your hospital" in r.json()["detail"]
    plan = admin.get("/api/plan").json()
    by = {m["key"]: m for m in plan["modules"]}
    assert by["letters"]["allowed"] and not by["letters"]["on"]
    assert "letters" not in admin.get("/api/auth/me").json()["modules"]

    assert admin.put("/api/plan/modules", json={"off": ["core"]}).status_code == 422
    assert admin.put("/api/plan/modules", json={"people": {"x": ["letters"]}}).status_code == 200  # unknown id dropped
    assert admin.put("/api/plan/modules", json={"off": ["nonsense"]}).status_code == 422

    admin.put("/api/plan/modules", json={"off": []})
    assert admin.get(f"/api/patients/{pid}/letters").status_code == 200
    logged = admin.get("/api/audit", params={"action": "settings.modules"}).json()
    assert logged


def test_a_switch_cannot_reach_beyond_the_package(admin):
    _set_package("clinic_basic")
    admin.put("/api/plan/modules", json={"off": []})
    assert "ai_assistant" not in admin.get("/api/auth/me").json()["modules"]


def test_per_person_switches(client):
    make_user("doc1@test.local", "clinician")
    make_user("doc2@test.local", "clinician")
    _off({"people": {_user_id("doc1@test.local"): ["medicine_ai"]}})

    login(client, "doc1@test.local", "Password@123")
    me = client.get("/api/auth/me").json()
    assert "medicine_ai" not in me["modules"]
    med = next(p for p in me["personal_modules"] if p["key"] == "medicine_ai")
    assert med["locked"] and med["reason"] == "administrator"
    r = client.get("/api/tools").json()
    assert all(t["module"] != "medicine_ai" for t in r)

    client.cookies.clear()
    login(client, "doc2@test.local", "Password@123")
    assert "medicine_ai" in client.get("/api/auth/me").json()["modules"]

    # A doctor can hide an AI helper for themselves, and bring it back.
    r = client.put("/api/auth/me/modules", json={"key": "medicine_ai", "on": False})
    assert r.status_code == 200 and "medicine_ai" not in r.json()["modules"]
    pid = create_patient(client, mrn="M-3")["id"]
    r = client.post("/api/tools/med_reconciliation/run", json={"patient_id": pid})
    assert r.status_code == 403 and "switched off for you" in r.json()["detail"]
    r = client.put("/api/auth/me/modules", json={"key": "medicine_ai", "on": True})
    assert "medicine_ai" in r.json()["modules"]
    # Only the AI helpers are personal.
    assert client.put("/api/auth/me/modules", json={"key": "letters", "on": False}).status_code == 422


def test_admin_sees_who_switched_what(admin):
    make_user("doc3@test.local", "clinician")
    make_user("desk@test.local", "front_desk")
    uid = _user_id("doc3@test.local")
    admin.put("/api/plan/modules", json={"people": {uid: ["ai_consult"]}})
    people = {p["id"]: p for p in admin.get("/api/plan").json()["people"]}
    assert people[uid]["off"] == ["ai_consult"]
    assert _user_id("desk@test.local") not in people  # the front desk has no AI to switch
    # Not for the administrator's eyes only: other people cannot read or change the plan.
    admin.cookies.clear()
    login(admin, "doc3@test.local", "Password@123")
    assert admin.get("/api/plan").status_code == 403
    assert admin.put("/api/plan/modules", json={"off": []}).status_code == 403


def test_partner_api_needs_the_integrations_module(admin):
    token = admin.post("/api/integrations/tokens", json={"name": "Partner", "scopes": ["patients:read"]}).json()[
        "token"
    ]
    h = {"Authorization": f"Bearer {token}"}
    assert admin.get("/api/integration/v1/patients/NOPE", headers=h).status_code == 404
    _off({"off": ["integrations"]})
    r = admin.get("/api/integration/v1/patients/NOPE", headers=h)
    assert r.status_code == 403 and r.json()["code"] == "module_disabled"


def test_limits_warn_but_never_block(admin):
    _set_package("clinic_basic", limits={"clinicians": 1, "staff": 5, "branches": 1, "patients": 1})
    create_patient(admin, mrn="L-1")
    create_patient(admin, mrn="L-2")  # over the patient limit: still allowed
    r = admin.post(
        "/api/users",
        json={"email": "d1@test.local", "full_name": "Doc One", "role": "clinician", "password": "Quiet-Harbour-4417"},
    )
    assert r.status_code in (200, 201), r.text
    r = admin.post(
        "/api/users",
        json={"email": "d2@test.local", "full_name": "Doc Two", "role": "clinician", "password": "Quiet-Harbour-4417"},
    )
    assert r.status_code in (200, 201), r.text  # over the doctor limit: still allowed
    warnings = {w["key"]: w for w in admin.get("/api/plan/warnings").json()}
    assert warnings["patients"]["over"] and warnings["clinicians"]["over"]


def test_report_reading_off_keeps_the_document_but_no_results(admin):
    from tests.conftest import lab_pdf, upload

    _off({"off": ["report_reading"]})
    pid = create_patient(admin, mrn="R-1", first="Rita", last="Rao")["id"]
    r = upload(admin, pid, lab_pdf("Rita Rao", "R-1", [("Hemoglobin", "10.1", "g/dL", "12-16")]))
    assert r.status_code == 201, r.text
    doc = admin.get(f"/api/documents/{r.json()['id']}").json()
    assert doc["status"] == "ready"
    assert doc["extraction"]["report_reading"] is False
    assert admin.get(f"/api/patients/{pid}/observations").json() == []
