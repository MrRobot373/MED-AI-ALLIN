from __future__ import annotations

from datetime import date

from fastapi import APIRouter, BackgroundTasks, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import func, select

from app.api.deps import DB, ClinicalUser, CurrentUser, NotesUser, StaffUser
from app.core import fileenc, storage
from app.models import Chunk, Document, Order, Patient, User
from app.schemas.common import ChunkOut, DocumentOut, DocumentUpdate
from app.services import audit, documents, orders

router = APIRouter(prefix="/api", tags=["documents"])


def doc_out(d: Document, user: User | None = None) -> dict:
    data = DocumentOut.model_validate(d).model_dump()
    if user is not None and not user.can("clinical.read"):
        # Paperwork view: what was filed and whether it processed, not what it says
        data["extraction"] = {}
    return data


def _get(db, doc_id: str) -> Document:
    d = db.get(Document, doc_id)
    if d is None:
        raise HTTPException(404, "Document not found")
    return d


@router.get("/patients/{patient_id}/documents")
def list_patient_documents(patient_id: str, db: DB, user: CurrentUser):
    if db.get(Patient, patient_id) is None:  # not this hospital's patient: "not found", like every patient page
        raise HTTPException(404, "Patient not found")
    return [
        doc_out(d, user)
        for d in db.scalars(
            select(Document)
            .where(Document.patient_id == patient_id)
            .order_by(func.coalesce(Document.document_date, Document.created_at).desc())
        )
    ]


@router.post("/patients/{patient_id}/documents", status_code=201)
async def upload_patient_document(
    patient_id: str,
    db: DB,
    user: StaffUser,
    background: BackgroundTasks,
    file: UploadFile = File(...),
    title: str | None = Form(None),
    kind: str | None = Form(None),
    document_date: date | None = Form(None),
    encounter_id: str | None = Form(None),
    order_id: str | None = Form(None),
):
    patient = db.get(Patient, patient_id)
    if patient is None:
        raise HTTPException(404, "Patient not found")
    data = await file.read()
    doc = documents.create(
        db,
        user,
        data=data,
        filename=file.filename or "upload",
        declared_mime=file.content_type,
        scope="patient",
        patient=patient,
        title=title,
        kind=kind or None,
        document_date=document_date,
        encounter_id=encounter_id,
    )
    if order_id:
        order = db.get(Order, order_id)
        if order is None or order.patient_id != patient.id:
            raise HTTPException(400, "That order does not belong to this patient")
        orders.attach(db, order, doc)
        db.commit()
    background.add_task(documents.process, doc.id, doc.hospital_id)
    return doc_out(doc, user)


@router.post("/patients/{patient_id}/documents/pages", status_code=201)
async def upload_report_photos(
    patient_id: str,
    db: DB,
    user: StaffUser,
    background: BackgroundTasks,
    files: list[UploadFile] = File(...),
    title: str | None = Form(None),
    kind: str | None = Form(None),
    order_id: str | None = Form(None),
):
    """Photos of the pages of one paper report, in order, filed as a single PDF (M3.5)."""
    patient = db.get(Patient, patient_id)
    if patient is None:
        raise HTTPException(404, "Patient not found")
    photos = [(f.filename or f"page {i + 1}", await f.read()) for i, f in enumerate(files)]
    data = documents.photos_to_pdf(photos)
    doc = documents.create(
        db,
        user,
        data=data,
        filename=f"{(title or 'report').strip()[:60] or 'report'}.pdf",
        declared_mime="application/pdf",
        scope="patient",
        patient=patient,
        title=title or f"Report ({len(photos)} page{'s' if len(photos) != 1 else ''})",
        kind=kind or None,
    )
    if order_id:
        order = db.get(Order, order_id)
        if order is None or order.patient_id != patient.id:
            raise HTTPException(400, "That order does not belong to this patient")
        orders.attach(db, order, doc)
        db.commit()
    background.add_task(documents.process, doc.id, doc.hospital_id)
    return doc_out(doc, user)


class MoveIn(BaseModel):
    patient_id: str
    reason: str = Field(min_length=3, max_length=300)


@router.post("/documents/{doc_id}/move")
async def move_document(doc_id: str, body: MoveIn, db: DB, user: StaffUser, background: BackgroundTasks):
    """File a report under the right patient (e.g. after the name check put it in quarantine)."""
    from app.services import scope

    d = _get(db, doc_id)
    # The right patient may not be on this person's list; they found them by exact number or phone.
    with scope.off(db):
        target = db.get(Patient, body.patient_id)
    if target is None:
        raise HTTPException(404, "Patient not found")
    await documents.move(db, user, d, target, body.reason.strip())
    background.add_task(documents.process, d.id, d.hospital_id)
    return doc_out(d, user)


@router.get("/documents/{doc_id}")
def read_document(doc_id: str, db: DB, user: CurrentUser):
    return doc_out(_get(db, doc_id), user)


@router.get("/documents/{doc_id}/file")
def document_file(doc_id: str, db: DB, user: ClinicalUser, download: bool = False):
    d = _get(db, doc_id)
    if not storage.exists(d.storage_path):
        raise HTTPException(410, "The stored file is missing.")
    audit.record(
        db,
        user,
        "document.view",
        f"Viewed file '{d.title}'",
        entity_type="document",
        entity_id=d.id,
        patient_id=d.patient_id,
    )
    try:
        content = storage.read(d.storage_path)
    except fileenc.DecryptionError as exc:
        raise HTTPException(500, str(exc)) from exc
    disposition = "attachment" if download else "inline"
    return Response(
        content,
        media_type=d.mime_type,
        headers={"Content-Disposition": f'{disposition}; filename="{_ascii(d.filename)}"'},
    )


def _ascii(name: str) -> str:
    return "".join(c if 32 <= ord(c) < 127 and c not in '"\\' else "_" for c in name) or "file"


def _render_preview(d: Document, page: int, width: int) -> tuple[bytes, int]:
    import io

    from PIL import Image

    data = storage.read(d.storage_path)
    if d.mime_type == "application/pdf":
        from app.ingestion import pdf as pdf_io

        return pdf_io.render_png(data, page, width=width)
    if d.mime_type == "application/dicom":
        from app.ingestion import dicom

        return dicom.render_png(data, width), 1
    if d.mime_type.startswith("image/"):
        img = Image.open(io.BytesIO(data))
        img.thumbnail((width, width * 2))
        if img.mode not in ("RGB", "L"):
            img = img.convert("RGB")
        buf = io.BytesIO()
        img.save(buf, format="PNG", optimize=True)
        return buf.getvalue(), 1
    raise HTTPException(415, "No visual preview for this file type")


@router.get("/documents/{doc_id}/preview")
def document_preview(doc_id: str, db: DB, user: ClinicalUser, page: int = 1, width: int = Query(1200, ge=64, le=2400)):
    """PNG rendering of a page (PDF), image or DICOM frame — used by the report viewer."""
    d = _get(db, doc_id)
    if not storage.exists(d.storage_path):
        raise HTTPException(410, "The stored file is missing.")
    try:
        png, count = _render_preview(d, page, width)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(422, f"Could not render a preview: {exc.__class__.__name__}") from exc
    if width >= 600:  # main-viewer renders are chart access; thumbnails are not logged
        audit.record(
            db,
            user,
            "document.view",
            f"Viewed '{d.title}' (page {page})",
            entity_type="document",
            entity_id=d.id,
            patient_id=d.patient_id,
        )
    return Response(
        png,
        media_type="image/png",
        headers={
            "Cache-Control": "private, max-age=600",
            "X-Page-Count": str(count),
            "Access-Control-Expose-Headers": "X-Page-Count",
        },
    )


@router.get("/documents/{doc_id}/chunks", response_model=list[ChunkOut])
def document_chunks(doc_id: str, db: DB, _: ClinicalUser):
    _get(db, doc_id)
    return db.scalars(select(Chunk).where(Chunk.document_id == doc_id).order_by(Chunk.ordinal)).all()


@router.patch("/documents/{doc_id}")
def update_document(doc_id: str, body: DocumentUpdate, db: DB, user: ClinicalUser, background: BackgroundTasks):
    changes = body.model_dump(exclude_unset=True)
    # Marking a report reviewed is reviewing (M2.3); anything else about a document is writing to the chart.
    needed = "results.review" if set(changes) <= {"review_status"} else "notes.write"
    if not user.can(needed):
        raise HTTPException(403, "You don't have permission to do this")
    d = _get(db, doc_id)
    if changes.get("kind") and changes["kind"] not in documents.KINDS:
        raise HTTPException(400, "Unknown document type")
    reprocess_needed = False
    if changes.get("identity_status") == "confirmed":
        # Clinician confirms the document belongs to this patient: release quarantine.
        changes["identity_status"] = "match"
        d.identity_detail = f"Identity confirmed manually by {user.full_name}"
        d.extraction = {**(d.extraction or {}), "identity_confirmed": True, "quarantined": False}
        changes["is_active"] = True
        d.status = "processing"
        reprocess_needed = True
    for k, v in changes.items():
        setattr(d, k, v)
    db.commit()
    if reprocess_needed:
        background.add_task(documents.process, d.id, d.hospital_id)
    audit.record(
        db,
        user,
        "document.update",
        f"Updated '{d.title}'",
        entity_type="document",
        entity_id=d.id,
        patient_id=d.patient_id,
        details=changes,
    )
    return doc_out(d)


@router.post("/documents/{doc_id}/reprocess")
def reprocess(doc_id: str, db: DB, user: NotesUser, background: BackgroundTasks):
    d = _get(db, doc_id)
    d.status, d.error = "processing", None
    db.commit()
    background.add_task(documents.process, d.id, d.hospital_id)
    audit.record(
        db,
        user,
        "document.reprocess",
        f"Re-processing '{d.title}'",
        entity_type="document",
        entity_id=d.id,
        patient_id=d.patient_id,
    )
    return doc_out(d)


@router.delete("/documents/{doc_id}", status_code=204)
async def delete_document(doc_id: str, db: DB, user: NotesUser):
    d = _get(db, doc_id)
    if d.scope == "knowledge" and not user.can("admin.knowledge"):
        raise HTTPException(403, "Only administrators can delete library documents")
    await documents.remove(db, user, d)


@router.get("/document-kinds")
def kinds(_: CurrentUser):
    return list(documents.KINDS)
