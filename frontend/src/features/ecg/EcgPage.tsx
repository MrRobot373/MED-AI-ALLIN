import { Activity, AlertTriangle, ArrowLeft, Check, Download, FileCode2, FileText, History, Info, MoreHorizontal, Trash2, UserX } from "lucide-react";
import { Fragment, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import type { EcgAlert, EcgRecording } from "@/api/types";
import {
  Badge, Button, Card, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
  EmptyState, Segmented, Select, Skeleton, Spinner, Tabs, TabsContent, TabsList, TabsTrigger,
} from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { cn, fmtDateTime, sexLabel } from "@/lib/utils";
import { EcgReviewPanel } from "./EcgReviewPanel";
import { EcgTrace, type Layout } from "./EcgTrace";
import { ECG_STATUS, fmtDuration, KIND_LABEL, PRIORITY, useEcg, useEcgRefresh, useWaveform } from "./ecgMeta";
import { HolterPanel } from "./HolterPanel";

/** One ECG or Holter recording (M8.2–8.3): the tracing on the left, the review and the record of changes on the right. */
export default function EcgPage() {
  const { recordingId } = useParams();
  const navigate = useNavigate();
  const { data: rec, isLoading, error } = useEcg(recordingId);
  const refresh = useEcgRefresh();
  const [busy, setBusy] = useState<string | null>(null);

  if (isLoading) return <Skeleton className="h-[70vh]" />;
  if (!rec) return <EmptyState icon={<Activity />} title="ECG not found" description={error instanceof ApiError ? error.message : undefined} action={<Button asChild variant="secondary"><Link to="/ecg">Back to ECG</Link></Button>} />;
  const st = ECG_STATUS[rec.status];
  const pr = rec.priority ? PRIORITY[rec.priority] : null;
  const open = rec.alerts.filter((a) => !a.acknowledged_at);
  const ready = rec.status !== "processing" && rec.status !== "failed";

  const ack = async (a: EcgAlert) => {
    setBusy(a.id);
    try { refresh(await api<EcgRecording>(`/api/ecg/alerts/${a.id}/ack`, { method: "POST" })); toast.success("Noted"); }
    catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not acknowledge"); }
    finally { setBusy(null); }
  };
  const remove = async () => {
    if (!confirm("Delete this recording? This cannot be undone.")) return;
    try { await api(`/api/ecg/recordings/${rec.id}`, { method: "DELETE" }); refresh(); toast.success("Deleted"); navigate("/ecg"); }
    catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not delete"); }
  };

  return (
    <div className="space-y-3" data-testid="ecg-page">
      <div className="flex flex-wrap items-start gap-3">
        <Button size="icon-sm" variant="ghost" aria-label="Back" onClick={() => (window.history.length > 1 ? navigate(-1) : navigate("/ecg"))}><ArrowLeft /></Button>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg font-semibold tracking-tight">{KIND_LABEL[rec.kind]} {rec.number}</h1>
            <Badge tone={st.tone} data-testid="ecg-status">{st.label}</Badge>
            {pr && rec.status !== "signed" && <Badge tone={pr.tone} data-testid="ecg-priority">{rec.priority === "critical" && <AlertTriangle />}{pr.label}</Badge>}
          </div>
          <div className="mt-0.5 flex flex-wrap gap-x-3 text-[0.8rem] text-muted-foreground">
            <Link to={`/patients/${rec.patient.id}`} className="font-medium text-foreground hover:underline">{rec.patient.name}</Link>
            <span>{rec.patient.mrn}</span>
            {(rec.patient.age != null || rec.patient.sex) && <span>{[rec.patient.age != null ? `${rec.patient.age} y` : null, sexLabel(rec.patient.sex)].filter(Boolean).join(" · ")}</span>}
            <span>Recorded {fmtDateTime(rec.recorded_at ?? rec.created_at)}</span>
            {rec.kind === "holter" && <span>{fmtDuration(rec.duration_s)}</span>}
            {rec.location && <span>{rec.location}</span>}
            {rec.order && <span>Order {rec.order.number ?? ""} · {rec.order.test_name}</span>}
          </div>
          {(rec.clinical_question || rec.order?.reason) && <p className="mt-1 text-[0.82rem]"><span className="text-muted-foreground">Question: </span>{rec.clinical_question || rec.order?.reason}</p>}
          {rec.priority_reason && rec.status !== "signed" && ready && <p className="mt-0.5 text-[0.8rem]"><span className="text-muted-foreground">Why this priority: </span>{rec.priority_reason}</p>}
        </div>
        <div className="flex gap-1.5">
          {ready && <Button size="sm" variant="secondary" asChild><a href={`/api/ecg/recordings/${rec.id}/report.pdf`} target="_blank" rel="noopener" data-testid="ecg-pdf"><FileText /> {rec.status === "signed" ? "Report PDF" : "Draft PDF"}</a></Button>}
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button size="icon-sm" variant="ghost" aria-label="More"><MoreHorizontal /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem asChild><a href={`/api/ecg/recordings/${rec.id}/file`} download><Download /> Original file</a></DropdownMenuItem>
              {rec.status === "signed" && (
                <>
                  <DropdownMenuItem asChild><a href={`/api/ecg/recordings/${rec.id}/hl7`} download><FileCode2 /> HL7 message</a></DropdownMenuItem>
                  <DropdownMenuItem asChild><a href={`/api/ecg/recordings/${rec.id}/fhir`} target="_blank" rel="noopener"><FileCode2 /> FHIR bundle</a></DropdownMenuItem>
                </>
              )}
              {rec.can_delete && <><DropdownMenuSeparator /><DropdownMenuItem onSelect={remove} className="text-danger-foreground"><Trash2 /> Delete</DropdownMenuItem></>}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {open.length > 0 && (
        <div className="space-y-1.5" data-testid="ecg-alerts">
          {open.map((a) => (
            <div key={a.id} className={cn("flex items-center gap-2 rounded-xl border px-3 py-2 text-[0.82rem]", a.level === "critical" ? "border-danger/40 bg-danger-soft text-danger-foreground" : "border-warning/40 bg-warning-soft text-warning-foreground")} data-testid="ecg-alert">
              {a.level === "identity" ? <UserX className="size-4 shrink-0" /> : <AlertTriangle className="size-4 shrink-0" />}
              <div className="min-w-0 flex-1"><b>{a.level === "critical" ? "Critical ECG" : a.level === "urgent" ? "Urgent ECG" : "Check the patient"}</b> — {a.reason}{a.location ? ` · ${a.location}` : ""}</div>
              {rec.can_send && <Button size="xs" variant="secondary" loading={busy === a.id} onClick={() => ack(a)} data-testid="ecg-alert-ack"><Check /> Seen</Button>}
            </div>
          ))}
        </div>
      )}
      {rec.status === "failed" && (
        <div className="flex items-center gap-2 rounded-xl border border-warning/30 bg-warning-soft px-3 py-2 text-[0.82rem] text-warning-foreground">
          <AlertTriangle className="size-4" /> The recording could not be analysed{rec.error ? `: ${rec.error}` : "."} Upload it again or a better copy.
        </div>
      )}

      {rec.status === "processing" ? (
        <Card className="card-pad flex h-64 items-center justify-center gap-2 text-muted-foreground"><Spinner /> Analysing the recording…</Card>
      ) : (
        <div className="grid gap-3 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <Card className="card-pad min-w-0">
            {rec.kind === "holter" ? (ready ? <HolterPanel rec={rec} editable={rec.can_review && rec.status !== "signed"} /> : null) : <TracePanel rec={rec} />}
          </Card>
          <Card className="card-pad min-w-0">
            <Tabs defaultValue="review">
              <TabsList className="mb-3">
                <TabsTrigger value="review"><Activity /> Review</TabsTrigger>
                <TabsTrigger value="history"><History /> History</TabsTrigger>
                <TabsTrigger value="details"><Info /> Details</TabsTrigger>
              </TabsList>
              <TabsContent value="review">{ready ? <EcgReviewPanel rec={rec} /> : <p className="text-muted-foreground">Nothing to review.</p>}</TabsContent>
              <TabsContent value="history"><HistoryList rec={rec} /></TabsContent>
              <TabsContent value="details"><Details rec={rec} /></TabsContent>
            </Tabs>
          </Card>
        </div>
      )}
    </div>
  );
}

function TracePanel({ rec }: { rec: EcgRecording }) {
  const [layout, setLayout] = useState<Layout>("3x4");
  const [gain, setGain] = useState("10");
  const { data: wave, isLoading } = useWaveform(rec.id, rec.status !== "failed");
  if (isLoading) return <Skeleton className="h-96" />;
  if (!wave) return <EmptyState icon={<Activity />} title="No tracing" />;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented<Layout> size="sm" value={layout} onChange={setLayout} options={[
          { value: "3x4", label: "3 × 4" }, { value: "12x1", label: "12 × 1" }, ...(wave.median ? [{ value: "median" as const, label: "Median beats" }] : []),
        ]} />
        <Select size="sm" value={gain} onValueChange={setGain} className="w-32" ariaLabel="Gain"
          options={[{ value: "5", label: "5 mm/mV" }, { value: "10", label: "10 mm/mV" }, { value: "20", label: "20 mm/mV" }]} />
        {rec.layout && rec.layout !== "recording" && <Badge tone="info">Read from a printout</Badge>}
      </div>
      <div className="overflow-hidden rounded-lg border"><EcgTrace wave={wave} layout={layout} gain={Number(gain)} /></div>
      {!!rec.summary.noisy_leads?.length && <p className="text-[0.75rem] text-muted-foreground">Noisy leads: {rec.summary.noisy_leads.join(", ")}.</p>}
      {(rec.summary.notes ?? []).map((n) => <p key={n} className="text-[0.75rem] text-muted-foreground">{n}</p>)}
    </div>
  );
}

function HistoryList({ rec }: { rec: EcgRecording }) {
  if (!rec.history.length) return <p className="text-[0.82rem] text-muted-foreground">No changes yet.</p>;
  return (
    <ol className="space-y-2 text-[0.82rem]" data-testid="ecg-history">
      {[...rec.history].reverse().map((h) => (
        <li key={`${h.version}-${h.at}`} className="rounded-xl border px-3 py-2">
          <div className="flex flex-wrap items-center gap-2"><b>{h.action}</b><span className="text-muted-foreground">{h.user ?? "—"} · {fmtDateTime(h.at)}</span>
            {h.document_id && <a className="ml-auto text-primary hover:underline" href={`/api/documents/${h.document_id}/file`} target="_blank" rel="noopener">Report</a>}</div>
          {h.changes.length > 0 && <ul className="mt-0.5 list-disc pl-5 text-muted-foreground">{h.changes.map((c) => <li key={c}>{c}</li>)}</ul>}
        </li>
      ))}
    </ol>
  );
}

function Details({ rec }: { rec: EcgRecording }) {
  const fp = Object.entries(rec.file_patient ?? {}).filter(([, v]) => v);
  const seen = rec.alerts.filter((a) => a.acknowledged_at);
  const rows: [string, string][] = [
    ["File", rec.filename], ["Format", rec.source_format || "—"], ["Device", rec.device || "—"],
    ["Department", rec.department ?? "—"], ["Uploaded by", rec.uploaded_by ?? "—"], ["Uploaded", fmtDateTime(rec.created_at)],
    ["Analysis", rec.summary.engine ?? "—"],
  ];
  return (
    <div className="space-y-4 text-[0.82rem]">
      <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1">
        {rows.map(([k, v]) => <Fragment key={k}><dt className="text-muted-foreground">{k}</dt><dd className="break-words">{v}</dd></Fragment>)}
      </dl>
      {fp.length > 0 && (
        <section>
          <div className="text-label mb-1">Patient written in the file</div>
          <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-0.5">{fp.map(([k, v]) => <Fragment key={k}><dt className="text-muted-foreground">{k.replace("_", " ")}</dt><dd>{String(v)}</dd></Fragment>)}</dl>
        </section>
      )}
      {seen.length > 0 && (
        <section>
          <div className="text-label mb-1">Alerts already seen</div>
          {seen.map((a) => <p key={a.id}>{a.reason} — {a.acknowledged_by ?? "signed"}, {fmtDateTime(a.acknowledged_at!)}</p>)}
        </section>
      )}
      <p className="text-[0.75rem] text-muted-foreground">The engine's reading is advice: a cardiologist confirms every report before it reaches the record.</p>
    </div>
  );
}
