import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpToLine, BellRing, Check, ChevronDown, ChevronRight, MoreHorizontal, Printer, RotateCcw, SkipForward, Stethoscope, UserX, Users } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { qk } from "@/api/hooks";
import type { Appointment, QueueStatus, QueueSummary, QueueView } from "@/api/types";
import {
  Badge, Button, Card, CardHeader, Dialog, DialogContent, DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuSeparator, DropdownMenuTrigger, Field, Input, Skeleton,
} from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";

export const STATUS_LABEL: Record<QueueStatus, string> = {
  waiting: "Waiting", called: "Called", in_consultation: "With doctor", done: "Done", no_show: "Not present", skipped: "Put aside",
};
const STATUS_STYLE: Record<QueueStatus, string> = {
  waiting: "bg-muted text-foreground",
  called: "bg-warning-soft text-warning-foreground",
  in_consultation: "bg-primary-soft text-primary-soft-foreground",
  done: "bg-success-soft text-success-foreground",
  no_show: "bg-muted text-muted-foreground line-through",
  skipped: "bg-muted text-muted-foreground",
};

type Target = { clinician_id?: string | null; department_id?: string | null; mine?: boolean };

export const queueKey = (t: Target) => ["queue", t.mine ? "mine" : t.clinician_id ?? `d:${t.department_id ?? ""}`] as const;

export function useQueue(t: Target, enabled = true) {
  return useQuery({
    queryKey: queueKey(t),
    queryFn: () => api<QueueView>("/api/queue", { query: { clinician_id: t.clinician_id ?? undefined, department_id: t.department_id ?? undefined, mine: t.mine || undefined } }),
    refetchInterval: 10_000,
    enabled,
  });
}

export const printTokenSlip = (appointmentId: string) => window.open(`/api/appointments/${appointmentId}/token-slip`, "_blank", "noopener");

function useRefresh() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ["queue"] });
    qc.invalidateQueries({ queryKey: qk.today });
  };
}

export function TokenBadge({ a, className }: { a: Pick<Appointment, "token_no" | "queue_status">; className?: string }) {
  if (a.token_no == null) return null;
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[0.74rem] font-semibold num", STATUS_STYLE[a.queue_status ?? "waiting"], className)} title={STATUS_LABEL[a.queue_status ?? "waiting"]}>
      #{a.token_no}
    </span>
  );
}

/** One person's actions on their token. ``clinical``: the doctor's view (opens the consultation). */
function TokenRow({ a, waiting, clinical }: { a: Appointment; waiting: Appointment[]; clinical?: boolean }) {
  const refresh = useRefresh();
  const navigate = useNavigate();
  const [moving, setMoving] = useState(false);
  const status = a.queue_status ?? "waiting";
  const act = async (action: string, extra: Record<string, unknown> = {}) => {
    try {
      await api(`/api/appointments/${a.id}/queue`, { method: "POST", body: { action, ...extra } });
      refresh();
      return true;
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not update the token");
      return false;
    }
  };
  const open = () => navigate(`/patients/${a.patient_id}/consult`);
  return (
    <li className={cn("flex items-center gap-3 py-2", (status === "done" || status === "no_show") && "opacity-60")} data-testid={`token-${a.token_no}`}>
      <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl text-base font-bold num", STATUS_STYLE[status])}>{a.token_no}</span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[0.85rem] font-semibold">{a.patient?.name}</div>
        <div className="truncate text-[0.74rem] text-muted-foreground">
          {STATUS_LABEL[status]}{a.patient?.mrn ? ` · ${a.patient.mrn}` : ""}{a.reason ? ` · ${a.reason}` : ""}{a.queue_note ? ` · moved: ${a.queue_note}` : ""}
        </div>
      </div>
      {clinical && (status === "called" || status === "waiting" || status === "in_consultation") && (
        <Button size="sm" variant={status === "waiting" ? "secondary" : "strong"} className="rounded-full" onClick={open}>
          <Stethoscope /> {status === "in_consultation" ? "Continue" : "Open"}
        </Button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button size="icon-sm" variant="ghost" aria-label={`Actions for token ${a.token_no}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          {["waiting", "called", "skipped"].includes(status) && <DropdownMenuItem onSelect={() => act("call")}><BellRing /> {status === "called" ? "Call again" : "Call"}</DropdownMenuItem>}
          {status === "waiting" && waiting.length > 1 && <DropdownMenuItem onSelect={() => setMoving(true)}><ArrowUpToLine /> Move ahead…</DropdownMenuItem>}
          {["waiting", "called"].includes(status) && <DropdownMenuItem onSelect={() => act("skip")}><SkipForward /> Put aside</DropdownMenuItem>}
          {["called", "skipped", "no_show"].includes(status) && <DropdownMenuItem onSelect={() => act("requeue")}><RotateCcw /> Back to the queue</DropdownMenuItem>}
          {["waiting", "called", "skipped"].includes(status) && <DropdownMenuItem onSelect={() => act("no_show")}><UserX /> Not present</DropdownMenuItem>}
          {["called", "in_consultation"].includes(status) && <DropdownMenuItem onSelect={() => act("done")}><Check /> Done</DropdownMenuItem>}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => printTokenSlip(a.id)}><Printer /> Print token slip</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <MoveDialog open={moving} onOpenChange={setMoving} a={a} waiting={waiting.filter((w) => w.id !== a.id)} onMove={(before_id, reason) => act("move", { before_id, reason })} />
    </li>
  );
}

function MoveDialog({ open, onOpenChange, a, waiting, onMove }: { open: boolean; onOpenChange: (o: boolean) => void; a: Appointment; waiting: Appointment[]; onMove: (before: string | null, reason: string) => Promise<boolean> }) {
  const [reason, setReason] = useState("");
  const [before, setBefore] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    if (await onMove(before, reason)) { onOpenChange(false); setReason(""); }
    setBusy(false);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm" icon={<ArrowUpToLine />} title={`Move token ${a.token_no} ahead`} description="Everyone can see why. The change is logged."
        footer={<><Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button><Button disabled={!reason.trim()} loading={busy} onClick={go}>Move</Button></>}>
        <div className="space-y-3">
          <Field label="Place">
            <div className="flex flex-wrap gap-1.5">
              <button type="button" onClick={() => setBefore(null)} className={cn("rounded-full border px-3 py-1 text-sm", before === null && "border-primary/40 bg-primary-soft")}>To the front</button>
              {waiting.slice(0, 8).map((w) => (
                <button key={w.id} type="button" onClick={() => setBefore(w.id)} className={cn("rounded-full border px-3 py-1 text-sm num", before === w.id && "border-primary/40 bg-primary-soft")}>Before #{w.token_no}</button>
              ))}
            </div>
          </Field>
          <Field label="Reason" required><Input autoFocus value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Emergency, elderly, only showing reports" /></Field>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function CallNext({ target, label = "Call next", size = "sm", waiting }: { target: Target; label?: string; size?: "sm" | "xs"; waiting?: number }) {
  const refresh = useRefresh();
  const [busy, setBusy] = useState(false);
  const call = async () => {
    setBusy(true);
    try {
      const a = await api<Appointment>("/api/queue/call-next", { method: "POST", body: { clinician_id: target.clinician_id ?? null, department_id: target.department_id ?? null } });
      toast.success(`Token ${a.token_no} called`, { description: a.patient?.name });
      refresh();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "Could not call the next token");
    } finally {
      setBusy(false);
    }
  };
  // with nobody waiting the button rests, instead of asking the server and failing (Round 1, BUG-011)
  const none = waiting === 0;
  return <Button size={size} variant="strong" className="rounded-full" loading={busy} disabled={none} title={none ? "Nobody is waiting" : undefined} onClick={call}><BellRing /> {label}</Button>;
}

/** A single queue: tokens in order, with call next. */
export function QueueList({ target, clinical, showDone = true }: { target: Target; clinical?: boolean; showDone?: boolean }) {
  const { data, isLoading } = useQueue(target);
  if (isLoading) return <Skeleton className="h-32" />;
  const items = (data?.items ?? []).filter((a) => showDone || !["done", "no_show"].includes(a.queue_status ?? ""));
  const waiting = (data?.items ?? []).filter((a) => a.queue_status === "waiting");
  if (!items.length) return <p className="flex items-center gap-2 px-1 py-3 text-sm text-muted-foreground"><Users className="size-4 shrink-0" /> Nobody in the queue. Patients get a token when the desk marks them as arrived.</p>;
  return <ul className="divide-y divide-border/60">{items.map((a) => <TokenRow key={a.id} a={a} waiting={waiting} clinical={clinical} />)}</ul>;
}

/** The doctor's own queue (M3.3). */
export function MyQueueCard({ className }: { className?: string }) {
  const { data } = useQueue({ mine: true });
  const c = data?.counts;
  return (
    <Card className={className} data-testid="my-queue">
      <CardHeader icon={<Users />} title="My queue"
        description={c ? `${c.waiting} waiting · ${c.called + c.in_consultation} with you · ${c.done} done${data?.queue.room ? ` · Room ${data.queue.room}` : ""}` : undefined}
        actions={<CallNext target={{}} waiting={c?.waiting} />} />
      <div className="card-pad pt-2"><QueueList target={{ mine: true }} clinical showDone={false} /></div>
    </Card>
  );
}

/** Every queue of today, for the desk (M3.1). */
export function QueueBoard({ className }: { className?: string }) {
  const { data, isLoading } = useQuery({ queryKey: ["queue", "summary"], queryFn: () => api<QueueSummary[]>("/api/queue/summary"), refetchInterval: 10_000 });
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Card className={className} data-testid="queue-board">
      <CardHeader icon={<Users />} title="Queues" description="Tokens are given when a patient is marked as arrived." />
      <div className="card-pad pt-2">
        {isLoading ? <Skeleton className="h-24" /> : !data?.length ? <p className="py-3 text-sm text-muted-foreground">No tokens yet today.</p> : (
          <ul className="divide-y divide-border/60">
            {data.map((q) => {
              const target = { clinician_id: q.clinician_id, department_id: q.department_id };
              return (
                <li key={q.key} className="py-2">
                  <div className="flex items-center gap-3">
                    <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left" onClick={() => setOpen(open === q.key ? null : q.key)} aria-expanded={open === q.key}>
                      {open === q.key ? <ChevronDown className="size-4 shrink-0" /> : <ChevronRight className="size-4 shrink-0" />}
                      <span className="min-w-0">
                        <span className="block truncate text-[0.85rem] font-semibold">{q.name}{q.room ? <span className="font-normal text-muted-foreground"> · Room {q.room}</span> : null}</span>
                        <span className="block text-[0.74rem] text-muted-foreground">
                          {q.calling.length ? <>Now: {q.calling.map((t) => <Badge key={t} tone="warning" className="mr-1 num">#{t}</Badge>)}</> : "Nobody called"} · {q.waiting} waiting · {q.done} done
                        </span>
                      </span>
                    </button>
                    {q.waiting > 0 && <CallNext target={target} size="xs" />}
                  </div>
                  {open === q.key && <div className="mt-2 rounded-xl border px-3"><QueueList target={target} /></div>}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Card>
  );
}
