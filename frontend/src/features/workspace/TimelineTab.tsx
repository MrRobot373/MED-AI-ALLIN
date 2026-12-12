import { Activity, ClipboardList, FileSignature, FileText, FlaskConical, HeartPulse, Mail, Pill, ScanLine, Search, Sparkles, Stethoscope, Waves, X } from "lucide-react";
import { useDeferredValue, useMemo, useState } from "react";
import { Link } from "react-router";
import { useTimeline, useTimelineKinds } from "@/api/hooks";
import { Button, Card, EmptyState, Input, Skeleton } from "@/components/ui";
import { cn, fmtDate } from "@/lib/utils";
import { useWorkspace } from "./context";

const KIND: Record<string, { icon: typeof Activity; label: string }> = {
  encounter: { icon: Stethoscope, label: "Visits" },
  prescription: { icon: FileSignature, label: "Prescriptions" },
  order: { icon: ClipboardList, label: "Orders" },
  labs: { icon: FlaskConical, label: "Lab results" },
  document: { icon: FileText, label: "Documents" },
  imaging: { icon: ScanLine, label: "Scans" },
  ecg: { icon: Waves, label: "ECGs" },
  letter: { icon: Mail, label: "Letters" },
  condition: { icon: HeartPulse, label: "Diagnoses" },
  medication: { icon: Pill, label: "Medicines" },
  ai: { icon: Sparkles, label: "AI" },
};
const TONE: Record<string, string> = {
  primary: "bg-primary-soft text-primary-soft-foreground", info: "bg-info-soft text-info-foreground", warning: "bg-warning-soft text-warning-foreground",
  success: "bg-success-soft text-success-foreground", danger: "bg-danger-soft text-danger-foreground", neutral: "bg-muted text-muted-foreground",
};

function linkFor(ref: Record<string, string> | null): { to: string; relative: boolean } | null {
  if (!ref) return null;
  if (ref.study_id) return { to: `/imaging/${ref.study_id}`, relative: false };
  if (ref.recording_id) return { to: `/ecg/${ref.recording_id}`, relative: false };
  if (ref.order_id) return { to: "../orders", relative: true };
  if (ref.prescription_id) return { to: "../prescriptions", relative: true };
  if (ref.letter_id) return { to: "../letters", relative: true };
  if (ref.document_id) return { to: `../documents?doc=${ref.document_id}`, relative: true };
  if (ref.encounter_id) return { to: "../encounters", relative: true };
  if (ref.medication_id) return { to: "../medications", relative: true };
  if (ref.condition_id) return { to: "../problems", relative: true };
  if (ref.run_id) return { to: `../tools?run=${ref.run_id}`, relative: true };
  return null;
}

export default function TimelineTab() {
  const { patient } = useWorkspace();
  const [picked, setPicked] = useState<string[]>([]);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [q, setQ] = useState("");
  const query = useDeferredValue(q.trim());
  const { data: meta } = useTimelineKinds(patient.id);
  const { data, isLoading, isFetching } = useTimeline(patient.id, { kinds: picked.join(",") || undefined, from: from || undefined, to: to || undefined, q: query || undefined });
  const filtered = picked.length > 0 || !!from || !!to || !!query;

  const groups = useMemo(() => {
    const out: { month: string; items: NonNullable<typeof data> }[] = [];
    for (const e of data ?? []) {
      const m = fmtDate(e.at, "MMMM yyyy");
      if (!out.length || out[out.length - 1].month !== m) out.push({ month: m, items: [] });
      out[out.length - 1].items.push(e);
    }
    return out;
  }, [data]);

  const toggle = (k: string) => setPicked((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]));
  const kinds = (meta?.kinds ?? Object.keys(KIND)).filter((k) => KIND[k]);

  return (
    <div className="space-y-4">
      <Card className="card-pad space-y-3">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Show on the timeline">
          {kinds.map((k) => {
            const on = picked.includes(k);
            const Icon = KIND[k].icon;
            const n = meta?.counts[k] ?? 0;
            return (
              <button
                key={k} type="button" onClick={() => toggle(k)} aria-pressed={on}
                className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                  on ? "border-primary bg-primary-soft text-primary-soft-foreground" : "bg-card text-muted-foreground hover:bg-muted hover:text-foreground",
                  n === 0 && !on && "opacity-60")}
              >
                <Icon className="size-3.5" />{KIND[k].label}<span className="num opacity-70">{n}</span>
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-56 flex-1"><Input icon={<Search />} placeholder="Search titles and details" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search the timeline" /></div>
          <label className="text-xs text-muted-foreground">From<Input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className="mt-1 w-40" /></label>
          <label className="text-xs text-muted-foreground">To<Input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className="mt-1 w-40" /></label>
          {filtered && <Button variant="ghost" size="sm" onClick={() => { setPicked([]); setFrom(""); setTo(""); setQ(""); }}><X /> Clear</Button>}
        </div>
      </Card>
      <Card className={cn("card-pad transition-opacity", isFetching && !isLoading && "opacity-70")}>
        {isLoading ? <Skeleton className="h-96" /> : groups.length === 0 ? (
          <EmptyState icon={<Activity />} title={filtered ? "Nothing matches these filters" : "Nothing on the timeline yet"} />
        ) : (
          <div className="space-y-8">
            {groups.map((g) => (
              <div key={g.month}>
                <div className="text-label mb-3">{g.month}</div>
                <ol className="relative space-y-4 border-l pl-6">
                  {g.items.map((e) => {
                    const m = KIND[e.kind] ?? KIND.encounter;
                    const link = linkFor(e.ref);
                    const body = (
                      <div className="-mx-2 rounded-lg px-2 py-1 transition-colors hover:bg-muted/60">
                        <div className="flex flex-wrap items-baseline gap-x-2">
                          <span className="text-sm font-medium">{e.title}</span>
                          <span className="text-xs text-muted-foreground">{fmtDate(e.at, "EEE d MMM")} · {m.label}</span>
                        </div>
                        {e.detail && <p className="mt-0.5 text-[0.8rem] text-muted-foreground">{e.detail}</p>}
                      </div>
                    );
                    return (
                      <li key={e.id} className="relative">
                        <span className={cn("absolute -left-[37px] top-0.5 flex size-6 items-center justify-center rounded-full ring-4 ring-card", TONE[e.tone] ?? TONE.neutral)}><m.icon className="size-3.5" /></span>
                        {link ? <Link to={link.to} relative={link.relative ? "path" : undefined}>{body}</Link> : body}
                      </li>
                    );
                  })}
                </ol>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
