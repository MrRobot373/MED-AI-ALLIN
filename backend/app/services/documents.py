"""Document lifecycle: validate → store → parse (vision transcription for images and
scanned pages) → identity check → lab extraction → chunk → index (dense + BM25)."""

from __future__ import annotations

import contextlib
import hashlib
import re
import uuid
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.core import storage
from app.core.clock import today as clinic_today
from app.core.config import get_settings
from app.core.errors import AppError, Conflict
from app.core.logging import get_logger
from app.db import hospital_session, system_session, utcnow
from app.ingestion import chunking, identity, labs, parsers
from app.models import Chunk, Document, Observation, Patient, User
from app.rag import indexing
from app.services import audit, consent, entitlements, hospitals, runtime_config, vision

logger = get_logger(__name__)

KINDS = (
    "lab_report",
    "imaging",
    "discharge_summary",
    "clinical_note",
    "prescription",
    "referral",
    "pathology",
    "ecg",
    "consent",
    "guideline",
    "protocol",
    "drug_reference",
    "textbook",
    "other",
)

_KIND_HINTS = [
    ("discharge_summary", ("discharge summary", "date of discharge", "discharged on")),
    ("lab_report", ("reference range", "lab report", "laboratory", "specimen", "hba1c", "complete blood count")),
    ("imaging", ("radiology", "impression:", "ct scan", "mri", "x-ray", "ultrasound", "oct ", "fundus")),
    ("pathology", ("histopathology", "biopsy", "cytology")),
    ("ecg", ("ecg", "electrocardiogram", "qrs", "qtc")),
    ("prescription", ("rx", "prescription", "sig:", "dispense")),
    ("referral", ("referral", "referred to", "kindly see")),
    ("clinical_note", ("chief complaint", "history of present illness", "assessment", "plan:")),
]

SCANNED_PAGE_MIN_CHARS = 40
MAX_VISION_PAGES = 20


def guess_kind(text: str, filename: str) -> str:
    hay = (filename + " " + text[:4000]).lower()
    for kind, hints in _KIND_HINTS:
        if any(h in hay for h in hints):
            return kind
    return "other"


_DATE_PATTERNS = [
    re.compile(r"\b(?:date|collected|reported|visit date|report date)\s*[:\-]?\s*(\d{4}-\d{2}-\d{2})", re.IGNORECASE),
    re.compile(r"\b(\d{4}-\d{2}-\d{2})\b"),
]


def guess_date(text: str) -> date | None:
    for pat in _DATE_PATTERNS:
        m = pat.search(text[:5000])
        if m:
            try:
                return date.fromisoformat(m.group(1))
            except ValueError:
                continue
    return None


def check_upload(data: bytes, filename: str, declared_mime: str | None) -> tuple[str, str]:
    """Every check an uploaded file passes before it is stored: not empty, within the size limits, a supported type
    whose content matches its name, a readable PDF/image/DICOM of sensible size, and the virus scan.
    Returns (mime type, family: pdf | image | dicom | text …)."""
    settings = get_settings()
    if len(data) == 0:
        raise AppError("The file is empty.")
    if len(data) > settings.upload_max_mb * 1024 * 1024:
        raise AppError(f"File exceeds the {settings.upload_max_mb} MB limit.", status_code=413)
    mime = parsers.detect_mime(filename, declared_mime)
    if mime is None:
        raise AppError(
            "Unsupported file type. Use PDF, DOCX, XLSX, CSV, TXT, MD, JSON, PNG, JPG, WEBP or DICOM.", status_code=415
        )
    if not parsers.verify_magic(parsers.SUPPORTED[mime], data):
        raise AppError("File content does not match its extension.", status_code=415)
    family = parsers.SUPPORTED[mime]
    if family == "pdf":
        from app.ingestion import pdf as pdf_io

        pdf_io.check_limits(data, settings.upload_max_pdf_pages)
    elif family == "image":
        from app.ingestion import pdf as pdf_io

        pdf_io.guard_image(data, settings.upload_max_image_pixels)
    elif family == "dicom":
        from app.ingestion import dicom as dicom_io

        try:
            too_big = dicom_io.pixel_count(data) > settings.upload_max_image_pixels * 4
        except Exception as exc:
            raise AppError("This DICOM file could not be read.", status_code=415) from exc
        if too_big:
            raise AppError("This DICOM study is larger than the supported size.", status_code=413)

    from app.services import scan

    scan.check(data, filename)
    return mime, family


def create(
    db: Session,
    user: User,
    *,
    data: bytes,
    filename: str,
    declared_mime: str | None,
    scope: str,
    patient: Patient | None = None,
    title: str | None = None,
    kind: str | None = None,
    domain: str | None = None,
    source_org: str | None = None,
    version: str | None = None,
    document_date: date | None = None,
    encounter_id: str | None = None,
) -> Document:
    if kind and kind not in KINDS:
        raise AppError(f"Unknown document type '{kind}'.")
    if document_date and document_date > clinic_today():
        raise AppError("The report date is in the future. Check the date on the report.", status_code=422)
    mime, _family = check_upload(data, filename, declared_mime)

    sha = hashlib.sha256(data).hexdigest()
    dup_q = select(Document).where(Document.sha256 == sha, Document.scope == scope, Document.status != "archived")
    if patient:
        dup_q = dup_q.where(Document.patient_id == patient.id)
    existing = db.scalars(dup_q).first()
    if existing:
        raise Conflict(f"This file was already uploaded as '{existing.title}'.", code="duplicate")
    # The very same file already in another patient's chart (Round 1, D-25): one of the two is in the wrong chart.
    elsewhere = None
    if patient is not None:
        elsewhere = db.scalars(
            select(Document).where(
                Document.sha256 == sha,
                Document.scope == "patient",
                Document.patient_id != patient.id,
                Document.status != "archived",
            )
        ).first()

    doc_id = uuid.uuid4().hex
    safe_name = re.sub(r"[^A-Za-z0-9._-]+", "_", Path(filename).name)[:120] or "file"
    folder = hospitals.uploads_root(db) / scope / (patient.id if patient else "library")
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f"{doc_id}_{safe_name}"
    storage.write(path, data)

    doc = Document(
        id=doc_id,
        scope=scope,
        patient_id=patient.id if patient else None,
        encounter_id=encounter_id,
        title=(title or Path(filename).stem.replace("_", " ")).strip()[:300] or "Untitled",
        filename=Path(filename).name[:300],
        mime_type=mime,
        size_bytes=len(data),
        sha256=sha,
        storage_path=str(path),
        kind=kind or "other",
        domain=domain,
        source_org=source_org,
        version=version,
        document_date=document_date,
        status="processing",
        identity_status="n/a" if scope == "knowledge" else "unverified",
        review_status="pending" if scope == "patient" else "reviewed",
        extraction={"kind_auto": kind is None, **({"same_file_in": elsewhere.patient_id} if elsewhere else {})},
        uploaded_by=user.id,
    )
    db.add(doc)
    db.commit()
    audit.record(
        db,
        user,
        "document.upload",
        f"Uploaded '{doc.title}' ({scope})",
        entity_type="document",
        entity_id=doc.id,
        patient_id=doc.patient_id,
        details={"filename": doc.filename, "size": doc.size_bytes, "mime": mime},
    )
    return doc


def stuck_ids(older_than_seconds: int = 120) -> list[tuple[str, str]]:
    """Documents (id, hospital) that were mid-processing when the server stopped (not touched for a couple
    of minutes), across every hospital."""
    from datetime import timedelta

    cutoff = utcnow() - timedelta(seconds=older_than_seconds)
    db = system_session()
    try:
        return [
            (r[0], r[1])
            for r in db.execute(
                select(Document.id, Document.hospital_id)
                .where(Document.status == "processing", Document.updated_at < cutoff)
                .order_by(Document.created_at)
            )
        ]
    finally:
        db.close()


async def process(document_id: str, hospital_id: str) -> None:
    """Background ingestion. Uses its own DB session (runs after the response), bound to the document's
    hospital."""
    db = hospital_session(hospital_id)
    try:
        doc = db.get(Document, document_id)
        if doc is None:
            return
        try:
            await _process(db, doc)
        except Exception as exc:
            logger.warning("Ingestion failed for %s", document_id, exc_info=True)
            db.rollback()
            doc = db.get(Document, document_id)
            if doc is not None:
                doc.status = "failed"
                doc.error = getattr(exc, "message", None) or str(exc) or exc.__class__.__name__
                db.commit()
    finally:
        db.close()


async def _process(db: Session, doc: Document) -> None:
    cfg = runtime_config.load(db)
    if doc.patient_id:  # de-identification: this patient's identifiers are replaced in what leaves the server
        from app.ai import deid

        patient = db.get(Patient, doc.patient_id)
        if patient is not None:
            deid.register_patient(patient)
    data = storage.read(doc.storage_path)
    parsed = parsers.parse(data, doc.mime_type)
    pages = parsed.pages
    methods: dict[int, str] = {p["page"]: "text" for p in pages}
    # A signed consent form is kept as it is; and where the hospital requires AI consent, AI does not read the
    # files of a patient who has not agreed (M3.4). The file is stored either way.
    no_ai = None
    if doc.kind == "consent":
        no_ai = "Consent forms are kept as they are, not read by AI."
    elif doc.patient_id and not consent.ai_allowed(db, doc.patient_id):
        no_ai = "Not read by AI: the patient has not agreed to AI help."
    if no_ai and parsed.kind in ("image", "dicom", "pdf") and not "".join(p["text"] for p in pages).strip():
        extraction = dict(doc.extraction)
        extraction["not_read"] = no_ai
        doc.extraction = extraction
        doc.status, doc.error, doc.page_count, doc.chunk_count = "ready", None, len(pages), 0
        db.commit()
        return

    if no_ai:
        pass
    elif parsed.kind == "image":
        text = await vision.transcribe(cfg, data)
        pages = [{"page": 1, "text": text}]
        methods = {1: "vision"}
    elif parsed.kind == "dicom":
        from app.ingestion import dicom

        meta = dicom.metadata_text(data)
        description = await vision.transcribe(cfg, dicom.render_png(data, cfg.vision.max_image_dimension))
        pages = [{"page": 1, "text": f"{meta}\n\n{description}"}]
        methods = {1: "dicom+vision"}
        if doc.document_date is None and (d := dicom.study_date(data)):
            doc.document_date = date.fromisoformat(d)
        if doc.extraction.get("kind_auto"):
            doc.kind = "imaging"
    elif parsed.kind == "pdf":
        scanned = [p for p in pages if len(p["text"].strip()) < SCANNED_PAGE_MIN_CHARS]
        if scanned:
            from app.ingestion import pdf as pdf_io

            for p in scanned[:MAX_VISION_PAGES]:
                png, _ = pdf_io.render_png(data, p["page"], dpi=150)
                p["text"] = await vision.transcribe(cfg, png)
                methods[p["page"]] = "vision"

    full_text = "\n\n".join(p["text"] for p in pages)
    if not full_text.strip():
        raise AppError("No readable text could be extracted from this file.")

    if doc.extraction.get("kind_auto") and doc.kind == "other":
        doc.kind = guess_kind(full_text, doc.filename)
    if doc.document_date is None:
        guessed = guess_date(full_text)
        if guessed and guessed > clinic_today() + timedelta(days=1):
            # a date read from the text that lies in the future is a misread or a typing error (Round 1, D-24)
            doc.extraction = {
                **doc.extraction,
                "date_note": f"The report gives {guessed.isoformat()}, a date in the future; check it.",
            }
            guessed = None
        doc.document_date = guessed

    extraction = dict(doc.extraction)
    extraction["page_methods"] = methods
    extraction["characters"] = len(full_text)

    if doc.scope == "patient" and doc.patient_id:
        patient = db.get(Patient, doc.patient_id)
        if doc.identity_status != "match" or not extraction.get("identity_confirmed"):
            result = identity.check(patient, full_text)
            doc.identity_status, doc.identity_detail = result.status, result.detail
            other_id = doc.extraction.get("same_file_in")
            if other_id and result.status != "match":
                other = db.get(Patient, other_id)
                doc.identity_status = "mismatch"
                doc.identity_detail = (
                    f"The same file is already in the chart of {other.full_name} ({other.mrn})."
                    if other
                    else "The same file is already in another patient's chart."
                ) + " It cannot belong to both: check whose report it is."
        db.execute(delete(Observation).where(Observation.document_id == doc.id))
        # Quarantine: a document that appears to belong to someone else is kept for
        # review but contributes nothing to the chart or to retrieval until confirmed.
        quarantined = doc.identity_status == "mismatch"
        extraction["quarantined"] = quarantined
        doc.is_active = not quarantined
        observed = (
            datetime.combine(doc.document_date, datetime.min.time(), tzinfo=UTC)
            if doc.document_date
            else datetime.now(UTC)
        )
        # Structured results (trends, abnormal flags) are the Report reading module; without it the document is
        # still stored, read and searchable.
        reading = entitlements.is_on(db, None, "report_reading")
        extraction["report_reading"] = reading
        found = [] if quarantined or not reading else labs.extract(pages)
        for o in found:
            db.add(
                Observation(
                    patient_id=doc.patient_id,
                    document_id=doc.id,
                    name=o.name,
                    code=o.code,
                    value_num=o.value_num,
                    value_text=o.value_text,
                    unit=o.unit,
                    ref_low=o.ref_low,
                    ref_high=o.ref_high,
                    ref_text=o.ref_text,
                    flag=o.flag,
                    observed_at=observed,
                    source_page=o.page,
                    source_excerpt=o.excerpt,
                    method="extracted",
                )
            )
        extraction["observations"] = len(found)
        if not quarantined:
            from app.services import orders

            matched = orders.auto_match(db, doc, full_text)
            if matched is not None:
                extraction["matched_order"] = {"id": matched.id, "test_name": matched.test_name}

    # What was found so far is saved now: nothing below may wait on a model or the search store while holding the
    # database's write lock (SQLite has one writer; a desk upload arriving meanwhile would block the server).
    db.commit()
    # Re-processing replaces previous chunks.
    old = list(db.scalars(select(Chunk).where(Chunk.document_id == doc.id)))
    if old:
        await indexing.remove_document(db, doc)
        for c in old:
            db.delete(c)
        db.commit()

    drafts = chunking.chunk_pages(pages, cfg.retrieval.chunk_size_tokens, cfg.retrieval.chunk_overlap_tokens)
    chunks = [
        Chunk(
            id=str(uuid.uuid4()),
            document_id=doc.id,
            scope=doc.scope,
            patient_id=doc.patient_id,
            ordinal=i,
            page=d.page,
            section=d.section,
            text=d.text,
            token_count=d.tokens,
        )
        for i, d in enumerate(drafts)
    ]
    db.add_all(chunks)
    db.commit()  # the chunks are saved before the embeddings are computed (no write lock held while waiting)
    await indexing.index_chunks(db, doc, chunks)

    doc.page_count = len(pages)
    doc.chunk_count = len(chunks)
    doc.extraction = extraction
    doc.status = "ready"
    doc.error = None
    db.commit()


async def remove(db: Session, user: User, doc: Document) -> None:
    await indexing.remove_document(db, doc)
    with contextlib.suppress(OSError):
        storage.delete(doc.storage_path)
    title, patient_id, doc_id = doc.title, doc.patient_id, doc.id
    db.delete(doc)
    db.commit()
    audit.record(
        db,
        user,
        "document.delete",
        f"Deleted '{title}'",
        entity_type="document",
        entity_id=doc_id,
        patient_id=patient_id,
    )


def full_text(db: Session, doc: Document) -> str:
    chunks = db.scalars(select(Chunk).where(Chunk.document_id == doc.id).order_by(Chunk.ordinal))
    return "\n\n".join(c.text for c in chunks)


MAX_PHOTO_PAGES = 20
PAGE_LONG_EDGE = 2200  # pixels: plenty for reading print, and keeps a 20-page report small


def photos_to_pdf(photos: list[tuple[str, bytes]]) -> bytes:
    """Photos of the pages of one paper report (M3.5) → one PDF, a page per photo, in the order given.
    Each photo is turned upright (camera orientation), shrunk to a sensible size and saved as JPEG inside the PDF."""
    import io

    from PIL import Image, ImageOps

    from app.ingestion import pdf as pdf_io

    settings = get_settings()
    if not photos:
        raise AppError("Add at least one photo.", status_code=422)
    if len(photos) > MAX_PHOTO_PAGES:
        raise AppError(f"A report can have at most {MAX_PHOTO_PAGES} pages.", status_code=422)
    pages = []
    for name, data in photos:
        if len(data) > settings.upload_max_mb * 1024 * 1024:
            raise AppError(f"{name} exceeds the {settings.upload_max_mb} MB limit.", status_code=413)
        pdf_io.guard_image(data, settings.upload_max_image_pixels)
        try:
            im = ImageOps.exif_transpose(Image.open(io.BytesIO(data)))
            im = im.convert("RGB")
        except Exception as exc:
            raise AppError(f"{name} could not be read as a photo.", status_code=415) from exc
        im.thumbnail((PAGE_LONG_EDGE, PAGE_LONG_EDGE))
        pages.append(im)
    buf = io.BytesIO()
    pages[0].save(buf, "PDF", save_all=True, append_images=pages[1:], resolution=200.0, quality=82)
    return buf.getvalue()


async def move(db: Session, user: User, doc: Document, target: Patient, reason: str) -> Document:
    """A report filed under the wrong patient (M3.5): move it to the right one. Everything read from it is
    taken off the first chart and the report is read again for the second, with a fresh identity check."""
    from app.models import Order

    if doc.scope != "patient" or doc.patient_id is None:
        raise AppError("Only a patient's document can be moved.")
    if target.id == doc.patient_id:
        raise AppError("The document is already with this patient.")
    source_id = doc.patient_id
    await indexing.remove_document(db, doc)
    for c in db.scalars(select(Chunk).where(Chunk.document_id == doc.id)):
        db.delete(c)
    db.execute(delete(Observation).where(Observation.document_id == doc.id))
    for o in db.scalars(select(Order).where(Order.result_document_id == doc.id)):
        o.result_document_id = None
        if o.status in ("result_ready", "verified", "reviewed"):
            # Back to where it was before the result: the department's own work stays recorded.
            o.status = "in_progress" if o.started_at else "ordered"
            o.result_at = o.verified_at = o.verified_by = o.reviewed_at = None
    extraction = {k: v for k, v in (doc.extraction or {}).items() if k in ("kind_auto", "not_read")}
    extraction["moved_from"] = source_id
    doc.patient_id = target.id
    doc.encounter_id = None
    doc.extraction = extraction
    doc.identity_status, doc.identity_detail = "unverified", None
    doc.review_status = "pending"
    doc.is_active = True
    doc.status, doc.error = "processing", None
    db.commit()
    for pid, words in (
        (source_id, f"Moved '{doc.title}' to {target.full_name} ({target.mrn})"),
        (target.id, f"Received '{doc.title}' from another chart"),
    ):
        audit.record(
            db,
            user,
            "document.move",
            words,
            entity_type="document",
            entity_id=doc.id,
            patient_id=pid,
            details={"from": source_id, "to": target.id, "reason": reason},
            commit=False,
        )
    db.commit()
    return doc
