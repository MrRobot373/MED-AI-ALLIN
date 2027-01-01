import { BadgeCheck, CircleAlert, CircleX } from "lucide-react";
import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router";

interface Result {
  valid: boolean; status: string; organisation?: string | null; doctor?: string | null; registration_no?: string | null;
  issued_on?: string | null; number?: string | null; type?: string | null; version?: number | null; medicines?: number;
}
const KINDS: Record<string, string> = { rx: "Prescription", letter: "Certificate or letter", imaging: "Imaging report", ecg: "ECG report" };

/** Opened from the QR code on a printed prescription, letter or report. No sign-in: says only whether the paper is genuine. */
export default function VerifyPage() {
  const { kind = "", id = "" } = useParams();
  const [params] = useSearchParams();
  const [res, setRes] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const label = KINDS[kind] ?? "Document";

  useEffect(() => {
    document.title = `Check a ${label.toLowerCase()} · MED-AI`;
    if (!KINDS[kind]) { setError("This is not a MED-AI verification link."); return; }
    fetch(`/api/verify/${encodeURIComponent(kind)}/${encodeURIComponent(id)}?s=${encodeURIComponent(params.get("s") ?? "")}`)
      .then(async (r) => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.detail || "This document could not be verified."); setRes(d); })
      .catch((e) => setError(e.message));
  }, [kind, id, params, label]);

  const row = (k: string, v?: string | number | null) => (v === undefined || v === null || v === "" ? null : (
    <div className="flex justify-between gap-4 border-b py-2 text-sm last:border-0"><dt className="text-muted-foreground">{k}</dt><dd className="text-right font-medium">{v}</dd></div>
  ));
  return (
    <main className="mx-auto min-h-dvh max-w-md bg-background p-5 text-foreground">
      <h1 className="text-lg font-semibold">Check a {label.toLowerCase()}</h1>
      {!res && !error && <p className="mt-3 text-sm text-muted-foreground">Checking…</p>}
      {error && (
        <div role="alert" className="mt-4 flex gap-3 rounded-xl border border-danger/40 bg-danger/10 p-4 text-sm">
          <CircleX className="size-5 shrink-0 text-danger" /><div><p className="font-semibold">Not verified</p><p className="mt-1">{error} Ask the issuing clinic.</p></div>
        </div>
      )}
      {res && (
        <>
          <div role="status" className={`mt-4 flex gap-3 rounded-xl border p-4 text-sm ${res.valid ? "border-success/40 bg-success/10" : "border-warning/40 bg-warning/10"}`}>
            {res.valid ? <BadgeCheck className="size-5 shrink-0 text-success" /> : <CircleAlert className="size-5 shrink-0 text-warning" />}
            <div>
              <p className="font-semibold">{res.valid ? `Genuine ${label.toLowerCase()}` : `This ${label.toLowerCase()} is ${res.status}`}</p>
              <p className="mt-1">{res.valid ? "It was issued by the clinic below and has not been withdrawn." : "It was issued by the clinic below but is no longer valid as printed. Ask the clinic for the current version."}</p>
            </div>
          </div>
          <dl className="mt-4 rounded-xl border px-4">
            {row("Issued by", res.organisation)}
            {row("Doctor", res.doctor)}
            {row("Registration no.", res.registration_no)}
            {row("Type", res.type)}
            {row("Number", res.number)}
            {row("Version", res.version)}
            {row("Date", res.issued_on)}
            {row("Medicines", res.medicines)}
          </dl>
          <p className="mt-4 text-xs text-muted-foreground">For privacy this page shows no patient or clinical details. Compare them with the paper in your hand.</p>
        </>
      )}
    </main>
  );
}
