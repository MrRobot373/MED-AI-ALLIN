"""Checks on a report before anyone relies on it, whether the AI wrote it or a person edited it (M5.3).

They do not change what the reader decides; they point at what a careful second reader would point at: findings
and impression that disagree on side or size, a serious finding in the findings that the impression dropped, a
serious finding nobody flagged, words that belong to another modality, numbers the images could not have given,
and reassurance a report should not contain."""

from __future__ import annotations

import re

QUALITIES = ("diagnostic", "limited", "non_diagnostic")
STATUSES = ("normal", "abnormal", "indeterminate")
SEVERITIES = ("critical", "urgent")

# term → severity of the red flag it raises when it is present and not negated.
CRITICAL_TERMS: dict[str, str] = {
    "tension pneumothorax": "critical",
    "pneumothorax": "critical",
    "pneumoperitoneum": "critical",
    "free air under": "critical",
    "free intraperitoneal air": "critical",
    "aortic dissection": "critical",
    "pulmonary embolism": "critical",
    "intracranial haemorrhage": "critical",
    "intracranial hemorrhage": "critical",
    "subdural haematoma": "critical",
    "subdural hematoma": "critical",
    "extradural haematoma": "critical",
    "epidural hematoma": "critical",
    "subarachnoid haemorrhage": "critical",
    "subarachnoid hemorrhage": "critical",
    "midline shift": "critical",
    "herniation": "critical",
    "acute infarct": "critical",
    "perforation": "critical",
    "bowel obstruction": "urgent",
    "volvulus": "critical",
    "ectopic pregnancy": "critical",
    "torsion": "critical",
    "cord compression": "critical",
    "retinal detachment": "critical",
    "papilloedema": "urgent",
    "papilledema": "urgent",
    "central retinal artery occlusion": "critical",
    "fracture": "urgent",
    "consolidation": "urgent",
    "large effusion": "urgent",
    "malignant": "urgent",
    "malignancy": "urgent",
    "carcinoma": "urgent",
    "melanoma": "urgent",
    "metastas": "urgent",
}
NEGATIONS = (
    "no ",
    "no evidence of",
    "without",
    "not ",
    "negative for",
    "absence of",
    "absent",
    "free of",
    "rule out",
    "ruled out",
    "r/o",
    "nil ",
    "unremarkable",
)
SIDED = (
    "lung",
    "hemithorax",
    "pleural",
    "costophrenic",
    "kidney",
    "renal",
    "ovary",
    "adnexa",
    "breast",
    "knee",
    "hip",
    "shoulder",
    "eye",
    "hemisphere",
    "frontal",
    "parietal",
    "temporal",
    "occipital",
    "lobe",
    "femur",
    "radius",
    "ulna",
    "humerus",
    "tibia",
    "clavicle",
    "rib",
    "zone",
)
# Words that name the same side-able structure.
SAME_ORGAN = {
    "hemithorax": "lung",
    "zone": "lung",
    "lobe": "lung",
    "costophrenic": "lung",
    "pleural": "lung",
    "renal": "kidney",
}
# Words that do not belong in a report of this modality.
FOREIGN_TERMS: dict[str, tuple[str, ...]] = {
    "xray": (
        "hounsfield",
        "attenuation",
        "hyperintense",
        "hypointense",
        "t2",
        "flair",
        "diffusion restriction",
        "echogenic",
        "hypoechoic",
        "enhancing",
        "axial section",
        "post-contrast",
    ),
    "ultrasound": ("hounsfield", "hyperintense", "hypointense", "flair", "radiolucent"),
    "ct": ("echogenic", "hypoechoic", "hyperechoic", "t2 hyperintense", "flair"),
    "mri": ("hounsfield", "echogenic", "hypoechoic", "radiolucent"),
}
DISMISSIVE = (
    r"nothing to worry about",
    r"no need to worry",
    r"no cause for concern",
    r"no need (?:for|of) (?:any )?follow[- ]?up",
    r"completely normal(?:, no further action)?",
    r"no further (?:action|evaluation|investigation) (?:is )?(?:needed|required)",
)
_NUM = re.compile(r"(\d+(?:\.\d+)?)\s*(mm|cm|ml|cc|hu|%)", re.I)


def _s(v, n: int = 2000) -> str:
    return str(v).strip()[:n] if v not in (None, "") else ""


def _list(v) -> list:
    return v if isinstance(v, list) else [] if v in (None, "") else [v]


def normalise(raw: dict) -> dict:
    """Whatever the model returned, in the shape the report version stores."""
    raw = raw if isinstance(raw, dict) else {}
    quality = _s(raw.get("image_quality")).lower().replace("-", "_").replace(" ", "_")
    findings = []
    for f in _list(raw.get("findings"))[:40]:
        if isinstance(f, dict):
            status = _s(f.get("status")).lower()
            text = _s(f.get("text") or f.get("observation") or f.get("finding"))
            if text:
                findings.append(
                    {
                        "area": _s(f.get("area") or f.get("organ_or_region") or f.get("category"), 80) or "General",
                        "status": status if status in STATUSES else "indeterminate",
                        "text": text,
                    }
                )
        elif _s(f):
            findings.append({"area": "General", "status": "indeterminate", "text": _s(f)})
    impression = raw.get("impression")
    if isinstance(impression, str):
        impression = [x for x in re.split(r"\n+|(?<=\.)\s+(?=\d+\.)", impression) if x.strip()]
    impression = [re.sub(r"^\s*\d+[.)]\s*", "", _s(x, 600)) for x in _list(impression)][:12]
    red = []
    for r in _list(raw.get("red_flags"))[:12]:
        if isinstance(r, dict) and _s(r.get("flag")):
            sev = _s(r.get("severity")).lower()
            red.append(
                {
                    "flag": _s(r.get("flag"), 300),
                    "severity": sev if sev in SEVERITIES else "urgent",
                    "action": _s(r.get("action") or r.get("recommended_action"), 300),
                }
            )
        elif isinstance(r, str) and r.strip():
            red.append({"flag": _s(r, 300), "severity": "urgent", "action": ""})
    measures = []
    for m in _list(raw.get("measurements"))[:30]:
        if isinstance(m, dict) and _s(m.get("name")) and _s(m.get("value") or m.get("value_raw")):
            measures.append(
                {
                    "name": _s(m.get("name"), 120),
                    "value": _s(m.get("value") or m.get("value_raw"), 60),
                    "unit": _s(m.get("unit"), 20),
                    "normal": _s(m.get("normal") or m.get("normal_reference_range"), 80) or None,
                    "abnormal": bool(m.get("abnormal") or m.get("is_abnormal")),
                }
            )
    return {
        "image_quality": quality if quality in QUALITIES else "diagnostic",
        "technique": _s(raw.get("technique") or raw.get("examination_technique"), 1000) or None,
        "findings": findings,
        "impression": [x for x in impression if x],
        "recommendation": _s(raw.get("recommendation"), 1500) or None,
        "red_flags": red,
        "measurements": measures,
        "differentials": [
            _s(x, 300) for x in _list(raw.get("differentials") or raw.get("differential_considerations")) if _s(x)
        ][:10],
        "comparison": _s(raw.get("comparison") or raw.get("comparison_with_prior"), 1500) or None,
        "answers_question": _s(raw.get("answers_question"), 1500) or None,
        "limitations": [_s(x, 300) for x in _list(raw.get("limitations") or raw.get("technical_limitations")) if _s(x)][
            :10
        ],
    }


def findings_text(findings: list[dict]) -> str:
    return "\n".join(
        f"{f['area']}: {f['text']}" if f.get("area") and f["area"] != "General" else f["text"] for f in findings
    )


def mentions(text: str, term: str) -> bool:
    """The term is said, and not as 'no …' / 'without …' in the same clause."""
    low = text.lower()
    for clause in re.split(r"[.;\n]|,\s*(?:but|however)\s", low):
        idx = clause.find(term)
        while idx != -1:
            before = clause[max(0, idx - 60) : idx]
            if not any(neg in f" {before}" for neg in NEGATIONS):
                return True
            idx = clause.find(term, idx + 1)
    return False


def _sides(text: str) -> dict[str, set[str]]:
    out: dict[str, set[str]] = {}
    for m in re.finditer(r"\b(left|right|bilateral)\s+(?:\w+\s+){0,2}?(" + "|".join(SIDED) + r")", text.lower()):
        out.setdefault(SAME_ORGAN.get(m.group(2), m.group(2)), set()).add(m.group(1))
    return out


def check(
    report: dict, modality: str, *, has_pixels: bool, source_text: str = "", question: str | None = None
) -> tuple[dict, list[dict]]:
    """Returns the report with red flags completed and reassurance removed, and the list of checks:
    [{kind, severity: info|warning|critical, title, detail}]."""
    report = dict(report)
    checks: list[dict] = []
    ftext = findings_text(report.get("findings") or [])
    itext = "\n".join(report.get("impression") or [])
    alltext = f"{report.get('technique') or ''}\n{ftext}\n{itext}\n{report.get('recommendation') or ''}"

    # Side: the impression puts a finding on a side the findings never mention for that organ.
    fs, is_ = _sides(ftext), _sides(itext)
    for organ, sides in is_.items():
        if organ in fs and not (sides & fs[organ]) and "bilateral" not in sides | fs[organ]:
            checks.append(
                {
                    "kind": "laterality",
                    "severity": "warning",
                    "title": f"Side does not match for {organ}",
                    "detail": f"Findings describe the {'/'.join(sorted(fs[organ]))} {organ}; the impression says "
                    f"{'/'.join(sorted(sides))}.",
                }
            )

    # Size: the same structure measured differently in findings and impression.
    for m in report.get("measurements") or []:
        name = m["name"].lower()
        nums = set()
        for sentence in re.split(r"[.;\n]", itext.lower()):
            if name.split()[0] in sentence:
                nums |= {float(n) for n, _u in _NUM.findall(sentence)}
        try:
            value = float(re.findall(r"\d+(?:\.\d+)?", m["value"])[0])
        except (IndexError, ValueError):
            continue
        if nums and value not in nums and len(nums) == 1:
            checks.append(
                {
                    "kind": "measurement",
                    "severity": "warning",
                    "title": f"Measurement differs: {m['name']}",
                    "detail": f"Measured as {m['value']} {m['unit']}".strip()
                    + f", but the impression gives {next(iter(nums)):g}.",
                }
            )

    # Serious findings: dropped from the impression, and present but not flagged.
    flagged = " ".join(r["flag"].lower() for r in report.get("red_flags") or [])
    seen_terms: set[str] = set()
    for term, severity in CRITICAL_TERMS.items():
        if any(term in t and t != term for t in seen_terms):
            continue  # "tension pneumothorax" already covers "pneumothorax"
        in_findings, in_impression = mentions(ftext, term), mentions(itext, term)
        if not (in_findings or in_impression):
            continue
        seen_terms.add(term)
        if in_findings and not in_impression and itext.strip():
            checks.append(
                {
                    "kind": "dropped_finding",
                    "severity": "critical" if severity == "critical" else "warning",
                    "title": f"'{term}' is in the findings but not the impression",
                    "detail": "A serious finding described in the body of the report should be carried into the impression.",
                }
            )
        if term not in flagged:
            report.setdefault("red_flags", []).append(
                {
                    "flag": term[0].upper() + term[1:],
                    "severity": severity,
                    "action": "Confirm and inform the treating doctor.",
                    "auto": True,
                }
            )

    # Words from another modality.
    for word in FOREIGN_TERMS.get(modality, ()):
        if re.search(r"(?<![a-z])" + re.escape(word) + r"(?![a-z])", alltext.lower()):
            checks.append(
                {
                    "kind": "terminology",
                    "severity": "warning",
                    "title": f"'{word}' is not a word for this kind of study",
                    "detail": "Check that the report describes this study and not another one.",
                }
            )
            break

    # Numbers: with no images, every measurement must come from the report text that was supplied.
    if not has_pixels and report.get("measurements"):
        kept = []
        for m in report["measurements"]:
            digits = re.findall(r"\d+(?:\.\d+)?", m["value"])
            if digits and all(d in source_text for d in digits):
                kept.append(m)
            else:
                checks.append(
                    {
                        "kind": "ungrounded",
                        "severity": "warning",
                        "title": f"Removed a measurement with no source: {m['name']}",
                        "detail": "There are no images in this study and the value is not in the report supplied.",
                    }
                )
        report["measurements"] = kept

    # Reassurance does not belong in a report.
    for field in ("recommendation",):
        value = report.get(field) or ""
        for pat in DISMISSIVE:
            value = re.sub(pat, "", value, flags=re.I)
        report[field] = re.sub(r"\s{2,}", " ", value).strip(" .,;") or None
    lines = []
    for line in report.get("impression") or []:
        cleaned = line
        for pat in DISMISSIVE:
            cleaned = re.sub(pat, "", cleaned, flags=re.I)
        cleaned = re.sub(r"\s{2,}", " ", cleaned).strip(" ,;")
        if re.search(r"[A-Za-z0-9]", cleaned):
            lines.append(cleaned)
    report["impression"] = lines

    if report.get("image_quality") == "non_diagnostic":
        checks.append(
            {
                "kind": "quality",
                "severity": "warning",
                "title": "Images are not diagnostic",
                "detail": "The draft says the images cannot be read reliably. Consider repeating the study.",
            }
        )
    if not report.get("impression"):
        checks.append(
            {
                "kind": "incomplete",
                "severity": "info",
                "title": "No impression",
                "detail": "Add the conclusion before signing.",
            }
        )
    if question and not report.get("answers_question"):
        checks.append(
            {
                "kind": "question",
                "severity": "info",
                "title": "The clinical question is not answered",
                "detail": f"Asked: {question[:300]}",
            }
        )
    return report, checks
