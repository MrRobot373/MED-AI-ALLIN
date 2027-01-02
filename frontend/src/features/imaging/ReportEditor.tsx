import { AlertTriangle, Bot, FilePenLine, FileText, KeyRound, Plus, RefreshCw, Save, ShieldCheck, Trash2, UserRoundPen } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import type { ImagingFinding, ImagingMeasurement, ImagingRedFlag, ImagingReport, ImagingStudy } from "@/api/types";
import { Badge, Button, Checkbox, Dialog, DialogContent, Field, Input, Select, Textarea } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { cn, fmtDateTime } from "@/lib/utils";
import { useImagingRefresh } from "./imagingMeta";

type Draft = {
  technique: string; image_quality: "diagnostic" | "limited" | "non_diagnostic"; findings: ImagingFinding[]; impression: string;
  recommendation: string; comparison: string; red_flags: ImagingRedFlag[]; measurements: ImagingMeasurement[];
  differentials: string; answers_question: string;
};

const fromReport = (r: ImagingReport | undefined): Draft => ({
  technique: r?.technique ?? "",
  image_quality: r?.image_quality ?? "diagnostic",
  findings: r?.findings?.length ? r.findings.map((f) => ({ ...f })) : [{ area: "", status: "normal", text: "" }],
  impression: r?.impression ?? "",
  recommendation: r?.recommendation ?? "",
  comparison: r?.comparison ?? "",
  red_flags: (r?.red_flags ?? []).map(({ flag, severity, action }) => ({ flag, severity, action: action ?? "" })),
  measurements: (r?.measurements ?? []).map((m) => ({ ...m })),
  differentials: (r?.differentials ?? []).join("\n"),
  answers_question: r?.answers_question ?? "",
});

const toBody = (d: Draft) => ({
  technique: d.technique.trim() || null,
  image_quality: d.image_quality,
  findings: d.findings.filter((f) => f.text.trim()).map((f) => ({ ...f, area: f.area.trim() || "General", text: f.text.trim() })),
  impression: d.impression.trim(),
  recommendation: d.recommendation.trim() || null,
  comparison: d.comparison.trim() || null,
  red_flags: d.red_flags.filter((r) => r.flag.trim()),
  measurements: d.measurements.filter((m) => m.name.trim() && m.value.trim()),
  differentials: d.differentials.split("\n").map((x) => x.trim()).filter(Boolean),
  answers_question: d.answers_question.trim() || null,
});

const QUALITY = [
  { value: "diagnostic", label: "Diagnostic" }, { value: "limited", label: "Limited" }, { value: "non_diagnostic", label: "Not diagnostic" },
];

/** The report (M6.4): the AI draft and every edit as versions; structured findings, measurements, urgent findings
 * and the impression; signing and amending with the password. */
export function ReportEditor({ study }: { study: ImagingStudy }) {
  const refresh = useImagingRefresh();
  const current = study.reports[study.reports.length - 1];
  const aiDraft = [...study.reports].reverse().find((r) => r.source === "ai");
  const signed = study.status === "signed";
  const [amending, setAmending] = useState(false);
  const editable = !!study.can_report && study.status !== "processing" && (!signed || amending);
  const [draft, setDraft] = useState<Draft>(() => fromReport(current));
  const [busy, setBusy] = useState<string | null>(null);
  const [sign, setSign] = useState<"sign" | "amend" | null>(null);
  const [showAI, setShowAI] = useState(false);
  const currentKey = `${current?.id}:${current?.version}:${current?.created_at}`;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- reset the form only when a new version arrives
  useEffect(() => { setDraft(fromReport(current)); }, [currentKey]);
  const dirty = useMemo(() => JSON.stringify(toBody(draft)) !== JSON.stringify(toBody(fromReport(current))), [draft, current]);
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  const call = async (key: string, fn: () => Promise<ImagingStudy>, done?: string) => {
    setBusy(key);
    try {
      const s = await fn();
      refresh(s);
      if (done) toast.success(done);
      return true;
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not save");
      return false;
    } finally {
      setBusy(null);
    }
  };
  const save = () => call("save", () => api<ImagingStudy>(`/api/imaging/studies/${study.id}/draft`, { method: "PUT", body: toBody(draft) }), "Draft saved");
  const redo = () => call("ai", () => api<ImagingStudy>(`/api/imaging/studies/${study.id}/analyze`, { method: "POST" }), "New AI draft ready");

  if (!current && !editable) {
    return (
      <div className="space-y-3 p-1 text-sm text-muted-foreground">
        <p>{study.status === "processing" ? "The AI is reading the study…" : study.status === "failed" ? `The AI draft could not be made: ${study.error ?? "unknown error"}` : "No report yet."}</p>
        {study.can_report && study.ai_allowed && study.status !== "processing" && <Button size="sm" loading={busy === "ai"} onClick={redo}><Bot /> Draft with AI</Button>}
      </div>
    );
  }

  return (
    <div className="space-y-4" data-testid="report-editor">
      <div className="flex flex-wrap items-center gap-2 text-[0.78rem]">
        {current ? (
          <>
            <Badge tone={current.status === "signed" ? "success" : current.source === "ai" ? "info" : "primary"}>
              {current.source === "ai" ? <Bot /> : <UserRoundPen />}
              Version {current.version} · {current.status === "signed" ? "signed" : current.source === "ai" ? "AI draft" : "edited"}
            </Badge>
            <span className="text-muted-foreground">
              {current.status === "signed" ? `Signed by ${current.signed_by} ${fmtDateTime(current.signed_at!)}` : current.author ? `by ${current.author}` : ""}
            </span>
            {current.amend_reason && <span className="text-muted-foreground">· Amended: {current.amend_reason}</span>}
          </>
        ) : <span className="text-muted-foreground">No draft yet — write the report below.</span>}
        {aiDraft && current?.source !== "ai" && (
          <button className="ml-auto text-primary hover:underline" onClick={() => setShowAI((v) => !v)}>{showAI ? "Hide" : "Show"} the AI draft</button>
        )}
      </div>
      {study.status === "processing" && <p className="rounded-lg bg-info-soft px-3 py-2 text-[0.8rem] text-info-foreground">The AI is reading the study — the draft appears here in a moment.</p>}
      {study.status === "failed" && study.error && <p className="rounded-lg bg-warning-soft px-3 py-2 text-[0.8rem] text-warning-foreground">AI draft failed: {study.error}</p>}
      {showAI && aiDraft && <AiDraftView r={aiDraft} />}
      {current?.checks?.some((c) => c.severity === "info") && (
        <ul className="space-y-1">
          {current.checks.filter((c) => c.severity === "info").map((c, i) => (
            <li key={i} className="flex gap-2 rounded-lg bg-subtle px-3 py-1.5 text-[0.76rem]"><AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" /><span><b>{c.title}.</b> {c.detail}</span></li>
          ))}
        </ul>
      )}

      <AtAGlance draft={draft} />

      {/* a box being typed in is scrolled clear of the button bar below it (Round 1, BUG-005) */}
      <fieldset disabled={!editable} className="space-y-4 pb-2 [&_input]:scroll-mb-28 [&_textarea]:scroll-mb-28">
        <div className="grid gap-3 sm:grid-cols-[1fr_11rem]">
          <Field label="Technique"><Input value={draft.technique} onChange={(e) => set({ technique: e.target.value })} placeholder="e.g. PA chest radiograph" /></Field>
          <Field label="Image quality"><Select value={draft.image_quality} disabled={!editable} onValueChange={(v) => set({ image_quality: v as Draft["image_quality"] })} options={QUALITY} /></Field>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between"><span className="text-label">Findings</span>
            {editable && <Button size="xs" variant="ghost" onClick={() => set({ findings: [...draft.findings, { area: "", status: "normal", text: "" }] })}><Plus /> Add</Button>}
          </div>
          {draft.findings.map((f, i) => (
            <div key={i} className={cn("rounded-xl border p-2.5", f.status === "abnormal" ? "border-danger/30 bg-danger-soft/30" : "bg-card/60")} data-testid="finding">
              <div className="mb-1.5 flex gap-2">
                <Input value={f.area} onChange={(e) => set({ findings: draft.findings.map((x, j) => (j === i ? { ...x, area: e.target.value } : x)) })} placeholder="Area (e.g. Lungs)" className="h-8" aria-label="Area" />
                <Select size="sm" className="w-40 shrink-0" ariaLabel="Finding status" disabled={!editable} value={f.status}
                  onValueChange={(v) => set({ findings: draft.findings.map((x, j) => (j === i ? { ...x, status: v as ImagingFinding["status"] } : x)) })}
                  options={[{ value: "normal", label: "Normal" }, { value: "abnormal", label: "Abnormal" }, { value: "indeterminate", label: "Uncertain" }]} />
                {editable && <Button size="icon-sm" variant="ghost" aria-label="Remove finding" onClick={() => set({ findings: draft.findings.filter((_, j) => j !== i) })}><Trash2 /></Button>}
              </div>
              <Textarea rows={2} value={f.text} onChange={(e) => set({ findings: draft.findings.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })} aria-label="Finding" />
            </div>
          ))}
        </div>

        <MeasurementsEditor rows={draft.measurements} editable={editable} onChange={(measurements) => set({ measurements })} />

        <Field label="Impression" hint="One conclusion per line, the most important first." required>
          <Textarea rows={4} value={draft.impression} onChange={(e) => set({ impression: e.target.value })} data-testid="impression" className="font-medium" />
        </Field>
        {study.clinical_question && (
          <Field label={`Answer to the question: “${study.clinical_question}”`}>
            <Textarea rows={2} value={draft.answers_question} onChange={(e) => set({ answers_question: e.target.value })} />
          </Field>
        )}

        <RedFlagsEditor rows={draft.red_flags} editable={editable} onChange={(red_flags) => set({ red_flags })} />

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Recommendation"><Textarea rows={2} value={draft.recommendation} onChange={(e) => set({ recommendation: e.target.value })} /></Field>
          <Field label="Comparison with earlier studies"><Textarea rows={2} value={draft.comparison} onChange={(e) => set({ comparison: e.target.value })} /></Field>
          <Field label="Differential considerations" hint="One per line." className="sm:col-span-2"><Textarea rows={2} value={draft.differentials} onChange={(e) => set({ differentials: e.target.value })} /></Field>
        </div>
      </fieldset>

      <div className="sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center gap-2 border-t bg-card px-1 py-3 shadow-[0_-8px_16px_-12px_rgb(0_0_0/0.25)]">
        {signed && !amending && (
          <>
            <Button size="sm" variant="secondary" asChild><a href={`/api/imaging/studies/${study.id}/report.pdf`} target="_blank" rel="noopener"><FileText /> Report PDF</a></Button>
            {study.can_sign && <Button size="sm" variant="ghost" onClick={() => setAmending(true)}><FilePenLine /> Amend</Button>}
          </>
        )}
        {editable && !signed && (
          <>
            {study.ai_allowed && (
              <Button size="sm" variant="ghost" loading={busy === "ai"} onClick={redo} title="Make a new AI draft from the images (your edits stay as an earlier version)"><RefreshCw /> {current ? "Redo AI draft" : "Draft with AI"}</Button>
            )}
            <Button size="sm" variant="secondary" className="ml-auto" disabled={!dirty} loading={busy === "save"} onClick={save} data-testid="save-draft"><Save /> Save draft</Button>
            {study.can_sign && (
              <Button size="sm" variant="strong" disabled={!draft.impression.trim()} onClick={async () => { if (!dirty || (await save())) setSign("sign"); }} data-testid="sign-open"><ShieldCheck /> Sign report</Button>
            )}
          </>
        )}
        {amending && (
          <>
            <Button size="sm" variant="ghost" onClick={() => { setAmending(false); setDraft(fromReport(current)); }}>Cancel</Button>
            <Button size="sm" variant="strong" className="ml-auto" disabled={!draft.impression.trim()} onClick={() => setSign("amend")}><ShieldCheck /> Sign amendment</Button>
          </>
        )}
      </div>
      {sign && (
        <SignDialog mode={sign} study={study} onClose={() => setSign(null)}
          onSign={async (password, code, reason) => {
            const ok = sign === "sign"
              ? await call("sign", () => api<ImagingStudy>(`/api/imaging/studies/${study.id}/sign`, { method: "POST", body: { password, code: code || null } }), "Signed — the report is on its way to the doctor")
              : await call("sign", () => api<ImagingStudy>(`/api/imaging/studies/${study.id}/amend`, { method: "POST", body: { ...toBody(draft), reason, password, code: code || null } }), "Amendment signed");
            if (ok) { setSign(null); setAmending(false); }
          }} busy={busy === "sign"} />
      )}
    </div>
  );
}

function AiDraftView({ r }: { r: ImagingReport }) {
  return (
    <div className="space-y-1.5 rounded-xl border border-info/30 bg-info-soft/30 p-3 text-[0.8rem]" data-testid="ai-draft">
      <div className="flex items-center gap-1.5 font-medium"><Bot className="size-4" /> What the AI wrote (version {r.version})</div>
      {r.findings.map((f, i) => <p key={i}><b>{f.area}:</b> {f.text}</p>)}
      {r.impression && <p className="whitespace-pre-line"><b>Impression:</b> {r.impression}</p>}
    </div>
  );
}

function MeasurementsEditor({ rows, editable, onChange }: { rows: ImagingMeasurement[]; editable: boolean; onChange: (r: ImagingMeasurement[]) => void }) {
  if (!rows.length && !editable) return null;
  const upd = (i: number, patch: Partial<ImagingMeasurement>) => onChange(rows.map((m, j) => (j === i ? { ...m, ...patch } : m)));
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between"><span className="text-label">Measurements</span>
        {editable && <Button size="xs" variant="ghost" onClick={() => onChange([...rows, { name: "", value: "", unit: "", normal: null, abnormal: false }])}><Plus /> Add</Button>}
      </div>
      {rows.map((m, i) => (
        <div key={i} className="grid grid-cols-[1fr_5rem_4rem_6rem_auto_auto] items-center gap-1.5">
          <Input className="h-8" value={m.name} onChange={(e) => upd(i, { name: e.target.value })} placeholder="What" aria-label="Measurement" />
          <Input className="h-8" value={m.value} onChange={(e) => upd(i, { value: e.target.value })} placeholder="Value" aria-label="Value" />
          <Input className="h-8" value={m.unit} onChange={(e) => upd(i, { unit: e.target.value })} placeholder="Unit" aria-label="Unit" />
          <Input className="h-8" value={m.normal ?? ""} onChange={(e) => upd(i, { normal: e.target.value || null })} placeholder="Normal" aria-label="Normal range" />
          <label className="flex items-center gap-1 text-[0.74rem]"><Checkbox checked={m.abnormal} disabled={!editable} onCheckedChange={(v) => upd(i, { abnormal: !!v })} /> Abnormal</label>
          {editable ? <Button size="icon-xs" variant="ghost" aria-label="Remove measurement" onClick={() => onChange(rows.filter((_, j) => j !== i))}><Trash2 /></Button> : <span />}
        </div>
      ))}
    </div>
  );
}

function RedFlagsEditor({ rows, editable, onChange }: { rows: ImagingRedFlag[]; editable: boolean; onChange: (r: ImagingRedFlag[]) => void }) {
  if (!rows.length && !editable) return null;
  const upd = (i: number, patch: Partial<ImagingRedFlag>) => onChange(rows.map((m, j) => (j === i ? { ...m, ...patch } : m)));
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between"><span className="text-label text-danger">Urgent findings</span>
        {editable && <Button size="xs" variant="ghost" onClick={() => onChange([...rows, { flag: "", severity: "urgent", action: "" }])}><Plus /> Add</Button>}
      </div>
      {rows.map((r, i) => (
        <div key={i} className="grid grid-cols-[1fr_8rem_1fr_auto] items-center gap-1.5 rounded-xl border border-danger/30 bg-danger-soft/30 p-1.5" data-testid="red-flag">
          <Input className="h-8" value={r.flag} onChange={(e) => upd(i, { flag: e.target.value })} placeholder="Finding" aria-label="Urgent finding" />
          <Select size="sm" ariaLabel="Severity" disabled={!editable} value={r.severity} onValueChange={(v) => upd(i, { severity: v as ImagingRedFlag["severity"] })}
            options={[{ value: "critical", label: "Critical" }, { value: "urgent", label: "Urgent" }]} />
          <Input className="h-8" value={r.action} onChange={(e) => upd(i, { action: e.target.value })} placeholder="What to do" aria-label="Action" />
          {editable ? <Button size="icon-xs" variant="ghost" aria-label="Remove urgent finding" onClick={() => onChange(rows.filter((_, j) => j !== i))}><Trash2 /></Button> : <span />}
        </div>
      ))}
    </div>
  );
}

function SignDialog({ mode, study, onClose, onSign, busy }: { mode: "sign" | "amend"; study: ImagingStudy; onClose: () => void; onSign: (password: string, code: string, reason: string) => void; busy: boolean }) {
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [reason, setReason] = useState("");
  const critical = study.alerts.filter((a) => a.severity === "critical" && !a.acknowledged_at);
  const ready = password && (!study.mfa_needed || code.trim().length >= 6) && (mode === "sign" || reason.trim().length >= 5) && !critical.length;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm" icon={<KeyRound />} title={mode === "sign" ? "Sign the report" : "Sign the amendment"}
        description={mode === "sign"
          ? "Your signature makes this the final report. It goes into the patient's record and to the doctor who ordered it."
          : "The amended report replaces the signed one; the earlier version is kept and the doctor is told."}
        footer={<>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="strong" disabled={!ready} loading={busy} onClick={() => onSign(password, code.trim(), reason.trim())} data-testid="sign-submit"><ShieldCheck /> Sign</Button>
        </>}>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (ready) onSign(password, code.trim(), reason.trim()); }}>
          {!!critical.length && (
            <p className="rounded-lg bg-danger-soft px-3 py-2 text-[0.8rem] text-danger-foreground">Look at the critical alerts first: {critical.map((a) => a.title).join("; ")}.</p>
          )}
          {mode === "amend" && <Field label="Why is it amended?" required><Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus /></Field>}
          <Field label="Your password" required><Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus={mode === "sign"} data-testid="sign-password" /></Field>
          {study.mfa_needed && <Field label="Code from your authenticator app" required><Input inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} /></Field>}
          <button type="submit" hidden />
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Words that matter in a finding, picked out in bold (laterality, size, the usual abnormal terms). */
const KEY_WORDS = /\b(left|right|bilateral|\d+(?:\.\d+)?\s?(?:mm|cm|ml)|consolidation|effusion|pneumothorax|mass|nodule|opacity|fracture|haemorrhage|hemorrhage|infarct|collapse|cardiomegaly|enlarged|dilated|stenosis|occlusion|obstruction|calculus|stone|free air|fluid|lesion|thickening|edema|oedema|atelectasis|suspicious|malignan\w*|acute|severe|moderate|mild|new)\b/gi;

function Highlight({ text }: { text: string }) {
  const parts = text.split(KEY_WORDS);
  return <>{parts.map((p, i) => (i % 2 ? <mark key={i} className="rounded bg-warning-soft px-0.5 font-semibold text-foreground">{p}</mark> : p))}</>;
}

/** The report in a few lines before the form: the conclusion first, what is wrong picked out, and everything normal
 * folded into one line (Round 1: "the report section must be easy to interpret, with the important words highlighted"). */
function AtAGlance({ draft }: { draft: Draft }) {
  const impression = draft.impression.split("\n").map((l) => l.replace(/^\s*(\d+[.)]|[-•])\s*/, "").trim()).filter(Boolean);
  const abnormal = draft.findings.filter((f) => f.text.trim() && f.status !== "normal");
  const normal = draft.findings.filter((f) => f.status === "normal" && f.area.trim()).map((f) => f.area.trim());
  const flags = draft.red_flags.filter((r) => (r.flag ?? "").trim());
  if (!impression.length && !abnormal.length && !flags.length) return null;
  return (
    <section aria-label="Report at a glance" className="space-y-2.5 rounded-xl border bg-subtle/60 p-3.5 text-sm">
      <div className="text-label">At a glance</div>
      {flags.map((r, i) => (
        <div key={`f${i}`} className="flex gap-2 rounded-lg bg-danger-soft px-2.5 py-1.5 font-medium text-danger-foreground"><AlertTriangle className="mt-0.5 size-4 shrink-0" /> <span>{r.severity === "critical" ? "Critical" : "Urgent"}: <Highlight text={r.flag} />{r.action ? ` — ${r.action}` : ""}</span></div>
      ))}
      {impression.length > 0 && (
        <ol className="list-decimal space-y-0.5 pl-5 font-semibold leading-snug">{impression.map((l, i) => <li key={i}><Highlight text={l} /></li>)}</ol>
      )}
      {abnormal.length > 0 && (
        <ul className="space-y-1">
          {abnormal.map((f, i) => (
            <li key={i} className="flex gap-2 leading-snug">
              <Badge tone={f.status === "abnormal" ? "danger" : "warning"} className="shrink-0">{f.area || "Finding"}</Badge>
              <span><Highlight text={f.text} /></span>
            </li>
          ))}
        </ul>
      )}
      {normal.length > 0 && <p className="text-xs text-muted-foreground"><span className="font-medium text-success-foreground">Normal:</span> {normal.join(", ")}</p>}
    </section>
  );
}
