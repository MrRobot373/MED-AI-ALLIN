"""Orders and department worklists (M4): the order catalogue, routing, the department's work on an order, the
order slip, and the result reaching the ordering doctor only once it is verified."""

from __future__ import annotations

import re

import pypdfium2
from sqlalchemy import select

from app.models import User
from tests.conftest import create_patient, hdb, login, make_user
from tests.pdfutil import lines_pdf

PW = "Password@123"


def _uid(email: str) -> str:
    db = hdb()
    try:
        return db.scalars(select(User.id).where(User.email == email)).one()
    finally:
        db.close()


def _world(client) -> dict:
    """A doctor in OPD; Radiology with its desk (front desk, scope assigned) and a radiologist; one patient."""
    for email, role in (
        ("doc@test.local", "clinician"),
        ("desk@test.local", "front_desk"),
        ("rad@test.local", "clinician"),
    ):
        make_user(email, role)
    login(client)
    w = {k: _uid(f"{k}@test.local") for k in ("doc", "desk", "rad")}
    w["radiology"] = client.post("/api/departments", json={"name": "Radiology", "kind": "radiology"}).json()["id"]
    for who, body in (
        ("desk", {"scope": "assigned", "department_ids": [w["radiology"]]}),
        ("rad", {"department_ids": [w["radiology"]]}),
    ):
        r = client.patch(f"/api/users/{w[who]}", json=body)
        assert r.status_code == 200, r.text
    assert client.post("/api/order-catalogue/starter").json()["added"] > 20
    w["pid"] = create_patient(client, mrn="W-1", first="Ravi", last="Kumar")["id"]
    return w


def _pdf_text(data: bytes) -> str:
    pdf = pypdfium2.PdfDocument(data)
    try:
        return "\n".join(pdf[i].get_textpage().get_text_range() for i in range(len(pdf)))
    finally:
        pdf.close()


def test_catalogue_fills_in_the_order(client):
    w = _world(client)
    items = client.get("/api/order-catalogue", params={"q": "cxr"}).json()["items"]
    assert [i["name"] for i in items] == ["X-ray chest PA view"]
    usg = client.get("/api/order-catalogue", params={"q": "usg abdomen"}).json()["items"][0]
    assert "Fasting" in usg["preparation"]
    assert client.post("/api/order-catalogue", json={"name": "USG abdomen and pelvis"}).status_code == 409
    lab = client.post("/api/departments", json={"name": "Lab", "kind": "lab"}).json()["id"]
    hba1c = client.get("/api/order-catalogue", params={"q": "hba1c"}).json()["items"][0]
    r = client.patch(f"/api/order-catalogue/{hba1c['id']}", json={"department_id": lab})
    assert r.json()["department_name"] == "Lab"
    # loading the starter list again adds nothing
    assert client.post("/api/order-catalogue/starter").json()["added"] == 0

    login(client, "doc@test.local", PW)
    assert client.post("/api/order-catalogue", json={"name": "Something"}).status_code == 403
    r = client.post(f"/api/patients/{w['pid']}/orders", json={"catalogue_id": usg["id"], "reason": "RUQ pain"})
    assert r.status_code == 201, r.text
    o = r.json()
    assert o["test_name"] == "USG abdomen and pelvis" and o["category"] == "radiology"
    assert o["modality"] == "ultrasound" and o["body_part"] == "Abdomen" and "Fasting" in o["preparation"]
    assert o["department"]["id"] == w["radiology"]
    assert re.fullmatch(r"ORD-\d{4}-00001", o["number"])
    # free text: kind of test and body part are guessed
    o2 = client.post(f"/api/patients/{w['pid']}/orders", json={"test_name": "MRI knee", "urgency": "stat"}).json()
    assert (o2["modality"], o2["body_part"], o2["urgency"]) == ("mri", "Knee", "stat")
    assert o2["number"].endswith("00002")
    # the catalogue's department wins over routing by category
    o3 = client.post(f"/api/patients/{w['pid']}/orders", json={"catalogue_id": hba1c["id"]}).json()
    assert o3["department"]["id"] == lab


def test_xray_order_goes_through_radiology_and_back_to_the_doctor(client):
    """The M4 'done when': an X-ray chest order appears in the radiology worklist, is progressed, and its verified
    result appears in the ordering doctor's inbox."""
    w = _world(client)
    login(client, "doc@test.local", PW)
    cxr = client.get("/api/order-catalogue", params={"q": "x-ray chest"}).json()["items"][0]
    o = client.post(
        f"/api/patients/{w['pid']}/orders", json={"catalogue_id": cxr["id"], "reason": "Cough for 3 weeks, smoker"}
    ).json()
    assert client.get(f"/api/departments/{w['radiology']}/worklist").status_code == 403  # not their department
    slip = client.get(f"/api/orders/{o['id']}/slip")
    assert slip.status_code == 200 and slip.content.startswith(b"%PDF")
    text = _pdf_text(slip.content)
    assert "X-ray chest PA view" in text and "Radiology" in text and o["number"] in text and "Cough" in text

    login(client, "desk@test.local", PW)
    lists = client.get("/api/worklists").json()
    assert [(d["name"], d["waiting"]) for d in lists] == [("Radiology", 1)]
    wl = client.get(f"/api/departments/{w['radiology']}/worklist").json()
    row = wl["items"][0]
    assert row["test_name"] == "X-ray chest PA view" and row["reason"] == "Cough for 3 weeks, smoker"
    assert row["patient"]["mrn"] == "W-1" and row["can_work"] and not row["can_verify"]
    assert {p["full_name"] for p in wl["people"]} == {"Desk", "Rad"}

    move = f"/api/orders/{o['id']}/move"
    assert client.post(move, json={"to": "scheduled"}).status_code == 422  # when?
    r = client.post(move, json={"to": "scheduled", "scheduled_for": "2026-12-10T15:30:00"})
    assert r.status_code == 200 and r.json()["status"] == "scheduled"
    assert client.post(move, json={"to": "in_progress"}).json()["status"] == "in_progress"
    assert client.post(move, json={"to": "ordered"}).status_code == 409  # not from in progress
    assert client.post(f"/api/orders/{o['id']}/assign", json={"user_id": w["doc"]}).status_code == 422
    r = client.post(f"/api/orders/{o['id']}/assign", json={"user_id": w["rad"]})
    assert r.json()["assigned_to"]["id"] == w["rad"]

    report = lines_pdf(["CHEST RADIOGRAPH PA", "Patient: Ravi Kumar  MRN W-1", "Impression: no active lesion."])
    r = client.post(f"/api/orders/{o['id']}/result", files=[("files", ("cxr.pdf", report, "application/pdf"))], data={})
    assert r.status_code == 201, r.text
    assert r.json()["status"] == "result_ready" and r.json()["result_document"]
    assert client.post(f"/api/orders/{o['id']}/verify", json={}).status_code == 403  # a desk cannot verify

    login(client, "doc@test.local", PW)
    assert not [i for i in client.get("/api/inbox").json() if i["type"] == "result"]
    assert client.post(f"/api/orders/{o['id']}/reviewed", json={}).status_code == 409

    login(client, "rad@test.local", PW)
    assert client.get(f"/api/departments/{w['radiology']}/worklist").json()["items"][0]["can_verify"]
    r = client.post(f"/api/orders/{o['id']}/verify", json={"note": "Checked"})
    assert r.status_code == 200 and r.json()["status"] == "verified"
    assert r.json()["verified_by"]["id"] == w["rad"]

    login(client, "doc@test.local", PW)
    results = [i for i in client.get("/api/inbox").json() if i["type"] == "result"]
    assert [i["ref_id"] for i in results] == [o["id"]]
    assert "Asked: Cough for 3 weeks" in results[0]["detail"] and "Radiology" in results[0]["detail"]
    assert client.post(f"/api/orders/{o['id']}/reviewed", json={"note": "Normal"}).json()["status"] == "reviewed"

    login(client)
    actions = [a["action"] for a in client.get("/api/audit", params={"limit": 50}).json()["items"]]
    for a in ("order.scheduled", "order.in_progress", "order.assign", "order.result", "order.verified", "order.slip"):
        assert a in actions, a


def test_send_back_cancel_and_verification_switched_off(client):
    w = _world(client)
    login(client, "doc@test.local", PW)
    o = client.post(f"/api/patients/{w['pid']}/orders", json={"test_name": "CT brain"}).json()
    other = client.post(f"/api/patients/{w['pid']}/orders", json={"test_name": "X-ray knee"}).json()

    login(client, "desk@test.local", PW)
    report = lines_pdf(["CT BRAIN", "Ravi Kumar W-1", "No bleed."])
    client.post(f"/api/orders/{o['id']}/result", files=[("files", ("ct.pdf", report, "application/pdf"))])
    move = f"/api/orders/{o['id']}/move"
    assert client.post(move, json={"to": "in_progress"}).status_code == 422  # sending back needs a reason
    r = client.post(move, json={"to": "in_progress", "note": "Wrong series uploaded"})
    assert r.json()["status"] == "in_progress" and r.json()["status_note"] == "Wrong series uploaded"
    assert client.post(f"/api/orders/{other['id']}/move", json={"to": "cancelled"}).status_code == 422
    r = client.post(f"/api/orders/{other['id']}/move", json={"to": "cancelled", "note": "Patient declined"})
    assert r.json()["status"] == "cancelled"
    assert client.post(f"/api/orders/{other['id']}/move", json={"to": "scheduled"}).status_code == 409

    login(client)
    assert client.put("/api/settings/orders", json={"verify_results": False}).status_code == 200
    login(client, "desk@test.local", PW)
    report = lines_pdf(["CT BRAIN (repeat)", "Ravi Kumar W-1", "No bleed."])
    r = client.post(f"/api/orders/{o['id']}/result", files=[("files", ("ct2.pdf", report, "application/pdf"))])
    assert r.status_code == 403  # with nobody verifying, a front-desk person cannot put a result in the record
    login(client, "rad@test.local", PW)
    r = client.post(f"/api/orders/{o['id']}/result", files=[("files", ("ct2.pdf", report, "application/pdf"))])
    assert r.json()["status"] == "verified"  # straight to the doctor
    login(client, "doc@test.local", PW)
    assert [i["ref_id"] for i in client.get("/api/inbox").json() if i["type"] == "result"] == [o["id"]]


def test_worklist_filters_and_other_departments(client):
    w = _world(client)
    cardio = client.post("/api/departments", json={"name": "Cardiology", "kind": "cardiology"}).json()["id"]
    login(client, "doc@test.local", PW)
    a = client.post(f"/api/patients/{w['pid']}/orders", json={"test_name": "X-ray chest", "urgency": "routine"}).json()
    b = client.post(f"/api/patients/{w['pid']}/orders", json={"test_name": "USG KUB", "urgency": "stat"}).json()
    ecg = client.post(f"/api/patients/{w['pid']}/orders", json={"test_name": "ECG"}).json()
    assert ecg["department"]["id"] == cardio

    login(client, "desk@test.local", PW)
    base = f"/api/departments/{w['radiology']}/worklist"
    ids = [i["id"] for i in client.get(base).json()["items"]]
    assert ids == [b["id"], a["id"]]  # the stat order first
    assert client.get(f"/api/departments/{cardio}/worklist").status_code == 403
    assert client.post(f"/api/orders/{ecg['id']}/move", json={"to": "in_progress"}).status_code in (403, 404)
    assert [i["id"] for i in client.get(base, params={"q": "kub"}).json()["items"]] == [b["id"]]
    assert [i["id"] for i in client.get(base, params={"urgency": "stat"}).json()["items"]] == [b["id"]]
    client.post(f"/api/orders/{a['id']}/assign", json={"user_id": w["desk"]})
    assert [i["id"] for i in client.get(base, params={"assigned": "me"}).json()["items"]] == [a["id"]]
    assert [i["id"] for i in client.get(base, params={"assigned": "none"}).json()["items"]] == [b["id"]]

    login(client)  # administrators see every department
    assert {d["name"] for d in client.get("/api/worklists").json()} == {"Radiology", "Cardiology"}
