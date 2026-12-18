import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BedDouble, Check, EyeOff, HeartPulse, Settings, WifiOff } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { Badge, Button, Card, EmptyState, PageHeader, Skeleton } from "@/components/ui";
import { useMe } from "@/api/hooks";
import { api, ApiError } from "@/lib/api";
import { can } from "@/lib/roles";
import { cn, fmtRelative } from "@/lib/utils";

type Flag = { id: string; kind: string; text: string; silent: boolean; raised_at: string; last_seen_at: string };
type LiveBed = {
  id: string; bed: string; unit: string; label: string; silent: boolean;
  patient: { id: string; name: string; mrn: string } | null;
  status: "waiting" | "starting" | "analysing" | "paused" | "offline";
  offline_for_s: number | null; hr: number | null; rhythm: string | null; quality: string | null; reason: string | null;
  vitals: { spo2?: number; abp_sys?: number; abp_dia?: number; hr_monitor?: number }; flags: Flag[];
};
type Board = { silent_site: boolean; beds: LiveBed[]; can_manage: boolean };

const RHYTHM: Record<string, string> = { N: "Sinus rhythm", A: "Atrial fibrillation", O: "Other rhythm", "~": "Noisy" };
const STATUS: Record<LiveBed["status"], string> = { waiting: "Waiting for the monitor", starting: "Starting (needs 15 s)", analysing: "Analysing", paused: "Paused", offline: "Stream lost" };

function Strip({ bedId, live }: { bedId: string; live: boolean }) {
  const { data } = useQuery({
    queryKey: ["ecg-live-trace", bedId], enabled: live, refetchInterval: 2000,
    queryFn: () => api<{ fs: number; samples: number[] }>(`/api/ecg/live/beds/${bedId}/trace?seconds=8`),
  });
  const xs = data?.samples ?? [];
  if (!live || xs.length < 2) return <div className="h-20 rounded bg-muted/40" />;
  const lo = Math.min(...xs), hi = Math.max(...xs), span = hi - lo || 1;
  const pts = xs.map((v, i) => `${((i / (xs.length - 1)) * 400).toFixed(1)},${(76 - ((v - lo) / span) * 72).toFixed(1)}`).join(" ");
  return (
    <svg viewBox="0 0 400 80" className="h-20 w-full rounded bg-[#fff8f8] dark:bg-slate-900" preserveAspectRatio="none" aria-label="Last 8 seconds of ECG">
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="1.2" className="text-rose-700 dark:text-emerald-400" />
    </svg>
  );
}

function BedCard({ b }: { b: LiveBed }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const ack = async (f: Flag) => {
    setBusy(f.id);
    try { await api(`/api/ecg/live/flags/${f.id}/ack`, { method: "POST" }); qc.invalidateQueries({ queryKey: ["ecg-live-board"] }); }
    catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not save"); }
    finally { setBusy(null); }
  };
  const live = b.status === "analysing" || b.status === "starting" || b.status === "paused";
  return (
    <Card className={cn("space-y-2 p-3", b.flags.some((f) => !f.silent) && "ring-2 ring-amber-400")} data-testid={`live-bed-${b.bed}`}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 font-semibold"><BedDouble className="size-4 text-muted-foreground" />{b.bed} <Badge>{b.unit}</Badge>{b.silent && <Badge tone="neutral"><EyeOff className="size-3" /> Silent</Badge>}</div>
          <div className="truncate text-[0.8rem] text-muted-foreground">
            {b.patient ? <Link className="hover:underline" to={`/patients/${b.patient.id}`}>{b.patient.name} · {b.patient.mrn}</Link> : b.label || "No patient linked"}
          </div>
        </div>
        <div className="text-right">
          <div className="text-[1.6rem] font-semibold tabular-nums leading-none">{b.hr != null ? Math.round(b.hr) : "—"}</div>
          <div className="text-[0.74rem] text-muted-foreground">bpm (ECG)</div>
        </div>
      </div>
      <Strip bedId={b.id} live={live} />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.8rem]">
        <span className={cn("font-medium", b.status === "offline" && "text-danger-foreground")}>
          {b.status === "offline" && <WifiOff className="mr-1 inline size-3.5" />}{STATUS[b.status]}{b.status === "offline" && b.offline_for_s != null ? ` ${b.offline_for_s} s` : ""}
        </span>
        {b.rhythm && <span>{RHYTHM[b.rhythm] ?? b.rhythm}</span>}
        {b.vitals.spo2 != null && <span>SpO₂ {b.vitals.spo2}%</span>}
        {b.vitals.abp_sys != null && <span>BP {b.vitals.abp_sys}/{b.vitals.abp_dia ?? "—"}</span>}
      </div>
      {b.reason && <p className="text-[0.75rem] text-muted-foreground">{b.reason}</p>}
      {b.flags.map((f) => (
        <div key={f.id} className="flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-2 py-1.5 text-[0.8rem] dark:bg-amber-950/30" data-testid="live-flag">
          <div className="min-w-0 flex-1"><span className="font-medium">{f.text}</span>{f.silent && " (silent mode)"}<div className="text-[0.74rem] text-muted-foreground">{fmtRelative(f.raised_at)} · still seen {fmtRelative(f.last_seen_at)}</div></div>
          <Button size="xs" variant="secondary" loading={busy === f.id} onClick={() => ack(f)} data-testid="live-flag-ack"><Check /> Reviewed</Button>
        </div>
      ))}
    </Card>
  );
}

/** Live Assist (M7b): every bed's last minute, analysed every few seconds, with advisory flags to review. */
export default function LiveBoardPage() {
  const { data: me } = useMe();
  const allowed = can(me, "ecg.live.view");
  const { data, isLoading, error } = useQuery({ queryKey: ["ecg-live-board"], queryFn: () => api<Board>("/api/ecg/live/board"), enabled: allowed, refetchInterval: (q) => (q.state.error ? false : 3000), retry: (n, e) => !(e instanceof ApiError && e.status === 403) && n < 2 });
  const units = [...new Set((data?.beds ?? []).map((b) => b.unit))];
  return (
    <div>
      <PageHeader eyebrow="ECG" title="Live Assist"
        description="Advisory flags from bedside ECG streams. They never replace, delay or silence the monitor's alarms: always follow the monitor and the patient."
        actions={data?.can_manage && <Button asChild variant="secondary" size="sm"><Link to="/settings/ecg"><Settings /> Beds and keys</Link></Button>} />
      {data?.silent_site && <p className="mb-4 rounded-md border bg-muted/40 px-3 py-2 text-[0.8rem]"><EyeOff className="mr-1 inline size-3.5" />Silent mode: flags are recorded{data.can_manage ? " and shown to you" : ""} but not shown to clinicians until the hospital's silent-mode study is done.</p>}
      {(me && !allowed) || (error instanceof ApiError && error.status === 403) ? (
        <EmptyState icon={<HeartPulse />} title="Live Assist is not part of your role" description="Ask your administrator if you need to watch bedside ECGs." />
      ) : isLoading ? <Skeleton className="h-48" /> : !data?.beds.length ? (
        <EmptyState icon={<HeartPulse />} title="No beds yet" description={data?.can_manage ? "Add beds and give each monitor gateway its device key in Settings → ECG." : "Ask your administrator to set up the beds."} />
      ) : units.map((u) => (
        <section key={u} className="mb-6">
          <h2 className="text-label mb-2">{u}</h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{data.beds.filter((b) => b.unit === u).map((b) => <BedCard key={b.id} b={b} />)}</div>
        </section>
      ))}
    </div>
  );
}
