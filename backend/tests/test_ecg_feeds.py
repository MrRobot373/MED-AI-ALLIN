"""ECG machine feeds (M7b): watched folders, the DICOM receiver, HL7 ADT / orders in (MLLP and HTTPS), the partner
upload with an API key, alert e-mails, and isolation between hospitals."""

from __future__ import annotations

import io
import socket

import pydicom
import pytest
from sqlalchemy import select

from app.models import EcgRecording, Patient
from app.services import mail
from app.services.ecg import feeds, hl7in, notify
from tests.conftest import create_patient, hdb, main_hospital_id
from tests.ecg_engine import ingest_writers as w_
from tests.test_ecg_module import FIX


def _free_port() -> int:
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


def _dicom(mrn: str, scale: float = 1.0) -> bytes:
    ds = pydicom.dcmread(io.BytesIO(w_.dicom_file(FIX["ecg12"] * scale, 500)))
    ds.PatientID = mrn
    buf = io.BytesIO()
    ds.save_as(buf)
    return buf.getvalue()


def _recordings() -> list[EcgRecording]:
    db = hdb()
    try:
        return list(db.scalars(select(EcgRecording).order_by(EcgRecording.created_at)))
    finally:
        db.close()


@pytest.fixture
def feeds_dir(tmp_path, monkeypatch):
    from app.core.config import get_settings

    monkeypatch.setattr(get_settings(), "ecg_feeds_dir_override", tmp_path / "feeds")
    yield tmp_path / "feeds"
    feeds.stop_all()
    feeds._seen.clear()


def test_folder_feed_imports_finished_files_and_files_them(admin, feeds_dir):
    create_patient(admin, mrn="EC-1", first="Ravi", last="Kumar")
    r = admin.put("/api/settings/ecg", json={"folder_feeds": [{"name": "ECG room 1", "location": "ECG room 1"}]})
    assert r.status_code == 200, r.text
    status = admin.get("/api/ecg/feeds").json()
    inbox = feeds_dir.parent / "feeds" / status["folders"][0]["path"].split("/feeds/")[1]
    assert status["folders"][0]["path"].endswith("ECG_room_1")
    feeds.tick()  # creates the folder
    (inbox / "a.dcm").write_bytes(_dicom("EC-1"))
    (inbox / "b.edf").write_bytes(w_.edf_file(FIX["ecg12"] * 0.8, 500, patient="EC-1 M 01-JAN-1960 Ravi_Kumar"))
    (inbox / "nobody.dcm").write_bytes(_dicom("NOPE-9", 0.7))
    (inbox / "c.dcm.part").write_bytes(b"still copying")
    assert feeds.tick() == 0  # first sight: wait until the size stops changing
    assert feeds.tick() == 3
    assert sorted(p.name for p in (inbox / "processed").iterdir()) == ["a.dcm", "b.edf"]
    assert "MRN" in (inbox / "failed" / "nobody.dcm.reason.txt").read_text()
    assert (inbox / "c.dcm.part").exists()
    recs = _recordings()
    assert len(recs) == 2 and {r.location for r in recs} == {"ECG room 1"}
    assert all(r.status == "new" and r.summary["source"] == "ECG room 1" and r.uploaded_by is None for r in recs)
    st = admin.get("/api/ecg/feeds").json()["feeds"]["ECG room 1"]
    assert st["received"] == 2 and st["failed"] == 1 and "MRN" in st["last_error"]
    # the same ECG exported again is filed as processed, not as an error
    (inbox / "again.dcm").write_bytes(_dicom("EC-1"))
    feeds.tick()
    feeds.tick()
    assert (inbox / "processed" / "again.dcm").exists() and len(_recordings()) == 2
    audit = admin.get("/api/audit?limit=50").json()
    items = audit["items"] if isinstance(audit, dict) else audit
    assert any("from ECG room 1" in e["summary"] for e in items)


def test_feed_names_are_checked(admin, feeds_dir):
    bad = admin.put("/api/settings/ecg", json={"folder_feeds": [{"name": "../../etc"}]})
    assert bad.status_code == 422
    dup = admin.put("/api/settings/ecg", json={"folder_feeds": [{"name": "MUSE"}, {"name": "muse"}]})
    assert dup.status_code in (400, 422)
    assert admin.put("/api/settings/ecg", json={"dicom": {"allowed_hosts": ["not-an-ip"]}}).status_code == 422


def test_dicom_receiver_accepts_ecgs_and_refuses_garbage(admin, feeds_dir):
    from pynetdicom import AE
    from pynetdicom.sop_class import TwelveLeadECGWaveformStorage, Verification

    create_patient(admin, mrn="EC-1", first="Ravi", last="Kumar")
    port = _free_port()
    r = admin.put("/api/settings/ecg", json={"dicom": {"enabled": True, "port": port, "location": "Emergency"}})
    assert r.status_code == 200, r.text
    feeds.tick()
    assert admin.get("/api/ecg/feeds").json()["listeners"]["dicom"]["state"] == "listening"
    ae = AE(ae_title="GE_MAC5500")
    ae.add_requested_context(TwelveLeadECGWaveformStorage)
    ae.add_requested_context(Verification)
    assoc = ae.associate("127.0.0.1", port, ae_title="MEDAI")
    assert assoc.is_established
    assert assoc.send_c_echo().Status == 0
    ds = pydicom.dcmread(io.BytesIO(_dicom("EC-1")))
    ds.SOPClassUID = TwelveLeadECGWaveformStorage
    assert assoc.send_c_store(ds).Status == 0x0000
    del ds.WaveformSequence  # no waveform: refused with a status the cart can show
    ds.SOPInstanceUID = pydicom.uid.generate_uid()
    assert assoc.send_c_store(ds).Status == 0xC000
    assoc.release()
    recs = _recordings()
    assert len(recs) == 1 and recs[0].location == "Emergency" and recs[0].summary["source"] == "DICOM GE_MAC5500"
    st = admin.get("/api/ecg/feeds").json()["feeds"]["DICOM GE_MAC5500"]
    assert st["received"] == 1 and st["failed"] == 1
    # only the listed machines may send
    admin.put("/api/settings/ecg", json={"dicom": {"enabled": True, "port": port, "allowed_ae_titles": ["MUSE"]}})
    feeds.tick()
    assert not ae.associate("127.0.0.1", port, ae_title="MEDAI").is_established
    admin.put("/api/settings/ecg", json={"dicom": {"enabled": False, "port": port}})
    feeds.tick()
    assert admin.get("/api/ecg/feeds").json()["listeners"]["dicom"]["state"] == "off"


def _mllp(port: int, text: str) -> str:
    with socket.create_connection(("127.0.0.1", port), timeout=10) as s:
        s.sendall(hl7in.frame(text))
        buf = b""
        while hl7in.END not in buf:
            chunk = s.recv(65536)
            if not chunk:
                break
            buf += chunk
    return buf.strip(hl7in.START + hl7in.END).decode()


ADT = "MSH|^~\\&|HIS|CITY|MEDAI|CITY|20261212101500||ADT^A04|MSG001|P|2.5.1\rPID|1||HN-77^^^CITY^MR||Iyer^Meenakshi||19580412|F|||||9876501234\r"
ORM = (
    "MSH|^~\\&|HIS|CITY|MEDAI|CITY|20261212102000||ORM^O01|MSG002|P|2.5.1\rPID|1||HN-77^^^CITY^MR||Iyer^Meenakshi\r"
    "PV1|1|I|CCU^4\rORC|NW|ORD-555||||||||||D12^Rao^Ananya^^^Dr\rOBR|1|ORD-555||ECG12^12-lead ECG|||||||||Chest pain\r"
)


def test_hl7_registers_patients_takes_orders_and_merges(admin, feeds_dir):
    port = _free_port()
    assert admin.put("/api/settings/ecg", json={"hl7": {"enabled": True, "port": port}}).status_code == 200
    feeds.tick()
    ack = _mllp(port, ADT)
    assert "MSA|AA|MSG001" in ack
    db = hdb()
    try:
        p = db.scalars(select(Patient).where(Patient.mrn == "HN-77")).one()
        assert (p.first_name, p.last_name, p.sex, str(p.date_of_birth)) == ("Meenakshi", "Iyer", "female", "1958-04-12")
    finally:
        db.close()
    assert "MSA|AA|MSG002" in _mllp(port, ORM)
    assert "MSA|AR" in _mllp(port, "MSH|^~\\&|HIS|CITY|||20261212||QRY^A19|Q1|P|2.5.1\r")
    # the next ECG of that patient takes the hospital system's order
    edf = w_.edf_file(FIX["ecg12"], 500, patient="HN-77 F 12-APR-1958 Meenakshi_Iyer")
    r = admin.post("/api/ecg/recordings", files={"file": ("cart.edf", edf, "application/octet-stream")})
    assert r.status_code == 201, r.text
    rec = _recordings()[-1]
    assert rec.location == "CCU" and rec.clinical_question == "Chest pain"
    assert rec.summary["his_order"]["placer"] == "ORD-555" and "Rao" in rec.summary["his_order"]["doctor"]
    # A40: a duplicate chart registered by the HIS is merged into the surviving MRN
    _mllp(port, ADT.replace("HN-77", "HN-78").replace("MSG001", "MSG003"))
    a40 = "MSH|^~\\&|HIS|CITY|||20261212||ADT^A40|MSG004|P|2.5.1\rPID|1||HN-77^^^CITY^MR\rMRG|HN-78^^^CITY^MR\r"
    assert "MSA|AA|MSG004" in _mllp(port, a40)
    db = hdb()
    try:
        dupe = db.scalars(select(Patient).where(Patient.mrn == "HN-78")).one()
        assert dupe.status == "archived" and dupe.merged_into_id
    finally:
        db.close()
    st = admin.get("/api/ecg/feeds").json()["feeds"][feeds.HL7_FEED]
    assert st["received"] == 4 and st["failed"] == 1


def test_partner_api_sends_ecgs_and_hl7_with_a_key(admin, feeds_dir):
    create_patient(admin, mrn="EC-1", first="Ravi", last="Kumar")
    key = admin.post("/api/integrations/tokens", json={"name": "MUSE", "scopes": ["ecg:upload", "hl7:send"]})
    assert key.status_code in (200, 201), key.text
    h = {"Authorization": f"Bearer {key.json()['token']}"}
    admin.cookies.clear()
    r = admin.post(
        "/api/integration/v1/ecg/recordings", files={"file": ("a.dcm", _dicom("EC-1"), "application/dicom")}, headers=h
    )
    assert r.status_code == 201, r.text
    again = admin.post(
        "/api/integration/v1/ecg/recordings", files={"file": ("a.dcm", _dicom("EC-1"), "application/dicom")}, headers=h
    )
    assert again.status_code == 201 and "already" in again.json()["received"]
    bad = admin.post(
        "/api/integration/v1/ecg/recordings",
        files={"file": ("x.dcm", _dicom("NOPE", 0.7), "application/dicom")},
        headers=h,
    )
    assert bad.status_code == 422
    ack = admin.post("/api/integration/v1/hl7", content=ADT, headers=h)
    assert ack.status_code == 200 and "MSA|AA|MSG001" in ack.text
    assert (
        admin.post("/api/integration/v1/hl7", content=ADT, headers={"Authorization": "Bearer nope"}).status_code == 401
    )
    assert _recordings()[0].summary["source"] == "API key MUSE"


def test_critical_alerts_are_emailed_without_patient_details(admin, feeds_dir, monkeypatch):
    sent: list = []

    def fake_send(cfg, msg):
        if len(sent) == 0 and not getattr(fake_send, "failed", False):
            fake_send.failed = True
            raise mail.MailError("mail server down")
        sent.append(msg)

    monkeypatch.setattr(mail, "sender", fake_send)
    r = admin.put(
        "/api/settings/mail",
        json={"enabled": True, "host": "smtp.x.example", "sender": "medai@x.example", "password": "s3cret"},
    )
    assert r.status_code == 200, r.text
    assert r.json()["mail"]["has_password"] is True and "password" not in r.json()["mail"]
    assert admin.put("/api/settings/ecg", json={"email_alerts": True, "email_to": []}).status_code in (400, 422)
    assert (
        admin.put(
            "/api/settings/ecg",
            json={"email_alerts": True, "email_to": ["ccu@x.example"], "alert_levels": ["critical", "urgent"]},
        ).status_code
        == 200
    )
    pid = create_patient(admin, mrn="EC-9", first="Secret", last="Person")["id"]
    db = hdb()
    try:
        from app.models import EcgRecording as R
        from app.services.ecg import intake

        rec = R(number="ECG-T-1", patient_id=pid, signal_sha256="x" * 64, file_path="", status="new",
                priority="critical", priority_reason="Complete heart block", location="CCU-2", summary={})  # fmt: skip
        db.add(rec)
        db.flush()
        alert = intake.raise_alert(db, rec)
        db.commit()
        assert alert.email_status == "pending"
        assert notify.deliver_hospital(db) == 0  # the first try fails and waits
        db.refresh(alert)
        assert alert.email_attempts == 1 and alert.email_error == "mail server down" and alert.email_status == "pending"
        alert.email_next_at = None
        db.commit()
        assert notify.deliver_hospital(db) == 1
        db.refresh(alert)
        assert alert.email_status == "sent"
    finally:
        db.close()
    body = sent[0].get_content()
    assert "CRITICAL ECG ECG-T-1 - CCU-2" in sent[0]["Subject"] and "Complete heart block" in body
    assert "Secret" not in body and "EC-9" not in body and "Person" not in sent[0]["Subject"]
    test = admin.post("/api/settings/mail/test", json={"to": "me@x.example"})
    assert test.json()["ok"] is True


def test_feeds_belong_to_one_hospital(admin, feeds_dir):
    from app.db import hospital_session
    from app.services import runtime_config
    from tests.test_isolation import _second_hospital

    create_patient(admin, mrn="EC-1", first="Ravi", last="Kumar")
    admin.put("/api/settings/ecg", json={"folder_feeds": [{"name": "Cart"}]})
    other = _second_hospital()
    odb = hospital_session(other)
    try:
        cfg = runtime_config.load(odb)
        cfg = runtime_config.apply_section_update(cfg, "ecg", {"folder_feeds": [{"name": "Cart"}]})
        runtime_config.save(odb, cfg, None)
    finally:
        odb.close()
    feeds.tick()
    folders = sorted(p for p in feeds_dir.iterdir())
    assert len(folders) == 2  # one folder per hospital, each with its own "Cart"
    db = hdb()
    try:
        main_inbox = feeds.folder_path(db, "Cart")
    finally:
        db.close()
    other_inbox = next(f / "Cart" for f in folders if f / "Cart" != main_inbox)
    (main_inbox / "a.dcm").write_bytes(_dicom("EC-1"))
    (other_inbox / "b.dcm").write_bytes(_dicom("EC-1", 0.8))  # EC-1 is not a patient of the other hospital
    feeds.tick()
    feeds.tick()
    recs = _recordings()
    assert len(recs) == 1 and recs[0].hospital_id == main_hospital_id()
    assert (other_inbox / "failed" / "b.dcm").exists()
    odb = hospital_session(other)
    try:
        assert odb.scalars(select(EcgRecording)).all() == []
    finally:
        odb.close()
