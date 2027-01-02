"""What was built after M10 (2026-12-14): de-identification, phone upload, AI gateway, hospital addresses, hosting
endpoints, SMS / WhatsApp outbox, S3 request signing and the background-jobs lock."""

from __future__ import annotations

import io
import json

import httpx
import pytest
from PIL import Image
from sqlalchemy import select

from app import db as app_db
from app.ai import deid
from app.core.clock import today as clinic_today
from app.core.config import get_settings
from app.models import Appointment, Document, GatewayUsage, Hospital, OutgoingMessage, Patient
from tests.conftest import create_patient, hdb, main_hospital_id


# ------------------------------------------------------------------------------------------- de-identification
def _patient(**kw):
    base = dict(id="p1", first_name="Rohit", last_name="Verma", mrn="LCM-10231", phone="98201 23456",
                email="rohit@example.in", address="12 MG Road, Pune")  # fmt: skip
    return type(
        "P", (), {**base, **kw, "full_name": f"{kw.get('first_name', 'Rohit')} {kw.get('last_name', 'Verma')}"}
    )()


def test_identifiers_are_replaced_and_restored():
    deid.clear()
    deid.register_patient(_patient())
    text = "Rohit Verma (MRN LCM-10231, 98201 23456, rohit@example.in) of 12 MG Road, Pune. Verma has HbA1c 8.1 %."
    out = deid.redact(text)
    for secret in ("Rohit", "Verma", "LCM-10231", "98201", "rohit@example.in", "MG Road"):
        assert secret not in out
    assert "8.1 %" in out and "[PATIENT_NAME]" in out
    r = deid.Restorer()
    # the answer arrives in pieces, a placeholder split across two of them
    back = r.feed("Summary for [PATIENT_") + r.feed("NAME]: HbA1c high.") + r.flush()
    assert back == "Summary for Rohit Verma: HbA1c high."
    deid.clear()


def test_a_second_patient_gets_numbered_placeholders_and_others_numbers_are_masked():
    deid.clear()
    deid.register_patient(_patient())
    deid.register_patient(_patient(id="p2", first_name="Sunita", last_name="Deshmukh", mrn="LCM-10233", phone=None,
                                   email=None, address=None))  # fmt: skip
    out = deid.redact("Sunita Deshmukh, sister of Rohit Verma; call 9876543210 or 1234 5678 9012.")
    assert "[PATIENT_NAME_2]" in out and "[PATIENT_NAME]" in out
    assert "9876543210" not in out and "[PHONE]" in out and "[ID]" in out
    deid.clear()


async def test_the_language_model_never_sees_the_name(monkeypatch):
    from app.ai.llm import ChatMessage, LLMClient
    from app.services.runtime_config import LLMConfig

    seen: list[str] = []

    async def fake_stream(self, messages, temperature, max_tokens, json_mode):
        seen.extend(m.content for m in messages)
        for piece in ("[PATIENT_", "NAME] is well."):
            yield piece

    monkeypatch.setattr(LLMClient, "_openai_stream", fake_stream)
    deid.clear()
    deid.register_patient(_patient())
    client = LLMClient(LLMConfig(provider="openai", base_url="https://x.example/v1", model="m", deidentify=True))
    answer = await client.complete([ChatMessage("user", "How is Rohit Verma?")])
    assert answer == "Rohit Verma is well."
    assert all("Rohit" not in s for s in seen)
    deid.clear()


# ------------------------------------------------------------------------------------------- phone upload
def _jpeg() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (600, 800), "white").save(buf, "JPEG")
    return buf.getvalue()


def test_phone_link_uploads_to_one_patient_and_expires(admin, client, monkeypatch):
    p = create_patient(admin, mrn="PH-1", first="Meera", last="Iyer")
    r = admin.post(f"/api/patients/{p['id']}/phone-link")
    assert r.status_code == 200
    token = r.json()["token"]
    client.cookies.clear()  # the phone has no sign-in
    info = client.get(f"/api/phone/{token}").json()
    assert info["patient"] == "M. I." and "Meera" not in json.dumps(info)
    up = client.post(
        f"/api/phone/{token}/pages", files=[("files", ("p1.jpg", _jpeg(), "image/jpeg"))], data={"title": "CBC"}
    )
    assert up.status_code == 201, up.text
    docs = hdb().scalars(select(Document).where(Document.patient_id == p["id"])).all()
    assert [d.title for d in docs] == ["CBC"]
    assert client.get(f"/api/phone/{token[:-3]}xyz").status_code == 404  # tampered
    import app.api.phone_upload as pu

    old, _ = pu.make_token(main_hospital_id(), p["id"], "u", now=0)
    assert client.get(f"/api/phone/{old}").status_code == 410  # expired


# ------------------------------------------------------------------------------------------- hospital addresses
def test_hospital_is_found_by_its_own_domain_or_subdomain(monkeypatch):
    from app.services import hospitals

    monkeypatch.setenv("HOSTED_BASE_DOMAIN", "medai.example.in")
    get_settings.cache_clear()
    db = app_db.system_session()
    try:
        h = db.get(Hospital, main_hospital_id())
        h.domain = "records.city.in"
        db.commit()
        assert hospitals.by_host(db, "records.city.in:443").id == h.id
        assert hospitals.by_host(db, f"{h.code.lower()}.medai.example.in").id == h.id
        assert hospitals.by_host(db, "evil.example.com") is None
        assert hospitals.by_host(db, "a.b.medai.example.in") is None
        assert hospitals.normalise_domain("https://Records.City.in/x") == "records.city.in"
    finally:
        db.close()
    get_settings.cache_clear()


def test_tls_ask_and_metrics_need_their_tokens(client, monkeypatch):
    monkeypatch.setenv("HOSTING_ASK_TOKEN", "ask-123")
    monkeypatch.setenv("PLATFORM_METRICS_TOKEN", "met-456")
    monkeypatch.setenv("HOSTED_BASE_DOMAIN", "medai.example.in")
    get_settings.cache_clear()
    db = app_db.system_session()
    code = db.get(Hospital, main_hospital_id()).code.lower()
    db.close()
    assert client.get(f"/api/hosting/tls-allowed?domain={code}.medai.example.in").status_code == 404  # no token
    assert client.get(f"/api/hosting/tls-allowed?domain={code}.medai.example.in&token=ask-123").status_code == 200
    assert client.get("/api/hosting/tls-allowed?domain=other.example.com&token=ask-123").status_code == 404
    assert client.get("/api/hosting/metrics").status_code == 401
    m = client.get("/api/hosting/metrics", headers={"Authorization": "Bearer met-456"})
    assert m.status_code == 200 and "medai_up 1" in m.text and "medai_http_requests_total" in m.text
    get_settings.cache_clear()


# ------------------------------------------------------------------------------------------- AI gateway
def test_gateway_key_limits_masking_and_usage(client, monkeypatch):
    from app.services import gateway

    monkeypatch.setenv("GATEWAY_UPSTREAM_URL", "http://upstream.test/v1")
    get_settings.cache_clear()
    db = app_db.system_session()
    try:
        row, key = gateway.issue(db, "Site A", hospital_id=None, monthly_token_limit=None, rpm=60, by=None)
        key_id = row.id
    finally:
        db.close()
    sent: list[dict] = []

    class FakeResponse:
        status_code = 200
        headers = {"content-type": "application/json"}

        def json(self):
            return {"choices": [{"message": {"content": "ok"}}], "usage": {"prompt_tokens": 11, "completion_tokens": 4}}

    class FakeClient:
        def __init__(self, *a, **k): ...
        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def post(self, url, json=None, headers=None):
            sent.append(json)
            return FakeResponse()

    monkeypatch.setattr(httpx, "AsyncClient", FakeClient)
    body = {"model": "m", "messages": [{"role": "user", "content": "Call 9876543210 or a@b.in"}]}
    assert client.post("/gateway/v1/chat/completions", json=body).status_code == 401
    r = client.post("/gateway/v1/chat/completions", json=body, headers={"Authorization": f"Bearer {key}"})
    assert r.status_code == 200, r.text
    assert "9876543210" not in json.dumps(sent) and "a@b.in" not in json.dumps(sent)
    db = app_db.system_session()
    try:
        u = db.scalars(select(GatewayUsage).where(GatewayUsage.key_id == key_id)).one()
        assert (u.requests, u.prompt_tokens, u.completion_tokens) == (1, 11, 4)
        k = db.get(gateway.GatewayKey, key_id)
        k.is_active = False
        db.commit()
    finally:
        db.close()
    assert (
        client.post("/gateway/v1/chat/completions", json=body, headers={"Authorization": f"Bearer {key}"}).status_code
        == 401
    )
    get_settings.cache_clear()


# ------------------------------------------------------------------------------------------- SMS / WhatsApp
def test_messages_respect_settings_numbers_and_opt_out(admin):
    from datetime import timedelta

    from app.services import messaging, runtime_config

    assert messaging.mobile("98201 23456") == "919820123456"
    assert messaging.mobile("020 2612 3456") is None
    admin.put("/api/settings/messaging", json={"enabled": True, "provider": "log", "token_called": True})
    yes = create_patient(admin, mrn="SMS-1", first="Asha", last="Rao", phone="9820123456")
    no = create_patient(admin, mrn="SMS-2", first="Ravi", last="Rao", phone="9820123457",
                        extra={"no_messages": True})  # fmt: skip
    db = hdb()
    runtime_config.invalidate_cache()
    tomorrow = clinic_today() + timedelta(days=1)
    for p in (yes, no):
        db.add(Appointment(patient_id=p["id"], day=tomorrow, time="10:30", status="expected"))
    db.commit()
    from datetime import datetime

    n = messaging.schedule_reminders(db, now=datetime.now().replace(hour=20))
    assert n == 1
    assert messaging.schedule_reminders(db, now=datetime.now().replace(hour=20)) == 0  # once per appointment
    assert messaging.deliver_hospital(db) == 1
    m = db.scalars(select(OutgoingMessage)).one()
    assert m.status == "logged" and "10:30" in m.text and m.to == "919820123456"
    assert db.get(Patient, no["id"]).extra.get("no_messages") is True
    outbox = admin.get("/api/settings/messaging/outbox").json()
    assert outbox[0]["to"] == "…3456"


# ------------------------------------------------------------------------------------------- S3 signing
def test_s3_requests_are_signed_and_keys_follow_paths(monkeypatch, tmp_path):
    from app.core import s3, storage

    captured = {}

    def fake_request(self, method, url, content=b"", headers=None):
        captured.update(method=method, url=str(url), headers=headers)
        return httpx.Response(200, content=b"data")

    monkeypatch.setattr(httpx.Client, "request", fake_request)
    c = s3.S3("https://s3.ap-south-1.amazonaws.com", "bucket", "ap-south-1", "AKIDEXAMPLE", "secret")
    assert c.get("uploads/a b.pdf") == b"data"
    assert captured["url"].endswith("/bucket/uploads/a%20b.pdf")
    auth = captured["headers"]["Authorization"]
    assert auth.startswith("AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/") and "/ap-south-1/s3/aws4_request" in auth
    assert storage.object_key(get_settings().data_dir / "uploads" / "x" / "f.pdf") == "uploads/x/f.pdf"


# ------------------------------------------------------------------------------------------- jobs lock
def test_only_one_holder_of_the_background_jobs_lock():
    from app.services.leader import Leadership

    a, b = Leadership(), Leadership()
    try:
        assert a.try_acquire() is True
        assert b.try_acquire() is False
        a.release()
        assert b.try_acquire() is True
    finally:
        a.release()
        b.release()


@pytest.fixture(autouse=True)
def _clean_settings():
    yield
    get_settings.cache_clear()
