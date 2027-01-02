import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FileSignature, Mic, PenLine, Printer, ScanLine, ShieldCheck, ShieldOff, Upload } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router";
import { toast } from "sonner";
import { qk, useSite } from "@/api/hooks";
import type { ConsentDecision, ConsentMethod, ConsentPurpose, ConsentView, DocumentItem } from "@/api/types";
import { Badge, Button, Card, CardHeader, Checkbox, Dialog, DialogContent, Field, Input, Segmented, Skeleton, type Tone } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { fmtDateTime } from "@/lib/utils";
import { SignaturePad } from "./SignaturePad";

const PURPOSE: Record<ConsentPurpose, string> = { records: "Use of records", ai: "AI help" };
const STATE: Record<ConsentView["ai"], { label: string; tone: Tone }> = {
  given: { label: "Agreed", tone: "success" },
  refused: { label: "Did not agree", tone: "danger" },
  withdrawn: { label: "Withdrawn", tone: "warning" },
  not_asked: { label: "Not asked", tone: "neutral" },
  expired: { label: "Expired — ask again", tone: "warning" },
};
const METHOD: Record<ConsentMethod, { label: string; icon: ReactNode }> = {
  signature: { label: "Sign on screen", icon: <PenLine /> },
  paper: { label: "Paper form", icon: <ScanLine /> },
  verbal: { label: "Spoken", icon: <Mic /> },
};

export const useConsent = (patientId: string | undefined) =>
  useQuery({
    queryKey: qk.sub(patientId ?? "", "consent"),
    queryFn: () => api<ConsentView>(`/api/patients/${patientId}/consent`),
    enabled: !!patientId,
  });

/** The consent dialog's open state, opened by `?consent=1` (registration sends new patients here). */
export function useConsentParam(): [boolean, (o: boolean) => void] {
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState(() => params.get("consent") === "1");
  const set = (o: boolean) => {
    setOpen(o);
    if (!o && params.get("consent")) {
      params.delete("consent");
      setParams(params, { replace: true });
    }
  };
  return [open, set];
}

/** Consent at a glance, with the button to record an answer: for the desk's patient page. */
export function ConsentCard({ patientId, onRecord }: { patientId: string; onRecord: () => void }) {
  const { data } = useConsent(patientId);
  return (
    <Card data-testid="consent-card">
      <CardHeader title="Consent" description="Use of records and AI help" actions={<Button size="sm" variant="secondary" onClick={onRecord}><FileSignature /> Record</Button>} />
      <div className="card-pad grid grid-cols-2 gap-2">
        {(["records", "ai"] as const).map((p) => (
          <div key={p} className="flex items-center justify-between rounded-lg border px-3 py-2">
            <span className="text-sm">{PURPOSE[p]}</span>
            {data ? <Badge tone={STATE[data[p]].tone}>{STATE[data[p]].label}</Badge> : <Skeleton className="h-4 w-14" />}
          </div>
        ))}
      </div>
    </Card>
  );
}

export const printConsentForm = (patientId: string, consentId?: string) =>
  window.open(`/api/patients/${patientId}/consent-form${consentId ? `?consent_id=${consentId}` : ""}`, "_blank", "noopener");

/** A small status chip for the chart header: shown only when something needs the desk's attention. */
export function ConsentBadge({ patientId, onClick }: { patientId: string; onClick: () => void }) {
  const { data } = useConsent(patientId);
  if (!data) return null;
  if (!data.ai_allowed)
    return (
      <button type="button" onClick={onClick} data-testid="consent-badge">
        <Badge tone="warning"><ShieldOff /> No AI consent</Badge>
      </button>
    );
  if (data.records === "not_asked" && data.ai === "not_asked")
    return (
      <button type="button" onClick={onClick} data-testid="consent-badge">
        <Badge tone="outline"><FileSignature /> Consent not recorded</Badge>
      </button>
    );
  if (data.records === "refused" || data.records === "withdrawn")
    return (
      <button type="button" onClick={onClick} data-testid="consent-badge">
        <Badge tone="danger"><ShieldOff /> Records consent {STATE[data.records].label.toLowerCase()}</Badge>
      </button>
    );
  return null;
}

export function ConsentDialog({ open, onOpenChange, patientId, patientName }: { open: boolean; onOpenChange: (o: boolean) => void; patientId: string; patientName: string }) {
  const { data } = useConsent(open ? patientId : undefined);
  const { data: site } = useSite();
  const cfg = site?.consent;
  const qc = useQueryClient();
  // Nothing is chosen for the patient: staff must pick the answer and what it covers (a default "yes" is no evidence of a choice).
  const [purposes, setPurposes] = useState<ConsentPurpose[]>([]);
  const [decision, setDecision] = useState<ConsentDecision | null>(null);
  const [method, setMethod] = useState<ConsentMethod>("signature");
  const [signature, setSignature] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [someoneElse, setSomeoneElse] = useState(false);
  const [givenBy, setGivenBy] = useState("");
  const [relation, setRelation] = useState("");
  const [witness, setWitness] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const allowedKey = (decision === "given" ? cfg?.methods : undefined)?.join(",") ?? "signature,paper,verbal";
  const methods = useMemo(() => allowedKey.split(",").filter(Boolean) as ConsentMethod[], [allowedKey]);
  useEffect(() => {
    if (open) {
      setPurposes([]); setDecision(null); setSignature(null); setFile(null); setSomeoneElse(false);
      setGivenBy(""); setRelation(""); setWitness(""); setNote(""); setError(null);
    }
  }, [open]);
  useEffect(() => { if (!methods.includes(method)) setMethod(methods[0]); }, [methods, method]);

  const toggle = (p: ConsentPurpose, on: boolean) => setPurposes((cur) => (on ? [...new Set([...cur, p])] : cur.filter((x) => x !== p)));

  const save = async () => {
    if (!decision) return;
    setBusy(true);
    setError(null);
    try {
      let document_id: string | null = null;
      if (method === "paper" && file) {
        const form = new FormData();
        form.append("file", file);
        form.append("kind", "consent");
        form.append("title", `Consent form — ${patientName}`);
        document_id = (await api<DocumentItem>(`/api/patients/${patientId}/documents`, { method: "POST", body: form })).id;
      }
      await api(`/api/patients/${patientId}/consent`, {
        method: "POST",
        body: {
          purposes, decision, method, signature: method === "signature" ? signature : null, document_id,
          given_by: someoneElse ? givenBy : null, relation: someoneElse ? relation : null,
          witness: witness || null, note: note || null,
        },
      });
      qc.invalidateQueries({ queryKey: ["patient", patientId] });
      qc.invalidateQueries({ queryKey: qk.documents(patientId) });
      toast.success("Consent recorded");
      onOpenChange(false);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not record consent");
    } finally {
      setBusy(false);
    }
  };

  const wording = (p: ConsentPurpose) => (p === "records" ? cfg?.records_wording : cfg?.ai_wording);
  const needWitness = method === "verbal" && decision === "given" && cfg?.witness_for_verbal;
  const ready = !!decision && purposes.length > 0
    && (decision !== "given" || method !== "signature" || !!signature)
    && (decision !== "given" || method !== "paper" || !!file)
    && (!needWitness || !!witness.trim());

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        size="lg"
        icon={<ShieldCheck />}
        title={`Consent — ${patientName}`}
        description="What the patient agrees to. Every answer is kept; a new answer replaces the old one."
        footer={
          <>
            <Button variant="ghost" className="mr-auto" onClick={() => printConsentForm(patientId)}><Printer /> Print blank form</Button>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button onClick={save} loading={busy} disabled={!ready} data-testid="consent-save">Save answer</Button>
          </>
        }
      >
        <div className="space-y-4" data-testid="consent-dialog">
          {data && (
            <div className="grid grid-cols-2 gap-2">
              {(["records", "ai"] as const).map((p) => (
                <div key={p} className="flex items-center justify-between rounded-lg border px-3 py-2">
                  <span className="text-sm font-medium">{PURPOSE[p]}</span>
                  <Badge tone={STATE[data[p]].tone} data-testid={`consent-state-${p}`}>{STATE[data[p]].label}</Badge>
                </div>
              ))}
              {data.require_for_ai && !data.ai_allowed && (
                <p className="col-span-2 text-xs text-warning-foreground">This hospital needs the patient's agreement before AI can help with their care.</p>
              )}
            </div>
          )}

          <Field label="The patient's answer" required hint={!decision ? "Ask the patient, then choose their answer and tick what it covers." : undefined}>
            <Segmented<ConsentDecision>
              value={decision as ConsentDecision}
              onChange={setDecision}
              options={[
                { value: "given", label: "Agrees" },
                { value: "refused", label: "Does not agree" },
                { value: "withdrawn", label: "Withdraws" },
              ]}
            />
          </Field>

          <div className="space-y-2">
            {(["records", "ai"] as const).map((p) => (
              <label key={p} className="flex cursor-pointer gap-3 rounded-lg border p-3 has-[button[data-state=checked]]:border-primary/50 has-[button[data-state=checked]]:bg-primary-soft/30">
                <Checkbox checked={purposes.includes(p)} onCheckedChange={(v) => toggle(p, v === true)} className="mt-0.5" aria-label={PURPOSE[p]} />
                <div className="min-w-0">
                  <div className="text-sm font-medium">{PURPOSE[p]}</div>
                  <p className="mt-0.5 text-[0.8rem] leading-relaxed text-muted-foreground">{wording(p)}</p>
                </div>
              </label>
            ))}
          </div>

          <Field label="How">
            <Segmented<ConsentMethod>
              value={method}
              onChange={setMethod}
              options={methods.map((m) => ({ value: m, label: METHOD[m].label, icon: METHOD[m].icon }))}
            />
          </Field>

          {method === "signature" && (
            <SignaturePad onChange={setSignature} />
          )}
          {method === "paper" && (
            <Field label="Scan or photo of the signed form" hint="Print the blank form, have it signed, then attach it here. It is kept with the patient's files and never read by AI.">
              <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-dashed p-3 text-sm hover:bg-muted/50">
                <Upload className="size-4 text-muted-foreground" />
                <span className="truncate">{file ? file.name : "Choose a file or take a photo"}</span>
                <input type="file" accept="image/*,application/pdf" capture="environment" className="sr-only" data-testid="consent-file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              </label>
            </Field>
          )}
          {(method === "verbal" || witness) && (
            <Field label="Witness" required={!!needWitness} hint="Someone other than you who heard the patient's answer.">
              <Input value={witness} onChange={(e) => setWitness(e.target.value)} placeholder="Name of the witness" data-testid="consent-witness" />
            </Field>
          )}

          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={someoneElse} onCheckedChange={(v) => setSomeoneElse(v === true)} />
            Someone else answers for the patient (a parent or guardian)
          </label>
          {someoneElse && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Their name"><Input value={givenBy} onChange={(e) => setGivenBy(e.target.value)} /></Field>
              <Field label="Relation"><Input value={relation} onChange={(e) => setRelation(e.target.value)} placeholder="e.g. mother" /></Field>
            </div>
          )}
          <Field label="Note (optional)"><Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} /></Field>
          {error && <p className="text-sm text-danger" role="alert">{error}</p>}

          {!!data?.history.length && (
            <div>
              <div className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Earlier answers</div>
              <ul className="divide-y rounded-lg border text-sm" data-testid="consent-history">
                {data.history.map((h) => (
                  <li key={h.id} className="flex items-center gap-3 px-3 py-2">
                    <Badge tone={STATE[h.decision].tone}>{STATE[h.decision].label}</Badge>
                    <div className="min-w-0 flex-1">
                      <div className="truncate">{PURPOSE[h.purpose]} · {METHOD[h.method].label}{h.given_by ? ` · by ${h.given_by}${h.relation ? ` (${h.relation})` : ""}` : ""}{h.witness ? ` · witness ${h.witness}` : ""}</div>
                      <div className="text-xs text-muted-foreground">{fmtDateTime(h.recorded_at)}{h.recorded_by_name ? ` · ${h.recorded_by_name}` : ""}{h.note ? ` · ${h.note}` : ""}</div>
                    </div>
                    <Button size="xs" variant="ghost" onClick={() => printConsentForm(patientId, h.id)} aria-label={`Print the ${STATE[h.decision].label.toLowerCase()} answer of ${fmtDateTime(h.recorded_at)} (${PURPOSE[h.purpose].toLowerCase()})`} title="Print this answer"><Printer /></Button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
