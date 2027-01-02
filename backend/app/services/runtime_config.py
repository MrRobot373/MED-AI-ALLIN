"""Runtime configuration — everything an administrator tunes from Settings.

Stored as one JSON document in `app_settings` (key `runtime`). Secrets (API keys) are
encrypted at rest with a key derived from APP_SECRET_KEY and are never returned to the
browser in clear text: the API exposes `has_api_key` + a masked preview instead.

Each section is a pydantic model so the UI, the API and the providers all share one
validated schema. Unknown/old keys are ignored, missing keys take defaults, so the
document can evolve without migrations.
"""

from __future__ import annotations

import ipaddress
import threading
import time
from dataclasses import dataclass
from typing import Literal

from pydantic import BaseModel, Field, PrivateAttr, field_validator, model_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import decrypt_secret, encrypt_secret, mask_secret
from app.models import Hospital, HospitalSetting
from app.tenancy import require_hospital

LLMProvider = Literal["ollama", "openai"]
EmbeddingProvider = Literal["ollama", "openai", "local"]
RerankerProvider = Literal["none", "local", "remote", "llm"]


class LLMConfig(BaseModel):
    provider: LLMProvider = "ollama"
    base_url: str = "http://localhost:11434"
    api_key: str | None = None
    model: str = "qwen3.5:9b"
    temperature: float = Field(0.15, ge=0, le=2)
    max_output_tokens: int = Field(1536, ge=64, le=32768)
    context_window: int = Field(8192, ge=1024, le=1_048_576)
    timeout_seconds: int = Field(300, ge=5, le=3600)
    # Hybrid-reasoning models (qwen3.x, deepseek-r1…) spend tokens on hidden "thinking"
    # before any visible output. Off by default: faster and nothing is hidden.
    reasoning: bool = False
    max_concurrency: int = Field(1, ge=1, le=32)
    extra_headers: dict[str, str] = Field(default_factory=dict)
    # Replace the patient's name, record number, phone, e-mail and address with placeholders before text goes to
    # this model, and restore them in its answer (app/ai/deid.py). For models outside the hospital.
    deidentify: bool = False


class VisionConfig(BaseModel):
    # When true the main LLM handles images too (it must be multimodal).
    use_main_llm: bool = True
    provider: LLMProvider = "ollama"
    base_url: str = "http://localhost:11434"
    api_key: str | None = None
    model: str = "qwen3.5:9b"
    max_image_dimension: int = Field(1600, ge=256, le=4096)
    temperature: float = Field(0.1, ge=0, le=2)


class ClinicalModelConfig(BaseModel):
    """Specialist medical model for dose review, diagnosis second look and pre-visit
    briefs (default: Google MedGemma 27B via Ollama). Chat keeps the main LLM."""

    use_main_llm: bool = False
    provider: LLMProvider = "ollama"
    base_url: str = "http://localhost:11434"
    api_key: str | None = None
    model: str = "medgemma:27b"
    temperature: float = Field(0.1, ge=0, le=2)
    max_output_tokens: int = Field(2048, ge=64, le=32768)
    context_window: int = Field(8192, ge=1024, le=1_048_576)
    timeout_seconds: int = Field(600, ge=5, le=3600)


class FormularyConfig(BaseModel):
    region: Literal["IN"] = "IN"
    # Look up a reference picture for a medicine by its generic name (Wikimedia).
    # Only the drug name is ever sent — never patient data.
    fetch_images: bool = True


class EmbeddingConfig(BaseModel):
    provider: EmbeddingProvider = "ollama"
    base_url: str = "http://localhost:11434"
    api_key: str | None = None
    model: str = "qwen3-embedding:0.6b"
    device: str = "cpu"
    batch_size: int = Field(16, ge=1, le=512)
    # Optional instruction prefix applied to queries only (instruction-tuned embedders).
    query_instruction: str = ""
    deidentify: bool = False  # as for language models: patient identifiers replaced before text leaves


class RerankerConfig(BaseModel):
    provider: RerankerProvider = "none"
    base_url: str = ""
    api_key: str | None = None
    model: str = ""
    device: str = "cpu"
    deidentify: bool = False


class RetrievalConfig(BaseModel):
    profile: Literal["fast", "balanced", "thorough", "custom"] = "fast"
    dense_top_k: int = Field(30, ge=1, le=200)
    lexical_top_k: int = Field(30, ge=0, le=200)
    fusion_top_k: int = Field(20, ge=1, le=200)
    final_top_k: int = Field(8, ge=1, le=40)
    rrf_k: int = Field(60, ge=1, le=1000)
    dense_weight: float = Field(1.0, ge=0, le=5)
    lexical_weight: float = Field(1.0, ge=0, le=5)
    # Passages whose reranker score falls below this are dropped (reranker only).
    min_rerank_score: float = Field(0.0, ge=-100, le=100)
    chunk_size_tokens: int = Field(550, ge=100, le=4000)
    chunk_overlap_tokens: int = Field(80, ge=0, le=1000)
    context_budget_tokens: int = Field(6000, ge=500, le=500_000)
    history_turns: int = Field(4, ge=0, le=20)
    include_knowledge_in_patient_chat: bool = True


RETRIEVAL_PROFILES: dict[str, dict] = {
    "fast": {
        "dense_top_k": 25,
        "lexical_top_k": 25,
        "fusion_top_k": 16,
        "final_top_k": 6,
        "context_budget_tokens": 5000,
    },
    "balanced": {
        "dense_top_k": 40,
        "lexical_top_k": 40,
        "fusion_top_k": 24,
        "final_top_k": 8,
        "context_budget_tokens": 8000,
    },
    "thorough": {
        "dense_top_k": 80,
        "lexical_top_k": 80,
        "fusion_top_k": 40,
        "final_top_k": 12,
        "context_budget_tokens": 14000,
    },
}


class VectorStoreConfig(BaseModel):
    # "embedded" keeps vectors in a local folder (no extra service to run);
    # "server" talks to a Qdrant server (Docker / cloud).
    mode: Literal["embedded", "server"] = "embedded"
    url: str = "http://localhost:6333"
    api_key: str | None = None
    collection_prefix: str = "gms"  # fixed: existing search indexes use it (the product's earlier name)
    # The hospital's own namespace inside the store (set when the configuration is loaded, never saved).
    _namespace: str = PrivateAttr(default="")

    def set_namespace(self, value: str) -> None:
        self._namespace = value

    @property
    def namespace(self) -> str:
        return self._namespace


class BrandingConfig(BaseModel):
    product_name: str = "MED-AI"
    tagline: str = "Clinical intelligence, grounded in evidence"
    organization: str = ""  # each hospital sets its own name
    logo_data_url: str | None = None
    default_accent: str = "#246BFD"
    default_theme: Literal["light", "dark", "system"] = "light"
    disclaimer: str = "Clinical decision support — AI output must be reviewed by the treating clinician."
    login_message: str = "Private, on-premise clinical intelligence."
    # M2.10: browser-tab / home-screen icon (blank → the logo) and a picture beside the sign-in form.
    favicon_data_url: str | None = Field(None, max_length=300_000)
    login_image_data_url: str | None = Field(None, max_length=1_500_000)
    # Hospital defaults for each person's appearance, and which of them people may not change.
    # Text size, high contrast and reduced motion are accessibility settings: never locked.
    default_density: Literal["comfortable", "compact"] = "comfortable"
    default_radius: Literal["sharp", "default", "round"] = "default"
    default_font_scale: Literal["sm", "md", "lg"] = "md"
    default_font_family: Literal["inter", "system"] = "inter"
    locked_appearance: list[Literal["theme", "accent", "density", "radius", "font_family"]] = Field(
        default_factory=list
    )


class MenusConfig(BaseModel):
    """Words the hospital uses for menu items, and the items it does not use (keyed by the item's path)."""

    labels: dict[str, str] = Field(default_factory=dict)
    hidden: list[str] = Field(default_factory=list)


class CustomField(BaseModel):
    key: str = Field(pattern=r"^[a-z][a-z0-9_]{0,39}$")
    label: str = Field(min_length=1, max_length=60)
    type: Literal["text", "number", "date", "select", "yes_no"] = "text"
    options: list[str] = Field(default_factory=list, max_length=40)  # for "select"
    required: bool = False  # asked for on the registration / visit form
    print: bool = False  # shown on the printed prescription
    active: bool = True  # switched off: no longer asked, answers already given are kept


class FieldsConfig(BaseModel):
    """The hospital's own fields (e.g. ABHA ID, insurance number) on registration and on the visit."""

    patient: list[CustomField] = Field(default_factory=list, max_length=20)
    visit: list[CustomField] = Field(default_factory=list, max_length=20)


class NumberingConfig(BaseModel):
    mrn_prefix: str = Field("", max_length=12, pattern=r"^[A-Za-z0-9/]*$")  # blank → initials of the organisation
    mrn_separator: Literal["-", "/", ""] = "-"
    mrn_digits: int = Field(5, ge=3, le=10)
    letter_prefix: str = Field("", max_length=12, pattern=r"^[A-Za-z0-9/-]*$")  # put before every letter number
    order_prefix: str = Field("", max_length=12, pattern=r"^[A-Za-z0-9/-]*$")  # put before every order number


DEFAULT_RECORDS_WORDING = (
    "I agree that this hospital may keep my medical records, reports and images, and that the doctors and staff "
    "caring for me may see them."
)
DEFAULT_AI_WORDING = (
    "I agree that computer assistance (AI) may read my records to help my doctor, for example to summarise my "
    "history or check my medicines. My doctor makes every decision and checks everything the AI suggests."
)


class OrdersConfig(BaseModel):
    """Department work (M4)."""

    # A result a department adds waits for someone with "verify results" in that department before the ordering
    # doctor sees it. Off: it goes to the doctor at once (small clinics where the doctor reads everything anyway).
    verify_results: bool = True


class ImagingConfig(BaseModel):
    """Imaging (M5): scans and slides read with an AI draft and signed by a radiologist or pathologist."""

    auto_analyze: bool = True  # draft the report as soon as a study is uploaded
    max_files: int = Field(40, ge=1, le=300)  # files in one study
    max_key_frames: int = Field(4, ge=1, le=12)  # frames of a series sent to the vision model
    ai_image_dimension: int = Field(1024, ge=256, le=2048)  # long edge of each picture sent to the model
    enhance_for_ai: bool = False  # send the contrast-enhanced view instead of the plain one
    # Small clinics with no radiologist: the doctor who ordered (or uploaded) a scan may edit and sign its report.
    # The report then says it was reported by the treating doctor. Off by default.
    doctors_may_sign: bool = False


def _networks(values: list[str]) -> list[str]:
    out = []
    for v in values:
        v = str(v).strip()
        if not v:
            continue
        try:
            out.append(str(ipaddress.ip_network(v, strict=False)))
        except ValueError:
            raise ValueError(f"not an IP address or network: {v}") from None
    return out


def _addresses(values: list[str]) -> list[str]:
    out = [str(v).strip() for v in values if str(v).strip()]
    bad = next((a for a in out if "@" not in a or " " in a or len(a) > 200), None)
    if bad:
        raise ValueError(f"not an e-mail address: {bad}")
    return out


class MailConfig(BaseModel):
    """Outgoing e-mail through the hospital's own mail server (used for critical ECG e-mails)."""

    enabled: bool = False
    host: str = Field("", max_length=200)
    port: int = Field(587, ge=1, le=65535)
    security: Literal["starttls", "ssl", "none"] = "starttls"
    username: str = Field("", max_length=200)
    password: str | None = None
    sender: str = Field("", max_length=200)

    @model_validator(mode="after")
    def _complete(self):
        if self.enabled:
            if not self.host.strip():
                raise ValueError("e-mail needs the mail server's address")
            _addresses([self.sender] if self.sender else ["(no sender)"])
        return self


class MessageTemplate(BaseModel):
    text: str = Field(..., max_length=500)
    template_id: str = Field("", max_length=60)  # India: the DLT template ID the operator approved


def _default_templates() -> dict[str, MessageTemplate]:
    return {
        "appointment_reminder": MessageTemplate(
            text="Reminder: your appointment at {hospital} is on {date}{time}. Reply or call {phone} to change it."
        ),
        "token_called": MessageTemplate(text="{hospital}: token {token} is called. Please go to {room}."),
        "test": MessageTemplate(text="{hospital}: this is a test message from MED-AI."),
    }


class MessagingConfig(BaseModel):
    """SMS / WhatsApp to patients through the hospital's own provider (any HTTP API: MSG91, Gupshup, Twilio,
    WhatsApp Business providers…). The request is described here, so no provider is built in."""

    enabled: bool = False
    provider: Literal["http", "log"] = "log"  # log: written to the outbox only (trying it out)
    url: str = Field("", max_length=500)
    auth_header: str = Field("Authorization", max_length=60)
    auth_value: str | None = None  # e.g. "Bearer …" or the provider's auth key; stored encrypted
    content_type: Literal["json", "form"] = "json"
    # The request body; {to} {text} {template_id} {sender} are filled in (JSON-escaped for json).
    body_template: str = Field('{"to": "{to}", "message": "{text}", "template_id": "{template_id}", "sender": "{sender}"}',
                               max_length=2000)  # fmt: skip
    sender: str = Field("", max_length=40)  # India: the 6-character DLT header
    country_code: str = Field("91", pattern=r"^\d{1,3}$")
    hospital_phone: str = Field("", max_length=40)  # printed in reminders
    appointment_reminders: bool = True
    reminder_hour: int = Field(18, ge=6, le=22)  # the day before, from this hour
    token_called: bool = False
    templates: dict[str, MessageTemplate] = Field(default_factory=_default_templates)

    @model_validator(mode="after")
    def _complete(self):
        if self.enabled and self.provider == "http" and not self.url.startswith(("https://", "http://")):
            raise ValueError("messages need the provider's address (https://…)")
        for key, default in _default_templates().items():
            self.templates.setdefault(key, default)
        return self


class EcgFolderFeed(BaseModel):
    """A folder an ECG cart or ECG management system exports files into (under the hospital's feeds folder)."""

    name: str = Field(..., pattern=r"^[A-Za-z0-9][A-Za-z0-9 _-]{0,39}$")
    enabled: bool = True
    location: str = Field("", max_length=120)


class EcgDicomFeed(BaseModel):
    """DICOM C-STORE receiver for ECG waveform objects."""

    enabled: bool = False
    port: int = Field(11112, ge=1024, le=65535)
    ae_title: str = Field("MEDAI", pattern=r"^[A-Z0-9_ ]{1,16}$")
    allowed_ae_titles: list[str] = []  # empty: any calling machine
    allowed_hosts: list[str] = []  # IP addresses / networks; empty: any
    location: str = Field("", max_length=120)
    # Encrypted connections (DICOM TLS, port usually 2762) with the server's certificate (ECG_TLS_CERT / ECG_TLS_KEY);
    # with require_client_cert, only machines holding a certificate signed by ECG_TLS_CA may connect.
    tls: bool = False
    require_client_cert: bool = False

    _hosts = field_validator("allowed_hosts")(classmethod(lambda cls, v: _networks(v)))

    @field_validator("allowed_ae_titles")
    @classmethod
    def _aets(cls, v: list[str]) -> list[str]:
        return [a.strip().upper()[:16] for a in v if a.strip()]


class EcgHl7Feed(BaseModel):
    """HL7 v2 over MLLP from the hospital system: patients (ADT) and ECG orders (ORM / OMG)."""

    enabled: bool = False
    port: int = Field(2576, ge=1024, le=65535)
    allowed_hosts: list[str] = []
    tls: bool = False  # MLLP over TLS, with the same certificate settings as DICOM
    require_client_cert: bool = False

    _hosts = field_validator("allowed_hosts")(classmethod(lambda cls, v: _networks(v)))


class EcgConfig(BaseModel):
    """ECG (M7): 12-lead ECGs and Holter recordings analysed by the ECG engine and signed by a cardiologist."""

    # Which arrival triage raises an alert (always shown to the cardiology team; never replaces the hospital's own
    # critical-result procedure).
    alert_levels: list[Literal["critical", "urgent"]] = ["critical"]
    # Atrial fibrillation operating point of the rhythm model (the modes the engine offers: e.g. balanced, sensitive).
    af_mode: str = Field("balanced", max_length=30)
    # A signature needs a decision (accept / reject) on every statement the engine made.
    decide_every_statement: bool = True
    # E-mail for each alert to a ward or on-call address (through Settings → E-mail). The e-mail carries no patient
    # name or MRN: the recording number, location, reason and a link, so it is safe on a pager gateway.
    email_alerts: bool = False
    email_to: list[str] = Field(default_factory=list, max_length=10)
    # Machine feeds (M7b).
    folder_feeds: list[EcgFolderFeed] = Field(default_factory=list, max_length=20)
    dicom: EcgDicomFeed = Field(default_factory=EcgDicomFeed)
    hl7: EcgHl7Feed = Field(default_factory=EcgHl7Feed)
    # Live Assist: flags are recorded but shown only to its managers until the hospital's silent-mode study is done.
    live_silent: bool = True

    _to = field_validator("email_to")(classmethod(lambda cls, v: _addresses(v)))

    @model_validator(mode="after")
    def _feeds(self):
        names = [f.name.lower() for f in self.folder_feeds]
        if len(set(names)) != len(names):
            raise ValueError("two folder feeds have the same name")
        if self.email_alerts and not self.email_to:
            raise ValueError("alert e-mails need at least one address")
        if self.dicom.enabled and self.hl7.enabled and self.dicom.port == self.hl7.port:
            raise ValueError("the DICOM and HL7 receivers need different ports")
        return self


class ConsentConfig(BaseModel):
    """Patient consent (M3.4). The wording is printed on the consent form and saved with every answer."""

    ask_at_registration: bool = True  # the registration form asks both questions
    require_for_ai: bool = False  # AI features refuse patients who have not agreed
    methods: list[Literal["signature", "paper", "verbal"]] = ["signature", "paper", "verbal"]
    witness_for_verbal: bool = True  # a spoken "yes" needs a witness's name
    # An agreement older than this is asked again (Round 1, BUG-003); 0: it never expires.
    valid_days: int = Field(0, ge=0, le=3650)
    records_wording: str = Field(DEFAULT_RECORDS_WORDING, max_length=2000)
    ai_wording: str = Field(DEFAULT_AI_WORDING, max_length=2000)


class SecurityConfig(BaseModel):
    session_timeout_minutes: int = Field(480, ge=5, le=60 * 24 * 30)  # idle timeout, extended while in use
    session_absolute_hours: int = Field(24, ge=1, le=24 * 30)  # hard limit however active the person is
    allow_viewer_ai: bool = True
    min_password_length: int = Field(12, ge=10, le=64)
    max_failed_attempts: int = Field(5, ge=3, le=20)
    lockout_minutes: int = Field(15, ge=1, le=1440)
    # Roles that must use two-step verification (enforced when APP_ENV=production).
    mfa_required_roles: list[Literal["admin", "clinician", "viewer", "front_desk"]] = [
        "admin"
    ]  # "admin" also covers doctor_admin


class PrintConfig(BaseModel):
    """What prescriptions and letters look like on paper. Branches override the contact details."""

    paper: Literal["A4", "A5", "Letter"] = "A4"
    font_size: Literal["small", "medium", "large"] = "medium"
    accent: str = "#16233B"  # header rule and table heading colour
    show_logo: bool = True
    title: str = ""  # blank → the organisation name from Branding
    subtitle: str = ""  # blank → the tagline from Branding
    address: str = ""
    phone: str = ""
    email: str = ""
    website: str = ""
    clinic_registration: str = ""
    tax_id: str = ""
    footer_text: str = ""
    disclaimer: str = ""
    show_generic: bool = True
    show_vitals: bool = True
    show_complaint: bool = True
    show_qr: bool = True
    show_registration_no: bool = True
    require_registration_no: bool = True  # a doctor cannot finalise without one (enforced in production)
    signature_label: str = "Doctor's signature"
    follow_up_note: str = "Please bring your reports."
    public_base_url: str = ""  # makes the QR code a link, e.g. https://clinic.example.org


class BackupConfig(BaseModel):
    enabled: bool = True
    time: str = Field("02:00", pattern=r"^([01]\d|2[0-3]):[0-5]\d$")  # clinic-local time of the daily backup
    keep: int = Field(14, ge=1, le=365)  # how many backups to keep before the oldest is removed
    include_vectors: bool = True  # the search index can be rebuilt, but restoring it is much faster


class RuntimeConfig(BaseModel):
    llm: LLMConfig = Field(default_factory=LLMConfig)
    vision: VisionConfig = Field(default_factory=VisionConfig)
    clinical: ClinicalModelConfig = Field(default_factory=ClinicalModelConfig)
    formulary: FormularyConfig = Field(default_factory=FormularyConfig)
    embeddings: EmbeddingConfig = Field(default_factory=EmbeddingConfig)
    reranker: RerankerConfig = Field(default_factory=RerankerConfig)
    retrieval: RetrievalConfig = Field(default_factory=RetrievalConfig)
    vector_store: VectorStoreConfig = Field(default_factory=VectorStoreConfig)
    branding: BrandingConfig = Field(default_factory=BrandingConfig)
    security: SecurityConfig = Field(default_factory=SecurityConfig)
    print: PrintConfig = Field(default_factory=PrintConfig)
    backup: BackupConfig = Field(default_factory=BackupConfig)
    menus: MenusConfig = Field(default_factory=MenusConfig)
    fields: FieldsConfig = Field(default_factory=FieldsConfig)
    numbering: NumberingConfig = Field(default_factory=NumberingConfig)
    consent: ConsentConfig = Field(default_factory=ConsentConfig)
    orders: OrdersConfig = Field(default_factory=OrdersConfig)
    imaging: ImagingConfig = Field(default_factory=ImagingConfig)
    ecg: EcgConfig = Field(default_factory=EcgConfig)
    mail: MailConfig = Field(default_factory=MailConfig)
    messaging: MessagingConfig = Field(default_factory=MessagingConfig)
    # Fingerprint of the embedding setup the vector index was built with. When the
    # current embedding config no longer matches, the UI asks for a re-index.
    index_signature: str | None = None
    index_dimension: int | None = None


SECTIONS = (
    "llm",
    "vision",
    "clinical",
    "formulary",
    "embeddings",
    "reranker",
    "retrieval",
    "vector_store",
    "branding",
    "security",
    "print",
    "backup",
    "menus",
    "fields",
    "numbering",
    "consent",
    "orders",
    "imaging",
    "ecg",
    "mail",
    "messaging",
)
# (section, field) pairs holding secrets.
SECRET_FIELDS: tuple[tuple[str, str], ...] = (
    ("llm", "api_key"),
    ("vision", "api_key"),
    ("clinical", "api_key"),
    ("embeddings", "api_key"),
    ("reranker", "api_key"),
    ("vector_store", "api_key"),
    ("mail", "password"),
    ("messaging", "auth_value"),
)

_KEY = "runtime"
_lock = threading.Lock()
# Settings saved by another process (a CLI command, a second worker) are picked up within this time.
_RECHECK_SECONDS = 3.0


@dataclass
class _Cached:
    cfg: RuntimeConfig
    stamp: object
    checked: float
    storage_key: str


# One configuration per hospital (see app.tenancy).
_cache: dict[str, _Cached] = {}


def _defaults() -> RuntimeConfig:
    s = get_settings()
    cfg = RuntimeConfig()
    cfg.llm.provider = s.default_llm_provider  # type: ignore[assignment]
    cfg.llm.base_url = s.default_llm_base_url
    cfg.llm.model = s.default_llm_model
    cfg.vision.base_url = s.default_llm_base_url
    cfg.vision.model = s.default_llm_model
    cfg.embeddings.provider = s.default_embedding_provider  # type: ignore[assignment]
    cfg.embeddings.base_url = s.default_embedding_base_url
    cfg.embeddings.model = s.default_embedding_model
    if s.default_vector_store_url:
        cfg.vector_store.mode = "server"
        cfg.vector_store.url = s.default_vector_store_url
    return cfg


def _decrypt_in_place(data: dict) -> dict:
    key = get_settings().secret_key
    for section, field in SECRET_FIELDS:
        sec = data.get(section) or {}
        token = sec.get(field)
        if token:
            sec[field] = decrypt_secret(token, key)
    return data


def _encrypt_copy(cfg: RuntimeConfig) -> dict:
    key = get_settings().secret_key
    data = cfg.model_dump(mode="json")
    for section, field in SECRET_FIELDS:
        value = data[section].get(field)
        data[section][field] = encrypt_secret(value, key) if value else None
    return data


def _row(db: Session) -> HospitalSetting | None:
    return db.scalars(select(HospitalSetting).where(HospitalSetting.key == _KEY)).first()


def _storage_key(db: Session, hospital_id: str) -> str:
    h = db.get(Hospital, hospital_id)
    return h.storage_key if h is not None else ""


def _bind_namespace(cfg: RuntimeConfig, storage_key: str) -> RuntimeConfig:
    cfg.vector_store.set_namespace(storage_key)
    return cfg


def load(db: Session) -> RuntimeConfig:
    """The configuration of the hospital this session is bound to."""
    hid = require_hospital(db)
    entry = _cache.get(hid)
    if entry is not None and time.monotonic() - entry.checked < _RECHECK_SECONDS:
        return entry.cfg
    with _lock:
        stamp = db.scalar(select(HospitalSetting.updated_at).where(HospitalSetting.key == _KEY))
        entry = _cache.get(hid)
        if entry is not None and stamp is not None and stamp == entry.stamp:
            entry.checked = time.monotonic()
            return entry.cfg
        row = _row(db)
        if row is None:
            cfg = _defaults()
            row = HospitalSetting(key=_KEY, value=_encrypt_copy(cfg))
            db.add(row)
            db.commit()
        else:
            db.refresh(row)
            cfg = RuntimeConfig.model_validate(_decrypt_in_place(dict(row.value)))
        key = _storage_key(db, hid)
        _cache[hid] = _Cached(_bind_namespace(cfg, key), row.updated_at, time.monotonic(), key)
        return cfg


def save(db: Session, cfg: RuntimeConfig, user_id: str | None = None) -> RuntimeConfig:
    hid = require_hospital(db)
    with _lock:
        row = _row(db)
        data = _encrypt_copy(cfg)
        if row is None:
            row = HospitalSetting(key=_KEY, value=data, updated_by=user_id)
            db.add(row)
        else:
            row.value = data
            row.updated_by = user_id
        db.commit()
        key = _storage_key(db, hid)
        saved = _bind_namespace(cfg.model_copy(deep=True), key)
        _cache[hid] = _Cached(saved, row.updated_at, time.monotonic(), key)
    return saved


def invalidate_cache(hospital_id: str | None = None) -> None:
    if hospital_id is None:
        _cache.clear()
    else:
        _cache.pop(hospital_id, None)


def apply_section_update(cfg: RuntimeConfig, section: str, patch: dict) -> RuntimeConfig:
    """Merge a partial section update. For secret fields: omitted / null keeps the
    stored value, empty string clears it, anything else replaces it."""
    if section not in SECTIONS:
        raise ValueError(f"Unknown settings section '{section}'")
    current = getattr(cfg, section).model_dump()
    secret_names = {f for s, f in SECRET_FIELDS if s == section}
    for name, value in patch.items():
        if name not in current:
            continue
        if name in secret_names:
            if value is None:
                continue
            current[name] = value or None
        else:
            current[name] = value
    if section == "retrieval" and patch.get("profile") in RETRIEVAL_PROFILES:
        # Choosing a named profile applies its numbers; editing a number switches to custom.
        current.update(RETRIEVAL_PROFILES[patch["profile"]])
    elif section == "retrieval" and any(
        k in patch for k in ("dense_top_k", "lexical_top_k", "fusion_top_k", "final_top_k")
    ):
        current["profile"] = "custom"
    new_section = type(getattr(cfg, section)).model_validate(current)
    updated = cfg.model_copy(deep=True)
    setattr(updated, section, new_section)
    return updated


def public_view(cfg: RuntimeConfig) -> dict:
    """Configuration as the admin UI sees it: secrets replaced by presence + mask."""
    data = cfg.model_dump(mode="json")
    for section, field in SECRET_FIELDS:
        value = data[section].pop(field, None)
        data[section][f"has_{field}"] = bool(value)
        data[section][f"{field}_preview"] = mask_secret(value)
    data["index_status"] = index_status(cfg)
    return data


def embedding_signature(cfg: RuntimeConfig) -> str:
    e = cfg.embeddings
    return f"{e.provider}|{e.base_url.rstrip('/') if e.provider != 'local' else ''}|{e.model}"


def index_status(cfg: RuntimeConfig) -> dict:
    current = embedding_signature(cfg)
    return {
        "current_signature": current,
        "indexed_signature": cfg.index_signature,
        "dimension": cfg.index_dimension,
        "reindex_required": cfg.index_signature is not None and cfg.index_signature != current,
    }
