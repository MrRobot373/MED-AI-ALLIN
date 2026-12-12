#!/usr/bin/env python3
"""Fills a NON-production database with load-test data: several hospitals, each with doctors and thousands of
patients with visits, lab results, prescriptions and orders. Run from backend/ with the same DATA_DIR and
DATABASE_URL as the server, after the server has started once (so the schema exists):

    python ../tools/loadgen.py --hospitals 3 --patients 5000 --doctors 10 --password "Blue-Heron-Walks-0914"

Doctors are load{n}@h{h}.test (n = 0..doctors-1, h = 0..hospitals-1). Then run tools/loadtest.py with
--hospitals 3 --email-pattern "load{n}@h{h}.test". Everyone in the data is invented.
"""

from __future__ import annotations

import argparse
import random
import sys
import time
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

FIRST = [
    "Aarav",
    "Ananya",
    "Arjun",
    "Diya",
    "Ishaan",
    "Kavya",
    "Meera",
    "Nikhil",
    "Pooja",
    "Rahul",
    "Riya",
    "Rohan",
    "Sneha",
    "Tanvi",
    "Vikram",
    "Zara",
]
LAST = [
    "Bose",
    "Desai",
    "Gupta",
    "Iyer",
    "Joshi",
    "Khan",
    "Kulkarni",
    "Menon",
    "Nair",
    "Patil",
    "Rao",
    "Reddy",
    "Shah",
    "Singh",
    "Verma",
]
LABS = [
    ("Haemoglobin", "718-7", "g/dL", 12.0, 16.0),
    ("HbA1c", "4548-4", "%", 4.0, 5.6),
    ("Creatinine", "2160-0", "mg/dL", 0.6, 1.2),
    ("LDL cholesterol", "13457-7", "mg/dL", 0.0, 100.0),
    ("TSH", "3016-3", "mIU/L", 0.4, 4.0),
    ("Potassium", "2823-3", "mmol/L", 3.5, 5.1),
]
TESTS = [("CBC", "lab"), ("Lipid profile", "lab"), ("Chest X-ray PA", "radiology"), ("ECG (12-lead)", "cardiology")]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--hospitals", type=int, default=3)
    ap.add_argument("--patients", type=int, default=5000, help="per hospital")
    ap.add_argument("--doctors", type=int, default=10, help="per hospital")
    ap.add_argument("--password", required=True)
    a = ap.parse_args()

    from app import db as app_db
    from app.core.config import get_settings
    from app.core.security import hash_password
    from app.models import Encounter, Hospital, Observation, Order, Patient, Prescription, PrescriptionItem, User

    if get_settings().is_production:
        print("Refusing to fill a production database with test data.")
        return 2
    rnd = random.Random(7)
    pw = hash_password(a.password)
    today = date.today()
    t0 = time.time()
    for h in range(a.hospitals):
        sdb = app_db.system_session()
        code = f"LOAD{h}"
        hosp = sdb.query(Hospital).filter_by(code=code).one_or_none()
        if hosp is None:
            hosp = Hospital(code=code, name=f"Load Test Hospital {h}", kind="hospital", storage_key=f"load{h}")
            sdb.add(hosp)
            sdb.commit()
        hid = hosp.id
        sdb.close()
        db = app_db.hospital_session(hid)
        doctors = []
        for n in range(a.doctors):
            email = f"load{n}@h{h}.test"
            u = db.query(User).filter_by(email=email).one_or_none()
            if u is None:
                u = User(email=email, full_name=f"Dr Load {h}-{n}", role="clinician", password_hash=pw)
                db.add(u)
            doctors.append(u)
        db.commit()
        existing = db.query(Patient).count()
        for i in range(existing, a.patients):
            doc = rnd.choice(doctors)
            p = Patient(
                mrn=f"L{h}-{i:06d}", first_name=rnd.choice(FIRST), last_name=rnd.choice(LAST),
                date_of_birth=today - timedelta(days=rnd.randint(18 * 365, 85 * 365)), sex=rnd.choice(["male", "female"]),
                phone=f"9{rnd.randint(100000000, 999999999)}", synthetic=True, created_by=doc.id,
            )  # fmt: skip
            db.add(p)
            db.flush()
            for _visit in range(rnd.randint(1, 4)):
                at = datetime.now(UTC) - timedelta(days=rnd.randint(0, 720), hours=rnd.randint(0, 8))
                db.add(Encounter(patient_id=p.id, clinician_id=doc.id, type="outpatient", status="completed",
                                 started_at=at, ended_at=at + timedelta(minutes=15), reason="Follow-up"))  # fmt: skip
                for name, code_, unit, lo, hi in rnd.sample(LABS, 3):
                    val = round(rnd.uniform(lo * 0.7, hi * 1.3 if hi else 1), 1)
                    flag = "high" if val > hi else "low" if val < lo else None
                    db.add(Observation(patient_id=p.id, name=name, code=code_, value_num=val, unit=unit, ref_low=lo,
                                       ref_high=hi, flag=flag, observed_at=at, acknowledged=True))  # fmt: skip
                rx = Prescription(patient_id=p.id, clinician_id=doc.id, status="final", diagnosis="Hypertension",
                                  finalized_at=at)  # fmt: skip
                rx.items.append(PrescriptionItem(position=0, drug="Amlodipine 5 mg", dose="1 tab", frequency="OD"))
                db.add(rx)
            if rnd.random() < 0.3:
                test, cat = rnd.choice(TESTS)
                db.add(Order(patient_id=p.id, clinician_id=doc.id, test_name=test, category=cat, status="ordered",
                             ordered_at=datetime.now(UTC) - timedelta(days=rnd.randint(0, 5))))  # fmt: skip
            if i % 500 == 499:
                db.commit()
                print(f"hospital {h}: {i + 1} patients ({time.time() - t0:.0f}s)", flush=True)
        db.commit()
        db.close()
    print(f"Done in {time.time() - t0:.0f}s: {a.hospitals} hospitals × {a.patients} patients, {a.doctors} doctors each")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
