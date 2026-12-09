"""Departments (M2.1) and where a role applies (M2.2): a doctor's own receptionist and a department's desk see only
their patients, can still find anyone by exact MRN or phone to book them, and booking links that patient."""

from __future__ import annotations

from sqlalchemy import select

from app.models import User
from tests.conftest import create_patient, hdb, login, make_user

PW = "Password@123"


def _uid(email: str) -> str:
    db = hdb()
    try:
        return db.scalars(select(User.id).where(User.email == email)).one()
    finally:
        db.close()


def _ids(client, q: str | None = None) -> dict[str, dict]:
    r = client.get("/api/patients", params={"q": q} if q else None)
    assert r.status_code == 200, r.text
    return {p["mrn"]: p for p in r.json()}


def _world(client) -> dict:
    """Two doctors with a receptionist each, a radiology desk, and three patients."""
    for email, role in (
        ("doca@test.local", "clinician"),
        ("docb@test.local", "clinician"),
        ("reca@test.local", "front_desk"),
        ("recb@test.local", "front_desk"),
        ("radio@test.local", "front_desk"),
    ):
        make_user(email, role)
    login(client)
    w = {k: _uid(f"{k}@test.local") for k in ("doca", "docb", "reca", "recb", "radio")}
    r = client.post("/api/departments", json={"name": "Radiology", "kind": "radiology"})
    assert r.status_code == 201, r.text
    w["rad"] = r.json()["id"]

    for who, body in (
        ("reca", {"scope": "assigned", "doctor_ids": [w["doca"]]}),
        ("recb", {"scope": "assigned", "doctor_ids": [w["docb"]]}),
        ("radio", {"scope": "assigned", "department_ids": [w["rad"]]}),
    ):
        r = client.patch(f"/api/users/{w[who]}", json=body)
        assert r.status_code == 200, r.text
        assert r.json()["scope"] == "assigned"

    w["p1"] = create_patient(client, mrn="S-1", first="Asha", last="Rao")["id"]
    w["p2"] = create_patient(client, mrn="S-2", first="Bina", last="Rao")["id"]
    w["p3"] = create_patient(client, mrn="S-3", first="Chitra", last="Rao", phone="+91 98200 11223")["id"]
    for pid, doc in ((w["p1"], w["doca"]), (w["p2"], w["docb"])):
        r = client.post("/api/appointments", json={"patient_id": pid, "clinician_id": doc})
        assert r.status_code == 201, r.text
    return w


def test_user_record_shows_scope_and_links(admin):
    w = _world(admin)
    users = {u["email"]: u for u in admin.get("/api/users").json()}
    assert [d["id"] for d in users["reca@test.local"]["doctors"]] == [w["doca"]]
    assert [d["id"] for d in users["radio@test.local"]["departments"]] == [w["rad"]]
    assert users["doca@test.local"]["scope"] == "hospital"


def test_receptionist_sees_only_their_doctors_patients(client):
    w = _world(client)
    login(client, "reca@test.local", PW)
    assert set(_ids(client)) == {"S-1"}
    assert client.get(f"/api/patients/{w['p2']}").status_code == 404
    assert client.get(f"/api/patients/{w['p1']}").status_code == 200
    appts = client.get("/api/appointments").json()
    assert {a["patient"]["mrn"] for a in appts} == {"S-1"}
    assert appts[0]["clinician"]["id"] == w["doca"]
    today = client.get("/api/today").json()
    assert {a["patient"]["mrn"] for a in today["appointments"]} == {"S-1"}

    login(client, "recb@test.local", PW)
    assert set(_ids(client)) == {"S-2"}


def test_name_search_stays_in_scope_but_exact_lookup_finds_anyone(client):
    w = _world(client)
    login(client, "reca@test.local", PW)
    assert set(_ids(client, "Rao")) == {"S-1"}

    found = _ids(client, "s-3")
    assert found["S-3"]["outside_scope"] is True
    assert found["S-3"]["notes"] is None

    by_phone = _ids(client, "9820011223")
    assert by_phone["S-3"]["outside_scope"] is True

    # Booking links the patient to the receptionist's doctor: from then on they are in scope.
    r = client.post("/api/appointments", json={"patient_id": w["p3"]})
    assert r.status_code == 201, r.text
    assert r.json()["clinician_id"] == w["doca"]
    assert set(_ids(client)) == {"S-1", "S-3"}
    assert client.get(f"/api/patients/{w['p3']}").status_code == 200

    login(client, "recb@test.local", PW)
    assert set(_ids(client)) == {"S-2"}


def test_cannot_book_for_someone_elses_doctor(client):
    w = _world(client)
    login(client, "reca@test.local", PW)
    r = client.post("/api/appointments", json={"patient_id": w["p1"], "clinician_id": w["docb"]})
    assert r.status_code == 403
    r = client.post("/api/appointments", json={"patient_id": w["p1"], "department_id": w["rad"]})
    assert r.status_code == 403


def test_registration_checks_the_whole_hospital(client):
    _world(client)
    login(client, "reca@test.local", PW)
    r = client.post("/api/patients", json={"mrn": "S-2", "first_name": "Other", "last_name": "Person", "sex": "male"})
    assert r.status_code == 409
    r = client.post("/api/patients/duplicates/check", json={"first_name": "Bina", "last_name": "Rao"})
    assert r.status_code == 200
    assert any(m["mrn"] == "S-2" for m in r.json())
    # A patient they register is theirs.
    new = create_patient(client, mrn="S-9", first="Devi", last="Iyer")
    assert client.get(f"/api/patients/{new['id']}").status_code == 200


def test_orders_route_to_the_department_and_its_desk_sees_them(client):
    w = _world(client)
    login(client, "doca@test.local", PW)
    r = client.post(f"/api/patients/{w['p1']}/orders", json={"test_name": "Chest X-ray", "category": "radiology"})
    assert r.status_code == 201, r.text
    assert r.json()["department"]["id"] == w["rad"]
    r = client.post(f"/api/patients/{w['p1']}/orders", json={"test_name": "HbA1c", "category": "lab"})
    assert r.json()["department"] is None  # no lab department yet

    login(client, "radio@test.local", PW)
    assert set(_ids(client)) == {"S-1"}
    assert client.get(f"/api/patients/{w['p2']}").status_code == 404


def test_administrators_always_see_everything(admin):
    w = _world(admin)
    admin.patch(f"/api/users/{_uid('admin@test.local')}", json={"scope": "assigned", "doctor_ids": [w["doca"]]})
    assert {"S-1", "S-2", "S-3"} <= set(_ids(admin))


def test_department_switches_modules_off_for_its_people(client):
    w = _world(client)
    r = client.patch(f"/api/departments/{w['rad']}", json={"modules_off": ["letters"]})
    assert r.status_code == 200, r.text
    login(client, "radio@test.local", PW)
    assert "letters" not in client.get("/api/auth/me").json()["modules"]
    login(client, "reca@test.local", PW)
    assert "letters" in client.get("/api/auth/me").json()["modules"]


def test_department_admin(client):
    w = _world(client)
    r = client.post("/api/departments", json={"name": "Radiology", "kind": "radiology"})
    assert r.status_code == 409
    assert client.post("/api/departments", json={"name": "X", "kind": "nope"}).status_code == 422
    full = client.get(f"/api/departments/{w['rad']}").json()
    assert [p["id"] for p in full["people"]] == [w["radio"]]
    names = [d["name"] for d in client.get("/api/departments").json()]
    assert "Radiology" in names
    login(client, "doca@test.local", PW)
    client.post(f"/api/patients/{w['p1']}/orders", json={"test_name": "Chest X-ray", "category": "radiology"})
    assert client.post("/api/departments", json={"name": "Lab", "kind": "lab"}).status_code == 403
    login(client)
    assert client.delete(f"/api/departments/{w['rad']}").status_code == 409
    lab = client.post("/api/departments", json={"name": "Lab", "kind": "lab"}).json()
    assert client.delete(f"/api/departments/{lab['id']}").status_code == 204


def test_a_doctor_cannot_be_their_own_assistant(admin):
    w = _world(admin)
    r = admin.patch(f"/api/users/{w['doca']}", json={"doctor_ids": [w["doca"]]})
    assert r.status_code == 422
    r = admin.patch(f"/api/users/{w['reca']}", json={"doctor_ids": [w["recb"]]})
    assert r.status_code == 422


def test_booking_options_follow_the_scope(client):
    w = _world(client)
    everyone = client.get("/api/departments/bookable").json()
    assert {w["doca"], w["docb"]} <= {d["id"] for d in everyone["doctors"]} and not everyone["scoped"]
    login(client, "reca@test.local", PW)
    mine = client.get("/api/departments/bookable").json()
    assert [d["id"] for d in mine["doctors"]] == [w["doca"]] and mine["departments"] == []
    assert mine["default"] == {"clinician_id": w["doca"]}
    login(client, "radio@test.local", PW)
    desk = client.get("/api/departments/bookable").json()
    assert desk["doctors"] == [] and desk["default"] == {"department_id": w["rad"]}


def test_big_hospital_demo_works_as_the_spec_says(client):
    """M2 done-when: OPD, cardiology and radiology, a receptionist per doctor and a radiology desk (spec §5)."""
    from app.seed import BIG_HOSPITAL_PASSWORD, seed_big_hospital

    db = hdb()
    try:
        ids = seed_big_hospital(db)
        assert seed_big_hospital(db) == ids  # running it again changes nothing
        for u in db.scalars(select(User).where(User.email.like("%@hospital.example"))):
            u.must_change_password = False
        db.commit()
    finally:
        db.close()
    login(client)
    users = {u["email"].split("@")[0]: u for u in client.get("/api/users").json()}
    assert users["pooja.desk"]["scope"] == "assigned"
    assert [d["id"] for d in users["pooja.desk"]["doctors"]] == [ids["kavita.shah"]]
    assert [d["id"] for d in users["sunita.radiology"]["departments"]] == [ids["dept:Radiology"]]

    opd = create_patient(client, mrn="B-1", first="Ravi", last="Joshi")["id"]
    heart = create_patient(client, mrn="B-2", first="Neha", last="Joshi")["id"]
    for pid, doc in ((opd, "kavita.shah"), (heart, "arjun.nair")):
        assert client.post("/api/appointments", json={"patient_id": pid, "clinician_id": ids[doc]}).status_code == 201

    def as_(who):
        login(client, f"{who}@hospital.example", BIG_HOSPITAL_PASSWORD)

    as_("arjun.nair")  # the cardiologist sends the patient for an X-ray
    r = client.post(f"/api/patients/{heart}/orders", json={"test_name": "Chest X-ray", "category": "radiology"})
    assert r.status_code == 201 and r.json()["department"]["id"] == ids["dept:Radiology"]

    as_("pooja.desk")
    assert set(_ids(client)) == {"B-1"}
    as_("imran.desk")
    assert set(_ids(client)) == {"B-2"}
    assert client.get(f"/api/patients/{opd}").status_code == 404
    as_("sunita.radiology")
    assert set(_ids(client)) == {"B-2"}
    as_("kavita.shah")  # doctors see the whole hospital
    assert {"B-1", "B-2"} <= set(_ids(client))
