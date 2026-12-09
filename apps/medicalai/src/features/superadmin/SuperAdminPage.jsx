import React, { useState, useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Plus,
  X,
  Search,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Lock,
  Eye,
  EyeOff,
  ShieldCheck,
  Activity,
  FileText,
  PenLine,
  LayoutTemplate,
  PauseCircle,
  PlayCircle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useAppSettings } from '../../context/AppSettingsContext';
import PromptTemplatesManager from './PromptTemplatesManager';
import PrescriptionLayoutStudio from '../admin/prescription-studio/PrescriptionLayoutStudio';
import PlatformDashboard from './PlatformDashboard';
import HospitalAccess from './HospitalAccess';
import SuperAdminSettings from './SuperAdminSettings';

const ALL_MODULES = [
  { id: 'admissions', label: 'Patient Admissions & Intake', desc: 'Front-desk intake, queue dispatch & demographic scheduling' },
  { id: 'workstation', label: 'Clinical Diagnostic Workstation', desc: 'Physician queue, diagnostic console & patient encounters' },
  { id: 'radiology', label: 'Radiology Scanner & PACS Viewport', desc: 'DICOM / X-Ray ingestion with CLAHE enhancement & reporting' },
  { id: 'scan_chat', label: 'AI Scan Interactive Chat', desc: 'Multimodal conversational assistant over imaging studies' },
  { id: 'rag_chat', label: 'RAG Medical Knowledge Base', desc: 'Clinical literature retrieval from PubMed / Harrison’s' },
  { id: 'audit_governance', label: 'HIPAA Audit & Data Governance', desc: 'Immutable telemetry logs and statutory compliance' },
];

const TIER_BOUNDARIES = {
  STARTER: {
    tier: 'STARTER',
    name: 'Starter Clinical Tier',
    maxDoctors: 5,
    maxDailyScans: 50,
    allowed: ['admissions', 'workstation', 'radiology', 'scan_chat'],
    locked: ['rag_chat', 'audit_governance'],
    desc: 'Core clinic queue, diagnostic workstation, plain film radiology, and single-scan AI chat.',
  },
  PRO: {
    tier: 'PRO',
    name: 'Professional Multimodal Tier',
    maxDoctors: 25,
    maxDailyScans: 250,
    allowed: ['admissions', 'workstation', 'radiology', 'scan_chat', 'rag_chat'],
    locked: ['audit_governance'],
    desc: 'Multimodal diagnostic AI suite, PubMed literature RAG knowledge base & priority queue.',
  },
  ENTERPRISE: {
    tier: 'ENTERPRISE',
    name: 'Enterprise Academic Center',
    maxDoctors: 'Unlimited',
    maxDailyScans: 'Unlimited',
    allowed: ['admissions', 'workstation', 'radiology', 'scan_chat', 'rag_chat', 'audit_governance'],
    locked: [],
    desc: 'Full clinical suite, multimodal diagnostic AI, statutory HIPAA audit ledger & DB snapshots.',
  },
};

const fieldClass = 'h-9 w-full px-3 text-[13px] text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg outline-none focus:border-[#266AFD] focus:shadow-[0_0_0_3px_rgba(38,106,253,0.15)]';

function Field({ label, children }) {
  return (
    <label className="flex flex-col gap-1.5 text-[13px]">
      <span className="text-[12px] font-medium text-[#16233B]">{label}</span>
      {children}
    </label>
  );
}

function Dialog({ title, onClose, children, footer, wide = false }) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/40"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`w-full ${wide ? 'max-w-2xl' : 'max-w-lg'} bg-white rounded-2xl flex flex-col max-h-[90vh] shadow-[0_18px_50px_-20px_rgba(30,50,90,0.35)]`}
      >
        <div className="px-5 pt-4 pb-3 flex items-center justify-between">
          <h2 className="text-base font-semibold text-[#16233B]">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="w-8 h-8 inline-flex items-center justify-center text-[#637188] hover:text-[#16233B] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="px-5 pb-4 overflow-y-auto">{children}</div>
        {footer && <div className="px-5 py-3 bg-[#F5F7FA] rounded-b-2xl flex justify-end gap-2">{footer}</div>}
      </div>
    </div>
  );
}

function ModulePicker({ tier, enabled, onToggle }) {
  const boundary = TIER_BOUNDARIES[tier] || TIER_BOUNDARIES.STARTER;
  return (
    <div>
      <p className="text-[12px] text-[#637188] mb-2">
        Up to {boundary.maxDoctors} doctors and {boundary.maxDailyScans} scans a day.
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
        {ALL_MODULES.map((mod) => {
          const allowed = boundary.allowed.includes(mod.id);
          const checked = (enabled || []).includes(mod.id);
          if (!allowed) {
            return (
              <div key={mod.id} className="flex items-center gap-2 py-1.5 text-[13px] text-[#95A0B1]">
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span>{mod.label}</span>
              </div>
            );
          }
          return (
            <label key={mod.id} className="flex items-center gap-2 py-1.5 text-[13px] text-[#16233B] cursor-pointer">
              <input
                type="checkbox"
                checked={checked}
                onChange={(event) => onToggle(mod.id, event.target.checked)}
                className="accent-[#1D3463]"
              />
              <span>{mod.label}</span>
            </label>
          );
        })}
      </div>
    </div>
  );
}

function QueueStatus({ status }) {
  const value = status || 'Admitted';
  const critical = value === 'STAT';
  const caution = value === 'PRIORITY';
  const color = critical ? 'text-[#AD1F1F]' : caution ? 'text-[#974D0C]' : 'text-[#147145]';
  const Icon = critical ? AlertCircle : caution ? AlertTriangle : CheckCircle2;
  return (
    <span className={`inline-flex items-center gap-1 ${color}`}>
      <Icon className="w-3.5 h-3.5" />
      {value.replaceAll('_', ' ')}
    </span>
  );
}


export default function SuperAdminPage({ onNavigate }) {
  const {
    currentDoctor,
    token,
    fetchHospitals,
    fetchHospitalOps,
    onboardHospital,
    updateHospital,
    deactivateHospital,
    fetchPlatformStats,
  } = useAuth();

  const { activeTheme, aiConfig } = useAppSettings();

  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab') || 'dashboard';
  const activeTab = rawTab === 'ops' ? 'operations'
    : rawTab === 'ai' || rawTab === 'ai_gateways' ? 'access'
    : rawTab === 'system' ? 'settings'
    : rawTab === 'prompt_templates' ? 'prompts'
    : rawTab;

  // Platform Telemetry & Hospital State
  const [platformStats, setPlatformStats] = useState(null);
  const [hospitals, setHospitals] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTierFilter, setSelectedTierFilter] = useState('ALL');
  const [notification, setNotification] = useState(null);

  // Individual Hospital Operations Supervision State
  const [selectedOpsHospitalId, setSelectedOpsHospitalId] = useState('');
  const [previewHospital, setPreviewHospital] = useState(null);
  const [hospitalOpsData, setHospitalOpsData] = useState(null);
  const [isLoadingOps, setIsLoadingOps] = useState(false);
  const [opsSubTab, setOpsSubTab] = useState('queue'); // 'queue' | 'staff' | 'patients' | 'scans'
  const [opsSearchQuery, setOpsSearchQuery] = useState('');

  // Modals & Forms
  const [isOnboardModalOpen, setIsOnboardModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [selectedHospitalForEdit, setSelectedHospitalForEdit] = useState(null);
  const [isSandboxModalOpen, setIsSandboxModalOpen] = useState(false);
  const [studioHospital, setStudioHospital] = useState(null);
  const [resetPasswordUser, setResetPasswordUser] = useState(null);
  const [newUserPassword, setNewUserPassword] = useState('');
  const [confirmUserPassword, setConfirmUserPassword] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [isResettingPassword, setIsResettingPassword] = useState(false);

  // New Hospital Onboarding Form
  const [onboardForm, setOnboardForm] = useState({
    name: '',
    code: '',
    subscription_tier: 'PRO',
    contact_email: '',
    contact_phone: '',
    address: '',
    enabled_modules: ['admissions', 'workstation', 'radiology', 'scan_chat', 'rag_chat'],
    admin_full_name: '',
    admin_username: '',
    admin_email: '',
    admin_password: '',
  });
  const [isOnboarding, setIsOnboarding] = useState(false);
  const [showAdminPassword, setShowAdminPassword] = useState(false);

  // Edit Hospital State
  const [editForm, setEditForm] = useState({
    name: '',
    subscription_tier: 'STARTER',
    enabled_modules: [],
    contact_email: '',
    contact_phone: '',
    address: '',
    is_active: true,
  });

  // Developer AI Settings State
  const [developerAiSettings, setDeveloperAiSettings] = useState({
    platformDefaultModel: aiConfig?.selectedModel || 'gemini-1.5-pro',
    fallbackModel: 'gemini-1.5-flash',
    geminiApiKey: aiConfig?.customApiKey || '',
    anthropicApiKey: '',
    deepseekApiKey: '',
    rpmQuotaPerHospital: 60,
    maintenanceMode: false,
  });
  const [isTestingPing, setIsTestingPing] = useState(false);
  const [pingResult, setPingResult] = useState(null);

  const showNotificationMsg = (msg, isErr = false) => {
    setNotification({ msg, isErr });
    setTimeout(() => setNotification(null), 4000);
  };

  const openResetPasswordModal = (person) => {
    setResetPasswordUser(person);
    setNewUserPassword('');
    setConfirmUserPassword('');
    setShowResetPassword(false);
  };

  const closeResetPasswordModal = () => {
    setResetPasswordUser(null);
    setNewUserPassword('');
    setConfirmUserPassword('');
    setShowResetPassword(false);
  };

  const handleResetUserPasswordSubmit = async (e) => {
    e.preventDefault();
    if (!resetPasswordUser) return;
    if (newUserPassword.length < 6) {
      showNotificationMsg('Password must be at least 6 characters.', true);
      return;
    }
    if (newUserPassword !== confirmUserPassword) {
      showNotificationMsg('Passwords do not match.', true);
      return;
    }
    setIsResettingPassword(true);
    try {
      const resp = await fetch(
        `http://127.0.0.1:8001/api/v1/superadmin/users/${encodeURIComponent(resetPasswordUser.id)}/reset-password`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ new_password: newUserPassword }),
        }
      );
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        showNotificationMsg(data.detail || 'Failed to reset password.', true);
        return;
      }
      showNotificationMsg(data.message || `Password reset for ${resetPasswordUser.full_name}.`);
      closeResetPasswordModal();
    } catch (err) {
      showNotificationMsg('Network error while resetting password.', true);
    } finally {
      setIsResettingPassword(false);
    }
  };

  // Load hospitals & telemetry
  const loadPlatformData = async () => {
    setIsLoading(true);
    try {
      const [hList, stats] = await Promise.all([
        fetchHospitals ? fetchHospitals() : [],
        fetchPlatformStats ? fetchPlatformStats() : null,
      ]);
      if (Array.isArray(hList)) {
        setHospitals(hList);
        if (hList.length > 0 && !selectedOpsHospitalId) {
          setSelectedOpsHospitalId(hList[0].id);
        }
      }
      if (stats) setPlatformStats(stats);
    } catch (err) {
      console.error('Error loading platform data:', err);
      showNotificationMsg('Failed to refresh platform telemetry.', true);
    } finally {
      setIsLoading(false);
    }
  };

  const loadHospitalOpsData = async (hospId) => {
    const targetId = hospId || selectedOpsHospitalId;
    if (!targetId || !fetchHospitalOps) return;
    setIsLoadingOps(true);
    try {
      const data = await fetchHospitalOps(targetId);
      setHospitalOpsData(data);
    } catch (err) {
      console.error('Error fetching hospital ops:', err);
      showNotificationMsg(err.message || 'Failed to fetch operational supervision data.', true);
    } finally {
      setIsLoadingOps(false);
    }
  };

  const hospitalQuery = searchParams.get('hospital') || '';

  const openForHospital = (tab, hospitalId) => {
    setPreviewHospital(null);
    setSearchParams({ tab, hospital: hospitalId });
    if (tab === 'operations') {
      setSelectedOpsHospitalId(hospitalId);
      loadHospitalOpsData(hospitalId);
    }
  };

  const saveAccess = async (hospitalId, payload) => {
    try {
      await updateHospital(hospitalId, payload);
      showNotificationMsg('Access saved.');
      await loadPlatformData();
    } catch (err) {
      showNotificationMsg(err.message || 'Could not save access.', true);
      throw err;
    }
  };

  useEffect(() => {
    loadPlatformData();
  }, []);

  useEffect(() => {
    if (activeTab === 'operations') {
      const fromQuery = hospitalQuery && hospitals.some((item) => item.id === hospitalQuery) ? hospitalQuery : '';
      const nextId = fromQuery || selectedOpsHospitalId || hospitals[0]?.id;
      if (nextId) {
        if (nextId !== selectedOpsHospitalId) setSelectedOpsHospitalId(nextId);
        loadHospitalOpsData(nextId);
      }
    }
  }, [activeTab, selectedOpsHospitalId, hospitals, hospitalQuery]);

  // Filtered Hospital List
  const filteredHospitals = useMemo(() => {
    return hospitals.filter((h) => {
      const q = searchQuery.toLowerCase().trim();
      const matchesSearch =
        !q ||
        h.name.toLowerCase().includes(q) ||
        h.code.toLowerCase().includes(q) ||
        (h.address && h.address.toLowerCase().includes(q));

      const matchesTier =
        selectedTierFilter === 'ALL' ||
        h.subscription_tier?.toUpperCase() === selectedTierFilter.toUpperCase();

      return matchesSearch && matchesTier;
    });
  }, [hospitals, searchQuery, selectedTierFilter]);

  // Filtered Hospital Operations Lists for Supervision Console
  const filteredOpsQueue = useMemo(() => {
    if (!hospitalOpsData?.active_queue) return [];
    const q = opsSearchQuery.toLowerCase().trim();
    if (!q) return hospitalOpsData.active_queue;
    return hospitalOpsData.active_queue.filter(
      (p) =>
        p.full_name?.toLowerCase().includes(q) ||
        p.patient_id?.toLowerCase().includes(q) ||
        p.doctor_name?.toLowerCase().includes(q) ||
        p.admission_status?.toLowerCase().includes(q)
    );
  }, [hospitalOpsData, opsSearchQuery]);

  const filteredOpsStaff = useMemo(() => {
    if (!hospitalOpsData?.staff) return [];
    const q = opsSearchQuery.toLowerCase().trim();
    if (!q) return hospitalOpsData.staff;
    return hospitalOpsData.staff.filter(
      (s) =>
        s.full_name?.toLowerCase().includes(q) ||
        s.username?.toLowerCase().includes(q) ||
        s.role?.toLowerCase().includes(q) ||
        s.department?.toLowerCase().includes(q) ||
        s.specialty?.toLowerCase().includes(q)
    );
  }, [hospitalOpsData, opsSearchQuery]);

  const filteredOpsPatients = useMemo(() => {
    if (!hospitalOpsData?.patients) return [];
    const q = opsSearchQuery.toLowerCase().trim();
    if (!q) return hospitalOpsData.patients;
    return hospitalOpsData.patients.filter(
      (p) =>
        p.full_name?.toLowerCase().includes(q) ||
        p.patient_id?.toLowerCase().includes(q) ||
        p.doctor_name?.toLowerCase().includes(q)
    );
  }, [hospitalOpsData, opsSearchQuery]);

  const filteredOpsScans = useMemo(() => {
    if (!hospitalOpsData?.scans) return [];
    const q = opsSearchQuery.toLowerCase().trim();
    if (!q) return hospitalOpsData.scans;
    return hospitalOpsData.scans.filter(
      (s) =>
        s.patient_name?.toLowerCase().includes(q) ||
        s.patient_id?.toLowerCase().includes(q) ||
        s.modality?.toLowerCase().includes(q) ||
        s.anatomical_region?.toLowerCase().includes(q) ||
        s.clinical_indication?.toLowerCase().includes(q)
    );
  }, [hospitalOpsData, opsSearchQuery]);

  const resetOnboardForm = () => {
    setOnboardForm({
      name: '',
      code: '',
      subscription_tier: 'PRO',
      contact_email: '',
      contact_phone: '',
      address: '',
      enabled_modules: ['admissions', 'workstation', 'radiology', 'scan_chat', 'rag_chat'],
      admin_full_name: '',
      admin_username: '',
      admin_email: '',
      admin_password: '',
    });
    setIsOnboardModalOpen(false);
  };

  // Handle Onboard Submit
  const handleOnboardSubmit = async (e) => {
    e.preventDefault();
    if (!onboardForm.name.trim() || !onboardForm.admin_username.trim() || !onboardForm.admin_email.trim() || !onboardForm.admin_password) {
      showNotificationMsg('Please complete all required hospital and root admin fields.', true);
      return;
    }

    setIsOnboarding(true);
    try {
      const generatedCode = onboardForm.code.trim() || `MH-${onboardForm.name.slice(0, 3).toUpperCase()}-001`;
      const payload = {
        name: onboardForm.name.trim(),
        code: generatedCode,
        subscription_tier: onboardForm.subscription_tier,
        enabled_modules: onboardForm.enabled_modules,
        contact_email: onboardForm.contact_email.trim() || null,
        contact_phone: onboardForm.contact_phone.trim() || null,
        address: onboardForm.address.trim() || null,
        admin_full_name: onboardForm.admin_full_name.trim(),
        admin_username: onboardForm.admin_username.trim().toLowerCase(),
        admin_email: onboardForm.admin_email.trim().toLowerCase(),
        admin_password: onboardForm.admin_password,
      };

      const res = await onboardHospital(payload);
      showNotificationMsg(`Hospital "${payload.name}" onboarded with Root Admin "${payload.admin_username}".`);
      setIsOnboardModalOpen(false);
      setOnboardForm({
        name: '',
        code: '',
        subscription_tier: 'PRO',
        contact_email: '',
        contact_phone: '',
        address: '',
        enabled_modules: ['admissions', 'workstation', 'radiology', 'scan_chat', 'rag_chat'],
        admin_full_name: '',
        admin_username: '',
        admin_email: '',
        admin_password: '',
      });
      await loadPlatformData();
      if (res?.hospital?.id) {
        setSelectedOpsHospitalId(res.hospital.id);
      }
    } catch (err) {
      showNotificationMsg(err.message || 'Hospital onboarding failed.', true);
    } finally {
      setIsOnboarding(false);
    }
  };

  // Handle Onboard Tier Change
  const handleOnboardTierChange = (newTier) => {
    const boundary = TIER_BOUNDARIES[newTier] || TIER_BOUNDARIES.PRO;
    setOnboardForm((prev) => ({
      ...prev,
      subscription_tier: newTier,
      enabled_modules: [...boundary.allowed],
    }));
  };

  // Open Edit Modal with strict tier clamping
  const handleOpenEditModal = (h) => {
    setSelectedHospitalForEdit(h);
    const tier = (h.subscription_tier || 'STARTER').toUpperCase();
    const boundary = TIER_BOUNDARIES[tier] || TIER_BOUNDARIES.STARTER;
    const currentMods = Array.isArray(h.enabled_modules) ? h.enabled_modules : boundary.allowed;
    const clamped = currentMods.filter((m) => boundary.allowed.includes(m));

    setEditForm({
      name: h.name,
      subscription_tier: tier,
      enabled_modules: clamped,
      contact_email: h.contact_email || '',
      contact_phone: h.contact_phone || '',
      address: h.address || '',
      is_active: h.is_active ?? true,
    });
    setIsEditModalOpen(true);
  };

  // Handle Edit Tier Change
  const handleEditTierChange = (newTier) => {
    const boundary = TIER_BOUNDARIES[newTier] || TIER_BOUNDARIES.STARTER;
    setEditForm((prev) => {
      // Clamped to allowed modules in the new subscription tier
      const remaining = prev.enabled_modules.filter((m) => boundary.allowed.includes(m));
      return {
        ...prev,
        subscription_tier: newTier,
        enabled_modules: remaining.length > 0 ? remaining : [...boundary.allowed],
      };
    });
  };

  // Handle Edit Submit
  const handleEditSubmit = async (e) => {
    e.preventDefault();
    if (!selectedHospitalForEdit) return;

    try {
      await updateHospital(selectedHospitalForEdit.id, editForm);
      showNotificationMsg(`Hospital "${editForm.name}" updated successfully.`);
      setIsEditModalOpen(false);
      await loadPlatformData();
    } catch (err) {
      showNotificationMsg(err.message || 'Failed to update hospital.', true);
    }
  };

  // Handle Toggle Hospital Status (Active / Suspended)
  const handleToggleStatus = async (h) => {
    try {
      const nextStatus = !h.is_active;
      await updateHospital(h.id, { is_active: nextStatus });
      showNotificationMsg(`Hospital "${h.name}" status changed to ${nextStatus ? 'Active' : 'Suspended'}.`);
      await loadPlatformData();
    } catch (err) {
      showNotificationMsg(err.message || 'Status toggle failed.', true);
    }
  };

  // Sandbox Live Ping Test
  const handleTestPing = async () => {
    setIsTestingPing(true);
    setPingResult(null);
    const start = performance.now();
    try {
      // Ping backend health
      const res = await fetch('http://127.0.0.1:8001/docs');
      const latency = Math.round(performance.now() - start);
      if (res.ok) {
        setPingResult({
          status: 'success',
          latency,
          message: `Cluster Gateway responsive in ${latency}ms. Model Gateway: Online.`,
        });
      } else {
        setPingResult({
          status: 'warning',
          latency,
          message: `Backend returned status ${res.status}. Latency: ${latency}ms.`,
        });
      }
    } catch (err) {
      setPingResult({
        status: 'error',
        latency: 0,
        message: `Connection failed: ${err.message}`,
      });
    } finally {
      setIsTestingPing(false);
    }
  };

  useEffect(() => {
    if (!isOnboardModalOpen && !isEditModalOpen && !isSandboxModalOpen && !previewHospital) return undefined;
    const onKey = (event) => {
      if (event.key !== 'Escape') return;
      setIsOnboardModalOpen(false);
      setIsEditModalOpen(false);
      setIsSandboxModalOpen(false);
      setPreviewHospital(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOnboardModalOpen, isEditModalOpen, isSandboxModalOpen, previewHospital]);

  const toggleModules = (setter) => (id, on) => {
    setter((prev) => ({
      ...prev,
      enabled_modules: on
        ? Array.from(new Set([...(prev.enabled_modules || []), id]))
        : (prev.enabled_modules || []).filter((item) => item !== id),
    }));
  };

  const selectedOpsHospital = hospitals.find((item) => item.id === selectedOpsHospitalId);

  return (
    <div className="h-full w-full overflow-y-auto bg-[#F4F7FB] text-[#16233B]">
      {notification && (
        <div
          className={`fixed top-4 right-4 z-50 flex items-center gap-2 px-3 py-2 rounded-md text-[13px] shadow-[0_10px_38px_-10px_rgba(30,50,90,0.25)] ${
            notification.isErr ? 'bg-[#FDEAEA] text-[#AD1F1F]' : 'bg-[#16233B] text-white'
          }`}
        >
          {notification.isErr ? <AlertCircle className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 shrink-0" />}
          <span>{notification.msg}</span>
          <button type="button" onClick={() => setNotification(null)} aria-label="Dismiss" className="ml-1 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="max-w-[1680px] mx-auto px-4 sm:px-6 py-6">
        <div className="flex flex-wrap items-end justify-between gap-3 pb-5">
          <div>
            <h1 className="text-[1.45rem] font-semibold tracking-tight">
              {{
                dashboard: 'Dashboard',
                hospitals: 'Hospitals',
                access: 'Feature access',
                operations: 'Operations',
                prompts: 'Prompts',
                settings: 'Settings',
              }[activeTab] || 'Dashboard'}
            </h1>
            <p className="text-[13px] text-[#637188] mt-1 max-w-xl">
              {{
                dashboard: 'Patients, AI reports, and how the product is being used.',
                hospitals: 'Open a hospital, change its record, or suspend it.',
                access: 'Tier, features, roles, and which AI this hospital uses.',
                operations: 'Queue, staff, patients, and studies for one hospital.',
                prompts: 'Global prompts, or a prompt that belongs to one hospital.',
                settings: 'The company API, maintenance, and platform health.',
              }[activeTab] || ''}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadPlatformData}
              disabled={isLoading}
              aria-label="Refresh"
              className="h-9 w-9 inline-flex items-center justify-center text-[#637188] hover:text-[#16233B] cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
            {(activeTab === 'dashboard' || activeTab === 'hospitals') && (
              <button
                type="button"
                onClick={() => setIsOnboardModalOpen(true)}
                className="h-9 px-4 inline-flex items-center gap-1.5 text-[13px] font-medium text-white bg-[#1D3463] hover:bg-[#15274D] rounded-full cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Onboard hospital
              </button>
            )}
          </div>
        </div>

        {activeTab === 'dashboard' && (
          <PlatformDashboard hospitals={hospitals} platformStats={platformStats} modules={ALL_MODULES} />
        )}

        {activeTab === 'access' && (
          <HospitalAccess
            hospitals={hospitals}
            modules={ALL_MODULES}
            tiers={TIER_BOUNDARIES}
            onSave={saveAccess}
            hospitalId={hospitalQuery}
            onHospitalChange={(id) => setSearchParams({ tab: 'access', hospital: id })}
          />
        )}

        {activeTab === 'hospitals' && (
          <div>
            <div className="flex flex-wrap items-center gap-3 mb-4">
              <div className="relative w-full max-w-sm">
                <Search className="w-4 h-4 text-[#637188] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search hospitals"
                  className={`${fieldClass} pl-9`}
                />
              </div>
              <div className="inline-flex rounded-full bg-[#EBEFF4] p-0.5">
                {['ALL', 'ENTERPRISE', 'PRO', 'STARTER'].map((tier) => (
                  <button
                    key={tier}
                    type="button"
                    onClick={() => setSelectedTierFilter(tier)}
                    className={`h-8 px-3 text-[12px] font-medium rounded-full cursor-pointer ${
                      selectedTierFilter === tier ? 'bg-white text-[#16233B] shadow-xs' : 'text-[#637188]'
                    }`}
                  >
                    {tier === 'ALL' ? 'All' : tier.charAt(0) + tier.slice(1).toLowerCase()}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-[13px]">
                <thead>
                  <tr className="bg-[#F5F7FA] text-left">
                    {['Hospital', 'Tier', 'Staff', 'Patients', 'Scans', 'Status', ''].map((heading) => (
                      <th key={heading || 'actions'} className="py-2 px-3 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#637188]">
                        {heading}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filteredHospitals.map((h) => (
                    <tr
                      key={h.id}
                      onClick={() => setPreviewHospital(h)}
                      className="border-b border-[#DCE2EA] cursor-pointer hover:bg-[#F8FAFC]"
                    >
                      <td className="py-3 px-3">
                        <button type="button" onClick={() => setPreviewHospital(h)} className="text-left cursor-pointer whitespace-nowrap">
                          <div className="font-semibold">{h.name}</div>
                          <div className="text-[12px] text-[#637188] tabular-nums">{h.code}</div>
                        </button>
                      </td>
                      <td className="py-3 px-3">{h.subscription_tier}</td>
                      <td className="py-3 px-3 tabular-nums">{h.staff_count ?? 0}</td>
                      <td className="py-3 px-3 tabular-nums">{h.patient_count ?? 0}</td>
                      <td className="py-3 px-3 tabular-nums">{h.scan_count ?? 0}</td>
                      <td className="py-3 px-3">
                        <span className={`inline-flex items-center gap-1 ${h.is_active ? 'text-[#147145]' : 'text-[#AD1F1F]'}`}>
                          {h.is_active ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertCircle className="w-3.5 h-3.5" />}
                          {h.is_active ? 'Active' : 'Suspended'}
                        </span>
                      </td>
                      <td className="py-3 px-3" onClick={(event) => event.stopPropagation()}>
                        <div className="flex items-center justify-end gap-1">
                          <button type="button" title="Access" aria-label="Access" onClick={() => openForHospital('access', h.id)} className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-[#266AFD] hover:bg-[#EBEFF5] cursor-pointer">
                            <ShieldCheck className="w-4 h-4" />
                          </button>
                          <button type="button" title="Operations" aria-label="Operations" onClick={() => openForHospital('operations', h.id)} className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-[#266AFD] hover:bg-[#EBEFF5] cursor-pointer">
                            <Activity className="w-4 h-4" />
                          </button>
                          <button type="button" title="Prompts" aria-label="Prompts" onClick={() => openForHospital('prompts', h.id)} className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-[#266AFD] hover:bg-[#EBEFF5] cursor-pointer">
                            <FileText className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {filteredHospitals.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-[13px] text-[#637188]">
                        {isLoading ? 'Loading hospitals…' : 'No hospitals match this search.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === 'operations' && (
          <div>
            <div className="flex flex-wrap items-center gap-3 mb-4">
              <select
                value={selectedOpsHospitalId}
                onChange={(e) => {
                  setSelectedOpsHospitalId(e.target.value);
                  setSearchParams({ tab: 'operations', hospital: e.target.value });
                  loadHospitalOpsData(e.target.value);
                }}
                aria-label="Hospital"
                className={`${fieldClass} max-w-xs`}
              >
                {hospitals.map((h) => (
                  <option key={h.id} value={h.id}>{h.name}</option>
                ))}
              </select>
              <div className="inline-flex flex-wrap gap-1 rounded-full bg-[#EBEFF4] p-1">
                {[
                  ['queue', 'Queue', hospitalOpsData?.active_queue?.length ?? 0],
                  ['staff', 'Staff', hospitalOpsData?.staff?.length ?? 0],
                  ['patients', 'Patients', hospitalOpsData?.patients?.length ?? 0],
                  ['scans', 'Studies', hospitalOpsData?.scans?.length ?? 0],
                  ['logs', 'Logs', hospitalOpsData?.audit_logs?.length ?? 0],
                ].map(([id, label, count]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setOpsSubTab(id)}
                    className={`h-8 px-3 text-[13px] font-medium rounded-full cursor-pointer ${
                      opsSubTab === id ? 'bg-[#1D3463] text-white' : 'text-[#637188]'
                    }`}
                  >
                    {label} <span className="tabular-nums">{count}</span>
                  </button>
                ))}
              </div>
              <div className="relative w-full sm:w-56 sm:ml-auto">
                <Search className="w-4 h-4 text-[#637188] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={opsSearchQuery}
                  onChange={(e) => setOpsSearchQuery(e.target.value)}
                  placeholder="Filter this list"
                  className={`${fieldClass} pl-9`}
                />
              </div>
              {selectedOpsHospital && (
                <button type="button" onClick={() => handleOpenEditModal(selectedOpsHospital)} className="text-[13px] font-medium text-[#16233B] cursor-pointer">
                  Edit hospital
                </button>
              )}
            </div>

            {isLoadingOps ? (
              <p className="py-8 text-[13px] text-[#637188]">Loading…</p>
            ) : (
              <div className="overflow-x-auto">
                {opsSubTab === 'queue' && (
                  <table className="w-full border-collapse text-[13px]">
                    <thead>
                      <tr className="bg-[#F5F7FA] text-left">
                        {['Patient', 'Age / sex', 'Status', 'Doctor', 'Admitted', 'Studies', 'Notes'].map((heading) => (
                          <th key={heading} className="py-2 px-3 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#637188]">{heading}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {filteredOpsQueue.map((item) => (
                        <tr key={item.patient_id} className="border-b border-[#DCE2EA]">
                          <td className="py-2.5 px-3">
                            <div className="font-semibold">{item.full_name}</div>
                            <div className="text-[12px] text-[#637188] tabular-nums">{item.patient_id}</div>
                          </td>
                          <td className="py-2.5 px-3">{item.age || '—'} · {item.gender || '—'}</td>
                          <td className="py-2.5 px-3">
                            <QueueStatus status={item.admission_status} />
                          </td>
                          <td className="py-2.5 px-3">{item.doctor_name || 'Unassigned'}</td>
                          <td className="py-2.5 px-3 tabular-nums text-[#637188]">
                            {item.admitted_at ? new Date(item.admitted_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}
                          </td>
                          <td className="py-2.5 px-3 tabular-nums">
                            {item.total_scans ?? 0}
                            {item.critical_scans_count > 0 && (
                              <span className="ml-2 inline-flex items-center gap-1 text-[#AD1F1F]">
                                <AlertCircle className="w-3.5 h-3.5" />
                                {item.critical_scans_count} critical
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-[#637188] max-w-xs truncate">{item.clinical_notes || '—'}</td>
                        </tr>
                      ))}
                      {filteredOpsQueue.length === 0 && (
                        <tr><td colSpan={7} className="py-10 text-center text-[#637188]">No one is waiting.</td></tr>
                      )}
                    </tbody>
                  </table>
                )}

                {opsSubTab === 'staff' && (
                  <table className="w-full border-collapse text-[13px]">
                    <thead>
                      <tr className="bg-[#F5F7FA] text-left">
                        {['Name', 'Role', 'Department', 'Room', 'Duty', 'Email', 'Actions'].map((heading) => (
                          <th key={heading} className="py-2 px-3 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#637188]">{heading}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {filteredOpsStaff.map((person) => (
                        <tr key={person.id} className="border-b border-[#DCE2EA]">
                          <td className="py-2.5 px-3">
                            <div className="font-semibold">{person.full_name}</div>
                            <div className="text-[12px] text-[#637188]">@{person.username}</div>
                          </td>
                          <td className="py-2.5 px-3 capitalize">{person.role}</td>
                          <td className="py-2.5 px-3">
                            {person.department || 'General'}
                            {person.specialty && <div className="text-[12px] text-[#637188]">{person.specialty}</div>}
                          </td>
                          <td className="py-2.5 px-3">{person.room || person.station || 'Main desk'}</td>
                          <td className="py-2.5 px-3 capitalize">{(person.availability_status || 'offline').replace('_', ' ')}</td>
                          <td className="py-2.5 px-3 text-[#637188]">{person.email}</td>
                          <td className="py-2.5 px-3">
                            <button
                              type="button"
                              onClick={() => openResetPasswordModal(person)}
                              className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border border-[#DCE2EA] bg-white text-[12px] font-medium text-[#1D3463] hover:bg-[#F5F7FA] cursor-pointer"
                            >
                              <Lock className="w-3.5 h-3.5" />
                              Reset password
                            </button>
                          </td>
                        </tr>
                      ))}
                      {filteredOpsStaff.length === 0 && (
                        <tr><td colSpan={7} className="py-10 text-center text-[#637188]">No staff on this hospital.</td></tr>
                      )}
                    </tbody>
                  </table>
                )}

                {opsSubTab === 'patients' && (
                  <table className="w-full border-collapse text-[13px]">
                    <thead>
                      <tr className="bg-[#F5F7FA] text-left">
                        {['Patient', 'Age / sex', 'Blood', 'Doctor', 'Status', 'Studies'].map((heading) => (
                          <th key={heading} className="py-2 px-3 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#637188]">{heading}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {filteredOpsPatients.map((patient) => (
                        <tr key={patient.patient_id} className="border-b border-[#DCE2EA]">
                          <td className="py-2.5 px-3">
                            <div className="font-semibold">{patient.full_name}</div>
                            <div className="text-[12px] text-[#637188] tabular-nums">{patient.patient_id}</div>
                          </td>
                          <td className="py-2.5 px-3">{patient.age || '—'} · {patient.gender || '—'}</td>
                          <td className="py-2.5 px-3">{patient.blood_group || '—'}</td>
                          <td className="py-2.5 px-3">{patient.doctor_name || 'Unassigned'}</td>
                          <td className="py-2.5 px-3"><QueueStatus status={patient.admission_status || 'Registered'} /></td>
                          <td className="py-2.5 px-3 tabular-nums">{patient.total_scans ?? 0}</td>
                        </tr>
                      ))}
                      {filteredOpsPatients.length === 0 && (
                        <tr><td colSpan={6} className="py-10 text-center text-[#637188]">No patients on this hospital.</td></tr>
                      )}
                    </tbody>
                  </table>
                )}

                {opsSubTab === 'scans' && (
                  <div className="space-y-8">
                    <table className="w-full border-collapse text-[13px]">
                      <thead>
                        <tr className="bg-[#F5F7FA] text-left">
                          {['Patient', 'Study', 'Indication', 'Date', 'Status', 'Finding'].map((heading) => (
                            <th key={heading} className="py-2 px-3 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#637188]">{heading}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {filteredOpsScans.map((scan) => (
                          <tr key={scan.id} className="border-b border-[#DCE2EA]">
                            <td className="py-2.5 px-3">
                              <div className="font-semibold">{scan.patient_name}</div>
                              <div className="text-[12px] text-[#637188] tabular-nums">{scan.patient_id}</div>
                            </td>
                            <td className="py-2.5 px-3">{scan.modality || 'X-ray'} · {scan.anatomical_region || '—'}</td>
                            <td className="py-2.5 px-3 text-[#637188] max-w-xs truncate">{scan.clinical_indication || '—'}</td>
                            <td className="py-2.5 px-3 tabular-nums text-[#637188]">
                              {scan.study_date ? new Date(scan.study_date).toLocaleDateString() : '—'}
                            </td>
                            <td className="py-2.5 px-3">
                              {(() => {
                                const norm = String(scan.status || 'UPLOADED').trim().toUpperCase();
                                const meta = {
                                  VERIFIED: { label: 'Verified', cls: 'text-[#147145]', Icon: CheckCircle2 },
                                  ANALYZED: { label: 'Analyzed', cls: 'text-[#1D3463]', Icon: CheckCircle2 },
                                  UPLOADED: { label: 'Uploaded', cls: 'text-[#475569]', Icon: AlertTriangle },
                                  PENDING: { label: 'Pending', cls: 'text-[#974D0C]', Icon: AlertTriangle },
                                  CANCELLED: { label: 'Cancelled', cls: 'text-[#64748B]', Icon: AlertCircle },
                                  FAILED: { label: 'Failed', cls: 'text-[#AD1F1F]', Icon: AlertCircle },
                                  REJECTED: { label: 'Rejected', cls: 'text-[#AD1F1F]', Icon: AlertCircle },
                                }[norm] || {
                                  label: norm.charAt(0) + norm.slice(1).toLowerCase(),
                                  cls: 'text-[#475569]',
                                  Icon: AlertTriangle,
                                };
                                const StatusIcon = meta.Icon;
                                return (
                                  <span className={`inline-flex items-center gap-1 font-medium ${meta.cls}`}>
                                    <StatusIcon className="w-3.5 h-3.5" />
                                    {meta.label}
                                  </span>
                                );
                              })()}
                            </td>
                            <td className="py-2.5 px-3">
                              {scan.has_critical_red_flag && (
                                <span className="inline-flex items-center gap-1 text-[#AD1F1F]">
                                  <AlertCircle className="w-3.5 h-3.5" /> Critical
                                </span>
                              )}
                              {scan.has_report_discrepancy && (
                                <span className="inline-flex items-center gap-1 text-[#974D0C] ml-2">
                                  <AlertTriangle className="w-3.5 h-3.5" /> Discrepancy
                                </span>
                              )}
                              {!scan.has_critical_red_flag && !scan.has_report_discrepancy && (
                                <span className="text-[#637188]">Routine</span>
                              )}
                            </td>
                          </tr>
                        ))}
                        {filteredOpsScans.length === 0 && (
                          <tr><td colSpan={6} className="py-10 text-center text-[#637188]">No studies yet.</td></tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                )}

                {opsSubTab === 'logs' && (
                  <table className="w-full border-collapse text-[13px]">
                    <thead>
                      <tr className="bg-[#F5F7FA] text-left">
                        {['When', 'Action', 'Who', 'Study'].map((heading) => (
                          <th key={heading} className="py-2 px-3 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#637188]">{heading}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {(hospitalOpsData?.audit_logs || [])
                        .filter((audit) => {
                          const q = opsSearchQuery.trim().toLowerCase();
                          if (!q) return true;
                          return (
                            String(audit.action || '').toLowerCase().includes(q) ||
                            String(audit.actor || '').toLowerCase().includes(q) ||
                            String(audit.scan_id || '').toLowerCase().includes(q)
                          );
                        })
                        .map((audit) => (
                          <tr key={audit.id} className="border-b border-[#DCE2EA]">
                            <td className="py-2.5 px-3 tabular-nums text-[#637188]">
                              {audit.timestamp ? new Date(audit.timestamp).toLocaleString() : '—'}
                            </td>
                            <td className="py-2.5 px-3">{audit.action}</td>
                            <td className="py-2.5 px-3">{audit.actor || 'System'}</td>
                            <td className="py-2.5 px-3 tabular-nums text-[#637188]">{audit.scan_id || '—'}</td>
                          </tr>
                        ))}
                      {(!hospitalOpsData?.audit_logs || hospitalOpsData.audit_logs.length === 0) && (
                        <tr><td colSpan={4} className="py-8 text-center text-[#637188]">No audit events yet.</td></tr>
                      )}
                    </tbody>
                  </table>
                )}
              </div>
            )}
          </div>
        )}

        {activeTab === 'settings' && <SuperAdminSettings />}

        {activeTab === 'prompts' && (
          <PromptTemplatesManager
            hospitals={hospitals}
            token={token}
            showNotification={showNotificationMsg}
            hospitalId={hospitalQuery}
            onHospitalChange={(scope) => {
              if (scope === 'ALL' || scope === 'GLOBAL') setSearchParams({ tab: 'prompts' });
              else setSearchParams({ tab: 'prompts', hospital: scope });
            }}
          />
        )}
      </div>

      {isOnboardModalOpen && (
        <Dialog
          title="Onboard hospital"
          onClose={resetOnboardForm}
          wide
          footer={(
            <>
              <button type="button" onClick={resetOnboardForm} className="h-9 px-3 text-[13px] font-medium text-[#16233B] cursor-pointer">
                Cancel
              </button>
              <button type="submit" form="onboard-hospital" disabled={isOnboarding} className="h-9 px-4 text-[13px] font-medium text-white bg-[#1D3463] rounded-md cursor-pointer disabled:opacity-50">
                {isOnboarding ? 'Saving…' : 'Onboard hospital'}
              </button>
            </>
          )}
        >
          <form id="onboard-hospital" onSubmit={handleOnboardSubmit} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Hospital name">
              <input required value={onboardForm.name} onChange={(e) => setOnboardForm((prev) => ({ ...prev, name: e.target.value }))} className={fieldClass} />
            </Field>
            <Field label="Code">
              <input value={onboardForm.code} onChange={(e) => setOnboardForm((prev) => ({ ...prev, code: e.target.value }))} placeholder="Filled in if you leave this blank" className={fieldClass} />
            </Field>
            <Field label="Tier">
              <select value={onboardForm.subscription_tier} onChange={(e) => handleOnboardTierChange(e.target.value)} className={fieldClass}>
                <option value="STARTER">Starter</option>
                <option value="PRO">Pro</option>
                <option value="ENTERPRISE">Enterprise</option>
              </select>
            </Field>
            <Field label="Email">
              <input type="email" value={onboardForm.contact_email} onChange={(e) => setOnboardForm((prev) => ({ ...prev, contact_email: e.target.value }))} className={fieldClass} />
            </Field>
            <Field label="Phone">
              <input type="tel" value={onboardForm.contact_phone} onChange={(e) => setOnboardForm((prev) => ({ ...prev, contact_phone: e.target.value }))} className={fieldClass} />
            </Field>
            <Field label="Address">
              <input value={onboardForm.address} onChange={(e) => setOnboardForm((prev) => ({ ...prev, address: e.target.value }))} className={fieldClass} />
            </Field>
            <div className="sm:col-span-2">
              <ModulePicker tier={onboardForm.subscription_tier} enabled={onboardForm.enabled_modules} onToggle={toggleModules(setOnboardForm)} />
            </div>
            <Field label="Admin name">
              <input required value={onboardForm.admin_full_name} onChange={(e) => setOnboardForm((prev) => ({ ...prev, admin_full_name: e.target.value }))} className={fieldClass} />
            </Field>
            <Field label="Admin username">
              <input required value={onboardForm.admin_username} onChange={(e) => setOnboardForm((prev) => ({ ...prev, admin_username: e.target.value }))} className={fieldClass} />
            </Field>
            <Field label="Admin email">
              <input required type="email" value={onboardForm.admin_email} onChange={(e) => setOnboardForm((prev) => ({ ...prev, admin_email: e.target.value }))} className={fieldClass} />
            </Field>
            <Field label="Password">
              <div className="relative">
                <input
                  required
                  minLength={6}
                  type={showAdminPassword ? 'text' : 'password'}
                  value={onboardForm.admin_password}
                  onChange={(e) => setOnboardForm((prev) => ({ ...prev, admin_password: e.target.value }))}
                  className={`${fieldClass} pr-9`}
                />
                <button type="button" onClick={() => setShowAdminPassword((open) => !open)} aria-label={showAdminPassword ? 'Hide password' : 'Show password'} className="absolute right-2 top-1/2 -translate-y-1/2 text-[#637188] cursor-pointer">
                  {showAdminPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </Field>
          </form>
        </Dialog>
      )}

      {isEditModalOpen && selectedHospitalForEdit && (
        <Dialog
          title={`Edit ${selectedHospitalForEdit.name}`}
          onClose={() => setIsEditModalOpen(false)}
          wide
          footer={(
            <>
              <button type="button" onClick={() => setIsEditModalOpen(false)} className="h-9 px-3 text-[13px] font-medium text-[#16233B] cursor-pointer">Cancel</button>
              <button type="submit" form="edit-hospital" className="h-9 px-4 text-[13px] font-medium text-white bg-[#1D3463] rounded-md cursor-pointer">Save</button>
            </>
          )}
        >
          <form id="edit-hospital" onSubmit={handleEditSubmit} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Hospital name">
              <input required value={editForm.name} onChange={(e) => setEditForm((prev) => ({ ...prev, name: e.target.value }))} className={fieldClass} />
            </Field>
            <Field label="Status">
              <select value={editForm.is_active ? 'active' : 'suspended'} onChange={(e) => setEditForm((prev) => ({ ...prev, is_active: e.target.value === 'active' }))} className={fieldClass}>
                <option value="active">Active</option>
                <option value="suspended">Suspended</option>
              </select>
            </Field>
            <Field label="Tier">
              <select value={editForm.subscription_tier} onChange={(e) => handleEditTierChange(e.target.value)} className={fieldClass}>
                <option value="STARTER">Starter</option>
                <option value="PRO">Pro</option>
                <option value="ENTERPRISE">Enterprise</option>
              </select>
            </Field>
            <Field label="Email">
              <input type="email" value={editForm.contact_email} onChange={(e) => setEditForm((prev) => ({ ...prev, contact_email: e.target.value }))} className={fieldClass} />
            </Field>
            <Field label="Phone">
              <input value={editForm.contact_phone} onChange={(e) => setEditForm((prev) => ({ ...prev, contact_phone: e.target.value }))} className={fieldClass} />
            </Field>
            <Field label="Address">
              <input value={editForm.address} onChange={(e) => setEditForm((prev) => ({ ...prev, address: e.target.value }))} className={fieldClass} />
            </Field>
            <div className="sm:col-span-2">
              <ModulePicker tier={editForm.subscription_tier} enabled={editForm.enabled_modules} onToggle={toggleModules(setEditForm)} />
            </div>
          </form>
        </Dialog>
      )}

      {isSandboxModalOpen && (
        <Dialog
          title="Connection"
          onClose={() => setIsSandboxModalOpen(false)}
          footer={(
            <>
              <button type="button" onClick={() => setIsSandboxModalOpen(false)} className="h-9 px-3 text-[13px] font-medium text-[#16233B] cursor-pointer">Close</button>
              <button type="button" onClick={handleTestPing} disabled={isTestingPing} className="h-9 px-4 text-[13px] font-medium text-white bg-[#1D3463] rounded-md cursor-pointer disabled:opacity-50">
                {isTestingPing ? 'Checking…' : 'Check connection'}
              </button>
            </>
          )}
        >
          <p className="text-[13px] text-[#637188]">Checks the API at 127.0.0.1:8001. Default model: {developerAiSettings.platformDefaultModel}.</p>
          {pingResult && (
            <p className={`mt-3 inline-flex items-start gap-2 text-[13px] ${pingResult.status === 'success' ? 'text-[#147145]' : pingResult.status === 'warning' ? 'text-[#974D0C]' : 'text-[#AD1F1F]'}`}>
              {pingResult.status === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" /> : pingResult.status === 'warning' ? <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /> : <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />}
              <span>{pingResult.message}</span>
            </p>
          )}
        </Dialog>
      )}

      {previewHospital && (
        <div className="fixed inset-0 z-[80]">
          <button
            type="button"
            aria-label="Close hospital details"
            className="absolute inset-0 bg-slate-950/40"
            onClick={() => setPreviewHospital(null)}
          />
          <aside
            className="absolute inset-y-0 right-0 flex w-full max-w-sm flex-col bg-white shadow-2xl"
            style={{ animation: 'hospital-drawer-in 220ms ease-out' }}
          >
            <style>{`@keyframes hospital-drawer-in { from { transform: translateX(100%); } to { transform: translateX(0); } }`}</style>
            <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-[#DCE2EA]">
              <div className="min-w-0">
                <h2 className="truncate text-[16px] font-semibold">{previewHospital.name}</h2>
                <p className="text-[12px] text-[#637188] tabular-nums">{previewHospital.code}</p>
              </div>
              <button type="button" onClick={() => setPreviewHospital(null)} aria-label="Close" className="text-[#637188] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-5 py-4">
              <dl className="grid grid-cols-2 gap-x-4">
                {[
                  ['Status', previewHospital.is_active ? 'Active' : 'Suspended'],
                  ['Tier', (previewHospital.subscription_tier || '').charAt(0) + (previewHospital.subscription_tier || '').slice(1).toLowerCase()],
                  ['Staff', previewHospital.staff_count ?? 0],
                  ['Doctors', previewHospital.doctor_count ?? 0],
                  ['Patients', previewHospital.patient_count ?? 0],
                  ['Studies', previewHospital.scan_count ?? 0],
                  ['Email', previewHospital.contact_email || '—'],
                  ['Phone', previewHospital.contact_phone || '—'],
                ].map(([label, value]) => (
                  <div key={label} className="py-2.5 border-b border-[#EBEFF4] dark:border-[#243348]">
                    <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#637188]">{label}</dt>
                    <dd className="mt-0.5 text-[13px] break-words">{value}</dd>
                  </div>
                ))}
              </dl>
              <div className="py-2.5 border-b border-[#EBEFF4] dark:border-[#243348]">
                <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#637188]">Address</div>
                <p className="mt-0.5 text-[13px]">{previewHospital.address || '—'}</p>
              </div>
              <div className="py-2.5 border-b border-[#EBEFF4] dark:border-[#243348]">
                <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#637188]">AI model</div>
                <p className="mt-0.5 text-[13px]">
                  {previewHospital.ai_deployment === 'company_cloud_server' ? 'Company server' : 'On the hospital premises'}
                </p>
                {previewHospital.on_premises_url && (
                  <p className="mt-0.5 text-[12px] text-[#637188] break-all">{previewHospital.on_premises_url}</p>
                )}
              </div>
              <div className="py-2.5">
                <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#637188]">Opened</div>
                <p className="mt-0.5 text-[13px] tabular-nums">
                  {previewHospital.created_at ? new Date(previewHospital.created_at).toLocaleDateString() : '—'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1 px-4 py-3 border-t border-[#DCE2EA]">
              <button type="button" title="Access" aria-label="Access" onClick={() => openForHospital('access', previewHospital.id)} className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-[#266AFD] hover:bg-[#EBEFF5] cursor-pointer"><ShieldCheck className="w-4 h-4" /></button>
              <button type="button" title="Operations" aria-label="Operations" onClick={() => openForHospital('operations', previewHospital.id)} className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-[#266AFD] hover:bg-[#EBEFF5] cursor-pointer"><Activity className="w-4 h-4" /></button>
              <button type="button" title="Prompts" aria-label="Prompts" onClick={() => openForHospital('prompts', previewHospital.id)} className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-[#266AFD] hover:bg-[#EBEFF5] cursor-pointer"><FileText className="w-4 h-4" /></button>
              <span className="mx-1 h-4 w-px bg-[#DCE2EA]" />
              <button type="button" title="Layout" aria-label="Layout" onClick={() => { setPreviewHospital(null); setStudioHospital(previewHospital); }} className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-[#16233B] hover:bg-[#EBEFF5] cursor-pointer"><LayoutTemplate className="w-4 h-4" /></button>
              <button type="button" title="Edit" aria-label="Edit" onClick={() => { setPreviewHospital(null); handleOpenEditModal(previewHospital); }} className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-[#16233B] hover:bg-[#EBEFF5] cursor-pointer"><PenLine className="w-4 h-4" /></button>
              <button
                type="button"
                title={previewHospital.is_active ? 'Suspend' : 'Activate'}
                aria-label={previewHospital.is_active ? 'Suspend' : 'Activate'}
                onClick={() => { setPreviewHospital(null); handleToggleStatus(previewHospital); }}
                className={`h-8 w-8 inline-flex items-center justify-center rounded-lg cursor-pointer hover:bg-[#EBEFF5] ${previewHospital.is_active ? 'text-[#AD1F1F]' : 'text-[#147145]'}`}
              >
                {previewHospital.is_active ? <PauseCircle className="w-4 h-4" /> : <PlayCircle className="w-4 h-4" />}
              </button>
            </div>
          </aside>
        </div>
      )}

      {resetPasswordUser && (
        <Dialog
          title="Reset user password"
          onClose={closeResetPasswordModal}
          footer={(
            <>
              <button type="button" onClick={closeResetPasswordModal} className="h-9 px-3 text-[13px] font-medium text-[#16233B] cursor-pointer">
                Cancel
              </button>
              <button
                type="submit"
                form="superadmin-reset-password-form"
                disabled={isResettingPassword}
                className="h-9 px-4 text-[13px] font-medium text-white bg-[#1D3463] rounded-md cursor-pointer disabled:opacity-50"
              >
                {isResettingPassword ? 'Updating…' : 'Update password'}
              </button>
            </>
          )}
        >
          <form id="superadmin-reset-password-form" onSubmit={handleResetUserPasswordSubmit} className="space-y-4">
            <div className="rounded-lg border border-[#DCE2EA] bg-[#F5F7FA] px-3 py-2.5 text-[13px]">
              <div className="font-semibold text-[#16233B]">{resetPasswordUser.full_name}</div>
              <div className="text-[12px] text-[#637188]">
                @{resetPasswordUser.username} · <span className="capitalize">{resetPasswordUser.role}</span> · {resetPasswordUser.email}
              </div>
            </div>
            <Field label="New password">
              <div className="relative">
                <input
                  required
                  minLength={6}
                  type={showResetPassword ? 'text' : 'password'}
                  value={newUserPassword}
                  onChange={(e) => setNewUserPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className={`${fieldClass} pr-9`}
                />
                <button
                  type="button"
                  onClick={() => setShowResetPassword((open) => !open)}
                  aria-label={showResetPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[#637188] cursor-pointer"
                >
                  {showResetPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </Field>
            <Field label="Confirm password">
              <input
                required
                minLength={6}
                type={showResetPassword ? 'text' : 'password'}
                value={confirmUserPassword}
                onChange={(e) => setConfirmUserPassword(e.target.value)}
                placeholder="Re-enter new password"
                className={fieldClass}
              />
            </Field>
          </form>
        </Dialog>
      )}

      {studioHospital && (
        <div className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-3">
          <div className="bg-[#EBEFF5] rounded-2xl w-full max-w-7xl h-[94vh] overflow-hidden flex flex-col shadow-[0_18px_50px_-20px_rgba(30,50,90,0.35)]">
            <PrescriptionLayoutStudio
              hospitalId={studioHospital.id}
              hospitalName={studioHospital.name}
              isSuperadmin
              onClose={() => setStudioHospital(null)}
            />
          </div>
        </div>
      )}
    </div>
  );
}
