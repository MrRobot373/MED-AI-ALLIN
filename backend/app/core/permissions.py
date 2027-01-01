"""Permission catalogue and role templates.

Access is decided by *permissions*, not by role names. A role is a named set of permissions; the hospital
administrator can create their own roles (e.g. "ICU nurse") by ticking permissions. The four original roles
(admin, clinician, viewer, front_desk) are built-in roles whose permission sets reproduce exactly what those
roles could always do.

``base_role`` ties a custom role to one of the four built-in roles for things that are about the *seat* and not
about permissions: licence seat classes and which roles must use two-step verification.

Entries marked ``planned`` belong to modules that are being merged in (imaging, ECG); they can already be
ticked in a role so roles do not need re-editing later, but nothing enforces them until the module lands.
"""

from __future__ import annotations

from dataclasses import dataclass

BASE_ROLES = ("admin", "clinician", "viewer", "front_desk")
# Built-in roles a person can hold. "doctor_admin" is an administrator who is also a treating doctor.
ROLES = (*BASE_ROLES, "doctor_admin")


@dataclass(frozen=True)
class Permission:
    key: str
    module: str
    label: str
    planned: bool = False


CATALOG: tuple[Permission, ...] = (
    # Administration
    Permission(
        "admin.manage",
        "Administration",
        "Administer the system: users, roles, settings, backups, integrations, licence",
    ),
    Permission("admin.knowledge", "Administration", "Manage the shared knowledge library"),
    Permission("branches.all", "Administration", "Work in every branch (otherwise only assigned branches)"),
    Permission(
        "templates.share", "Administration", "Create and edit prescription templates shared with the whole clinic"
    ),
    # Patients and clinical work
    Permission(
        "patients.register",
        "Patients",
        "Register patients, see the day list, upload reports (demographics and paperwork)",
    ),
    Permission("clinical.read", "Clinical", "Read clinical content: notes, results, medicines, documents"),
    Permission(
        "clinical.write",
        "Clinical",
        "All clinical writing (includes the five below, chart merging and visit exports)",
    ),
    Permission("notes.write", "Clinical", "Write consultations, problems, allergies, medicines, letters and documents"),
    Permission("vitals.write", "Clinical", "Record vitals and results by hand"),
    Permission("prescriptions.write", "Clinical", "Write, finalise and discard prescriptions; prescription templates"),
    Permission("orders.create", "Clinical", "Order investigations and update their status"),
    Permission("results.review", "Clinical", "Mark results and AI output as reviewed"),
    Permission("clinical.treating", "Clinical", "Appears as the treating clinician on encounters"),
    Permission("ai.use", "AI", "Use the AI assistant and AI tools"),
    # Departments (M4): the worklist of the departments a person works in
    Permission(
        "worklist.work",
        "Departments",
        "Work their department's worklist: schedule, start, assign orders and add results",
    ),
    Permission(
        "results.verify",
        "Departments",
        "Verify their department's results before they go to the ordering doctor",
    ),
    # Modules being merged in (not enforced yet)
    Permission("imaging.view", "Imaging", "View scans and imaging reports"),
    Permission("imaging.upload", "Imaging", "Upload scans and slides"),
    Permission("imaging.report", "Imaging", "Run the AI reading and edit imaging report drafts"),
    Permission("imaging.verify", "Imaging", "Sign and amend imaging reports (with password re-entry)"),
    Permission("ecg.view", "ECG", "View ECG recordings and reports"),
    Permission("ecg.upload", "ECG", "Upload or receive ECG recordings"),
    Permission("ecg.review", "ECG", "Review ECG findings, relabel Holter beats, send for reading or repeat"),
    Permission("ecg.sign", "ECG", "Sign and amend ECG reports (with password re-entry)"),
    Permission("ecg.live.view", "ECG", "See the Live Assist board and review its advisory flags"),
    Permission("ecg.live.manage", "ECG", "Set up Live Assist beds and device keys; see silent-mode flags"),
    Permission("nursing.vitals", "Nursing", "Record vitals and nursing notes", planned=True),
    Permission("reception.queue", "Reception", "Run the live queue", planned=True),
)
KEYS = frozenset(p.key for p in CATALOG)

# A permission that includes others (M2.3): ``clinical.write`` was the one gate for all clinical writing, so roles that
# have it keep exactly what they could do, and new roles can be given only part of it.
IMPLIES: dict[str, frozenset[str]] = {
    "clinical.write": frozenset(
        {"notes.write", "vitals.write", "prescriptions.write", "orders.create", "results.review"}
    ),
}
ENFORCED = frozenset(p.key for p in CATALOG if not p.planned)

# What a hospital administrator needs to run the hospital: people, settings and the record, read-only clinically.
ADMIN_ONLY = frozenset(
    {
        "admin.manage",
        "admin.knowledge",
        "branches.all",
        "templates.share",
        "patients.register",
        "clinical.read",
        "imaging.view",
        "ecg.view",
        "ecg.live.view",
        "ecg.live.manage",
    }
)
CLINICIAN = frozenset(
    {
        "clinical.read",
        "clinical.write",
        "clinical.treating",
        "patients.register",
        "ai.use",
        "worklist.work",
        "results.verify",
        "imaging.view",
        "imaging.upload",
        "ecg.view",
        "ecg.upload",
    }
)

# What the built-in roles can do.
BUILTIN: dict[str, frozenset[str]] = {
    # Management only (Round 1, BUG-016): an administrator runs the hospital but never diagnoses, prescribes or signs.
    # A doctor who also runs the clinic gets "doctor_admin" below.
    "admin": ADMIN_ONLY,
    # The owner-doctor of a small clinic: runs it and treats patients, with one account.
    "doctor_admin": ADMIN_ONLY | CLINICIAN,
    "clinician": CLINICIAN,
    "viewer": frozenset(
        {"clinical.read", "ai.use", "imaging.view", "ecg.view"}
    ),  # AI additionally needs the security setting "allow_viewer_ai"
    "front_desk": frozenset({"patients.register", "worklist.work", "imaging.upload", "ecg.upload"}),
}
BUILTIN_LABEL = {
    "admin": "Administrator",
    "doctor_admin": "Doctor + administrator",
    "clinician": "Clinician",
    "viewer": "Read-only",
    "front_desk": "Front desk",
}

# One-click starting points for the roles a larger hospital needs. They are copied into editable roles.
# Until finer permissions exist for a module, "clinical.write" is the coarse gate for notes AND prescriptions.
TEMPLATES: tuple[dict, ...] = (
    {
        "key": "nurse",
        "name": "Nurse",
        "base_role": "viewer",
        "description": "Reads charts, records vitals, registers patients and uses AI tools. Cannot prescribe.",
        "permissions": [
            "clinical.read",
            "patients.register",
            "ai.use",
            "vitals.write",
            "nursing.vitals",
            "ecg.live.view",
        ],
    },
    {
        "key": "doctor",
        "name": "Doctor",
        "base_role": "clinician",
        "description": "Full clinical work as the treating clinician.",
        "permissions": [
            "clinical.read",
            "clinical.write",
            "clinical.treating",
            "patients.register",
            "ai.use",
            "imaging.view",
            "imaging.upload",
            "ecg.view",
            "ecg.upload",
        ],
    },
    {
        "key": "radiologist",
        "name": "Radiologist",
        "base_role": "clinician",
        "description": "Reads and signs imaging reports. Does not prescribe or order tests.",
        "permissions": [
            "clinical.read",
            "results.review",
            "ai.use",
            "imaging.view",
            "imaging.upload",
            "imaging.report",
            "imaging.verify",
            "ecg.view",  # sees the patient's ECG reports alongside the scans
            "worklist.work",
            "results.verify",
        ],
    },
    {
        "key": "cardiologist",
        "name": "Cardiologist",
        "base_role": "clinician",
        "description": "Clinical work plus ECG review and sign-off.",
        "permissions": [
            "clinical.read",
            "clinical.write",
            "clinical.treating",
            "patients.register",
            "ai.use",
            "ecg.view",
            "ecg.upload",
            "ecg.review",
            "ecg.sign",
            "ecg.live.view",
            "imaging.view",  # a treating cardiologist reads the patient's scan reports too
            "worklist.work",
            "results.verify",
        ],
    },
    {
        "key": "technician",
        "name": "Imaging / ECG technician",
        "base_role": "viewer",
        "description": "Uploads scans and ECG recordings and sees the tracings to check them; cannot read clinical notes.",
        "permissions": ["patients.register", "imaging.upload", "ecg.upload", "ecg.view", "worklist.work"],
    },
    {
        "key": "lab_technician",
        "name": "Lab technician",
        "base_role": "viewer",
        "description": "Works the laboratory worklist and enters results; cannot read clinical notes or prescribe.",
        "permissions": ["patients.register", "worklist.work", "vitals.write"],
    },
    {
        "key": "receptionist",
        "name": "Receptionist",
        "base_role": "front_desk",
        "description": "Registration, day list and the live queue.",
        "permissions": ["patients.register", "reception.queue", "worklist.work"],
    },
    {
        "key": "manager",
        "name": "Hospital manager",
        "base_role": "admin",
        "description": "Runs the hospital's account: users, roles, settings, branches.",
        "permissions": sorted(ADMIN_ONLY),
    },
)


def permissions_for(user) -> frozenset[str]:
    """Effective permissions of a person: their custom role if they have one, else their built-in role."""
    ref = getattr(user, "role_ref", None) if getattr(user, "role_id", None) else None
    base = frozenset(ref.permissions or []) if ref is not None else BUILTIN.get(user.role, frozenset())
    return expand(base)


def expand(perms: frozenset[str] | set[str]) -> frozenset[str]:
    out = set(perms)
    for p in perms:
        out |= IMPLIES.get(p, frozenset())
    return frozenset(out)


def validate(perms: list[str], base_role: str) -> list[str]:
    """Normalised permission list for a custom role, or ValueError with a plain message."""
    unknown = sorted(set(perms) - KEYS)
    if unknown:
        raise ValueError(f"Unknown permission: {', '.join(unknown)}")
    if base_role not in BASE_ROLES:
        raise ValueError("Base role must be one of: " + ", ".join(BASE_ROLES))
    clean = sorted(set(perms))
    if ("admin.manage" in clean) != (base_role == "admin"):
        raise ValueError("A role with 'administer the system' must have base role admin, and no other role may.")
    return clean
