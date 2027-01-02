import { useQueryClient } from "@tanstack/react-query";
import { CURRENT_CONDITION, NKDA } from "@/lib/utils";
import {
  Activity, AlertTriangle, Archive, ArchiveRestore, CalendarClock, ChevronDown, ChevronLeft, Download, IdCard, Eye, FileText, FlaskConical, LayoutDashboard,
  Mail, MessagesSquare, MoreHorizontal, Pill, Pencil, Stethoscope, Trash2, Wand2, HeartPulse, ClipboardPen, Microscope, FileSignature, ShieldCheck, ScanLine, Waves,
} from "lucide-react";
import { useState } from "react";
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate, useParams } from "react-router";
import { usePageTitle } from "@/lib/pageTitle";
import { ConsentBadge, ConsentDialog, useConsentParam } from "@/features/consent/ConsentDialog";
import { toast } from "sonner";
import { useMe, useOverview, usePatient, useSite, useToday } from "@/api/hooks";
import { answerText } from "@/components/clinical/CustomFields";
import { FrontDeskPatient } from "@/features/frontdesk/FrontDeskPatient";
import { hasModule, TOOL_MODULES, type ModuleKey } from "@/lib/modules";
import { can, canChart, isFrontDesk, isAdmin } from "@/lib/roles";
import {
  Avatar, Badge, Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, EmptyState, Skeleton,
} from "@/components/ui";
import { ConfirmDialog } from "@/components/clinical/ConfirmDialog";
import { ChartAccessDialog } from "./ChartAccessDialog";
import { PatientFormDialog } from "@/features/patients/PatientFormDialog";
import { api } from "@/lib/api";
import { cn, fmtDate, sexLabel } from "@/lib/utils";

const TABS: { to: string; label: string; icon: typeof Activity; end?: boolean; module?: ModuleKey | ModuleKey[] }[] = [
  { to: "", label: "Overview", icon: LayoutDashboard, end: true },
  { to: "consult", label: "Consultation", icon: ClipboardPen, module: "consult" },
  { to: "timeline", label: "Timeline", icon: Activity },
  { to: "documents", label: "Reports", icon: FileText },
  { to: "imaging", label: "Scans", icon: ScanLine, module: "imaging" },
  { to: "ecg", label: "ECG", icon: Waves, module: "ecg" },
  { to: "results", label: "Results", icon: FlaskConical },
  { to: "orders", label: "Orders", icon: Microscope, module: "orders" },
  { to: "prescriptions", label: "Prescriptions", icon: FileSignature, module: "consult" },
  { to: "letters", label: "Letters", icon: Mail, module: "letters" },
  { to: "medications", label: "Medications", icon: Pill },
  { to: "problems", label: "Problems", icon: HeartPulse },
  { to: "encounters", label: "Encounters", icon: CalendarClock },
  { to: "assistant", label: "Assistant", icon: MessagesSquare, module: "ai_assistant" },
  { to: "tools", label: "Clinical tools", icon: Wand2, module: TOOL_MODULES },
];

/** The chart's 15 pages in six places: the daily ones stay in view, the rest sit under a name that says what is inside. */
type ChartTab = (typeof TABS)[number];
const GROUPS: ({ tab: string } | { menu: string; icon: typeof Activity; tabs: string[] })[] = [
  { tab: "" },
  { tab: "consult" },
  { menu: "Orders & results", icon: Microscope, tabs: ["orders", "results", "imaging", "ecg", "documents"] },
  { menu: "Medicines", icon: Pill, tabs: ["prescriptions", "medications"] },
  { menu: "History", icon: CalendarClock, tabs: ["timeline", "encounters", "problems"] },
  { menu: "More", icon: MoreHorizontal, tabs: ["letters", "assistant", "tools"] },
];

const pillBase = "flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-[0.8rem] font-medium transition-all";
const pillOn = "bg-strong text-strong-foreground shadow-card";
const pillOff = "text-muted-foreground hover:bg-muted/80 hover:text-foreground";

function ChartNav({ here, me, documentCount }: { here: string; me: ReturnType<typeof useMe>["data"]; documentCount?: number }) {
  const navigate = useNavigate();
  const { patientId = "" } = useParams();
  const visible = (key: string) => TABS.find((t) => t.to === key && (!t.module || hasModule(me, t.module)) && (key !== "consult" || canChart(me)));
  return (
    <nav aria-label="Patient chart" className="glass no-print mb-5 flex w-fit max-w-full flex-wrap gap-1 rounded-full border border-white/70 p-1 shadow-card dark:border-white/[0.06]">
      {GROUPS.map((g) => {
        if ("tab" in g) {
          const t = visible(g.tab);
          return t ? (
            <NavLink key={t.label} to={t.to} end={t.end} className={({ isActive }) => cn(pillBase, isActive ? pillOn : pillOff)}>
              <t.icon className="size-4" /> {t.label}
            </NavLink>
          ) : null;
        }
        const items = g.tabs.map(visible).filter((t): t is ChartTab => !!t);
        if (!items.length) return null;
        const current = items.find((t) => t.to === here);
        const Icon = g.icon;
        return (
          <DropdownMenu key={g.menu}>
            <DropdownMenuTrigger asChild>
              {/* the open page's name alone: "More: Clinical tools" was long enough to wrap onto its own line (Round 1, T-PAT-08) */}
              <button type="button" className={cn(pillBase, "whitespace-nowrap", current ? pillOn : pillOff)} aria-label={current ? `${g.menu}: ${current.label}` : g.menu}>
                <Icon className="size-4" /> {current ? current.label : g.menu}
                <ChevronDown className="size-3.5 opacity-70" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-56" align="start">
              {items.map((t) => (
                <DropdownMenuItem key={t.label} onSelect={() => navigate(`/patients/${patientId}${t.to ? `/${t.to}` : ""}`)} className={cn(t.to === here && "font-semibold")}>
                  <t.icon /> {t.label}
                  {t.to === "documents" && documentCount != null && <span className="ml-auto rounded-full bg-muted px-1.5 text-[0.74rem] num">{documentCount}</span>}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        );
      })}
    </nav>
  );
}

export default function PatientWorkspace() {
  const { patientId = "" } = useParams();
  const { data: me } = useMe();
  const { data: site } = useSite();
  const frontDesk = isFrontDesk(me?.role) || (!!me && !can(me, "clinical.read"));
  const { data: patient, isLoading, error } = usePatient(patientId);
  const { data: overview } = useOverview(patientId, !!me && !frontDesk);
  const { data: today } = useToday();
  const [editOpen, setEditOpen] = useState(false);
  const [accessOpen, setAccessOpen] = useState(false);
  const [consentOpen, setConsentOpen] = useConsentParam();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const canManage = canChart(me);
  const canWrite = can(me, "notes.write");
  const here = useLocation().pathname.split("/")[3] ?? "";
  usePageTitle(patient ? [patient.full_name, TABS.find((t) => t.to === here)?.label].filter(Boolean).join(" — ") : null);

  if (isLoading) return <div className="space-y-4"><Skeleton className="h-28" /><Skeleton className="h-10" /><Skeleton className="h-96" /></div>;
  if (error || !patient) return <EmptyState icon={<AlertTriangle />} title="Patient not found" description="The chart may have been removed." action={<Button variant="secondary" asChild><Link to="/patients">Back to patients</Link></Button>} />;

  if (patient.merged_into_id) return <EmptyState icon={<AlertTriangle />} title="This chart was merged into another" description={`${patient.full_name} (${patient.mrn}) was a duplicate. All of its records now belong to the chart it was merged into.`} action={<Button asChild><Link to={`/patients/${patient.merged_into_id}`}>Open the merged chart</Link></Button>} />;
  // a clinical page opened by its address (a bookmark, a copied link) says why it is not shown
  if (frontDesk && here) return <Navigate to={`/patients/${patient.id}`} replace state={{ denied: "the clinical pages of a chart" }} />;
  if (frontDesk) return <FrontDeskPatient patient={patient} />;
  const onList = today?.appointments.find((a) => a.patient_id === patient.id && a.status !== "seen" && a.status !== "cancelled");

  const allergies = overview?.allergies.filter((a) => a.status === "active") ?? [];
  const activeProblems = overview?.conditions.filter((c) => CURRENT_CONDITION.includes(c.status)) ?? [];
  const setStatus = async (status: "active" | "archived") => {
    await api(`/api/patients/${patient.id}`, { method: "PATCH", body: { status } });
    qc.invalidateQueries({ queryKey: ["patient", patient.id] });
    qc.invalidateQueries({ queryKey: ["patients"] });
    toast.success(status === "archived" ? "Chart archived" : "Chart restored");
  };
  const exportSummary = async () => {
    const text = await api<string>(`/api/patients/${patient.id}/export`);
    const url = URL.createObjectURL(new Blob([text], { type: "text/markdown" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `${patient.mrn}-summary.md` });
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div>
      <div className="mb-4 flex flex-col gap-3 xl:flex-row xl:items-center">
        <div className="flex min-w-0 items-center gap-3">
          <Link to="/patients" className="glass no-print flex size-10 shrink-0 items-center justify-center rounded-full border border-white/70 text-muted-foreground shadow-card hover:text-foreground dark:border-white/[0.06]" aria-label="Back to patients"><ChevronLeft className="size-4" /></Link>
          <Avatar name={patient.full_name} size="lg" className="ring-4 ring-white/70 dark:ring-white/5" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-[1.35rem] font-semibold tracking-tight">{patient.full_name}</h1>
              {patient.status === "archived" && <Badge tone="warning"><Archive /> Archived</Badge>}
              <ConsentBadge patientId={patient.id} onClick={() => setConsentOpen(true)} />
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.8rem] text-muted-foreground">
              <span className="font-semibold text-foreground/80">{patient.mrn}</span>
              <span>{patient.age ?? "—"} y · {sexLabel(patient.sex)}</span>
              <span>DOB {fmtDate(patient.date_of_birth)}</span>
              {patient.blood_group && <span>Blood {patient.blood_group}</span>}
              {(site?.fields.patient ?? []).filter((f) => patient.extra?.[f.key] !== undefined).map((f) => <span key={f.key}>{f.label} {answerText(f, patient.extra?.[f.key])}</span>)}
            </div>
          </div>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 xl:ml-4">
          {overview ? (allergies.length === 1 && allergies[0].substance === NKDA ? <Badge tone="success">No known drug allergies</Badge> : allergies.length ? allergies.filter((a) => a.substance !== NKDA).map((a) => (
            <Badge key={a.id} tone="danger" title={a.reaction ?? ""}><AlertTriangle /> {a.substance}{a.severity !== "unknown" ? ` · ${a.severity}` : ""}</Badge>
          )) : <Badge tone="warning"><AlertTriangle /> Allergies not documented</Badge>) : <Skeleton className="h-5 w-40" />}
          {activeProblems.slice(0, 2).map((c) => <Badge key={c.id} tone="neutral" className="max-w-[22rem] truncate" title={c.name}>{c.name}</Badge>)}
          {activeProblems.length > 2 && <Badge tone="outline">+{activeProblems.length - 2}</Badge>}
        </div>
        <div className="no-print flex shrink-0 items-center gap-2 xl:ml-auto">
          {hasModule(me, "ai_assistant") && <Button variant="secondary" className="rounded-full" onClick={() => navigate("assistant")}><MessagesSquare /> Ask about patient</Button>}
          {hasModule(me, "consult") && canChart(me) && <Button variant="strong" className="rounded-full" onClick={() => navigate("consult")}><Stethoscope /> {onList?.encounter_id ? "Continue consultation" : "Consultation"}</Button>}
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="secondary" size="icon" className="rounded-full" aria-label="More actions"><MoreHorizontal /></Button></DropdownMenuTrigger>
            <DropdownMenuContent>
              {canManage && <DropdownMenuItem onSelect={() => setEditOpen(true)}><Pencil /> Edit demographics</DropdownMenuItem>}
              {hasModule(me, TOOL_MODULES) && <DropdownMenuItem onSelect={() => navigate("tools")}><Wand2 /> Clinical tools</DropdownMenuItem>}
              {can(me, "patients.register") && <DropdownMenuItem onSelect={() => setConsentOpen(true)}><ShieldCheck /> Consent</DropdownMenuItem>}
              <DropdownMenuItem onSelect={exportSummary}><Download /> Export summary (.md)</DropdownMenuItem>
              {canManage && <DropdownMenuItem onSelect={() => window.open(`/api/patients/${patient.id}/card`, "_blank", "noopener")}><IdCard /> Print patient card</DropdownMenuItem>}
              {canManage && (patient.status === "active"
                ? <DropdownMenuItem onSelect={() => setStatus("archived")}><Archive /> Archive chart</DropdownMenuItem>
                : <DropdownMenuItem onSelect={() => setStatus("active")}><ArchiveRestore /> Restore chart</DropdownMenuItem>)}
              {isAdmin(me) && (
                <>
                  <DropdownMenuItem onSelect={() => setAccessOpen(true)}><Eye /> Who opened this chart</DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <ConfirmDialog
                    danger title="Delete patient permanently?" confirmLabel="Delete permanently"
                    description="This removes the chart, documents, results, AI history and search index entries. This cannot be undone."
                    onConfirm={async () => { await api(`/api/patients/${patient.id}`, { method: "DELETE" }); qc.invalidateQueries({ queryKey: ["patients"] }); toast.success("Patient deleted"); navigate("/patients"); }}
                    trigger={<DropdownMenuItem danger onSelect={(e) => e.preventDefault()}><Trash2 /> Delete permanently</DropdownMenuItem>}
                  />
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <ChartNav here={here} me={me} documentCount={overview?.counts.documents} />

      <Outlet context={{ patient, canWrite, can: (p: string) => can(me, p) }} />
      {isAdmin(me) && <ChartAccessDialog patientId={patient.id} open={accessOpen} onOpenChange={setAccessOpen} />}
      <PatientFormDialog open={editOpen} onOpenChange={setEditOpen} patient={patient} />
      <ConsentDialog open={consentOpen} onOpenChange={setConsentOpen} patientId={patient.id} patientName={patient.full_name} />
    </div>
  );
}
