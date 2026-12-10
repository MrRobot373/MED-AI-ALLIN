import { useQueryClient } from "@tanstack/react-query";
import { ArrowRightLeft } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button, Dialog, DialogContent, Field, Input } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { PatientPicker } from "./PatientPicker";

type Picked = { id: string; full_name: string; mrn: string } | null;

/** File a report under the right patient: everything read from it leaves this chart and it is read again there. */
export function MoveDocumentDialog({ open, onOpenChange, doc, fromPatientId, onMoved }: {
  open: boolean; onOpenChange: (o: boolean) => void; doc: { id: string; title: string; identity_detail?: string | null };
  fromPatientId: string; onMoved?: () => void;
}) {
  const [target, setTarget] = useState<Picked>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const qc = useQueryClient();
  useEffect(() => { if (open) { setTarget(null); setReason(doc.identity_detail ? "Name or number on the report is another patient's" : ""); } }, [open, doc.identity_detail]);
  const move = async () => {
    if (!target) return;
    setBusy(true);
    try {
      await api(`/api/documents/${doc.id}/move`, { method: "POST", body: { patient_id: target.id, reason } });
      qc.invalidateQueries({ queryKey: ["patient", fromPatientId] });
      qc.invalidateQueries({ queryKey: ["patient", target.id] });
      qc.invalidateQueries({ queryKey: ["inbox"] });
      toast.success(`Moved to ${target.full_name}`, { description: "It is being read again for that patient." });
      onOpenChange(false);
      onMoved?.();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not move the report");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        icon={<ArrowRightLeft />}
        title="Move to the right patient"
        description={`“${doc.title}” — anything read from it is taken off this chart.`}
        footer={<>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={move} loading={busy} disabled={!target || target.id === fromPatientId || reason.trim().length < 3} data-testid="move-confirm">Move report</Button>
        </>}
      >
        <div className="space-y-4" data-testid="move-dialog">
          {doc.identity_detail && <p className="rounded-lg bg-danger-soft p-3 text-sm text-danger-foreground">{doc.identity_detail}</p>}
          <Field label="Patient" hint="Search by name, or by the exact patient number or phone on the report.">
            <PatientPicker value={target} onChange={setTarget} allowOutside placeholder="Find the patient" />
          </Field>
          <Field label="Why"><Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} data-testid="move-reason" /></Field>
        </div>
      </DialogContent>
    </Dialog>
  );
}
