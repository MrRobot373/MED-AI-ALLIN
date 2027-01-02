import { AlertTriangle, ArrowLeft, Bot, Check, Download, FileText, ImagePlus, Info, MessageSquareText, RefreshCw, ScanLine, Trash2 } from "lucide-react";
import { Fragment, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import type { ImagingAlert, ImagingStudy } from "@/api/types";
import { Badge, Button, Card, EmptyState, Skeleton, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui";
import { api, ApiError, uploadWithProgress } from "@/lib/api";
import { cn, fmtDate, fmtDateTime, sexLabel } from "@/lib/utils";
import { STUDY_STATUS, useImagingRefresh, useStudy } from "./imagingMeta";
import { ReportEditor } from "./ReportEditor";
import { ScanChat } from "./ScanChat";
import { Viewer } from "./Viewer";

/** One imaging study (M6): images on the left, the report, questions and details on the right. */
export default function StudyPage() {
  const { studyId } = useParams();
  const navigate = useNavigate();
  const { data: s, isLoading, error } = useStudy(studyId);
  const refresh = useImagingRefresh();
  const [busy, setBusy] = useState<string | null>(null);
  const addRef = useRef<HTMLInputElement>(null);

  if (isLoading) return <Skeleton className="h-[70vh]" />;
  if (!s) return <EmptyState icon={<ScanLine />} title="Study not found" description={error instanceof ApiError ? error.message : undefined} action={<Button asChild variant="secondary"><Link to="/imaging">Back to imaging</Link></Button>} />;
  const st = STUDY_STATUS[s.status];
  const openAlerts = s.alerts.filter((a) => !a.acknowledged_at);

  const act = async (key: string, fn: () => Promise<ImagingStudy | unknown>, done?: string) => {
    setBusy(key);
    try {
      const r = await fn();
      refresh(r && typeof r === "object" && "reports" in (r as object) ? (r as ImagingStudy) : undefined);
      if (done) toast.success(done);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Something went wrong");
    } finally {
      setBusy(null);
    }
  };
  const addFiles = (files: FileList | null) => {
    if (!files?.length) return;
    const form = new FormData();
    for (const f of Array.from(files)) form.append("files", f);
    act("add", () => uploadWithProgress<ImagingStudy>(`/api/imaging/studies/${s.id}/files`, form, () => {}), "Images added");
  };

  return (
    <div className="space-y-3" data-testid="study-page">
      <div className="flex flex-wrap items-start gap-3">
        <Button size="icon-sm" variant="ghost" aria-label="Back" onClick={() => (window.history.length > 1 ? navigate(-1) : navigate("/imaging"))}><ArrowLeft /></Button>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg font-semibold tracking-tight">{s.title}</h1>
            <Badge tone={st.tone} data-testid="study-status">{st.label}</Badge>
            {s.has_red_flag && <Badge tone="danger"><AlertTriangle /> Urgent finding</Badge>}
          </div>
          <div className="mt-0.5 flex flex-wrap gap-x-3 text-[0.8rem] text-muted-foreground">
            <Link to={`/patients/${s.patient.id}`} className="font-medium text-foreground hover:underline">{s.patient.name}</Link>
            <span>{s.patient.mrn}</span>
            {(s.patient.age != null || s.patient.sex) && <span>{[s.patient.age != null ? `${s.patient.age} y` : null, sexLabel(s.patient.sex)].filter(Boolean).join(" · ")}</span>}
            {s.number && <span className="tabular-nums">{s.number}</span>}
            {s.study_date && <span>Taken {fmtDate(s.study_date)}</span>}
            {s.order && <span>Order {s.order.number ?? ""} · {s.order.test_name}</span>}
            {s.department && <span>{s.department}</span>}
          </div>
          {s.clinical_question && <p className="mt-1 text-[0.82rem]"><span className="text-muted-foreground">Question: </span>{s.clinical_question}</p>}
        </div>
        <div className="flex gap-1.5">
          {s.result_document_id && <Button size="sm" variant="secondary" asChild><a href={`/api/imaging/studies/${s.id}/report.pdf`} target="_blank" rel="noopener"><FileText /> Report PDF</a></Button>}
          {s.can_report && s.status !== "signed" && (
            <>
              <input ref={addRef} type="file" multiple hidden accept="image/*,.dcm,.dicom,application/dicom,application/pdf" onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
              <Button size="sm" variant="ghost" loading={busy === "add"} onClick={() => addRef.current?.click()}><ImagePlus /> Add images</Button>
              <Button size="icon-sm" variant="ghost" aria-label="Delete study" loading={busy === "del"}
                onClick={() => { if (confirm("Delete this study and its images? This cannot be undone.")) act("del", () => api(`/api/imaging/studies/${s.id}`, { method: "DELETE" }), "Study deleted").then(() => navigate("/imaging")); }}><Trash2 /></Button>
            </>
          )}
        </div>
      </div>

      {openAlerts.length > 0 && (
        <div className="space-y-1.5" data-testid="study-alerts">
          {openAlerts.map((a) => <AlertRow key={a.id} a={a} busy={busy === a.id} onAck={s.can_report ? () => act(a.id, () => api(`/api/imaging/alerts/${a.id}/ack`, { method: "POST" }), "Noted") : undefined} />)}
        </div>
      )}
      {s.status === "failed" && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-warning/30 bg-warning-soft px-3 py-2 text-[0.82rem] text-warning-foreground">
          <AlertTriangle className="size-4" /> The AI draft could not be made{s.error ? `: ${s.error}` : "."} You can write the report yourself or try again.
          {s.can_report && s.ai_allowed && <Button size="xs" variant="secondary" className="ml-auto" loading={busy === "retry"} onClick={() => act("retry", () => api<ImagingStudy>(`/api/imaging/studies/${s.id}/analyze`, { method: "POST" }), "New AI draft ready")}><RefreshCw /> Try again</Button>}
        </div>
      )}

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <Card className="overflow-hidden p-0">
          {s.files.some((f) => f.preview)
            ? <Viewer files={s.files.filter((f) => f.preview)} className="h-[min(72vh,52rem)]" ct={s.modality === "ct"} />
            : <EmptyState icon={<ScanLine />} title="No pictures" description="This study has only a written report. Open it under Details." className="h-80" />}
        </Card>
        <Card className="card-pad min-w-0">
          <Tabs defaultValue="report">
            <TabsList className="mb-3">
              <TabsTrigger value="report"><FileText /> Report</TabsTrigger>
              <TabsTrigger value="ask"><MessageSquareText /> Ask</TabsTrigger>
              <TabsTrigger value="details"><Info /> Details</TabsTrigger>
            </TabsList>
            <TabsContent value="report"><ReportEditor study={s} /></TabsContent>
            <TabsContent value="ask"><ScanChat study={s} /></TabsContent>
            <TabsContent value="details"><Details s={s} /></TabsContent>
          </Tabs>
        </Card>
      </div>
    </div>
  );
}

function AlertRow({ a, onAck, busy }: { a: ImagingAlert; onAck?: () => void; busy: boolean }) {
  const tone = a.severity === "critical" ? "border-danger/40 bg-danger-soft text-danger-foreground" : a.severity === "warning" ? "border-warning/40 bg-warning-soft text-warning-foreground" : "bg-subtle";
  return (
    <div className={cn("flex items-start gap-2 rounded-xl border px-3 py-2 text-[0.82rem]", tone)} data-testid="study-alert">
      {a.kind.startsWith("ai") ? <Bot className="mt-0.5 size-4 shrink-0" /> : <AlertTriangle className="mt-0.5 size-4 shrink-0" />}
      <div className="min-w-0 flex-1"><b>{a.title}</b>{a.detail && <span className="opacity-90"> — {a.detail}</span>}</div>
      {onAck && <Button size="xs" variant="secondary" loading={busy} onClick={onAck} data-testid="alert-ack"><Check /> Seen</Button>}
    </div>
  );
}

function Details({ s }: { s: ImagingStudy }) {
  const dicom = Object.entries(s.dicom ?? {}).filter(([, v]) => v != null && v !== "");
  const warnings: string[] = s.detection?.warnings ?? [];
  const seen = s.alerts.filter((a) => a.acknowledged_at);
  return (
    <div className="space-y-4 text-[0.82rem]">
      <section>
        <div className="text-label mb-1">Files</div>
        <ul className="divide-y rounded-xl border">
          {s.files.map((f) => (
            <li key={f.id} className="flex items-center gap-2 px-3 py-1.5">
              <span className="min-w-0 flex-1 truncate">{f.filename}</span>
              <span className="text-muted-foreground">{f.kind === "dicom" ? `DICOM${f.frames > 1 ? ` · ${f.frames} frames` : ""}` : f.kind === "report" ? "Report" : "Image"} · {(f.size_bytes / 1024).toFixed(0)} KB</span>
              <Button size="icon-xs" variant="ghost" asChild aria-label={`Download ${f.filename}`}><a href={`/api/imaging/images/${f.id}/original`} download><Download /></a></Button>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <div className="text-label mb-1">How the study was recognised</div>
        <p>{s.modality_label}{s.body_part ? ` · ${s.body_part}` : ""} — {s.detection?.source ? `from ${s.detection.source}` : "set on upload"}.</p>
        {warnings.map((w) => <p key={w} className="text-warning-foreground">{w}</p>)}
      </section>
      {dicom.length > 0 && (
        <section>
          <div className="text-label mb-1">DICOM header</div>
          <dl className="grid grid-cols-[10rem_1fr] gap-x-3 gap-y-0.5">
            {dicom.map(([k, v]) => <Fragment key={k}><dt className="text-muted-foreground">{k}</dt><dd className="break-words">{String(v)}</dd></Fragment>)}
          </dl>
        </section>
      )}
      {s.report_text && (
        <section>
          <div className="text-label mb-1">Written report that came with the study</div>
          <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-xl bg-subtle p-3 font-sans">{s.report_text}</pre>
        </section>
      )}
      {seen.length > 0 && (
        <section>
          <div className="text-label mb-1">Alerts already seen</div>
          {seen.map((a) => <p key={a.id}>{a.title} — {a.acknowledged_by}, {fmtDateTime(a.acknowledged_at!)}</p>)}
        </section>
      )}
      <p className="text-muted-foreground">Uploaded {fmtDateTime(s.created_at)}{s.uploaded_by ? ` by ${s.uploaded_by}` : ""}.</p>
    </div>
  );
}
