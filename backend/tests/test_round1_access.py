"""Round 1 manual testing (docs/ROUND1_FIXES.md), group A: who may do what."""

from __future__ import annotations

from app.core import permissions
from app.models import Hospital
from tests.conftest import create_patient, hdb, login, make_user, pure_admin

PW = "Password@123"


def _consultation_rx(c, pid):
    enc = c.post(f"/api/patients/{pid}/consultations", json={})
    return enc


def test_a_pure_administrator_runs_the_hospital_but_never_treats(admin, client):
    """BUG-016 (S1): the administrator could sign scans and ECGs and write prescriptions."""
    pid = create_patient(admin, mrn="R1-A1")["id"]  # the doctor-administrator registers a patient
    pure_admin()
    me = login(client)
    assert me["role"] == "admin"
    for p in ("clinical.write", "prescriptions.write", "orders.create", "imaging.verify", "ecg.sign", "ai.use"):
        assert p not in me["permissions"], p
    assert "admin.manage" in me["permissions"] and "clinical.read" in me["permissions"]
    assert client.post(f"/api/patients/{pid}/consultations", json={}).status_code == 403
    assert client.post(f"/api/patients/{pid}/orders", json={"test_name": "CBC"}).status_code == 403
    assert client.get("/api/conversations").status_code == 403
    # still runs the hospital and reads the record
    assert client.get("/api/users").status_code == 200
    assert client.get("/api/settings").status_code == 200
    assert client.get(f"/api/patients/{pid}/overview").status_code == 200


def test_a_doctor_who_runs_the_clinic_has_one_role_for_both(admin, client):
    assert (
        "doctor_admin" in permissions.BUILTIN and permissions.BUILTIN_LABEL["doctor_admin"] == "Doctor + administrator"
    )
    me = login(client)  # the suite's first account is a doctor-administrator
    assert me["role"] == "doctor_admin"
    assert {"admin.manage", "clinical.write", "clinical.treating", "ai.use"} <= set(me["permissions"])
    pid = create_patient(admin, mrn="R1-A2")["id"]
    assert admin.post(f"/api/patients/{pid}/consultations", json={}).status_code in (200, 201)
    made = admin.post(
        "/api/users",
        json={
            "email": "owner2@test.local",
            "full_name": "Dr Owner",
            "role": "doctor_admin",
            "password": "Zq7!vLm#92xT-kr",
        },
    )
    assert made.status_code == 201, made.text


def test_radiologist_template_reads_and_signs_scans_but_does_not_prescribe_or_order():
    """BUG-017."""
    rad = next(t for t in permissions.TEMPLATES if t["key"] == "radiologist")
    perms = permissions.expand(frozenset(rad["permissions"]))
    assert {"imaging.verify", "imaging.report", "clinical.read"} <= perms
    assert not perms & {"prescriptions.write", "orders.create", "clinical.write", "notes.write"}
    manager = next(t for t in permissions.TEMPLATES if t["key"] == "manager")
    assert not set(manager["permissions"]) & {"imaging.verify", "ecg.sign", "prescriptions.write", "clinical.write"}


def test_a_reader_sees_scans_and_ecgs(admin, client):
    """BUG-019: the read-only auditor got 403 on imaging and ECG."""
    make_user("audit@test.local", "viewer")
    login(client, "audit@test.local", PW)
    assert client.get("/api/imaging/studies").status_code == 200
    assert client.get("/api/ecg/recordings").status_code == 200


def test_conversations_need_the_ai_permission(admin, client):
    """BUG-021: a role without ai.use could list conversations."""
    make_user("noai@test.local", "clinician", permissions=["clinical.read", "notes.write", "patients.register"])
    login(client, "noai@test.local", PW)
    assert client.get("/api/conversations").status_code == 403
    assert client.get("/api/tools").status_code == 403


def test_the_console_decides_whether_the_hospital_admin_changes_ai_settings(admin, client):
    """Owner decision: both the hospital administrator and the MED-AI console may change AI settings, and the
    console can reserve them to itself for a hospital."""
    assert admin.get("/api/settings").json()["ai_settings_locked"] is False
    assert admin.put("/api/settings/llm", json={"temperature": 0.2}).status_code == 200
    db = hdb()
    h = db.query(Hospital).first()
    h.ai_settings_by_admin = False
    db.commit()
    db.close()
    view = admin.get("/api/settings").json()
    assert view["ai_settings_locked"] is True and "llm" in view  # still visible
    for section in ("llm", "vision", "clinical", "embeddings", "reranker", "retrieval", "vector_store"):
        r = admin.put(f"/api/settings/{section}", json={})
        assert r.status_code == 403 and r.json()["code"] == "ai_settings_locked", section
    assert admin.post("/api/settings/test/llm", json={}).status_code == 403
    assert admin.post("/api/settings/reindex").status_code == 403
    # everything else stays the hospital's
    assert admin.put("/api/settings/branding", json={"tagline": "Care first"}).status_code == 200


def test_a_bad_mail_setting_says_which_field_in_words(admin):
    """BUG-004: the message was the validation library's documentation link."""
    r = admin.post("/api/settings/mail/test", json={"to": "not-an-address", "overrides": {}})
    assert r.status_code == 422
    assert "errors.pydantic.dev" not in r.text and "http" not in r.json()["detail"]
