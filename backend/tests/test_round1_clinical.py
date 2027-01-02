"""Round 1 manual testing (docs/ROUND1_FIXES.md), group B: clinical correctness."""

from __future__ import annotations

from tests.conftest import create_patient, login, make_user, upload
from tests.pdfutil import lines_pdf

PW = "Password@123"


def _obs(c, pid, name, value, unit, when, **extra):
    r = c.post(
        f"/api/patients/{pid}/observations",
        json={"name": name, "value_num": value, "unit": unit, "observed_at": when, **extra},
    )
    assert r.status_code == 201, r.text


def _check(c, pid, drug, dose="1 tab", frequency="BD"):
    r = c.post(
        "/api/prescriptions/check",
        json={"patient_id": pid, "items": [{"drug": drug, "dose": dose, "frequency": frequency}]},
    )
    assert r.status_code == 200, r.text
    return r.json()


def test_a_brief_made_before_the_patient_refused_ai_is_no_longer_shown(client, ai):
    """BUG-001: after a refusal the old AI brief still appeared on the chart."""
    make_user("doc@test.local", "clinician")
    login(client)
    pid = create_patient(client, mrn="R1-B1")["id"]
    login(client, "doc@test.local", PW)
    ai["json"] = {"headline": "x", "since_last_visit": [], "ask_about": [], "watch_outs": [], "consider_today": []}
    assert client.post(f"/api/patients/{pid}/previsit/brief").status_code == 200
    assert client.get(f"/api/patients/{pid}/previsit").json()["brief"] is not None
    login(client)
    client.put("/api/settings/consent", json={"require_for_ai": True})
    client.post(f"/api/patients/{pid}/consent", json={"purposes": ["ai"], "decision": "refused", "method": "verbal"})
    login(client, "doc@test.local", PW)
    pre = client.get(f"/api/patients/{pid}/previsit").json()
    assert pre["brief"] is None and pre["ai_allowed"] is False and pre["facts"]  # the record's facts stay
    assert client.post(f"/api/patients/{pid}/previsit/brief").status_code == 403


def test_kidney_results_that_disagree_are_named_and_the_lower_is_used(admin):
    """BUG-012: a manual creatinine of 0.9 (Dec) silently replaced the lab's eGFR 36 (Oct) and hid the kidney warning."""
    pid = create_patient(admin, mrn="R1-B2", first="Kavita", last="Joshi", date_of_birth="1965-01-30")["id"]
    _obs(admin, pid, "Creatinine", 1.62, "mg/dL", "2026-10-12T09:00:00")
    _obs(admin, pid, "eGFR", 36, "mL/min/1.73 m²", "2026-10-12T09:00:00", code="egfr")
    _obs(admin, pid, "Creatinine", 0.9, "mg/dL", "2026-12-21T09:00:00")
    r = _check(admin, pid, "Glycomet 1000", frequency="BD")
    egfr = r["patient"]["egfr"]
    assert egfr["value"] == 36 and egfr["date"] == "2026-10-12"  # the lower, safer value
    assert r["patient"]["egfr_conflict"] and "disagrees" in r["patient"]["egfr_conflict"]
    titles = [f["title"] for f in r["items"][0]["findings"]]
    assert any("Kidney results disagree" in t for t in titles), titles
    assert any("Kidney" in t and "disagree" not in t for t in titles), titles  # the metformin kidney rule fires again
    assert r["status"] != "ok"


def test_a_newer_creatinine_alone_still_gives_a_calculated_egfr_with_its_source(admin):
    pid = create_patient(admin, mrn="R1-B3", first="Ravi", last="Rao", date_of_birth="1970-01-01", sex="male")["id"]
    _obs(admin, pid, "Creatinine", 1.0, "mg/dL", "2026-12-21T09:00:00")
    egfr = _check(admin, pid, "Glycomet 500")["patient"]["egfr"]
    assert (
        egfr["source"].startswith("calculated") and "entered by hand" in egfr["source"] and egfr["date"] == "2026-12-21"
    )


def test_raised_liver_enzymes_without_a_liver_diagnosis_caution_a_liver_toxic_medicine(admin):
    """T-RX-10: ALT 128 and AST 104 with no liver problem on the list gave no warning for nimesulide."""
    pid = create_patient(admin, mrn="R1-B4", first="Abdul", last="Shaikh", date_of_birth="1971-01-01", sex="male")["id"]
    _obs(admin, pid, "ALT", 128, "U/L", "2026-12-01T09:00:00", code="alt", ref_high=56)
    _obs(admin, pid, "AST", 104, "U/L", "2026-12-01T09:00:00", code="ast", ref_high=40)
    r = _check(admin, pid, "Nise 100")
    titles = [f["title"] for f in r["items"][0]["findings"]]
    assert any("Liver enzymes raised" in t for t in titles), titles
    assert r["items"][0]["status"] in ("warning", "critical")


def test_one_test_in_two_units_is_one_line_in_one_unit(admin):
    """D-23: creatinine in µmol/L was plotted as if it were mg/dL."""
    pid = create_patient(admin, mrn="R1-B5")["id"]
    _obs(admin, pid, "Creatinine", 1.2, "mg/dL", "2026-10-01T09:00:00", code="creatinine")
    _obs(admin, pid, "Creatinine", 106, "µmol/L", "2026-12-01T09:00:00", code="creatinine")
    _obs(admin, pid, "Odd marker", 5, "units/A", "2026-10-01T09:00:00", code="oddmark")
    _obs(admin, pid, "Odd marker", 7, "units/B", "2026-12-01T09:00:00", code="oddmark")
    series = {s["name"]: s for s in admin.get(f"/api/patients/{pid}/trends").json()}
    cr = series["Creatinine"]
    assert cr["unit"] == "mg/dL" and [p["value"] for p in cr["points"]] == [1.2, 1.2]
    assert cr["points"][1]["as_reported"] == "106 µmol/L" and cr["change"] == 0
    assert "Odd marker" in series and "Odd marker (units/B)" in series  # unknown units are never mixed


def test_dates_that_cannot_be_true_are_refused(admin):
    """D-02 (future birth date accepted) and D-24 (future report date accepted)."""
    r = admin.post("/api/patients", json={"first_name": "Fu", "last_name": "Ture", "date_of_birth": "2999-01-01"})
    assert r.status_code == 422 and "future" in r.text
    pid = create_patient(admin, mrn="R1-B6")["id"]
    assert admin.patch(f"/api/patients/{pid}", json={"date_of_birth": "2999-01-01"}).status_code == 422
    pdf = lines_pdf(["LAB REPORT", "Patient: Alice Tester  MRN R1-B6", "Haemoglobin 12.9 g/dL"])
    r = admin.post(
        f"/api/patients/{pid}/documents",
        files={"file": ("lab.pdf", pdf, "application/pdf")},
        data={"document_date": "2999-01-01"},
    )
    assert r.status_code == 422 and "future" in r.text


def test_the_same_file_in_two_charts_is_held_for_review(admin):
    """D-25: one report file was filed for two different patients without a word."""
    a = create_patient(admin, mrn="R1-B7", first="Asha", last="One")["id"]
    b = create_patient(admin, mrn="R1-B8", first="Beena", last="Two")["id"]
    pdf = lines_pdf(["ULTRASOUND ABDOMEN", "Liver normal in size."])  # names nobody: identity cannot decide
    first = upload(admin, a, pdf, "usg.pdf").json()
    second = upload(admin, b, pdf, "usg.pdf").json()
    doc = admin.get(f"/api/documents/{second['id']}").json()
    assert doc["identity_status"] == "mismatch" and "R1-B7" in (doc["identity_detail"] or "")
    assert admin.get(f"/api/documents/{first['id']}").json()["identity_status"] != "mismatch"


def test_vitals_that_cannot_be_true_are_refused_and_kept_readable(admin):
    """T-RX-01 ('abc' kept as a blood pressure) and T-PAT-07."""
    pid = create_patient(admin, mrn="R1-B9")["id"]
    enc = admin.post(f"/api/patients/{pid}/consultations", json={}).json()
    bad = admin.patch(f"/api/consultations/{enc['id']}", json={"vitals": {"bp": "abc"}})
    assert bad.status_code == 422 and "systolic/diastolic" in bad.text
    assert admin.patch(f"/api/consultations/{enc['id']}", json={"vitals": {"spo2": "140"}}).status_code == 422
    ok = admin.patch(
        f"/api/consultations/{enc['id']}", json={"vitals": {"bp": "120 / 80", "spo2": "40", "temp_f": "", "hr": "96"}}
    )
    assert ok.status_code == 200, ok.text
    assert ok.json()["vitals"] == {"bp": "120/80", "spo2": 40, "hr": 96}  # a very low SpO₂ is possible: kept
    r = admin.post(f"/api/patients/{pid}/encounters", json={"reason": "Check", "vitals": {"bp": "abc"}})
    assert r.status_code == 422


def test_units_are_read_whole_and_abbreviations_are_not_units():
    """BUG-013: 'mL/min/1.73' lost its m², and 'SGPT (ALT)' gave ALT a unit of 'ALT'."""
    from app.ingestion import labs

    text = "eGFR (CKD-EPI 2021): 36 mL/min/1.73 m² Low\nSGPT (ALT) | 34 | U/L | 7-56\nSerum Creatinine (mg/dL) | 1.62 | H | 0.5-1.1"
    got = {o.code: o.unit for o in labs.extract([{"text": text, "page": 1}])}
    assert got["egfr"] == "mL/min/1.73 m²" and got["alt"] == "U/L" and got["creatinine"] == "mg/dL"


def test_each_medicine_gets_its_own_reason_not_the_whole_diagnosis_list():
    """T-PAT-06: four medicines all showed 'Type 2 diabetes; Essential hypertension'."""
    from app.formulary.catalog import load
    from app.services.consult import indication_for

    fm = load("IN")
    dx = "Type 2 diabetes mellitus; Essential hypertension"
    assert indication_for(fm, "Glycomet-GP 1", dx) == "Type 2 diabetes mellitus"
    assert indication_for(fm, "Telma 40", dx) == "Essential hypertension"
    assert indication_for(fm, "Pan 40", dx) is None  # cannot be told: left blank, not guessed
    assert indication_for(fm, "Pan 40", "Acute gastritis") == "Acute gastritis"


def test_a_referral_letter_lists_recent_investigations(admin):
    """T-LET-01: 'Investigations done' was left blank."""
    pid = create_patient(admin, mrn="R1-B10", first="Kavita", last="Joshi", date_of_birth="1965-01-30")["id"]
    _obs(admin, pid, "HbA1c", 8.4, "%", "2026-12-01T09:00:00", code="hba1c", ref_high=5.7)
    r = admin.post(f"/api/patients/{pid}/letters", json={"kind": "referral"})
    assert r.status_code in (200, 201), r.text
    letter = r.json()
    assert "HbA1c 8.4 %" in letter["fields"]["investigations"]


def test_patients_are_found_by_phone_however_it_is_written(admin):
    """BUG-002: searching 9820199442 found nobody."""
    create_patient(admin, mrn="R1-C1", first="Rajesh", last="Sharma", phone="+91 98201 99442")
    for q in ("9820199442", "98201 99442", "+91-9820199442", "99442"):
        names = [p["full_name"] for p in admin.get("/api/patients", params={"q": q}).json()]
        assert "Rajesh Sharma" in names, q
    assert admin.get("/api/patients", params={"q": "1234567"}).json() == []


def test_a_test_message_appears_in_the_outbox(admin):
    """BUG-015: the toast said 'written to the outbox' but the outbox stayed the same."""
    before = admin.get("/api/settings/messaging/outbox").json()
    r = admin.post("/api/settings/messaging/test", json={"to": "9820199442", "overrides": {"provider": "log"}})
    assert r.status_code == 200 and r.json()["ok"] is True, r.text
    after = admin.get("/api/settings/messaging/outbox").json()
    assert len(after) == len(before) + 1 and after[0]["event"] == "test" and after[0]["to"].endswith("9442")


def test_consent_expires_after_the_hospitals_validity(admin):
    """BUG-003: there was no way to make an agreement expire."""
    from datetime import timedelta

    from app.db import utcnow
    from app.models import Consent
    from tests.conftest import hdb

    pid = create_patient(admin, mrn="R1-C2")["id"]
    assert admin.put("/api/settings/consent", json={"require_for_ai": True, "valid_days": 365}).status_code == 200
    admin.post(
        f"/api/patients/{pid}/consent",
        json={"purposes": ["ai"], "decision": "given", "method": "verbal", "witness": "Sister Anu"},
    )
    assert admin.get(f"/api/patients/{pid}/consent").json()["ai"] == "given"
    db = hdb()
    for c in db.query(Consent).filter(Consent.patient_id == pid):
        c.created_at = utcnow() - timedelta(days=400)
    db.commit()
    db.close()
    st = admin.get(f"/api/patients/{pid}/consent").json()
    assert st["ai"] == "expired" and st["ai_allowed"] is False
    assert admin.post(f"/api/patients/{pid}/previsit/brief").status_code == 403


def test_citation_share_counts_citations_after_the_full_stop():
    """BUG-006: '0% cited' next to '4 cited' when each bullet ended '… . [K1]'."""
    from app.clinical.citations import coverage

    assert (
        coverage("- HbA1c target is below 7 percent for most adults. [K1]\n- Check kidney function every year. [K2]")
        == 1.0
    )


def test_ecg_csv_from_excel_in_other_regions_is_read():
    """'ECG fails to load data in CSV': semicolons with decimal commas and 'Time_ms' columns were refused."""
    from pathlib import Path

    from app.services.ecg.engine import base

    raw = next(
        Path(__file__).resolve().parents[2].glob("patient-files/15 - */ECG & cardiology/*signal.csv")
    ).read_bytes()
    eng = base()
    assert eng.read_file(raw.replace(b",", b";").replace(b".", b",")).fs == 250
    body = raw.split(b"\n", 1)[1].split(b"\n")
    timed = b"\n".join([b"Time_ms," + body[0]] + [f"{i * 4},".encode() + row for i, row in enumerate(body[1:]) if row])
    assert round(eng.read_file(timed).fs) == 250


def test_a_visit_started_by_mistake_can_be_cancelled(admin):
    """D-12: there was no way to cancel a consultation."""
    pid = create_patient(admin, mrn="R1-C3")["id"]
    enc = admin.post(f"/api/patients/{pid}/consultations", json={}).json()
    admin.post(f"/api/consultations/{enc['id']}/prescription")
    assert admin.post(f"/api/consultations/{enc['id']}/cancel", json={"reason": ""}).status_code == 422
    r = admin.post(f"/api/consultations/{enc['id']}/cancel", json={"reason": "Wrong patient opened"})
    assert r.status_code == 200, r.text
    assert admin.get(f"/api/consultations/{enc['id']}").json()["encounter"]["status"] == "cancelled"
    assert admin.post(f"/api/consultations/{enc['id']}/cancel", json={"reason": "again"}).status_code == 409


def test_a_backup_cut_off_by_a_restart_does_not_block_the_next(admin, tmp_path, monkeypatch):
    """D-44: after a restart during a backup, backups kept failing ('already running')."""
    from app.services import backup

    monkeypatch.setattr(backup, "directory", lambda: tmp_path)
    (tmp_path / ".lock").write_text("999999", encoding="utf-8")  # a process that no longer exists
    (tmp_path / "medai-bak-old").mkdir()
    import os
    import time

    os.utime(tmp_path / "medai-bak-old", (time.time() - 3600, time.time() - 3600))
    lock = backup._lock()
    assert lock.read_text(encoding="utf-8") == str(os.getpid())
    assert not (tmp_path / "medai-bak-old").exists()


def test_front_desk_prints_the_finalised_prescription_of_a_visit(admin, client):
    """Docx: the day list's button should print the prescription written in the consultation."""
    pid = create_patient(admin, mrn="R1-RX")["id"]
    appt = admin.post("/api/appointments", json={"patient_id": pid, "arrive": True}).json()
    enc = admin.post(f"/api/patients/{pid}/consultations", json={"appointment_id": appt["id"]}).json()
    rx = admin.post(f"/api/consultations/{enc['id']}/prescription").json()
    admin.put(
        f"/api/prescriptions/{rx['id']}",
        json={"items": [{"drug": "Paracetamol 500", "dose": "1 tab", "frequency": "TDS"}]},
    )
    make_user("desk-rx@test.local", "front_desk")
    login(client, "desk-rx@test.local", "Password@123")
    assert client.get(f"/api/appointments/{appt['id']}/prescription.pdf").status_code == 404  # still a draft
    login(client)
    assert client.post(f"/api/prescriptions/{rx['id']}/finalize", json={}).status_code == 200
    day = [a for a in client.get("/api/appointments").json() if a["id"] == appt["id"]]
    assert day and day[0]["has_prescription"] is True
    login(client, "desk-rx@test.local", "Password@123")
    r = client.get(f"/api/appointments/{appt['id']}/prescription.pdf")
    assert r.status_code == 200 and r.content[:4] == b"%PDF"
    assert client.get(f"/api/prescriptions/{rx['id']}/pdf").status_code == 403  # the chart's own route stays clinical


def _ct_slice() -> bytes:
    import io

    import numpy as np
    from pydicom.dataset import FileDataset, FileMetaDataset
    from pydicom.uid import ExplicitVRLittleEndian, generate_uid

    meta = FileMetaDataset()
    meta.MediaStorageSOPClassUID = "1.2.840.10008.5.1.4.1.1.2"
    meta.MediaStorageSOPInstanceUID = generate_uid()
    meta.TransferSyntaxUID = ExplicitVRLittleEndian
    ds = FileDataset("ct.dcm", {}, file_meta=meta, preamble=b"\0" * 128)
    ds.Modality, ds.Rows, ds.Columns = "CT", 64, 64
    ds.SamplesPerPixel, ds.PhotometricInterpretation = 1, "MONOCHROME2"
    ds.BitsAllocated, ds.BitsStored, ds.HighBit, ds.PixelRepresentation = 16, 16, 15, 1
    ds.RescaleSlope, ds.RescaleIntercept = 1, -1024
    hu = np.full((64, 64), -1000, dtype=np.int16)  # air
    hu[:, 21:42] = 40  # soft tissue
    hu[:, 42:] = 700  # bone
    ds.PixelData = (hu + 1024).astype(np.int16).tobytes()
    buf = io.BytesIO()
    ds.save_as(buf, enforce_file_format=True)
    return buf.getvalue()


def test_ct_window_presets_use_hounsfield_units():
    """S03-5: CT is read with lung / mediastinum / bone windows, not only brightness and contrast."""
    import io

    import numpy as np
    from PIL import Image

    from app.services.imaging import pixels

    def grey(window):
        return np.asarray(Image.open(io.BytesIO(pixels.render_dicom_frame(_ct_slice(), window=window))).convert("L"))

    bone = grey("bone")
    assert bone[:, 50].mean() > bone[:, 30].mean() > bone[:, 5].mean()  # bone stands apart from soft tissue
    brain = grey("brain")  # a narrow window: tissue at mid-grey, bone white, air black
    assert 100 < brain[:, 30].mean() < 160 and brain[:, 50].mean() == 255 and brain[:, 5].mean() == 0
