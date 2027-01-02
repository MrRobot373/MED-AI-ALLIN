import { useQuery, useQueryClient } from "@tanstack/react-query";
import { isAdmin } from "@/lib/roles";
import { Building2, Check, ImagePlus, Plus, Printer, Sparkles, Trash2, Users, Workflow } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useMe } from "@/api/hooks";
import { Button, Checkbox, Dialog, DialogContent, Field, Input, Select, Textarea } from "@/components/ui";
import { useSettingsView } from "@/features/settings/useSection";
import { resizeLogo } from "@/features/settings/sections/OrgSections";
import { api, ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";

export interface SetupState {
  steps: { key: string; label: string; done: boolean; optional?: boolean; section: string }[];
  complete: boolean; finished: boolean; finished_at: string | null;
}

const STEPS = [
  { key: "details", label: "Your hospital", icon: Building2 },
  { key: "print", label: "On paper", icon: Printer },
  { key: "departments", label: "Departments", icon: Workflow },
  { key: "people", label: "People", icon: Users },
  { key: "done", label: "Done", icon: Check },
] as const;

const COMMON_DEPARTMENTS = [
  { name: "OPD", kind: "opd" }, { name: "Radiology", kind: "radiology" }, { name: "Laboratory", kind: "lab" },
  { name: "Cardiology", kind: "cardiology" }, { name: "Emergency", kind: "emergency" }, { name: "Pharmacy", kind: "pharmacy" },
];

interface Person { name: string; email: string; role: "Clinician" | "Front desk" | "Read-only" }
interface Created { full_name: string; email: string; temporary_password?: string; status: string; error?: string }

/** First sign-in of a new hospital's administrator (M2.8): details and logo → print details → departments →
 * doctors and staff → done. Every step can be skipped and done later in Settings. */
export function OnboardingWizard({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const { data: settings } = useSettingsView();
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [org, setOrg] = useState("");
  const [logo, setLogo] = useState<string | null>(null);
  const [paper, setPaper] = useState({ address: "", phone: "", clinic_registration: "" });
  const [deps, setDeps] = useState<string[]>([]);
  const [people, setPeople] = useState<Person[]>([{ name: "", email: "", role: "Clinician" }]);
  const [created, setCreated] = useState<Created[]>([]);
  const { data: existing } = useQuery({ queryKey: ["departments", "all"], queryFn: () => api<{ name: string }[]>("/api/departments?include_inactive=true"), enabled: open });

  useEffect(() => {
    if (!open || !settings) return;
    setOrg(settings.branding?.organization ?? "");
    setLogo(settings.branding?.logo_data_url ?? null);
    setPaper({ address: settings.print?.address ?? "", phone: settings.print?.phone ?? "", clinic_registration: settings.print?.clinic_registration ?? "" });
  }, [open, settings]);

  const refresh = () => { ["settings", "branding", "admin-overview", "admin-setup", "departments", "users"].forEach((k) => qc.invalidateQueries({ queryKey: [k] })); };
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try { await fn(); setStep((s) => s + 1); } catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not save"); } finally { setBusy(false); }
  };
  const saveDetails = () => run(() => api("/api/settings/branding", { method: "PUT", body: { organization: org.trim(), logo_data_url: logo } }).then(refresh));
  const savePrint = () => run(() => api("/api/settings/print", { method: "PUT", body: paper }).then(refresh));
  const saveDepartments = () => run(async () => {
    const have = new Set((existing ?? []).map((d) => d.name.toLowerCase()));
    for (const d of COMMON_DEPARTMENTS.filter((x) => deps.includes(x.name) && !have.has(x.name.toLowerCase()))) await api("/api/departments", { method: "POST", body: d });
    refresh();
  });
  const savePeople = () => run(async () => {
    const rows = people.filter((p) => p.name.trim() && p.email.trim());
    if (!rows.length) return;
    const csv = "Name,Email,Role\n" + rows.map((p) => `"${p.name.replace(/"/g, "'")}",${p.email.trim()},${p.role}`).join("\n");
    const body = new FormData();
    body.append("file", new File([csv], "people.csv", { type: "text/csv" }));
    body.append("dry_run", "false");
    const r = await api<{ rows: Created[] }>("/api/users/import", { method: "POST", body });
    setCreated(r.rows);
    refresh();
  });
  const finish = async () => {
    setBusy(true);
    try { await api("/api/admin/setup/done", { method: "POST" }); refresh(); onOpenChange(false); setStep(0); toast.success("Setup finished. Everything can be changed later in Settings."); }
    catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not finish"); } finally { setBusy(false); }
  };

  const key = STEPS[step].key;
  const primary = { details: saveDetails, print: savePrint, departments: saveDepartments, people: savePeople, done: finish }[key];
  const label = { details: "Save and continue", print: "Save and continue", departments: deps.length ? `Add ${deps.length} and continue` : "Continue", people: "Add and continue", done: "Finish" }[key];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        size="lg"
        icon={<Sparkles />}
        title="Set up your hospital"
        description="A few minutes now saves work later. Skip anything; it is all in Settings."
        footer={<>
          {step > 0 && key !== "done" && <Button variant="ghost" className="mr-auto" onClick={() => setStep((s) => s - 1)}>Back</Button>}
          {key !== "done" && <Button variant="secondary" onClick={() => setStep((s) => s + 1)}>Skip</Button>}
          <Button loading={busy} disabled={key === "details" && !org.trim()} onClick={primary}>{label}</Button>
        </>}
      >
        <ol className="mb-5 flex flex-wrap gap-1.5" data-testid="wizard-steps">
          {STEPS.map((s, i) => (
            <li key={s.key} className={cn("flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs", i === step ? "bg-primary text-primary-foreground" : i < step ? "bg-success-soft text-success-foreground" : "bg-muted text-muted-foreground")}>
              <s.icon className="size-3.5" /> {s.label}
            </li>
          ))}
        </ol>

        {key === "details" && (
          <div className="space-y-4">
            <Field label="Name of the hospital or clinic" required><Input autoFocus value={org} onChange={(e) => setOrg(e.target.value)} /></Field>
            <Field label="Logo" hint="Shown in the app and on prescriptions. A square image works best.">
              <div className="flex items-center gap-3">
                {logo ? <img src={logo} alt="Logo" className="size-14 rounded-lg border object-contain" /> : <div className="flex size-14 items-center justify-center rounded-lg border border-dashed text-muted-foreground"><ImagePlus className="size-5" /></div>}
                <label className="cursor-pointer text-sm font-medium text-primary-soft-foreground underline-offset-2 hover:underline">Choose an image<input type="file" accept="image/*" className="sr-only" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setLogo(await resizeLogo(f)); }} /></label>
                {logo && <button className="text-xs text-muted-foreground hover:text-danger" onClick={() => setLogo(null)}>Remove</button>}
              </div>
            </Field>
          </div>
        )}

        {key === "print" && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Address" className="sm:col-span-2"><Textarea rows={2} value={paper.address} onChange={(e) => setPaper({ ...paper, address: e.target.value })} /></Field>
            <Field label="Phone"><Input value={paper.phone} onChange={(e) => setPaper({ ...paper, phone: e.target.value })} /></Field>
            <Field label="Registration number" hint="Of the hospital or clinic"><Input value={paper.clinic_registration} onChange={(e) => setPaper({ ...paper, clinic_registration: e.target.value })} /></Field>
            <p className="text-xs text-muted-foreground sm:col-span-2">Paper size, colours and the footer are under Settings → Letterhead &amp; print; each branch can have its own contact details.</p>
          </div>
        )}

        {key === "departments" && (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">Departments decide where orders go (a radiology order to Radiology) and let a desk see only its own patients. A small clinic can skip this.</p>
            <div className="grid gap-1 sm:grid-cols-3">
              {COMMON_DEPARTMENTS.map((d) => {
                const have = (existing ?? []).some((x) => x.name.toLowerCase() === d.name.toLowerCase());
                return (
                  <label key={d.name} className="flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm hover:bg-muted">
                    <Checkbox disabled={have} checked={have || deps.includes(d.name)} onCheckedChange={(v) => setDeps((x) => (v === true ? [...x, d.name] : x.filter((n) => n !== d.name)))} />
                    {d.name}{have && <span className="text-xs text-muted-foreground">added</span>}
                  </label>
                );
              })}
            </div>
          </div>
        )}

        {key === "people" && (
          <div className="space-y-3">
            {!created.length ? (
              <>
                <p className="text-sm text-muted-foreground">Add your doctors and staff. Each gets a temporary password, shown once, and chooses their own at first sign-in. For many people use Users → Import.</p>
                {people.map((p, i) => (
                  <div key={i} className="grid gap-2 sm:grid-cols-[1fr_1fr_9rem_auto]">
                    <Input placeholder="Full name" aria-label="Full name" value={p.name} onChange={(e) => setPeople((x) => x.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)))} />
                    <Input placeholder="Email" aria-label="Email" type="email" value={p.email} onChange={(e) => setPeople((x) => x.map((y, j) => (j === i ? { ...y, email: e.target.value } : y)))} />
                    <Select ariaLabel="Role" value={p.role} onValueChange={(v) => setPeople((x) => x.map((y, j) => (j === i ? { ...y, role: v as Person["role"] } : y)))} options={[{ value: "Clinician", label: "Doctor" }, { value: "Front desk", label: "Front desk" }, { value: "Read-only", label: "Read-only" }]} />
                    <Button variant="ghost" size="icon" aria-label="Remove" disabled={people.length === 1} onClick={() => setPeople((x) => x.filter((_, j) => j !== i))}><Trash2 /></Button>
                  </div>
                ))}
                <Button variant="secondary" size="sm" onClick={() => setPeople((x) => [...x, { name: "", email: "", role: "Front desk" }])}><Plus /> Another person</Button>
              </>
            ) : null}
          </div>
        )}

        {key === "done" && (
          <div className="space-y-3 text-sm">
            {created.length > 0 && (
              <div className="rounded-lg border border-warning/30 bg-warning-soft px-3 py-2.5 text-xs text-warning-foreground" data-testid="wizard-passwords">
                <div className="mb-1.5 font-medium">Temporary passwords: give each person theirs now. They are not shown again.</div>
                <ul className="space-y-0.5 font-mono">
                  {created.map((c) => <li key={c.email}>{c.full_name} · {c.email} · {c.temporary_password ?? (c.status === "exists" ? "already has an account" : c.error)}</li>)}
                </ul>
              </div>
            )}
            <p>That is the essentials. Next you might:</p>
            <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
              <li>Settings → Users → “Where they work…” to limit a receptionist to their doctors.</li>
              <li>Settings → Plan &amp; modules to switch off what you do not use (medicine suggestions start off).</li>
              <li>Settings → Roles for roles such as “Ward nurse”.</li>
            </ul>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Opens the wizard once for a new hospital's administrator (not for MED-AI support). */
export function AutoOnboarding() {
  const { data: me } = useMe();
  const enabled = isAdmin(me) && !!me && !me.is_support && !me.must_change_password;
  const { data } = useQuery({ queryKey: ["admin-setup"], queryFn: () => api<SetupState>("/api/admin/setup"), enabled, staleTime: Infinity });
  const [open, setOpen] = useState(false);
  // Once closed it stays closed: not again on every reload, only at the next sign-in (Round 1, T-SET-24).
  // The dashboard's set-up checklist reopens it at any time.
  const key = `medai.setup.closed.${me?.id ?? ""}`;
  const [shown, setShown] = useState(() => sessionStorage.getItem(key) === "1");
  useEffect(() => {
    if (data && !data.finished && !data.complete && !shown) { setOpen(true); setShown(true); }
  }, [data, shown]);
  const change = (o: boolean) => { setOpen(o); if (!o) sessionStorage.setItem(key, "1"); };
  if (!enabled) return null;
  return <OnboardingWizard open={open} onOpenChange={change} />;
}
