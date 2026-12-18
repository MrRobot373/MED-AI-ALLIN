import { AlertTriangle, ImageUp, ScanLine } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { useMe } from "@/api/hooks";
import { Badge, Button, Card, CardHeader, EmptyState, Skeleton } from "@/components/ui";
import { STUDY_STATUS, usePatientStudies } from "@/features/imaging/imagingMeta";
import { UploadStudyDialog } from "@/features/imaging/UploadStudyDialog";
import { can } from "@/lib/roles";
import { fmtDate } from "@/lib/utils";
import { useWorkspace } from "./context";

/** The patient's scans and images (M6.7), newest first, with the signed impression. */
export default function ScansTab() {
  const { patient } = useWorkspace();
  const { data: me } = useMe();
  const { data, isLoading } = usePatientStudies(patient.id, can(me, "imaging.view"));
  const [upload, setUpload] = useState(false);
  return (
    <Card>
      <CardHeader title="Scans & images" description="X-rays, CT, MRI, ultrasound and other pictures, with the report once it is signed"
        actions={can(me, "imaging.upload") && <Button size="sm" variant="strong" className="rounded-full" onClick={() => setUpload(true)}><ImageUp /> Upload</Button>} />
      <div className="card-pad">
        {!can(me, "imaging.view") ? (
          <EmptyState compact icon={<ScanLine />} title="Scans are not part of your role" description={can(me, "imaging.upload") ? "You can upload a study; doctors and radiologists see the scans and reports." : "Ask your administrator if you need to see scans."} />
        ) : isLoading ? <Skeleton className="h-40" /> : !data?.length ? (
          <EmptyState compact icon={<ScanLine />} title="No scans yet" description="Uploaded studies appear here; the AI drafts a report for the radiologist or doctor to sign." />
        ) : (
          <ul className="space-y-2" data-testid="patient-scans">
            {data.map((s) => {
              const st = STUDY_STATUS[s.status];
              return (
                <li key={s.id}>
                  <Link to={`/imaging/${s.id}`} className="flex flex-wrap items-start gap-3 rounded-xl border bg-card/70 px-3.5 py-2.5 transition hover:border-primary/40">
                    <ScanLine className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{s.title}</span>
                        <Badge tone={st.tone}>{st.label}</Badge>
                        {s.has_red_flag && <Badge tone="danger"><AlertTriangle /> Urgent</Badge>}
                      </div>
                      {s.impression && s.status === "signed" && <p className="mt-0.5 line-clamp-2 whitespace-pre-line text-[0.8rem]">{s.impression}</p>}
                      <div className="text-[0.74rem] text-muted-foreground">
                        {fmtDate(s.study_date ?? s.created_at)}{s.number ? ` · ${s.number}` : ""} · {s.images} file{s.images === 1 ? "" : "s"}{s.signed_by ? ` · signed by ${s.signed_by}` : ""}
                      </div>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {upload && <UploadStudyDialog open onOpenChange={setUpload} patient={{ id: patient.id, full_name: patient.full_name, mrn: patient.mrn }} />}
    </Card>
  );
}
