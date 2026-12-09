import React, { useState, useEffect, useRef, useMemo } from 'react';
import { parseAllergyList } from '../../utils/allergies';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  User,
  Clock,
  Calendar,
  Stethoscope,
  ScanLine,
  UploadCloud,
  FileText,
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
  Check,
  Eye,
  AlertCircle,
  ExternalLink,
  Phone,
  Shield,
  Layers,
  Sparkles,
  Megaphone,
  XCircle,
  Activity,
} from 'lucide-react';
import { useAppSettings } from '../../context/AppSettingsContext';
import { useAuth } from '../../context/AuthContext';
import { resolveMediaUrl } from '../radiology/RadiologyWorkspace';
import { useUploadAnalysis, uploadAnalysisManager } from '../../services/uploadAnalysisManager';

const API_BASE = 'http://127.0.0.1:8001';

const COMMON_MODALITIES = [
  'X-Ray',
  'CT Scan',
  'MRI',
  'Ultrasound',
  'Mammography',
  'Dermatoscopy',
  'Pathology Slide',
  'General Reports',
];

const COMMON_REGIONS = [
  'General / Laboratory Panel',
  'Chest / Thorax (PA View)',
  'Chest (AP View)',
  'Brain / Head',
  'Abdomen / Pelvis',
  'Spine (Lumbar/Cervical)',
  'Extremity / Limb',
  'Musculoskeletal',
  'Dermatological Area',
  'Tissue Biopsy Section',
  'Retinal Posterior Pole',
];

const isPdfFile = (file) =>
  Boolean(file && (file.type === 'application/pdf' || file.name?.toLowerCase().endsWith('.pdf')));

function detectModalityClientSide(file) {
  if (!file) return null;
  const name = (file.name || '').toLowerCase();
  const type = (file.type || '').toLowerCase();

  // 1. PDF / Clinical Report Sniffing
  if (type === 'application/pdf' || name.endsWith('.pdf')) {
    if (
      name.includes('biopsy') ||
      name.includes('histo') ||
      name.includes('pathol') ||
      name.includes('slide') ||
      name.includes('h&e')
    ) {
      return {
        modality: 'Pathology Slide',
        region: 'Tissue Biopsy Section',
        department: 'histopathology',
        rationale: 'Histopathology tissue examination identified.',
        confidence: 0.95,
      };
    }
    if (name.includes('fundus') || name.includes('retina') || name.includes('eye') || name.includes('oct')) {
      return {
        modality: 'Fundus Photography',
        region: 'Retinal Posterior Pole',
        department: 'ophthalmology',
        rationale: 'Ophthalmic examination report identified.',
        confidence: 0.95,
      };
    }
    // Standard clinical/diagnostic laboratory reports
    return {
      modality: 'General Reports',
      region: 'General / Laboratory Panel',
      department: 'general',
      rationale: 'Clinical diagnostic / laboratory report document identified.',
      confidence: 0.98,
    };
  }

  // 2. DICOM Studies (.dcm, .dicom, application/dicom)
  if (name.endsWith('.dcm') || name.endsWith('.dicom') || type.includes('dicom')) {
    if (name.includes('ct') || name.includes('cat')) {
      return {
        modality: 'CT Scan',
        region: 'Abdomen / Pelvis',
        department: 'radiology',
        rationale: 'Computed Tomography (CT) acquisition series.',
        confidence: 0.95,
      };
    }
    if (name.includes('mr') || name.includes('mri')) {
      return {
        modality: 'MRI',
        region: 'Brain / Head',
        department: 'radiology',
        rationale: 'Magnetic Resonance Imaging (MRI) scan.',
        confidence: 0.95,
      };
    }
    if (name.includes('us') || name.includes('echo') || name.includes('sono')) {
      return {
        modality: 'Ultrasound',
        region: 'Abdomen / Pelvis',
        department: 'radiology',
        rationale: 'Diagnostic Ultrasound / Sonography examination.',
        confidence: 0.95,
      };
    }
    return {
      modality: 'X-Ray',
      region: 'Chest / Thorax (PA View)',
      department: 'radiology',
      rationale: 'Radiographic DICOM study.',
      confidence: 0.92,
    };
  }

  // 3. Clinical Diagnostic Images (PNG, JPG, WEBP)
  if (
    name.includes('derm') ||
    name.includes('skin') ||
    name.includes('mole') ||
    name.includes('melanoma') ||
    name.includes('nevus')
  ) {
    return {
      modality: 'Dermatoscopy',
      region: 'Dermatological Area',
      department: 'dermatology',
      rationale: 'Cutaneous dermoscopy surface photography.',
      confidence: 0.94,
    };
  }
  if (
    name.includes('biopsy') ||
    name.includes('histo') ||
    name.includes('slide') ||
    name.includes('h&e')
  ) {
    return {
      modality: 'Pathology Slide',
      region: 'Tissue Biopsy Section',
      department: 'histopathology',
      rationale: 'Histological microscopic section.',
      confidence: 0.94,
    };
  }
  if (name.includes('fundus') || name.includes('retina') || name.includes('eye')) {
    return {
      modality: 'Fundus Photography',
      region: 'Retinal Posterior Pole',
      department: 'ophthalmology',
      rationale: 'Retinal fundus photography.',
      confidence: 0.94,
    };
  }
  if (name.includes('ct') || name.includes('computed tomography')) {
    return {
      modality: 'CT Scan',
      region: 'Abdomen / Pelvis',
      department: 'radiology',
      rationale: 'Computed Tomography cross-sectional scan.',
      confidence: 0.92,
    };
  }
  if (name.includes('mr') || name.includes('mri')) {
    return {
      modality: 'MRI',
      region: 'Brain / Head',
      department: 'radiology',
      rationale: 'Magnetic Resonance diagnostic scan.',
      confidence: 0.92,
    };
  }
  if (name.includes('us') || name.includes('ultra') || name.includes('sono') || name.includes('echo')) {
    return {
      modality: 'Ultrasound',
      region: 'Abdomen / Pelvis',
      department: 'radiology',
      rationale: 'Diagnostic ultrasound / sonogram.',
      confidence: 0.92,
    };
  }

  // Baseline X-Ray for standard clinical plain radiographs
  return {
    modality: 'X-Ray',
    region: 'Chest / Thorax (PA View)',
    department: 'radiology',
    rationale: 'Diagnostic radiographic plain film.',
    confidence: 0.88,
  };
}

export default function PatientProfileDrawer({
  isOpen,
  onClose,
  patient,
  onOpenPatientProfile,
  onDiagnosePatient,
  onNavigate,
  onCallPatient,
}) {
  const { currentDoctor, token } = useAuth();
  let appSettings = null;
  try {
    appSettings = useAppSettings();
  } catch (_) {}
  const activeDarkMode = appSettings?.isDarkMode ?? false;
  const themeBrand = appSettings?.activeTheme?.primary || '#1D3463';
  const themeAccent = themeBrand;

  const [fullPatient, setFullPatient] = useState(null);
  const [patientScans, setPatientScans] = useState([]);
  const [isLoadingProfile, setIsLoadingProfile] = useState(false);

  // Quick Scan Upload State
  const [selectedScanFile, setSelectedScanFile] = useState(null);
  const [selectedScanPreview, setSelectedScanPreview] = useState(null);
  const [uploadModality, setUploadModality] = useState('X-Ray');
  const [uploadRegion, setUploadRegion] = useState('Chest / Thorax (PA View)');
  const [autoDetectInfo, setAutoDetectInfo] = useState(null);
  const [isDetecting, setIsDetecting] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgressMsg, setUploadProgressMsg] = useState('');
  const [uploadSuccessMsg, setUploadSuccessMsg] = useState('');
  const [uploadErrorMsg, setUploadErrorMsg] = useState('');
  const fileInputRef = useRef(null);

  const resolvedPatientId =
    patient?.patient_id ||
    patient?.patientId ||
    patient?.id ||
    fullPatient?.patient_id ||
    fullPatient?.id;
  const isDoctor = (currentDoctor?.role || '').toLowerCase() === 'doctor';
  const isReceptionist = (currentDoctor?.role || '').toLowerCase() === 'receptionist';

  // Persistent Upload & AI Analysis Background Manager Hook
  const {
    activeTask,
    isRunning: isTaskRunning,
    cancelTask,
    dismissTask,
    startUpload,
  } = useUploadAnalysis(resolvedPatientId);

  const isScanUnderProcess = (scan) => {
    if (!scan) return false;
    const sStatus = String(scan.status || '').toUpperCase();
    if (sStatus === 'PROCESSING' || sStatus === 'UPLOADED') return true;
    const sId = scan.id || scan.scan_id;
    const sFileName = scan.file_metadata?.original_filename || scan.file_metadata?.report_filename;
    if (uploadAnalysisManager.isScanAnalyzing(sId, sFileName)) return true;
    if (
      isTaskRunning &&
      ((sId && activeTask?.scanId === sId) ||
        (sFileName && activeTask?.fileName === sFileName))
    ) {
      return true;
    }
    return false;
  };

  const hasUnderProcessScan = Boolean(
    isTaskRunning ||
    patientScans.some(isScanUnderProcess) ||
    uploadAnalysisManager.isPatientHasActiveTask(resolvedPatientId)
  );

  const [elapsedSecs, setElapsedSecs] = useState(0);

  useEffect(() => {
    if (!hasUnderProcessScan || (!activeTask?.startedAt && !patientScans.some(isScanUnderProcess))) {
      setElapsedSecs(0);
      return;
    }
    const update = () => {
      const start = activeTask?.startedAt || Date.now();
      setElapsedSecs(Math.max(1, Math.round((Date.now() - start) / 1000)));
    };
    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, [hasUnderProcessScan, isTaskRunning, activeTask?.startedAt, patientScans]);

  // When active task completes, auto-refresh scans list
  useEffect(() => {
    if (activeTask?.status === 'completed' && resolvedPatientId && token) {
      fetch(`${API_BASE}/api/v1/radiology/studies?patient_id=${encodeURIComponent(resolvedPatientId)}`, {
        headers: { Authorization: `Bearer ${token}` },
      })
        .then((res) => res.json())
        .then((data) => {
          if (Array.isArray(data)) setPatientScans(data);
        })
        .catch(() => {});
    }
  }, [activeTask?.status, resolvedPatientId, token]);

  // Auto-poll scans when any scan is under process so state seamlessly updates on drawer reopen
  useEffect(() => {
    if (!isOpen || !resolvedPatientId || !token || !hasUnderProcessScan) return;

    const interval = setInterval(async () => {
      try {
        const scansRes = await fetch(
          `${API_BASE}/api/v1/radiology/studies?patient_id=${encodeURIComponent(resolvedPatientId)}`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        if (scansRes.ok) {
          const scansData = await scansRes.json();
          if (Array.isArray(scansData) && scansData.length > 0) {
            setPatientScans(scansData);
          }
        }
      } catch (_) {}
    }, 3000);

    return () => clearInterval(interval);
  }, [isOpen, resolvedPatientId, token, hasUnderProcessScan]);

  // Auto-dismiss upload feedback messages after a brief duration
  useEffect(() => {
    if (!uploadSuccessMsg) return;
    const timer = setTimeout(() => {
      setUploadSuccessMsg('');
    }, 3800);
    return () => clearTimeout(timer);
  }, [uploadSuccessMsg]);

  useEffect(() => {
    if (!uploadErrorMsg) return;
    const timer = setTimeout(() => {
      setUploadErrorMsg('');
    }, 4500);
    return () => clearTimeout(timer);
  }, [uploadErrorMsg]);

  // Fetch full patient data & uploaded scans when drawer opens
  useEffect(() => {
    if (!isOpen || !resolvedPatientId) {
      setFullPatient(null);
      setPatientScans([]);
      setSelectedScanFile(null);
      setSelectedScanPreview(null);
      setUploadSuccessMsg('');
      setUploadErrorMsg('');
      return;
    }

    let isMounted = true;
    setIsLoadingProfile(true);

    const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};

    async function fetchPatientData() {
      try {
        // 1. Fetch Patient Profile
        const pRes = await fetch(`${API_BASE}/api/v1/patients/${encodeURIComponent(resolvedPatientId)}`, {
          headers: authHeaders,
        });
        if (pRes.ok) {
          const pData = await pRes.json();
          if (isMounted) {
            setFullPatient(pData);
            if (Array.isArray(pData.scans)) {
              setPatientScans(pData.scans);
            }
          }
        }

        // 2. Fetch Studies / Scans if not attached to patient profile
        const scansRes = await fetch(`${API_BASE}/api/v1/radiology/studies?patient_id=${encodeURIComponent(resolvedPatientId)}`, {
          headers: authHeaders,
        });
        if (scansRes.ok) {
          const scansData = await scansRes.json();
          if (isMounted && Array.isArray(scansData) && scansData.length > 0) {
            setPatientScans(scansData);
          }
        }
      } catch (err) {
        console.warn('Error loading patient preview:', err);
      } finally {
        if (isMounted) setIsLoadingProfile(false);
      }
    }

    fetchPatientData();

    // Default modality based on queue entry
    if (patient?.modality) {
      setUploadModality(patient.modality);
    } else if (patient?.department) {
      const dept = patient.department.toLowerCase();
      if (dept.includes('derm')) setUploadModality('Dermatoscopy');
      else if (dept.includes('path')) setUploadModality('Pathology Slide');
      else setUploadModality('X-Ray');
    }

    return () => {
      isMounted = false;
    };
  }, [isOpen, resolvedPatientId, token, patient]);

  // Handle file selection for quick upload with automated modality detection
  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setSelectedScanFile(file);
    setUploadErrorMsg('');
    setUploadSuccessMsg('');

    // 1. Instant client-side heuristic detection (0ms latency)
    const clientDetect = detectModalityClientSide(file);
    if (clientDetect) {
      setUploadModality(clientDetect.modality);
      setUploadRegion(clientDetect.region);
      setAutoDetectInfo({
        modality: clientDetect.modality,
        region: clientDetect.region,
        department: clientDetect.department,
        confidence: clientDetect.confidence,
        rationale: clientDetect.rationale,
        source: 'Instant Heuristic',
      });
    }

    if (isPdfFile(file)) {
      setSelectedScanPreview(null);
    } else if (file.type?.startsWith('image/')) {
      const preview = URL.createObjectURL(file);
      setSelectedScanPreview(preview);
    } else {
      setSelectedScanPreview(null);
    }

    // 2. Authoritative server-side detection pipeline (in-depth OCR / DICOM / AI)
    if (token) {
      try {
        setIsDetecting(true);
        const fd = new FormData();
        fd.append('file', file);
        const res = await fetch(`${API_BASE}/api/v1/radiology/detect-modality`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
          body: fd,
        });
        if (res.ok) {
          const srvDetect = await res.json();
          if (srvDetect?.modality) {
            setUploadModality(srvDetect.modality);
            if (srvDetect.anatomical_region) {
              setUploadRegion(srvDetect.anatomical_region);
            }
            setAutoDetectInfo({
              modality: srvDetect.modality,
              region: srvDetect.anatomical_region,
              department: srvDetect.department,
              confidence: srvDetect.confidence || 0.95,
              rationale: srvDetect.rationale,
              source: 'AI Pipeline',
            });
          }
        }
      } catch (err) {
        console.warn('Server modality auto-detection error:', err);
      } finally {
        setIsDetecting(false);
      }
    }
  };

  // Perform Quick Scan Upload with Persistent Background Lifecycle
  const handleExecuteQuickUpload = async (e) => {
    e?.preventDefault();
    if (!selectedScanFile || !resolvedPatientId || isTaskRunning) return;

    const uploadingPdf = isPdfFile(selectedScanFile);
    const isGeneralDoc = uploadingPdf || uploadModality === 'General Reports';

    const patientName = fullPatient?.full_name || patient?.patientName || patient?.name || 'Patient';
    const age = fullPatient?.age ?? patient?.age ?? '';
    const gender = fullPatient?.gender || patient?.gender || '';
    const department = isGeneralDoc && uploadingPdf
      ? 'general'
      : (patient?.department || fullPatient?.department || 'radiology');
    const clinicalIndication = patient?.reason || fullPatient?.clinical_indication || 'Diagnostic screening';

    setUploadErrorMsg('');
    setUploadSuccessMsg('');

    try {
      await startUpload({
        patientId: resolvedPatientId,
        patientName,
        age,
        gender,
        modality: uploadModality || (uploadingPdf ? 'General Reports' : 'X-Ray'),
        region: uploadRegion || (isGeneralDoc ? 'General / Laboratory Panel' : 'Chest / Thorax (PA View)'),
        clinicalIndication,
        department,
        reportType: isGeneralDoc ? 'General' : department,
        file: selectedScanFile,
        doctorId: currentDoctor?.id,
        token,
      });

      setSelectedScanFile(null);
      setSelectedScanPreview(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (err) {
      setUploadErrorMsg(err?.message || 'Failed to initiate diagnostic upload.');
    }
  };

  // Navigation handlers
  const handleGoToPatientTab = () => {
    onClose();
    if (onOpenPatientProfile) {
      onOpenPatientProfile(fullPatient || patient);
    } else if (onNavigate) {
      onNavigate('patients', { patientId: resolvedPatientId, patient: fullPatient || patient });
    }
  };

  const handleStartDiagnose = () => {
    onClose();
    if (onDiagnosePatient) {
      onDiagnosePatient(fullPatient || patient);
    } else if (onNavigate) {
      onNavigate('scans', {
        department: patient?.department || 'radiology',
        patient: fullPatient || patient,
      });
    }
  };

  const parseDateToUtc = (dateStr) => {
    if (!dateStr) return null;
    if (dateStr instanceof Date) return dateStr;
    const s = String(dateStr).trim();
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s) && !s.endsWith('Z') && !/[+-]\d{2}:\d{2}$/.test(s)) {
      return new Date(`${s}Z`);
    }
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? null : d;
  };

  const formatDisplayTime = (timeStr) => {
    if (!timeStr) return null;
    const str = String(timeStr).trim();
    const match = str.match(/^(\d{1,2}):(\d{2})\s*(am|pm)?$/i);
    if (!match) return str;
    let hours = parseInt(match[1], 10);
    const mins = parseInt(match[2], 10);
    let meridiem = (match[3] || '').toUpperCase();
    if (!meridiem) {
      if (hours >= 12 && hours < 24) meridiem = 'PM';
      else if (hours >= 1 && hours <= 7) meridiem = 'PM';
      else meridiem = 'AM';
    }
    const h12 = hours % 12 || 12;
    return `${String(h12).padStart(2, '0')}:${String(mins).padStart(2, '0')} ${meridiem}`;
  };

  const displayName = fullPatient?.full_name || patient?.full_name || patient?.patientName || patient?.name || 'Patient';
  const displayAge = fullPatient?.age ?? patient?.age ?? '--';
  const displayGender = fullPatient?.gender || patient?.gender || 'Unknown';
  const displayDept = patient?.department || fullPatient?.department || 'Radiology';
  const parsedAdmitted = parseDateToUtc(patient?.admitted_at || patient?.created_at || fullPatient?.admitted_at || fullPatient?.created_at);
  const displayTime = formatDisplayTime(patient?.time) || (parsedAdmitted ? parsedAdmitted.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Today');
  const displayDoctor = patient?.doctorName || patient?.doctor_name || fullPatient?.assigned_doctor || 'Attending Physician';
  const displayReason = patient?.clinical_notes || fullPatient?.clinical_notes || patient?.reason || fullPatient?.clinical_indication || 'General Clinical Consultation';
  const statusVal = (patient?.status || patient?.admission_status || fullPatient?.admission_status || '').toUpperCase();
  const isDone = ['COMPLETED', 'DIAGNOSED_RELEASED'].includes(statusVal) || Boolean(patient?.prescriptionReady);
  const isInConsult = ['IN_CONSULTATION', 'IN_DIAGNOSIS'].includes(statusVal);
  const isCalled = statusVal === 'CALLED';
  const isNoShow = statusVal === 'NO_SHOW';
  const isUrgent = (patient?.isUrgent || patient?.urgency === 'STAT' || patient?.priority === 'STAT') && !isDone;

  const initials = displayName
    .split(' ')
    .map((n) => n[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

  // Parse Known Allergies from notes or profile (DOC-010)
  const extractedAllergies = useMemo(() => {
    const fromPatient = parseAllergyList(patient);
    if (fromPatient.length) return fromPatient;
    const fromProfile = parseAllergyList(fullPatient);
    if (fromProfile.length) return fromProfile;
    return parseAllergyList(displayReason);
  }, [displayReason, patient, fullPatient]);

  // Parse Triage Vitals from notes (DOC-009)
  const extractedVitals = useMemo(() => {
    if (!patient) return null;
    const rawNotes = displayReason || '';
    const m = rawNotes.match(/\[Vitals:\s*([^\]]+)\]/i);
    if (m && m[1]) {
      const parts = m[1].split(',').map((s) => s.trim());
      const vitalsObj = {};
      parts.forEach((p) => {
        const [k, v] = p.split(':').map((s) => s?.trim());
        if (k && v) vitalsObj[k.toLowerCase()] = v;
      });
      return vitalsObj;
    }
    return null;
  }, [displayReason, patient]);

  // Keyboard Accessibility: Escape key dismisses drawer (DOC-014)
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !patient) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 overflow-hidden">
        {/* Backdrop overlay */}
        <motion.div
          key="patient-drawer-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={onClose}
          className="absolute inset-0 bg-black/40 backdrop-blur-xs cursor-pointer"
        />

        {/* Slide-over panel from right to left */}
        <div className="fixed inset-y-0 right-0 max-w-full flex pl-10 pointer-events-none">
          <motion.div
            key="patient-drawer-panel"
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', damping: 30, stiffness: 300 }}
            className={`pointer-events-auto relative w-screen max-w-md md:max-w-lg h-full flex flex-col shadow-2xl border-l transition-colors duration-200 ${
              activeDarkMode ? 'bg-[#141924] border-[#272C3A] text-[#EBEFF5]' : 'bg-white border-[#DCE2EA] text-[#16233B]'
            }`}
          >
            {/* Absolute Floating Toast Notification (Zero Layout Shift) */}
            <AnimatePresence>
              {(uploadSuccessMsg || uploadErrorMsg) && (
                <motion.div
                  key="floating-upload-toast"
                  initial={{ opacity: 0, y: -12, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -12, scale: 0.96 }}
                  transition={{ duration: 0.22, ease: 'easeOut' }}
                  className="absolute top-16 left-4 right-4 z-40 pointer-events-auto"
                >
                  {uploadSuccessMsg && (
                    <div className="p-3 rounded-xl bg-[#E8F8F0] dark:bg-[#0E3A25] border border-[#A7E6C3] dark:border-[#1E6B43] text-[#0D7A46] dark:text-[#A7E6C3] text-xs flex items-center justify-between gap-2.5 font-medium shadow-xl backdrop-blur-md">
                      <div className="flex items-center gap-2 min-w-0">
                        <CheckCircle2 className="w-4 h-4 shrink-0 text-[#0D7A46] dark:text-[#A7E6C3]" />
                        <span className="truncate">{uploadSuccessMsg}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setUploadSuccessMsg('')}
                        className="p-1 rounded-md hover:bg-black/5 dark:hover:bg-white/10 opacity-70 hover:opacity-100 cursor-pointer shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  {uploadErrorMsg && (
                    <div className="p-3 rounded-xl bg-[#FDEAEA] dark:bg-[#3D1418] border border-[#F5B5B5] dark:border-[#9E2A2B] text-[#AD1F1F] dark:text-[#FFB4B4] text-xs flex items-center justify-between gap-2.5 font-medium shadow-xl backdrop-blur-md">
                      <div className="flex items-center gap-2 min-w-0">
                        <AlertCircle className="w-4 h-4 shrink-0 text-[#AD1F1F] dark:text-[#FFA3A3]" />
                        <span className="truncate">{uploadErrorMsg}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setUploadErrorMsg('')}
                        className="p-1 rounded-md hover:bg-black/5 dark:hover:bg-white/10 opacity-70 hover:opacity-100 cursor-pointer shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>

            {/* ── 1. DRAWER HEADER ── */}
            <div
              className={`px-5 py-4 border-b flex items-center justify-between shrink-0 ${
                activeDarkMode ? 'bg-[#161B27] border-[#272C3A]' : 'bg-[#F8FAFC] border-[#DCE2EA]'
              }`}
            >
              <div className="flex items-center gap-2">
                <div
                  className={`w-7 h-7 rounded-lg flex items-center justify-center ${
                    activeDarkMode ? 'bg-[#192643] text-[#88ACFC]' : 'bg-[#E7EEFE] text-[#154CC1]'
                  }`}
                >
                  <User className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-xs font-bold text-inherit">
                    Patient Profile Preview
                  </h3>
                  <p className={`text-[10.5px] ${activeDarkMode ? 'text-[#95A0B1]' : 'text-[#637188]'}`}>
                    Queue admission details & diagnostic intake
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                className={`p-1.5 rounded-lg border transition-all cursor-pointer ${
                  activeDarkMode
                    ? 'border-[#272C3A] hover:bg-[#202738] text-[#95A0B1] hover:text-[#EBEFF5]'
                    : 'border-[#DCE2EA] hover:bg-[#EDF2F7] text-[#637188] hover:text-[#16233B]'
                }`}
                title="Close drawer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* ── 2. SCROLLABLE BODY (Minimal, unboxed, easy to scan) ── */}
            <div className="flex-1 overflow-y-auto px-5 py-4 divide-y divide-slate-200/70 dark:divide-slate-800/80 text-xs">
              {/* Patient Identity & Queue Context */}
              <div className="pb-4 space-y-3">
                <div className="flex items-start gap-3">
                  <div
                    className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm shrink-0 ${
                      isUrgent
                        ? 'bg-[#FDEAEA] text-[#AD1F1F]'
                        : isDone
                        ? 'bg-[#E8F8F0] text-[#0D7A46]'
                        : 'bg-[#E7EEFE] text-[#154CC1]'
                    }`}
                  >
                    {initials}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-sm font-bold text-inherit truncate">{displayName}</h2>
                      <span className="font-mono text-[11px] text-[#637188] dark:text-[#95A0B1]">
                        {resolvedPatientId}
                      </span>
                    </div>

                    <p className={`text-[11px] mt-0.5 ${activeDarkMode ? 'text-[#95A0B1]' : 'text-[#637188]'}`}>
                      {displayAge} yrs • {displayGender} • <span className="capitalize">{displayDept}</span>
                    </p>

                    <div className="flex items-center gap-2 mt-1.5 flex-wrap text-[11px]">
                      {isUrgent && (
                        <span className="font-bold text-[#AD1F1F] dark:text-red-400">
                          STAT Priority ·
                        </span>
                      )}
                      {isDone ? (
                        <span className="font-semibold text-[#0D7A46] dark:text-emerald-400 flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>Diagnosis Completed</span>
                        </span>
                      ) : isInConsult ? (
                        <span className="font-semibold text-[#154CC1] dark:text-[#88ACFC] flex items-center gap-1">
                          <Activity className="w-3 h-3" />
                          <span>In Consultation</span>
                        </span>
                      ) : isCalled ? (
                        <span className="font-semibold text-[#154CC1] dark:text-[#88ACFC] flex items-center gap-1">
                          <Stethoscope className="w-3 h-3" />
                          <span>Called to Room</span>
                        </span>
                      ) : isNoShow ? (
                        <span className="font-medium text-slate-500 flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          <span>No Show</span>
                        </span>
                      ) : (
                        <span className="font-semibold text-[#974D0C] dark:text-amber-400 flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          <span>Waiting in Queue</span>
                        </span>
                      )}
                      <span className="text-slate-300 dark:text-slate-700">•</span>
                      <span className="font-mono text-[#637188] dark:text-[#95A0B1]">{displayTime}</span>
                    </div>
                  </div>
                </div>

                {/* Inline Clinical Details */}
                <div className="space-y-1.5 pt-1 text-[11.5px]">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-[#637188] dark:text-[#95A0B1]">Attending</span>
                    <span className="font-semibold text-inherit truncate">{displayDoctor}</span>
                  </div>
                  <div>
                    <span className="text-[10.5px] font-semibold text-[#637188] dark:text-[#95A0B1] block">
                      Chief Complaint / Indication
                    </span>
                    <p className="text-inherit leading-relaxed mt-0.5">{displayReason}</p>
                  </div>
                </div>

                {/* Inline Allergy Warning (No heavy box) */}
                {extractedAllergies.length > 0 && (
                  <div
                    id="drawer-allergy-alert"
                    className="flex items-center gap-1.5 pt-1 text-[11.5px] font-semibold text-[#AD1F1F] dark:text-red-400"
                  >
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>Allergies: {extractedAllergies.join(', ')}</span>
                  </div>
                )}
              </div>

              {/* ── Intake Triage Vitals (Clean flat row, no nested boxes) ── */}
              {extractedVitals && (
                <div id="drawer-vitals-breakdown" className="py-3.5 space-y-2">
                  <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[#637188] dark:text-[#95A0B1] block">
                    Triage Vitals
                  </span>
                  <div className="grid grid-cols-3 gap-x-4 gap-y-2 text-xs">
                    {extractedVitals.bp && (
                      <div>
                        <span className="text-[10px] text-[#637188] dark:text-[#95A0B1] block">BP</span>
                        <span className="font-semibold font-mono">{extractedVitals.bp}</span>
                      </div>
                    )}
                    {extractedVitals.hr && (
                      <div>
                        <span className="text-[10px] text-[#637188] dark:text-[#95A0B1] block">Heart Rate</span>
                        <span className="font-semibold font-mono">{extractedVitals.hr}</span>
                      </div>
                    )}
                    {extractedVitals.spo2 && (
                      <div>
                        <span className="text-[10px] text-[#637188] dark:text-[#95A0B1] block">SpO2</span>
                        <span className="font-semibold font-mono">{extractedVitals.spo2}</span>
                      </div>
                    )}
                    {extractedVitals.temp && (
                      <div>
                        <span className="text-[10px] text-[#637188] dark:text-[#95A0B1] block">Temp</span>
                        <span className="font-semibold font-mono">{extractedVitals.temp}</span>
                      </div>
                    )}
                    {extractedVitals.bmi && (
                      <div>
                        <span className="text-[10px] text-[#637188] dark:text-[#95A0B1] block">BMI</span>
                        <span className="font-semibold font-mono">{extractedVitals.bmi}</span>
                      </div>
                    )}
                    {extractedVitals.wt && (
                      <div>
                        <span className="text-[10px] text-[#637188] dark:text-[#95A0B1] block">Weight</span>
                        <span className="font-semibold font-mono">{extractedVitals.wt}</span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* ── 3. DIAGNOSTIC SCANS & REPORTS (Flat section) ── */}
              <div className="pt-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-xs font-bold text-[#16233B] dark:text-white">
                      Diagnostic Scans & Reports
                    </h4>
                    <span className="text-[11px] text-[#637188] dark:text-[#94A3B8]">
                      {patientScans.length === 0 ? 'No files attached' : `${patientScans.length} on file`}
                    </span>
                  </div>
                  {selectedScanFile && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedScanFile(null);
                        setSelectedScanPreview(null);
                        if (fileInputRef.current) fileInputRef.current.value = '';
                      }}
                      className="text-[11px] font-medium text-slate-500 hover:text-red-600 transition-colors cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>

                {/* Active Running AI Analysis */}
                {hasUnderProcessScan ? (
                  <div className="py-2.5 px-3 rounded-lg bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/60 dark:border-blue-900/40 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 animate-spin shrink-0" />
                        <span className="text-xs font-semibold text-blue-900 dark:text-blue-200 truncate">
                          {activeTask?.status === 'uploading' ? 'Uploading file...' : 'Analyzing scan with AI (under process)...'}
                        </span>
                        {elapsedSecs > 0 && (
                          <span className="text-[10px] text-blue-600/80 dark:text-blue-400 font-mono shrink-0">
                            {elapsedSecs}s
                          </span>
                        )}
                      </div>
                      {activeTask && (
                        <button
                          type="button"
                          onClick={() => cancelTask(activeTask.id, token)}
                          className="text-[11px] font-medium text-red-600 dark:text-red-400 hover:underline cursor-pointer shrink-0"
                        >
                          Cancel
                        </button>
                      )}
                    </div>
                    <div className="h-1 bg-blue-200/60 dark:bg-blue-950 rounded-full overflow-hidden">
                      <div className="h-full bg-blue-600 rounded-full animate-pulse w-3/4" />
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Completed Notification Banner - Only shown if analysis completed and no scan is under process */}
                    {activeTask?.status === 'completed' && !hasUnderProcessScan && (
                      <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/40 flex items-center justify-between gap-2 text-xs text-emerald-800 dark:text-emerald-300">
                        <div className="flex items-center gap-2 min-w-0">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <span className="truncate">
                            AI analysis ready for <span className="font-semibold">{activeTask.fileName}</span>
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {onDiagnosePatient && (
                            <button
                              type="button"
                              onClick={() => {
                                dismissTask(activeTask.id);
                                if (onDiagnosePatient) onDiagnosePatient(patient || { id: resolvedPatientId });
                              }}
                              className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:underline cursor-pointer"
                            >
                              Diagnose
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => dismissTask(activeTask.id)}
                            className="text-emerald-500 hover:text-emerald-700 dark:hover:text-emerald-200 p-0.5 cursor-pointer"
                            title="Dismiss"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Cancelled / Error Notification */}
                    {activeTask?.status === 'cancelled' && (
                      <div className="p-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/40 text-amber-800 dark:text-amber-300 text-xs flex items-center justify-between">
                        <span>Analysis was cancelled.</span>
                        <button
                          type="button"
                          onClick={() => dismissTask(activeTask.id)}
                          className="text-amber-700 dark:text-amber-400 hover:underline font-medium text-[11px] ml-2 cursor-pointer"
                        >
                          Dismiss
                        </button>
                      </div>
                    )}

                    {activeTask?.status === 'error' && (
                      <div className="p-2 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/40 text-red-800 dark:text-red-300 text-xs flex items-center justify-between">
                        <span className="truncate">{activeTask.error || 'Upload failed.'}</span>
                        <button
                          type="button"
                          onClick={() => dismissTask(activeTask.id)}
                          className="text-red-700 dark:text-red-400 hover:underline font-medium text-[11px] ml-2 cursor-pointer"
                        >
                          Dismiss
                        </button>
                      </div>
                    )}

                    {/* Hidden file input */}
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*,.dcm,.zip,.pdf"
                      onChange={handleFileChange}
                      className="hidden"
                    />

                    {/* Compact drop target (when no file selected) */}
                    {!selectedScanFile ? (
                      <div
                        onClick={() => fileInputRef.current?.click()}
                        className="py-3 px-3 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-600 hover:bg-slate-50/70 dark:hover:bg-slate-900/40 text-center cursor-pointer transition-colors"
                      >
                        <div className="flex items-center justify-center gap-1.5 text-xs text-[#16233B] dark:text-slate-200 font-medium">
                          <UploadCloud className="w-3.5 h-3.5 text-slate-400" />
                          <span>Add scan or PDF report</span>
                        </div>
                        <p className="text-[10px] text-[#637188] dark:text-[#94A3B8] mt-0.5">
                          PNG, JPG, DICOM (.dcm), ZIP, or PDF
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {/* Staged file summary row */}
                        <div className="flex items-center justify-between p-2 rounded-lg bg-slate-50 dark:bg-slate-900/50 border border-slate-200/80 dark:border-slate-800">
                          <div className="flex items-center gap-2 min-w-0">
                            {selectedScanPreview ? (
                              <img
                                src={selectedScanPreview}
                                alt="Scan preview"
                                className="w-7 h-7 rounded object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                              />
                            ) : (
                              <FileText className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                            )}
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-[#16233B] dark:text-white truncate">
                                {selectedScanFile.name}
                              </p>
                              <p className="text-[10px] text-[#637188] dark:text-[#94A3B8]">
                                {Math.round(selectedScanFile.size / 1024)} KB
                                {autoDetectInfo && (
                                  <span className="text-blue-600 dark:text-blue-400 ml-1.5 font-medium">
                                    • {autoDetectInfo.modality}
                                  </span>
                                )}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline font-medium cursor-pointer shrink-0"
                          >
                            Change
                          </button>
                        </div>

                        {/* Modality & Region Selects */}
                        <div className="grid grid-cols-2 gap-2 text-xs">
                          <div>
                            <label className="block text-[10px] font-semibold text-[#637188] dark:text-[#94A3B8] mb-1">
                              {isPdfFile(selectedScanFile) || uploadModality === 'General Reports' ? 'Report Type' : 'Modality'}
                            </label>
                            <select
                              value={uploadModality}
                              onChange={(e) => {
                                const val = e.target.value;
                                setUploadModality(val);
                                if (val === 'General Reports' && uploadRegion === 'Chest / Thorax (PA View)') {
                                  setUploadRegion('General / Laboratory Panel');
                                }
                              }}
                              className="w-full px-2 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium focus:outline-none focus:border-blue-500"
                            >
                              {COMMON_MODALITIES.map((mod) => (
                                <option key={mod} value={mod}>{mod}</option>
                              ))}
                            </select>
                          </div>

                          <div>
                            <label className="block text-[10px] font-semibold text-[#637188] dark:text-[#94A3B8] mb-1">
                              {uploadModality === 'General Reports' ? 'Category / Panel' : 'Anatomical Region'}
                            </label>
                            <select
                              value={uploadRegion}
                              onChange={(e) => setUploadRegion(e.target.value)}
                              className="w-full px-2 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium focus:outline-none focus:border-blue-500"
                            >
                              {COMMON_REGIONS.map((reg) => (
                                <option key={reg} value={reg}>{reg}</option>
                              ))}
                            </select>
                          </div>
                        </div>

                        {/* Upload action button */}
                        <button
                          type="button"
                          disabled={isTaskRunning}
                          onClick={handleExecuteQuickUpload}
                          style={{ backgroundColor: themeAccent }}
                          className="w-full py-2 px-3 rounded-lg text-white font-semibold text-xs flex items-center justify-center gap-1.5 transition-opacity cursor-pointer hover:opacity-90 disabled:opacity-50"
                        >
                          <UploadCloud className="w-3.5 h-3.5" />
                          <span>Upload & Analyze</span>
                        </button>
                      </div>
                    )}
                  </>
                )}

                {/* Attached Scans List */}
                {patientScans.length > 0 && (
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-48 overflow-y-auto">
                      {patientScans.map((scan, sIdx) => {
                        const rawUrl = scan.preview_url || scan.preview_image_path;
                        const previewSrc = rawUrl ? resolveMediaUrl(rawUrl) : null;
                        const isPdfOnlyStudy = !previewSrc || String(previewSrc).toLowerCase().endsWith('.pdf');
                        const formattedDate = scan.study_date
                          ? (parseDateToUtc(scan.study_date) || new Date(scan.study_date)).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })
                          : (scan.created_at ? new Date(scan.created_at).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) : 'Today');

                        return (
                          <div
                            key={scan.id || scan.scan_id || sIdx}
                            className="py-2 flex items-center justify-between gap-3 text-xs"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              {!isPdfOnlyStudy ? (
                                <img
                                  src={previewSrc}
                                  alt="Scan thumbnail"
                                  className="w-7 h-7 rounded object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                                />
                              ) : (
                                <div className="w-7 h-7 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center shrink-0">
                                  <FileText className="w-3.5 h-3.5" />
                                </div>
                              )}
                              <div className="min-w-0">
                                <p className="font-semibold text-[#16233B] dark:text-white truncate">
                                  {scan.modality || 'Imaging'} · {scan.anatomical_region || 'Study'}
                                </p>
                                <p className="text-[10px] text-[#637188] dark:text-[#94A3B8]">
                                  {formattedDate}
                                </p>
                              </div>
                            </div>

                            {isScanUnderProcess(scan) ? (
                              <span className="text-[10.5px] font-medium text-amber-600 dark:text-amber-400 flex items-center gap-1 shrink-0">
                                <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                                Under process
                              </span>
                            ) : scan.status === 'FAILED' ? (
                              <span className="text-[10.5px] font-medium text-red-600 dark:text-red-400 shrink-0">
                                Failed
                              </span>
                            ) : (
                              <span className="text-[10.5px] font-medium text-emerald-600 dark:text-emerald-400 shrink-0">
                                Analyzed
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* ── 4. PINNED BOTTOM ACTION BAR ── */}
            <div
              className={`p-4 border-t flex flex-col sm:flex-row items-center gap-2.5 shrink-0 ${
                activeDarkMode ? 'bg-[#161B27] border-[#272C3A]' : 'bg-[#F8FAFC] border-[#DCE2EA]'
              }`}
            >
              {/* Navigate to Patient Profile Tab / Open Full Dossier (DOC-013) */}
              <button
                type="button"
                id="open-full-dossier-btn"
                onClick={handleGoToPatientTab}
                style={{ backgroundColor: themeAccent }}
                className="w-full sm:flex-1 py-2.5 px-4 rounded-xl active:scale-98 text-white font-semibold text-xs flex items-center justify-center gap-2 shadow-xs transition-all cursor-pointer hover:brightness-95"
              >
                <span>Open Full Dossier</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              {/* If onCallPatient is provided and not done, offer Call Patient button */}
              {onCallPatient && !isDone && (
                <button
                  type="button"
                  onClick={() => onCallPatient(fullPatient || patient)}
                  className="w-full sm:w-auto py-2.5 px-3.5 rounded-xl bg-[#E7EEFE] hover:bg-[#d8e6fd] active:scale-98 text-[#154CC1] font-semibold text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer border border-[#246BFD]/30"
                  title="Announce patient call on speaker"
                >
                  <Megaphone className="w-3.5 h-3.5" />
                  <span>Call Patient</span>
                </button>
              )}

              {/* If Doctor and not done, also offer Start Diagnosis button */}
              {isDoctor && !isDone && (
                <button
                  type="button"
                  onClick={handleStartDiagnose}
                  className="w-full sm:w-auto py-2.5 px-4 rounded-xl bg-[#E7EEFE] hover:bg-[#d8e6fd] active:scale-98 text-[#154CC1] font-semibold text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer border border-[#246BFD]/30"
                >
                  <Stethoscope className="w-3.5 h-3.5" />
                  <span>Start Diagnose</span>
                </button>
              )}
            </div>
          </motion.div>
        </div>
      </div>
    </AnimatePresence>
  );
}
