"""PDF documents the server produces: prescriptions, letters and certificates.

One renderer for every output, so what is printed, downloaded and shared is the same page. Built with
ReportLab (BSD) and the Liberation Sans fonts (SIL OFL) embedded, so the PDF looks the same on every
machine and prints without the browser's header and footer.
"""

from __future__ import annotations

import base64
import io
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path
from xml.sax.saxutils import escape

from reportlab.graphics.barcode.qr import QrCodeWidget
from reportlab.graphics.shapes import Drawing
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_RIGHT
from reportlab.lib.pagesizes import A4, A5, letter
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (
    BaseDocTemplate,
    Frame,
    Image,
    KeepTogether,
    PageTemplate,
    Paragraph,
    Spacer,
    Table,
    TableStyle,
)

from app.core.clock import today as clinic_today
from app.services.runtime_config import PrintConfig

ASSETS = Path(__file__).resolve().parents[1] / "assets"
FREQ = {
    "OD": "Once a day",
    "BD": "Twice a day",
    "TDS": "Three times a day",
    "QID": "Four times a day",
    "HS": "At bedtime",
    "SOS": "When needed",
    "STAT": "Immediately, once",
    "Weekly": "Once a week",
}
PAPER = {"A4": A4, "A5": A5, "Letter": letter}
SIZES = {"small": 8.6, "medium": 9.8, "large": 11.2}
MUTED = colors.HexColor("#5B6B82")
HAIRLINE = colors.HexColor("#D5DCE6")
SHADE = colors.HexColor("#F3F6FA")
_fonts_ready = False


def _fonts() -> None:
    global _fonts_ready
    if _fonts_ready:
        return
    for name, file in (("LS", "Regular"), ("LS-B", "Bold"), ("LS-I", "Italic")):
        pdfmetrics.registerFont(TTFont(name, str(ASSETS / "fonts" / f"LiberationSans-{file}.ttf")))
    pdfmetrics.registerFontFamily("LS", normal="LS", bold="LS-B", italic="LS-I", boldItalic="LS-B")
    _fonts_ready = True


@dataclass
class Party:
    name: str = ""
    lines: list[str] = field(default_factory=list)


@dataclass
class Sheet:
    """Everything a letterhead page needs, resolved from branding, print settings, branch and doctor."""

    org_title: str
    org_subtitle: str
    address_lines: list[str]
    contact_line: str
    registration_line: str
    footer_text: str
    disclaimer: str
    logo_png: bytes | None
    doctor_name: str
    doctor_lines: list[str]
    signature_png: bytes | None
    cfg: PrintConfig
    powered_by: str | None = None  # "Powered by MED-AI" on packages without white-label (M2.10)


def _data_url_bytes(url: str | None) -> bytes | None:
    if not url or "," not in url:
        return None
    try:
        return base64.b64decode(url.split(",", 1)[1])
    except Exception:
        return None


def _flat_png(raw: bytes | None, max_px: int = 600) -> bytes | None:
    """Re-encodes any image as an opaque PNG (ReportLab is fussy about alpha and palettes)."""
    if not raw:
        return None
    try:
        from PIL import Image as PILImage

        im = PILImage.open(io.BytesIO(raw)).convert("RGBA")
        bg = PILImage.new("RGBA", im.size, "white")
        bg.alpha_composite(im)
        out = bg.convert("RGB")
        out.thumbnail((max_px, max_px))
        buf = io.BytesIO()
        out.save(buf, "PNG")
        return buf.getvalue()
    except Exception:
        return None


def make_sheet(
    cfg: PrintConfig,
    *,
    organization: str,
    logo_data_url: str | None,
    branch: dict | None,
    doctor: dict | None,
) -> Sheet:
    b = branch or {}
    address = (b.get("address") or cfg.address or "").strip()
    phone = b.get("phone") or cfg.phone
    email = b.get("email") or cfg.email
    contact = "  ·  ".join(x for x in (f"Tel {phone}" if phone else "", email, cfg.website) if x)
    reg = "  ·  ".join(
        x for x in (b.get("registration") or cfg.clinic_registration, f"GSTIN {cfg.tax_id}" if cfg.tax_id else "") if x
    )
    d = doctor or {}
    dlines = []
    if d.get("qualifications"):
        dlines.append(d["qualifications"])
    if cfg.show_registration_no and d.get("registration_no"):
        council = f" ({d['registration_council']})" if d.get("registration_council") else ""
        dlines.append(f"Reg. No. {d['registration_no']}{council}")
    if d.get("phone"):
        dlines.append(f"Tel {d['phone']}")
    return Sheet(
        org_title=cfg.title or organization,
        org_subtitle=cfg.subtitle,
        address_lines=[ln.strip() for ln in address.splitlines() if ln.strip()],
        contact_line=contact,
        registration_line=reg,
        footer_text=b.get("footer_text") or cfg.footer_text,
        disclaimer=cfg.disclaimer,
        logo_png=_flat_png(_data_url_bytes(logo_data_url)) if cfg.show_logo and logo_data_url else None,
        doctor_name=d.get("name", ""),
        doctor_lines=dlines,
        signature_png=_flat_png(_data_url_bytes(d.get("signature_data_url")), 500),
        cfg=cfg,
    )


def _styles(cfg: PrintConfig) -> dict[str, ParagraphStyle]:
    _fonts()
    base = SIZES[cfg.font_size]
    accent = colors.HexColor(cfg.accent if cfg.accent.startswith("#") and len(cfg.accent) in (4, 7) else "#16233B")
    s = {
        "body": ParagraphStyle(
            "body", fontName="LS", fontSize=base, leading=base * 1.35, textColor=colors.HexColor("#111827")
        ),
    }
    s["small"] = ParagraphStyle(
        "small", parent=s["body"], fontSize=base - 1.4, leading=(base - 1.4) * 1.35, textColor=MUTED
    )
    s["muted"] = ParagraphStyle("muted", parent=s["body"], textColor=MUTED)
    s["bold"] = ParagraphStyle("bold", parent=s["body"], fontName="LS-B")
    s["title"] = ParagraphStyle(
        "title", parent=s["body"], fontName="LS-B", fontSize=base + 5, leading=(base + 5) * 1.2, textColor=accent
    )
    s["h"] = ParagraphStyle(
        "h", parent=s["body"], fontName="LS-B", fontSize=base, textColor=accent, spaceBefore=base * 0.9, spaceAfter=2
    )
    s["th"] = ParagraphStyle(
        "th", parent=s["body"], fontName="LS-B", fontSize=base - 1.6, leading=(base - 1.6) * 1.3, textColor=MUTED
    )
    s["right"] = ParagraphStyle("right", parent=s["body"], alignment=TA_RIGHT)
    s["rightbold"] = ParagraphStyle("rightbold", parent=s["bold"], alignment=TA_RIGHT)
    s["rightsmall"] = ParagraphStyle("rightsmall", parent=s["small"], alignment=TA_RIGHT)
    s["center"] = ParagraphStyle("center", parent=s["small"], alignment=TA_CENTER)
    s["rx"] = ParagraphStyle(
        "rx", fontName="Times-BoldItalic", fontSize=base * 2.6, leading=base * 3.0, textColor=accent
    )
    s["_accent"] = accent  # type: ignore[assignment]
    return s


def _p(text: str | None, style: ParagraphStyle) -> Paragraph:
    return Paragraph(escape(text or "").replace("\n", "<br/>"), style)


def _letterhead(sheet: Sheet, st: dict, width: float) -> list:
    accent = st["_accent"]
    left: list = [_p(sheet.org_title, st["title"])]
    if sheet.org_subtitle:
        left.append(_p(sheet.org_subtitle, st["small"]))
    for ln in sheet.address_lines:
        left.append(_p(ln, st["small"]))
    if sheet.contact_line:
        left.append(_p(sheet.contact_line, st["small"]))
    if sheet.registration_line:
        left.append(_p(sheet.registration_line, st["small"]))
    cells = []
    widths = []
    if sheet.logo_png:
        img = Image(io.BytesIO(sheet.logo_png))
        h = 15 * mm
        img.drawHeight = h
        img.drawWidth = h * img.imageWidth / img.imageHeight
        cells.append(img)
        widths.append(img.drawWidth + 4 * mm)
    right_w = 56 * mm if sheet.doctor_name or sheet.doctor_lines else 0
    cells.append(left)
    widths.append(width - sum(widths) - right_w)
    if right_w:
        right = [_p(sheet.doctor_name, st["rightbold"])] + [_p(x, st["rightsmall"]) for x in sheet.doctor_lines]
        cells.append(right)
        widths.append(right_w)
    t = Table([cells], colWidths=widths)
    t.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("LEFTPADDING", (0, 0), (-1, -1), 0),
                ("RIGHTPADDING", (0, 0), (-1, -1), 0),
                ("LINEBELOW", (0, 0), (-1, 0), 1.4, accent),
                ("BOTTOMPADDING", (0, 0), (-1, 0), 6),
            ]
        )
    )
    return [t, Spacer(1, 4 * mm)]


def _qr(text: str, size: float = 20 * mm) -> Drawing:
    w = QrCodeWidget(text, barLevel="M")
    x0, y0, x1, y1 = w.getBounds()
    d = Drawing(size, size, transform=[size / (x1 - x0), 0, 0, size / (y1 - y0), 0, 0])
    d.add(w)
    return d


def _build(flow: list, sheet: Sheet, *, title: str, running_label: str) -> bytes:
    _fonts()
    cfg = sheet.cfg
    page = PAPER[cfg.paper]
    margin = (10 if cfg.paper == "A5" else 14) * mm
    buf = io.BytesIO()
    footer_h = 14 * mm
    doc = BaseDocTemplate(
        buf,
        pagesize=page,
        leftMargin=margin,
        rightMargin=margin,
        topMargin=margin,
        bottomMargin=margin + footer_h,
        title=title,
        author=sheet.org_title,
        subject=running_label,
    )
    frame = Frame(
        margin,
        margin + footer_h,
        page[0] - 2 * margin,
        page[1] - 2 * margin - footer_h,
        leftPadding=0,
        rightPadding=0,
        topPadding=0,
        bottomPadding=0,
        id="body",
    )
    base = SIZES[cfg.font_size]

    def decorate(canvas, d):
        canvas.saveState()
        canvas.setFont("LS", base - 2)
        canvas.setFillColor(MUTED)
        y = margin + footer_h - 3 * mm
        canvas.setStrokeColor(HAIRLINE)
        canvas.setLineWidth(0.5)
        canvas.line(margin, y + 2 * mm, page[0] - margin, y + 2 * mm)
        lines = [x for x in (sheet.footer_text, sheet.disclaimer) if x]
        for i, ln in enumerate(lines[:2]):
            canvas.drawString(margin, y - i * (base - 0.5), ln[:160])
        canvas.drawRightString(page[0] - margin, y, f"Page {d.page}")
        if sheet.powered_by:
            canvas.drawRightString(page[0] - margin, y - (base - 0.5), f"Powered by {sheet.powered_by}")
        canvas.restoreState()

    doc.addPageTemplates([PageTemplate(id="p", frames=[frame], onPage=decorate)])
    doc.build(flow)
    return buf.getvalue()


def _signature_block(
    sheet: Sheet, st: dict, width: float, code: str | None, rx_id: str | None, label: str = "Prescription ID"
) -> Table:
    cfg = sheet.cfg
    left: list = []
    if rx_id:
        left.append(_p(f"{label} {rx_id[:8].upper() if len(rx_id) > 20 else rx_id}", st["small"]))
    if code and cfg.show_qr:
        left.append(Spacer(1, 1.5 * mm))
        left.append(_qr(code))
        left.append(_p("Scan to verify", st["small"]))
    sig_rows: list = []
    if sheet.signature_png:
        img = Image(io.BytesIO(sheet.signature_png))
        h = 13 * mm
        img.drawHeight, img.drawWidth = h, h * img.imageWidth / img.imageHeight
        img.hAlign = "CENTER"
        sig_rows.append([img])
    else:
        sig_rows.append([Spacer(1, 13 * mm)])
    sig_rows += [[_p(sheet.doctor_name, st["center"])], [_p(cfg.signature_label, st["center"])]]
    sig = Table(sig_rows, colWidths=[62 * mm])
    # the rule sits directly above the doctor's name, whatever the height of the QR block beside it
    sig.setStyle(
        TableStyle(
            [
                ("LINEABOVE", (0, 1), (0, 1), 0.6, MUTED),
                ("LEFTPADDING", (0, 0), (-1, -1), 0),
                ("RIGHTPADDING", (0, 0), (-1, -1), 0),
                ("TOPPADDING", (0, 0), (-1, -1), 1),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 1),
            ]
        )
    )
    t = Table([[left, sig]], colWidths=[width - 62 * mm, 62 * mm])
    t.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "BOTTOM"),
                ("LEFTPADDING", (0, 0), (-1, -1), 0),
                ("RIGHTPADDING", (0, 0), (-1, -1), 0),
            ]
        )
    )
    return t


def prescription_pdf(rx: dict, sheet: Sheet) -> bytes:
    """`rx` is the printable view built by `printing.prescription_view`."""
    cfg = sheet.cfg
    st = _styles(cfg)
    accent = st["_accent"]
    page = PAPER[cfg.paper]
    width = page[0] - 2 * (10 if cfg.paper == "A5" else 14) * mm

    flow: list = _letterhead(sheet, st, width)
    pt = rx["patient"]
    who = f"<b>{escape(pt['name'])}</b>  ·  {escape(str(pt['age']) + ' y' if pt.get('age') is not None else '—')}  ·  {escape(pt.get('sex') or '')}  ·  {escape(pt['mrn'])}"
    if pt.get("phone"):
        who += f"  ·  {escape(pt['phone'])}"
    box = [[Paragraph(who, st["body"]), Paragraph(f"Date: <b>{escape(rx['date'])}</b>", st["right"])]]
    v = rx.get("vitals") or {}
    vit = [
        f"BP {v['bp']}" if v.get("bp") else "",
        f"Pulse {v['hr']}" if v.get("hr") else "",
        f"Temp {v['temp_f']}°F" if v.get("temp_f") else "",
        f"SpO2 {v['spo2']}%" if v.get("spo2") else "",
        f"Weight {v['weight_kg']} kg" if v.get("weight_kg") else "",
    ]
    vit = [x for x in vit if x]
    if cfg.show_vitals and vit:
        box.append([_p("  ·  ".join(vit), st["small"]), ""])
    t = Table(box, colWidths=[width * 0.72, width * 0.28])
    t.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), SHADE),
                ("BOX", (0, 0), (-1, -1), 0.5, HAIRLINE),
                ("LEFTPADDING", (0, 0), (-1, -1), 6),
                ("RIGHTPADDING", (0, 0), (-1, -1), 6),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                ("SPAN", (0, 1), (1, 1)) if len(box) > 1 else ("NOP", (0, 0), (0, 0)),
            ]
        )
    )
    flow.append(t)
    if cfg.show_complaint and rx.get("complaint"):
        flow.append(Spacer(1, 2.5 * mm))
        flow.append(Paragraph(f"<b>Complaint:</b> {escape(rx['complaint'])}", st["body"]))
    if rx.get("diagnosis"):
        flow.append(Spacer(1, 1 * mm))
        flow.append(Paragraph(f"<b>Diagnosis:</b> {escape(rx['diagnosis'])}", st["body"]))
    if rx.get("fields"):  # the hospital's own fields it wants on paper (Settings → Fields)
        flow.append(Spacer(1, 1 * mm))
        flow.append(Paragraph("  ·  ".join(f"<b>{escape(k)}:</b> {escape(v)}" for k, v in rx["fields"]), st["small"]))

    flow.append(Paragraph("Rx", st["rx"]))
    head = [Paragraph(h, st["th"]) for h in ("#", "MEDICINE", "DOSE", "WHEN", "DAYS", "INSTRUCTIONS")]
    rows = [head]
    for n, i in enumerate(rx["items"], start=1):
        med = f"<b>{escape(i['drug'])}</b>"
        if cfg.show_generic and i.get("generic"):
            gen = " + ".join(g.replace("_", " ") for g in i["generic"].split("+"))
            med += f"<br/><font size='{SIZES[cfg.font_size] - 1.6}' color='#5B6B82'>{escape(gen)}</font>"
        when = escape(i["frequency"]) + (
            f"<br/><font size='{SIZES[cfg.font_size] - 1.6}' color='#5B6B82'>{FREQ[i['frequency']]}</font>"
            if i["frequency"] in FREQ
            else ""
        )
        rows.append(
            [
                Paragraph(str(n), st["muted"]),
                Paragraph(med, st["body"]),
                Paragraph(escape(i["dose"] or ""), st["body"]),
                Paragraph(when, st["body"]),
                Paragraph(str(i["duration_days"] if i.get("duration_days") is not None else "—"), st["body"]),
                Paragraph(escape(i.get("instructions") or ""), st["body"]),
            ]
        )
    cw = [7 * mm, width * 0.34, width * 0.12, width * 0.17, 11 * mm]
    cw.append(width - sum(cw))
    tbl = Table(rows, colWidths=cw, repeatRows=1)
    tbl.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("LINEBELOW", (0, 0), (-1, 0), 0.8, accent),
                ("LINEBELOW", (0, 1), (-1, -1), 0.4, HAIRLINE),
                ("LEFTPADDING", (0, 0), (-1, -1), 3),
                ("RIGHTPADDING", (0, 0), (-1, -1), 3),
                ("TOPPADDING", (0, 0), (-1, -1), 3.5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 3.5),
            ]
        )
    )
    flow.append(tbl)

    if rx.get("advice"):
        flow.append(Paragraph("Advice", st["h"]))
        flow.append(_p(rx["advice"], st["body"]))
    if rx.get("follow_up"):
        note = f" — {cfg.follow_up_note}" if cfg.follow_up_note else ""
        flow.append(Spacer(1, 2 * mm))
        flow.append(Paragraph(f"<b>Follow-up:</b> {escape(rx['follow_up'])}{escape(note)}", st["body"]))
    flow.append(Spacer(1, 10 * mm))
    flow.append(KeepTogether([_signature_block(sheet, st, width, rx.get("verify_code"), rx.get("id"))]))
    return _build(flow, sheet, title=f"Prescription — {pt['name']}", running_label="Prescription")


def letter_pdf(doc: dict, sheet: Sheet) -> bytes:
    """`doc` is the view built by `letters.letter_view`: title, number, date, patient, optional `to` block,
    paragraphs, sections (heading + lines), an optional medicines table and the verification code."""
    cfg = sheet.cfg
    st = _styles(cfg)
    accent = st["_accent"]
    page = PAPER[cfg.paper]
    width = page[0] - 2 * (10 if cfg.paper == "A5" else 14) * mm
    flow: list = _letterhead(sheet, st, width)
    head = Table(
        [[Paragraph(f"<b>{escape(doc['title'].upper())}</b>", st["h"]), Paragraph(_ref_line(doc), st["right"])]],
        colWidths=[width * 0.6, width * 0.4],
    )
    head.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "BOTTOM"),
                ("LEFTPADDING", (0, 0), (-1, -1), 0),
                ("RIGHTPADDING", (0, 0), (-1, -1), 0),
            ]
        )
    )
    flow += [head, Spacer(1, 2 * mm)]
    pt = doc["patient"]
    who = f"<b>{escape(pt['name'])}</b>  ·  {escape(str(pt['age']) + ' y' if pt.get('age') is not None else '—')}  ·  {escape(pt.get('sex') or '')}  ·  {escape(pt['mrn'])}"
    box = Table([[Paragraph(who, st["body"])]], colWidths=[width])
    box.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#F3F6FB")),
                ("BOX", (0, 0), (-1, -1), 0.5, HAIRLINE),
                ("LEFTPADDING", (0, 0), (-1, -1), 8),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    flow += [box, Spacer(1, 4 * mm)]
    if doc.get("to"):
        flow.append(_p("\n".join(x for x in doc["to"] if x), st["bold"]))
        flow.append(Spacer(1, 3 * mm))
    for para in doc.get("paragraphs", []):
        if para.strip():
            flow.append(_p(para, st["body"]))
            flow.append(Spacer(1, 2.5 * mm))
    for sec in doc.get("sections", []):
        if sec.get("lines"):
            flow.append(Paragraph(escape(sec["heading"]), st["h"]))
            for ln in sec["lines"]:
                flow.append(_p("•  " + ln, st["body"]))
    if doc.get("items"):
        rows = [[Paragraph(h, st["th"]) for h in ("MEDICINE", "HOW MUCH", "WHEN", "FOR")]]
        for i in doc["items"]:
            rows.append(
                [
                    Paragraph(
                        f"<b>{escape(i['drug'])}</b>"
                        + (
                            f"<br/><font size='{SIZES[cfg.font_size] - 1.6}' color='#5B6B82'>{escape(i['generic'])}</font>"
                            if i.get("generic")
                            else ""
                        ),
                        st["body"],
                    ),
                    Paragraph(escape(i["dose"] or ""), st["body"]),
                    Paragraph(escape(FREQ.get(i["frequency"], i["frequency"] or "")), st["body"]),
                    Paragraph(
                        escape(f"{i['duration_days']} days" if i.get("duration_days") else "As advised"), st["body"]
                    ),
                ]
            )
        tbl = Table(rows, colWidths=[width * 0.38, width * 0.14, width * 0.26, width * 0.22], repeatRows=1)
        tbl.setStyle(
            TableStyle(
                [
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ("LINEBELOW", (0, 0), (-1, 0), 0.8, accent),
                    ("LINEBELOW", (0, 1), (-1, -1), 0.4, HAIRLINE),
                    ("LEFTPADDING", (0, 0), (-1, -1), 3),
                    ("TOPPADDING", (0, 0), (-1, -1), 3.5),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 3.5),
                ]
            )
        )
        flow += [Spacer(1, 2 * mm), tbl]
    for para in doc.get("after", []):
        if para.strip():
            flow += [Spacer(1, 2.5 * mm), _p(para, st["body"])]
    flow.append(Spacer(1, 10 * mm))
    flow.append(
        KeepTogether(
            [
                _signature_block(
                    sheet, st, width, doc.get("verify_code"), doc.get("number") or doc.get("id"), "Reference"
                )
            ]
        )
    )
    return _build(flow, sheet, title=f"{doc['title']} — {pt['name']}", running_label=doc["title"])


def _ref_line(doc: dict) -> str:
    bits = []
    if doc.get("number"):
        bits.append(f"No. <b>{escape(doc['number'])}</b>")
    else:
        bits.append("<b>DRAFT</b>")
    bits.append(f"Date: <b>{escape(doc['date'])}</b>")
    return "<br/>".join(bits)


def consent_pdf(doc: dict, sheet: Sheet) -> bytes:
    """The consent form (M3.4). Blank to print and sign, or a copy of what was recorded.

    `doc`: patient {name, mrn, age, sex}, sections [{heading, wording, decision}] (decision None → tick boxes),
    method, given_by, relation, witness, signature_png, recorded_by, date."""
    cfg = sheet.cfg
    st = _styles(cfg)
    page = PAPER[cfg.paper]
    width = page[0] - 2 * (10 if cfg.paper == "A5" else 14) * mm
    flow: list = _letterhead(sheet, st, width)
    flow += [Paragraph("<b>CONSENT</b>", st["h"]), Spacer(1, 2 * mm)]
    pt = doc["patient"]
    who = (
        f"<b>{escape(pt['name'])}</b>  ·  {escape(str(pt['age']) + ' y' if pt.get('age') is not None else '—')}"
        f"  ·  {escape(pt.get('sex') or '')}  ·  {escape(pt['mrn'])}"
    )
    box = Table([[Paragraph(who, st["body"])]], colWidths=[width])
    box.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#F3F6FB")),
                ("BOX", (0, 0), (-1, -1), 0.5, HAIRLINE),
                ("LEFTPADDING", (0, 0), (-1, -1), 8),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    flow += [box, Spacer(1, 3 * mm)]
    answers = {"given": "I agree", "refused": "I do not agree", "withdrawn": "I withdraw my agreement"}
    for sec in doc["sections"]:
        flow.append(Paragraph(escape(sec["heading"]), st["h"]))
        flow.append(_p(sec["wording"], st["body"]))
        flow.append(Spacer(1, 2 * mm))
        if sec.get("decision"):
            flow.append(
                Paragraph(f"<b>Answer:</b> {escape(answers.get(sec['decision'], sec['decision']))}", st["body"])
            )
        else:
            tick = Table(
                [["", _p("I agree", st["body"]), "", _p("I do not agree", st["body"])]],
                colWidths=[4 * mm, 30 * mm, 4 * mm, 40 * mm],
                rowHeights=[4 * mm],
                hAlign="LEFT",
            )
            tick.setStyle(
                TableStyle(
                    [
                        ("BOX", (0, 0), (0, 0), 0.8, MUTED),
                        ("BOX", (2, 0), (2, 0), 0.8, MUTED),
                        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                        ("LEFTPADDING", (1, 0), (1, 0), 6),
                        ("LEFTPADDING", (3, 0), (3, 0), 6),
                        ("TOPPADDING", (0, 0), (-1, -1), 0),
                        ("BOTTOMPADDING", (0, 0), (-1, -1), 0),
                    ]
                )
            )
            flow.append(tick)
        flow.append(Spacer(1, 2 * mm))
    flow.append(Spacer(1, 6 * mm))

    def line(label: str, value: str | None = None, img: bytes | None = None) -> list:
        if img:
            im = Image(io.BytesIO(img))
            h = 14 * mm
            im.drawHeight, im.drawWidth = h, min(h * im.imageWidth / im.imageHeight, 70 * mm)
            im.hAlign = "LEFT"
            cell = im
        else:
            cell = _p(value or "", st["body"]) if value else Spacer(1, 9 * mm)
        return [_p(label, st["small"]), cell]

    rows = [
        line("Signature of patient or guardian", img=doc.get("signature_png")),
        line("Name (if not the patient)", doc.get("given_by")),
        line("Relation to the patient", doc.get("relation")),
        line("Witness", doc.get("witness")),
        line("Date", doc.get("date")),
    ]
    if doc.get("method"):
        rows.append(line("Recorded", doc["method"]))
    t = Table(rows, colWidths=[52 * mm, width - 52 * mm])
    t.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "BOTTOM"),
                ("LINEBELOW", (1, 0), (1, -1), 0.5, HAIRLINE),
                ("LEFTPADDING", (0, 0), (-1, -1), 0),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
            ]
        )
    )
    flow.append(t)
    return _build(flow, sheet, title=f"Consent — {pt['name']}", running_label="Consent")


def order_slip_pdf(slip: dict, sheet: Sheet) -> bytes:
    """The slip the patient takes to the department (M4.4): order number, test, where to go, how to prepare.

    `slip`: number, test, urgency, body_part, reason, preparation, ordered_by, date, scheduled,
    department {name, rooms, hours, phone} | None, patient {name, mrn, age, sex}."""
    cfg = sheet.cfg
    st = _styles(cfg)
    page = PAPER[cfg.paper]
    width = page[0] - 2 * (10 if cfg.paper == "A5" else 14) * mm
    flow: list = _letterhead(sheet, st, width)
    urgency = {"stat": "STAT — at once", "urgent": "URGENT"}.get(slip.get("urgency") or "", "")
    head_left = [
        Paragraph("<b>INVESTIGATION ORDER</b>", st["h"]),
        Paragraph(f"No. <b>{escape(slip['number'])}</b>", st["title"]),
    ]
    if urgency:
        head_left.append(Paragraph(f'<font color="#B42318"><b>{escape(urgency)}</b></font>', st["bold"]))
    head = Table([[head_left, _qr(slip["number"], 18 * mm)]], colWidths=[width - 22 * mm, 22 * mm])
    head.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("LEFTPADDING", (0, 0), (-1, -1), 0),
                ("RIGHTPADDING", (0, 0), (-1, -1), 0),
                ("ALIGN", (1, 0), (1, 0), "RIGHT"),
            ]
        )
    )
    flow += [head, Spacer(1, 2 * mm)]
    pt = slip["patient"]
    who = (
        f"<b>{escape(pt['name'])}</b>  ·  {escape(str(pt['age']) + ' y' if pt.get('age') is not None else '—')}"
        f"  ·  {escape(pt.get('sex') or '')}  ·  {escape(pt['mrn'])}"
    )
    box = Table([[Paragraph(who, st["body"])]], colWidths=[width])
    box.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#F3F6FB")),
                ("BOX", (0, 0), (-1, -1), 0.5, HAIRLINE),
                ("LEFTPADDING", (0, 0), (-1, -1), 8),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    flow += [box, Spacer(1, 3 * mm)]
    d = slip.get("department") or {}
    # No department here: the test is done outside, and the report comes back to the doctor.
    where = (
        d.get("name") or "Any diagnostic centre or lab of your choice. Bring the report (and films) back to the doctor."
    )
    extra = "  ·  ".join(
        x for x in (d.get("rooms"), d.get("hours"), f"Tel {d['phone']}" if d.get("phone") else "") if x
    )
    rows = [
        ("Test", f"<b>{escape(slip['test'])}</b>"),
        ("Go to", f"<b>{escape(where)}</b>" + (f"<br/>{escape(extra)}" if extra else "")),
    ]
    if slip.get("scheduled"):
        rows.append(("Appointment", f"<b>{escape(slip['scheduled'])}</b>"))
    rows.append(("Ordered", escape(" · ".join(x for x in (slip.get("date"), slip.get("ordered_by")) if x))))
    if slip.get("reason"):
        rows.append(("Clinical question", escape(slip["reason"])))
    t = Table(
        [[Paragraph(k, st["th"]), Paragraph(v, st["body"])] for k, v in rows],
        colWidths=[32 * mm, width - 32 * mm],
    )
    t.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("LINEBELOW", (0, 0), (-1, -2), 0.4, HAIRLINE),
                ("LEFTPADDING", (0, 0), (-1, -1), 0),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
            ]
        )
    )
    flow += [t, Spacer(1, 4 * mm)]
    prep = (slip.get("preparation") or "").strip()
    flow.append(Paragraph("Before you come", st["h"]))
    prep_box = Table(
        [[_p(prep or "No special preparation. Bring this slip and your earlier reports.", st["body"])]],
        colWidths=[width],
    )
    prep_box.setStyle(
        TableStyle(
            [
                ("BOX", (0, 0), (-1, -1), 0.8, st["_accent"]),
                ("LEFTPADDING", (0, 0), (-1, -1), 8),
                ("RIGHTPADDING", (0, 0), (-1, -1), 8),
                ("TOPPADDING", (0, 0), (-1, -1), 6),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
            ]
        )
    )
    flow += [prep_box, Spacer(1, 3 * mm)]
    flow.append(_p("Show this slip at the department. Your report goes to your doctor.", st["small"]))
    return _build(flow, sheet, title=f"Order {slip['number']}", running_label="Investigation order")


def imaging_report_pdf(rep: dict, sheet: Sheet) -> bytes:
    """A signed imaging report (M5.6) on the letterhead, signed by the radiologist or pathologist.

    `rep`: heading, number, patient {name, mrn, age, sex}, rows [(label, value)], question, technique, quality,
    findings [{area, text}], measurements [{name, value, unit, normal, abnormal}], comparison, impression [str],
    recommendation, red_flags [str], amendment {reason, when} | None, signed {name, registration, when},
    ai_assisted, verify_code."""
    cfg = sheet.cfg
    st = _styles(cfg)
    accent = st["_accent"]
    page = PAPER[cfg.paper]
    width = page[0] - 2 * (10 if cfg.paper == "A5" else 14) * mm
    flow: list = _letterhead(sheet, st, width)
    head = Table(
        [
            [
                Paragraph(f"<b>{escape(rep['heading'].upper())}</b>", st["h"]),
                Paragraph(f"Report {escape(rep['number'])}", st["right"]),
            ]
        ],
        colWidths=[width * 0.6, width * 0.4],
    )
    head.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "BOTTOM"),
                ("LEFTPADDING", (0, 0), (-1, -1), 0),
                ("RIGHTPADDING", (0, 0), (-1, -1), 0),
            ]
        )
    )
    flow.append(head)
    pt = rep["patient"]
    who = (
        f"<b>{escape(pt['name'])}</b>  ·  {escape(str(pt['age']) + ' y' if pt.get('age') is not None else '—')}"
        f"  ·  {escape(pt.get('sex') or '')}  ·  {escape(pt['mrn'])}"
    )
    rows = [[Paragraph(who, st["body"]), ""]]
    for k, v in rep.get("rows") or []:
        rows.append([Paragraph(escape(k), st["th"]), _p(v, st["body"])])
    box = Table(rows, colWidths=[34 * mm, width - 34 * mm])
    box.setStyle(
        TableStyle(
            [
                ("SPAN", (0, 0), (1, 0)),
                ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#F3F6FB")),
                ("BOX", (0, 0), (-1, -1), 0.5, HAIRLINE),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("LEFTPADDING", (0, 0), (-1, -1), 8),
                ("TOPPADDING", (0, 0), (-1, -1), 3),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
            ]
        )
    )
    flow += [Spacer(1, 2 * mm), box]
    if rep.get("question"):
        flow += [Paragraph("Clinical question", st["h"]), _p(rep["question"], st["body"])]
    if rep.get("technique"):
        flow += [Paragraph("Technique", st["h"]), _p(rep["technique"], st["body"])]
    if rep.get("quality") and rep["quality"] != "diagnostic":
        flow.append(_p(f"Image quality: {rep['quality'].replace('_', ' ')}", st["muted"]))
    if rep.get("findings"):
        flow.append(Paragraph("Findings", st["h"]))
        for f in rep["findings"]:
            area = f.get("area") or ""
            label = f"<b>{escape(area)}:</b> " if area and area != "General" else ""
            flow += [Paragraph(label + escape(f["text"]).replace("\n", "<br/>"), st["body"]), Spacer(1, 1 * mm)]
    if rep.get("measurements"):
        mrows = [[Paragraph(h, st["th"]) for h in ("Measurement", "Value", "Normal")]]
        for m in rep["measurements"]:
            value = f"{m['value']} {m.get('unit') or ''}".strip()
            mrows.append(
                [
                    _p(m["name"], st["body"]),
                    Paragraph(f"<b>{escape(value)}</b>" if m.get("abnormal") else escape(value), st["body"]),
                    _p(m.get("normal") or "", st["small"]),
                ]
            )
        t = Table(mrows, colWidths=[width * 0.5, width * 0.22, width * 0.28], repeatRows=1)
        t.setStyle(
            TableStyle(
                [
                    ("LINEBELOW", (0, 0), (-1, 0), 0.8, accent),
                    ("LINEBELOW", (0, 1), (-1, -1), 0.4, HAIRLINE),
                    ("LEFTPADDING", (0, 0), (-1, -1), 2),
                    ("TOPPADDING", (0, 0), (-1, -1), 2.5),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 2.5),
                ]
            )
        )
        flow += [Spacer(1, 2 * mm), t]
    if rep.get("comparison"):
        flow += [Paragraph("Comparison", st["h"]), _p(rep["comparison"], st["body"])]
    flow.append(Paragraph("Impression", st["h"]))
    imp = rep.get("impression") or ["—"]
    flow += [Paragraph(f"<b>{i + 1}. {escape(x)}</b>", st["body"]) for i, x in enumerate(imp)]
    if rep.get("red_flags"):
        flags = "<br/>".join(escape(x) for x in rep["red_flags"])
        warn = Table(
            [[Paragraph(f'<font color="#B42318"><b>Urgent findings</b></font><br/>{flags}', st["body"])]],
            colWidths=[width],
        )
        warn.setStyle(
            TableStyle(
                [
                    ("BOX", (0, 0), (-1, -1), 0.8, colors.HexColor("#B42318")),
                    ("LEFTPADDING", (0, 0), (-1, -1), 8),
                    ("TOPPADDING", (0, 0), (-1, -1), 4),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                ]
            )
        )
        flow += [Spacer(1, 3 * mm), warn]
    if rep.get("recommendation"):
        flow += [Paragraph("Recommendation", st["h"]), _p(rep["recommendation"], st["body"])]
    if rep.get("amendment"):
        a = rep["amendment"]
        flow += [Spacer(1, 3 * mm), _p(f"Amended {a['when']}: {a['reason']}", st["muted"])]
    sg = rep["signed"]
    flow += [
        Spacer(1, 3 * mm),
        _p(
            f"Signed electronically by {sg['name']}"
            + (f" (Reg. {sg['registration']})" if sg.get("registration") else "")
            + f" on {sg['when']}."
            + (" Reported by the treating doctor, not by a radiologist." if sg.get("treating_doctor") else "")
            + (
                " The first draft was prepared with AI assistance and checked by the signing doctor."
                if rep.get("ai_assisted")
                else ""
            ),
            st["small"],
        ),
        Spacer(1, 8 * mm),
        KeepTogether([_signature_block(sheet, st, width, rep.get("verify_code"), rep["number"], "Report")]),
    ]
    return _build(flow, sheet, title=f"{rep['heading']} — {pt['name']}", running_label=rep["heading"])


def token_slip_pdf(t: dict) -> bytes:
    """A queue token for a receipt printer (80 mm wide) or any printer: big number, queue, room."""
    from reportlab.pdfgen import canvas as rl_canvas

    _fonts()
    w, h = 80 * mm, 110 * mm
    buf = io.BytesIO()
    c = rl_canvas.Canvas(buf, pagesize=(w, h))
    c.setTitle(f"Token {t['token']}")
    y = h - 10 * mm
    c.setFont("LS-B", 11)
    c.drawCentredString(w / 2, y, (t["organization"] or "")[:40])
    y -= 8 * mm
    c.setFont("LS", 9)
    c.setFillColor(MUTED)
    c.drawCentredString(w / 2, y, "TOKEN")
    c.setFillColor(colors.black)
    y -= 22 * mm
    c.setFont("LS-B", 64)
    c.drawCentredString(w / 2, y, str(t["token"]))
    y -= 10 * mm
    c.setFont("LS-B", 12)
    c.drawCentredString(w / 2, y, (t["queue"] or "")[:36])
    if t.get("room"):
        y -= 6 * mm
        c.setFont("LS", 10)
        c.drawCentredString(w / 2, y, f"Room {t['room']}"[:40])
    y -= 8 * mm
    c.setFont("LS", 9)
    if t.get("ahead"):
        c.drawCentredString(w / 2, y, f"{t['ahead']} before you")
        y -= 5 * mm
    c.setFillColor(MUTED)
    c.drawCentredString(w / 2, y, (t.get("patient") or "")[:48])
    y -= 5 * mm
    c.drawCentredString(w / 2, y, t.get("issued") or "")
    if t.get("powered_by"):
        c.setFont("LS", 7)
        c.drawCentredString(w / 2, 5 * mm, f"Powered by {t['powered_by']}")
    c.showPage()
    c.save()
    return buf.getvalue()


def patient_card_pdf(p: dict) -> bytes:
    """A wallet-size patient card (ID-1, 85.6 × 54 mm): hospital, name, MRN, a QR code of the MRN."""
    from reportlab.graphics import renderPDF
    from reportlab.lib.utils import ImageReader
    from reportlab.pdfgen import canvas as rl_canvas

    _fonts()
    w, h = 85.6 * mm, 54 * mm
    accent = _safe_colour(p.get("accent"))
    buf = io.BytesIO()
    c = rl_canvas.Canvas(buf, pagesize=(w, h))
    c.setTitle(f"Patient card {p['mrn']}")
    c.setFillColor(accent)
    c.rect(0, h - 12 * mm, w, 12 * mm, stroke=0, fill=1)
    x = 4 * mm
    logo = _flat_png(_data_url_bytes(p.get("logo_data_url")), 200)
    if logo:
        c.setFillColor(colors.white)
        c.roundRect(x, h - 10.5 * mm, 9 * mm, 9 * mm, 1.5 * mm, stroke=0, fill=1)
        c.drawImage(ImageReader(io.BytesIO(logo)), x + 0.5 * mm, h - 10 * mm, 8 * mm, 8 * mm, preserveAspectRatio=True)
        x += 11 * mm
    c.setFillColor(colors.white)
    c.setFont("LS-B", 10)
    c.drawString(x, h - 6 * mm, (p["organization"] or "")[:38])
    if p.get("phone"):
        c.setFont("LS", 7)
        c.drawString(x, h - 9.8 * mm, p["phone"][:44])
    c.setFillColor(colors.black)
    c.setFont("LS-B", 12)
    c.drawString(4 * mm, h - 20 * mm, p["name"][:30])
    c.setFont("LS", 8)
    c.setFillColor(MUTED)
    c.drawString(4 * mm, h - 25 * mm, "PATIENT NO.")
    c.setFillColor(colors.black)
    c.setFont("LS-B", 13)
    c.drawString(4 * mm, h - 30.5 * mm, p["mrn"])
    c.setFont("LS", 8)
    facts = [
        x
        for x in (
            p.get("born") and f"Born {p['born']}",
            p.get("sex"),
            p.get("blood_group") and f"Blood {p['blood_group']}",
        )
        if x
    ]
    c.drawString(4 * mm, h - 36 * mm, "  ·  ".join(facts)[:60])
    if p.get("patient_phone"):
        c.drawString(4 * mm, h - 40 * mm, p["patient_phone"][:40])
    c.setFont("LS", 6.5)
    c.setFillColor(MUTED)
    c.drawString(4 * mm, 4 * mm, "Please bring this card to every visit.")
    renderPDF.draw(_qr(p["mrn"], 20 * mm), c, w - 24 * mm, 6 * mm)
    c.showPage()
    c.save()
    return buf.getvalue()


def _safe_colour(value: str | None):
    try:
        return colors.HexColor(value) if value else colors.HexColor("#16233B")
    except (ValueError, TypeError):
        return colors.HexColor("#16233B")


def render_first_page_png(pdf: bytes, width: int = 900) -> bytes:
    from app.ingestion import pdf as pdf_io

    return pdf_io.render_png(pdf, 1, width=width)[0]


def today_str(d: date | None = None) -> str:
    return (d or clinic_today()).strftime("%d %b %Y")


ECG_GRID_MINOR = colors.HexColor("#F6C9C9")
ECG_GRID_MAJOR = colors.HexColor("#E89A9A")
ECG_TRACE = colors.HexColor("#111827")
ECG_ROWS = (("I", "AVR", "V1", "V4"), ("II", "AVL", "V2", "V5"), ("III", "AVF", "V3", "V6"))
ECG_LABEL = {"AVR": "aVR", "AVL": "aVL", "AVF": "aVF"}


def _ecg_tracing(tracing: dict, width: float) -> Drawing:
    """A 3x4 layout plus a lead II rhythm strip on ECG paper: 25 mm/s and 10 mm/mV, scaled to fit the page width.

    `tracing`: {fs, leads: {name: base64 little-endian int16 in microvolts}}."""
    from reportlab.graphics.shapes import Line, PolyLine, String

    fs = float(tracing["fs"])
    sig = {}
    for k, v in tracing["leads"].items():
        raw = base64.b64decode(v)
        sig[k] = [int.from_bytes(raw[i : i + 2], "little", signed=True) / 1000 for i in range(0, len(raw), 2)]
    s = width / (250 * mm)  # 10 s at 25 mm/s fills the width
    sec, mv = 25 * mm * s, 10 * mm * s
    row_h = 3.0 * mv
    height = row_h * 4
    d = Drawing(width, height)
    small = 1 * mm * s
    for i in range(int(width / small) + 1):
        x = i * small
        major = i % 5 == 0
        d.add(Line(x, 0, x, height, strokeColor=ECG_GRID_MAJOR if major else ECG_GRID_MINOR,
                   strokeWidth=0.45 if major else 0.2))  # fmt: skip
    for j in range(int(height / small) + 1):
        y = j * small
        major = j % 5 == 0
        d.add(Line(0, y, width, y, strokeColor=ECG_GRID_MAJOR if major else ECG_GRID_MINOR,
                   strokeWidth=0.45 if major else 0.2))  # fmt: skip

    def trace(name: str, t0: float, t1: float, x0: float, base_y: float) -> None:
        y = sig.get(name)
        if not y:
            return
        a, b = int(t0 * fs), min(int(t1 * fs), len(y))
        if b - a < 2:
            return
        step = max(1, int(fs / 125))  # 125 points a second is finer than print
        pts = []
        for i in range(a, b, step):
            v = max(-1.6, min(1.6, y[i]))
            pts += [x0 + (i - a) / fs * sec, base_y + v * mv]
        d.add(PolyLine(pts, strokeColor=ECG_TRACE, strokeWidth=0.55))

    for r, row in enumerate(ECG_ROWS):
        base_y = height - (r + 0.55) * row_h
        for c, name in enumerate(row):
            x0 = c * 2.5 * sec
            trace(name, c * 2.5, (c + 1) * 2.5, x0, base_y)
            d.add(String(x0 + 1.2 * mm, base_y + 0.9 * mv, ECG_LABEL.get(name, name), fontName="LS-B", fontSize=6.5))
            if c:
                d.add(Line(x0, base_y - 0.3 * mv, x0, base_y + 0.3 * mv, strokeColor=ECG_TRACE, strokeWidth=0.6))
    base_y = 0.5 * row_h
    trace("II", 0, 10, 0, base_y)
    d.add(String(1.2 * mm, base_y + 0.9 * mv, "II", fontName="LS-B", fontSize=6.5))
    d.add(String(width - 1 * mm, 1.2 * mm, "25 mm/s · 10 mm/mV", fontName="LS", fontSize=6, textAnchor="end"))
    return d


def ecg_report_pdf(rep: dict, sheet: Sheet) -> bytes:
    """A 12-lead ECG or Holter report (M7.5) on the letterhead, signed by the cardiologist.

    `rep` is `app.services.ecg.report.content` plus: recorded, signed_when, sex_label, verify_code, draft and, for a
    12-lead ECG, tracing {fs, leads}."""
    cfg = sheet.cfg
    st = _styles(cfg)
    accent = st["_accent"]
    page = PAPER[cfg.paper]
    width = page[0] - 2 * (10 if cfg.paper == "A5" else 14) * mm
    holter = rep["kind"] == "holter"
    heading = "Holter ECG report" if holter else "12-lead ECG report"
    flow: list = _letterhead(sheet, st, width)
    head = Table(
        [
            [
                Paragraph(
                    f"<b>{escape(heading.upper())}</b>" + (" — DRAFT, NOT SIGNED" if rep.get("draft") else ""), st["h"]
                ),
                Paragraph(f"Report {escape(rep['number'])}", st["right"]),
            ]
        ],
        colWidths=[width * 0.6, width * 0.4],
    )
    head.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "BOTTOM"), ("LEFTPADDING", (0, 0), (-1, -1), 0),
                              ("RIGHTPADDING", (0, 0), (-1, -1), 0)]))  # fmt: skip
    flow.append(head)
    pt = rep["patient"]
    who = (
        f"<b>{escape(pt['name'])}</b>  ·  {escape(str(pt['age']) + ' y' if pt.get('age') is not None else '—')}"
        f"  ·  {escape(rep.get('sex_label') or '')}  ·  {escape(pt['mrn'])}"
    )
    rows = [[Paragraph(who, st["body"]), ""], [Paragraph("Recorded", st["th"]), _p(rep["recorded"], st["body"])]]
    if holter:
        rows.append(
            [
                Paragraph("Duration", st["th"]),
                _p(f"{rep['duration_s'] / 3600:.1f} h, lead {rep.get('lead') or '—'}", st["body"]),
            ]
        )
    for label, key in (
        ("Device", "device"),
        ("Location", "location"),
        ("Ordered by", "ordered_by"),
        ("Order", "order"),
    ):
        if rep.get(key):
            rows.append([Paragraph(label, st["th"]), _p(str(rep[key]), st["body"])])
    box = Table(rows, colWidths=[34 * mm, width - 34 * mm])
    box.setStyle(
        TableStyle(
            [
                ("SPAN", (0, 0), (1, 0)),
                ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#F3F6FB")),
                ("BOX", (0, 0), (-1, -1), 0.5, HAIRLINE),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("LEFTPADDING", (0, 0), (-1, -1), 8),
                ("TOPPADDING", (0, 0), (-1, -1), 3),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
            ]
        )
    )
    flow += [Spacer(1, 2 * mm), box]
    if rep.get("question"):
        flow += [Paragraph("Clinical question", st["h"]), _p(rep["question"], st["body"])]

    def grid(pairs: list[tuple[str, str]]) -> Table:
        cells = [
            [Paragraph(k, st["th"]) for k, _ in pairs],
            [Paragraph(f"<b>{escape(v)}</b>", st["body"]) for _, v in pairs],
        ]
        t = Table(cells, colWidths=[width / len(pairs)] * len(pairs))
        t.setStyle(TableStyle([("LINEBELOW", (0, 0), (-1, 0), 0.6, accent), ("LEFTPADDING", (0, 0), (-1, -1), 2),
                               ("TOPPADDING", (0, 0), (-1, -1), 2), ("BOTTOMPADDING", (0, 0), (-1, -1), 2)]))  # fmt: skip
        return t

    if holter:
        c = rep["counts"]
        flow += [
            Paragraph("Summary", st["h"]),
            grid(
                [
                    ("Mean HR", f"{rep['heart_rate_bpm']:g} bpm"),
                    ("Shortest RR", f"{rep['rr_min_s']:g} s"),
                    ("Longest RR", f"{rep['rr_max_s']:g} s"),
                    ("Usable signal", f"{round(rep['usable_fraction'] * 100)}%"),
                ]
            ),  # fmt: skip
            Spacer(1, 2 * mm),
            grid(
                [
                    ("Beats", str(c["total"])),
                    ("Normal", str(c["N"])),
                    ("Supraventricular", f"{c['S']} ({rep['s_burden_pct']:g}%)"),
                    ("Ventricular", f"{c['V']} ({rep['v_burden_pct']:g}%)"),
                    ("Fusion", str(c["F"])),
                ]
            ),  # fmt: skip
        ]
        if c.get("changed"):
            n = c["changed"]
            flow.append(_p(f"{n} beat{' was' if n == 1 else 's were'} relabelled by the cardiologist.", st["small"]))
        flow.append(Paragraph("Findings", st["h"]))
        flow += [Paragraph(f"<b>{i + 1}. {escape(x)}</b>", st["body"]) for i, x in enumerate(rep["findings"])] or [
            _p("No arrhythmia stated.", st["body"])
        ]
    else:
        m = rep["measurements"]
        unit = {"heart_rate_bpm": " bpm", "qrs_axis_deg": "°"}

        def val(k: str) -> str:
            return (
                "—"
                if m.get(k) is None
                else f"{m[k]:g}{unit.get(k, ' ms')}" + (" *" if k in rep.get("edited", []) else "")
            )

        flow += [
            Paragraph("Measurements", st["h"]),
            grid(
                [
                    ("Heart rate", val("heart_rate_bpm")),
                    ("PR", val("pr_ms")),
                    ("QRS", val("qrs_ms")),
                    ("QT", val("qt_ms")),
                    ("QTc (Bazett)", val("qtc_bazett_ms")),
                    ("QRS axis", val("qrs_axis_deg")),
                ]
            ),  # fmt: skip
        ]
        if rep.get("edited"):
            flow.append(_p("* measured again by the cardiologist", st["small"]))
        flow.append(Paragraph("Interpretation", st["h"]))
        items = [Paragraph(f"<b>{i + 1}. {escape(s['text'])}</b>", st["body"]) for i, s in enumerate(rep["statements"])]
        if len(items) > 4:  # two columns, so the tracing and the signature stay on the first page
            half = (len(items) + 1) // 2
            cols = Table(
                [[items[:half], items[half:]]],
                colWidths=[width / 2, width / 2],
                style=[("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 0),
                       ("TOPPADDING", (0, 0), (-1, -1), 0), ("BOTTOMPADDING", (0, 0), (-1, -1), 0)],
            )  # fmt: skip
            flow.append(cols)
        else:
            flow += items or [_p("No abnormality stated.", st["body"])]
        if rep.get("tracing"):
            flow += [Spacer(1, 3 * mm), _ecg_tracing(rep["tracing"], width)]
    # The comment and the signed statement sit beside the QR code and the signature.
    left: list = []
    if rep.get("note"):
        left += [Paragraph("Comment", st["h"]), _p(rep["note"], st["body"])]
    if rep.get("amend_reason"):
        left += [Spacer(1, 2 * mm), _p(f"Amended: {rep['amend_reason']}", st["muted"])]
    if rep.get("signed_by"):
        left += [
            Spacer(1, 3 * mm),
            _p(
                f"Signed electronically by {rep['signed_by']}"
                + (f" (Reg. {rep['signer_registration']})" if rep.get("signer_registration") else "")
                + f" on {rep['signed_when']}. Pre-read by {rep['software']}; the interpretation was confirmed by the"
                " signing doctor.",
                st["small"],
            ),
        ]
        sig_w = 62 * mm + (24 * mm if rep.get("verify_code") and cfg.show_qr else 0)
        end = Table(
            [[left, _signature_block(sheet, st, sig_w, rep.get("verify_code"), None)]],
            colWidths=[width - sig_w, sig_w],
            style=[("VALIGN", (0, 0), (0, 0), "TOP"), ("VALIGN", (1, 0), (1, 0), "BOTTOM"),
                   ("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (0, 0), 4 * mm)],
        )  # fmt: skip
        flow += [Spacer(1, 2 * mm), KeepTogether([end])]
    else:
        flow += left + [
            Spacer(1, 3 * mm),
            _p(f"Pre-read by {rep['software']}. Not yet confirmed by a doctor.", st["muted"]),
        ]
    return _build(flow, sheet, title=f"{heading} — {pt['name']}", running_label=heading)
