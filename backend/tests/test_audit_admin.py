"""Log management (M2.6): keyed chain and anchors, who viewed a patient, department filter, saved views,
retention and alerts."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from sqlalchemy import select, update

from app.models import AuditLog
from app.services import audit
from tests.conftest import create_patient, hdb, login, make_user


def test_new_entries_are_keyed_and_tampering_is_caught(admin):
    create_patient(admin, mrn="A-1")
    with hdb() as db:
        rows = list(db.scalars(select(AuditLog)))
        assert rows and all(r.alg == audit.KEYED for r in rows)
    v = admin.get("/api/audit/verify").json()
    assert v["ok"] is True
    with hdb() as db:
        first = db.scalars(select(AuditLog).order_by(AuditLog.id)).first()
        # Recomputing the plain SHA-256 is not enough to hide an edit: the key is needed.
        first.summary = "nothing happened"
        first.alg = None
        first.entry_hash = audit.entry_hash(first.prev_hash, first)
        db.commit()
    assert admin.get("/api/audit/verify").json()["ok"] is False


def test_anchor_detects_removed_entries(admin):
    create_patient(admin, mrn="A-2")
    line = admin.get("/api/audit/anchor").json()["line"]
    assert admin.get("/api/audit/verify", params={"anchor": line}).json()["ok"] is True
    entry = int(line.split(":")[0])
    with hdb() as db:
        db.delete(db.get(AuditLog, entry))
        later = db.scalars(select(AuditLog).where(AuditLog.id > entry).order_by(AuditLog.id)).all()
        for r in later:  # even a careful rewrite of what follows cannot bring the anchored entry back
            db.delete(r)
        db.commit()
    v = admin.get("/api/audit/verify", params={"anchor": line}).json()
    assert v["ok"] is False and "anchored entry is gone" in v["message"]


def test_who_viewed_a_patient(admin, client):
    pid = create_patient(admin, mrn="A-3")["id"]
    make_user("doc@test.local", "clinician")
    admin.post("/api/auth/logout")
    login(client, "doc@test.local", "Password@123")
    client.get(f"/api/patients/{pid}")
    client.get(f"/api/patients/{pid}")
    client.post("/api/auth/logout")
    login(client)
    people = {p["user_email"]: p for p in client.get(f"/api/audit/patients/{pid}/access").json()}
    assert people["doc@test.local"]["views"] == 2 and people["doc@test.local"]["role"] == "Clinician"
    assert people["admin@test.local"]["changes"] >= 1  # registered the patient
    assert any(r["action"] == "audit.patient_access" for r in client.get("/api/audit").json()["items"])


def test_department_filter_and_saved_views(admin):
    make_user("xray@test.local", "front_desk")
    dep = admin.post("/api/departments", json={"name": "Radiology", "kind": "radiology"}).json()
    with hdb() as db:
        from app.models import User

        uid = db.scalars(select(User.id).where(User.email == "xray@test.local")).one()
    admin.patch(f"/api/departments/{dep['id']}", json={"member_ids": [uid]})
    admin.post("/api/auth/logout")
    login(admin, "xray@test.local", "Password@123")
    admin.post("/api/auth/logout")
    login(admin)
    items = admin.get("/api/audit", params={"department_id": dep["id"]}).json()["items"]
    assert items and {i["user_email"] for i in items} == {"xray@test.local"}

    views = [{"name": "Radiology desk", "filters": {"department_id": dep["id"], "junk": "x"}}]
    saved = admin.put("/api/audit/views", json=views).json()
    assert saved == [{"name": "Radiology desk", "filters": {"department_id": dep["id"]}}]
    assert admin.get("/api/audit/views").json() == saved

    r = admin.get("/api/audit/export.csv", params={"department_id": dep["id"]})
    assert r.status_code == 200 and "xray@test.local" in r.text
    assert admin.get("/api/audit", params={"action": "audit.export"}).json()["total"] == 1


def test_retention(admin):
    s = admin.put("/api/audit/settings", json={"retention_days": 30})
    assert s.status_code == 422
    assert admin.put("/api/audit/settings", json={"retention_days": 400}).json()["retention_days"] == 400
    create_patient(admin, mrn="A-4")
    with hdb() as db:
        oldest = db.scalars(select(AuditLog).order_by(AuditLog.id)).first().id
        db.execute(update(AuditLog).where(AuditLog.id == oldest).values(at=datetime.now(UTC) - timedelta(days=500)))
        db.commit()
        assert audit.apply_retention(db) == 1
        assert db.get(AuditLog, oldest) is None
    v = admin.get("/api/audit/verify").json()
    assert v["ok"] is True  # the chain now starts at the oldest kept entry
    assert admin.get("/api/audit", params={"action": "audit.retention"}).json()["total"] == 1


def test_alerts(admin, client):
    make_user("doc@test.local", "clinician")
    admin.post("/api/auth/logout")
    for _ in range(4):
        client.post("/api/auth/login", json={"email": "doc@test.local", "password": "wrong-password-1"})
    login(client)
    assert admin.put("/api/audit/settings", json={"failed_signin_threshold": 3}).status_code == 200
    pid = create_patient(client, mrn="A-5")["id"]
    with hdb() as db:  # make the registration look like it happened at 2 am local time
        row = db.scalars(select(AuditLog).where(AuditLog.patient_id == pid)).first()
        late = datetime(2026, 12, 8, 20, 30, tzinfo=UTC)  # 02:00 in India
        db.execute(update(AuditLog).where(AuditLog.id == row.id).values(at=late))
        db.commit()
    client.get("/api/audit/export.csv")
    kinds = {a["kind"]: a for a in client.get("/api/audit/alerts", params={"days": 30}).json()}
    assert "doc@test.local" in kinds["failed_signins"]["title"]
    assert kinds["exports"]["who"] == "admin@test.local"
    assert kinds["after_hours"]["who"] == "admin@test.local"
