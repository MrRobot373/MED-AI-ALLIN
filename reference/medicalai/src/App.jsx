import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Routes,
  Route,
  Navigate,
  useLocation,
  useNavigate,
  useSearchParams,
  Outlet,
} from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AppSettingsProvider, useAppSettings } from './context/AppSettingsContext';
import AppLogo from './components/AppLogo';
import LoginPage from './features/auth/LoginPage';
import DashboardPage from './features/dashboard/DashboardPage';
import PatientManager from './features/patients/PatientManager';
import RadiologyWorkspace from './features/radiology/RadiologyWorkspace';
import DoctorSettingsPage from './features/settings/DoctorSettingsPage';
import AdminPage from './features/admin/AdminPage';
import SuperAdminPage from './features/superadmin/SuperAdminPage';
import ReceptionistPage from './features/reception/ReceptionistPage';
import StudyUploadModal from './features/radiology/StudyUploadModal';
import ProtectedRoute from './components/routing/ProtectedRoute';
import ModuleRoute, { AccessRevokedView } from './components/routing/ModuleRoute';
import { useAppNavigation } from './hooks/useAppNavigation';
import { getRoleDashboardPath, getStoredUserRole } from './utils/roleUtils';
import {
  LayoutDashboard,
  Users,
  ScanLine,
  Settings,
  ShieldCheck,
  ClipboardList,
  AlertTriangle,
  Sun,
  Moon,
  Activity,
  ChevronDown,
  LogOut,
  User,
  Stethoscope,
  Database,
  FileText,
  Layers,
  Building2,
} from 'lucide-react';

class TabErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }
  componentDidCatch(error, errorInfo) {
    console.error('Tab render error:', error, errorInfo);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="flex-1 flex flex-col items-center justify-center p-8 bg-white rounded-2xl border border-[#DCE2EA] shadow-xs text-center gap-3">
          <div className="w-12 h-12 rounded-xl bg-red-50 text-red-600 flex items-center justify-center font-bold text-lg border border-red-200">
            !
          </div>
          <h3 className="text-sm font-bold text-[#16233B]">Module encountered an issue while loading</h3>
          <p className="text-xs text-[#637188] max-w-md">
            {this.state.error?.message || 'A temporary rendering error occurred.'}
          </p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, error: null })}
            className="px-4 py-2 text-xs font-semibold text-white bg-[#1D3463] hover:bg-[#15274D] rounded-lg transition-colors cursor-pointer shadow-xs"
          >
            Reload module
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

/**
 * Root dynamic redirect that resolves "/" to the appropriate role home view.
 */
function RoleIndexRedirect() {
  const { currentDoctor } = useAuth();
  const role = currentDoctor?.role || getStoredUserRole();
  return <Navigate to={getRoleDashboardPath(role)} replace />;
}

/**
 * Main application shell containing top brand header, navigation pills,
 * operator badge, theme toggle, and the routed content viewport.
 */
function MainAppShell() {
  const {
    currentDoctor,
    doctors,
    hasModuleAccess,
    hospitalName,
    isHospitalActive,
    logout,
  } = useAuth();
  const { activeTheme, isDarkMode, toggleDarkMode, branding, hospitalLogo } = useAppSettings();
  const aiName = branding?.appTitle && branding.appTitle !== 'GMS Clinical AI'
    ? branding.appTitle
    : (currentDoctor?.ai_name || 'Info care AI');
  const themeBrand = activeTheme?.primary || '#1D3463';
  const themeSoftBg = activeTheme?.softBg || '#EBF3FE';
  const location = useLocation();
  const navigate = useNavigate();
  const { handleNavigate } = useAppNavigation();

  // One-time cleanup of legacy mock queue items in localStorage
  useEffect(() => {
    try {
      const keys = Object.keys(localStorage).filter((k) =>
        k.startsWith('medai_today_scheduled_queue') || k === 'medai_patients'
      );
      keys.forEach((key) => {
        const raw = localStorage.getItem(key);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            const filtered = parsed.filter((p) => {
              const pid = String(p.id || p.patient_id || p.patientId || '');
              return !(
                pid.startsWith('P-2026-') ||
                pid.startsWith('demo-') ||
                pid.startsWith('MRN-') ||
                ['PT-DICOM-01', 'PT-518E21', 'PT-CC0CBD', 'PT-8A073B', 'PT-1003', 'PT-1004', 'PT-1005', 'PT-1006', 'PT-DERM-4821', 'PT-OPHTH-9104', 'PT-HISTO-3392'].includes(pid) ||
                p.patientName === 'James Wilson' ||
                p.full_name === 'James Wilson' ||
                p.patientName === 'mahesh pawar' ||
                p.full_name === 'mahesh pawar' ||
                p.patientName === 'Rameshwar Prasad Kulkarni' ||
                p.full_name === 'Rameshwar Prasad Kulkarni' ||
                p.patientName === 'priya iyer' ||
                p.full_name === 'priya iyer' ||
                p.patientName === 'Ankush sinha' ||
                p.full_name === 'Ankush sinha'
              );
            });
            if (filtered.length === 0) {
              localStorage.removeItem(key);
            } else if (filtered.length !== parsed.length) {
              localStorage.setItem(key, JSON.stringify(filtered));
            }
          }
        }
      });
    } catch { }
  }, []);

  const userRole = (currentDoctor?.role || 'doctor').toLowerCase();
  const isSuperAdmin = userRole === 'superadmin';
  const isAdmin = userRole === 'admin';
  const isUserReceptionist = userRole === 'receptionist';

  // Doctor profile mini-modal & Settings dialog state
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);
  const [isSettingsDialogOpen, setIsSettingsDialogOpen] = useState(false);
  const profileMenuRef = useRef(null);

  useEffect(() => {
    function handleClickOutside(event) {
      if (profileMenuRef.current && !profileMenuRef.current.contains(event.target)) {
        setIsProfileMenuOpen(false);
      }
    }
    if (isProfileMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [isProfileMenuOpen]);

  const doctorName = currentDoctor?.full_name || 'Dr. Michale';
  const doctorInitials = (doctorName || 'DM')
    .replace(/^Dr\.?\s*/i, '')
    .split(' ')
    .filter(Boolean)
    .map((n) => n[0])
    .slice(0, 2)
    .join('')
    .toUpperCase() || 'DM';

  const doctorEmail =
    currentDoctor?.email ||
    `${(doctorName || 'michale').toLowerCase().replace(/[^a-z0-9]/g, '')}@lifecare.org`;

  // ── Role-Gated & Entitlement-Filtered Navigation Tabs ──
  const navTabs = useMemo(() => {
    if (isSuperAdmin) {
      return [
        { id: 'superadmin_dashboard', label: 'Dashboard', icon: LayoutDashboard, path: '/superadmin?tab=dashboard' },
        { id: 'superadmin_hospitals', label: 'Hospitals', icon: Building2, path: '/superadmin?tab=hospitals' },
        { id: 'superadmin_access', label: 'Access', icon: ShieldCheck, path: '/superadmin?tab=access' },
        { id: 'superadmin_operations', label: 'Operations', icon: Activity, path: '/superadmin?tab=operations' },
        { id: 'superadmin_prompts', label: 'Prompts', icon: FileText, path: '/superadmin?tab=prompts' },
        { id: 'superadmin_settings', label: 'Settings', icon: Settings, path: '/superadmin?tab=settings' },
      ];
    }
    if (isAdmin) {
      return [
        { id: 'admin_overview', label: 'Hospital Dashboard', icon: Activity, path: '/admin?tab=overview' },
        { id: 'admin_queues', label: 'Multi-Doctor Queues', icon: Layers, path: '/admin?tab=queues' },
        { id: 'admin_departments', label: 'Departments', icon: Building2, path: '/admin?tab=departments' },
        { id: 'admin_doctors', label: 'Doctor Database', icon: Stethoscope, path: '/admin?tab=doctors' },
        { id: 'admin_receptionists', label: 'Receptionist Database', icon: Users, path: '/admin?tab=receptionists' },
        { id: 'admin_patients', label: 'Patient Database', icon: Database, path: '/admin?tab=patients' },
        { id: 'admin_prescription_studio', label: 'Prescription Studio', icon: FileText, path: '/admin?tab=prescription_studio' },
      ];
    }
    if (isUserReceptionist) {
      const tabs = [];
      if (hasModuleAccess('admissions')) {
        tabs.push({ id: 'reception', label: 'Queues', icon: ClipboardList, path: '/reception' });
      }
      tabs.push({ id: 'patients', label: 'Patients', icon: Users, path: '/patients' });
      return tabs;
    }
    // Doctors:
    const tabs = [];
    if (hasModuleAccess('workstation')) {
      tabs.push({ id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, path: '/dashboard' });
    }
    tabs.push({ id: 'patients', label: 'Patients', icon: Users, path: '/patients' });
    if (hasModuleAccess('radiology')) {
      tabs.push({ id: 'scans', label: 'Workspace', icon: ScanLine, path: '/radiology' });
    }
    return tabs;
  }, [isSuperAdmin, isAdmin, isUserReceptionist, hasModuleAccess]);

  // Derive active tab from the current pathname
  const activeTab = useMemo(() => {
    const pathname = location.pathname;
    const search = location.search;
    if (pathname.startsWith('/superadmin')) {
      let tab = new URLSearchParams(search).get('tab') || 'dashboard';
      if (tab === 'ai' || tab === 'ai_gateways') tab = 'access';
      if (tab === 'system') tab = 'settings';
      if (tab === 'ops') tab = 'operations';
      if (tab === 'prompt_templates') tab = 'prompts';
      return `superadmin_${tab}`;
    }
    if (pathname.startsWith('/admin')) {
      const searchParams = new URLSearchParams(search);
      const tab = searchParams.get('tab') || 'overview';
      return `admin_${tab}`;
    }
    if (pathname.startsWith('/reception')) return 'reception';
    if (pathname.startsWith('/patients')) return 'patients';
    if (pathname.startsWith('/radiology')) return 'scans';
    if (pathname.startsWith('/settings')) return 'settings';
    if (pathname.startsWith('/dashboard')) return 'dashboard';
    return isSuperAdmin ? 'superadmin' : isAdmin ? 'admin_overview' : isUserReceptionist ? 'reception' : 'dashboard';
  }, [location.pathname, location.search, isSuperAdmin, isAdmin, isUserReceptionist]);

  return (
    <div
      className={`h-screen w-screen font-sans flex overflow-hidden select-none ${isDarkMode ? 'bg-[#0B0F19] text-[#F1F5F9]' : 'bg-[#F4F7FB] text-[#16233B]'
        }`}
    >
      {/* ── Left Navigation Sidebar (Design Matched) ── */}
      <aside
        className={`w-52 sm:w-60 shrink-0 flex flex-col justify-between border-r p-3.5 sm:p-4 z-20 ${isDarkMode ? 'bg-[#111827] border-[#1F2937]' : 'bg-white border-[#E2E8F0]'
          }`}
      >
        <div>
          {/* Brand Logo & Hospital Name */}
          <div
            onClick={() => navigate(getRoleDashboardPath(currentDoctor?.role || getStoredUserRole()))}
            className="flex items-center gap-2.5 cursor-pointer min-w-0 shrink-0 mb-6 group"
            title={aiName}
          >
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center overflow-hidden shrink-0"
              style={hospitalLogo ? undefined : { backgroundColor: themeSoftBg, color: themeBrand }}
            >
              {hospitalLogo ? (
                <img src={hospitalLogo} alt="" className="h-full w-full object-contain" />
              ) : (
                <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24">
                  <path d="M19 10.5h-5.5V5c0-.83-.67-1.5-1.5-1.5s-1.5.67-1.5 1.5v5.5H5c-.83 0-1.5.67-1.5 1.5s.67 1.5 1.5 1.5h5.5V19c0 .83.67 1.5 1.5 1.5s1.5-.67 1.5-1.5v-5.5H19c.83 0 1.5-.67 1.5-1.5s-.67-1.5-1.5-1.5z" />
                </svg>
              )}
            </div>
            <div className="min-w-0">
              <h1 className={`text-sm font-bold tracking-tight leading-tight truncate ${isDarkMode ? 'text-white' : 'text-[#1E293B]'}`}>
                {aiName}
              </h1>
              <span className="text-[11px] text-[#64748B] block truncate leading-tight">
                {hospitalName || 'Life Care Hospital'}
              </span>
            </div>
          </div>

          {/* Navigation Links */}
          <nav className="flex flex-col gap-1.5" aria-label="sidebar navigation">
            {navTabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    if (tab.path) {
                      navigate(tab.path);
                    } else {
                      handleNavigate(tab.id);
                    }
                  }}
                  style={isActive ? { backgroundColor: themeBrand, color: '#FFFFFF' } : {}}
                  className={`w-full flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${isActive
                      ? 'shadow-xs text-white'
                      : isDarkMode
                        ? 'text-[#94A3B8] hover:text-white hover:bg-white/5'
                        : 'text-[#475569] hover:bg-[#F1F5F9]'
                    }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : ''}`} />
                    <span className="truncate">{tab.label}</span>
                  </div>
                  {tab.badge !== undefined && tab.badge !== null && (
                    <span
                      className={`shrink-0 text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-full transition-colors ${isActive
                          ? 'bg-white/20 text-white'
                          : isDarkMode
                            ? 'bg-white/10 text-[#94A3B8]'
                            : 'bg-[#E2E8F0] text-[#475569]'
                        }`}
                    >
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* ── Doctor Profile & Options in Side Panel ── */}
        <div className="relative pt-3 border-t border-[#F1F5F9] dark:border-[#1F2937]" ref={profileMenuRef}>
          <button
            type="button"
            onClick={() => setIsProfileMenuOpen((prev) => !prev)}
            className={`w-full flex items-center gap-2.5 p-2 rounded-xl text-left transition-all cursor-pointer ${isProfileMenuOpen
                ? isDarkMode
                  ? 'bg-[#181F2E]'
                  : 'bg-[#F1F5F9]'
                : isDarkMode
                  ? 'hover:bg-[#181F2E]'
                  : 'hover:bg-[#F8FAFC]'
              }`}
            title={
              isUserReceptionist
                ? 'Receptionist Profile & Options'
                : isAdmin
                  ? 'Administrator Profile & Options'
                  : isSuperAdmin
                    ? 'Platform Admin Profile & Options'
                    : 'Doctor Profile & Options'
            }
          >
            {/* Initial Avatar */}
            <div
              style={{ backgroundColor: themeBrand }}
              className="w-8 h-8 rounded-full text-white font-bold text-xs flex items-center justify-center shrink-0 shadow-xs"
            >
              {doctorInitials}
            </div>
            <div className="min-w-0 flex-1">
              <span className={`text-xs font-semibold block leading-tight truncate ${isDarkMode ? 'text-white' : 'text-[#16233B]'}`}>
                {doctorName}
              </span>
              <span className="text-[10.5px] text-[#64748B] dark:text-[#94A3B8] block leading-tight truncate">
                {isUserReceptionist
                  ? 'Front Desk • Reception'
                  : isAdmin
                    ? 'Hospital Administrator'
                    : isSuperAdmin
                      ? 'Platform SuperAdmin'
                      : currentDoctor?.specialty || currentDoctor?.role || 'Clinician'}
              </span>
            </div>
            <ChevronDown
              className={`w-3.5 h-3.5 text-[#64748B] transition-transform duration-150 shrink-0 ${isProfileMenuOpen ? 'rotate-180' : ''
                }`}
            />
          </button>

          {/* Mini-Modal / Popover above the trigger */}
          <AnimatePresence>
            {isProfileMenuOpen && (
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 6 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 6 }}
                transition={{ duration: 0.15, ease: 'easeOut' }}
                className={`absolute left-0 bottom-full mb-2 w-64 rounded-2xl border shadow-xl z-50 p-3 flex flex-col gap-2.5 ${isDarkMode
                    ? 'bg-[#161B27] border-[#262C3C] text-white shadow-black/50'
                    : 'bg-white border-[#E2E8F0] text-[#16233B] shadow-[0_12px_32px_rgba(20,40,80,0.14)]'
                  }`}
              >
                {/* 1. Doctor Name & Email Display */}
                <div className="flex items-center gap-2.5 pb-2.5 border-b border-[#F1F5F9] dark:border-[#262C3C]">
                  <div
                    style={{ backgroundColor: themeBrand }}
                    className="w-9 h-9 rounded-full text-white font-bold text-xs flex items-center justify-center shrink-0 shadow-xs"
                  >
                    {doctorInitials}
                  </div>
                  <div className="min-w-0 flex-1">
                    <span className={`text-xs font-bold block leading-tight truncate ${isDarkMode ? 'text-white' : 'text-[#16233B]'}`}>
                      {doctorName}
                    </span>
                    <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8] block truncate mt-0.5" title={doctorEmail}>
                      {doctorEmail}
                    </span>
                    <span className="inline-block mt-1 text-[10px] font-medium px-2 py-0.5 rounded bg-[#EBF3FE] dark:bg-[#192643] text-[#1D3463] dark:text-[#88ACFC]">
                      {currentDoctor?.role || 'Clinician'}
                    </span>
                  </div>
                </div>

                {/* 2. Options: Change Mode (Light / Dark) */}
                <button
                  type="button"
                  onClick={() => {
                    toggleDarkMode();
                  }}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${isDarkMode
                      ? 'hover:bg-[#1E2536] text-[#E2E8F0]'
                      : 'hover:bg-[#F8FAFC] text-[#16233B]'
                    }`}
                >
                  <div className="flex items-center gap-2">
                    {isDarkMode ? (
                      <Sun className="w-4 h-4 text-[#F59E0B]" />
                    ) : (
                      <Moon className="w-4 h-4 text-[#637188]" />
                    )}
                    <span>{isDarkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}</span>
                  </div>
                  <span className="text-[10.5px] font-mono px-2 py-0.5 rounded bg-[#F1F5F9] dark:bg-[#1F2937] text-[#64748B] dark:text-[#94A3B8]">
                    {isDarkMode ? 'Dark' : 'Light'}
                  </span>
                </button>

                {/* 3. Options: Open Settings (hidden for superadmin, who uses the sidebar Settings tab) */}
                {!isSuperAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsProfileMenuOpen(false);
                      setIsSettingsDialogOpen(true);
                    }}
                    className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${isDarkMode
                        ? 'hover:bg-[#1E2536] text-[#E2E8F0]'
                        : 'hover:bg-[#F8FAFC] text-[#16233B]'
                      }`}
                  >
                    <Settings className="w-4 h-4 text-[#637188] dark:text-[#94A3B8]" />
                    <span>Open Settings</span>
                  </button>
                )}


                {/* 4. Log out option */}
                <div className="pt-1.5 border-t border-[#F1F5F9] dark:border-[#262C3C]">
                  <button
                    type="button"
                    onClick={() => {
                      setIsProfileMenuOpen(false);
                      logout?.();
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-xs font-medium text-[#AD1F1F] dark:text-[#F87171] hover:bg-[#FDEAEA] dark:hover:bg-[#3B1616] transition-colors cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Log out</span>
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </aside>

      {/* ── Main Viewport Content ── */}
      <div className="flex-1 min-w-0 h-full flex flex-col overflow-hidden">
        {/* Organization Suspended Alert Banner */}
        <AnimatePresence>
          {!isHospitalActive && !isSuperAdmin && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="overflow-hidden"
            >
              <div className="shrink-0 bg-[#AD1F1F] text-white px-4 py-2 text-xs font-semibold flex items-center justify-between shadow-xs">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-white" />
                  <span>
                    Facility Status Suspended: Access for <strong>{hospitalName}</strong> has been temporarily held by Platform SuperAdmin. Write actions and AI diagnostics are restricted.
                  </span>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <main className="flex-1 min-h-0 w-full overflow-hidden flex flex-col">
          <TabErrorBoundary>
            <AnimatePresence mode="wait">
              <motion.div
                key={location.pathname.split('/')[1] || 'root'}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.14, ease: 'easeOut' }}
                className="flex-1 min-h-0 w-full flex flex-col"
              >
                <Outlet />
              </motion.div>
            </AnimatePresence>
          </TabErrorBoundary>
        </main>
      </div>

      {/* ── Settings Dialog Modal (Doctor, Receptionist & Admin only; SuperAdmin uses main-section tab) ── */}
      <AnimatePresence>
        {isSettingsDialogOpen && !isSuperAdmin && (
          <DoctorSettingsPage
            isDialog={true}
            onClose={() => setIsSettingsDialogOpen(false)}
            onNavigate={(target, params) => {
              setIsSettingsDialogOpen(false);
              handleNavigate(target, params);
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

// ── Route View Adapters ──

function DashboardRoute() {
  const { handleNavigate } = useAppNavigation();

  return (
    <DashboardPage
      onNavigate={handleNavigate}
      onDiagnosePatient={(patient) => {
        handleNavigate('scans', { department: patient?.department, patient });
      }}
      onOpenPatientProfile={(patient) => {
        handleNavigate('patients', { patientId: patient?.id || patient?.patient_id, patient });
      }}
    />
  );
}

function PatientsRoute() {
  const { handleNavigate } = useAppNavigation();
  const location = useLocation();

  return (
    <PatientManager
      initialPatient={location.state?.patient}
      onNavigate={handleNavigate}
      onNavigateToRadiology={() => handleNavigate('scans')}
      onNavigateToSettings={() => handleNavigate('settings')}
      onSelectStudyForWorkspace={(study) => {
        handleNavigate('scans', {
          department: study?.category === 'CT' ? 'radiology' : (study?.department || 'radiology'),
          patientId: study?.patient_id || study?.patientId,
          scanId: study?.scan_id || study?.id,
          patient: study,
        });
      }}
    />
  );
}

function RadiologyRoute() {
  const { handleNavigate } = useAppNavigation();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();

  const dept = searchParams.get('dept') || 'radiology';
  const patientFromState = location.state?.patient;
  const patientIdFromQuery = searchParams.get('patientId');

  useEffect(() => {
    if (!patientIdFromQuery && !patientFromState) {
      const activePid = localStorage.getItem('medai_active_diagnose_patient_id');
      if (activePid) {
        try {
          const draftRaw = localStorage.getItem(`medai_diagnose_draft_${activePid}`);
          if (draftRaw) {
            const draft = JSON.parse(draftRaw);
            const now = new Date();
            const todayLocal = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
            let isFromToday = false;
            if (draft?.updatedAt) {
              const d = new Date(draft.updatedAt);
              if (!isNaN(d.getTime())) {
                const dLocal = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
                isFromToday = dLocal === todayLocal;
              }
            }
            if (draft && !draft.isCompleted && isFromToday) {
              setSearchParams((prev) => {
                const next = new URLSearchParams(prev);
                next.set('patientId', activePid);
                if (draft.scanId) {
                  next.set('scanId', draft.scanId);
                }
                return next;
              }, { replace: true });
            } else {
              localStorage.removeItem('medai_active_diagnose_patient_id');
            }
          } else {
            localStorage.removeItem('medai_active_diagnose_patient_id');
          }
        } catch (_) { }
      }
    }
  }, [patientIdFromQuery, patientFromState, setSearchParams]);

  const handleDepartmentChange = (newDept) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('dept', newDept);
      return next;
    });
  };

  return (
    <RadiologyWorkspace
      activeDepartment={dept}
      onDepartmentChange={handleDepartmentChange}
      initialPatient={patientFromState}
      onNavigate={handleNavigate}
    />
  );
}

function ReceptionRoute() {
  const { handleNavigate } = useAppNavigation();

  return (
    <ReceptionistPage
      onNavigate={handleNavigate}
      onOpenPatientProfile={(patient) => {
        handleNavigate('patients', { patientId: patient?.id || patient?.patient_id, patient });
      }}
    />
  );
}

function AdminRoute() {
  const { handleNavigate } = useAppNavigation();
  return <AdminPage onNavigate={handleNavigate} />;
}

function SuperAdminRoute() {
  const { handleNavigate } = useAppNavigation();
  return <SuperAdminPage onNavigate={handleNavigate} />;
}

function SettingsRoute() {
  const { handleNavigate } = useAppNavigation();
  return (
    <DoctorSettingsPage
      isDialog={false}
      onNavigate={handleNavigate}
    />
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppSettingsProvider>
        <Routes>
          {/* Public Route */}
          <Route path="/login" element={<LoginPage />} />

          {/* Protected Application Routes */}
          <Route element={<ProtectedRoute />}>
            <Route element={<MainAppShell />}>
              {/* Role-based index redirect */}
              <Route index element={<RoleIndexRedirect />} />

              {/* Workstation */}
              <Route
                path="dashboard"
                element={
                  <ModuleRoute
                    allowedRoles={['doctor']}
                    moduleCode="workstation"
                    moduleName="Clinical Diagnostic Workstation"
                  >
                    <DashboardRoute />
                  </ModuleRoute>
                }
              />

              {/* Patient Directory & Dossier */}
              <Route
                path="patients"
                element={
                  <ModuleRoute allowedRoles={['doctor', 'receptionist']} moduleName="Patient Directory">
                    <PatientsRoute />
                  </ModuleRoute>
                }
              />
              <Route
                path="patients/:patientId"
                element={
                  <ModuleRoute allowedRoles={['doctor', 'receptionist']} moduleName="Patient Directory">
                    <PatientsRoute />
                  </ModuleRoute>
                }
              />

              {/* Radiology PACS & AI Scanner */}
              <Route
                path="radiology"
                element={
                  <ModuleRoute
                    allowedRoles={['doctor']}
                    moduleCode="radiology"
                    moduleName="Radiology Scanner & PACS Viewport"
                  >
                    <RadiologyRoute />
                  </ModuleRoute>
                }
              />

              {/* Reception Admissions Queue */}
              <Route
                path="reception"
                element={
                  <ModuleRoute
                    allowedRoles={['receptionist']}
                    moduleCode="admissions"
                    moduleName="Patient Intake & Queue"
                  >
                    <ReceptionRoute />
                  </ModuleRoute>
                }
              />

              {/* Admin Facility Management */}
              <Route
                path="admin"
                element={
                  <ModuleRoute allowedRoles={['admin']} moduleName="Hospital Ops">
                    <AdminRoute />
                  </ModuleRoute>
                }
              />

              {/* SuperAdmin Platform Operations */}
              <Route
                path="superadmin"
                element={
                  <ModuleRoute allowedRoles={['superadmin']} moduleName="Platform Ops">
                    <SuperAdminRoute />
                  </ModuleRoute>
                }
              />

              {/* Practitioner Settings */}
              <Route
                path="settings"
                element={
                  <ModuleRoute allowedRoles={['doctor', 'receptionist', 'admin']} moduleName="Settings">
                    <SettingsRoute />
                  </ModuleRoute>
                }
              />

              {/* Catch-all 404 Fallback */}
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Route>
        </Routes>
      </AppSettingsProvider>
    </AuthProvider>
  );
}
