"""Investigation orders: routing to a department, the department's work on them, and matching returned
reports to them. A report uploaded by the front desk or the doctor is linked to the open order it answers
("USG abdomen" ↔ "Ultrasonography of whole abdomen") so it surfaces for review.

Status flow (M4.1)::

    ordered → scheduled → in_progress → result_ready → verified → reviewed
          ↘ cancelled (from any status before a result)

* A department adds the result (``add_result``): ``result_ready``; someone allowed to verify in that department
  verifies it (``verify``) and only then does it reach the ordering doctor. With verification switched off for the
  hospital it is verified at once.
* A report attached from outside (the patient brought it, the desk uploaded it) goes straight to ``verified``.
* The ordering doctor reads it against the order's question and marks it ``reviewed``.
"""

from __future__ import annotations

import re
from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.db import utcnow
from app.models import Counter, Department, Document, Order, OrderCatalogue, User, UserDepartment
from app.tenancy import require_hospital

STATUSES = ("ordered", "scheduled", "in_progress", "result_ready", "verified", "reviewed", "cancelled")
OPEN = ("ordered", "scheduled", "in_progress")  # waiting for a result
ACTIVE = (*OPEN, "result_ready")  # still the department's work
BACK = ("verified", "reviewed")  # the result has reached the doctor
STATUS_LABEL = {
    "ordered": "Ordered",
    "scheduled": "Scheduled",
    "in_progress": "In progress",
    "result_ready": "Result ready — to verify",
    "verified": "Result back",
    "reviewed": "Reviewed",
    "cancelled": "Cancelled",
}
# What a department may move an order to by hand. A result and its verification have their own steps.
MOVES: dict[str, frozenset[str]] = {
    "ordered": frozenset({"scheduled", "in_progress", "cancelled"}),
    "scheduled": frozenset({"ordered", "scheduled", "in_progress", "cancelled"}),
    "in_progress": frozenset({"scheduled", "cancelled"}),
    "result_ready": frozenset({"in_progress"}),  # sent back: the result needs redoing
}
URGENCY_RANK = {"stat": 0, "urgent": 1, "routine": 2}
MODALITIES = ("xray", "ct", "mri", "ultrasound", "mammography", "ecg", "echo", "tmt", "holter", "endoscopy", "pft")

TEST_GROUPS: dict[str, tuple[str, ...]] = {
    "ultrasound": ("usg", "ultrasound", "ultrasonography", "sonography", "sonogram", "doppler"),
    "xray": ("x-ray", "xray", "x ray", "radiograph", "cxr", "skiagram"),
    "ct": ("ct", "cect", "ncct", "hrct", "computed tomography", "ct scan"),
    "mri": ("mri", "mr imaging", "magnetic resonance"),
    "ecg": ("ecg", "ekg", "electrocardiogram"),
    "echo": ("echo", "2d echo", "echocardiogram", "echocardiography"),
    "tmt": ("tmt", "treadmill", "stress test", "exercise ecg"),
    "endoscopy": ("endoscopy", "ogd", "ugi scopy", "gastroscopy", "colonoscopy"),
    "cbc": ("cbc", "complete blood count", "haemogram", "hemogram", "blood count"),
    "lft": ("lft", "liver function"),
    "kft": ("kft", "rft", "renal function", "kidney function", "creatinine"),
    "lipid": ("lipid", "cholesterol"),
    "hba1c": ("hba1c", "glycated", "glycosylated", "a1c"),
    "glucose": ("fbs", "ppbs", "rbs", "blood sugar", "glucose"),
    "thyroid": ("tft", "thyroid", "tsh"),
    "urine": ("urine routine", "urinalysis", "urine r/m", "urine culture", "urine"),
    "stool": ("stool",),
    "pancreas": ("amylase", "lipase"),
    "hpylori": ("h. pylori", "h pylori", "helicobacter", "urea breath"),
    "electrolytes": ("electrolytes", "sodium", "potassium"),
    "uacr": ("uacr", "microalbumin", "albumin creatinine"),
    "vitamin": ("vitamin d", "vitamin b12", "b12"),
    "pft": ("pft", "spirometry", "pulmonary function"),
}
REGIONS = (
    "abdomen",
    "chest",
    "pelvis",
    "kub",
    "brain",
    "head",
    "neck",
    "spine",
    "knee",
    "thyroid",
    "liver",
    "kidney",
    "renal",
    "cardiac",
    "heart",
)
CATEGORY_OF = {
    "tmt": "cardiology",
    "ultrasound": "radiology",
    "xray": "radiology",
    "ct": "radiology",
    "mri": "radiology",
    "ecg": "cardiology",
    "echo": "cardiology",
    "endoscopy": "other",
    "pft": "other",
}


def _groups(text: str) -> set[str]:
    low = f" {text.lower()} "
    found = set()
    for group, words in TEST_GROUPS.items():
        for w in words:
            if re.search(r"(?<![a-z])" + re.escape(w) + r"(?![a-z])", low):
                found.add(group)
                break
    return found


def _regions(text: str) -> set[str]:
    low = text.lower()
    return {r for r in REGIONS if r in low}


def guess_modality(test_name: str) -> str | None:
    for g in sorted(_groups(test_name)):
        if g in MODALITIES:
            return g
    return None


def guess_body_part(test_name: str) -> str | None:
    found = sorted(_regions(test_name), key=lambda r: test_name.lower().index(r))
    return found[0].title() if found else None


def guess_category(test_name: str) -> str:
    for g in _groups(test_name):
        if g in CATEGORY_OF:
            return CATEGORY_OF[g]
    return "lab"


def match_score(order: Order, doc: Document, text: str = "") -> float:
    order_groups = _groups(order.test_name)
    if not order_groups:
        return 0.0
    head = f"{doc.title} {doc.filename} {doc.kind or ''}"
    head_groups = _groups(head)
    body_groups = _groups(text[:3000])
    score = 2.0 * len(order_groups & head_groups) + 1.0 * len(order_groups & body_groups)
    if score == 0:
        return 0.0
    oreg = _regions(order.test_name)
    if oreg:
        dreg = _regions(head + " " + text[:1500])
        score += 1.0 if oreg & dreg else -0.5
    return score


def open_orders(db: Session, patient_id: str) -> list[Order]:
    return list(
        db.scalars(
            select(Order)
            .where(Order.patient_id == patient_id, Order.status.in_(OPEN))
            .order_by(Order.ordered_at.desc())
        )
    )


def attach(db: Session, order: Order, doc: Document) -> None:
    """A report from outside answers the order: it goes straight back to the doctor."""
    _link(order, doc)
    order.status = "verified"
    order.verified_at, order.verified_by = order.result_at, None


def _link(order: Order, doc: Document) -> None:
    order.result_document_id = doc.id
    order.result_at = utcnow()
    order.status_note = None
    if doc.encounter_id is None and order.encounter_id:
        doc.encounter_id = order.encounter_id


def auto_match(db: Session, doc: Document, text: str) -> Order | None:
    """Link a newly processed report to the best open order, if one clearly matches."""
    if doc.patient_id is None or doc.identity_status == "mismatch":
        return None
    if db.scalar(select(Order).where(Order.result_document_id == doc.id)) is not None:
        return None
    # A report can only answer an order placed before it (one day of slack for same-day paperwork).
    candidates = [
        o
        for o in open_orders(db, doc.patient_id)
        if doc.document_date is None or doc.document_date >= o.ordered_at.date() - timedelta(days=1)
    ]
    scored = sorted(((match_score(o, doc, text), o) for o in candidates), key=lambda x: -x[0])
    if not scored or scored[0][0] < 1.0:
        return None
    if len(scored) > 1 and scored[1][0] == scored[0][0]:
        # Two equally good candidates — take the oldest open one (asked for first).
        best = min((o for s, o in scored if s == scored[0][0]), key=lambda o: o.ordered_at)
    else:
        best = scored[0][1]
    attach(db, best, doc)
    return best


# ---------------------------------------------------------------------------------------------
# Numbers, catalogue and the department's work (M4)
# ---------------------------------------------------------------------------------------------


def next_number(db: Session) -> str:
    """ORD-2026-00042, with the hospital's own prefix in front if it set one."""
    from app.services import runtime_config

    key = f"ORD-{utcnow().year}"
    row = db.get(Counter, (require_hospital(db), key))
    if row is None:
        row = Counter(key=key, value=0)
        db.add(row)
    row.value += 1
    db.flush()
    own = runtime_config.load(db).numbering.order_prefix.strip()
    return f"{own}{key}-{row.value:05d}"


def catalogue(db: Session, q: str | None = None, active_only: bool = True, limit: int = 500) -> list[OrderCatalogue]:
    stmt = select(OrderCatalogue)
    if active_only:
        stmt = stmt.where(OrderCatalogue.is_active.is_(True))
    rows = list(db.scalars(stmt.order_by(OrderCatalogue.category, OrderCatalogue.name)))
    if q:
        words = q.lower().split()
        rows = [r for r in rows if all(w in f"{r.name} {r.aliases or ''}".lower() for w in words)]
    return rows[:limit]


def validate_catalogue(db: Session, data: dict, current: OrderCatalogue | None = None) -> dict:
    out = dict(data)
    if out.get("name") is not None:
        out["name"] = " ".join(out["name"].split())
        clash = db.scalars(select(OrderCatalogue).where(OrderCatalogue.name == out["name"])).first()
        if clash is not None and clash is not current:
            raise AppError("This test is already in the list.", status_code=409)
    if out.get("department_id") and db.get(Department, out["department_id"]) is None:
        raise AppError("That department does not exist.", status_code=422)
    if out.get("modality") and out["modality"] not in MODALITIES:
        raise AppError("Unknown kind of test (modality).", status_code=422)
    return out


# A starting list a hospital can load and then edit (M4.2). Preparation is what the patient is told on the slip.
STARTER: tuple[tuple[str, str, str | None, str | None, str | None, str], ...] = (
    # name, category, modality, body part, preparation, other names
    ("X-ray chest PA view", "radiology", "xray", "Chest", None, "cxr, chest x-ray, xray chest"),
    ("X-ray lumbosacral spine AP/lateral", "radiology", "xray", "Spine", None, "x-ray ls spine, lumbar spine"),
    ("X-ray knee AP/lateral", "radiology", "xray", "Knee", None, "x-ray knee"),
    (
        "USG abdomen and pelvis",
        "radiology",
        "ultrasound",
        "Abdomen",
        "Fasting 6 hours. Drink 4–5 glasses of water 1 hour before and do not pass urine until the scan.",
        "ultrasound abdomen, usg whole abdomen, sonography abdomen",
    ),
    ("USG KUB", "radiology", "ultrasound", "KUB", "Full bladder: drink 4–5 glasses of water 1 hour before.", "kub"),
    ("USG thyroid", "radiology", "ultrasound", "Thyroid", None, "ultrasound neck, thyroid scan"),
    ("CT brain (plain)", "radiology", "ct", "Brain", None, "ncct head, ct head"),
    (
        "CECT abdomen",
        "radiology",
        "ct",
        "Abdomen",
        "Fasting 4 hours. Bring your latest creatinine report. Tell the staff about any allergy to contrast.",
        "ct abdomen contrast",
    ),
    (
        "MRI brain",
        "radiology",
        "mri",
        "Brain",
        "Remove all metal. Tell the staff if you have a pacemaker, implant or metal fragments.",
        "mr brain",
    ),
    (
        "MRI lumbosacral spine",
        "radiology",
        "mri",
        "Spine",
        "Remove all metal. Tell the staff about any implant.",
        "mri ls spine",
    ),
    ("ECG (12-lead)", "cardiology", "ecg", "Heart", None, "ekg, electrocardiogram"),
    ("2D Echo", "cardiology", "echo", "Heart", None, "echocardiography, echo"),
    (
        "TMT (treadmill test)",
        "cardiology",
        "tmt",
        "Heart",
        "Light meal 2 hours before. Wear comfortable shoes. Ask your doctor about stopping beta-blockers.",
        "stress test",
    ),
    (
        "Holter monitoring (24 hours)",
        "cardiology",
        "holter",
        "Heart",
        "Bathe before the test; the device stays on for 24 hours.",
        "holter",
    ),
    ("CBC (complete blood count)", "lab", None, None, None, "haemogram, hemogram, blood count"),
    ("Fasting blood sugar", "lab", None, None, "Fasting 8–10 hours (water allowed).", "fbs, glucose fasting"),
    ("Post-prandial blood sugar", "lab", None, None, "Two hours after a normal meal.", "ppbs"),
    ("HbA1c", "lab", None, None, None, "glycated haemoglobin, a1c"),
    ("Lipid profile", "lab", None, None, "Fasting 10–12 hours (water allowed).", "cholesterol, lipids"),
    ("Liver function test", "lab", None, None, None, "lft"),
    ("Kidney function test", "lab", None, None, None, "kft, rft, renal function, creatinine"),
    ("Serum electrolytes", "lab", None, None, None, "sodium, potassium"),
    ("Thyroid profile (T3, T4, TSH)", "lab", None, None, None, "tft, tsh, thyroid"),
    (
        "Urine routine and microscopy",
        "lab",
        None,
        None,
        "First morning sample in the container from the lab.",
        "urine r/m",
    ),
    ("Urine albumin/creatinine ratio", "lab", None, None, None, "uacr, microalbumin"),
    ("Vitamin D (25-OH)", "lab", None, None, None, "vit d"),
    ("Vitamin B12", "lab", None, None, None, "b12"),
)


def load_starter(db: Session) -> int:
    """Add the starter tests the hospital does not have yet. Returns how many were added."""
    have = {n.lower() for n in db.scalars(select(OrderCatalogue.name))}
    added = 0
    for name, category, modality, body, prep, aliases in STARTER:
        if name.lower() in have:
            continue
        db.add(
            OrderCatalogue(
                name=name, category=category, modality=modality, body_part=body, preparation=prep, aliases=aliases
            )
        )
        added += 1
    db.flush()
    return added


def member_of(db: Session, user: User, department_id: str | None) -> bool:
    if department_id is None:
        return False
    return db.get(UserDepartment, (user.id, department_id)) is not None


def may_work(db: Session, user: User, order: Order) -> bool:
    """A department's worklist is worked by its members; administrators can step in anywhere."""
    if not user.can("worklist.work"):
        return False
    return user.can("admin.manage") or member_of(db, user, order.department_id)


def may_verify(db: Session, user: User, order: Order) -> bool:
    if not user.can("results.verify"):
        return False
    return user.can("admin.manage") or member_of(db, user, order.department_id)


# A result is clinical data, not paperwork (Round 1, BUG-018). Department front-desk staff may file the result
# paper only while the hospital has results verified before they reach the doctor: a technician or doctor then
# checks it. With verification off, only those who may record results add them.
RESULT_PERMISSIONS = ("vitals.write", "results.verify", "results.review")


def may_enter_result(db: Session, user: User, order: Order) -> bool:
    from app.services import runtime_config

    if not may_work(db, user, order):
        return False
    return any(user.can(p) for p in RESULT_PERMISSIONS) or runtime_config.load(db).orders.verify_results


def require_work(db: Session, user: User, order: Order) -> None:
    if order.department_id is None:
        raise AppError("This order is not with a department.", status_code=409, code="no_department")
    if not may_work(db, user, order):
        raise AppError("Only the department's own staff can work on this order.", status_code=403)


def move(db: Session, user: User, order: Order, to: str, *, when=None, note: str | None = None) -> None:
    """A hand move on the worklist: schedule, start, put back, send a result back, cancel."""
    require_work(db, user, order)
    if to not in MOVES.get(order.status, frozenset()):
        raise AppError(
            f"An order that is '{STATUS_LABEL.get(order.status, order.status)}' cannot be moved to "
            f"'{STATUS_LABEL.get(to, to)}'.",
            status_code=409,
            code="bad_move",
        )
    needs_reason = to == "cancelled" or (order.status == "result_ready" and to == "in_progress")
    if needs_reason and not (note or "").strip():
        raise AppError("Say why.", status_code=422, code="reason_required")
    if to == "scheduled":
        if when is None:
            raise AppError("Choose when.", status_code=422)
        order.scheduled_for = when
    if to == "in_progress":
        order.started_at = order.started_at or utcnow()
    if to == "ordered":
        order.scheduled_for = None
    order.status = to
    order.status_note = (note or "").strip() or None


def add_result(db: Session, user: User, order: Order, doc: Document) -> None:
    """The department's result for the order. Waits for verification unless the hospital switched that off."""
    from app.services import runtime_config

    require_work(db, user, order)
    if order.status not in ACTIVE:
        raise AppError("This order already has its result, or was cancelled.", status_code=409)
    _link(order, doc)
    order.started_at = order.started_at or order.result_at
    if runtime_config.load(db).orders.verify_results:
        order.status = "result_ready"
    else:
        order.status, order.verified_at, order.verified_by = "verified", utcnow(), user.id


def verify(db: Session, user: User, order: Order) -> None:
    if order.status != "result_ready":
        raise AppError("There is no result waiting to be verified.", status_code=409)
    if not may_verify(db, user, order):
        raise AppError("Only someone allowed to verify results in this department can verify it.", status_code=403)
    order.status, order.verified_at, order.verified_by = "verified", utcnow(), user.id


def assign(db: Session, user: User, order: Order, assignee_id: str | None) -> User | None:
    require_work(db, user, order)
    if assignee_id is None:
        order.assigned_to = None
        return None
    person = db.get(User, assignee_id)
    if person is None or not person.is_active or not member_of(db, person, order.department_id):
        raise AppError("Choose someone who works in this department.", status_code=422)
    order.assigned_to = person.id
    return person
