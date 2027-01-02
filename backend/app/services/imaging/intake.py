"""Taking a study in (M5.1–5.2): every file is checked like any upload, stored encrypted, its DICOM header read,
the frames worth looking at rendered once as previews, and the study is tied to the order it answers."""

from __future__ import annotations

import hashlib
import re
from datetime import date
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core import storage
from app.core.errors import AppError, Conflict, NotFound
from app.db import utcnow
from app.models import Counter, ImagingAlert, ImagingImage, ImagingStudy, Order, Patient, User
from app.services import audit, departments, documents, hospitals, runtime_config
from app.services import orders as orders_svc
from app.services.imaging import detect, pixels
from app.tenancy import require_hospital

# Orders an imaging study can answer: radiology, plus anything ordered with an imaging modality.
IMAGING_ORDER_CATEGORIES = ("radiology",)


def next_number(db: Session) -> str:
    """IMG-2026-00042: the study's accession number, printed on the report."""
    key = f"IMG-{utcnow().year}"
    row = db.get(Counter, (require_hospital(db), key))
    if row is None:
        row = Counter(key=key, value=0)
        db.add(row)
    row.value += 1
    db.flush()
    own = runtime_config.load(db).numbering.order_prefix.strip()
    return f"{own}{key}-{row.value:05d}"


def _safe(name: str) -> str:
    return re.sub(r"[^A-Za-z0-9._-]+", "_", Path(name).name)[:100] or "file"


def _dicom_date(value) -> date | None:
    v = str(value or "")
    if len(v) == 8 and v.isdigit():
        try:
            return date(int(v[:4]), int(v[4:6]), int(v[6:]))
        except ValueError:
            return None
    return None


def _name_tokens(text: str) -> set[str]:
    return {t for t in re.split(r"[^a-z]+", text.lower()) if len(t) > 1}


def identity_warning(patient: Patient, header: dict) -> str | None:
    """A DICOM file whose patient name shares no word with the patient it was uploaded to."""
    raw = str(header.get("PatientName") or "").replace("^", " ")
    theirs = _name_tokens(raw)
    if not theirs or theirs <= {"anonymous", "anon", "unknown", "test", "patient"}:
        return None
    ours = _name_tokens(f"{patient.first_name or ''} {patient.last_name or ''}")
    if ours and not (theirs & ours):
        return (
            f"The DICOM file names the patient as '{raw.strip()[:80]}', which does not match "
            f"{patient.full_name}. Check that this study belongs to this patient."
        )
    return None


def is_imaging_order(order: Order) -> bool:
    return order.category in IMAGING_ORDER_CATEGORIES or (order.modality or "") in detect.MODALITIES


def open_imaging_orders(db: Session, patient_id: str) -> list[Order]:
    rows = db.scalars(
        select(Order)
        .where(Order.patient_id == patient_id, Order.status.in_(orders_svc.ACTIVE))
        .order_by(Order.ordered_at.desc())
    )
    return [o for o in rows if is_imaging_order(o)]


def _pick_order(
    db: Session, patient: Patient, order_id: str | None, guess: detect.Decision
) -> tuple[Order | None, str]:
    if order_id:
        order = db.get(Order, order_id)
        if order is None or order.patient_id != patient.id:
            raise NotFound("Order not found for this patient.")
        if order.status not in orders_svc.ACTIVE:
            raise AppError("This order already has its result, or was cancelled.", status_code=409)
        if db.scalars(select(ImagingStudy.id).where(ImagingStudy.order_id == order.id)).first():
            raise Conflict("A study is already uploaded for this order. Add the files to that study instead.")
        return order, "chosen"
    taken = set(db.scalars(select(ImagingStudy.order_id).where(ImagingStudy.patient_id == patient.id)))
    matching = []
    for o in open_imaging_orders(db, patient.id):
        if o.id in taken:
            continue
        om = detect.normalise(o.modality) or detect.modality_from_text(o.test_name)
        if guess.modality == "other" or om is None or detect._compatible(om, guess.modality):
            matching.append(o)
    # Only an unambiguous match is linked by itself; with two open scans the person chooses.
    return (matching[0], "auto") if len(matching) == 1 else (None, "none")


def create_study(
    db: Session,
    user: User,
    patient: Patient,
    files: list[tuple[str, bytes, str | None]],
    *,
    order_id: str | None = None,
    modality: str | None = None,
    body_part: str | None = None,
    title: str | None = None,
    clinical_question: str | None = None,
    study_date: date | None = None,
    encounter_id: str | None = None,
) -> ImagingStudy:
    cfg = runtime_config.load(db)
    if not files:
        raise AppError("Choose the images to upload.")
    if len(files) > cfg.imaging.max_files:
        raise AppError(f"A study can have at most {cfg.imaging.max_files} files.", status_code=413)
    if modality and detect.normalise(modality) is None:
        raise AppError(f"Unknown modality '{modality}'.", status_code=422)

    checked: list[dict] = []
    seen: set[str] = set()
    for name, data, declared in files:
        mime, family = documents.check_upload(data, name, declared)
        sha = hashlib.sha256(data).hexdigest()
        if sha in seen:
            continue
        seen.add(sha)
        kind = "dicom" if family == "dicom" else "image" if family == "image" else "report"
        entry = {"name": name, "data": data, "mime": mime, "family": family, "kind": kind, "sha": sha, "header": {}}
        if kind == "dicom":
            try:
                entry["header"] = pixels.dicom_header(data)
            except Exception as exc:
                raise AppError(f"'{name}' could not be read as DICOM.", status_code=415) from exc
        checked.append(entry)

    earlier = db.scalars(
        select(ImagingImage)
        .join(ImagingStudy)
        .where(ImagingStudy.patient_id == patient.id, ImagingImage.sha256.in_(seen))
    ).first()
    if earlier is not None and len(seen) == 1:
        raise Conflict("This file was already uploaded for this patient.", code="duplicate")

    first_header = next((e["header"] for e in checked if e["header"]), {})
    report_text = _report_text(checked)
    texts = [title or "", *(e["name"] for e in checked), report_text[:3000]]
    guess = detect.decide(
        declared_modality=modality, declared_body_part=body_part, dicom_header=first_header, texts=texts
    )
    order, link = _pick_order(db, patient, order_id, guess)
    decision = guess
    if order is not None:
        decision = detect.decide(
            declared_modality=modality,
            declared_body_part=body_part,
            dicom_header=first_header,
            order_modality=order.modality,
            order_body_part=order.body_part,
            order_test=order.test_name,
            texts=texts,
        )
    warnings = list(decision.warnings)
    who = identity_warning(patient, first_header)
    if who:
        warnings.append(who)

    department_id = (order.department_id if order else None) or departments.route_order(
        db, "radiology", patient.registered_branch_id
    )
    study = ImagingStudy(
        patient_id=patient.id,
        number=next_number(db),
        order_id=order.id if order else None,
        encounter_id=encounter_id or (order.encounter_id if order else None),
        department_id=department_id,
        discipline=decision.discipline,
        modality=decision.modality,
        body_part=decision.body_part,
        title=(
            (title or "").strip()
            or (order.test_name if order else detect.title_for(decision.modality, decision.body_part))
        )[:200],
        clinical_question=((clinical_question or "").strip() or (order.reason if order else None) or None),
        study_date=study_date or _dicom_date(first_header.get("StudyDate")) or utcnow().date(),
        status="uploaded",
        detection={**decision.as_detection(), "warnings": warnings, "order_link": link},
        dicom={k: v for k, v in first_header.items() if k not in ("PatientName", "PatientID")},
        report_text=report_text or None,
        uploaded_by=user.id,
    )
    db.add(study)
    db.flush()

    folder = hospitals.uploads_root(db) / "imaging" / patient.id
    folder.mkdir(parents=True, exist_ok=True)
    for pos, e in enumerate(checked):
        path = folder / f"{study.id}_{pos:03d}_{_safe(e['name'])}"
        storage.write(path, e["data"])
        frames = pixels.frame_count(e["header"]) if e["kind"] == "dicom" else 1
        img = ImagingImage(
            study_id=study.id,
            position=pos,
            kind=e["kind"],
            filename=Path(e["name"]).name[:300],
            mime_type=e["mime"],
            size_bytes=len(e["data"]),
            sha256=e["sha"],
            storage_path=str(path),
            frames=frames,
            key_frames=[],
            meta={"header": e["header"]} if e["header"] else {},
        )
        if e["kind"] in ("image", "dicom"):
            _store_previews(img, e["data"], cfg.imaging.max_key_frames)
        elif e.get("needs_ocr"):
            img.meta = {**img.meta, "needs_ocr": True}
        study.images.append(img)

    for w in warnings:
        db.add(
            ImagingAlert(
                study_id=study.id,
                patient_id=patient.id,
                kind="identity" if "names the patient" in w else "modality",
                severity="warning",
                title="Patient name does not match" if "names the patient" in w else "Study type does not match",
                detail=w,
            )
        )
    if order is not None and order.status in ("ordered", "scheduled"):
        order.status, order.started_at = "in_progress", order.started_at or utcnow()
    db.commit()
    audit.record(
        db,
        user,
        "imaging.upload",
        f"Uploaded {study.title} ({len(checked)} file{'s' if len(checked) != 1 else ''})",
        entity_type="imaging_study",
        entity_id=study.id,
        patient_id=patient.id,
        details={"modality": study.modality, "order_id": study.order_id, "files": len(checked)},
    )
    return study


def add_files(db: Session, user: User, study: ImagingStudy, files: list[tuple[str, bytes, str | None]]) -> int:
    """More files for a study that is not signed yet (the rest of a series, the report that came later)."""
    if study.status == "signed":
        raise AppError("This study is signed. Amend the report instead of adding files.", status_code=409)
    cfg = runtime_config.load(db)
    if len(study.images) + len(files) > cfg.imaging.max_files:
        raise AppError(f"A study can have at most {cfg.imaging.max_files} files.", status_code=413)
    have = {i.sha256 for i in study.images}
    folder = hospitals.uploads_root(db) / "imaging" / study.patient_id
    folder.mkdir(parents=True, exist_ok=True)
    added, texts = 0, []
    for name, data, declared in files:
        mime, family = documents.check_upload(data, name, declared)
        sha = hashlib.sha256(data).hexdigest()
        if sha in have:
            continue
        have.add(sha)
        kind = "dicom" if family == "dicom" else "image" if family == "image" else "report"
        header = pixels.dicom_header(data) if kind == "dicom" else {}
        pos = len(study.images)
        path = folder / f"{study.id}_{pos:03d}_{_safe(name)}"
        storage.write(path, data)
        img = ImagingImage(
            study_id=study.id,
            position=pos,
            kind=kind,
            filename=Path(name).name[:300],
            mime_type=mime,
            size_bytes=len(data),
            sha256=sha,
            storage_path=str(path),
            frames=pixels.frame_count(header) if header else 1,
            key_frames=[],
            meta={"header": header} if header else {},
        )
        if kind in ("image", "dicom"):
            _store_previews(img, data, cfg.imaging.max_key_frames)
        else:
            entry = {"family": family, "mime": mime, "data": data, "name": name, "kind": kind}
            texts.append(_report_text([entry]))
            if entry.get("needs_ocr"):
                img.meta = {**img.meta, "needs_ocr": True}
        study.images.append(img)
        added += 1
    if texts:
        study.report_text = "\n\n".join(t for t in [study.report_text or "", *texts] if t) or None
    if added and study.status in ("draft_ready", "failed"):
        study.status = "uploaded"  # the draft no longer covers every file; it can be drafted again
    db.commit()
    audit.record(
        db,
        user,
        "imaging.add_files",
        f"Added {added} file(s) to {study.title}",
        entity_type="imaging_study",
        entity_id=study.id,
        patient_id=study.patient_id,
    )
    return added


def _report_text(entries: list[dict]) -> str:
    from app.ingestion import parsers

    parts = []
    for e in entries:
        if e["kind"] != "report":
            continue
        try:
            pages = parsers.parse(e["data"], e["mime"]).pages
        except Exception:
            pages = []
        text = "\n".join((p.get("text") or "").strip() for p in pages).strip()
        if len(text) < documents.SCANNED_PAGE_MIN_CHARS and e["family"] == "pdf":
            e["needs_ocr"] = True  # a scanned report: the vision model reads it when the study is analysed
        if text:
            parts.append(f"[{Path(e['name']).name}]\n{text}")
    return "\n\n".join(parts)[:60000]


def _store_previews(img: ImagingImage, data: bytes, max_key_frames: int) -> None:
    """Render the frames worth looking at once, so viewing and the AI do not decode the original every time."""
    try:
        if img.kind == "dicom":
            keys = pixels.key_frames(img.frames, max_key_frames if img.frames > 1 else 1)
            previews = {}
            for f in keys:
                path = f"{img.storage_path}.f{f}.png"
                storage.write(Path(path), pixels.render_dicom_frame(data, f))
                previews[str(f)] = path
        else:
            keys = [0]
            path = f"{img.storage_path}.f0.png"
            storage.write(Path(path), pixels.image_to_png(data))
            previews = {"0": path}
        img.key_frames = keys
        img.meta = {**(img.meta or {}), "previews": previews}
    except Exception as exc:  # a file that passed the checks but will not render still keeps its original
        img.meta = {**(img.meta or {}), "preview_error": str(exc)[:300]}


def preview(img: ImagingImage, frame: int | None = None, *, enhanced: bool = False, window: str | None = None) -> bytes:
    """A PNG of one frame: a stored preview when there is one, otherwise rendered from the original now."""
    previews = (img.meta or {}).get("previews") or {}
    frame = img.key_frames[len(img.key_frames) // 2] if frame is None and img.key_frames else (frame or 0)
    if frame < 0 or frame >= max(img.frames, 1):
        raise NotFound("No such frame.")
    if window and img.kind == "dicom":  # a CT window is rendered from the original's Hounsfield values each time
        return pixels.render_dicom_frame(storage.read(Path(img.storage_path)), frame, window=window)
    if str(frame) in previews and storage.exists(Path(previews[str(frame)])):
        png = storage.read(Path(previews[str(frame)]))
    else:
        original = storage.read(Path(img.storage_path))
        png = pixels.render_dicom_frame(original, frame) if img.kind == "dicom" else pixels.image_to_png(original)
    return pixels.enhance_png(png) if enhanced else png


def remove_files(img: ImagingImage) -> None:
    for path in [img.storage_path, *((img.meta or {}).get("previews") or {}).values()]:
        try:
            storage.delete(Path(path))
        except Exception:
            pass
