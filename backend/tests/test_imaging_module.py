"""Imaging (M5): intake, modality detection, the AI draft and its guardrails, signing with the password, the signed
report reaching the ordering doctor and the assistant, amendments, reading instructions, scan chat and isolation."""

from __future__ import annotations

import io
import json

import numpy as np
import pypdfium2
from PIL import Image
from sqlalchemy import select

from app.core.config import PROJECT_ROOT
from app.models import User
from tests.conftest import create_patient, hdb, login, make_user

PW = "Password@123"
FILES = PROJECT_ROOT / "patient-files"
RADIOLOGIST = [
    "clinical.read",
    "clinical.write",
    "clinical.treating",
    "ai.use",
    "imaging.view",
    "imaging.upload",
    "imaging.report",
    "imaging.verify",
    "worklist.work",
    "results.verify",
]
NORMAL_CXR = {
    "image_quality": "diagnostic",
    "technique": "PA chest radiograph.",
    "findings": [
        {"area": "Lungs", "status": "normal", "text": "Both lung fields are clear."},
        {"area": "Heart", "status": "normal", "text": "Cardiac size is normal."},
    ],
    "impression": ["No active lung lesion."],
    "recommendation": "Nothing to worry about. Correlate clinically.",
    "red_flags": [],
    "measurements": [],
    "differentials": [],
    "comparison": None,
    "answers_question": "No cause for the cough is seen on this film.",
}


def _uid(email: str) -> str:
    db = hdb()
    try:
        return db.scalars(select(User.id).where(User.email == email)).one()
    finally:
        db.close()


def _xray_png(seed: int = 1) -> bytes:
    rng = np.random.default_rng(seed)
    arr = (np.linspace(30, 200, 512)[None, :] + rng.normal(0, 8, (512, 512))).clip(0, 255).astype("uint8")
    buf = io.BytesIO()
    Image.fromarray(arr).save(buf, format="PNG")
    return buf.getvalue()


def _events(text: str) -> list[tuple[str, dict]]:
    out = []
    for block in text.strip().split("\n\n"):
        lines = block.splitlines()
        ev = next(x[7:] for x in lines if x.startswith("event: "))
        out.append((ev, json.loads(next(x[6:] for x in lines if x.startswith("data: ")))))
    return out


def _world(client) -> dict:
    """OPD doctor, Radiology with its desk and a radiologist (custom Radiologist role), one patient."""
    for email, role in (
        ("doc@test.local", "clinician"),
        ("desk@test.local", "front_desk"),
        ("rad@test.local", "clinician"),
    ):
        make_user(email, role)
    login(client)
    w = {k: _uid(f"{k}@test.local") for k in ("doc", "desk", "rad")}
    w["radiology"] = client.post("/api/departments", json={"name": "Radiology", "kind": "radiology"}).json()["id"]
    role = client.post("/api/roles", json={"name": "Radiologist", "base_role": "clinician", "permissions": RADIOLOGIST})
    assert role.status_code == 201, role.text
    for who, body in (
        ("desk", {"scope": "assigned", "department_ids": [w["radiology"]]}),
        ("rad", {"department_ids": [w["radiology"]], "role_id": role.json()["id"], "registration_no": "KMC-1"}),
    ):
        r = client.patch(f"/api/users/{w[who]}", json=body)
        assert r.status_code == 200, r.text
    client.post("/api/order-catalogue/starter")
    w["pid"] = create_patient(client, mrn="IM-1", first="Ravi", last="Kumar")["id"]
    return w


def _upload(client, pid, files, **form):
    return client.post(f"/api/patients/{pid}/imaging", files=[("files", f) for f in files], data=form)


def test_chest_xray_from_order_to_signed_report_inbox_and_assistant(client, ai):
    """The M5 'done when': with the (fake) model, an uploaded chest X-ray for an ordered patient yields a structured
    draft, is signed by a radiologist, appears in the doctor's inbox and is cited by the assistant."""
    w = _world(client)
    ai["json"] = NORMAL_CXR
    login(client, "doc@test.local", PW)
    cxr = client.get("/api/order-catalogue", params={"q": "x-ray chest"}).json()["items"][0]
    order = client.post(
        f"/api/patients/{w['pid']}/orders", json={"catalogue_id": cxr["id"], "reason": "Cough for 3 weeks"}
    ).json()

    login(client, "desk@test.local", PW)
    r = _upload(client, w["pid"], [("cxr_pa.png", _xray_png(), "image/png")])
    assert r.status_code == 201, r.text
    study = r.json()
    assert study["order_id"] == order["id"]  # the one open X-ray order is linked by itself
    assert study["modality"] == "xray" and study["body_part"] == "Chest" and study["number"].startswith("IMG-")
    assert client.get(f"/api/imaging/studies/{study['id']}").status_code == 403  # the desk uploads, does not read
    # the AI draft was made after the upload, with the picture and the order's question
    call = ai["calls"][-1][-1]
    assert call.images and "Cough for 3 weeks" in call.content and "Plain radiograph" in call.content

    login(client, "doc@test.local", PW)
    d = client.get(f"/api/imaging/studies/{study['id']}").json()
    assert d["status"] == "draft_ready" and not d["can_report"] and not d["can_sign"]
    draft = d["reports"][-1]
    assert draft["source"] == "ai" and draft["status"] == "draft"
    assert [f["area"] for f in draft["findings"]] == ["Lungs", "Heart"]
    assert draft["impression"] == "No active lung lesion."
    assert "worry" not in (draft["recommendation"] or "")  # reassurance is taken out
    assert d["order"]["status"] == "in_progress"
    assert client.post(f"/api/imaging/studies/{study['id']}/sign", json={"password": PW}).status_code == 403
    assert not [i for i in client.get("/api/inbox").json() if i["type"] == "result"]

    login(client, "rad@test.local", PW)
    listed = client.get("/api/imaging/studies").json()
    assert [s["id"] for s in listed["studies"]] == [study["id"]]
    assert listed["counts"]["to_read"] == 1
    png = client.get(f"/api/imaging/images/{d['files'][0]['id']}/preview")
    assert png.status_code == 200 and png.content.startswith(b"\x89PNG")
    enhanced = client.get(f"/api/imaging/images/{d['files'][0]['id']}/preview", params={"enhanced": True})
    assert enhanced.status_code == 200 and enhanced.content != png.content
    body = {
        "technique": "PA chest radiograph.",
        "findings": [{"area": "Lungs", "status": "normal", "text": "Both lung fields are clear. No consolidation."}],
        "impression": "No active lung lesion.\nHeart size normal.",
        "answers_question": "No cause for the cough is seen.",
    }
    r = client.put(f"/api/imaging/studies/{study['id']}/draft", json=body)
    assert r.status_code == 200, r.text
    assert [(x["version"], x["source"]) for x in r.json()["reports"]] == [(1, "ai"), (2, "person")]
    client.put(f"/api/imaging/studies/{study['id']}/draft", json=body)  # saving again updates version 2
    assert len(client.get(f"/api/imaging/studies/{study['id']}").json()["reports"]) == 2
    r = client.post(f"/api/imaging/studies/{study['id']}/sign", json={"password": "wrong"})
    assert r.status_code == 403 and r.json()["code"] == "bad_password"
    r = client.post(f"/api/imaging/studies/{study['id']}/sign", json={"password": PW})
    assert r.status_code == 200, r.text
    signed = r.json()
    assert signed["status"] == "signed" and signed["reports"][-1]["status"] == "signed"
    assert signed["order"]["status"] == "verified" and signed["result_document_id"]
    pdf = client.get(f"/api/imaging/studies/{study['id']}/report.pdf")
    doc = pypdfium2.PdfDocument(pdf.content)
    text = "\n".join(doc[i].get_textpage().get_text_range() for i in range(len(doc)))
    doc.close()
    assert "RADIOLOGY REPORT" in text and "No active lung lesion" in text and study["number"] in text
    assert "Rad" in text and "Cough for 3 weeks" in text
    assert client.put(f"/api/imaging/studies/{study['id']}/draft", json=body).status_code == 409

    login(client, "doc@test.local", PW)
    results = [i for i in client.get("/api/inbox").json() if i["type"] == "result"]
    assert [i["ref_id"] for i in results] == [order["id"]] and "Radiology" in results[0]["detail"]
    report_doc = client.get(f"/api/documents/{signed['result_document_id']}").json()
    assert report_doc["status"] == "ready" and report_doc["kind"] == "imaging"

    conv = client.post("/api/conversations", json={"patient_id": w["pid"]}).json()
    r = client.post(f"/api/conversations/{conv['id']}/messages", json={"content": "What did the chest X-ray show?"})
    done = _events(r.text)[-1][1]
    cited = [c for c in done["citations"] if c.get("cited") and c["label"].startswith("P")]
    assert any("X-ray chest" in c["document_title"] for c in cited), done["citations"]

    login(client)
    actions = [a["action"] for a in client.get("/api/audit", params={"limit": 80}).json()["items"]]
    for a in ("imaging.upload", "ai.imaging_draft", "imaging.edit", "imaging.sign"):
        assert a in actions, a


def test_dicom_detection_mismatch_and_identity_warning(client, ai):
    w = _world(client)
    ai["json"] = NORMAL_CXR
    ct = next(FILES.glob("15 */Radiology/*.dcm")).read_bytes()
    login(client, "rad@test.local", PW)
    r = _upload(client, w["pid"], [("scan.dcm", ct, "application/dicom")], modality="xray", analyze="false")
    assert r.status_code == 201, r.text
    s = r.json()
    assert s["modality"] == "xray" and s["status"] == "uploaded"  # the person's choice stands, with an alert
    d = client.get(f"/api/imaging/studies/{s['id']}").json()
    kinds = {a["kind"] for a in d["alerts"]}
    assert {"modality", "identity"} <= kinds
    assert d["dicom"]["Modality"] == "CT" and "PatientName" not in d["dicom"]
    f = d["files"][0]
    assert f["kind"] == "dicom" and f["preview"]
    assert client.get(f"/api/imaging/images/{f['id']}/preview").content.startswith(b"\x89PNG")
    assert client.get(f"/api/imaging/images/{f['id']}/preview", params={"frame": 99}).status_code == 404
    assert client.get(f"/api/imaging/images/{f['id']}/original").content == ct
    # the same file again is refused; without a declared modality the header decides
    assert _upload(client, w["pid"], [("again.dcm", ct, "application/dicom")]).status_code == 409
    login(client)
    p2 = create_patient(client, mrn="IM-2", first="Suresh", last="Reddy")["id"]
    s2 = _upload(client, p2, [("ct.dcm", ct, "application/dicom")], analyze="false").json()
    assert (s2["modality"], s2["body_part"], s2["discipline"]) == ("ct", "Brain", "radiology")
    d2 = client.get(f"/api/imaging/studies/{s2['id']}").json()
    assert not d2["alerts"] and d2["detection"]["modality"]["source"] == "dicom"


def test_guardrails_raise_alerts_that_must_be_seen_before_signing(client, ai):
    w = _world(client)
    ai["json"] = {
        **NORMAL_CXR,
        "findings": [
            {"area": "Pleura", "status": "abnormal", "text": "Right apical pneumothorax with a 2 cm rim."},
            {"area": "Lungs", "status": "abnormal", "text": "Right lower zone consolidation."},
        ],
        "impression": ["Left lower lobe consolidation."],
        "technique": "PA chest radiograph; attenuation is increased on the right.",
    }
    login(client, "rad@test.local", PW)
    s = _upload(client, w["pid"], [("cxr.png", _xray_png(2), "image/png")], title="X-ray chest").json()
    d = client.get(f"/api/imaging/studies/{s['id']}").json()
    assert d["has_red_flag"] and d["has_discrepancy"]
    kinds = {a["kind"] for a in d["alerts"]}
    assert {"critical", "laterality", "dropped_finding", "terminology"} <= kinds
    flags = d["reports"][-1]["red_flags"]
    assert any(f["flag"] == "Pneumothorax" and f["severity"] == "critical" for f in flags)

    r = client.post(f"/api/imaging/studies/{s['id']}/sign", json={"password": PW})
    assert r.status_code == 409 and r.json()["code"] == "critical_alerts"
    for a in d["alerts"]:
        if a["severity"] == "critical":
            assert client.post(f"/api/imaging/alerts/{a['id']}/ack").status_code == 200
    # without an order the signed report waits in the record for a doctor to review
    r = client.post(f"/api/imaging/studies/{s['id']}/sign", json={"password": PW})
    assert r.status_code == 200, r.text
    assert r.json()["order"] is None and r.json()["result_document_id"]


def test_amend_after_signing_and_verification_link(client, ai):
    w = _world(client)
    ai["json"] = NORMAL_CXR
    login(client, "doc@test.local", PW)
    order = client.post(
        f"/api/patients/{w['pid']}/orders", json={"test_name": "X-ray chest PA", "reason": "Fever"}
    ).json()
    login(client, "rad@test.local", PW)
    s = _upload(client, w["pid"], [("c.png", _xray_png(3), "image/png")], order_id=order["id"]).json()
    first = client.post(f"/api/imaging/studies/{s['id']}/sign", json={"password": PW}).json()
    old_doc = first["result_document_id"]
    login(client, "doc@test.local", PW)
    client.post(f"/api/orders/{order['id']}/reviewed", json={"note": "Seen"})

    login(client, "rad@test.local", PW)
    base = {
        "findings": [{"area": "Lungs", "text": "Small left basal opacity."}],
        "impression": "Possible early left basal infection.",
    }
    assert (
        client.post(f"/api/imaging/studies/{s['id']}/amend", json={**base, "reason": "x", "password": PW}).status_code
        == 422
    )
    r = client.post(
        f"/api/imaging/studies/{s['id']}/amend", json={**base, "reason": "Basal opacity missed", "password": "no"}
    )
    assert r.status_code == 403
    r = client.post(
        f"/api/imaging/studies/{s['id']}/amend", json={**base, "reason": "Basal opacity missed", "password": PW}
    )
    assert r.status_code == 200, r.text
    d = r.json()
    assert [(x["version"], x["status"]) for x in d["reports"]] == [(1, "superseded"), (2, "signed")]
    assert d["reports"][-1]["amend_reason"] == "Basal opacity missed"
    assert d["result_document_id"] != old_doc and d["order"]["status"] == "verified"  # back in the doctor's inbox
    login(client, "doc@test.local", PW)
    assert not client.get(f"/api/documents/{old_doc}").json()["is_active"]
    assert [i["ref_id"] for i in client.get("/api/inbox").json() if i["type"] == "result"] == [order["id"]]
    # a public check of the printed QR code
    db = hdb()
    from app.models import ImagingReport
    from app.services import printing

    rep = db.scalars(select(ImagingReport).where(ImagingReport.study_id == s["id"], ImagingReport.version == 1)).one()
    db.close()
    v = client.get(f"/api/verify/imaging/{rep.id}", params={"s": printing.verify_sig(rep.id, "imaging")}).json()
    assert v["valid"] is False and v["status"] == "amended later"
    assert client.get(f"/api/verify/imaging/{rep.id}", params={"s": "bad"}).status_code == 404


def test_reading_instructions_extend_and_replace(client, ai):
    w = _world(client)
    ai["json"] = NORMAL_CXR
    assert (
        client.post(
            "/api/imaging-prompts", json={"discipline": "radiology", "modality": "zz", "instructions": "x" * 20}
        ).status_code
        == 422
    )
    ext = client.post(
        "/api/imaging-prompts",
        json={"discipline": "radiology", "modality": "xray", "instructions": "Always comment on the tube positions."},
    ).json()
    pv = client.get("/api/imaging-prompts/preview", params={"modality": "xray"}).json()
    assert "Plain radiograph" in pv["text"] and "tube positions" in pv["text"] and pv["used"] == [ext["id"]]
    rep = client.post(
        "/api/imaging-prompts",
        json={
            "discipline": "radiology",
            "department_id": w["radiology"],
            "mode": "replace",
            "instructions": "Our own chest protocol.",
        },
    ).json()
    login(client, "rad@test.local", PW)
    assert client.get("/api/imaging-prompts").status_code == 403
    _upload(client, w["pid"], [("cxr.png", _xray_png(4), "image/png")], title="Chest X-ray")
    prompt = ai["calls"][-1][-1].content
    assert "Our own chest protocol." in prompt and "Plain radiograph" not in prompt and "tube positions" in prompt
    login(client)
    assert client.delete(f"/api/imaging-prompts/{rep['id']}").status_code == 204


def test_scan_chat_cites_the_study(client, ai):
    w = _world(client)
    ai["json"] = NORMAL_CXR
    login(client, "rad@test.local", PW)
    s = _upload(client, w["pid"], [("cxr.png", _xray_png(5), "image/png")], title="X-ray chest").json()
    ai["reply"] = "The costophrenic angles look clear [I] and the draft agrees [S]. Prior CT showed a nodule [P99]."
    r = client.post(f"/api/imaging/studies/{s['id']}/chat", json={"content": "Any effusion?"})
    events = _events(r.text)
    done = events[-1][1]
    assert events[-1][0] == "done", events
    assert "[P99]" not in done["content"] and "[I]" in done["content"]
    assert {c["label"] for c in done["citations"] if c["cited"]} == {"I", "S"}
    assert ai["calls"][-1][-1].images  # the model saw the picture
    hist = client.get(f"/api/imaging/studies/{s['id']}/chat").json()
    assert [m["role"] for m in hist["messages"]] == ["user", "assistant"]
    assert all(c["id"] != hist["conversation_id"] for c in client.get("/api/conversations").json())


def test_ai_consent_and_scope(client, ai):
    w = _world(client)
    ai["json"] = NORMAL_CXR
    assert client.put("/api/settings/consent", json={"require_for_ai": True}).status_code == 200
    other = client.post("/api/departments", json={"name": "Cardiology", "kind": "cardiology"}).json()["id"]
    make_user("cdesk@test.local", "front_desk")
    r = client.patch(f"/api/users/{_uid('cdesk@test.local')}", json={"scope": "assigned", "department_ids": [other]})
    assert r.status_code == 200
    login(client, "rad@test.local", PW)
    s = _upload(client, w["pid"], [("cxr.png", _xray_png(6), "image/png")], title="X-ray chest").json()
    assert s["status"] == "uploaded" and "calls" not in ai  # no consent: no AI
    r = client.post(f"/api/imaging/studies/{s['id']}/analyze")
    assert r.status_code == 403
    r = client.post(f"/api/imaging/studies/{s['id']}/chat", json={"content": "?"})
    assert r.status_code == 403
    # a desk of another department does not see the patient's study at all
    login(client, "cdesk@test.local", PW)
    assert (
        client.post(
            f"/api/imaging/studies/{s['id']}/files", files=[("files", ("x.png", _xray_png(7), "image/png"))]
        ).status_code
        == 404
    )
    # the uploader may delete an unsigned study
    login(client, "rad@test.local", PW)
    assert client.delete(f"/api/imaging/studies/{s['id']}").status_code == 204
    assert client.get(f"/api/patients/{w['pid']}/imaging").json() == []


def test_clinic_without_a_radiology_department(client, ai):
    """A small clinic with no radiology department: the order has no department, the study none either, and any
    doctor given the signing permission reads and signs it; the result still reaches the ordering doctor."""
    ai["json"] = NORMAL_CXR
    make_user("solo@test.local", "clinician")
    login(client)
    role = client.post(
        "/api/roles", json={"name": "Doctor who reads scans", "base_role": "clinician", "permissions": RADIOLOGIST}
    )
    client.patch(f"/api/users/{_uid('solo@test.local')}", json={"role_id": role.json()["id"]})
    pid = create_patient(client, mrn="SOLO-1", first="Meena", last="Rao")["id"]
    login(client, "solo@test.local", PW)
    order = client.post(f"/api/patients/{pid}/orders", json={"test_name": "X-ray chest PA", "reason": "Cough"}).json()
    assert order["department"] is None
    s = _upload(client, pid, [("cxr.png", _xray_png(8), "image/png")]).json()
    assert s["order_id"] == order["id"] and s["department_id"] is None
    d = client.get(f"/api/imaging/studies/{s['id']}").json()
    assert d["status"] == "draft_ready" and d["can_report"] and d["can_sign"]
    r = client.post(f"/api/imaging/studies/{s['id']}/sign", json={"password": PW})
    assert r.status_code == 200 and r.json()["order"]["status"] == "verified"
    assert [i["ref_id"] for i in client.get("/api/inbox").json() if i["type"] == "result"] == [order["id"]]


def test_outside_report_answers_the_order_in_a_clinic_without_radiology(client):
    """No radiology here: the slip sends the patient to any centre; the report they bring back, uploaded at the desk,
    answers the order by itself and reaches the doctor's inbox."""
    from tests.pdfutil import lines_pdf

    make_user("doc@test.local", "clinician")
    make_user("desk@test.local", "front_desk")
    login(client)
    pid = create_patient(client, mrn="OUT-1", first="Meena", last="Rao")["id"]
    login(client, "doc@test.local", PW)
    order = client.post(f"/api/patients/{pid}/orders", json={"test_name": "X-ray chest PA", "reason": "Cough"}).json()
    slip = pypdfium2.PdfDocument(client.get(f"/api/orders/{order['id']}/slip").content)
    text = slip[0].get_textpage().get_text_range()
    slip.close()
    assert "Any diagnostic centre" in text

    login(client, "desk@test.local", PW)
    report = lines_pdf(["CITY DIAGNOSTICS", "X-RAY CHEST PA VIEW", "Patient: Meena Rao", "Impression: normal study."])
    r = client.post(f"/api/patients/{pid}/documents", files={"file": ("xray.pdf", report, "application/pdf")})
    assert r.status_code == 201, r.text
    login(client, "doc@test.local", PW)
    results = [i for i in client.get("/api/inbox").json() if i["type"] == "result"]
    assert [i["ref_id"] for i in results] == [order["id"]]


def test_doctors_may_sign_their_own_scans_when_the_hospital_allows_it(client, ai):
    """Clinics without a radiologist (Settings → Imaging): the ordering doctor edits and signs; others still cannot."""
    from app.services import runtime_config

    w = _world(client)
    make_user("other@test.local", "clinician")
    ai["json"] = NORMAL_CXR
    login(client, "doc@test.local", PW)
    cxr = client.get("/api/order-catalogue", params={"q": "x-ray chest"}).json()["items"][0]
    client.post(f"/api/patients/{w['pid']}/orders", json={"catalogue_id": cxr["id"], "reason": "Cough"})
    sid = _upload(client, w["pid"], [("cxr.png", _xray_png(), "image/png")]).json()["id"]
    d = client.get(f"/api/imaging/studies/{sid}").json()
    assert not d["can_report"] and not d["can_sign"]  # off by default
    assert client.post(f"/api/imaging/studies/{sid}/sign", json={"password": PW}).status_code == 403

    db = hdb()
    cfg = runtime_config.load(db)
    cfg.imaging.doctors_may_sign = True
    runtime_config.save(db, cfg)
    db.close()
    d = client.get(f"/api/imaging/studies/{sid}").json()
    assert d["can_report"] and d["can_sign"]
    login(client, "other@test.local", PW)  # not their scan
    d = client.get(f"/api/imaging/studies/{sid}").json()
    assert not d["can_sign"]
    assert client.post(f"/api/imaging/studies/{sid}/sign", json={"password": PW}).status_code == 403

    login(client, "doc@test.local", PW)
    r = client.post(f"/api/imaging/studies/{sid}/sign", json={"password": PW})
    assert r.status_code == 200, r.text
    pdf = pypdfium2.PdfDocument(client.get(f"/api/imaging/studies/{sid}/report.pdf").content)
    text = "\n".join(pdf[i].get_textpage().get_text_range() for i in range(len(pdf)))
    pdf.close()
    assert "Reported by the treating doctor" in " ".join(text.split())
