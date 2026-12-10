"""Old reports at the desk (M3.5): photos of one report as one document, and moving a report to the right patient."""

from __future__ import annotations

import io

from PIL import Image, ImageDraw

from tests.conftest import create_patient, lab_pdf, login, make_user, upload

PW = "Password@123"


def _photo(text: str, size=(600, 800)) -> bytes:
    im = Image.new("RGB", size, "white")
    ImageDraw.Draw(im).text((40, 40), text, fill="black")
    buf = io.BytesIO()
    im.save(buf, "JPEG")
    return buf.getvalue()


def test_photos_of_one_report_become_one_pdf(client, ai):
    make_user("desk@test.local", "front_desk")
    login(client, "desk@test.local", PW)
    pid = create_patient(client, mrn="D-1", first="Kiran", last="Rao")["id"]
    ai["reply"] = "Patient name: Kiran Rao\nHaemoglobin 11.2 g/dL"
    files = [("files", (f"page{i}.jpg", _photo(f"page {i}"), "image/jpeg")) for i in (1, 2, 3)]
    r = client.post(f"/api/patients/{pid}/documents/pages", files=files, data={"title": "Blood report"})
    assert r.status_code == 201, r.text
    doc = r.json()
    assert doc["mime_type"] == "application/pdf" and doc["title"] == "Blood report"
    login(client)
    d = client.get(f"/api/documents/{doc['id']}").json()
    assert d["status"] == "ready", d["error"]
    assert d["page_count"] == 3

    # Not a photo, too many pages
    login(client, "desk@test.local", PW)
    r = client.post(f"/api/patients/{pid}/documents/pages", files=[("files", ("x.jpg", b"not an image", "image/jpeg"))])
    assert r.status_code in (413, 415)
    many = [("files", (f"p{i}.jpg", _photo(f"p{i}", (60, 80)), "image/jpeg")) for i in range(21)]
    assert client.post(f"/api/patients/{pid}/documents/pages", files=many).status_code == 422


def test_desk_moves_a_wrong_patient_report(client):
    make_user("desk@test.local", "front_desk")
    make_user("doc@test.local", "clinician")
    login(client)
    alice = create_patient(client, mrn="T-100", first="Alice", last="Tester")["id"]
    zed = create_patient(client, mrn="OTHER-999", first="Zed", last="Other")["id"]
    login(client, "desk@test.local", PW)
    r = upload(client, alice, lab_pdf("Zed Other", "OTHER-999", [("Hemoglobin", "9.0", "g/dL", "12-15")]))
    doc = client.get(f"/api/documents/{r.json()['id']}").json()
    assert doc["identity_status"] == "mismatch" and doc["is_active"] is False

    assert client.post(f"/api/documents/{doc['id']}/move", json={"patient_id": zed, "reason": ""}).status_code == 422
    r = client.post(f"/api/documents/{doc['id']}/move", json={"patient_id": zed, "reason": "Name on report is Zed"})
    assert r.status_code == 200, r.text
    assert (
        client.post(f"/api/documents/{doc['id']}/move", json={"patient_id": zed, "reason": "again"}).status_code == 400
    )

    login(client, "doc@test.local", PW)
    moved = client.get(f"/api/documents/{doc['id']}").json()
    assert moved["patient_id"] == zed and moved["identity_status"] == "match" and moved["is_active"] is True
    assert moved["extraction"]["moved_from"] == alice
    assert [d["id"] for d in client.get(f"/api/patients/{zed}/documents").json()] == [doc["id"]]
    assert client.get(f"/api/patients/{alice}/documents").json() == []
    assert len(client.get(f"/api/patients/{zed}/observations").json()) == 1
    assert client.get(f"/api/patients/{alice}/observations").json() == []

    login(client)
    trail = client.get("/api/audit", params={"action": "document.move"}).json()["items"]
    assert {e["patient_id"] for e in trail} == {alice, zed}
