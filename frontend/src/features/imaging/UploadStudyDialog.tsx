import { FolderOpen, ImagePlus, ScanLine, X } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { useMe, useOrders } from "@/api/hooks";
import type { ImagingStudyRow } from "@/api/types";
import { Dropzone } from "@/components/clinical/Dropzone";
import { PatientPicker } from "@/components/clinical/PatientPicker";
import { Button, Dialog, DialogContent, Field, Input, Select, SwitchRow, Textarea } from "@/components/ui";
import { ApiError, uploadWithProgress } from "@/lib/api";
import { can } from "@/lib/roles";
import { fmtDate } from "@/lib/utils";
import { MODALITIES, useImagingRefresh } from "./imagingMeta";

const AUTO = "__auto__";
const ACCEPT_SCANS = ".dcm,.dicom,.png,.jpg,.jpeg,.webp,.pdf,application/dicom,image/*,application/pdf";
const MAX_FILES = 300;

type PatientRef = { id: string; full_name: string; mrn: string };

/** Upload a study (M6.3): the images (photos, DICOM files or a whole DICOM folder) and any report that came with
 * them, for a patient and — when there is one — the scan order it answers. */
export function UploadStudyDialog({ open, onOpenChange, patient: fixed, orderId, openAfter = true }: {
  open: boolean; onOpenChange: (o: boolean) => void; patient?: PatientRef | null; orderId?: string | null; openAfter?: boolean;
}) {
  const [picked, setPicked] = useState<PatientRef | null>(null);
  const patient = fixed ?? picked;
  const { data: orders } = useOrders(patient?.id ?? "");
  const openScans = useMemo(
    () => (orders ?? []).filter((o) => o.imaging && !o.imaging.study_id && ["ordered", "scheduled", "in_progress"].includes(o.status)),
    [orders],
  );
  const [files, setFiles] = useState<File[]>([]);
  const [order, setOrder] = useState<string>(orderId ?? AUTO);
  const [modality, setModality] = useState(AUTO);
  const [bodyPart, setBodyPart] = useState("");
  const [title, setTitle] = useState("");
  const [question, setQuestion] = useState("");
  const [analyze, setAnalyze] = useState(true);
  const [progress, setProgress] = useState<number | null>(null);
  const folder = useRef<HTMLInputElement>(null);
  const refresh = useImagingRefresh();
  const navigate = useNavigate();
  const { data: me } = useMe();

  const add = (more: File[]) => {
    // A DICOM folder brings DICOMDIR and other index files along; keep the pictures and reports.
    const useful = more.filter((f) => !/^(dicomdir|.*\.(txt|xml|htm|html|ini|exe|inf|db))$/i.test(f.name));
    setFiles((cur) => {
      const seen = new Set(cur.map((f) => `${f.name}:${f.size}`));
      return [...cur, ...useful.filter((f) => !seen.has(`${f.name}:${f.size}`))].slice(0, MAX_FILES);
    });
  };
  const reset = () => {
    setFiles([]); setPicked(null); setOrder(orderId ?? AUTO); setModality(AUTO); setBodyPart(""); setTitle(""); setQuestion(""); setProgress(null);
  };
  const close = (o: boolean) => { if (!o && progress === null) { reset(); onOpenChange(false); } };

  const submit = async () => {
    if (!patient || !files.length) return;
    const form = new FormData();
    files.forEach((f) => form.append("files", f));
    if (order !== AUTO) form.append("order_id", order);
    if (modality !== AUTO) form.append("modality", modality);
    if (bodyPart.trim()) form.append("body_part", bodyPart.trim());
    if (title.trim()) form.append("title", title.trim());
    if (question.trim()) form.append("clinical_question", question.trim());
    form.append("analyze", String(analyze));
    setProgress(0);
    try {
      const s = await uploadWithProgress<ImagingStudyRow>(`/api/patients/${patient.id}/imaging`, form, setProgress);
      toast.success(`Uploaded ${s.title}`, { description: s.status === "processing" ? "The AI is drafting the report." : s.number ?? undefined });
      refresh();
      reset();
      onOpenChange(false);
      if (openAfter && can(me, "imaging.view")) navigate(`/imaging/${s.id}`);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Upload failed");
      setProgress(null);
    }
  };

  const orderOptions = [
    { value: AUTO, label: openScans.length ? "Find the order by itself" : "No open scan order" },
    ...openScans.map((o) => ({ value: o.id, label: `${o.test_name}${o.number ? ` · ${o.number}` : ""} · ${fmtDate(o.ordered_at)}` })),
  ];
  const size = files.reduce((n, f) => n + f.size, 0);

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent size="lg" title="Upload a scan" icon={<ScanLine />}
        description="X-ray, CT, MRI, ultrasound, eye, skin or slide images — photos, DICOM files or a whole DICOM folder — and the report if one came with them."
        footer={<>
          <Button variant="secondary" disabled={progress !== null} onClick={() => close(false)}>Cancel</Button>
          <Button disabled={!patient || !files.length} loading={progress !== null} onClick={submit} data-testid="study-upload-submit">
            {progress !== null ? `Uploading ${Math.round(progress * 100)}%` : "Upload"}
          </Button>
        </>}>
        <div className="space-y-3">
          {!fixed && (
            <Field label="Patient" required><PatientPicker value={picked} onChange={setPicked} /></Field>
          )}
          <Dropzone onFiles={add} accept={ACCEPT_SCANS} compact hint="DICOM (.dcm), PNG, JPG or PDF · several files make one study">
            {files.length ? (
              <div className="text-sm"><b>{files.length}</b> file{files.length > 1 ? "s" : ""} · {(size / 1024 / 1024).toFixed(1)} MB · drop or click to add more</div>
            ) : undefined}
          </Dropzone>
          <div className="flex flex-wrap items-center gap-2">
            <input ref={folder} type="file" className="hidden" multiple
              // A whole DICOM folder from a CD or USB stick
              {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
              onChange={(e) => { add(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
            <Button size="sm" variant="secondary" onClick={() => folder.current?.click()}><FolderOpen /> Add a DICOM folder</Button>
            {!!files.length && <Button size="sm" variant="ghost" onClick={() => setFiles([])}><X /> Clear</Button>}
          </div>
          {!!files.length && (
            <ul className="max-h-28 space-y-0.5 overflow-y-auto rounded-lg bg-subtle px-3 py-2 text-[0.75rem]" data-testid="study-files">
              {files.slice(0, 50).map((f) => (
                <li key={`${f.name}:${f.size}`} className="flex items-center gap-2"><ImagePlus className="size-3 text-muted-foreground" /><span className="truncate">{f.webkitRelativePath || f.name}</span><span className="ml-auto text-muted-foreground">{Math.ceil(f.size / 1024)} KB</span></li>
              ))}
              {files.length > 50 && <li className="text-muted-foreground">… and {files.length - 50} more</li>}
            </ul>
          )}
          {patient && (
            <Field label="Answers the order" hint="The patient's open scan order is linked by itself when there is only one.">
              <Select value={order} onValueChange={setOrder} options={orderOptions} />
            </Field>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Kind of study" hint="On Detect it is read from the DICOM file, the order or the file name. For a photo (eye, skin, slide) choose it here: a plain picture does not say what it is.">
              <Select value={modality} onValueChange={setModality}
                options={[{ value: AUTO, label: "Detect" }, ...MODALITIES.map((m) => ({ value: m.value, label: m.label, group: m.discipline }))]} />
            </Field>
            <Field label="Body part"><Input value={bodyPart} onChange={(e) => setBodyPart(e.target.value)} placeholder="Detect" /></Field>
            <Field label="Title" className="sm:col-span-2"><Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="From the order, or e.g. X-ray chest PA" /></Field>
            <Field label="Clinical question" className="sm:col-span-2"><Textarea rows={2} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="From the order — or why the scan was done" /></Field>
          </div>
          <SwitchRow label="Draft the report with AI now" description="The radiologist checks and signs it. Not done for patients who have not agreed to AI." checked={analyze} onCheckedChange={setAnalyze} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
