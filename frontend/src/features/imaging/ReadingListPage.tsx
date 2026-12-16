import { AlertTriangle, ImageUp, ScanLine, Search } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { useMe } from "@/api/hooks";
import type { ImagingStudyRow } from "@/api/types";
import { Badge, Button, Card, EmptyState, Input, PageHeader, Segmented, Skeleton } from "@/components/ui";
import { can } from "@/lib/roles";
import { cn, fmtRelative } from "@/lib/utils";
import { STUDY_STATUS, useReadingList } from "./imagingMeta";
import { UploadStudyDialog } from "./UploadStudyDialog";

type View = "to_read" | "signed" | "failed" | "all";

/** Imaging (M6): studies waiting to be read, then signed ones. */
export default function ReadingListPage() {
  const { data: me } = useMe();
  const [view, setView] = useState<View>("to_read");
  const [q, setQ] = useState("");
  const [upload, setUpload] = useState(false);
  const { data, isLoading, isFetching } = useReadingList({ status: view, q: q.trim() || undefined } as { status: string; q?: string }, can(me, "imaging.view"));
  const counts = data?.counts ?? {};
  const n = (k: string) => (counts[k] ? ` ${counts[k]}` : "");
  return (
    <div className="space-y-4" data-testid="reading-list">
      <PageHeader eyebrow="Imaging" title="Scans and images"
        description="X-rays, CT, MRI, ultrasound and other pictures. The AI writes a first draft; a radiologist or doctor checks and signs it, and it goes to the doctor who asked."
        actions={can(me, "imaging.upload") && <Button onClick={() => setUpload(true)} data-testid="study-upload-open"><ImageUp /> Upload a study</Button>} />
      <Card className="card-pad space-y-3">
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
          <Segmented<View> value={view} onChange={setView} options={[
            { value: "to_read", label: `To read${n("to_read")}` }, { value: "signed", label: "Signed" },
            { value: "failed", label: `AI failed${n("failed")}` }, { value: "all", label: "All" },
          ]} />
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Patient, MRN, study number or title" className="pl-8" aria-label="Search studies" />
          </div>
        </div>
        {!can(me, "imaging.view") ? (
          <EmptyState compact icon={<ScanLine />} title="You upload studies here" description="Reading and signing scans is for radiologists and doctors, so the list is not shown to your role. Use Upload a study above." />
        ) : isLoading ? <Skeleton className="h-48" /> : !data?.studies.length ? (
          <EmptyState compact icon={<ScanLine />} title={view === "to_read" ? "Nothing to read" : "No studies here"}
            description={view === "to_read" ? "Uploaded scans appear here with an AI draft, ready to check and sign." : undefined} />
        ) : (
          <ul className={cn("space-y-2 transition-opacity", isFetching && "opacity-80")}>{data.studies.map((s) => <Row key={s.id} s={s} />)}</ul>
        )}
      </Card>
      {upload && <UploadStudyDialog open onOpenChange={setUpload} />}
    </div>
  );
}

function Row({ s }: { s: ImagingStudyRow }) {
  const st = STUDY_STATUS[s.status];
  return (
    <li>
      <Link to={`/imaging/${s.id}`} data-testid="study-row"
        className={cn("flex flex-wrap items-center gap-3 rounded-xl border bg-card/70 px-3.5 py-2.5 transition hover:border-primary/40 hover:bg-card", s.has_red_flag && "border-danger/40")}>
        <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-subtle"><ScanLine className="size-4" /></div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{s.patient.name}</span>
            <span className="text-[0.78rem] text-muted-foreground">{s.patient.mrn}</span>
            {s.has_red_flag && <Badge tone="danger"><AlertTriangle /> Urgent</Badge>}
            {s.has_discrepancy && <Badge tone="warning">Check</Badge>}
          </div>
          <div className="truncate text-[0.8rem] text-muted-foreground">
            {s.title}{s.number ? ` · ${s.number}` : ""} · {s.images} file{s.images === 1 ? "" : "s"}
            {s.impression ? ` — ${s.impression.split("\n")[0]}` : ""}
          </div>
        </div>
        <div className="text-right">
          <Badge tone={st.tone}>{st.label}</Badge>
          <div className="mt-0.5 text-[0.72rem] text-muted-foreground">{s.signed_at ? `Signed ${fmtRelative(s.signed_at)}` : fmtRelative(s.created_at)}</div>
        </div>
      </Link>
    </li>
  );
}
