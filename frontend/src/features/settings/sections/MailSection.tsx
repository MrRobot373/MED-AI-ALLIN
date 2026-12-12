import { Mail, Send } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button, Field, Input, Select, SwitchRow } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { SaveBar, SecretField, SettingsCard } from "../parts";
import { useSection } from "../useSection";

/** Outgoing e-mail through the hospital's own mail server (used for critical ECG e-mails). */
export function MailSection() {
  const s = useSection("mail");
  const [to, setTo] = useState("");
  const [testing, setTesting] = useState(false);
  if (!s.server) return null;
  const d = s.draft;
  const test = async () => {
    setTesting(true);
    try {
      const overrides: Record<string, unknown> = { host: d.host, port: d.port, security: d.security, username: d.username, sender: d.sender };
      if (s.secrets.password) overrides.password = s.secrets.password;
      const r = await api<{ ok: boolean; error?: string }>("/api/settings/mail/test", { method: "POST", body: { to, overrides } });
      if (r.ok) toast.success(`Test e-mail sent to ${to}`); else toast.error(r.error ?? "Could not send");
    } catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not send"); }
    finally { setTesting(false); }
  };
  return (
    <SettingsCard title={<span className="flex items-center gap-2"><Mail className="size-4 text-primary" /> Outgoing e-mail</span>}
      description="Your hospital's own mail server. Used for critical ECG e-mails to a ward or on-call address. The password is stored encrypted."
      footer={<SaveBar dirty={s.dirty} saving={s.saving} onSave={s.save} onReset={s.reset} />}>
      <div className="space-y-3">
        <SwitchRow label="Send e-mail" description="Off: nothing is e-mailed, whatever other settings say." checked={!!d.enabled} onCheckedChange={(v) => s.set({ enabled: v })} />
        <div className="grid gap-3 sm:grid-cols-[1fr_8rem_10rem]">
          <Field label="Mail server"><Input value={d.host ?? ""} onChange={(e) => s.set({ host: e.target.value })} placeholder="smtp.hospital.example" data-testid="mail-host" /></Field>
          <Field label="Port"><Input type="number" value={d.port ?? 587} onChange={(e) => s.set({ port: Number(e.target.value) })} /></Field>
          <Field label="Security"><Select value={d.security ?? "starttls"} onValueChange={(v) => s.set({ security: v })}
            options={[{ value: "starttls", label: "STARTTLS" }, { value: "ssl", label: "SSL / TLS" }, { value: "none", label: "None (closed network)" }]} /></Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="User name" hint="Blank if the server does not need sign-in."><Input value={d.username ?? ""} autoComplete="off" onChange={(e) => s.set({ username: e.target.value })} /></Field>
          <Field label="Password"><SecretField has={!!d.has_password} preview={d.password_preview} value={s.secrets.password} onChange={(v) => s.setSecret("password", v)} placeholder="Mail password" /></Field>
        </div>
        <Field label="Sender address"><Input value={d.sender ?? ""} onChange={(e) => s.set({ sender: e.target.value })} placeholder="medai@hospital.example" data-testid="mail-sender" /></Field>
        <div className="flex items-end gap-2 border-t pt-3">
          <Field label="Send a test to" className="flex-1"><Input value={to} onChange={(e) => setTo(e.target.value)} placeholder="you@hospital.example" /></Field>
          <Button variant="secondary" loading={testing} disabled={!to.includes("@") || !d.host} onClick={test}><Send /> Send test</Button>
        </div>
      </div>
    </SettingsCard>
  );
}
