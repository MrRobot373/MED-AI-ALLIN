"""Tokens and queues (M3.1), the doctor's queue (M3.3), waiting-room screens (M3.2), token slip and ID card."""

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


def _day(client):
    """Two doctors; four patients booked, three of them with doctor A."""
    make_user("doca@test.local", "clinician")
    make_user("docb@test.local", "clinician")
    make_user("desk@test.local", "front_desk")
    login(client)
    a, b = _uid("doca@test.local"), _uid("docb@test.local")
    appts = {}
    for mrn, first, doc in (("Q-1", "Asha", a), ("Q-2", "Bina", a), ("Q-3", "Chitra", a), ("Q-4", "Devi", b)):
        pid = create_patient(client, mrn=mrn, first=first, last="Rao")["id"]
        r = client.post("/api/appointments", json={"patient_id": pid, "clinician_id": doc})
        assert r.status_code == 201, r.text
        appts[mrn] = r.json()["id"]
    return a, b, appts


def _arrive(client, appt_id):
    r = client.post(f"/api/appointments/{appt_id}/arrive")
    assert r.status_code == 200, r.text
    return r.json()


def test_tokens_are_numbered_per_doctor_per_day(client):
    a, b, ap = _day(client)
    login(client, "desk@test.local", PW)
    assert _arrive(client, ap["Q-2"])["token_no"] == 1  # numbered in order of arrival, not of booking
    assert _arrive(client, ap["Q-1"])["token_no"] == 2
    assert _arrive(client, ap["Q-4"])["token_no"] == 1  # doctor B has their own numbers
    again = _arrive(client, ap["Q-1"])
    assert again["token_no"] == 2 and again["queue_status"] == "waiting" and again["status"] == "arrived"

    # A walk-in gets a token at once.
    pid = create_patient(client, mrn="Q-9", first="Esha", last="Rao")["id"]
    r = client.post("/api/appointments", json={"patient_id": pid, "clinician_id": a, "arrive": True})
    assert r.status_code == 201 and r.json()["token_no"] == 3

    summary = {q["name"]: q for q in client.get("/api/queue/summary").json()}
    assert summary["Doca"]["waiting"] == 3 and summary["Docb"]["waiting"] == 1


def test_call_next_skip_no_show_and_finish(client):
    a, _, ap = _day(client)
    login(client, "desk@test.local", PW)
    for k in ("Q-1", "Q-2", "Q-3"):
        _arrive(client, ap[k])
    login(client, "doca@test.local", PW)
    first = client.post("/api/queue/call-next", json={}).json()  # a doctor calls their own queue
    assert first["token_no"] == 1 and first["queue_status"] == "called"
    # Token 1 does not come: put aside, call the next.
    assert client.post(f"/api/appointments/{ap['Q-1']}/queue", json={"action": "skip"}).json()["queue_status"] == (
        "skipped"
    )
    second = client.post("/api/queue/call-next", json={"clinician_id": a}).json()
    assert second["token_no"] == 2
    # Opening the patient starts the consultation; completing it finishes the token.
    enc = client.post(f"/api/patients/{second['patient_id']}/consultations", json={"appointment_id": ap["Q-2"]}).json()
    q = client.get("/api/queue", params={"mine": True}).json()
    assert {i["token_no"]: i["queue_status"] for i in q["items"]}[2] == "in_consultation"
    assert client.post(f"/api/consultations/{enc['id']}/complete", json={}).status_code == 200
    q = client.get("/api/queue", params={"mine": True}).json()
    states = {i["token_no"]: i["queue_status"] for i in q["items"]}
    assert states == {1: "skipped", 2: "done", 3: "waiting"}
    # Token 1 turns up later: back to the end of the queue. Token 3 never comes.
    client.post(f"/api/appointments/{ap['Q-1']}/queue", json={"action": "requeue"})
    assert client.post("/api/queue/call-next", json={}).json()["token_no"] == 3
    assert client.post(f"/api/appointments/{ap['Q-3']}/queue", json={"action": "no_show"}).status_code == 200
    assert client.post("/api/queue/call-next", json={}).json()["token_no"] == 1
    assert client.post("/api/queue/call-next", json={}).status_code == 409  # nobody waiting
    r = client.post(f"/api/appointments/{ap['Q-3']}/queue", json={"action": "start"})
    assert r.status_code == 409  # a no-show cannot be started without being sent back first


def test_moving_someone_ahead_needs_a_reason_and_is_logged(client):
    _, _, ap = _day(client)
    login(client, "desk@test.local", PW)
    for k in ("Q-1", "Q-2", "Q-3"):
        _arrive(client, ap[k])
    r = client.post(f"/api/appointments/{ap['Q-3']}/queue", json={"action": "move"})
    assert r.status_code == 422
    r = client.post(
        f"/api/appointments/{ap['Q-3']}/queue", json={"action": "move", "before_id": ap["Q-2"], "reason": "Elderly"}
    )
    assert r.status_code == 200 and r.json()["queue_note"] == "Elderly"
    login(client, "doca@test.local", PW)
    order = [i["token_no"] for i in client.get("/api/queue", params={"mine": True}).json()["items"]]
    assert order == [1, 3, 2]
    client.post(f"/api/appointments/{ap['Q-2']}/queue", json={"action": "move", "reason": "Emergency"})
    assert client.post("/api/queue/call-next", json={}).json()["token_no"] == 2
    login(client)
    log = client.get("/api/audit", params={"action": "queue.move"}).json()
    rows = log["items"] if isinstance(log, dict) else log
    assert any("Elderly" in r["summary"] for r in rows)


def test_a_receptionist_sees_only_their_doctors_queue(client):
    a, b, ap = _day(client)
    for k in ("Q-1", "Q-4"):
        _arrive(client, ap[k])
    client.patch(f"/api/users/{_uid('desk@test.local')}", json={"scope": "assigned", "doctor_ids": [a]})
    login(client, "desk@test.local", PW)
    assert [q["name"] for q in client.get("/api/queue/summary").json()] == ["Doca"]
    assert client.get("/api/queue", params={"clinician_id": b}).json()["items"] == []
    assert client.post(f"/api/appointments/{ap['Q-4']}/queue", json={"action": "call"}).status_code == 404
    assert client.post("/api/queue/call-next", json={"clinician_id": b}).status_code == 409


def test_waiting_room_screen_shows_tokens_not_patients(client):
    a, b, ap = _day(client)
    client.patch(f"/api/users/{a}", json={"room": "4"})
    for k in ("Q-1", "Q-2", "Q-4"):
        _arrive(client, ap[k])
    client.post("/api/queue/call-next", json={"clinician_id": a})
    made = client.post("/api/displays", json={"name": "OPD hall", "doctor_ids": [a], "message": "Wear a mask"})
    assert made.status_code == 201, made.text
    key = made.json()["key"]
    assert "key" not in client.get("/api/displays").json()[0]

    client.post("/api/auth/logout")
    client.cookies.clear()
    screen = client.get(f"/api/display/{key}").json()
    assert screen["message"] == "Wear a mask"
    [q] = screen["queues"]  # only doctor A's queue
    assert q["room"] == "4" and q["now"][0]["token"] == 1 and q["next"] == [{"token": 2, "name": None}]
    assert "Asha" not in str(screen) and "Q-1" not in str(screen)
    assert client.get("/api/display/ds_wrong").status_code == 404

    login(client)
    did = made.json()["id"]
    client.put(f"/api/displays/{did}", json={"name": "OPD hall", "doctor_ids": [a], "show_names": True})
    client.cookies.clear()
    assert client.get(f"/api/display/{key}").json()["queues"][0]["now"][0]["name"] == "Asha R."
    login(client)
    assert client.delete(f"/api/displays/{did}").status_code == 204
    client.cookies.clear()
    assert client.get(f"/api/display/{key}").status_code == 404


def test_token_slip_and_patient_card_print(client):
    _, _, ap = _day(client)
    appt = _arrive(client, ap["Q-1"])
    r = client.get(f"/api/appointments/{ap['Q-1']}/token-slip")
    assert r.status_code == 200 and r.content.startswith(b"%PDF")
    r = client.get(f"/api/patients/{appt['patient_id']}/card")
    assert r.status_code == 200 and r.content.startswith(b"%PDF")


def test_without_the_token_module_arrival_still_works(admin):
    from app.services import entitlements

    db = hdb()
    try:
        entitlements.save_switches(db, ["tokens"], {}, None)
    finally:
        db.close()
    pid = create_patient(admin, mrn="Q-7")["id"]
    appt = admin.post("/api/appointments", json={"patient_id": pid}).json()
    r = admin.post(f"/api/appointments/{appt['id']}/arrive").json()
    assert r["status"] == "arrived" and r["token_no"] is None
    assert admin.get("/api/queue/summary").status_code == 403
