import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Ban, Download, KeyRound, LifeBuoy, Pencil, Play, Trash2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import {
  Badge, Button, Card, CardBody, CardHeader, Dialog, DialogContent, EmptyState, Field, Input, KeyValue, PageHeader,
  Select, Skeleton, Switch, Textarea,
} from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { fmtDate, fmtDateTime, fmtNum, fmtRelative } from "@/lib/utils";
import { KIND_LABEL, pk, postDownload, useModules, usePackages, type Hospital } from "./api";
import { LimitMeter, OneTimeSecret, StatusBadge } from "./parts";

const NONE = "__none__";
const err = (fallback: string) => (e: unknown) => toast.error(e instanceof ApiError ? e.message : fallback);

export default function HospitalDetailPage() {
  const { id = "" } = useParams();
  const qc = useQueryClient();
  const { data: h, isLoading, error } = useQuery({ queryKey: pk.hospital(id), queryFn: () => api<Hospital>(`/api/platform/hospitals/${id}`) });
  const { data: packages } = usePackages();
  const { data: catalogue } = useModules();
  const [dialog, setDialog] = useState<null | "edit" | "suspend" | "reset" | "support" | "delete">(null);
  const [secret, setSecret] = useState<{ email: string; password: string } | null>(null);
  const refresh = (fresh?: Hospital) => {
    if (fresh) qc.setQueryData(pk.hospital(id), (old: Hospital | undefined) => ({ ...old, ...fresh }));
    qc.invalidateQueries({ queryKey: ["platform"] });
  };

  const setPackage = useMutation({
    mutationFn: (v: string) => api<Hospital>(`/api/platform/hospitals/${id}`, { method: "PATCH", body: v === NONE ? { clear_package: true } : { package_id: v } }),
    onSuccess: (fresh) => { refresh(fresh); toast.success("Package changed"); },
    onError: err("Could not change the package"),
  });
  const setAiByAdmin = useMutation({
    mutationFn: (v: boolean) => api<Hospital>(`/api/platform/hospitals/${id}`, { method: "PATCH", body: { ai_settings_by_admin: v } }),
    onSuccess: (fresh) => { refresh(fresh); toast.success(fresh.ai_settings_by_admin ? "The hospital's administrator can change AI settings" : "AI settings are now managed from this console only"); },
    onError: err("Could not change who manages AI settings"),
  });
  const reactivate = useMutation({
    mutationFn: () => api<Hospital>(`/api/platform/hospitals/${id}/reactivate`, { method: "POST" }),
    onSuccess: (fresh) => { refresh(fresh); toast.success("Hospital reactivated"); },
    onError: err("Could not reactivate"),
  });
  const exportData = useMutation({
    mutationFn: () => postDownload(`/api/platform/hospitals/${id}/export`),
    onSuccess: () => { refresh(); toast.success("Export downloaded"); },
    onError: err("Export failed"),
  });

  if (isLoading) return <div className="space-y-3"><Skeleton className="h-16" /><Skeleton className="h-64" /></div>;
  if (error || !h) return <EmptyState title="Hospital not found" action={<Button asChild variant="secondary"><Link to="/platform/hospitals">Back to hospitals</Link></Button>} />;

  const pkgOptions = [{ value: NONE, label: "No package (licence decides)" }, ...(packages ?? []).filter((p) => p.is_active || p.id === h.package?.id).map((p) => ({ value: p.id, label: p.name }))];
  const labels = Object.fromEntries((catalogue?.modules ?? []).map((m) => [m.key, m]));
  const suspended = h.status === "suspended";

  return (
    <div>
      <Link to="/platform/hospitals" className="mb-3 inline-flex items-center gap-1 text-[0.8rem] text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3.5" /> Hospitals</Link>
      <PageHeader eyebrow={<span className="font-mono">{h.code}</span>} title={<span className="flex items-center gap-3">{h.name} <StatusBadge status={h.status} /></span>}
        description={`${KIND_LABEL[h.kind] ?? h.kind}${h.city ? ` · ${h.city}` : ""} · on MED-AI since ${fmtDate(h.created_at)}`}
        actions={<>
          <Button variant="secondary" onClick={() => setDialog("edit")}><Pencil /> Edit</Button>
          <Button variant="secondary" disabled={suspended} onClick={() => setDialog("support")}><LifeBuoy /> Open as support</Button>
          {suspended
            ? <Button variant="strong" loading={reactivate.isPending} onClick={() => reactivate.mutate()}><Play /> Reactivate</Button>
            : <Button variant="danger" onClick={() => setDialog("suspend")}><Ban /> Suspend</Button>}
        </>} />

      {suspended && (
        <div className="mb-[var(--gap)] rounded-xl border border-danger/30 bg-danger/5 px-4 py-3 text-sm">
          <span className="font-medium text-danger">Suspended.</span> Nobody at this hospital can sign in. {h.status_reason && <span className="text-muted-foreground">Reason: {h.status_reason}</span>}
        </div>
      )}

      <div className="grid gap-[var(--gap)] xl:grid-cols-[1fr_360px]">
        <div className="space-y-[var(--gap)]">
          <Card>
            <CardHeader title="Package and limits" description="Modules the hospital can switch on, and how much it can use." />
            <CardBody className="space-y-5">
              <Field label="Package" className="max-w-sm">
                <Select value={h.package?.id ?? NONE} onValueChange={(v) => setPackage.mutate(v)} options={pkgOptions} disabled={setPackage.isPending} />
              </Field>
              {h.package ? (
                <>
                  <div className="flex flex-wrap gap-1.5">
                    {h.package.modules.map((m) => {
                      const off = h.modules_off?.includes(m);
                      return <Badge key={m} tone={off || labels[m]?.planned ? "outline" : "primary"} className={off ? "line-through" : undefined} title={off ? "Switched off by the hospital" : labels[m]?.description}>{labels[m]?.label ?? m}{labels[m]?.planned ? " (coming)" : ""}</Badge>;
                    })}
                  </div>
                  {!!h.modules_off?.length && <p className="text-[0.75rem] text-muted-foreground">Crossed out: switched off by the hospital's administrator.</p>}
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{h.limits.map((l) => <LimitMeter key={l.key} l={l} />)}</div>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">Without a package, the installation's licence decides the modules and the number of seats.</p>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Usage" />
            <CardBody className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Num label="Doctors" v={h.usage.clinicians} />
              <Num label="Other staff" v={h.usage.staff} />
              <Num label="Administrators" v={h.usage.admins} />
              <Num label="Branches" v={h.usage.branches} />
              <Num label="Patients" v={h.usage.patients} />
              <Num label="Documents" v={h.usage.documents} />
              <Num label="AI uses this month" v={h.usage.ai_runs_month} />
              <Num label="Storage (GB)" v={h.usage.storage_gb} />
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Console activity for this hospital" />
            <div className="divide-y">
              {!h.recent_actions?.length && <EmptyState compact title="Nothing yet" />}
              {h.recent_actions?.map((r) => (
                <div key={r.id} className="px-5 py-2.5">
                  <div className="text-[0.82rem]">{r.summary}</div>
                  <div className="mt-0.5 text-[0.74rem] text-muted-foreground" title={fmtDateTime(r.at)}>{r.user_email ?? "system"} · {fmtRelative(r.at)}</div>
                </div>
              ))}
            </div>
          </Card>
        </div>

        <div className="space-y-[var(--gap)]">
          <Card>
            <CardHeader title="Contact" />
            <CardBody className="space-y-2.5">
              <KeyValue label="Web address" value={h.domain || "—"} />
              <KeyValue label="Person" value={h.contact_name || "—"} />
              <KeyValue label="Email" value={h.contact_email || "—"} />
              <KeyValue label="Phone" value={h.contact_phone || "—"} />
              <KeyValue label="City" value={[h.city, h.country].filter(Boolean).join(", ") || "—"} />
              <KeyValue label="Subscription" value={h.subscription_start || h.subscription_end ? `${h.subscription_start ? fmtDate(h.subscription_start) : "…"} – ${h.subscription_end ? fmtDate(h.subscription_end) : "open-ended"}` : "—"} />
              {h.notes && <p className="whitespace-pre-wrap pt-1 text-[0.8rem] text-muted-foreground">{h.notes}</p>}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="AI settings" description="Models, API keys, search and embeddings of this hospital." />
            <CardBody>
              <label className="flex items-start justify-between gap-4 text-sm">
                <span><span className="font-medium">The hospital's administrator may change them</span><span className="mt-0.5 block text-[0.8rem] text-muted-foreground">Off: they can see the settings but only you (this console, or a support session) can change them.</span></span>
                <Switch checked={h.ai_settings_by_admin !== false} disabled={setAiByAdmin.isPending} onCheckedChange={(v) => setAiByAdmin.mutate(v)} aria-label="The hospital's administrator may change AI settings" />
              </label>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Administrator access" description="If the hospital's administrator is locked out or has left." />
            <CardBody><Button variant="secondary" onClick={() => setDialog("reset")}><KeyRound /> Reset or add administrator</Button></CardBody>
          </Card>
          <Card>
            <CardHeader title="Data" description="A complete copy of the hospital's records and files, for handover or before deletion." />
            <CardBody className="space-y-3">
              <Button variant="secondary" loading={exportData.isPending} onClick={() => exportData.mutate()}><Download /> Export all data</Button>
              <p className="text-[0.75rem] text-muted-foreground">{h.exported_at ? `Last exported ${fmtRelative(h.exported_at)}.` : "Never exported."}</p>
              <div className="border-t pt-3">
                <Button variant="danger" size="sm" onClick={() => setDialog("delete")}><Trash2 /> Delete hospital</Button>
                <p className="mt-1.5 text-[0.75rem] text-muted-foreground">Only after it is suspended and exported in the last 7 days.</p>
              </div>
            </CardBody>
          </Card>
        </div>
      </div>

      <EditDialog h={h} open={dialog === "edit"} onClose={() => setDialog(null)} onSaved={refresh} />
      <SuspendDialog h={h} open={dialog === "suspend"} onClose={() => setDialog(null)} onSaved={refresh} />
      <ResetAdminDialog h={h} open={dialog === "reset"} onClose={() => setDialog(null)} onDone={(s) => { setSecret(s); refresh(); }} />
      <SupportDialog h={h} open={dialog === "support"} onClose={() => setDialog(null)} />
      <DeleteDialog h={h} open={dialog === "delete"} onClose={() => setDialog(null)} />
      <OneTimeSecret open={!!secret} title="Temporary password" who={secret?.email ?? ""} secret={secret?.password ?? ""} onClose={() => setSecret(null)} />
    </div>
  );
}

function Num({ label, v }: { label: string; v: number }) {
  return <div><div className="text-xs text-muted-foreground">{label}</div><div className="mt-0.5 text-lg font-semibold num">{fmtNum(v)}</div></div>;
}

type DlgProps = { h: Hospital; open: boolean; onClose: () => void };

function Simple({ open, onClose, title, icon, description, children, action }: { open: boolean; onClose: () => void; title: string; icon: ReactNode; description?: ReactNode; children: ReactNode; action: ReactNode }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={title} icon={icon} description={description} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button>{action}</>}>
        <div className="space-y-4">{children}</div>
      </DialogContent>
    </Dialog>
  );
}

function EditDialog({ h, open, onClose, onSaved }: DlgProps & { onSaved: (h: Hospital) => void }) {
  const pick = () => ({ name: h.name, kind: h.kind, contact_name: h.contact_name ?? "", contact_email: h.contact_email ?? "", contact_phone: h.contact_phone ?? "", city: h.city ?? "", country: h.country ?? "", notes: h.notes ?? "", domain: h.domain ?? "", subscription_start: h.subscription_start ?? "", subscription_end: h.subscription_end ?? "" });
  const [f, setF] = useState(pick);
  useEffect(() => { if (open) setF(pick()); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = useMutation({
    mutationFn: () => {
      const { subscription_start, subscription_end, ...rest } = f;
      const period = subscription_start || subscription_end ? { subscription_start: subscription_start || null, subscription_end: subscription_end || null } : { clear_subscription: true };
      return api<Hospital>(`/api/platform/hospitals/${h.id}`, { method: "PATCH", body: { ...rest, ...period } });
    },
    onSuccess: (fresh) => { onSaved(fresh); toast.success("Saved"); onClose(); },
    onError: err("Could not save"),
  });
  const bind = (k: keyof ReturnType<typeof pick>) => ({ value: f[k], onChange: (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value })) });
  return (
    <Simple open={open} onClose={onClose} title={`Edit ${h.name}`} icon={<Pencil />} action={<Button disabled={!f.name.trim()} loading={save.isPending} onClick={() => save.mutate()}>Save</Button>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" className="sm:col-span-2"><Input {...bind("name")} /></Field>
        <Field label="Web address" className="sm:col-span-2" hint="Hosted installs: the hospital's own address (e.g. records.cityhospital.in), pointed at this server. Staff then sign in there without a hospital code. Leave blank to use only <code>.your-domain."><Input placeholder="records.cityhospital.in" {...bind("domain")} /></Field>
        <Field label="Kind"><Select value={f.kind} onValueChange={(v) => setF((p) => ({ ...p, kind: v }))} options={Object.entries(KIND_LABEL).map(([value, label]) => ({ value, label }))} /></Field>
        <Field label="Contact person"><Input {...bind("contact_name")} /></Field>
        <Field label="Contact email"><Input type="email" {...bind("contact_email")} /></Field>
        <Field label="Contact phone"><Input {...bind("contact_phone")} /></Field>
        <Field label="City"><Input {...bind("city")} /></Field>
        <Field label="Country"><Input {...bind("country")} /></Field>
        <Field label="Subscription from"><Input type="date" {...bind("subscription_start")} /></Field>
        <Field label="Subscription until" hint="Shown to the hospital. Nothing changes when it ends."><Input type="date" {...bind("subscription_end")} /></Field>
        <Field label="Notes" className="sm:col-span-2" hint="Only the console sees these."><Textarea rows={3} {...bind("notes")} /></Field>
      </div>
    </Simple>
  );
}

function SuspendDialog({ h, open, onClose, onSaved }: DlgProps & { onSaved: (h: Hospital) => void }) {
  const [reason, setReason] = useState("");
  useEffect(() => { if (open) setReason(""); }, [open]);
  const go = useMutation({
    mutationFn: () => api<Hospital>(`/api/platform/hospitals/${h.id}/suspend`, { method: "POST", body: { reason } }),
    onSuccess: (fresh) => { onSaved(fresh); toast.success(`${h.name} suspended`); onClose(); },
    onError: err("Could not suspend"),
  });
  return (
    <Simple open={open} onClose={onClose} title={`Suspend ${h.name}?`} icon={<Ban />} description="Everyone at the hospital is signed out and cannot sign in until you reactivate it. No data is removed."
      action={<Button variant="danger" disabled={reason.trim().length < 3} loading={go.isPending} onClick={() => go.mutate()}>Suspend</Button>}>
      <Field label="Reason" hint="Kept in the console's activity log."><Input autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Payment overdue" /></Field>
    </Simple>
  );
}

function ResetAdminDialog({ h, open, onClose, onDone }: DlgProps & { onDone: (s: { email: string; password: string }) => void }) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  useEffect(() => { if (open) { setEmail(""); setName(""); } }, [open]);
  const go = useMutation({
    mutationFn: () => api<{ email: string; temporary_password: string; created: boolean }>(`/api/platform/hospitals/${h.id}/reset-admin`, { method: "POST", body: { email: email.trim() || null, full_name: name.trim() || null } }),
    onSuccess: (r) => { toast.success(r.created ? "Administrator added" : "Administrator's access reset"); onClose(); onDone({ email: r.email, password: r.temporary_password }); },
    onError: err("Could not reset"),
  });
  return (
    <Simple open={open} onClose={onClose} title="Reset or add administrator" icon={<KeyRound />}
      description="Leave the email empty to reset the hospital's first administrator. An email that has no account yet creates a new administrator. Their password and two-step sign-in are reset and all their sessions end."
      action={<Button loading={go.isPending} onClick={() => go.mutate()}>Reset access</Button>}>
      <Field label="Email (optional)"><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
      <Field label="Name (for a new administrator)"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
    </Simple>
  );
}

function SupportDialog({ h, open, onClose }: DlgProps) {
  const [reason, setReason] = useState("");
  const [minutes, setMinutes] = useState("60");
  useEffect(() => { if (open) setReason(""); }, [open]);
  const go = useMutation({
    mutationFn: () => api<{ expires_at: string; open: string }>(`/api/platform/hospitals/${h.id}/support`, { method: "POST", body: { reason, minutes: Number(minutes) } }),
    onSuccess: (r) => {
      onClose();
      // Opened from a click on the toast so pop-up blockers let it through.
      toast.success(`Support access until ${fmtDateTime(r.expires_at)}`, { duration: 20_000, action: { label: "Open hospital", onClick: () => window.open(r.open, "_blank", "noopener") } });
    },
    onError: err("Could not open a support session"),
  });
  return (
    <Simple open={open} onClose={onClose} title={`Open ${h.name} as support`} icon={<LifeBuoy />}
      description="Opens the hospital's app in a new tab as MED-AI support, with administrator rights, for a limited time. The hospital sees this in its own audit log, with your reason."
      action={<Button disabled={reason.trim().length < 10} loading={go.isPending} onClick={() => go.mutate()}>Open</Button>}>
      <Field label="Reason" hint="At least 10 characters. The hospital can read it."><Textarea autoFocus rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ticket 1432: reports not reaching the doctor's inbox" /></Field>
      <Field label="For"><Select value={minutes} onValueChange={setMinutes} options={[{ value: "15", label: "15 minutes" }, { value: "30", label: "30 minutes" }, { value: "60", label: "1 hour" }, { value: "120", label: "2 hours" }, { value: "240", label: "4 hours" }]} /></Field>
    </Simple>
  );
}

function DeleteDialog({ h, open, onClose }: DlgProps) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [code, setCode] = useState("");
  useEffect(() => { if (open) setCode(""); }, [open]);
  const go = useMutation({
    mutationFn: () => api(`/api/platform/hospitals/${h.id}`, { method: "DELETE", body: { confirm_code: code } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["platform"] }); toast.success(`${h.name} and all its data were deleted`); navigate("/platform/hospitals"); },
    onError: err("Could not delete"),
  });
  return (
    <Simple open={open} onClose={onClose} title={`Delete ${h.name}?`} icon={<Trash2 />}
      description="Permanently removes every patient, document, user and setting of this hospital. This cannot be undone."
      action={<Button variant="danger" disabled={code.trim().toUpperCase() !== h.code.toUpperCase()} loading={go.isPending} onClick={() => go.mutate()}>Delete for ever</Button>}>
      <ul className="list-disc space-y-1 pl-5 text-[0.8rem] text-muted-foreground">
        <li className={h.status === "suspended" ? "text-success" : ""}>Suspended {h.status === "suspended" ? "✓" : "— not yet"}</li>
        <li className={h.exported_at ? "text-success" : ""}>Exported in the last 7 days {h.exported_at ? `(${fmtRelative(h.exported_at)})` : "— not yet"}</li>
      </ul>
      <Field label={<>Type <span className="font-mono">{h.code}</span> to confirm</>}><Input className="font-mono uppercase" value={code} onChange={(e) => setCode(e.target.value)} /></Field>
    </Simple>
  );
}
