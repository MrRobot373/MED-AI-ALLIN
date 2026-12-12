import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, FileUp, Gauge, Power } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import type { EcgSiteConfig } from "@/api/types";
import { Badge, Button, Checkbox, EmptyState, Field, Select, SwitchRow } from "@/components/ui";
import { useEcgMeta } from "@/features/ecg/ecgMeta";
import { api, ApiError } from "@/lib/api";
import { fmtRelative } from "@/lib/utils";
import { SaveBar, SettingsCard } from "../parts";
import { EcgFeedsSection } from "./EcgFeedsSection";
import { useSection } from "../useSection";

const KEY = ["ecg-site-configs"];
const AF_LABEL: Record<string, string> = {
  balanced: "Balanced — the model's own setting",
  screening: "Screening — catches more AF, more false alarms",
};

/** ECG settings (M8.5): when an ECG raises an alert, signing rules, the AF setting and the hospital's thresholds. */
export function EcgSection() {
  const s = useSection("ecg");
  const { data: meta } = useEcgMeta();
  const levels: string[] = s.draft.alert_levels ?? ["critical"];
  const toggle = (lvl: string, on: boolean) => s.set({ alert_levels: on ? [...new Set([...levels, lvl])] : levels.filter((x) => x !== lvl) });
  return (
    <div className="space-y-[var(--gap)]">
      {s.server && (
        <SettingsCard title={<span className="flex items-center gap-2"><Activity className="size-4 text-primary" /> Reading ECGs</span>}
          description="The engine pre-reads every ECG on this server in seconds. A cardiologist confirms every report before it reaches the record."
          footer={<SaveBar dirty={s.dirty} saving={s.saving} onSave={s.save} onReset={s.reset} />}>
          <div className="space-y-3">
            <Field label="Raise an alert for" hint="Shown in the inbox of the cardiology team and the doctors until someone acknowledges it. It never replaces your critical-result procedure.">
              <div className="flex flex-wrap gap-4 pt-1">
                {(["critical", "urgent"] as const).map((l) => (
                  <label key={l} className="flex items-center gap-2 text-[0.85rem]"><Checkbox checked={levels.includes(l)} onCheckedChange={(v) => toggle(l, !!v)} data-testid={`ecg-alert-${l}`} />{l === "critical" ? "Critical ECGs" : "Urgent ECGs"}</label>
                ))}
              </div>
            </Field>
            <SwitchRow label="Decide on every finding before signing" description="The cardiologist accepts or rejects each finding the engine made. Recommended."
              checked={!!s.draft.decide_every_statement} onCheckedChange={(v) => s.set({ decide_every_statement: v })} />
            <Field label="Atrial fibrillation setting" hint="For Holter and rhythm recordings.">
              <Select value={s.draft.af_mode ?? "balanced"} onValueChange={(v) => s.set({ af_mode: v })}
                options={(meta?.af_modes ?? ["balanced"]).map((m) => ({ value: m, label: AF_LABEL[m] ?? m }))} />
            </Field>
          </div>
        </SettingsCard>
      )}
      <SiteThresholds />
      <EcgFeedsSection s={s} />
    </div>
  );
}

function SiteThresholds() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: KEY, queryFn: () => api<{ configs: EcgSiteConfig[]; engine: Record<string, any> }>("/api/ecg/site-configs") });
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (key: string, fn: () => Promise<unknown>, done: string) => {
    setBusy(key);
    try { await fn(); qc.invalidateQueries({ queryKey: KEY }); toast.success(done); }
    catch (e) { toast.error(e instanceof ApiError ? e.message : "Something went wrong"); }
    finally { setBusy(null); }
  };
  const upload = (f: File | undefined) => {
    if (!f) return;
    const form = new FormData();
    form.append("file", f);
    run("upload", () => api("/api/ecg/site-configs", { method: "POST", body: form }), "Thresholds uploaded — switch them on when ready");
  };
  const active = data?.configs.find((c) => c.is_active);
  return (
    <SettingsCard title={<span className="flex items-center gap-2"><Gauge className="size-4 text-primary" /> Your hospital's thresholds</span>}
      description="Optional. Thresholds chosen on your own cardiologists' labelled ECGs and signed off by the cardiology lead. They change when a finding is stated, never the model, and apply to this hospital only."
      footer={<div className="flex w-full items-center gap-2">
        <span className="text-[0.75rem] text-muted-foreground">{data?.engine ? `Engine ${data.engine.version} · models ${data.engine.models_version}` : ""}</span>
        <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />
        {active && <Button size="sm" variant="ghost" className="ml-auto" loading={busy === "off"} onClick={() => run("off", () => api("/api/ecg/site-configs/deactivate", { method: "POST" }), "Back to the model's own thresholds")}><Power /> Use the model's own</Button>}
        <Button size="sm" variant="secondary" className={active ? "" : "ml-auto"} loading={busy === "upload"} onClick={() => file.current?.click()} data-testid="ecg-site-upload"><FileUp /> Upload thresholds</Button>
      </div>}>
      {!data?.configs.length ? (
        <EmptyState compact icon={<Gauge />} title="The model's own thresholds" description="That is right for most hospitals. Your vendor prepares a thresholds file with your cardiology team if you want one." />
      ) : (
        <ul className="divide-y text-[0.85rem]">
          {data.configs.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-2 py-2">
              <div className="min-w-0 flex-1">
                <div className="font-medium">{c.site_id} · version {c.config_version} {c.is_active && <Badge tone="success">In use</Badge>}</div>
                <div className="text-[0.75rem] text-muted-foreground">Signed off by {c.approved_by} on {c.approved_at} · {c.statements} findings · uploaded {fmtRelative(c.created_at)}{c.uploaded_by ? ` by ${c.uploaded_by}` : ""}</div>
              </div>
              {!c.is_active && <Button size="sm" variant="secondary" loading={busy === c.id} onClick={() => run(c.id, () => api(`/api/ecg/site-configs/${c.id}/activate`, { method: "POST" }), "These thresholds are now used for new ECGs")}>Use these</Button>}
            </li>
          ))}
        </ul>
      )}
    </SettingsCard>
  );
}
