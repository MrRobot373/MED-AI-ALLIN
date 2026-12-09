import React, { useState, useEffect, useMemo, useRef } from 'react';
import { parseAllergyList } from '../../utils/allergies';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Calendar,
  Clock,
  AlertTriangle,
  CheckCircle2,
  ArrowRight,
  TrendingUp,
  FileText,
  Users,
  ChevronLeft,
  ChevronRight,
  UserPlus,
  Stethoscope,
  Plus,
  X,
  RefreshCw,
  Printer,
  Trash2,
  ChevronDown,
  Check,
  Search,
  Bell,
  Sun,
  Moon,
  Sparkles,
  XCircle,
  Megaphone,
  WifiOff,
  Eye,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useAppSettings } from '../../context/AppSettingsContext';
import { useUploadAnalysis } from '../../services/uploadAnalysisManager';
import PrescriptionPrintModal from '../prescriptions/PrescriptionPrintModal';
import PatientProfileDrawer from './PatientProfileDrawer';
import { getPatientPrescriptions, clearPatientPrescriptions, savePatientPrescription } from '../prescriptions/prescriptionStore';
import CustomCalendar from '../../components/common/CustomCalendar';

// ── Calendar Queue Date Helpers ──
export function toLocalDateString(dateObj) {
  const year = dateObj.getFullYear();
  const month = String(dateObj.getMonth() + 1).padStart(2, '0');
  const day = String(dateObj.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getTodayDateString() {
  return toLocalDateString(new Date());
}

export function getPatientDateString(patient) {
  if (!patient) return getTodayDateString();
  // Active admission timestamp takes precedence over stale scheduled dates
  const raw =
    patient.admitted_at ||
    patient.scheduledDate ||
    patient.date ||
    patient.scheduled_date ||
    patient.created_at ||
    patient.createdAt;
  if (!raw) return getTodayDateString();

  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      return trimmed;
    }
    const hasTime = /\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}/.test(trimmed);
    const hasTz = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
    const normalized = hasTime && !hasTz ? `${trimmed.replace(' ', 'T')}Z` : trimmed.replace(' ', 'T');
    const d = new Date(normalized);
    if (!isNaN(d.getTime())) {
      return toLocalDateString(d);
    }
    const match = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
    if (match) {
      return match[1];
    }
  }

  const d = new Date(raw);
  if (isNaN(d.getTime())) return getTodayDateString();

  return toLocalDateString(d);
}

export function formatDateForDisplay(dateStr) {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  if (parts.length === 3) {
    const y = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10) - 1;
    const d = parseInt(parts[2], 10);
    const dateObj = new Date(y, m, d);
    if (!isNaN(dateObj.getTime())) {
      return dateObj.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
    }
  }
  return dateStr;
}

export function formatDashboardDate(dateStr) {
  if (!dateStr) return '';
  const parts = String(dateStr).split('-');
  if (parts.length === 3) {
    const y = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10) - 1;
    const d = parseInt(parts[2], 10);
    const dateObj = new Date(y, m, d);
    if (!isNaN(dateObj.getTime())) {
      const weekday = dateObj.toLocaleDateString('en-US', { weekday: 'short' });
      const day = dateObj.getDate();
      const month = dateObj.toLocaleDateString('en-US', { month: 'short' });
      const year = dateObj.getFullYear();
      return `${weekday}, ${day} ${month} ${year}`;
    }
  }
  return dateStr;
}

// Parse time string into total minutes from midnight for reliable chronological sorting
export function parseTimeToMinutes(timeStr) {
  if (!timeStr) return 9999;
  const str = String(timeStr).trim();
  const ampmMatch = str.match(/^(\d{1,2}):(\d{2})\s*(am|pm)?$/i);
  if (ampmMatch) {
    let hours = parseInt(ampmMatch[1], 10);
    const mins = parseInt(ampmMatch[2], 10);
    const meridiem = (ampmMatch[3] || '').toUpperCase();

    if (meridiem === 'PM' && hours < 12) {
      hours += 12;
    } else if (meridiem === 'AM' && hours === 12) {
      hours = 0;
    } else if (!meridiem) {
      // In clinical clinic queues (standard daytime hours 08:00 - 20:00),
      // hours 1..7 without meridiem (e.g. 01:34, 02:00, 03:15, 04:30) represent PM (13:00 - 19:00).
      if (hours >= 1 && hours <= 7) {
        hours += 12;
      }
    }
    return hours * 60 + mins;
  }
  const parts = str.split(':');
  if (parts.length >= 2) {
    let h = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10);
    if (!isNaN(h) && !isNaN(m)) {
      if (h >= 1 && h <= 7) {
        h += 12;
      }
      return h * 60 + m;
    }
  }
  return 9999;
}

// Format time string for clinical queue badge display (e.g. 11:30 AM, 01:34 PM)
export function formatQueueTimeDisplay(timeStr) {
  if (!timeStr) return '--:--';
  const str = String(timeStr).trim();
  const ampmMatch = str.match(/^(\d{1,2}):(\d{2})\s*(am|pm)?$/i);
  if (ampmMatch) {
    let hours = parseInt(ampmMatch[1], 10);
    const mins = parseInt(ampmMatch[2], 10);
    let meridiem = (ampmMatch[3] || '').toUpperCase();
    if (!meridiem) {
      if (hours >= 12 && hours < 24) {
        meridiem = 'PM';
      } else if (hours >= 1 && hours <= 7) {
        meridiem = 'PM';
      } else {
        meridiem = 'AM';
      }
    }
    const h12 = hours % 12 || 12;
    return `${String(h12).padStart(2, '0')}:${String(mins).padStart(2, '0')} ${meridiem}`;
  }
  return timeStr;
}

// Calculate next available 15-minute slot based on current local time and queue occupancy
export function computeNext15MinSlot(patientsList, referenceDate = new Date()) {
  const now = referenceDate instanceof Date && !isNaN(referenceDate) ? referenceDate : new Date();
  const currentHours = now.getHours();
  const currentMins = now.getMinutes();

  // Match with current local time: round to the current 15-minute timeframe (:00, :15, :30, :45)
  let candidateMinutes = currentHours * 60 + Math.floor(currentMins / 15) * 15;

  const occupiedSet = new Set(
    (patientsList || []).map((p) => (p?.time || '').trim()).filter(Boolean)
  );

  // If current timeframe is occupied, loop forward in 15-minute increments until an unoccupied slot is found
  let attempts = 0;
  while (attempts < 96) {
    const h = Math.floor(candidateMinutes / 60) % 24;
    const m = candidateMinutes % 60;
    const timeStr = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;

    if (!occupiedSet.has(timeStr)) {
      return timeStr;
    }

    // Current timeframe is occupied, advance to next 15-minute timeframe
    candidateMinutes += 15;
    attempts++;
  }

  const fallbackH = Math.floor(candidateMinutes / 60) % 24;
  const fallbackM = candidateMinutes % 60;
  return `${String(fallbackH).padStart(2, '0')}:${String(fallbackM).padStart(2, '0')}`;
}

export function isTimeSlotOccupied(timeStr, patientsList) {
  if (!timeStr || !patientsList || patientsList.length === 0) return false;
  return patientsList.some((p) => (p?.time || '').trim() === timeStr.trim());
}

export function getSlotOccupant(timeStr, patientsList) {
  if (!timeStr || !patientsList || patientsList.length === 0) return null;
  return patientsList.find((p) => (p?.time || '').trim() === timeStr.trim()) || null;
}


// Format 15-minute interval for human-readable display (e.g. 12:30 PM - 12:45 PM)
export function format15MinSlotRange(timeStr) {
  if (!timeStr) return '';
  const totalMins = parseTimeToMinutes(timeStr);
  if (totalMins >= 9999) return timeStr;
  const h = Math.floor(totalMins / 60) % 24;
  const m = totalMins % 60;
  const endTotal = totalMins + 15;
  const endH = Math.floor(endTotal / 60) % 24;
  const endM = endTotal % 60;

  const to12 = (hours, mins) => {
    const period = hours >= 12 ? 'PM' : 'AM';
    const h12 = hours % 12 || 12;
    return `${h12}:${String(mins).padStart(2, '0')} ${period}`;
  };

  return `${to12(h, m)} – ${to12(endH, endM)}`;
}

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

// Zero mock data seeded. Only real clinical registrations exist.
export const DEFAULT_SEED_PATIENTS = () => [];

const TODAY_SCHEDULED_PATIENTS = [];

export default function DashboardPage({ onNavigate, onDiagnosePatient, onOpenPatientProfile }) {
  const { currentDoctor, doctors, token, updateAvailabilityStatus, canAccess } = useAuth();
  const canDeleteFromQueue = canAccess ? canAccess('patient_queue_delete') : true;
  const { isDarkMode, activeTheme, toggleDarkMode } = useAppSettings();
  const themeBrand = activeTheme?.primary || '#1D3463';
  const themeSoftBg = activeTheme?.softBg || '#EBF3FE';
  const themeCardBorder = activeTheme?.cardBorder || '#DCE2EA';
  const [filterStatus, setFilterStatus] = useState('WAITING');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDepartment, setSelectedDepartment] = useState('ALL');
  const [callAnnouncement, setCallAnnouncement] = useState(null);
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const [isAvailabilityMenuOpen, setIsAvailabilityMenuOpen] = useState(false);

  // Monitor network online/offline status
  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Persistent Background Analysis Tasks
  const { allTasks, cancelTask } = useUploadAnalysis();
  const activeRunningTask = allTasks.find(
    (t) => t.status === 'uploading' || t.status === 'analyzing'
  );

  const AVAILABILITY_CONFIG = {
    available: {
      id: 'available',
      label: 'Available',
      badgeLabel: 'On Duty • Available',
      subtitle: 'Actively accepting patients into queue',
      color: 'bg-[#E3F7ED] text-[#147145] border-[#249E65]/30',
      dot: 'bg-[#249E65]',
    },
    in_consultation: {
      id: 'in_consultation',
      label: 'In Consultation',
      badgeLabel: 'In Consultation',
      subtitle: 'Currently examining an active patient',
      color: 'bg-[#FEF3C7] text-[#92400E] border-[#F59E0B]/30',
      dot: 'bg-[#F59E0B]',
    },
    in_procedure: {
      id: 'in_procedure',
      label: 'In Procedure / Surgery',
      badgeLabel: 'In Procedure',
      subtitle: 'Active imaging scan or clinical intervention',
      color: 'bg-[#E7EEFE] text-[#154CC1] border-[#246BFD]/30',
      dot: 'bg-[#246BFD]',
    },
    break: {
      id: 'break',
      label: 'On Break',
      badgeLabel: 'On Break',
      subtitle: 'Temporarily stepped away from desk',
      color: 'bg-[#F1F5F9] text-[#475569] border-[#CBD5E1]',
      dot: 'bg-[#94A3B8]',
    },
    offline: {
      id: 'offline',
      label: 'Off Duty',
      badgeLabel: 'Off Duty / Offline',
      subtitle: 'Shift finished; queue intake paused',
      color: 'bg-[#FDEAEA] text-[#AD1F1F] border-[#F5B5B5]',
      dot: 'bg-[#DC2626]',
    },
  };
  const AVAILABILITY_LIST = Object.values(AVAILABILITY_CONFIG);
  const currentAvailabilityKey = (currentDoctor?.availability_status || 'available')
    .toLowerCase()
    .replace(/\s+/g, '_');
  const currentAvailabilityCfg =
    AVAILABILITY_CONFIG[currentAvailabilityKey] || AVAILABILITY_CONFIG.available;

  const userRole = (currentDoctor?.role || 'doctor').toLowerCase();
  const isDoctor = userRole === 'doctor';
  const isReceptionist = userRole === 'receptionist';
  const isAdmin = userRole === 'admin' || userRole === 'superadmin';

  // Clinical Doctors: strictly filter out receptionists, admins, superadmins
  const availableClinicalDoctors = useMemo(() => {
    const list = (doctors || []).filter((d) => {
      const r = (d.role || '').toLowerCase();
      return r === 'doctor' || r === 'physician';
    });
    // Ensure current doctor is included if role is doctor
    if (isDoctor && currentDoctor && !list.some((d) => d.id === currentDoctor.id)) {
      list.unshift(currentDoctor);
    }
    return list;
  }, [doctors, isDoctor, currentDoctor]);

  // Hospital Departments: sourced dynamically strictly from Admin configuration (Zero Mock Data)
  const hospitalDepartments = useMemo(() => {
    try {
      const s = localStorage.getItem('medai_admin_departments_config');
      if (s) {
        const parsed = JSON.parse(s);
        if (Array.isArray(parsed?.departments) && parsed.departments.length > 0) {
          const activeDepts = parsed.departments.filter(
            (d) =>
              d.active !== false &&
              !['dept-1', 'dept-2', 'dept-3', 'dept-4', 'dept-5'].includes(d.id) &&
              !['Dr. Alexander Vance', 'Dr. Eleanor Vance', 'Dr. Marcus Sterling'].includes(d.head)
          );
          if (activeDepts.length > 0) return activeDepts;
        }
      }
    } catch { }
    return [];
  }, []);

  // Doctor / Clinical Departments for patient diagnostic scheduling:
  // Strictly filters out non-clinical departments (Administration, Reception, Front Desk, Billing, etc.)
  const doctorDepartments = useMemo(() => {
    const NON_CLINICAL_KEYWORDS = [
      'admin',
      'executive',
      'reception',
      'front desk',
      'admission',
      'intake',
      'billing',
      'accounts',
      'finance',
      'accounting',
      'human resources',
      'hr',
      'management',
      'clerical',
      'secretar',
      'security',
      'housekeeping',
      'maintenance',
      'it support',
      'helpdesk',
      'records',
      'archive',
    ];

    const isClinicalDoctorDept = (dept) => {
      if (!dept) return false;
      const name = (dept.name || '').trim().toLowerCase();
      if (!name) return false;

      // Explicit non-clinical type or flag
      if (
        dept.type === 'administrative' ||
        dept.type === 'support' ||
        dept.type === 'reception' ||
        dept.isClinical === false
      ) {
        return false;
      }

      // Exclude if name matches administrative or receptionist keywords
      if (NON_CLINICAL_KEYWORDS.some((kw) => name.includes(kw))) {
        return false;
      }

      return true;
    };

    // Filter active hospital departments configured by admin
    const filtered = (hospitalDepartments || []).filter(isClinicalDoctorDept);

    // Also include any department belonging to an active clinical doctor if not already present
    const existingNames = new Set(filtered.map((d) => d.name?.trim().toLowerCase()));
    (availableClinicalDoctors || []).forEach((doc) => {
      const docDept = (doc.department || '').trim();
      if (
        docDept &&
        !existingNames.has(docDept.toLowerCase()) &&
        !NON_CLINICAL_KEYWORDS.some((kw) => docDept.toLowerCase().includes(kw))
      ) {
        filtered.push({
          id: `dept-doc-${doc.id || docDept.toLowerCase().replace(/\s+/g, '-')}`,
          name: docDept,
          active: true,
        });
        existingNames.add(docDept.toLowerCase());
      }
    });

    // Fallback clinical doctor departments if hospital has none configured yet
    if (filtered.length === 0) {
      return [
        { id: 'dept-radiology', name: 'Radiology' },
        { id: 'dept-cardiology', name: 'Cardiology' },
        { id: 'dept-imaging', name: 'Medical Imaging' },
        { id: 'dept-dermatology', name: 'Dermatology' },
        { id: 'dept-ophthalmology', name: 'Ophthalmology' },
        { id: 'dept-histopathology', name: 'Histopathology' },
      ];
    }

    return filtered;
  }, [hospitalDepartments, availableClinicalDoctors]);

  // Calendar Queue Date Filter State: defaults strictly to today's date
  const [selectedDate, setSelectedDate] = useState(() => getTodayDateString());
  const isSelectedDateToday = selectedDate === getTodayDateString();
  const dateInputRef = useRef(null);

  const handleStepDate = (deltaDays) => {
    setSelectedDate((prevDate) => {
      const parts = (prevDate || getTodayDateString()).split('-');
      if (parts.length === 3) {
        const y = parseInt(parts[0], 10);
        const m = parseInt(parts[1], 10) - 1;
        const d = parseInt(parts[2], 10);
        const target = new Date(y, m, d);
        target.setDate(target.getDate() + deltaDays);
        const nextY = target.getFullYear();
        const nextM = String(target.getMonth() + 1).padStart(2, '0');
        const nextD = String(target.getDate()).padStart(2, '0');
        return `${nextY}-${nextM}-${nextD}`;
      }
      return getTodayDateString();
    });
  };

  const handleResetToToday = () => {
    setSelectedDate(getTodayDateString());
  };

  // Queue Scope: doctors default to their dedicated queue, admins & receptionists see all
  const [queueScope, setQueueScope] = useState(() => (isDoctor ? 'mine' : 'all'));

  // Patient Profile Slide-Over Drawer State
  const [selectedPatientForDrawer, setSelectedPatientForDrawer] = useState(null);
  const [isPatientDrawerOpen, setIsPatientDrawerOpen] = useState(false);

  const handlePatientClick = (patient) => {
    setSelectedPatientForDrawer(patient);
    setIsPatientDrawerOpen(true);
  };

  const activeHospitalId = currentDoctor?.hospital_id || null;
  const queueStorageKey = activeHospitalId
    ? `medai_today_scheduled_queue_${activeHospitalId}`
    : 'medai_today_scheduled_queue';

  const readScopedQueue = () => {
    try {
      const saved = localStorage.getItem(queueStorageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const cleaned = parsed
            .map((p) => {
              const pDate = p.scheduledDate || p.date || p.scheduled_date || getPatientDateString(p);
              return {
                ...p,
                scheduledDate: pDate,
                date: pDate,
              };
            })
            .filter((p) => {
              if (isMockPatient(p)) return false;
              if (currentDoctor?.role === 'superadmin') return true;
              if (activeHospitalId && p.hospital_id && p.hospital_id !== activeHospitalId) return false;
              return true;
            })
            .sort((a, b) => parseTimeToMinutes(a.time) - parseTimeToMinutes(b.time));
          if (cleaned.length !== parsed.length) {
            if (cleaned.length === 0) {
              localStorage.removeItem(queueStorageKey);
            } else {
              localStorage.setItem(queueStorageKey, JSON.stringify(cleaned));
            }
          }
          return cleaned;
        }
      }
      return [];
    } catch {
      return [];
    }
  };

  // Load scheduled patients from localStorage strictly scoped to active hospital tenant
  const [scheduledPatients, setScheduledPatients] = useState(readScopedQueue);

  // When active hospital or doctor switches, re-initialize queue
  useEffect(() => {
    setScheduledPatients(readScopedQueue());
  }, [activeHospitalId, currentDoctor?.id]);

  // Sync to localStorage under hospital key
  useEffect(() => {
    try {
      localStorage.setItem(queueStorageKey, JSON.stringify(scheduledPatients));
    } catch (_) { }
  }, [scheduledPatients, queueStorageKey]);

  // Patients strictly filtered to selected date (defaults to today)
  const dateFilteredPatients = useMemo(() => {
    return (scheduledPatients || []).filter(
      (p) => getPatientDateString(p) === selectedDate
    );
  }, [scheduledPatients, selectedDate]);

  // Activity counts per date for custom calendar indicator dots
  const patientDateCounts = useMemo(() => {
    const counts = {};
    (scheduledPatients || []).forEach((p) => {
      const d = getPatientDateString(p);
      if (d) counts[d] = (counts[d] || 0) + 1;
    });
    return counts;
  }, [scheduledPatients]);

  // Receptionist Prescription Printing State
  const [selectedPrescriptionForPrint, setSelectedPrescriptionForPrint] = useState(null);
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);

  // Delete Patient State & Confirmation Modal
  const [patientToDelete, setPatientToDelete] = useState(null);
  const [isDeletingPatient, setIsDeletingPatient] = useState(false);

  const handleConfirmDeletePatient = async () => {
    if (!patientToDelete) return;
    if (!canDeleteFromQueue) {
      setIsDeletingPatient(false);
      setPatientToDelete(null);
      return;
    }
    setIsDeletingPatient(true);
    const targetId = patientToDelete.id || patientToDelete.patientId || patientToDelete.patient_id;

    try {
      // Remove from backend reception admissions queue if present, preserving patient database record
      await fetch(`http://127.0.0.1:8001/api/v1/reception/queue/${encodeURIComponent(targetId)}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
    } catch (err) {
      console.warn('Queue removal sync notice (offline or local queue):', err);
    }

    // Remove patient only from scheduled queue state & localStorage (record remains preserved in database)
    const updated = scheduledPatients.filter(
      (p) => (p.id || p.patientId || p.patient_id) !== targetId
    );
    setScheduledPatients(updated);
    try {
      localStorage.setItem(queueStorageKey, JSON.stringify(updated));
    } catch (_) {}

    // Dispatch events to notify other screens (PatientManager, Receptionist, etc.)
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('medai_patient_registered'));
      window.dispatchEvent(new CustomEvent('medai_queue_updated'));
      window.dispatchEvent(new Event('storage'));
    }

    setIsDeletingPatient(false);
    setPatientToDelete(null);
  };

  // Reschedule Patient State & Modal
  const [isRescheduleModalOpen, setIsRescheduleModalOpen] = useState(false);
  const [reschedulePatient, setReschedulePatient] = useState(null);
  const [rescheduleNewTime, setRescheduleNewTime] = useState('');
  const [rescheduleNewDate, setRescheduleNewDate] = useState('');
  const [rescheduleReason, setRescheduleReason] = useState('Patient delayed or unable to attend on time');
  const [rescheduleError, setRescheduleError] = useState(null);

  const handleOpenRescheduleModal = (patient) => {
    setReschedulePatient(patient);
    setRescheduleNewDate(getPatientDateString(patient));
    setRescheduleReason('Patient delayed or unable to attend on time');
    setRescheduleError(null);

    // Compute next slot or 30 mins later using 24-hour resolved minutes
    const parsedMins = parseTimeToMinutes(patient.time || '10:00');
    const curMins = parsedMins < 9999 ? parsedMins : 10 * 60;
    const suggestedMins = curMins + 30;
    const h = Math.floor(suggestedMins / 60) % 24;
    const m = suggestedMins % 60;
    const suggestedTime = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    setRescheduleNewTime(suggestedTime);
    setIsRescheduleModalOpen(true);
  };

  const handleAdjustRescheduleTime = (deltaMinutes) => {
    const parts = (rescheduleNewTime || '10:00').split(':');
    const h = parseInt(parts[0], 10) || 0;
    const m = parseInt(parts[1], 10) || 0;
    const updatedMins = Math.max(0, Math.min(23 * 60 + 45, h * 60 + m + deltaMinutes));
    const newH = Math.floor(updatedMins / 60) % 24;
    const newM = updatedMins % 60;
    setRescheduleNewTime(`${String(newH).padStart(2, '0')}:${String(newM).padStart(2, '0')}`);
  };

  // Compute live queue shift preview: patients after reschedulePatient shift forward!
  const getQueueShiftPreview = () => {
    if (!reschedulePatient) return [];
    const patientDate = getPatientDateString(reschedulePatient);
    const waitingList = scheduledPatients
      .filter((p) => getPatientDateString(p) === patientDate && p.status !== 'Completed')
      .sort((a, b) => (a.time || '').localeCompare(b.time || ''));

    const targetIdx = waitingList.findIndex((p) => p.id === reschedulePatient.id);
    if (targetIdx === -1) return [];

    const vacatedTimes = waitingList.slice(targetIdx).map((p) => p.time);
    const shifts = [];
    for (let i = targetIdx + 1; i < waitingList.length; i++) {
      const p = waitingList[i];
      const shiftedTime = vacatedTimes[i - (targetIdx + 1)];
      shifts.push({
        id: p.id,
        patientName: p.patientName,
        oldTime: p.time,
        newTime: shiftedTime,
      });
    }
    return shifts;
  };

  // Confirm rescheduling & execute queue shift
  const handleConfirmReschedule = (e) => {
    if (e) e.preventDefault();
    if (!reschedulePatient || !rescheduleNewTime) {
      setRescheduleError('Please specify a valid new time slot.');
      return;
    }

    const origDate = getPatientDateString(reschedulePatient);
    const targetDate = rescheduleNewDate || origDate;
    const todayStr = getTodayDateString();
    if (targetDate < todayStr) {
      setRescheduleError('Appointments cannot be rescheduled to a past date.');
      return;
    }

    setScheduledPatients((prevQueue) => {
      const waitingList = prevQueue
        .filter((p) => getPatientDateString(p) === origDate && p.status !== 'Completed')
        .sort((a, b) => parseTimeToMinutes(a.time) - parseTimeToMinutes(b.time));

      const targetIdx = waitingList.findIndex((p) => p.id === reschedulePatient.id);
      if (targetIdx === -1) return prevQueue;

      const vacatedTimes = waitingList.slice(targetIdx).map((p) => p.time);
      const timeUpdates = {};

      // All patients after targetIdx shift forward
      for (let i = targetIdx + 1; i < waitingList.length; i++) {
        const p = waitingList[i];
        const shiftedTime = vacatedTimes[i - (targetIdx + 1)];
        timeUpdates[p.id] = shiftedTime;
      }

      // Target patient takes the chosen new slot & date
      timeUpdates[reschedulePatient.id] = rescheduleNewTime;

      const updated = prevQueue.map((p) => {
        if (p.id === reschedulePatient.id) {
          const oldTime = p.time;
          return {
            ...p,
            scheduledDate: targetDate,
            date: targetDate,
            time: rescheduleNewTime,
            findings: [
              `Rescheduled: ${oldTime} (${formatDateForDisplay(origDate)}) → ${rescheduleNewTime} (${formatDateForDisplay(targetDate)})`,
              ...(p.findings || []).filter(
                (f) => !f.includes('Rescheduled') && !f.includes('Shifted forward')
              ),
            ],
          };
        }
        if (timeUpdates[p.id]) {
          const oldTime = p.time;
          const updatedTime = timeUpdates[p.id];
          return {
            ...p,
            time: updatedTime,
            findings: [
              `Shifted forward: ${oldTime} → ${updatedTime}`,
              ...(p.findings || []).filter((f) => !f.includes('Shifted forward')),
            ],
          };
        }
        return p;
      });

      return updated.sort((a, b) => parseTimeToMinutes(a.time) - parseTimeToMinutes(b.time));
    });

    if (targetDate !== selectedDate) {
      setSelectedDate(targetDate);
    }

    const rescheduledPatId = reschedulePatient.patientId || reschedulePatient.patient_id || reschedulePatient.id;
    if (rescheduledPatId) {
      fetch(`http://127.0.0.1:8001/api/v1/patients/${encodeURIComponent(rescheduledPatId)}/reschedule`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          scheduled_date: targetDate,
          scheduled_time: rescheduleNewTime,
        }),
      })
        .then(() => {
          window.dispatchEvent(new CustomEvent('medai_audit_trail_updated', { detail: { patientId: rescheduledPatId } }));
          window.dispatchEvent(new CustomEvent('medai_queue_updated'));
        })
        .catch((err) => console.warn('Reschedule backend sync notice:', err));
    }

    setIsRescheduleModalOpen(false);
    setReschedulePatient(null);
  };

  // Quick complete diagnosis from dashboard (moves patient to completed section and readies prescription)
  const handleQuickCompleteDiagnosis = (patient) => {
    const rx = {
      id: `RX-${Date.now().toString().slice(-6)}`,
      patientId: patient.id,
      patientName: patient.patientName,
      age: patient.age ?? null,
      gender: patient.gender || '',
      clinicalIndication: patient.reason || 'Diagnostic clinical evaluation',
      department: patient.department || 'radiology',
      doctorName: patient.doctorName || currentDoctor?.full_name || 'Attending Physician',
      doctorSpecialty: currentDoctor?.specialty || 'Diagnostic Medicine',
      licenseNumber: 'MD-84920-CA',
      date: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
      aiImpression: 'Diagnostic assessment completed. Attending physician recommends clinical rest and review.',
      doctorNotes: 'Prescription finalized. Receptionist please print and hand slip to patient.',
      medications: [],
      completedAt: new Date().toISOString(),
      status: 'Completed',
      isPrinted: false,
    };

    savePatientPrescription(patient.id, rx);

    setScheduledPatients((prevQueue) =>
      prevQueue.map((p) => {
        if (p.id === patient.id) {
          return {
            ...p,
            status: 'Completed',
            prescriptionReady: true,
            prescription: rx,
            findings: [
              'Prescription ready',
              'Diagnosis completed by doctor',
              ...(p.findings || []).filter(
                (f) => !f.includes('queue scheduled') && !f.includes('Awaiting doctor')
              ),
            ],
          };
        }
        return p;
      })
    );
  };

  // Listen for prescription & reception queue updates from doctor's workspace and front desk
  useEffect(() => {
    const reloadQueue = () => {
      try {
        const saved = localStorage.getItem(queueStorageKey);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) {
            const cleaned = parsed
              .map((p) => {
                const pDate = p.scheduledDate || p.date || p.scheduled_date || getPatientDateString(p);
                return {
                  ...p,
                  scheduledDate: pDate,
                  date: pDate,
                };
              })
              .filter((p) => {
                if (isMockPatient(p)) return false;
                if (currentDoctor?.role === 'superadmin') return true;
                if (activeHospitalId && p.hospital_id && p.hospital_id !== activeHospitalId) return false;
                return true;
              })
              .sort((a, b) => parseTimeToMinutes(a.time) - parseTimeToMinutes(b.time));
            setScheduledPatients(cleaned);
          }
        }
      } catch (_) { }
    };

    const syncBackendQueue = async () => {
      try {
        const resp = await fetch('http://127.0.0.1:8001/api/v1/reception/admissions', {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (!resp.ok) return;
        const admittedList = await resp.json();
        if (!Array.isArray(admittedList)) return;

        setScheduledPatients((prevQueue) => {
          const queueMap = new Map();
          // Keep existing local queue items that belong to THIS hospital
          prevQueue.forEach((p) => {
            if (activeHospitalId && p.hospital_id && p.hospital_id !== activeHospitalId) return;
            const pid = p.id || p.patientId || p.patient_id;
            if (pid) queueMap.set(pid, p);
          });

          // Merge backend admissions
          admittedList.forEach((adm) => {
            if (adm.admission_status === 'REMOVED_FROM_QUEUE') {
              const pid = adm.patient_id || adm.id;
              if (pid) queueMap.delete(pid);
              return;
            }
            if (activeHospitalId && adm.hospital_id && adm.hospital_id !== activeHospitalId) {
              return; // Exclude other hospital patients
            }
            const pid = adm.patient_id || adm.id;
            const existing = queueMap.get(pid);

            const isDone = adm.admission_status === 'COMPLETED' || adm.admission_status === 'DIAGNOSED_RELEASED';
            const isAdmittedWaiting = adm.admission_status === 'ADMITTED' || adm.admission_status === 'WAITING';
            const isCalled = adm.admission_status === 'CALLED';
            const isInConsult = adm.admission_status === 'IN_CONSULTATION' || adm.admission_status === 'IN_DIAGNOSIS';

            const admDateStr = getPatientDateString(adm);
            const parseUtc = (val) => {
              if (!val) return null;
              const s = String(val).trim();
              const norm = /\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}/.test(s) && !/(?:Z|[+-]\d{2}:?\d{2})$/i.test(s)
                ? `${s.replace(' ', 'T')}Z`
                : s.replace(' ', 'T');
              const d = new Date(norm);
              return isNaN(d.getTime()) ? null : d;
            };
            const admDate = parseUtc(adm.admitted_at) || parseUtc(adm.created_at) || new Date();
            const admTime = !isNaN(admDate.getTime()) ? admDate : new Date();
            const timeStr = existing?.time || `${String(admTime.getHours()).padStart(2, '0')}:${String(admTime.getMinutes()).padStart(2, '0')}`;
            const isStat = (adm.clinical_notes || '').toUpperCase().includes('STAT') || (adm.clinical_notes || '').toUpperCase().includes('PRIORITY');

            // If actively admitted or waiting today, resolve schedule date to today's admission date
            const resolvedScheduledDate = isAdmittedWaiting ? admDateStr : (existing?.scheduledDate || existing?.date || adm.scheduled_date || adm.scheduledDate || admDateStr);
            const resolvedStatus = isDone
              ? 'Completed'
              : (isCalled ? 'Called' : (isInConsult ? 'In Consultation' : (isAdmittedWaiting ? 'Waiting' : existing?.status || 'Waiting')));

            if (existing) {
              queueMap.set(pid, {
                ...existing,
                scheduledDate: resolvedScheduledDate,
                date: resolvedScheduledDate,
                admitted_at: adm.admitted_at || existing.admitted_at,
                hospital_id: adm.hospital_id || activeHospitalId,
                status: resolvedStatus,
                prescriptionReady: isDone,
                isReturning: Boolean(adm.is_repeating || existing.isReturning),
                doctorName: adm.doctor?.full_name || existing.doctorName,
                doctorId: adm.doctor_id || existing.doctorId,
                clinical_notes: adm.clinical_notes ?? existing.clinical_notes,
                reason: adm.clinical_notes || existing.reason,
                scans: adm.scans || existing.scans || [],
                total_scans: adm.total_scans ?? existing.total_scans,
                preview_url: adm.preview_url || existing.preview_url || (adm.scans?.[0]?.preview_url),
                imageSrc: adm.imageSrc || existing.imageSrc || (adm.scans?.[0]?.preview_url) || (adm.scans?.[0]?.imageSrc),
              });
            } else {
              const assignedDoc = adm.doctor || (adm.doctor_id ? doctors.find((d) => d.id === adm.doctor_id) : null) || currentDoctor;
              queueMap.set(pid, {
                id: pid,
                patientId: pid,
                scheduledDate: resolvedScheduledDate,
                date: resolvedScheduledDate,
                admitted_at: adm.admitted_at,
                created_at: adm.created_at,
                hospital_id: adm.hospital_id || activeHospitalId,
                time: timeStr,
                patientName: adm.full_name,
                age: adm.age ?? null,
                gender: adm.gender || '',
                department: assignedDoc?.department || 'radiology',
                modality: adm.modality || (adm.scans?.[0]?.modality) || 'X-Ray',
                status: resolvedStatus,
                prescriptionReady: isDone,
                prescription: null,
                medications: [],
                reason: adm.clinical_notes || 'Admission consult',
                clinical_notes: adm.clinical_notes || '',
                findings: [isDone ? 'Diagnosis completed' : 'Admitted by reception', 'Queue active'],
                isUrgent: isStat,
                priorityLabel: isStat ? 'urgent' : 'routine',
                doctorName: assignedDoc?.full_name || 'Attending Physician',
                doctorId: adm.doctor_id || assignedDoc?.id,
                isReturning: Boolean(adm.is_repeating),
                scans: adm.scans || [],
                total_scans: adm.total_scans || 0,
                preview_url: adm.preview_url || (adm.scans?.[0]?.preview_url) || null,
                imageSrc: adm.imageSrc || (adm.scans?.[0]?.preview_url) || (adm.scans?.[0]?.imageSrc) || null,
              });
            }
          });

          const merged = Array.from(queueMap.values()).filter((p) => {
            if (isMockPatient(p)) return false;
            if (currentDoctor?.role === 'superadmin') return true;
            if (activeHospitalId && p.hospital_id && p.hospital_id !== activeHospitalId) return false;
            return true;
          }).sort((a, b) => parseTimeToMinutes(a.time) - parseTimeToMinutes(b.time));
          try {
            localStorage.setItem(queueStorageKey, JSON.stringify(merged));
          } catch (_) {}
          return merged;
        });
      } catch (err) {
        console.warn('Backend admissions sync offline fallback:', err);
      }
    };

    reloadQueue();
    syncBackendQueue();
    window.addEventListener('medai_prescription_updated', reloadQueue);
    window.addEventListener('medai_prescription_printed', reloadQueue);
    window.addEventListener('medai_queue_updated', reloadQueue);
    window.addEventListener('medai_queue_updated', syncBackendQueue);
    window.addEventListener('medai_patient_registered', reloadQueue);
    window.addEventListener('medai_patient_registered', syncBackendQueue);
    window.addEventListener('storage', reloadQueue);
    window.addEventListener('focus', reloadQueue);
    return () => {
      window.removeEventListener('medai_prescription_updated', reloadQueue);
      window.removeEventListener('medai_prescription_printed', reloadQueue);
      window.removeEventListener('medai_queue_updated', reloadQueue);
      window.removeEventListener('medai_queue_updated', syncBackendQueue);
      window.removeEventListener('medai_patient_registered', reloadQueue);
      window.removeEventListener('medai_patient_registered', syncBackendQueue);
      window.removeEventListener('storage', reloadQueue);
      window.removeEventListener('focus', reloadQueue);
    };
  }, [token, doctors, currentDoctor]);

  const handleOpenPrintSlip = (patient) => {
    let rx = patient.prescription;
    if (!rx) {
      const stored = getPatientPrescriptions(patient.id);
      if (stored && stored.length > 0) {
        rx = stored[0];
      }
    }

    if (!rx) {
      // Fallback prescription draft for patient
      rx = {
        id: `RX-${Date.now().toString().slice(-6)}`,
        patientId: patient.id,
        patientName: patient.patientName,
        age: patient.age ?? null,
        gender: patient.gender || '',
        clinicalIndication: patient.reason || 'Diagnostic clinical evaluation',
        department: patient.department || 'radiology',
        doctorName: patient.doctorName || currentDoctor?.full_name || 'Attending Physician',
        doctorSpecialty: currentDoctor?.specialty || 'Diagnostic Medicine',
        licenseNumber: currentDoctor?.license_number || 'MD-REG-01',
        date: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
        aiImpression: 'Diagnostic assessment completed. Attending physician recommends clinical rest and review.',
        doctorNotes: 'Follow up with physician if symptoms persist.',
        medications: [],
      };
    }

    setSelectedPrescriptionForPrint(rx);
    setIsPrintModalOpen(true);
  };

  // Register Modal State
  const [isRegisterModalOpen, setIsRegisterModalOpen] = useState(false);
  const [isRegistering, setIsRegistering] = useState(false);
  const [registerError, setRegisterError] = useState(null);

  // Returning Patient Detection State
  const [returningMatches, setReturningMatches] = useState([]);
  const [selectedReturningPatient, setSelectedReturningPatient] = useState(null);
  const [isSearchingReturning, setIsSearchingReturning] = useState(false);
  const patientSearchContainerRef = useRef(null);

  // Close returning patient suggestion box on Escape or click outside
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' || e.key === 'Esc') {
        setReturningMatches([]);
      }
    };
    const handleClickOutside = (e) => {
      if (
        patientSearchContainerRef.current &&
        !patientSearchContainerRef.current.contains(e.target)
      ) {
        setReturningMatches([]);
      }
    };

    if (returningMatches.length > 0) {
      document.addEventListener('keydown', handleKeyDown);
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [returningMatches.length]);

  const [registerForm, setRegisterForm] = useState({
    fullName: '',
    age: '',
    gender: '',
    doctorId: currentDoctor?.id || '',
    department: 'radiology',
    modality: 'X-Ray',
    timeSlot: '',
    reason: '',
    priority: 'routine',
  });

  // Search existing patients from database/registry when typing name
  useEffect(() => {
    const query = (registerForm.fullName || '').trim();
    if (query.length < 2 || selectedReturningPatient) {
      setReturningMatches([]);
      return;
    }

    const timer = setTimeout(async () => {
      setIsSearchingReturning(true);
      try {
        const res = await fetch(`http://127.0.0.1:8001/api/v1/patients?search=${encodeURIComponent(query)}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data)) {
            const filtered = data.filter((p) =>
              (p.full_name || p.patientName || '').toLowerCase().includes(query.toLowerCase())
            );
            setReturningMatches(filtered.slice(0, 4));
          }
        }
      } catch (err) {
        console.warn('Returning patient lookup offline fallback:', err);
      } finally {
        setIsSearchingReturning(false);
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [registerForm.fullName, selectedReturningPatient, token]);

  const handleSelectReturningPatient = (pat) => {
    setSelectedReturningPatient(pat);
    setReturningMatches([]);
    const patDept = pat.department;
    const isDoctorDept =
      patDept && doctorDepartments.some((d) => d.name?.toLowerCase() === patDept.toLowerCase());
    setRegisterForm((prev) => ({
      ...prev,
      fullName: pat.full_name || pat.patientName || '',
      age: pat.age ? String(pat.age) : '',
      gender: pat.gender || 'Male',
      department: isDoctorDept
        ? (doctorDepartments.find((d) => d.name?.toLowerCase() === patDept.toLowerCase())?.name || patDept)
        : prev.department,
      reason: pat.clinical_notes ? `Follow-up: ${pat.clinical_notes}` : 'Follow-up clinical assessment',
    }));
  };

  const handleClearReturningPatient = () => {
    setSelectedReturningPatient(null);
    setReturningMatches([]);
  };

  const handleOpenRegisterModal = () => {
    const nextSlot = computeNext15MinSlot(dateFilteredPatients);
    // Autofill attending doctor with logged-in doctor if isDoctor
    const initialDocId =
      (isDoctor && currentDoctor?.id)
        ? currentDoctor.id
        : (availableClinicalDoctors[0]?.id || currentDoctor?.id || '');

    const selectedDoc = availableClinicalDoctors.find((d) => String(d.id) === String(initialDocId));
    const targetDept = selectedDoc?.department || currentDoctor?.department;

    // Default to doctor's configured department if in doctor departments, or first doctor department
    const initialDept =
      (targetDept && doctorDepartments.some((d) => d.name?.toLowerCase() === targetDept.toLowerCase()))
        ? (doctorDepartments.find((d) => d.name?.toLowerCase() === targetDept.toLowerCase())?.name || targetDept)
        : (doctorDepartments[0]?.name || 'Radiology');

    let defaultMod = 'X-Ray';
    const lowerDept = (initialDept || '').toLowerCase();
    if (lowerDept.includes('derm')) defaultMod = 'Dermoscopy';
    else if (lowerDept.includes('ophth') || lowerDept.includes('eye')) defaultMod = 'Fundus Photography';
    else if (lowerDept.includes('histo') || lowerDept.includes('path')) defaultMod = 'H&E Biopsy';
    else if (lowerDept.includes('cardio') || lowerDept.includes('heart')) defaultMod = 'ECG / Echo';

    setSelectedReturningPatient(null);
    setReturningMatches([]);
    setRegisterForm({
      fullName: '',
      age: '',
      gender: 'Male',
      doctorId: initialDocId,
      department: initialDept,
      modality: defaultMod,
      date: selectedDate || getTodayDateString(),
      timeSlot: nextSlot,
      reason: '',
      priority: 'routine',
    });
    setRegisterError(null);
    setIsRegisterModalOpen(true);
  };

  const handleAdjustSlotTime = (deltaMinutes) => {
    const parts = (registerForm.timeSlot || '12:30').split(':');
    const h = parseInt(parts[0], 10) || 0;
    const m = parseInt(parts[1], 10) || 0;
    const updatedMins = Math.max(0, Math.min(23 * 60 + 45, h * 60 + m + deltaMinutes));
    const newH = Math.floor(updatedMins / 60) % 24;
    const newM = updatedMins % 60;
    setRegisterForm((prev) => ({
      ...prev,
      timeSlot: `${String(newH).padStart(2, '0')}:${String(newM).padStart(2, '0')}`,
    }));
  };

  const handleRegisterAndQueuePatient = async (e) => {
    e.preventDefault();
    if (!registerForm.fullName.trim()) {
      setRegisterError('Patient full name is required.');
      return;
    }

    const todayStr = getTodayDateString();
    const targetDate = registerForm.date || selectedDate || todayStr;
    if (targetDate < todayStr) {
      setRegisterError('Patients cannot be scheduled for past dates. Please select today or a future date.');
      return;
    }

    // Auto-advance slot if active waiting patient already occupies this slot in the same department
    let chosenTimeSlot = (registerForm.timeSlot || '').trim();
    const activeOccupant = scheduledPatients.find(
      (p) =>
        p.status !== 'Completed' &&
        (p?.time || '').trim() === chosenTimeSlot &&
        p.department === registerForm.department
    );
    if (activeOccupant) {
      chosenTimeSlot = computeNext15MinSlot(scheduledPatients);
    }

    setIsRegistering(true);
    setRegisterError(null);

    let createdPatientId = selectedReturningPatient
      ? (selectedReturningPatient.patient_id || selectedReturningPatient.id)
      : `PT-${Math.floor(1000 + Math.random() * 9000)}`;

    if (selectedReturningPatient) {
      try {
        const formData = new FormData();
        formData.append('full_name', registerForm.fullName.trim() || selectedReturningPatient.full_name || 'Patient');
        formData.append('patient_id', createdPatientId);
        formData.append('is_repeating', 'true');
        if (registerForm.age) formData.append('age', String(registerForm.age));
        if (registerForm.gender) formData.append('gender', registerForm.gender);
        formData.append('clinical_notes', registerForm.reason || 'Follow-up clinical assessment');
        const assignedDocId = registerForm.doctorId || (currentDoctor?.role === 'doctor' ? currentDoctor?.id : null);
        if (assignedDocId) formData.append('doctor_id', assignedDocId);

        await fetch('http://127.0.0.1:8001/api/v1/reception/admit', {
          method: 'POST',
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          body: formData,
        });
      } catch (err) {
        console.warn('Backend returning patient admission sync notice:', err);
      }
    } else {
      try {
        const res = await fetch('http://127.0.0.1:8001/api/v1/patients', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            full_name: registerForm.fullName.trim(),
            age: registerForm.age ? parseInt(registerForm.age, 10) : null,
            gender: registerForm.gender,
            doctor_id: registerForm.doctorId || (currentDoctor?.role === 'doctor' ? currentDoctor?.id : null),
            hospital_id: activeHospitalId || currentDoctor?.hospital_id || null,
            clinical_notes: registerForm.reason || null,
          }),
        });

        if (res.ok) {
          const data = await res.json();
          if (data?.patient_id) {
            createdPatientId = data.patient_id;
          }
        } else {
          const errData = await res.json().catch(() => ({}));
          console.warn('Backend patient registration returned non-OK:', res.status, errData);
        }
      } catch (err) {
        console.warn('Backend patient registration offline fallback:', err);
      }

      // Explicitly purge any stale local cache for this new patient ID so prescriptions start completely empty
      clearPatientPrescriptions(createdPatientId);
    }

    const assignedDoc =
      doctors.find((d) => d.id === registerForm.doctorId) ||
      currentDoctor || {
        full_name: 'Attending Physician',
        specialty: 'Diagnostic Medicine',
      };

    const toneMap = {
      radiology: 'bg-sky-100 text-sky-800 border-sky-200',
      dermatology: 'bg-amber-100 text-amber-800 border-amber-200',
      ophthalmology: 'bg-purple-100 text-purple-800 border-purple-200',
      histopathology: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    };

    const newQueuedPatient = {
      id: createdPatientId,
      patientId: createdPatientId,
      patient_id: createdPatientId,
      hospital_id: activeHospitalId || currentDoctor?.hospital_id || null,
      scheduledDate: targetDate,
      date: targetDate,
      admitted_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
      time: chosenTimeSlot,
      patientName: registerForm.fullName.trim(),
      full_name: registerForm.fullName.trim(),
      age: registerForm.age ? parseInt(registerForm.age, 10) : (selectedReturningPatient?.age ?? null),
      gender: registerForm.gender || selectedReturningPatient?.gender || '',
      department: registerForm.department,
      modality: registerForm.modality,
      status: 'Waiting',
      admission_status: 'ADMITTED',
      prescriptionReady: false,
      prescription: null,
      medications: [],
      reason: registerForm.reason || (selectedReturningPatient ? 'Follow-up clinical assessment' : ''),
      findings: [selectedReturningPatient ? 'Follow-up consult scheduled' : '15-min queue scheduled', 'Awaiting doctor diagnosis'],
      isUrgent: registerForm.priority === 'urgent',
      avatarTone: toneMap[registerForm.department] || 'bg-sky-100 text-sky-800 border-sky-200',
      priorityLabel: registerForm.priority,
      doctorName: assignedDoc.full_name,
      doctorId: assignedDoc.id,
      doctor_id: assignedDoc.id,
      isReturning: !!selectedReturningPatient,
      is_repeating: !!selectedReturningPatient,
      scans: selectedReturningPatient?.scans || [],
      total_scans: selectedReturningPatient?.total_scans || (selectedReturningPatient?.scans ? selectedReturningPatient.scans.length : 0),
    };

    const updatedQueue = [...scheduledPatients, newQueuedPatient].sort((a, b) =>
      parseTimeToMinutes(a.time) - parseTimeToMinutes(b.time)
    );

    // Save directly to localStorage immediately under both hospital-scoped and global key
    try {
      localStorage.setItem(queueStorageKey, JSON.stringify(updatedQueue));
      localStorage.setItem('medai_today_scheduled_queue', JSON.stringify(updatedQueue));
    } catch (_) { }

    // Update state
    setScheduledPatients(updatedQueue);
    if (targetDate !== selectedDate) {
      setSelectedDate(targetDate);
    }

    // Notify other components (PatientManager, etc.)
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('medai_patient_registered', { detail: newQueuedPatient })
      );
    }

    setSelectedReturningPatient(null);
    setReturningMatches([]);
    setIsRegistering(false);
    setIsRegisterModalOpen(false);
  };

  const isAssignedToCurrentDoctor = (patient) => {
    if (!currentDoctor) return true;
    const docId = patient.doctorId || patient.doctor_id;
    if (docId && currentDoctor.id && docId === currentDoctor.id) return true;
    const docName = (patient.doctorName || patient.doctor?.full_name || '').toLowerCase();
    const curName = (currentDoctor.full_name || '').toLowerCase();
    if (docName && curName && (docName.includes(curName) || curName.includes(docName))) return true;
    if (!docId && !docName) return true; // Unassigned is available to current doctor
    return false;
  };

  const scopedScheduledPatients = useMemo(() => {
    return dateFilteredPatients.filter((p) => {
      if (!isDoctor) return true;
      return isAssignedToCurrentDoctor(p);
    });
  }, [dateFilteredPatients, isDoctor, currentDoctor]);

  const waitingPatients = useMemo(() => {
    return scopedScheduledPatients.filter((p) => p.status !== 'Completed');
  }, [scopedScheduledPatients]);

  const completedPatients = useMemo(() => {
    return scopedScheduledPatients.filter(
      (p) => p.status === 'Completed' || p.prescriptionReady
    );
  }, [scopedScheduledPatients]);

  const displayedQueuePatients = useMemo(() => {
    let list = scopedScheduledPatients.filter((p) => {
      if (filterStatus === 'ALL') return true;
      if (filterStatus === 'WAITING') return p.status !== 'Completed' && p.status !== 'In Consultation';
      if (filterStatus === 'IN_CONSULTATION') return p.status === 'In Consultation' || p.status === 'in_consultation';
      if (filterStatus === 'URGENT') return p.isUrgent && p.status !== 'Completed';
      if (filterStatus === 'ROUTINE') return !p.isUrgent && p.status !== 'Completed';
      if (filterStatus === 'COMPLETED') return p.status === 'Completed' || p.prescriptionReady;
      return true;
    });

    if (selectedDepartment && selectedDepartment !== 'ALL') {
      list = list.filter((p) => (p.department || '').toLowerCase() === selectedDepartment.toLowerCase());
    }

    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      list = list.filter((p) => {
        const name = (p.patientName || p.full_name || '').toLowerCase();
        const id = (p.id || p.patientId || p.patient_id || '').toLowerCase();
        const dept = (p.department || '').toLowerCase();
        const mod = (p.modality || '').toLowerCase();
        const reason = (p.reason || p.clinical_notes || '').toLowerCase();
        const doc = (p.doctorName || '').toLowerCase();
        return (
          name.includes(q) ||
          id.includes(q) ||
          dept.includes(q) ||
          mod.includes(q) ||
          reason.includes(q) ||
          doc.includes(q)
        );
      });
    }

    return list.sort((a, b) => {
      // Primary sort: strictly by scheduled appointment time in chronological order
      const timeDiff = parseTimeToMinutes(a.time) - parseTimeToMinutes(b.time);
      if (timeDiff !== 0) return timeDiff;

      // Secondary tie-breaker: urgent active patients first within the same slot
      const aUrgent = a.isUrgent && a.status !== 'Completed';
      const bUrgent = b.isUrgent && b.status !== 'Completed';
      if (aUrgent && !bUrgent) return -1;
      if (!aUrgent && bUrgent) return 1;

      return (a.patientName || '').localeCompare(b.patientName || '');
    });
  }, [scopedScheduledPatients, filterStatus, searchQuery, selectedDepartment]);

  const handleUpdatePatientStatus = (patient, newStatus) => {
    setScheduledPatients((prev) =>
      prev.map((p) => {
        const idMatches = p.id === patient.id || (p.patientId && p.patientId === patient.patientId);
        if (idMatches) {
          return { ...p, status: newStatus };
        }
        return p;
      })
    );
  };

  const handleCallNextPatient = () => {
    const nextPatient =
      displayedQueuePatients.find((p) => p.status !== 'Completed') ||
      scopedScheduledPatients.find((p) => p.status !== 'Completed') ||
      scopedScheduledPatients[0];

    const pName = nextPatient ? (nextPatient.patientName || nextPatient.full_name || nextPatient.name || 'Patient') : 'Next Waiting Patient';
    const pId = nextPatient ? (nextPatient.id || nextPatient.patientId || '') : '';
    setCallAnnouncement(`Calling Next Patient: ${pName} ${pId ? `(${pId})` : ''} to Examination Room 102`);
    if (nextPatient) {
      handlePatientClick(nextPatient);
    }
    setTimeout(() => {
      setCallAnnouncement(null);
    }, 6000);
  };

  const queuePatients = displayedQueuePatients;

  const unprintedCompletedCount = completedPatients.filter(
    (p) => !p.prescription?.isPrinted
  ).length;

  const waitingCount = waitingPatients.length;
  const urgentCount = scopedScheduledPatients.filter((p) => p.isUrgent && p.status !== 'Completed').length;
  const completedCount = completedPatients.length;
  const totalScheduledCount = scopedScheduledPatients.length;
  const routineCount = Math.max(0, waitingCount - urgentCount);

  const myWaitingCount = dateFilteredPatients.filter(
    (p) => p.status !== 'Completed' && isAssignedToCurrentDoctor(p)
  ).length;
  const allWaitingCount = dateFilteredPatients.filter((p) => p.status !== 'Completed').length;
  const myTotalCount = dateFilteredPatients.filter((p) => isAssignedToCurrentDoctor(p)).length;
  const allTotalCount = dateFilteredPatients.length;
  const doctorDisplayName = currentDoctor?.full_name || 'Attending Physician';

  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return 'good morning';
    if (hour < 17) return 'good afternoon';
    return 'good evening';
  };

  // 24-hour clinical schedule timeline (00:00 to 23:45 in 15-minute intervals = 96 slots)
  const SCHEDULE_SLOTS = useMemo(() => {
    const slots = [];
    for (let h = 0; h < 24; h++) {
      for (let m = 0; m < 60; m += 15) {
        slots.push(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
      }
    }
    return slots;
  }, []);

  const scheduleContainerRef = useRef(null);

  // Auto-scroll timeline to 10:00 AM on initial load / date change
  useEffect(() => {
    if (scheduleContainerRef.current) {
      const el = scheduleContainerRef.current.querySelector('[data-slot="10:00"]');
      if (el) {
        el.scrollIntoView({ block: 'start', behavior: 'smooth' });
      }
    }
  }, [selectedDate]);

  const getSlotPatient = (slotStr) => {
    const [sh, sm] = String(slotStr).split(':').map((n) => parseInt(n, 10) || 0);
    const slotMins = sh * 60 + sm;
    return scopedScheduledPatients.find((p) => {
      const pMins = parseTimeToMinutes(p.time);
      return pMins < 9999 && Math.abs(pMins - slotMins) < 8;
    });
  };

  const doctorNameClean = doctorDisplayName.replace(/^Dr\.?\s*/i, '');
  const doctorWorkstationTitle = `Dr. ${doctorNameClean || 'Michale'}’s Workstation • ${currentDoctor?.specialty || 'Diagnostic Radiology'}`;

  return (
    <div className={`w-full h-full flex-1 min-h-0 flex flex-col overflow-hidden transition-colors ${
      isDarkMode ? 'bg-[#111827] text-white' : 'bg-white text-[#16233B]'
    }`}>
      {/* ── Top Header Bar (Unboxed & Integrated) ── */}
      <header className={`shrink-0 px-6 py-3.5 border-b flex flex-wrap items-center justify-between gap-3 select-none transition-colors ${
        isDarkMode ? 'border-[#1F2937] bg-[#111827]' : 'border-[#E2E8F0] bg-white'
      }`}>
        {/* Title & Practitioner Info */}
        <div>
          <h1 className={`text-xl sm:text-2xl font-bold tracking-tight ${isDarkMode ? 'text-white' : 'text-[#16233B]'}`}>
            Clinical Dashboard
          </h1>
          <p className="text-xs text-[#64748B] dark:text-[#94A3B8] font-medium mt-0.5">
            {doctorWorkstationTitle}
          </p>
        </div>

        {/* Top Right Controls: Date Pill, Duty Status, Bell, + Schedule Patient */}
        <div className="flex items-center gap-2.5 flex-wrap">
          {/* Date Badge / Direct Calendar Trigger */}
          <CustomCalendar
            selectedDate={selectedDate}
            onChange={(newD) => setSelectedDate(newD)}
            dateCounts={patientDateCounts}
            allowAllDates={true}
            renderTrigger={({ onClick }) => (
              <button
                type="button"
                onClick={onClick}
                className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-medium border shadow-2xs transition-colors cursor-pointer ${
                  isDarkMode
                    ? 'bg-[#181F2E] border-[#2E3B52] text-[#E2E8F0] hover:bg-[#20293D]'
                    : 'bg-white border-[#E2E8F0] text-[#16233B] hover:bg-[#F8FAFC]'
                }`}
              >
                <Calendar className="w-3.5 h-3.5" style={{ color: themeBrand }} />
                <span>{formatDashboardDate(selectedDate)}</span>
              </button>
            )}
          />

          {/* Availability Status Badge & Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setIsAvailabilityMenuOpen(!isAvailabilityMenuOpen)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-[#E6F4EA] text-[#137333] border border-[#CEEAD6] transition-all cursor-pointer shadow-2xs hover:brightness-95"
            >
              <span className="w-2 h-2 rounded-full bg-[#137333] animate-pulse" />
              <span>{currentAvailabilityCfg.badgeLabel || 'On Duty - Available'}</span>
              <ChevronDown className="w-3.5 h-3.5 text-[#137333] opacity-75" />
            </button>

            <AnimatePresence>
              {isAvailabilityMenuOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setIsAvailabilityMenuOpen(false)} />
                  <motion.div
                    initial={{ opacity: 0, scale: 0.95, y: -4 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.95, y: -4 }}
                    transition={{ duration: 0.12 }}
                    className="absolute right-0 mt-2 w-64 bg-white dark:bg-[#181F2E] border border-[#E2E8F0] dark:border-[#2E3B52] rounded-xl shadow-lg p-1.5 z-50 flex flex-col gap-1"
                  >
                    <div className="px-2.5 py-1.5 border-b border-[#F1F5F9] dark:border-[#2E3B52]">
                      <span className="text-xs font-semibold text-[#64748B] block">
                        Set clinical duty status
                      </span>
                    </div>
                    {AVAILABILITY_LIST.map((opt) => {
                      const isSelected = currentAvailabilityKey === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={async () => {
                            if (updateAvailabilityStatus) {
                              await updateAvailabilityStatus(opt.id);
                            }
                            setIsAvailabilityMenuOpen(false);
                          }}
                          className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-left text-xs transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-[#F1F5F9] dark:bg-[#20293D] font-semibold text-[#16233B] dark:text-white'
                              : 'hover:bg-[#F8FAFC] dark:hover:bg-[#20293D]/50 text-[#475569] dark:text-[#CBD5E1]'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <span className={`w-2 h-2 rounded-full ${opt.dot} shrink-0`} />
                            <div>
                              <span className="text-xs font-medium block">{opt.label}</span>
                              <span className="text-[9.5px] text-[#64748B] block">{opt.subtitle}</span>
                            </div>
                          </div>
                          {isSelected && <Check className="w-3.5 h-3.5 shrink-0" style={{ color: themeBrand }} />}
                        </button>
                      );
                    })}
                  </motion.div>
                </>
              )}
            </AnimatePresence>
          </div>
          
          {/* Schedule Patient Primary Action CTA */}
          <button
            type="button"
            onClick={handleOpenRegisterModal}
            style={{ backgroundColor: themeBrand }}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white rounded-lg hover:brightness-90 transition-all shadow-xs cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Schedule Patient</span>
          </button>
        </div>
      </header>

      {/* ── Offline Network Status Alert Banner (DOC-022) ── */}
      {isOffline && (
        <div id="offline-network-banner" className="shrink-0 px-6 py-2 bg-amber-500 text-slate-950 font-bold text-xs flex items-center justify-center gap-2 shadow-inner">
          <WifiOff className="w-4 h-4 text-slate-950" />
          <span>Offline Mode Active: Local changes cached. Connection will synchronize once re-established.</span>
        </div>
      )}

      {/* ── Audio/Visual Call Next Patient Announcement (DOC-006) ── */}
      {callAnnouncement && (
        <div id="call-patient-announcement" className="shrink-0 px-6 py-2.5 bg-blue-600 text-white font-semibold text-xs flex items-center justify-between shadow-md animate-fadeIn">
          <div className="flex items-center gap-2">
            <Megaphone className="w-4 h-4 animate-bounce" />
            <span>{callAnnouncement}</span>
          </div>
          <button type="button" onClick={() => setCallAnnouncement(null)} className="text-white/80 hover:text-white">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ── Critical Diagnostic Alerts Banner (DOC-015) ── */}
      {urgentCount > 0 && (
        <div id="critical-diagnostic-alert-banner" className="shrink-0 px-6 py-2.5 bg-rose-500/15 dark:bg-rose-950/40 border-b border-rose-500/30 flex items-center justify-between text-xs text-rose-800 dark:text-rose-300 font-medium">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 animate-pulse shrink-0" />
            <span>
              <strong>CRITICAL DIAGNOSTIC ALERT:</strong> {urgentCount} STAT priority patient(s) requiring immediate attending physician review.
            </span>
          </div>
          <button
            type="button"
            id="view-urgent-queue-btn"
            onClick={() => setFilterStatus('URGENT')}
            className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white font-semibold rounded-md transition-colors text-[11px] cursor-pointer shadow-xs"
          >
            Filter Critical Queue
          </button>
        </div>
      )}

      {/* ── Stats Overview Row: Unboxed Metrics Strip on Plain Background ── */}
      <div className={`shrink-0 px-6 py-3 border-b grid grid-cols-2 sm:grid-cols-4 gap-4 divide-y sm:divide-y-0 sm:divide-x transition-colors ${
        isDarkMode ? 'border-[#1F2937] divide-[#1F2937]' : 'border-[#E2E8F0] divide-[#F1F5F9]'
      }`}>
        {/* Stat 1: Total Appointments */}
        <div className="flex items-center gap-3 sm:px-3 first:pl-0 pt-2 sm:pt-0">
          <div
            className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
            style={{
              backgroundColor: themeSoftBg,
              color: themeBrand,
            }}
          >
            <Calendar className="w-4.5 h-4.5" />
          </div>
          <div className="min-w-0">
            <span className={`text-xl font-bold block leading-tight tabular-nums ${isDarkMode ? 'text-white' : 'text-[#16233B]'}`}>
              {Math.max(14, totalScheduledCount)}
            </span>
            <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8] font-medium block truncate">Total Appointments</span>
          </div>
        </div>

        {/* Stat 2: Waiting */}
        <div className="flex items-center gap-3 sm:px-4 pt-2 sm:pt-0">
          <div
            className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
            style={{
              backgroundColor: themeSoftBg,
              color: themeBrand,
            }}
          >
            <Users className="w-4.5 h-4.5" />
          </div>
          <div className="min-w-0">
            <span className={`text-xl font-bold block leading-tight tabular-nums ${isDarkMode ? 'text-white' : 'text-[#16233B]'}`}>
              {waitingCount}
            </span>
            <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8] font-medium block truncate">Waiting</span>
          </div>
        </div>

        {/* Stat 3: Urgent */}
        <div className="flex items-center gap-3 sm:px-4 pt-2 sm:pt-0">
          <div className="w-9 h-9 rounded-xl bg-[#FEF3E6] dark:bg-[#EA8600]/20 text-[#E37400] dark:text-[#EA8600] flex items-center justify-center shrink-0">
            <AlertTriangle className="w-4.5 h-4.5" />
          </div>
          <div className="min-w-0">
            <span className={`text-xl font-bold block leading-tight tabular-nums ${isDarkMode ? 'text-white' : 'text-[#16233B]'}`}>
              {urgentCount}
            </span>
            <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8] font-medium block truncate">Urgent</span>
          </div>
        </div>

        {/* Stat 4: Completed */}
        <div className="flex items-center gap-3 sm:px-4 pt-2 sm:pt-0">
          <div className="w-9 h-9 rounded-xl bg-[#E6F4EA] dark:bg-[#137333]/20 text-[#137333] flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-4.5 h-4.5" />
          </div>
          <div className="min-w-0">
            <span className={`text-xl font-bold block leading-tight tabular-nums ${isDarkMode ? 'text-white' : 'text-[#16233B]'}`}>
              {completedCount}
            </span>
            <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8] font-medium block truncate">Completed</span>
          </div>
        </div>
      </div>

      {/* ── Main Two-Column Viewport: Today's Schedule + Patients Awaiting Diagnosis ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 flex-1 min-h-0 overflow-hidden">
        {/* ── LEFT COLUMN: Today's Schedule (5 cols) ── */}
        <div className={`lg:col-span-5 border-r flex flex-col h-full min-h-0 transition-colors ${
          isDarkMode ? 'bg-[#111827] border-[#1F2937]' : 'bg-white border-[#E2E8F0]'
        }`}>
          {/* Header: Today's Schedule with Date Nav chevrons & 24h Indicator */}
          <div className="flex items-center justify-between px-6 py-3 border-b border-[#F1F5F9] dark:border-[#1F2937] shrink-0">
            <div className="flex items-center gap-2">
              <h2 className={`font-semibold text-xs ${isDarkMode ? 'text-white' : 'text-[#16233B]'}`}>
                Today's schedule
              </h2>
              <span
                className="text-[10px] font-mono font-medium px-1.5 py-0.2 rounded border"
                style={{
                  backgroundColor: themeSoftBg,
                  color: themeBrand,
                  borderColor: isDarkMode ? 'transparent' : `${themeBrand}40`,
                }}
              >
                24h
              </span>
            </div>

            <div className="flex items-center gap-1.5 text-xs text-[#64748B] font-medium">
              <button
                type="button"
                onClick={() => handleStepDate(-1)}
                className="p-1 hover:bg-[#F1F5F9] dark:hover:bg-white/10 rounded-md transition-colors cursor-pointer text-[#64748B]"
                title="Previous day"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="font-semibold text-[11px] sm:text-xs">
                {formatDashboardDate(selectedDate)}
              </span>
              <button
                type="button"
                onClick={() => handleStepDate(1)}
                className="p-1 hover:bg-[#F1F5F9] dark:hover:bg-white/10 rounded-md transition-colors cursor-pointer text-[#64748B]"
                title="Next day"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Scrollable Timeline (24 Hours / 96 intervals) */}
          <div ref={scheduleContainerRef} className="flex-1 min-h-0 overflow-y-auto px-6 py-3 space-y-0.5 scroll-smooth [scrollbar-width:thin] [scrollbar-color:#CBD5E1_transparent] [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:bg-slate-300 dark:[&::-webkit-scrollbar-thumb]:bg-slate-700 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-track]:bg-transparent">
            {SCHEDULE_SLOTS.map((slotStr) => {
              const patient = getSlotPatient(slotStr);
              return (
                <div key={slotStr} data-slot={slotStr} className="flex items-center gap-3 min-h-[28px] group">
                  {/* Slot Time Label */}
                  <span className="w-11 text-[11px] text-[#64748B] font-mono shrink-0 select-none tabular-nums">
                    {slotStr}
                  </span>

                  {/* Slot Content */}
                  <div className="flex-1 min-w-0">
                    {patient ? (
                      (() => {
                        const pName = patient.patientName || patient.full_name || patient.name || 'Patient';
                        const pId = patient.id || patient.patientId || patient.patient_id || '';
                        return (
                          <div
                            onClick={() => handlePatientClick(patient)}
                            style={{
                              backgroundColor: isDarkMode ? (activeTheme?.tertiaryBg || '#182338') : themeSoftBg,
                              borderLeftColor: themeBrand,
                            }}
                            className="w-full border-l-4 px-2.5 py-1 rounded-r-md text-xs flex items-center justify-between cursor-pointer hover:brightness-95 transition-colors shadow-2xs group/item"
                            title={`View details for ${pName}`}
                          >
                            <div className="flex items-center gap-1.5 min-w-0 truncate">
                              <span
                                className="font-mono font-bold shrink-0 tabular-nums"
                                style={{ color: themeBrand }}
                              >
                                {formatQueueTimeDisplay(patient.time)}
                              </span>
                              <span className="font-bold text-[#16233B] dark:text-white truncate">
                                {pName}
                              </span>
                              {pId && (
                                <span className="text-[10.5px] font-mono text-[#637188] dark:text-[#94A3B8] shrink-0 font-medium">
                                  ({pId})
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })()
                    ) : (
                      <div
                        onClick={() => {
                          const todayStr = selectedDate || getTodayDateString();
                          setRegisterForm((prev) => ({
                            ...prev,
                            date: todayStr,
                            timeSlot: slotStr,
                          }));
                          setIsRegisterModalOpen(true);
                        }}
                        className="w-full border-t border-[#F1F5F9] dark:border-[#1F2937] h-6 flex items-center hover:bg-[#F8FAFC] dark:hover:bg-white/5 transition-colors cursor-pointer rounded px-1"
                        title={`Schedule patient at ${slotStr}`}
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* ── RIGHT COLUMN: Patients Awaiting Diagnosis (7 cols) ── */}
        <div className={`lg:col-span-7 flex flex-col h-full min-h-0 transition-colors ${
          isDarkMode ? 'bg-[#111827]' : 'bg-white'
        }`}>
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-6 py-3 border-b border-[#F1F5F9] dark:border-[#1F2937] shrink-0">
            <div className="flex items-center gap-2">
              <h2 className={`font-semibold text-xs ${isDarkMode ? 'text-white' : 'text-[#16233B]'}`}>
                Patients awaiting diagnosis
              </h2>
              <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8] font-mono">
                {displayedQueuePatients.length} records
              </span>
            </div>
          </div>

          {/* Filter Bar with Status Tabs, Department Dropdown & Search (DOC-002, DOC-003, DOC-004) */}
          <div className={`flex flex-wrap items-center justify-between gap-2.5 px-6 py-2 border-b shrink-0 ${
            isDarkMode ? 'border-[#1F2937] bg-[#141B2B]' : 'border-[#F1F5F9] bg-[#F8FAFC]'
          }`}>
            {/* Filter Tabs */}
            <div className="flex items-center gap-1.5 overflow-x-auto">
              {[
                { id: 'WAITING', label: 'Waiting', count: waitingCount, dot: true },
                { id: 'URGENT', label: 'Urgent', count: urgentCount, dot: false },
                {
                  id: 'IN_CONSULTATION',
                  label: 'In Consultation',
                  count: scopedScheduledPatients.filter((p) => p.status === 'In Consultation' || p.status === 'in_consultation').length,
                  dot: false,
                },
                { id: 'COMPLETED', label: 'Completed', count: completedCount, dot: false },
                { id: 'ALL', label: 'All', count: totalScheduledCount, dot: false },
              ].map((tab) => {
                const isActive = filterStatus === tab.id;
                return (
                  <button
                    key={tab.id}
                    id={`queue-tab-${tab.id.toLowerCase()}`}
                    type="button"
                    onClick={() => setFilterStatus(tab.id)}
                    style={
                      isActive
                        ? {
                            backgroundColor: themeSoftBg,
                            color: themeBrand,
                            borderBottomColor: themeBrand,
                          }
                        : {}
                    }
                    className={`px-2.5 py-1 text-xs rounded-lg font-medium transition-all cursor-pointer flex items-center gap-1.5 shrink-0 ${
                      isActive
                        ? 'font-semibold shadow-2xs border-b-2'
                        : isDarkMode
                        ? 'bg-[#181F2E] text-[#94A3B8] hover:text-white'
                        : 'bg-white text-[#64748B] hover:text-[#16233B] border border-[#E2E8F0]'
                    }`}
                  >
                    {tab.dot && (
                      <span
                        className="w-2 h-2 rounded-full"
                        style={{ backgroundColor: themeBrand }}
                      />
                    )}
                    <span>{tab.label}</span>
                    <span className="font-mono text-[11px]">({tab.count})</span>
                  </button>
                );
              })}
            </div>

            {/* Department Dropdown (DOC-002) and Queue Search (DOC-004) */}
            <div className="flex items-center gap-2 flex-1 max-w-sm justify-end">
              <select
                id="doctor-dept-filter"
                aria-label="Filter by department"
                value={selectedDepartment}
                onChange={(e) => setSelectedDepartment(e.target.value)}
                className={`text-xs px-2.5 py-1 rounded-lg border font-semibold outline-none cursor-pointer transition-colors ${
                  isDarkMode
                    ? 'bg-[#181F2E] text-white border-[#2E3B52]'
                    : 'bg-white text-[#16233B] border-[#DCE2EA]'
                }`}
              >
                <option value="ALL">All Departments</option>
                <option value="radiology">Radiology</option>
                <option value="cardiology">Cardiology</option>
                <option value="neurology">Neurology</option>
                <option value="orthopedics">Orthopedics</option>
              </select>

              <div className="relative min-w-[150px] flex-1">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[#94A3B8]" />
                <input
                  id="doctor-queue-search"
                  type="text"
                  placeholder="Search patient, MRN..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className={`w-full pl-8 pr-7 py-1 text-xs rounded-lg border outline-none font-medium transition-colors ${
                    isDarkMode
                      ? 'bg-[#181F2E] text-white border-[#2E3B52] placeholder-[#64748B] focus:border-[#246BFD]'
                      : 'bg-white text-[#16233B] border-[#DCE2EA] placeholder-[#94A3B8] focus:border-[#246BFD]'
                  }`}
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[#94A3B8] hover:text-[#16233B] dark:hover:text-white"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Table Container with Horizontal Scroll Support */}
          <div className="overflow-x-auto min-w-0 flex-1 flex flex-col px-3">
            {/* Table Header */}
            <div className={`grid grid-cols-[72px_minmax(110px,1fr)_minmax(80px,0.8fr)_82px_auto] gap-1.5 text-xs font-semibold py-2 px-2.5 rounded-lg mt-2 shrink-0 min-w-[530px] ${
              isDarkMode
                ? 'bg-[#181F2E] text-[#94A3B8] border-b border-[#242A38]'
                : 'bg-[#F8FAFC] text-[#64748B] border border-[#E2E8F0]'
            }`}>
              <div>Time</div>
              <div>Patient / Details</div>
              <div>Request</div>
              <div>Status</div>
              <div className="text-right pr-1">Actions</div>
            </div>

            {/* Table Body */}
            <div className={`flex-1 min-h-0 overflow-y-auto divide-y min-w-[530px] ${
              isDarkMode ? 'divide-[#1F2937]' : 'divide-[#F1F5F9]'
            }`}>
              {displayedQueuePatients.length === 0 ? (
                <div className="flex flex-col items-center justify-center p-8 text-center text-xs text-[#64748B]">
                  <Clock className="w-8 h-8 text-[#CBD5E1] mb-2" />
                  <span className={`font-semibold text-sm ${isDarkMode ? 'text-white' : 'text-[#1E293B]'}`}>
                    No patients match this filter
                  </span>
                  <button
                    type="button"
                    onClick={handleOpenRegisterModal}
                    style={{ backgroundColor: themeBrand }}
                    className="mt-3 px-3.5 py-1.5 text-xs font-semibold text-white rounded-lg transition-colors cursor-pointer hover:brightness-90"
                  >
                    Schedule Patient
                  </button>
                </div>
              ) : (
                displayedQueuePatients.map((patient) => {
                  const isDone = patient.status === 'Completed' || patient.prescriptionReady;
                  const pName = patient.patientName || patient.full_name || patient.name || 'Patient';
                  const pId = patient.id || patient.patientId || patient.patient_id || '';
                  const initials = (pName || 'PT')
                    .split(' ')
                    .map((n) => n[0])
                    .slice(0, 2)
                    .join('')
                    .toUpperCase();
                  const allergyNames = parseAllergyList(patient);

                  return (
                    <div
                      key={patient.id}
                      onClick={() => handlePatientClick(patient)}
                      className={`grid grid-cols-[72px_minmax(110px,1fr)_minmax(80px,0.8fr)_82px_auto] gap-1.5 items-center py-2 px-2.5 transition-colors cursor-pointer group min-w-[530px] ${
                        isDarkMode
                          ? 'hover:bg-[#181F2E]/60 text-white'
                          : 'bg-white hover:bg-[#F8FAFC] text-[#16233B]'
                      }`}
                    >
                      {/* Time Column */}
                      <div className="min-w-0">
                        <span className={`text-[11.5px] font-bold block leading-tight tabular-nums ${
                          isDarkMode ? 'text-white' : 'text-[#1E293B]'
                        }`}>
                          {formatQueueTimeDisplay(patient.time)}
                        </span>
                        <span
                          className={`inline-block mt-0.5 px-1 py-0.5 text-[8.5px] font-semibold border rounded whitespace-nowrap ${
                            patient.isUrgent
                              ? 'bg-rose-50 text-rose-700 border-rose-300 dark:bg-rose-950/40 dark:text-rose-300'
                              : patient.status === 'In Consultation'
                              ? 'bg-amber-50 text-amber-700 border-amber-300 dark:bg-amber-950/40 dark:text-amber-300'
                              : 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300'
                          }`}
                        >
                          {patient.isUrgent ? 'STAT • 15 min' : '15 min'}
                        </span>
                      </div>

                      {/* Patient / Details Column */}
                      <div className="flex items-center gap-1.5 min-w-0 pr-1">
                        <div
                          className="w-6.5 h-6.5 rounded-full font-bold text-[10px] flex items-center justify-center shrink-0"
                          style={{
                            backgroundColor: themeSoftBg,
                            color: themeBrand,
                          }}
                        >
                          {initials}
                        </div>
                        <div className="min-w-0">
                          <h3 className={`text-xs font-bold truncate leading-tight ${
                            isDarkMode ? 'text-white' : 'text-[#16233B]'
                          }`}>
                            {pName}
                          </h3>
                          <p className="text-[9.5px] text-[#64748B] truncate mt-0.5">
                            {pId} &bull; {patient.age}y, {patient.gender?.[0] || 'M'}
                          </p>
                          {allergyNames.length > 0 && (
                            <p className="text-[10px] font-semibold text-[#AD1F1F] truncate mt-0.5">
                              Allergies: {allergyNames.join(', ')}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Request Column */}
                      <div className="min-w-0 pr-1 overflow-hidden">
                        <span className={`text-xs font-bold block truncate leading-tight ${
                          isDarkMode ? 'text-white' : 'text-[#1E293B]'
                        }`}>
                          {patient.department || 'Radiology'} ({patient.modality || 'X-Ray'})
                        </span>
                        <span className="text-[9.5px] text-[#64748B] block truncate mt-0.5">
                          {patient.reason || 'Diagnostic imaging workup'}
                        </span>
                      </div>

                      {/* Status Column */}
                      <div className="flex items-center min-w-0">
                        <select
                          id={`status-select-${patient.id}`}
                          aria-label={`Status for ${pName}`}
                          value={patient.status || 'Waiting'}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => {
                            e.stopPropagation();
                            handleUpdatePatientStatus(patient, e.target.value);
                          }}
                          className={`w-full text-[9.5px] px-1 py-1 rounded-md border font-semibold outline-none cursor-pointer transition-colors truncate ${
                            patient.status === 'Completed'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/40 dark:text-emerald-300'
                              : patient.status === 'In Consultation'
                              ? 'bg-amber-50 text-amber-700 border-amber-300 dark:bg-amber-950/40 dark:text-amber-300'
                              : 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300'
                          }`}
                        >
                          <option value="Waiting">Waiting</option>
                          <option value="In Consultation">In Consult</option>
                          <option value="Completed">Completed</option>
                        </select>
                      </div>

                      {/* Actions Column */}
                      <div className="flex items-center justify-end gap-1 shrink-0 flex-nowrap">
                        {/* View Profile Button (DOC-008) */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handlePatientClick(patient);
                          }}
                          className={`p-1 rounded-md border transition-all cursor-pointer shrink-0 ${
                            isDarkMode
                              ? 'border-[#2E3B52] bg-[#181F2E] text-[#94A3B8] hover:text-white'
                              : 'border-[#DCE2EA] bg-white hover:bg-[#F8FAFC] text-[#64748B] hover:text-[#16233B]'
                          }`}
                          title="View Profile"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>

                        {isDone ? (
                          <>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (onDiagnosePatient) onDiagnosePatient(patient);
                                else onNavigate?.('scans', { patient });
                              }}
                              className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border transition-all flex items-center gap-1 cursor-pointer shrink-0 ${
                                isDarkMode
                                  ? 'border-[#2E3B52] bg-[#181F2E] text-white hover:bg-[#20293D]'
                                  : 'border-[#DCE2EA] bg-[#F1F5F9] text-[#1E293B] hover:bg-[#E2E8F0]'
                              }`}
                            >
                              <FileText className="w-3.5 h-3.5" style={{ color: themeBrand }} />
                              <span>Review</span>
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOpenPrintSlip(patient);
                              }}
                              className={`p-1 rounded-md transition-colors cursor-pointer shrink-0 ${
                                isDarkMode
                                  ? 'text-[#94A3B8] hover:text-white hover:bg-white/10'
                                  : 'text-[#64748B] hover:text-[#16233B] hover:bg-[#F1F5F9]'
                              }`}
                              title="Print slip"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                          </>
                        ) : (
                          <>
                            {canDeleteFromQueue && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setPatientToDelete(patient);
                                }}
                                title="Remove from queue"
                                className={`p-1 rounded-md border transition-all cursor-pointer shrink-0 ${
                                  isDarkMode
                                    ? 'border-[#2E3B52] bg-[#181F2E] text-[#94A3B8] hover:text-[#EF4444] hover:bg-rose-500/10'
                                    : 'border-[#DCE2EA] bg-white hover:bg-rose-50 text-[#64748B] hover:text-[#AD1F1F] shadow-2xs'
                                }`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOpenRescheduleModal(patient);
                              }}
                              className={`px-2 py-0.5 text-[11px] font-medium rounded-md border transition-all cursor-pointer shrink-0 whitespace-nowrap ${
                                isDarkMode
                                  ? 'border-[#2E3B52] bg-[#181F2E] text-white hover:bg-[#20293D]'
                                  : 'border-[#DCE2EA] bg-white hover:bg-[#F8FAFC] text-[#1E293B] shadow-2xs'
                              }`}
                            >
                              Reschedule
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (onDiagnosePatient) onDiagnosePatient(patient);
                                else onNavigate?.('scans', { patient });
                              }}
                              style={{ backgroundColor: themeBrand }}
                              className="px-2 py-0.5 text-[11px] font-semibold text-white rounded-md hover:brightness-90 transition-all flex items-center gap-1 shadow-xs cursor-pointer shrink-0 whitespace-nowrap"
                            >
                              <span>Diagnose</span>
                              <ArrowRight className="w-3 h-3" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ── Clinical Disclaimer Footer (GMS Design System Spec §9) ── */}
      <footer className="shrink-0 pt-2 pb-0.5 text-center select-none">
        <p className="text-[11px] text-[#637188] dark:text-[#95A0B1]">
          Clinical decision support — AI output must be reviewed by the treating clinician.
        </p>
      </footer>

      {/* ── Modal: Register Patient & Schedule in Diagnostic Queue (15 min / patient) with Framer Motion ── */}
      <AnimatePresence>
        {isRegisterModalOpen && (
          <motion.div
            key="register-modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/45 backdrop-blur-[2px]"
          >
            <motion.div
              key="register-modal-dialog"
              initial={{ opacity: 0, scale: 0.95, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 8 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              className="w-full max-w-lg bg-white border border-[#DCE2EA] rounded-2xl shadow-xl overflow-hidden flex flex-col max-h-[90vh]"
            >
              <div className="flex items-center justify-between px-5 py-4 bg-[#F8FAFC] border-b border-[#DCE2EA]">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-[#E7EEFE] text-[#154CC1] flex items-center justify-center font-bold">
                    <UserPlus className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-[#16233B]">
                      Register patient & schedule in diagnostic queue
                    </h3>
                    <span className="text-xs text-[#637188]">
                      Allocates a 15-minute diagnostic time slot and links attending doctor
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsRegisterModalOpen(false)}
                  className="text-[#637188] hover:text-[#16233B] p-1 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

            <form onSubmit={handleRegisterAndQueuePatient} className="p-5 flex flex-col gap-3.5 overflow-y-auto text-xs">
              {registerError && (
                <div className="p-3 bg-[#FDEAEA] border border-[#F5B5B5] text-[#AD1F1F] rounded-lg">
                  {registerError}
                </div>
              )}

              {/* Attending Doctor Dropdown (Strictly clinical doctors, autofilled for logged-in doctor) */}
              <div className="p-3 bg-[#F8FAFC] border border-[#DCE2EA] rounded-xl flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-semibold text-[#16233B] flex items-center gap-1.5">
                    <Stethoscope className="w-3.5 h-3.5 text-[#246BFD]" />
                    <span>Assign attending physician *</span>
                  </label>
                  {isDoctor && currentDoctor && (
                    <button
                      type="button"
                      onClick={() => setRegisterForm((prev) => ({ ...prev, doctorId: currentDoctor.id }))}
                      className="text-[10px] font-medium text-[#154CC1] hover:underline cursor-pointer"
                    >
                      Assign to me ({currentDoctor.full_name?.split(',')[0] || 'My Roster'})
                    </button>
                  )}
                </div>
                <select
                  required
                  value={registerForm.doctorId || (availableClinicalDoctors.length > 0 ? availableClinicalDoctors[0].id : (currentDoctor?.id || ''))}
                  onChange={(e) => {
                    const docId = e.target.value;
                    const doc = availableClinicalDoctors.find((d) => String(d.id) === String(docId));
                    setRegisterForm((prev) => {
                      const next = { ...prev, doctorId: docId };
                      if (doc?.department) {
                        const matchedDept = doctorDepartments.find(
                          (d) => d.name?.toLowerCase() === doc.department?.toLowerCase()
                        );
                        if (matchedDept) {
                          next.department = matchedDept.name;
                          let defaultMod = 'X-Ray';
                          const lowerDept = (matchedDept.name || '').toLowerCase();
                          if (lowerDept.includes('derm')) defaultMod = 'Dermoscopy';
                          else if (lowerDept.includes('ophth') || lowerDept.includes('eye')) defaultMod = 'Fundus Photography';
                          else if (lowerDept.includes('histo') || lowerDept.includes('path')) defaultMod = 'H&E Biopsy';
                          else if (lowerDept.includes('cardio') || lowerDept.includes('heart')) defaultMod = 'ECG / Echo';
                          next.modality = defaultMod;
                        }
                      }
                      return next;
                    });
                  }}
                  className="h-9 px-3 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg focus:border-[#246BFD] focus:ring-2 focus:ring-[#246BFD]/15 outline-none cursor-pointer"
                >
                  <option value="">-- Select attending doctor --</option>
                  {availableClinicalDoctors.map((doc) => (
                    <option key={doc.id} value={doc.id}>
                      {doc.full_name} — {doc.specialty || doc.department || 'Physician'}
                    </option>
                  ))}
                </select>
                <span className="text-[10px] text-[#637188]">
                  This doctor will receive the diagnostic notification for this 15-minute queue slot.
                </span>
              </div>

              {/* Patient Name with Minimal Returning Patient Detection */}
              <div ref={patientSearchContainerRef} className="flex flex-col gap-1 relative">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-semibold text-[#16233B]">Full name *</label>
                  {selectedReturningPatient && (
                    <span className="text-[10px] text-[#249E65] font-semibold flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3 text-[#249E65]" />
                      <span>Returning patient ({selectedReturningPatient.patient_id || selectedReturningPatient.id})</span>
                    </span>
                  )}
                  {isSearchingReturning && !selectedReturningPatient && (
                    <span className="text-[10px] text-[#246BFD] flex items-center gap-1 font-medium animate-pulse">
                      <RefreshCw className="w-2.5 h-2.5 animate-spin" />
                      <span>Checking registry...</span>
                    </span>
                  )}
                </div>

                {selectedReturningPatient ? (
                  <div className="p-2.5 rounded-xl bg-[#E7EEFE] border border-[#246BFD]/30 flex items-center justify-between gap-2 shadow-2xs">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-[#246BFD] text-white font-bold flex items-center justify-center text-xs shrink-0 shadow-xs">
                        {(selectedReturningPatient.full_name || selectedReturningPatient.patientName || 'P')
                          .split(' ')
                          .map((n) => n[0])
                          .slice(0, 2)
                          .join('')}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-bold text-[#16233B] truncate">
                            {selectedReturningPatient.full_name || selectedReturningPatient.patientName}
                          </span>
                          <span className="text-[9.5px] font-mono text-[#154CC1] bg-white px-1.5 py-0.2 rounded border border-[#246BFD]/25 font-bold">
                            {selectedReturningPatient.patient_id || selectedReturningPatient.id}
                          </span>
                        </div>
                        <span className="text-[10.5px] text-[#475569] block truncate">
                          {selectedReturningPatient.age}y · {selectedReturningPatient.gender} · {selectedReturningPatient.scans?.length || selectedReturningPatient.total_scans || 0} scan(s) in medical record
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleClearReturningPatient}
                      className="px-2.5 py-1 text-xs font-semibold text-[#154CC1] hover:text-[#AD1F1F] hover:bg-white rounded-lg transition-colors cursor-pointer shrink-0"
                    >
                      Change
                    </button>
                  </div>
                ) : (
                  <>
                    <input
                      type="text"
                      required
                      value={registerForm.fullName}
                      onChange={(e) => setRegisterForm((prev) => ({ ...prev, fullName: e.target.value }))}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape' || e.key === 'Esc') {
                          setReturningMatches([]);
                        }
                      }}
                      className="h-9 px-3 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg focus:border-[#246BFD] focus:ring-2 focus:ring-[#246BFD]/15 outline-none"
                      placeholder="e.g. Ramesh Chandra Patel"
                      autoComplete="off"
                    />

                    {/* Returning Patient Matches Dropdown: Minimal, no titles, no instructions */}
                    {returningMatches.length > 0 && (
                      <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-white border border-[#DCE2EA] rounded-xl shadow-lg overflow-hidden p-1 flex flex-col gap-0.5 max-h-48 overflow-y-auto animate-in fade-in duration-100">
                        {returningMatches.map((pat) => (
                          <div
                            key={pat.patient_id || pat.id}
                            onClick={() => handleSelectReturningPatient(pat)}
                            className="px-2.5 py-2 rounded-lg hover:bg-[#F8FAFC] transition-colors cursor-pointer flex items-center justify-between gap-2"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-xs font-semibold text-[#16233B] truncate">
                                {pat.full_name || pat.patientName}
                              </span>
                              <span className="text-[9.5px] font-mono text-[#637188] bg-[#F1F5F9] px-1 rounded border border-[#DCE2EA]">
                                {pat.patient_id || pat.id}
                              </span>
                              <span className="text-[10px] text-[#637188]">
                                {pat.age ? `${pat.age}y` : ''} {pat.gender ? `· ${pat.gender}` : ''}
                              </span>
                            </div>
                            <span className="text-[10px] font-medium text-[#154CC1] bg-[#E7EEFE] hover:bg-[#1D3463] hover:text-white px-2 py-0.5 rounded transition-colors shrink-0">
                              Select
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* Age & Gender */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-[#16233B]">Age</label>
                  <input
                    type="number"
                    min="0"
                    max="125"
                    value={registerForm.age}
                    onChange={(e) => setRegisterForm((prev) => ({ ...prev, age: e.target.value }))}
                    className="h-9 px-3 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg focus:border-[#246BFD] outline-none font-mono"
                    placeholder="e.g. 58"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-[#16233B]">Gender</label>
                  <select
                    value={registerForm.gender}
                    onChange={(e) => setRegisterForm((prev) => ({ ...prev, gender: e.target.value }))}
                    className="h-9 px-2 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg focus:border-[#246BFD] outline-none cursor-pointer"
                  >
                    <option value="">Select Gender</option>
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
              </div>

              {/* Department selection & Scheduled Appointment Date in one line */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-[#16233B]">Department *</label>
                  <select
                    value={registerForm.department}
                    onChange={(e) => {
                      const dept = e.target.value;
                      let defaultMod = 'X-Ray';
                      const lowerDept = (dept || '').toLowerCase();
                      if (lowerDept.includes('derm')) defaultMod = 'Dermoscopy';
                      else if (lowerDept.includes('ophth') || lowerDept.includes('eye')) defaultMod = 'Fundus Photography';
                      else if (lowerDept.includes('histo') || lowerDept.includes('path')) defaultMod = 'H&E Biopsy';
                      else if (lowerDept.includes('cardio') || lowerDept.includes('heart')) defaultMod = 'ECG / Echo';
                      setRegisterForm((prev) => ({
                        ...prev,
                        department: dept,
                        modality: defaultMod,
                      }));
                    }}
                    className="h-[38px] px-3 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg focus:border-[#246BFD] outline-none cursor-pointer font-medium"
                  >
                    {doctorDepartments.map((dept) => (
                      <option key={dept.id || dept.name} value={dept.name}>
                        {dept.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-semibold text-[#16233B] flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-[#246BFD]" />
                      <span>Appointment Date *</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        const todayStr = getTodayDateString();
                        const datePatients = scheduledPatients.filter((p) => getPatientDateString(p) === todayStr);
                        setRegisterForm((prev) => ({
                          ...prev,
                          date: todayStr,
                          timeSlot: computeNext15MinSlot(datePatients),
                        }));
                      }}
                      className="text-[10px] font-medium text-[#154CC1] hover:underline cursor-pointer"
                    >
                      Set to Today
                    </button>
                  </div>
                  <CustomCalendar
                    selectedDate={registerForm.date || selectedDate || getTodayDateString()}
                    onChange={(newD) => {
                      const datePatients = scheduledPatients.filter((p) => getPatientDateString(p) === newD);
                      setRegisterForm((prev) => ({
                        ...prev,
                        date: newD,
                        timeSlot: computeNext15MinSlot(datePatients),
                      }));
                    }}
                    minDate={getTodayDateString()}
                    allowAllDates={false}
                    dateCounts={patientDateCounts}
                    fullWidth
                    className="w-full"
                  />
                </div>
              </div>

              {/* 15-Minute Queue Time Slot Allocation */}
              <div className="p-3 bg-[#E7EEFE]/50 border border-[#246BFD]/25 rounded-xl flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-semibold text-[#154CC1] flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-[#246BFD]" />
                    <span>Allocated 15-minute diagnostic time slot</span>
                  </label>
                  <span className="text-[10px] font-bold text-[#154CC1] bg-white px-2 py-0.5 rounded-full border border-[#246BFD]/20">
                    15 min / patient
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="time"
                    required
                    value={registerForm.timeSlot}
                    onChange={(e) => setRegisterForm((prev) => ({ ...prev, timeSlot: e.target.value }))}
                    className="h-9 px-3 text-xs font-mono font-semibold text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg focus:border-[#246BFD] outline-none"
                  />
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleAdjustSlotTime(-15)}
                      className="px-2.5 py-1.5 bg-white hover:bg-[#F8FAFC] border border-[#DCE2EA] rounded-lg text-[10.5px] font-medium text-[#16233B] cursor-pointer"
                      title="Step back 15 minutes"
                    >
                      -15m
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAdjustSlotTime(15)}
                      className="px-2.5 py-1.5 bg-white hover:bg-[#F8FAFC] border border-[#DCE2EA] rounded-lg text-[10.5px] font-medium text-[#16233B] cursor-pointer"
                      title="Advance 15 minutes"
                    >
                      +15m
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const targetD = registerForm.date || selectedDate || getTodayDateString();
                        const datePatients = scheduledPatients.filter((p) => getPatientDateString(p) === targetD);
                        setRegisterForm((prev) => ({
                          ...prev,
                          timeSlot: computeNext15MinSlot(datePatients),
                        }));
                      }}
                      className="px-2.5 py-1.5 bg-white hover:bg-[#F8FAFC] border border-[#DCE2EA] rounded-lg text-[10.5px] font-medium text-[#246BFD] cursor-pointer"
                      title="Auto calculate next slot"
                    >
                      Next available
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 text-[11px] text-[#637188]">
                  <div className="flex items-center gap-1">
                    <span>Scheduled window:</span>
                    <strong className="text-[#16233B] font-mono">
                      {format15MinSlotRange(registerForm.timeSlot)}
                    </strong>
                  </div>
                  <span className="text-[10px] text-[#637188]">
                    Current time: <span className="font-mono font-medium">{new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                  </span>
                </div>

                {/* Live Slot Occupancy & Conflict Feedback */}
                {/* {(() => {
                  const occupant = getSlotOccupant(registerForm.timeSlot, scheduledPatients);
                  const nextFree = computeNext15MinSlot(scheduledPatients);
                  if (occupant) {
                    return (
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-lg bg-[#FDEAEA] border border-[#AD1F1F]/20 text-[#AD1F1F] text-[11px] animate-in fade-in duration-150">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <AlertTriangle className="w-3.5 h-3.5 text-[#AD1F1F] flex-shrink-0" />
                          <span>
                            Timeframe <strong className="font-mono">{registerForm.timeSlot}</strong> is occupied by <strong>{occupant.patientName}</strong> ({occupant.doctorName || 'Doctor assigned'}).
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setRegisterForm((prev) => ({ ...prev, timeSlot: nextFree }))}
                          className="self-start sm:self-auto px-2.5 py-1 bg-white hover:bg-[#FDEAEA] border border-[#AD1F1F]/30 rounded text-[10.5px] font-semibold text-[#AD1F1F] cursor-pointer flex-shrink-0 transition-colors"
                          title={`Auto fill next open slot (${nextFree})`}
                        >
                          Auto-fill next: {nextFree}
                        </button>
                      </div>
                    );
                  }
                  return (
                    <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 text-[11px] border border-emerald-200">
                      <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block animate-pulse"></span>
                      <span>
                        Timeframe <strong className="font-mono">{registerForm.timeSlot}</strong> is open and available in today&apos;s queue
                      </span>
                    </div>
                  );
                })()} */}
              </div>

              {/* Priority & Clinical Reason */}
              <div className="grid grid-cols-3 gap-2.5">
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-[#16233B]">Priority</label>
                  <select
                    value={registerForm.priority}
                    onChange={(e) => setRegisterForm((prev) => ({ ...prev, priority: e.target.value }))}
                    className="h-9 px-2.5 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg focus:border-[#246BFD] outline-none cursor-pointer"
                  >
                    <option value="routine">Routine</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </div>

                <div className="col-span-2 flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-[#16233B]">
                    Clinical reason / symptom presentation
                  </label>
                  <input
                    type="text"
                    value={registerForm.reason}
                    onChange={(e) => setRegisterForm((prev) => ({ ...prev, reason: e.target.value }))}
                    className="h-9 px-3 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg focus:border-[#246BFD] outline-none"
                    placeholder="e.g. Acute dyspnea, evaluate for consolidation"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#DCE2EA]">
                <button
                  type="button"
                  onClick={() => setIsRegisterModalOpen(false)}
                  disabled={isRegistering}
                  className="px-4 py-2 text-xs font-medium text-[#637188] hover:text-[#16233B] bg-white border border-[#DCE2EA] rounded-lg hover:bg-[#F8FAFC] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isRegistering}
                  style={{ backgroundColor: themeBrand }}
                  className="px-4 py-2 text-xs font-semibold text-white rounded-lg hover:brightness-95 shadow-xs cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                >
                  {isRegistering ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Scheduling in queue...</span>
                    </>
                  ) : selectedReturningPatient ? (
                    'Queue returning patient'
                  ) : (
                    'Register & add to queue'
                  )}
                </button>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>

      {/* ── Modal: Reschedule Patient in New Slot (Automatic Queue Shift) with Framer Motion ── */}
      <AnimatePresence>
        {isRescheduleModalOpen && reschedulePatient && (
          <motion.div
            key="reschedule-modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/45 backdrop-blur-[2px]"
          >
            <motion.div
              key="reschedule-modal-dialog"
              initial={{ opacity: 0, scale: 0.95, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 8 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              className="w-full max-w-lg bg-white border border-[#DCE2EA] rounded-2xl shadow-xl overflow-hidden flex flex-col max-h-[90vh]"
            >
              {/* Modal Header */}
              <div className="flex items-center justify-between px-5 py-4 bg-[#F8FAFC] border-b border-[#DCE2EA]">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#FFF4DB] text-[#974D0C] border border-[#EB8D0A]/20 flex items-center justify-center font-bold">
                  <Clock className="w-4 h-4 text-[#EB8D0A]" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[#16233B]">
                    Reschedule patient appointment slot
                  </h3>
                  <span className="text-xs text-[#637188]">
                    Move to a new slot; subsequent queued patients will shift forward automatically
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsRescheduleModalOpen(false);
                  setReschedulePatient(null);
                }}
                className="text-[#637188] hover:text-[#16233B] p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmReschedule} className="p-5 flex flex-col gap-4 overflow-y-auto text-xs">
              {rescheduleError && (
                <div className="p-3 bg-[#FDEAEA] border border-[#F5B5B5] text-[#AD1F1F] rounded-lg">
                  {rescheduleError}
                </div>
              )}

              {/* Patient Profile Snapshot */}
              <div className="p-3.5 bg-[#F8FAFC] border border-[#DCE2EA] rounded-xl flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-[#E7EEFE] text-[#154CC1] border border-[#246BFD]/20 flex items-center justify-center font-bold text-sm">
                    {(reschedulePatient.patientName || 'PT')
                      .split(' ')
                      .map((n) => n[0])
                      .slice(0, 2)
                      .join('')}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h4 className="text-xs font-bold text-[#16233B]">{reschedulePatient.patientName}</h4>
                      <span className="text-[10px] font-mono text-[#637188] bg-white border border-[#DCE2EA] px-1.5 py-0.2 rounded">
                        {reschedulePatient.id}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#637188] mt-0.5">
                      {reschedulePatient.age}y · {reschedulePatient.gender} · {reschedulePatient.department} ({reschedulePatient.modality})
                    </p>
                    <span className="text-[10px] text-[#154CC1] font-medium mt-0.5 block">
                      Attending: {reschedulePatient.doctorName || 'Doctor assigned'}
                    </span>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <span className="text-[10px] font-medium text-[#637188] block">Current Slot:</span>
                  <span className="text-xs font-mono font-bold text-[#AD1F1F] bg-[#FDEAEA] px-2 py-0.5 rounded border border-[#E13333]/25 block mt-0.5">
                    {formatQueueTimeDisplay(reschedulePatient.time)}
                  </span>
                  <span className="text-[9px] text-[#637188] block mt-0.5">
                    {format15MinSlotRange(reschedulePatient.time)}
                  </span>
                </div>
              </div>

              {/* Reschedule Date Selection */}
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-semibold text-[#16233B] flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-[#246BFD]" />
                    <span>Appointment Date *</span>
                  </label>
                  <span className="text-[10px] text-[#637188]">
                    Currently: {formatDateForDisplay(getPatientDateString(reschedulePatient))}
                  </span>
                </div>
                <CustomCalendar
                  selectedDate={rescheduleNewDate || getPatientDateString(reschedulePatient)}
                  onChange={(newD) => {
                    setRescheduleNewDate(newD);
                    const datePatients = scheduledPatients.filter((p) => getPatientDateString(p) === newD);
                    setRescheduleNewTime(computeNext15MinSlot(datePatients));
                  }}
                  minDate={getTodayDateString()}
                  allowAllDates={false}
                  dateCounts={patientDateCounts}
                  fullWidth
                  className="w-full"
                />
              </div>

              {/* Allocate New Slot */}
              <div className="p-3.5 bg-[#E7EEFE]/50 border border-[#246BFD]/25 rounded-xl flex flex-col gap-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-semibold text-[#154CC1] flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-[#246BFD]" />
                    <span>Select new allocated time slot *</span>
                  </label>
                  <span className="text-[10px] font-bold text-[#154CC1] bg-white px-2 py-0.5 rounded-full border border-[#246BFD]/20">
                    15 min interval
                  </span>
                </div>

                <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
                  <input
                    type="time"
                    required
                    value={rescheduleNewTime}
                    onChange={(e) => setRescheduleNewTime(e.target.value)}
                    className="h-9 px-3 text-xs font-mono font-semibold text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg focus:border-[#246BFD] outline-none"
                  />
                  <div className="flex items-center gap-1 flex-wrap">
                    <button
                      type="button"
                      onClick={() => handleAdjustRescheduleTime(-15)}
                      className="px-2.5 py-1.5 bg-white hover:bg-[#F8FAFC] border border-[#DCE2EA] rounded-lg text-[10.5px] font-medium text-[#16233B] cursor-pointer"
                    >
                      -15m
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAdjustRescheduleTime(15)}
                      className="px-2.5 py-1.5 bg-white hover:bg-[#F8FAFC] border border-[#DCE2EA] rounded-lg text-[10.5px] font-medium text-[#16233B] cursor-pointer"
                    >
                      +15m
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAdjustRescheduleTime(30)}
                      className="px-2.5 py-1.5 bg-white hover:bg-[#F8FAFC] border border-[#DCE2EA] rounded-lg text-[10.5px] font-medium text-[#16233B] cursor-pointer"
                    >
                      +30m
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAdjustRescheduleTime(60)}
                      className="px-2.5 py-1.5 bg-white hover:bg-[#F8FAFC] border border-[#DCE2EA] rounded-lg text-[10.5px] font-medium text-[#16233B] cursor-pointer"
                    >
                      +1 hr
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const targetD = rescheduleNewDate || getPatientDateString(reschedulePatient);
                        const datePatients = scheduledPatients.filter((p) => getPatientDateString(p) === targetD);
                        setRescheduleNewTime(computeNext15MinSlot(datePatients));
                      }}
                      className="px-2.5 py-1.5 bg-white hover:bg-[#F8FAFC] border border-[#246BFD]/30 text-[#154CC1] rounded-lg text-[10.5px] font-semibold cursor-pointer"
                    >
                      Next free
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between text-[11px] text-[#637188]">
                  <span>New appointment timeframe:</span>
                  <strong className="text-[#16233B] font-mono">
                    {format15MinSlotRange(rescheduleNewTime)}
                  </strong>
                </div>
              </div>

              {/* Realignment & Forward Queue Shift Live Preview */}
              <div className="p-3 bg-[#F8FAFC] border border-[#DCE2EA] rounded-xl flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-[#16233B] flex items-center gap-1.5">
                    <TrendingUp className="w-3.5 h-3.5 text-[#246BFD]" />
                    <span>Queue realignment &amp; forward shift preview</span>
                  </span>
                  <span className="text-[10px] text-[#249E65] font-semibold bg-[#E3F7ED] px-2 py-0.2 rounded-full border border-[#249E65]/20">
                    Auto-shift active
                  </span>
                </div>

                {(() => {
                  const shifts = getQueueShiftPreview();
                  if (shifts.length === 0) {
                    return (
                      <p className="text-[11px] text-[#637188] italic">
                        {reschedulePatient.patientName} is currently at the end of the queue. No subsequent patients will be shifted.
                      </p>
                    );
                  }
                  return (
                    <div className="flex flex-col gap-1.5">
                      <p className="text-[10.5px] text-[#637188]">
                        When {reschedulePatient.patientName} vacates the <strong className="font-mono text-[#16233B]">{reschedulePatient.time}</strong> slot, the following queued patient(s) will automatically shift forward:
                      </p>
                      <div className="bg-white border border-[#DCE2EA] rounded-lg p-2.5 flex flex-col gap-1.5">
                        {shifts.map((s) => (
                          <div key={s.id} className="flex items-center justify-between text-[11px]">
                            <span className="font-semibold text-[#16233B]">{s.patientName}</span>
                            <div className="flex items-center gap-1 font-mono">
                              <span className="text-[#637188] line-through">{s.oldTime}</span>
                              <ArrowRight className="w-3 h-3 text-[#249E65]" />
                              <span className="font-bold text-[#147145] bg-[#E3F7ED] px-1.5 py-0.2 rounded">
                                {s.newTime} (shifted forward)
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Reschedule Reason */}
              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-semibold text-[#16233B]">
                  Reason for rescheduling
                </label>
                <input
                  type="text"
                  value={rescheduleReason}
                  onChange={(e) => setRescheduleReason(e.target.value)}
                  className="h-9 px-3 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg focus:border-[#246BFD] outline-none"
                  placeholder="e.g. Patient delayed in transit, not present on call"
                />
              </div>

              {/* Action Buttons */}
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#DCE2EA]">
                <button
                  type="button"
                  onClick={() => {
                    setIsRescheduleModalOpen(false);
                    setReschedulePatient(null);
                  }}
                  className="px-4 py-2 text-xs font-medium text-[#637188] hover:text-[#16233B] bg-white border border-[#DCE2EA] rounded-lg hover:bg-[#F8FAFC] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  style={{ backgroundColor: themeBrand }}
                  className="px-4 py-2 text-xs font-semibold hover:brightness-95 text-white rounded-lg shadow-xs cursor-pointer active:scale-98 flex items-center gap-1.5"
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>Confirm &amp; shift queue</span>
                </button>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>

      {/* ── Receptionist Prescription Print Slip Modal ── */}
      {isPrintModalOpen && selectedPrescriptionForPrint && (
        <PrescriptionPrintModal
          isOpen={isPrintModalOpen}
          onClose={() => setIsPrintModalOpen(false)}
          prescription={selectedPrescriptionForPrint}
        />
      )}

      {/* ── Modal: Remove Patient from Queue Confirmation with Framer Motion ── */}
      <AnimatePresence>
        {patientToDelete && (
          <motion.div
            key="delete-modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/45 backdrop-blur-[2px]"
          >
            <motion.div
              key="delete-modal-dialog"
              initial={{ opacity: 0, scale: 0.95, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 8 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              className="w-full max-w-md bg-white border border-[#DCE2EA] rounded-2xl shadow-xl overflow-hidden p-5 flex flex-col gap-4"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#FDEAEA] text-[#AD1F1F] flex items-center justify-center shrink-0">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[#16233B]">Remove Patient from Queue</h3>
                  <span className="text-xs text-[#637188] font-mono">
                    ID: {patientToDelete.id || patientToDelete.patientId || patientToDelete.patient_id}
                  </span>
                </div>
              </div>

              <p className="text-xs text-[#637188] leading-relaxed">
                Are you sure you want to remove{' '}
                <strong className="text-[#16233B]">
                  {patientToDelete.patientName || patientToDelete.full_name || 'this patient'}
                </strong>{' '}
                from today's active queue? Their medical record, clinical profile, and prescriptions will remain safely preserved in the patient database.
              </p>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#DCE2EA]">
                <button
                  type="button"
                  disabled={isDeletingPatient}
                  onClick={() => setPatientToDelete(null)}
                  className="px-3.5 py-2 text-xs font-medium text-[#637188] bg-white border border-[#DCE2EA] rounded-lg hover:bg-[#F8FAFC] cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.96 }}
                  disabled={isDeletingPatient}
                  onClick={handleConfirmDeletePatient}
                  className="px-4 py-2 text-xs font-semibold bg-[#AD1F1F] hover:bg-[#8E1717] text-white rounded-lg shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isDeletingPatient ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Removing...</span>
                    </>
                  ) : (
                    <>
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Remove from queue</span>
                    </>
                  )}
                </motion.button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── Slide-Over Patient Profile Preview Drawer ── */}
      <PatientProfileDrawer
        isOpen={isPatientDrawerOpen}
        onClose={() => {
          setIsPatientDrawerOpen(false);
          setSelectedPatientForDrawer(null);
        }}
        patient={selectedPatientForDrawer}
        onOpenPatientProfile={onOpenPatientProfile}
        onDiagnosePatient={onDiagnosePatient}
        onNavigate={onNavigate}
      />

      {/* ── Floating Background AI Analysis Telemetry Card ── */}
      {!isPatientDrawerOpen && activeRunningTask && (
        <motion.div
          initial={{ opacity: 0, y: 30, scale: 0.95 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 30, scale: 0.95 }}
          className={`fixed bottom-6 right-6 z-50 p-3.5 rounded-2xl border shadow-2xl backdrop-blur-md flex items-center justify-between gap-3 text-xs max-w-sm w-full ${
            isDarkMode
              ? 'bg-[#151D2F]/95 border-[#246BFD]/50 text-[#EBEFF5]'
              : 'bg-white/95 border-[#246BFD]/40 text-[#16233B]'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-[#246BFD]/15 text-[#246BFD] flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4 animate-spin text-[#246BFD]" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="font-bold text-xs truncate">AI Analysis Active</span>
                <span className="font-mono text-[10px] text-[#246BFD] font-bold px-1.5 py-0.2 rounded bg-[#246BFD]/10">
                  {activeRunningTask.patientName}
                </span>
              </div>
              <p className={`text-[10.5px] truncate mt-0.5 ${isDarkMode ? 'text-[#88ACFC]' : 'text-[#154CC1]'}`}>
                {activeRunningTask.progressMsg || 'Processing study...'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setSelectedPatientForDrawer({
                  id: activeRunningTask.patientId,
                  patientId: activeRunningTask.patientId,
                  patientName: activeRunningTask.patientName,
                  name: activeRunningTask.patientName,
                  department: activeRunningTask.department,
                });
                setIsPatientDrawerOpen(true);
              }}
              className="px-2.5 py-1 rounded-lg bg-[#246BFD] hover:bg-[#1D56D1] text-white text-[11px] font-semibold cursor-pointer shadow-xs transition-all"
            >
              View
            </button>
            <button
              type="button"
              onClick={() => cancelTask(activeRunningTask.id, token)}
              className="p-1.5 rounded-lg border border-red-500/30 text-red-500 hover:bg-red-500/10 cursor-pointer transition-colors"
              title="Cancel Analysis"
            >
              <XCircle className="w-4 h-4" />
            </button>
          </div>
        </motion.div>
      )}
    </div>
  );
}
