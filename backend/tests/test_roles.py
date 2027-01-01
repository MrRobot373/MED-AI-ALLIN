"""Custom roles: permissions decide access; built-in roles behave exactly as before."""

from app.core import permissions
from tests.conftest import create_patient, hdb, login, make_user, pure_admin


def _role(admin, name="ICU nurse", base="viewer", perms=None, **extra):
    perms = ["clinical.read", "patients.register"] if perms is None else perms
    r = admin.post("/api/roles", json={"name": name, "base_role": base, "permissions": perms, **extra})
    assert r.status_code == 201, r.text
    return r.json()


def _user(admin, email, role_id, password="Password@123"):
    r = admin.post(
        "/api/users",
        json={"email": email, "full_name": "Test Person", "role_id": role_id, "password": "Zq7!vLm#92xT-kr"},
    )
    assert r.status_code == 201, r.text
    from app.core.security import hash_password
    from app.models import User

    with hdb() as db:  # the person has already chosen their own password
        u = db.get(User, r.json()["id"])
        u.password_hash, u.must_change_password = hash_password(password), False
        db.commit()
    return r.json()


def test_catalogue_and_templates(admin):
    cat = admin.get("/api/permissions").json()
    assert {p["key"] for p in cat} == permissions.KEYS
    assert any(p["planned"] for p in cat)
    tpl = admin.get("/api/roles/templates").json()
    assert {t["key"] for t in tpl} >= {"nurse", "radiologist", "receptionist", "manager"}
    for t in tpl:  # every shipped template must itself be a valid role
        permissions.validate(t["permissions"], t["base_role"])


def test_list_has_builtin_then_custom(admin):
    _role(admin)
    roles = admin.get("/api/roles").json()
    assert [r["key"] for r in roles if r["builtin"]] == ["admin", "doctor_admin", "clinician", "viewer", "front_desk"]
    assert roles[-1]["name"] == "ICU nurse" and roles[-1]["user_count"] == 0


def test_builtin_roles_keep_their_old_behaviour(client):
    make_user("fd@test.local", "front_desk")
    login(client, "fd@test.local", "Password@123")
    assert client.get("/api/patients").status_code == 200  # StaffUser
    assert client.post("/api/conversations", json={}).status_code == 403
    assert client.get("/api/users").status_code == 403


def test_custom_role_is_enforced(admin, client):
    nurse = _role(admin, perms=["clinical.read", "patients.register"])
    _user(admin, "nurse@test.local", nurse["id"])
    admin.post("/api/auth/logout")
    me = login(client, "nurse@test.local", "Password@123")
    assert me["role_name"] == "ICU nurse" and me["role"] == "viewer"
    assert set(me["permissions"]) == {"clinical.read", "patients.register"}
    assert client.get("/api/patients").status_code == 200
    # patients.register allows registration; no clinical.write -> cannot write clinical content; no admin.manage -> no user admin
    assert client.post("/api/patients", json={"mrn": "N1", "first_name": "A", "last_name": "B"}).status_code == 201
    pid = client.get("/api/patients").json()[0]["id"]
    assert client.post(f"/api/patients/{pid}/conditions", json={"name": "Asthma"}).status_code == 403
    assert client.get("/api/users").status_code == 403
    assert client.get("/api/roles").status_code == 403


def test_role_without_clinical_read_sees_paperwork_only(admin, client):
    p = create_patient(admin, notes="private note")
    desk = _role(admin, name="Registrar", base="front_desk", perms=["patients.register"])
    _user(admin, "reg@test.local", desk["id"])
    admin.post("/api/auth/logout")
    login(client, "reg@test.local", "Password@123")
    got = client.get(f"/api/patients/{p['id']}").json()
    assert got["notes"] is None


def test_editing_a_role_changes_access_immediately(admin, client):
    role = _role(admin, perms=["patients.register"], base="front_desk")
    _user(admin, "x@test.local", role["id"])
    admin.post("/api/auth/logout")
    login(client, "x@test.local", "Password@123")
    assert client.get("/api/auth/me").json()["permissions"] == ["patients.register"]
    admin.post("/api/auth/logout")
    login(client)
    r = client.patch(
        f"/api/roles/{role['id']}", json={"permissions": ["patients.register", "clinical.read"], "base_role": "viewer"}
    )
    assert r.status_code == 200 and r.json()["user_count"] == 1
    client.post("/api/auth/logout")
    me = login(client, "x@test.local", "Password@123")
    assert "clinical.read" in me["permissions"] and me["role"] == "viewer"  # seat class followed


def test_validation(admin):
    assert (
        admin.post("/api/roles", json={"name": "Bad", "base_role": "viewer", "permissions": ["nope.nope"]}).status_code
        == 400
    )
    # administer-the-system requires base role admin, and only that
    assert (
        admin.post(
            "/api/roles", json={"name": "Bad2", "base_role": "viewer", "permissions": ["admin.manage"]}
        ).status_code
        == 400
    )
    assert (
        admin.post(
            "/api/roles", json={"name": "Bad3", "base_role": "admin", "permissions": ["clinical.read"]}
        ).status_code
        == 400
    )
    _role(admin, name="Dup")
    assert admin.post("/api/roles", json={"name": "dup", "base_role": "viewer", "permissions": []}).status_code == 409
    assert (
        admin.post("/api/roles", json={"name": "Clinician", "base_role": "viewer", "permissions": []}).status_code
        == 409
    )


def test_delete_blocked_while_in_use(admin):
    role = _role(admin)
    u = _user(admin, "z@test.local", role["id"])
    assert admin.delete(f"/api/roles/{role['id']}").status_code == 400
    assert admin.patch(f"/api/roles/{role['id']}", json={"is_active": False}).status_code == 400
    r = admin.patch(f"/api/users/{u['id']}", json={"role": "clinician"})
    assert r.status_code == 200 and r.json()["role_id"] is None and r.json()["role"] == "clinician"
    assert admin.delete(f"/api/roles/{role['id']}").status_code == 204


def test_manager_role_can_administer_but_admin_cannot_lock_self_out(admin):
    mgr = _role(
        admin, name="Hospital manager", base="admin", perms=sorted(permissions.ENFORCED - {"clinical.treating"})
    )
    me = admin.get("/api/auth/me").json()
    r = admin.patch(f"/api/users/{me['id']}", json={"role": "viewer"})
    assert r.status_code == 400
    r = admin.patch(f"/api/users/{me['id']}", json={"role_id": mgr["id"]})  # still an administrator
    assert r.status_code == 200


def test_unknown_custom_role_rejected(admin):
    r = admin.post(
        "/api/users", json={"email": "q@test.local", "full_name": "Q", "role_id": "nope", "password": "Password@123"}
    )
    assert r.status_code == 400


def test_doctor_admin_role_uses_a_clinician_seat(admin):
    pure_admin()
    from app.services import licensing

    role = _role(
        admin, name="Doctor + admin", base="admin", perms=sorted(permissions.ENFORCED)
    )  # includes clinical.treating
    _user(admin, "docadmin@test.local", role["id"])
    with hdb() as db:
        use = licensing.usage(db)
    assert use["clinicians"] == 1 and use["admins"] == 1  # the bootstrap admin uses no seat
    assert licensing.seat_class("admin") is None
    assert licensing.seat_class("clinician") == "clinicians"
    assert licensing.seat_class("viewer", ["clinical.read"]) == "staff"


def test_finer_clinical_permissions(admin, client):
    """M2.3: clinical.write is split; a role can record vitals without prescribing, or review without writing."""
    pid = create_patient(admin, mrn="F-1")["id"]
    nurse = _role(admin, name="Ward nurse", perms=["clinical.read", "vitals.write"])
    reviewer = _role(admin, name="Results reviewer", perms=["clinical.read", "results.review"])
    _user(admin, "ward@test.local", nurse["id"])
    _user(admin, "rev@test.local", reviewer["id"])
    obs = admin.post(f"/api/patients/{pid}/observations", json={"name": "Glucose", "value_num": 250, "unit": "mg/dL"})
    assert obs.status_code == 201, obs.text
    admin.post("/api/auth/logout")

    me = login(client, "ward@test.local", "Password@123")
    assert "vitals.write" in me["permissions"] and "prescriptions.write" not in me["permissions"]
    pulse = {"name": "Pulse", "value_num": 88, "unit": "/min"}
    assert client.post(f"/api/patients/{pid}/observations", json=pulse).status_code == 201
    assert client.post(f"/api/patients/{pid}/conditions", json={"name": "Asthma"}).status_code == 403
    assert client.post(f"/api/patients/{pid}/consultations", json={}).status_code == 403
    assert client.post(f"/api/patients/{pid}/orders", json={"test_name": "CBC"}).status_code == 403
    assert client.post(f"/api/patients/{pid}/observations/{obs.json()['id']}/acknowledge").status_code == 403

    client.post("/api/auth/logout")
    login(client, "rev@test.local", "Password@123")
    assert client.post(f"/api/patients/{pid}/observations/{obs.json()['id']}/acknowledge").status_code == 200
    assert client.post(f"/api/patients/{pid}/observations", json=pulse).status_code == 403


def test_clinical_write_still_means_all_writing(clinician):
    me = clinician.get("/api/auth/me").json()
    assert {"notes.write", "vitals.write", "prescriptions.write", "orders.create", "results.review"} <= set(
        me["permissions"]
    )
