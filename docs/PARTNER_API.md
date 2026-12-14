# Partner API (v1)

For the technician connecting a pharmacy, billing system or other software. The clinic's administrator creates a key
in **Settings → Integrations**. All requests use HTTPS and the header `Authorization: Bearer medai_…`
(tokens issued before the rename start with `gms_` and keep working).

| Method and path | Scope needed | Returns |
|---|---|---|
| `GET /api/integration/v1/prescriptions?since=<ISO time>&limit=100&after=<id>` | `prescriptions:read` | Issued prescriptions, oldest first; `next` is the id to pass as `after` for the next page |
| `GET /api/integration/v1/prescriptions/{id}` | `prescriptions:read` | One issued prescription (drafts are never visible) |
| `GET /api/integration/v1/prescriptions/{id}/fhir` | `prescriptions:read` | The same prescription as an HL7 FHIR R4 Bundle (Patient, Practitioner, MedicationRequest), `application/fhir+json` |
| `POST /api/integration/v1/prescriptions/{id}/dispensed` `{"dispensed_by": "City Pharmacy", "note": "…"}` | `prescriptions:dispense` | The prescription with its dispensed record. A second call returns **409** |
| `GET /api/integration/v1/visits?since=<ISO time>&limit=100` | `visits:read` | Completed visits with the services given |
| `GET /api/integration/v1/patients/{mrn}` | `patients:read` | Name, age, sex, date of birth, phone |
| `POST /api/integration/v1/ecg/recordings` (multipart: `file`, optional `location`) | `ecg:upload` | `201 {"received": "ECG-2026-00042"}`. The patient is found by the MRN in the file; the same ECG sent again is answered with "already uploaded". `422` with the reason when the file cannot be read or names no registered MRN. Needs the hospital's ECG module |
| `POST /api/integration/v1/hl7` (body: one HL7 v2 message) | `hl7:send` | The HL7 ACK (`MSA|AA`, or `AE`/`AR` with the reason). ADT A01/A04/A05/A08/A28/A31 register or update the patient, A40 merges (MRG-1 into PID-3), ORM O01 / OMG O19 give the patient's next ECG its ordering doctor, ward and question (ORC-1 `CA` cancels) |

| `GET /api/integration/v1/metrics` | `metrics:read` | Prometheus metrics for the hospital's monitoring |

Errors: `401` key missing/invalid/expired/revoked · `403` the key lacks the scope · `404` not found · `409` already dispensed · `422` invalid input.

## Prescription object

```json
{ "id": "…", "status": "final", "issued_at": "2026-11-02T10:14:00+00:00",
  "patient": {"mrn": "LCM-10231", "name": "Rohit Verma", "age": 69, "sex": "male", "date_of_birth": "1957-05-10", "phone": "+91…"},
  "doctor": {"name": "Dr. Ananya Rao", "registration_no": "KMC-48213"}, "branch": {"code": "MAIN", "name": "Main clinic"},
  "diagnosis": "Acute gastritis", "advice": "…", "follow_up_date": "2026-11-16",
  "items": [{"drug": "Pan 40", "generic": "pantoprazole", "dose": "1 tab", "frequency": "OD", "duration_days": 14, "instructions": "Before breakfast"}],
  "dispensed": null }
```

## Webhooks

Configured in **Settings → Integrations → Webhooks**. Events: `prescription.finalized`, `prescription.dispensed`,
`visit.completed`, `letter.issued`, `patient.created`. Body (IDs only by default):

```json
{"event": "prescription.finalized", "id": "<prescription id>", "occurred_at": "…", "patient_mrn": "LCM-10231"}
```

Headers: `X-MEDAI-Event`, `X-MEDAI-Delivery` (unique id — use it to ignore a repeat), `X-MEDAI-Timestamp`,
`X-MEDAI-Signature: t=<timestamp>,v1=<hex>`. The same values are also sent as `X-GMS-*` (the earlier names) for
receivers built before the rename; new receivers should read `X-MEDAI-*`. Metrics are named `medai_*`, FHIR
identifier systems `urn:medai:…`.

**Verify every message.** Compute `HMAC_SHA256(secret, "<timestamp>.<raw body>")` as hex and compare with `v1` using a
constant-time comparison; reject if the timestamp is more than five minutes old. Reply `2xx` quickly. Any other answer
(or no answer) is retried after 1 min, 5 min, 15 min, 1 h, 3 h, 6 h, 12 h and 24 h, then marked failed (the
administrator can retry from the log). Messages may arrive more than once and out of order.

```python
import hmac, hashlib, time
def verify(secret: str, header: str, body: bytes) -> bool:
    parts = dict(p.split("=", 1) for p in header.split(","))
    if abs(time.time() - int(parts["t"])) > 300:
        return False
    expected = hmac.new(secret.encode(), f"{parts['t']}.".encode() + body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, parts["v1"])
```

## Verifying a printed prescription or letter (no key needed)

The QR code opens `https://<clinic server>/verify/rx/<id>?s=<signature>`; the page calls
`GET /api/verify/rx/{id}?s=…` which returns validity, issue date, organisation and doctor — never patient details.
Letters use `/api/verify/letter/{id}?s=…`.

## Bedside monitor gateways (Live Assist)

Not a partner key: each bed has its own **device key**, created in Settings → ECG → Live Assist and shown once.

`POST /api/ecg/live/ingest` with header `X-Device-Token: lv_…` and body
`{"fs": 250, "units": "mV", "samples": [0.01, 0.02, …], "vitals": {"spo2": 97, "bp": "120/80"}}` — 1 to 60 seconds of
one lead at 100–1000 samples a second (`units` `mV`, or `uV` for microvolts). Answers `{"bed": "ICU-3",
"buffered_s": 42.0}`. `401` unknown or missing key · `403` the hospital's Live Assist module is off · `422` bad body.
Send every few seconds; MED-AI analyses the last minutes on its own schedule. `python -m app.cli live-simulator`
streams a file the same way for testing.

## Full reference

Development and demonstration installations describe every endpoint at `/api/docs` (OpenAPI). Production
installations do not serve it; ask your MED-AI provider for the reference of your version. Only the endpoints on
this page are a stable contract: everything else is the web app's own API and may change between versions.
