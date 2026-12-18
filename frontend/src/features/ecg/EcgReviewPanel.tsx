import { Check, CheckCheck, KeyRound, PenLine, Plus, Repeat, Save, Send, ShieldCheck, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import type { EcgRecording, EcgReview } from "@/api/types";
import { Badge, Button, Dialog, DialogContent, Field, Input, Select, Textarea } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import { MEASURES, useEcgMeta, useEcgRefresh } from "./ecgMeta";

type Draft = Pick<EcgReview, "decisions" | "added" | "edits" | "note">;
const pick = (r: EcgReview): Draft => ({ decisions: { ...r.decisions }, added: [...r.added], edits: { ...r.edits }, note: r.note });
const fmt = (v: number | null | undefined, unit: string) => (v == null ? "—" : `${Math.round(v * 10) / 10}${unit === "°" ? "°" : ` ${unit}`}`);

/** The cardiologist's review (M8.2): accept or reject each finding, add findings, correct measurements, comment,
 * then sign with the password. A signed report changes only by an amendment with a reason. */
export function EcgReviewPanel({ rec }: { rec: EcgRecording }) {
  const refresh = useEcgRefresh();
  const { data: meta } = useEcgMeta();
  const [draft, setDraft] = useState<Draft>(() => pick(rec.review));
  const [amending, setAmending] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [sign, setSign] = useState<null | "sign" | "amend">(null);
  const [adding, setAdding] = useState("");
  useEffect(() => { setDraft(pick(rec.review)); }, [rec.review]);

  const signed = rec.status === "signed";
  const editable = rec.can_review && rec.status !== "processing" && rec.status !== "failed" && (!signed || amending);
  const dirty = JSON.stringify(draft) !== JSON.stringify(pick(rec.review));
  const ai = useMemo(() => (rec.summary.statements ?? []).filter((s) => !s.statement.startsWith("SUPER_")), [rec.summary.statements]);
  const undecided = ai.filter((s) => !draft.decisions[s.statement]);
  const name = (c: string) => rec.statement_names[c] ?? meta?.statements.find((s) => s.code === c)?.name ?? c;
  const finalList = [...ai.filter((s) => draft.decisions[s.statement] !== "rejected").map((s) => s.statement), ...draft.added.filter((c) => !ai.some((s) => s.statement === c))];
  const m = rec.summary.measurements ?? {};

  const call = async (key: string, fn: () => Promise<EcgRecording>, done?: string) => {
    setBusy(key);
    try {
      const r = await fn();
      refresh(r);
      if (done) toast.success(done);
      return r;
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Something went wrong");
      return null;
    } finally {
      setBusy(null);
    }
  };
  const save = () => call("save", () => api<EcgRecording>(`/api/ecg/recordings/${rec.id}/review`, { method: "PUT", body: { ...draft, version: rec.review.version } }), "Saved");
  const setStatus = (status: "in_review" | "repeat" | "new", done: string) =>
    call(status, () => api<EcgRecording>(`/api/ecg/recordings/${rec.id}/status`, { method: "POST", body: { status, ...(dirty ? { note: draft.note } : {}) } }), done);
  const decide = (code: string, d: "accepted" | "rejected") => setDraft((x) => ({ ...x, decisions: { ...x.decisions, [code]: d } }));
  const openSign = async () => {
    if (!signed && dirty && !(await save())) return;
    setSign(signed ? "amend" : "sign");
  };

  const addOptions = (meta?.statements ?? []).filter((s) => !finalList.includes(s.code)).map((s) => ({ value: s.code, label: s.name }));

  return (
    <div className="space-y-4 text-[0.85rem]" data-testid="ecg-review">
      {rec.kind === "ecg12" && (
        <section>
          <div className="mb-1.5 flex items-center gap-2">
            <div className="text-label">Findings</div>
            {editable && undecided.length > 0 && <Badge tone="warning" data-testid="ecg-undecided">{undecided.length} to decide</Badge>}
            {editable && undecided.length > 0 && (
              <Button size="xs" variant="ghost" className="ml-auto" onClick={() => setDraft((x) => ({ ...x, decisions: { ...x.decisions, ...Object.fromEntries(undecided.map((s) => [s.statement, "accepted" as const])) } }))} data-testid="ecg-accept-rest">
                <CheckCheck /> Accept the rest
              </Button>
            )}
          </div>
          {!ai.length && <p className="text-muted-foreground">The engine stated no finding.</p>}
          <ul className="divide-y rounded-xl border">
            {ai.map((s) => {
              const d = draft.decisions[s.statement];
              return (
                <li key={s.statement} className={cn("flex items-center gap-2 px-3 py-1.5", d === "rejected" && "text-muted-foreground line-through")} data-testid="ecg-statement" data-code={s.statement}>
                  <div className="min-w-0 flex-1">
                    <span className="font-medium">{name(s.statement)}</span>
                    <span className="ml-2 text-[0.74rem] text-muted-foreground no-underline">{Math.round(s.probability * 100)}% · {s.confidence}</span>
                  </div>
                  {editable ? (
                    <div className="flex gap-1">
                      <Button size="xs" variant={d === "accepted" ? "strong" : "secondary"} aria-pressed={d === "accepted"} onClick={() => decide(s.statement, "accepted")} data-testid="ecg-accept"><Check /> Accept</Button>
                      <Button size="xs" variant={d === "rejected" ? "strong" : "secondary"} aria-pressed={d === "rejected"} onClick={() => decide(s.statement, "rejected")} data-testid="ecg-reject"><X /> Reject</Button>
                    </div>
                  ) : d ? <Badge tone={d === "accepted" ? "success" : "neutral"}>{d === "accepted" ? "Accepted" : "Rejected"}</Badge> : null}
                </li>
              );
            })}
            {draft.added.map((c) => (
              <li key={c} className="flex items-center gap-2 px-3 py-1.5">
                <div className="min-w-0 flex-1"><span className="font-medium">{name(c)}</span> <Badge tone="info">Added</Badge></div>
                {editable && <Button size="icon-xs" variant="ghost" aria-label={`Remove ${name(c)}`} onClick={() => setDraft((x) => ({ ...x, added: x.added.filter((y) => y !== c) }))}><X /></Button>}
              </li>
            ))}
          </ul>
          {editable && (
            <div className="mt-2 flex gap-2">
              <Select value={adding} onValueChange={setAdding} options={addOptions} placeholder="Add a finding…" className="flex-1" ariaLabel="Add a finding" />
              <Button size="sm" variant="secondary" disabled={!adding} onClick={() => { setDraft((x) => ({ ...x, added: [...x.added, adding] })); setAdding(""); }}><Plus /> Add</Button>
            </div>
          )}
        </section>
      )}

      {rec.kind === "ecg12" && (
        <section>
          <div className="text-label mb-1.5">Measurements</div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 sm:grid-cols-4">
            {MEASURES.filter((x) => m[x.key] != null || draft.edits[x.key] != null).map((x) => {
              const edited = draft.edits[x.key];
              return (
                <div key={x.key} className="rounded-lg border px-2 py-1.5">
                  <div className="text-[0.74rem] text-muted-foreground">{x.label}</div>
                  {editable && x.key !== "qtc_bazett_ms" ? (
                    <Input size={1} inputMode="numeric" className="h-7 px-1.5 text-[0.85rem]" aria-label={x.label} data-testid={`ecg-measure-${x.key}`}
                      value={edited ?? ""} placeholder={m[x.key] != null ? String(Math.round(m[x.key]! * 10) / 10) : "—"}
                      onChange={(e) => {
                        const v = e.target.value.trim();
                        setDraft((d) => {
                          const edits = { ...d.edits };
                          if (v === "" || Number.isNaN(Number(v))) delete edits[x.key];
                          else edits[x.key] = Number(v);
                          return { ...d, edits };
                        });
                      }} />
                  ) : (
                    <div className="font-semibold tabular-nums">{fmt(x.key === "qtc_bazett_ms" ? rec.final.measurements[x.key] : edited ?? m[x.key], x.unit)}{edited != null && <span className="ml-1 text-[0.74rem] font-normal text-info-foreground">edited</span>}</div>
                  )}
                </div>
              );
            })}
          </div>
          {editable && <p className="mt-1 text-[0.74rem] text-muted-foreground">Empty boxes keep the engine's value. QTc is worked out again from a corrected QT.</p>}
          {!!rec.summary.unusable_leads?.length && <p className="mt-1 text-[0.75rem] text-warning-foreground">Unusable leads: {rec.summary.unusable_leads.join(", ")}.</p>}
        </section>
      )}

      {rec.kind === "holter" && rec.counts && (
        <section>
          <div className="text-label mb-1.5">Beats</div>
          <div className="grid grid-cols-5 gap-1.5 text-center" data-testid="holter-counts">
            {([["total", "All"], ["N", "Normal"], ["S", "Supravent."], ["V", "Ventricular"], ["F", "Fusion"]] as const).map(([k, l]) => (
              <div key={k} className="rounded-lg border px-1 py-1.5"><div className="text-[0.74rem] text-muted-foreground">{l}</div><div className="font-semibold tabular-nums" data-testid={`holter-count-${k}`}>{rec.counts![k]}</div></div>
            ))}
          </div>
          {rec.counts.changed > 0 && <p className="mt-1 text-[0.75rem] text-muted-foreground">{rec.counts.changed} beat{rec.counts.changed > 1 ? "s" : ""} relabelled.</p>}
          <div className="text-label mb-1 mt-3">Findings</div>
          {(rec.summary.findings ?? []).length ? (
            <ul className="list-disc space-y-0.5 pl-5">{rec.summary.findings!.map((f) => <li key={f}>{f[0].toUpperCase() + f.slice(1)}</li>)}</ul>
          ) : <p className="text-muted-foreground">No arrhythmia stated by the engine.</p>}
        </section>
      )}

      <section>
        <div className="text-label mb-1.5">Comment</div>
        {editable || (rec.can_send && !signed) ? (
          <Textarea rows={3} value={draft.note} onChange={(e) => setDraft((x) => ({ ...x, note: e.target.value }))} placeholder="Printed on the report, e.g. Compared with the ECG of 3 March: no change." data-testid="ecg-note" />
        ) : <p className="whitespace-pre-line">{draft.note || <span className="text-muted-foreground">None.</span>}</p>}
      </section>

      {rec.kind === "ecg12" && (
        <section className="rounded-xl bg-subtle px-3 py-2">
          <div className="text-label mb-1">{signed && !amending ? "Signed interpretation" : "The report will say"}</div>
          {finalList.length ? <ol className="list-decimal space-y-0.5 pl-5 font-medium">{finalList.map((c) => <li key={c}>{name(c)}</li>)}</ol> : <p>No abnormality stated.</p>}
        </section>
      )}
      {rec.review.amend_reason && <p className="text-[0.78rem] text-muted-foreground">Amended: {rec.review.amend_reason}</p>}

      <div className="flex flex-wrap items-center gap-1.5 border-t pt-3">
        {!signed && rec.can_send && rec.status === "new" && <Button size="sm" variant="secondary" loading={busy === "in_review"} onClick={() => setStatus("in_review", "Sent for reading")} data-testid="ecg-send"><Send /> Send for reading</Button>}
        {!signed && rec.can_send && (rec.status === "new" || rec.status === "in_review") && <Button size="sm" variant="ghost" loading={busy === "repeat"} onClick={() => setStatus("repeat", "Repeat asked")} data-testid="ecg-repeat"><Repeat /> Ask for a repeat</Button>}
        {!signed && rec.can_send && rec.status === "repeat" && <Button size="sm" variant="ghost" loading={busy === "new"} onClick={() => setStatus("new", "Back on the list")}>Put back on the list</Button>}
        {editable && !signed && <Button size="sm" variant="secondary" disabled={!dirty} loading={busy === "save"} onClick={save} data-testid="ecg-save"><Save /> Save</Button>}
        {signed && rec.can_sign && !amending && <Button size="sm" variant="secondary" onClick={() => setAmending(true)} data-testid="ecg-amend"><PenLine /> Amend</Button>}
        {signed && amending && <Button size="sm" variant="ghost" onClick={() => { setAmending(false); setDraft(pick(rec.review)); }}>Cancel</Button>}
        {rec.can_sign && (!signed || amending) && rec.status !== "processing" && rec.status !== "failed" && (
          <Button size="sm" variant="strong" className="ml-auto" disabled={rec.kind === "ecg12" && undecided.length > 0} onClick={openSign} loading={busy === "save"} data-testid="ecg-sign">
            <ShieldCheck /> {signed ? "Sign the amendment" : "Sign the report"}
          </Button>
        )}
      </div>
      {rec.can_sign && !signed && rec.kind === "ecg12" && undecided.length > 0 && <p className="text-[0.75rem] text-muted-foreground">Accept or reject every finding before signing.</p>}
      {!rec.can_review && !rec.can_sign && !signed && <p className="text-[0.75rem] text-muted-foreground">A cardiologist of {rec.department ?? "the cardiology department"} reads and signs this ECG.</p>}

      {sign && (
        <SignDialog mode={sign} mfa={rec.mfa_needed} busy={busy === "sign"} onClose={() => setSign(null)}
          onSign={async (password, code, reason) => {
            const r = sign === "sign"
              ? await call("sign", () => api<EcgRecording>(`/api/ecg/recordings/${rec.id}/sign`, { method: "POST", body: { password, code: code || null, version: rec.review.version } }), "Signed — the report is on its way to the doctor")
              : await call("sign", () => api<EcgRecording>(`/api/ecg/recordings/${rec.id}/amend`, { method: "POST", body: { ...draft, reason, password, code: code || null } }), "Amendment signed");
            if (r) { setSign(null); setAmending(false); }
          }} />
      )}
    </div>
  );
}

function SignDialog({ mode, mfa, onClose, onSign, busy }: { mode: "sign" | "amend"; mfa: boolean; onClose: () => void; onSign: (password: string, code: string, reason: string) => void; busy: boolean }) {
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [reason, setReason] = useState("");
  const ready = !!password && (!mfa || code.trim().length >= 6) && (mode === "sign" || reason.trim().length >= 5);
  const go = () => ready && onSign(password, code.trim(), reason.trim());
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm" icon={<KeyRound />} title={mode === "sign" ? "Sign the ECG report" : "Sign the amendment"}
        description={mode === "sign"
          ? "Your signature makes this the final report. It goes into the patient's record and to the doctor who ordered it."
          : "The amended report replaces the signed one; the earlier version is kept, marked as replaced."}
        footer={<>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="strong" disabled={!ready} loading={busy} onClick={go} data-testid="ecg-sign-submit"><ShieldCheck /> Sign</Button>
        </>}>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); go(); }}>
          {mode === "amend" && <Field label="Why is it amended?" required><Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus data-testid="ecg-amend-reason" /></Field>}
          <Field label="Your password" required><Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus={mode === "sign"} data-testid="ecg-sign-password" /></Field>
          {mfa && <Field label="Code from your authenticator app" required><Input inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} /></Field>}
          <button type="submit" hidden />
        </form>
      </DialogContent>
    </Dialog>
  );
}
