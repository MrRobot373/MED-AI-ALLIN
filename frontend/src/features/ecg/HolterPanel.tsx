import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, SkipBack, SkipForward } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import type { EcgBeat, EcgRecording, EcgSignalWindow } from "@/api/types";
import { Badge, Button, Segmented, Skeleton } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import { BEAT, decodeUv, fmtClock, useEcgRefresh } from "./ecgMeta";
import { HolterStrip } from "./EcgTrace";

const WINDOW = 10;

/** Holter (M8.3): page through the recording ten seconds at a time, jump to each abnormal beat, relabel beats. */
export function HolterPanel({ rec, editable }: { rec: EcgRecording; editable: boolean }) {
  const total = rec.duration_s ?? 0;
  const [start, setStart] = useState(0);
  const [focus, setFocus] = useState<number | null>(null);
  const [only, setOnly] = useState<"V" | "S" | "all">("all");
  const qc = useQueryClient();
  const refresh = useEcgRefresh();
  const win = useQuery({
    queryKey: ["ecg-signal", rec.id, start],
    queryFn: () => api<EcgSignalWindow>(`/api/ecg/recordings/${rec.id}/signal`, { query: { start, seconds: WINDOW } }),
    placeholderData: (prev) => prev,
  });
  const events = useQuery({
    queryKey: ["ecg-events", rec.id],
    queryFn: () => api<{ events: EcgBeat[]; total: number }>(`/api/ecg/recordings/${rec.id}/events`),
  });
  const signal = useMemo(() => (win.data ? decodeUv(win.data.signal) : null), [win.data]);
  const list = (events.data?.events ?? []).filter((e) => e.label !== "N" && (only === "all" || e.label === only));
  const go = (t: number) => setStart(Math.max(0, Math.min(Math.max(0, total - WINDOW), Math.round(t * 10) / 10)));
  const jump = (t: number) => { setFocus(t); go(t - WINDOW / 2); };
  const next = (dir: 1 | -1) => {
    const mid = start + WINDOW / 2;
    const e = dir > 0 ? list.find((x) => x.time_s > mid + 0.5) : [...list].reverse().find((x) => x.time_s < mid - 0.5);
    if (e) jump(e.time_s);
  };
  const relabel = async (b: EcgBeat, label: string) => {
    try {
      await api(`/api/ecg/recordings/${rec.id}/beats`, { method: "POST", body: { time_s: b.time_s, label: label === b.class ? null : label } });
      await Promise.all([qc.invalidateQueries({ queryKey: ["ecg-signal", rec.id] }), qc.invalidateQueries({ queryKey: ["ecg-events", rec.id] })]);
      refresh();
      qc.invalidateQueries({ queryKey: ["ecg", rec.id] });
      toast.success(`Beat at ${fmtClock(b.time_s)} is now ${BEAT[label].label.toLowerCase()}`);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not relabel the beat");
    }
  };

  return (
    <div className="space-y-3" data-testid="holter-panel">
      <div className="flex flex-wrap items-center gap-2">
        <div className="text-[0.82rem] tabular-nums"><b>{fmtClock(start)}</b> – {fmtClock(Math.min(total, start + WINDOW))} <span className="text-muted-foreground">of {fmtClock(total)} · lead {win.data?.lead ?? rec.summary.lead ?? "—"}</span></div>
        <div className="ml-auto flex items-center gap-1">
          <Button size="icon-sm" variant="ghost" aria-label="Previous abnormal beat" onClick={() => next(-1)} disabled={!list.length}><SkipBack /></Button>
          <Button size="icon-sm" variant="ghost" aria-label="Back ten seconds" onClick={() => go(start - WINDOW)} disabled={start <= 0}><ChevronLeft /></Button>
          <Button size="icon-sm" variant="ghost" aria-label="Forward ten seconds" onClick={() => go(start + WINDOW)} disabled={start + WINDOW >= total}><ChevronRight /></Button>
          <Button size="icon-sm" variant="ghost" aria-label="Next abnormal beat" onClick={() => next(1)} disabled={!list.length} data-testid="holter-next"><SkipForward /></Button>
        </div>
      </div>
      <input type="range" min={0} max={Math.max(0, total - WINDOW)} step={1} value={start} onChange={(e) => go(Number(e.target.value))} className="w-full accent-[var(--color-primary)]" aria-label="Position in the recording" />
      {signal && win.data ? (
        <div className={cn("transition-opacity", win.isFetching && "opacity-70")}>
          <HolterStrip signal={signal} fs={win.data.fs} start={win.data.start} beats={win.data.beats} focus={focus} onRelabel={editable ? relabel : undefined} />
        </div>
      ) : <Skeleton className="h-40" />}
      <p className="text-[0.75rem] text-muted-foreground">
        {editable ? "Click a beat's letter to change its label. " : ""}Changed labels are outlined; the counts and the report use them.
      </p>
      <div>
        <div className="mb-1.5 flex items-center gap-2">
          <div className="text-label">Abnormal beats</div>
          <Segmented size="sm" value={only} onChange={setOnly} options={[{ value: "all", label: "All" }, { value: "V", label: "Ventricular" }, { value: "S", label: "Supraventricular" }]} />
          <span className="ml-auto text-[0.75rem] text-muted-foreground">{list.length} shown</span>
        </div>
        {!list.length ? <p className="text-[0.8rem] text-muted-foreground">None.</p> : (
          <div className="flex max-h-36 flex-wrap gap-1 overflow-y-auto" data-testid="holter-events">
            {list.slice(0, 400).map((e) => (
              <button key={e.time_s} type="button" onClick={() => jump(e.time_s)}
                className={cn("rounded-md border px-1.5 py-0.5 text-[0.72rem] tabular-nums transition hover:border-primary/50", focus === e.time_s && "border-primary bg-primary/10")}>
                <b style={{ color: BEAT[e.label]?.color }}>{e.label}</b> {fmtClock(e.time_s)}
              </button>
            ))}
            {list.length > 400 && <Badge tone="neutral">+{list.length - 400} more</Badge>}
          </div>
        )}
      </div>
    </div>
  );
}
