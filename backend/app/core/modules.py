"""The product's modules. A package (chosen by the MED-AI provider) says which modules a hospital may use;
switches inside the hospital (M1.3) can turn allowed modules off."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Module:
    key: str
    label: str
    description: str
    planned: bool = False  # listed so packages can include it; the screens arrive in a later milestone


CATALOG: tuple[Module, ...] = (
    Module("core", "Patients and records", "Patient register, charts, visits, documents and history. Always on."),
    Module("front_desk", "Front desk", "Registration, report upload at the desk and the day list."),
    Module("tokens", "Queue tokens", "Token numbers, waiting room display and calling the next patient."),
    Module("consult", "Consultation and prescriptions", "Visit notes, prescriptions, follow-ups and printing."),
    Module(
        "medicine_ai", "Medicine suggestions", "AI medicine review: what was given last time, what to consider now."
    ),
    Module("ai_assistant", "AI assistant", "Ask questions about a patient's records and the knowledge library."),
    Module("ai_consult", "AI consultation support", "Pre-visit brief, differential second look, dose review."),
    Module("report_reading", "Report reading", "Reads uploaded lab reports and scans into structured results."),
    Module("orders", "Orders", "Tests and investigations ordered from a visit, tracked to the result."),
    Module(
        "imaging",
        "Imaging (MED VISION)",
        "Scans and slides with an AI draft report, radiologist sign-off and scan chat.",
    ),
    Module("ecg", "ECG", "12-lead ECG and Holter: AI analysis, critical-result alerts and cardiologist sign-off."),
    Module(
        "ecg_live",
        "Live Assist (bedside ECG)",
        "Advisory flags from bedside-monitor ECG streams in OT / ICU (larger hospitals). Never replaces monitor alarms.",
    ),
    Module("letters", "Certificates and letters", "Medical certificates, fitness certificates, referrals."),
    Module("knowledge", "Knowledge library", "The hospital's own guidelines and protocols, searchable by AI."),
    Module("integrations", "Integrations", "Partner API keys, webhooks and data exports."),
)
KEYS = tuple(m.key for m in CATALOG)
BY_KEY = {m.key: m for m in CATALOG}
ALWAYS_ON = frozenset({"core"})


def validate(modules: list[str]) -> list[str]:
    unknown = sorted(set(modules) - set(KEYS))
    if unknown:
        raise ValueError(f"Unknown module(s): {', '.join(unknown)}")
    return sorted(set(modules) | ALWAYS_ON, key=KEYS.index)


# Limits a package may set. 0 = none allowed; missing / None = no limit.
LIMIT_KEYS = ("clinicians", "staff", "branches", "patients", "ai_runs_month", "storage_gb")

# What a package lets the hospital customize (M2.10). A hospital without a package may customize everything.
CUSTOMIZATION: tuple[tuple[str, str], ...] = (
    ("white_label", "Own product name and tagline; no “Powered by MED-AI”"),
    ("menus", "Rename and hide menu items"),
    ("custom_fields", "Own fields on patient registration and visits"),
)
CUSTOMIZATION_KEYS = tuple(k for k, _ in CUSTOMIZATION)


def validate_customization(keys: list[str]) -> list[str]:
    unknown = sorted(set(keys) - set(CUSTOMIZATION_KEYS))
    if unknown:
        raise ValueError(f"Unknown customization(s): {', '.join(unknown)}")
    return [k for k in CUSTOMIZATION_KEYS if k in keys]


# Starting packages (the provider edits them in the console). Limits are a sensible start, not a price list.
DEFAULT_PACKAGES: tuple[dict, ...] = (
    {
        "code": "clinic_basic",
        "name": "Clinic Basic",
        "description": "One doctor's clinic: patients, prescriptions, letters. No AI.",
        "modules": ["core", "front_desk", "consult", "letters"],
        "limits": {"clinicians": 2, "staff": 3, "branches": 1},
        "customization": [],
    },
    {
        "code": "clinic_ai",
        "name": "Clinic AI",
        "description": "Clinic with patient history analysis, report reading and medicine suggestions.",
        "modules": [
            "core",
            "front_desk",
            "tokens",
            "consult",
            "medicine_ai",
            "ai_assistant",
            "ai_consult",
            "report_reading",
            "orders",
            "letters",
            "knowledge",
        ],
        "limits": {"clinicians": 5, "staff": 10, "branches": 2, "ai_runs_month": 3000},
        "customization": ["menus", "custom_fields"],
    },
    {
        "code": "imaging_centre",
        "name": "Imaging Centre",
        "description": "Radiology / dermatology centre: image reading only.",
        "modules": ["core", "front_desk", "imaging", "report_reading"],
        "limits": {"clinicians": 5, "staff": 10, "branches": 1, "ai_runs_month": 5000},
        "customization": ["menus", "custom_fields"],
    },
    {
        "code": "lab",
        "name": "Laboratory",
        "description": "Pathology lab: reads reports and images.",
        "modules": ["core", "front_desk", "report_reading", "imaging"],
        "limits": {"clinicians": 3, "staff": 10, "branches": 2, "ai_runs_month": 5000},
        "customization": ["menus", "custom_fields"],
    },
    {
        "code": "hospital",
        "name": "Hospital",
        "description": "Departments, many doctors, orders, imaging and integrations.",
        "modules": [
            "core",
            "front_desk",
            "tokens",
            "consult",
            "medicine_ai",
            "ai_assistant",
            "ai_consult",
            "report_reading",
            "orders",
            "imaging",
            "letters",
            "knowledge",
            "integrations",
        ],
        "limits": {},
        "customization": list(CUSTOMIZATION_KEYS),
    },
    {
        "code": "hospital_cardiac",
        "name": "Hospital + Cardiac",
        "description": "Everything, including ECG and live ECG monitoring.",
        "modules": list(KEYS),
        "limits": {},
        "customization": list(CUSTOMIZATION_KEYS),
    },
)
