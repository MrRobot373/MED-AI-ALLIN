"""Two hospitals on one installation never see, change or count each other's data."""

from __future__ import annotations

import pytest
from sqlalchemy import func, select

from app import db as app_db
from app.core.security import hash_password
from app.models import AuditLog, Hospital, Patient, User
from app.rag import lexical
from app.rag.vector_store import collection_name
from app.services import runtime_config
from app.tenancy import TenancyError
from tests.conftest import create_patient, lab_pdf, login, main_hospital_id, upload

PW_A, PW_B = "Admin@12345", "Other@54321"


def _second_hospital(code="CITY", storage_key="hcity") -> str:
    db = app_db.system_session()
    try:
        h = Hospital(code=code, name="City Hospital", kind="hospital", storage_key=storage_key)
        db.add(h)
        db.commit()
        hid = h.id
    finally:
        db.close()
    db = app_db.hospital_session(hid)
    try:
        db.add(User(email="admin@city.local", full_name="City Admin", role="admin", password_hash=hash_password(PW_B)))
        db.commit()
    finally:
        db.close()
    return hid


def _as(client, email, password, hospital=None):
    client.cookies.clear()
    r = client.post("/api/auth/login", json={"email": email, "password": password, "hospital": hospital})
    assert r.status_code == 200, r.text
    return r.json()


@pytest.fixture
def two(client):
    """Main hospital (bootstrap admin) and City hospital (its own admin)."""
    login(client)
    return client, main_hospital_id(), _second_hospital()


def test_patients_are_invisible_across_hospitals_and_mrns_may_repeat(two):
    c, _, _ = two
    a = create_patient(c, mrn="P-1", first="Asha", last="Main")
    _as(c, "admin@city.local", PW_B)
    assert c.get("/api/patients").json() == []
    assert c.get(f"/api/patients/{a['id']}").status_code == 404
    assert c.get("/api/patients", params={"q": "Asha"}).json() == []
    b = create_patient(c, mrn="P-1", first="Bina", last="City")  # same MRN, other hospital
    assert [p["id"] for p in c.get("/api/patients").json()] == [b["id"]]
    assert c.patch(f"/api/patients/{a['id']}", json={"first_name": "X"}).status_code in (404, 405)
    _as(c, "admin@test.local", PW_A)
    assert [p["first_name"] for p in c.get("/api/patients").json()] == ["Asha"]


def test_documents_files_and_search_indexes_are_per_hospital(two):
    c, main_id, city_id = two
    a = create_patient(c, mrn="D-1", first="Asha", last="Main")
    up = upload(c, a["id"], lab_pdf("Asha Main", "D-1", [("Creatinine", "2.4", "mg/dL", "0.6-1.2")]))
    assert up.status_code == 201, up.text
    _as(c, "admin@city.local", PW_B)
    assert c.get(f"/api/documents/{up.json()['id']}").status_code == 404
    assert c.get(f"/api/documents/{up.json()['id']}/file").status_code == 404
    b = create_patient(c, mrn="D-1", first="Bina", last="City")
    up_b = upload(c, b["id"], lab_pdf("Bina City", "D-1", [("Creatinine", "0.9", "mg/dL", "0.6-1.2")]))
    assert up_b.status_code == 201, up_b.text
    db = app_db.hospital_session(city_id)
    try:
        from app.models import Document

        doc = db.get(Document, up_b.json()["id"])
        assert "/hcity/" in doc.storage_path.replace("\\", "/")  # the City hospital's own folder
        # Lexical search for City's patient never returns Main's chunks, even with the same words.
        hits = lexical.search(db, "creatinine", "patient", 10, patient_id=a["id"])
        assert hits == []
        assert runtime_config.load(db).vector_store.namespace == "hcity"
        assert collection_name(runtime_config.load(db).vector_store, "patient") == "gms_hcity_patient"
    finally:
        db.close()
    db = app_db.hospital_session(main_id)
    try:
        assert collection_name(runtime_config.load(db).vector_store, "patient") == "gms_patient"  # unchanged
    finally:
        db.close()


def test_settings_branding_and_counters_are_per_hospital(two):
    c, _, _ = two
    assert c.put("/api/settings/branding", json={"organization": "Main Clinic"}).status_code == 200
    mrn_main = c.get("/api/patients/next-mrn").json()
    _as(c, "admin@city.local", PW_B)
    assert c.get("/api/settings").json()["branding"]["organization"] != "Main Clinic"
    assert c.put("/api/settings/branding", json={"organization": "City Hospital"}).status_code == 200
    assert c.get("/api/branding", params={"hospital": "CITY"}).json()["organization"] == "City Hospital"
    assert c.get("/api/branding", params={"hospital": "MAIN"}).json()["organization"] == "Main Clinic"
    assert c.get("/api/branding").json()["multi_hospital"] is True
    mrn_city = c.get("/api/patients/next-mrn").json()
    # Each hospital numbers from the start, with a prefix taken from its own name.
    assert mrn_main["example"].endswith("-00001") and mrn_city["example"].endswith("-00001")
    assert mrn_main["prefix"] != mrn_city["prefix"]


def test_audit_log_and_chain_are_per_hospital(two):
    c, main_id, city_id = two
    create_patient(c, mrn="A-1")
    _as(c, "admin@city.local", PW_B)
    rows = c.get("/api/audit").json()
    items = rows["items"] if isinstance(rows, dict) else rows
    assert items and all((r.get("user_email") or "") != "admin@test.local" for r in items)
    assert c.get("/api/audit/verify").json()["ok"] is True
    db = app_db.system_session()
    try:
        per = dict(db.execute(select(AuditLog.hospital_id, func.count()).group_by(AuditLog.hospital_id)).all())
        assert per[main_id] > 0 and per[city_id] > 0
    finally:
        db.close()


def test_same_email_at_two_hospitals_signs_in_to_the_right_one(two):
    c, _, city_id = two
    db = app_db.hospital_session(city_id)
    try:  # the Main administrator also works at City, with a different password
        db.add(
            User(email="admin@test.local", full_name="Visiting", role="clinician", password_hash=hash_password(PW_B))
        )
        db.commit()
    finally:
        db.close()
    assert _as(c, "admin@test.local", PW_A)["role"] == "doctor_admin"
    assert _as(c, "admin@test.local", PW_B)["role"] == "clinician"
    # Same password at both: the hospital code is needed.
    db = app_db.hospital_session(city_id)
    try:
        db.scalars(select(User).where(User.email == "admin@test.local")).one().password_hash = hash_password(PW_A)
        db.commit()
    finally:
        db.close()
    c.cookies.clear()
    r = c.post("/api/auth/login", json={"email": "admin@test.local", "password": PW_A})
    assert r.status_code == 409 and r.json()["code"] == "hospital_required"
    assert _as(c, "admin@test.local", PW_A, hospital="city")["role"] == "clinician"
    assert _as(c, "admin@test.local", PW_A, hospital="MAIN")["role"] == "doctor_admin"
    c.cookies.clear()
    assert c.post("/api/auth/login", json={"email": "admin@test.local", "password": "wrong-pass-1"}).status_code == 401


def test_a_suspended_hospital_cannot_sign_in_or_use_open_sessions(two):
    c, _, city_id = two
    _as(c, "admin@city.local", PW_B)
    assert c.get("/api/auth/me").status_code == 200
    db = app_db.system_session()
    try:
        db.get(Hospital, city_id).status = "suspended"
        db.commit()
    finally:
        db.close()
    r = c.get("/api/patients")
    assert r.status_code == 403 and r.json()["code"] == "hospital_suspended"
    c.cookies.clear()
    r = c.post("/api/auth/login", json={"email": "admin@city.local", "password": PW_B})
    assert r.status_code == 403 and r.json()["code"] == "hospital_suspended"
    _as(c, "admin@test.local", PW_A)  # the other hospital carries on
    assert c.get("/api/patients").status_code == 200


def test_partner_keys_only_reach_their_own_hospital(two):
    c, _, _ = two
    pid = create_patient(c, mrn="IN-1", first="Rohit", last="Verma")["id"]
    enc = c.post(f"/api/patients/{pid}/consultations", json={}).json()
    rx = c.post(f"/api/consultations/{enc['id']}/prescription").json()
    c.put(f"/api/prescriptions/{rx['id']}", json={"diagnosis": "Gastritis", "items": [{"drug": "Pan 40"}]})
    assert c.post(f"/api/prescriptions/{rx['id']}/finalize", json={}).status_code == 200
    _as(c, "admin@city.local", PW_B)
    token = c.post("/api/integrations/tokens", json={"name": "City pharmacy", "scopes": ["prescriptions:read"]})
    assert token.status_code == 201, token.text
    c.cookies.clear()
    h = {"Authorization": f"Bearer {token.json()['token']}"}
    assert c.get(f"/api/integration/v1/prescriptions/{rx['id']}", headers=h).status_code == 404
    assert c.get("/api/integration/v1/prescriptions", headers=h).json()["items"] == []


def test_installation_controls_are_the_providers_when_hospitals_share_it(two):
    c, _, _ = two
    for method, path in (
        ("get", "/api/system/licence"),
        ("post", "/api/system/backup/run"),
        ("get", "/api/system/backup"),
    ):
        r = getattr(c, method)(path)
        assert r.status_code == 403 and r.json()["code"] == "platform_managed", path


def test_users_and_roles_are_per_hospital(two):
    c, _, _ = two
    assert (
        c.post(
            "/api/roles", json={"name": "Nurse", "base_role": "clinician", "permissions": ["clinical.read"]}
        ).status_code
        == 201
    )
    _as(c, "admin@city.local", PW_B)
    emails = [u["email"] for u in c.get("/api/users").json()]
    assert emails == ["admin@city.local"]
    assert all(r["name"] != "Nurse" for r in c.get("/api/roles").json() if not r.get("builtin"))
    # The same role name is free here.
    assert (
        c.post(
            "/api/roles", json={"name": "Nurse", "base_role": "clinician", "permissions": ["clinical.read"]}
        ).status_code
        == 201
    )


def test_sessions_without_a_hospital_refuse_hospital_data():
    db = app_db.SessionLocal()
    try:
        with pytest.raises(TenancyError):
            db.scalars(select(Patient)).all()
        db.add(Patient(mrn="Z", first_name="Z", last_name="Z"))
        with pytest.raises(TenancyError):
            db.commit()
        db.rollback()
    finally:
        db.close()


def test_a_session_cannot_write_or_move_rows_of_another_hospital(two):
    _, main_id, city_id = two
    db = app_db.hospital_session(main_id)
    try:
        p = Patient(mrn="M-1", first_name="M", last_name="M")
        db.add(p)
        db.commit()
        p.hospital_id = city_id
        with pytest.raises(TenancyError):
            db.commit()
        db.rollback()
        db.add(Patient(mrn="M-2", first_name="M", last_name="M", hospital_id=city_id))
        with pytest.raises(TenancyError):
            db.commit()
        db.rollback()
    finally:
        db.close()


def test_signed_in_people_get_their_own_hospitals_branding(two):
    c, _, _ = two
    c.put("/api/settings/branding", json={"organization": "Main Clinic"})
    _as(c, "admin@city.local", PW_B)
    c.put("/api/settings/branding", json={"organization": "City Hospital"})
    assert c.get("/api/branding").json()["organization"] == "City Hospital"
    c.cookies.clear()
    assert c.get("/api/branding").json()["hospital_code"] is None  # nobody signed in: product defaults


SECRET = ("Quixote", "SECRET-77", "admin@test.local")


def _seed_main(c) -> dict[str, str]:
    """Hospital Main's records of every kind, by name."""
    p = create_patient(c, mrn="SECRET-77", first="Zebulon", last="Quixote")
    pid = p["id"]
    ids = {"patient": pid}
    c.post(f"/api/patients/{pid}/conditions", json={"name": "Hypertension"})
    c.post(f"/api/patients/{pid}/allergies", json={"substance": "Penicillin"})
    enc = c.post(f"/api/patients/{pid}/consultations", json={}).json()
    ids["encounter"] = enc["id"]
    rx = c.post(f"/api/consultations/{enc['id']}/prescription").json()
    ids["prescription"] = rx["id"]
    c.put(f"/api/prescriptions/{rx['id']}", json={"diagnosis": "HTN", "items": [{"drug": "Amlodipine 5"}]})
    c.post(f"/api/prescriptions/{rx['id']}/finalize", json={})
    ids["letter"] = c.post(f"/api/patients/{pid}/letters", json={"kind": "fitness", "encounter_id": enc["id"]}).json()[
        "id"
    ]
    ids["order"] = c.post(f"/api/patients/{pid}/orders", json={"test_name": "CBC"}).json()["id"]
    ids["appointment"] = c.post("/api/appointments", json={"patient_id": pid, "reason": "Review"}).json()["id"]
    up = upload(c, pid, lab_pdf("Zebulon Quixote", "SECRET-77", [("Creatinine", "1.0", "mg/dL", "0.6-1.2")]))
    ids["document"] = up.json()["id"]
    ids["conversation"] = c.post("/api/conversations", json={"patient_id": pid}).json()["id"]
    ids["user"] = c.get("/api/auth/me").json()["id"]
    ids["branch"] = c.get("/api/branches").json()[0]["id"]
    ids["role"] = c.post(
        "/api/roles", json={"name": "Main nurse", "base_role": "clinician", "permissions": ["clinical.read"]}
    ).json()["id"]
    ids["token"] = c.post(
        "/api/integrations/tokens", json={"name": "Main key", "scopes": ["prescriptions:read"]}
    ).json()["id"]
    ids["webhook"] = (
        c.post(
            "/api/integrations/webhooks",
            json={"name": "Main hook", "url": "https://example.com/hook", "events": ["prescription.finalized"]},
        ).json()
        or {}
    ).get("id", "none")
    return ids


def _routes():
    from fastapi.routing import APIRoute

    from app.main import create_app

    def walk(routes):
        for r in routes:
            if hasattr(r, "original_router"):  # an included router (FastAPI ≥ 0.16x keeps them nested)
                yield from walk(r.original_router.routes)
            elif isinstance(r, APIRoute):
                yield r

    found = [
        r
        for r in walk(create_app(skip_migrations=True).routes)
        if r.path.startswith("/api/") and "{" in r.path and "/integration/v1/" not in r.path
    ]
    assert len(found) > 50, "the route list looks incomplete"
    return found


def _fill(path: str, value: str, pid: str) -> str:
    import re

    return re.sub(r"\{(\w+)\}", lambda m: pid if m.group(1) == "patient_id" else value, path)


def test_no_route_reads_or_changes_another_hospitals_records(two):
    """Every API route with an id in its path, called by City's administrator with each of Main's ids."""
    c, main_id, _ = two
    ids = _seed_main(c)
    for v in ids.values():
        assert v and v != "none", ids
    before = {k: v for k, v in _snapshot(main_id).items()}
    _as(c, "admin@city.local", PW_B)
    leaks, changes = [], []
    for route in _routes():
        for method in route.methods - {"HEAD", "OPTIONS"}:
            for name, value in ids.items():
                url = _fill(route.path, value, ids["patient"])
                r = c.request(method, url, json={} if method != "GET" else None)
                if method == "GET":
                    if r.status_code == 200 and any(s in r.text for s in SECRET):
                        leaks.append(f"{method} {route.path} [{name}]")
                elif 200 <= r.status_code < 300:
                    changes.append(f"{method} {route.path} [{name}] -> {r.status_code}")
    assert not leaks, "Main's data was readable from City:\n" + "\n".join(sorted(set(leaks)))
    after = _snapshot(main_id)
    diff = {
        t: (sorted(set(before[t]) - set(after[t])), sorted(set(after[t]) - set(before[t])))
        for t in before
        if before[t] != after[t]
    }
    assert not diff, f"Main's data changed during City's calls: {diff}\n" + "\n".join(changes)


def _snapshot(hospital_id: str) -> dict:
    """Every row of every hospital-owned table of one hospital, except what normal use itself rewrites."""
    from app.db import Base
    from app.tenancy import HospitalScoped

    skip_tables = {"audit_logs", "user_sessions", "ai_runs", "hospital_settings"}
    skip_cols = {"updated_at", "last_seen_at", "expires_at", "last_used_at", "last_used_ip", "last_login_at"}
    out = {}
    db = app_db.hospital_session(hospital_id)
    try:
        for mapper in Base.registry.mappers:
            cls = mapper.class_
            if not issubclass(cls, HospitalScoped) or cls.__tablename__ in skip_tables:
                continue
            keys = [a.key for a in mapper.column_attrs if a.key not in skip_cols]
            rows = db.execute(select(*[getattr(cls, k) for k in keys])).all()
            out[cls.__tablename__] = sorted(repr(dict(zip(keys, r, strict=True))) for r in rows)
    finally:
        db.close()
    return out


# Raw SQL and Core table objects are not filtered by app.tenancy; each use must add the hospital condition itself
# (or be about tables that hold no hospital data). New uses must be reviewed and added here.
RAW_SQL_ALLOWED = {
    "app/db.py",  # creates the FTS table
    "app/main.py",  # start-up lock (pg_advisory_lock): no table, no patient data
    "app/services/leader.py",  # background-jobs lock (pg_try_advisory_lock): no table, no patient data
    "app/services/rate_limit.py",  # rate_limit_hits: attempt counts by key, no hospital or patient data
    "app/rag/lexical.py",  # FTS search: joins chunks and filters c.hospital_id
    "app/services/dedupe.py",  # chart merge: WHERE ... AND hospital_id = :h
    "app/api/system.py",  # SELECT 1 health check
}


def test_raw_sql_is_only_used_where_reviewed():
    import re
    from pathlib import Path

    root = Path(__file__).resolve().parents[1]
    found = set()
    for f in (root / "app").rglob("*.py"):
        src = f.read_text(encoding="utf-8")
        if re.search(r"\btext\(\s*f?[\"']|__table__|metadata\.sorted_tables|exec_driver_sql", src):
            found.add(f.relative_to(root).as_posix())
    assert found <= RAW_SQL_ALLOWED, f"Review for hospital isolation, then allow: {sorted(found - RAW_SQL_ALLOWED)}"
