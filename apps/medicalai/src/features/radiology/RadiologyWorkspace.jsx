import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  LayoutDashboard,
  Users,
  ScanLine,
  Settings,
  Sun,
  Moon,
  Sparkles,
  FileText,
  ClipboardList,
  AlertCircle,
  ChevronRight,
  ArrowLeft,
  Edit3,
  RotateCcw,
  Pill,
  Printer,
  X,
  Search,
  Plus,
  Trash2,
  Check,
  Stethoscope,
  CheckCircle2,
  BookOpen,
  ShieldCheck,
  Shield,
  Clock,
  Eye,
  FileCheck,
  ExternalLink,
  UploadCloud,
  Calendar,
  Terminal,
  Copy,
  Code2,
  ChevronDown,
  ShieldAlert,
  AlertTriangle,
  Activity,
  Sliders,
  GitCompare,
} from 'lucide-react';
import AppLogo from '../../components/AppLogo';
import ReportChatPanel from './ReportChatPanel';
import ScanViewerModal from './ScanViewerModal';
import PdfViewerModal from './PdfViewerModal';
import StudyUploadModal from './StudyUploadModal';
import PrescriptionPrintModal from '../prescriptions/PrescriptionPrintModal';
import AuditTrailGraphTree from '../audit/AuditTrailGraphTree';
import AuditTrailDrawer from '../audit/AuditTrailDrawer';
import chestXRaySample from '../../assets/chest-xray-sample.png';
import { useAuth } from '../../context/AuthContext';
import { useAppSettings } from '../../context/AppSettingsContext';
import { uploadAnalysisManager } from '../../services/uploadAnalysisManager';
import {
  getPatientPrescriptions,
  fetchPatientPrescriptions,
  savePatientPrescription,
} from '../prescriptions/prescriptionStore';

const API_BASE = 'http://127.0.0.1:8001';

export function normalizeDepartment(dept) {
  if (!dept || typeof dept !== 'string') return 'radiology';
  const clean = dept.toLowerCase().trim();
  if (clean.includes('derm') || clean.includes('skin')) return 'dermatology';
  if (clean.includes('ophth') || clean.includes('eye') || clean.includes('retin')) return 'ophthalmology';
  if (clean.includes('path') || clean.includes('biopsy')) return 'histopathology';
  return 'radiology';
}

function authorizeVaultUrl(url) {
  if (!url || !url.startsWith('/storage/')) return url;
  if (/[?&]token=/.test(url)) return url;
  let token = '';
  try {
    token = window.localStorage.getItem('medai_auth_token') || '';
  } catch {
    return url;
  }
  if (!token) return url;
  return `${url}${url.includes('?') ? '&' : '?'}token=${encodeURIComponent(token)}`;
}

export function resolveMediaUrl(url) {
  if (!url || typeof url !== 'string') return null;
  let trimmed = url.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('blob:') || trimmed.startsWith('data:')) return trimmed;
  trimmed = trimmed.replace(/^https?:\/\/(?:127\.0\.0\.1|localhost):8001\//i, '/');
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }
  const resolved = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return authorizeVaultUrl(resolved);
}

export function parseUtcDate(raw) {
  if (!raw) return null;
  if (raw instanceof Date) return isNaN(raw.getTime()) ? null : raw;
  const s = String(raw).trim();
  const normalized =
    /\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}/.test(s) && !/(?:Z|[+-]\d{2}:?\d{2})$/i.test(s)
      ? `${s.replace(' ', 'T')}Z`
      : s.replace(' ', 'T');
  const d = new Date(normalized);
  return isNaN(d.getTime()) ? null : d;
}

export function toLocalDateKey(dateInput) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function isDraftFromToday(draft) {
  if (!draft || !draft.updatedAt) return false;
  const draftDay = toLocalDateKey(draft.updatedAt);
  const todayDay = toLocalDateKey(new Date());
  return Boolean(draftDay && todayDay && draftDay === todayDay);
}

export function getDiagnoseDraftStorageKey(pid) {
  return `medai_diagnose_draft_${pid}`;
}

export function loadDiagnoseDraft(pid) {
  if (!pid) return null;
  try {
    const raw = localStorage.getItem(getDiagnoseDraftStorageKey(pid));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && !parsed.isCompleted && isDraftFromToday(parsed)) {
      return parsed;
    }
    if (localStorage.getItem('medai_active_diagnose_patient_id') === pid) {
      localStorage.removeItem('medai_active_diagnose_patient_id');
    }
  } catch (_) {}
  return null;
}

export function saveDiagnoseDraft(pid, draftData) {
  if (!pid) return;
  try {
    const raw = localStorage.getItem(getDiagnoseDraftStorageKey(pid));
    const existing = raw ? JSON.parse(raw) : {};
    if (existing && existing.isCompleted) return;

    const payload = {
      ...existing,
      ...draftData,
      patientId: pid,
      updatedAt: new Date().toISOString(),
      isCompleted: false,
    };
    localStorage.setItem(getDiagnoseDraftStorageKey(pid), JSON.stringify(payload));
    localStorage.setItem('medai_active_diagnose_patient_id', pid);
  } catch (_) {}
}

export function clearDiagnoseDraft(pid) {
  if (!pid) return;
  try {
    localStorage.removeItem(getDiagnoseDraftStorageKey(pid));
    if (localStorage.getItem('medai_active_diagnose_patient_id') === pid) {
      localStorage.removeItem('medai_active_diagnose_patient_id');
    }
  } catch (_) {}
}

/**
 * ReportScannerSkeleton
 * Professional clinical skeleton view displayed while live patient, scan,
 * and AI analysis data are synchronizing from the database.
 */
function ReportScannerSkeleton({ isDarkMode, showHeader }) {
  const shimmerBg = isDarkMode ? 'bg-[#1E2536] animate-pulse' : 'bg-[#E2E8F0] animate-pulse';
  const shimmerSubtle = isDarkMode ? 'bg-[#171D2B] animate-pulse' : 'bg-[#EDF2F7] animate-pulse';
  const cardBg = isDarkMode ? 'bg-[#141924]/90 border-white/10' : 'bg-white/90 border-white/75';
  const innerCard = isDarkMode ? 'bg-[#161B27] border-[#272C3A]' : 'bg-white/80 border-[#DCE2EA]';

  return (
    <div className={`flex-1 w-full h-full ${showHeader ? 'p-3 sm:p-4' : 'p-0 sm:p-1'} overflow-hidden flex flex-col min-h-0`}>
      <div className="grid grid-cols-1 lg:grid-cols-12 flex-1 min-h-0">
        
        {/* LEFT / CENTER (8 Cols) */}
        <div className={`lg:col-span-8 xl:col-span-8 2xl:col-span-8 border-r flex flex-col overflow-hidden h-full min-h-0 ${
          isDarkMode ? 'bg-[#111827] border-[#1F2937]' : 'bg-white border-[#E2E8F0]'
        }`}>
          
          {/* Header Bar */}
          <div className={`px-6 py-3.5 border-b flex items-center justify-between gap-3 shrink-0 ${isDarkMode ? 'border-[#1F2937]' : 'border-[#E2E8F0]'}`}>
            <div className="flex items-center gap-3">
              <div className={`w-8 h-8 rounded-full ${shimmerBg}`} />
              <div className="space-y-1.5">
                <div className={`h-4 w-52 rounded-md ${shimmerBg}`} />
                <div className={`h-3 w-36 rounded-md ${shimmerSubtle}`} />
              </div>
            </div>
            <div className="flex items-center gap-2">
              <div className={`h-7 w-24 rounded-full ${shimmerSubtle}`} />
              <div className={`h-7 w-32 rounded-full ${shimmerBg}`} />
            </div>
          </div>

          {/* Subheader Metadata Chips */}
          <div className={`px-6 py-2.5 border-b flex items-center justify-between gap-2 shrink-0 ${isDarkMode ? 'border-[#1F2937] bg-[#0E121A]' : 'border-[#E2E8F0] bg-[#F9FBFC]'}`}>
            <div className="flex items-center gap-2">
              <div className={`h-3.5 w-24 rounded ${shimmerBg}`} />
              <div className={`h-3.5 w-16 rounded ${shimmerSubtle}`} />
            </div>
            <div className="flex items-center gap-2">
              <div className={`h-5 w-28 rounded-full ${shimmerSubtle}`} />
              <div className={`h-5 w-20 rounded-full ${shimmerSubtle}`} />
            </div>
          </div>

          {/* Body Sections */}
          <div className="flex-1 overflow-y-auto p-6 space-y-4">
            
            {/* Clinical Impression Card */}
            <div className="py-2 space-y-3">
              <div className="flex items-center justify-between">
                <div className={`h-3 w-32 rounded ${shimmerBg}`} />
                <div className={`h-4 w-24 rounded-full ${shimmerSubtle}`} />
              </div>
              <div className={`h-5 w-4/5 rounded-md ${shimmerBg}`} />
              <div className="space-y-1.5 pt-1">
                <div className={`h-3.5 w-full rounded ${shimmerSubtle}`} />
                <div className={`h-3.5 w-11/12 rounded ${shimmerSubtle}`} />
                <div className={`h-3.5 w-3/4 rounded ${shimmerSubtle}`} />
              </div>
              <div className="flex items-center gap-2 pt-2">
                <div className={`h-3 w-24 rounded ${shimmerSubtle}`} />
                <div className={`h-5 w-24 rounded-full ${shimmerBg}`} />
                <div className={`h-5 w-28 rounded-full ${shimmerBg}`} />
              </div>
            </div>

            {/* Key Findings & Biomarkers Table */}
            <div className={`p-4 border rounded-xl space-y-3 ${innerCard}`}>
              <div className="flex items-center justify-between">
                <div className={`h-3 w-40 rounded ${shimmerBg}`} />
                <div className={`h-3 w-28 rounded ${shimmerSubtle}`} />
              </div>
              <div className="space-y-2 pt-1">
                {[1, 2, 3].map((row) => (
                  <div key={row} className="grid grid-cols-4 gap-3 py-2 border-b border-dashed border-[#DCE2EA]/40 last:border-b-0 items-center">
                    <div className={`h-3.5 w-28 rounded ${shimmerBg}`} />
                    <div className={`h-3.5 w-16 rounded ${shimmerBg}`} />
                    <div className={`h-3.5 w-24 rounded ${shimmerSubtle}`} />
                    <div className={`h-5 w-18 rounded-full ${shimmerSubtle} ml-auto`} />
                  </div>
                ))}
              </div>
            </div>

            {/* Systematic Review Table */}
            <div className={`p-4 border rounded-xl space-y-3 ${innerCard}`}>
              <div className={`h-3 w-36 rounded ${shimmerBg}`} />
              <div className="space-y-2.5 pt-1">
                {['Lungs', 'Pleura', 'Mediastinum', 'Thorax'].map((organ) => (
                  <div key={organ} className="flex items-start gap-4 py-1.5 border-b border-[#DCE2EA]/30 last:border-b-0">
                    <div className={`h-3.5 w-24 rounded ${shimmerBg} shrink-0`} />
                    <div className={`h-3.5 flex-1 rounded ${shimmerSubtle}`} />
                  </div>
                ))}
              </div>
            </div>

            {/* Next Steps Card */}
            <div className={`p-4 border rounded-xl space-y-2.5 ${innerCard}`}>
              <div className={`h-3 w-36 rounded ${shimmerBg}`} />
              <div className="space-y-2 pt-1">
                <div className={`h-3.5 w-5/6 rounded ${shimmerSubtle}`} />
                <div className={`h-3.5 w-4/6 rounded ${shimmerSubtle}`} />
                <div className={`h-3.5 w-3/4 rounded ${shimmerSubtle}`} />
              </div>
            </div>

          </div>
        </div>

        {/* RIGHT PANEL (4 Cols) */}
        <div className={`lg:col-span-4 xl:col-span-4 2xl:col-span-4 flex flex-col h-full min-h-0 divide-y ${
          isDarkMode ? 'bg-[#111827] divide-[#1F2937]' : 'bg-white divide-[#F1F5F9]'
        }`}>
          
          {/* Patient Profile Section */}
          <div className="p-5">
            <div className="flex items-center gap-3">
              <div className={`w-10 h-10 rounded-full ${shimmerBg} shrink-0`} />
              <div className="flex-1 space-y-1.5">
                <div className={`h-4 w-32 rounded-md ${shimmerBg}`} />
                <div className={`h-3 w-20 rounded ${shimmerSubtle}`} />
              </div>
              <div className={`h-5 w-16 rounded-full ${shimmerSubtle}`} />
            </div>

            <div className={`grid grid-cols-2 gap-2 mt-4 pt-3 border-t ${isDarkMode ? 'border-[#1F2937]' : 'border-[#F1F5F9]'}`}>
              {[1, 2, 3, 4].map((slot) => (
                <div key={slot} className="space-y-1">
                  <div className={`h-2.5 w-14 rounded ${shimmerSubtle}`} />
                  <div className={`h-3.5 w-20 rounded ${shimmerBg}`} />
                </div>
              ))}
            </div>

            <div className={`mt-3.5 pt-3 border-t space-y-1.5 ${isDarkMode ? 'border-[#1F2937]' : 'border-[#F1F5F9]'}`}>
              <div className={`h-2.5 w-24 rounded ${shimmerSubtle}`} />
              <div className={`h-3.5 w-full rounded ${shimmerSubtle}`} />
            </div>
          </div>

          {/* Uploaded Diagnostic Reports Section */}
          <div className="p-5">
            <div className="flex items-center justify-between mb-3">
              <div className={`h-3 w-28 rounded ${shimmerBg}`} />
              <div className={`h-3 w-12 rounded ${shimmerSubtle}`} />
            </div>
            <div className="space-y-2">
              {[1, 2].map((f) => (
                <div key={f} className="p-2 rounded-xl flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 flex-1">
                    <div className={`w-8 h-8 rounded-lg ${shimmerBg} shrink-0`} />
                    <div className="space-y-1 flex-1">
                      <div className={`h-3 w-3/4 rounded ${shimmerBg}`} />
                      <div className={`h-2.5 w-1/2 rounded ${shimmerSubtle}`} />
                    </div>
                  </div>
                  <div className={`h-6 w-12 rounded-md ${shimmerSubtle}`} />
                </div>
              ))}
            </div>
          </div>

          {/* Audit / Timeline Preview Section */}
          <div className="p-5 flex-1 min-h-[140px] flex flex-col justify-between">
            <div className="space-y-2">
              <div className={`h-3 w-24 rounded ${shimmerBg}`} />
              <div className={`h-3 w-3/4 rounded ${shimmerSubtle}`} />
              <div className={`h-3 w-2/3 rounded ${shimmerSubtle}`} />
            </div>
            <div className={`h-8 w-full rounded-xl ${shimmerSubtle}`} />
          </div>

        </div>

      </div>
    </div>
  );
}

/**
 * NoPatientSelectedView
 * Clean, minimal clinical empty state shown when the user visits the Report Scanner
 * without any patient record or study currently open. Does not expose any patient names.
 */
function NoPatientSelectedView({
  isDarkMode,
  onBrowsePatients,
  onUploadStudy,
}) {
  return (
    <div className="flex-1 w-full h-full p-4 sm:p-6 overflow-y-auto flex flex-col items-center justify-center">
      <div className={`max-w-md w-full rounded-2xl border p-6 sm:p-8 flex flex-col items-center text-center transition-all ${
        isDarkMode ? 'bg-[#111827] border-[#1F2937]' : 'bg-white border-[#E2E8F0] shadow-sm'
      }`}>
        
        {/* Diagnostic Icon */}
        <div className="w-16 h-16 rounded-2xl bg-[#E7EEFE] text-[#154CC1] border border-[#246BFD]/25 flex items-center justify-center mb-4 shadow-xs">
          <ScanLine className="w-8 h-8 text-[#154CC1]" />
        </div>

        {/* Heading */}
        <h2 className={`text-xl font-bold tracking-tight ${isDarkMode ? 'text-[#EBEFF5]' : 'text-[#16233B]'}`}>
          No Patient Study Selected
        </h2>
        <p className={`text-xs max-w-sm mt-1.5 leading-relaxed ${isDarkMode ? 'text-[#95A0B1]' : 'text-[#637188]'}`}>
          Select an admitted or scheduled patient from the directory, or upload a new imaging study to generate diagnostic AI synthesis, review systematic findings, and formulate prescriptions.
        </p>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center justify-center gap-3 mt-6">
          <button
            type="button"
            onClick={onBrowsePatients}
            style={{ backgroundColor: 'var(--theme-accent, #246BFD)' }}
            className="px-4 py-2 text-xs font-semibold text-white hover:brightness-95 rounded-xl transition-all shadow-xs cursor-pointer flex items-center gap-2 active:scale-98"
          >
            <Users className="w-4 h-4" />
            <span>Select from Patients Directory</span>
          </button>

          <button
            type="button"
            onClick={onUploadStudy}
            className={`px-4 py-2 text-xs font-semibold rounded-xl border transition-all cursor-pointer flex items-center gap-2 active:scale-98 ${
              isDarkMode
                ? 'bg-[#161B27] hover:bg-[#1E2536] text-[#EBEFF5] border-[#272C3A]'
                : 'bg-white hover:bg-[#F5F7FA] text-[#16233B] border-[#DCE2EA]'
            }`}
          >
            <UploadCloud className="w-4 h-4 text-[#246BFD]" />
            <span>Upload New Scan</span>
          </button>
        </div>

      </div>
    </div>
  );
}

/**
 * RadiologyWorkspace
 * 
 * Clinical Diagnostic & Prescription Workspace.
 * - Full-width screen utilization (no margins wasted).
 * - Patient details relocated into a dedicated card on the right panel.
 * - "ask AI" triggers in-place consultation chat replacing the right panel.
 * - Production-parity Prescription management system (Search medicine, custom entry,
 *   dosage, frequency, meal timing, and print/complete actions).
 * - Supports embedded operation inside the main app shell via showHeader={false}.
 */
export default function RadiologyWorkspace({
  showHeader = false,
  initialPatient = null,
  activeDepartment = 'radiology',
  onDepartmentChange = null,
  onNavigate = null,
}) {
  const navigate = useNavigate();

  // Safely hook into App Contexts if available
  let appSettings = null;
  try {
    appSettings = useAppSettings();
  } catch (e) {
    // Standalone fallback
  }

  let authContext = null;
  try {
    authContext = useAuth();
  } catch (e) {
    // Standalone fallback
  }

  const [localIsDarkMode, setLocalIsDarkMode] = useState(false);
  const activeTheme = appSettings?.activeTheme;
  const themeBrand = activeTheme?.primary || '#1D3463';
  const themeAccent = themeBrand;
  const themeSoftBg = activeTheme?.softBg || '#E7EEFE';
  const isDarkMode = appSettings?.isDarkMode ?? localIsDarkMode;
  const toggleDarkMode = appSettings?.toggleDarkMode ?? (() => setLocalIsDarkMode(!localIsDarkMode));
  const currentDoctor = authContext?.currentDoctor;
  const token = authContext?.token || localStorage.getItem('medai_auth_token') || null;

  const [searchParams] = useSearchParams();
  const queryPatientId = searchParams.get('patientId');
  const queryScanId = searchParams.get('scanId');

  const [activeTab, setActiveTab] = useState('scans');
  const [selectedReport, setSelectedReport] = useState('xray');
  const [activeMiddleTab, setActiveMiddleTab] = useState('report'); // 'report' or 'rx'
  const [isEditingDiagnosis, setIsEditingDiagnosis] = useState(false);
  const [isRunningAi, setIsRunningAi] = useState(false);
  const [aiAnalysisError, setAiAnalysisError] = useState(null);
  const [isChatOpen, setIsChatOpen] = useState(false);

  // ── Live DB Synchronized State ──
  const [livePatient, setLivePatient] = useState(null);
  const [liveScans, setLiveScans] = useState([]);
  const [activeScanDetail, setActiveScanDetail] = useState(null);
  const hasTargetPid = Boolean(
    initialPatient?.patient_id ||
    initialPatient?.patientId ||
    initialPatient?.id ||
    queryPatientId
  );
  const [isLoadingDb, setIsLoadingDb] = useState(hasTargetPid);
  const [encounters, setEncounters] = useState([]);
  const [showAuditModal, setShowAuditModal] = useState(false);
  const [showUploadModal, setShowUploadModal] = useState(false);

  // ── Audit Trail Slide-Over Drawer State ──
  const [selectedVisitForDrawer, setSelectedVisitForDrawer] = useState(null);
  const [isAuditDrawerOpen, setIsAuditDrawerOpen] = useState(false);
  const [selectedPrescriptionForPrint, setSelectedPrescriptionForPrint] = useState(null);
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);

  // ── Viewer Modals State ──
  const [showScanModal, setShowScanModal] = useState(false);
  const [showPdfModal, setShowPdfModal] = useState(false);
  const [selectedScanForModal, setSelectedScanForModal] = useState(null);
  const [customModalScans, setCustomModalScans] = useState(null);
  const [activeScanModalIndex, setActiveScanModalIndex] = useState(0);
  const [selectedPdfForModal, setSelectedPdfForModal] = useState(null);
  const [seriesSlices, setSeriesSlices] = useState([]);
  const [currentSliceIndex, setCurrentSliceIndex] = useState(0);

  // ── Report & Diagnosis Text (empty until DB loads) ──
  const [editedImpression, setEditedImpression] = useState('');
  const [editedFindings, setEditedFindings] = useState('');

  // ── Clinical Prescriptions State ──
  const [doctorNotes, setDoctorNotes] = useState('');
  const [pubchemSearchQuery, setPubchemSearchQuery] = useState('');
  const [isSearchDropdownOpen, setIsSearchDropdownOpen] = useState(false);
  const [showAddMedRow, setShowAddMedRow] = useState(false);
  const [isDiagnosisCompleted, setIsDiagnosisCompleted] = useState(false);
  const [nextVisitDate, setNextVisitDate] = useState('');

  const [medications, setMedications] = useState([]);

  const [newMedForm, setNewMedForm] = useState({
    name: '',
    dosage: '',
    timesPerDay: '',
    mealTiming: '',
    duration: '',
    instructions: ''
  });

  // Fast drug search catalog
  const availableDrugCatalog = [
    { name: 'Azithromycin', dosage: '500 mg', category: 'Macrolide Antibiotic', cid: '2118' },
    { name: 'Levofloxacin', dosage: '500 mg', category: 'Fluoroquinolone', cid: '2811' },
    { name: 'Doxycycline', dosage: '100 mg', category: 'Tetracycline Antibiotic', cid: '54671203' },
    { name: 'Paracetamol', dosage: '650 mg', category: 'Analgesic / Antipyretic', cid: '1983' },
    { name: 'Salbutamol Inhaler', dosage: '100 mcg', category: 'Beta-2 Bronchodilator', cid: '2088' },
    { name: 'Amoxicillin + Clavulanate', dosage: '625 mg', category: 'Broad-Spectrum Penicillin', cid: '439600' },
    { name: 'Montelukast', dosage: '10 mg', category: 'Leukotriene Receptor Antagonist', cid: '5281040' },
    { name: 'Prednisolone', dosage: '20 mg', category: 'Corticosteroid', cid: '5755' }
  ];

  const searchContainerRef = useRef(null);
  const isInitialDataLoadedRef = useRef(false);
  const currentDiagnosePatientIdRef = useRef(null);

  // Dynamic Patient Context derived from actual DB record or initial patient
  const effectivePatient = livePatient || initialPatient || null;

  const hasSelectedPatient = Boolean(
    effectivePatient && (
      effectivePatient.patient_id ||
      effectivePatient.patientId ||
      effectivePatient.id ||
      effectivePatient.full_name ||
      effectivePatient.patientName
    )
  );

  const patientName = effectivePatient?.full_name || effectivePatient?.patientName || effectivePatient?.name || '';
  const patientId = effectivePatient?.patient_id || effectivePatient?.patientId || effectivePatient?.id || queryPatientId || '';
  const patientAge = effectivePatient?.age !== null && effectivePatient?.age !== undefined ? effectivePatient?.age : '';
  const patientGender = effectivePatient?.gender || '';
  const patientDob = effectivePatient?.dob || '';
  const patientBloodGroup = effectivePatient?.blood_group || '';
  const patientPhone = effectivePatient?.contact_phone || '';

  // Close dropdown on outside click
  useEffect(() => {
    function handleClickOutside(event) {
      if (searchContainerRef.current && !searchContainerRef.current.contains(event.target)) {
        setIsSearchDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // ── Database Synchronization Effect ──
  useEffect(() => {
    let isMounted = true;
    const token = authContext?.token || localStorage.getItem('medai_auth_token');
    const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};

    async function syncPatientAndScanData() {
      setIsLoadingDb(true);
      try {
        let targetPid =
          initialPatient?.patient_id ||
          initialPatient?.patientId ||
          (initialPatient?.scan_id ? null : initialPatient?.id) ||
          queryPatientId ||
          null;

        if (!targetPid) {
          const activePid = localStorage.getItem('medai_active_diagnose_patient_id');
          if (activePid) {
            const activeDraft = loadDiagnoseDraft(activePid);
            if (activeDraft) {
              targetPid = activePid;
            }
          }
        }

        if (currentDiagnosePatientIdRef.current !== targetPid) {
          isInitialDataLoadedRef.current = false;
          currentDiagnosePatientIdRef.current = targetPid;
        }

        // If no target patient ID, keep workspace minimal and empty (no patient selected)
        if (!targetPid) {
          if (isMounted) {
            setLivePatient(null);
            setLiveScans([]);
            setActiveScanDetail(null);
            setMedications([]);
            setDoctorNotes('');
            setEditedImpression('');
            setEditedFindings('');
            setIsLoadingDb(false);
          }
          return;
        }

        // 1. Fetch Patient Record from DB
        let patData = null;
        try {
          const patRes = await fetch(`${API_BASE}/api/v1/patients/${encodeURIComponent(targetPid)}`, { headers: authHeaders });
          if (patRes.ok) {
            patData = await patRes.json();
            if (isMounted) setLivePatient(patData);
          }
        } catch (err) {
          console.warn('Patient fetch error:', err);
        }

        // Check if diagnosis was already completed in the database
        const isAlreadyCompleted = patData && (patData.admission_status === 'COMPLETED' || patData.admission_status === 'RELEASED');
        if (isAlreadyCompleted) {
          clearDiagnoseDraft(targetPid);
        }

        // Load active uncompleted draft from today if one exists
        const draft = isAlreadyCompleted ? null : loadDiagnoseDraft(targetPid);

        // 2. Extract or Fetch Scans from DB (sorted newest-first)
        let scans = Array.isArray(patData?.scans) ? [...patData.scans] : [];
        if (!scans || scans.length === 0) {
          try {
            const studiesRes = await fetch(`${API_BASE}/api/v1/radiology/studies?patient_id=${encodeURIComponent(targetPid)}`, { headers: authHeaders });
            if (studiesRes.ok) {
              const studiesData = await studiesRes.json();
              if (Array.isArray(studiesData) && studiesData.length > 0) {
                scans = [...studiesData];
              }
            }
          } catch (_) {}
        }
        scans.sort((a, b) => {
          const da = parseUtcDate(a?.study_date || a?.created_at)?.getTime() || 0;
          const db = parseUtcDate(b?.study_date || b?.created_at)?.getTime() || 0;
          return db - da;
        });
        if (isMounted) setLiveScans(scans);

        // 3. Fetch Full Detail for Active Scan from DB
        const requestedScanId = queryScanId || initialPatient?.scan_id || initialPatient?.scanId || null;
        const latestScanTs = parseUtcDate(scans[0]?.study_date || scans[0]?.created_at)?.getTime() || 0;
        const draftTs = draft?.updatedAt ? new Date(draft.updatedAt).getTime() : 0;
        const hasNewerScanThanDraft = Boolean(
          draft?.scanId && scans[0] && (scans[0].scan_id || scans[0].id) !== draft.scanId && latestScanTs > draftTs
        );
        const usableDraftScanId =
          draft?.scanId &&
          !hasNewerScanThanDraft &&
          scans.some((s) => (s.scan_id || s.id) === draft.scanId)
            ? draft.scanId
            : null;
        const targetScanId = requestedScanId || usableDraftScanId || scans[0]?.scan_id || scans[0]?.id;
        const isDraftForActiveScan = Boolean(
          draft && !hasNewerScanThanDraft && (!draft.scanId || !targetScanId || draft.scanId === targetScanId)
        );

        let fetchedScanDetail = null;
        if (targetScanId) {
          try {
            const scanDetailRes = await fetch(`${API_BASE}/api/v1/radiology/${encodeURIComponent(targetScanId)}`, { headers: authHeaders });
            if (scanDetailRes.ok) {
              const detail = await scanDetailRes.json();
              fetchedScanDetail = detail;
              if (isMounted) {
                setActiveScanDetail(detail);
                setSelectedReport(detail.scan_id || detail.id || targetScanId);
                const ai = detail.ai_structured_output || {};
                const dbImpression =
                  ai.impression_list?.[0]?.text ||
                  ai.executive_summary?.[0] ||
                  detail.doctor_notes ||
                  `Clinical diagnostic evaluation of ${detail.anatomical_region || 'imaging study'}. Correlation with clinical markers recommended.`;

                const dbFindings =
                  ai.findings_paragraphs?.map((p) => p.text).join('\n\n') ||
                  ai.systematic_findings?.map((sf) => `${sf.organ_or_region || sf.category}: ${sf.observation}`).join('\n\n') ||
                  `FINDINGS: Visualized anatomical structures of ${detail.anatomical_region || 'study area'} unremarkable within normal limits.`;

                // If in-progress draft exists for this exact scan, preserve the doctor's ongoing work
                if (isDraftForActiveScan && draft.editedImpression !== undefined && draft.editedImpression !== '') {
                  setEditedImpression(draft.editedImpression);
                } else {
                  setEditedImpression(dbImpression);
                }

                if (isDraftForActiveScan && draft.editedFindings !== undefined && draft.editedFindings !== '') {
                  setEditedFindings(draft.editedFindings);
                } else {
                  setEditedFindings(dbFindings);
                }

                const rawSlices = detail.slice_urls || detail.dicom_headers?.slice_urls || [];
                if (Array.isArray(rawSlices) && rawSlices.length > 0) {
                  const urls = rawSlices.map((u) => resolveMediaUrl(u) || `${API_BASE}${u}`);
                  setSeriesSlices(urls);
                  setCurrentSliceIndex(Math.floor(urls.length / 2));
                } else {
                  setSeriesSlices([]);
                  setCurrentSliceIndex(0);
                }
              }
            }
          } catch (err) {
            console.warn('Scan detail fetch error:', err);
          }
        } else if (isMounted) {
          setActiveScanDetail(null);
        }

        // 4. Fetch Prescriptions & Encounters from SQLite DB
        try {
          const rxs = await fetchPatientPrescriptions(targetPid, token);
          if (isMounted) {
            if (Array.isArray(rxs) && rxs.length > 0) {
              const latestRx = rxs[0];
              setEncounters(rxs);
              if (isDraftForActiveScan && draft.medications !== undefined) {
                setMedications(draft.medications);
              } else if (latestRx.medications && Array.isArray(latestRx.medications)) {
                setMedications(latestRx.medications);
              } else {
                setMedications([]);
              }
              if (isDraftForActiveScan && draft.doctorNotes !== undefined) {
                setDoctorNotes(draft.doctorNotes);
              } else if (latestRx.doctorNotes) {
                setDoctorNotes(latestRx.doctorNotes);
              } else {
                setDoctorNotes('');
              }
              if (isDraftForActiveScan && draft.nextVisitDate !== undefined) {
                setNextVisitDate(draft.nextVisitDate);
              } else if (latestRx.next_visit_date) {
                setNextVisitDate(latestRx.next_visit_date);
              }
              if (isDraftForActiveScan && draft.editedImpression !== undefined && draft.editedImpression !== '') {
                setEditedImpression(draft.editedImpression);
              } else if (latestRx.aiImpression && !fetchedScanDetail) {
                setEditedImpression(latestRx.aiImpression);
              }
            } else {
              setEncounters([]);
              if (isDraftForActiveScan && draft.medications !== undefined) {
                setMedications(draft.medications);
              } else {
                setMedications([]);
              }
              if (isDraftForActiveScan && draft.doctorNotes !== undefined) {
                setDoctorNotes(draft.doctorNotes);
              } else {
                setDoctorNotes('');
              }
              if (isDraftForActiveScan && draft.nextVisitDate !== undefined) {
                setNextVisitDate(draft.nextVisitDate);
              } else {
                setNextVisitDate('');
              }
              if (isDraftForActiveScan && draft.editedImpression !== undefined && draft.editedImpression !== '') {
                setEditedImpression(draft.editedImpression);
              }
            }
            if (isDraftForActiveScan && draft.isEditingDiagnosis !== undefined) {
              setIsEditingDiagnosis(draft.isEditingDiagnosis);
            }
            if (isDraftForActiveScan && draft.activeMiddleTab) {
              setActiveMiddleTab(draft.activeMiddleTab);
            }
          }
        } catch (_) {
          if (isMounted) {
            setEncounters([]);
            if (isDraftForActiveScan && draft.medications !== undefined) {
              setMedications(draft.medications);
            } else {
              setMedications([]);
            }
            if (isDraftForActiveScan && draft.doctorNotes !== undefined) {
              setDoctorNotes(draft.doctorNotes);
            } else {
              setDoctorNotes('');
            }
          }
        }

      } catch (e) {
        console.warn('Data sync error:', e);
      } finally {
        if (isMounted) {
          setIsLoadingDb(false);
          isInitialDataLoadedRef.current = true;
        }
      }
    }

    syncPatientAndScanData();

    return () => {
      isMounted = false;
    };
  }, [initialPatient, initialPatient?.scan_id, initialPatient?.scanId, queryPatientId, queryScanId, authContext?.token]);

  // ── Auto-Save In-Progress Diagnose Draft (Persists across screen switches until completed) ──
  useEffect(() => {
    if (!isInitialDataLoadedRef.current) return;
    const targetPid = patientId || currentDiagnosePatientIdRef.current;
    if (!targetPid) return;
    if (isDiagnosisCompleted) return;

    const hasData =
      Boolean(editedImpression) ||
      Boolean(editedFindings) ||
      Boolean(doctorNotes) ||
      (Array.isArray(medications) && medications.length > 0) ||
      Boolean(nextVisitDate) ||
      Boolean(activeScanDetail);

    if (hasData) {
      saveDiagnoseDraft(targetPid, {
        editedImpression,
        editedFindings,
        doctorNotes,
        medications,
        nextVisitDate,
        isEditingDiagnosis,
        activeMiddleTab,
        scanId: activeScanDetail?.id || activeScanDetail?.scan_id || null,
      });
    }
  }, [
    patientId,
    editedImpression,
    editedFindings,
    doctorNotes,
    medications,
    nextVisitDate,
    isEditingDiagnosis,
    activeMiddleTab,
    activeScanDetail?.id,
    activeScanDetail?.scan_id,
    isDiagnosisCompleted,
  ]);

  const patientAllergies = useMemo(() => {
    if (!effectivePatient) return [];
    if (Array.isArray(effectivePatient.allergies) && effectivePatient.allergies.length > 0) {
      return effectivePatient.allergies;
    }
    const notes = effectivePatient.clinical_notes || '';
    const match = notes.match(/allerg(?:y|ies)[:\s]+([^.\n\]]+)/i);
    if (match && match[1]) {
      return match[1].split(',').map((a) => a.trim()).filter((a) => a && a.toLowerCase() !== 'none' && a.toLowerCase() !== 'nkda');
    }
    return [];
  }, [effectivePatient]);

  const patientIndication =
    effectivePatient?.clinical_indication ||
    activeScanDetail?.clinical_indication ||
    effectivePatient?.clinical_notes ||
    effectivePatient?.reason ||
    '';

  const attendingDoctorName =
    effectivePatient?.doctor?.full_name ||
    activeScanDetail?.doctor_name ||
    activeScanDetail?.verified_by ||
    currentDoctor?.full_name ||
    'Dr. Sarah Mitchell, MD';

  const attendingSpecialty =
    effectivePatient?.doctor?.specialty ||
    currentDoctor?.specialty ||
    activeDepartment ||
    'Pulmonology & Radiology';

  const patientInitials = patientName
    .split(' ')
    .filter(Boolean)
    .map((n) => n[0])
    .slice(0, 2)
    .join('')
    .toUpperCase() || 'PT';

  // ── Diagnostic Files (Images & PDFs) Synchronized from DB ──
  const diagnosticFiles = useMemo(() => {
    const list = [];

    const isPdfRecord = (s) => {
      if (!s) return false;
      if (s.is_pdf_only || s.file_metadata?.is_pdf_only) return true;
      const scanPath = String(s.scan_file_path || s.file_path || s.url || '').toLowerCase();
      const prevPath = String(s.preview_url || s.preview_image_path || s.imageSrc || '').toLowerCase();
      const pdfPath = String(s.report_pdf_url || s.report_pdf_path || s.pdf_url || '').toLowerCase();
      if (scanPath.endsWith('.pdf') || prevPath.endsWith('.pdf')) return true;
      if (pdfPath && !prevPath && !scanPath) return true;
      if (pdfPath && (!s.preview_url && !s.preview_image_path && !s.imageSrc)) return true;
      return false;
    };

    if (liveScans && liveScans.length > 0) {
      liveScans.forEach((s, idx) => {
        const rawPreview = s.preview_url || s.preview_image_path || s.imageSrc;
        const resolvedImg = resolveMediaUrl(rawPreview);
        const resolvedEnh = resolveMediaUrl(s.enhanced_url || s.enhanced_file_path || s.enhancedSrc);
        const modality = s.modality || 'X-Ray';
        const region = s.anatomical_region || 'Thorax';
        const rawPdf = s.report_pdf_url || s.report_pdf_path;
        const isPdfOnly = isPdfRecord(s);

        // Only include as an image scan if it's NOT a PDF document and has a genuine image
        if (!isPdfOnly && resolvedImg && !String(resolvedImg).toLowerCase().endsWith('.pdf')) {
          list.push({
            id: s.scan_id || s.id || `scan-${idx}`,
            type: 'image',
            title: `${region} (${modality})`,
            subtitle: `${modality} · ${s.study_date ? (parseUtcDate(s.study_date) || new Date(s.study_date)).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : 'Diagnostic Image'}`,
            url: resolvedImg,
            enhancedUrl: resolvedEnh,
            modality: modality,
            region: region,
            scanData: s,
          });
        }

        const pdfFileUrl = rawPdf || (isPdfOnly ? (s.scan_file_path || rawPreview) : null);
        if (pdfFileUrl) {
          const pdfTitle =
            s.file_metadata?.report_filename ||
            s.report_pdf_name ||
            s.report_name ||
            (typeof pdfFileUrl === 'string' && pdfFileUrl.toLowerCase().endsWith('.pdf')
              ? pdfFileUrl.split('/').pop().split('?')[0]
              : `${modality} Diagnostic Report.pdf`);
          list.push({
            id: `pdf-${s.scan_id || idx}`,
            type: 'pdf',
            title: pdfTitle,
            subtitle: `Lab / Narrative PDF · ${s.study_date ? (parseUtcDate(s.study_date) || new Date(s.study_date)).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : 'Verified'}`,
            url: resolveMediaUrl(pdfFileUrl),
            scanData: s,
          });
        }

        if (Array.isArray(s.file_metadata?.attached_reports)) {
          s.file_metadata.attached_reports.forEach((rep, rIdx) => {
            list.push({
              id: rep.id || `rep-${idx}-${rIdx}`,
              type: 'pdf',
              title: rep.name || 'Attached_Report.pdf',
              subtitle: `${rep.size || 'Attached PDF'}`,
              url: resolveMediaUrl(rep.url),
              scanData: s,
            });
          });
        }
      });
    } else if (activeScanDetail) {
      const rawPreview = activeScanDetail.preview_url || activeScanDetail.preview_image_path;
      const resolvedActiveImg = resolveMediaUrl(rawPreview);
      const rawActivePdf = activeScanDetail.report_pdf_url || activeScanDetail.report_pdf_path;
      const isPdfOnlyActive = isPdfRecord(activeScanDetail);

      if (!isPdfOnlyActive && resolvedActiveImg && !String(resolvedActiveImg).toLowerCase().endsWith('.pdf')) {
        list.push({
          id: activeScanDetail.scan_id || activeScanDetail.id || 'scan-active',
          type: 'image',
          title: `${activeScanDetail.anatomical_region || 'Thorax'} (${activeScanDetail.modality || 'X-Ray'})`,
          subtitle: `${activeScanDetail.modality || 'Imaging'} · ${activeScanDetail.study_date ? (parseUtcDate(activeScanDetail.study_date) || new Date(activeScanDetail.study_date)).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : 'Today'}`,
          url: resolvedActiveImg,
          enhancedUrl: resolveMediaUrl(activeScanDetail.enhanced_url || activeScanDetail.enhanced_file_path),
          modality: activeScanDetail.modality || 'X-Ray',
          region: activeScanDetail.anatomical_region || 'Thorax',
          scanData: activeScanDetail,
        });
      }

      const activePdfUrl = rawActivePdf || (isPdfOnlyActive ? (activeScanDetail.scan_file_path || rawPreview) : null);
      if (activePdfUrl) {
        list.push({
          id: 'pdf-active',
          type: 'pdf',
          title: activeScanDetail.file_metadata?.report_filename || activeScanDetail.report_pdf_name || 'Diagnostic Laboratory Report.pdf',
          subtitle: 'Verified Laboratory PDF',
          url: resolveMediaUrl(activePdfUrl),
          scanData: activeScanDetail,
        });
      }
    }

    return list;
  }, [liveScans, activeScanDetail]);

  const imageScansForModal = useMemo(() => {
    const imgFiles = diagnosticFiles.filter((f) => f.type === 'image');
    if (imgFiles.length > 0) {
      return imgFiles.map((f, idx) => ({
        id: f.id || `scan-${idx}`,
        fileName: f.title,
        label: f.title,
        modality: f.modality || 'XR',
        imageSrc: f.url,
        preview_url: f.url,
        file_url: f.url,
        processed_image_url: f.url,
        enhancedSrc: f.enhancedUrl || null,
        enhanced_url: f.enhancedUrl || null,
        created_at: f.scanData?.study_date || new Date().toISOString(),
        scanData: f.scanData,
      }));
    }
    return [];
  }, [diagnosticFiles]);

  const handleOpenFile = (file) => {
    setSelectedReport(file.id);
    if (file.type === 'image') {
      const idx = imageScansForModal.findIndex((s) => s.id === file.id);
      const chosenIdx = idx >= 0 ? idx : 0;
      setCustomModalScans(null);
      setActiveScanModalIndex(chosenIdx);
      setSelectedScanForModal(imageScansForModal[chosenIdx]);
      setSeriesSlices([]);
      setShowScanModal(true);
    } else {
      setSelectedPdfForModal({
        url: file.url,
        title: file.title,
      });
      setShowPdfModal(true);
    }
  };

  // ── AI Structured Output & Biomarkers Synchronized from DB ──
  const aiOutput = activeScanDetail?.ai_structured_output || null;

  const rawAiOutput = useMemo(() => {
    // 1. Direct raw string from upstream model response
    const rawDirect =
      activeScanDetail?.ai_structured_output?.raw_model_response ||
      activeScanDetail?.file_metadata?.raw_ai_response;
    if (rawDirect && typeof rawDirect === 'string' && rawDirect.trim().length > 0) {
      return rawDirect.trim();
    }
    // 2. Structured JSON serialization fallback
    if (activeScanDetail?.ai_structured_output) {
      return JSON.stringify(activeScanDetail.ai_structured_output, null, 2);
    }
    return null;
  }, [activeScanDetail]);

  useEffect(() => {
    const handleStudyUploaded = (event) => {
      const study = event.detail;
      if (study) {
        setActiveScanDetail(study);
        if (study.ai_structured_output?.impression_list?.[0]?.text) {
          setEditedImpression(study.ai_structured_output.impression_list[0].text);
        }
      }
    };
    window.addEventListener('medai_study_uploaded', handleStudyUploaded);
    return () => window.removeEventListener('medai_study_uploaded', handleStudyUploaded);
  }, []);

  const rawConfidence =
    activeScanDetail?.classification_confidence ??
    aiOutput?.classification_confidence ??
    aiOutput?.confidence_score ??
    null;
  const confidenceScore =
    rawConfidence !== null && rawConfidence !== undefined
      ? Math.round(Number(rawConfidence) * (Number(rawConfidence) <= 1 ? 100 : 1))
      : null;

  const isGeneral =
    activeScanDetail?.report_type === 'General' ||
    String(activeScanDetail?.modality || '').toLowerCase().includes('general') ||
    String(activeScanDetail?.modality || '').toLowerCase().includes('lab');

  const modalityTag = `${activeScanDetail?.modality || (isGeneral ? 'General Reports' : 'X-Ray')} • ${activeScanDetail?.anatomical_region || (isGeneral ? 'General / Laboratory Panel' : 'Thorax')}`;

  // Complete impressions list (all numbered items from model, filtering empty/placeholder items)
  const allImpressions = useMemo(() => {
    if (Array.isArray(aiOutput?.impression_list) && aiOutput.impression_list.length > 0) {
      return aiOutput.impression_list
        .map((item) => {
          if (typeof item === 'string') return item.trim();
          return (item.text || item.observation || item.impression || String(item)).trim();
        })
        .filter((txt) => {
          const t = txt.toLowerCase();
          return t && t !== 'n/a' && t !== 'none' && t !== 'null' && t !== 'not assessed';
        });
    }
    if (editedImpression && editedImpression.trim()) {
      return [editedImpression.trim()];
    }
    return [];
  }, [aiOutput, editedImpression]);

  const activeScanStatus = String(activeScanDetail?.status || '').toUpperCase();
  const isActiveScanUnderProcess = Boolean(
    activeScanDetail &&
    (activeScanStatus === 'PROCESSING' ||
     activeScanStatus === 'UPLOADED' ||
     uploadAnalysisManager.isScanAnalyzing(
       activeScanDetail.scan_id || activeScanDetail.id,
       activeScanDetail.file_metadata?.original_filename || activeScanDetail.file_metadata?.report_filename
     ) ||
     liveScans.some(
       (s) =>
         (String(s.status || '').toUpperCase() === 'PROCESSING' || String(s.status || '').toUpperCase() === 'UPLOADED') &&
         (s.scan_id === (activeScanDetail.scan_id || activeScanDetail.id) || s.id === (activeScanDetail.scan_id || activeScanDetail.id))
     ))
  );

  // Auto-refresh scan detail and findings when scan is under process
  useEffect(() => {
    if (!isActiveScanUnderProcess) return;
    const token = authContext?.token || localStorage.getItem('medai_auth_token');
    const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};
    const targetScanId = activeScanDetail?.scan_id || activeScanDetail?.id || queryScanId;
    if (!targetScanId) return;

    const interval = setInterval(async () => {
      try {
        const res = await fetch(`${API_BASE}/api/v1/radiology/${encodeURIComponent(targetScanId)}`, { headers: authHeaders });
        if (res.ok) {
          const detail = await res.json();
          if (detail.status === 'AWAITING_REVIEW' || detail.status === 'VERIFIED') {
            setActiveScanDetail(detail);
            const ai = detail.ai_structured_output || {};
            const dbImpression =
              ai.impression_list?.[0]?.text ||
              ai.executive_summary?.[0] ||
              detail.doctor_notes ||
              '';
            const dbFindings =
              ai.findings_paragraphs?.map((p) => p.text).join('\n\n') ||
              ai.systematic_findings?.map((sf) => `${sf.organ_or_region || sf.category}: ${sf.observation}`).join('\n\n') ||
              '';
            if (dbImpression) setEditedImpression(dbImpression);
            if (dbFindings) setEditedFindings(dbFindings);

            // Also refresh liveScans
            if (patientId) {
              const scansRes = await fetch(`${API_BASE}/api/v1/radiology/studies?patient_id=${encodeURIComponent(patientId)}`, { headers: authHeaders });
              if (scansRes.ok) {
                const sData = await scansRes.json();
                if (Array.isArray(sData)) setLiveScans(sData);
              }
            }
          }
        }
      } catch (_) {}
    }, 3000);

    return () => clearInterval(interval);
  }, [isActiveScanUnderProcess, activeScanDetail?.scan_id, activeScanDetail?.id, queryScanId, patientId, authContext?.token]);

  const primaryImpressionHeadline =
    isActiveScanUnderProcess
      ? 'AI scan analysis is currently under process...'
      : (allImpressions[0] ||
         aiOutput?.executive_summary?.[0] ||
         editedImpression ||
         (diagnosticFiles.length > 0 ? (isGeneral ? 'Clinical & laboratory report under evaluation.' : 'Diagnostic imaging study under evaluation.') : 'No active study selected for analysis.'));

  // Critical Red Flags from model (filtering out empty/N/A)
  const criticalRedFlags = useMemo(() => {
    if (Array.isArray(aiOutput?.critical_red_flags) && aiOutput.critical_red_flags.length > 0) {
      return aiOutput.critical_red_flags.filter((rf) => {
        const flagText = typeof rf === 'string' ? rf : (rf.flag || rf.description || '');
        const f = flagText.trim().toLowerCase();
        return f && f !== 'n/a' && f !== 'none' && f !== 'none detected' && f !== 'no red flags';
      });
    }
    return [];
  }, [aiOutput]);

  // Discrepancy Alerts from model (filtering out empty/N/A)
  const discrepancyAlerts = useMemo(() => {
    if (Array.isArray(aiOutput?.discrepancy_alerts) && aiOutput.discrepancy_alerts.length > 0) {
      return aiOutput.discrepancy_alerts.filter((da) => {
        const d = (typeof da === 'string' ? da : (da.discrepancy_detail || da.finding_text || '')).trim().toLowerCase();
        return d && d !== 'n/a' && d !== 'none' && d !== 'no discrepancies';
      });
    }
    return [];
  }, [aiOutput]);

  // Executive Summary bullets from model (filtering out empty/N/A)
  const executiveSummary = useMemo(() => {
    if (Array.isArray(aiOutput?.executive_summary) && aiOutput.executive_summary.length > 0) {
      return aiOutput.executive_summary.filter((x) => {
        const s = String(x || '').trim().toLowerCase();
        return s && s !== 'n/a' && s !== 'none' && s !== 'null';
      });
    }
    return [];
  }, [aiOutput]);

  // Examination Technique & Technical Limitations from model
  const examinationTechnique = aiOutput?.examination_technique || null;
  const technicalLimitations = aiOutput?.technical_limitations || null;
  const imageQuality = aiOutput?.image_quality || null;
  const classificationRationale =
    activeScanDetail?.classification_rationale ||
    aiOutput?.classification_rationale ||
    null;

  // Longitudinal Delta Comparison against prior study
  const comparisonWithPrior = aiOutput?.comparison_with_prior || null;

  // Differential Considerations (filtering out empty/N/A)
  const differentialConsiderations = useMemo(() => {
    if (Array.isArray(aiOutput?.differential_considerations) && aiOutput.differential_considerations.length > 0) {
      return aiOutput.differential_considerations.filter((d) => {
        const s = (typeof d === 'string' ? d : (d.name || d.diagnosis || '')).trim().toLowerCase();
        return s && s !== 'n/a' && s !== 'none' && s !== 'unremarkable';
      });
    }
    return [];
  }, [aiOutput]);

  // Key Measurements / Quantitative Biomarkers (strict filtering of empty/NA)
  const keyBiomarkers = useMemo(() => {
    if (Array.isArray(aiOutput?.key_measurements) && aiOutput.key_measurements.length > 0) {
      return aiOutput.key_measurements
        .map((km) => ({
          parameter: km.parameter || km.name || 'Measurement',
          measuredValue: km.measured_value || km.value_raw || km.value || '',
          referenceInterval: km.reference_interval || km.normal_reference_range || km.normal_range || 'Standard reference',
          status: km.status || (km.is_abnormal ? 'Abnormal' : 'In range'),
          isElevated: km.is_abnormal || String(km.status || '').toLowerCase().includes('elevated') || String(km.status || '').toLowerCase().includes('high'),
        }))
        .filter((bm) => {
          const val = String(bm.measuredValue || '').trim().toLowerCase();
          return val !== '' && val !== 'n/a' && val !== 'none' && val !== 'not measured' && val !== 'unremarkable';
        });
    }
    return [];
  }, [aiOutput]);

  // Systematic findings across organ / laboratory compartments
  const systematicFindings = useMemo(() => {
    const rawList = Array.isArray(aiOutput?.systematic_findings) && aiOutput.systematic_findings.length > 0
      ? aiOutput.systematic_findings.map((sf) => ({
          category: sf.organ_or_region || sf.category || 'Organ',
          observation: sf.observation || sf.status || '',
          status: sf.status || 'Normal',
          source: sf.source_attribution || null,
        }))
      : (Array.isArray(aiOutput?.findings_paragraphs) && aiOutput.findings_paragraphs.length > 0
        ? aiOutput.findings_paragraphs.map((fp, idx) => {
            const parts = fp.text.split(':');
            if (parts.length > 1) {
              return {
                category: parts[0].trim(),
                observation: parts.slice(1).join(':').trim(),
                status: 'Analyzed',
                source: null,
              };
            }
            return {
              category: fp.highlight || `Panel ${idx + 1}`,
              observation: fp.text,
              status: 'Analyzed',
              source: null,
            };
          })
        : []);

    return rawList.filter((item) => {
      const obs = String(item.observation || '').trim().toLowerCase();
      if (!obs || obs === 'n/a' || obs === 'none' || obs === 'not evaluated' || obs === 'not assessed') {
        return false;
      }
      // If general laboratory report, do not show empty radiological chest placeholders
      if (isGeneral) {
        const cat = String(item.category || '').toLowerCase();
        if (cat.includes('airway') || cat.includes('breathing') || cat.includes('cardiac') || cat.includes('diaphragm') || cat.includes('skeleton') || cat.includes('edges')) {
          if (!obs.includes('mg/dl') && !obs.includes('mmol/l') && !obs.includes('g/dl') && !obs.includes('wbc') && !obs.includes('platelet') && !obs.includes('hb')) {
            return false;
          }
        }
      }
      return true;
    });
  }, [aiOutput, isGeneral]);

  // Genuine recommendations from the model (no fake/hardcoded antibiotic fallbacks!)
  const nextStepsList = useMemo(() => {
    if (Array.isArray(aiOutput?.recommended_next_steps) && aiOutput.recommended_next_steps.length > 0) {
      return aiOutput.recommended_next_steps;
    }
    if (aiOutput?.recommendation) {
      return [aiOutput.recommendation];
    }
    return [];
  }, [aiOutput]);

  const legalDisclaimer =
    aiOutput?.legal_disclaimer ||
    "AI-assisted diagnostic observation draft intended exclusively for review by a licensed clinician. Does not constitute a final diagnosis or treatment order.";

  // ── Audit Trail Synchronized from DB (Scan Audit Logs + Encounters) ──
  const allAuditLogs = useMemo(() => {
    const logs = [];

    (liveScans || []).forEach((scan) => {
      (scan.audit_logs || []).forEach((log) => {
        logs.push({
          id: log.id || `audit-${Math.random()}`,
          action: log.action || 'SCAN_PROCESSED',
          actor: log.actor || 'System Ingestion Engine',
          timestamp: log.timestamp || scan.study_date || new Date().toISOString(),
          details: log.details || `Modality: ${scan.modality || 'Imaging'}, Region: ${scan.anatomical_region || 'Study'}`,
          modality: scan.modality,
          region: scan.anatomical_region,
          scanId: scan.scan_id || scan.id,
        });
      });
    });

    (encounters || []).forEach((enc) => {
      logs.push({
        id: enc.id || `enc-${Math.random()}`,
        action: enc.status === 'COMPLETED' ? 'CLINICAL_ENCOUNTER_COMPLETED' : 'CLINICAL_CONSULTATION',
        actor: enc.doctorName || attendingDoctorName,
        timestamp: enc.created_at || enc.date || new Date().toISOString(),
        details: enc.diagnosis ? `Impression: ${enc.diagnosis}` : 'Prescription & clinical assessment recorded',
        modality: 'Encounter',
        region: enc.doctorSpecialty || 'Clinical Care',
      });
    });

    logs.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

    return logs;
  }, [liveScans, encounters, attendingDoctorName, activeScanDetail]);

  // ── Handlers for Prescription & Diagnosis ──
  const handleAddCatalogMed = (med) => {
    if (medications.some((m) => m.name.toLowerCase() === med.name.toLowerCase())) return;
    const newMed = {
      id: `med-${Date.now()}`,
      name: med.name,
      dosage: med.dosage,
      timesPerDay: '2 times a day',
      mealTiming: 'After eating',
      duration: '5 days',
      instructions: 'Take as directed.',
      category: med.category,
      cid: med.cid
    };
    setMedications([...medications, newMed]);
    setPubchemSearchQuery('');
    setIsSearchDropdownOpen(false);
  };

  const handleAddNewCustomMed = (e) => {
    e.preventDefault();
    if (!newMedForm.name || !newMedForm.dosage) return;
    const customMed = {
      id: `med-custom-${Date.now()}`,
      name: newMedForm.name,
      dosage: newMedForm.dosage,
      timesPerDay: newMedForm.timesPerDay,
      mealTiming: newMedForm.mealTiming,
      duration: newMedForm.duration || '',
      instructions: newMedForm.instructions || '',
      category: 'Custom Prescription'
    };
    setMedications([...medications, customMed]);
    setNewMedForm({
      name: '',
      dosage: '',
      timesPerDay: '',
      mealTiming: '',
      duration: '',
      instructions: ''
    });
    setShowAddMedRow(false);
  };

  const handleRemoveMed = (id) => {
    setMedications(medications.filter((m) => m.id !== id));
  };

  const handleUpdateMedTiming = (id, field, value) => {
    setMedications(
      medications.map((m) => (m.id === id ? { ...m, [field]: value } : m))
    );
  };

  const handleRunAiAnalysis = async () => {
    const targetScanId = activeScanDetail?.scan_id || activeScanDetail?.id;
    if (!targetScanId || isRunningAi) return;
    setIsRunningAi(true);
    setAiAnalysisError(null);
    const activeToken = authContext?.token || localStorage.getItem('medai_auth_token');
    try {
      const resp = await fetch(`${API_BASE}/api/v1/radiology/${encodeURIComponent(targetScanId)}/analyze`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(activeToken ? { Authorization: `Bearer ${activeToken}` } : {}),
        },
        body: JSON.stringify({}),
      });
      if (!resp.ok) {
        let detail = `AI analysis failed (HTTP ${resp.status})`;
        try {
          const errBody = await resp.json();
          if (errBody?.detail) detail = errBody.detail;
        } catch (_) {}
        setAiAnalysisError(
          resp.status === 503
            ? `AI Service Unavailable (503): ${detail}`
            : detail
        );
        return;
      }
      const updatedScan = await resp.json();
      setActiveScanDetail(updatedScan);
      setLiveScans((prev) =>
        Array.isArray(prev)
          ? prev.map((s) => ((s.scan_id || s.id) === (updatedScan.scan_id || updatedScan.id) ? updatedScan : s))
          : [updatedScan]
      );
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('medai_audit_trail_updated', { detail: { patientId } }));
      }
    } catch (err) {
      setAiAnalysisError(err?.message || 'Unable to reach AI diagnostic service.');
    } finally {
      setIsRunningAi(false);
    }
  };

  const handleSaveReportEdits = async () => {
    setIsEditingDiagnosis(false);
    const token = authContext?.token || localStorage.getItem('medai_auth_token');
    const targetScanId = activeScanDetail?.scan_id || activeScanDetail?.id;
    if (targetScanId) {
      try {
        await fetch(`${API_BASE}/api/v1/radiology/${encodeURIComponent(targetScanId)}/report-audit`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            doctor_name: attendingDoctorName,
            impression: editedImpression,
            findings: editedFindings,
            notes: doctorNotes,
            report_snapshot: {
              impression: editedImpression,
              impression_list: allImpressions,
              summary: executiveSummary,
              executive_summary: executiveSummary,
              findings: editedFindings,
              systematic_findings: systematicFindings,
              critical_red_flags: criticalRedFlags,
              discrepancy_alerts: discrepancyAlerts,
              differential_considerations: differentialConsiderations,
              recommendations: nextStepsList,
              confidence: confidenceScore !== null ? confidenceScore / 100 : null,
              modality: activeScanDetail?.modality || 'Imaging',
              region: activeScanDetail?.anatomical_region || 'Study',
            },
          }),
        });
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('medai_audit_trail_updated', { detail: { patientId } }));
        }
      } catch (e) {
        console.warn('Report audit save warning:', e);
      }
    }
  };

  const handleCompleteDiagnosis = async () => {
    setIsDiagnosisCompleted(true);
    clearDiagnoseDraft(patientId);
    const prescriptionData = {
      id: `RX-${Date.now().toString().slice(-6)}`,
      patientId: patientId,
      patientName: patientName,
      doctorName: attendingDoctorName,
      doctor_id: currentDoctor?.id || null,
      date: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
      created_at: new Date().toISOString(),
      aiImpression: editedImpression,
      diagnosis: editedImpression,
      doctorNotes: doctorNotes,
      medications: medications,
      next_visit_date: nextVisitDate || null,
      status: 'COMPLETED',
    };

    savePatientPrescription(patientId, prescriptionData);

    const token = authContext?.token || localStorage.getItem('medai_auth_token');

    // Assemble full audit trail package for this visit
    const scansSnapshot = (liveScans || []).map((s) => ({
      id: s.id || s.scan_id,
      scan_id: s.id || s.scan_id,
      modality: s.modality || activeScanDetail?.modality || 'X-Ray',
      anatomical_region: s.anatomical_region || activeScanDetail?.anatomical_region || 'Thorax / Chest',
      clinical_indication: s.clinical_indication || patientIndication || null,
      study_date: s.study_date || new Date().toISOString(),
      preview_url: s.preview_url || (s.preview_image_path ? `/storage/radiology_vault/${s.preview_image_path}` : null),
      enhanced_url: s.enhanced_url || (s.enhanced_file_path ? `/storage/radiology_vault/${s.enhanced_file_path}` : null),
      report_pdf_url: s.report_pdf_url || (s.report_pdf_path ? `/storage/radiology_vault/${s.report_pdf_path}` : null),
    }));

    const reportsSnapshot = (diagnosticFiles || [])
      .filter((f) => f.type === 'pdf')
      .map((f) => ({
        title: f.title || 'Diagnostic Report.pdf',
        pdf_url: f.url,
        modality: activeScanDetail?.modality || 'Imaging',
        study_date: activeScanDetail?.study_date || new Date().toISOString(),
      }));

    const aiReportSnapshot = {
      patientId: patientId,
      studyDate: activeScanDetail?.study_date || new Date().toISOString(),
      modality: activeScanDetail?.modality || 'Imaging',
      region: activeScanDetail?.anatomical_region || 'Study',
      impression: editedImpression || primaryImpressionHeadline,
      impression_list: allImpressions,
      summary: executiveSummary,
      executive_summary: executiveSummary,
      systematic_findings: systematicFindings,
      findings: editedFindings || systematicFindings,
      critical_red_flags: criticalRedFlags,
      discrepancy_alerts: discrepancyAlerts,
      differential_considerations: differentialConsiderations,
      recommendations: nextStepsList,
      confidence: confidenceScore !== null ? confidenceScore / 100 : null,
      generated_at: new Date().toISOString(),
    };

    try {
      await fetch(`${API_BASE}/api/v1/patients/${encodeURIComponent(patientId)}/prescriptions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          doctor_notes: doctorNotes,
          diagnosis: editedImpression,
          department: activeDepartment,
          doctor_id: currentDoctor?.id || null,
          doctor_name: attendingDoctorName,
          doctor_specialty: currentDoctor?.specialty || activeDepartment,
          medications: medications,
          next_visit_date: nextVisitDate || null,
          ai_report: aiReportSnapshot,
          scans: scansSnapshot,
          reports: reportsSnapshot,
        }),
      });
    } catch (err) {
      console.warn('Backend encounter save warning:', err);
    }

    try {
      await fetch(`${API_BASE}/api/v1/reception/status`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          patient_id: patientId,
          admission_status: 'COMPLETED',
          clinical_notes: doctorNotes,
        }),
      });
    } catch (_) {}

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('medai_prescription_updated'));
      window.dispatchEvent(new CustomEvent('medai_queue_updated'));
      window.dispatchEvent(new CustomEvent('medai_audit_trail_updated', { detail: { patientId } }));
    }

    setTimeout(() => setIsDiagnosisCompleted(false), 3000);
  };

  // ── Handlers for Audit Trail Slide-Over Drawer Action Buttons ──
  const handleDrawerOpenPrescription = (v) => {
    const medsList = v.medications || v.prescriptions || [];
    setSelectedPrescriptionForPrint({
      id: v.id,
      patientId: patientId,
      patientName: patientName,
      doctorName: v.doctor?.name || v.doctor_name || attendingDoctorName,
      doctorSpecialty: v.doctor?.specialty || v.doctor_specialty || attendingSpecialty,
      licenseNumber: 'MD-84920-CA',
      date: v.visit_date ? new Date(v.visit_date).toLocaleDateString() : 'Today',
      created_at: v.created_at || v.visit_date,
      status: v.status || 'COMPLETED',
      aiImpression: v.diagnosis || '',
      diagnosis: v.diagnosis || '',
      doctorNotes: v.doctor_notes || '',
      medications: medsList,
    });
    setIsPrintModalOpen(true);
  };

  const handlePrintCurrentPrescription = () => {
    setSelectedPrescriptionForPrint({
      id: `RX-DRAFT-${Date.now().toString().slice(-6)}`,
      patientId,
      patientName,
      age: patientAge,
      gender: patientGender,
      bloodGroup: patientBloodGroup,
      blood_group: patientBloodGroup,
      allergies: patientAllergies,
      vitals: effectivePatient?.vitals || null,
      doctorName: attendingDoctorName,
      doctorSpecialty: attendingSpecialty,
      licenseNumber: currentDoctor?.license_number || currentDoctor?.licenseNumber,
      date: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
      diagnosis: editedImpression,
      doctorNotes,
      medications,
      next_visit_date: nextVisitDate || null,
    });
    setIsPrintModalOpen(true);
  };

  const handleDrawerOpenScans = (v, scan) => {
    const rawScans = v?.scans || v?.uploaded_scans || [];
    const isPdfItem = (s) => {
      if (!s) return false;
      if (s.is_pdf_only || s.file_metadata?.is_pdf_only) return true;
      const sp = String(s.scan_file_path || s.file_path || s.url || '').toLowerCase();
      const pp = String(s.preview_url || s.preview_image_path || '').toLowerCase();
      const rp = String(s.report_pdf_url || s.report_pdf_path || s.pdf_url || '').toLowerCase();
      if (sp.endsWith('.pdf') || pp.endsWith('.pdf')) return true;
      if (rp && !pp && !sp) return true;
      if (rp && (!s.preview_url && !s.preview_image_path)) return true;
      return false;
    };

    const targetScan = scan || rawScans[0];
    if (targetScan && isPdfItem(targetScan)) {
      handleDrawerOpenReports(v, {
        pdf_url: targetScan.report_pdf_url || targetScan.report_pdf_path || targetScan.pdf_url || targetScan.scan_file_path || targetScan.preview_url,
        title: targetScan.report_pdf_name || targetScan.report_name || targetScan.title || targetScan.name || 'Diagnostic Laboratory Report.pdf',
      });
      return;
    }

    const visitScans = rawScans.filter((s) => !isPdfItem(s));
    if (targetScan) {
      const resolvedImg = resolveMediaUrl(
        targetScan.preview_url ||
        targetScan.preview_image_path ||
        targetScan.file_path ||
        targetScan.url ||
        targetScan.imageSrc
      ) || chestXRaySample;

      const formattedScans = (visitScans.length > 0 ? visitScans : [targetScan]).map((s, idx) => {
        const sImg = resolveMediaUrl(
          s.preview_url ||
          s.preview_image_path ||
          s.file_path ||
          s.url ||
          s.imageSrc
        ) || chestXRaySample;
        return {
          id: s.id || s.scan_id || `visit-scan-${idx}`,
          fileName: `${s.modality || 'Imaging'} · ${s.anatomical_region || 'Study'}`,
          label: `${s.modality || 'Imaging'} · ${s.anatomical_region || 'Study'}`,
          title: `${s.modality || 'Imaging'} · ${s.anatomical_region || 'Study'}`,
          subtitle: s.clinical_indication || 'Clinical Study',
          url: sImg,
          imageSrc: sImg,
          preview_url: sImg,
          enhancedSrc: resolveMediaUrl(s.enhanced_url || s.enhanced_file_path || s.enhancedSrc),
          modality: s.modality || 'X-Ray',
          region: s.anatomical_region || 'Chest',
          patientName: v?.patient?.full_name || v?.patient_name || patientName,
          patientId: v?.patient_id || patientId,
        };
      });

      const clickedIndex = formattedScans.findIndex(
        (s) => s.id === (targetScan.id || targetScan.scan_id)
      );
      const chosenIdx = clickedIndex >= 0 ? clickedIndex : 0;

      setCustomModalScans(formattedScans);
      setSelectedScanForModal(formattedScans[chosenIdx]);
      setActiveScanModalIndex(chosenIdx);
      setSeriesSlices([]);
      setShowScanModal(true);
    }
  };

  const handleDrawerOpenReports = (v, report) => {
    const candidateReports = v?.reports || v?.uploaded_reports || [];
    const targetReport = report || candidateReports[0] || (v?.scans && v.scans.find(s => s.report_pdf_url || s.pdf_url));
    const rawPdf = targetReport?.pdf_url || targetReport?.url || targetReport?.report_pdf_url || (v?.scans && v.scans.find(s => s.report_pdf_url)?.report_pdf_url);
    const pdfUrl = resolveMediaUrl(rawPdf);
    setSelectedPdfForModal({
      title: targetReport?.title || targetReport?.name || `Clinical_Report_${patientId}.pdf`,
      url: pdfUrl || null,
      report: targetReport,
      study: {
        ...targetReport,
        patientName: patientName,
        patientId: patientId,
        studyDate: targetReport?.study_date || targetReport?.date || v?.visit_date,
        clinicalIndication: targetReport?.clinical_indication || v?.diagnosis,
        impressionList: v?.ai_report?.impression_list || (v?.ai_report?.impression ? [{ text: v.ai_report.impression }] : []),
        findingsParagraphs: v?.ai_report?.systematic_findings || v?.ai_report?.summary || [],
        recommendations: v?.ai_report?.recommendations || [],
        extractedReportText: targetReport?.extracted_report_text || v?.ai_report || {},
      },
    });
    setShowPdfModal(true);
  };

  const handleDrawerOpenAiReport = (v) => {
    if (v.ai_report && Object.keys(v.ai_report).length > 0) {
      if (v.ai_report.impression) {
        setEditedImpression(v.ai_report.impression);
      }
      setActiveMiddleTab('report');
      setIsAuditDrawerOpen(false);
    }
  };

  // Study Context for ReportChatPanel and ScanViewerModal
  const activeScanIdKey = activeScanDetail?.scan_id || activeScanDetail?.id || null;
  const activeScanMedia =
    (activeScanIdKey && imageScansForModal.find((s) => s.id === activeScanIdKey)) ||
    imageScansForModal[activeScanModalIndex] ||
    imageScansForModal[0] ||
    null;

  const rawActiveImg = resolveMediaUrl(activeScanDetail?.preview_url || activeScanDetail?.preview_image_path) || activeScanMedia?.imageSrc || diagnosticFiles.find((f) => f.type === 'image')?.url || null;
  const rawActivePdfUrl = resolveMediaUrl(activeScanDetail?.report_pdf_url || activeScanDetail?.report_pdf_path) || diagnosticFiles.find((f) => f.type === 'pdf')?.url || null;

  const activeStudyContext = {
    id: activeScanDetail?.scan_id || activeScanDetail?.id || patientId,
    patientId: patientId,
    patientName: patientName,
    age: patientAge,
    gender: patientGender,
    reportType: activeScanDetail?.report_type || activeScanDetail?.file_metadata?.report_type || 'Radiology',
    reportSubtype: activeScanDetail?.report_subtype || activeScanDetail?.modality || 'X-Ray',
    modality: activeScanDetail?.modality || 'XR',
    anatomicalRegion: activeScanDetail?.anatomical_region || 'Thorax / Chest',
    studyDate: activeScanDetail?.study_date
      ? (parseUtcDate(activeScanDetail.study_date) || new Date(activeScanDetail.study_date)).toLocaleDateString()
      : 'Today',
    doctorName: attendingDoctorName,
    clinicalIndication: patientIndication,
    clinical_notes:
      effectivePatient?.clinical_notes ||
      (patientAllergies.length > 0
        ? `Patient presented with ${patientIndication}. Known allergy to ${patientAllergies.join(', ')}.`
        : `Patient presented with ${patientIndication}. No known drug allergies (NKDA).`),
    allergies: patientAllergies,
    dob: patientDob,
    imageSrc: rawActiveImg || (!rawActivePdfUrl ? chestXRaySample : null),
    enhancedSrc:
      resolveMediaUrl(activeScanDetail?.enhanced_url || activeScanDetail?.enhanced_file_path) ||
      activeScanMedia?.enhancedSrc ||
      null,
    preview_url: rawActiveImg || (!rawActivePdfUrl ? chestXRaySample : null),
    reportPdfUrl: rawActivePdfUrl,
    report_pdf_url: rawActivePdfUrl,
    extractedReportText: activeScanDetail?.extracted_report_text || null,
    extracted_report_text: activeScanDetail?.extracted_report_text || null,
    file_metadata: activeScanDetail?.file_metadata || null,
    systematicFindings: systematicFindings,
    measurements: aiOutput?.key_measurements || [],
    findingsParagraphs: systematicFindings.map((sf) => ({ text: `${sf.category}: ${sf.observation}` })),
    impressionList: allImpressions.length > 0 ? allImpressions.map((txt) => ({ text: txt })) : [{ text: editedImpression }],
    recommendation: nextStepsList.join(' '),
  };

  const filteredMeds = availableDrugCatalog.filter((m) =>
    m.name.toLowerCase().includes(pubchemSearchQuery.toLowerCase())
  );

  const navTabs = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'patients', label: 'Patients', icon: Users },
    { id: 'scans', label: 'Workspace', icon: ScanLine },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  return (
    <div className={`flex flex-col font-sans overflow-hidden transition-colors duration-200 ${
      showHeader
        ? isDarkMode
          ? 'h-screen w-screen bg-[#0C0F18] text-[#EBEFF5]'
          : 'h-screen w-screen bg-[#EBEFF5] text-[#16233B]'
        : isDarkMode
        ? 'h-full w-full flex-1 text-[#EBEFF5]'
        : 'h-full w-full flex-1 text-[#16233B]'
    }`}>
      {/* ══════════════════════════════════════════════════════════════
          1. TOP APP HEADER (GMS Design System Spec §9 - Standalone only)
          ══════════════════════════════════════════════════════════════ */}
      {showHeader && (
        <header
          className={`relative shrink-0 w-full px-4 sm:px-6 py-2.5 backdrop-blur-md border-b flex items-center justify-between z-30 gap-3 shadow-[0_1px_2px_rgba(30,50,90,0.04)] ${
            isDarkMode
              ? 'bg-[#141924]/85 border-[#272C3A] text-[#EBEFF5]'
              : 'bg-[#EBEFF5]/80 border-[#DCE2EA] text-[#16233B]'
          }`}
        >
          {/* Left: Brand Tile & Organization */}
          <div
            onClick={() => navigate('/dashboard')}
            className="flex items-center gap-2.5 cursor-pointer min-w-0 shrink-0 z-10"
            title="Return to Dashboard"
          >
            <AppLogo showText={true} />
          </div>

          {/* Centre: Primary Navigation Pill (Spec §9: glass, rounded-full, active = strong) */}
          <div className="absolute left-1/2 -translate-x-1/2 hidden md:flex items-center justify-center">
            <nav
              className={`flex items-center p-1 rounded-full border shadow-2xs gap-1 transition-colors ${
                isDarkMode ? 'bg-[#181F2E] border-[#2E3B52]' : 'bg-white border-[#E2E8F0]'
              }`}
              aria-label="primary navigation"
            >
              {navTabs.map((tab) => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(tab.id);
                      if (onNavigate) onNavigate(tab.id);
                      else navigate(`/${tab.id === 'scans' ? 'radiology' : tab.id}`);
                    }}
                    className={`flex items-center gap-1.5 px-3.5 py-1 text-xs rounded-full transition-all cursor-pointer ${
                      isActive
                        ? 'bg-[#1D3463] text-white shadow-xs font-semibold'
                        : isDarkMode
                        ? 'text-[#95A0B1] hover:text-[#EBEFF5] hover:bg-white/10 font-medium'
                        : 'text-[#637188] hover:text-[#16233B] hover:bg-white/60 font-medium'
                    }`}
                  >
                    <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-white' : isDarkMode ? 'text-[#95A0B1]' : 'text-[#637188]'}`} />
                    <span className="capitalize">{tab.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Right: Quick actions, Theme & Doctor Badge */}
          <div className="flex items-center gap-2 sm:gap-3 z-10">
            {/* Theme Toggle */}
            <button
              type="button"
              onClick={toggleDarkMode}
              title={isDarkMode ? 'Switch to Light Theme' : 'Switch to Dark Mode'}
              className={`w-8 h-8 rounded-full border flex items-center justify-center transition-colors cursor-pointer shadow-xs ${
                isDarkMode
                  ? 'bg-[#161B27] border-[#272C3A] text-[#EB8D0A]'
                  : 'bg-white/90 border-[#DCE2EA] text-[#637188] hover:text-[#16233B]'
              }`}
            >
              {isDarkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {/* Doctor Profile Badge (Spec §11.8 / §3.5) */}
            <div
              className="flex items-center gap-2 cursor-pointer pl-1"
              onClick={() => navigate('/settings')}
              title={`${attendingDoctorName} • ${attendingSpecialty}`}
            >
              <div className="relative">
                <div className="w-8 h-8 rounded-full bg-[#1D3463] text-white text-[11px] font-bold flex items-center justify-center shadow-xs border-2 border-white">
                  {attendingDoctorName.split(' ').map((n) => n[0]).slice(0, 2).join('') || 'DR'}
                </div>
                <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-white bg-[#246BFD]" />
              </div>
              <div className="hidden lg:flex flex-col text-left">
                <span className={`text-xs font-semibold leading-tight ${isDarkMode ? 'text-[#EBEFF5]' : 'text-[#16233B]'}`}>
                  {attendingDoctorName}
                </span>
                <span className="text-[10px] text-[#637188]">{attendingSpecialty}</span>
              </div>
            </div>
          </div>
        </header>
      )}

      {/* ══════════════════════════════════════════════════════════════
          2. WORKSPACE BODY: FULL SCREEN (100% WIDTH & HEIGHT)
          ══════════════════════════════════════════════════════════════ */}
      <div className="flex-1 relative overflow-hidden w-full h-full flex flex-col min-h-0">
        {isLoadingDb ? (
          <ReportScannerSkeleton isDarkMode={isDarkMode} showHeader={showHeader} />
        ) : !hasSelectedPatient ? (
          <NoPatientSelectedView
            isDarkMode={isDarkMode}
            onBrowsePatients={() => {
              if (onNavigate) {
                onNavigate('patients');
              } else {
                navigate('/patients');
              }
            }}
            onUploadStudy={() => setShowUploadModal(true)}
          />
        ) : (
          /* ── MAIN WORKSPACE GRID: FULL-HEIGHT REPORT + RIGHT PANEL ── */
          <div className="grid grid-cols-1 lg:grid-cols-12 flex-1 min-h-0 overflow-hidden">
            
            {/* ══════════════════════════════════════════════════════════════
                MAIN PANEL (8 Cols): FULL CLINICAL AI REPORT / PRESCRIPTION SYSTEM
                ══════════════════════════════════════════════════════════════ */}
            <div className={`lg:col-span-8 xl:col-span-8 2xl:col-span-8 flex flex-col overflow-hidden h-full min-h-0 border-r ${
              isDarkMode ? 'bg-[#111827] border-[#1F2937]' : 'bg-white border-[#E2E8F0]'
            }`}>
              
              {/* Report & Prescription Header Bar */}
              <div className={`px-6 py-3.5 border-b flex items-center justify-between gap-3 shrink-0 ${
                isDarkMode ? 'bg-[#111827] border-[#1F2937]' : 'bg-white border-[#E2E8F0]'
              }`}>
                <div className="flex items-center gap-3 min-w-0">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className={`text-[17px] font-bold tracking-tight truncate ${
                        isDarkMode ? 'text-white' : 'text-[#16233B]'
                      }`}>
                        {activeMiddleTab === 'rx'
                          ? 'Clinical Prescription'
                          : 'Diagnostic AI Synthesis Report'}
                      </h3>
                    </div>
                  </div>
                </div>

                {/* Sub-tab pills (Report vs Rx) */}
                <div className="flex items-center gap-2 shrink-0">
                  {activeMiddleTab === 'report' && (
                    <div className="flex items-center gap-1.5">
                      {activeScanDetail && (
                        <button
                          type="button"
                          id="btn-run-ai-analysis"
                          onClick={handleRunAiAnalysis}
                          disabled={isRunningAi}
                          className={`px-3 py-1 text-xs font-semibold rounded-lg border transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                            isDarkMode
                              ? 'bg-[#192643] text-[#88ACFC] border-[#2E3B52] hover:bg-[#203054]'
                              : 'bg-[#E7EEFE] text-[#154CC1] border-[#246BFD]/30 hover:bg-[#d8e6fd]'
                          }`}
                          title="Run AI Diagnostic Analysis on active study"
                        >
                          <Sparkles className={`w-3.5 h-3.5 ${isRunningAi ? 'animate-spin' : ''}`} />
                          <span>{isRunningAi ? 'Analyzing...' : 'Run AI Analysis'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          if (isEditingDiagnosis) {
                            handleSaveReportEdits();
                          } else {
                            setIsEditingDiagnosis(true);
                          }
                        }}
                        className={`px-3 py-1 text-xs font-semibold rounded-lg border transition-all flex items-center gap-1.5 cursor-pointer ${
                          isEditingDiagnosis
                            ? 'bg-[#E7EEFE] text-[#154CC1] border-[#246BFD]/40'
                            : isDarkMode
                            ? 'bg-[#181F2E] text-[#94A3B8] hover:text-white border-[#2E3B52]'
                            : 'bg-white text-[#64748B] hover:text-[#16233B] border-[#DCE2EA] shadow-2xs'
                        }`}
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>{isEditingDiagnosis ? 'Save edits' : 'Edit report'}</span>
                      </button>
                    </div>
                  )}

                  <div className={`flex items-center p-0.5 rounded-lg border text-xs ${
                    isDarkMode ? 'bg-[#181F2E] border-[#2E3B52]' : 'bg-[#F1F5F9] border-[#DCE2EA]'
                  }`}>
                    <button
                      type="button"
                      onClick={() => setActiveMiddleTab('report')}
                      className={`px-3 py-1 rounded-md font-medium transition-all cursor-pointer flex items-center gap-1.5 ${
                        activeMiddleTab === 'report'
                          ? 'bg-[#1D3463] text-white shadow-xs font-semibold'
                          : isDarkMode ? 'text-[#94A3B8] hover:text-white' : 'text-[#64748B] hover:text-[#16233B]'
                      }`}
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Report</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveMiddleTab('rx')}
                      className={`px-3 py-1 rounded-md font-medium transition-all cursor-pointer flex items-center gap-1.5 ${
                        activeMiddleTab === 'rx'
                          ? 'bg-[#1D3463] text-white shadow-xs font-semibold'
                          : isDarkMode ? 'text-[#94A3B8] hover:text-white' : 'text-[#64748B] hover:text-[#16233B]'
                      }`}
                    >
                      <Pill className="w-3.5 h-3.5" />
                      <span>Prescriptions</span>
                      {medications.length > 0 && (
                        <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                          activeMiddleTab === 'rx' ? 'bg-white/20 text-white' : 'bg-[#246BFD] text-white'
                        }`}>
                          {medications.length}
                        </span>
                      )}
                    </button>
                  </div>
                </div>
              </div>

              {/* Scrollable Workspace Content */}
              <div className={`flex-1 min-h-0 text-xs leading-relaxed ${
                activeMiddleTab === 'rx'
                  ? 'overflow-hidden flex flex-col p-3 sm:p-4'
                  : 'overflow-y-auto px-6 py-5'
              } ${
                isDarkMode ? 'bg-[#111827] text-[#EBEFF5]' : 'bg-white text-[#16233B]'
              }`}>
                {activeMiddleTab === 'report' ? (
                  /* ── TAB 1: SIMPLIFIED, HIGH-READABILITY CLINICAL REPORT ── */
                  <div className={`space-y-5 ${isDarkMode ? 'text-[#EBEFF5]' : 'text-[#16233B]'}`}>

                    {/* Notice when scan analysis is currently under process or errored (simple, plain - no unnecessary boxes) */}
                    {aiAnalysisError && (
                      <div id="ai-service-error-banner" className="flex items-center justify-between gap-2 py-2 text-xs text-[#AD1F1F] dark:text-[#F87171] font-medium border-b border-[#E13333]/20 pb-2.5">
                        <span className="flex items-center gap-2">
                          <AlertCircle className="w-4 h-4 shrink-0" />
                          <span>{aiAnalysisError}</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => setAiAnalysisError(null)}
                          className="text-[11px] opacity-70 hover:opacity-100 cursor-pointer"
                        >
                          Dismiss
                        </button>
                      </div>
                    )}
                    {isActiveScanUnderProcess && (
                      <div className="flex items-center gap-2 py-2 text-xs text-amber-600 dark:text-amber-400 font-medium border-b border-amber-500/20 pb-2.5">
                        <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse shrink-0" />
                        <span>Scan is currently under process. Multimodal AI findings will appear automatically once analysis completes.</span>
                      </div>
                    )}

                    {/* 1. CRITICAL RED FLAGS (Only if emergency alert exists) */}
                    {criticalRedFlags.length > 0 && (
                      <div className="border-l-2 border-[#E13333] pl-3.5 py-2 space-y-1.5 bg-[#FDEAEA]/30 dark:bg-[#3D1418]/20 rounded-r-md">
                        <div className="flex items-center gap-2">
                          <ShieldAlert className="w-4 h-4 shrink-0 text-[#E13333] dark:text-[#FF6B6B]" />
                          <h4 className="font-semibold text-xs text-[#AD1F1F] dark:text-[#F87171]">
                            Critical alert ({criticalRedFlags.length})
                          </h4>
                        </div>
                        <div className="space-y-1 text-xs">
                          {criticalRedFlags.map((flag, idx) => {
                            const flagText = typeof flag === 'string' ? flag : (flag.flag || flag.description || flag.finding || JSON.stringify(flag));
                            const severity = flag.severity || 'CRITICAL';
                            const action = flag.recommended_action || flag.action || null;
                            return (
                              <div key={idx} className="leading-relaxed">
                                <span className="font-bold text-[10.5px] text-[#AD1F1F] dark:text-[#FFA3A3]">
                                  [{severity}]
                                </span>{' '}
                                <span className="font-medium text-[#AD1F1F] dark:text-[#FCA5A5]">{flagText}</span>
                                {action && (
                                  <p className="mt-0.5 text-[11px] text-[#AD1F1F]/80 dark:text-[#FCA5A5]/80">
                                    <strong>Action:</strong> {action}
                                  </p>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* 2. DISCREPANCY & CONTRADICTION ALERTS (Only if present) */}
                    {discrepancyAlerts.length > 0 && (
                      <div className="border-l-2 border-amber-500 pl-3.5 py-2 space-y-1 bg-amber-50/40 dark:bg-amber-950/20 rounded-r-md">
                        <div className="flex items-center gap-2">
                          <AlertTriangle className="w-4 h-4 shrink-0 text-[#EB8D0A]" />
                          <h4 className="font-semibold text-xs text-amber-800 dark:text-amber-300">
                            Clinical discrepancy detected
                          </h4>
                        </div>
                        <div className="space-y-1 text-xs text-amber-900 dark:text-amber-200">
                          {discrepancyAlerts.map((disc, idx) => (
                            <div key={idx} className="leading-relaxed">
                              {typeof disc === 'string' ? (
                                <p>• {disc}</p>
                              ) : (
                                <p className="font-medium">• {disc.description || disc.detail || disc.finding}</p>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* 4. PRIMARY CLINICAL IMPRESSIONS */}
                    <div className={`pb-4 border-b ${isDarkMode ? 'border-[#1F2937]' : 'border-[#F1F5F9]'}`}>
                      <div className="flex items-center justify-between gap-3 mb-2.5">
                        <span className="text-label text-xs font-semibold opacity-80">
                          Diagnostic impression
                        </span>
                        <div className="flex items-center gap-2">
                          {confidenceScore !== null && (
                            <span className={`text-[10.5px] font-mono font-semibold px-2 py-0.5 rounded-full border ${
                              confidenceScore >= 85
                                ? 'bg-[#E3F7ED] text-[#147145] border-[#249E65]/30'
                                : 'bg-[#FFF4DB] text-[#974D0C] border-[#EB8D0A]/30'
                            }`}>
                              {confidenceScore}% Confidence
                            </span>
                          )}
                          <span className={`text-[10.5px] font-medium px-2 py-0.5 rounded-full flex items-center gap-1 border ${
                            isDarkMode
                              ? 'text-[#FFD79D] bg-[#38280D] border-[#8C5E14]/40'
                              : 'text-[#974D0C] bg-[#FFF4DB] border-[#EB8D0A]/20'
                          }`}>
                            <AlertCircle className="w-3 h-3 text-[#EB8D0A]" />
                            Review Required
                          </span>
                        </div>
                      </div>

                      {isEditingDiagnosis ? (
                        <textarea
                          value={editedImpression}
                          onChange={(e) => setEditedImpression(e.target.value)}
                          rows={4}
                          className={`w-full p-3 text-xs rounded-lg focus:outline-none focus:ring-2 focus:ring-[#246BFD]/30 border leading-relaxed font-sans ${
                            isDarkMode
                              ? 'bg-[#121620] border-[#31394D] text-[#EBEFF5]'
                              : 'bg-white border-[#D0D8E1] text-[#16233B]'
                          }`}
                        />
                      ) : (
                        <div className="space-y-1.5">
                          {allImpressions.map((imp, idx) => (
                            <div
                              key={idx}
                              className="py-1"
                            >
                              <h4 className={`text-sm font-semibold leading-relaxed ${
                                idx === 0
                                  ? isDarkMode ? 'text-white' : 'text-[#16233B]'
                                  : isDarkMode ? 'text-[#DDE4EE]' : 'text-[#2D3748]'
                              }`}>
                                {imp}
                              </h4>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* 4.5. QUANTITATIVE MEASUREMENTS & LABORATORY BIOMARKERS TABLE */}
                    {keyBiomarkers.length > 0 && (
                      <div className="space-y-2 py-2">
                        <div className="flex items-center justify-between pb-1">
                          <h4 className="text-label text-xs font-semibold opacity-80">
                            {isGeneral ? 'Laboratory biomarkers & quantitative test results' : 'Quantitative measurements'} ({keyBiomarkers.length})
                          </h4>
                        </div>
                        <div className={`border rounded-lg overflow-hidden text-xs ${isDarkMode ? 'border-[#1F2937]' : 'border-[#F1F5F9]'}`}>
                          <table className="w-full text-left divide-y divide-[#E2E8F0] dark:divide-[#1F2937]">
                            <thead className={isDarkMode ? 'bg-[#181F2E] text-[#94A3B8]' : 'bg-[#F8FAFC] text-[#475569]'}>
                              <tr>
                                <th className="px-3 py-2 font-semibold">Parameter / Test</th>
                                <th className="px-3 py-2 font-semibold">Value</th>
                                <th className="px-3 py-2 font-semibold">Reference Range</th>
                                <th className="px-3 py-2 font-semibold text-right">Status</th>
                              </tr>
                            </thead>
                            <tbody className={`divide-y ${isDarkMode ? 'divide-[#1F2937] bg-[#111827]' : 'divide-[#F1F5F9] bg-white'}`}>
                              {keyBiomarkers.map((bm, bIdx) => (
                                <tr key={bIdx} className={bm.isElevated ? (isDarkMode ? 'bg-red-950/20' : 'bg-red-50/50') : ''}>
                                  <td className="px-3 py-2 font-medium">{bm.parameter}</td>
                                  <td className={`px-3 py-2 font-mono font-bold ${bm.isElevated ? 'text-[#E13333] dark:text-[#FF6B6B]' : ''}`}>{bm.measuredValue}</td>
                                  <td className="px-3 py-2 opacity-80 font-mono text-[11px]">{bm.referenceInterval}</td>
                                  <td className="px-3 py-2 text-right">
                                    <span className={`inline-flex px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                      bm.isElevated
                                        ? 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300'
                                        : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                                    }`}>
                                      {bm.status}
                                    </span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    {/* 5. SYSTEMATIC FINDINGS */}
                    {systematicFindings.length > 0 && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between pb-1">
                          <h4 className="text-label text-xs font-semibold opacity-80">
                            {isGeneral ? 'Laboratory & clinical panel findings' : 'Findings by region'} ({systematicFindings.length})
                          </h4>
                          {isEditingDiagnosis && (
                            <button
                              type="button"
                              onClick={() => {
                                const defaultFindingsStr = systematicFindings.map((sf) => `${sf.category}: ${sf.observation}`).join('\n\n');
                                setEditedFindings(defaultFindingsStr);
                              }}
                              className="text-[10.5px] opacity-70 hover:opacity-100 flex items-center gap-1 cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Reset</span>
                            </button>
                          )}
                        </div>

                        {isEditingDiagnosis ? (
                          <textarea
                            value={editedFindings}
                            onChange={(e) => setEditedFindings(e.target.value)}
                            rows={5}
                            className={`w-full p-3 text-xs rounded-lg focus:outline-none focus:ring-2 focus:ring-[#246BFD]/30 border leading-relaxed font-sans ${
                              isDarkMode
                                ? 'bg-[#121620] border-[#31394D] text-[#EBEFF5]'
                                : 'bg-white border-[#D0D8E1] text-[#16233B]'
                            }`}
                          />
                        ) : (
                          <div className={`divide-y text-xs ${
                            isDarkMode ? 'divide-[#1F2937]' : 'divide-[#F1F5F9]'
                          }`}>
                            {systematicFindings.map((item, idx) => (
                              <div key={idx} className="py-2.5 flex items-start gap-4">
                                <div className="w-36 shrink-0">
                                  <span className={`font-semibold block text-xs ${isDarkMode ? 'text-white' : 'text-[#16233B]'}`}>
                                    {item.category}
                                  </span>
                                </div>
                                <div className="flex-1 opacity-90 leading-relaxed text-xs text-[#475569] dark:text-[#94A3B8]">
                                  {item.observation}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* 6. DIFFERENTIAL CONSIDERATIONS (If any) */}
                    {differentialConsiderations.length > 0 && (
                      <div className="space-y-2 py-2">
                        <h4 className="text-label text-xs font-semibold opacity-80">
                          Differential considerations ({differentialConsiderations.length})
                        </h4>
                        <div className="flex flex-wrap gap-1.5">
                          {differentialConsiderations.map((item, dIdx) => {
                            const label = typeof item === 'string' ? item : item.name || item.diagnosis || JSON.stringify(item);
                            const prob = item.probability || item.likelihood || null;
                            return (
                              <div
                                key={dIdx}
                                className={`px-2.5 py-1 rounded-md text-xs flex items-center gap-1.5 ${
                                  isDarkMode
                                    ? 'bg-[#1C2333] text-[#D7E2F2]'
                                    : 'bg-[#F1F5F9] text-[#24292F]'
                                }`}
                              >
                                <span className="font-medium">{label}</span>
                                {prob && (
                                  <span className="text-[10px] font-mono px-1 py-0.2 rounded bg-black/5 dark:bg-white/10 opacity-75">
                                    {prob}
                                  </span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* 7. RECOMMENDED NEXT STEPS */}
                    {nextStepsList.length > 0 && (
                      <div className="space-y-2 py-2">
                        <div className="flex items-center justify-between">
                          <h4 className="text-label text-xs font-semibold opacity-80">
                            Recommended next steps ({nextStepsList.length})
                          </h4>
                        </div>

                        {/* Safety Alert Row if patient has documented allergies */}
                        {patientAllergies.length > 0 && (
                          <div className="p-2.5 bg-[#FFF4DB] dark:bg-[#38280D]/60 border border-[#EB8D0A]/30 dark:border-[#8C5E14] rounded-lg text-xs flex items-center gap-2 text-[#974D0C] dark:text-[#FFD79D]">
                            <AlertCircle className="w-4 h-4 shrink-0 text-[#EB8D0A]" />
                            <span><strong>Safety Alert:</strong> Patient has documented {patientAllergies.join(', ')} allergy. Select appropriate antimicrobial regimen.</span>
                          </div>
                        )}

                        <ul className="space-y-1.5 text-xs pt-0.5 text-[#475569] dark:text-[#94A3B8]">
                          {nextStepsList.map((step, sIdx) => (
                            <li key={sIdx} className="flex items-start gap-2">
                              <span className="text-[#246BFD] font-bold mt-0.5 shrink-0">•</span>
                              <span className="leading-relaxed">{step}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {/* 8. FOOTER SHORTCUTS & ACTUAL STUDY EVIDENCE */}
                    <div className="pt-2 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[11px] font-semibold opacity-70">Study Sources:</span>
                        {diagnosticFiles.map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => handleOpenFile(f)}
                            className={`px-3 py-1.5 rounded-full border font-medium transition-colors cursor-pointer flex items-center gap-1.5 shadow-xs ${
                              isDarkMode
                                ? 'bg-[#19202E] hover:bg-[#202B3E] border-[#2A374F] text-[#E1E7F0]'
                                : 'bg-white hover:bg-[#F8FAFC] border-[#DCE2EA] text-[#16233B]'
                            }`}
                          >
                            {f.type === 'image' ? <ScanLine className="w-3.5 h-3.5 opacity-70" /> : <FileText className="w-3.5 h-3.5 opacity-70" />}
                            <span className="max-w-[140px] truncate">{f.title}</span>
                          </button>
                        ))}
                      </div>

                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => setActiveMiddleTab('rx')}
                          className="text-xs font-semibold text-[#246BFD] hover:underline transition-colors cursor-pointer flex items-center gap-1"
                        >
                          <span>Proceed to Prescriptions ({medications.length})</span>
                          <span>&rarr;</span>
                        </button>
                      </div>
                    </div>

                  </div>
                ) : (
                  /* ── TAB 2: CLEAN, REFINED CLINICAL PRESCRIPTION MANAGER ── */
                  <div className="flex-1 min-h-0 flex flex-col text-[#16233B]">
                    <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
                      
                      {/* LEFT SIDE: Doctor Custom Instructions (5 cols) - Separate Independent Scroll */}
                      <div className="lg:col-span-5 flex-1 min-h-0 overflow-y-auto pr-1 flex flex-col gap-3">
                        <div className="border border-[#DCE2EA] rounded-xl p-3.5 bg-white/90 shadow-xs">
                          <div className="flex items-center justify-between pb-2 mb-2 border-b border-[#DCE2EA]">
                            <span className="text-label text-[11px] font-semibold text-[#637188]">
                              Patient Instructions
                            </span>
                            <span className="text-[10px] text-[#637188] font-mono num">
                              Prints on slip
                            </span>
                          </div>

                          <textarea
                            value={doctorNotes}
                            onChange={(e) => setDoctorNotes(e.target.value)}
                            rows={6}
                            placeholder="Specific patient advice (rest duration, hydration, return precautions)..."
                            className="w-full p-2.5 text-xs bg-white border border-[#D0D8E1] rounded-lg text-[#16233B] focus:outline-none focus:ring-2 focus:ring-[#246BFD]/20 focus:border-[#246BFD] leading-relaxed font-sans resize-y"
                          />

                          <div className="mt-3 pt-2 border-t border-[#DCE2EA] text-[11px] space-y-1">
                            <div className="flex justify-between">
                              <span className="text-[#637188]">Allergy Verification:</span>
                              {patientAllergies.length > 0 ? (
                                <span className="font-semibold text-[#AD1F1F]">Allergies: {patientAllergies.join(', ')}</span>
                              ) : (
                                <span className="font-semibold text-[#249E65]">No Known Allergies (NKDA)</span>
                              )}
                            </div>
                            <div className="flex justify-between">
                              <span className="text-[#637188]">Prescriber:</span>
                              <span className="font-medium text-[#16233B]">
                                {attendingDoctorName} ({attendingSpecialty})
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Next Follow-Up Visit Scheduler */}
                        <div className={`border rounded-xl p-3.5 shadow-xs transition-all ${
                          isDarkMode ? 'bg-[#141924]/90 border-[#272C3A]' : 'bg-white/90 border-[#DCE2EA]'
                        }`}>
                          <div className="flex items-center justify-between pb-2 mb-2 border-b border-[#DCE2EA]">
                            <div className="flex items-center gap-1.5">
                              <Calendar className="w-3.5 h-3.5 text-[#246BFD]" />
                              <span className="text-label text-[11px] font-semibold text-[#637188]">
                                Next Follow-up Visit
                              </span>
                            </div>
                            {nextVisitDate ? (
                              <span className="text-[10px] font-semibold text-[#246BFD] bg-[#E7EEFE] px-2 py-0.5 rounded-full border border-[#246BFD]/20">
                                {nextVisitDate}
                              </span>
                            ) : (
                              <span className="text-[10px] text-[#637188]">Optional</span>
                            )}
                          </div>

                          <p className={`text-[11px] mb-2.5 ${isDarkMode ? 'text-[#95A0B1]' : 'text-[#637188]'}`}>
                            Schedule the target return date for clinical review, follow-up scan, or therapeutic evaluation.
                          </p>

                          {/* Quick Interval Chips */}
                          <div className="flex flex-wrap items-center gap-1.5 mb-2.5">
                            {[
                              { label: '3 Days', days: 3 },
                              { label: '1 Week', days: 7 },
                              { label: '2 Weeks', days: 14 },
                              { label: '1 Month', days: 30 },
                              { label: '3 Months', days: 90 },
                            ].map((preset) => {
                              const targetDate = new Date();
                              targetDate.setDate(targetDate.getDate() + preset.days);
                              const isoStr = targetDate.toISOString().split('T')[0];
                              const isSelected = nextVisitDate === isoStr;

                              return (
                                <button
                                  key={preset.label}
                                  type="button"
                                  onClick={() => setNextVisitDate(isSelected ? '' : isoStr)}
                                  className={`px-2.5 py-1 text-[11px] font-medium rounded-lg border transition-all cursor-pointer ${
                                    isSelected
                                      ? 'bg-[#1D3463] text-white border-[#1D3463] shadow-xs'
                                      : isDarkMode
                                      ? 'bg-[#1B2232] border-[#272C3A] text-[#95A0B1] hover:text-[#EBEFF5]'
                                      : 'bg-white border-[#D0D8E1] text-[#637188] hover:text-[#16233B] hover:border-[#246BFD]'
                                  }`}
                                >
                                  {preset.label}
                                </button>
                              );
                            })}

                            {nextVisitDate && (
                              <button
                                type="button"
                                onClick={() => setNextVisitDate('')}
                                className="px-2 py-1 text-[10.5px] font-medium text-rose-600 hover:text-rose-800 transition-colors cursor-pointer"
                              >
                                Clear
                              </button>
                            )}
                          </div>

                          {/* Custom Date Picker */}
                          <div className="flex items-center gap-2 pt-1.5 border-t border-[#F1F5F9]">
                            <span className={`text-[11px] font-medium ${isDarkMode ? 'text-[#95A0B1]' : 'text-[#637188]'}`}>
                              Specific Date:
                            </span>
                            <input
                              type="date"
                              value={nextVisitDate}
                              min={new Date().toISOString().split('T')[0]}
                              onChange={(e) => setNextVisitDate(e.target.value)}
                              className={`flex-1 px-2.5 py-1 text-xs rounded-lg border focus:outline-none focus:ring-1 focus:ring-[#246BFD] cursor-pointer ${
                                isDarkMode
                                  ? 'bg-[#161B27] border-[#272C3A] text-[#EBEFF5]'
                                  : 'bg-white border-[#D0D8E1] text-[#16233B]'
                              }`}
                            />
                          </div>
                        </div>
                      </div>

                      {/* RIGHT SIDE: Formulary Search & Medications (7 cols) - Separate Independent Scroll */}
                      <div className="lg:col-span-7 flex-1 min-h-0 flex flex-col gap-2.5 overflow-hidden">
                        
                        {/* Clean Search Input (Spec §11.4 - Pinned at top) */}
                        <div className="shrink-0 relative" ref={searchContainerRef}>
                          <div className="relative">
                            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#637188] pointer-events-none" />
                            <input
                              type="text"
                              value={pubchemSearchQuery}
                              onChange={(e) => {
                                setPubchemSearchQuery(e.target.value);
                                setIsSearchDropdownOpen(true);
                              }}
                              onFocus={() => setIsSearchDropdownOpen(true)}
                              placeholder="Search formulary (e.g. Azithromycin, Doxycycline, Paracetamol)..."
                              className="w-full pl-9 pr-8 py-2 text-xs bg-white border border-[#D0D8E1] rounded-lg text-[#16233B] placeholder-[#637188] focus:outline-none focus:ring-2 focus:ring-[#246BFD]/20 focus:border-[#246BFD] transition-colors font-sans shadow-xs"
                            />
                            {pubchemSearchQuery && (
                              <button
                                type="button"
                                onClick={() => {
                                  setPubchemSearchQuery('');
                                  setIsSearchDropdownOpen(false);
                                }}
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#637188] hover:text-[#16233B] cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>

                          {/* Search Dropdown */}
                          {isSearchDropdownOpen && (
                            <div className="absolute z-30 left-0 right-0 mt-1 bg-white border border-[#DCE2EA] rounded-xl shadow-lg overflow-hidden max-h-52 overflow-y-auto">
                              {filteredMeds.length === 0 ? (
                                <div className="p-3 text-center text-xs text-[#637188]">
                                  No medications found matching &ldquo;{pubchemSearchQuery}&rdquo;
                                </div>
                              ) : (
                                filteredMeds.map((med, idx) => {
                                  const isAdded = medications.some(
                                    (m) => m.name.toLowerCase() === med.name.toLowerCase()
                                  );
                                  return (
                                    <div
                                      key={idx}
                                      onClick={() => !isAdded && handleAddCatalogMed(med)}
                                      className={`px-3 py-2 border-b border-[#F5F7FA] dark:border-[#243348] last:border-b-0 flex items-center justify-between gap-3 text-xs ${
                                        isAdded
                                          ? 'bg-[#F5F7FA] opacity-50 cursor-default'
                                          : 'hover:bg-[#F5F7FA] cursor-pointer'
                                      }`}
                                    >
                                      <div>
                                        <span className="font-semibold text-[#16233B]">{med.name}</span>
                                        <span className="ml-2 font-mono num text-[11px] text-[#637188]">{med.dosage}</span>
                                        <span className="ml-2 text-[10.5px] text-[#637188]">({med.category})</span>
                                      </div>
                                      <div>
                                        {isAdded ? (
                                          <span className="text-[11px] text-[#147145] font-medium">Added</span>
                                        ) : (
                                          <span className="text-[11px] font-semibold text-[#246BFD] hover:underline">
                                            + Add
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })
                              )}
                              <div className="p-2 bg-[#F5F7FA] border-t border-[#DCE2EA] flex justify-between items-center text-[11px]">
                                <span className="text-[#637188]">Drug not listed?</span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setShowAddMedRow(true);
                                    setIsSearchDropdownOpen(false);
                                  }}
                                  className="font-semibold text-[#246BFD] hover:underline cursor-pointer"
                                >
                                  + Add custom entry
                                </button>
                              </div>
                            </div>
                          )}
                        </div>

                        {/* Custom Medication Row Form */}
                        {showAddMedRow && (
                          <div className="shrink-0">
                            <form
                              onSubmit={handleAddNewCustomMed}
                              className="p-3 bg-[#F5F7FA] border border-[#DCE2EA] rounded-xl flex flex-col gap-2 text-xs shadow-xs"
                            >
                              <div className="flex items-center justify-between pb-1 border-b border-[#DCE2EA]">
                                <span className="font-semibold text-[#16233B]">New Medication Formulation</span>
                                <button
                                  type="button"
                                  onClick={() => setShowAddMedRow(false)}
                                  className="text-[#637188] hover:text-[#16233B] cursor-pointer text-[11px]"
                                >
                                  Cancel
                                </button>
                              </div>

                              <div className="grid grid-cols-2 gap-2">
                                <div>
                                  <label className="text-[10px] text-[#637188] block mb-0.5 font-medium">Name *</label>
                                  <input
                                    type="text"
                                    required
                                    placeholder="e.g. Ciprofloxacin"
                                    value={newMedForm.name}
                                    onChange={(e) => setNewMedForm({ ...newMedForm, name: e.target.value })}
                                    className="w-full px-2.5 py-1.5 bg-white border border-[#D0D8E1] rounded-lg text-[#16233B] focus:outline-none focus:ring-2 focus:ring-[#246BFD]/20 focus:border-[#246BFD]"
                                  />
                                </div>
                                <div>
                                  <label className="text-[10px] text-[#637188] block mb-0.5 font-medium">Dosage *</label>
                                  <input
                                    type="text"
                                    required
                                    placeholder="e.g. 500 mg"
                                    value={newMedForm.dosage}
                                    onChange={(e) => setNewMedForm({ ...newMedForm, dosage: e.target.value })}
                                    className="w-full px-2.5 py-1.5 bg-white border border-[#D0D8E1] rounded-lg text-[#16233B] focus:outline-none focus:ring-2 focus:ring-[#246BFD]/20 focus:border-[#246BFD]"
                                  />
                                </div>
                              </div>

                              <div className="grid grid-cols-2 gap-2">
                                <div>
                                  <label className="text-[10px] text-[#637188] block mb-0.5 font-medium">Frequency *</label>
                                  <select
                                    value={newMedForm.timesPerDay}
                                    onChange={(e) => setNewMedForm({ ...newMedForm, timesPerDay: e.target.value })}
                                    className="w-full px-2.5 py-1.5 bg-white border border-[#D0D8E1] rounded-lg text-[#16233B] focus:outline-none focus:ring-2 focus:ring-[#246BFD]/20 focus:border-[#246BFD] cursor-pointer"
                                  >
                                    <option value="">Select Frequency</option>
                                    <option value="1 time a day">1 time / day (OD)</option>
                                    <option value="2 times a day">2 times / day (BID)</option>
                                    <option value="3 times a day">3 times / day (TID)</option>
                                    <option value="4 times a day">4 times / day (QID)</option>
                                    <option value="As needed">As needed (PRN)</option>
                                  </select>
                                </div>
                                <div>
                                  <label className="text-[10px] text-[#637188] block mb-0.5 font-medium">Timing *</label>
                                  <select
                                    value={newMedForm.mealTiming}
                                    onChange={(e) => setNewMedForm({ ...newMedForm, mealTiming: e.target.value })}
                                    className="w-full px-2.5 py-1.5 bg-white border border-[#D0D8E1] rounded-lg text-[#16233B] focus:outline-none focus:ring-2 focus:ring-[#246BFD]/20 focus:border-[#246BFD] cursor-pointer"
                                  >
                                    <option value="">Select Timing</option>
                                    <option value="Before eating">Before eating</option>
                                    <option value="After eating">After eating</option>
                                    <option value="With meals">With meals</option>
                                  </select>
                                </div>
                              </div>

                              <div className="grid grid-cols-2 gap-2">
                                <div>
                                  <label className="text-[10px] text-[#637188] block mb-0.5 font-medium">Duration</label>
                                  <input
                                    type="text"
                                    placeholder="e.g. 5 days"
                                    value={newMedForm.duration}
                                    onChange={(e) => setNewMedForm({ ...newMedForm, duration: e.target.value })}
                                    className="w-full px-2.5 py-1.5 bg-white border border-[#D0D8E1] rounded-lg text-[#16233B] focus:outline-none focus:ring-2 focus:ring-[#246BFD]/20 focus:border-[#246BFD]"
                                  />
                                </div>
                                <div>
                                  <label className="text-[10px] text-[#637188] block mb-0.5 font-medium">Instruction</label>
                                  <input
                                    type="text"
                                    placeholder="e.g. Take with water"
                                    value={newMedForm.instructions}
                                    onChange={(e) => setNewMedForm({ ...newMedForm, instructions: e.target.value })}
                                    className="w-full px-2.5 py-1.5 bg-white border border-[#D0D8E1] rounded-lg text-[#16233B] focus:outline-none focus:ring-2 focus:ring-[#246BFD]/20 focus:border-[#246BFD]"
                                  />
                                </div>
                              </div>

                              <div className="flex justify-end pt-1">
                                <button
                                  type="submit"
                                  className="px-4 py-1.5 bg-[#1D3463] hover:bg-[#16274A] text-white rounded-full font-semibold cursor-pointer shadow-xs active:scale-98 transition-all"
                                >
                                  Add Medication
                                </button>
                              </div>
                            </form>
                          </div>
                        )}

                        {/* Active Prescription Items List Header (Pinned at top of list) */}
                        <div className="shrink-0 flex items-center justify-between pb-1 border-b border-[#DCE2EA]">
                          <span className="text-label text-[11px] font-semibold text-[#637188]">
                            Active Prescriptions ({medications.length})
                          </span>
                          {!showAddMedRow && (
                            <button
                              type="button"
                              onClick={() => setShowAddMedRow(true)}
                              className="text-[11px] font-semibold text-[#246BFD] hover:underline cursor-pointer"
                            >
                              + Custom item
                            </button>
                          )}
                        </div>

                        {/* Separate Scrollable Medication Items List */}
                        <div className="flex-1 min-h-0 overflow-y-auto pr-1 space-y-2">

                          {medications.length === 0 ? (
                            <div className="p-6 border border-dashed border-[#D0D8E1] rounded-xl text-center text-[#637188] text-xs">
                              No medications prescribed for this visit.
                            </div>
                          ) : (
                            medications.map((med, idx) => (
                              <div
                                key={med.id || idx}
                                className="p-3.5 bg-white/90 border border-[#DCE2EA] rounded-xl text-xs space-y-2 shadow-xs"
                              >
                                <div className="flex items-start justify-between gap-3">
                                  <div className="space-y-0.5">
                                    <div className="flex items-center gap-2">
                                      <span className="font-semibold text-[#16233B]">{med.name}</span>
                                      <span className="font-mono num text-[11px] text-[#637188]">{med.dosage}</span>
                                      {med.duration && (
                                        <span className="text-[11px] text-[#637188]">· {med.duration}</span>
                                      )}
                                    </div>
                                    {med.category && (
                                      <div className="text-[10.5px] text-[#637188]">{med.category}</div>
                                    )}
                                  </div>

                                  <button
                                    type="button"
                                    onClick={() => handleRemoveMed(med.id)}
                                    className="text-[#637188] hover:text-[#E13333] hover:bg-[#FDEAEA] p-1 rounded-md transition-colors cursor-pointer"
                                    title="Remove item"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>

                                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#DCE2EA]">
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-[10.5px] text-[#637188]">Freq:</span>
                                    <select
                                      value={med.timesPerDay}
                                      onChange={(e) => handleUpdateMedTiming(med.id, 'timesPerDay', e.target.value)}
                                      className="w-full px-2 py-1 text-[11px] bg-white border border-[#D0D8E1] rounded-lg text-[#16233B] cursor-pointer focus:outline-none focus:ring-1 focus:ring-[#246BFD]"
                                    >
                                      <option value="1 time a day">1x daily (OD)</option>
                                      <option value="2 times a day">2x daily (BID)</option>
                                      <option value="3 times a day">3x daily (TID)</option>
                                      <option value="4 times a day">4x daily (QID)</option>
                                      <option value="As needed">PRN (As needed)</option>
                                    </select>
                                  </div>

                                  <div className="flex items-center gap-1.5">
                                    <span className="text-[10.5px] text-[#637188]">Meal:</span>
                                    <select
                                      value={med.mealTiming}
                                      onChange={(e) => handleUpdateMedTiming(med.id, 'mealTiming', e.target.value)}
                                      className="w-full px-2 py-1 text-[11px] bg-white border border-[#D0D8E1] rounded-lg text-[#16233B] cursor-pointer focus:outline-none focus:ring-1 focus:ring-[#246BFD]"
                                    >
                                      <option value="Before eating">Before meals</option>
                                      <option value="After eating">After meals</option>
                                      <option value="With meals">With meals</option>
                                    </select>
                                  </div>

                                  <div className="col-span-2 flex items-center gap-1.5 pt-1">
                                    <span className="text-[10.5px] text-[#637188]">Note:</span>
                                    <input
                                      type="text"
                                      value={med.instructions || ''}
                                      placeholder="Patient specific instruction..."
                                      onChange={(e) => handleUpdateMedTiming(med.id, 'instructions', e.target.value)}
                                      className="w-full px-2.5 py-1 text-[11px] bg-white border border-[#D0D8E1] rounded-lg text-[#16233B] placeholder-[#637188] focus:outline-none focus:ring-1 focus:ring-[#246BFD]"
                                    />
                                  </div>
                                </div>
                              </div>
                            ))
                          )}
                        </div>

                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Action Footer (Spec §9 & §11.1 Buttons: strong navy pill, secondary pill, soft AI trigger) */}
              <div className={`px-6 py-3 border-t flex items-center justify-between shrink-0 ${
                isDarkMode ? 'bg-[#161B27] border-[#272C3A]' : 'bg-white border-[#DCE2EA]'
              }`}>
                {activeMiddleTab === 'rx' ? (
                  <div className={`flex items-center gap-2 text-xs ${isDarkMode ? 'text-[#95A0B1]' : 'text-[#637188]'}`}>
                    {/* <span className="w-2 h-2 rounded-full bg-[#249E65]" /> */}
                    <span>
                      Attending:{' '}
                      <strong className={isDarkMode ? 'text-[#EBEFF5]' : 'text-[#16233B]'}>{attendingDoctorName}</strong>
                    </span>
                  </div>
                ) : (
                  <div className={`flex items-center gap-2 text-xs ${isDarkMode ? 'text-[#95A0B1]' : 'text-[#637188]'}`}>
                    <AlertCircle className="w-4 h-4 shrink-0 text-[#637188]" />
                    <span>Clinical decision support — AI output must be reviewed by the treating clinician.</span>
                  </div>
                )}

                {/* Right side actions (Always includes ask AI) */}
                <div className="flex items-center gap-2">
                  {activeMiddleTab === 'rx' && (
                    <>
                      <button
                        type="button"
                        onClick={handlePrintCurrentPrescription}
                        className="px-4 py-1.5 bg-white border border-[#DCE2EA] hover:bg-[#F5F7FA] text-[#16233B] text-xs font-semibold rounded-full flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs active:scale-98"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>Print Prescription</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleCompleteDiagnosis}
                        style={!isDiagnosisCompleted ? { backgroundColor: themeAccent } : {}}
                        className={`px-4 py-1.5 text-xs font-semibold rounded-full flex items-center gap-1.5 transition-all cursor-pointer shadow-xs active:scale-98 hover:brightness-95 ${
                          isDiagnosisCompleted
                            ? 'bg-[#249E65] text-white'
                            : 'text-white'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>
                          {isDiagnosisCompleted
                            ? nextVisitDate
                              ? `Completed · Next: ${nextVisitDate}`
                              : 'Diagnosis Completed!'
                            : 'Complete Diagnosis'}
                        </span>
                      </button>
                    </>
                  )}

                  {/* ask AI Toggle Button - Persisted in both Report & Prescription modes (Spec §11.1 soft variant) */}
                  <button
                    type="button"
                    onClick={() => setIsChatOpen(!isChatOpen)}
                    style={isChatOpen ? { backgroundColor: themeAccent } : {}}
                    className={`h-8 w-[100px] text-center justify-center px-4 text-xs font-semibold rounded-full flex items-center gap-1.5 transition-all shadow-xs active:scale-98 cursor-pointer ${
                      isChatOpen
                        ? 'text-white ring-2 ring-[#246BFD]/30'
                        : 'bg-[#E7EEFE] hover:bg-[#D9E6FE] text-[#154CC1] border border-[#246BFD]/20'
                    }`}
                    title={isChatOpen ? 'Close AI consultation chat' : 'Open AI consultation chat'}
                  >
                    {/* <Sparkles className="w-3.5 h-3.5 text-[#246BFD]" /> */}
                    <span>{isChatOpen ? 'Close Chat' : 'Ask AI'}</span>
                  </button>
                </div>
              </div>

            </div>

            {/* ══════════════════════════════════════════════════════════════
                RIGHT PANEL (4 Cols):
                REPLACED DYNAMICALLY BY CLINICAL CHAT WHEN OPEN
                ══════════════════════════════════════════════════════════════ */}
            <div className={`lg:col-span-4 xl:col-span-4 2xl:col-span-4 flex flex-col h-full min-h-0 overflow-hidden relative transition-colors ${
              isDarkMode ? 'bg-[#111827]' : 'bg-white'
            }`}>
              <AnimatePresence mode="wait">
                {isChatOpen ? (
                  /* ── CHAT BOX (Directly occupies the Right Panel) ── */
                  <motion.div
                    key="chat-panel"
                    initial={{ opacity: 0, x: 25 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 25 }}
                    transition={{ duration: 0.15 }}
                    className="flex-1 flex flex-col overflow-hidden h-full min-h-0"
                  >
                    <ReportChatPanel
                      study={activeStudyContext}
                      onClose={() => setIsChatOpen(false)}
                      reports={diagnosticFiles.map((f) => ({
                        id: f.id,
                        name: f.title,
                        type: f.type,
                        url: f.url,
                      }))}
                      medications={medications}
                      doctorNotes={doctorNotes}
                      patientHistory={effectivePatient?.clinical_notes || patientIndication}
                    />
                  </motion.div>
                ) : (
                  /* ── STANDARD RIGHT PANEL: Patient Data + Files + Timeline (Zero Boxed Cards) ── */
                  <motion.div
                    key="info-panel"
                    initial={{ opacity: 0, x: -15 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -15 }}
                    transition={{ duration: 0.15 }}
                    className="flex-1 flex flex-col overflow-y-auto h-full min-h-0 divide-y divide-[#F1F5F9] dark:divide-[#1F2937]"
                  >
                    {/* ── 1. PATIENT DEMOGRAPHICS (Clean Unboxed Canvas) ── */}
                    <div className="p-5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-3 min-w-0">
                          {/* Avatar */}
                          <div
                            className="w-10 h-10 rounded-full flex items-center justify-center font-bold text-xs shrink-0"
                            style={{
                              backgroundColor: themeSoftBg,
                              color: themeAccent,
                            }}
                          >
                            {patientInitials}
                          </div>
                          <div className="min-w-0">
                            <h3 className={`text-sm font-bold truncate leading-tight ${isDarkMode ? 'text-white' : 'text-[#16233B]'}`}>
                              {patientName}
                            </h3>
                            <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] truncate mt-0.5">
                              {patientAge}y{patientGender ? ` • ${patientGender}` : ''}{patientDob ? ` • DOB ${patientDob}` : ''}
                            </p>
                          </div>
                        </div>

                        <span className="text-[10.5px] font-mono font-medium px-2 py-0.5 rounded-md bg-[#F1F5F9] dark:bg-[#1E293B] text-[#64748B] dark:text-[#94A3B8] shrink-0">
                          {patientId}
                        </span>
                      </div>

                      {/* Quick Demographics Grid */}
                      <div className="grid grid-cols-2 gap-3 mt-4 pt-3 border-t border-[#F1F5F9] dark:border-[#1F2937] text-xs">
                        <div>
                          <span className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8] block">
                            {activeScanDetail?.study_date ? 'Study date' : 'Current visit'}
                          </span>
                          <span className={`font-semibold mt-0.5 block ${isDarkMode ? 'text-white' : 'text-[#16233B]'}`}>
                            {(activeScanDetail?.study_date
                              ? (parseUtcDate(activeScanDetail.study_date) || new Date(activeScanDetail.study_date))
                              : new Date()
                            ).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}
                          </span>
                        </div>
                        <div>
                          <span className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8] block">Status</span>
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400 mt-0.5">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                            {effectivePatient?.admission_status || 'In Progress'}
                          </span>
                        </div>
                        <div>
                          <span className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8] block">Attending</span>
                          <span className={`font-medium truncate block mt-0.5 ${isDarkMode ? 'text-[#CBD5E1]' : 'text-[#16233B]'}`}>
                            {attendingDoctorName}
                          </span>
                        </div>
                        <div>
                          <span className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8] block">Blood group</span>
                          <span className={`font-semibold mt-0.5 block ${isDarkMode ? 'text-white' : 'text-[#16233B]'}`}>
                            {patientBloodGroup || 'O+'}
                          </span>
                        </div>
                      </div>

                      {/* Chief Indication Callout */}
                      <div className="mt-3.5 pt-3 border-t border-[#F1F5F9] dark:border-[#1F2937]">
                        <span className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8] block">
                          Chief indication
                        </span>
                        <p className={`text-xs mt-1 leading-relaxed ${isDarkMode ? 'text-[#D1D5DB]' : 'text-[#334155]'}`}>
                          {patientIndication || 'No clinical indication provided.'}
                        </p>
                      </div>
                    </div>

                    {/* ── 2. UPLOADED DIAGNOSTIC FILES (Clean Unboxed List) ── */}
                    <div className="p-5">
                      <div className="flex items-center justify-between mb-1">
                        <div className="flex items-center gap-2">
                          <h3 className={`text-xs font-semibold ${isDarkMode ? 'text-white' : 'text-[#16233B]'}`}>
                            Uploaded diagnostic files
                          </h3>
                          <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full bg-[#F1F5F9] dark:bg-[#1E293B] text-[#64748B] dark:text-[#94A3B8]">
                            {diagnosticFiles.length < 10 ? `0${diagnosticFiles.length}` : diagnosticFiles.length}
                          </span>
                        </div>
                      </div>
                      <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mb-3">
                        Clinical studies and reports from vault
                      </p>

                      <div className="space-y-1.5">
                        {diagnosticFiles.length === 0 ? (
                          <div className="py-4 text-center text-[#64748B] dark:text-[#94A3B8] text-xs">
                            No diagnostic files uploaded for this patient.
                          </div>
                        ) : (
                          diagnosticFiles.map((file) => {
                            const isSelected = selectedReport === file.id;
                            return (
                              <div
                                key={file.id}
                                onClick={() => handleOpenFile(file)}
                                className={`p-2 rounded-xl flex items-center gap-3 transition-colors cursor-pointer group ${
                                  isSelected
                                    ? isDarkMode
                                      ? 'bg-white/10 text-white'
                                      : 'bg-[#F1F5F9] text-[#16233B]'
                                    : isDarkMode
                                    ? 'hover:bg-white/5 text-[#E2E8F0]'
                                    : 'hover:bg-[#F8FAFC] text-[#334155]'
                                }`}
                                title={`Click to open ${file.title}`}
                              >
                                {file.type === 'image' ? (
                                  <div className="w-10 h-10 rounded-lg overflow-hidden bg-black shrink-0 flex items-center justify-center">
                                    <img
                                      src={file.url}
                                      alt={file.title}
                                      className="w-full h-full object-cover"
                                      onError={(e) => {
                                        e.currentTarget.onerror = null;
                                        e.currentTarget.style.display = 'none';
                                      }}
                                    />
                                  </div>
                                ) : (
                                  <div className="w-10 h-10 rounded-lg bg-[#E2F5FD] dark:bg-[#0D3B54] shrink-0 flex flex-col items-center justify-center text-[#106793] dark:text-[#38BDF8]">
                                    <FileText className="w-4 h-4" />
                                    <span className="text-[8.5px] font-bold tracking-tight font-mono">PDF</span>
                                  </div>
                                )}
                                <div className="flex-1 min-w-0">
                                  <div className={`text-xs font-semibold truncate ${isDarkMode ? 'text-white' : 'text-[#16233B]'}`}>
                                    {file.title}
                                  </div>
                                  <div className="flex items-center justify-between gap-2.5 mt-0.5 pr-1">
                                    <div className="text-[10.5px] text-[#64748B] dark:text-[#94A3B8] truncate font-mono min-w-0">
                                      {file.subtitle}
                                    </div>
                                    {(() => {
                                      const fStatus = String(file.scanData?.status || '').toUpperCase();
                                      const isThisFileUnderProcess =
                                        fStatus === 'PROCESSING' ||
                                        fStatus === 'UPLOADED' ||
                                        uploadAnalysisManager.isScanAnalyzing(
                                          file.scanData?.scan_id || file.scanData?.id || file.id,
                                          file.scanData?.file_metadata?.original_filename || file.title
                                        );
                                      if (isThisFileUnderProcess) {
                                        return (
                                          <span className="text-[10px] text-amber-600 dark:text-amber-400 font-medium flex items-center gap-1 shrink-0">
                                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                                            Under process
                                          </span>
                                        );
                                      }
                                      if (fStatus === 'AWAITING_REVIEW' || fStatus === 'VERIFIED') {
                                        return (
                                          <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium shrink-0">
                                            Analyzed
                                          </span>
                                        );
                                      }
                                      if (fStatus === 'FAILED') {
                                        return (
                                          <span className="text-[10px] text-red-600 dark:text-red-400 font-medium shrink-0">
                                            Failed
                                          </span>
                                        );
                                      }
                                      return null;
                                    })()}
                                  </div>
                                </div>
                                <ChevronRight className="w-4 h-4 text-[#94A3B8] group-hover:text-[#64748B] transition-colors" />
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>

                    {/* ── 3. PATIENT VISIT HISTORY GRAPH TREE & AUDIT TRAIL ── */}
                    <div className="p-5 pb-8 flex-1 min-h-[220px]">
                      <div className="flex items-center justify-between mb-3">
                        <div className="flex items-center gap-2">
                          <h3 className={`text-xs font-semibold ${isDarkMode ? 'text-white' : 'text-[#16233B]'}`}>
                            Visit history & audit trail
                          </h3>
                        </div>
                        <button
                          type="button"
                          onClick={() => setShowAuditModal(true)}
                          className="text-[11px] font-semibold text-[#246BFD] hover:underline flex items-center gap-1 cursor-pointer"
                        >
                          <span>Full Trail</span>
                          <ExternalLink className="w-3 h-3" />
                        </button>
                      </div>

                      {/* Interactive GitHub-Style Graph Tree */}
                      <AuditTrailGraphTree
                        patientId={patientId}
                        token={token}
                        isDarkMode={isDarkMode}
                        compact={true}
                        onSelectVisit={(v) => {
                          setSelectedVisitForDrawer(v);
                          setIsAuditDrawerOpen(true);
                        }}
                      />
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

          </div>
        )}
      </div>

      {/* ── High-Resolution Scan Viewer Pop-up Modal ── */}
      <ScanViewerModal
        isOpen={showScanModal}
        onClose={() => {
          setShowScanModal(false);
          setSelectedScanForModal(null);
          setCustomModalScans(null);
        }}
        study={selectedScanForModal ? { ...activeStudyContext, ...selectedScanForModal, patientId: selectedScanForModal.patientId || selectedScanForModal.patient_id || patientId } : activeStudyContext}
        scans={customModalScans || imageScansForModal}
        activeScanIndex={activeScanModalIndex}
        onSelectScan={(idx) => {
          setActiveScanModalIndex(idx);
          const currentList = customModalScans || imageScansForModal;
          if (currentList[idx]) {
            setSelectedScanForModal(currentList[idx]);
          }
        }}
        seriesSlices={seriesSlices}
        currentSliceIndex={currentSliceIndex}
        onSliceChange={setCurrentSliceIndex}
      />

      {/* ── Clinical PDF Report Viewer Pop-up Modal ── */}
      <PdfViewerModal
        isOpen={showPdfModal}
        onClose={() => setShowPdfModal(false)}
        fileName={selectedPdfForModal?.title || `Clinical_Report_${patientId}.pdf`}
        patientName={patientName}
        patientId={patientId}
        study={selectedPdfForModal?.study || activeStudyContext}
        pdfUrl={selectedPdfForModal?.url || null}
      />

      {/* ── Immutable Clinical Audit Trail Modal ── */}
      {showAuditModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className={`w-full max-w-2xl max-h-[85vh] rounded-2xl border shadow-xl flex flex-col overflow-hidden ${
            isDarkMode ? 'bg-[#141924] border-[#272C3A] text-[#EBEFF5]' : 'bg-white border-[#DCE2EA] text-[#16233B]'
          }`}>
            <div className={`px-5 py-3.5 border-b flex items-center justify-between shrink-0 ${
              isDarkMode ? 'bg-[#161B27] border-[#272C3A]' : 'bg-[#F8FAFC] border-[#DCE2EA]'
            }`}>
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#246BFD]/10 text-[#246BFD] flex items-center justify-center">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold">Immutable Clinical Audit Trail</h3>
                  <p className="text-[11px] text-[#637188]">Patient ID: {patientId} · Cryptographic Hash Verified</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAuditModal(false)}
                className="p-1 rounded-lg text-[#637188] hover:text-[#16233B] hover:bg-black/5 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2.5 text-xs">
              {allAuditLogs.length === 0 ? (
                <div className="py-10 text-center text-[#637188]">
                  No immutable audit events recorded for this patient yet.
                </div>
              ) : (
                allAuditLogs.map((log) => (
                <div
                  key={log.id}
                  className={`p-3 rounded-xl border flex flex-col gap-1 ${
                    isDarkMode ? 'bg-[#161B27] border-[#272C3A]' : 'bg-[#F8FAFC] border-[#DCE2EA]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-xs text-[#246BFD] font-mono">{log.action}</span>
                    <span className="text-[10.5px] font-mono text-[#637188]">
                      {log.timestamp ? new Date(log.timestamp).toLocaleString() : 'N/A'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-[#637188]">
                    <span>Actor: <strong>{log.actor}</strong></span>
                    {log.modality && <span>• Modality: {log.modality}</span>}
                    {log.region && <span>• Region: {log.region}</span>}
                  </div>
                  {log.details && (
                    <div className="text-[10.5px] text-[#637188] font-mono bg-black/5 dark:bg-white/5 p-2 rounded-lg mt-1 break-words">
                      {typeof log.details === 'string' ? log.details : JSON.stringify(log.details)}
                    </div>
                  )}
                </div>
                ))
              )}
            </div>

            <div className={`px-5 py-3 border-t flex justify-end shrink-0 ${
              isDarkMode ? 'bg-[#161B27] border-[#272C3A]' : 'bg-[#F8FAFC] border-[#DCE2EA]'
            }`}>
              <button
                type="button"
                onClick={() => setShowAuditModal(false)}
                className="px-4 py-1.5 text-xs font-semibold rounded-full bg-[#1D3463] text-white hover:bg-[#16274A] cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Study Upload Modal ── */}
      {showUploadModal && (
        <StudyUploadModal
          isOpen={showUploadModal}
          onClose={() => setShowUploadModal(false)}
          activeDepartment={activeDepartment}
          onUploadSuccess={(study) => {
            setShowUploadModal(false);
            if (study) {
              setActiveScanDetail(study);
              setActiveMiddleTab('report');
            }
            const pid = study?.patientId || study?.patient_id;
            const sid = study?.scan_id || study?.id;
            if (pid) {
              navigate(`/radiology?patientId=${encodeURIComponent(pid)}${sid ? `&scanId=${encodeURIComponent(sid)}` : ''}`);
            }
          }}
          onStudyUploaded={(study) => {
            setShowUploadModal(false);
            if (study) {
              setActiveScanDetail(study);
              setActiveMiddleTab('report');
            }
            const pid = study?.patientId || study?.patient_id;
            const sid = study?.scan_id || study?.id;
            if (pid) {
              navigate(`/radiology?patientId=${encodeURIComponent(pid)}${sid ? `&scanId=${encodeURIComponent(sid)}` : ''}`);
            }
          }}
        />
      )}

      {/* ── Clinical Audit Trail Right-to-Left Slide-Over Drawer ── */}
      <AuditTrailDrawer
        isOpen={isAuditDrawerOpen}
        onClose={() => setIsAuditDrawerOpen(false)}
        visit={selectedVisitForDrawer ? { patient_name: patientName, patient_id: patientId, ...selectedVisitForDrawer } : null}
        isDarkMode={isDarkMode}
        isReceptionist={(currentDoctor?.role || '').toLowerCase() === 'receptionist'}
        onOpenPrescription={handleDrawerOpenPrescription}
        onOpenScans={handleDrawerOpenScans}
        onOpenReports={handleDrawerOpenReports}
        onOpenAiReport={handleDrawerOpenAiReport}
      />

      {/* ── Official Prescription Print Modal ── */}
      <PrescriptionPrintModal
        isOpen={isPrintModalOpen}
        onClose={() => setIsPrintModalOpen(false)}
        prescription={selectedPrescriptionForPrint}
        patient={{
          full_name: patientName,
          patient_id: patientId,
          age: patientAge,
          gender: patientGender,
        }}
      />
    </div>
  );
}
