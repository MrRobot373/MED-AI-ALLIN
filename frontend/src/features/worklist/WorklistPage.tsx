import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity, CalendarClock, Check, ClipboardList, FileUp, ImageUp, MoreHorizontal, Play, Printer, RotateCcw, ScanLine, Search, ShieldCheck, Upload, UserRound, X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { useMe } from "@/api/hooks";
import type { OrderStatus, Worklist, WorklistRow, WorklistSummary } from "@/api/types";
import {
  Badge, Button, Card, Dialog, DialogContent, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator,
  DropdownMenuTrigger, EmptyState, Field, Input, PageHeader, Segmented, Select, Skeleton, Textarea,
} from "@/components/ui";
import { api, ApiError, uploadWithProgress } from "@/lib/api";
import { hasModule } from "@/lib/modules";
import { can } from "@/lib/roles";
import { STUDY_STATUS } from "@/features/imaging/imagingMeta";
import { UploadStudyDialog } from "@/features/imaging/UploadStudyDialog";
import { ECG_STATUS } from "@/features/ecg/ecgMeta";
import { UploadEcgDialog } from "@/features/ecg/UploadEcgDialog";
import { cn, fmtDateTime, fmtRelative, sexLabel } from "@/lib/utils";
import { MODALITY_LABEL, ORDER_STATUS, printOrderSlip, URGENCY } from "./orderMeta";

type View = "open" | "today" | "done" | "all";

export const useWorklists = (enabled = true) =>
  useQuery({ queryKey: ["worklists"], queryFn: () => api<WorklistSummary[]>("/api/worklists"), enabled, refetchInterval: 30_000 });

const useWorklist = (departmentId: string | undefined, params: Record<string, string | undefined>) =>
  useQuery({
    queryKey: ["worklist", departmentId, params],
    queryFn: () => api<Worklist>(`/api/departments/${departmentId}/worklist`, { query: params }),
    enabled: !!departmentId,
    refetchInterval: 30_000,
  });

/** A department's worklist (M4.3): the orders routed to it, worked from ordered to a verified result. */
export default function WorklistPage() {
  const { departmentId } = useParams();
  const navigate = useNavigate();
  const { data: lists, isLoading } = useWorklists();
  const [view, setView] = useState<View>("open");
  const [q, setQ] = useState("");
  const [urgency, setUrgency] = useState("any");
  const [assigned, setAssigned] = useState("anyone");
  const params = {
    view,
    q: q.trim() || undefined,
    urgency: urgency === "any" ? undefined : urgency,
    assigned: assigned === "anyone" ? undefined : assigned,
  };
  const { data, isLoading: loadingList, isFetching } = useWorklist(departmentId, params);

  if (isLoading) return <Skeleton className="h-64" />;
  if (!lists?.length)
    return (
      <div className="space-y-4">
        <PageHeader eyebrow="Department" title="Worklist" />
        <EmptyState icon={<ClipboardList />} title="No department worklist"
          description="Worklists belong to departments such as radiology, the laboratory or cardiology. Ask your administrator to add you to your department." />
      </div>
    );
  if (!departmentId || !lists.some((d) => d.id === departmentId)) {
    const first = lists.find((d) => d.member) ?? lists[0];
    return <Navigate to={`/worklist/${first.id}`} replace />;
  }
  const current = lists.find((d) => d.id === departmentId)!;
  return (
    <div className="space-y-4" data-testid="worklist">
      <PageHeader eyebrow="Department" title={`${current.name} worklist`}
        description="Orders sent to this department. Schedule and start them, add the result and verify it — the result then reaches the doctor who ordered it." />
      {lists.length > 1 && (
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Departments">
          {lists.map((d) => (
            <button key={d.id} role="tab" aria-selected={d.id === departmentId} onClick={() => navigate(`/worklist/${d.id}`)}
              className={cn("rounded-full border px-3.5 py-1.5 text-[0.8rem] font-medium transition", d.id === departmentId ? "border-strong bg-strong text-strong-foreground" : "bg-card/80 text-muted-foreground hover:text-foreground")}>
              {d.name}
              {d.waiting + d.in_progress + d.to_verify > 0 && <span className="ml-1.5 tabular-nums opacity-80">{d.waiting + d.in_progress + d.to_verify}</span>}
            </button>
          ))}
        </div>
      )}
      <div className="grid gap-2 sm:grid-cols-4">
        <Count label="Waiting" value={current.waiting} />
        <Count label="In progress" value={current.in_progress} />
        <Count label="To verify" value={current.to_verify} tone={current.to_verify ? "primary" : undefined} />
        <Count label="Done today" value={current.done_today} />
      </div>
      <Card className="card-pad space-y-3">
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
          <Segmented<View> value={view} onChange={setView} options={[
            { value: "open", label: "To do" }, { value: "today", label: "Today" }, { value: "done", label: "Done" }, { value: "all", label: "All" },
          ]} />
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Patient, MRN, test or order number" className="pl-8" aria-label="Search the worklist" />
          </div>
          <Select size="sm" className="lg:w-36" ariaLabel="Priority" value={urgency} onValueChange={setUrgency}
            options={[{ value: "any", label: "Any priority" }, { value: "stat", label: "STAT" }, { value: "urgent", label: "Urgent" }, { value: "routine", label: "Routine" }]} />
          <Select size="sm" className="lg:w-44" ariaLabel="Assigned to" value={assigned} onValueChange={setAssigned}
            options={[
              { value: "anyone", label: "Anyone" }, { value: "me", label: "Assigned to me" }, { value: "none", label: "Not assigned" },
              ...(data?.people ?? []).map((p) => ({ value: p.id, label: p.full_name, group: "People" })),
            ]} />
        </div>
        {loadingList ? <Skeleton className="h-48" /> : !data?.items.length ? (
          <EmptyState compact icon={<ClipboardList />} title={view === "open" ? "Nothing waiting" : "No orders here"}
            description={view === "open" ? "New orders for this department appear here as doctors place them." : undefined} />
        ) : (
          <div className={cn("space-y-2 transition-opacity", isFetching && "opacity-80")}>
            {data.items.map((row) => <WorklistItem key={row.id} row={row} people={data.people} />)}
          </div>
        )}
      </Card>
    </div>
  );
}

function Count({ label, value, tone }: { label: string; value: number; tone?: "primary" }) {
  return (
    <div className={cn("rounded-xl border bg-card/80 px-3.5 py-2.5", tone === "primary" && "border-primary/30 bg-primary-soft/40")}>
      <div className="text-label">{label}</div>
      <div className="text-xl font-semibold tabular-nums">{value}</div>
    </div>
  );
}

type Ask = { kind: "schedule" | "send_back" | "cancel" | "verify" };

function WorklistItem({ row, people }: { row: WorklistRow; people: Worklist["people"] }) {
  const qc = useQueryClient();
  const { data: me } = useMe();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [scanUpload, setScanUpload] = useState(false);
  const [ecgUpload, setEcgUpload] = useState(false);
  const st = ORDER_STATUS[row.status];
  const urg = URGENCY[row.urgency];
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["worklist"] });
    qc.invalidateQueries({ queryKey: ["worklists"] });
  };
  const run = async (key: string, fn: () => Promise<unknown>, done?: string) => {
    setBusy(key);
    try {
      await fn();
      if (done) toast.success(done);
      refresh();
      return true;
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not save");
      return false;
    } finally {
      setBusy(null);
    }
  };
  const move = (to: OrderStatus, extra: Record<string, unknown> = {}, done?: string) =>
    run(to, () => api(`/api/orders/${row.id}/move`, { method: "POST", body: { to, ...extra } }), done);
  const assign = (userId: string | null) =>
    run("assign", () => api(`/api/orders/${row.id}/assign`, { method: "POST", body: { user_id: userId } }));
  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    const form = new FormData();
    Array.from(files).forEach((f) => form.append("files", f));
    setProgress(0);
    await run("result", () => uploadWithProgress(`/api/orders/${row.id}/result`, form, setProgress), "Result added");
    setProgress(null);
    if (fileRef.current) fileRef.current.value = "";
  };
  const active = row.status !== "verified" && row.status !== "reviewed" && row.status !== "cancelled";
  // Scans go through the imaging module when it is on: upload the study, read and sign it there.
  const scan = row.imaging && hasModule(me, "imaging") ? row.imaging : null;
  // ECGs go through the ECG module the same way (M8.1).
  const ecg = row.ecg && hasModule(me, "ecg") ? row.ecg : null;
  const what = [row.modality ? MODALITY_LABEL[row.modality] ?? row.modality : null, row.body_part].filter(Boolean).join(" · ");

  return (
    <div data-testid="worklist-row" data-status={row.status} data-order={row.number ?? row.id}
      className={cn("rounded-xl border bg-card/70 p-3", row.urgency !== "routine" && active ? "border-danger/40" : "border-border/70", !active && "bg-subtle/80")}>
      <div className="flex flex-col gap-3 md:flex-row md:items-start">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            {row.urgency !== "routine" && <Badge tone={urg.tone}>{urg.label}</Badge>}
            <span className="text-[0.9rem] font-semibold">{row.test_name}</span>
            {what && <span className="text-[0.75rem] text-muted-foreground">{what}</span>}
            <Badge tone={st.tone}>{st.label}</Badge>
          </div>
          <div className="text-[0.82rem]">
            <b>{row.patient.name}</b>
            <span className="text-muted-foreground"> · {row.patient.mrn}{row.patient.age != null ? ` · ${row.patient.age} y` : ""}{row.patient.sex ? ` · ${sexLabel(row.patient.sex)}` : ""}</span>
          </div>
          {row.reason && <p className="text-[0.78rem]"><span className="text-muted-foreground">Asked:</span> {row.reason}</p>}
          <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[0.74rem] text-muted-foreground">
            {row.number && <span className="font-mono">{row.number}</span>}
            <span>Ordered {fmtRelative(row.ordered_at)}{row.ordered_by ? ` by ${row.ordered_by.full_name}` : ""}</span>
            {row.scheduled_for && <span className="font-medium text-foreground"><CalendarClock className="mr-0.5 inline size-3" />{fmtDateTime(row.scheduled_for)}</span>}
            {row.assigned_to && <span><UserRound className="mr-0.5 inline size-3" />{row.assigned_to.full_name}</span>}
            {row.verified_by && <span>Verified by {row.verified_by.full_name}</span>}
          </div>
          {row.status_note && <p className="text-[0.74rem] text-warning-foreground">Note: {row.status_note}</p>}
          {row.result_document && (
            can(me, "clinical.read")
              ? <a href={`/api/documents/${row.result_document.id}/file`} target="_blank" rel="noopener" className="inline-flex items-center gap-1 text-[0.78rem] font-medium text-primary hover:underline"><FileUp className="size-3.5" /> {row.result_document.title}</a>
              : <span className="inline-flex items-center gap-1 text-[0.78rem] text-muted-foreground"><FileUp className="size-3.5" /> {row.result_document.title}</span>
          )}
          {progress !== null && <div className="h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary transition-all" style={{ width: `${Math.round(progress * 100)}%` }} /></div>}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {scan?.study_id && can(me, "imaging.view") && (
            <Button size="sm" variant={scan.status === "draft_ready" ? "strong" : "secondary"} asChild>
              <Link to={`/imaging/${scan.study_id}`} data-testid="open-scan"><ScanLine /> {scan.status === "signed" ? "Open scan" : "Read scan"}{scan.status && scan.status !== "signed" ? ` · ${STUDY_STATUS[scan.status].label}` : ""}</Link>
            </Button>
          )}
          {scan && !scan.study_id && active && can(me, "imaging.upload") && (
            <Button size="sm" variant={row.status === "in_progress" ? "strong" : "secondary"} onClick={() => setScanUpload(true)} data-testid="upload-scan"><ImageUp /> Upload scan</Button>
          )}
          {ecg?.recording_id && can(me, "ecg.view") && (
            <Button size="sm" variant={ecg.status === "new" || ecg.status === "in_review" ? "strong" : "secondary"} asChild>
              <Link to={`/ecg/${ecg.recording_id}`} data-testid="open-ecg"><Activity /> {ecg.status === "signed" ? "Open ECG" : "Read ECG"}{ecg.status && ecg.status !== "signed" ? ` · ${ECG_STATUS[ecg.status].label}` : ""}</Link>
            </Button>
          )}
          {ecg && !ecg.recording_id && active && can(me, "ecg.upload") && (
            <Button size="sm" variant={row.status === "in_progress" ? "strong" : "secondary"} onClick={() => setEcgUpload(true)} data-testid="upload-ecg"><Upload /> Upload ECG</Button>
          )}
          {row.can_work && row.moves.includes("scheduled") && row.status === "ordered" && (
            <Button size="sm" variant="secondary" onClick={() => setAsk({ kind: "schedule" })}><CalendarClock /> Schedule</Button>
          )}
          {row.can_work && row.moves.includes("in_progress") && row.status !== "result_ready" && (
            <Button size="sm" variant="strong" loading={busy === "in_progress"} onClick={() => move("in_progress", {}, "Started")}><Play /> Start</Button>
          )}
          {row.can_result && (row.status === "in_progress" || row.status === "scheduled" || row.status === "ordered") && (
            <>
              <input ref={fileRef} type="file" multiple accept="application/pdf,image/*" className="hidden" data-testid="result-file" onChange={(e) => upload(e.target.files)} />
              <Button size="sm" variant={row.status === "in_progress" ? "strong" : "secondary"} loading={busy === "result"} onClick={() => fileRef.current?.click()}><FileUp /> Add result</Button>
            </>
          )}
          {row.can_verify && !scan?.study_id && !ecg?.recording_id && <Button size="sm" variant="strong" onClick={() => setAsk({ kind: "verify" })}><ShieldCheck /> Verify</Button>}
          {row.can_work && row.status === "result_ready" && (
            <Button size="sm" variant="ghost" onClick={() => setAsk({ kind: "send_back" })}><RotateCcw /> Send back</Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button size="icon-sm" variant="ghost" aria-label={`More for ${row.test_name}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem onSelect={() => printOrderSlip(row.id)}><Printer /> Print order slip</DropdownMenuItem>
              {row.can_work && active && row.status !== "result_ready" && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel>Assign to</DropdownMenuLabel>
                  {people.map((p) => (
                    <DropdownMenuItem key={p.id} onSelect={() => assign(p.id)}>{p.id === row.assigned_to?.id ? <Check /> : <UserRound />} {p.full_name}</DropdownMenuItem>
                  ))}
                  {row.assigned_to && <DropdownMenuItem onSelect={() => assign(null)}><X /> Nobody</DropdownMenuItem>}
                </>
              )}
              {row.can_work && row.status === "scheduled" && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => setAsk({ kind: "schedule" })}><CalendarClock /> Change time</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => move("ordered", {}, "Taken off the schedule")}><RotateCcw /> Unschedule</DropdownMenuItem>
                </>
              )}
              {row.can_work && row.moves.includes("cancelled") && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem danger onSelect={() => setAsk({ kind: "cancel" })}><X /> Cancel order</DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      {scanUpload && (
        <UploadStudyDialog open onOpenChange={setScanUpload} orderId={row.id}
          patient={{ id: row.patient.id, full_name: row.patient.name, mrn: row.patient.mrn }} />
      )}
      {ecgUpload && (
        <UploadEcgDialog open onOpenChange={setEcgUpload} orderId={row.id}
          patient={{ id: row.patient.id, full_name: row.patient.name, mrn: row.patient.mrn }} />
      )}
      {ask && (
        <AskDialog row={row} kind={ask.kind} onClose={() => setAsk(null)}
          onSubmit={async (text, when) => {
            if (ask.kind === "schedule") return move("scheduled", { scheduled_for: when, note: text || null }, "Scheduled");
            if (ask.kind === "send_back") return move("in_progress", { note: text }, "Sent back");
            if (ask.kind === "cancel") return move("cancelled", { note: text }, "Order cancelled");
            return run("verify", () => api(`/api/orders/${row.id}/verify`, { method: "POST", body: { note: text || null } }), "Verified — sent to the doctor");
          }} />
      )}
    </div>
  );
}

const ASK: Record<Ask["kind"], { title: string; label: string; needsText: boolean; button: string; icon: ReactNode }> = {
  schedule: { title: "Schedule", label: "Note for the team (optional)", needsText: false, button: "Schedule", icon: <CalendarClock /> },
  send_back: { title: "Send the result back", label: "What needs redoing?", needsText: true, button: "Send back", icon: <RotateCcw /> },
  cancel: { title: "Cancel the order", label: "Why is it cancelled?", needsText: true, button: "Cancel order", icon: <X /> },
  verify: { title: "Verify the result", label: "Note for the doctor (optional)", needsText: false, button: "Verify and send", icon: <ShieldCheck /> },
};

function localInput(d: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function AskDialog({ row, kind, onClose, onSubmit }: { row: WorklistRow; kind: Ask["kind"]; onClose: () => void; onSubmit: (text: string, when?: string) => Promise<boolean> }) {
  const cfg = ASK[kind];
  const [text, setText] = useState("");
  const initial = useMemo(() => {
    if (row.scheduled_for) return localInput(new Date(row.scheduled_for));
    const d = new Date(Date.now() + 30 * 60_000);
    d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0);
    return localInput(d);
  }, [row.scheduled_for]);
  const [when, setWhen] = useState(initial);
  const [busy, setBusy] = useState(false);
  useEffect(() => setWhen(initial), [initial]);
  const ready = (!cfg.needsText || text.trim().length >= 3) && (kind !== "schedule" || !!when);
  const submit = async () => {
    setBusy(true);
    const ok = await onSubmit(text.trim(), kind === "schedule" ? new Date(when).toISOString() : undefined);
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm" title={cfg.title} icon={cfg.icon} description={`${row.test_name} — ${row.patient.name}`}
        footer={<>
          <Button variant="secondary" onClick={onClose}>Close</Button>
          <Button variant={kind === "cancel" ? "danger" : "primary"} disabled={!ready} loading={busy} onClick={submit} data-testid="ask-submit">{cfg.button}</Button>
        </>}>
        <div className="space-y-3">
          {kind === "schedule" && (
            <Field label="When">
              <Input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} data-testid="schedule-when" />
            </Field>
          )}
          {kind === "verify" && row.reason && <p className="rounded-lg bg-subtle px-3 py-2 text-[0.8rem]"><b>The doctor asked:</b> {row.reason}</p>}
          <Field label={cfg.label}>
            <Textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} data-testid="ask-text" />
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  );
}
