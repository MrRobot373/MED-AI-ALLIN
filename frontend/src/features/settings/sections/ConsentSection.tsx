import { FileSignature, Mic, PenLine, Printer, ScanLine, ShieldCheck } from "lucide-react";
import type { ConsentMethod } from "@/api/types";
import { Field, SwitchRow, Textarea } from "@/components/ui";
import { cn } from "@/lib/utils";
import { SaveBar, SettingsCard, NumberField } from "../parts";
import { useSection } from "../useSection";

const METHODS: { value: ConsentMethod; label: string; hint: string; icon: typeof PenLine }[] = [
  { value: "signature", label: "Sign on screen", hint: "The patient signs with a finger on a tablet or the desk screen.", icon: PenLine },
  { value: "paper", label: "Paper form", hint: "Print the form, have it signed, attach the scan or a photo.", icon: ScanLine },
  { value: "verbal", label: "Spoken", hint: "The patient says yes; a witness is named.", icon: Mic },
];

export function ConsentSection() {
  const s = useSection("consent");
  if (!s.server) return null;
  const methods: ConsentMethod[] = s.draft.methods ?? [];
  const toggle = (m: ConsentMethod) => s.set({ methods: methods.includes(m) ? methods.filter((x) => x !== m) : [...methods, m] });
  return (
    <div className="space-y-[var(--gap)]">
      <SettingsCard
        title={<span className="flex items-center gap-2"><ShieldCheck className="size-4 text-primary" /> When to ask</span>}
        description="Patients are asked two things: whether the hospital may keep and use their records, and whether AI may help with their care."
        footer={<SaveBar dirty={s.dirty} saving={s.saving} onSave={s.save} onReset={s.reset} />}
      >
        <div className="space-y-3">
          <SwitchRow label="Ask at registration" description="After a new patient is registered, the consent form opens." checked={!!s.draft.ask_at_registration} onCheckedChange={(v) => s.set({ ask_at_registration: v })} />
          <SwitchRow
            label="AI needs the patient's agreement"
            description="AI briefs, checks, summaries and questions about a patient are refused until the patient has agreed. AI also does not read the scanned reports of such a patient."
            checked={!!s.draft.require_for_ai}
            onCheckedChange={(v) => s.set({ require_for_ai: v })}
          />
          <div>
            <div className="mb-2 text-sm font-medium">Ways to record a “yes”</div>
            <div className="grid gap-2 sm:grid-cols-3" data-testid="consent-methods">
              {METHODS.map((m) => (
                <button
                  key={m.value} type="button" onClick={() => toggle(m.value)} aria-pressed={methods.includes(m.value)}
                  className={cn("rounded-xl border p-3 text-left transition-colors", methods.includes(m.value) ? "border-primary/60 bg-primary-soft/40" : "opacity-70 hover:opacity-100")}
                >
                  <div className="flex items-center gap-2 text-sm font-medium"><m.icon className="size-4 text-primary" /> {m.label}</div>
                  <p className="mt-1 text-xs text-muted-foreground">{m.hint}</p>
                </button>
              ))}
            </div>
            {!methods.length && <p className="mt-2 text-xs text-danger">Choose at least one way, or nobody can record a “yes”.</p>}
          </div>
          {methods.includes("verbal") && (
            <SwitchRow label="A spoken “yes” needs a witness" checked={!!s.draft.witness_for_verbal} onCheckedChange={(v) => s.set({ witness_for_verbal: v })} />
          )}
          <Field label="Consent valid for" htmlFor="consent-valid-days" hint="After this many days the patient is asked again, and AI treats them as not asked until they answer. 0: never expires.">
            <NumberField id="consent-valid-days" value={Number(s.draft.valid_days ?? 0)} min={0} max={3650} suffix="days" onChange={(v) => s.set({ valid_days: v })} />
          </Field>
          <p className="text-xs text-muted-foreground">A patient who does not agree, or withdraws, can always be noted, whichever ways are chosen. OTP by text message will come with messaging.</p>
        </div>
      </SettingsCard>
      <SettingsCard
        title={<span className="flex items-center gap-2"><FileSignature className="size-4 text-primary" /> What the patient agrees to</span>}
        description="Shown on screen and printed on the form. Each answer keeps the words as they were when the patient answered."
        footer={<SaveBar dirty={s.dirty} saving={s.saving} onSave={s.save} onReset={s.reset} />}
      >
        <div className="space-y-4">
          <Field label="Use of records"><Textarea rows={3} maxLength={2000} value={s.draft.records_wording ?? ""} onChange={(e) => s.set({ records_wording: e.target.value })} /></Field>
          <Field label="AI help"><Textarea rows={3} maxLength={2000} value={s.draft.ai_wording ?? ""} onChange={(e) => s.set({ ai_wording: e.target.value })} data-testid="ai-wording" /></Field>
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Printer className="size-3.5" /> The printed form uses your letterhead (Settings → Letterhead &amp; print).</p>
        </div>
      </SettingsCard>
    </div>
  );
}
