import { useQuery } from "@tanstack/react-query";
import { isAdmin } from "@/lib/roles";
import { AlertTriangle, BarChart3, Blocks, Building2, CheckCircle2, Circle, GitBranch, ScrollText, ShieldCheck, Sparkles, Users, Workflow, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { Link, Navigate } from "react-router";
import { useMe } from "@/api/hooks";
import { Badge, Button, Card, CardHeader, PageHeader, Skeleton } from "@/components/ui";
import { LimitMeter } from "@/features/platform/parts";
import type { LimitStatus } from "@/features/platform/api";
import { api } from "@/lib/api";
import { fmtDate, fmtRelative } from "@/lib/utils";
import { OnboardingWizard, type SetupState } from "./OnboardingWizard";

interface Overview {
  hospital: { name: string; code: string; since: string } | null;
  plan: { package: string | null; subscription: { start: string | null; end: string | null } | null; limits: LimitStatus[] };
  users: { active: number; inactive: number; by_role: { role: string; count: number }[]; first_sign_in_pending: number; locked: number; no_two_step: number; assigned: number };
  roles: { custom: number }; departments: { active: number }; branches: { active: number };
  modules: { on: string[]; off: string[] };
  alerts: { kind: string; severity: string; title: string; last_at: string }[]; alert_count: number;
  recent: { at: string; user_email: string | null; action: string; summary: string }[];
  setup: SetupState;
}

function Tile({ icon: Icon, label, value, note, to }: { icon: LucideIcon; label: string; value: string | number; note?: string; to: string }) {
  return (
    <Link to={to} className="group">
      <Card className="card-pad h-full transition-colors group-hover:border-primary/40">
        <div className="flex items-center gap-2 text-[0.78rem] text-muted-foreground"><Icon className="size-4 text-primary" /> {label}</div>
        <div className="mt-1.5 text-2xl font-semibold tracking-tight num">{value}</div>
        {note && <div className="mt-0.5 text-xs text-muted-foreground">{note}</div>}
      </Card>
    </Link>
  );
}

/** Everything a hospital administrator looks after, on one screen (M2.7). A doctor who is also the administrator of
 * a small clinic uses the same page. */
export default function AdminHomePage() {
  const { data: me } = useMe();
  const { data: o, isLoading } = useQuery({ queryKey: ["admin-overview"], queryFn: () => api<Overview>("/api/admin/overview"), enabled: isAdmin(me) });
  const [wizard, setWizard] = useState(false);
  if (me && !isAdmin(me)) return <Navigate to="/" state={{ denied: "Administration" }} replace />;
  if (isLoading || !o) return <Skeleton className="h-96" />;
  const u = o.users;
  const attention = [
    u.first_sign_in_pending && `${u.first_sign_in_pending} ${u.first_sign_in_pending === 1 ? "person has" : "people have"} not signed in yet`,
    u.locked && `${u.locked} locked account${u.locked === 1 ? "" : "s"}`,
    u.no_two_step && `${u.no_two_step} without the required two-step sign-in`,
  ].filter(Boolean) as string[];
  const todo = o.setup.steps.filter((s) => !s.done);

  return (
    <div className="space-y-[var(--gap)]">
      <PageHeader title="Administration" description={o.hospital ? `${o.hospital.name} · ${o.hospital.code} · on MED-AI since ${fmtDate(o.hospital.since)}` : undefined}
        actions={<div className="flex gap-2"><Button variant="secondary" asChild><Link to="/admin/dashboard"><BarChart3 /> Hospital dashboard</Link></Button><Button variant="secondary" onClick={() => setWizard(true)}><Sparkles /> Setup guide</Button></div>} />

      {!o.setup.finished && todo.length > 0 && (
        <Card className="card-pad flex flex-wrap items-center gap-3 border-primary/30 bg-primary-soft/40">
          <Sparkles className="size-5 text-primary" />
          <div className="min-w-0 flex-1"><div className="font-medium">Finish setting up {o.hospital?.name}</div><div className="text-xs text-muted-foreground">{todo.map((s) => s.label).join(" · ")}</div></div>
          <Button onClick={() => setWizard(true)}>Continue setup</Button>
        </Card>
      )}

      <div className="grid gap-[var(--gap)] sm:grid-cols-2 xl:grid-cols-5">
        <Tile icon={Users} label="People" value={u.active} note={u.inactive ? `${u.inactive} deactivated` : `${u.assigned} limited to their doctors or departments`} to="/settings/users" />
        <Tile icon={ShieldCheck} label="Roles" value={o.users.by_role.length} note={`${o.roles.custom} of your own`} to="/settings/roles" />
        <Tile icon={Workflow} label="Departments" value={o.departments.active} to="/settings/departments" />
        <Tile icon={GitBranch} label="Branches" value={o.branches.active} to="/settings/branches" />
        <Tile icon={Blocks} label="Modules on" value={o.modules.on.length} note={o.modules.off.length ? `${o.modules.off.length} switched off` : "All of your plan"} to="/settings/plan" />
      </div>

      <div className="grid gap-[var(--gap)] xl:grid-cols-[1.4fr_1fr]">
        <div className="min-w-0 space-y-[var(--gap)]">
          <Card>
            <CardHeader icon={<AlertTriangle />} title="Needs attention" description="From the audit log and your people" />
            <div className="card-pad pt-2">
              {!attention.length && !o.alerts.length ? <p className="text-sm text-muted-foreground">Nothing right now.</p> : (
                <ul className="divide-y text-sm">
                  {attention.map((a) => <li key={a} className="flex items-center gap-2 py-2"><Circle className="size-2 fill-warning text-warning" />{a}<Link to="/settings/users" className="ml-auto text-xs text-primary hover:underline">Users</Link></li>)}
                  {o.alerts.map((a, i) => <li key={i} className="flex items-center gap-2 py-2"><Badge tone={a.severity === "high" ? "danger" : "warning"}>{a.severity === "high" ? "High" : "Check"}</Badge><span className="min-w-0 flex-1 truncate">{a.title}</span><span className="text-xs text-muted-foreground">{fmtRelative(a.last_at)}</span></li>)}
                  {o.alert_count > o.alerts.length && <li className="py-2 text-xs"><Link to="/audit" className="text-primary hover:underline">{o.alert_count - o.alerts.length} more in the audit log</Link></li>}
                </ul>
              )}
            </div>
          </Card>
          <Card>
            <CardHeader icon={<ScrollText />} title="Recent changes" description="Settings, people, roles and departments" actions={<Link to="/audit" className="text-xs text-primary hover:underline">Audit log</Link>} />
            <ul className="card-pad divide-y pt-1 text-sm">
              {o.recent.map((r, i) => <li key={i} className="flex items-baseline gap-3 py-2"><span className="min-w-0 flex-1 truncate">{r.summary}</span><span className="shrink-0 text-xs text-muted-foreground">{r.user_email ?? "system"} · {fmtRelative(r.at)}</span></li>)}
              {!o.recent.length && <li className="py-2 text-muted-foreground">No changes yet.</li>}
            </ul>
          </Card>
        </div>
        <div className="min-w-0 space-y-[var(--gap)]">
          <Card>
            <CardHeader icon={<Building2 />} title="Your plan" actions={<Link to="/settings/plan" className="text-xs text-primary hover:underline">Plan &amp; modules</Link>} />
            <div className="card-pad space-y-3 pt-2 text-sm">
              <div className="flex items-center gap-2"><Badge tone="primary">{o.plan.package ?? "Licence"}</Badge>{o.plan.subscription?.end && <span className="text-xs text-muted-foreground">Subscription until {fmtDate(o.plan.subscription.end)}</span>}</div>
              {o.plan.limits.length ? <div className="grid gap-3">{o.plan.limits.map((l) => <LimitMeter key={l.key} l={l} />)}</div> : <p className="text-muted-foreground">No usage limits.</p>}
            </div>
          </Card>
          <Card>
            <CardHeader icon={<Users />} title="People by role" />
            <ul className="card-pad space-y-1.5 pt-2 text-sm">
              {u.by_role.map((r) => <li key={r.role} className="flex items-center justify-between"><span>{r.role}</span><span className="num text-muted-foreground">{r.count}</span></li>)}
            </ul>
          </Card>
          <Card>
            <CardHeader icon={<CheckCircle2 />} title="Setup" />
            <ul className="card-pad space-y-1.5 pt-2 text-sm">
              {o.setup.steps.map((s) => <li key={s.key} className="flex items-center gap-2">{s.done ? <CheckCircle2 className="size-4 text-success" /> : <Circle className="size-4 text-muted-foreground" />}<Link to={`/settings/${s.section}`} className="hover:underline">{s.label}</Link></li>)}
            </ul>
          </Card>
        </div>
      </div>
      <OnboardingWizard open={wizard} onOpenChange={setWizard} />
    </div>
  );
}
