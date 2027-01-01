import { lazy, Suspense, type ReactNode } from "react";
import { PowerOff } from "lucide-react";
import { createBrowserRouter, Link, Navigate } from "react-router";
import { useMe } from "@/api/hooks";
import { hasModule, TOOL_MODULES, type ModuleKey } from "@/lib/modules";
import { isFrontDesk } from "@/lib/roles";
import { AppShell } from "@/components/layout/AppShell";
import { Button, EmptyState, Spinner } from "@/components/ui";
import LoginPage from "@/features/auth/LoginPage";
import { RouteError } from "./RouteError";

const HomePage = lazy(() => import("@/features/home/HomePage"));
const DisplayPage = lazy(() => import("@/features/queue/DisplayPage"));
const PhoneUploadPage = lazy(() => import("@/features/phone/PhoneUploadPage"));
const VerifyPage = lazy(() => import("@/features/verify/VerifyPage"));
const InboxPage = lazy(() => import("@/features/inbox/InboxPage"));
const PatientsPage = lazy(() => import("@/features/patients/PatientsPage"));
const PatientWorkspace = lazy(() => import("@/features/workspace/PatientWorkspace"));
const OverviewTab = lazy(() => import("@/features/workspace/OverviewTab"));
const TimelineTab = lazy(() => import("@/features/workspace/TimelineTab"));
const DocumentsTab = lazy(() => import("@/features/workspace/DocumentsTab"));
const ResultsTab = lazy(() => import("@/features/workspace/ResultsTab"));
const MedicationsTab = lazy(() => import("@/features/workspace/MedicationsTab"));
const ProblemsTab = lazy(() => import("@/features/workspace/ProblemsTab"));
const EncountersTab = lazy(() => import("@/features/workspace/EncountersTab"));
const PatientAssistantTab = lazy(() => import("@/features/workspace/AssistantTab"));
const PatientToolsTab = lazy(() => import("@/features/workspace/ToolsTab"));
const AssistantPage = lazy(() => import("@/features/assistant/AssistantPage"));
const ToolsPage = lazy(() => import("@/features/tools/ToolsPage"));
const LibraryPage = lazy(() => import("@/features/library/LibraryPage"));
const AuditPage = lazy(() => import("@/features/audit/AuditPage"));
const AdminHomePage = lazy(() => import("@/features/admin/AdminHomePage"));
const HospitalDashboardPage = lazy(() => import("@/features/admin/HospitalDashboardPage"));
const SettingsPage = lazy(() => import("@/features/settings/SettingsPage"));
const ConsultationTab = lazy(() => import("@/features/consult/ConsultationTab"));
const ScansTab = lazy(() => import("@/features/workspace/ScansTab"));
const OrdersTab = lazy(() => import("@/features/workspace/OrdersTab"));
const LettersTab = lazy(() => import("@/features/workspace/LettersTab"));
const PrescriptionsTab = lazy(() => import("@/features/workspace/PrescriptionsTab"));
const FrontDeskHome = lazy(() => import("@/features/frontdesk/FrontDeskHome"));
const ReadingListPage = lazy(() => import("@/features/imaging/ReadingListPage"));
const StudyPage = lazy(() => import("@/features/imaging/StudyPage"));
const EcgListPage = lazy(() => import("@/features/ecg/EcgListPage"));
const EcgPage = lazy(() => import("@/features/ecg/EcgPage"));
const LiveBoardPage = lazy(() => import("@/features/ecg/LiveBoardPage"));
const EcgTab = lazy(() => import("@/features/workspace/EcgTab"));
const WorklistPage = lazy(() => import("@/features/worklist/WorklistPage"));
// The MED-AI provider's console: its own sign-in, never mixed with a hospital's.
const PlatformLogin = lazy(() => import("@/features/platform/PlatformLogin"));
const PlatformShell = lazy(() => import("@/features/platform/PlatformShell"));
const PlatformDashboard = lazy(() => import("@/features/platform/PlatformDashboard"));
const PlatformHospitals = lazy(() => import("@/features/platform/HospitalsPage"));
const PlatformHospital = lazy(() => import("@/features/platform/HospitalDetailPage"));
const PlatformPackages = lazy(() => import("@/features/platform/PackagesPage"));
const PlatformGateway = lazy(() => import("@/features/platform/GatewayPage"));
const PlatformAudit = lazy(() => import("@/features/platform/PlatformAuditPage"));
const PlatformTeam = lazy(() => import("@/features/platform/TeamPage"));

const page = (el: ReactNode) => (
  <Suspense fallback={<div className="flex justify-center py-24"><Spinner className="size-5" /></div>}>{el}</Suspense>
);

/** The front desk works from its own home and never sees clinical pages. */
function RoleHome() {
  const { data: me } = useMe();
  if (!me) return null;
  return isFrontDesk(me.role) ? <FrontDeskHome /> : <HomePage />;
}
function Clinical({ children }: { children: ReactNode }) {
  const { data: me } = useMe();
  if (me && isFrontDesk(me.role)) return <Navigate to="/" state={{ denied: "that page" }} replace />;
  return <>{children}</>;
}
const clinical = (el: ReactNode) => page(<Clinical>{el}</Clinical>);

/** A page of a module that is switched off: say so instead of an error from every request. */
function Module({ k, children }: { k: ModuleKey | ModuleKey[]; children: ReactNode }) {
  const { data: me } = useMe();
  if (me && !hasModule(me, k)) {
    return (
      <EmptyState icon={<PowerOff />} title="This part of MED-AI is switched off"
        description="Your hospital's package or your administrator has switched it off. Ask your administrator if you need it."
        action={<Button variant="secondary" asChild><Link to="/">Back to the dashboard</Link></Button>} />
    );
  }
  return <>{children}</>;
}
const mod = (k: ModuleKey | ModuleKey[], el: ReactNode, isClinical = false) =>
  isClinical ? clinical(<Module k={k}>{el}</Module>) : page(<Module k={k}>{el}</Module>);

export const router = createBrowserRouter([
  { path: "/login", element: <LoginPage />, errorElement: <RouteError /> },
  { path: "/platform/login", element: page(<PlatformLogin />), errorElement: <RouteError /> },
  { path: "/display/:key", element: page(<DisplayPage />), errorElement: <RouteError /> },
  { path: "/phone/:token", element: page(<PhoneUploadPage />), errorElement: <RouteError /> },
  { path: "/verify/:kind/:id", element: page(<VerifyPage />), errorElement: <RouteError /> },
  {
    path: "/platform",
    element: page(<PlatformShell />),
    errorElement: <RouteError />,
    children: [
      { index: true, element: page(<PlatformDashboard />) },
      { path: "hospitals", element: page(<PlatformHospitals />) },
      { path: "hospitals/:id", element: page(<PlatformHospital />) },
      { path: "packages", element: page(<PlatformPackages />) },
      { path: "gateway", element: page(<PlatformGateway />) },
      { path: "audit", element: page(<PlatformAudit />) },
      { path: "team", element: page(<PlatformTeam />) },
      { path: "*", element: <Navigate to="/platform" replace /> },
    ],
  },
  {
    path: "/",
    element: <AppShell />,
    errorElement: <RouteError />,
    children: [
      { index: true, element: page(<RoleHome />) },
      { path: "inbox", element: clinical(<InboxPage />) },
      { path: "patients", element: page(<PatientsPage />) },
      { path: "worklist", element: mod("orders", <WorklistPage />) },
      { path: "worklist/:departmentId", element: mod("orders", <WorklistPage />) },
      { path: "imaging", element: mod("imaging", <ReadingListPage />) },
      { path: "imaging/:studyId", element: mod("imaging", <StudyPage />) },
      { path: "ecg", element: mod("ecg", <EcgListPage />) },
      { path: "ecg/live", element: mod("ecg_live", <LiveBoardPage />) },
      { path: "ecg/:recordingId", element: mod("ecg", <EcgPage />) },
      {
        path: "patients/:patientId",
        element: page(<PatientWorkspace />),
        children: [
          { index: true, element: page(<OverviewTab />) },
          { path: "consult", element: mod("consult", <ConsultationTab />) },
          { path: "orders", element: mod("orders", <OrdersTab />) },
          { path: "imaging", element: mod("imaging", <ScansTab />) },
          { path: "ecg", element: mod("ecg", <EcgTab />) },
          { path: "prescriptions", element: mod("consult", <PrescriptionsTab />) },
          { path: "letters", element: mod("letters", <LettersTab />) },
          { path: "timeline", element: page(<TimelineTab />) },
          { path: "documents", element: page(<DocumentsTab />) },
          { path: "results", element: page(<ResultsTab />) },
          { path: "medications", element: page(<MedicationsTab />) },
          { path: "problems", element: page(<ProblemsTab />) },
          { path: "encounters", element: page(<EncountersTab />) },
          { path: "assistant", element: mod("ai_assistant", <PatientAssistantTab />) },
          { path: "tools", element: mod(TOOL_MODULES, <PatientToolsTab />) },
        ],
      },
      { path: "assistant", element: mod("ai_assistant", <AssistantPage />, true) },
      { path: "assistant/:conversationId", element: mod("ai_assistant", <AssistantPage />, true) },
      { path: "tools", element: mod(TOOL_MODULES, <ToolsPage />, true) },
      { path: "library", element: mod("knowledge", <LibraryPage />, true) },
      { path: "audit", element: page(<AuditPage />) },
      { path: "admin", element: page(<AdminHomePage />) },
      { path: "admin/dashboard", element: page(<HospitalDashboardPage />) },
      { path: "settings", element: <Navigate to="/settings/profile" replace /> },
      { path: "settings/:section", element: page(<SettingsPage />) },
      { path: "*", element: <Navigate to="/" state={{ missing: true }} replace /> },
    ],
  },
]);
