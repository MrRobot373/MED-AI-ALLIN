"""Medicine suggestions for this visit (M3.6): every suggested line passes the formulary and the safety engine."""

from __future__ import annotations

from tests.conftest import login, make_user
from tests.test_care import _rohit

PW = "Password@123"


def _visit(clinician):
    pid = _rohit(clinician)  # diabetic, BPH, sulfa allergy; on Ecosprin 75 and Telma 40
    enc = clinician.post(f"/api/patients/{pid}/consultations", json={"reason": "Follow-up"}).json()
    clinician.patch(f"/api/consultations/{enc['id']}", json={"diagnoses": [{"name": "Acute gastritis"}]})
    rx = clinician.post(f"/api/consultations/{enc['id']}/prescription").json()
    clinician.put(
        f"/api/prescriptions/{rx['id']}",
        json={"items": [{"drug": "Pan 40", "dose": "1 tab", "frequency": "OD", "duration_days": 14}]},
    )
    return pid, enc["id"], rx["id"]


SUGGESTED = {
    "summary": "Continue BP medicine; add symptomatic relief.",
    "suggestions": [
        {
            "drug": "Telma 40",
            "dose": "1 tab",
            "frequency": "OD",
            "duration_days": 30,
            "kind": "continue",
            "reason": "On it since last visit",
            "based_on": ["Prescription of 2026-09-01"],
        },
        {"drug": "Pan 40", "dose": "1 tab", "frequency": "OD", "kind": "new", "reason": "Gastritis"},
        {"drug": "Septran DS", "dose": "1 tab", "frequency": "BD", "duration_days": 5, "kind": "new", "reason": "x"},
        {"drug": "Unobtainium 5", "dose": "1 tab", "frequency": "OD", "kind": "new", "reason": "x"},
        {"drug": "Dolo 650", "dose": "1 tab", "frequency": "every 6 hours", "kind": "new", "reason": "Pain"},
        "not a suggestion",
    ],
    "notes": ["HbA1c is above target"],
}


def test_suggestions_are_screened_before_the_doctor_sees_them(clinician, ai):
    pid, enc_id, _ = _visit(clinician)
    ai["json"] = SUGGESTED
    r = clinician.post(f"/api/consultations/{enc_id}/medicine-suggestions")
    assert r.status_code == 200, r.text
    out = r.json()["output"]
    shown = {s["drug"]: s for s in out["suggestions"]}
    assert set(shown) == {"Telma 40", "Dolo 650"}
    assert shown["Telma 40"]["kind"] == "continue" and shown["Telma 40"]["based_on"]
    assert shown["Dolo 650"]["frequency"] in ("BD", "TDS", "QID", "SOS", "OD")  # unknown wording replaced
    assert all(s["status"] != "critical" for s in out["suggestions"])
    held = {h["drug"]: h["why"] for h in out["held_back"]}
    assert "Already on this prescription" in held["Pan 40"]
    assert "safety check" in held["Septran DS"]
    assert "formulary" in held["Unobtainium 5"]
    assert out["notes"] == ["HbA1c is above target"]

    # The latest suggestions come back with the consultation.
    assert clinician.get(f"/api/consultations/{enc_id}").json()["rx_suggest"]["id"] == r.json()["id"]

    # The doctor adds one and turns one down; both are kept and audited.
    run_id = r.json()["id"]
    keys = {s["drug"]: s["key"] for s in out["suggestions"]}
    a = clinician.post(f"/api/ai-runs/{run_id}/suggestions/{keys['Telma 40']}", json={"decision": "accepted"})
    assert a.status_code == 200
    b = clinician.post(
        f"/api/ai-runs/{run_id}/suggestions/{keys['Dolo 650']}", json={"decision": "rejected", "reason": "Not needed"}
    )
    decisions = b.json()["output"]["decisions"]
    assert decisions[keys["Telma 40"]]["decision"] == "accepted"
    assert decisions[keys["Dolo 650"]] | {"at": None, "by": None} == {
        "decision": "rejected",
        "reason": "Not needed",
        "at": None,
        "by": None,
    }
    assert clinician.post(f"/api/ai-runs/{run_id}/suggestions/s99", json={"decision": "accepted"}).status_code == 404

    login(clinician)
    actions = [e["action"] for e in clinician.get("/api/audit", params={"patient_id": pid}).json()["items"]]
    assert "ai.rx_suggest.accepted" in actions and "ai.rx_suggest.rejected" in actions


def test_switching_medicine_ai_off_removes_suggestions(client, ai):
    make_user("doc@test.local", "clinician")
    login(client, "doc@test.local", PW)
    _, enc_id, _ = _visit(client)
    ai["json"] = SUGGESTED

    # The doctor switches it off for themselves.
    client.put("/api/auth/me/modules", json={"key": "medicine_ai", "on": False})
    r = client.post(f"/api/consultations/{enc_id}/medicine-suggestions")
    assert r.status_code == 403 and r.json()["code"] == "module_disabled"
    client.put("/api/auth/me/modules", json={"key": "medicine_ai", "on": True})
    assert client.post(f"/api/consultations/{enc_id}/medicine-suggestions").status_code == 200

    # The hospital switches it off for everyone.
    login(client)
    assert client.put("/api/plan/modules", json={"off": ["medicine_ai"]}).status_code == 200
    login(client, "doc@test.local", PW)
    assert client.post(f"/api/consultations/{enc_id}/medicine-suggestions").status_code == 403
    assert "medicine_ai" not in client.get("/api/auth/me").json()["modules"]


def test_front_desk_and_viewers_cannot_ask_for_suggestions(client, ai):
    make_user("doc@test.local", "clinician")
    make_user("viewer@test.local", "viewer")
    login(client, "doc@test.local", PW)
    _, enc_id, _ = _visit(client)
    login(client, "viewer@test.local", PW)
    assert client.post(f"/api/consultations/{enc_id}/medicine-suggestions").status_code == 403
