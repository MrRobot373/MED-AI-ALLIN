"""ECG and Holter (M7): upload, the engine's pre-read, critical alerts, the cardiologist's review and signature, the
signed report as the order's result in the doctor's inbox, amendments, Holter beat relabelling, exports, the public
verify check, site thresholds and isolation between hospitals."""

from __future__ import annotations

import json

import numpy as np
import pypdfium2
from sqlalchemy import select

from app.core.config import PROJECT_ROOT
from app.models import EcgReviewVersion, User
from tests.conftest import create_patient, hdb, login, make_user
from tests.ecg_engine import ingest_writers as w_

PW = "Password@123"
FIX = np.load(PROJECT_ROOT / "backend" / "tests" / "ecg_engine" / "fixtures" / "fixtures.npz")
CARDIOLOGIST = [
    "clinical.read",
    "clinical.write",
    "clinical.treating",
    "ai.use",
    "ecg.view",
    "ecg.upload",
    "ecg.review",
    "ecg.sign",
    "worklist.work",
    "results.verify",
]


def _uid(email: str) -> str:
    db = hdb()
    try:
        return db.scalars(select(User.id).where(User.email == email)).one()
    finally:
        db.close()


def ecg12_csv() -> bytes:
    return w_.csv_file(FIX["ecg12"], 500)


def strip_csv() -> bytes:
    x = np.zeros((12, len(FIX["strip"])))
    x[1] = FIX["strip"]
    return w_.csv_file(x, 360, leads=("II",))


def _world(client) -> dict:
    """OPD doctor, Cardiology with its technician and a cardiologist (custom Cardiologist role), one patient."""
    for email, role in (
        ("doc@test.local", "clinician"),
        ("tech@test.local", "front_desk"),
        ("cardio@test.local", "clinician"),
    ):
        make_user(email, role)
    login(client)
    w = {k: _uid(f"{k}@test.local") for k in ("doc", "tech", "cardio")}
    w["cardiology"] = client.post("/api/departments", json={"name": "Cardiology", "kind": "cardiology"}).json()["id"]
    role = client.post(
        "/api/roles", json={"name": "Cardiologist", "base_role": "clinician", "permissions": CARDIOLOGIST}
    )
    assert role.status_code == 201, role.text
    tech = client.post(
        "/api/roles",
        json={
            "name": "ECG technician",
            "base_role": "viewer",
            "permissions": ["ecg.upload", "ecg.view", "worklist.work"],
        },
    )
    assert tech.status_code == 201, tech.text
    for who, body in (
        ("tech", {"scope": "assigned", "department_ids": [w["cardiology"]], "role_id": tech.json()["id"]}),
        ("cardio", {"department_ids": [w["cardiology"]], "role_id": role.json()["id"], "registration_no": "KMC-7"}),
    ):
        r = client.patch(f"/api/users/{w[who]}", json=body)
        assert r.status_code == 200, r.text
    client.post("/api/order-catalogue/starter")
    w["pid"] = create_patient(client, mrn="EC-1", first="Ravi", last="Kumar")["id"]
    return w


def _upload(client, pid, data: bytes, name="ecg.csv", **form):
    return client.post(f"/api/patients/{pid}/ecg", files={"file": (name, data, "text/csv")}, data=form)


def _order(client, pid, q="ECG (12-lead)", reason="Chest pain since morning"):
    item = client.get("/api/order-catalogue", params={"q": q}).json()["items"][0]
    r = client.post(f"/api/patients/{pid}/orders", json={"catalogue_id": item["id"], "reason": reason})
    assert r.status_code == 201, r.text
    return r.json()


def _pdf_text(data: bytes) -> str:
    doc = pypdfium2.PdfDocument(data)
    text = "\n".join(doc[i].get_textpage().get_text_range() for i in range(len(doc)))
    doc.close()
    return text


def test_ecg_from_order_to_signed_report_inbox_and_exports(client):
    """The M7 'done when': an ordered 12-lead ECG is uploaded by the technician, pre-read by the engine, reviewed and
    signed by the cardiologist, and the signed report reaches the ordering doctor and the record."""
    w = _world(client)
    login(client, "doc@test.local", PW)
    order = _order(client, w["pid"])
    assert order["ecg"] == {"recording_id": None, "status": None, "kind": "ecg12", "priority": None}

    login(client, "tech@test.local", PW)
    r = _upload(client, w["pid"], ecg12_csv(), location="OPD room 2")
    assert r.status_code == 201, r.text
    rec = r.json()
    assert rec["order_id"] == order["id"] and rec["kind"] == "ecg12" and rec["number"].startswith("ECG-")
    # the same signal again is refused, naming the first
    dup = _upload(client, w["pid"], ecg12_csv())
    assert dup.status_code == 409 and dup.json()["code"] == "duplicate"
    d = client.get(f"/api/ecg/recordings/{rec['id']}").json()  # analysed in the background after the upload
    assert d["status"] == "new" and d["priority"] in ("critical", "urgent", "routine", "normal")
    assert d["can_send"] and not d["can_review"] and not d["can_sign"]
    codes = [s["statement"] for s in d["summary"]["statements"]]
    assert "IMI" in codes and d["summary"]["measurements"]["qrs_ms"] == 82.0
    wf = client.get(f"/api/ecg/recordings/{rec['id']}/waveform").json()
    assert wf["fs"] == 250 and len(wf["leads"]) == 12 and wf["median"]["n_beats"] >= 5
    r = client.post(f"/api/ecg/recordings/{rec['id']}/status", json={"status": "in_review"})
    assert r.status_code == 200 and r.json()["status"] == "in_review"
    assert client.put(f"/api/ecg/recordings/{rec['id']}/review", json={"note": "x"}).status_code == 403

    login(client, "doc@test.local", PW)  # not in Cardiology: views, cannot review or sign
    d = client.get(f"/api/ecg/recordings/{rec['id']}").json()
    assert not d["can_review"] and not d["can_sign"]
    assert client.post(f"/api/ecg/recordings/{rec['id']}/sign", json={"password": PW}).status_code == 403
    assert not [i for i in client.get("/api/inbox").json() if i["type"] == "result"]

    login(client, "cardio@test.local", PW)
    listed = client.get("/api/ecg/recordings").json()
    assert [x["id"] for x in listed["recordings"]] == [rec["id"]] and listed["counts"]["to_read"] == 1
    d = client.get(f"/api/ecg/recordings/{rec['id']}").json()
    assert d["can_review"] and d["can_sign"]
    # every AI finding is decided before signing
    r = client.post(f"/api/ecg/recordings/{rec['id']}/sign", json={"password": PW})
    assert r.status_code == 409 and r.json()["code"] == "undecided"
    ai = [s["statement"] for s in d["summary"]["statements"] if not s["statement"].startswith("SUPER_")]
    decisions = {c: ("rejected" if c != "IMI" else "accepted") for c in ai}
    body = {
        "decisions": decisions,
        "added": ["SR"],
        "edits": {"qt_ms": 380},
        "note": "Old inferior MI.",
        "version": d["review"]["version"],
    }
    r = client.put(f"/api/ecg/recordings/{rec['id']}/review", json=body)
    assert r.status_code == 200, r.text
    v = r.json()["review"]["version"]
    assert (
        client.put(f"/api/ecg/recordings/{rec['id']}/review", json={**body, "version": v - 1}).json()["code"] == "stale"
    )
    final = r.json()["final"]
    assert "IMI" in final["statements"] and "SR" in final["statements"]
    assert final["measurements"]["qt_ms"] == 380 and final["measurements"]["qtc_bazett_ms"] > 440
    r = client.post(f"/api/ecg/recordings/{rec['id']}/sign", json={"password": "wrong"})
    assert r.status_code == 403 and r.json()["code"] == "bad_password"
    r = client.post(f"/api/ecg/recordings/{rec['id']}/sign", json={"password": PW})
    assert r.status_code == 200, r.text
    signed = r.json()
    assert signed["status"] == "signed" and signed["result_document_id"]
    assert all(a["acknowledged_at"] for a in signed["alerts"])
    assert [h["action"] for h in signed["history"]][-1] == "Signed"
    assert client.put(f"/api/ecg/recordings/{rec['id']}/review", json={"note": "y"}).json()["code"] == "signed"
    assert client.delete(f"/api/ecg/recordings/{rec['id']}").status_code in (403, 409)

    pdf = client.get(f"/api/ecg/recordings/{rec['id']}/report.pdf")
    text = _pdf_text(pdf.content)
    assert "12-LEAD ECG REPORT" in text and rec["number"] in text and "Cardio" in text
    assert "Inferior myocardial infarction".lower() in text.lower() and "Old inferior MI." in text
    assert "DRAFT" not in text and "25 mm/s" in text
    hl7 = client.get(f"/api/ecg/recordings/{rec['id']}/hl7").content.decode()
    segs = hl7.split("\r")
    assert segs[0].startswith("MSH|^~\\&|MED-AI|") and "ORU^R01" in segs[0]
    assert any(s.startswith("OBX|") and "8634-8" in s and "|380|" in s for s in segs)
    assert any("IMI^" in s for s in segs) and "PID|1||EC-1" in hl7
    fhir = client.get(f"/api/ecg/recordings/{rec['id']}/fhir", params={"with_pdf": True}).json()
    dr = next(e["resource"] for e in fhir["entry"] if e["resource"]["resourceType"] == "DiagnosticReport")
    assert dr["status"] == "final" and dr["presentedForm"][0]["contentType"] == "application/pdf"
    assert {c["coding"][0]["code"] for c in dr["conclusionCode"]} >= {"IMI", "SR"}

    login(client, "doc@test.local", PW)
    results = [i for i in client.get("/api/inbox").json() if i["type"] == "result"]
    assert [i["ref_id"] for i in results] == [order["id"]]
    orders = client.get(f"/api/patients/{w['pid']}/orders").json()
    assert orders[0]["status"] == "verified" and orders[0]["ecg"]["status"] == "signed"
    doc = client.get(f"/api/documents/{signed['result_document_id']}").json()
    assert doc["kind"] == "ecg" and doc["status"] == "ready"

    # the printed QR code checks out publicly, and says so once the report is amended
    db = hdb()
    snap = db.scalars(
        select(EcgReviewVersion).where(EcgReviewVersion.document_id == signed["result_document_id"])
    ).one()
    db.close()
    from app.services import printing

    sig = printing.verify_sig(snap.id, "ecg")
    client.cookies.clear()
    ok = client.get(f"/api/verify/ecg/{snap.id}", params={"s": sig}).json()
    assert ok["valid"] and ok["number"] == rec["number"] and ok["doctor"] == "Cardio" and "Ravi" not in json.dumps(ok)
    assert client.get(f"/api/verify/ecg/{snap.id}", params={"s": "nope"}).status_code == 404

    login(client, "cardio@test.local", PW)
    r = client.post(
        f"/api/ecg/recordings/{rec['id']}/amend",
        json={"reason": "QT measured again", "password": PW, "edits": {"qt_ms": 400}},
    )
    assert r.status_code == 200, r.text
    amended = r.json()
    assert amended["result_document_id"] != signed["result_document_id"]
    old = client.get(f"/api/documents/{signed['result_document_id']}").json()
    assert old["is_active"] is False
    assert "Amended: QT measured again" in _pdf_text(client.get(f"/api/ecg/recordings/{rec['id']}/report.pdf").content)
    client.cookies.clear()
    later = client.get(f"/api/verify/ecg/{snap.id}", params={"s": sig}).json()
    assert later["status"] == "amended later" and not later["valid"]

    login(client)
    actions = [a["action"] for a in client.get("/api/audit", params={"limit": 80}).json()["items"]]
    for a in ("ecg.upload", "ecg.analyze", "ecg.review", "ecg.sign", "ecg.amend", "ecg.export"):
        assert a in actions, a


def test_holter_beats_relabel_counts_and_report(client):
    w = _world(client)
    login(client, "doc@test.local", PW)
    order = _order(client, w["pid"], q="Holter", reason="Palpitations")
    login(client, "tech@test.local", PW)
    r = _upload(client, w["pid"], strip_csv(), name="holter.csv")
    assert r.status_code == 201, r.text
    rec = r.json()
    assert rec["kind"] == "holter" and rec["number"].startswith("HOL-") and rec["order_id"] == order["id"]

    login(client, "cardio@test.local", PW)
    d = client.get(f"/api/ecg/recordings/{rec['id']}").json()
    assert d["status"] == "new" and d["duration_s"] == 60
    c = d["counts"]
    assert c["total"] > 50 and c["V"] > 0 and c["changed"] == 0
    win = client.get(f"/api/ecg/recordings/{rec['id']}/signal", params={"start": 10, "seconds": 10}).json()
    assert win["fs"] == 360 and win["total_s"] == 60 and win["beats"]
    beat = next(b for b in win["beats"] if b["class"] == "N")
    r = client.post(f"/api/ecg/recordings/{rec['id']}/beats", json={"time_s": beat["time_s"], "label": "V"})
    assert r.status_code == 200, r.text
    assert r.json()["counts"]["V"] == c["V"] + 1 and r.json()["counts"]["changed"] == 1
    ev = client.get(f"/api/ecg/recordings/{rec['id']}/events").json()
    assert ev["total"] == c["V"] + c["S"] + c["F"] + 1 and any(
        e["time_s"] == round(beat["time_s"], 3) for e in ev["events"]
    )
    bad = client.post(f"/api/ecg/recordings/{rec['id']}/beats", json={"time_s": 0.0001, "label": "V"})
    assert bad.status_code == 422
    # Round 1, BUG-007: the findings follow the relabelled count, in words that agree with it
    summary = client.get(f"/api/ecg/recordings/{rec['id']}").json()["summary"]
    v_line = next(f for f in summary["findings"] if f.startswith("Premature ventricular complexes"))
    assert v_line == f"Premature ventricular complexes: {c['V'] + 1} beat{'' if c['V'] + 1 == 1 else 's'}"
    r = client.post(f"/api/ecg/recordings/{rec['id']}/sign", json={"password": PW})
    assert r.status_code == 200, r.text
    text = _pdf_text(client.get(f"/api/ecg/recordings/{rec['id']}/report.pdf").content)
    assert "HOLTER ECG REPORT" in text and "1 beat was relabelled" in text
    hl7 = client.get(f"/api/ecg/recordings/{rec['id']}/hl7").content.decode()
    assert f"BEATS-V^Ventricular ectopic beats^L||{c['V'] + 1}|" in hl7
    login(client, "doc@test.local", PW)
    assert [i["ref_id"] for i in client.get("/api/inbox").json() if i["type"] == "result"] == [order["id"]]


def test_unreadable_wrong_leads_and_upload_by_mrn(client):
    w = _world(client)
    login(client, "cardio@test.local", PW)  # no order: the assigned technician does not see this patient
    r = _upload(client, w["pid"], b"hello, this is not an ECG")
    assert r.status_code == 422 and r.json()["code"] == "ecg_unreadable"
    x = FIX["ecg12"]
    two = w_.csv_file(x, 500, leads=("I", "II"))
    r = _upload(client, w["pid"], two)
    assert r.status_code == 422 and r.json()["code"] == "ecg_leads"
    # from the cart with no patient chosen: the EDF names the MRN
    edf = w_.edf_file(x, 500, patient="EC-1 M 01-JAN-1960 Ravi_Kumar")
    r = client.post("/api/ecg/recordings", files={"file": ("cart.edf", edf, "application/octet-stream")})
    assert r.status_code == 201, r.text
    assert r.json()["patient"]["id"] == w["pid"]
    edf2 = w_.edf_file(x[:, :4000], 500, patient="NOPE-9 M 01-JAN-1960 X")
    r = client.post("/api/ecg/recordings", files={"file": ("cart.edf", edf2, "application/octet-stream")})
    assert r.status_code == 422 and r.json()["code"] == "ecg_patient"


def test_critical_alert_reaches_inbox_and_is_acknowledged(client):
    from app.services import runtime_config

    w = _world(client)
    db = hdb()
    cfg = runtime_config.load(db)
    cfg.ecg.alert_levels = ["critical", "urgent", "routine", "normal"]  # alert on everything for the test
    runtime_config.save(db, cfg)
    db.close()
    login(client, "cardio@test.local", PW)  # no order: the assigned technician does not see this patient
    rec = _upload(client, w["pid"], ecg12_csv(), location="Ward 3").json()
    login(client, "doc@test.local", PW)
    items = [i for i in client.get("/api/inbox").json() if i["type"] == "ecg_alert"]
    assert len(items) == 1 and items[0]["ref_id"] == rec["id"] and "Ward 3" in items[0]["detail"]
    login(client, "cardio@test.local", PW)
    alerts = client.get("/api/ecg/alerts").json()
    assert [a["recording_id"] for a in alerts] == [rec["id"]]
    r = client.post(f"/api/ecg/alerts/{alerts[0]['id']}/ack")
    assert r.status_code == 200 and r.json()["alerts"][0]["acknowledged_by"] == "Cardio"
    assert client.get("/api/ecg/alerts").json() == []


def test_site_thresholds_must_be_signed_off_and_apply_to_this_hospital(client, tmp_path):
    import csv

    from app.services.ecg import engine
    from ecg_engine import siteconfig

    login(client)
    bad = client.post("/api/ecg/site-configs", files={"file": ("site.json", b"{}", "application/json")})
    assert bad.status_code == 422 and bad.json()["code"] == "site_config"
    empty = client.get("/api/ecg/site-configs").json()
    assert empty["configs"] == [] and "models_version" in empty["engine"]

    x = FIX["ecg12"]
    with open(tmp_path / "labels.csv", "w", newline="") as f:
        wr = csv.writer(f)
        wr.writerow(["file", "statements"])
        for i in range(8):
            (tmp_path / f"e{i}.csv").write_bytes(w_.csv_file(x * (0.8 + 0.05 * i), 500))
            wr.writerow([f"e{i}.csv", "AFIB;PVC" if i % 2 == 0 else "SR"])
    cfg, _rep = siteconfig.draft(tmp_path, tmp_path / "labels.csv", "main-site", min_positives=2, engine=engine.base())
    draft = client.post(
        "/api/ecg/site-configs", files={"file": ("site.json", json.dumps(cfg).encode(), "application/json")}
    )
    assert draft.status_code == 422 and "approved_by" in draft.json()["detail"]  # nobody signed it off
    cfg["approved_by"], cfg["approved_at"] = "Cardiology lead", "2026-12-01"
    raw = json.dumps(cfg).encode()
    r = client.post("/api/ecg/site-configs", files={"file": ("site.json", raw, "application/json")})
    assert r.status_code == 201, r.text
    assert (
        client.post("/api/ecg/site-configs", files={"file": ("site.json", raw, "application/json")}).status_code == 409
    )
    r = client.post(f"/api/ecg/site-configs/{r.json()['id']}/activate")
    assert r.status_code == 200 and r.json()["is_active"]
    db = hdb()
    try:
        e = engine.for_hospital(db)
        assert e is not engine.base() and e.info()["site_config"]["site_id"] == "main-site"
        assert "site_config" not in engine.base().info()  # the shared engine is unchanged
    finally:
        db.close()
    client.post("/api/ecg/site-configs/deactivate")
    db = hdb()
    try:
        assert engine.for_hospital(db) is engine.base()
    finally:
        db.close()


def test_ecg_recordings_are_per_hospital(client):
    from tests.test_isolation import PW_B, _as, _second_hospital

    w = _world(client)
    login(client, "cardio@test.local", PW)  # no order: the assigned technician does not see this patient
    rec = _upload(client, w["pid"], ecg12_csv()).json()
    _second_hospital()
    _as(client, "admin@city.local", PW_B)
    assert client.get(f"/api/ecg/recordings/{rec['id']}").status_code == 404
    assert client.get("/api/ecg/recordings").json()["recordings"] == []
    assert client.get("/api/ecg/alerts").json() == []
