import { Activity, Upload } from "lucide-react";
import { useState } from "react";
import { useMe } from "@/api/hooks";
import { Button, Card, CardHeader, EmptyState, Skeleton } from "@/components/ui";
import { EcgRowItem } from "@/features/ecg/EcgListPage";
import { usePatientEcgs } from "@/features/ecg/ecgMeta";
import { UploadEcgDialog } from "@/features/ecg/UploadEcgDialog";
import { can } from "@/lib/roles";
import { useWorkspace } from "./context";

/** The patient's ECGs and Holter recordings (M8), newest first, with the signed interpretation. */
export default function EcgTab() {
  const { patient } = useWorkspace();
  const { data: me } = useMe();
  const { data, isLoading } = usePatientEcgs(patient.id, can(me, "ecg.view"));
  const [upload, setUpload] = useState(false);
  return (
    <Card>
      <CardHeader title="ECG" description="12-lead ECGs and Holter recordings, pre-read by the engine and signed by a cardiologist"
        actions={can(me, "ecg.upload") && <Button size="sm" variant="strong" className="rounded-full" onClick={() => setUpload(true)} data-testid="patient-ecg-upload"><Upload /> Upload</Button>} />
      <div className="card-pad">
        {!can(me, "ecg.view") ? <p className="text-[0.85rem] text-muted-foreground">You can upload ECGs for this patient; the cardiology team reads them.</p>
          : isLoading ? <Skeleton className="h-40" /> : !data?.length ? (
            <EmptyState compact icon={<Activity />} title="No ECGs yet" description="Uploaded ECGs appear here; a cardiologist signs the report." />
          ) : <ul className="space-y-2" data-testid="patient-ecgs">{data.map((r) => <EcgRowItem key={r.id} r={r} showPatient={false} />)}</ul>}
      </div>
      {upload && <UploadEcgDialog open onOpenChange={setUpload} patient={{ id: patient.id, full_name: patient.full_name, mrn: patient.mrn }} />}
    </Card>
  );
}
