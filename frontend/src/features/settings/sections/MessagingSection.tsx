import { useQuery } from "@tanstack/react-query";
import { MessageSquareText, Send } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge, Button, Field, Input, Select, SwitchRow, Textarea } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { fmtRelative } from "@/lib/utils";
import { NumberField, SaveBar, SecretField, SettingsCard } from "../parts";
import { useSection } from "../useSection";

interface OutboxRow { id: string; event: string; to: string; text: string; status: string; attempts: number; error: string | null; created_at: string; sent_at: string | null }
const EVENT_LABEL: Record<string, string> = { appointment_reminder: "Appointment reminder", token_called: "Token called", test: "Test" };
const STATUS_TONE: Record<string, "success" | "warning" | "danger" | "neutral"> = { sent: "success", logged: "neutral", pending: "warning", failed: "danger" };

/** SMS / WhatsApp to patients through the hospital's own provider: reminders and "your token is called". */
export function MessagingSection() {
  const s = useSection("messaging");
  const [to, setTo] = useState("");
  const [testing, setTesting] = useState(false);
  const outbox = useQuery({ queryKey: ["messaging-outbox"], queryFn: () => api<OutboxRow[]>("/api/settings/messaging/outbox?limit=30") });
  if (!s.server) return null;
  const d = s.draft;
  const templates = (d.templates ?? {}) as Record<string, { text: string; template_id: string }>;
  const setTemplate = (key: string, patch: Partial<{ text: string; template_id: string }>) =>
    s.set({ templates: { ...templates, [key]: { ...templates[key], ...patch } } });
  const test = async () => {
    setTesting(true);
    try {
      const { has_auth_value: _h, auth_value_preview: _p, ...rest } = d;
      const overrides: Record<string, unknown> = { ...rest };
      if (s.secrets.auth_value) overrides.auth_value = s.secrets.auth_value;
      const r = await api<{ ok: boolean; error?: string; logged_only?: boolean }>("/api/settings/messaging/test", { method: "POST", body: { to, overrides } });
      if (r.ok) toast.success(r.logged_only ? "Test written to the outbox only (provider: log)" : `Test message sent to ${to}`); else toast.error(r.error ?? "Could not send");
      void outbox.refetch();
    } catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not send"); }
    finally { setTesting(false); }
  };
  return (
    <div className="space-y-[var(--gap)]">
      <SettingsCard title={<span className="flex items-center gap-2"><MessageSquareText className="size-4 text-primary" /> SMS and WhatsApp</span>}
        description="Messages to patients through your own provider (MSG91, Gupshup, Twilio, a WhatsApp Business provider…). Patients who asked not to get messages, and patients without a mobile number, are skipped. In India, use DLT-approved templates and your registered sender header."
        footer={<SaveBar dirty={s.dirty} saving={s.saving} onSave={s.save} onReset={s.reset} />}>
        <div className="space-y-3">
          <SwitchRow label="Send messages to patients" description="Off: nothing is sent, whatever other settings say." checked={!!d.enabled} onCheckedChange={(v) => s.set({ enabled: v })} />
          <div className="grid gap-3 sm:grid-cols-2">
            <SwitchRow label="Appointment reminders" description="The day before, from the hour below." checked={!!d.appointment_reminders} onCheckedChange={(v) => s.set({ appointment_reminders: v })} />
            <SwitchRow label="“Your token is called”" description="When the doctor or desk calls the token." checked={!!d.token_called} onCheckedChange={(v) => s.set({ token_called: v })} />
          </div>
          <div className="grid gap-3 sm:grid-cols-[12rem_8rem_1fr]">
            <Field label="Provider"><Select value={d.provider ?? "log"} onValueChange={(v) => s.set({ provider: v })}
              options={[{ value: "log", label: "Outbox only (try it out)" }, { value: "http", label: "HTTP API" }]} /></Field>
            <Field label="Reminder hour"><NumberField value={d.reminder_hour ?? 18} onChange={(x) => s.set({ reminder_hour: x })} min={6} max={22} /></Field>
            <Field label="Hospital phone in messages"><Input value={d.hospital_phone ?? ""} onChange={(e) => s.set({ hospital_phone: e.target.value })} placeholder="020 1234 5678" /></Field>
          </div>
          {d.provider === "http" && (
            <>
              <Field label="Provider address"><Input value={d.url ?? ""} onChange={(e) => s.set({ url: e.target.value })} placeholder="https://api.provider.example/v1/send" /></Field>
              <div className="grid gap-3 sm:grid-cols-[12rem_1fr_10rem]">
                <Field label="Key header"><Input value={d.auth_header ?? "Authorization"} onChange={(e) => s.set({ auth_header: e.target.value })} /></Field>
                <Field label="Key"><SecretField has={!!d.has_auth_value} preview={d.auth_value_preview} value={s.secrets.auth_value} onChange={(v) => s.setSecret("auth_value", v)} placeholder="Bearer … or the provider's auth key" /></Field>
                <Field label="Sender (DLT header)"><Input value={d.sender ?? ""} onChange={(e) => s.set({ sender: e.target.value })} placeholder="MEDAIH" /></Field>
              </div>
              <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
                <Field label="Body as"><Select value={d.content_type ?? "json"} onValueChange={(v) => s.set({ content_type: v })} options={[{ value: "json", label: "JSON" }, { value: "form", label: "Form fields" }]} /></Field>
                <Field label="Request body" hint="{to} {text} {template_id} {sender} are filled in. For form fields, write the fields as a JSON object."><Textarea rows={3} className="font-mono text-[0.78rem]" value={d.body_template ?? ""} onChange={(e) => s.set({ body_template: e.target.value })} /></Field>
              </div>
            </>
          )}
          <div className="space-y-2 border-t pt-3">
            {Object.keys(EVENT_LABEL).map((key) => (
              <div key={key} className="grid gap-2 sm:grid-cols-[1fr_10rem]">
                <Field label={EVENT_LABEL[key]} hint={key === "appointment_reminder" ? "{hospital} {date} {time} {doctor} {patient} {phone}" : key === "token_called" ? "{hospital} {token} {room} {doctor}" : "{hospital}"}>
                  <Input value={templates[key]?.text ?? ""} onChange={(e) => setTemplate(key, { text: e.target.value })} />
                </Field>
                <Field label="DLT template ID"><Input value={templates[key]?.template_id ?? ""} onChange={(e) => setTemplate(key, { template_id: e.target.value })} /></Field>
              </div>
            ))}
          </div>
          <div className="flex items-end gap-2 border-t pt-3">
            <Field label="Send a test to" className="flex-1"><Input value={to} onChange={(e) => setTo(e.target.value)} placeholder="98xxxxxxxx" inputMode="tel" /></Field>
            <Button variant="secondary" loading={testing} disabled={to.replace(/\D/g, "").length < 10} onClick={test}><Send /> Send test</Button>
          </div>
        </div>
      </SettingsCard>
      <SettingsCard title="Outbox" description="The last messages. Numbers show their last four digits only.">
        {!outbox.data?.length ? <p className="text-sm text-muted-foreground">No messages yet.</p> : (
          <ul className="divide-y text-sm">
            {outbox.data.map((m) => (
              <li key={m.id} className="flex items-start gap-3 py-2">
                <Badge tone={STATUS_TONE[m.status] ?? "neutral"} className="capitalize">{m.status}</Badge>
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{EVENT_LABEL[m.event] ?? m.event} · {m.to}</div>
                  <div className="truncate text-muted-foreground">{m.text}</div>
                  {m.error && <div className="text-[0.75rem] text-danger-foreground">{m.error}</div>}
                </div>
                <span className="shrink-0 text-xs text-muted-foreground">{fmtRelative(m.sent_at ?? m.created_at)}</span>
              </li>
            ))}
          </ul>
        )}
      </SettingsCard>
    </div>
  );
}
