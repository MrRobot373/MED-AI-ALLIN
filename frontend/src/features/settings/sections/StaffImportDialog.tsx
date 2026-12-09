import { useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Download, FileUp } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge, Button, Dialog, DialogContent, Table, TBody, TD, TH, THead, TR } from "@/components/ui";
import { api, ApiError } from "@/lib/api";

interface Row { row: number; email: string; full_name: string; status: "ok" | "exists" | "error" | "created"; error?: string; role?: string; scope?: string; temporary_password?: string }
interface Result { dry_run: boolean; rows: Row[]; will_create?: number; created?: number }

const TONE = { ok: "primary", created: "success", exists: "neutral", error: "danger" } as const;
const LABEL = { ok: "Will be added", created: "Added", exists: "Already has an account", error: "Problem" };
const SAMPLE = "Name,Email,Role,Title,Specialty,Phone,Departments,Works for\nDr Anil Mehta,anil@hospital.in,Clinician,Dr.,Cardiology,,OPD,\nRiya Shah,riya@hospital.in,Front desk,,,,,anil@hospital.in\n";

/** Bulk import of staff from a CSV or Excel file (M2.5): checked first, then created with one-time passwords. */
export function StaffImportDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const close = (o: boolean) => { if (!o) { setFile(null); setResult(null); } onOpenChange(o); };

  const send = async (f: File, dryRun: boolean) => {
    setBusy(true);
    const body = new FormData();
    body.append("file", f);
    body.append("dry_run", String(dryRun));
    try {
      const r = await api<Result>("/api/users/import", { method: "POST", body });
      setResult(r);
      if (!dryRun) { toast.success(`${r.created} ${r.created === 1 ? "person" : "people"} added`); qc.invalidateQueries({ queryKey: ["users"] }); qc.invalidateQueries({ queryKey: ["roles"] }); }
    } catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not read the file"); } finally { setBusy(false); }
  };
  const created = result?.rows.filter((r) => r.temporary_password) ?? [];
  const passwordsCsv = () => "Name,Email,Temporary password\n" + created.map((r) => `"${r.full_name}",${r.email},${r.temporary_password}`).join("\n") + "\n";
  const download = (name: string, text: string) => {
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([text], { type: "text/csv" })), download: name });
    a.click(); URL.revokeObjectURL(a.href);
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent
        size="xl"
        icon={<FileUp />}
        title="Import staff"
        description="One row per person: Name and Email are required; Role, Title, Specialty, Phone, Departments (separated by ;) and Works for (doctors' emails) are optional."
        footer={result && !result.dry_run ? <Button onClick={() => close(false)}>Done</Button> : <>
          <Button variant="ghost" className="mr-auto" onClick={() => download("staff-template.csv", SAMPLE)}><Download /> Template</Button>
          <Button variant="secondary" onClick={() => close(false)}>Cancel</Button>
          <Button loading={busy} disabled={!file || !result?.will_create} onClick={() => file && send(file, false)}><Check /> Add {result?.will_create ?? ""} {result?.will_create === 1 ? "person" : "people"}</Button>
        </>}
      >
        <div className="space-y-4">
          {!(result && !result.dry_run) && (
            <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-dashed px-4 py-3 text-sm hover:bg-muted">
              <FileUp className="size-4 text-primary" />
              <span>{file ? file.name : "Choose a .csv or .xlsx file"}</span>
              <input type="file" accept=".csv,.xlsx,.tsv,.txt" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) { setFile(f); setResult(null); send(f, true); } }} />
            </label>
          )}
          {created.length > 0 && (
            <div className="rounded-lg border border-warning/30 bg-warning-soft px-3 py-2.5 text-xs text-warning-foreground" data-testid="import-passwords">
              Temporary passwords are shown only now. Give each person theirs; they choose their own at first sign-in.
              <div className="mt-2 flex gap-2">
                <Button size="xs" variant="secondary" onClick={async () => { await navigator.clipboard.writeText(passwordsCsv()); toast.success("Copied"); }}><Copy /> Copy all</Button>
                <Button size="xs" variant="secondary" onClick={() => download("staff-passwords.csv", passwordsCsv())}><Download /> Download</Button>
              </div>
            </div>
          )}
          {result && (
            <div className="max-h-[50vh] overflow-y-auto rounded-lg border">
              <Table>
                <THead><TR><TH>Row</TH><TH>Person</TH><TH>Role</TH><TH>Status</TH>{created.length > 0 && <TH>Temporary password</TH>}</TR></THead>
                <TBody>
                  {result.rows.map((r) => (
                    <TR key={r.row}>
                      <TD className="num text-xs text-muted-foreground">{r.row}</TD>
                      <TD><div className="font-medium">{r.full_name || "—"}</div><div className="text-xs text-muted-foreground">{r.email || "—"}</div></TD>
                      <TD className="text-xs">{r.role ?? "—"}{r.scope === "assigned" && <span className="text-muted-foreground"> · only assigned</span>}</TD>
                      <TD><Badge tone={TONE[r.status]}>{LABEL[r.status]}</Badge>{r.error && <div className="mt-0.5 text-xs text-danger">{r.error}</div>}</TD>
                      {created.length > 0 && <TD className="font-mono text-xs">{r.temporary_password ?? ""}</TD>}
                    </TR>
                  ))}
                </TBody>
              </Table>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
