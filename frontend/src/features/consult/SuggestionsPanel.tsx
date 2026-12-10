import { useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, Lightbulb, Plus, ShieldOff, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import type { CopilotRun, RxSuggestion, RxSuggestOutput } from "@/api/types";
import { Badge, Button } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import { AIEmpty, Bullets, FindingList, MiniHeading, RunError, RunMeta, SEVERITY_META } from "./parts";

const KIND = { continue: { label: "Continue", tone: "neutral" }, new: { label: "New", tone: "primary" }, change: { label: "Change", tone: "warning" } } as const;

/** "Suggest for this visit" (M3.6). Every line shown has passed the formulary and the safety checks; nothing is
 * added until the doctor clicks, and each add or "not now" is recorded. */
export function SuggestionsPanel({ encounterId, run, onAdd, beforeRun }: {
  encounterId: string; run: CopilotRun<RxSuggestOutput> | null;
  onAdd: (s: RxSuggestion) => void; beforeRun: () => Promise<unknown>;
}) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [deciding, setDeciding] = useState<string | null>(null);
  const [showHeld, setShowHeld] = useState(false);
  const out = run?.status === "draft" || run?.status === "accepted" ? run.output : null;

  const suggest = async () => {
    setBusy(true);
    try {
      await beforeRun();
      const r = await api<CopilotRun<RxSuggestOutput>>(`/api/consultations/${encounterId}/medicine-suggestions`, { method: "POST" });
      if (r.status === "error") toast.error(r.error ?? "Suggestions failed");
      qc.invalidateQueries({ queryKey: ["consultation"] });
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Suggestions failed");
    } finally {
      setBusy(false);
    }
  };

  const decide = async (s: RxSuggestion, decision: "accepted" | "rejected") => {
    if (!run) return;
    setDeciding(s.key);
    try {
      if (decision === "accepted") onAdd(s);
      await api(`/api/ai-runs/${run.id}/suggestions/${s.key}`, { method: "POST", body: { decision } });
      qc.invalidateQueries({ queryKey: ["consultation"] });
      if (decision === "accepted") toast.success(`Added ${s.drug}`, { description: "It is checked again with the rest of the prescription." });
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not save your choice");
    } finally {
      setDeciding(null);
    }
  };

  if (!out) {
    return (
      <>
        <RunError run={run} />
        <AIEmpty busy={busy} title="Suggest for this visit"
          text="Looks at the last prescriptions, today's diagnosis, results and the medicine list, and suggests what to consider. Each suggestion is safety-checked for this patient; nothing is added until you click."
          action={<Button size="sm" onClick={suggest} data-testid="suggest-medicines"><Lightbulb /> Suggest medicines</Button>} />
      </>
    );
  }

  const pending = out.suggestions.filter((s) => !out.decisions[s.key]);
  const decided = out.suggestions.filter((s) => out.decisions[s.key]);
  return (
    <div className="space-y-2.5 rounded-xl border border-primary/20 bg-primary-soft/20 p-3.5" data-testid="suggestions">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[0.85rem] font-semibold"><Lightbulb className="size-4 text-primary" /> Suggested for this visit</div>
        <RunMeta run={run} onRerun={suggest} busy={busy} label="Suggest again" />
      </div>
      {out.summary && <p className="text-[0.82rem]">{out.summary}</p>}
      {pending.length === 0 && decided.length === 0 && <p className="text-[0.8rem] text-muted-foreground">Nothing to suggest that passed the safety checks.</p>}
      <ul className="space-y-2">
        {pending.map((s) => {
          const m = SEVERITY_META[s.status];
          return (
            <li key={s.key} className={cn("rounded-lg border bg-card p-3", s.status === "warning" && "border-warning/40")}>
              <div className="flex flex-wrap items-start gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[0.9rem] font-semibold">{s.drug}</span>
                    <Badge tone={KIND[s.kind].tone}>{KIND[s.kind].label}</Badge>
                    <span className={cn("flex items-center gap-1 text-[0.72rem] font-semibold", m.text)}><m.icon className="size-3.5" /> {m.label}</span>
                  </div>
                  <div className="mt-0.5 text-[0.78rem] text-muted-foreground">{[s.dose, s.frequency, s.duration_days ? `${s.duration_days} days` : null, s.instructions].filter(Boolean).join(" · ")}{s.generic_label ? ` — ${s.generic_label}` : ""}</div>
                  {s.reason && <p className="mt-1 text-[0.8rem]">{s.reason}</p>}
                  {s.based_on.length > 0 && <div className="mt-1 flex flex-wrap gap-1">{s.based_on.map((b) => <Badge key={b} tone="outline">{b}</Badge>)}</div>}
                  {s.findings.length > 0 && <div className="mt-2"><FindingList findings={s.findings} dense max={3} /></div>}
                </div>
                <div className="flex shrink-0 gap-1.5">
                  <Button size="sm" onClick={() => decide(s, "accepted")} loading={deciding === s.key} aria-label={`Add ${s.drug}`}><Plus /> Add</Button>
                  <Button size="sm" variant="ghost" onClick={() => decide(s, "rejected")} disabled={deciding === s.key} aria-label={`Not now: ${s.drug}`}><X /> Not now</Button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      {decided.length > 0 && (
        <div className="flex flex-wrap gap-1.5 text-[0.74rem]">
          {decided.map((s) => out.decisions[s.key].decision === "accepted"
            ? <Badge key={s.key} tone="success"><Check /> {s.drug} added</Badge>
            : <Badge key={s.key} tone="outline"><X /> {s.drug} not now</Badge>)}
        </div>
      )}
      {out.notes.length > 0 && <div><MiniHeading>Also worth a look</MiniHeading><Bullets items={out.notes} /></div>}
      {out.held_back.length > 0 && (
        <div>
          <button type="button" onClick={() => setShowHeld((v) => !v)} className="flex items-center gap-1 text-[0.74rem] text-muted-foreground hover:text-foreground">
            <ShieldOff className="size-3.5" /> {out.held_back.length} held back by the checks <ChevronDown className={cn("size-3.5 transition-transform", showHeld && "rotate-180")} />
          </button>
          {showHeld && (
            <ul className="mt-1.5 space-y-1 text-[0.76rem]" data-testid="held-back">
              {out.held_back.map((h, i) => <li key={i}><b>{h.drug}</b> — {h.why}</li>)}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
