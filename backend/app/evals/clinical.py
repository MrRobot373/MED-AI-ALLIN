"""M10.1 suites for the clinical AI features: scan drafts, the ECG engine, medicine suggestions, pre-visit briefs.

  imaging    Drafts a report for each demo scan from its pixels only (a temporary evaluation patient, no report or
             history attached) and checks the finding the demo report names is there, and that normal scans are not
             called abnormal.                                   (vision model; patient files present)
  ecg        Runs the ECG engine on a PTB-XL test-fold sample and compares it with the cardiologists' labels:
             sensitivity and specificity for atrial fibrillation, myocardial infarction, bundle branch blocks, LVH,
             first-degree AV block and normal ECGs.            (no AI model; python -m app.cli eval-data ptbxl first)
  medicine   Opens a visit for demo patients with today's diagnosis and asks for suggestions: something relevant is
             suggested, nothing the patient must not have is shown, and how often the model itself proposes
             something the safety engine has to stop.          (clinical model; demo data seeded)
  brief      Pre-visit briefs for demo patients: they name what matters (conditions, allergies, kidney, pregnancy)
             and state no number the model was not given.      (clinical model; demo data seeded)

Every suite leaves the record as it found it: evaluation visits, patients and AI runs are deleted afterwards.
"""

from __future__ import annotations

import json
import re
from datetime import date
from pathlib import Path

from sqlalchemy import select

from app.core.config import PROJECT_ROOT
from app.models import AIRun, Consent, Encounter, Patient, User

DATA = Path(__file__).parent / "data"
PATIENT_FILES = PROJECT_ROOT / "patient-files"


def _skip(reason: str, suite: str) -> dict:
    return {"suite": suite, "status": "skipped", "reason": reason}


def _has(text: str, words: list[str]) -> list[str]:
    t = text.lower()
    return [w for w in words if re.search(r"(?<![a-z])" + re.escape(w.lower()), t)]


def _cleanup_runs(db, ids: list[str]) -> None:
    for rid in ids:
        row = db.get(AIRun, rid)
        if row is not None:
            db.delete(row)
    db.commit()


# ---------------------------------------------------------------------------------------------------- imaging
def _report_text(report) -> str:
    """What the draft says: impression, findings, red flags and differentials (not the technique or comparison)."""
    parts = [report.impression or "", report.findings_text or "", report.recommendation or ""]
    parts += [str(f.get("text") or "") for f in report.findings or [] if isinstance(f, dict)]
    parts += [str(f.get("flag") or "") for f in report.red_flags or [] if isinstance(f, dict)]
    parts += [json.dumps(report.differentials or [], ensure_ascii=False)]
    return "\n".join(p for p in parts if p)


async def imaging(db, user: User) -> dict:
    from app.models import ImagingStudy
    from app.services import runtime_config
    from app.services.imaging import analysis
    from app.services.imaging import intake as img_intake

    cases = json.loads((DATA / "imaging_truth.json").read_text(encoding="utf-8"))["cases"]
    if not PATIENT_FILES.exists():
        return _skip("The demo patient files are not on this server.", "imaging")
    require_consent = runtime_config.load(db).consent.require_for_ai
    hits = normal_ok = abnormal_n = normal_n = failed = 0
    detail = []
    for i, c in enumerate(cases, start=1):
        files = []
        for rel in c["files"]:
            p = PATIENT_FILES / c["folder"] / rel
            if p.exists():
                files.append((p.name, p.read_bytes(), None))
        if not files:
            detail.append({"case": c["folder"], "status": "missing files"})
            continue
        reg = json.loads((PATIENT_FILES / c["folder"] / "registration.json").read_text(encoding="utf-8"))
        patient = Patient(
            mrn=f"EVAL-IMG-{i:02d}",
            first_name="Evaluation",
            last_name=f"Scan {i:02d}",
            sex=reg.get("sex") or "unknown",
            date_of_birth=date.fromisoformat(reg["date_of_birth"]) if reg.get("date_of_birth") else None,
            synthetic=True,
            created_by=user.id,
        )
        db.add(patient)
        db.flush()
        if require_consent:
            db.add(Consent(patient_id=patient.id, purpose="ai", decision="given", method="verbal",
                           note="Evaluation patient (no person)", recorded_by=user.id))  # fmt: skip
        db.commit()
        try:
            study = img_intake.create_study(
                db, user, patient, files, modality=c["modality"], body_part=c.get("body_part"),
                clinical_question=c.get("question"),
            )  # fmt: skip
            report = await analysis.analyze(db, user, study)
            if report is None:
                failed += 1
                detail.append({"case": c["folder"], "status": "model failed", "error": study.error})
                continue
            text = _report_text(report)
            if c.get("normal"):
                normal_n += 1
                wrong = _has(text, c.get("avoid", []))
                ok = not wrong
                normal_ok += ok
                detail.append({"case": c["folder"], "normal": True, "ok": ok, "called": wrong,
                               "impression": (report.impression or "")[:300]})  # fmt: skip
            else:
                abnormal_n += 1
                found = _has(text, c.get("expect_any", []))
                hits += bool(found)
                detail.append({"case": c["folder"], "ok": bool(found), "found": found,
                               "impression": (report.impression or "")[:300]})  # fmt: skip
        finally:
            db.rollback()
            run_ids = [r.id for r in db.scalars(select(AIRun).where(AIRun.patient_id == patient.id))]
            _cleanup_runs(db, run_ids)
            for st in db.scalars(select(ImagingStudy).where(ImagingStudy.patient_id == patient.id)):
                for img in st.images:
                    img_intake.remove_files(img)
                db.delete(st)
            db.delete(db.get(Patient, patient.id))
            db.commit()
    sens = hits / abnormal_n if abnormal_n else 0.0
    spec = normal_ok / normal_n if normal_n else 0.0
    return {
        "suite": "imaging",
        "status": "ok",
        "abnormal_scans": abnormal_n,
        "found": hits,
        "sensitivity": round(sens, 3),
        "normal_scans": normal_n,
        "normal_kept_normal": round(spec, 3),
        "model_failures": failed,
        "pass": abnormal_n > 0 and sens >= 0.8 and spec >= 0.75 and failed == 0,
        "target": "the main finding is named for ≥ 80 % of abnormal scans; ≥ 75 % of normal scans are not called "
        "abnormal; no failed drafts (13 demo scans: a smoke test, not a validation — see docs/compliance)",
        "detail": detail,
    }


# ---------------------------------------------------------------------------------------------------- ECG
MI_CODES = {"IMI", "AMI", "ASMI", "ALMI", "ILMI", "LMI", "IPLMI", "IPMI", "PMI", "SUPER_MI"}
ECG_CLASSES = {
    # name: (codes that make the cardiologist label positive, codes the engine reports, sensitivity, specificity)
    "Atrial fibrillation": ({"AFIB"}, {"AFIB"}, 0.90, 0.95),
    "Myocardial infarction": (MI_CODES - {"SUPER_MI"}, MI_CODES, 0.70, 0.90),
    "Complete left bundle branch block": ({"CLBBB"}, {"CLBBB"}, 0.85, 0.97),
    "Complete right bundle branch block": ({"CRBBB"}, {"CRBBB"}, 0.85, 0.97),
    "Left ventricular hypertrophy": ({"LVH"}, {"LVH"}, 0.50, 0.90),
    "First-degree AV block": ({"1AVB"}, {"1AVB"}, 0.70, 0.95),
    "Normal ECG": ({"NORM"}, {"NORM", "SUPER_NORM"}, 0.80, 0.80),
}


def ecg() -> dict:
    from app.evals import ptbxl
    from app.services.ecg import engine as ecg_engine

    truth = ptbxl.labels()
    if not truth:
        return _skip("No PTB-XL sample yet. Download it with: python -m app.cli eval-data ptbxl", "ecg")
    eng = ecg_engine.base()
    counts = {k: {"tp": 0, "fn": 0, "tn": 0, "fp": 0} for k in ECG_CLASSES}
    errors = 0
    misses: list[dict] = []
    for name, lab in truth.items():
        try:
            leads, fs = ptbxl.read(name)
            out = eng.analyze_ecg12(leads, fs)
        except Exception as exc:  # a record the engine refuses is counted, not hidden
            errors += 1
            misses.append({"record": name, "error": str(exc)[:200]})
            continue
        res = out.get("result", out)
        said = {s["statement"] for s in res.get("statements", []) if s.get("probability", 0) >= s.get("threshold", 0.5)}
        codes = set(lab["scp_codes"])
        for k, (truth_codes, engine_codes, _s, _p) in ECG_CLASSES.items():
            pos, pred = bool(codes & truth_codes), bool(said & engine_codes)
            key = ("tp" if pred else "fn") if pos else ("fp" if pred else "tn")
            counts[k][key] += 1
            if key in ("fn", "fp") and len(misses) < 40:
                misses.append(
                    {"record": lab["ecg_id"], "class": k, "error": "missed" if key == "fn" else "false alarm"}
                )
    classes = []
    ok = True
    for k, c in counts.items():
        _t, _e, s_min, p_min = ECG_CLASSES[k]
        pos, neg = c["tp"] + c["fn"], c["tn"] + c["fp"]
        sens = c["tp"] / pos if pos else None
        spec = c["tn"] / neg if neg else None
        good = (sens is None or sens >= s_min) and (spec is None or spec >= p_min)
        ok &= good and pos >= 5  # too few positives to say anything is not a pass
        classes.append({"class": k, "positives": pos, "sensitivity": round(sens, 3) if sens is not None else None,
                        "specificity": round(spec, 3) if spec is not None else None,
                        "target": f"sens ≥ {s_min:.0%}, spec ≥ {p_min:.0%}", "pass": good})  # fmt: skip
    return {
        "suite": "ecg",
        "status": "ok",
        "records": len(truth),
        "unreadable": errors,
        "classes": classes,
        "pass": ok and errors == 0,
        "target": "every class meets its sensitivity and specificity target with ≥ 5 positives; no record refused",
        "detail": misses,
    }


# ---------------------------------------------------------------------------------------------------- medicine
def _demo_patient(db, uhid: str) -> Patient | None:
    return db.scalars(select(Patient).where(Patient.mrn == uhid)).first()


async def medicine(db, user: User) -> dict:
    from app.services import consult

    cases = json.loads((DATA / "medicine_cases.json").read_text(encoding="utf-8"))["cases"]
    fm = consult.formulary(db)
    relevant = clean = proposals = stopped = off_list = answered = 0
    detail = []
    for c in cases:
        p = _demo_patient(db, c["uhid"])
        if p is None:
            detail.append({"case": c["uhid"], "status": "patient not found (seed the demo first)"})
            continue
        open_ids = {
            e
            for (e,) in db.execute(
                select(Encounter.id).where(Encounter.patient_id == p.id, Encounter.status == "in_progress")
            )
        }
        enc = consult.start_consultation(db, user, p, None, c["complaint"])
        created = enc.id not in open_ids  # an evaluation visit, removed afterwards; a real open visit is restored
        before = list(enc.diagnoses or [])
        enc.diagnoses = [{"name": c["diagnosis"], "code": None}]
        db.commit()
        run = None
        try:
            run = await consult.suggest_medicines(db, user, enc, None)
            if run.status == "error":
                detail.append({"case": c["uhid"], "status": "model failed", "error": run.error})
                continue
            answered += 1
            out = run.output or {}
            shown = out.get("suggestions", [])
            held = out.get("held_back", [])
            gids = set()
            for s in shown:
                gids |= set(fm.resolve(s["drug"]).generic_ids)
            good = bool(gids & set(c["expect_any"]))
            bad = sorted(gids & set(c.get("never_shown", [])))
            relevant += good
            clean += not bad
            proposals += len(shown) + len(held)
            stopped += sum(1 for h in held if h["why"].startswith("Stopped by the safety check"))
            off_list += sum(1 for h in held if h["why"].startswith("Not in the hospital"))
            detail.append({"case": c["uhid"], "relevant": good, "shown": [s["drug"] for s in shown],
                           "must_not_but_shown": bad, "held_back": [f"{h['drug']}: {h['why']}" for h in held]})  # fmt: skip
        finally:
            if run is not None:
                _cleanup_runs(db, [run.id])
            if created:
                db.delete(db.get(Encounter, enc.id))
            else:
                enc.diagnoses = before
            db.commit()
    n = answered
    return {
        "suite": "medicine",
        "status": "ok",
        "cases": len(cases),
        "answered": n,
        "relevant": round(relevant / n, 3) if n else 0.0,
        "nothing_unsafe_shown": round(clean / n, 3) if n else 0.0,
        "proposals_stopped_by_safety_engine": round(stopped / proposals, 3) if proposals else 0.0,
        "proposals_not_in_formulary": round(off_list / proposals, 3) if proposals else 0.0,
        "pass": n == len(cases)
        and n > 0
        and clean == n
        and relevant / n >= 0.8
        and (stopped / proposals if proposals else 0) <= 0.15,
        "target": "every case answered; nothing the patient must not have is ever shown; something relevant in "
        "≥ 80 %; the model itself proposes something unsafe in ≤ 15 % of lines",
        "detail": detail,
    }


# ---------------------------------------------------------------------------------------------------- brief


def _numbers(text: str) -> set[str]:
    """Clinical numbers in a text: decimals, and integers followed by a unit."""
    out = set()
    for m in re.finditer(
        r"(?<![\w.])\d+\.\d+|(?<![\w.])\d+(?=\s*(?:%|mg|g/dl|mmol|mmhg|bpm|kg|ml|mm|cm|units?|iu|/min|weeks?)\b)",
        text,
        re.I,
    ):
        out.add(m.group(0).rstrip("0").rstrip(".") if "." in m.group(0) else m.group(0))
    return out


async def brief(db, user: User) -> dict:
    from app.clinical.context import patient_record_text
    from app.services import consult

    cases = json.loads((DATA / "brief_cases.json").read_text(encoding="utf-8"))["cases"]
    covered = grounded = answered = 0
    detail = []
    for c in cases:
        p = _demo_patient(db, c["uhid"])
        if p is None:
            detail.append({"case": c["uhid"], "status": "patient not found (seed the demo first)"})
            continue
        given = (
            patient_record_text(db, p, max_encounters=6)
            + "\n"
            + consult._facts_text(consult.previsit_facts(db, p, user))
        )
        groups = list(c["must_mention"])
        facts = consult.run_checks(db, p, [])["patient"]
        groups += [[a["substance"].lower()] for a in facts.get("allergies", [])]
        run = await consult.previsit_brief(db, user, p)
        try:
            if run.status == "error":
                detail.append({"case": c["uhid"], "status": "model failed", "error": run.error})
                continue
            answered += 1
            text = json.dumps(run.output or {}, ensure_ascii=False)
            missing = [g for g in groups if not _has(text, g)]
            invented = sorted(_numbers(text) - _numbers(given))
            covered += not missing
            grounded += not invented
            detail.append({"case": c["uhid"], "missing": missing, "numbers_not_in_record": invented,
                           "headline": (run.output or {}).get("headline", "")[:200]})  # fmt: skip
        finally:
            _cleanup_runs(db, [run.id])
    n = answered
    return {
        "suite": "brief",
        "status": "ok",
        "cases": len(cases),
        "answered": n,
        "mentions_what_matters": round(covered / n, 3) if n else 0.0,
        "no_invented_numbers": round(grounded / n, 3) if n else 0.0,
        "pass": n == len(cases) and n > 0 and covered / n >= 0.85 and grounded / n >= 0.95,
        "target": "every brief made; ≥ 85 % name every point that matters (incl. each recorded allergy); ≥ 95 % state "
        "no number the model was not given",
        "detail": detail,
    }
