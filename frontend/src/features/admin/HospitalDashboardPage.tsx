import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { isAdmin } from "@/lib/roles";
import { Activity, Clock, ScanLine, Sparkles, Ticket, Users, Waves, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { Navigate } from "react-router";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip as ChartTooltip, XAxis, YAxis } from "recharts";
import { useMe } from "@/api/hooks";
import { Card, CardHeader, PageHeader, Segmented, Select, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import { fmtDate, fmtRelative } from "@/lib/utils";

interface Spread { n: number; median_min: number | null; p90_min: number | null }
interface DayCount { day: string; count: number }
interface Dashboard {
  period_days: number; from: string; to: string; generated_at: string; branch_id: string | null;
  branches: { id: string; name: string }[]; modules: string[];
  patients: { seen_today: number; seen_period: number; registered_today: number; registered_period: number; seen_by_day: DayCount[]; registered_by_day: DayCount[] };
  tokens: { issued_today: number; waiting: number; with_doctor: number; done: number; longest_wait_min: number | null; wait_to_call: Spread } | null;
  departments: { id: string | null; name: string; kind: string | null; waiting: number; in_progress: number; to_verify: number; urgent_open: number; order_to_result: Spread; result_to_verified: Spread }[];
  reading: { imaging?: { received: number; signed: number; awaiting: number; upload_to_signed: Spread }; ecg?: { received: number; signed: number; awaiting: number; upload_to_signed: Spread; critical_to_signed: Spread } };
  ai: { total: number; by_day: DayCount[]; by_tool: { tool: string; count: number }[]; accepted: number; drafts_open: number; errors: number; ecg_pre_reads: number };
}

const TOOL_LABEL: Record<string, string> = {
  assistant: "Assistant answers", summary: "Patient summaries", soap: "Visit notes", differential: "Differentials", previsit_brief: "Pre-visit briefs",
  comparison: "Report comparisons", med_reconciliation: "Medicine reconciliation", imaging_read: "Scan readings",
};
const toolLabel = (t: string) => TOOL_LABEL[t] ?? t.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

/** Minutes as "38 min", "4.2 h" or "2.1 d". */
export function fmtDuration(min: number | null | undefined) {
  if (min == null) return "—";
  if (min < 90) return `${Math.round(min)} min`;
  if (min < 60 * 36) return `${(min / 60).toFixed(1)} h`;
  return `${(min / 1440).toFixed(1)} d`;
}

function Stat({ icon: Icon, label, value, note }: { icon: LucideIcon; label: string; value: string | number; note?: string }) {
  return (
    <Card className="card-pad">
      <div className="flex items-center gap-2 text-[0.78rem] text-muted-foreground"><Icon className="size-4 text-primary" /> {label}</div>
      <div className="mt-1.5 text-2xl font-semibold tracking-tight num">{value}</div>
      {note && <div className="mt-0.5 text-xs text-muted-foreground">{note}</div>}
    </Card>
  );
}

function DayColumns({ data, name }: { data: DayCount[]; name: string }) {
  const dense = data.length > 31;
  if (data.every((x) => x.count === 0)) return <div className="flex h-52 items-center justify-center px-5 text-sm text-muted-foreground">Nothing in this period.</div>;
  return (
    <div className="h-52 px-2 pb-3 pt-4">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ left: -18, right: 8 }} barCategoryGap={dense ? 1 : 2}>
          <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
          <XAxis dataKey="day" tickFormatter={(d) => fmtDate(d, "d MMM")} minTickGap={24} tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} />
          <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} />
          <ChartTooltip cursor={{ fill: "hsl(var(--muted))" }} contentStyle={{ background: "hsl(var(--popover))", border: "1px solid hsl(var(--border))", borderRadius: 12, fontSize: 12, color: "hsl(var(--popover-foreground))" }} labelFormatter={(d) => fmtDate(String(d), "EEE d MMM")} />
          <Bar dataKey="count" name={name} fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} maxBarSize={28} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function SpreadCell({ s }: { s: Spread }) {
  if (!s.n) return <span className="text-muted-foreground">—</span>;
  return <span className="num" title={`${s.n} case${s.n === 1 ? "" : "s"}; 9 in 10 within ${fmtDuration(s.p90_min)}`}>{fmtDuration(s.median_min)}<span className="ml-1 text-xs text-muted-foreground">({s.n})</span></span>;
}

/** The hospital dashboard (M9.4): how the day and the period are going across departments. */
export default function HospitalDashboardPage() {
  const { data: me } = useMe();
  const [days, setDays] = useState<"7" | "30" | "90">("7");
  const [branch, setBranch] = useState("all");
  const { data: d, isLoading } = useQuery({
    queryKey: ["hospital-dashboard", days, branch], enabled: isAdmin(me), placeholderData: keepPreviousData, refetchInterval: 60_000,
    queryFn: () => api<Dashboard>("/api/admin/dashboard", { query: { days, branch_id: branch === "all" ? undefined : branch } }),
  });
  if (me && !isAdmin(me)) return <Navigate to="/" state={{ denied: "the hospital dashboard" }} replace />;
  if (isLoading || !d) return <Skeleton className="h-96" />;
  const t = d.tokens;
  const maxTool = Math.max(1, ...d.ai.by_tool.map((x) => x.count));

  return (
    <div className="space-y-[var(--gap)]">
      <PageHeader title="Hospital dashboard" description={`${fmtDate(d.from)} – ${fmtDate(d.to)} · updated ${fmtRelative(d.generated_at)}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {d.branches.length > 1 && (
              <div className="w-44"><Select value={branch} onValueChange={setBranch} ariaLabel="Branch" options={[{ value: "all", label: "All branches" }, ...d.branches.map((b) => ({ value: b.id, label: b.name }))]} /></div>
            )}
            <Segmented value={days} onChange={setDays} options={[{ value: "7", label: "7 days" }, { value: "30", label: "30 days" }, { value: "90", label: "90 days" }]} />
          </div>
        } />

      <div className="grid gap-[var(--gap)] sm:grid-cols-2 xl:grid-cols-4">
        <Stat icon={Users} label="Patients seen today" value={d.patients.seen_today} note={`${d.patients.seen_period} in the period · ${d.patients.registered_today} registered today`} />
        {t ? <Stat icon={Ticket} label="Tokens waiting" value={t.waiting} note={`${t.with_doctor} with a doctor · ${t.done} done of ${t.issued_today} today`} />
          : <Stat icon={Users} label="New registrations" value={d.patients.registered_period} note="In the period" />}
        {t ? <Stat icon={Clock} label="Longest wait now" value={fmtDuration(t.longest_wait_min)} note={t.wait_to_call.n ? `Usually called in ${fmtDuration(t.wait_to_call.median_min)}` : "No calls yet in the period"} />
          : <Stat icon={Clock} label="Open department work" value={d.departments.reduce((a, x) => a + x.waiting + x.in_progress + x.to_verify, 0)} />}
        <Stat icon={Sparkles} label="AI uses" value={d.ai.total} note={`${d.ai.accepted} accepted · ${d.ai.drafts_open} drafts open${d.ai.errors ? ` · ${d.ai.errors} failed` : ""}`} />
      </div>

      <div className="grid gap-[var(--gap)] xl:grid-cols-2">
        <Card>
          <CardHeader title="Patients seen" description="Different patients with a visit each day" icon={<Users />} />
          <DayColumns data={d.patients.seen_by_day} name="Patients seen" />
        </Card>
        <Card>
          <CardHeader title="AI use" description="AI tool runs and assistant answers each day" icon={<Sparkles />} />
          <DayColumns data={d.ai.by_day} name="AI uses" />
        </Card>
      </div>

      {d.departments.length > 0 && (
        <Card>
          <CardHeader title="Departments" description="Open work now, and the usual (median) time over the period. Hover a time for how many cases and the slowest tenth." icon={<Activity />} />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-y bg-subtle text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-5 py-2 font-medium">Department</th>
                  <th className="px-3 py-2 text-right font-medium">Waiting</th>
                  <th className="px-3 py-2 text-right font-medium">In progress</th>
                  <th className="px-3 py-2 text-right font-medium">To verify</th>
                  <th className="px-3 py-2 text-right font-medium">Urgent open</th>
                  <th className="px-3 py-2 text-right font-medium">Order → result</th>
                  <th className="px-5 py-2 text-right font-medium">Result → verified</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {d.departments.map((x) => (
                  <tr key={x.id ?? "none"}>
                    <td className="px-5 py-2.5 font-medium">{x.name}</td>
                    <td className="px-3 py-2.5 text-right num">{x.waiting}</td>
                    <td className="px-3 py-2.5 text-right num">{x.in_progress}</td>
                    <td className="px-3 py-2.5 text-right num">{x.to_verify}</td>
                    <td className="px-3 py-2.5 text-right num">{x.urgent_open ? <span className="font-semibold text-danger-foreground">{x.urgent_open}</span> : 0}</td>
                    <td className="px-3 py-2.5 text-right"><SpreadCell s={x.order_to_result} /></td>
                    <td className="px-5 py-2.5 text-right"><SpreadCell s={x.result_to_verified} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <div className="grid gap-[var(--gap)] xl:grid-cols-2">
        {(d.reading.imaging || d.reading.ecg) && (
          <Card>
            <CardHeader title="Reading turnaround" description="From upload to the signed report, over the period" icon={<ScanLine />} />
            <div className="card-pad grid gap-3 pt-2 sm:grid-cols-2">
              {d.reading.imaging && (
                <div className="rounded-xl border p-3">
                  <div className="flex items-center gap-2 text-sm font-medium"><ScanLine className="size-4 text-primary" /> Scans</div>
                  <div className="mt-2 text-2xl font-semibold num">{fmtDuration(d.reading.imaging.upload_to_signed.median_min)}</div>
                  <div className="text-xs text-muted-foreground">usual time · {d.reading.imaging.signed} of {d.reading.imaging.received} signed · {d.reading.imaging.awaiting} waiting now</div>
                </div>
              )}
              {d.reading.ecg && (
                <div className="rounded-xl border p-3">
                  <div className="flex items-center gap-2 text-sm font-medium"><Waves className="size-4 text-primary" /> ECGs</div>
                  <div className="mt-2 text-2xl font-semibold num">{fmtDuration(d.reading.ecg.upload_to_signed.median_min)}</div>
                  <div className="text-xs text-muted-foreground">
                    usual time · {d.reading.ecg.signed} of {d.reading.ecg.received} signed · {d.reading.ecg.awaiting} waiting now
                    {d.reading.ecg.critical_to_signed.n > 0 && <> · critical: {fmtDuration(d.reading.ecg.critical_to_signed.median_min)}</>}
                  </div>
                </div>
              )}
            </div>
          </Card>
        )}
        <Card>
          <CardHeader title="AI by tool" description={d.ai.ecg_pre_reads ? `Plus ${d.ai.ecg_pre_reads} ECG pre-reads by the on-site engine` : "Over the period"} icon={<Sparkles />} />
          <div className="card-pad pt-2">
            {d.ai.by_tool.length === 0 ? <p className="text-sm text-muted-foreground">No AI use in this period.</p> : (
              <ul className="space-y-2">
                {d.ai.by_tool.slice(0, 8).map((x) => (
                  <li key={x.tool} className="grid grid-cols-[10rem_1fr_3rem] items-center gap-3 text-sm">
                    <span className="truncate">{toolLabel(x.tool)}</span>
                    <span className="h-2 rounded-full bg-muted"><span className="block h-2 rounded-full bg-primary" style={{ width: `${(x.count / maxTool) * 100}%` }} /></span>
                    <span className="text-right num">{x.count}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
