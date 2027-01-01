"""Administrator's home (M2.7) and first-run setup (M2.8)."""

from __future__ import annotations

from tests.conftest import login, make_user, pure_admin


def test_overview_counts_and_alerts(admin, client):
    make_user("doc@test.local", "clinician")
    make_user("desk@test.local", "front_desk")
    admin.post("/api/departments", json={"name": "OPD", "kind": "opd"})
    o = admin.get("/api/admin/overview").json()
    assert o["users"]["active"] == 3
    assert {r["role"]: r["count"] for r in o["users"]["by_role"]}["Clinician"] == 1
    assert o["departments"]["active"] == 1 and o["branches"]["active"] >= 1
    assert "Medicine suggestions" in o["modules"]["on"] or o["modules"]["on"]
    assert any(r["action"] == "department.create" for r in o["recent"])
    admin.post("/api/auth/logout")
    login(client, "doc@test.local", "Password@123")
    assert client.get("/api/admin/overview").status_code == 403


def test_setup_checklist_and_finishing(admin):
    pure_admin()  # with no doctor yet, "add your doctors" is still to do
    s = admin.get("/api/admin/setup").json()
    keys = {x["key"]: x for x in s["steps"]}
    assert keys["doctors"]["done"] is False and s["complete"] is False and s["finished"] is False
    make_user("doc@test.local", "clinician")
    assert {x["key"]: x for x in admin.get("/api/admin/setup").json()["steps"]}["doctors"]["done"] is True
    done = admin.post("/api/admin/setup/done").json()
    assert done["finished"] is True
    assert admin.get("/api/admin/overview").json()["setup"]["finished"] is True
