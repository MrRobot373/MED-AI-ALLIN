import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BedDouble, Copy, FolderInput, KeyRound, Mail, Network, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { useMe } from "@/api/hooks";
import { Badge, Button, Dialog, DialogContent, EmptyState, Field, Input, Select, SwitchRow } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { hasModule } from "@/lib/modules";
import { fmtRelative } from "@/lib/utils";
import { SaveBar, SettingsCard } from "../parts";
import type { useSection } from "../useSection";

type FeedState = { received?: number; failed?: number; last_received?: string; last_error?: string; last_error_at?: string };
type FeedStatus = {
  feeds: Record<string, FeedState>;
  listeners: Record<string, { state: string; port: number | null; error: string | null }>;
  listeners_allowed: boolean;
  folders: { name: string; enabled: boolean; location: string; path: string }[];
  email: { pending: number; failed: { recording_id: string; at: string; error: string | null }[] };
};
type Bed = { id: string; bed: string; unit: string; label: string; patient_id: string | null; silent: boolean | null };

const lines = (v: string) => v.split(/[\s,]+/).map((x) => x.trim()).filter(Boolean);

function Counts({ s }: { s?: FeedState }) {
  if (!s) return <span className="text-muted-foreground">Nothing received yet</span>;
  return (
    <span className="text-muted-foreground">
      {s.received ?? 0} received{s.last_received ? ` (last ${fmtRelative(s.last_received)})` : ""} · {s.failed ?? 0} refused
      {s.last_error && <span className="block text-danger-foreground">Last problem{s.last_error_at ? ` ${fmtRelative(s.last_error_at)}` : ""}: {s.last_error}</span>}
    </span>
  );
}

function ListenerBadge({ l }: { l?: { state: string; port: number | null; error: string | null } }) {
  if (!l) return <Badge>Starting…</Badge>;
  if (l.state === "listening") return <Badge tone="success">Listening on port {l.port}</Badge>;
  if (l.state === "error") return <Badge tone="danger">{l.error}</Badge>;
  return <Badge>{l.state === "off" ? "Off" : l.state}</Badge>;
}

/** Settings → ECG, M7b: alert e-mails, machine feeds (folders, DICOM, HL7) and Live Assist beds. */
export function EcgFeedsSection({ s }: { s: ReturnType<typeof useSection> }) {
  const { data: me } = useMe();
  const { data: st } = useQuery({ queryKey: ["ecg-feeds"], queryFn: () => api<FeedStatus>("/api/ecg/feeds"), refetchInterval: 10_000 });
  if (!s.server) return null;
  const d = s.draft;
  const folders: { name: string; enabled: boolean; location: string }[] = d.folder_feeds ?? [];
  const setFolder = (i: number, patch: Record<string, unknown>) => s.set({ folder_feeds: folders.map((f, j) => (j === i ? { ...f, ...patch } : f)) });
  const dicom = d.dicom ?? {};
  const hl7 = d.hl7 ?? {};
  const bar = <SaveBar dirty={s.dirty} saving={s.saving} onSave={s.save} onReset={s.reset} />;
  return (
    <>
      <SettingsCard title={<span className="flex items-center gap-2"><Mail className="size-4 text-primary" /> Alert e-mails</span>}
        description="Each ECG alert is also e-mailed to a ward or on-call address. The e-mail carries no patient name or number — only the ECG number, location, reason and a link — so it is safe on a pager gateway. Needs Settings → E-mail."
        footer={bar}>
        <div className="space-y-3">
          <SwitchRow label="E-mail each alert" checked={!!d.email_alerts} onCheckedChange={(v) => s.set({ email_alerts: v })} />
          <Field label="Send to" hint="One or more addresses, separated by commas.">
            <Input value={(d.email_to ?? []).join(", ")} onChange={(e) => s.set({ email_to: lines(e.target.value) })} placeholder="ccu-oncall@hospital.example" data-testid="ecg-email-to" />
          </Field>
          {st && (st.email.pending > 0 || st.email.failed.length > 0) && (
            <p className="text-[0.8rem] text-muted-foreground">{st.email.pending} waiting to be sent{st.email.failed.length ? ` · last failure: ${st.email.failed[0].error}` : ""}</p>
          )}
        </div>
      </SettingsCard>

      <SettingsCard title={<span className="flex items-center gap-2"><FolderInput className="size-4 text-primary" /> Folder feeds</span>}
        description="ECG carts and ECG management systems (MUSE, TraceMaster, SEMA…) export each recording as a file into a shared folder. Finished files are read, analysed and moved to “processed” (or “failed”, with the reason beside them). The patient is found by the MRN in the file."
        footer={bar}>
        <div className="space-y-2">
          {folders.length === 0 && <EmptyState compact icon={<FolderInput />} title="No folder feeds" description="Add one for each cart or export folder." />}
          {folders.map((f, i) => {
            const path = st?.folders.find((x) => x.name === f.name)?.path;
            return (
              <div key={i} className="rounded-md border p-3 text-[0.85rem]">
                <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto_auto] sm:items-end">
                  <Field label="Feed name"><Input value={f.name} onChange={(e) => setFolder(i, { name: e.target.value })} placeholder="ECG room 1" data-testid={`feed-name-${i}`} /></Field>
                  <Field label="Location on the report"><Input value={f.location} onChange={(e) => setFolder(i, { location: e.target.value })} placeholder="ECG room 1" /></Field>
                  <SwitchRow label="On" checked={f.enabled} onCheckedChange={(v) => setFolder(i, { enabled: v })} />
                  <Button size="icon" variant="danger-ghost" aria-label="Remove feed" onClick={() => s.set({ folder_feeds: folders.filter((_, j) => j !== i) })}><Trash2 /></Button>
                </div>
                {path ? (
                  <div className="mt-2 flex items-center gap-2 text-[0.75rem]"><code className="truncate rounded bg-muted px-1.5 py-0.5">{path}</code>
                    <Button size="xs" variant="ghost" onClick={() => { navigator.clipboard?.writeText(path); toast.success("Folder copied"); }}><Copy /> Copy</Button></div>
                ) : <p className="mt-2 text-[0.75rem] text-muted-foreground">Save to create the folder.</p>}
                <div className="mt-1 text-[0.75rem]"><Counts s={st?.feeds[f.name]} /></div>
              </div>
            );
          })}
          <Button size="sm" variant="secondary" onClick={() => s.set({ folder_feeds: [...folders, { name: `Feed ${folders.length + 1}`, enabled: true, location: "" }] })} data-testid="feed-add"><Plus /> Add folder feed</Button>
        </div>
      </SettingsCard>

      <SettingsCard title={<span className="flex items-center gap-2"><Network className="size-4 text-primary" /> DICOM and HL7 receivers</span>}
        description={st && !st.listeners_allowed ? "This server does not open network ports (set by whoever runs it). Use folder feeds or the partner API instead." : "For larger hospitals: carts send ECGs over DICOM, and the hospital system sends patients (ADT) and ECG orders over HL7. Limit senders to known addresses on the hospital network."}
        footer={bar}>
        <div className="space-y-4 text-[0.85rem]">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2"><span className="font-medium">DICOM receiver (12-lead, general and ambulatory ECG)</span><ListenerBadge l={st?.listeners.dicom} /></div>
            <SwitchRow label="Receive ECGs over DICOM" checked={!!dicom.enabled} onCheckedChange={(v) => s.set({ dicom: { ...dicom, enabled: v } })} />
            <div className="grid gap-2 sm:grid-cols-3">
              <Field label="AE title"><Input value={dicom.ae_title ?? "MEDAI"} onChange={(e) => s.set({ dicom: { ...dicom, ae_title: e.target.value.toUpperCase() } })} /></Field>
              <Field label="Port"><Input type="number" value={dicom.port ?? 11112} onChange={(e) => s.set({ dicom: { ...dicom, port: Number(e.target.value) } })} /></Field>
              <Field label="Location on the report"><Input value={dicom.location ?? ""} onChange={(e) => s.set({ dicom: { ...dicom, location: e.target.value } })} /></Field>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <Field label="Only these machines (AE titles)" hint="Blank: any machine."><Input value={(dicom.allowed_ae_titles ?? []).join(", ")} onChange={(e) => s.set({ dicom: { ...dicom, allowed_ae_titles: lines(e.target.value) } })} placeholder="GE_MAC5500, MUSE" /></Field>
              <Field label="Only these addresses" hint="IP addresses or networks. Blank: any."><Input value={(dicom.allowed_hosts ?? []).join(", ")} onChange={(e) => s.set({ dicom: { ...dicom, allowed_hosts: lines(e.target.value) } })} placeholder="10.20.0.0/16" /></Field>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <SwitchRow label="Encrypted (DICOM TLS)" description="Uses the server's certificate (ECG_TLS_CERT, ECG_TLS_KEY). The usual port is 2762." checked={!!dicom.tls} onCheckedChange={(v) => s.set({ dicom: { ...dicom, tls: v } })} />
              <SwitchRow label="Only machines with a certificate" description="Signed by ECG_TLS_CA." checked={!!dicom.require_client_cert} disabled={!dicom.tls} onCheckedChange={(v) => s.set({ dicom: { ...dicom, require_client_cert: v } })} />
            </div>
            {Object.entries(st?.feeds ?? {}).filter(([k]) => k.startsWith("DICOM ")).map(([k, v]) => <div key={k} className="text-[0.75rem]"><span className="font-medium">{k.slice(6)}:</span> <Counts s={v} /></div>)}
          </div>
          <div className="space-y-2 border-t pt-3">
            <div className="flex items-center justify-between gap-2"><span className="font-medium">HL7 listener (MLLP): ADT A01/A04/A08/A28/A31/A40, ORM O01, OMG O19</span><ListenerBadge l={st?.listeners.hl7} /></div>
            <SwitchRow label="Receive patients and ECG orders over HL7" checked={!!hl7.enabled} onCheckedChange={(v) => s.set({ hl7: { ...hl7, enabled: v } })} />
            <div className="grid gap-2 sm:grid-cols-[8rem_1fr]">
              <Field label="Port"><Input type="number" value={hl7.port ?? 2576} onChange={(e) => s.set({ hl7: { ...hl7, port: Number(e.target.value) } })} /></Field>
              <Field label="Only these addresses" hint="The interface engine's address. Blank: any."><Input value={(hl7.allowed_hosts ?? []).join(", ")} onChange={(e) => s.set({ hl7: { ...hl7, allowed_hosts: lines(e.target.value) } })} /></Field>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <SwitchRow label="Encrypted (MLLP over TLS)" description="Uses the server's certificate (ECG_TLS_CERT, ECG_TLS_KEY)." checked={!!hl7.tls} onCheckedChange={(v) => s.set({ hl7: { ...hl7, tls: v } })} />
              <SwitchRow label="Only systems with a certificate" description="Signed by ECG_TLS_CA." checked={!!hl7.require_client_cert} disabled={!hl7.tls} onCheckedChange={(v) => s.set({ hl7: { ...hl7, require_client_cert: v } })} />
            </div>
            <div className="text-[0.75rem]"><Counts s={st?.feeds["HIS (HL7)"]} /></div>
            <p className="text-[0.75rem] text-muted-foreground">Without a network port, an interface engine can post the same messages over HTTPS with an API key (Settings → Integrations, permissions “ecg:upload” and “hl7:send”).</p>
          </div>
        </div>
      </SettingsCard>

      {hasModule(me, "ecg_live") && <LiveBeds silent={!!d.live_silent} setSilent={(v) => s.set({ live_silent: v })} bar={bar} />}
    </>
  );
}

function LiveBeds({ silent, setSilent, bar }: { silent: boolean; setSilent: (v: boolean) => void; bar: React.ReactNode }) {
  const qc = useQueryClient();
  const { data: beds } = useQuery({ queryKey: ["ecg-live-beds"], queryFn: () => api<Bed[]>("/api/ecg/live/beds") });
  const [form, setForm] = useState({ bed: "", unit: "ICU", label: "" });
  const [key, setKey] = useState<{ bed: string; key: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (id: string, fn: () => Promise<unknown>) => {
    setBusy(id);
    try { await fn(); qc.invalidateQueries({ queryKey: ["ecg-live-beds"] }); qc.invalidateQueries({ queryKey: ["ecg-live-board"] }); }
    catch (e) { toast.error(e instanceof ApiError ? e.message : "Something went wrong"); }
    finally { setBusy(null); }
  };
  return (
    <SettingsCard title={<span className="flex items-center gap-2"><BedDouble className="size-4 text-primary" /> Live Assist beds</span>}
      description="Each bed's monitor gateway streams its ECG with the bed's own device key. Flags are advisory and never replace, delay or silence the monitor's alarms."
      footer={bar}>
      <div className="space-y-3 text-[0.85rem]">
        <SwitchRow label="Silent mode for the hospital" description="Flags are recorded but shown only to the people who manage Live Assist, until your silent-mode study is done. A bed can follow this or be set on its own."
          checked={silent} onCheckedChange={setSilent} />
        <ul className="divide-y rounded-md border">
          {(beds ?? []).map((b) => (
            <li key={b.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
              <div className="min-w-0 flex-1"><span className="font-medium">{b.bed}</span> <Badge>{b.unit}</Badge> <span className="text-muted-foreground">{b.label}</span></div>
              <div className="w-48"><Select value={b.silent === null ? "site" : b.silent ? "silent" : "shown"} onValueChange={(v) => run(b.id, () => api(`/api/ecg/live/beds/${b.id}`, { method: "PATCH", body: { silent: v === "site" ? null : v === "silent" } }))}
                options={[{ value: "site", label: "Follows the hospital" }, { value: "silent", label: "Silent" }, { value: "shown", label: "Flags shown" }]} /></div>
              <Button size="sm" variant="ghost" loading={busy === `k${b.id}`} onClick={() => run(`k${b.id}`, async () => setKey({ bed: b.bed, key: (await api<{ device_key: string }>(`/api/ecg/live/beds/${b.id}/key`, { method: "POST" })).device_key }))}><KeyRound /> New key</Button>
              <Button size="icon" variant="danger-ghost" aria-label={`Remove ${b.bed}`} loading={busy === `d${b.id}`} onClick={() => run(`d${b.id}`, () => api(`/api/ecg/live/beds/${b.id}`, { method: "DELETE" }))}><Trash2 /></Button>
            </li>
          ))}
          {!beds?.length && <li className="px-3 py-3 text-muted-foreground">No beds yet.</li>}
        </ul>
        <div className="grid gap-2 sm:grid-cols-[8rem_8rem_1fr_auto] sm:items-end">
          <Field label="Bed"><Input value={form.bed} onChange={(e) => setForm({ ...form, bed: e.target.value })} placeholder="ICU-4" data-testid="live-bed" /></Field>
          <Field label="Unit"><Select value={form.unit} onValueChange={(v) => setForm({ ...form, unit: v })} options={["OT", "ICU", "ER", "WARD"].map((u) => ({ value: u, label: u }))} /></Field>
          <Field label="Label"><Input value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder="Bed 4, near the window" /></Field>
          <Button variant="secondary" disabled={!form.bed.trim()} loading={busy === "add"} data-testid="live-bed-add"
            onClick={() => run("add", async () => { const r = await api<Bed & { device_key: string }>("/api/ecg/live/beds", { method: "POST", body: form }); setKey({ bed: r.bed, key: r.device_key }); setForm({ bed: "", unit: form.unit, label: "" }); })}><Plus /> Add bed</Button>
        </div>
      </div>
      <Dialog open={!!key} onOpenChange={(o) => !o && setKey(null)}>
        <DialogContent title={`Device key for ${key?.bed}`} description="Put this key in the monitor gateway of this bed. It is shown only now; MED-AI keeps only a fingerprint of it."
          footer={<Button onClick={() => setKey(null)}>Done</Button>}>
          <div className="flex items-center gap-2"><code className="flex-1 break-all rounded bg-muted px-2 py-1.5 text-[0.8rem]" data-testid="live-device-key">{key?.key}</code>
            <Button size="sm" variant="secondary" onClick={() => { navigator.clipboard?.writeText(key?.key ?? ""); toast.success("Key copied"); }}><Copy /> Copy</Button></div>
        </DialogContent>
      </Dialog>
    </SettingsCard>
  );
}
