import { Activity, FileUp } from "lucide-react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { useMe, useOrders } from "@/api/hooks";
import type { EcgRow } from "@/api/types";
import { Dropzone } from "@/components/clinical/Dropzone";
import { PatientPicker } from "@/components/clinical/PatientPicker";
import { Button, Dialog, DialogContent, Field, Input, Select, Textarea } from "@/components/ui";
import { ApiError, uploadWithProgress } from "@/lib/api";
import { can } from "@/lib/roles";
import { fmtDate } from "@/lib/utils";
import { ACCEPT_ECG, KIND_LABEL, useEcgRefresh } from "./ecgMeta";

const AUTO = "__auto__";
type PatientRef = { id: string; full_name: string; mrn: string };

/** Upload an ECG or Holter recording (M8): for a patient, or from the cart with the patient found by the MRN in the
 * file. Analysed on this server in seconds. */
export function UploadEcgDialog({ open, onOpenChange, patient: fixed, orderId, openAfter = true }: {
  open: boolean; onOpenChange: (o: boolean) => void; patient?: PatientRef | null; orderId?: string | null; openAfter?: boolean;
}) {
  const [picked, setPicked] = useState<PatientRef | null>(null);
  const patient = fixed ?? picked;
  const { data: orders } = useOrders(patient?.id ?? "");
  const openEcgs = useMemo(
    () => (orders ?? []).filter((o) => o.ecg && !o.ecg.recording_id && ["ordered", "scheduled", "in_progress"].includes(o.status)),
    [orders],
  );
  const [file, setFile] = useState<File | null>(null);
  const [order, setOrder] = useState<string>(orderId ?? AUTO);
  const [location, setLocation] = useState("");
  const [question, setQuestion] = useState("");
  const [fs, setFs] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const refresh = useEcgRefresh();
  const navigate = useNavigate();
  const { data: me } = useMe();

  const reset = () => { setFile(null); setPicked(null); setOrder(orderId ?? AUTO); setLocation(""); setQuestion(""); setFs(""); setProgress(null); };
  const close = (o: boolean) => { if (!o && progress === null) { reset(); onOpenChange(false); } };
  const isCsv = !!file && /\.(csv|txt)$/i.test(file.name);

  const submit = async () => {
    if (!file) return;
    const form = new FormData();
    form.append("file", file);
    if (location.trim()) form.append("location", location.trim());
    if (fs.trim()) form.append("fs", fs.trim());
    if (patient) {
      if (order !== AUTO) form.append("order_id", order);
      if (question.trim()) form.append("clinical_question", question.trim());
    }
    setProgress(0);
    try {
      const r = await uploadWithProgress<EcgRow>(patient ? `/api/patients/${patient.id}/ecg` : "/api/ecg/recordings", form, setProgress);
      toast.success(`${KIND_LABEL[r.kind]} ${r.number ?? ""} uploaded`, { description: `${r.patient.name} · being analysed` });
      refresh();
      reset();
      onOpenChange(false);
      if (openAfter && can(me, "ecg.view")) navigate(`/ecg/${r.id}`);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Upload failed");
      setProgress(null);
    }
  };

  const orderOptions = [
    { value: AUTO, label: openEcgs.length ? "Find the order by itself" : "No open ECG order" },
    ...openEcgs.map((o) => ({ value: o.id, label: `${o.test_name}${o.number ? ` · ${o.number}` : ""} · ${fmtDate(o.ordered_at)}` })),
  ];

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent size="lg" title="Upload an ECG" icon={<Activity />}
        description="A 12-lead ECG or a Holter / rhythm recording: the cart's export (DICOM, HL7 aECG, MUSE, Philips, SCP, EDF, CSV) or a photo or PDF of the printout."
        footer={<>
          <Button variant="secondary" disabled={progress !== null} onClick={() => close(false)}>Cancel</Button>
          <Button disabled={!file} loading={progress !== null} onClick={submit} data-testid="ecg-upload-submit">
            {progress !== null ? `Uploading ${Math.round(progress * 100)}%` : "Upload"}
          </Button>
        </>}>
        <div className="space-y-3">
          {!fixed && (
            <Field label="Patient" hint="Leave empty for a file from the cart: the patient is found by the MRN written in it.">
              <PatientPicker value={picked} onChange={setPicked} placeholder="Find by the MRN in the file" />
            </Field>
          )}
          <Dropzone onFiles={(f) => setFile(f[0] ?? null)} multiple={false} accept={ACCEPT_ECG} compact hint="One recording · up to 300 MB">
            {file ? <div className="flex items-center gap-2 text-sm"><FileUp className="size-4" /><b className="truncate">{file.name}</b> · {(file.size / 1024).toFixed(0)} KB · click to change</div> : undefined}
          </Dropzone>
          {patient && (
            <Field label="Answers the order" hint="The patient's open ECG or Holter order is linked by itself when there is only one.">
              <Select value={order} onValueChange={setOrder} options={orderOptions} />
            </Field>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Where it was taken" hint="Shown on critical alerts, e.g. Emergency bed 4."><Input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="OPD, ward or bed" /></Field>
            {isCsv && <Field label="Samples per second" hint="Only if the CSV does not say."><Input inputMode="numeric" value={fs} onChange={(e) => setFs(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="e.g. 500" /></Field>}
            {patient && <Field label="Clinical question" className="sm:col-span-2"><Textarea rows={2} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="From the order — or why the ECG was taken" /></Field>}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
