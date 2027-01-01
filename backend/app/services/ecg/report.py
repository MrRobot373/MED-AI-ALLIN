"""ECG and Holter reports (M7.5): what the signed report says, its PDF on the letterhead with the tracing, HL7 v2.5.1
ORU^R01 and FHIR R4 for the hospital information system (ported from Cardiotic AI), and the signed report written as
a patient document that answers the order and reaches the ordering doctor.

Codes: measurements use LOINC (heart rate 8867-4, PR 8625-6, QRS 8633-0, QT 8634-8, QTc 8636-3, QRS axis 8632-2); the
12-lead study is 11524-6 and the Holter study 18754-2. Statements use the SCP-ECG code as a local code; each hospital
maps them to its own dictionary during integration.
"""

from __future__ import annotations

import base64
import re
import uuid
from datetime import UTC, datetime

from sqlalchemy.orm import Session

from app.db import utcnow
from app.models import Branch, Department, Document, EcgRecording, EcgReview, Order, Patient, User
from app.services import documents, printing, runtime_config
from app.services import orders as orders_svc
from app.services.ecg import engine as ecg_engine
from app.services.ecg import intake
from app.services.ecg.review import beat_counts, final_measurements, final_statements, relabels

MEASUREMENTS = [  # key, LOINC, name, unit
    ("heart_rate_bpm", "8867-4", "Heart rate", "/min"),
    ("pr_ms", "8625-6", "PR interval", "ms"),
    ("qrs_ms", "8633-0", "QRS duration", "ms"),
    ("qt_ms", "8634-8", "QT interval", "ms"),
    ("qtc_bazett_ms", "8636-3", "QTc (Bazett)", "ms"),
    ("qrs_axis_deg", "8632-2", "QRS axis", "deg"),
]
UNIT_LABEL = {"/min": "bpm", "ms": "ms", "deg": "°"}
CLASS_NAMES = {"N": "Normal", "S": "Supraventricular ectopic", "V": "Ventricular ectopic", "F": "Fusion"}
LOCAL_CODES = {"N": "BEATS-N", "S": "BEATS-S", "V": "BEATS-V", "F": "BEATS-F"}
SEX_CODE = {"male": "M", "female": "F"}


# ---------------------------------------------------------------------------------------------
# Content
# ---------------------------------------------------------------------------------------------


def content(db: Session, rec: EcgRecording, rv: EcgReview) -> dict:
    """Everything a report needs, from the stored analysis and the cardiologist's review."""
    from app.clinical.context import age

    p = db.get(Patient, rec.patient_id)
    order = db.get(Order, rec.order_id) if rec.order_id else None
    referrer = db.get(User, order.clinician_id) if order and order.clinician_id else None
    signer = db.get(User, rec.signed_by) if rec.signed_by else None
    when = rec.signed_at
    common = {
        "kind": rec.kind,
        "id": rec.id,
        "number": rec.number or rec.id[-8:].upper(),
        "patient": {
            "id": p.id,
            "mrn": p.mrn,
            "name": p.full_name,
            "sex": p.sex,
            "age": age(p.date_of_birth),
            "birth_date": p.date_of_birth.isoformat() if p.date_of_birth else None,
        },
        "recorded_at": rec.recorded_at,
        "device": rec.device,
        "location": rec.location,
        "question": rec.clinical_question,
        "order": order.number if order else None,
        "ordered_by": referrer.full_name if referrer else "",
        "note": rv.note or "",
        "amend_reason": rv.amend_reason,
        "signed_by": signer.full_name if signer else None,
        "signer_registration": signer.registration_no if signer else None,
        "signed_at": when,
        "software": rec.summary.get("engine") or "MED-AI ECG engine",
        "site": runtime_config.load(db).branding.organization,
    }
    if rec.kind == "holter":
        det = intake.detail(rec)
        cnt = beat_counts(det, relabels(db, rec))
        m = det["analysis"]["result"]["measurements"]
        total = max(cnt["total"], 1)
        hours = (rec.duration_s or 0) / 3600
        return {
            **common,
            "duration_s": rec.duration_s or 0,
            "lead": rec.summary.get("lead"),
            "heart_rate_bpm": round(float(m.get("heart_rate_bpm") or 0), 1),
            "rr_min_s": round(float(m.get("rr_min_s") or 0), 2),
            "rr_max_s": round(float(m.get("rr_max_s") or 0), 2),
            "usable_fraction": round(float(m.get("usable_fraction") or 0), 2),
            "counts": cnt,
            "v_burden_pct": round(100 * cnt["V"] / total, 2),
            "s_burden_pct": round(100 * cnt["S"] / total, 2),
            "v_per_hour": round(cnt["V"] / hours, 1) if hours else None,
            "s_per_hour": round(cnt["S"] / hours, 1) if hours else None,
            "findings": [f[:1].upper() + f[1:] for f in rec.summary.get("findings") or []],
        }
    m = final_measurements(rec, rv)
    return {
        **common,
        "measurements": {k: (round(float(m[k]), 1) if m.get(k) is not None else None) for k, *_ in MEASUREMENTS},
        "edited": sorted(k for k in rv.edits or {} if not k.startswith("cal.")),
        "statements": [{"code": s, "text": ecg_engine.statement_name(s)} for s in final_statements(rec, rv)],
        "notes": rec.summary.get("notes") or [],
        "layout": rec.layout,
    }


def _when(d: datetime | None) -> str:
    if d is None:
        return "—"
    return f"{printing.fmt_date(printing.local_date(d))} {printing.local_time(d)}"


def text(rep: dict) -> str:
    """The report as plain text: the document the assistant reads and the HL7 report text."""
    p = rep["patient"]
    if rep["kind"] == "holter":
        c = rep["counts"]
        lines = [
            f"Holter ECG report {rep['number']} — {rep['site']}",
            f"Patient: {p['name']} (MRN {p['mrn']})",
            f"Recorded: {_when(rep['recorded_at'])}, {rep['duration_s'] / 3600:.1f} h, lead {rep['lead']}",
            f"Mean heart rate {rep['heart_rate_bpm']:g} bpm; shortest RR {rep['rr_min_s']:g} s, "
            f"longest RR {rep['rr_max_s']:g} s.",
            f"Beats {c['total']}: normal {c['N']}, supraventricular {c['S']} ({rep['s_burden_pct']:g}%), "
            f"ventricular {c['V']} ({rep['v_burden_pct']:g}%), fusion {c['F']}."
            + (
                f" {c['changed']} beat{'' if c['changed'] == 1 else 's'} relabelled by the cardiologist."
                if c["changed"]
                else ""
            ),
            "Findings:",
        ]
        lines += [f"  {i + 1}. {f}" for i, f in enumerate(rep["findings"])] or ["  none stated"]
    else:
        m = rep["measurements"]
        vals = [f"{name} {m[k]:g} {UNIT_LABEL[unit]}" for k, _, name, unit in MEASUREMENTS if m.get(k) is not None]
        lines = [
            f"12-lead ECG report {rep['number']} — {rep['site']}",
            f"Patient: {p['name']} (MRN {p['mrn']})",
            f"Recorded: {_when(rep['recorded_at'])}",
        ]
        if rep.get("question"):
            lines.append(f"Clinical question: {rep['question']}")
        if vals:
            lines.append("Measurements: " + "; ".join(vals) + ".")
        lines += (
            ["Interpretation:"] + [f"  {i + 1}. {s['text']}" for i, s in enumerate(rep["statements"])]
            if rep["statements"]
            else ["Interpretation: no abnormality stated."]
        )
    if rep["note"]:
        lines.append(f"Comment: {rep['note']}")
    if rep.get("amend_reason"):
        lines.append(f"Amended: {rep['amend_reason']}")
    if rep["signed_by"]:
        lines.append(f"Signed by {rep['signed_by']} on {_when(rep['signed_at'])}.")
    lines.append(f"Pre-read by {rep['software']}; interpretation confirmed by the signing physician.")
    return "\n".join(lines)


# ---------------------------------------------------------------------------------------------
# HL7 v2.5.1 ORU^R01 and FHIR R4
# ---------------------------------------------------------------------------------------------


def _esc(s) -> str:
    s = "" if s is None else str(s)
    return (
        s.replace("\\", "\\E\\")
        .replace("|", "\\F\\")
        .replace("^", "\\S\\")
        .replace("&", "\\T\\")
        .replace("~", "\\R\\")
        .replace("\r\n", "\\.br\\")
        .replace("\n", "\\.br\\")
    )


def _ts(d: datetime | None) -> str:
    return d.astimezone(UTC).strftime("%Y%m%d%H%M%S") if d else ""


def _iso(d: datetime | None) -> str | None:
    return d.astimezone(UTC).isoformat(timespec="seconds") if d else None


def hl7_oru(rep: dict, *, sending_app: str = "MED-AI", facility: str = "", receiving_app: str = "HIS",
            receiving_facility: str = "", pdf_bytes: bytes | None = None) -> str:  # fmt: skip
    p = rep["patient"]
    family, given = (
        (p["name"].rpartition(" ")[2], p["name"].rpartition(" ")[0]) if " " in p["name"] else (p["name"], "")
    )
    holter = rep["kind"] == "holter"
    study = "18754-2^Holter ECG study^LN" if holter else "11524-6^EKG study^LN"
    seg = [
        f"MSH|^~\\&|{_esc(sending_app)}|{_esc(facility)}|{_esc(receiving_app)}|{_esc(receiving_facility)}|"
        f"{datetime.now(UTC):%Y%m%d%H%M%S}||ORU^R01^ORU_R01|{uuid.uuid4().hex[:20].upper()}|P|2.5.1|||AL|NE",
        f"PID|1||{_esc(p['mrn'])}^^^{_esc(facility)}^MR||{_esc(family)}^{_esc(given)}||"
        f"{(p['birth_date'] or '').replace('-', '')}|{SEX_CODE.get(p['sex'], 'U')}",
        f"OBR|1|{_esc(rep.get('order') or '')}|{_esc(rep['number'])}^{_esc(sending_app)}|{study}|||"
        f"{_ts(rep['recorded_at'])}|||||||||{_esc(rep['ordered_by'])}||||||{_ts(rep['signed_at'])}|||F",
    ]
    n = 0
    if holter:
        n += 1
        seg.append(f"OBX|{n}|NM|8867-4^Mean heart rate^LN||{rep['heart_rate_bpm']:g}|/min^/min^UCUM|||||F")
        for k in ("N", "S", "V", "F"):
            n += 1
            seg.append(
                f"OBX|{n}|NM|{LOCAL_CODES[k]}^{_esc(CLASS_NAMES[k])} beats^L||{rep['counts'][k]}|{{beats}}^beats^UCUM|||||F"
            )
        for f in rep["findings"]:
            n += 1
            seg.append(f"OBX|{n}|TX|HOLTER-FINDING^Holter finding^L||{_esc(f)}||||||F")
    else:
        for key, loinc, name, unit in MEASUREMENTS:
            v = rep["measurements"].get(key)
            if v is None:
                continue
            n += 1
            seg.append(f"OBX|{n}|NM|{loinc}^{_esc(name)}^LN||{v:g}|{unit}^{unit}^UCUM|||||F")
        for s in rep["statements"]:
            n += 1
            seg.append(f"OBX|{n}|CWE|ECG-STMT^ECG statement^L||{_esc(s['code'])}^{_esc(s['text'])}^SCP-ECG||||||F")
    n += 1
    seg.append(
        f"OBX|{n}|FT|ECG-REPORT^ECG report text^L||{_esc(text(rep))}||||||F|||{_ts(rep['signed_at'])}||"
        f"{_esc(rep['signed_by'])}"
    )
    if pdf_bytes:
        n += 1
        seg.append(f"OBX|{n}|ED|ECG-PDF^ECG report PDF^L||^AP^PDF^Base64^{base64.b64encode(pdf_bytes).decode()}||||||F")
    return "\r".join(seg) + "\r"


def fhir_bundle(rep: dict, pdf_bytes: bytes | None = None) -> dict:
    p = rep["patient"]
    pid, rid = str(uuid.uuid4()), str(uuid.uuid4())
    when = _iso(rep["recorded_at"])
    patient = {
        "resourceType": "Patient",
        "identifier": [
            {
                "type": {"coding": [{"system": "http://terminology.hl7.org/CodeSystem/v2-0203", "code": "MR"}]},
                "value": p["mrn"],
            }
        ],
        "name": [{"text": p["name"]}],
    }
    if p["sex"] in SEX_CODE:
        patient["gender"] = p["sex"]
    if p["birth_date"]:
        patient["birthDate"] = p["birth_date"]
    entries = [
        {
            "fullUrl": f"urn:uuid:{pid}",
            "resource": patient,
            "request": {"method": "POST", "url": "Patient", "ifNoneExist": f"identifier={p['mrn']}"},
        }
    ]
    refs = []

    def obs(code: dict, label: str, qty: dict) -> None:
        oid = str(uuid.uuid4())
        refs.append({"reference": f"urn:uuid:{oid}", "display": label})
        entries.append(
            {
                "fullUrl": f"urn:uuid:{oid}",
                "request": {"method": "POST", "url": "Observation"},
                "resource": {
                    "resourceType": "Observation",
                    "status": "final",
                    "category": [
                        {
                            "coding": [
                                {
                                    "system": "http://terminology.hl7.org/CodeSystem/observation-category",
                                    "code": "procedure",
                                }
                            ]
                        }
                    ],
                    "code": {"coding": [code], "text": label},
                    "subject": {"reference": f"urn:uuid:{pid}"},
                    "effectiveDateTime": when,
                    "valueQuantity": qty,
                },
            }
        )

    ucum = "http://unitsofmeasure.org"
    if rep["kind"] == "holter":
        obs({"system": "http://loinc.org", "code": "8867-4", "display": "Heart rate"}, "Mean heart rate",
            {"value": rep["heart_rate_bpm"], "unit": "/min", "system": ucum, "code": "/min"})  # fmt: skip
        for k in ("N", "S", "V", "F"):
            obs({"system": "urn:med-ai:ecg", "code": LOCAL_CODES[k], "display": f"{CLASS_NAMES[k]} beats"},
                f"{CLASS_NAMES[k]} beats", {"value": rep["counts"][k], "unit": "beats", "system": ucum, "code": "{beats}"})  # fmt: skip
        code = {"system": "http://loinc.org", "code": "18754-2", "display": "Holter ECG study"}
    else:
        for key, loinc, name, unit in MEASUREMENTS:
            v = rep["measurements"].get(key)
            if v is not None:
                obs({"system": "http://loinc.org", "code": loinc, "display": name}, name,
                    {"value": v, "unit": unit, "system": ucum, "code": unit})  # fmt: skip
        code = {"system": "http://loinc.org", "code": "11524-6", "display": "EKG study"}
    report = {
        "resourceType": "DiagnosticReport",
        "status": "amended" if rep.get("amend_reason") else "final",
        "category": [
            {
                "coding": [
                    {
                        "system": "http://terminology.hl7.org/CodeSystem/v2-0074",
                        "code": "EC",
                        "display": "Electrocardiac",
                    }
                ]
            }
        ],
        "code": {"coding": [code], "text": code["display"]},
        "subject": {"reference": f"urn:uuid:{pid}"},
        "effectiveDateTime": when,
        "issued": _iso(rep["signed_at"]),
        "performer": [{"display": rep["signed_by"]}],
        "resultsInterpreter": [{"display": rep["signed_by"]}],
        "identifier": [{"system": "urn:med-ai:ecg-report", "value": rep["number"]}],
        "result": refs,
        "conclusion": text(rep),
    }
    if rep["kind"] != "holter":
        report["conclusionCode"] = [
            {"coding": [{"system": "urn:med-ai:scp-ecg", "code": s["code"], "display": s["text"]}], "text": s["text"]}
            for s in rep["statements"]
        ]
    if pdf_bytes:
        report["presentedForm"] = [
            {
                "contentType": "application/pdf",
                "title": f"ECG report {rep['number']}",
                "data": base64.b64encode(pdf_bytes).decode(),
            }
        ]
    entries.append(
        {"fullUrl": f"urn:uuid:{rid}", "resource": report, "request": {"method": "POST", "url": "DiagnosticReport"}}
    )
    return {"resourceType": "Bundle", "type": "transaction", "entry": entries}


# ---------------------------------------------------------------------------------------------
# PDF and publishing
# ---------------------------------------------------------------------------------------------


def pdf(db: Session, rec: EcgRecording, rv: EcgReview, version_id: str | None = None) -> bytes:
    from app.services import pdfgen

    rep = content(db, rec, rv)
    d = db.get(Department, rec.department_id) if rec.department_id else None
    branch = db.get(Branch, d.branch_id) if d and d.branch_id else None
    signer = db.get(User, rec.signed_by) if rec.signed_by else None
    cfg = runtime_config.load(db).print
    view = {
        **rep,
        "recorded": _when(rep["recorded_at"]),
        "signed_when": _when(rep["signed_at"]),
        "sex_label": printing.SEX.get(rep["patient"]["sex"], ""),
        "verify_code": printing.verify_code(version_id, cfg, "ecg") if version_id and rec.signed_by else None,
        "draft": rec.status != "signed",
    }
    if rec.kind == "ecg12":
        det = intake.detail(rec)
        view["tracing"] = {"fs": det["fs"], "leads": det["leads"]}
    return pdfgen.ecg_report_pdf(view, printing.sheet_for(db, branch, signer))


def publish(db: Session, user: User, rec: EcgRecording, rv: EcgReview, version_id: str) -> Document:
    """The signed report as a patient document (the record and the assistant have it) and as the order's result."""
    patient = db.get(Patient, rec.patient_id)
    data = pdf(db, rec, rv, version_id)
    label = "Holter ECG" if rec.kind == "holter" else "12-lead ECG"
    doc = documents.create(
        db,
        user,
        data=data,
        filename=f"{re.sub(r'[^A-Za-z0-9]+', '-', rec.number or 'ecg').strip('-')}-report-v{rv.version}.pdf",
        declared_mime="application/pdf",
        scope="patient",
        patient=patient,
        title=f"{label} {rec.number} — {'amended ' if rv.amend_reason else ''}report",
        kind="ecg",
        document_date=printing.local_date(rec.recorded_at) if rec.recorded_at else None,
        encounter_id=rec.encounter_id,
    )
    doc.identity_status = "verified"  # written by the hospital for this patient
    doc.extraction = {
        **(doc.extraction or {}),
        "ecg_recording_id": rec.id,
        "ecg_review_version_id": version_id,
        "report_text": text(content(db, rec, rv)),
    }
    rec.result_document_id = doc.id
    order = db.get(Order, rec.order_id) if rec.order_id else None
    if order is not None and (order.status in orders_svc.ACTIVE or order.status in orders_svc.BACK):
        orders_svc._link(order, doc)
        # Signed by a cardiologist is verified: it goes straight to the ordering doctor's inbox.
        order.status, order.verified_at, order.verified_by = "verified", utcnow(), user.id
        order.started_at = order.started_at or rec.created_at
        doc.review_status = "reviewed"
    return doc
