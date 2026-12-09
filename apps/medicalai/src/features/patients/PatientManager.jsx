import React, { useState, useEffect, useMemo, useRef } from 'react';
import { parseAllergyList, withAllergyNote } from '../../utils/allergies';
import { formatApiDetail } from '../../utils/apiError';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import {
  Users,
  UserPlus,
  Plus,
  Search,
  ScanLine,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Trash2,
  Edit3,
  ChevronRight,
  ChevronDown,
  Phone,
  Mail,
  Calendar,
  ShieldCheck,
  RefreshCw,
  Stethoscope,
  Building2,
  FileText,
  AlertCircle,
  Eye,
  Activity,
  ArrowUpRight,
  X,
  HeartPulse,
  SlidersHorizontal,
  Printer,
  Pill,
  Filter,
  RotateCcw,
  ArrowUpDown,
  Lock,
  Check,
  Layers,
} from 'lucide-react';
import StudyUploadModal, { computeNextPatientId } from '../radiology/StudyUploadModal';
import PdfViewerModal from '../radiology/PdfViewerModal';
import ScanViewerModal from '../radiology/ScanViewerModal';
import { resolveMediaUrl } from '../radiology/RadiologyWorkspace';
import { uploadAnalysisManager } from '../../services/uploadAnalysisManager';
import { useAuth } from '../../context/AuthContext';
import { useAppSettings } from '../../context/AppSettingsContext';
import PrescriptionPrintModal from '../prescriptions/PrescriptionPrintModal';
import AuditTrailGraphTree from '../audit/AuditTrailGraphTree';
import AuditTrailDrawer from '../audit/AuditTrailDrawer';
import {
  getPatientPrescriptions,
  fetchPatientPrescriptions,
  apiAddPatientMedication,
  apiDeletePatientMedication,
} from '../prescriptions/prescriptionStore';

const API_BASE = 'http://127.0.0.1:8001';

const MODALITY_FILTERS = [
  { id: 'ALL', label: 'All' },
  { id: 'radiology', label: 'Radiology' },
  { id: 'dermatology', label: 'Dermatology' },
  { id: 'histopathology', label: 'Histopathology' },
  { id: 'ophthalmology', label: 'Ophthalmology' },
];

const MODALITY_DEPARTMENT_MAP = {
  radiology: ['x-ray', 'xray', 'ct', 'mri', 'sonography', 'ultrasound', 'radiology'],
  dermatology: ['dermoscopy', 'dermatology', 'skin', 'melanoma', 'lesion'],
  histopathology: ['histopathology', 'biopsy', 'pathology', 'histo', 'tissue'],
  ophthalmology: ['ophthalmology', 'opthalmology', 'fundus', 'retinal', 'retina', 'oct', 'eye'],
};

export function toLocalIsoDateString(dateObj) {
  const year = dateObj.getFullYear();
  const month = String(dateObj.getMonth() + 1).padStart(2, '0');
  const day = String(dateObj.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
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

export function getPatientIsoDate(patient) {
  if (!patient) return null;
  const raw =
    patient.scheduledDate ||
    patient.scheduled_date ||
    patient.date ||
    patient.admitted_at ||
    patient.created_at ||
    patient.createdAt ||
    patient.timestamp;
  if (!raw) return null;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
    const parsed = parseUtcDate(trimmed);
    if (parsed) return toLocalIsoDateString(parsed);
    if (trimmed.includes('T')) return trimmed.split('T')[0];
  }
  if (raw instanceof Date && !isNaN(raw.getTime())) {
    return toLocalIsoDateString(raw);
  }
  return null;
}

export const DEPARTMENT_OPTIONS = [
  { id: 'ALL', label: 'All departments' },
  { id: 'radiology', label: 'Radiology (Imaging)' },
  { id: 'dermatology', label: 'Dermatology (Skin)' },
  { id: 'histopathology', label: 'Histopathology (Biopsy)' },
  { id: 'ophthalmology', label: 'Ophthalmology (Eye/Fundus)' },
  { id: 'cardiology', label: 'Cardiology (Heart/ECG)' },
  { id: 'neurology', label: 'Neurology (Brain/CNS)' },
  { id: 'orthopedics', label: 'Orthopedics (Skeletal)' },
  { id: 'general_medicine', label: 'General Medicine' },
];

export const STATUS_OPTIONS = [
  { id: 'ALL', label: 'All statuses' },
  { id: 'WAITING', label: 'Waiting / In Queue' },
  { id: 'SCHEDULED', label: 'Scheduled' },
  { id: 'IN_REVIEW', label: 'In Review (Pending Doctor)' },
  { id: 'COMPLETED', label: 'Completed / Discharged' },
  { id: 'CRITICAL', label: 'Critical / Urgent Red Flag' },
];

export function isMockPatient(p) {
  if (!p) return false;
  const legacyMockIds = new Set([
    'PT-DICOM-01',
    'PT-518E21',
    'PT-CC0CBD',
    'PT-8A073B',
    'demo-patient-001',
    'PT-1003',
    'pt-derm-4821',
    'PT-DERM-4821',
    'pt-ophth-9104',
    'PT-OPHTH-9104',
    'pt-histo-3392',
    'PT-HISTO-3392',
    'MRN-78421',
  ]);
  const id = String(p.id || p.patient_id || p.patientId || '');
  if (id && legacyMockIds.has(id)) return true;
  if (id.startsWith('P-2026-') || id.startsWith('demo-') || id.startsWith('MRN-')) return true;
  const name = (p.patientName || p.full_name || '').toLowerCase().trim();
  if (
    name.includes('harish chandra') ||
    name.includes('rohit verma') ||
    name.includes('priyanka nair') ||
    name.includes('kavita joshi') ||
    name.includes('abdul rahman') ||
    name.includes('eleanor vance') ||
    name.includes('eleanor martinez') ||
    name.includes('sarah connor') ||
    name.includes('robert henderson') ||
    name.includes('arthur campbell') ||
    name.includes('mahesh pawar') ||
    name.includes('james wilson')
  ) {
    return true;
  }
  return false;
}

export function getInitials(name) {
  if (!name) return 'PT';
  return String(name)
    .trim()
    .split(/\s+/)
    .map((n) => n[0])
    .filter(Boolean)
    .join('')
    .substring(0, 2)
    .toUpperCase() || 'PT';
}

// All mock data deleted. Only patients added from the dashboard or clinical registry are listed.
const FALLBACK_PATIENTS = [];

export default function PatientManager({
  initialPatient,
  initialPatientId,
  onSelectStudyForWorkspace,
  onNavigateToRadiology,
  onNavigateToSettings,
  onNavigate,
}) {
  const { currentDoctor, token, doctors = [], canAccess } = useAuth();
  const canDeletePatient = canAccess
    ? canAccess('patient_data_delete')
    : (currentDoctor?.role || '').toLowerCase() === 'admin';
  const canEditPatient = true;
  let appSettings = null;
  try {
    appSettings = useAppSettings();
  } catch (_) {}
  const isDarkMode = appSettings?.isDarkMode ?? false;
  const activeTheme = appSettings?.activeTheme;
  const themeBrand = activeTheme?.primary || '#1D3463';
  const themeSoftBg = activeTheme?.softBg || '#E7EEFE';
  const isReceptionist = (currentDoctor?.role || '').toLowerCase() === 'receptionist';

  const queueKey = currentDoctor?.hospital_id
    ? `medai_today_scheduled_queue_${currentDoctor.hospital_id}`
    : 'medai_today_scheduled_queue';

  // Initialize patients synchronously from localStorage queue so UI is populated on frame 1
  const [patients, setPatients] = useState(() => {
    try {
      const activeQueueKey = currentDoctor?.hospital_id
        ? `medai_today_scheduled_queue_${currentDoctor.hospital_id}`
        : 'medai_today_scheduled_queue';
      const queueRaw = localStorage.getItem(activeQueueKey);
      if (queueRaw) {
        const parsed = JSON.parse(queueRaw);
        if (Array.isArray(parsed)) {
          return parsed
            .filter((p) => {
              if (isMockPatient(p)) return false;
              if (currentDoctor?.role === 'superadmin') return true;
              if (currentDoctor?.hospital_id && p.hospital_id && p.hospital_id !== currentDoctor.hospital_id) return false;
              return true;
            })
            .map((qp) => {
              const patId = qp.id || qp.patient_id;
              return {
                patient_id: patId,
                full_name: qp.patientName || qp.full_name || 'Patient',
                age: qp.age ? parseInt(qp.age, 10) : null,
                gender: qp.gender || '',
                dob: qp.dob || null,
                blood_group: qp.blood_group || null,
                contact_phone: qp.contact_phone || '',
                email: qp.email || '',
                emergency_contact: qp.emergency_contact || '',
                clinical_notes: qp.reason || qp.clinical_notes || 'Diagnostic imaging workup.',
                admission_status: qp.status === 'Completed' ? 'DISCHARGED' : 'ADMITTED',
                doctor_id: qp.doctorId || null,
                doctor: {
                  id: qp.doctorId || null,
                  full_name: qp.doctorName || 'Attending Physician',
                  department: qp.department || 'Clinical Department',
                },
                created_at: qp.createdAt || new Date().toISOString(),
                total_scans: 0,
                critical_scans_count: 0,
                scans: [],
              };
            });
        }
      }
    } catch (_) {}
    return [];
  });

  const { patientId: routePatientId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);
  const [selectedPatientId, setSelectedPatientId] = useState(
    () => routePatientId || initialPatientId || initialPatient?.id || initialPatient?.patient_id || null
  );

  // Synchronize when route URL parameter /patients/:patientId changes
  useEffect(() => {
    if (routePatientId) {
      setSelectedPatientId(routePatientId);
    } else if (location.pathname === '/patients' && !initialPatientId && !initialPatient) {
      setSelectedPatientId(null);
    }
  }, [routePatientId, location.pathname, initialPatientId, initialPatient]);

  const handleSelectPatient = (patient) => {
    const id = patient.patient_id || patient.id;
    setSelectedPatientId(id);
    navigate(`/patients/${encodeURIComponent(id)}`, { state: { patient } });
  };
  const [quickPatient, setQuickPatient] = useState(null);
  useEffect(() => {
    if (!quickPatient) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') setQuickPatient(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [quickPatient]);
  const userRole = (currentDoctor?.role || 'doctor').toLowerCase();
  const isDoctor = userRole === 'doctor';
  const isAdmin = userRole === 'admin' || userRole === 'superadmin';

  const [searchQuery, setSearchQuery] = useState('');
  const [filterDepartment, setFilterDepartment] = useState('ALL');
  const [filterDoctor, setFilterDoctor] = useState('ALL');
  const [filterDate, setFilterDate] = useState('ALL');
  const [filterCustomDate, setFilterCustomDate] = useState('');
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [filterGender, setFilterGender] = useState('ALL');
  const [filterAge, setFilterAge] = useState('ALL');
  const [sortColumn, setSortColumn] = useState('name'); // 'name' | 'date' | 'mrn'
  const [sortDirection, setSortDirection] = useState('asc'); // 'asc' | 'desc'
  const [allergiesTooltipVisible, setAllergiesTooltipVisible] = useState(false);
  const [isFilterMenuOpen, setIsFilterMenuOpen] = useState(false);
  const filterMenuRef = useRef(null);

  // Backward compatibility aliases
  const filterModality = filterDepartment;
  const setFilterModality = setFilterDepartment;

  // Close filter popover on click outside or escape key
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (filterMenuRef.current && !filterMenuRef.current.contains(event.target)) {
        setIsFilterMenuOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setIsFilterMenuOpen(false);
      }
    };
    if (isFilterMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isFilterMenuOpen]);
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [uploadPresetPatient, setUploadPresetPatient] = useState(null);
  const [actionLoadingScanId, setActionLoadingScanId] = useState(null);
  const [viewingPdf, setViewingPdf] = useState(null);
  const [viewingScan, setViewingScan] = useState(null);
  const [activeDetailTab, setActiveDetailTab] = useState('scans'); // 'scans' | 'prescriptions' | 'audit'

  // Synchronize when initialPatient or initialPatientId is provided from dashboard
  useEffect(() => {
    const targetId = initialPatientId || initialPatient?.id || initialPatient?.patient_id;
    if (!targetId || isMockPatient(initialPatient)) return;

    setSelectedPatientId(targetId);

    setPatients((prev) => {
      const foundIdx = prev.findIndex(
        (p) =>
          p.patient_id === targetId ||
          p.id === targetId ||
          (p.full_name &&
            (initialPatient?.patientName || initialPatient?.full_name) &&
            String(p.full_name).toLowerCase() ===
              String(initialPatient.patientName || initialPatient.full_name).toLowerCase())
      );

      if (foundIdx >= 0) {
        // Patient exists, enrich with modality or department if needed
        const current = prev[foundIdx];
        if (initialPatient.modality || initialPatient.department) {
          const updated = [...prev];
          updated[foundIdx] = {
            ...current,
            modality: initialPatient.modality || current.modality || 'X-Ray',
            department: initialPatient.department || current.department,
          };
          return updated;
        }
        return prev;
      }

      // Not found, synthesize and prepend with NO default scans
      const synthesized = {
        patient_id: targetId,
        full_name: initialPatient.patientName || initialPatient.full_name || 'Patient',
        age: initialPatient.age ? parseInt(initialPatient.age, 10) : null,
        gender: initialPatient.gender || 'Unknown',
        dob: initialPatient.dob || null,
        blood_group: initialPatient.blood_group || null,
        contact_phone: initialPatient.contact_phone || '',
        email: initialPatient.email || '',
        emergency_contact: initialPatient.emergency_contact || '',
        clinical_notes:
          initialPatient.reason ||
          initialPatient.clinical_notes ||
          'Diagnostic imaging workup and clinical evaluation.',
        admission_status: initialPatient.status === 'Completed' ? 'DISCHARGED' : 'SCHEDULED',
        doctor: {
          id: initialPatient.doctorId || currentDoctor?.id || null,
          full_name: initialPatient.doctorName || currentDoctor?.full_name || 'Attending Physician',
          specialty: initialPatient.department
            ? `${String(initialPatient.department).charAt(0).toUpperCase() + String(initialPatient.department).slice(1)} Specialist`
            : 'Attending Physician',
          department: initialPatient.department || 'Clinical Diagnostic Department',
        },
        doctor_id: initialPatient.doctorId || currentDoctor?.id || null,
        created_at: new Date().toISOString(),
        total_scans: 0,
        critical_scans_count: 0,
        scans: [],
      };
      return [synthesized, ...prev];
    });
  }, [initialPatientId, initialPatient]);

  // Register New Patient State
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createForm, setCreateForm] = useState({
    full_name: '',
    patient_id: '',
    age: '',
    dob: '',
    gender: '',
    blood_group: '',
    contact_phone: '',
    email: '',
    emergency_contact: '',
    clinical_notes: '',
    doctor_id: currentDoctor?.id || '',
  });
  const [isCreatingPatient, setIsCreatingPatient] = useState(false);
  const [createError, setCreateError] = useState(null);

  // Edit Patient State
  const [showEditModal, setShowEditModal] = useState(false);
  const [editingPatient, setEditingPatient] = useState(null);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [editError, setEditError] = useState(null);

  // Delete Modals
  const [patientToDelete, setPatientToDelete] = useState(null);
  const [isDeletingPatient, setIsDeletingPatient] = useState(false);
  const [scanToDelete, setScanToDelete] = useState(null);
  const [isDeletingScan, setIsDeletingScan] = useState(false);

  const getHeaders = () => ({
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  });

  const inFlightPatientsFetchRef = useRef(null);

  const fetchPatients = async () => {
    if (inFlightPatientsFetchRef.current) {
      return inFlightPatientsFetchRef.current;
    }
    const runFetch = async () => {
    try {
      let url = `${API_BASE}/api/v1/patients`;
      let backendData = [];
      try {
        const resp = await fetch(url, { headers: getHeaders() });
        if (resp.ok) {
          const json = await resp.json();
          if (Array.isArray(json)) {
            backendData = json.filter((p) => !isMockPatient(p));
          }
        }
      } catch (e) {
        console.warn('Backend patient fetch offline, loading queued patients:', e);
      }

      // Also read any patients added from the dashboard queue
      let queuePatients = [];
      try {
        const queueRaw = localStorage.getItem(queueKey);
        if (queueRaw) {
          const parsedQueue = JSON.parse(queueRaw);
          if (Array.isArray(parsedQueue)) {
            queuePatients = parsedQueue.filter((p) => {
              if (isMockPatient(p)) return false;
              if (currentDoctor?.role === 'superadmin') return true;
              if (currentDoctor?.hospital_id && p.hospital_id && p.hospital_id !== currentDoctor.hospital_id) return false;
              return true;
            });
          }
        }
      } catch (_) {}

      // Combine backend and dashboard queue patients, merging queue data into backend records
      const combined = [...backendData];
      for (const qp of queuePatients) {
        const patId = qp.id || qp.patient_id;
        if (!patId) continue;

        const existingIdx = combined.findIndex((p) => p.patient_id === patId || p.id === patId);
        if (existingIdx >= 0) {
          // Merge queue details into existing backend patient
          const existing = combined[existingIdx];
          const hasScans = Array.isArray(existing.scans) && existing.scans.length > 0;
          combined[existingIdx] = {
            ...existing,
            full_name: existing.full_name || qp.patientName || qp.full_name || 'Patient',
            age: existing.age ?? (qp.age ? parseInt(qp.age, 10) : null),
            gender: existing.gender || qp.gender || '',
            department: existing.department || qp.department,
            modality: existing.modality || qp.modality || (hasScans ? existing.scans[0]?.modality : 'X-Ray'),
            clinical_notes: existing.clinical_notes || qp.reason || qp.clinical_notes,
            scans: existing.scans || [],
            total_scans: hasScans ? existing.scans.length : 0,
            critical_scans_count: existing.critical_scans_count || (qp.isUrgent ? 1 : 0),
          };
        } else {
          // Add new patient from queue with NO default scans
          combined.push({
            patient_id: patId,
            full_name: qp.patientName || qp.full_name || 'Patient',
            age: qp.age ? parseInt(qp.age, 10) : null,
            gender: qp.gender || '',
            dob: qp.dob || null,
            blood_group: qp.blood_group || null,
            contact_phone: qp.contact_phone || '',
            email: qp.email || '',
            emergency_contact: qp.emergency_contact || '',
            clinical_notes: qp.reason || qp.clinical_notes || 'Diagnostic imaging workup.',
            admission_status: qp.status === 'Completed' ? 'DISCHARGED' : 'ADMITTED',
            doctor_id: qp.doctorId || null,
            doctor: {
              id: qp.doctorId || 'ab4cc897-9623-4caf-97de-ba6431e79b06',
              full_name: qp.doctorName || 'Attending Physician',
              department: qp.department || 'Clinical Department',
            },
            created_at: qp.createdAt || new Date().toISOString(),
            total_scans: 0,
            critical_scans_count: 0,
            scans: [],
          });
        }
      }

      setPatients(combined);
      const targetId = initialPatientId || initialPatient?.id || initialPatient?.patient_id;
      if (targetId && combined.some((p) => p.patient_id === targetId || p.id === targetId)) {
        setSelectedPatientId(targetId);
      } else if (combined.length > 0) {
        setSelectedPatientId((curr) => {
          if (curr && combined.some((p) => p.patient_id === curr || p.id === curr)) {
            return curr;
          }
          return combined[0].patient_id;
        });
      }
    } catch (err) {
      console.warn('Patient fetch warning:', err);
    } finally {
      setIsLoading(false);
    }
    };
    inFlightPatientsFetchRef.current = runFetch().finally(() => {
      setTimeout(() => {
        inFlightPatientsFetchRef.current = null;
      }, 300);
    });
    return inFlightPatientsFetchRef.current;
  };

  useEffect(() => {
    fetchPatients();

    const handlePatientChange = () => fetchPatients();
    window.addEventListener('medai_patient_registered', handlePatientChange);
    window.addEventListener('medai_prescription_updated', handlePatientChange);
    window.addEventListener('storage', handlePatientChange);

    return () => {
      window.removeEventListener('medai_patient_registered', handlePatientChange);
      window.removeEventListener('medai_prescription_updated', handlePatientChange);
      window.removeEventListener('storage', handlePatientChange);
    };
  }, [currentDoctor?.id, currentDoctor?.hospital_id, token]);

  const selectedPatient = useMemo(() => {
    if (!patients || patients.length === 0) {
      if (initialPatient) {
        const targetId = initialPatientId || initialPatient?.id || initialPatient?.patient_id || 'PT-1001';
        return {
          patient_id: targetId,
          full_name: initialPatient.patientName || initialPatient.full_name || 'Patient',
          age: initialPatient.age ? parseInt(initialPatient.age, 10) : null,
          gender: initialPatient.gender || '',
          dob: initialPatient.dob || null,
          blood_group: initialPatient.blood_group || null,
          contact_phone: initialPatient.contact_phone || '',
          email: initialPatient.email || '',
          emergency_contact: initialPatient.emergency_contact || '',
          clinical_notes: initialPatient.reason || initialPatient.clinical_notes || 'Diagnostic imaging workup.',
          admission_status: initialPatient.status === 'Completed' ? 'DISCHARGED' : 'SCHEDULED',
          doctor: {
            id: initialPatient.doctorId || 'ab4cc897-9623-4caf-97de-ba6431e79b06',
            full_name: initialPatient.doctorName || 'Attending Physician',
            specialty: initialPatient.department || 'Diagnostic Specialist',
            department: initialPatient.department || 'Clinical Department',
          },
          doctor_id: initialPatient.doctorId || null,
          created_at: new Date().toISOString(),
          total_scans: 0,
          critical_scans_count: 0,
          scans: [],
        };
      }
      return null;
    }
    if (selectedPatientId) {
      const match = patients.find((p) => p.patient_id === selectedPatientId || p.id === selectedPatientId);
      if (match) return match;
    }
    return patients[0] || null;
  }, [patients, selectedPatientId, initialPatient, initialPatientId]);

  // Prescription Tracking State for Patient Profile (SQLite persistent storage)
  const [patientPrescriptions, setPatientPrescriptions] = useState([]);
  const [selectedPrescriptionToPrint, setSelectedPrescriptionToPrint] = useState(null);
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);
  const [isAddMedModalOpen, setIsAddMedModalOpen] = useState(false);
  const [isSavingMed, setIsSavingMed] = useState(false);
  const [newMedForm, setNewMedForm] = useState({
    name: '',
    dosage: '',
    frequency: '',
    duration: '',
    instructions: '',
  });

  // Clinical Audit Trail Drawer State & Handlers
  const [selectedVisitForDrawer, setSelectedVisitForDrawer] = useState(null);
  const [isAuditDrawerOpen, setIsAuditDrawerOpen] = useState(false);

  const handleDrawerOpenPrescription = (v) => {
    const medsList = v.medications || v.prescriptions || [];
    setSelectedPrescriptionToPrint({
      id: v.id,
      patientId: selectedPatient?.patient_id || '',
      patientName: selectedPatient?.full_name || 'Patient',
      doctorName: v.doctor?.name || v.doctor_name || currentDoctor?.full_name || 'Attending Physician',
      doctorSpecialty: v.doctor?.specialty || v.doctor_specialty || currentDoctor?.department || 'General Medicine',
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

  const handleDrawerOpenScans = (v, scan) => {
    const targetScan = scan || (v.scans && v.scans[0]) || (v.uploaded_scans && v.uploaded_scans[0]);
    if (targetScan) {
      const resolvedUrl = resolveMediaUrl(
        targetScan.preview_url ||
        targetScan.preview_image_path ||
        targetScan.file_path ||
        targetScan.url ||
        targetScan.imageSrc
      );
      setViewingScan({
        id: targetScan.id || targetScan.scan_id || 'scan-view',
        title: `${targetScan.modality || 'Imaging'} · ${targetScan.anatomical_region || 'Study'}`,
        subtitle: targetScan.clinical_indication || 'Clinical Study',
        url: resolvedUrl,
        imageSrc: resolvedUrl,
        preview_url: resolvedUrl,
        enhancedSrc: resolveMediaUrl(targetScan.enhanced_url || targetScan.enhanced_file_path || targetScan.enhancedSrc),
        modality: targetScan.modality || 'X-Ray',
        region: targetScan.anatomical_region || 'Chest',
        patientName: v?.patient?.full_name || v?.patient_name || selectedPatient?.full_name || 'Patient',
        patientId: v?.patient_id || selectedPatient?.patient_id || '',
      });
    }
  };

  const handleDrawerOpenReports = (v, report) => {
    const candidateReports = v?.reports || v?.uploaded_reports || [];
    const targetReport = report || candidateReports[0] || (v?.scans && v.scans.find(s => s.report_pdf_url || s.pdf_url));
    const rawPdf = targetReport?.pdf_url || targetReport?.url || targetReport?.report_pdf_url || (v?.scans && v.scans.find(s => s.report_pdf_url)?.report_pdf_url);
    const pdfUrl = resolveMediaUrl(rawPdf);
    if (pdfUrl || targetReport) {
      setViewingPdf({
        url: pdfUrl,
        name: targetReport?.title || targetReport?.name || `Clinical_Report_${selectedPatient?.patient_id || ''}.pdf`,
        report: targetReport,
        study: {
          ...targetReport,
          patientName: selectedPatient?.full_name || v?.patient_name || 'Patient',
          patientId: selectedPatient?.patient_id || v?.patient_id || '',
          studyDate: targetReport?.study_date || targetReport?.date || v?.visit_date,
          clinicalIndication: targetReport?.clinical_indication || v?.diagnosis,
          impressionList: v?.ai_report?.impression_list || (v?.ai_report?.impression ? [{ text: v.ai_report.impression }] : [{ text: v?.diagnosis || 'Diagnostic Report' }]),
          findingsParagraphs: v?.ai_report?.systematic_findings || v?.ai_report?.summary || [],
          recommendations: v?.ai_report?.recommendations || [],
          extractedReportText: targetReport?.extracted_report_text || v?.ai_report || {},
        },
      });
    }
  };

  const handleDrawerOpenAiReport = (v) => {
    // Audit drawer displays full findings internally
  };

  useEffect(() => {
    if (!selectedPatient?.patient_id) {
      setPatientPrescriptions([]);
      return;
    }

    let isCancelled = false;

    const loadRx = async () => {
      const pid = selectedPatient.patient_id;
      // 1. If selectedPatient was fetched from backend and already includes prescriptions
      if (Array.isArray(selectedPatient.prescriptions) && selectedPatient.prescriptions.length > 0) {
        setPatientPrescriptions(selectedPatient.prescriptions);
        return;
      }

      // 2. Fetch directly from SQLite backend API
      try {
        const remoteRxs = await fetchPatientPrescriptions(pid, token);
        if (!isCancelled && Array.isArray(remoteRxs)) {
          setPatientPrescriptions(remoteRxs);
          return;
        }
      } catch (_) {}

      // 3. Fallback: check local storage strictly by patient_id (no name-based fuzzy match)
      if (!isCancelled) {
        const cached = getPatientPrescriptions(pid);
        setPatientPrescriptions(cached || []);
      }
    };

    loadRx();
    const handleUpdate = () => loadRx();
    window.addEventListener('medai_prescription_updated', handleUpdate);
    return () => {
      isCancelled = true;
      window.removeEventListener('medai_prescription_updated', handleUpdate);
    };
  }, [selectedPatient?.patient_id, token]);

  // Auto-refresh patient profile when a scan is under process
  useEffect(() => {
    const hasUnderProcessScan =
      Array.isArray(selectedPatient?.scans) &&
      selectedPatient.scans.some((s) => {
        const st = String(s.status || '').toUpperCase();
        return (
          st === 'PROCESSING' ||
          st === 'UPLOADED' ||
          uploadAnalysisManager.isScanAnalyzing(
            s.scan_id || s.id,
            s.file_metadata?.original_filename || s.file_metadata?.report_filename
          )
        );
      });
    if (!hasUnderProcessScan || !selectedPatient?.patient_id || !token) return;

    const interval = setInterval(async () => {
      try {
        const res = await fetch(`${API_BASE}/api/v1/patients/${encodeURIComponent(selectedPatient.patient_id)}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          const freshData = await res.json();
          setPatients((prev) =>
            prev.map((p) => (p.patient_id === freshData.patient_id ? { ...p, ...freshData } : p))
          );
        }
      } catch (_) {}
    }, 3000);

    return () => clearInterval(interval);
  }, [selectedPatient?.patient_id, selectedPatient?.scans, token]);

  // Add Medication to Patient Profile & persist to SQLite DB
  const handleAddMedicationSubmit = async (e) => {
    e.preventDefault();
    if (!selectedPatient?.patient_id || !newMedForm.name.trim()) return;
    setIsSavingMed(true);
    try {
      const res = await apiAddPatientMedication(selectedPatient.patient_id, newMedForm, token);
      if (res && res.prescription) {
        setPatientPrescriptions((prev) => {
          const exists = prev.some((p) => p.id === res.prescription.id);
          if (exists) {
            return prev.map((p) => (p.id === res.prescription.id ? res.prescription : p));
          }
          return [res.prescription, ...prev];
        });
      } else {
        const updated = await fetchPatientPrescriptions(selectedPatient.patient_id, token);
        setPatientPrescriptions(updated || []);
      }
      setNewMedForm({
        name: '',
        dosage: '',
        frequency: '',
        duration: '',
        instructions: '',
      });
      setIsAddMedModalOpen(false);
    } catch (err) {
      console.warn('Failed to add medication to SQLite profile:', err);
    } finally {
      setIsSavingMed(false);
    }
  };

  // Delete Medication from Patient Profile in SQLite DB
  const handleDeleteMedication = async (medId) => {
    if (!selectedPatient?.patient_id || !medId) return;
    try {
      await apiDeletePatientMedication(selectedPatient.patient_id, medId, token);
      setPatientPrescriptions((prev) =>
        prev.map((rx) => ({
          ...rx,
          medications: (rx.medications || []).filter(
            (m) => String(m.id) !== String(medId) && String(m.name) !== String(medId)
          ),
        }))
      );
    } catch (err) {
      console.warn('Failed to delete medication from SQLite:', err);
    }
  };

  // Open Edit Demographics Modal
  const handleOpenEditModal = (patient) => {
    const currentModality =
      patient.modality || (patient.scans && patient.scans[0]?.modality) || 'X-Ray';
    setEditingPatient({
      patient_id: patient.patient_id,
      full_name: patient.full_name || '',
      age: patient.age !== null && patient.age !== undefined ? String(patient.age) : '',
      dob: patient.dob || '',
      gender: patient.gender || 'Male',
      blood_group: patient.blood_group || 'O+',
      contact_phone: patient.contact_phone || '',
      email: patient.email || '',
      emergency_contact: patient.emergency_contact || '',
      clinical_notes: patient.clinical_notes || '',
      allergy_text: parseAllergyList(patient).join(', '),
      doctor_id: patient.doctor_id || patient.doctor?.id || currentDoctor?.id || '',
      modality: currentModality,
      scans: Array.isArray(patient.scans) ? patient.scans : [],
    });
    setEditError(null);
    setShowEditModal(true);
  };

  // Save Patient Edit
  const handleSavePatientEdit = async (e) => {
    e.preventDefault();
    if (!editingPatient || !editingPatient.full_name.trim()) {
      setEditError('Patient name cannot be empty.');
      return;
    }

    const phoneDigits = String(editingPatient.contact_phone || '').replace(/\D/g, '');
    if (phoneDigits.length < 7) {
      setEditError('Phone number must be at least 7 digits.');
      return;
    }
    const allergyNames = String(editingPatient.allergy_text || '')
      .split(/[,;]/)
      .map((name) => name.trim())
      .filter(Boolean);
    const clinicalNotes = withAllergyNote(editingPatient.clinical_notes, allergyNames);

    setIsSavingEdit(true);
    setEditError(null);
    try {
      const resp = await fetch(`${API_BASE}/api/v1/patients/${editingPatient.patient_id}`, {
        method: 'PATCH',
        headers: getHeaders(),
        body: JSON.stringify({
          full_name: editingPatient.full_name.trim(),
          age: editingPatient.age ? parseInt(editingPatient.age, 10) : null,
          dob: editingPatient.dob || null,
          gender: editingPatient.gender,
          blood_group: editingPatient.blood_group || null,
          contact_phone: editingPatient.contact_phone.trim(),
          email: editingPatient.email || null,
          emergency_contact: editingPatient.emergency_contact || null,
          clinical_notes: clinicalNotes || null,
          doctor_id: editingPatient.doctor_id || null,
        }),
      });

      if (!resp.ok) {
        const errBody = await resp.json().catch(() => ({}));
        throw new Error(formatApiDetail(errBody.detail, `Could not save patient details (HTTP ${resp.status}).`));
      }

      const updatedPatient = await resp.json();
      const updatedModality = editingPatient.modality || (editingPatient.scans && editingPatient.scans[0]?.modality);
      
      // Sync to localStorage queue
      if (updatedModality) {
        try {
          const queueRaw = localStorage.getItem(queueKey);
          if (queueRaw) {
            const queueList = JSON.parse(queueRaw);
            const updatedQueue = queueList.map((qp) => {
              if (qp.id === editingPatient.patient_id || qp.patientId === editingPatient.patient_id) {
                return {
                  ...qp,
                  patientName: editingPatient.full_name.trim(),
                  age: editingPatient.age ? parseInt(editingPatient.age, 10) : qp.age,
                  gender: editingPatient.gender,
                  modality: updatedModality,
                };
              }
              return qp;
            });
            localStorage.setItem(queueKey, JSON.stringify(updatedQueue));
          }
        } catch (_) {}
      }

      setPatients((prev) =>
        prev.map((p) =>
          p.patient_id === updatedPatient.patient_id
            ? {
                ...p,
                ...updatedPatient,
                contact_phone: updatedPatient.contact_phone || editingPatient.contact_phone.trim(),
                clinical_notes: updatedPatient.clinical_notes || clinicalNotes,
                modality: updatedModality || updatedPatient.modality || p.modality,
                scans: editingPatient.scans || updatedPatient.scans || p.scans,
              }
            : p
        )
      );
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('medai_prescription_updated'));
        window.dispatchEvent(new CustomEvent('medai_queue_updated'));
        window.dispatchEvent(new CustomEvent('medai_audit_trail_updated', { detail: { patientId: editingPatient.patient_id } }));
      }
      setShowEditModal(false);
    } catch (err) {
      setEditError(err.message || 'Could not save patient details.');
    } finally {
      setIsSavingEdit(false);
    }
  };

  // Create New Patient
  const handleCreatePatient = async (e) => {
    e.preventDefault();
    if (!createForm.full_name.trim()) {
      setCreateError('Patient name is required.');
      return;
    }

    setIsCreatingPatient(true);
    setCreateError(null);
    try {
      const resp = await fetch(`${API_BASE}/api/v1/patients`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({
          patient_id: createForm.patient_id.trim() || undefined,
          full_name: createForm.full_name.trim(),
          age: createForm.age ? parseInt(createForm.age, 10) : null,
          dob: createForm.dob || null,
          gender: createForm.gender,
          blood_group: createForm.blood_group || null,
          contact_phone: createForm.contact_phone || null,
          email: createForm.email || null,
          emergency_contact: createForm.emergency_contact || null,
          clinical_notes: createForm.clinical_notes || null,
          doctor_id: createForm.doctor_id || currentDoctor?.id || null,
          hospital_id: currentDoctor?.hospital_id || null,
        }),
      });

      if (!resp.ok) {
        const errData = await resp.json().catch(() => ({}));
        throw new Error(errData.detail || 'Failed to register patient.');
      }

      const newPatient = await resp.json();
      setPatients((prev) => [newPatient, ...prev]);
      setSelectedPatientId(newPatient.patient_id);
      setShowCreateModal(false);
    } catch (err) {
      // Create local fallback patient if offline
      const fallbackId = createForm.patient_id.trim() || `PT-${Math.floor(1000 + Math.random() * 9000)}`;
      const localNewPatient = {
        patient_id: fallbackId,
        full_name: createForm.full_name.trim(),
        age: createForm.age ? parseInt(createForm.age, 10) : null,
        dob: createForm.dob || null,
        gender: createForm.gender,
        blood_group: createForm.blood_group || null,
        contact_phone: createForm.contact_phone || '',
        email: createForm.email || '',
        emergency_contact: createForm.emergency_contact || '',
        clinical_notes: createForm.clinical_notes || '',
        doctor: currentDoctor || {
          full_name: 'Attending Physician',
          specialty: 'Diagnostic Radiology',
          department: 'Center for Clinical AI & Radiology',
        },
        created_at: new Date().toISOString(),
        total_scans: 0,
        critical_scans_count: 0,
        scans: [],
      };
      setPatients((prev) => [localNewPatient, ...prev]);
      setSelectedPatientId(localNewPatient.patient_id);
      setShowCreateModal(false);
    } finally {
      setIsCreatingPatient(false);
    }
  };

  // Confirm Delete Patient
  const handleConfirmDeletePatient = async () => {
    if (!patientToDelete || !canDeletePatient) return;
    const targetId = patientToDelete.patient_id || patientToDelete.id;

    setIsDeletingPatient(true);
    try {
      const resp = await fetch(`${API_BASE}/api/v1/radiology/patients/${encodeURIComponent(targetId)}`, {
        method: 'DELETE',
        headers: getHeaders(),
      });

      if (!resp.ok) {
        console.warn(`Backend delete returned HTTP ${resp.status}`);
      }
    } catch (err) {
      console.warn('Backend delete error (offline fallback):', err);
    }

    // 1. Update PatientManager local state
    const remaining = patients.filter((p) => (p.patient_id || p.id) !== targetId);
    setPatients(remaining);
    if (selectedPatientId === targetId) {
      setSelectedPatientId(remaining.length > 0 ? remaining[0].patient_id : null);
    }
    setPatientToDelete(null);

    // 2. Remove patient from today scheduled queue in localStorage (so it deletes from Dashboard)
    try {
      const queueRaw = localStorage.getItem(queueKey);
      if (queueRaw) {
        const queueList = JSON.parse(queueRaw);
        if (Array.isArray(queueList)) {
          const updatedQueue = queueList.filter(
            (qp) => (qp.id || qp.patientId || qp.patient_id) !== targetId
          );
          localStorage.setItem(queueKey, JSON.stringify(updatedQueue));
        }
      }
    } catch (_) {}

    // 3. Remove associated prescriptions from localStorage
    try {
      const rxKey = 'medai_patient_prescriptions';
      const storedRx = localStorage.getItem(rxKey);
      if (storedRx) {
        const parsedRx = JSON.parse(storedRx);
        if (Array.isArray(parsedRx)) {
          const filteredRx = parsedRx.filter(
            (r) => (r.patientId || r.patient_id) !== targetId
          );
          localStorage.setItem(rxKey, JSON.stringify(filteredRx));
        }
      }
    } catch (_) {}

    // 4. Dispatch synchronization events to update Dashboard immediately
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('medai_prescription_updated'));
      window.dispatchEvent(new CustomEvent('medai_patient_registered'));
      window.dispatchEvent(new Event('storage'));
    }

    setIsDeletingPatient(false);
  };

  // Confirm Delete Scan
  const handleConfirmDeleteScan = async () => {
    if (!scanToDelete) return;
    setIsDeletingScan(true);
    try {
      const resp = await fetch(`${API_BASE}/api/v1/radiology/studies/${scanToDelete.scan_id}`, {
        method: 'DELETE',
        headers: getHeaders(),
      });
      if (!resp.ok) {
        throw new Error('Failed to delete study');
      }
      await fetchPatients();
      setScanToDelete(null);
    } catch (err) {
      // Offline local removal
      setPatients((prev) =>
        prev.map((p) => ({
          ...p,
          scans: (p.scans || []).filter((s) => s.scan_id !== scanToDelete.scan_id),
          total_scans: Math.max(0, (p.total_scans || 1) - 1),
        }))
      );
      setScanToDelete(null);
    } finally {
      setIsDeletingScan(false);
    }
  };

  // Directly update scan modality from patient profile
  const handleUpdateScanModality = (patientId, scanId, newModality) => {
    setPatients((prev) =>
      prev.map((p) => {
        if (p.patient_id !== patientId) return p;
        const updatedScans = (p.scans || []).map((s) => {
          if (s.scan_id !== scanId) return s;
          return {
            ...s,
            modality: newModality,
          };
        });
        return {
          ...p,
          modality: newModality,
          scans: updatedScans,
        };
      })
    );

    // Sync to today scheduled queue in localStorage
    try {
      const queueRaw = localStorage.getItem(queueKey);
      if (queueRaw) {
        const queueList = JSON.parse(queueRaw);
        const updatedQueue = queueList.map((qp) => {
          if (qp.id === patientId || qp.patientId === patientId || qp.patient_id === patientId) {
            return { ...qp, modality: newModality };
          }
          return qp;
        });
        localStorage.setItem(queueKey, JSON.stringify(updatedQueue));
      }
    } catch (_) {}

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('medai_prescription_updated'));
    }
  };

  // Open study directly in Radiology Workspace
  const handleOpenStudyInWorkspace = async (scan) => {
    if (!scan || isAdmin) return;
    setActionLoadingScanId(scan.scan_id);
    try {
      let studyDetail = null;
      try {
        const resp = await fetch(`${API_BASE}/api/v1/radiology/${scan.scan_id}`, {
          headers: getHeaders(),
        });
        if (resp.ok) {
          studyDetail = await resp.json();
        }
      } catch (_) {}

      if (!studyDetail) {
        studyDetail = {
          id: scan.scan_id,
          scan_id: scan.scan_id,
          patient_id: selectedPatient?.patient_id || '',
          patient_name: selectedPatient?.full_name || 'Patient',
          age: selectedPatient?.age ?? null,
          gender: selectedPatient?.gender || '',
          modality: scan.modality || selectedPatient?.modality || 'X-Ray',
          anatomical_region: scan.anatomical_region || 'Diagnostic Region',
          clinical_indication: scan.clinical_indication || 'Clinical follow-up.',
          study_date: scan.study_date || new Date().toISOString(),
          status: scan.status || 'AWAITING_REVIEW',
          preview_url: scan.preview_url,
          enhanced_url: scan.enhanced_url || scan.preview_url,
          imageSrc: scan.preview_url,
          enhancedSrc: scan.enhanced_url || scan.preview_url,
          scans: selectedPatient?.scans || [scan],
        };
      } else {
        studyDetail.scans = selectedPatient?.scans || (studyDetail.scans?.length ? studyDetail.scans : [scan]);
        studyDetail.preview_url = studyDetail.preview_url || scan.preview_url;
        studyDetail.imageSrc = studyDetail.imageSrc || studyDetail.preview_url || scan.preview_url;
        studyDetail.enhanced_url = studyDetail.enhanced_url || scan.enhanced_url || studyDetail.preview_url;
        studyDetail.enhancedSrc = studyDetail.enhancedSrc || studyDetail.enhanced_url;
      }

      if (onSelectStudyForWorkspace) {
        onSelectStudyForWorkspace(studyDetail);
      } else if (onNavigateToRadiology) {
        onNavigateToRadiology();
      }
    } catch (err) {
      console.warn('Error navigating to workspace:', err);
    } finally {
      setActionLoadingScanId(null);
    }
  };

  // Open whole patient in Workspace
  const handleOpenPatientInWorkspace = () => {
    if (!selectedPatient || isAdmin) return;
    if (selectedPatient.scans && selectedPatient.scans.length > 0) {
      handleOpenStudyInWorkspace(selectedPatient.scans[0]);
    } else if (onSelectStudyForWorkspace) {
      onSelectStudyForWorkspace({
        patient_id: selectedPatient.patient_id,
        patientId: selectedPatient.patient_id,
        patient_name: selectedPatient.full_name,
        full_name: selectedPatient.full_name,
        age: selectedPatient.age,
        gender: selectedPatient.gender,
        department: selectedPatient.department || 'radiology',
        clinical_notes: selectedPatient.clinical_notes || selectedPatient.notes || '',
        scans: [],
      });
    } else if (onNavigateToRadiology) {
      onNavigateToRadiology();
    }
  };

  const handleUploadSuccess = async (studyDetail) => {
    setShowUploadModal(false);
    await fetchPatients();
    if (studyDetail && studyDetail.patient_id) {
      setSelectedPatientId(studyDetail.patient_id);
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('medai_study_uploaded', { detail: studyDetail }));
    }
  };

  // Available departments combining defaults and registered patients
  const availableDepartments = useMemo(() => {
    const map = new Map();
    DEPARTMENT_OPTIONS.forEach((d) => {
      if (d.id !== 'ALL') map.set(d.id.toLowerCase(), d);
    });
    patients.forEach((p) => {
      if (p.department && typeof p.department === 'string') {
        const key = p.department.toLowerCase().trim();
        if (!map.has(key)) {
          map.set(key, {
            id: key,
            label: p.department.charAt(0).toUpperCase() + p.department.slice(1),
          });
        }
      }
    });
    return [{ id: 'ALL', label: 'All departments' }, ...Array.from(map.values())];
  }, [patients]);

  // Available doctors combining logged in doctor and hospital doctors roster
  const availableDoctors = useMemo(() => {
    const list = [{ id: 'ALL', label: 'All doctors' }];
    const currentRole = (currentDoctor?.role || 'doctor').toLowerCase();
    const isPhysician = !['receptionist', 'admin', 'superadmin'].includes(currentRole);
    if (currentDoctor && isPhysician) {
      list.push({
        id: 'MY_PATIENTS',
        label: `My patients (${currentDoctor.full_name?.split(',')[0] || 'My Roster'})`,
      });
    }
    (doctors || []).forEach((d) => {
      const role = (d.role || 'doctor').toLowerCase();
      if (!['doctor', 'radiologist'].includes(role)) return;
      if (!currentDoctor || d.id !== currentDoctor.id || !isPhysician) {
        list.push({
          id: d.id,
          label: `${d.full_name} — ${d.specialty || d.department || 'Physician'}`,
        });
      }
    });
    return list;
  }, [doctors, currentDoctor]);

  const todayFormatted = useMemo(() => {
    const now = new Date();
    return now.toLocaleDateString('en-US', { day: 'numeric', month: 'short' });
  }, []);

  const DATE_OPTIONS = useMemo(
    () => [
      { id: 'ALL', label: 'All dates' },
      { id: 'TODAY', label: `Today (${todayFormatted})` },
      { id: 'YESTERDAY', label: 'Yesterday' },
      { id: 'WEEK', label: 'Past 7 days' },
      { id: 'MONTH', label: 'Past 30 days' },
      { id: 'CUSTOM', label: 'Specific date...' },
    ],
    [todayFormatted]
  );

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (filterDepartment !== 'ALL') count++;
    if (filterDoctor !== 'ALL') count++;
    if (filterDate !== 'ALL') count++;
    if (filterStatus !== 'ALL') count++;
    if (filterGender !== 'ALL') count++;
    if (filterAge !== 'ALL') count++;
    return count;
  }, [filterDepartment, filterDoctor, filterDate, filterStatus, filterGender, filterAge]);

  const handleResetAllFilters = () => {
    setFilterDepartment('ALL');
    setFilterDoctor('ALL');
    setFilterDate('ALL');
    setFilterCustomDate('');
    setFilterStatus('ALL');
    setFilterGender('ALL');
    setFilterAge('ALL');
    setSearchQuery('');
  };

  // Filtered patients list
  const filteredPatients = useMemo(() => {
    return patients.filter((patient) => {
      const q = (searchQuery || '').toLowerCase().trim();
      const patientScans = Array.isArray(patient.scans) ? patient.scans : [];
      const fullName = String(patient.full_name || patient.patientName || '').toLowerCase();
      const patId = String(patient.patient_id || patient.id || '').toLowerCase();
      const phone = String(patient.contact_phone || '').toLowerCase();
      const notes = String(patient.clinical_notes || patient.reason || '').toLowerCase();
      const docName = String(patient.doctor?.full_name || patient.doctorName || '').toLowerCase();

      // 1. Search Query
      const matchesSearch =
        !q ||
        fullName.includes(q) ||
        patId.includes(q) ||
        phone.includes(q) ||
        notes.includes(q) ||
        docName.includes(q) ||
        patientScans.some(
          (s) =>
            String(s.anatomical_region || '').toLowerCase().includes(q) ||
            String(s.clinical_indication || '').toLowerCase().includes(q) ||
            String(s.modality || '').toLowerCase().includes(q)
        );

      // 2. Department Filter
      let matchesDepartment = true;
      if (filterDepartment !== 'ALL') {
        const target = filterDepartment.toLowerCase();
        const pDept = String(patient.department || '').toLowerCase();
        const docDept = String(patient.doctor?.department || patient.doctor?.specialty || '').toLowerCase();
        const pMod = String(patient.modality || '').toLowerCase();
        const pReason = String(patient.reason || patient.clinical_notes || '').toLowerCase();
        const targetTerms = MODALITY_DEPARTMENT_MAP[target] || [target];

        matchesDepartment =
          (pDept && (pDept.includes(target) || target.includes(pDept))) ||
          (docDept && docDept.includes(target)) ||
          targetTerms.some((term) => pMod.includes(term) || pReason.includes(term)) ||
          patientScans.some((s) => {
            const sDept = String(s.department || '').toLowerCase();
            const sMod = String(s.modality || '').toLowerCase();
            const sReg = String(s.anatomical_region || '').toLowerCase();
            const sInd = String(s.clinical_indication || '').toLowerCase();
            return (
              sDept.includes(target) ||
              targetTerms.some((term) => sMod.includes(term) || sReg.includes(term) || sInd.includes(term))
            );
          });
      }

      // 3. Doctor Filter
      let matchesDoctor = true;
      if (filterDoctor !== 'ALL') {
        if (filterDoctor === 'MY_PATIENTS') {
          if (currentDoctor) {
            const curId = currentDoctor.id;
            const curName = (currentDoctor.full_name || '').toLowerCase();
            matchesDoctor =
              patient.doctor_id === curId ||
              patient.doctor?.id === curId ||
              (docName && curName && (docName.includes(curName) || curName.includes(docName))) ||
              (!patient.doctor_id && !patient.doctor?.id && !patient.doctorName);
          }
        } else {
          // Specific doctor selected
          const targetDoc = doctors.find((d) => d.id === filterDoctor);
          const targetName = targetDoc ? String(targetDoc.full_name || '').toLowerCase() : '';
          matchesDoctor =
            patient.doctor_id === filterDoctor ||
            patient.doctor?.id === filterDoctor ||
            (targetName && docName && (docName.includes(targetName) || targetName.includes(docName)));
        }
      }

      // 4. Date Filter
      let matchesDate = true;
      if (filterDate !== 'ALL') {
        const pIso = getPatientIsoDate(patient);
        if (!pIso) {
          matchesDate = false;
        } else {
          const today = new Date();
          const todayIso = toLocalIsoDateString(today);

          if (filterDate === 'TODAY') {
            matchesDate = pIso === todayIso;
          } else if (filterDate === 'YESTERDAY') {
            const yest = new Date(today);
            yest.setDate(yest.getDate() - 1);
            const yestIso = toLocalIsoDateString(yest);
            matchesDate = pIso === yestIso;
          } else if (filterDate === 'WEEK') {
            const pTime = new Date(`${pIso}T00:00:00`).getTime();
            const todayStart = new Date(`${todayIso}T00:00:00`).getTime();
            const diffDays = (todayStart - pTime) / (1000 * 60 * 60 * 24);
            matchesDate = diffDays >= -1 && diffDays <= 7;
          } else if (filterDate === 'MONTH') {
            const pTime = new Date(`${pIso}T00:00:00`).getTime();
            const todayStart = new Date(`${todayIso}T00:00:00`).getTime();
            const diffDays = (todayStart - pTime) / (1000 * 60 * 60 * 24);
            matchesDate = diffDays >= -1 && diffDays <= 30;
          } else if (filterDate === 'CUSTOM') {
            matchesDate = !filterCustomDate || pIso === filterCustomDate;
          }
        }
      }

      // 5. Status Filter
      let matchesStatus = true;
      if (filterStatus !== 'ALL') {
        const pStatus = String(patient.status || '').toUpperCase();
        const admStatus = String(patient.admission_status || '').toUpperCase();
        const hasCritical =
          patient.critical_scans_count > 0 ||
          Boolean(patient.isUrgent) ||
          patientScans.some((s) => s.has_critical_red_flag);

        if (filterStatus === 'CRITICAL') {
          matchesStatus = hasCritical;
        } else if (filterStatus === 'WAITING') {
          matchesStatus =
            pStatus === 'WAITING' ||
            admStatus === 'WAITING' ||
            (!patient.prescriptionReady && pStatus !== 'COMPLETED' && admStatus !== 'DISCHARGED');
        } else if (filterStatus === 'SCHEDULED') {
          matchesStatus = pStatus === 'SCHEDULED' || admStatus === 'SCHEDULED';
        } else if (filterStatus === 'IN_REVIEW') {
          matchesStatus =
            pStatus === 'IN REVIEW' ||
            pStatus === 'IN_REVIEW' ||
            pStatus === 'AWAITING' ||
            patientScans.some((s) => s.status === 'AWAITING_REVIEW');
        } else if (filterStatus === 'COMPLETED') {
          matchesStatus =
            pStatus === 'COMPLETED' ||
            admStatus === 'DISCHARGED' ||
            Boolean(patient.prescriptionReady);
        }
      }

      // 6. Gender Filter
      let matchesGender = true;
      if (filterGender !== 'ALL') {
        matchesGender = String(patient.gender || '').toLowerCase() === filterGender.toLowerCase();
      }

      // 7. Age Bracket Filter
      let matchesAge = true;
      if (filterAge !== 'ALL') {
        const pAge = typeof patient.age === 'number' ? patient.age : parseInt(patient.age, 10);
        if (isNaN(pAge)) {
          matchesAge = false;
        } else if (filterAge === '<18') {
          matchesAge = pAge < 18;
        } else if (filterAge === '18-64') {
          matchesAge = pAge >= 18 && pAge <= 64;
        } else if (filterAge === '65+') {
          matchesAge = pAge >= 65;
        }
      }

      return matchesSearch && matchesDepartment && matchesDoctor && matchesDate && matchesStatus && matchesGender && matchesAge;
    });
  }, [
    patients,
    searchQuery,
    filterDepartment,
    filterDoctor,
    filterDate,
    filterCustomDate,
    filterStatus,
    filterGender,
    filterAge,
    currentDoctor,
    doctors,
  ]);

  // Sorted patients list (PAT-005)
  const sortedPatients = useMemo(() => {
    return [...filteredPatients].sort((a, b) => {
      let comp = 0;
      if (sortColumn === 'name') {
        const nameA = String(a.full_name || a.patientName || '').toLowerCase();
        const nameB = String(b.full_name || b.patientName || '').toLowerCase();
        comp = nameA.localeCompare(nameB);
      } else if (sortColumn === 'date') {
        const dA = new Date(a.created_at || a.admission_date || 0).getTime();
        const dB = new Date(b.created_at || b.admission_date || 0).getTime();
        comp = dA - dB;
      } else if (sortColumn === 'mrn') {
        const mrnA = String(a.patient_id || a.id || '').toLowerCase();
        const mrnB = String(b.patient_id || b.id || '').toLowerCase();
        comp = mrnA.localeCompare(mrnB);
      }
      return sortDirection === 'asc' ? comp : -comp;
    });
  }, [filteredPatients, sortColumn, sortDirection]);

  // Aggregate stats
  const totalPatientsCount = patients.length;
  const myPatientsCount = useMemo(() => {
    if (!currentDoctor) return patients.length;
    return patients.filter((p) => {
      if (p.doctor_id === currentDoctor.id || p.doctor?.id === currentDoctor.id) return true;
      const docName = (p.doctor?.full_name || p.doctorName || '').toLowerCase();
      const curName = (currentDoctor.full_name || '').toLowerCase();
      if (docName && curName && (docName.includes(curName) || curName.includes(docName))) return true;
      if (!p.doctor_id && !p.doctor?.id && !p.doctorName) return true;
      return false;
    }).length;
  }, [patients, currentDoctor]);

  const totalScansCount = patients.reduce((acc, p) => acc + (p.total_scans || (p.scans ? p.scans.length : 0)), 0);
  const totalCriticalCount = patients.reduce(
    (acc, p) => acc + (p.critical_scans_count || (p.scans ? p.scans.filter((s) => s.has_critical_red_flag).length : 0)),
    0
  );

  return (
    <div className={`w-full h-full flex-1 min-h-0 flex flex-col overflow-hidden transition-colors ${
      isDarkMode ? 'bg-[#111827] text-white' : 'bg-white text-[#16233B]'
    }`}>
      {/* ── Top Bar: Seamless Header with Instant Actions ── */}
      <header className={`shrink-0 px-6 py-3 border-b flex flex-wrap items-center justify-between gap-3 transition-colors ${
        isDarkMode ? 'border-[#1F2937] bg-[#111827]' : 'border-[#E2E8F0] bg-white'
      }`}>
        {/* Title & Patient Count */}
        <div className="flex items-center gap-2.5">
          <h1 className={`text-base font-semibold tracking-tight ${isDarkMode ? 'text-white' : 'text-[#16233B]'}`}>
            {isDoctor ? `${currentDoctor?.full_name || 'Doctor'}’s Patients` : 'Patient Registry'}
          </h1>
          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-[#F1F5F9] dark:bg-[#1E2536] text-[#637188] dark:text-[#94A3B8] border border-[#DCE2EA] dark:border-[#2A3447]">
            {filteredPatients.length} {filteredPatients.length === 1 ? 'patient' : 'patients'}
          </span>
          {totalCriticalCount > 0 && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-[#FDEAEA] text-[#AD1F1F] border border-[#F5B5B5]">
              <span className="w-1.5 h-1.5 rounded-full bg-[#AD1F1F] animate-pulse" />
              {totalCriticalCount} critical
            </span>
          )}
        </div>

        {/* Global Action: Register Patient + Refresh */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={fetchPatients}
            title="Refresh patient registry"
            className="p-1.5 text-[#637188] hover:text-[#16233B] dark:text-[#94A3B8] dark:hover:text-white bg-white dark:bg-[#181F2E] border border-[#DCE2EA] dark:border-[#2E3B52] rounded-lg hover:bg-[#F8FAFC] dark:hover:bg-[#20293D] transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-[#246BFD]' : ''}`} />
          </button>
          <button
            type="button"
            onClick={async () => {
              const defaultNextId = computeNextPatientId(patients);
              setCreateForm({
                full_name: '',
                patient_id: defaultNextId,
                age: '',
                dob: '',
                gender: '',
                blood_group: '',
                contact_phone: '',
                email: '',
                emergency_contact: '',
                clinical_notes: '',
                doctor_id: currentDoctor?.id || '',
              });
              setCreateError(null);
              setShowCreateModal(true);

              try {
                const res = await fetch(`${API_BASE}/api/v1/patients/next-id`, {
                  headers: getHeaders(),
                });
                if (res.ok) {
                  const data = await res.json();
                  if (data?.next_patient_id) {
                    setCreateForm((prev) => ({
                      ...prev,
                      patient_id: data.next_patient_id,
                    }));
                  }
                }
              } catch (_) {}
            }}
            id="btn-add-patient"
            style={{ backgroundColor: themeBrand }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white rounded-lg hover:brightness-90 transition-all shadow-xs cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Register patient</span>
          </button>
        </div>
      </header>

      {/* ── Main Content: 2-Column Master-Detail Layout ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 flex-1 min-h-0 overflow-hidden">
        {/* ── LEFT: Patient Roster List (4 cols) ── */}
        <div className={`lg:col-span-4 border-r flex flex-col h-full min-h-0 transition-colors ${
          isDarkMode ? 'bg-[#111827] border-[#1F2937]' : 'bg-white border-[#E2E8F0]'
        }`}>
          {/* Header */}
          <div className="flex items-center justify-between p-3.5 pb-2 border-b border-[#F1F5F9] dark:border-[#1F2937] shrink-0">
            <div className="flex items-center gap-2">
              <span className={`text-xs font-semibold ${isDarkMode ? 'text-white' : 'text-[#16233B]'}`}>
                Patient Roster
              </span>
              <span className="text-[11px] px-1.5 py-0.2 rounded font-mono font-medium bg-[#F1F5F9] dark:bg-[#1E2536] text-[#637188] dark:text-[#94A3B8]">
                {filteredPatients.length}
              </span>
            </div>
            <span className="text-[11px] text-[#637188] dark:text-[#94A3B8] font-mono">
              {filteredPatients.length === patients.length ? 'All records' : 'Filtered'}
            </span>
          </div>

          {/* Search & Filter Toolbar inside Patient List */}
          <div className="flex items-center gap-1.5 w-full p-3.5 pt-2.5 pb-2 relative shrink-0">
            {/* Search Input */}
            <div className="relative flex-1 min-w-0">
              <Search className="w-3.5 h-3.5 text-[#637188] absolute left-2.5 top-2.5" />
              <input
                id="patient-search-input"
                type="text"
                className={`w-full pl-7.5 pr-7 h-8 text-xs rounded-lg border outline-none transition-all placeholder:text-[#637188] ${
                  isDarkMode
                    ? 'bg-[#181F2E] text-white border-[#2E3B52] focus:border-[#4C80F0] focus:bg-[#20293D]'
                    : 'bg-[#F8FAFC] text-[#16233B] border-[#D0D8E1] focus:border-[#1D3463] focus:bg-white'
                }`}
                placeholder="Search patient, MRN, notes..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-2 text-[#637188] hover:text-[#16233B] dark:hover:text-white text-xs cursor-pointer"
                  title="Clear search query"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Filter Button & Popover */}
            <div className="relative shrink-0" ref={filterMenuRef}>
              <button
                id="patient-filter-btn"
                type="button"
                onClick={() => setIsFilterMenuOpen((prev) => !prev)}
                style={
                  activeFilterCount > 0
                    ? { backgroundColor: themeBrand, borderColor: themeBrand, color: '#FFFFFF' }
                    : {}
                }
                className={`h-8 px-2.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer shadow-xs active:scale-98 shrink-0 ${
                  activeFilterCount > 0
                    ? 'text-white'
                    : isDarkMode
                    ? 'bg-[#181F2E] text-[#94A3B8] border-[#242A38] hover:text-white hover:bg-[#20293D]'
                    : 'bg-[#F8FAFC] text-[#16233B] border-[#D0D8E1] hover:bg-white'
                }`}
                title="Filter patient database"
              >
                <Filter className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Filters</span>
                {activeFilterCount > 0 && (
                  <span className="min-w-4 h-4 px-1 rounded-full bg-white text-[#1D3463] text-[10px] font-bold flex items-center justify-center shrink-0">
                    {activeFilterCount}
                  </span>
                )}
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform duration-150 ${
                    isFilterMenuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {/* Filter Popover Dropdown */}
              {isFilterMenuOpen && (
                <div
                  className={`absolute left-0 sm:left-auto sm:right-0 top-full mt-1.5 w-76 sm:w-80 rounded-2xl border shadow-xl z-50 p-3.5 flex flex-col gap-3 transition-all ${
                    isDarkMode
                      ? 'bg-[#161B27] border-[#262C3C] text-white shadow-black/50'
                      : 'bg-white border-[#DCE2EA] text-[#16233B] shadow-[0_12px_32px_rgba(20,40,80,0.14)]'
                  }`}
                >
                  {/* Popover Header */}
                  <div className="flex items-center justify-between pb-2 border-b border-inherit/40 shrink-0">
                    <div className="flex items-center gap-1.5">
                      <Filter className="w-3.5 h-3.5" style={{ color: themeBrand }} />
                      <span className="text-xs font-semibold">Patient filters</span>
                      {activeFilterCount > 0 && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#EBF3FE] text-[#1D3463] dark:bg-[#192643] dark:text-[#88ACFC]">
                          {activeFilterCount} active
                        </span>
                      )}
                    </div>
                    {activeFilterCount > 0 && (
                      <button
                        type="button"
                        onClick={handleResetAllFilters}
                        className="text-[11px] font-semibold text-[#AD1F1F] dark:text-[#F87171] hover:underline cursor-pointer flex items-center gap-1"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Reset</span>
                      </button>
                    )}
                  </div>

                  {/* 1. Filter by Department */}
                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-semibold flex items-center justify-between text-[#637188] dark:text-[#94A3B8]">
                      <span className="flex items-center gap-1.5">
                        <Building2 className="w-3.5 h-3.5" />
                        <span>Department</span>
                      </span>
                      {filterDepartment !== 'ALL' && (
                        <button
                          type="button"
                          onClick={() => setFilterDepartment('ALL')}
                          className="text-[10px] text-[#246BFD] hover:underline cursor-pointer font-medium"
                        >
                          Clear
                        </button>
                      )}
                    </label>
                    <select
                      id="patient-dept-filter"
                      value={filterDepartment}
                      onChange={(e) => setFilterDepartment(e.target.value)}
                      className={`h-8 px-2 text-xs rounded-lg border outline-none cursor-pointer transition-colors ${
                        isDarkMode
                          ? 'bg-[#1E2536] text-white border-[#2E3B52] focus:border-[#4C80F0]'
                          : 'bg-[#F8FAFC] text-[#16233B] border-[#D0D8E1] focus:border-[#1D3463]'
                      }`}
                    >
                      {availableDepartments.map((dept) => (
                        <option key={dept.id} value={dept.id}>
                          {dept.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* 1b. Filter by Gender (PAT-004) */}
                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-semibold flex items-center justify-between text-[#637188] dark:text-[#94A3B8]">
                      <span>Gender</span>
                      {filterGender !== 'ALL' && (
                        <button
                          type="button"
                          onClick={() => setFilterGender('ALL')}
                          className="text-[10px] text-[#246BFD] hover:underline cursor-pointer font-medium"
                        >
                          Clear
                        </button>
                      )}
                    </label>
                    <select
                      id="patient-gender-filter"
                      value={filterGender}
                      onChange={(e) => setFilterGender(e.target.value)}
                      className={`h-8 px-2 text-xs rounded-lg border outline-none cursor-pointer transition-colors ${
                        isDarkMode
                          ? 'bg-[#1E2536] text-white border-[#2E3B52] focus:border-[#4C80F0]'
                          : 'bg-[#F8FAFC] text-[#16233B] border-[#D0D8E1] focus:border-[#1D3463]'
                      }`}
                    >
                      <option value="ALL">All Genders</option>
                      <option value="Male">Male</option>
                      <option value="Female">Female</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>

                  {/* 1c. Filter by Age Bracket (PAT-004) */}
                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-semibold flex items-center justify-between text-[#637188] dark:text-[#94A3B8]">
                      <span>Age bracket</span>
                      {filterAge !== 'ALL' && (
                        <button
                          type="button"
                          onClick={() => setFilterAge('ALL')}
                          className="text-[10px] text-[#246BFD] hover:underline cursor-pointer font-medium"
                        >
                          Clear
                        </button>
                      )}
                    </label>
                    <select
                      id="patient-age-filter"
                      value={filterAge}
                      onChange={(e) => setFilterAge(e.target.value)}
                      className={`h-8 px-2 text-xs rounded-lg border outline-none cursor-pointer transition-colors ${
                        isDarkMode
                          ? 'bg-[#1E2536] text-white border-[#2E3B52] focus:border-[#4C80F0]'
                          : 'bg-[#F8FAFC] text-[#16233B] border-[#D0D8E1] focus:border-[#1D3463]'
                      }`}
                    >
                      <option value="ALL">All Ages</option>
                      <option value="<18">&lt; 18 (Pediatric)</option>
                      <option value="18-64">18-64 (Adult)</option>
                      <option value="65+">65+ (Senior)</option>
                    </select>
                  </div>

                  {/* 2. Filter by Doctor */}
                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-semibold flex items-center justify-between text-[#637188] dark:text-[#94A3B8]">
                      <span className="flex items-center gap-1.5">
                        <Stethoscope className="w-3.5 h-3.5" />
                        <span>Attending physician</span>
                      </span>
                      {filterDoctor !== 'ALL' && (
                        <button
                          type="button"
                          onClick={() => setFilterDoctor('ALL')}
                          className="text-[10px] text-[#246BFD] hover:underline cursor-pointer font-medium"
                        >
                          Clear
                        </button>
                      )}
                    </label>
                    <select
                      value={filterDoctor}
                      onChange={(e) => setFilterDoctor(e.target.value)}
                      className={`h-8 px-2 text-xs rounded-lg border outline-none cursor-pointer transition-colors ${
                        isDarkMode
                          ? 'bg-[#1E2536] text-white border-[#2E3B52] focus:border-[#4C80F0]'
                          : 'bg-[#F8FAFC] text-[#16233B] border-[#D0D8E1] focus:border-[#1D3463]'
                      }`}
                    >
                      {availableDoctors.map((doc) => (
                        <option key={doc.id} value={doc.id}>
                          {doc.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* 3. Filter by Date */}
                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-semibold flex items-center justify-between text-[#637188] dark:text-[#94A3B8]">
                      <span className="flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5" />
                        <span>Intake / visit date</span>
                      </span>
                      {filterDate !== 'ALL' && (
                        <button
                          type="button"
                          onClick={() => {
                            setFilterDate('ALL');
                            setFilterCustomDate('');
                          }}
                          className="text-[10px] text-[#246BFD] hover:underline cursor-pointer font-medium"
                        >
                          Clear
                        </button>
                      )}
                    </label>
                    <select
                      value={filterDate}
                      onChange={(e) => setFilterDate(e.target.value)}
                      className={`h-8 px-2 text-xs rounded-lg border outline-none cursor-pointer transition-colors ${
                        isDarkMode
                          ? 'bg-[#1E2536] text-white border-[#2E3B52] focus:border-[#4C80F0]'
                          : 'bg-[#F8FAFC] text-[#16233B] border-[#D0D8E1] focus:border-[#1D3463]'
                      }`}
                    >
                      {DATE_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    {filterDate === 'CUSTOM' && (
                      <input
                        type="date"
                        value={filterCustomDate}
                        onChange={(e) => setFilterCustomDate(e.target.value)}
                        className={`h-7.5 px-2 text-xs rounded-lg border outline-none mt-1 cursor-pointer ${
                          isDarkMode
                            ? 'bg-[#1E2536] text-white border-[#2E3B52]'
                            : 'bg-[#F8FAFC] text-[#16233B] border-[#D0D8E1]'
                        }`}
                      />
                    )}
                  </div>

                  {/* 4. Filter by Status */}
                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-semibold flex items-center justify-between text-[#637188] dark:text-[#94A3B8]">
                      <span className="flex items-center gap-1.5">
                        <Activity className="w-3.5 h-3.5" />
                        <span>Clinical status</span>
                      </span>
                      {filterStatus !== 'ALL' && (
                        <button
                          type="button"
                          onClick={() => setFilterStatus('ALL')}
                          className="text-[10px] text-[#246BFD] hover:underline cursor-pointer font-medium"
                        >
                          Clear
                        </button>
                      )}
                    </label>
                    <select
                      value={filterStatus}
                      onChange={(e) => setFilterStatus(e.target.value)}
                      className={`h-8 px-2 text-xs rounded-lg border outline-none cursor-pointer transition-colors ${
                        isDarkMode
                          ? 'bg-[#1E2536] text-white border-[#2E3B52] focus:border-[#4C80F0]'
                          : 'bg-[#F8FAFC] text-[#16233B] border-[#D0D8E1] focus:border-[#1D3463]'
                      }`}
                    >
                      {STATUS_OPTIONS.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Popover Footer */}
                  <div className="flex items-center justify-between pt-2 border-t border-inherit/40 mt-0.5">
                    <span className="text-[11px] text-[#637188] dark:text-[#94A3B8] font-medium">
                      {filteredPatients.length} matching
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsFilterMenuOpen(false)}
                      style={{ backgroundColor: themeBrand }}
                      className="px-3 py-1 text-xs font-semibold text-white rounded-lg hover:brightness-95 shadow-xs transition-all cursor-pointer"
                    >
                      Done
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Active Filter Chips inside Patient List */}
          {activeFilterCount > 0 && (
            <div className="flex items-center gap-1 flex-wrap pb-2 mb-2 border-b border-[#DCE2EA] dark:border-[#1F2937] text-[10.5px] shrink-0">
              {filterDepartment !== 'ALL' && (
                <span
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-medium border"
                  style={{
                    backgroundColor: themeSoftBg,
                    color: themeBrand,
                    borderColor: isDarkMode ? 'transparent' : `${themeBrand}40`,
                  }}
                >
                  <span>Dept: {availableDepartments.find((d) => d.id === filterDepartment)?.label.split(' ')[0] || filterDepartment}</span>
                  <button type="button" onClick={() => setFilterDepartment('ALL')} className="hover:opacity-70 cursor-pointer">
                    <X className="w-2.5 h-2.5" />
                  </button>
                </span>
              )}

              {filterDoctor !== 'ALL' && (
                <span
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-medium border"
                  style={{
                    backgroundColor: themeSoftBg,
                    color: themeBrand,
                    borderColor: isDarkMode ? 'transparent' : `${themeBrand}40`,
                  }}
                >
                  <span>Doc: {filterDoctor === 'MY_PATIENTS' ? 'My Patients' : (doctors.find((d) => d.id === filterDoctor)?.full_name?.split(',')[0] || 'Doctor')}</span>
                  <button type="button" onClick={() => setFilterDoctor('ALL')} className="hover:opacity-70 cursor-pointer">
                    <X className="w-2.5 h-2.5" />
                  </button>
                </span>
              )}

              {filterDate !== 'ALL' && (
                <span
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-medium border"
                  style={{
                    backgroundColor: themeSoftBg,
                    color: themeBrand,
                    borderColor: isDarkMode ? 'transparent' : `${themeBrand}40`,
                  }}
                >
                  <span>Date: {filterDate === 'CUSTOM' ? (filterCustomDate || 'Custom') : DATE_OPTIONS.find((d) => d.id === filterDate)?.label || filterDate}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setFilterDate('ALL');
                      setFilterCustomDate('');
                    }}
                    className="hover:opacity-70 cursor-pointer"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                </span>
              )}

              {filterStatus !== 'ALL' && (
                <span
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-medium border"
                  style={{
                    backgroundColor: themeSoftBg,
                    color: themeBrand,
                    borderColor: isDarkMode ? 'transparent' : `${themeBrand}40`,
                  }}
                >
                  <span>Status: {STATUS_OPTIONS.find((s) => s.id === filterStatus)?.label.split('/')[0].trim() || filterStatus}</span>
                  <button type="button" onClick={() => setFilterStatus('ALL')} className="hover:opacity-70 cursor-pointer">
                    <X className="w-2.5 h-2.5" />
                  </button>
                </span>
              )}

              <button
                type="button"
                onClick={handleResetAllFilters}
                className="text-[10px] font-semibold text-[#AD1F1F] dark:text-[#F87171] hover:underline ml-0.5 cursor-pointer"
              >
                Reset all
              </button>
            </div>
          )}

          {/* Table Header / Column Sort Controls (PAT-005) */}
          <div className="flex items-center justify-between px-3.5 py-1.5 border-b border-[#F1F5F9] dark:border-[#1F2937] bg-[#F8FAFC]/70 dark:bg-[#161B27]/70 text-[11px] font-semibold text-[#637188] dark:text-[#94A3B8] shrink-0">
            <span className="text-[10px] uppercase tracking-wider">Sort roster:</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                id="btn-sort-name"
                onClick={() => {
                  if (sortColumn === 'name') setSortDirection((d) => (d === 'asc' ? 'desc' : 'asc'));
                  else { setSortColumn('name'); setSortDirection('asc'); }
                }}
                className={`px-1.5 py-0.5 rounded flex items-center gap-1 cursor-pointer transition-colors ${
                  sortColumn === 'name' ? 'bg-[#E7EEFE] text-[#1D3463] dark:bg-[#1E2536] dark:text-[#88ACFC] font-bold' : 'hover:bg-slate-200/50'
                }`}
                title="Sort by Patient Name A-Z"
              >
                <span>Name</span>
                {sortColumn === 'name' && (
                  <span className="text-[9px]">{sortDirection === 'asc' ? '▲' : '▼'}</span>
                )}
              </button>
              <button
                type="button"
                id="btn-sort-date"
                onClick={() => {
                  if (sortColumn === 'date') setSortDirection((d) => (d === 'asc' ? 'desc' : 'asc'));
                  else { setSortColumn('date'); setSortDirection('desc'); }
                }}
                className={`px-1.5 py-0.5 rounded flex items-center gap-1 cursor-pointer transition-colors ${
                  sortColumn === 'date' ? 'bg-[#E7EEFE] text-[#1D3463] dark:bg-[#1E2536] dark:text-[#88ACFC] font-bold' : 'hover:bg-slate-200/50'
                }`}
                title="Sort by Registration / Visit Date"
              >
                <span>Date</span>
                {sortColumn === 'date' && (
                  <span className="text-[9px]">{sortDirection === 'asc' ? '▲' : '▼'}</span>
                )}
              </button>
              <button
                type="button"
                id="btn-sort-mrn"
                onClick={() => {
                  if (sortColumn === 'mrn') setSortDirection((d) => (d === 'asc' ? 'desc' : 'asc'));
                  else { setSortColumn('mrn'); setSortDirection('asc'); }
                }}
                className={`px-1.5 py-0.5 rounded flex items-center gap-1 cursor-pointer transition-colors ${
                  sortColumn === 'mrn' ? 'bg-[#E7EEFE] text-[#1D3463] dark:bg-[#1E2536] dark:text-[#88ACFC] font-bold' : 'hover:bg-slate-200/50'
                }`}
                title="Sort by Medical Record Number (MRN)"
              >
                <span>MRN</span>
                {sortColumn === 'mrn' && (
                  <span className="text-[9px]">{sortDirection === 'asc' ? '▲' : '▼'}</span>
                )}
              </button>
            </div>
          </div>

          {/* List items */}
          <div className="flex-1 overflow-y-auto flex flex-col divide-y divide-[#F1F5F9] dark:divide-[#1F2937]/50 min-h-0">
            {isLoading && (
              <div className="py-16 flex flex-col items-center justify-center text-[#637188] dark:text-[#94A3B8] gap-2">
                <RefreshCw className="w-5 h-5 text-[#246BFD] animate-spin" />
                <span className="text-xs">Loading patient database...</span>
              </div>
            )}

            {!isLoading && filteredPatients.length === 0 && (
              <div className="py-16 text-center text-[#637188] dark:text-[#94A3B8] text-xs flex flex-col items-center gap-2 px-4">
                <Users className="w-7 h-7 text-[#CBD5E1] dark:text-[#334155]" />
                <span className={`font-medium ${isDarkMode ? 'text-white' : 'text-[#16233B]'}`}>
                  {patients.length === 0 ? 'No patients registered yet' : 'No matching patient records'}
                </span>
                <p className="text-[11px] max-w-[220px]">
                  {patients.length === 0
                    ? (currentDoctor?.role || '').toLowerCase() === 'receptionist'
                      ? 'Register a patient using the button above or check in a patient from Queues.'
                      : 'Register a patient using the button above or add one from the dashboard.'
                    : 'Try clearing your search query or adjusting your filters.'}
                </p>
                {patients.length > 0 && (
                  <button
                    type="button"
                    onClick={handleResetAllFilters}
                    style={{ color: themeBrand }}
                    className="hover:underline text-xs font-semibold mt-1 cursor-pointer"
                  >
                    Reset all filters
                  </button>
                )}
              </div>
            )}

            {!isLoading &&
              sortedPatients.map((patient) => {
                const isSelected = selectedPatient?.patient_id === patient.patient_id;
                const initials = getInitials(patient.full_name || patient.patientName);
                const scansList = Array.isArray(patient.scans) ? patient.scans : [];
                const scanCount = patient.total_scans || scansList.length;
                const hasCritical =
                  patient.critical_scans_count > 0 || scansList.some((s) => s.has_critical_red_flag);

                return (
                  <div
                    key={patient.patient_id}
                    id={`patient-row-${patient.patient_id}`}
                    onClick={() => handleSelectPatient(patient)}
                    style={
                      isSelected
                        ? {
                            backgroundColor: isDarkMode ? (activeTheme?.tertiaryBg || '#182338') : (themeSoftBg || '#F0F5FF'),
                            borderLeftColor: themeBrand,
                          }
                        : {}
                    }
                    className={`px-4 py-3 transition-colors cursor-pointer text-left flex flex-col gap-1 relative group border-l-[3px] ${
                      isSelected
                        ? ''
                        : 'border-l-transparent hover:bg-[#F8FAFC] dark:hover:bg-[#161F30]'
                    }`}
                  >
                    {/* Top Row: Avatar + Name + Badges */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          style={isSelected ? { backgroundColor: themeBrand, color: '#FFFFFF' } : {}}
                          className={`w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 transition-colors ${
                            isSelected
                              ? 'text-white'
                              : 'bg-[#F1F5F9] dark:bg-[#1E2536] text-[#475569] dark:text-[#94A3B8] border border-[#DCE2EA] dark:border-[#2A3447]'
                          }`}
                        >
                          {initials}
                        </div>
                        <div className="min-w-0">
                          <h2 className={`text-xs sm:text-sm font-semibold leading-tight truncate ${
                            isDarkMode ? 'text-white' : 'text-[#16233B]'
                          }`}>
                            {patient.full_name}
                          </h2>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {hasCritical && (
                          <span className="w-2 h-2 rounded-full bg-[#AD1F1F] animate-pulse" title="Critical alert" />
                        )}
                        {patient.blood_group && (
                          <span className="text-[10px] font-semibold text-[#AD1F1F] bg-[#FDEAEA] border border-[#F5B5B5] px-1 rounded font-mono">
                            {patient.blood_group}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Middle Row: MRN & Meta */}
                    <div className="flex items-center justify-between text-[11px] text-[#637188] dark:text-[#94A3B8] pl-9.5">
                      <div className="flex items-center gap-1.5 truncate">
                        <span className="font-mono text-[10.5px] text-[#475569] dark:text-[#94A3B8]">{patient.patient_id}</span>
                        <span>•</span>
                        {patient.age !== null && patient.age !== undefined && patient.age !== '' ? (
                          <span>{patient.age}y, {patient.gender?.[0] || 'M'}</span>
                        ) : (
                          <span className="inline-flex items-center gap-1" title="Patient age is missing in database">
                            <span className="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-400 font-medium">
                              <span>Age N/A</span>
                              <span role="img" aria-label="Age missing warning" className="inline-flex items-center text-amber-500 shrink-0">
                                <AlertTriangle className="w-3 h-3" />
                              </span>
                            </span>
                            <span>, {patient.gender?.[0] || 'M'}</span>
                          </span>
                        )}
                      </div>
                      <span className="font-mono text-[10px] text-[#637188] dark:text-[#94A3B8] shrink-0">
                        {scanCount} {scanCount === 1 ? 'scan' : 'scans'}
                      </span>
                    </div>

                    {/* Quick action buttons & Attending Doctor */}
                    <div className="flex items-center justify-between text-[10.5px] text-[#637188] dark:text-[#94A3B8] pt-0.5 pl-9.5">
                      <span className="truncate max-w-[150px]">
                        {patient.doctor?.full_name?.split(',')[0] || 'Attending Physician'}
                      </span>
                      <div className="flex items-center gap-1 opacity-70 group-hover:opacity-100 transition-opacity">
                        {canEditPatient && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleOpenEditModal(patient);
                            }}
                            className="p-1 text-[#637188] hover:text-[#16233B] dark:text-[#94A3B8] dark:hover:text-white rounded hover:bg-[#F1F5F9] dark:hover:bg-[#20293D] transition-colors cursor-pointer"
                            title="Edit patient"
                          >
                            <Edit3 className="w-3 h-3" />
                          </button>
                        )}
                        {canDeletePatient && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setPatientToDelete(patient);
                            }}
                            className="p-1 text-[#637188] hover:text-[#AD1F1F] dark:text-[#94A3B8] dark:hover:text-[#F87171] rounded hover:bg-[#FDEAEA] dark:hover:bg-[#3B1616] transition-colors cursor-pointer"
                            title="Delete patient"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
          </div>
        </div>

        {/* ── RIGHT: Selected Patient Detail (8 cols) ── */}
        <div className={`lg:col-span-8 flex flex-col gap-5 h-full min-h-0 overflow-y-auto px-6 py-6 sm:px-8 sm:py-7 transition-colors ${
          isDarkMode ? 'bg-[#111827]' : 'bg-white'
        }`}>
          {selectedPatient ? (
            <>
              {/* Patient Header */}
              <div
                id="dossier-sticky-header"
                className="sticky top-0 z-20 bg-white dark:bg-[#111827] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-4 pt-1 border-b border-[#E2E8F0] dark:border-[#1F2937] transition-colors"
              >
                <div className="flex items-center gap-3.5 min-w-0 flex-1">
                  <div
                    style={{ backgroundColor: themeBrand }}
                    className="w-11 h-11 rounded-xl text-white flex items-center justify-center text-base font-bold shadow-xs shrink-0"
                  >
                    {getInitials(selectedPatient.full_name || selectedPatient.patientName)}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className={`text-base sm:text-lg font-bold truncate ${isDarkMode ? 'text-white' : 'text-[#16233B]'}`}>
                        {selectedPatient.full_name}
                      </h2>
                      <span className="text-xs font-mono text-[#637188] dark:text-[#94A3B8] font-medium">
                        {selectedPatient.patient_id}
                      </span>
                      {selectedPatient.blood_group && (
                        <span className="text-xs font-semibold text-[#AD1F1F] bg-[#FDEAEA] border border-[#F5B5B5] px-1.5 py-0.5 rounded font-mono">
                          {selectedPatient.blood_group}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#637188] dark:text-[#94A3B8] mt-0.5 flex items-center gap-2 flex-wrap">
                      {selectedPatient.age !== null && selectedPatient.age !== undefined && selectedPatient.age !== '' ? (
                        <span>{selectedPatient.age} years old</span>
                      ) : (
                        <span
                          className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-medium"
                          title="Patient age is missing in database"
                        >
                          <span>Age N/A</span>
                          <span role="img" aria-label="Age missing warning" className="inline-flex items-center text-amber-500 shrink-0">
                            <AlertTriangle className="w-3.5 h-3.5" />
                          </span>
                        </span>
                      )}
                      <span>•</span>
                      <span>{selectedPatient.gender || 'Unknown gender'}</span>
                      <span>•</span>
                      <span>
                        Admitted {selectedPatient.created_at ? new Date(selectedPatient.created_at).toLocaleDateString() : 'Recent'}
                      </span>
                      {(() => {
                        let parsedAllergies = [];
                        if (Array.isArray(selectedPatient.allergies) && selectedPatient.allergies.length > 0) {
                          parsedAllergies = selectedPatient.allergies;
                        } else if (typeof selectedPatient.allergies === 'string' && selectedPatient.allergies.trim()) {
                          parsedAllergies = selectedPatient.allergies.split(',').map((a) => a.trim()).filter(Boolean);
                        } else if (selectedPatient.clinical_notes) {
                          const match = selectedPatient.clinical_notes.match(/allerg(?:y|ies)[:\s]+([^.\n\]]+)/i);
                          if (match && match[1]) {
                            parsedAllergies = match[1]
                              .split(',')
                              .map((a) => a.trim())
                              .filter((a) => a && a.toLowerCase() !== 'none' && a.toLowerCase() !== 'nkda');
                          }
                        }
                        if (parsedAllergies.length === 0) return null;
                        return (
                          <>
                            <span>•</span>
                            <span
                              id="allergy-warning-pill"
                              className="inline-flex items-center gap-1 text-[#AD1F1F] dark:text-red-400 font-semibold"
                              title={`Known Allergies: ${parsedAllergies.join(', ')}`}
                            >
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                              <span>Allergies: {parsedAllergies.join(', ')}</span>
                            </span>
                          </>
                        );
                      })()}
                    </p>
                  </div>
                </div>

                {/* Compact Single-Row Action Bar */}
                <div className="flex items-center gap-1.5 shrink-0">
                  {isDoctor && !isAdmin && (
                    <button
                      type="button"
                      id="btn-open-workspace"
                      onClick={handleOpenPatientInWorkspace}
                      style={{ backgroundColor: themeBrand }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white rounded-lg hover:brightness-90 transition-all shadow-xs cursor-pointer whitespace-nowrap"
                      title="Open diagnostic workspace with this patient"
                    >
                      <ScanLine className="w-3.5 h-3.5" />
                      <span>Open Workspace</span>
                      <ArrowUpRight className="w-3.5 h-3.5 opacity-70" />
                    </button>
                  )}

                  {canEditPatient && (
                    <button
                      type="button"
                      id="btn-edit-demographics"
                      onClick={() => handleOpenEditModal(selectedPatient)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#16233B] dark:text-white bg-white dark:bg-[#181F2E] border border-[#DCE2EA] dark:border-[#2A3447] rounded-lg hover:bg-[#F8FAFC] dark:hover:bg-[#20293D] transition-colors cursor-pointer whitespace-nowrap"
                      title="Edit Demographics"
                    >
                      <Edit3 className="w-3 h-3 text-[#637188] dark:text-[#94A3B8]" />
                      <span>Edit</span>
                    </button>
                  )}

                  {canDeletePatient && (
                    <button
                      type="button"
                      onClick={() => setPatientToDelete(selectedPatient)}
                      className="p-1.5 text-[#AD1F1F] bg-white dark:bg-[#181F2E] border border-[#F5B5B5] dark:border-[#4B1E1E] rounded-lg hover:bg-[#FDEAEA] dark:hover:bg-[#3B1616] transition-colors cursor-pointer"
                      title="Delete patient record"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setSelectedPatientId(null);
                      navigate('/patients');
                    }}
                    className="p-1.5 text-[#637188] hover:text-[#16233B] dark:text-[#94A3B8] dark:hover:text-white bg-white dark:bg-[#181F2E] border border-[#DCE2EA] dark:border-[#2A3447] rounded-lg hover:bg-[#F8FAFC] dark:hover:bg-[#20293D] transition-colors cursor-pointer"
                    title="Close dossier (Return to patient list)"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* ── Summary Strip: Attending Doctor & Vitals & Notes (3 columns unboxed on plain background) ── */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6 py-4 border-b border-[#E2E8F0] dark:border-[#1F2937] text-xs">
                {/* 1. Attending Doctor */}
                <div className="flex flex-col justify-between pr-4 border-b md:border-b-0 md:border-r border-[#E2E8F0] dark:border-[#1F2937] pb-3 md:pb-0">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs font-semibold text-[#637188] dark:text-[#94A3B8] flex items-center gap-1.5">
                      <Stethoscope className="w-3.5 h-3.5 text-[#246BFD]" />
                      <span>Physician</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => handleOpenEditModal(selectedPatient)}
                      className="text-[10px] font-semibold text-[#154CC1] dark:text-[#88ACFC] hover:underline cursor-pointer"
                    >
                      Reassign
                    </button>
                  </div>
                  <div
                    onClick={() => onNavigateToSettings?.()}
                    className={`font-semibold hover:text-[#246BFD] transition-colors cursor-pointer truncate text-xs sm:text-sm ${
                      isDarkMode ? 'text-white' : 'text-[#16233B]'
                    }`}
                    title="View in settings"
                  >
                    {selectedPatient.doctor?.full_name || 'Attending Physician'}
                  </div>
                  <span className="text-[11px] text-[#637188] dark:text-[#94A3B8] truncate mt-0.5">
                    {selectedPatient.doctor?.specialty || selectedPatient.doctor?.department || 'Diagnostic AI & Radiology'}
                  </span>
                </div>

                {/* 2. Contact & Demographics */}
                <div className="flex flex-col justify-between pr-4 border-b md:border-b-0 md:border-r border-[#E2E8F0] dark:border-[#1F2937] pb-3 md:pb-0">
                  <span className="text-xs font-semibold text-[#637188] dark:text-[#94A3B8] flex items-center gap-1.5 mb-1.5">
                    <Phone className="w-3.5 h-3.5 text-[#246BFD]" />
                    <span>Contact Info</span>
                  </span>
                  <div className={`flex items-center gap-1.5 font-mono text-[11px] font-medium ${
                    isDarkMode ? 'text-white' : 'text-[#16233B]'
                  }`}>
                    <span>{selectedPatient.contact_phone || 'No phone recorded'}</span>
                  </div>
                  <span className="text-[11px] text-[#637188] dark:text-[#94A3B8] truncate mt-0.5">
                    {selectedPatient.email || selectedPatient.emergency_contact || 'No email specified'}
                  </span>
                </div>

                {/* 3. Clinical Reason / Notes */}
                <div className="flex flex-col justify-between">
                  <span className="text-xs font-semibold text-[#637188] dark:text-[#94A3B8] flex items-center gap-1.5 mb-1.5">
                    <FileText className="w-3.5 h-3.5 text-[#246BFD]" />
                    <span>Clinical Notes</span>
                  </span>
                  <p className="text-[11px] text-[#637188] dark:text-[#94A3B8] line-clamp-2 leading-relaxed">
                    {selectedPatient.clinical_notes || 'No active notes entered for this admission.'}
                  </p>
                </div>
              </div>

              {/* ── Segmented Section Tabs: Diagnostic Scans | Prescriptions | Audit Trail ── */}
              <div className="flex items-center gap-1 border-b border-[#E2E8F0] dark:border-[#1F2937] pt-1 overflow-x-auto shrink-0">
                <button
                  type="button"
                  id="tab-imaging"
                  onClick={() => setActiveDetailTab('scans')}
                  style={activeDetailTab === 'scans' ? { borderColor: themeBrand, color: themeBrand } : {}}
                  className={`px-3 py-2 text-xs font-semibold flex items-center gap-1.5 border-b-2 transition-all cursor-pointer shrink-0 ${
                    activeDetailTab === 'scans'
                      ? 'border-current'
                      : 'border-transparent text-[#637188] dark:text-[#94A3B8] hover:text-[#16233B] dark:hover:text-white'
                  }`}
                >
                  <ScanLine className="w-3.5 h-3.5" />
                  <span>Diagnostic Scans ({selectedPatient.scans ? selectedPatient.scans.length : 0})</span>
                </button>

                <button
                  type="button"
                  id="tab-prescriptions"
                  onClick={() => setActiveDetailTab('prescriptions')}
                  style={activeDetailTab === 'prescriptions' ? { borderColor: themeBrand, color: themeBrand } : {}}
                  className={`px-3 py-2 text-xs font-semibold flex items-center gap-1.5 border-b-2 transition-all cursor-pointer shrink-0 ${
                    activeDetailTab === 'prescriptions'
                      ? 'border-current'
                      : 'border-transparent text-[#637188] dark:text-[#94A3B8] hover:text-[#16233B] dark:hover:text-white'
                  }`}
                >
                  <Pill className="w-3.5 h-3.5" />
                  <span>
                    Prescriptions ({patientPrescriptions.reduce((acc, r) => acc + (r.medications?.length || 0), 0)})
                  </span>
                </button>

                <button
                  type="button"
                  id="tab-audit-trail"
                  onClick={() => setActiveDetailTab('audit')}
                  style={activeDetailTab === 'audit' ? { borderColor: themeBrand, color: themeBrand } : {}}
                  className={`px-3 py-2 text-xs font-semibold flex items-center gap-1.5 border-b-2 transition-all cursor-pointer shrink-0 ${
                    activeDetailTab === 'audit'
                      ? 'border-current'
                      : 'border-transparent text-[#637188] dark:text-[#94A3B8] hover:text-[#16233B] dark:hover:text-white'
                  }`}
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Audit Trail</span>
                </button>
              </div>

              {/* ── Tab Content 1: Diagnostic Scans ── */}
              {/* ── Tab Content 1: Diagnostic Scans ── */}
              {activeDetailTab === 'scans' && (
                <div id="studies-gallery-grid" className="flex flex-col gap-3">
                  {(!selectedPatient.scans || selectedPatient.scans.length === 0) ? (
                    <div className="py-8 text-center text-[#637188] dark:text-[#94A3B8] flex flex-col items-center justify-center gap-2 max-w-sm mx-auto">
                      <div className="w-12 h-12 rounded-full bg-[#F1F5F9] dark:bg-[#1E2536] flex items-center justify-center text-[#637188] dark:text-[#94A3B8] mb-1">
                        <ScanLine className="w-6 h-6" />
                      </div>
                      <span className={`text-xs font-semibold ${isDarkMode ? 'text-white' : 'text-[#16233B]'}`}>
                        No imaging studies attached yet
                      </span>
                      <p className="text-[11px] text-[#637188] dark:text-[#94A3B8]">
                        Attach a medical scan (DICOM, JPG, PNG) to run AI diagnostics, heatmap lesion analysis, and generate reports.
                      </p>
                      <button
                        type="button"
                        id="btn-upload-new-scan"
                        onClick={() => {
                          setUploadPresetPatient({
                            patientId: selectedPatient.patient_id,
                            patientName: selectedPatient.full_name,
                            age: selectedPatient.age ? String(selectedPatient.age) : '',
                            gender: selectedPatient.gender || '',
                          });
                          setShowUploadModal(true);
                        }}
                        style={{ backgroundColor: themeBrand }}
                        className="mt-2 px-3.5 py-1.5 text-xs font-semibold text-white rounded-lg hover:brightness-90 transition-all cursor-pointer flex items-center gap-1.5 shadow-xs"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Upload First Scan</span>
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {(selectedPatient.scans || []).map((scan) => {
                        const isActing = actionLoadingScanId === scan.scan_id;
                        const rawPreview = scan.preview_url || scan.preview_image_path || scan.file_path;
                        const rawReportPath = scan.report_pdf_url || scan.report_url || scan.report_pdf_path || null;
                        const isPdfOnly = Boolean(
                          scan.is_pdf_only ||
                          scan.file_metadata?.is_pdf_only ||
                          (rawReportPath && !rawPreview) ||
                          (rawPreview && String(rawPreview).toLowerCase().endsWith('.pdf')) ||
                          (scan.scan_file_path && String(scan.scan_file_path).toLowerCase().endsWith('.pdf'))
                        );
                        const previewImg = !isPdfOnly && rawPreview && !String(rawPreview).toLowerCase().endsWith('.pdf')
                          ? resolveMediaUrl(rawPreview)
                          : null;
                        const enhancedUrl = !isPdfOnly ? resolveMediaUrl(scan.enhanced_url || scan.enhanced_file_path) : null;

                        const reportUrl = resolveMediaUrl(rawReportPath || (isPdfOnly ? (rawPreview || scan.scan_file_path) : null));
                        const reportFileName =
                          scan.report_pdf_name ||
                          scan.report_name ||
                          (rawReportPath ? decodeURIComponent(rawReportPath.split('/').pop().split('?')[0]) : null) ||
                          `${scan.modality || 'Diagnostic'}_Report.pdf`;

                        return (
                          <div
                            key={scan.scan_id}
                            className={`p-3 rounded-xl border flex flex-col justify-between gap-2.5 transition-all ${
                              isDarkMode
                                ? 'bg-[#161F30] border-[#1F2937] hover:border-[#4C80F0]/50'
                                : 'bg-white border-[#E2E8F0] hover:border-[#246BFD]/50'
                            }`}
                          >
                            <div className="flex gap-3">
                              {/* Thumbnail */}
                              <div
                                onClick={() => {
                                  if (isPdfOnly && reportUrl) {
                                    setViewingPdf({
                                      url: reportUrl,
                                      name: reportFileName,
                                      patientName: selectedPatient.full_name || 'Patient',
                                      patientId: selectedPatient.patient_id || '',
                                      study: scan,
                                    });
                                  } else if (previewImg) {
                                    setViewingScan({
                                      id: scan.scan_id || scan.id,
                                      patientName: selectedPatient.full_name || 'Patient',
                                      patientId: selectedPatient.patient_id || '',
                                      modality: scan.modality || 'XR',
                                      label: `${scan.anatomical_region || 'Diagnostic'} (${scan.modality || 'Scan'})`,
                                      fileName: `${scan.modality || 'Scan'}_${scan.scan_id || 'image'}.jpg`,
                                      imageSrc: previewImg,
                                      preview_url: previewImg,
                                      enhancedSrc: enhancedUrl,
                                      enhanced_url: enhancedUrl,
                                      anatomicalRegion: scan.anatomical_region || 'Thorax',
                                      studyDate: scan.study_date ? (parseUtcDate(scan.study_date) || new Date(scan.study_date)).toLocaleDateString() : 'Recent',
                                      isSeries: Boolean(scan.is_series || scan.slice_urls?.length),
                                      sliceUrls: scan.slice_urls || [],
                                    });
                                  }
                                }}
                                className={`w-18 h-18 rounded-lg border overflow-hidden shrink-0 flex flex-col items-center justify-center relative group ${
                                  isDarkMode ? 'border-[#2E3B52] bg-slate-950' : 'border-[#E2E8F0] bg-slate-50'
                                } ${previewImg || (isPdfOnly && reportUrl) ? 'cursor-pointer hover:border-[#246BFD]' : ''}`}
                                title={isPdfOnly ? "Click to view PDF report" : (previewImg ? "Click to view full scan in high-resolution viewer" : "No scan preview available")}
                              >
                                {isPdfOnly ? (
                                  <div className="w-full h-full flex flex-col items-center justify-center bg-amber-500/10 text-amber-600 dark:text-amber-400">
                                    <FileText className="w-5 h-5 mb-0.5" />
                                    <span className="text-[9px] font-bold tracking-tight font-mono">PDF</span>
                                  </div>
                                ) : previewImg ? (
                                  <>
                                    <img
                                      src={previewImg}
                                      alt={scan.modality}
                                      className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-200"
                                      onError={(e) => {
                                        e.target.style.display = 'none';
                                      }}
                                    />
                                    <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                                      <Eye className="w-4 h-4 text-white drop-shadow-md" />
                                    </div>
                                    <span className="absolute bottom-1 right-1 px-1 py-0.2 text-[8.5px] font-bold rounded font-mono bg-black/80 text-white">
                                      {scan.modality}
                                    </span>
                                  </>
                                ) : (
                                  <ScanLine className="w-5 h-5 text-slate-500" />
                                )}
                              </div>

                              {/* Details */}
                              <div className="flex-1 flex flex-col justify-center min-w-0">
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-2 min-w-0 flex-wrap">
                                    <span className={`text-xs font-bold truncate ${
                                      isDarkMode ? 'text-white' : 'text-[#16233B]'
                                    }`}>
                                      {scan.anatomical_region || 'Diagnostic Region'}
                                    </span>
                                    {(() => {
                                      const scanStatus = String(scan.status || '').toUpperCase();
                                      const isThisScanUnderProcess =
                                        scanStatus === 'PROCESSING' ||
                                        scanStatus === 'UPLOADED' ||
                                        uploadAnalysisManager.isScanAnalyzing(
                                          scan.scan_id || scan.id,
                                          scan.file_metadata?.original_filename || scan.file_metadata?.report_filename
                                        );
                                      if (isThisScanUnderProcess) {
                                        return (
                                          <span className="text-[10.5px] text-amber-600 dark:text-amber-400 font-medium flex items-center gap-1 shrink-0">
                                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                                            Under process
                                          </span>
                                        );
                                      }
                                      if (scanStatus === 'FAILED') {
                                        return (
                                          <span className="text-[10.5px] text-red-600 dark:text-red-400 font-medium shrink-0">
                                            Failed
                                          </span>
                                        );
                                      }
                                      return (
                                        <span className="text-[10.5px] text-emerald-600 dark:text-emerald-400 font-medium shrink-0">
                                          Analyzed
                                        </span>
                                      );
                                    })()}
                                  </div>
                                  {scan.has_critical_red_flag && (
                                    <span className="text-[9px] font-bold text-[#AD1F1F] bg-[#FDEAEA] border border-[#F5B5B5] px-1.5 py-0.2 rounded-full shrink-0">
                                      Critical
                                    </span>
                                  )}
                                </div>
                                <p className="text-[11px] text-[#637188] dark:text-[#94A3B8] line-clamp-1 mt-0.5">
                                  {scan.clinical_indication || 'Clinical follow-up.'}
                                </p>
                                <span className="text-[10.5px] font-mono text-[#8A97AB] dark:text-[#64748B] mt-1">
                                  {scan.study_date ? (parseUtcDate(scan.study_date) || new Date(scan.study_date)).toLocaleDateString() : 'Recent'}
                                </span>
                              </div>
                            </div>

                            {/* Clean Footer: File + Actions */}
                            <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E2E8F0] dark:border-[#1F2937]">
                              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                                <FileText className={`w-3.5 h-3.5 shrink-0 ${reportFileName ? 'text-[#154CC1] dark:text-[#88ACFC]' : 'text-[#8A97AB]'}`} />
                                <span className="text-[11px] text-[#637188] dark:text-[#94A3B8] truncate">
                                  {reportFileName || 'No report attached'}
                                </span>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                {reportUrl && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setViewingPdf({
                                        url: reportUrl,
                                        name: reportFileName,
                                      })
                                    }
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#154CC1] dark:text-[#88ACFC] bg-[#E7EEFE] dark:bg-[#192643] hover:bg-[#D5E3FC] rounded-md transition-colors cursor-pointer"
                                  >
                                    <Eye className="w-3 h-3" />
                                    <span>View</span>
                                  </button>
                                )}
                                {previewImg && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setViewingScan({
                                        id: scan.scan_id || scan.id,
                                        patientName: selectedPatient.full_name || 'Patient',
                                        patientId: selectedPatient.patient_id || '',
                                        modality: scan.modality || 'XR',
                                        label: `${scan.anatomical_region || 'Diagnostic'} (${scan.modality || 'Scan'})`,
                                        fileName: `${scan.modality || 'Scan'}_${scan.scan_id || 'image'}.jpg`,
                                        imageSrc: previewImg,
                                        preview_url: previewImg,
                                        enhancedSrc: enhancedUrl,
                                        enhanced_url: enhancedUrl,
                                        anatomicalRegion: scan.anatomical_region || 'Thorax',
                                        studyDate: scan.study_date ? (parseUtcDate(scan.study_date) || new Date(scan.study_date)).toLocaleDateString() : 'Recent',
                                        isSeries: Boolean(scan.is_series || scan.slice_urls?.length),
                                        sliceUrls: scan.slice_urls || [],
                                      });
                                    }}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#154CC1] dark:text-[#88ACFC] bg-[#E7EEFE] dark:bg-[#192643] hover:bg-[#D5E3FC] rounded-md transition-colors cursor-pointer"
                                    title="View scan image in high-resolution viewer"
                                  >
                                    <Eye className="w-3 h-3" />
                                    <span>View scan</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setScanToDelete(scan)}
                                  disabled={isActing}
                                  className="p-1 text-[#8A97AB] hover:text-[#AD1F1F] dark:text-[#94A3B8] dark:hover:text-[#F87171] rounded transition-colors cursor-pointer"
                                  title="Delete study"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* ── Tab Content 2: Prescriptions & Medications (PAT-025, PAT-026) ── */}
              {activeDetailTab === 'prescriptions' && (
                <div id="prescriptions-history-table" className="flex flex-col gap-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#16233B] dark:text-white">
                      Historical Prescriptions &amp; Active Medication Orders
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setIsAddMedModalOpen(true)}
                        style={{ backgroundColor: themeBrand }}
                        className="px-2.5 py-1 text-xs font-semibold text-white rounded-lg flex items-center gap-1 cursor-pointer shadow-xs transition-colors hover:brightness-95"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add Medication</span>
                      </button>
                      {patientPrescriptions.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedPrescriptionToPrint(patientPrescriptions[0]);
                            setIsPrintModalOpen(true);
                          }}
                          className="px-2.5 py-1 text-xs font-semibold text-[#154CC1] bg-[#E7EEFE] hover:bg-[#d8e6fd] border border-[#246BFD]/30 rounded-lg flex items-center gap-1 cursor-pointer transition-colors"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>Print Slip</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {patientPrescriptions.length === 0 ||
                  patientPrescriptions.every((r) => !r.medications || r.medications.length === 0) ? (
                    <div className="py-8 text-center text-[#637188] dark:text-[#94A3B8] flex flex-col items-center justify-center gap-2 max-w-sm mx-auto">
                      <div className="w-12 h-12 rounded-full bg-[#F1F5F9] dark:bg-[#1E2536] flex items-center justify-center text-[#1D3463] dark:text-[#88ACFC] font-serif font-bold text-base mb-1">
                        ℞
                      </div>
                      <span className={`text-xs font-semibold ${isDarkMode ? 'text-white' : 'text-[#16233B]'}`}>
                        No active medications prescribed yet
                      </span>
                      <p className="text-[11px] text-[#637188] dark:text-[#94A3B8]">
                        Add medicines directly or synthesize a prescription report from the diagnostic Workspace.
                      </p>
                      <button
                        type="button"
                        onClick={() => setIsAddMedModalOpen(true)}
                        style={{ backgroundColor: themeBrand }}
                        className="mt-2 px-3.5 py-1.5 text-xs font-semibold text-white rounded-lg hover:brightness-90 transition-all cursor-pointer flex items-center gap-1.5 shadow-xs"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add Medication</span>
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-3">
                      {patientPrescriptions.map((rx, idx) => (
                        <div
                          key={rx.id || idx}
                          className="p-3.5 bg-white dark:bg-[#161F30] border border-[#E2E8F0] dark:border-[#1F2937] rounded-xl flex flex-col gap-2.5"
                        >
                          <div className="flex items-center justify-between pb-2 border-b border-[#F1F5F9] dark:border-[#1F2937] text-xs">
                            <div className="flex items-center gap-2">
                              <span className="font-serif font-bold text-sm text-[#1D3463] dark:text-[#88ACFC]">℞</span>
                              <span className={`font-semibold ${isDarkMode ? 'text-white' : 'text-[#16233B]'}`}>
                                Prescription <span className="font-mono text-[#637188] dark:text-[#94A3B8] font-normal">({rx.id || 'Current'})</span>
                              </span>
                              <span className="text-[10px] text-[#637188] dark:text-[#94A3B8]">• {rx.date || 'Recent'}</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedPrescriptionToPrint({
                                  ...rx,
                                  patientName: selectedPatient?.name || rx.patientName,
                                  patientId: selectedPatient?.patient_id || rx.patientId,
                                  age: selectedPatient?.age !== undefined ? selectedPatient.age : rx.age,
                                  gender: selectedPatient?.gender || rx.gender,
                                  bloodGroup: selectedPatient?.blood_group || rx.bloodGroup,
                                  allergies: selectedPatient?.allergies || rx.allergies,
                                  vitals: selectedPatient?.vitals || rx.vitals,
                                });
                                setIsPrintModalOpen(true);
                              }}
                              className="px-2 py-0.5 text-[11px] font-medium text-[#154CC1] dark:text-[#88ACFC] bg-[#E7EEFE] dark:bg-[#192643] hover:bg-[#d8e6fd] rounded flex items-center gap-1 cursor-pointer transition-colors"
                            >
                              <Printer className="w-3 h-3" />
                              <span>Print</span>
                            </button>
                          </div>

                          {rx.aiImpression && (
                            <div className="text-xs text-[#16233B] dark:text-white bg-[#F8FAFC] dark:bg-[#181F2E] p-2.5 rounded-lg border border-[#E2E8F0] dark:border-[#2A3447]">
                              <span className="text-xs font-semibold text-[#637188] dark:text-[#94A3B8] block mb-0.5">
                                Diagnostic impression
                              </span>
                              <p className="text-[11px] text-[#475569] dark:text-[#CBD5E1]">{rx.aiImpression}</p>
                            </div>
                          )}

                          <div className="border border-[#E2E8F0] dark:border-[#1F2937] rounded-lg overflow-hidden text-xs">
                            <table className="w-full text-left border-collapse">
                              <thead>
                                <tr className="bg-[#F8FAFC] dark:bg-[#181F2E] border-b border-[#E2E8F0] dark:border-[#1F2937] text-[10px] font-semibold text-[#637188] dark:text-[#94A3B8]">
                                  <th className="py-1 px-2.5 w-6">#</th>
                                  <th className="py-1 px-2.5">Medicine</th>
                                  <th className="py-1 px-2.5">Dosage</th>
                                  <th className="py-1 px-2.5">Frequency</th>
                                  <th className="py-1 px-2.5">Duration</th>
                                  <th className="py-1 px-2.5">Instructions</th>
                                  <th className="py-1 px-2 text-right w-8">Action</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#1F2937]">
                                {(rx.medications || []).map((med, mIdx) => (
                                  <tr key={med.id || mIdx} className="hover:bg-[#F8FAFC]/50 dark:hover:bg-[#1E2536]/50 transition-colors">
                                    <td className="py-1.5 px-2.5 font-mono text-[#8A97AB]">{mIdx + 1}</td>
                                    <td className={`py-1.5 px-2.5 font-semibold ${isDarkMode ? 'text-white' : 'text-[#16233B]'}`}>{med.name}</td>
                                    <td className="py-1.5 px-2.5 font-mono text-[#154CC1] dark:text-[#88ACFC]">{med.dosage}</td>
                                    <td className="py-1.5 px-2.5 text-[#16233B] dark:text-white">{med.timesPerDay || med.frequency}</td>
                                    <td className="py-1.5 px-2.5 font-mono text-[#637188] dark:text-[#94A3B8]">{med.duration || '—'}</td>
                                    <td className="py-1.5 px-2.5 text-[#637188] dark:text-[#94A3B8]">{med.instructions || 'As advised'}</td>
                                    <td className="py-1.5 px-2 text-right">
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteMedication(med.id || med.name)}
                                        title="Delete medication"
                                        className="p-1 text-[#8A97AB] hover:text-[#AD1F1F] dark:hover:text-[#F87171] rounded transition-colors cursor-pointer inline-flex items-center"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* ── Tab Content 3: Audit Trail ── */}
              {activeDetailTab === 'audit' && (
                <div className="flex flex-col gap-3">
                  <AuditTrailGraphTree
                    patientId={selectedPatient.patient_id}
                    token={token}
                    isDarkMode={isDarkMode}
                    onSelectVisit={(visit) => {
                      setSelectedVisitForDrawer(visit);
                      setIsAuditDrawerOpen(true);
                    }}
                  />
                </div>
              )}
            </>
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-center p-8 text-[#637188] dark:text-[#94A3B8] gap-3">
              <div className="w-14 h-14 rounded-full bg-[#F1F5F9] dark:bg-[#1E2536] flex items-center justify-center text-[#CBD5E1] dark:text-[#475569]">
                <Users className="w-7 h-7" />
              </div>
              <div>
                <span className={`font-semibold text-sm block ${isDarkMode ? 'text-white' : 'text-[#16233B]'}`}>
                  {patients.length === 0 ? 'No patients in registry' : 'No patient selected'}
                </span>
                <p className="text-xs text-[#637188] dark:text-[#94A3B8] mt-1 max-w-xs">
                  {patients.length === 0
                    ? 'Register a patient using the button above to start managing clinical records and scans.'
                    : 'Select a patient from the roster on the left to inspect their medical dossier, scans, and prescriptions.'}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── Modal: Register New Patient ── */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/45 backdrop-blur-[2px]">
          <div className="w-full max-w-lg bg-white border border-[#DCE2EA] rounded-2xl shadow-xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="flex items-center justify-between px-5 py-4 bg-[#F8FAFC] border-b border-[#DCE2EA]">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#E7EEFE] text-[#154CC1] flex items-center justify-center font-bold">
                  <UserPlus className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[#16233B]">Register new patient</h3>
                  <span className="text-xs text-[#637188]">
                    Creates clinical record in hospital database with physician linkage
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="text-[#637188] hover:text-[#16233B] p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreatePatient} className="p-5 flex flex-col gap-3.5 overflow-y-auto text-xs">
              {createError && (
                <div className="p-3 bg-[#FDEAEA] border border-[#F5B5B5] text-[#AD1F1F] rounded-lg">
                  {createError}
                </div>
              )}

              {/* Attending Doctor Selection Dropdown */}
              <div className="p-3 bg-[#F8FAFC] border border-[#DCE2EA] rounded-xl flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-semibold text-[#16233B] flex items-center gap-1.5">
                    <Stethoscope className="w-3.5 h-3.5 text-[#246BFD]" />
                    <span>Assign attending physician *</span>
                  </label>
                  {currentDoctor && (
                    <button
                      type="button"
                      onClick={() => setCreateForm((prev) => ({ ...prev, doctor_id: currentDoctor.id }))}
                      className="text-[10.5px] font-medium text-[#154CC1] hover:underline cursor-pointer"
                    >
                      Assign to me ({currentDoctor.full_name?.split(',')[0] || 'My Roster'})
                    </button>
                  )}
                </div>
                <select
                  required
                  value={createForm.doctor_id || currentDoctor?.id || ''}
                  onChange={(e) => setCreateForm((prev) => ({ ...prev, doctor_id: e.target.value }))}
                  className="h-9 px-3 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg focus:border-[#246BFD] focus:ring-2 focus:ring-[#246BFD]/15 outline-none cursor-pointer"
                >
                  <option value="">-- Select attending doctor --</option>
                  {doctors
                    .filter((doc) => ['doctor', 'radiologist'].includes((doc.role || 'doctor').toLowerCase()))
                    .map((doc) => (
                    <option key={doc.id} value={doc.id}>
                      {doc.full_name} — {doc.specialty || doc.department || 'Physician'}
                    </option>
                  ))}
                </select>
                <span className="text-[10px] text-[#637188]">
                  The newly registered patient will appear directly under this doctor&apos;s daily diagnostic roster.
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div className="col-span-2 flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-[#16233B]">Full name *</label>
                  <input
                    type="text"
                    required
                    value={createForm.full_name}
                    onChange={(e) => setCreateForm((prev) => ({ ...prev, full_name: e.target.value }))}
                    className="h-9 px-3 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg focus:border-[#246BFD] focus:ring-2 focus:ring-[#246BFD]/15 outline-none"
                    placeholder="e.g. Robert Hansen"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-[#16233B]">Patient MRN</label>
                  <input
                    type="text"
                    value={createForm.patient_id}
                    onChange={(e) => setCreateForm((prev) => ({ ...prev, patient_id: e.target.value }))}
                    className="h-9 px-3 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg focus:border-[#246BFD] outline-none font-mono"
                    placeholder="PT-AUTO"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-[#16233B]">Age</label>
                  <input
                    type="number"
                    min="0"
                    max="125"
                    value={createForm.age}
                    onChange={(e) => setCreateForm((prev) => ({ ...prev, age: e.target.value }))}
                    className="h-9 px-3 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg focus:border-[#246BFD] outline-none font-mono"
                    placeholder="e.g. 52"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-[#16233B]">Gender</label>
                  <select
                    value={createForm.gender}
                    onChange={(e) => setCreateForm((prev) => ({ ...prev, gender: e.target.value }))}
                    className="h-9 px-2 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg focus:border-[#246BFD] outline-none cursor-pointer"
                  >
                    <option value="">Select Gender</option>
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                    <option value="Other">Other</option>
                  </select>
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-[#16233B]">Blood group</label>
                  <select
                    value={createForm.blood_group}
                    onChange={(e) => setCreateForm((prev) => ({ ...prev, blood_group: e.target.value }))}
                    className="h-9 px-2 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg focus:border-[#246BFD] outline-none cursor-pointer font-mono"
                  >
                    <option value="">Select Blood Group</option>
                    {['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((bg) => (
                      <option key={bg} value={bg}>
                        {bg}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Scan Modality Configuration */}
              <div className="flex flex-col gap-1 p-2.5 bg-[#F8FAFC] border border-[#DCE2EA] rounded-xl">
                <label className="text-[11px] font-semibold text-[#16233B] flex items-center gap-1.5">
                  <ScanLine className="w-3.5 h-3.5 text-[#246BFD]" />
                  <span>Scan modality</span>
                </label>
                <select
                  value={createForm.modality || 'X-Ray'}
                  onChange={(e) => setCreateForm((prev) => ({ ...prev, modality: e.target.value }))}
                  className="h-9 px-3 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg focus:border-[#246BFD] outline-none cursor-pointer font-medium"
                >
                  <option value="X-Ray">X-Ray (Plain Film)</option>
                  <option value="CT">CT Scan (Axial Series)</option>
                  <option value="MRI">MRI (Magnetic Resonance)</option>
                  <option value="Sonography">Sonography (Ultrasound)</option>
                  <option value="Dermoscopy">Dermoscopy</option>
                  <option value="Fundus Photography">Fundus Photography</option>
                  <option value="H&E Biopsy">H&E Biopsy</option>
                  <option value="PET-CT">PET-CT</option>
                  <option value="Mammography">Mammography</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-[#16233B]">Date of birth</label>
                  <input
                    type="date"
                    value={createForm.dob}
                    onChange={(e) => setCreateForm((prev) => ({ ...prev, dob: e.target.value }))}
                    className="h-9 px-3 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg focus:border-[#246BFD] outline-none font-mono"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-[#16233B]">Contact phone</label>
                  <input
                    type="tel"
                    value={createForm.contact_phone}
                    onChange={(e) => setCreateForm((prev) => ({ ...prev, contact_phone: e.target.value }))}
                    className="h-9 px-3 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg focus:border-[#246BFD] outline-none font-mono"
                    placeholder="+1 (555) 014-9982"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-[#16233B]">Email address</label>
                  <input
                    type="email"
                    value={createForm.email}
                    onChange={(e) => setCreateForm((prev) => ({ ...prev, email: e.target.value }))}
                    className="h-9 px-3 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg focus:border-[#246BFD] outline-none"
                    placeholder="patient@healthcare.org"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-[#16233B]">Emergency contact</label>
                  <input
                    type="text"
                    value={createForm.emergency_contact}
                    onChange={(e) =>
                      setCreateForm((prev) => ({ ...prev, emergency_contact: e.target.value }))
                    }
                    className="h-9 px-3 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg focus:border-[#246BFD] outline-none"
                    placeholder="e.g. Spouse: +1 (555) 901-2234"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-semibold text-[#16233B]">
                  Clinical notes & admission reason
                </label>
                <textarea
                  rows={2}
                  value={createForm.clinical_notes}
                  onChange={(e) => setCreateForm((prev) => ({ ...prev, clinical_notes: e.target.value }))}
                  className="px-3 py-2 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg focus:border-[#246BFD] outline-none resize-none"
                  placeholder="e.g. Acute dyspnea, persistent cough, non-smoker..."
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#DCE2EA]">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  disabled={isCreatingPatient}
                  className="px-4 py-2 text-xs font-medium text-[#637188] hover:text-[#16233B] bg-white border border-[#DCE2EA] rounded-lg hover:bg-[#F8FAFC] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isCreatingPatient}
                  style={{ backgroundColor: themeBrand }}
                  className="px-4 py-2 text-xs font-semibold text-white rounded-lg hover:brightness-90 shadow-xs cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                >
                  {isCreatingPatient ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Registering patient...</span>
                    </>
                  ) : (
                    'Register patient'
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Modal: Edit Patient Demographics ── */}
      {showEditModal && editingPatient && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/45 backdrop-blur-[2px]">
          <div className="w-full max-w-lg bg-white border border-[#DCE2EA] rounded-2xl shadow-xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="flex items-center justify-between px-5 py-4 bg-[#F8FAFC] border-b border-[#DCE2EA]">
              <div>
                <h3 className="text-sm font-bold text-[#16233B]">Edit patient demographics</h3>
                <span className="text-xs text-[#637188] font-mono">MRN: {editingPatient.patient_id}</span>
              </div>
              <button
                type="button"
                onClick={() => setShowEditModal(false)}
                className="text-[#637188] hover:text-[#16233B] p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSavePatientEdit} className="p-5 flex flex-col gap-3.5 overflow-y-auto text-xs">
              {editError && (
                <div className="p-3 bg-[#FDEAEA] border border-[#F5B5B5] text-[#AD1F1F] rounded-lg">
                  {editError}
                </div>
              )}

              {/* Attending Physician selection */}
              <div className="p-3 bg-[#F8FAFC] border border-[#DCE2EA] rounded-xl flex flex-col gap-1.5">
                <label className="text-[11px] font-semibold text-[#16233B] flex items-center gap-1.5">
                  <Stethoscope className="w-3.5 h-3.5 text-[#246BFD]" />
                  <span>Attending physician</span>
                </label>
                <select
                  value={editingPatient.doctor_id || ''}
                  onChange={(e) =>
                    setEditingPatient((prev) => ({ ...prev, doctor_id: e.target.value }))
                  }
                  className="h-9 px-3 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg focus:border-[#246BFD] focus:ring-2 focus:ring-[#246BFD]/15 outline-none cursor-pointer"
                >
                  <option value="">-- No specific doctor assigned --</option>
                  {doctors
                    .filter((doc) => ['doctor', 'radiologist'].includes((doc.role || 'doctor').toLowerCase()))
                    .map((doc) => (
                    <option key={doc.id} value={doc.id}>
                      {doc.full_name} — {doc.specialty || doc.department || 'Physician'}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-semibold text-[#16233B]">Full name *</label>
                <input
                  type="text"
                  required
                  value={editingPatient.full_name}
                  onChange={(e) =>
                    setEditingPatient((prev) => ({ ...prev, full_name: e.target.value }))
                  }
                  className="h-9 px-3 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg focus:border-[#246BFD] outline-none"
                  placeholder="e.g. Eleanor Vance"
                />
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div className="flex flex-col gap-1">
                  <label htmlFor="pm-edit-patient-age" className="text-[11px] font-semibold text-[#16233B] inline-flex items-center gap-1">
                    <span>Age</span>
                    {(editingPatient.age === null || editingPatient.age === undefined || editingPatient.age === '') && (
                      <span
                        role="img"
                        aria-label="Age missing warning"
                        title="Patient age is missing in database"
                        className="inline-flex items-center text-amber-500 shrink-0"
                      >
                        <AlertTriangle className="w-3.5 h-3.5" />
                      </span>
                    )}
                  </label>
                  <input
                    id="pm-edit-patient-age"
                    type="number"
                    min="0"
                    max="125"
                    value={editingPatient.age}
                    onChange={(e) =>
                      setEditingPatient((prev) => ({ ...prev, age: e.target.value }))
                    }
                    className="h-9 px-3 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg focus:border-[#246BFD] outline-none font-mono"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-[#16233B]">Gender</label>
                  <select
                    value={editingPatient.gender}
                    onChange={(e) =>
                      setEditingPatient((prev) => ({ ...prev, gender: e.target.value }))
                    }
                    className="h-9 px-2 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg focus:border-[#246BFD] outline-none cursor-pointer"
                  >
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                    <option value="Other">Other</option>
                  </select>
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-[#16233B]">Blood group</label>
                  <select
                    value={editingPatient.blood_group || 'O+'}
                    onChange={(e) =>
                      setEditingPatient((prev) => ({ ...prev, blood_group: e.target.value }))
                    }
                    className="h-9 px-2 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg focus:border-[#246BFD] outline-none cursor-pointer font-mono"
                  >
                    {['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((bg) => (
                      <option key={bg} value={bg}>
                        {bg}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Scan Modality Configuration */}
              <div className="flex flex-col gap-1 p-2.5 bg-[#F8FAFC] border border-[#DCE2EA] rounded-xl">
                <label className="text-[11px] font-semibold text-[#16233B] flex items-center gap-1.5">
                  <ScanLine className="w-3.5 h-3.5 text-[#246BFD]" />
                  <span>Scan modality</span>
                </label>
                <select
                  value={
                    editingPatient.modality ||
                    (editingPatient.scans && editingPatient.scans[0]?.modality) ||
                    'X-Ray'
                  }
                  onChange={(e) => {
                    const val = e.target.value;
                    setEditingPatient((prev) => ({
                      ...prev,
                      modality: val,
                      scans:
                        prev.scans && prev.scans.length > 0
                          ? prev.scans.map((s) => ({ ...s, modality: val }))
                          : [],
                    }));
                  }}
                  className="h-9 px-3 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg focus:border-[#246BFD] outline-none cursor-pointer font-medium"
                >
                  <option value="X-Ray">X-Ray (Plain Film)</option>
                  <option value="CT">CT Scan (Axial Series)</option>
                  <option value="MRI">MRI (Magnetic Resonance)</option>
                  <option value="Sonography">Sonography (Ultrasound)</option>
                  <option value="Dermoscopy">Dermoscopy</option>
                  <option value="Fundus Photography">Fundus Photography</option>
                  <option value="H&E Biopsy">H&E Biopsy</option>
                  <option value="PET-CT">PET-CT</option>
                  <option value="Mammography">Mammography</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-[#16233B]">Date of birth</label>
                  <input
                    type="date"
                    value={editingPatient.dob || ''}
                    onChange={(e) =>
                      setEditingPatient((prev) => ({ ...prev, dob: e.target.value }))
                    }
                    className="h-9 px-3 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg focus:border-[#246BFD] outline-none font-mono"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label htmlFor="edit-contact-phone" className="text-[11px] font-semibold text-[#16233B]">Contact phone</label>
                  <input
                    id="edit-contact-phone"
                    type="tel"
                    value={editingPatient.contact_phone || ''}
                    onChange={(e) =>
                      setEditingPatient((prev) => ({ ...prev, contact_phone: e.target.value }))
                    }
                    className="h-9 px-3 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg focus:border-[#246BFD] outline-none font-mono"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="edit-allergies" className="text-[11px] font-semibold text-[#16233B]">Allergies</label>
                <input
                  id="edit-allergies"
                  value={editingPatient.allergy_text || ''}
                  onChange={(e) =>
                    setEditingPatient((prev) => ({ ...prev, allergy_text: e.target.value }))
                  }
                  placeholder="Penicillin, Sulfa"
                  className="h-9 px-3 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg focus:border-[#246BFD] outline-none"
                />
                <p className="text-[10px] text-[#637188]">Separate names with commas. Leave blank when there are no known allergies.</p>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-[#16233B]">Email address</label>
                  <input
                    type="email"
                    value={editingPatient.email || ''}
                    onChange={(e) =>
                      setEditingPatient((prev) => ({ ...prev, email: e.target.value }))
                    }
                    className="h-9 px-3 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg focus:border-[#246BFD] outline-none"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-[#16233B]">Emergency contact</label>
                  <input
                    type="text"
                    value={editingPatient.emergency_contact || ''}
                    onChange={(e) =>
                      setEditingPatient((prev) => ({ ...prev, emergency_contact: e.target.value }))
                    }
                    className="h-9 px-3 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg focus:border-[#246BFD] outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-semibold text-[#16233B]">Clinical history notes</label>
                <textarea
                  rows={2}
                  value={editingPatient.clinical_notes || ''}
                  onChange={(e) =>
                    setEditingPatient((prev) => ({ ...prev, clinical_notes: e.target.value }))
                  }
                  className="px-3 py-2 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg focus:border-[#246BFD] outline-none resize-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#DCE2EA]">
                <button
                  type="button"
                  onClick={() => setShowEditModal(false)}
                  disabled={isSavingEdit}
                  className="px-4 py-2 text-xs font-medium text-[#637188] hover:text-[#16233B] bg-white border border-[#DCE2EA] rounded-lg hover:bg-[#F8FAFC] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingEdit}
                  style={{ backgroundColor: themeBrand }}
                  className="px-4 py-2 text-xs font-semibold text-white rounded-lg hover:brightness-95 shadow-xs cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                >
                  {isSavingEdit ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Saving changes...</span>
                    </>
                  ) : (
                    'Save changes'
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Modal: Delete Patient In-App Confirmation ── */}
      {patientToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/45 backdrop-blur-[2px]">
          <div className="w-full max-w-md bg-white border border-[#F5B5B5] rounded-2xl shadow-xl overflow-hidden p-5 flex flex-col gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#FDEAEA] text-[#AD1F1F] flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#16233B]">Delete patient record</h3>
                <span className="text-xs text-[#637188] font-mono">MRN: {patientToDelete.patient_id}</span>
              </div>
            </div>

            <p className="text-xs text-[#637188] leading-relaxed">
              Are you sure you want to permanently delete patient{' '}
              <strong className="text-[#16233B]">{patientToDelete.full_name}</strong>? This action
              will remove the patient demographics, all attached scans, and clinical audit trail entries.
            </p>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#DCE2EA]">
              <button
                type="button"
                disabled={isDeletingPatient}
                onClick={() => setPatientToDelete(null)}
                className="px-3.5 py-2 text-xs font-medium text-[#637188] bg-white border border-[#DCE2EA] rounded-lg hover:bg-[#F8FAFC] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeletingPatient}
                onClick={handleConfirmDeletePatient}
                className="px-4 py-2 text-xs font-semibold bg-[#AD1F1F] text-white rounded-lg hover:bg-[#8E1717] shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isDeletingPatient ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Deleting...</span>
                  </>
                ) : (
                  'Yes, delete patient'
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal: Delete Study In-App Confirmation ── */}
      {scanToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/45 backdrop-blur-[2px]">
          <div className="w-full max-w-md bg-white border border-[#F5B5B5] rounded-2xl shadow-xl overflow-hidden p-5 flex flex-col gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#FDEAEA] text-[#AD1F1F] flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#16233B]">Delete diagnostic study</h3>
                <span className="text-xs text-[#637188] font-mono">
                  {scanToDelete.modality} • {scanToDelete.anatomical_region}
                </span>
              </div>
            </div>

            <p className="text-xs text-[#637188] leading-relaxed">
              Are you sure you want to delete this scan upload and its generated AI diagnostic outputs?
            </p>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#DCE2EA]">
              <button
                type="button"
                disabled={isDeletingScan}
                onClick={() => setScanToDelete(null)}
                className="px-3.5 py-2 text-xs font-medium text-[#637188] bg-white border border-[#DCE2EA] rounded-lg hover:bg-[#F8FAFC] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeletingScan}
                onClick={handleConfirmDeleteScan}
                className="px-4 py-2 text-xs font-semibold bg-[#AD1F1F] text-white rounded-lg hover:bg-[#8E1717] shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isDeletingScan ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Deleting...</span>
                  </>
                ) : (
                  'Delete study'
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Integrated Study Upload Modal ── */}
      {showUploadModal && (
        <StudyUploadModal
          presetPatient={uploadPresetPatient}
          onClose={() => {
            setShowUploadModal(false);
            setUploadPresetPatient(null);
          }}
          onUploadSuccess={handleUploadSuccess}
        />
      )}

      {/* ── Patient Prescription Print Slip Modal ── */}
      {isPrintModalOpen && selectedPrescriptionToPrint && (
        <PrescriptionPrintModal
          isOpen={isPrintModalOpen}
          onClose={() => setIsPrintModalOpen(false)}
          prescription={selectedPrescriptionToPrint}
          patient={selectedPatient}
        />
      )}

      {/* ── Add Medication Direct to Patient Profile Modal (SQLite Persistent Storage) ── */}
      {isAddMedModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/45 backdrop-blur-[2px]">
          <div className="w-full max-w-lg bg-white border border-[#DCE2EA] rounded-2xl shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            {/* Modal Header */}
            <div className="px-5 py-3.5 bg-linear-to-r from-[#1D3463] to-[#244785] text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-white/15 flex items-center justify-center text-white">
                  <Pill className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold tracking-tight">Add Medication to Profile</h3>
                  <p className="text-[11px] text-white/80">
                    {selectedPatient?.full_name} • <span className="font-mono">{selectedPatient?.patient_id}</span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsAddMedModalOpen(false)}
                className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white/80 hover:text-white transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Quick Presets */}
            <div className="px-5 pt-3 pb-2 bg-[#F8FAFC] border-b border-[#DCE2EA]">
              <span className="text-[10px] font-bold text-[#637188] block mb-1.5">
                Quick Presets
              </span>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { name: 'Amoxicillin-Clavulanate', dosage: '625 mg', frequency: 'Oral • Twice daily (BID)', duration: '7 days', instructions: 'Take after meals' },
                  { name: 'Paracetamol', dosage: '650 mg', frequency: 'Oral • Three times daily (TID)', duration: '5 days', instructions: 'Take as needed for pain or fever' },
                  { name: 'Cetirizine', dosage: '10 mg', frequency: 'Oral • Once daily (OD - Night)', duration: '14 days', instructions: 'Take at bedtime' },
                  { name: 'Azithromycin', dosage: '500 mg', frequency: 'Oral • Once daily (OD)', duration: '3 days', instructions: 'Take 1 hour before meals' },
                  { name: 'Ibuprofen', dosage: '400 mg', frequency: 'Oral • Twice daily (BID)', duration: '3 days', instructions: 'Take strictly with food' },
                ].map((item) => (
                  <button
                    key={item.name}
                    type="button"
                    onClick={() => setNewMedForm({ ...item })}
                    className="px-2.5 py-1 text-[11px] font-medium bg-white hover:bg-[#E7EEFE] text-[#1D3463] border border-[#DCE2EA] hover:border-[#246BFD]/40 rounded-full transition-colors cursor-pointer shadow-2xs"
                  >
                    + {item.name}
                  </button>
                ))}
              </div>
            </div>

            {/* Modal Form */}
            <form onSubmit={handleAddMedicationSubmit} className="p-5 flex flex-col gap-3.5 text-xs">
              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-semibold text-[#16233B]">
                  Medication Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Amoxicillin, Paracetamol, Metformin"
                  value={newMedForm.name}
                  onChange={(e) => setNewMedForm((prev) => ({ ...prev, name: e.target.value }))}
                  className="h-9 px-3 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg focus:border-[#246BFD] outline-none font-medium"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-[#16233B]">
                    Dosage *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. 500 mg, 10 ml, 2 puffs"
                    value={newMedForm.dosage}
                    onChange={(e) => setNewMedForm((prev) => ({ ...prev, dosage: e.target.value }))}
                    className="h-9 px-3 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg focus:border-[#246BFD] outline-none font-mono"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-[#16233B]">
                    Duration *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. 5 days, 2 weeks, Ongoing"
                    value={newMedForm.duration}
                    onChange={(e) => setNewMedForm((prev) => ({ ...prev, duration: e.target.value }))}
                    className="h-9 px-3 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg focus:border-[#246BFD] outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-semibold text-[#16233B]">
                  Frequency & Timing
                </label>
                <select
                  value={newMedForm.frequency}
                  onChange={(e) => setNewMedForm((prev) => ({ ...prev, frequency: e.target.value }))}
                  className="h-9 px-3 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg focus:border-[#246BFD] outline-none cursor-pointer font-medium"
                >
                  <option value="">Select Frequency &amp; Timing</option>
                  <option value="Oral • Twice daily (BID)">Oral • Twice daily (BID)</option>
                  <option value="Oral • Three times daily (TID)">Oral • Three times daily (TID)</option>
                  <option value="Oral • Once daily (OD - Morning)">Oral • Once daily (OD - Morning)</option>
                  <option value="Oral • Once daily (OD - Night)">Oral • Once daily (OD - Night)</option>
                  <option value="Oral • Four times daily (QID)">Oral • Four times daily (QID)</option>
                  <option value="Oral • As needed (PRN)">Oral • As needed (PRN)</option>
                  <option value="Topical • Twice daily (BID)">Topical • Twice daily (BID)</option>
                  <option value="Ophthalmic • Four times daily (QID)">Ophthalmic • Four times daily (QID)</option>
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-semibold text-[#16233B]">
                  Special Instructions
                </label>
                <input
                  type="text"
                  placeholder="e.g. Take after meals with plenty of water"
                  value={newMedForm.instructions}
                  onChange={(e) => setNewMedForm((prev) => ({ ...prev, instructions: e.target.value }))}
                  className="h-9 px-3 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg focus:border-[#246BFD] outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#DCE2EA] mt-1">
                <button
                  type="button"
                  disabled={isSavingMed}
                  onClick={() => setIsAddMedModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-[#637188] hover:text-[#16233B] bg-white border border-[#DCE2EA] rounded-lg hover:bg-[#F8FAFC] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingMed}
                  style={{ backgroundColor: themeBrand }}
                  className="px-4 py-2 text-xs font-semibold hover:brightness-95 text-white rounded-lg shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isSavingMed ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Saving to Database...</span>
                    </>
                  ) : (
                    <>
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Medication</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── PDF Report Viewer Modal ── */}
      {viewingPdf && (
        <PdfViewerModal
          isOpen={!!viewingPdf}
          onClose={() => setViewingPdf(null)}
          pdfUrl={viewingPdf.url}
          fileName={viewingPdf.name || 'diagnostic_report.pdf'}
          patientName={selectedPatient?.full_name || 'Patient'}
          patientId={selectedPatient?.patient_id || ''}
          study={viewingPdf.study || viewingPdf.report || null}
        />
      )}

      {/* ── High-Resolution Scan Viewer Pop-up Modal ── */}
      {viewingScan && (
        <ScanViewerModal
          isOpen={!!viewingScan}
          onClose={() => setViewingScan(null)}
          study={viewingScan}
          scans={[viewingScan]}
          activeScanIndex={0}
        />
      )}

      {/* ── Clinical Audit Trail Right-to-Left Slide-Over Drawer ── */}
      {quickPatient && (
        <div className="fixed inset-0 z-[80]">
          <button
            type="button"
            aria-label="Close patient preview"
            className="absolute inset-0 bg-slate-900/40"
            onClick={() => setQuickPatient(null)}
          />
          <aside
            className="absolute inset-y-0 right-0 flex w-full max-w-md flex-col bg-white shadow-2xl dark:bg-[#141924]"
            style={{ animation: 'patient-drawer-in 220ms ease-out' }}
          >
            <style>{`@keyframes patient-drawer-in { from { transform: translateX(100%); } to { transform: translateX(0); } }`}</style>
            <div className="flex items-start justify-between gap-3 border-b border-[#DCE2EA] px-5 py-4 dark:border-[#272C3A]">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-[#637188]">Patient</p>
                <h2 className="truncate text-base font-bold text-[#16233B] dark:text-white">{quickPatient.full_name || quickPatient.name || 'Patient'}</h2>
                <p className="font-mono text-xs text-[#637188]">{quickPatient.patient_id || quickPatient.id}</p>
              </div>
              <button
                type="button"
                onClick={() => setQuickPatient(null)}
                className="rounded-lg p-1.5 text-[#637188] hover:bg-[#F1F5F9] hover:text-[#16233B] dark:hover:bg-[#1E2536] dark:hover:text-white"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 text-sm text-[#16233B] dark:text-white">
              <dl className="grid grid-cols-2 gap-3">
                {[
                  ['Age', quickPatient.age ?? '—', quickPatient.age === null || quickPatient.age === undefined || quickPatient.age === ''],
                  ['Gender', quickPatient.gender || '—', false],
                  ['Blood group', quickPatient.blood_group || '—', false],
                  ['Phone', quickPatient.contact_phone || quickPatient.phone || '—', false],
                  ['Doctor', quickPatient.doctor?.full_name || quickPatient.doctor_name || 'Unassigned', false],
                  ['Department', quickPatient.department || quickPatient.doctor?.department || '—', false],
                  ['Status', quickPatient.admission_status || '—', false],
                  ['Studies', Array.isArray(quickPatient.scans) ? quickPatient.scans.length : (quickPatient.total_scans ?? '—'), false],
                ].map(([label, value, isMissing]) => (
                  <div key={label}>
                    <dt className="text-[10px] font-semibold uppercase tracking-wide text-[#637188] inline-flex items-center gap-1">
                      <span>{label}</span>
                      {isMissing && (
                        <AlertTriangle className="w-3 h-3 text-amber-500 shrink-0" title="Age missing in database" />
                      )}
                    </dt>
                    <dd className={`mt-0.5 break-words ${isMissing ? 'text-amber-600 dark:text-amber-400 font-medium' : ''}`}>{value}</dd>
                  </div>
                ))}
              </dl>
              {(quickPatient.email || quickPatient.address) && (
                <div className="space-y-1 text-xs text-[#475569] dark:text-[#CBD5E1]">
                  {quickPatient.email && <p>{quickPatient.email}</p>}
                  {quickPatient.address && <p>{quickPatient.address}</p>}
                </div>
              )}
              {quickPatient.clinical_notes && (
                <p className="rounded-lg bg-[#F8FAFC] p-3 text-xs leading-relaxed text-[#475569] dark:bg-[#111827] dark:text-[#CBD5E1]">
                  {quickPatient.clinical_notes}
                </p>
              )}
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-[#DCE2EA] px-5 py-3 dark:border-[#272C3A]">
              <button
                type="button"
                onClick={() => setQuickPatient(null)}
                className="rounded-lg px-3 py-2 text-xs font-semibold text-[#475569] hover:bg-[#F1F5F9] dark:text-[#CBD5E1] dark:hover:bg-[#1E2536]"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  const selected = quickPatient;
                  setQuickPatient(null);
                  handleSelectPatient(selected);
                }}
                className="rounded-lg bg-[#16233B] px-3 py-2 text-xs font-semibold text-white hover:brightness-110"
              >
                Open full record
              </button>
            </div>
          </aside>
        </div>
      )}

      <AuditTrailDrawer
        isOpen={isAuditDrawerOpen}
        onClose={() => setIsAuditDrawerOpen(false)}
        visit={selectedVisitForDrawer || (selectedPatient ? {
          id: `VISIT-${selectedPatient?.patient_id || 'ACTIVE'}`,
          patient_id: selectedPatient?.patient_id,
          doctor_name: currentDoctor?.full_name || 'Dr. Michale',
          created_at: new Date().toISOString(),
          status: 'COMPLETED',
          clinical_notes: 'Regular checkup & longitudinal follow-up'
        } : null)}
        isDarkMode={isDarkMode}
        isReceptionist={isReceptionist}
        onOpenPrescription={handleDrawerOpenPrescription}
        onOpenScans={handleDrawerOpenScans}
        onOpenReports={handleDrawerOpenReports}
        onOpenAiReport={handleDrawerOpenAiReport}
      />
    </div>
  );
}
