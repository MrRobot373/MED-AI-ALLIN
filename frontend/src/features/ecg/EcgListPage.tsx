import { Activity, AlertTriangle, HeartPulse, Search, Upload } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { useMe } from "@/api/hooks";
import type { EcgRow } from "@/api/types";
import { Badge, Button, Card, EmptyState, Input, PageHeader, Segmented, Skeleton } from "@/components/ui";
import { can } from "@/lib/roles";
import { cn, fmtRelative } from "@/lib/utils";
import { ECG_STATUS, fmtDuration, KIND_LABEL, PRIORITY, useEcgList } from "./ecgMeta";
import { UploadEcgDialog } from "./UploadEcgDialog";

type View = "to_read" | "repeat" | "signed" | "failed" | "all";
type Kind = "all" | "ecg12" | "holter";

/** ECG (M8.1): recordings waiting to be read — critical first — then the signed ones. */
export default function EcgListPage() {
  const { data: me } = useMe();
  const [view, setView] = useState<View>("to_read");
  const [kind, setKind] = useState<Kind>("all");
  const [q, setQ] = useState("");
  const [upload, setUpload] = useState(false);
  const { data, isLoading, isFetching } = useEcgList({ status: view, ...(kind !== "all" ? { kind } : {}), ...(q.trim() ? { q: q.trim() } : {}) }, can(me, "ecg.view"));
  const counts = data?.counts ?? {};
  const n = (k: string) => (counts[k] ? ` ${counts[k]}` : "");
  return (
    <div className="space-y-4" data-testid="ecg-list">
      <PageHeader eyebrow="ECG" title="ECG and Holter"
        description="Each recording is pre-read on this server in seconds — findings, measurements and a priority — and a cardiologist confirms and signs the report."
        actions={can(me, "ecg.upload") && <Button onClick={() => setUpload(true)} data-testid="ecg-upload-open"><Upload /> Upload an ECG</Button>} />
      {!!counts.critical && view === "to_read" && (
        <div className="flex items-center gap-2 rounded-xl border border-danger/40 bg-danger-soft px-3 py-2 text-[0.85rem] text-danger-foreground" data-testid="ecg-critical-banner">
          <AlertTriangle className="size-4" /> <b>{counts.critical} critical ECG{counts.critical > 1 ? "s" : ""}</b> waiting to be read. They are at the top.
        </div>
      )}
      <Card className="card-pad space-y-3">
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
          <Segmented<View> value={view} onChange={setView} options={[
            { value: "to_read", label: `To read${n("to_read")}` }, { value: "repeat", label: `Repeat${n("repeat")}` },
            { value: "signed", label: "Signed" }, { value: "failed", label: `Unreadable${n("failed")}` }, { value: "all", label: "All" },
          ]} />
          <Segmented<Kind> size="sm" value={kind} onChange={setKind} options={[
            { value: "all", label: "All" }, { value: "ecg12", label: "12-lead" }, { value: "holter", label: "Holter" },
          ]} />
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Patient, MRN or ECG number" className="pl-8" aria-label="Search ECGs" />
          </div>
        </div>
        {!can(me, "ecg.view") ? (
          <EmptyState compact icon={<HeartPulse />} title="You upload ECGs here" description="Reading and signing ECGs is for cardiologists and doctors, so the list is not shown to your role." />
        ) : isLoading ? <Skeleton className="h-48" /> : !data?.recordings.length ? (
          <EmptyState compact icon={<HeartPulse />} title={view === "to_read" ? "Nothing to read" : "No ECGs here"}
            description={view === "to_read" ? "Uploaded ECGs appear here with the engine's pre-read, the most urgent first." : undefined} />
        ) : (
          <ul className={cn("space-y-2 transition-opacity", isFetching && "opacity-80")}>{data.recordings.map((r) => <EcgRowItem key={r.id} r={r} />)}</ul>
        )}
      </Card>
      {upload && <UploadEcgDialog open onOpenChange={setUpload} />}
    </div>
  );
}

export function EcgRowItem({ r, showPatient = true }: { r: EcgRow; showPatient?: boolean }) {
  const st = ECG_STATUS[r.status];
  const pr = r.priority && r.status !== "signed" ? PRIORITY[r.priority] : null;
  return (
    <li>
      <Link to={`/ecg/${r.id}`} data-testid="ecg-row" data-priority={r.priority ?? ""}
        className={cn("flex flex-wrap items-center gap-3 rounded-xl border bg-card/70 px-3.5 py-2.5 transition hover:border-primary/40 hover:bg-card", pr && r.priority === "critical" && "border-danger/50")}>
        <div className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg bg-subtle", r.priority === "critical" && r.status !== "signed" && "bg-danger-soft text-danger-foreground")}><Activity className="size-4" /></div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            {showPatient ? <><span className="font-medium">{r.patient.name}</span><span className="text-[0.78rem] text-muted-foreground">{r.patient.mrn}</span></> : <span className="font-medium">{KIND_LABEL[r.kind]}</span>}
            {pr && r.priority !== "normal" && r.priority !== "routine" && <Badge tone={pr.tone}>{r.priority === "critical" && <AlertTriangle />}{pr.label}</Badge>}
          </div>
          <div className="truncate text-[0.8rem] text-muted-foreground">
            {showPatient && `${KIND_LABEL[r.kind]} · `}{r.number ?? ""}
            {r.kind === "holter" ? ` · ${fmtDuration(r.duration_s)}` : ""}
            {r.heart_rate_bpm ? ` · ${Math.round(r.heart_rate_bpm)} bpm` : ""}
            {r.location ? ` · ${r.location}` : ""}
            {r.headline.length ? ` — ${r.headline.join(", ")}` : r.priority_reason && r.status !== "signed" ? ` — ${r.priority_reason}` : ""}
          </div>
        </div>
        <div className="text-right">
          <Badge tone={st.tone}>{st.label}</Badge>
          <div className="mt-0.5 text-[0.72rem] text-muted-foreground">{r.signed_at ? `Signed ${fmtRelative(r.signed_at)}${r.signed_by ? ` · ${r.signed_by}` : ""}` : fmtRelative(r.recorded_at ?? r.created_at)}</div>
        </div>
      </Link>
    </li>
  );
}
