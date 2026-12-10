import { Activity, ArrowRightLeft, ChevronLeft, FileText, ImageUp, Pencil, ShieldAlert } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { useMe, usePatientDocuments, useSite } from "@/api/hooks";
import { CustomFieldValues } from "@/components/clinical/CustomFields";
import type { DocumentItem, Patient } from "@/api/types";
import { MoveDocumentDialog } from "@/components/clinical/MoveDocumentDialog";
import { DocStatusBadge } from "@/components/clinical/badges";
import { Avatar, Button, Card, CardHeader, EmptyState, KeyValue, Skeleton } from "@/components/ui";
import { ConsentCard, ConsentDialog, useConsentParam } from "@/features/consent/ConsentDialog";
import { PatientFormDialog } from "@/features/patients/PatientFormDialog";
import { fmtDate, sexLabel } from "@/lib/utils";
import { UploadStudyDialog } from "@/features/imaging/UploadStudyDialog";
import { UploadEcgDialog } from "@/features/ecg/UploadEcgDialog";
import { hasModule } from "@/lib/modules";
import { can } from "@/lib/roles";
import { ReportUpload } from "./ReportUpload";

/** The front desk sees registration details and paperwork only — never clinical content. */
export function FrontDeskPatient({ patient }: { patient: Patient }) {
  const { data: site } = useSite();
  const { data: docs, isLoading } = usePatientDocuments(patient.id);
  const [edit, setEdit] = useState(false);
  const [consentOpen, setConsentOpen] = useConsentParam();
  const [moving, setMoving] = useState<DocumentItem | null>(null);
  const { data: me } = useMe();
  const [scan, setScan] = useState(false);
  const scans = hasModule(me, "imaging") && can(me, "imaging.upload");
  const [ecg, setEcg] = useState(false);
  const ecgs = hasModule(me, "ecg") && can(me, "ecg.upload");
  return (
    <div className="space-y-[var(--gap)]">
      <div className="flex flex-wrap items-center gap-3">
        <Link to="/" className="glass flex size-10 items-center justify-center rounded-full border border-white/70 text-muted-foreground shadow-card dark:border-white/[0.06]" aria-label="Back"><ChevronLeft className="size-4" /></Link>
        <Avatar name={patient.full_name} size="lg" />
        <div>
          <h1 className="text-[1.35rem] font-semibold tracking-tight">{patient.full_name}</h1>
          <div className="text-[0.8rem] text-muted-foreground">{patient.mrn} · {patient.age ?? "—"} y · {sexLabel(patient.sex)}</div>
        </div>
        <Button variant="secondary" className="ml-auto rounded-full" onClick={() => setEdit(true)}><Pencil /> Edit details</Button>
      </div>
      {ecg && <UploadEcgDialog open onOpenChange={setEcg} openAfter={false} patient={{ id: patient.id, full_name: patient.full_name, mrn: patient.mrn }} />}
      {scan && <UploadStudyDialog open onOpenChange={setScan} openAfter={false} patient={{ id: patient.id, full_name: patient.full_name, mrn: patient.mrn }} />}
      <div className="grid gap-[var(--gap)] lg:grid-cols-[1fr_1.2fr]">
        <Card>
          <CardHeader title="Registration" />
          <div className="card-pad divide-y divide-border/60">
            <KeyValue label="Date of birth" value={fmtDate(patient.date_of_birth)} />
            <KeyValue label="Phone" value={patient.phone ?? "—"} />
            <KeyValue label="Email" value={patient.email ?? "—"} />
            <KeyValue label="Address" value={patient.address ?? "—"} />
            <KeyValue label="Blood group" value={patient.blood_group ?? "—"} />
            <CustomFieldValues fields={site?.fields.patient ?? []} values={patient.extra} />
          </div>
        </Card>
        <div className="min-w-0 space-y-[var(--gap)]">
          <ConsentCard patientId={patient.id} onRecord={() => setConsentOpen(true)} />
          <Card>
            <CardHeader title="Upload a report" description="Goes to the doctor for review"
              actions={(scans || ecgs) && <div className="flex gap-1.5">{scans && <Button size="sm" variant="secondary" className="rounded-full" onClick={() => setScan(true)} data-testid="desk-upload-scan"><ImageUp /> Scan images</Button>}{ecgs && <Button size="sm" variant="secondary" className="rounded-full" onClick={() => setEcg(true)} data-testid="desk-upload-ecg"><Activity /> ECG</Button>}</div>} />
            <div className="card-pad"><ReportUpload patientId={patient.id} /></div>
          </Card>
          <Card>
            <CardHeader title="Filed documents" description="Titles and processing status" />
            <div className="card-pad">
              {isLoading ? <Skeleton className="h-24" /> : !docs?.length ? <EmptyState compact icon={<FileText />} title="Nothing filed yet" /> : (
                <ul className="divide-y divide-border/60" data-testid="filed-docs">{docs.map((d) => (
                  <li key={d.id} className="py-2 text-[0.82rem]">
                    <div className="flex items-center gap-3"><FileText className="size-4 text-muted-foreground" /><span className="min-w-0 flex-1 truncate font-medium">{d.title}</span><span className="text-xs text-muted-foreground">{fmtDate(d.document_date ?? d.created_at)}</span><DocStatusBadge status={d.status} /></div>
                    {d.identity_status === "mismatch" && (
                      <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-danger-soft px-3 py-2 text-xs text-danger-foreground" data-testid="wrong-patient">
                        <ShieldAlert className="size-4 shrink-0" />
                        <span className="min-w-0 flex-1"><b>This may be another patient's report.</b> {d.identity_detail} It is set aside until it is checked.</span>
                        <Button size="xs" variant="secondary" onClick={() => setMoving(d)}><ArrowRightLeft /> Move to the right patient</Button>
                      </div>
                    )}
                  </li>
                ))}</ul>
              )}
            </div>
          </Card>
        </div>
      </div>
      <PatientFormDialog open={edit} onOpenChange={setEdit} patient={patient} />
      {moving && <MoveDocumentDialog open onOpenChange={(o) => !o && setMoving(null)} doc={moving} fromPatientId={patient.id} />}
      <ConsentDialog open={consentOpen} onOpenChange={setConsentOpen} patientId={patient.id} patientName={patient.full_name} />
    </div>
  );
}
