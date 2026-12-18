import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Building2, Plus } from "lucide-react";
import { Link, useNavigate } from "react-router";
import { Badge, Button, Card, CardHeader, EmptyState, PageHeader, Skeleton, Table, TBody, TD, TH, THead, TR } from "@/components/ui";
import { api } from "@/lib/api";
import { fmtDateTime, fmtNum, fmtRelative } from "@/lib/utils";
import { KIND_LABEL, pk, type Dashboard } from "./api";
import { LimitMeter, StatTile, StatusBadge } from "./parts";

export default function PlatformDashboard() {
  const { data, isLoading } = useQuery({ queryKey: pk.dashboard, queryFn: () => api<Dashboard>("/api/platform/dashboard") });
  const navigate = useNavigate();
  if (isLoading || !data) return <div className="space-y-3">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-24" />)}</div>;
  const t = data.totals;
  return (
    <div>
      <PageHeader eyebrow="MED-AI console" title="Overview" description="Every hospital on this installation, what it uses and what needs attention."
        actions={<Button variant="strong" onClick={() => navigate("/platform/hospitals?new=1")}><Plus /> New hospital</Button>} />
      <div className="grid gap-[var(--gap)] sm:grid-cols-2 lg:grid-cols-5">
        <StatTile label="Hospitals" value={t.hospitals} hint={`${t.active} active`} />
        <StatTile label="Doctors" value={fmtNum(t.clinicians)} />
        <StatTile label="Other staff" value={fmtNum(t.staff)} />
        <StatTile label="Patients" value={fmtNum(t.patients)} />
        <StatTile label="AI uses this month" value={fmtNum(t.ai_runs_month)} />
      </div>

      {data.attention.length > 0 && (
        <Card className="mt-[var(--gap)]">
          <CardHeader title={<span className="flex items-center gap-2"><AlertTriangle className="size-4 text-warning" /> Near or over their package limits</span>} />
          <div className="divide-y">
            {data.attention.map((a) => (
              <Link key={a.id} to={`/platform/hospitals/${a.id}`} className="grid gap-3 px-5 py-3 hover:bg-muted/40 sm:grid-cols-[220px_1fr]">
                <div className="min-w-0"><div className="truncate font-medium">{a.name}</div><div className="font-mono text-xs text-muted-foreground">{a.code}</div></div>
                <div className="grid gap-3 sm:grid-cols-3">{a.limits.map((l) => <LimitMeter key={l.key} l={l} compact />)}</div>
              </Link>
            ))}
          </div>
        </Card>
      )}

      <div className="mt-[var(--gap)] grid gap-[var(--gap)] xl:grid-cols-[1fr_380px]">
        <Card className="overflow-hidden">
          <CardHeader title="Hospitals" actions={<Button size="sm" variant="secondary" asChild><Link to="/platform/hospitals">All hospitals</Link></Button>} />
          {!data.hospitals.length ? <EmptyState icon={<Building2 />} title="No hospitals yet" /> : (
            <Table>
              <THead><TR><TH>Hospital</TH><TH>Package</TH><TH className="text-right">Doctors</TH><TH className="text-right">Patients</TH><TH className="text-right">AI / month</TH><TH>Status</TH></TR></THead>
              <TBody>
                {data.hospitals.map((h) => (
                  <TR key={h.id} data-clickable="true" onClick={() => navigate(`/platform/hospitals/${h.id}`)}>
                    <TD><div className="font-medium">{h.name}</div><div className="text-xs text-muted-foreground"><span className="font-mono">{h.code}</span> · {KIND_LABEL[h.kind] ?? h.kind}</div></TD>
                    <TD>{h.package ? <Badge tone="primary">{h.package.name}</Badge> : <Badge tone="outline">Licence</Badge>}</TD>
                    <TD className="text-right num">{h.usage.clinicians}</TD>
                    <TD className="text-right num">{fmtNum(h.usage.patients)}</TD>
                    <TD className="text-right num">{fmtNum(h.usage.ai_runs_month)}</TD>
                    <TD><StatusBadge status={h.status} /></TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </Card>
        <Card>
          <CardHeader title="Recent console activity" actions={<Button size="sm" variant="ghost" asChild><Link to="/platform/audit">All</Link></Button>} />
          <div className="divide-y">
            {data.recent.length === 0 && <EmptyState compact title="Nothing yet" />}
            {data.recent.map((r) => (
              <div key={r.id} className="px-5 py-2.5">
                <div className="text-[0.82rem]">{r.summary}</div>
                <div className="mt-0.5 text-[0.74rem] text-muted-foreground" title={fmtDateTime(r.at)}>{r.user_email ?? "system"} · {fmtRelative(r.at)}</div>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
