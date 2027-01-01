import { usePageTitle } from "@/lib/pageTitle";
import { isAdmin } from "@/lib/roles";
import { Activity, Blocks, FileSignature, ListChecks, Binary, Building2, BadgeCheck, ClipboardCheck, DatabaseBackup, Plug, GitBranch, Printer, ScanLine, Cpu, Database, Lock, Mail, MessageSquareText, MonitorPlay, Palette, SlidersHorizontal, ShieldCheck, SwatchBook, UserRound, Users, Workflow, type LucideIcon } from "lucide-react";
import { Navigate, NavLink, useParams } from "react-router";
import { useBranding, useMe } from "@/api/hooks";
import { PageHeader } from "@/components/ui";
import { useSettingsView } from "./useSection";
import { hasModule, type ModuleKey } from "@/lib/modules";
import { cn } from "@/lib/utils";
import { AppearanceSection } from "./sections/AppearanceSection";
import { EmbeddingsSection } from "./sections/EmbeddingsSection";
import { ModelsSection } from "./sections/ModelsSection";
import { BrandingSection, SecuritySection, SystemSection, UsersSection } from "./sections/OrgSections";
import { BranchesSection, PrintSection } from "./sections/PrintSections";
import { ClinicalContentSection } from "./sections/ClinicalContentSection";
import { CustomizationSection } from "./sections/CustomizationSection";
import { DepartmentsSection } from "./sections/DepartmentsSection";
import { ConsentSection } from "./sections/ConsentSection";
import { OrdersSection } from "./sections/OrdersSection";
import { EcgSection } from "./sections/EcgSection";
import { MailSection } from "./sections/MailSection";
import { MessagingSection } from "./sections/MessagingSection";
import { ImagingSection } from "./sections/ImagingSection";
import { DisplaysSection } from "./sections/DisplaysSection";
import { RolesSection } from "./sections/RolesSection";
import { IntegrationsSection } from "./sections/IntegrationsSection";
import { BackupSection, LicenceSection } from "./sections/OpsSections";
import { PlanSection } from "./sections/PlanSection";
import { ProfileSection } from "./sections/ProfileSection";
import { RetrievalSection, VectorSection } from "./sections/RetrievalSection";

interface Item { id: string; label: string; icon: LucideIcon; admin?: boolean; clinical?: boolean; /** Hidden when the module is off. */ module?: ModuleKey; /** Installation-wide: run by the MED-AI console once there are several hospitals. */ installation?: boolean; render: () => JSX.Element; description: string }
const GROUPS: { group: string; items: Item[] }[] = [
  { group: "Personal", items: [
    { id: "profile", label: "Profile", icon: UserRound, render: () => <ProfileSection />, description: "Your details, password and sessions." },
    { id: "appearance", label: "Appearance", icon: Palette, render: () => <AppearanceSection />, description: "Theme, accent colour, density and accessibility." },
  ] },
  { group: "AI & retrieval", items: [
    { id: "models", label: "AI models", icon: Cpu, admin: true, render: () => <ModelsSection />, description: "Language, vision and clinical reasoning models; medicines." },
    { id: "embeddings", label: "Embeddings & reranking", icon: Binary, admin: true, render: () => <EmbeddingsSection />, description: "Semantic search models and the vector index." },
    { id: "retrieval", label: "Retrieval tuning", icon: SlidersHorizontal, admin: true, render: () => <RetrievalSection />, description: "Candidate pools, fusion, context budget and chunking." },
    { id: "vector", label: "Vector store", icon: Database, admin: true, render: () => <VectorSection />, description: "Embedded or server Qdrant." },
  ] },
  { group: "Organisation", items: [
    { id: "clinical", label: "Clinical content", icon: ClipboardCheck, clinical: true, render: () => <ClinicalContentSection />, description: "Review, sign-off and measured quality of the medical content." },
    { id: "plan", label: "Plan & modules", icon: Blocks, admin: true, render: () => <PlanSection />, description: "Your MED-AI plan, its usage, and which modules are switched on." },
    { id: "branding", label: "Branding", icon: Building2, admin: true, render: () => <BrandingSection />, description: "Name, logo, colours and disclaimer." },
    { id: "customization", label: "Customization", icon: SwatchBook, admin: true, render: () => <CustomizationSection />, description: "Menu names, your own fields on registration and visits, and numbering." },
    { id: "print", label: "Letterhead & print", icon: Printer, admin: true, render: () => <PrintSection />, description: "How prescriptions and letters look on paper." },
    { id: "branches", label: "Branches", icon: GitBranch, admin: true, render: () => <BranchesSection />, description: "Sites, their contact details and who works where." },
    { id: "departments", label: "Departments", icon: Workflow, admin: true, render: () => <DepartmentsSection />, description: "OPD, radiology, lab and other desks: who works there, where orders go, and modules they use." },
    { id: "orders", label: "Orders & tests", icon: ListChecks, admin: true, module: "orders", render: () => <OrdersSection />, description: "The tests doctors can order, where each goes, the patient's preparation, and result verification." },
    { id: "imaging", label: "Imaging", icon: ScanLine, admin: true, module: "imaging", render: () => <ImagingSection />, description: "AI drafts of scan reports and your own reading instructions." },
    { id: "ecg", label: "ECG", icon: Activity, admin: true, module: "ecg", render: () => <EcgSection />, description: "ECG alerts and e-mails, signing rules, thresholds, machine feeds and Live Assist beds." },
    { id: "consent", label: "Consent", icon: FileSignature, admin: true, render: () => <ConsentSection />, description: "What patients are asked to agree to, how it is recorded, and whether AI needs it." },
    { id: "displays", label: "Waiting-room screens", icon: MonitorPlay, admin: true, module: "tokens", render: () => <DisplaysSection />, description: "Screens in the waiting area that show the tokens being called." },
    { id: "users", label: "Users", icon: Users, admin: true, render: () => <UsersSection />, description: "Accounts, their role and where they work." },
    { id: "roles", label: "Roles", icon: ShieldCheck, admin: true, render: () => <RolesSection />, description: "What each role may do: built-in roles, templates and your own." },
    { id: "mail", label: "E-mail", icon: Mail, admin: true, render: () => <MailSection />, description: "Your mail server, for critical ECG e-mails." },
    { id: "messaging", label: "SMS & WhatsApp", icon: MessageSquareText, admin: true, render: () => <MessagingSection />, description: "Appointment reminders and token calls through your own provider." },
    { id: "security", label: "Security", icon: Lock, admin: true, render: () => <SecuritySection />, description: "Sessions and access policy." },
    { id: "integrations", label: "Integrations", icon: Plug, admin: true, module: "integrations", render: () => <IntegrationsSection />, description: "API keys, webhooks and spreadsheet exports for billing and pharmacy." },
    { id: "licence", label: "Licence & usage", icon: BadgeCheck, admin: true, installation: true, render: () => <LicenceSection />, description: "Your licence, seats and what the system is using." },
    { id: "backup", label: "Backups", icon: DatabaseBackup, admin: true, installation: true, render: () => <BackupSection />, description: "Daily encrypted backups, checks and restore." },
    { id: "system", label: "System status", icon: Activity, render: () => <SystemSection />, description: "Service health and deployment details." },
  ] },
];

/** The AI pages, which the MED-AI console may reserve to itself per hospital. */
const AI_PAGES = new Set(["models", "embeddings", "retrieval", "vector"]);

export default function SettingsPage() {
  const { section = "profile" } = useParams();
  const { data: me } = useMe();
  const { data: branding } = useBranding();
  const admin = isAdmin(me);
  const { data: settings } = useSettingsView({ enabled: admin });
  const shown = (i: Item) => (!i.admin || admin) && !(i.clinical && me?.role === "front_desk") && !(i.installation && branding?.multi_hospital) && (!i.module || hasModule(me, i.module));
  const items = GROUPS.flatMap((g) => g.items);
  const current = items.find((i) => i.id === section);
  usePageTitle(current ? `Settings — ${current.label}` : "Settings");
  if (!current || (me && !shown(current))) return <Navigate to="/settings/profile" state={current ? { denied: "that settings page" } : { missing: true }} replace />;

  return (
    <div>
      <PageHeader title="Settings" description={current.description} />
      <div className="grid gap-[var(--gap)] lg:grid-cols-[230px_1fr]">
        <nav aria-label="Settings sections" className="glass h-fit space-y-4 rounded-2xl border border-white/70 p-2.5 shadow-card dark:border-white/[0.06] lg:sticky lg:top-[88px]">
          {GROUPS.map((g) => {
            const visible = g.items.filter(shown);
            if (!visible.length) return null;
            return (
              <div key={g.group}>
                <div className="text-label mb-1 px-2.5 !text-[0.74rem]">{g.group}</div>
                {visible.map((i) => (
                  <NavLink key={i.id} to={`/settings/${i.id}`} className={({ isActive }) => cn("flex items-center gap-2.5 rounded-full px-3 py-1.5 text-[0.84rem] font-medium transition-colors", isActive ? "bg-strong text-strong-foreground shadow-card" : "text-muted-foreground hover:bg-muted hover:text-foreground")}>
                    <i.icon className="size-4" /> {i.label}
                  </NavLink>
                ))}
              </div>
            );
          })}
        </nav>
        <div className="min-w-0 animate-fade-in" key={current.id}>
          {AI_PAGES.has(current.id) && settings?.ai_settings_locked ? (
            <>
              <div role="status" className="mb-4 rounded-xl border border-info/40 bg-info/10 px-4 py-3 text-sm">
                <b>Managed by your MED-AI provider.</b> The AI models, keys and search settings of this hospital are set in the MED-AI console. You can see them here; ask your provider for a change.
              </div>
              <fieldset disabled className="min-w-0 opacity-80">{current.render()}</fieldset>
            </>
          ) : current.render()}
        </div>
      </div>
    </div>
  );
}
