"""What kind of study this is: the modality (X-ray, CT …), the discipline that reads it and the body part.

Several sources can say, and they are weighed in this order: what the person chose when uploading, the DICOM header
(tag 0008,0060 and the body-part tag), the order the study answers, then words in the file names, title and report.
Each decision keeps its source and a confidence, and a DICOM header that contradicts the order or the person's choice
is reported, because a CT uploaded against an X-ray order is a mistake someone should see."""

from __future__ import annotations

import re
from dataclasses import dataclass, field

# modality → (discipline, label)
MODALITIES: dict[str, tuple[str, str]] = {
    "xray": ("radiology", "X-ray"),
    "ct": ("radiology", "CT"),
    "mri": ("radiology", "MRI"),
    "ultrasound": ("radiology", "Ultrasound"),
    "mammography": ("radiology", "Mammography"),
    "fluoroscopy": ("radiology", "Fluoroscopy"),
    "nuclear": ("radiology", "Nuclear medicine / PET"),
    "fundus": ("ophthalmology", "Fundus photograph"),
    "oct": ("ophthalmology", "OCT"),
    "slit_lamp": ("ophthalmology", "Slit-lamp photograph"),
    "dermoscopy": ("dermatology", "Dermoscopy"),
    "clinical_photo": ("dermatology", "Clinical photograph"),
    "slide": ("histopathology", "Histopathology slide"),
    "cytology": ("histopathology", "Cytology smear"),
    "other": ("general", "Other image"),
}
DISCIPLINE_LABEL = {
    "radiology": "Radiology",
    "histopathology": "Histopathology",
    "ophthalmology": "Ophthalmology",
    "dermatology": "Dermatology",
    "general": "General",
}

# DICOM modality codes (PS3.3 CID 29) that matter here.
DICOM_CODES = {
    "CR": "xray",
    "DX": "xray",
    "RG": "xray",
    "XA": "fluoroscopy",
    "RF": "fluoroscopy",
    "CT": "ct",
    "MR": "mri",
    "US": "ultrasound",
    "IVUS": "ultrasound",
    "MG": "mammography",
    "PT": "nuclear",
    "NM": "nuclear",
    "OP": "fundus",
    "OPT": "oct",
    "SM": "slide",
    "XC": "clinical_photo",
}

# Words → modality. Checked as whole words, the more specific first.
_WORDS: list[tuple[str, tuple[str, ...]]] = [
    ("oct", ("oct", "optical coherence")),
    ("fundus", ("fundus", "retina", "retinal", "fundoscopy")),
    ("slit_lamp", ("slit lamp", "slit-lamp", "anterior segment")),
    ("dermoscopy", ("dermoscopy", "dermatoscopy", "dermoscopic", "dermatoscope")),
    ("cytology", ("cytology", "fnac", "pap smear", "smear")),
    ("slide", ("histopathology", "histology", "biopsy", "h&e", "h and e", "hpe", "slide", "punch", "excision")),
    ("mammography", ("mammography", "mammogram", "mammo")),
    ("ct", ("ct", "cect", "ncct", "hrct", "computed tomography", "ct scan", "cta")),
    ("mri", ("mri", "mr imaging", "magnetic resonance", "mra", "mrcp")),
    ("ultrasound", ("usg", "ultrasound", "ultrasonography", "sonography", "sonogram", "doppler")),
    ("fluoroscopy", ("fluoroscopy", "barium", "hsg", "ivp", "ivu")),
    ("nuclear", ("pet", "pet-ct", "spect", "bone scan", "scintigraphy")),
    ("xray", ("x-ray", "xray", "x ray", "radiograph", "cxr", "skiagram", "pa view", "ap view", "opg")),
    ("clinical_photo", ("skin photo", "lesion photo", "rash", "clinical photo", "wound photo")),
]

BODY_PARTS: list[tuple[str, tuple[str, ...]]] = [
    ("Chest", ("chest", "thorax", "lung", "lungs", "cxr", "pulmonary")),
    ("Abdomen", ("abdomen", "abdominal", "liver", "gall bladder", "gallbladder", "pancreas", "spleen")),
    ("Pelvis", ("pelvis", "pelvic", "uterus", "ovary", "ovaries", "prostate", "bladder")),
    ("KUB", ("kub", "kidney", "kidneys", "renal", "ureter")),
    ("Brain", ("brain", "head", "skull", "cranial", "intracranial")),
    ("Neck", ("neck", "thyroid", "cervical soft")),
    (
        "Spine",
        ("spine", "spinal", "lumbar", "lumbosacral", "dorsal spine", "cervical spine", "thoracic spine", "ls spine"),
    ),
    ("Knee", ("knee",)),
    ("Hip", ("hip",)),
    ("Shoulder", ("shoulder",)),
    ("Hand / wrist", ("hand", "wrist")),
    ("Ankle / foot", ("ankle", "foot")),
    ("Heart", ("heart", "cardiac")),
    ("Breast", ("breast", "mammo", "mammography", "mammogram")),
    ("Eye", ("eye", "retina", "fundus", "macula", "optic disc")),
    ("Skin", ("skin", "lesion", "mole", "naevus", "nevus")),
    ("Teeth / jaw", ("opg", "dental", "mandible", "jaw")),
]
DICOM_BODY_PART = {
    "CHEST": "Chest",
    "THORAX": "Chest",
    "LUNG": "Chest",
    "ABDOMEN": "Abdomen",
    "PELVIS": "Pelvis",
    "KIDNEY": "KUB",
    "HEAD": "Brain",
    "BRAIN": "Brain",
    "SKULL": "Brain",
    "NECK": "Neck",
    "CSPINE": "Spine",
    "TSPINE": "Spine",
    "LSPINE": "Spine",
    "SPINE": "Spine",
    "KNEE": "Knee",
    "HIP": "Hip",
    "SHOULDER": "Shoulder",
    "HAND": "Hand / wrist",
    "WRIST": "Hand / wrist",
    "FOOT": "Ankle / foot",
    "ANKLE": "Ankle / foot",
    "HEART": "Heart",
    "BREAST": "Breast",
    "EYE": "Eye",
}


def modality_from_text(text: str | None) -> str | None:
    """The modality named first in the text ("Chest X-ray … CT advised" is an X-ray)."""
    low = (text or "").lower().replace("_", " ")
    best: tuple[int, int, str] | None = None
    for rank, (modality, words) in enumerate(_WORDS):
        for w in words:
            m = re.search(r"(?<![a-z0-9])" + re.escape(w) + r"(?![a-z0-9])", low)
            if m and (best is None or (m.start(), rank) < best[:2]):
                best = (m.start(), rank, modality)
    return best[2] if best else None


def body_part_from_text(text: str | None) -> str | None:
    low = (text or "").lower().replace("_", " ")
    best: tuple[int, str] | None = None
    for part, words in BODY_PARTS:
        for w in words:
            m = re.search(r"(?<![a-z0-9])" + re.escape(w) + r"(?![a-z0-9])", low)
            if m and (best is None or m.start() < best[0]):
                best = (m.start(), part)
    return best[1] if best else None


def normalise(value: str | None) -> str | None:
    """A modality from any spelling (a DICOM code, 'X-Ray', 'usg', 'Fundus Photography') or None."""
    if not value:
        return None
    clean = value.strip()
    if clean.lower() in MODALITIES:
        return clean.lower()
    if clean.upper() in DICOM_CODES:
        return DICOM_CODES[clean.upper()]
    return modality_from_text(clean)


def dicom_body_part(header: dict) -> str | None:
    raw = str(header.get("BodyPartExamined") or "").upper().replace(" ", "")
    if raw in DICOM_BODY_PART:
        return DICOM_BODY_PART[raw]
    return body_part_from_text(f"{header.get('StudyDescription') or ''} {header.get('SeriesDescription') or ''}")


@dataclass
class Decision:
    modality: str = "other"
    discipline: str = "general"
    body_part: str | None = None
    detail: dict = field(default_factory=dict)  # stored on the study: how each value was decided
    warnings: list[str] = field(default_factory=list)  # contradictions worth an alert

    def as_detection(self) -> dict:
        return {**self.detail, "warnings": self.warnings}


def decide(
    *,
    declared_modality: str | None = None,
    declared_body_part: str | None = None,
    dicom_header: dict | None = None,
    order_modality: str | None = None,
    order_body_part: str | None = None,
    order_test: str | None = None,
    texts: list[str] | None = None,
) -> Decision:
    dicom_header = dicom_header or {}
    text = " ".join(t for t in (texts or []) if t)
    candidates: list[tuple[str, str | None, float]] = [
        ("person", normalise(declared_modality), 1.0),
        ("dicom", DICOM_CODES.get(str(dicom_header.get("Modality") or "").upper()), 0.98),
        ("order", normalise(order_modality) or modality_from_text(order_test), 0.9),
        ("text", modality_from_text(text), 0.6),
    ]
    d = Decision()
    chosen = next(((src, m, c) for src, m, c in candidates if m), ("default", "other", 0.2))
    d.modality = chosen[1] or "other"
    d.discipline = MODALITIES.get(d.modality, MODALITIES["other"])[0]
    d.detail["modality"] = {"value": d.modality, "source": chosen[0], "confidence": chosen[2]}

    dicom_m = candidates[1][1]
    for src, m, _c in candidates:
        if src in ("person", "order") and m and dicom_m and m != dicom_m and not _compatible(m, dicom_m):
            who = "the person uploading" if src == "person" else "the order"
            d.warnings.append(
                f"The DICOM header says {MODALITIES[dicom_m][1]} but {who} says {MODALITIES[m][1]}. "
                "Check that the right study was uploaded."
            )
    order_m = candidates[2][1]
    if order_m and chosen[0] in ("person",) and d.modality != order_m and not _compatible(d.modality, order_m):
        d.warnings.append(
            f"The order is for {MODALITIES[order_m][1]} but this study was uploaded as {MODALITIES[d.modality][1]}."
        )

    parts = [
        ("person", declared_body_part.strip() if declared_body_part and declared_body_part.strip() else None, 1.0),
        ("dicom", dicom_body_part(dicom_header) if dicom_header else None, 0.95),
        ("order", order_body_part or body_part_from_text(order_test), 0.9),
        ("text", body_part_from_text(text), 0.6),
    ]
    part = next(((src, p, c) for src, p, c in parts if p), None)
    if part:
        d.body_part = part[1][:80]
        d.detail["body_part"] = {"value": d.body_part, "source": part[0], "confidence": part[2]}
    return d


def _compatible(a: str, b: str) -> bool:
    """X-ray and its relatives (fluoroscopy, mammography) are not worth an alert against each other."""
    xr = {"xray", "fluoroscopy", "mammography"}
    return a == b or (a in xr and b in xr)


def label(modality: str) -> str:
    return MODALITIES.get(modality, MODALITIES["other"])[1]


def title_for(modality: str, body_part: str | None) -> str:
    lab = label(modality)
    return f"{lab} — {body_part}" if body_part and modality not in ("other",) else (body_part or lab)
