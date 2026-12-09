import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { qk } from "@/api/hooks";
import { Badge, Checkbox, EmptyState, Skeleton, SwitchRow, Table, TBody, TD, TH, THead, TR } from "@/components/ui";
import { LimitMeter } from "@/features/platform/parts";
import type { LimitStatus } from "@/features/platform/api";
import { api, ApiError } from "@/lib/api";
import { fmtDate } from "@/lib/utils";
import { SaveBar, SettingsCard } from "../parts";

interface PlanModule { key: string; label: string; description: string; planned: boolean; allowed: boolean; on: boolean; locked: boolean; personal: boolean }
interface Plan {
  hospital: { code: string; name: string; since?: string };
  subscription?: { start: string | null; end: string | null };
  source: "package" | "licence";
  package: { name: string; description: string | null } | null;
  modules: PlanModule[];
  people: { id: string; full_name: string; role: string; off: string[]; own_off: string[] }[];
  limits: LimitStatus[];
}

export const planKey = ["plan"] as const;

/** The hospital's package (read-only), its usage, and the switches that narrow what the package allows. */
export function PlanSection() {
  const qc = useQueryClient();
  const { data: plan, isLoading } = useQuery({ queryKey: planKey, queryFn: () => api<Plan>("/api/plan") });
  const [off, setOff] = useState<string[]>([]);
  const [people, setPeople] = useState<Record<string, string[]>>({});
  const [saving, setSaving] = useState(false);
  const reset = () => {
    if (!plan) return;
    setOff(plan.modules.filter((m) => m.allowed && !m.on).map((m) => m.key));
    setPeople(Object.fromEntries(plan.people.map((p) => [p.id, p.off])));
  };
  useEffect(reset, [plan]);

  const dirty = useMemo(() => {
    if (!plan) return false;
    const was = plan.modules.filter((m) => m.allowed && !m.on).map((m) => m.key).sort().join();
    const peopleWas = JSON.stringify(Object.fromEntries(plan.people.map((p) => [p.id, [...p.off].sort()])));
    const peopleNow = JSON.stringify(Object.fromEntries(plan.people.map((p) => [p.id, [...(people[p.id] ?? [])].sort()])));
    return was !== [...off].sort().join() || peopleWas !== peopleNow;
  }, [plan, off, people]);

  if (isLoading || !plan) return <Skeleton className="h-64" />;
  const personal = plan.modules.filter((m) => m.personal && m.allowed && !off.includes(m.key));
  const save = async () => {
    setSaving(true);
    try {
      await api("/api/plan/modules", { method: "PUT", body: { off, people } });
      toast.success("Modules saved. People see the change the next time their page refreshes.");
      qc.invalidateQueries({ queryKey: planKey });
      qc.invalidateQueries({ queryKey: qk.me });
    } catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not save"); } finally { setSaving(false); }
  };
  const flip = (key: string, on: boolean) => setOff((o) => (on ? o.filter((k) => k !== key) : [...o, key]));
  const flipPerson = (uid: string, key: string, on: boolean) =>
    setPeople((p) => ({ ...p, [uid]: on ? (p[uid] ?? []).filter((k) => k !== key) : [...(p[uid] ?? []), key] }));

  const footer = <SaveBar dirty={dirty} saving={saving} onSave={save} onReset={reset} />;
  return (
    <div className="space-y-[var(--gap)]">
      <SettingsCard title="Your plan"
        description={plan.source === "package" ? "Chosen with your MED-AI provider. To change it, contact them." : "Set by this installation's licence."}
        badge={<Badge tone="primary">{plan.package?.name ?? "Licence"}</Badge>}>
        {plan.package?.description && <p className="text-sm text-muted-foreground">{plan.package.description}</p>}
        <div className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-3" data-testid="subscription">
          <div><span className="text-muted-foreground">Hospital:</span> {plan.hospital.name} <span className="text-xs text-muted-foreground">({plan.hospital.code})</span></div>
          {plan.hospital.since && <div><span className="text-muted-foreground">On MED-AI since:</span> {fmtDate(plan.hospital.since)}</div>}
          {(plan.subscription?.start || plan.subscription?.end) && <div><span className="text-muted-foreground">Subscription:</span> {plan.subscription.start ? fmtDate(plan.subscription.start) : "…"} – {plan.subscription.end ? fmtDate(plan.subscription.end) : "open-ended"}</div>}
        </div>
        {plan.limits.length ? (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{plan.limits.map((l) => <LimitMeter key={l.key} l={l} />)}</div>
            {plan.limits.some((l) => l.over) && (
              <p className="rounded-lg border border-warning/40 bg-warning-soft/60 px-3 py-2 text-[0.8rem]">
                You are over a limit of your plan. Nothing stops working; your MED-AI provider may get in touch about a larger plan.
              </p>
            )}
          </>
        ) : <p className="text-sm text-muted-foreground">No usage limits.</p>}
      </SettingsCard>

      <SettingsCard title="Modules" description="Switch off what your hospital does not use. It disappears from every screen and cannot be used through the API." footer={footer}>
        <div className="divide-y">
          {plan.modules.map((m) => (
            m.allowed ? (
              <SwitchRow key={m.key}
                label={<span className="flex items-center gap-2">{m.label}{m.planned && <Badge tone="outline">Coming</Badge>}{m.locked && <Badge>Always on</Badge>}</span>}
                description={m.description} checked={!off.includes(m.key)} disabled={m.locked} onCheckedChange={(v) => flip(m.key, v)} />
            ) : (
              <div key={m.key} className="flex items-start justify-between gap-4 py-3 opacity-60">
                <div><div className="text-sm font-medium">{m.label}</div><div className="text-[0.78rem] text-muted-foreground">{m.description}</div></div>
                <Badge tone="outline">Not in your plan</Badge>
              </div>
            )
          ))}
        </div>
      </SettingsCard>

      <SettingsCard title="AI helpers per person"
        description="Switch an AI helper off for one person — for example medicine suggestions for a doctor who does not want them. People can also switch them off for themselves in their profile."
        footer={footer}>
        {!personal.length ? <EmptyState compact title="No AI helpers are switched on for the hospital" />
          : !plan.people.length ? <EmptyState compact title="No one uses AI here yet" /> : (
            <div className="-mx-[var(--card-pad)] overflow-x-auto">
              <Table>
                <THead><TR><TH>Person</TH>{personal.map((m) => <TH key={m.key} className="text-center">{m.label}</TH>)}</TR></THead>
                <TBody>
                  {plan.people.map((p) => (
                    <TR key={p.id}>
                      <TD><div className="font-medium">{p.full_name}</div><div className="text-xs capitalize text-muted-foreground">{p.role.replace("_", " ")}</div></TD>
                      {personal.map((m) => {
                        const on = !(people[p.id] ?? []).includes(m.key);
                        return (
                          <TD key={m.key} className="text-center">
                            <div className="inline-flex flex-col items-center gap-1">
                              <Checkbox checked={on} onCheckedChange={(v) => flipPerson(p.id, m.key, v === true)} aria-label={`${m.label} for ${p.full_name}`} />
                              {on && p.own_off.includes(m.key) && <span className="text-[0.65rem] text-muted-foreground">Hidden by them</span>}
                            </div>
                          </TD>
                        );
                      })}
                    </TR>
                  ))}
                </TBody>
              </Table>
            </div>
          )}
      </SettingsCard>
    </div>
  );
}
