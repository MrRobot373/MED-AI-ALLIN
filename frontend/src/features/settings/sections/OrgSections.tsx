import { useQuery, useQueryClient } from "@tanstack/react-query";
import { isAdmin, isAdminRole } from "@/lib/roles";
import { AlertTriangle, Check, FileUp, ImagePlus, KeyRound, Lock, MoreHorizontal, Palette, RefreshCw, ShieldCheck, Trash2, UserPlus, Users } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { useHealth, useMe } from "@/api/hooks";
import type { Branch, User } from "@/api/types";
import {
  Avatar, Badge, Button, Card, Dialog, DialogContent, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
  Field, Input, KeyValue, Segmented, Select, Skeleton, SwitchRow, Table, TBody, TD, TH, THead, TR, Textarea,
} from "@/components/ui";
import { ComponentRow, STATUS_TONE } from "@/components/layout/StatusIndicator";
import { ACCENT_PRESETS } from "@/lib/color";
import { api, ApiError } from "@/lib/api";
import { cn, fmtDateTime, fmtRelative } from "@/lib/utils";
import { useSection, useSettingsView } from "../useSection";
import { StaffImportDialog } from "./StaffImportDialog";
import { WorksForDialog } from "./WorksForDialog";
import { BASE_ROLES, rolesKey, type RoleRow } from "./RolesSection";
import { NumberField, SaveBar, SettingsCard } from "../parts";

export async function resizeLogo(file: File, size = 128, type: "image/png" | "image/jpeg" = "image/png"): Promise<string> {
  const img = await createImageBitmap(file);
  const scale = Math.min(size / img.width, size / img.height, 1);
  const canvas = Object.assign(document.createElement("canvas"), { width: Math.round(img.width * scale), height: Math.round(img.height * scale) });
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL(type, 0.85);
}

const LOCKABLE: { key: string; label: string }[] = [
  { key: "theme", label: "Theme" }, { key: "accent", label: "Accent colour" }, { key: "density", label: "Density" },
  { key: "radius", label: "Corner style" }, { key: "font_family", label: "Typeface" },
];

function ImagePick({ label, hint, value, onChange, size, type, wide }: { label: string; hint: string; value: string | null; onChange: (v: string | null) => void; size: number; type?: "image/png" | "image/jpeg"; wide?: boolean }) {
  return (
    <Field label={label} hint={hint}>
      <div className="flex items-center gap-3">
        {value ? <img src={value} alt="" className={cn("rounded-lg border bg-card object-cover", wide ? "h-14 w-24" : "size-10 object-contain p-0.5")} /> : <div className={cn("rounded-lg border border-dashed", wide ? "h-14 w-24" : "size-10")} />}
        <Button size="sm" variant="secondary" asChild><label className="cursor-pointer"><ImagePlus /> Upload<input type="file" accept="image/*" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; if (f) onChange(await resizeLogo(f, size, type)); }} /></label></Button>
        {value && <Button size="sm" variant="ghost" onClick={() => onChange(null)}><Trash2 /> Remove</Button>}
      </div>
    </Field>
  );
}

export function BrandingSection() {
  const s = useSection("branding");
  const { data: view } = useSettingsView();
  if (!s.server) return null;
  const d = s.draft;
  const white = (view?.customization?.allowed ?? []).includes("white_label");
  const locked: string[] = d.locked_appearance ?? [];
  const toggleLock = (k: string) => s.set({ locked_appearance: locked.includes(k) ? locked.filter((x) => x !== k) : [...locked, k] });
  return (
    <SettingsCard title={<span className="flex items-center gap-2"><Palette className="size-4 text-primary" /> Organisation &amp; branding</span>} description="White-label the product for your organisation. Applies to every user and the sign-in page." footer={<SaveBar dirty={s.dirty} saving={s.saving} onSave={s.save} onReset={s.reset} />}>
      <div className="flex items-center gap-4">
        <img src={d.logo_data_url || "/brand-mark.svg"} alt="" className="size-16 rounded-xl border bg-card object-contain p-1" />
        <div className="space-y-1.5">
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" asChild><label className="cursor-pointer"><ImagePlus /> Upload logo<input type="file" accept="image/*" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; if (f) s.set({ logo_data_url: await resizeLogo(f) }); }} /></label></Button>
            {d.logo_data_url && <Button size="sm" variant="ghost" onClick={() => s.set({ logo_data_url: null })}><Trash2 /> Remove</Button>}
          </div>
          <p className="text-xs text-muted-foreground">Square image recommended. Resized to 128 px; also the browser-tab icon unless you upload one below.</p>
        </div>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Product name" hint={white ? undefined : "Your package shows MED-AI. Ask MED-AI for white-label to use your own."}><Input value={d.product_name} disabled={!white} onChange={(e) => s.set({ product_name: e.target.value })} /></Field>
        <Field label="Organisation"><Input value={d.organization} onChange={(e) => s.set({ organization: e.target.value })} /></Field>
        <Field label="Tagline" className="md:col-span-2" hint="Shown on the sign-in page"><Input value={d.tagline} disabled={!white} onChange={(e) => s.set({ tagline: e.target.value })} /></Field>
        <Field label="Sign-in message" className="md:col-span-2"><Input value={d.login_message} onChange={(e) => s.set({ login_message: e.target.value })} /></Field>
        <Field label="Clinical disclaimer" className="md:col-span-2" hint="Shown persistently in the app footer"><Textarea rows={2} value={d.disclaimer} onChange={(e) => s.set({ disclaimer: e.target.value })} /></Field>
      </div>
      <div className="grid gap-4 border-t pt-5 md:grid-cols-2">
        <Field label="Default accent colour" hint="Users can override in their own appearance settings">
          <div className="flex flex-wrap items-center gap-2">
            {ACCENT_PRESETS.map((p) => <button key={p.hex} onClick={() => s.set({ default_accent: p.hex })} title={p.name} className={cn("size-7 rounded-full ring-offset-2 ring-offset-card", d.default_accent?.toLowerCase() === p.hex.toLowerCase() && "ring-2 ring-foreground/60")} style={{ background: p.hex }} />)}
            <Input aria-label="Accent colour code" value={d.default_accent} onChange={(e) => s.set({ default_accent: e.target.value })} className="w-28 font-mono text-xs" />
          </div>
        </Field>
        <Field label="Default theme"><Segmented value={d.default_theme} onChange={(v) => s.set({ default_theme: v })} options={[{ value: "light", label: "Light" }, { value: "dark", label: "Dark" }, { value: "system", label: "System" }]} /></Field>
        <Field label="Default density"><Segmented value={d.default_density} onChange={(v) => s.set({ default_density: v })} options={[{ value: "comfortable", label: "Comfortable" }, { value: "compact", label: "Compact" }]} /></Field>
        <Field label="Default corner style"><Segmented value={d.default_radius} onChange={(v) => s.set({ default_radius: v })} options={[{ value: "sharp", label: "Sharp" }, { value: "default", label: "Default" }, { value: "round", label: "Round" }]} /></Field>
        <Field label="Default text size"><Segmented value={d.default_font_scale} onChange={(v) => s.set({ default_font_scale: v })} options={[{ value: "sm", label: "Small" }, { value: "md", label: "Default" }, { value: "lg", label: "Large" }]} /></Field>
        <Field label="Default typeface"><Segmented value={d.default_font_family} onChange={(v) => s.set({ default_font_family: v })} options={[{ value: "inter", label: "Inter" }, { value: "system", label: "System" }]} /></Field>
        <Field label="Same for everyone" className="md:col-span-2" hint="People cannot change these in their own appearance settings. Text size, high contrast and reduced motion always stay each person's choice.">
          <div className="flex flex-wrap gap-2" data-testid="appearance-locks">
            {LOCKABLE.map((l) => (
              <button key={l.key} type="button" onClick={() => toggleLock(l.key)} aria-pressed={locked.includes(l.key)} className={cn("rounded-full border px-3 py-1 text-sm transition-colors", locked.includes(l.key) ? "border-primary/40 bg-primary-soft text-primary-soft-foreground" : "text-muted-foreground hover:bg-muted")}>{l.label}</button>
            ))}
          </div>
        </Field>
      </div>
      <div className="grid gap-4 border-t pt-5 md:grid-cols-2">
        <ImagePick label="Browser-tab icon" hint="Also the icon when the app is added to a phone's home screen. Blank: the logo." value={d.favicon_data_url ?? null} onChange={(v) => s.set({ favicon_data_url: v })} size={192} />
        <ImagePick label="Sign-in picture" hint="Shown beside the sign-in form on wide screens." value={d.login_image_data_url ?? null} onChange={(v) => s.set({ login_image_data_url: v })} size={1400} type="image/jpeg" wide />
      </div>
    </SettingsCard>
  );
}

const ROLE_LABELS: Record<string, string> = { admin: "Administrators", doctor_admin: "Doctors + administrators", clinician: "Clinicians", viewer: "Viewers", front_desk: "Front desk" };

export function SecuritySection() {
  const s = useSection("security");
  if (!s.server) return null;
  const roles: string[] = s.draft.mfa_required_roles ?? [];
  const toggle = (r: string) => s.set({ mfa_required_roles: roles.includes(r) ? roles.filter((x) => x !== r) : [...roles, r] });
  return (
    <SettingsCard title={<span className="flex items-center gap-2"><Lock className="size-4 text-primary" /> Security</span>} description="Sign-in, session and password policy for everyone in the organisation." footer={<SaveBar dirty={s.dirty} saving={s.saving} onSave={s.save} onReset={s.reset} />}>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Idle session timeout" hint="Sessions slide forward while in use." ><NumberField value={s.draft.session_timeout_minutes} onChange={(v) => s.set({ session_timeout_minutes: v })} min={5} suffix="minutes" /></Field>
        <Field label="Longest session" hint="A hard limit, however active the person is."><NumberField value={s.draft.session_absolute_hours} onChange={(v) => s.set({ session_absolute_hours: v })} min={1} suffix="hours" /></Field>
        <Field label="Minimum password length" hint="At least 10. Common and guessable passwords are always refused."><NumberField value={s.draft.min_password_length} onChange={(v) => s.set({ min_password_length: v })} min={10} suffix="characters" /></Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Lock after"><NumberField value={s.draft.max_failed_attempts} onChange={(v) => s.set({ max_failed_attempts: v })} min={3} suffix="wrong passwords" /></Field>
          <Field label="Locked for"><NumberField value={s.draft.lockout_minutes} onChange={(v) => s.set({ lockout_minutes: v })} min={1} suffix="minutes" /></Field>
        </div>
      </div>
      <Field label="Two-step verification is required for" hint="Enforced in production installations; the person must set it up before using the app.">
        <div className="flex flex-wrap gap-2">
          {Object.entries(ROLE_LABELS).map(([r, label]) => (
            <button key={r} type="button" onClick={() => toggle(r)} aria-pressed={roles.includes(r)} className={cn("rounded-full border px-3 py-1 text-sm transition-colors", roles.includes(r) ? "border-primary/40 bg-primary-soft text-primary-soft-foreground" : "text-muted-foreground hover:bg-muted")}>{label}</button>
          ))}
        </div>
      </Field>
      <SwitchRow label="Viewers may use AI features" description="Viewer accounts are always read-only for records; this controls access to the assistant and tools." checked={s.draft.allow_viewer_ai} onCheckedChange={(v) => s.set({ allow_viewer_ai: v })} />
    </SettingsCard>
  );
}

/** Built-in roles, then the hospital's own (custom roles are sent as role_id, written "c:<id>"). */
function useRoleOptions() {
  const { data: roles } = useQuery({ queryKey: rolesKey, queryFn: () => api<RoleRow[]>("/api/roles") });
  const builtin = [
    { value: "clinician", label: "Clinician", description: "Full clinical access", group: "Built-in" },
    { value: "viewer", label: "Viewer", description: "Read-only", group: "Built-in" },
    { value: "front_desk", label: "Front desk", description: "Registration, today's list and report uploads — no clinical content", group: "Built-in" },
    { value: "admin", label: "Administrator", description: "Runs the hospital: settings, users, audit. Reads charts but never diagnoses, prescribes or signs", group: "Built-in" },
    { value: "doctor_admin", label: "Doctor + administrator", description: "A doctor who also runs the clinic: full clinical work and administration", group: "Built-in" },
  ];
  const base = Object.fromEntries(BASE_ROLES.map((b) => [b.value, b.label]));
  const custom = (roles ?? []).filter((r) => !r.builtin && r.is_active).map((r) => ({ value: `c:${r.id}`, label: r.name, description: r.description || `Based on ${base[r.base_role]}`, group: "Your roles" }));
  return [...builtin, ...custom];
}

function UserDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ email: "", full_name: "", title: "", specialty: "", role: "clinician", password: "" });
  const [busy, setBusy] = useState(false);
  const options = useRoleOptions();
  const submit = async () => {
    setBusy(true);
    const roleBody = f.role.startsWith("c:") ? { role_id: f.role.slice(2) } : { role: f.role };
    try { await api("/api/users", { method: "POST", body: { ...f, ...roleBody, title: f.title || null, specialty: f.specialty || null } }); toast.success("User created"); qc.invalidateQueries({ queryKey: ["users"] }); onOpenChange(false); setF({ email: "", full_name: "", title: "", specialty: "", role: "clinician", password: "" }); }
    catch (e) { toast.error(e instanceof ApiError ? e.message : "Failed"); } finally { setBusy(false); }
  };
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Add user" icon={<UserPlus />} footer={<><Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button><Button onClick={submit} loading={busy} disabled={!f.email || !f.full_name || f.password.length < 10}>Create user</Button></>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" required><Input value={f.full_name} onChange={set("full_name")} /></Field>
          <Field label="Email" required><Input type="email" value={f.email} onChange={set("email")} /></Field>
          <Field label="Title"><Input value={f.title} onChange={set("title")} placeholder="e.g. Dr." /></Field>
          <Field label="Specialty"><Input value={f.specialty} onChange={set("specialty")} /></Field>
          <Field label="Role"><Select value={f.role} onValueChange={(v) => setF((x) => ({ ...x, role: v }))} options={options} /></Field>
          <Field label="Temporary password" required hint="At least 12 characters. The person must choose their own at first sign-in."><Input type="password" value={f.password} onChange={set("password")} /></Field>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function UsersSection() {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["users"], queryFn: () => api<User[]>("/api/users") });
  const [open, setOpen] = useState(false);
  const [resetFor, setResetFor] = useState<User | null>(null);
  const [pw, setPw] = useState("");
  const [branchFor, setBranchFor] = useState<User | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [worksFor, setWorksFor] = useState<User | null>(null);
  const roleOptions = useRoleOptions();
  const [importing, setImporting] = useState(false);
  const { data: allBranches } = useQuery({ queryKey: ["branches", "all"], queryFn: () => api<Branch[]>("/api/branches?all=true") });
  const patch = async (u: User, body: object, msg: string) => {
    try { await api(`/api/users/${u.id}`, { method: "PATCH", body }); toast.success(msg); qc.invalidateQueries({ queryKey: ["users"] }); }
    catch (e) { toast.error(e instanceof ApiError ? e.message : "Failed"); }
  };
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between border-b px-[var(--card-pad)] py-4">
        <div><h2 className="flex items-center gap-2 text-[0.95rem] font-semibold"><Users className="size-4 text-primary" /> Users</h2><p className="text-[0.8rem] text-muted-foreground">Each person has a role (what they may do, see Roles) and works for the whole hospital or only some doctors and departments.</p></div>
        <div className="flex gap-2"><Button size="sm" variant="secondary" onClick={() => setImporting(true)}><FileUp /> Import</Button><Button size="sm" onClick={() => setOpen(true)}><UserPlus /> Add user</Button></div>
      </div>
      {isLoading ? <div className="p-4"><Skeleton className="h-40" /></div> : (
        <Table>
          <THead><TR><TH>User</TH><TH>Role</TH><TH>Status</TH><TH>Last sign-in</TH><TH><span className="sr-only">Actions</span></TH></TR></THead>
          <TBody>
            {data?.map((u) => (
              <TR key={u.id}>
                <TD><div className="flex items-center gap-3"><Avatar name={u.full_name} size="sm" /><div><div className="font-medium">{u.full_name}{u.id === me?.id && <span className="ml-1.5 text-xs text-muted-foreground">(you)</span>}</div><div className="text-xs text-muted-foreground">{u.email}{u.specialty ? ` · ${u.specialty}` : ""}{!isAdminRole(u.role) && u.branches.length > 1 ? ` · ${u.branches.map((b) => b.code).join(", ")}` : ""}</div>{!isAdminRole(u.role) && u.scope === "assigned" && <div className="mt-0.5 text-[0.74rem] text-muted-foreground"><Badge tone="primary" className="mr-1">Assigned</Badge>{[...(u.doctors ?? []).map((d) => d.full_name), ...(u.departments ?? []).map((d) => d.name)].join(", ") || "Own patients only"}</div>}</div></div></TD>
                <TD className="w-52"><Select size="sm" ariaLabel={`Role of ${u.full_name}`} value={u.role_id ? `c:${u.role_id}` : u.role} disabled={u.id === me?.id} onValueChange={(v) => patch(u, v.startsWith("c:") ? { role_id: v.slice(2) } : { role: v }, "Role updated")} options={roleOptions} /></TD>
                <TD><div className="flex flex-wrap gap-1"><Badge tone={u.is_active ? "success" : "neutral"}>{u.is_active ? "Active" : "Deactivated"}</Badge>{u.locked_until && new Date(u.locked_until) > new Date() && <Badge tone="danger">Locked</Badge>}{u.mfa_enabled ? <Badge tone="primary">2-step</Badge> : u.mfa_required ? <Badge tone="warning">No 2-step</Badge> : null}{u.must_change_password && <Badge tone="warning">New password pending</Badge>}</div></TD>
                <TD className="text-xs text-muted-foreground">{u.last_login_at ? fmtRelative(u.last_login_at) : "Never"}</TD>
                <TD className="text-right">
                  {u.id !== me?.id && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild><Button size="icon-xs" variant="ghost" aria-label="User actions"><MoreHorizontal /></Button></DropdownMenuTrigger>
                      <DropdownMenuContent>
                        <DropdownMenuItem onSelect={() => { setResetFor(u); setPw(""); }}><KeyRound /> Reset password</DropdownMenuItem>
                        {!isAdminRole(u.role) && <DropdownMenuItem onSelect={() => setWorksFor(u)}>Where they work…</DropdownMenuItem>}
                        {!isAdminRole(u.role) && (allBranches?.length ?? 0) > 1 && <DropdownMenuItem onSelect={() => { setBranchFor(u); setChosen(u.branches.map((b) => b.id)); }}>Branch access…</DropdownMenuItem>}
                        <DropdownMenuItem onSelect={async () => { await api(`/api/users/${u.id}/unlock`, { method: "POST" }); toast.success("Account unlocked"); qc.invalidateQueries({ queryKey: ["users"] }); }}>Unlock account</DropdownMenuItem>
                        {u.mfa_enabled && <DropdownMenuItem onSelect={async () => { await api(`/api/users/${u.id}/mfa/reset`, { method: "POST" }); toast.success("Two-step verification reset"); qc.invalidateQueries({ queryKey: ["users"] }); }}>Reset two-step verification</DropdownMenuItem>}
                        <DropdownMenuItem danger={u.is_active} onSelect={() => patch(u, { is_active: !u.is_active }, u.is_active ? "User deactivated — sessions ended" : "User reactivated")}>{u.is_active ? "Deactivate" : "Reactivate"}</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      <UserDialog open={open} onOpenChange={setOpen} />
      <StaffImportDialog open={importing} onOpenChange={setImporting} />
      <WorksForDialog user={worksFor} users={data ?? []} onClose={() => setWorksFor(null)} />
      <Dialog open={!!branchFor} onOpenChange={(o) => !o && setBranchFor(null)}>
        <DialogContent size="sm" title={`Branch access · ${branchFor?.full_name}`} description="Branches this person can work in. Administrators always see every branch." footer={<><Button variant="secondary" onClick={() => setBranchFor(null)}>Cancel</Button><Button disabled={chosen.length === 0} onClick={async () => { await patch(branchFor!, { branch_ids: chosen }, "Branch access updated"); setBranchFor(null); }}>Save</Button></>}>
          <div className="space-y-1">
            {allBranches?.filter((b) => b.is_active).map((b) => (
              <label key={b.id} className="flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm hover:bg-muted">
                <input type="checkbox" checked={chosen.includes(b.id)} onChange={(e) => setChosen((c) => e.target.checked ? [...c, b.id] : c.filter((x) => x !== b.id))} />
                {b.name} <span className="text-xs text-muted-foreground">{b.code}</span>
              </label>
            ))}
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={!!resetFor} onOpenChange={(o) => !o && setResetFor(null)}>
        <DialogContent size="sm" title={`Reset password · ${resetFor?.full_name}`} description="All of their sessions will be signed out and they must choose a new password at next sign-in." footer={<><Button variant="secondary" onClick={() => setResetFor(null)}>Cancel</Button><Button disabled={pw.length < 10} onClick={async () => { try { await api(`/api/users/${resetFor!.id}/reset-password`, { method: "POST", body: { new_password: pw } }); toast.success("Password reset"); setResetFor(null); } catch (e) { toast.error(e instanceof ApiError ? e.message : "Failed"); } }}>Reset password</Button></>}>
          <Field label="Temporary password" hint="At least 12 characters"><Input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus /></Field>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function SecurityChecklist() {
  const { data } = useQuery({ queryKey: ["security-posture"], queryFn: () => api<{ environment: string; ok: boolean; items: { id: string; label: string; ok: boolean; detail: string }[] }>("/api/system/security") });
  return (
    <SettingsCard title={<span className="flex items-center gap-2"><ShieldCheck className="size-4 text-primary" /> Security checklist</span>} description="What protects patient data on this server right now." badge={data && <Badge tone={data.ok ? "success" : "warning"}>{data.ok ? "All good" : "Needs attention"}</Badge>}>
      {data ? (
        <ul className="-my-2 divide-y">
          {data.items.map((i) => (
            <li key={i.id} className="flex items-start gap-3 py-2.5 text-sm">
              <span className={cn("mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full", i.ok ? "bg-success-soft text-success-foreground" : "bg-warning-soft text-warning-foreground")}>{i.ok ? <Check className="size-3.5" /> : <AlertTriangle className="size-3.5" />}</span>
              <div><div className="font-medium">{i.label}</div><div className="text-xs text-muted-foreground">{i.detail}</div></div>
            </li>
          ))}
        </ul>
      ) : <Skeleton className="h-40" />}
    </SettingsCard>
  );
}

export function SystemSection() {
  const { data: health, isFetching } = useHealth();
  const { data: me } = useMe();
  const qc = useQueryClient();
  const { data: info } = useQuery({ queryKey: ["system-info"], queryFn: () => api<any>("/api/system/info") });
  return (
    <div className="grid gap-[var(--gap)] lg:grid-cols-2">
      {isAdmin(me) && <div className="lg:col-span-2"><SecurityChecklist /></div>}
      <SettingsCard title="Service health" description={`Checked ${fmtDateTime(health?.checked_at)}`} badge={health && <Badge tone={STATUS_TONE[health.status]} className="capitalize">{health.status}</Badge>}
        footer={<Button size="sm" variant="secondary" loading={isFetching} onClick={async () => qc.setQueryData(["health"], await api("/api/system/health", { query: { refresh: true } }))}><RefreshCw /> Re-check now</Button>}>
        <div className="-my-2 divide-y">{health?.components.map((c) => <div key={c.component} className="py-1"><ComponentRow c={c} /><div className="pl-[18px] text-[0.74rem] text-muted-foreground">{c.latency_ms} ms</div></div>) ?? <Skeleton className="h-40" />}</div>
      </SettingsCard>
      <SettingsCard title="About this deployment">
        {info ? (
          <div className="-my-2 divide-y">
            <KeyValue label="Version" value={info.version} />
            <KeyValue label="Language model" value={`${info.llm.model} · ${info.llm.provider}`} />
            <KeyValue label="Embeddings" value={`${info.embeddings.model}${info.embeddings.dimension ? ` · ${info.embeddings.dimension}-d` : ""}`} />
            <KeyValue label="Reranker" value={info.reranker.provider === "none" ? "Off" : info.reranker.model || info.reranker.provider} />
            <KeyValue label="Vector store" value={info.vector_store} />
            <KeyValue label="Patients · documents · users" value={`${info.counts.patients} · ${info.counts.documents} · ${info.counts.users}`} />
            <KeyValue label="Python" value={info.python} />
            <KeyValue label="API reference" value={<a href="/api/docs" target="_blank" rel="noreferrer" className="text-primary hover:underline">/api/docs</a>} />
          </div>
        ) : <Skeleton className="h-48" />}
      </SettingsCard>
    </div>
  );
}
