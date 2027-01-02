export type Role = "admin" | "doctor_admin" | "clinician" | "viewer" | "front_desk";

export interface Preferences {
  theme?: "light" | "dark" | "system";
  branch_id?: string;
  accent?: string | null;
  density?: "comfortable" | "compact";
  radius?: "sharp" | "default" | "round";
  font_scale?: "sm" | "md" | "lg";
  font_family?: "inter" | "system";
  contrast?: "normal" | "high";
  reduce_motion?: boolean;
  sidebar_collapsed?: boolean;
  chat_show_trace?: boolean;
}

export interface User {
  id: string; email: string; full_name: string; title: string | null; specialty: string | null; room?: string | null; role: Role;
  is_active: boolean; preferences: Preferences; last_login_at: string | null; created_at: string;
  must_change_password: boolean; mfa_enabled: boolean; mfa_required: boolean; locked_until: string | null;
  phone: string | null; qualifications: string | null; registration_no: string | null; registration_council: string | null; has_signature: boolean;
  /** Effective permissions (custom role or built-in role, expanded) and the role's display name. */
  permissions?: string[]; role_name?: string | null; role_id?: string | null;
  branches: { id: string; name: string; code: string }[]; branch_id: string | null;
  /** The hospital this account belongs to. */
  hospital?: { id: string; code: string; name: string; kind: string } | null;
  /** MED-AI support working inside the hospital for a limited time (set only on /auth/me). */
  is_support?: boolean; support_until?: string | null;
  /** Modules this person can use (only on /auth/me), and the AI helpers they can switch for themselves. */
  modules?: string[] | null;
  personal_modules?: PersonalModule[] | null;
  /** Where the role applies: the whole hospital, or only patients of the doctors and departments below (M2.2). */
  scope?: "hospital" | "assigned";
  departments?: { id: string; name: string; kind: string }[];
  doctors?: { id: string; full_name: string }[];
}

export interface Department {
  id: string; name: string; kind: string; kind_label: string; branch_id: string | null; rooms: string | null; hours: string | null;
  phone: string | null; modules_off: string[]; is_active: boolean; members: number;
  people?: { id: string; full_name: string; role: string; role_name: string | null }[]; open_orders?: number;
}

export interface Bookable {
  scoped: boolean; doctors: { id: string; full_name: string; specialty: string | null }[];
  departments: { id: string; name: string; kind: string }[];
  default: { clinician_id?: string; department_id?: string } | null;
}

export interface PersonalModule { key: string; label: string; description: string; on: boolean; locked: boolean; reason: "hospital" | "administrator" | null }

export interface Branch { id: string; code: string; name: string; address: string | null; phone: string | null; email: string | null; registration: string | null; footer_text: string | null; is_default: boolean; is_active: boolean; staff?: number; appointments?: number }

export interface MfaChallenge { mfa_required: true; mfa_token: string }

export interface Branding {
  product_name: string; tagline: string; organization: string; logo_data_url: string | null;
  default_accent: string; default_theme: "light" | "dark" | "system"; disclaimer: string; login_message: string;
  /** The hospital whose branding this is (null: product defaults), and whether the installation serves several. */
  hospital_code?: string | null; multi_hospital?: boolean;
  /** M2.10: tab icon (blank → logo), picture beside the sign-in form, hospital appearance defaults and locks. */
  favicon_data_url?: string | null; login_image_data_url?: string | null;
  default_density?: "comfortable" | "compact"; default_radius?: "sharp" | "default" | "round";
  default_font_scale?: "sm" | "md" | "lg"; default_font_family?: "inter" | "system";
  locked_appearance?: LockableAppearance[];
  /** "MED-AI" when the hospital's package has no white-label. */
  powered_by?: string | null;
}

export type LockableAppearance = "theme" | "accent" | "density" | "radius" | "font_family";

export interface CustomField {
  key: string; label: string; type: "text" | "number" | "date" | "select" | "yes_no";
  options: string[]; required: boolean; print: boolean; active: boolean;
}
export type CustomizationKey = "white_label" | "menus" | "custom_fields";
/** The hospital's customization every signed-in screen needs (GET /api/site). */
export interface Site {
  labels: Record<string, string>; hidden: string[];
  fields: { patient: CustomField[]; visit: CustomField[] };
  customization: CustomizationKey[];
  consent: ConsentSettings;
}

export type ConsentMethod = "signature" | "paper" | "verbal";
export type ConsentPurpose = "records" | "ai";
export type ConsentDecision = "given" | "refused" | "withdrawn";
export interface ConsentSettings {
  ask_at_registration: boolean; require_for_ai: boolean; methods: ConsentMethod[]; witness_for_verbal: boolean;
  records_wording: string; ai_wording: string;
}
export interface ConsentEntry {
  id: string; purpose: ConsentPurpose; decision: ConsentDecision; method: ConsentMethod;
  given_by: string | null; relation: string | null; witness: string | null; has_signature: boolean;
  document_id: string | null; wording: string | null; note: string | null;
  recorded_by: string | null; recorded_by_name: string | null; recorded_at: string | null;
}
export interface ConsentView {
  records: ConsentDecision | "not_asked" | "expired"; ai: ConsentDecision | "not_asked" | "expired"; ai_allowed: boolean; require_for_ai: boolean;
  history: ConsentEntry[];
}

export interface Patient {
  id: string; mrn: string; first_name: string; last_name: string; full_name: string; date_of_birth: string | null;
  age: number | null; sex: string; phone: string | null; email: string | null; address: string | null;
  blood_group: string | null; notes: string | null; tags: string[]; status: "active" | "archived"; synthetic: boolean; merged_into_id?: string | null;
  /** Answers to the hospital's own registration fields, by field key. */
  extra?: Record<string, string | number | boolean>;
  created_at: string; updated_at: string;
}

export interface PatientListItem extends Patient {
  active_conditions: string[]; last_encounter_at: string | null; open_alerts: number; document_count: number;
  /** Found by exact MRN or phone although outside the person's own patients: can be booked, not opened. */
  outside_scope?: boolean;
}

export interface Condition { id: string; patient_id: string; name: string; code: string | null; status: string; onset_date: string | null; notes: string | null; encounter_id: string | null; created_at: string }
export interface Allergy { id: string; patient_id: string; substance: string; reaction: string | null; severity: string; status: string; notes: string | null; created_at: string }
export interface Medication { id: string; patient_id: string; name: string; dose: string | null; route: string | null; frequency: string | null; indication: string | null; start_date: string | null; end_date: string | null; status: string; notes: string | null; source: string; source_document_id: string | null; encounter_id: string | null; created_at: string; prescription_id?: string | null; generic?: string | null }
export interface Diagnosis { name: string; code?: string | null; add_to_problems?: boolean }
export interface Encounter { id: string; patient_id: string; type: string; status: string; started_at: string; ended_at: string | null; reason: string | null; notes: string | null; vitals: Record<string, any>; clinician_id: string | null; created_at?: string; history?: string | null; examination?: string | null; assessment?: string | null; plan?: string | null; diagnoses?: Diagnosis[]; extra?: Record<string, string | number | boolean> }

export interface Observation {
  id: string; patient_id: string; document_id: string | null; name: string; code: string; value_num: number | null;
  value_text: string | null; unit: string | null; ref_low: number | null; ref_high: number | null; ref_text: string | null;
  flag: string | null; observed_at: string; source_page: number | null; source_excerpt: string | null; method: string; acknowledged: boolean;
}

export interface TrendPoint { id: string; at: string; value: number | null; text: string | null; flag: string | null; ref_low: number | null; ref_high: number | null; document_id: string | null; page: number | null; excerpt: string | null; acknowledged: boolean }
export interface TrendSeries { code: string; name: string; unit: string | null; points: TrendPoint[]; latest: TrendPoint; change: number | null; trend: "up" | "down" | "flat" | null; abnormal: boolean }

export interface DocumentItem {
  id: string; scope: "patient" | "knowledge"; patient_id: string | null; encounter_id: string | null; title: string;
  filename: string; mime_type: string; size_bytes: number; kind: string; domain: string | null; source_org: string | null;
  version: string | null; document_date: string | null; status: "processing" | "ready" | "failed" | "archived";
  is_active: boolean; error: string | null; identity_status: string; identity_detail: string | null; review_status: string;
  page_count: number; chunk_count: number; extraction: Record<string, any>; created_at: string; updated_at: string;
}

export interface ChunkItem { id: string; ordinal: number; page: number | null; section: string | null; text: string; token_count: number }

export interface Alert { type: string; severity: "info" | "warning" | "danger"; title: string; detail: string; id: string | null }

export interface AIRun {
  id: string; tool: string; patient_id: string | null; encounter_id: string | null; input: Record<string, any>;
  output: Record<string, any> | null; citations: any[]; status: "draft" | "accepted" | "discarded" | "error";
  error: string | null; model: string | null; latency_ms: number | null; created_at: string; reviewed_at: string | null;
}

export interface PatientOverview {
  patient: Patient; conditions: Condition[]; allergies: Allergy[]; medications: Medication[]; encounters: Encounter[];
  documents: DocumentItem[]; latest_observations: Observation[]; alerts: Alert[];
  summary: { id: string; output: Record<string, any>; created_at: string; status: string } | null;
  counts: { documents: number; encounters: number; observations: number };
}

export interface TimelineEvent { id: string; at: string; kind: string; title: string; detail: string | null; ref: Record<string, string> | null; tone: string }

export interface Source {
  label: string; scope: "patient" | "knowledge" | "record"; document_title: string; document_id?: string;
  chunk_id?: string; page?: number | null; section?: string | null; excerpt?: string; kind?: string; domain?: string | null;
  document_date?: string | null; source_org?: string | null; url?: string; evidence_type?: string; cited?: boolean;
  dense_rank?: number | null; lexical_rank?: number | null; fused_score?: number; rerank_score?: number | null;
}

export interface Trace {
  query?: string; scopes?: string[]; profile?: string; params?: Record<string, number>; models?: Record<string, string>;
  counts?: Record<string, number>; timings?: Record<string, number>;
  candidates?: { chunk_id: string; document_title: string; scope: string; page: number | null; dense_rank: number | null; lexical_rank: number | null; fused_score: number; rerank_score: number | null; selected: boolean; label: string | null }[];
  generation?: { model: string; first_token_ms: number | null; generation_ms: number; citations_used: string[]; invalid_citations_removed: string[]; citation_coverage: number | null };
  error?: string;
}

export interface ChatMessage {
  id: string; role: "user" | "assistant"; content: string; status: "complete" | "abstained" | "error" | "streaming";
  citations: Source[]; trace: Trace; model: string | null; latency_ms: number | null; feedback: "up" | "down" | null; created_at: string;
}

export interface Conversation { id: string; patient_id: string | null; scope: string; title: string; pinned: boolean; created_at: string; updated_at: string }
export interface ConversationDetail extends Conversation { patient: { id: string; full_name: string; mrn: string } | null; messages: ChatMessage[] }

export interface HealthComponent { component: string; status: "online" | "offline" | "degraded" | "disabled"; detail?: string; error?: string; latency_ms: number; model?: string; stats?: any }
export interface Health { status: "online" | "offline" | "degraded"; checked_at: string; server_time?: string; components: HealthComponent[] }

export interface InboxItem {
  id: string; type: "identity" | "ingestion" | "lab" | "review" | "draft" | "result" | "follow_up" | "ecg_alert" | "imaging_alert" | "to_verify" | "to_sign" | "unfinished";
  priority: "high" | "medium" | "low"; title: string; detail: string | null; patient_id: string | null; patient_name: string | null; mrn: string | null; ref_id: string; at: string;
  module?: string | null;
}

export interface Domain { id: string; name: string; group: string; count: number }

export interface ScoreInput { label: string; value: string; source: string; date: string | null; document_id: string | null }
export interface ClinicalScore {
  id: string; kind: "score" | "check"; name: string; value: string; category: string; level: number; levels: string[];
  summary: string; reference: string; inputs: ScoreInput[]; missing: string[]; note: string | null;
}

export interface QueueDocument extends DocumentItem { patient_name: string; patient_mrn: string }
export interface AttentionPatient {
  id: string; full_name: string; mrn: string; age: number | null; sex: string; abnormal: number; mismatches: number;
  pending_documents: number; severity: number;
  marker: { name: string; value: number | null; unit: string | null; ref_low: number | null; ref_high: number | null; flag: string | null; observed_at: string } | null;
  score: { name: string; value: string; category: string; level: number; levels: string[] } | null;
}

/* ---- Point of care ---------------------------------------------------------------------- */

export type Severity = "ok" | "info" | "warning" | "critical";

export interface Appointment {
  id: string; day: string; time: string | null; reason: string | null; status: "expected" | "arrived" | "seen" | "cancelled";
  encounter_id: string | null; has_prescription?: boolean; patient_id: string;
  clinician_id?: string | null; department_id?: string | null;
  clinician?: { id: string; full_name: string } | null; department?: { id: string; name: string; kind: string } | null;
  patient: { id: string; name: string; mrn: string; age: number | null; sex: string; phone: string | null } | null;
  clinical?: { conditions: string[]; abnormal: number; results_back: number; pending_orders: number; last_visit: string | null; last_reason: string | null; has_brief: boolean };
  /** Queue token (M3.1): issued on arrival, numbered per doctor or department per day. */
  token_no?: number | null; queue_status?: QueueStatus | null; queue_note?: string | null;
  arrived_at?: string | null; called_at?: string | null;
}
export type QueueStatus = "waiting" | "called" | "in_consultation" | "done" | "no_show" | "skipped";
export interface QueueInfo { key: string; name: string; room: string | null }
export interface QueueView { queue: QueueInfo; items: Appointment[]; counts: Record<QueueStatus, number> }
export interface QueueSummary extends QueueInfo { clinician_id: string | null; department_id: string | null; waiting: number; calling: number[]; done: number }
export interface TodayList { date: string; appointments: Appointment[]; counts: Record<"expected" | "arrived" | "seen", number> }

/** An AI tool run as returned by the consultation endpoints. */
export interface CopilotRun<T = Record<string, any>> {
  id: string; tool: string; status: "draft" | "error" | "accepted" | "discarded"; output: T | null; error: string | null;
  model: string | null; latency_ms: number | null; created_at: string; input: Record<string, any>;
}

export interface BriefOutput { headline: string; since_last_visit: string[]; ask_about: { question: string; why: string }[]; watch_outs: string[]; consider_today: string[] }
export interface DiagnosisCheckOutput {
  verdict: "consistent" | "partly_consistent" | "inconsistent" | "insufficient_information"; summary: string; supporting: string[]; against: string[];
  consider: { diagnosis: string; why: string; how_to_check: string }[]; red_flags: string[]; suggested_tests: { test: string; why: string }[]; history_links: string[];
}
export interface RxReviewOutput {
  overall: "appropriate" | "review" | "unsafe"; summary: string;
  items: { index: number; drug: string; verdict: "appropriate" | "adjust" | "avoid"; dose_assessment: "adequate" | "low" | "high" | "unclear"; comment: string; suggestion: string | null }[];
  diagnosis_fit: string; missing: string[]; monitoring: string[]; counselling: string[];
}
export interface RxSuggestion {
  key: string; drug: string; generic_label: string; dose: string; frequency: string; duration_days: number | null;
  route: string | null; instructions: string | null; strength_mg: number | null; kind: "continue" | "new" | "change";
  reason: string; based_on: string[]; status: Severity; findings: Finding[];
}
export interface RxSuggestOutput {
  summary: string; suggestions: RxSuggestion[]; held_back: { drug: string; why: string; findings: Finding[] }[]; notes: string[];
  considered: { previous_prescriptions: number; on_prescription: number };
  decisions: Record<string, { decision: "accepted" | "rejected"; by: string; at: string; reason: string | null }>;
}
export interface ResultReviewOutput {
  answers_question: string; key_findings: string[]; abnormal: { finding: string; significance: string }[]; change_from_previous: string | null;
  next_steps: string[]; urgency: "routine" | "soon" | "urgent"; patient_explanation: string;
}

export interface PrevisitFacts {
  last_visit: { id: string; date: string; reason: string | null; assessment: string | null; diagnoses: Diagnosis[]; plan: string | null } | null;
  days_since_last_visit: number | null;
  new_documents: { id: string; title: string; kind: string; date: string }[];
  abnormal_results: { id: string; name: string; value: number | string | null; unit: string | null; flag: string | null; date: string }[];
  orders: { id: string; test_name: string; status: string; ordered_at: string; reason: string | null }[];
  new_imaging?: { id: string; title: string; modality: string | null; date: string; status: string; impression: string | null; red_flag: boolean }[];
  new_ecgs?: { id: string; number: string; kind: string; date: string; status: string; priority: string | null; priority_reason: string | null; findings: string[]; signed: boolean }[];
  critical_alerts?: { kind: "imaging" | "ecg"; ref_id: string; text: string }[];
  last_prescription: Prescription | null;
  follow_up: { date: string; overdue_days: number } | null;
}

export interface Finding { code: string; severity: Exclude<Severity, "ok">; title: string; detail: string; generic: string | null; basis: string | null }
export interface RxItem {
  id?: string; position?: number; drug: string; generic?: string | null; strength_mg?: number | null; dose: string; route?: string | null;
  frequency: string; duration_days: number | null; instructions: string | null; override_reason?: string | null; line?: string; checks?: Finding[];
}
export interface CheckItem {
  index: number; drug: string; recognised: boolean; description: string; generics: { id: string; name: string; class: string; unit: string }[];
  form: string; frequency_label: string; per_dose: Record<string, number>; per_day: Record<string, number>; status: Severity; findings: Finding[];
}
export interface FactValue { value: number | string | boolean | null; source: string; date: string | null; document_id: string | null }
export interface CheckResult {
  region: string; formulary_version: string; source_note: string; status: Severity; summary: Record<"critical" | "warning" | "info", number>; items: CheckItem[];
  patient: {
    age: number | null; sex: string; elderly: boolean; pregnant: boolean; weight: FactValue | null; egfr: FactValue | null; creatinine: FactValue | null; hepatic: FactValue | null; liver_enzymes?: FactValue | null; egfr_conflict?: string | null;
    conditions: string[]; allergies: { substance: string; reaction: string | null }[]; current_meds: { name: string; dose: string | null; frequency: string | null }[];
    labs: Record<string, { name: string; value: number; unit: string | null; date: string }>;
  };
}
export interface Prescription {
  id: string; patient_id: string; encounter_id: string | null; status: "draft" | "final" | "cancelled"; diagnosis: string | null; advice: string | null;
  follow_up_date: string | null; finalized_at: string | null; date: string; clinician_id: string | null; items: RxItem[];
  dispensed_at?: string | null; dispensed_by?: string | null;
  context?: { patient?: CheckResult["patient"]; summary?: CheckResult["summary"]; status?: Severity }; created_at?: string; check?: CheckResult;
}
export interface PrescriptionDetail extends Prescription {
  patient: { id: string; name: string; mrn: string; age: number | null; sex: string; phone: string | null; address: string | null };
  clinician: { name: string; email: string } | null; encounter: Encounter | null; review: CopilotRun<RxReviewOutput> | null;
}

export type OrderStatus = "ordered" | "scheduled" | "in_progress" | "result_ready" | "verified" | "reviewed" | "cancelled";
export type OrderUrgency = "routine" | "urgent" | "stat";
export interface PersonRef { id: string; full_name: string }

export interface Order {
  id: string; number: string | null; patient_id: string; encounter_id: string | null; category: "lab" | "radiology" | "cardiology" | "other"; test_name: string;
  modality: string | null; body_part: string | null; preparation: string | null;
  urgency: OrderUrgency; status: OrderStatus; status_label: string; status_note: string | null;
  ordered_at: string; ordered_by: PersonRef | null; scheduled_for: string | null; started_at: string | null;
  result_at: string | null; verified_at: string | null; verified_by: PersonRef | null; reviewed_at: string | null; assigned_to: PersonRef | null;
  result_document: { id: string; title: string; status: string; kind: string } | null;
  department: { id: string; name: string; kind: string } | null;
  imaging?: { study_id: string | null; status: ImagingStatus | null; has_red_flag: boolean } | null;
  ecg?: { recording_id: string | null; status: EcgStatus | null; kind: EcgKind; priority: EcgPriority | null } | null;
  reason?: string | null; review_note?: string | null; ai_review?: CopilotRun<ResultReviewOutput> | null;
}

/** A test the hospital offers (M4.2). */
export interface CatalogueItem {
  id: string; name: string; category: Order["category"]; department_id: string | null; department_name: string | null;
  modality: string | null; body_part: string | null; preparation: string | null; aliases: string | null; is_active: boolean;
}

/** One department's worklist summary (M4.3). */
export interface WorklistSummary { id: string; name: string; kind: string; member: boolean; waiting: number; in_progress: number; to_verify: number; done_today: number }
export interface WorklistRow extends Order {
  patient: { id: string; name: string; mrn: string; age: number | null; sex: string; phone: string | null };
  can_work: boolean; can_result?: boolean; can_verify: boolean; moves: OrderStatus[];
}
export interface Worklist {
  department: { id: string; name: string; kind: string; rooms: string | null; hours: string | null };
  items: WorklistRow[]; people: PersonRef[]; statuses: { value: OrderStatus; label: string }[]; can_work: boolean;
}

export interface Consultation {
  encounter: Encounter; prescription: Prescription | null; orders: Order[];
  diagnosis_check: CopilotRun<DiagnosisCheckOutput> | null; rx_review: CopilotRun<RxReviewOutput> | null;
  rx_suggest: CopilotRun<RxSuggestOutput> | null;
}

export interface FormularyOption { label: string; drug: string; frequency: string; generic: string; generic_label: string; strength: number | null; form: string; brand: string | null; class: string; unit: string }
export interface MedicineImage { url: string; title: string | null; author: string | null; license: string | null; source_url: string | null }

/* ---- Imaging (M5/M6) ---------------------------------------------------- */
export type ImagingStatus = "uploaded" | "processing" | "draft_ready" | "signed" | "failed";
export interface ImagingFinding { area: string; status: "normal" | "abnormal" | "indeterminate"; text: string }
export interface ImagingMeasurement { name: string; value: string; unit: string; normal: string | null; abnormal: boolean }
export interface ImagingRedFlag { flag: string; severity: "critical" | "urgent"; action: string; auto?: boolean }
export interface ImagingCheck { kind: string; severity: "info" | "warning" | "critical"; title: string; detail?: string }
export interface ImagingReport {
  id: string; version: number; source: "ai" | "person"; status: "draft" | "signed" | "superseded";
  technique: string | null; image_quality: "diagnostic" | "limited" | "non_diagnostic" | null;
  findings: ImagingFinding[]; findings_text: string | null; impression: string | null; recommendation: string | null;
  comparison: string | null; red_flags: ImagingRedFlag[]; measurements: ImagingMeasurement[]; differentials: string[];
  checks: ImagingCheck[]; answers_question: string | null; ai_run_id: string | null; author: string | null;
  signed_by: string | null; signed_at: string | null; amend_reason: string | null; created_at: string;
}
export interface ImagingAlert {
  id: string; kind: string; severity: "info" | "warning" | "critical"; title: string; detail: string | null;
  acknowledged_by: string | null; acknowledged_at: string | null; created_at: string;
}
export interface ImagingStudyRow {
  id: string; number: string | null;
  patient: { id: string; name: string; mrn: string; age: number | null; sex: string };
  title: string; discipline: string; modality: string; modality_label: string; body_part: string | null; study_date: string | null;
  status: ImagingStatus; error: string | null; has_red_flag: boolean; has_discrepancy: boolean; order_id: string | null;
  department_id: string | null; images: number; impression: string | null; uploaded_by: string | null; signed_by: string | null;
  signed_at: string | null; result_document_id: string | null; created_at: string;
}
export interface ImagingFile { id: string; kind: "image" | "dicom" | "report"; filename: string; mime_type: string; size_bytes: number; frames: number; key_frames: number[]; preview: boolean }
export interface ImagingStudy extends ImagingStudyRow {
  clinical_question: string | null; detection: Record<string, any>; dicom: Record<string, any>; report_text: string | null;
  department: string | null; order: { id: string; number: string | null; test_name: string; status: OrderStatus; reason: string | null } | null;
  files: ImagingFile[]; reports: ImagingReport[]; alerts: ImagingAlert[];
  can_report: boolean; can_sign: boolean; ai_allowed: boolean; mfa_needed: boolean;
}
export interface ImagingPrompt {
  id: string; discipline: string; modality: string | null; department_id: string | null; mode: "extend" | "replace";
  instructions: string; is_active: boolean; version: number; updated_at: string | null;
}

// ECG and Holter (M7/M8)
export type EcgKind = "ecg12" | "holter";
export type EcgStatus = "processing" | "new" | "in_review" | "repeat" | "signed" | "failed";
export type EcgPriority = "critical" | "urgent" | "routine" | "normal";
export interface EcgRow {
  id: string; number: string | null; kind: EcgKind;
  patient: { id: string; name: string; mrn: string; age: number | null; sex: string };
  status: EcgStatus; error: string | null; priority: EcgPriority | null; priority_reason: string | null;
  source_format: string; layout: string | null; filename: string; recorded_at: string | null; duration_s: number | null;
  device: string; location: string; clinical_question: string | null; heart_rate_bpm: number | null; headline: string[];
  order_id: string | null; department_id: string | null; uploaded_by: string | null; signed_by: string | null;
  signed_at: string | null; result_document_id: string | null; created_at: string;
}
export interface EcgStatement { statement: string; probability: number; confidence: string }
export interface EcgAlert {
  id: string; recording_id: string; patient_id: string; level: "critical" | "urgent" | "identity"; reason: string; location: string;
  acknowledged_by: string | null; acknowledged_at: string | null; created_at: string;
}
export interface EcgReview { version: number; decisions: Record<string, "accepted" | "rejected">; added: string[]; edits: Record<string, number | null>; note: string; amend_reason: string | null }
export interface EcgHistoryItem { version: number; at: string; user: string | null; action: string; changes: string[]; document_id: string | null }
export interface EcgCounts { N: number; S: number; V: number; F: number; total: number; changed: number }
export interface EcgRecording extends EcgRow {
  file_patient: Record<string, any>;
  summary: {
    statements?: EcgStatement[]; measurements?: Record<string, number | null>; unusable_leads?: string[]; noisy_leads?: string[];
    notes?: string[]; engine?: string; findings?: string[]; lead?: string; [k: string]: any;
  };
  statement_names: Record<string, string>;
  review: EcgReview;
  final: { statements: string[]; measurements: Record<string, number | null> };
  alerts: EcgAlert[]; history: EcgHistoryItem[]; counts?: EcgCounts;
  can_review: boolean; can_sign: boolean; can_send: boolean; can_delete: boolean; mfa_needed: boolean;
  department: string | null;
  order: { id: string; number: string | null; test_name: string; status: OrderStatus; reason: string | null } | null;
}
export interface EcgWaveform { fs: number; leads: Record<string, string>; median: { fs: number; r: number; n_beats: number; leads: Record<string, string> } | null }
export interface EcgBeat { time_s: number; class: string; label: string }
export interface EcgSignalWindow { fs: number; lead: string | null; start: number; total_s: number; signal: string; beats: EcgBeat[] }
export interface EcgMeta { statements: { code: string; name: string }[]; measurements: string[]; beat_classes: string[]; af_mode: string; af_modes: string[] }
export interface EcgSiteConfig {
  id: string; sha256: string; site_id: string; config_version: string; approved_by: string; approved_at: string; statements: number;
  is_active: boolean; uploaded_by: string | null; activated_by: string | null; activated_at: string | null; created_at: string;
}
