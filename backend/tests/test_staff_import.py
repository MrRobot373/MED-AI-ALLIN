"""Bulk staff import (M2.5): check first, then create with one-time passwords, roles, departments and doctors."""

from __future__ import annotations

from tests.conftest import login

CSV = (
    "Name,Email,Role,Specialty,Departments,Works for\n"
    "Dr Anil Mehta,mehta@test.local,Doctor,Cardiology,,\n"
    "Riya Desk,riya@test.local,Front desk,,,mehta@test.local\n"
    "Xray Desk,xray@test.local,Front desk,,Radiology,\n"
    "Bad Role,bad@test.local,Wizard,,,\n"
    "No Mail,,Clinician,,,\n"
    "Admin Again,admin@test.local,Administrator,,,\n"
    "Lost,lost@test.local,Front desk,,,nobody@test.local\n"
)


def _post(client, dry_run: bool, data: str = CSV):
    return client.post(
        "/api/users/import",
        files={"file": ("staff.csv", data.encode(), "text/csv")},
        data={"dry_run": "true" if dry_run else "false"},
    )


def test_check_then_import(admin):
    assert admin.post("/api/departments", json={"name": "Radiology", "kind": "radiology"}).status_code == 201
    check = _post(admin, True)
    assert check.status_code == 200, check.text
    rows = {r["row"]: r for r in check.json()["rows"]}
    assert check.json()["will_create"] == 3
    assert rows[5]["status"] == "error" and "Unknown role" in rows[5]["error"]
    assert rows[6]["status"] == "error"
    assert rows[7]["status"] == "exists"
    assert rows[8]["status"] == "error" and "nobody@test.local" in rows[8]["error"]
    assert rows[3]["scope"] == "assigned" and rows[2]["scope"] == "hospital"
    assert not any(u["email"] == "mehta@test.local" for u in admin.get("/api/users").json())  # nothing saved

    done = _post(admin, False)
    assert done.json()["created"] == 3
    made = {r["email"]: r for r in done.json()["rows"] if r["status"] == "created"}
    assert all(r["temporary_password"] for r in made.values())
    users = {u["email"]: u for u in admin.get("/api/users").json()}
    assert users["mehta@test.local"]["specialty"] == "Cardiology" and users["mehta@test.local"]["role"] == "clinician"
    assert [d["full_name"] for d in users["riya@test.local"]["doctors"]] == ["Dr Anil Mehta"]
    assert [d["name"] for d in users["xray@test.local"]["departments"]] == ["Radiology"]
    assert users["xray@test.local"]["scope"] == "assigned"
    assert users["riya@test.local"]["must_change_password"] is True

    admin.post("/api/auth/logout")
    me = login(admin, "riya@test.local", made["riya@test.local"]["temporary_password"])
    assert me["must_change_password"] is True


def test_custom_roles_by_name_and_admin_only(admin, client):
    r = admin.post(
        "/api/roles",
        json={"name": "Ward nurse", "base_role": "viewer", "permissions": ["clinical.read", "vitals.write"]},
    )
    assert r.status_code == 201
    res = _post(admin, False, "Name,Email,Role\nNina Nurse,nina@test.local,ward nurse\n").json()
    assert res["created"] == 1 and res["rows"][0]["role"] == "Ward nurse"
    assert (
        next(u for u in admin.get("/api/users").json() if u["email"] == "nina@test.local")["role_name"] == "Ward nurse"
    )
    assert _post(admin, True, "Who,Where\nx,y\n").status_code == 422
