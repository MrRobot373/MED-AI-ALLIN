import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMe } from "@/api/hooks";
import { hasModule } from "@/lib/modules";
import { Activity, Check, FileSearch, FlaskConical, HeartPulse, Plus, Printer, ScanLine, Sparkles, TestTubes, X } from "lucide-react";
import { useState, useRef } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import type { CatalogueItem, CopilotRun, Order, OrderUrgency, ResultReviewOutput } from "@/api/types";
import { Badge, Button, EmptyState, Input, Segmented, Textarea } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { cn, fmtDate } from "@/lib/utils";
import { MODALITY_LABEL, ORDER_STATUS, OPEN_STATUSES, printOrderSlip, URGENCY } from "@/features/worklist/orderMeta";
import { Bullets, MiniHeading, RunError, RunMeta } from "./parts";

export const QUICK_TESTS = ["CBC", "KFT", "LFT", "HbA1c", "Lipid profile", "TSH", "Urine routine", "USG abdomen", "X-ray chest", "ECG"];
const CAT_ICON = { lab: TestTubes, radiology: ScanLine, cardiology: HeartPulse, other: FlaskConical };

/** The hospital's list of tests (M4.2): what doctors pick from when ordering. */
export const useCatalogue = () =>
  useQuery({ queryKey: ["order-catalogue"], queryFn: () => api<{ items: CatalogueItem[]; modalities: string[] }>("/api/order-catalogue"), staleTime: 5 * 60_000 });

const matches = (c: CatalogueItem, q: string) => {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hay = `${c.name} ${c.aliases ?? ""}`.toLowerCase();
  return words.length > 0 && words.every((w) => hay.includes(w));
};

export function OrderForm({ patientId, encounterId, onDone }: { patientId: string; encounterId?: string | null; onDone?: () => void }) {
  const qc = useQueryClient();
  const [test, setTest] = useState("");
  const [picked, setPicked] = useState<CatalogueItem | null>(null);
  const [reason, setReason] = useState("");
  const [urgency, setUrgency] = useState<OrderUrgency>("routine");
  const [busy, setBusy] = useState(false);
  const questionRef = useRef<HTMLTextAreaElement>(null);
  const { data: catalogue } = useCatalogue();
  const items = catalogue?.items ?? [];
  const exact = items.find((c) => c.name.toLowerCase() === test.trim().toLowerCase()) ?? null;
  const chosen = picked && picked.name === test ? picked : exact;
  const suggestions = chosen ? [] : items.filter((c) => matches(c, test)).slice(0, 6);
  const quick = (t: string) => {
    const hit = items.filter((c) => matches(c, t));
    if (hit.length) pick(hit[0]);
    else { setPicked(null); setTest(t); }
    // the test is chosen; what it should answer is the doctor's to write, then Order (Round 1, T-ORD-02)
    requestAnimationFrame(() => questionRef.current?.focus());
  };
  const pick = (c: CatalogueItem) => { setPicked(c); setTest(c.name); };
  const submit = async (name = test) => {
    if (name.trim().length < 2) return;
    setBusy(true);
    try {
      const body = chosen
        ? { catalogue_id: chosen.id, reason: reason || null, urgency, encounter_id: encounterId ?? null }
        : { test_name: name.trim(), reason: reason || null, urgency, encounter_id: encounterId ?? null };
      const o = await api<Order>(`/api/patients/${patientId}/orders`, { method: "POST", body });
      toast.success(`Ordered ${o.test_name}`, {
        description: o.department ? `Sent to ${o.department.name}.` : "When the report is uploaded it is matched to this order automatically.",
        action: { label: "Print slip", onClick: () => printOrderSlip(o.id) },
      });
      setTest("");
      setPicked(null);
      qc.invalidateQueries({ queryKey: ["patient", patientId] });
      qc.invalidateQueries({ queryKey: ["consultation"] });
      onDone?.();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not order");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap gap-1.5">
        {QUICK_TESTS.map((t) => <button key={t} type="button" onClick={() => quick(t)} className={cn("rounded-full border px-2.5 py-1 text-[0.74rem] font-medium transition", test === t || (chosen && matches(chosen, t)) ? "border-strong bg-strong text-strong-foreground" : "text-muted-foreground hover:border-primary/40 hover:text-foreground")}>{t}</button>)}
      </div>
      <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
        <Input value={test} onChange={(e) => setTest(e.target.value)} placeholder={items.length ? "Search the hospital's tests — e.g. x-ray chest, usg abdomen, hba1c" : "Test or scan — e.g. USG abdomen, MRI lumbar spine"}
          onKeyDown={(e) => { if (e.key === "Enter") { if (!chosen && suggestions.length === 1) pick(suggestions[0]); else submit(); } }} data-testid="order-test" />
        <Segmented<OrderUrgency> value={urgency} onChange={setUrgency} options={[{ value: "routine", label: "Routine" }, { value: "urgent", label: "Urgent" }, { value: "stat", label: "STAT" }]} />
      </div>
      {suggestions.length > 0 && (
        <div className="flex flex-wrap gap-1.5" data-testid="order-suggestions">
          {suggestions.map((c) => (
            <button key={c.id} type="button" onClick={() => pick(c)} className="rounded-full border px-2.5 py-1 text-[0.74rem] font-medium text-muted-foreground transition hover:border-primary/40 hover:text-foreground">
              {c.name}{c.department_name ? <span className="opacity-70"> · {c.department_name}</span> : null}
            </button>
          ))}
        </div>
      )}
      {chosen && (
        <p className="text-[0.74rem] text-muted-foreground" data-testid="order-chosen">
          From the hospital's list{chosen.modality ? ` · ${MODALITY_LABEL[chosen.modality] ?? chosen.modality}` : ""}{chosen.department_name ? ` · goes to ${chosen.department_name}` : ""}
          {chosen.preparation ? <><br /><b className="text-foreground">Patient preparation:</b> {chosen.preparation}</> : null}
        </p>
      )}
      <Textarea ref={questionRef} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="What should it answer? e.g. exclude gallstones — the AI reads the report against this" />
      <Button size="sm" variant="strong" className="rounded-full" disabled={test.trim().length < 2} loading={busy} onClick={() => submit()}><Plus /> Order</Button>
    </div>
  );
}

export function OrderRow({ order, canWrite, canAI: canAIProp }: { order: Order; canWrite: boolean; canAI: boolean }) {
  const { data: me } = useMe();
  const canAI = canAIProp && hasModule(me, "ai_consult");
  const qc = useQueryClient();
  const [busy, setBusy] = useState<"ai" | "review" | "cancel" | null>(null);
  const [note, setNote] = useState("");
  const [open, setOpen] = useState(order.status === "verified");
  const Icon = CAT_ICON[order.category] ?? FlaskConical;
  const st = { label: ORDER_STATUS[order.status].doctor, tone: ORDER_STATUS[order.status].tone };
  const ai = order.ai_review;
  const out = ai && (ai.status === "draft" || ai.status === "accepted") ? ai.output : null;
  const refresh = () => { qc.invalidateQueries({ queryKey: ["patient", order.patient_id] }); qc.invalidateQueries({ queryKey: ["consultation"] }); qc.invalidateQueries({ queryKey: ["inbox"] }); };
  const act = async (kind: "ai" | "review" | "cancel") => {
    setBusy(kind);
    try {
      if (kind === "ai") {
        const r = await api<CopilotRun<ResultReviewOutput>>(`/api/orders/${order.id}/ai-review`, { method: "POST" });
        if (r.status === "error") toast.error(r.error ?? "Review failed");
      } else if (kind === "review") {
        await api(`/api/orders/${order.id}/reviewed`, { method: "POST", body: { note: note || null } });
        toast.success("Marked as reviewed");
      } else {
        await api(`/api/orders/${order.id}`, { method: "PATCH", body: { status: "cancelled" } });
      }
      refresh();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Failed");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className={cn("rounded-xl border bg-card/70 p-3", order.status === "verified" ? "border-warning/40" : "border-border/70")}>
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary-soft-foreground"><Icon className="size-4" /></span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[0.88rem] font-semibold">{order.test_name}</span>
            <Badge tone={st.tone}>{st.label}</Badge>
            {order.urgency !== "routine" && <Badge tone="danger">{URGENCY[order.urgency]?.label ?? order.urgency}</Badge>}
          </div>
          <div className="mt-0.5 text-[0.74rem] text-muted-foreground">
            {order.number ? <span className="font-mono">{order.number} · </span> : null}
            Ordered {fmtDate(order.ordered_at)}{order.department ? ` · ${order.department.name}` : ""}{order.scheduled_for && order.status === "scheduled" ? ` · on ${fmtDate(order.scheduled_for, "d MMM, HH:mm")}` : ""}
            {order.result_at ? ` · result ${fmtDate(order.result_at)}` : ""}{order.verified_by ? ` · verified by ${order.verified_by.full_name}` : ""}{order.reason ? ` · ${order.reason}` : ""}
          </div>
          {order.status_note && order.status === "cancelled" && <p className="mt-0.5 text-[0.74rem] text-muted-foreground">Cancelled: {order.status_note}</p>}
          {order.result_document && (
            <Link to={`/patients/${order.patient_id}/documents?doc=${order.result_document.id}`} className="mt-1.5 inline-flex items-center gap-1 text-[0.78rem] font-medium text-primary hover:underline"><FileSearch className="size-3.5" /> {order.result_document.title}</Link>
          )}
          {order.imaging?.study_id && hasModule(me, "imaging") && (
            <Link to={`/imaging/${order.imaging.study_id}`} className="ml-3 mt-1.5 inline-flex items-center gap-1 text-[0.78rem] font-medium text-primary hover:underline" data-testid="order-open-scan">
              <ScanLine className="size-3.5" /> {order.imaging.status === "signed" ? "View the images" : "Images uploaded — report being read"}
              {order.imaging.has_red_flag && <Badge tone="danger" className="ml-1">Urgent</Badge>}
            </Link>
          )}
          {order.ecg?.recording_id && hasModule(me, "ecg") && (
            <Link to={`/ecg/${order.ecg.recording_id}`} className="ml-3 mt-1.5 inline-flex items-center gap-1 text-[0.78rem] font-medium text-primary hover:underline" data-testid="order-open-ecg">
              <Activity className="size-3.5" /> {order.ecg.status === "signed" ? "View the ECG" : "ECG uploaded — being read"}
              {order.ecg.priority === "critical" && order.ecg.status !== "signed" && <Badge tone="danger" className="ml-1">Critical</Badge>}
            </Link>
          )}
          {order.review_note && <p className="mt-1 text-[0.76rem]"><b>Doctor's note:</b> {order.review_note}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {order.result_document && (out || order.status === "verified") && <Button size="xs" variant="ghost" onClick={() => setOpen((o) => !o)}>{open ? "Hide" : "Details"}</Button>}
          {OPEN_STATUSES.includes(order.status) && order.status !== "result_ready" && <Button size="icon-xs" variant="ghost" aria-label="Print order slip" onClick={() => printOrderSlip(order.id)}><Printer /></Button>}
          {canWrite && OPEN_STATUSES.includes(order.status) && order.status !== "result_ready" && <Button size="icon-xs" variant="ghost" aria-label="Cancel order" loading={busy === "cancel"} onClick={() => act("cancel")}><X /></Button>}
        </div>
      </div>
      {open && order.result_document && (
        <div className="mt-3 space-y-3 border-t pt-3">
          <RunError run={ai} />
          {out ? (
            <div className="space-y-2 rounded-xl border border-primary/20 bg-primary-soft/30 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Badge tone={out.urgency === "urgent" ? "danger" : out.urgency === "soon" ? "warning" : "success"} className="capitalize"><Sparkles /> {out.urgency}</Badge>
                <RunMeta run={ai} onRerun={canAI ? () => act("ai") : undefined} busy={busy === "ai"} />
              </div>
              <p className="text-[0.82rem] font-medium">{out.answers_question}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                {!!out.key_findings.length && <div><MiniHeading>Key findings</MiniHeading><Bullets items={out.key_findings} /></div>}
                {!!out.next_steps.length && <div><MiniHeading>Next steps to consider</MiniHeading><Bullets items={out.next_steps} /></div>}
              </div>
              {!!out.abnormal.length && <div><MiniHeading>Abnormal</MiniHeading><Bullets items={out.abnormal.map((a) => `${a.finding} — ${a.significance}`)} /></div>}
              {out.change_from_previous && <p className="text-[0.78rem]"><b>Compared with previous:</b> {out.change_from_previous}</p>}
              {out.patient_explanation && <p className="rounded-lg bg-card/80 px-2.5 py-1.5 text-[0.76rem] text-muted-foreground"><b className="text-foreground">For the patient:</b> {out.patient_explanation}</p>}
            </div>
          ) : canAI && order.result_document.status === "ready" ? (
            <Button size="sm" variant="soft" className="rounded-full" loading={busy === "ai"} onClick={() => act("ai")}><Sparkles /> Read report against the question</Button>
          ) : null}
          {canWrite && order.status === "verified" && (
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Your note — kept with the result for future visits" />
              <Button size="sm" variant="strong" className="shrink-0 rounded-full" loading={busy === "review"} onClick={() => act("review")}><Check /> Mark reviewed</Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function OrderList({ orders, canWrite, canAI, empty }: { orders: Order[]; canWrite: boolean; canAI: boolean; empty?: string }) {
  if (!orders.length) return <EmptyState compact icon={<FlaskConical />} title={empty ?? "No investigations ordered"} />;
  return <div className="space-y-2">{orders.map((o) => <OrderRow key={o.id} order={o} canWrite={canWrite} canAI={canAI} />)}</div>;
}
