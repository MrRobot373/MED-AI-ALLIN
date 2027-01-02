"""Loads the clinic's starting data.

    python -m app.seed demo          # staff accounts, the 15 patient files (scans and ECGs included), knowledge packs
    python -m app.seed big-hospital  # departments with their doctors and desks (spec §5), no patients
    python -m app.seed knowledge     # (re)load knowledge packs only
    python -m app.seed today         # put today's expected patients on the day list again
    python -m app.seed reprocess     # retry documents that failed (e.g. AI was offline)
    python -m app.seed use-mock-ai http://127.0.0.1:9100/v1   # point all AI roles at the mock server

Patients come from patient-files/ (one folder per patient with a registration.json and
their reports, images and prescriptions — see patient-files/README.md). Everyone in them
is fictional; the medical images are from openly licensed datasets.

With the embedded vector store, run seeding while the API server is stopped (the
embedded store is single-process).
"""

from __future__ import annotations

import asyncio
import json
import sys
from datetime import UTC, date, datetime, time, timedelta
from pathlib import Path

from sqlalchemy import select

from app.core.clock import today as clinic_today
from app.core.config import PROJECT_ROOT, get_settings
from app.core.errors import AppError
from app.core.logging import configure_logging, get_logger
from app.core.security import hash_password
from app.db import hospital_session
from app.models import (
    Allergy,
    Appointment,
    Condition,
    Document,
    Encounter,
    Medication,
    Order,
    Patient,
    Prescription,
    PrescriptionItem,
    User,
)
from app.services import documents, hospitals
from app.services import orders as orders_svc
from app.tenancy import require_hospital

logger = get_logger("seed")
PACKS = PROJECT_ROOT / "knowledge-packs"
PATIENT_FILES = PROJECT_ROOT / "patient-files"

STAFF = [
    # email, name, title, specialty, role, password
    ("ananya.rao@demo-clinic.example", "Dr. Ananya Rao", "Dr.", "Internal Medicine", "clinician", "Clinic@2026"),
    ("meera.pillai@demo-clinic.example", "Meera Pillai", None, "Front desk", "front_desk", "Desk@2026"),
    ("rahul.menon@demo-clinic.example", "Rahul Menon", None, "Quality & audit", "viewer", "Audit@2026"),
]
CLINICIAN_EMAIL = STAFF[0][0]
CLINIC = {"organization": "Sunrise Demo Clinic", "login_message": "Sign in with your Sunrise Demo Clinic account."}
LETTERHEAD = {
    "address": "14 Lake View Road, Kodihalli, Bengaluru 560008",
    "phone": "+91 80 4000 1234",
    "email": "care@demo-clinic.example",
    "footer_text": "Open Mon-Sat, 9 am to 8 pm. For emergencies call your nearest hospital.",
}
# Common outpatient starting points for the demo clinic. They are clinical content: a real clinic's own
# doctors review and replace them (see docs/CLINICAL-SIGNOFF.md) — they are never created by a production install.
STARTER_TEMPLATES = [
    {
        "name": "Acute gastritis",
        "diagnosis": "Acute gastritis",
        "advice": "Avoid spicy and oily food, tea and coffee on an empty stomach. Eat small, frequent meals.",
        "items": [
            {
                "drug": "Pan 40",
                "dose": "1 tab",
                "frequency": "OD",
                "duration_days": 14,
                "instructions": "Before breakfast",
            },
            {"drug": "Digene", "dose": "10 ml", "frequency": "TDS", "duration_days": 5, "instructions": "After food"},
        ],
    },
    {
        "name": "Viral fever",
        "diagnosis": "Viral fever",
        "advice": "Plenty of oral fluids and rest. Return if fever lasts more than 3 days or you develop rash, breathlessness or persistent vomiting.",
        "items": [
            {
                "drug": "Dolo 650",
                "dose": "1 tab",
                "frequency": "TDS",
                "duration_days": 3,
                "instructions": "After food, if fever",
            }
        ],
    },
    {
        "name": "Hypertension follow-up",
        "diagnosis": "Essential hypertension",
        "advice": "Low-salt diet, regular walking, and check blood pressure at home. Do not stop tablets without asking.",
        "items": [
            {"drug": "Telma 40", "dose": "1 tab", "frequency": "OD", "duration_days": 30, "instructions": "Morning"}
        ],
    },
]
DOCTOR_DETAILS = {
    CLINICIAN_EMAIL: {
        "qualifications": "MBBS, MD (Internal Medicine)",
        "registration_no": "KMC-48213",
        "registration_council": "Karnataka Medical Council",
    }
}
MIME = {
    ".pdf": "application/pdf",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".dcm": "application/dicom",
}


def seed_users(db) -> User:
    for email, name, title, spec, role, pw in STAFF:
        if not db.scalars(select(User).where(User.email == email)).first():
            db.add(
                User(
                    email=email, full_name=name, title=title, specialty=spec, role=role, password_hash=hash_password(pw)
                )
            )
    for email, details in DOCTOR_DETAILS.items():
        user = db.scalars(select(User).where(User.email == email)).first()
        if user and not user.registration_no:
            for k, v in details.items():
                setattr(user, k, v)
    db.commit()
    from app.services import branches

    for u in db.scalars(select(User)):
        branches.ensure_membership(db, u)
    db.commit()
    from app.models import RxTemplate

    doctor = db.scalars(select(User).where(User.email == CLINICIAN_EMAIL)).first()
    for t in STARTER_TEMPLATES:
        if (
            doctor
            and not db.scalars(
                select(RxTemplate).where(RxTemplate.name == t["name"], RxTemplate.is_shared.is_(True))
            ).first()
        ):
            db.add(RxTemplate(owner_id=doctor.id, is_shared=True, **t))
    db.commit()
    return (
        db.scalars(select(User).where(User.email == CLINICIAN_EMAIL)).first()
        or db.scalars(select(User).where(User.role == "admin")).first()
    )


# A larger hospital (M2): OPD, cardiology and radiology, a receptionist for each doctor and a radiology desk.
# Everyone is fictional; every account gets the same password and must change it at first sign-in.
BIG_HOSPITAL_PASSWORD = "Demo-Hospital@2026"
BIG_DEPARTMENTS = (("OPD", "opd"), ("Cardiology", "cardiology"), ("Radiology", "radiology"))
BIG_STAFF = (
    # email, name, title, specialty, role, department, works for (doctor's email)
    ("kavita.shah@hospital.example", "Dr. Kavita Shah", "Dr.", "General Medicine", "clinician", "OPD", None),
    ("arjun.nair@hospital.example", "Dr. Arjun Nair", "Dr.", "Cardiology", "clinician", "Cardiology", None),
    ("farah.khan@hospital.example", "Dr. Farah Khan", "Dr.", "Radiology", "clinician", "Radiology", None),
    ("pooja.desk@hospital.example", "Pooja Kulkarni", None, "Reception", "front_desk", None, "kavita.shah"),
    ("imran.desk@hospital.example", "Imran Sheikh", None, "Reception", "front_desk", None, "arjun.nair"),
    ("sunita.radiology@hospital.example", "Sunita Patil", None, "Radiology desk", "front_desk", "Radiology", None),
)


def seed_big_hospital(db) -> dict[str, str]:
    """Departments, doctors and desks of a larger hospital. Safe to run again: what exists is left alone."""
    from app.models import Department, UserDepartment, UserDoctor
    from app.services import branches

    depts = {}
    for name, kind in BIG_DEPARTMENTS:
        d = db.scalars(select(Department).where(Department.name == name)).first()
        if d is None:
            d = Department(name=name, kind=kind)
            db.add(d)
            db.flush()
        depts[name] = d.id
    people: dict[str, str] = {}
    for email, name, title, spec, role, dept, _ in BIG_STAFF:
        u = db.scalars(select(User).where(User.email == email)).first()
        if u is None:
            u = User(
                email=email,
                full_name=name,
                title=title,
                specialty=spec,
                role=role,
                password_hash=hash_password(BIG_HOSPITAL_PASSWORD),
                must_change_password=True,
            )
            db.add(u)
            db.flush()
        people[email.split("@")[0]] = u.id
        if dept and not db.get(UserDepartment, (u.id, depts[dept])):
            db.add(UserDepartment(user_id=u.id, department_id=depts[dept]))
    # The radiologist reads and signs imaging reports (M5): a role made from the built-in template ...
    from app.core.permissions import TEMPLATES
    from app.models import Role

    def role_from(key: str) -> Role:
        tpl = next(t for t in TEMPLATES if t["key"] == key)
        role = db.scalars(select(Role).where(Role.name == tpl["name"])).first()
        if role is None:
            role = Role(
                name=tpl["name"],
                description=tpl["description"],
                base_role=tpl["base_role"],
                permissions=list(tpl["permissions"]),
            )
            db.add(role)
            db.flush()
        return role

    # ... and the cardiologist reviews and signs ECG and Holter reports (M7).
    for who, key, reg, quals in (
        ("farah.khan", "radiologist", "KMC-52790", "MBBS, MD (Radiodiagnosis)"),
        ("arjun.nair", "cardiologist", "KMC-48113", "MBBS, MD, DM (Cardiology)"),
    ):
        u = db.get(User, people[who])
        if u.role_id is None:
            u.role_id = role_from(key).id
            u.registration_no = u.registration_no or reg
            u.qualifications = u.qualifications or quals
    for email, *_, boss in BIG_STAFF:
        me = people[email.split("@")[0]]
        u = db.get(User, me)
        if u.role == "front_desk":
            u.scope = "assigned"  # a desk sees only its doctor's or department's patients (M2.2)
        if boss and not db.get(UserDoctor, (me, people[boss])):
            db.add(UserDoctor(user_id=me, doctor_id=people[boss]))
    db.commit()
    for uid in people.values():
        branches.ensure_membership(db, db.get(User, uid))
    orders_svc.load_starter(db)  # the tests doctors can order (M4.2)
    db.commit()
    return {**people, **{f"dept:{k}": v for k, v in depts.items()}}


def _d(s: str | None) -> date | None:
    return date.fromisoformat(s) if s else None


def _at(d: date, hh: int = 10, mm: int = 0) -> datetime:
    return datetime.combine(d, time(hh, mm), tzinfo=UTC)


def _generic(fm, name: str) -> str | None:
    return "+".join(fm.resolve(name).generic_ids) or None


def patient_folders(root: Path = PATIENT_FILES) -> list[Path]:
    return sorted(p for p in root.glob("*/registration.json")) if root.exists() else []


def seed_patients(db, clinician: User, root: Path = PATIENT_FILES) -> list[str]:
    """Creates each patient's chart from their folder and queues their documents."""
    from app.formulary.catalog import load

    if not patient_folders(root):
        raise SystemExit(
            f"No sample patients found in {root}. They are only in the demonstration build: "
            "build with `--build-arg WITH_DEMO=1` (docker-compose.yml in the project root does this) or run from the source folder."
        )
    fm = load("IN")
    today = clinic_today()
    created: list[str] = []
    for reg_path in patient_folders(root):
        reg = json.loads(reg_path.read_text(encoding="utf-8"))
        if db.scalars(select(Patient).where(Patient.mrn == reg["uhid"])).first():
            continue
        p = Patient(
            mrn=reg["uhid"],
            first_name=reg["first_name"],
            last_name=reg["last_name"],
            date_of_birth=_d(reg["date_of_birth"]),
            sex=reg["sex"],
            phone=reg.get("phone"),
            email=reg.get("email"),
            address=reg.get("address"),
            blood_group=reg.get("blood_group"),
            tags=reg.get("tags", []),
            notes=reg.get("summary"),
            synthetic=True,
            created_by=clinician.id,
        )
        db.add(p)
        db.flush()
        for c in reg["conditions"]:
            db.add(
                Condition(
                    patient_id=p.id,
                    name=c["name"],
                    code=c.get("code"),
                    status=c.get("status", "active"),
                    onset_date=_d(c.get("since")),
                )
            )
        for a in reg["allergies"]:
            db.add(
                Allergy(
                    patient_id=p.id,
                    substance=a["substance"],
                    reaction=a.get("reaction"),
                    severity=a.get("severity", "unknown"),
                )
            )
        for m in reg["medications"]:
            db.add(
                Medication(
                    patient_id=p.id,
                    name=m["name"],
                    generic=_generic(fm, m["name"]),
                    dose=m.get("dose"),
                    route="oral",
                    frequency=m.get("frequency"),
                    indication=m.get("indication"),
                    start_date=_d(m.get("since")),
                    status="active",
                )
            )
        encounters: list[Encounter] = []
        for v in reg["visits"]:
            when = _at(_d(v["date"]), 10, 30)
            enc = Encounter(
                patient_id=p.id,
                type="outpatient",
                status="completed",
                started_at=when,
                ended_at=when + timedelta(minutes=15),
                reason=v.get("reason"),
                history=v.get("history"),
                examination=v.get("examination"),
                vitals=v.get("vitals") or {},
                assessment=v.get("assessment"),
                plan=v.get("plan"),
                clinician_id=clinician.id,
                diagnoses=[{"name": d, "code": None} for d in v.get("diagnoses", [])],
            )
            db.add(enc)
            db.flush()
            encounters.append(enc)
            rx = v.get("prescription")
            if not rx:
                continue
            visit_day = _d(v["date"])
            pres = Prescription(
                patient_id=p.id,
                encounter_id=enc.id,
                clinician_id=clinician.id,
                status="final",
                diagnosis="; ".join(v.get("diagnoses", [])) or None,
                advice=rx.get("advice"),
                follow_up_date=visit_day + timedelta(days=rx["follow_up_days"]) if rx.get("follow_up_days") else None,
                finalized_at=when + timedelta(minutes=14),
            )
            db.add(pres)
            db.flush()
            for pos, it in enumerate(rx["items"]):
                generic = _generic(fm, it["drug"])
                pres.items.append(
                    PrescriptionItem(
                        position=pos,
                        drug=it["drug"],
                        generic=generic,
                        dose=it["dose"],
                        frequency=it["frequency"],
                        duration_days=it.get("duration_days"),
                        instructions=it.get("instructions"),
                        checks=[],
                    )
                )
                end = None if rx.get("long_term") else visit_day + timedelta(days=it.get("duration_days") or 0)
                db.add(
                    Medication(
                        patient_id=p.id,
                        encounter_id=enc.id,
                        name=it["drug"],
                        generic=generic,
                        dose=it["dose"],
                        route="oral",
                        frequency=it["frequency"],
                        indication=pres.diagnosis,
                        start_date=visit_day,
                        end_date=end,
                        status="active" if end is None or end >= today else "stopped",
                        notes=it.get("instructions"),
                        source="prescription",
                        prescription_id=pres.id,
                    )
                )
        for o in reg["orders"]:
            visit = o.get("visit")
            db.add(
                Order(
                    patient_id=p.id,
                    encounter_id=encounters[visit].id if visit is not None and visit < len(encounters) else None,
                    clinician_id=clinician.id,
                    test_name=o["test"],
                    category=o["category"],
                    reason=o.get("reason"),
                    ordered_at=_at(_d(o["date"]), 11, 0),
                    number=orders_svc.next_number(db),
                    modality=orders_svc.guess_modality(o["test"]),
                    body_part=orders_svc.guess_body_part(o["test"]),
                )
            )
        db.commit()
        folder = reg_path.parent
        for meta in reg["documents"]:
            if not meta.get("load", True) or is_scan(meta):
                continue  # scan images become imaging studies (seed_studies)
            path = folder / meta["file"]
            try:
                doc = documents.create(
                    db,
                    clinician,
                    data=path.read_bytes(),
                    filename=path.name,
                    declared_mime=MIME.get(path.suffix.lower()),
                    scope="patient",
                    patient=p,
                    title=meta["title"],
                    kind=meta.get("kind"),
                    document_date=_d(meta.get("date")),
                )
                created.append(doc.id)
            except AppError as exc:
                logger.warning("Skipping %s: %s", path, exc.message)
        logger.info(
            "%s — %s: chart created, %d documents queued",
            p.mrn,
            p.full_name,
            sum(1 for m in reg["documents"] if m.get("load", True) and not is_scan(m)),
        )
    return created


SCAN_SUFFIXES = (".jpg", ".jpeg", ".png", ".dcm")


def is_scan(meta: dict) -> bool:
    return meta.get("kind") == "imaging" and Path(meta["file"]).suffix.lower() in SCAN_SUFFIXES


def _study_title(file: str) -> str:
    """'Radiology/2026-09-22 HRCT chest - axial (upper).dcm' → 'HRCT chest'."""
    stem = Path(file).stem
    stem = stem[11:] if len(stem) > 11 and stem[4] == "-" and stem[10] == " " else stem
    return stem.split(" - ")[0].strip()


def _modality(title: str, metas: list[dict]) -> str | None:
    from app.services.imaging import detect

    found = detect.normalise(title)
    if found in (None, "other") and any("scan image" in m["file"].lower() for m in metas):
        return "ultrasound"  # an obstetric 'anomaly scan' is an ultrasound
    return found


def seed_studies(db, clinician: User, root: Path = PATIENT_FILES) -> int:
    """The demo's scans (openly licensed images, see each folder's IMAGE_SOURCES.md) as imaging studies awaiting
    their report, and its ECG signals (PTB-XL, MIT-BIH) as ECG recordings pre-read by the on-site engine. Images of
    one examination on one day form one study. Running it again adds nothing."""
    from app.models import EcgRecording, ImagingStudy
    from app.services.ecg import intake as ecg_intake
    from app.services.imaging import intake as img_intake

    made = 0
    for reg_path in patient_folders(root):
        reg = json.loads(reg_path.read_text(encoding="utf-8"))
        p = db.scalars(select(Patient).where(Patient.mrn == reg["uhid"])).first()
        if p is None:
            continue
        folder = reg_path.parent
        groups: dict[tuple, list[dict]] = {}
        for meta in reg["documents"]:
            if meta.get("load", True) and is_scan(meta):
                groups.setdefault((meta.get("date"), _study_title(meta["file"])), []).append(meta)
        for (day, title), metas in groups.items():
            if db.scalars(
                select(ImagingStudy).where(
                    ImagingStudy.patient_id == p.id, ImagingStudy.title == title, ImagingStudy.study_date == _d(day)
                )
            ).first():
                continue
            files = [
                (Path(m["file"]).name, (folder / m["file"]).read_bytes(), MIME.get(Path(m["file"]).suffix.lower()))
                for m in metas
            ]
            try:
                img_intake.create_study(
                    db,
                    clinician,
                    p,
                    files,
                    modality=_modality(title, metas),
                    body_part=orders_svc.guess_body_part(title),
                    title=title,
                    study_date=_d(day),
                )
                made += 1
            except AppError as exc:
                logger.warning("Skipping scan %s for %s: %s", title, p.mrn, exc.message)
        for ecg in reg.get("ecg_recordings", []):
            path = folder / ecg["file"]
            if db.scalars(
                select(EcgRecording).where(EcgRecording.patient_id == p.id, EcgRecording.filename == path.name)
            ).first():
                continue
            try:
                rec = ecg_intake.create_recording(
                    db,
                    clinician,
                    path.read_bytes(),
                    path.name,
                    "text/csv",
                    patient=p,
                    location=ecg.get("location"),
                    clinical_question=ecg.get("question"),
                )
                rec.recorded_at = _at(_d(ecg["date"]), 9, 30)
                db.commit()
                ecg_intake.analyze(db, rec)
                made += 1
            except AppError as exc:
                logger.warning("Skipping ECG %s for %s: %s", path.name, p.mrn, exc.message)
    return made


def seed_today(db, clinician: User, root: Path = PATIENT_FILES) -> int:
    """Puts patients whose registration names a visit today on today's list."""
    added = 0
    today = clinic_today()
    for reg_path in patient_folders(root):
        reg = json.loads(reg_path.read_text(encoding="utf-8"))
        slot = reg.get("today")
        p = db.scalars(select(Patient).where(Patient.mrn == reg["uhid"])).first()
        if not slot or p is None:
            continue
        if db.scalar(select(Appointment).where(Appointment.patient_id == p.id, Appointment.day == today)):
            continue
        db.add(
            Appointment(
                patient_id=p.id,
                day=today,
                time=slot["time"],
                reason=slot["reason"],
                status=slot.get("status", "expected"),
                clinician_id=clinician.id,
                created_by=clinician.id,
            )
        )
        added += 1
    db.commit()
    return added


def seed_knowledge(db, admin: User) -> list[str]:
    created: list[str] = []
    if not PACKS.exists():
        return created
    for path in sorted(PACKS.glob("*/*")):
        if path.is_dir() or path.name.lower() == "readme.md":
            continue
        domain = path.parent.name.replace("-", "_")
        title = path.stem.replace("-", " ").replace("_", " ").title()
        if path.suffix == ".md":
            first = path.read_text(encoding="utf-8").splitlines()[0].lstrip("# ").strip()
            title = first or title
        try:
            doc = documents.create(
                db,
                admin,
                data=path.read_bytes(),
                filename=path.name,
                declared_mime=None,
                scope="knowledge",
                title=title,
                kind="guideline",
                domain=domain,
                source_org="MED-AI clinical knowledge pack",
                version="1.0",
            )
            created.append(doc.id)
        except AppError as exc:
            logger.info("Skipping %s: %s", path.name, exc.message)
    return created


async def _process_all(ids: list[str], hospital_id: str) -> None:
    for i, doc_id in enumerate(ids, start=1):
        await documents.process(doc_id, hospital_id)
        db = hospital_session(hospital_id)
        d = db.get(Document, doc_id)
        logger.info("[%d/%d] %s → %s%s", i, len(ids), d.title, d.status, f" ({d.error})" if d.error else "")
        db.close()


def main(argv: list[str]) -> int:
    from app.cli import _drop_root

    _drop_root()  # `docker compose exec app python -m app.seed …` runs as root: files it writes must stay the app's
    configure_logging("INFO")
    from app.main import bootstrap, run_migrations

    get_settings().uploads_dir.mkdir(parents=True, exist_ok=True)
    run_migrations()
    bootstrap()
    cmd = argv[1] if len(argv) > 1 else "demo"
    # Demo data goes into the installation's first hospital.
    db = hospitals.primary_session()
    hospital_id = require_hospital(db)
    try:
        admin = db.scalars(select(User).where(User.role == "admin")).first()
        ids: list[str] = []
        if cmd == "demo":
            from app.services import runtime_config

            cfg = runtime_config.apply_section_update(runtime_config.load(db), "branding", CLINIC)
            runtime_config.save(db, runtime_config.apply_section_update(cfg, "print", LETTERHEAD))
            clinician = seed_users(db)
            orders_svc.load_starter(db)
            ids += seed_knowledge(db, admin)
            ids += seed_patients(db, clinician)
            logger.info("%d scans and ECGs added", seed_studies(db, clinician))
            seed_today(db, clinician)
        elif cmd == "big-hospital":
            made = seed_big_hospital(db)
            print(f"{sum(1 for k in made if not k.startswith('dept:'))} accounts in OPD, Cardiology and Radiology.")
            print(f"Password for each: {BIG_HOSPITAL_PASSWORD} (changed at first sign-in).")
            return 0
        elif cmd == "today":
            print(f"Added {seed_today(db, seed_users(db))} patients to today's list")
            return 0
        elif cmd == "knowledge":
            ids += seed_knowledge(db, admin)
        elif cmd == "use-mock-ai":
            from app.services import runtime_config

            url = argv[2] if len(argv) > 2 else "http://127.0.0.1:9100/v1"
            cfg = runtime_config.load(db)
            cfg = runtime_config.apply_section_update(
                cfg, "llm", {"provider": "openai", "base_url": url, "model": "mock-clinical-llm"}
            )
            cfg = runtime_config.apply_section_update(cfg, "vision", {"use_main_llm": True})
            cfg = runtime_config.apply_section_update(cfg, "clinical", {"use_main_llm": True})
            cfg = runtime_config.apply_section_update(
                cfg, "embeddings", {"provider": "openai", "base_url": url, "model": "mock-embed"}
            )
            cfg = runtime_config.apply_section_update(
                cfg, "reranker", {"provider": "remote", "base_url": url, "model": "mock-rerank"}
            )
            runtime_config.save(db, cfg)
            print(f"All AI roles now use the mock server at {url}")
            return 0
        elif cmd == "reprocess":
            ids = [d.id for d in db.scalars(select(Document).where(Document.status.in_(["failed", "processing"])))]
        else:
            print(__doc__)
            return 2
    finally:
        db.close()
    logger.info("Processing %d documents…", len(ids))
    asyncio.run(_process_all(ids, hospital_id))
    from app.rag.vector_store import reset_clients

    reset_clients()
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
