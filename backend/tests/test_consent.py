"""Patient consent for record use and AI (M3.4)."""

from __future__ import annotations

import base64
import io

from PIL import Image

from tests.conftest import create_patient, login, make_user, upload
from tests.pdfutil import lines_pdf

PW = "Password@123"


def _png() -> str:
    buf = io.BytesIO()
    Image.new("RGBA", (120, 40), (0, 0, 0, 0)).save(buf, "PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()


def _setup(client, require=True):
    make_user("doc@test.local", "clinician")
    make_user("desk@test.local", "front_desk")
    login(client)
    if require:
        r = client.put("/api/settings/consent", json={"require_for_ai": True})
        assert r.status_code == 200, r.text
    pid = create_patient(client, mrn="C-1", first="Meera", last="Iyer")["id"]
    return pid


def test_consent_is_recorded_with_history_and_printed(client):
    pid = _setup(client, require=False)
    login(client, "desk@test.local", PW)
    st = client.get(f"/api/patients/{pid}/consent").json()
    assert st["records"] == "not_asked" and st["ai"] == "not_asked" and st["ai_allowed"] is True
    assert client.get("/api/site").json()["consent"]["ask_at_registration"] is True

    # Signature method needs a signature; verbal needs a witness; paper needs the scan.
    base = {"purposes": ["records", "ai"], "decision": "given"}
    r = client.post(f"/api/patients/{pid}/consent", json={**base, "method": "signature"})
    assert r.status_code == 422 and "sign" in r.json()["detail"].lower()
    r = client.post(f"/api/patients/{pid}/consent", json={**base, "method": "verbal"})
    assert r.status_code == 422 and "witness" in r.json()["detail"].lower()
    r = client.post(f"/api/patients/{pid}/consent", json={**base, "method": "paper"})
    assert r.status_code == 422
    r = client.post(
        f"/api/patients/{pid}/consent", json={**base, "method": "signature", "signature": "data:image/png;base64,AAAA"}
    )
    assert r.status_code == 422

    r = client.post(
        f"/api/patients/{pid}/consent",
        json={**base, "method": "signature", "signature": _png(), "given_by": "Ravi Iyer", "relation": "son"},
    )
    assert r.status_code == 201, r.text
    st = r.json()
    assert st["records"] == "given" and st["ai"] == "given"
    assert len(st["history"]) == 2 and st["history"][0]["has_signature"]
    assert st["history"][0]["wording"] and st["history"][0]["recorded_by_name"] == "Desk"

    sig = client.get(f"/api/consents/{st['history'][0]['id']}/signature")
    assert sig.status_code == 200 and sig.content.startswith(b"\x89PNG")
    blank = client.get(f"/api/patients/{pid}/consent-form")
    assert blank.status_code == 200 and blank.content.startswith(b"%PDF")
    copy = client.get(f"/api/patients/{pid}/consent-form", params={"consent_id": st["history"][0]["id"]})
    assert copy.status_code == 200 and copy.content.startswith(b"%PDF")

    # Withdrawing AI leaves record use as it was; the history keeps every answer.
    r = client.post(
        f"/api/patients/{pid}/consent",
        json={"purposes": ["ai"], "decision": "withdrawn", "method": "verbal", "note": "Prefers no AI"},
    )
    st = r.json()
    assert st["ai"] == "withdrawn" and st["records"] == "given" and len(st["history"]) == 3

    # A paper form is attached as a file of the patient.
    doc = upload(client, pid, lines_pdf(["Consent form", "Signed"]), filename="consent.pdf", kind="consent").json()
    r = client.post(
        f"/api/patients/{pid}/consent",
        json={"purposes": ["ai"], "decision": "given", "method": "paper", "document_id": doc["id"]},
    )
    assert r.status_code == 201 and r.json()["history"][0]["document_id"] == doc["id"]

    login(client)
    actions = [e["action"] for e in client.get("/api/audit", params={"patient_id": pid}).json()["items"]]
    assert "consent.given" in actions and "consent.withdrawn" in actions


def test_ai_refuses_patients_without_consent_when_required(client, ai):
    pid = _setup(client)
    login(client, "doc@test.local", PW)
    assert client.get(f"/api/patients/{pid}/consent").json()["ai_allowed"] is False

    r = client.post(f"/api/patients/{pid}/previsit/brief")
    assert r.status_code == 403 and r.json()["code"] == "consent_required"
    r = client.post("/api/conversations", json={"patient_id": pid})
    assert r.status_code == 403
    r = client.post("/api/tools/summary/run", json={"patient_id": pid})
    assert r.status_code == 403

    # Knowledge questions without a patient are not affected.
    assert client.post("/api/conversations", json={}).status_code == 201

    # Refusing is recorded but does not unlock AI.
    client.post(f"/api/patients/{pid}/consent", json={"purposes": ["ai"], "decision": "refused", "method": "verbal"})
    assert client.post(f"/api/patients/{pid}/previsit/brief").status_code == 403

    client.post(
        f"/api/patients/{pid}/consent",
        json={"purposes": ["ai"], "decision": "given", "method": "verbal", "witness": "Sister Anu"},
    )
    ai["json"] = {"headline": "x", "since_last_visit": [], "ask_about": [], "watch_outs": [], "consider_today": []}
    assert client.post(f"/api/patients/{pid}/previsit/brief").status_code == 200
    assert client.post("/api/conversations", json={"patient_id": pid}).status_code == 201

    # Without the hospital setting, nothing is refused.
    other = create_patient(client, mrn="C-2", first="Nila", last="Iyer")["id"]
    assert client.post(f"/api/patients/{other}/previsit/brief").status_code == 403
    login(client)
    client.put("/api/settings/consent", json={"require_for_ai": False})
    login(client, "doc@test.local", PW)
    assert client.post(f"/api/patients/{other}/previsit/brief").status_code == 200


def test_hospital_chooses_methods_and_wording(client):
    pid = _setup(client, require=False)
    r = client.put(
        "/api/settings/consent",
        json={"methods": ["signature"], "witness_for_verbal": False, "ai_wording": "AI may help my doctor."},
    )
    assert r.status_code == 200, r.text
    login(client, "desk@test.local", PW)
    r = client.post(
        f"/api/patients/{pid}/consent",
        json={"purposes": ["ai"], "decision": "given", "method": "verbal", "witness": "A"},
    )
    assert r.status_code == 422 and "Settings" in r.json()["detail"]
    r = client.post(
        f"/api/patients/{pid}/consent",
        json={"purposes": ["ai"], "decision": "given", "method": "signature", "signature": _png()},
    )
    assert r.json()["history"][0]["wording"] == "AI may help my doctor."
    # A refusal can always be noted, whatever the methods.
    r = client.post(
        f"/api/patients/{pid}/consent", json={"purposes": ["records"], "decision": "refused", "method": "verbal"}
    )
    assert r.status_code == 201


def test_ai_does_not_read_files_without_consent(client):
    pid = _setup(client)
    buf = io.BytesIO()
    Image.new("RGB", (200, 80), (255, 255, 255)).save(buf, "PNG")
    r = client.post(f"/api/patients/{pid}/documents", files={"file": ("report.png", buf.getvalue(), "image/png")})
    assert r.status_code == 201, r.text
    doc = client.get(f"/api/documents/{r.json()['id']}").json()
    assert doc["status"] == "ready" and "not agreed" in doc["extraction"]["not_read"]

    # A scanned consent form is never read by AI, whatever the patient answered.
    client.put("/api/settings/consent", json={"require_for_ai": False})
    buf = io.BytesIO()
    Image.new("RGB", (210, 90), (250, 250, 250)).save(buf, "PNG")
    r = client.post(
        f"/api/patients/{pid}/documents",
        files={"file": ("form.png", buf.getvalue(), "image/png")},
        data={"kind": "consent"},
    )
    doc = client.get(f"/api/documents/{r.json()['id']}").json()
    assert doc["status"] == "ready" and "Consent forms" in doc["extraction"]["not_read"]
