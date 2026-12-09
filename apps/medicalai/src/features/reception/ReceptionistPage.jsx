import { useState, useEffect, useMemo, useRef } from 'react';
import { parseAllergyList } from '../../utils/allergies';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Stethoscope,
  AlertCircle,
  Megaphone,
  UserPlus,
  RefreshCw,
  Search,
  ArrowRightLeft,
  Trash2,
  X,
  Check,
  ChevronDown,
  Printer,
  ScanLine,
  ExternalLink,
  History,
  Settings,
  Zap,
  Sparkles,
  XCircle,
} from 'lucide-react';
import CustomCalendar, { getTodayDateString } from '../../components/common/CustomCalendar';
import { useAuth } from '../../context/AuthContext';
import { useAppSettings } from '../../context/AppSettingsContext';
import { useUploadAnalysis } from '../../services/uploadAnalysisManager';
import PrescriptionPrintModal from '../prescriptions/PrescriptionPrintModal';
import { getPatientPrescriptions } from '../prescriptions/prescriptionStore';
import DoctorSettingsPage from '../settings/DoctorSettingsPage';
import PatientProfileDrawer from '../dashboard/PatientProfileDrawer';

const API_BASE = 'http://127.0.0.1:8001';

export default function ReceptionistPage({ onNavigate, onOpenPatientProfile }) {
  const { currentDoctor, token, canAccess, hospitalName } = useAuth();
  const canDeleteFromQueue = canAccess ? canAccess('patient_queue_delete') : true;
  const { activeTheme, branding, isDarkMode } = useAppSettings();

  // Persistent Background Analysis Tasks
  const { allTasks, cancelTask } = useUploadAnalysis();
  const activeRunningTask = allTasks.find(
    (t) => t.status === 'uploading' || t.status === 'analyzing'
  );

  const displayedHospitalName =
    currentDoctor?.hospital_name || hospitalName || branding?.hospitalName || 'Hospital Facility';

  const queueKey = currentDoctor?.hospital_id
    ? `medai_today_scheduled_queue_${currentDoctor.hospital_id}`
    : 'medai_today_scheduled_queue';

  // Primary Data
  const [admissions, setAdmissions] = useState([]);
  const [doctors, setDoctors] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [notification, setNotification] = useState(null);
  const [queueStatus, setQueueStatus] = useState({
    is_open: true,
    auto_close_queue: true,
    hours_label: '',
    message: '',
  });

  // Receptionist Settings Modal State & Live Preferences
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [receptionPrefs, setReceptionPrefs] = useState(() => {
    try {
      const saved = localStorage.getItem('medai_reception_prefs');
      return saved
        ? JSON.parse(saved)
        : {
            rapidIntakeMode: false,
            demographicEditLevel: 'full',
            directScanIngestion: true,
            emergencyBypassAllowed: true,
            crossDoctorReassignAllowed: true,
            noShowGraceMinutes: 15,
          };
    } catch {
      return {
        rapidIntakeMode: false,
        demographicEditLevel: 'full',
        directScanIngestion: true,
        emergencyBypassAllowed: true,
        crossDoctorReassignAllowed: true,
        noShowGraceMinutes: 15,
      };
    }
  });

  // Patient Profile Slide-Over Drawer State
  const [selectedPatientForDrawer, setSelectedPatientForDrawer] = useState(null);
  const [isPatientDrawerOpen, setIsPatientDrawerOpen] = useState(false);

  useEffect(() => {
    const handlePrefsUpdated = (e) => {
      if (e.detail) setReceptionPrefs(e.detail);
    };
    const handleStoragePrefs = (e) => {
      if (e.key === 'medai_reception_prefs' && e.newValue) {
        try {
          setReceptionPrefs(JSON.parse(e.newValue));
        } catch { }
      }
    };
    window.addEventListener('medai_reception_prefs_updated', handlePrefsUpdated);
    window.addEventListener('storage', handleStoragePrefs);
    return () => {
      window.removeEventListener('medai_reception_prefs_updated', handlePrefsUpdated);
      window.removeEventListener('storage', handleStoragePrefs);
    };
  }, []);

  // Filters & Search
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDoctorFilter, setSelectedDoctorFilter] = useState('ALL');
  const [selectedStatusFilter, setSelectedStatusFilter] = useState('ALL'); // ALL, WAITING, CALLED, IN_CONSULTATION, COMPLETED, STAT
  const [selectedDate, setSelectedDate] = useState(() => getTodayDateString());
  const isSelectedDateToday = selectedDate === getTodayDateString();

  // Active Calling
  const [activeCallAnnouncement, setActiveCallAnnouncement] = useState(null);

  // Clock
  const [currentTime, setCurrentTime] = useState(new Date());

  // Modals
  const [isAdmitModalOpen, setIsAdmitModalOpen] = useState(false);
  const [isReassignModalOpen, setIsReassignModalOpen] = useState(false);
  const [selectedPatientForReassign, setSelectedPatientForReassign] = useState(null);
  const [targetDoctorId, setTargetDoctorId] = useState('');
  const [reassignReason, setReassignReason] = useState('Workload rebalancing');
  const [isReassigning, setIsReassigning] = useState(false);

  // Remove from Queue Modal
  const [patientToRemoveFromQueue, setPatientToRemoveFromQueue] = useState(null);
  const [isRemovingFromQueue, setIsRemovingFromQueue] = useState(false);
  const [cancellationReason, setCancellationReason] = useState('Patient Request');

  // Prescription Print Modal
  const [selectedPrescriptionForPrint, setSelectedPrescriptionForPrint] = useState(null);
  const [printPatient, setPrintPatient] = useState(null);
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);

  // Outpatient Queue Visit Token Modal
  const [isTokenModalOpen, setIsTokenModalOpen] = useState(false);
  const [selectedPatientForToken, setSelectedPatientForToken] = useState(null);

  // Multi-section Admit Form
  const initialAdmitForm = {
    full_name: '',
    patient_id: '',
    dob: '',
    age: '',
    gender: 'Male',
    blood_group: 'O+',
    contact_phone: '',
    email: '',
    address: '',
    emergency_contact_name: '',
    emergency_contact_relationship: 'Spouse',
    emergency_contact_phone: '',
    allergies: [],
    custom_allergy: '',
    bp_systolic: '',
    bp_diastolic: '',
    heart_rate: '',
    temperature: '',
    spo2: '',
    height_cm: '',
    weight_kg: '',
    department: 'radiology',
    urgency: 'ROUTINE',
    doctor_id: '',
    visit_type: 'Walk-in',
    clinical_notes: '',
  };
  const [admitForm, setAdmitForm] = useState(initialAdmitForm);
  const [submittingMode, setSubmittingMode] = useState(null); // null | 'register' | 'scans'
  const [admitPhoneError, setAdmitPhoneError] = useState('');
  const isSubmittingAdmit = submittingMode !== null;

  // Auto-calculated BMI & Nutritional Classification
  const calculatedBMI = useMemo(() => {
    const h = parseFloat(admitForm.height_cm);
    const w = parseFloat(admitForm.weight_kg);
    if (h > 0 && w > 0) {
      const h_m = h / 100;
      const bmi = (w / (h_m * h_m)).toFixed(1);
      let category = 'Normal';
      let colorClass = 'text-emerald-700 bg-emerald-50 border-emerald-200';
      if (bmi < 18.5) {
        category = 'Underweight';
        colorClass = 'text-amber-700 bg-amber-50 border-amber-200';
      } else if (bmi >= 25 && bmi < 30) {
        category = 'Overweight';
        colorClass = 'text-amber-700 bg-amber-50 border-amber-200';
      } else if (bmi >= 30) {
        category = 'Obese';
        colorClass = 'text-rose-700 bg-rose-50 border-rose-200';
      }
      return { bmi, category, colorClass };
    }
    return null;
  }, [admitForm.height_cm, admitForm.weight_kg]);

  // Critical / Extreme Vitals Alert
  const abnormalVitalsAlert = useMemo(() => {
    const sys = parseFloat(admitForm.bp_systolic);
    const dia = parseFloat(admitForm.bp_diastolic);
    const spo2 = parseFloat(admitForm.spo2);
    const hr = parseFloat(admitForm.heart_rate);
    const temp = parseFloat(admitForm.temperature);
    const alerts = [];
    if (sys >= 180 || (sys && sys <= 85)) alerts.push(`Critical BP: ${sys}/${dia || '--'} mmHg`);
    if (spo2 && spo2 <= 90) alerts.push(`Severe Hypoxia Alert: SpO2 ${spo2}%`);
    if (hr >= 130 || (hr && hr <= 45)) alerts.push(`Arrhythmia Alert: HR ${hr} bpm`);
    if (temp >= 102) alerts.push(`High Hyperthermia: ${temp} °F`);
    return alerts;
  }, [admitForm.bp_systolic, admitForm.bp_diastolic, admitForm.spo2, admitForm.heart_rate, admitForm.temperature]);

  // Repeat Patient Search & Selection
  const [isRepeatingPatient, setIsRepeatingPatient] = useState(false);
  const [patientSearchTerm, setPatientSearchTerm] = useState('');
  const [patientSearchResults, setPatientSearchResults] = useState([]);
  const [isSearchingPatients, setIsSearchingPatients] = useState(false);
  const [selectedExistingPatient, setSelectedExistingPatient] = useState(null);

  // Duplicate Phone Detection across existing queue records
  const duplicatePhonePatient = useMemo(() => {
    if (!admitForm.contact_phone || admitForm.contact_phone.trim().length < 7 || isRepeatingPatient) return null;
    const cleanPhone = admitForm.contact_phone.replace(/\D/g, '');
    return admissions.find((p) => {
      const pPhone = (p.contact_phone || '').replace(/\D/g, '');
      return pPhone && pPhone === cleanPhone;
    });
  }, [admitForm.contact_phone, admissions, isRepeatingPatient]);

  // Dirty state check for discard confirmation
  const isAdmitFormDirty = useMemo(() => {
    return Boolean(
      admitForm.full_name ||
      admitForm.contact_phone ||
      admitForm.email ||
      admitForm.bp_systolic ||
      admitForm.clinical_notes ||
      admitForm.emergency_contact_name
    );
  }, [admitForm]);

  const resetAdmitForm = () => {
    setAdmitForm({
      ...initialAdmitForm,
      doctor_id: doctors[0]?.id || '',
    });
    setAdmitPhoneError('');
    setIsRepeatingPatient(false);
    setSelectedExistingPatient(null);
    setPatientSearchTerm('');
    setPatientSearchResults([]);
  };

  const handleCloseAdmitModal = () => {
    if (isAdmitFormDirty && !window.confirm('Discard unsaved patient registration?')) {
      return;
    }
    resetAdmitForm();
    setIsAdmitModalOpen(false);
  };

  const handleDobChange = (e) => {
    const dobVal = e.target.value;
    let computedAge = admitForm.age;
    if (dobVal) {
      const bDate = new Date(dobVal);
      if (!isNaN(bDate.getTime())) {
        const today = new Date();
        let calculated = today.getFullYear() - bDate.getFullYear();
        const m = today.getMonth() - bDate.getMonth();
        if (m < 0 || (m === 0 && today.getDate() < bDate.getDate())) {
          calculated--;
        }
        computedAge = Math.max(0, calculated).toString();
      }
    }
    setAdmitForm((prev) => ({ ...prev, dob: dobVal, age: computedAge }));
  };

  const handleToggleAllergy = (allergyTag) => {
    setAdmitForm((prev) => {
      const exists = prev.allergies.includes(allergyTag);
      return {
        ...prev,
        allergies: exists ? prev.allergies.filter((a) => a !== allergyTag) : [...prev.allergies, allergyTag],
      };
    });
  };

  const handleAddCustomAllergy = () => {
    if (!admitForm.custom_allergy.trim()) return;
    const tag = admitForm.custom_allergy.trim();
    if (!admitForm.allergies.includes(tag)) {
      setAdmitForm((prev) => ({
        ...prev,
        allergies: [...prev.allergies, tag],
        custom_allergy: '',
      }));
    }
  };

  const showToast = (text, type = 'success') => {
    setNotification({ text, type });
    setTimeout(() => setNotification(null), 4000);
  };

  // Debounced search for existing repeating patients
  useEffect(() => {
    if (!isRepeatingPatient || !patientSearchTerm.trim()) {
      setPatientSearchResults([]);
      setIsSearchingPatients(false);
      return;
    }
    const handler = setTimeout(async () => {
      setIsSearchingPatients(true);
      try {
        const headers = token ? { Authorization: `Bearer ${token}` } : {};
        const res = await fetch(`${API_BASE}/api/v1/patients?search=${encodeURIComponent(patientSearchTerm.trim())}`, { headers });
        if (res.ok) {
          const data = await res.json();
          setPatientSearchResults(Array.isArray(data) ? data.slice(0, 8) : []);
        }
      } catch (e) {
        console.warn('Patient search warning:', e);
      } finally {
        setIsSearchingPatients(false);
      }
    }, 250);
    return () => clearTimeout(handler);
  }, [patientSearchTerm, isRepeatingPatient, token]);

  const handleSelectExistingPatient = (pat) => {
    setSelectedExistingPatient(pat);
    setAdmitForm((prev) => ({
      ...prev,
      full_name: pat.full_name || '',
      patient_id: pat.patient_id || '',
      dob: pat.dob || '',
      age: pat.age !== null && pat.age !== undefined ? String(pat.age) : '',
      gender: pat.gender || 'Male',
      blood_group: pat.blood_group || 'O+',
      contact_phone: pat.contact_phone || '',
      email: pat.email || '',
      address: pat.address || '',
      doctor_id: pat.doctor_id || prev.doctor_id || doctors[0]?.id || '',
      clinical_notes: '',
    }));
    setPatientSearchTerm('');
    setPatientSearchResults([]);
  };

  const handleOpenAdmitModal = () => {
    setIsRepeatingPatient(false);
    setSelectedExistingPatient(null);
    setPatientSearchTerm('');
    setPatientSearchResults([]);
    setAdmitForm({
      ...initialAdmitForm,
      doctor_id: doctors[0]?.id || '',
    });
    setIsAdmitModalOpen(true);
  };

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const inFlightReceptionLoadRef = useRef(null);

  const loadReceptionData = async (silent = false) => {
    if (inFlightReceptionLoadRef.current) {
      return inFlightReceptionLoadRef.current;
    }
    const runLoad = async () => {
    if (!silent) setIsLoading(true);
    setIsRefreshing(true);
    try {
      const headers = token ? { Authorization: `Bearer ${token}` } : {};

      const docRes = await fetch(`${API_BASE}/api/v1/reception/doctors/available`, { headers });
      let docData = [];
      if (docRes.ok) {
        docData = await docRes.json();
      }

      const admRes = await fetch(`${API_BASE}/api/v1/reception/admissions`, { headers });
      let admData = [];
      if (admRes.ok) {
        admData = await admRes.json();
      }

      // Filter out any patients that have been removed from the active queue
      const activeAdmissions = Array.isArray(admData)
        ? admData.filter((p) => (p.admission_status || '').toUpperCase() !== 'REMOVED_FROM_QUEUE')
        : [];

      const mappedDoctors = docData.map((d, idx) => ({
        ...d,
        room: d.room || d.consultation_room || `Room ${101 + idx}`,
        dept: d.department || d.specialty || 'General Practice',
      }));

      setDoctors(mappedDoctors);
      setAdmissions(activeAdmissions);

      if (mappedDoctors.length > 0 && !admitForm.doctor_id) {
        let preferredId = '';
        try {
          const qp = JSON.parse(localStorage.getItem('medai_admin_queue_policy') || '{}');
          if (qp.defaultDoctorId && mappedDoctors.some((d) => d.id === qp.defaultDoctorId)) {
            preferredId = qp.defaultDoctorId;
          }
        } catch { }
        const defaultDoc = (preferredId && mappedDoctors.find((d) => d.id === preferredId))
          || mappedDoctors.find((d) => d.availability_status === 'available')
          || mappedDoctors[0];
        setAdmitForm((prev) => ({ ...prev, doctor_id: defaultDoc.id }));
      }
    } catch (err) {
      console.error('Failed to load reception data:', err);
      showToast('Could not sync queue with server.', 'error');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
    };
    inFlightReceptionLoadRef.current = runLoad().finally(() => {
      setTimeout(() => {
        inFlightReceptionLoadRef.current = null;
      }, 300);
    });
    return inFlightReceptionLoadRef.current;
  };

  const fetchQueueStatus = async () => {
    if (!token) return;
    try {
      const resp = await fetch(`${API_BASE}/api/v1/reception/queue-status`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (resp.ok) {
        const data = await resp.json();
        setQueueStatus(data);
      }
    } catch {}
  };

  useEffect(() => {
    loadReceptionData();
    fetchQueueStatus();
    const handleSync = () => {
      loadReceptionData(true);
      fetchQueueStatus();
    };
    const handlePatientCalled = (e) => {
      if (e.detail) {
        setActiveCallAnnouncement(e.detail);
      }
    };
    window.addEventListener('medai_queue_updated', handleSync);
    window.addEventListener('medai_prescription_updated', handleSync);
    window.addEventListener('medai_operating_hours_updated', fetchQueueStatus);
    window.addEventListener('medai_patient_called', handlePatientCalled);
    window.addEventListener('storage', handleSync);
    const interval = setInterval(() => {
      loadReceptionData(true);
      fetchQueueStatus();
    }, 30000);
    return () => {
      window.removeEventListener('medai_queue_updated', handleSync);
      window.removeEventListener('medai_prescription_updated', handleSync);
      window.removeEventListener('medai_operating_hours_updated', fetchQueueStatus);
      window.removeEventListener('medai_patient_called', handlePatientCalled);
      window.removeEventListener('storage', handleSync);
      clearInterval(interval);
    };
  }, [token]);

  useEffect(() => {
    if (!activeCallAnnouncement) return;
    const t = setTimeout(() => setActiveCallAnnouncement(null), 8000);
    return () => clearTimeout(t);
  }, [activeCallAnnouncement]);

  const handlePrintPrescription = async (patient) => {
    const patId = patient.patient_id || patient.id;
    let rxList = getPatientPrescriptions(patId);
    if (!rxList || rxList.length === 0) {
      try {
        const resp = await fetch(`${API_BASE}/api/v1/patients/${encodeURIComponent(patId)}/prescriptions`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (resp.ok) {
          rxList = await resp.json();
        }
      } catch (err) {
        console.warn('Prescription fetch error:', err);
      }
    }

    if (rxList && rxList.length > 0) {
      setPrintPatient(patient);
      setSelectedPrescriptionForPrint(rxList[0]);
      setIsPrintModalOpen(true);
    } else {
      showToast('No signed prescription found for this patient yet.', 'error');
    }
  };

  const doctorMap = useMemo(() => {
    const map = {};
    doctors.forEach((d) => {
      map[d.id] = d;
    });
    return map;
  }, [doctors]);

  const handleNavigateToPatientProfile = (patient) => {
    if (!patient) return;
    const patId = patient.patient_id || patient.id || patient.patientId;
    const patName = patient.full_name || patient.patientName || 'Patient';
    const doc = patient.doctor_id ? doctorMap[patient.doctor_id] : null;

    const targetPatient = {
      ...patient,
      id: patId,
      patient_id: patId,
      patientId: patId,
      full_name: patName,
      patientName: patName,
      age: patient.age ? parseInt(patient.age, 10) : null,
      gender: patient.gender || '',
      blood_group: patient.blood_group || null,
      contact_phone: patient.contact_phone || '',
      email: patient.email || '',
      clinical_notes: patient.clinical_notes || patient.reason || 'Outpatient intake admission',
      reason: patient.clinical_notes || patient.reason || 'Outpatient intake admission',
      department: patient.department || doc?.department || doc?.specialty || 'radiology',
      doctorId: patient.doctor_id || patient.doctorId || doc?.id || '',
      doctorName: patient.doctorName || doc?.full_name || 'Attending Physician',
      modality: patient.modality || 'X-Ray',
      scans: patient.scans || [],
      total_scans: patient.total_scans || (patient.scans ? patient.scans.length : 0),
    };

    if (onOpenPatientProfile) {
      onOpenPatientProfile(targetPatient);
    } else if (onNavigate) {
      onNavigate('patients', {
        patient: targetPatient,
        patientId: patId,
      });
    }
  };

  const handleOpenPatientDrawer = (patient) => {
    if (!patient) return;
    const patId = patient.patient_id || patient.id || patient.patientId;
    const patName = patient.full_name || patient.patientName || 'Patient';
    const doc = patient.doctor_id ? doctorMap[patient.doctor_id] : null;

    const targetPatient = {
      ...patient,
      id: patId,
      patient_id: patId,
      patientId: patId,
      full_name: patName,
      patientName: patName,
      age: patient.age ? parseInt(patient.age, 10) : null,
      gender: patient.gender || '',
      blood_group: patient.blood_group || null,
      contact_phone: patient.contact_phone || '',
      email: patient.email || '',
      clinical_notes: patient.clinical_notes || patient.reason || 'Outpatient intake admission',
      reason: patient.clinical_notes || patient.reason || 'Outpatient intake admission',
      department: patient.department || doc?.department || doc?.specialty || 'radiology',
      doctorId: patient.doctor_id || patient.doctorId || doc?.id || '',
      doctorName: patient.doctorName || doc?.full_name || 'Attending Physician',
      modality: patient.modality || 'X-Ray',
      scans: patient.scans || [],
      total_scans: patient.total_scans || (patient.scans ? patient.scans.length : 0),
    };

    setSelectedPatientForDrawer(targetPatient);
    setIsPatientDrawerOpen(true);
  };

  const getUrgency = (patient) => {
    const notes = (patient.clinical_notes || '').toUpperCase();
    if (notes.includes('STAT') || notes.includes('EMERGENCY') || notes.includes('TRAUMA')) {
      return 'STAT';
    }
    if (notes.includes('PRIORITY') || notes.includes('URGENT') || notes.includes('ACUTE')) {
      return 'PRIORITY';
    }
    return 'ROUTINE';
  };

  // Safe UTC date parser: ensures UTC alignment even if backend omits trailing 'Z'
  const parseDateToUtc = (dateStr) => {
    if (!dateStr) return null;
    try {
      const str = String(dateStr).trim();
      const normalized = str.endsWith('Z') || /[+-]\d{2}:?\d{2}$/.test(str)
        ? str
        : `${str.replace(' ', 'T')}Z`;
      const d = new Date(normalized);
      return isNaN(d.getTime()) ? null : d;
    } catch {
      return null;
    }
  };

  // Get date string (YYYY-MM-DD) for patient intake/admission record
  const getAdmissionDateString = (patient) => {
    if (!patient) return '';
    // Active admission date takes priority so returning patients admitted today correctly list in today's queue
    const raw =
      patient.admitted_at ||
      patient.scheduledDate ||
      patient.date ||
      patient.scheduled_date ||
      patient.created_at;
    if (!raw) return '';
    if (typeof raw === 'string') {
      const trimmed = raw.trim();
      const match = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
      if (match) {
        return match[1];
      }
      const d = parseDateToUtc(trimmed) || new Date(trimmed.replace(' ', 'T'));
      if (d && !isNaN(d.getTime())) {
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
      }
    }
    const d = new Date(raw);
    if (d && !isNaN(d.getTime())) {
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    }
    return '';
  };

  // Wait time calculator: computes exact elapsed or consultation duration in minutes
  const getWaitMinutes = (patient) => {
    if (!patient) return 0;
    const rawDate = patient.admitted_at || patient.created_at;
    const admitted = parseDateToUtc(rawDate);
    if (!admitted) return 0;

    const st = (patient.admission_status || '').toUpperCase();
    // For completed patients, wait duration is fixed between intake and discharge
    if ((st === 'COMPLETED' || st === 'DIAGNOSED_RELEASED') && patient.released_at) {
      const released = parseDateToUtc(patient.released_at);
      if (released) {
        return Math.max(0, Math.floor((released.getTime() - admitted.getTime()) / 60000));
      }
    }

    const diffMs = currentTime.getTime() - admitted.getTime();
    return Math.max(0, Math.floor(diffMs / 60000));
  };

  // Human-readable format: "< 1m", "14m", "1h 12m"
  const formatWaitTime = (mins) => {
    if (mins <= 0) return '< 1m';
    if (mins < 60) return `${mins}m`;
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  };

  // Auto-mark patients as NO_SHOW when wait exceeds configured noShowGraceMinutes
  const graceMinutes = Number(receptionPrefs?.noShowGraceMinutes) || 15;
  const autoNoShowProcessedRef = useRef(new Set());

  useEffect(() => {
    if (!admissions || admissions.length === 0) return;

    const expiredPatients = admissions.filter((p) => {
      const st = (p.admission_status || 'ADMITTED').toUpperCase();
      if (!['ADMITTED', 'WAITING', 'CALLED'].includes(st)) return false;
      if (autoNoShowProcessedRef.current.has(p.patient_id)) return false;
      return getWaitMinutes(p) >= graceMinutes;
    });

    if (expiredPatients.length === 0) return;

    const token = localStorage.getItem('medai_auth_token');
    const headers = {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };

    expiredPatients.forEach(async (patient) => {
      autoNoShowProcessedRef.current.add(patient.patient_id);
      setAdmissions((prev) =>
        prev.map((p) =>
          p.patient_id === patient.patient_id ? { ...p, admission_status: 'NO_SHOW' } : p
        )
      );
      try {
        await fetch(`${API_BASE}/api/v1/reception/status`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ patient_id: patient.patient_id, status: 'NO_SHOW' }),
        });
        showToast(
          `Auto-marked ${patient.full_name} as No Show (${graceMinutes}m grace period exceeded).`
        );
      } catch {
        // Keep optimistic UI state; next refresh will reconcile if backend failed
      }
    });
  }, [admissions, graceMinutes, currentTime]);

  // Actions
  const handleUpdateDoctorStatus = async (doctorId, newStatus) => {
    try {
      const resp = await fetch(`${API_BASE}/api/v1/auth/doctors/${doctorId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: token ? `Bearer ${token}` : '',
        },
        body: JSON.stringify({ availability_status: newStatus }),
      });
      if (!resp.ok) throw new Error('Failed to update status');

      setDoctors((prev) =>
        prev.map((d) => (d.id === doctorId ? { ...d, availability_status: newStatus } : d))
      );
      const docName = doctorMap[doctorId]?.full_name || 'Physician';
      showToast(`${docName} status set to ${newStatus}.`);
    } catch (err) {
      console.error(err);
      showToast('Could not update physician status.', 'error');
    }
  };

  const handleCallPatient = async (patient) => {
    const doc = patient.doctor_id ? doctorMap[patient.doctor_id] : null;
    const room = doc?.room || doc?.consultation_room || 'Room 101';

    setActiveCallAnnouncement({
      patientName: patient.full_name,
      patientId: patient.patient_id,
      doctorName: doc?.full_name || 'Attending Physician',
      room: room,
    });

    try {
      await fetch(`${API_BASE}/api/v1/reception/status`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: token ? `Bearer ${token}` : '',
        },
        body: JSON.stringify({
          patient_id: patient.patient_id,
          admission_status: 'CALLED',
        }),
      });

      setAdmissions((prev) =>
        prev.map((p) =>
          p.patient_id === patient.patient_id ? { ...p, admission_status: 'CALLED' } : p
        )
      );
    } catch (err) {
      console.error('Status update failed:', err);
    }
  };

  const handleConfirmRemoveFromQueue = async () => {
    if (!patientToRemoveFromQueue) return;
    if (!canDeleteFromQueue) {
      showToast('Queue deletion is not permitted by hospital access policy.');
      setPatientToRemoveFromQueue(null);
      return;
    }
    setIsRemovingFromQueue(true);
    const patId = patientToRemoveFromQueue.patient_id || patientToRemoveFromQueue.id;
    const internalId = patientToRemoveFromQueue.id || patientToRemoveFromQueue.patient_id;
    const patName = patientToRemoveFromQueue.full_name || 'Patient';

    try {
      // 1. Remove from backend queue (preserves patient record in database)
      const res = await fetch(`${API_BASE}/api/v1/reception/queue/${encodeURIComponent(patId)}`, {
        method: 'DELETE',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        // Fallback POST route in case DELETE is blocked
        await fetch(`${API_BASE}/api/v1/reception/queue/${encodeURIComponent(patId)}/remove`, {
          method: 'POST',
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
      }
    } catch (err) {
      console.warn('Queue removal sync notice:', err);
    }

    // 2. Remove from local admissions state immediately
    setAdmissions((prev) =>
      prev.filter(
        (p) =>
          p.patient_id !== patId &&
          p.id !== patId &&
          p.patient_id !== internalId &&
          p.id !== internalId
      )
    );
    setActiveCallAnnouncement((prev) =>
      prev && (prev.patient_id === patId || prev.patient_id === internalId) ? null : prev
    );

    // 3. Remove from localStorage scheduled queue so doctor dashboard stays synced
    try {
      const keysToClean = [
        queueKey,
        'medai_today_scheduled_queue',
        currentDoctor?.hospital_id ? `medai_today_scheduled_queue_${currentDoctor.hospital_id}` : null,
      ].filter(Boolean);

      keysToClean.forEach((k) => {
        const queueRaw = localStorage.getItem(k);
        if (queueRaw) {
          const parsed = JSON.parse(queueRaw);
          if (Array.isArray(parsed)) {
            const updated = parsed.filter(
              (p) =>
                (p.id || p.patientId || p.patient_id) !== patId &&
                (p.id || p.patientId || p.patient_id) !== internalId
            );
            localStorage.setItem(k, JSON.stringify(updated));
          }
        }
      });
    } catch (_) { }

    // 4. Close active call banner if this patient was being called
    if (
      activeCallAnnouncement?.patientId === patId ||
      activeCallAnnouncement?.patientId === internalId
    ) {
      setActiveCallAnnouncement(null);
    }

    // 5. Close confirmation modal & show toast
    setIsRemovingFromQueue(false);
    setPatientToRemoveFromQueue(null);
    showToast(`Removed ${patName} from queue. Record preserved in database.`);

    // 6. Dispatch sync events
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('medai_queue_updated'));
      window.dispatchEvent(new CustomEvent('medai_patient_registered'));
      window.dispatchEvent(new Event('storage'));
    }
  };

  const handleUpdatePatientStatus = async (patientId, newStatus) => {
    try {
      const resp = await fetch(`${API_BASE}/api/v1/reception/status`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: token ? `Bearer ${token}` : '',
        },
        body: JSON.stringify({
          patient_id: patientId,
          admission_status: newStatus,
        }),
      });
      if (!resp.ok) throw new Error('Status update failed');

      setAdmissions((prev) =>
        prev.map((p) => (p.patient_id === patientId ? { ...p, admission_status: newStatus } : p))
      );

      if (activeCallAnnouncement?.patientId === patientId && newStatus !== 'CALLED') {
        setActiveCallAnnouncement(null);
      }
    } catch (err) {
      console.error(err);
      showToast('Failed to update status.', 'error');
    }
  };

  const handleToggleUrgency = async (patient) => {
    const current = getUrgency(patient);
    const newUrgency = current === 'STAT' ? 'ROUTINE' : 'STAT';
    const cleanNotes = (patient.clinical_notes || '').replace(/^(STAT:\s*|PRIORITY:\s*)/i, '');
    const updatedNotes = newUrgency === 'STAT' ? `STAT: ${cleanNotes}` : cleanNotes;

    try {
      await fetch(`${API_BASE}/api/v1/reception/status`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: token ? `Bearer ${token}` : '',
        },
        body: JSON.stringify({
          patient_id: patient.patient_id,
          admission_status: patient.admission_status || 'ADMITTED',
          clinical_notes: updatedNotes,
        }),
      });

      setAdmissions((prev) =>
        prev.map((p) =>
          p.patient_id === patient.patient_id ? { ...p, clinical_notes: updatedNotes } : p
        )
      );
    } catch (err) {
      console.error(err);
      showToast('Could not toggle urgency.', 'error');
    }
  };

  const handleSubmitAdmit = async (e, openProfileAfter = false) => {
    if (e && e.preventDefault) e.preventDefault();
    if (queueStatus && queueStatus.is_open === false) {
      showToast(queueStatus.message || 'Queue is currently closed after operating hours.', 'error');
      return;
    }
    if (!admitForm.full_name.trim()) {
      showToast('Please enter patient name.', 'error');
      return;
    }
    const phoneDigits = admitForm.contact_phone.replace(/\D/g, '');
    if (phoneDigits.length < 7) {
      setAdmitPhoneError('Phone number must be at least 7 digits.');
      showToast('Phone number must be at least 7 digits.', 'error');
      return;
    }
    setAdmitPhoneError('');
    if (duplicatePhonePatient && !isRepeatingPatient) {
      showToast(`Phone already belongs to ${duplicatePhonePatient.full_name}. Open that record instead of creating a second one.`, 'error');
      return;
    }

    setSubmittingMode(openProfileAfter ? 'scans' : 'register');
    try {
      const vitalsSummary = [
        admitForm.bp_systolic ? `BP: ${admitForm.bp_systolic}/${admitForm.bp_diastolic || 80} mmHg` : null,
        admitForm.heart_rate ? `HR: ${admitForm.heart_rate} bpm` : null,
        admitForm.temperature ? `Temp: ${admitForm.temperature} °F` : null,
        admitForm.spo2 ? `SpO2: ${admitForm.spo2}%` : null,
        admitForm.height_cm ? `Ht: ${admitForm.height_cm} cm` : null,
        admitForm.weight_kg ? `Wt: ${admitForm.weight_kg} kg` : null,
        calculatedBMI ? `BMI: ${calculatedBMI.bmi} (${calculatedBMI.category})` : null,
      ].filter(Boolean).join(', ');

      const allergiesSummary = admitForm.allergies.length > 0 ? `Allergies: ${admitForm.allergies.join(', ')}` : null;
      const emergencySummary = admitForm.emergency_contact_name ? `Emergency: ${admitForm.emergency_contact_name} (${admitForm.emergency_contact_relationship} - ${admitForm.emergency_contact_phone})` : null;

      const fullClinicalNotes = [
        admitForm.urgency !== 'ROUTINE' ? `[${admitForm.urgency}]` : null,
        admitForm.visit_type ? `[Type: ${admitForm.visit_type}]` : null,
        admitForm.clinical_notes || 'Admission consult',
        vitalsSummary ? `[Vitals: ${vitalsSummary}]` : null,
        allergiesSummary ? `[${allergiesSummary}]` : null,
        emergencySummary ? `[${emergencySummary}]` : null,
      ].filter(Boolean).join(' | ');

      const formData = new FormData();
      formData.append('full_name', admitForm.full_name.trim());
      if (admitForm.patient_id.trim()) formData.append('patient_id', admitForm.patient_id.trim());
      formData.append('is_repeating', isRepeatingPatient ? 'true' : 'false');
      if (admitForm.age) formData.append('age', admitForm.age);
      if (admitForm.dob) formData.append('dob', admitForm.dob);
      formData.append('gender', admitForm.gender || 'Male');
      formData.append('blood_group', admitForm.blood_group || 'O+');
      formData.append('contact_phone', admitForm.contact_phone.trim());
      if (admitForm.email) formData.append('email', admitForm.email.trim());
      if (emergencySummary) formData.append('emergency_contact', emergencySummary);
      formData.append('clinical_notes', fullClinicalNotes);
      if (admitForm.doctor_id) formData.append('doctor_id', admitForm.doctor_id);

      const resp = await fetch(`${API_BASE}/api/v1/reception/admit`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: formData,
      });

      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        throw new Error(err.detail || 'Failed to register patient.');
      }

      const data = await resp.json().catch(() => ({}));

      // Synchronize newly admitted patient directly to today's queue
      const admittedPat = data?.patient || {};
      const newPatientId = admittedPat.patient_id || admitForm.patient_id.trim() || `PT-${Date.now().toString().slice(-4)}`;
      const assignedDoc = doctors.find((d) => d.id === admitForm.doctor_id) || doctors[0];
      const now = new Date();
      const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

      const isRepeat = isRepeatingPatient || Boolean(admittedPat.is_repeating);
      const priorCount = selectedExistingPatient?.prescriptions?.length || (isRepeat ? 1 : 0);

      const newQueueItem = {
        id: newPatientId,
        patientId: newPatientId,
        patient_id: newPatientId,
        hospital_id: currentDoctor?.hospital_id || null,
        time: timeStr,
        scheduledDate: selectedDate && selectedDate !== 'ALL' ? selectedDate : getTodayDateString(),
        date: selectedDate && selectedDate !== 'ALL' ? selectedDate : getTodayDateString(),
        admitted_at: new Date().toISOString(),
        patientName: admitForm.full_name.trim(),
        full_name: admitForm.full_name.trim(),
        age: admitForm.age ? parseInt(admitForm.age, 10) : null,
        dob: admitForm.dob || null,
        gender: admitForm.gender || 'Male',
        blood_group: admitForm.blood_group || 'O+',
        contact_phone: admitForm.contact_phone.trim(),
        email: admitForm.email.trim(),
        address: admitForm.address.trim(),
        emergency_contact: emergencySummary,
        allergies: admitForm.allergies,
        vitals: {
          bp_systolic: admitForm.bp_systolic,
          bp_diastolic: admitForm.bp_diastolic,
          heart_rate: admitForm.heart_rate,
          temperature: admitForm.temperature,
          spo2: admitForm.spo2,
          height_cm: admitForm.height_cm,
          weight_kg: admitForm.weight_kg,
          bmi: calculatedBMI?.bmi || null,
          bmi_category: calculatedBMI?.category || null,
        },
        department: assignedDoc?.department || 'radiology',
        modality: 'X-Ray',
        status: 'Waiting',
        admission_status: 'ADMITTED',
        prescriptionReady: false,
        prescription: null,
        medications: [],
        reason: fullClinicalNotes,
        clinical_notes: fullClinicalNotes,
        findings: [
          isRepeat ? `Follow-up visit intake (#${priorCount + 1})` : 'Admission intake completed',
          'Awaiting doctor diagnosis'
        ],
        isUrgent: admitForm.urgency === 'STAT' || admitForm.urgency === 'PRIORITY',
        priorityLabel: admitForm.urgency.toLowerCase(),
        doctorName: assignedDoc?.full_name || 'Attending Physician',
        doctorId: assignedDoc?.id || admitForm.doctor_id,
        doctor_id: assignedDoc?.id || admitForm.doctor_id,
        isReturning: isRepeat,
        is_repeating: isRepeat,
        visit_number: isRepeat ? priorCount + 1 : 1,
        prior_visits_count: priorCount,
        scans: [],
        total_scans: 0,
      };

      try {
        const queueRaw = localStorage.getItem(queueKey);
        const queue = queueRaw ? JSON.parse(queueRaw) : [];
        const filtered = queue.filter((p) => (p.id || p.patientId || p.patient_id) !== newPatientId);
        filtered.push(newQueueItem);
        localStorage.setItem(queueKey, JSON.stringify(filtered));
        localStorage.setItem('medai_today_scheduled_queue', JSON.stringify(filtered));
      } catch (_) { }

      // Immediately register in local state for seamless zero-latency UI update
      setAdmissions((prev) => {
        const filtered = prev.filter((p) => p.patient_id !== newPatientId);
        return [newQueueItem, ...filtered];
      });

      // Broadcast events so Doctor Dashboard and Patient Registry update instantly
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('medai_patient_registered', { detail: newQueueItem }));
        window.dispatchEvent(new CustomEvent('medai_queue_updated'));
        window.dispatchEvent(new Event('storage'));
      }

      await loadReceptionData(true);

      setAdmitForm({
        ...initialAdmitForm,
        doctor_id: doctors[0]?.id || '',
      });
      setIsRepeatingPatient(false);
      setSelectedExistingPatient(null);
      setPatientSearchTerm('');
      setPatientSearchResults([]);
      setIsAdmitModalOpen(false);

      if (openProfileAfter) {
        showToast(`Registered ${admitForm.full_name} (${isRepeat ? 'Follow-Up' : 'New'}). Opening quick profile...`);
        handleOpenPatientDrawer(newQueueItem);
      } else {
        showToast(
          isRepeat
            ? `Registered ${admitForm.full_name} for follow-up consult (#${priorCount + 1}).`
            : `Registered new patient ${admitForm.full_name} with MRN ${newPatientId}. Added to queue.`
        );
      }
    } catch (err) {
      console.error(err);
      showToast(err.message || 'Registration failed.', 'error');
    } finally {
      setSubmittingMode(null);
    }
  };

  const handleConfirmReassign = async () => {
    if (!selectedPatientForReassign || !targetDoctorId) return;

    setIsReassigning(true);
    try {
      const resp = await fetch(`${API_BASE}/api/v1/reception/reassign`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: token ? `Bearer ${token}` : '',
        },
        body: JSON.stringify({
          patient_id: selectedPatientForReassign.patient_id,
          target_doctor_id: targetDoctorId,
        }),
      });

      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        throw new Error(err.detail || 'Failed to reassign doctor.');
      }

      const targetDoc = doctorMap[targetDoctorId];
      setAdmissions((prev) =>
        prev.map((p) =>
          p.patient_id === selectedPatientForReassign.patient_id
            ? { ...p, doctor_id: targetDoctorId, doctor: targetDoc }
            : p
        )
      );

      showToast(`Reassigned to ${targetDoc?.full_name || 'physician'}.`);
      setIsReassignModalOpen(false);
      setSelectedPatientForReassign(null);
    } catch (err) {
      console.error(err);
      showToast(err.message || 'Reassignment failed.', 'error');
    } finally {
      setIsReassigning(false);
    }
  };

  // Filter admissions by selected date (unless 'ALL' is chosen)
  const dateFilteredAdmissions = useMemo(() => {
    if (!selectedDate || selectedDate === 'ALL') {
      return admissions;
    }
    return (admissions || []).filter((p) => getAdmissionDateString(p) === selectedDate);
  }, [admissions, selectedDate]);

  // Activity counts per date for calendar dot indicators
  const admissionDateCounts = useMemo(() => {
    const counts = {};
    (admissions || []).forEach((p) => {
      if ((p.admission_status || '').toUpperCase() === 'REMOVED_FROM_QUEUE') return;
      const d = getAdmissionDateString(p);
      if (d) {
        counts[d] = (counts[d] || 0) + 1;
      }
    });
    return counts;
  }, [admissions]);

  // Telemetry Counts (computed from dateFilteredAdmissions)
  const telemetry = useMemo(() => {
    let waiting = 0;
    let inConsult = 0;
    let called = 0;
    let completed = 0;
    let noShow = 0;
    let stat = 0;
    let totalWaitMins = 0;
    let activeTotal = 0;

    dateFilteredAdmissions.forEach((p) => {
      const st = (p.admission_status || 'ADMITTED').toUpperCase();
      if (st === 'REMOVED_FROM_QUEUE') return;
      activeTotal++;

      const urgency = getUrgency(p);
      if (urgency === 'STAT') stat++;

      if (st === 'ADMITTED' || st === 'WAITING' || st === 'CALLED') {
        waiting++;
        totalWaitMins += getWaitMinutes(p);
      } else if (st === 'IN_CONSULTATION' || st === 'IN_DIAGNOSIS') {
        inConsult++;
      } else if (st === 'COMPLETED' || st === 'DIAGNOSED_RELEASED') {
        completed++;
      } else if (st === 'NO_SHOW') {
        noShow++;
      }
    });

    const avgWait = waiting > 0 ? Math.round(totalWaitMins / waiting) : 0;
    const availableDocs = doctors.filter((d) => d.availability_status === 'available').length;

    return {
      all: activeTotal,
      waiting,
      inConsult,
      completed,
      noShow,
      stat,
      avgWait,
      totalDoctors: doctors.length,
      availableDocs,
    };
  }, [dateFilteredAdmissions, doctors, currentTime]);

  // Filtered Queue
  const filteredQueue = useMemo(() => {
    let list = dateFilteredAdmissions.filter(
      (p) => (p.admission_status || '').toUpperCase() !== 'REMOVED_FROM_QUEUE'
    );

    if (selectedDoctorFilter !== 'ALL') {
      list = list.filter((p) => p.doctor_id === selectedDoctorFilter);
    }

    if (selectedStatusFilter === 'WAITING') {
      list = list.filter((p) => ['ADMITTED', 'WAITING', 'CALLED'].includes((p.admission_status || '').toUpperCase()));
    } else if (selectedStatusFilter === 'IN_CONSULTATION') {
      list = list.filter((p) => ['IN_CONSULTATION', 'IN_DIAGNOSIS'].includes((p.admission_status || '').toUpperCase()));
    } else if (selectedStatusFilter === 'COMPLETED') {
      list = list.filter((p) => ['COMPLETED', 'DIAGNOSED_RELEASED'].includes((p.admission_status || '').toUpperCase()));
    } else if (selectedStatusFilter === 'NO_SHOW') {
      list = list.filter((p) => (p.admission_status || '').toUpperCase() === 'NO_SHOW');
    } else if (selectedStatusFilter === 'STAT') {
      list = list.filter((p) => getUrgency(p) === 'STAT');
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter(
        (p) =>
          p.full_name?.toLowerCase().includes(q) ||
          p.patient_id?.toLowerCase().includes(q) ||
          p.contact_phone?.toLowerCase().includes(q)
      );
    }

    list.sort((a, b) => {
      const urgA = getUrgency(a) === 'STAT' ? 1 : 0;
      const urgB = getUrgency(b) === 'STAT' ? 1 : 0;
      if (urgA !== urgB) return urgB - urgA;

      const timeA = parseDateToUtc(a.admitted_at || a.created_at)?.getTime() || 0;
      const timeB = parseDateToUtc(b.admitted_at || b.created_at)?.getTime() || 0;
      return timeA - timeB;
    });

    return list;
  }, [dateFilteredAdmissions, selectedDoctorFilter, selectedStatusFilter, searchQuery]);

  const getDoctorDot = (status) => {
    switch (status) {
      case 'available':
        return 'bg-emerald-500';
      case 'in_consultation':
        return 'bg-indigo-500';
      case 'in_procedure':
        return 'bg-amber-500';
      case 'break':
        return 'bg-orange-400';
      default:
        return 'bg-slate-300';
    }
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-white overflow-y-auto font-sans antialiased text-slate-800">
      {/* Toast */}
      {notification && (
        <div className="fixed top-4 right-4 z-50 flex items-center gap-2 px-3.5 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium shadow-lg animate-in fade-in">
          {notification.type === 'error' ? (
            <AlertCircle className="w-3.5 h-3.5 text-rose-400" />
          ) : (
            <Check className="w-3.5 h-3.5 text-emerald-400" />
          )}
          <span>{notification.text}</span>
        </div>
      )}

      {/* ── 1. Minimal Clean Header ── */}
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-xs border-b border-slate-100 px-4 sm:px-6 py-3">
        <div className="flex items-center justify-between gap-4 max-w-[1600px] mx-auto">
          {/* Title & Dynamic Hospital Name */}
          <div>
            <h1 className="text-sm font-semibold text-slate-900 tracking-tight">
              Reception &amp; Queue
            </h1>
            <p className="text-[11px] font-medium text-slate-500">
              {displayedHospitalName}
            </p>
          </div>

          {/* Right Header: Queue Hours Status + Prominent High-Visibility Live Clock */}
          <div className="flex items-center gap-2.5">
            <span
              title={queueStatus.message || queueStatus.hours_label || ''}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                queueStatus.is_open
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-rose-50 text-rose-700 border-rose-200'
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${queueStatus.is_open ? 'bg-emerald-500' : 'bg-rose-500'}`} />
              {queueStatus.is_open ? 'Queue Open' : 'Queue Closed (After Hours)'}
            </span>
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-gray-800 font-light">
              <span className="text-xl sm:text-2xl font-light tracking-wider">
                {currentTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true })}
              </span>
            </div>
          </div>
        </div>
        {!queueStatus.is_open && (
          <div className="max-w-[1600px] mx-auto mt-2 px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
            <span>{queueStatus.message || 'Queue is currently closed after hospital operating hours. New patient admissions are paused.'}</span>
          </div>
        )}
      </header>

      {/* ── Active Call Announcement Floating Toast ── */}
      <AnimatePresence>
        {activeCallAnnouncement && (
          <motion.div
            initial={{ opacity: 0, y: 15, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 15, scale: 0.98 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            className="fixed bottom-5 right-5 z-50 bg-slate-900 text-white rounded-xl px-4 py-3 shadow-xl flex items-center justify-between gap-4 max-w-md border border-slate-800"
          >
            <div className="flex items-center gap-3">
              <Megaphone className="w-4 h-4 text-emerald-400 shrink-0" />
              <div className="text-xs">
                <span className="font-semibold text-white">
                  {activeCallAnnouncement.patientName}
                </span>
                <span className="text-slate-300 ml-1.5 block sm:inline">
                  → {activeCallAnnouncement.room ? `${activeCallAnnouncement.room} • ` : ''}{activeCallAnnouncement.doctorName}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs shrink-0">
              <button
                type="button"
                onClick={() => handleUpdatePatientStatus(activeCallAnnouncement.patientId, 'IN_CONSULTATION')}
                className="px-2.5 py-1 bg-white text-slate-900 font-semibold rounded hover:bg-slate-100 transition-colors cursor-pointer text-xs"
              >
                In Consultation
              </button>
              <button
                type="button"
                onClick={() => setActiveCallAnnouncement(null)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── 2. Main Outpatient Queue Canvas ── */}
      <div className="flex-1 max-w-[1600px] w-full mx-auto px-4 sm:px-6 py-4 flex flex-col">
        
        {/* ── Dedicated Controls Div: Left (Search Bar), Right (Date Filter + Physicians Filter + Refresh + Register Patient) ── */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 p-3 bg-white shadow-xs mb-4">
          {/* Left: Search Bar */}
          <div className="flex items-center gap-2.5 flex-1 max-w-xl">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                id="reception-queue-search"
                name="queueSearch"
                type="text"
                aria-label="Search patient, MRN, or phone"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search patient, MRN, phone..."
                className="w-full pl-9 pr-8 py-1.5 rounded-lg text-xs border border-slate-200 bg-slate-50/70 text-slate-800 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-slate-400 transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Right: Date Filter + Physicians Filter + Refresh */}
          <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap justify-end">
            {/* Custom Designed Calendar Date Filter */}
            <CustomCalendar
              selectedDate={selectedDate}
              onChange={setSelectedDate}
              dateCounts={admissionDateCounts}
              allowAllDates={true}
            />

            {/* Physicians Filter Dropdown */}
            <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 text-xs text-slate-700">
              <Stethoscope className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <select
                id="reception-doctor-filter"
                name="doctorFilter"
                aria-label="Filter by physician"
                value={selectedDoctorFilter}
                onChange={(e) => setSelectedDoctorFilter(e.target.value)}
                className="bg-transparent border-0 text-xs font-medium text-slate-700 cursor-pointer focus:outline-none py-1"
                title="Filter by physician"
              >
                <option value="ALL">All Physicians ({doctors.length})</option>
                {doctors.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.full_name} ({d.specialty || d.department || 'General'})
                  </option>
                ))}
              </select>
            </div>

            {/* Refresh */}
            <button
              type="button"
              onClick={() => loadReceptionData(false)}
              disabled={isRefreshing}
              title="Refresh queue"
              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer border border-slate-200 disabled:opacity-50 shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-slate-900' : ''}`} />
            </button>

            {/* Right: Quick-Access 'Register Patient' Button */}
            <motion.button
              type="button"
              whileHover={{ scale: 1.01 }}
              whileTap={{ scale: 0.98 }}
              onClick={handleOpenAdmitModal}
              style={{ backgroundColor: activeTheme.primary }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-white shadow-xs hover:brightness-105 transition-all cursor-pointer shrink-0"
              title="Register new or returning patient"
            >
              <UserPlus className="w-4 h-4" />
              <span>Register Patient</span>
            </motion.button>
          </div>
        </div>

        {/* Status Filter Tabs (Minimal Soft Pills) */}
        <div className="flex items-center flex-wrap gap-1 pb-3 border-b border-slate-100">
          {[
            { id: 'ALL', label: 'All', count: telemetry.all ?? admissions.length },
            { id: 'WAITING', label: 'Waiting', count: telemetry.waiting },
            { id: 'IN_CONSULTATION', label: 'In Consultation', count: telemetry.inConsult },
            { id: 'COMPLETED', label: 'Completed', count: telemetry.completed },
            { id: 'NO_SHOW', label: 'No Show', count: telemetry.noShow },
            { id: 'STAT', label: 'STAT', count: telemetry.stat },
          ].map((tab) => {
            const isActive = selectedStatusFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSelectedStatusFilter(tab.id)}
                style={isActive ? { backgroundColor: activeTheme.primary, color: '#ffffff' } : {}}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer flex items-center gap-1.5 ${
                  isActive
                    ? 'shadow-xs'
                    : 'text-slate-500 hover:text-slate-800 hover:bg-slate-50'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  style={isActive ? { backgroundColor: 'rgba(255, 255, 255, 0.25)', color: '#ffffff' } : {}}
                  className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                    isActive ? '' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Flat Minimal Table */}
        <div className="overflow-x-auto min-h-[300px] flex-1">
          {isLoading ? (
            <div className="py-24 flex flex-col items-center justify-center gap-2 text-slate-400">
              <RefreshCw className="w-5 h-5 animate-spin text-slate-600" />
              <span className="text-xs">Updating queue...</span>
            </div>
          ) : filteredQueue.length === 0 ? (
            <div className="py-20 flex flex-col items-center justify-center text-center">
              <p className="text-xs text-slate-400">
                {selectedStatusFilter !== 'ALL' || selectedDoctorFilter !== 'ALL' || searchQuery.trim() !== ''
                  ? 'No patients match the current filter.'
                  : 'No patients in the queue for this date.'}
              </p>
              {(selectedStatusFilter !== 'ALL' || selectedDoctorFilter !== 'ALL' || searchQuery.trim() !== '') && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedStatusFilter('ALL');
                    setSelectedDoctorFilter('ALL');
                    setSearchQuery('');
                  }}
                  style={{ color: activeTheme.accent || activeTheme.primary }}
                  className="mt-2 text-xs font-medium hover:underline cursor-pointer"
                >
                  Reset filters
                </button>
              )}
            </div>
          ) : (
            <table className="w-full text-left text-xs border-collapse">
              <thead className="sticky top-0 z-10 bg-white/95 backdrop-blur-xs border-b border-slate-100 shadow-xs">
                <tr className="text-slate-400 text-[11px] font-medium tracking-wide">
                  <th className="py-3 px-3">
                    <span>Patient</span>
                    <span className="font-normal text-[10.5px] ml-1.5 hidden sm:inline" style={{ color: activeTheme.accent || activeTheme.primary }}>(Click row for quick profile &amp; scans)</span>
                  </th>
                  <th className="py-3 px-3">Triage</th>
                  <th className="py-3 px-3">Attending Physician</th>
                  <th className="py-3 px-3">Wait Time</th>
                  <th className="py-3 px-3">Queue Status</th>
                  <th className="py-3 px-3 text-right">Desk Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredQueue.map((patient) => {
                  const urgency = getUrgency(patient);
                  const allergyNames = parseAllergyList(patient);
                  const waitMins = getWaitMinutes(patient);
                  const intakeDate = parseDateToUtc(patient.admitted_at || patient.created_at);
                  const doc = patient.doctor_id ? doctorMap[patient.doctor_id] : null;
                  const statusVal = (patient.admission_status || 'ADMITTED').toUpperCase();

                  return (
                    <tr
                      key={patient.id || patient.patient_id}
                      onClick={() => handleOpenPatientDrawer(patient)}
                      title="Click row to open quick profile preview and manage scans"
                      className={`group transition-colors cursor-pointer ${urgency === 'STAT'
                          ? 'bg-rose-50/50 hover:bg-rose-50/80 border-l-2 border-l-rose-500'
                          : statusVal === 'COMPLETED'
                            ? 'bg-emerald-50/25 hover:bg-emerald-50/50'
                            : 'hover:bg-slate-50/80'
                        }`}
                    >
                      {/* Patient Details */}
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-2.5">
                          <div className="w-7 h-7 rounded-full bg-slate-100 text-slate-700 font-semibold text-[10px] flex items-center justify-center shrink-0 group-hover:bg-slate-200 transition-colors">
                            {patient.full_name?.split(' ').map((n) => n[0]).slice(0, 2).join('') || 'PT'}
                          </div>
                          <div className="min-w-0">
                            <div className="font-medium text-slate-800 transition-colors truncate flex items-center gap-1.5">
                              <span>{patient.full_name}</span>
                              <span
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleOpenPatientDrawer(patient);
                                }}
                                style={{ backgroundColor: activeTheme.softBg, color: activeTheme.primary }}
                                className="opacity-0 group-hover:opacity-100 text-[10px] font-medium px-1.5 py-0.5 rounded inline-flex items-center gap-0.5 transition-opacity cursor-pointer hover:brightness-95"
                                title="Open quick profile preview"
                              >
                                <span>Profile &amp; Scans</span>
                                <ExternalLink className="w-2.5 h-2.5" />
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-400 flex items-center gap-1.5 flex-wrap">
                              <span className="font-mono text-slate-600 font-medium">{patient.patient_id}</span>
                              <span>•</span>
                              {patient.is_repeating || patient.prior_visits_count > 0 || (patient.visit_number && patient.visit_number > 1) ? (
                                <span className="text-[10px] font-medium text-emerald-700 bg-emerald-50 px-1.5 py-0.2 rounded inline-flex items-center gap-1">
                                  <RefreshCw className="w-2.5 h-2.5" />
                                  <span>Follow-up {patient.visit_number ? `#${patient.visit_number}` : ''}</span>
                                </span>
                              ) : (
                                <span
                                  style={{ backgroundColor: activeTheme.softBg, color: activeTheme.primary }}
                                  className="text-[10px] font-medium px-1.5 py-0.2 rounded inline-flex items-center gap-1"
                                >
                                  <span>New Patient</span>
                                </span>
                              )}
                              <span>•</span>
                              <span>{patient.age ? `${patient.age}y` : 'Age N/A'}</span>
                              <span>•</span>
                              <span>{patient.gender || 'Unknown'}</span>
                              {patient.blood_group ? (
                                <>
                                  <span>•</span>
                                  <span className="font-medium text-rose-600">{patient.blood_group}</span>
                                </>
                              ) : null}
                              {allergyNames.length > 0 && (
                                <>
                                  <span>•</span>
                                  <span className="font-semibold text-[#AD1F1F]">Allergies: {allergyNames.join(', ')}</span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Triage Urgency */}
                      <td className="py-3 px-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleToggleUrgency(patient);
                          }}
                          title="Click to toggle STAT urgency"
                          className="cursor-pointer"
                        >
                          {urgency === 'STAT' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-rose-100 text-rose-800">
                              <span className="w-1.5 h-1.5 rounded-full bg-rose-600 animate-pulse" />
                              STAT
                            </span>
                          ) : urgency === 'PRIORITY' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-amber-50 text-amber-700">
                              <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                              Priority
                            </span>
                          ) : (
                            <span className="text-[11px] text-slate-500 bg-slate-100 px-2 py-0.5 rounded font-medium">
                              Routine
                            </span>
                          )}
                        </button>
                      </td>

                      {/* Attending Physician */}
                      <td className="py-3 px-3">
                        {doc ? (
                          <div>
                            <div className="text-slate-800 font-medium">{doc.full_name}</div>
                            <div className="text-[11px] text-slate-400">
                              {doc.room ? `${doc.room} • ` : ''}{doc.specialty || doc.department}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400 italic">Unassigned</span>
                        )}
                      </td>

                      {/* Wait Time */}
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div
                          title={`No-Show grace threshold: ${graceMinutes}m`}
                          className={`font-mono text-xs ${
                            waitMins >= graceMinutes
                              ? 'text-rose-600 font-semibold'
                              : waitMins >= Math.floor(graceMinutes * 0.7)
                                ? 'text-amber-600 font-medium'
                                : 'text-slate-700'
                          }`}
                        >
                          {formatWaitTime(waitMins)}
                        </div>
                        {intakeDate && (
                          <div className="text-[10px] text-slate-400">
                            {intakeDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </div>
                        )}
                      </td>

                      {/* Status Dropdown */}
                      <td className="py-3 px-3 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        <select
                          aria-label={`Status for ${patient.full_name}`}
                          name={`status_${patient.patient_id}`}
                          value={['COMPLETED', 'DIAGNOSED_RELEASED'].includes(statusVal) ? 'COMPLETED' : statusVal}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => handleUpdatePatientStatus(patient.patient_id, e.target.value)}
                          className="text-[11px] font-medium px-2 py-1 rounded border border-slate-200 bg-white text-slate-700 cursor-pointer focus:outline-none focus:border-slate-400"
                        >
                          <option value="ADMITTED">Waiting</option>
                          <option value="CALLED">Called</option>
                          <option value="IN_CONSULTATION">In Consultation</option>
                          <option value="COMPLETED">Completed</option>
                          <option value="DIAGNOSED_RELEASED">Completed (Released)</option>
                          <option value="NO_SHOW">No Show</option>
                        </select>
                      </td>

                      {/* Desk Actions */}
                      <td className="py-3 px-3 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-end gap-1">
                          {/* Add Scans / Open Profile Button */}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleOpenPatientDrawer(patient);
                            }}
                            style={{ backgroundColor: activeTheme.softBg, color: activeTheme.primary }}
                            title="Quick Profile Preview & Attach Scans"
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer mr-1 hover:brightness-95"
                          >
                            <ScanLine className="w-3.5 h-3.5" />
                            <span>Add Scans</span>
                          </button>

                          {statusVal === 'COMPLETED' && (!canAccess || canAccess('discharge_summary_print')) ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handlePrintPrescription(patient);
                              }}
                              title="Print signed prescription slip"
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-md transition-colors cursor-pointer mr-1"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              <span>Print Slip</span>
                            </button>
                          ) : null}

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedPatientForToken(patient);
                              setIsTokenModalOpen(true);
                            }}
                            title="Print Visit Token Slip"
                            className="p-1.5 rounded text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleCallPatient(patient);
                            }}
                            style={{ color: activeTheme.primary }}
                            title="Call Patient"
                            className="p-1.5 rounded hover:bg-slate-100 transition-colors cursor-pointer"
                          >
                            <Megaphone className="w-3.5 h-3.5" />
                          </button>

                          {(!canAccess || canAccess('patient_queue_reassignment')) && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedPatientForReassign(patient);
                                setTargetDoctorId(patient.doctor_id || doctors[0]?.id || '');
                                setIsReassignModalOpen(true);
                              }}
                              title="Reassign Doctor"
                              className="p-1.5 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                            >
                              <ArrowRightLeft className="w-3.5 h-3.5" />
                            </button>
                          )}

                          {canDeleteFromQueue && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setPatientToRemoveFromQueue(patient);
                              }}
                              title="Remove from queue"
                              className="p-1.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* ── MODAL 1: Outpatient Intake Modal with Framer Motion ── */}
      <AnimatePresence>
        {isAdmitModalOpen && (
          <motion.div
            key="admit-modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-2xs"
          >
            <motion.div
              key="admit-modal-card"
              initial={{ opacity: 0, scale: 0.95, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 8 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              className="bg-white rounded-xl max-w-xl w-full p-5 shadow-xl border border-[#DCE2EA] space-y-4 max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between pb-2.5 border-b border-[#F1F5F9]">
                <div>
                  <h3 className="text-sm font-bold text-[#16233B]">Register Patient</h3>
                  <p className="text-[11px] text-[#637188]">Check-in and assign to doctor queue</p>
                </div>
                <button
                  type="button"
                  aria-label="Close Register Patient modal"
                  onClick={handleCloseAdmitModal}
                  className="text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* ── Segmented Control: New vs Repeating Patient ── */}
              <div className="flex items-center p-1 bg-[#F1F5F9] rounded-lg border border-[#E2E8F0]">
                <button
                  type="button"
                  onClick={() => {
                    setIsRepeatingPatient(false);
                    setSelectedExistingPatient(null);
                    setPatientSearchTerm('');
                    setPatientSearchResults([]);
                    setAdmitForm((prev) => ({
                      ...prev,
                      patient_id: '',
                      full_name: '',
                      age: '',
                      gender: 'Male',
                      blood_group: 'O+',
                      contact_phone: '',
                      email: '',
                      clinical_notes: '',
                    }));
                  }}
                  className={`flex-1 py-1.5 text-xs font-semibold rounded-md flex items-center justify-center gap-1.5 transition-all cursor-pointer ${!isRepeatingPatient
                      ? 'bg-white text-[#16233B] shadow-xs'
                      : 'text-[#637188] hover:text-[#16233B]'
                    }`}
                >
                  <UserPlus className="w-3.5 h-3.5" style={{ color: activeTheme?.accent || '#246BFD' }} />
                  <span>New Patient</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsRepeatingPatient(true);
                  }}
                  className={`flex-1 py-1.5 text-xs font-semibold rounded-md flex items-center justify-center gap-1.5 transition-all cursor-pointer ${isRepeatingPatient
                      ? 'bg-white text-emerald-800 shadow-xs'
                      : 'text-[#637188] hover:text-[#16233B]'
                    }`}
                >
                  <History className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Repeating Patient (Follow-up)</span>
                </button>
              </div>

              <form onSubmit={(e) => handleSubmitAdmit(e, false)} className="space-y-3">
                {/* ── REPEATING PATIENT MODE ── */}
                {isRepeatingPatient ? (
                  <div>
                    {!selectedExistingPatient ? (
                      <div className="relative">
                        <label htmlFor="search-existing-patient" className="block text-[11px] font-semibold text-[#16233B] mb-1">
                          Search Existing Patient Record *
                        </label>
                        <div className="relative">
                          <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-2.5 top-2.5" />
                          <input
                            id="search-existing-patient"
                            type="text"
                            value={patientSearchTerm}
                            onChange={(e) => setPatientSearchTerm(e.target.value)}
                            placeholder="Type patient name, MRN (e.g. PT-1001), or phone..."
                            autoFocus
                            className="w-full pl-8 pr-7 py-1.5 text-xs rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] text-[#16233B] focus:bg-white focus:outline-none focus:border-emerald-600"
                          />
                          {isSearchingPatients && (
                            <RefreshCw className="w-3 h-3 text-[#94A3B8] animate-spin absolute right-2.5 top-2.5" />
                          )}
                        </div>

                        {/* Search Results Dropdown */}
                        {patientSearchResults.length > 0 && (
                          <div className="mt-1.5 border border-[#DCE2EA] rounded-lg bg-white shadow-lg max-h-48 overflow-y-auto divide-y divide-[#F1F5F9] z-20 relative">
                            {patientSearchResults.map((pat) => (
                              <button
                                key={pat.patient_id}
                                type="button"
                                onClick={() => handleSelectExistingPatient(pat)}
                                className="w-full px-3 py-2 text-left hover:bg-emerald-50/70 transition-colors flex items-center justify-between gap-2 cursor-pointer"
                              >
                                <div>
                                  <div className="text-xs font-semibold text-[#16233B] flex items-center gap-1.5">
                                    <span>{pat.full_name}</span>
                                    <span className="font-mono text-[10.5px] px-1.5 py-0.2 rounded font-normal" style={{ color: activeTheme?.accent || '#246BFD', backgroundColor: activeTheme?.softBg || '#E7EEFE' }}>
                                      {pat.patient_id}
                                    </span>
                                  </div>
                                  <div className="text-[10.5px] text-[#637188] flex items-center gap-2 mt-0.5">
                                    <span>{pat.age ? `${pat.age}y` : 'Age N/A'} • {pat.gender || 'Unknown'}</span>
                                    {pat.contact_phone && <span>• Tel: {pat.contact_phone}</span>}
                                  </div>
                                </div>
                                <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-100/80 px-2 py-0.5 rounded-full shrink-0">
                                  Select Patient
                                </span>
                              </button>
                            ))}
                          </div>
                        )}

                        {patientSearchTerm.trim().length > 1 && !isSearchingPatients && patientSearchResults.length === 0 && (
                          <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2 mt-1.5">
                            No matching patient found for "{patientSearchTerm}". Switch to "New Patient" if this is their first visit.
                          </p>
                        )}
                      </div>
                    ) : (
                      <div className="p-3 rounded-lg bg-emerald-50/70 border border-emerald-200/80 flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-emerald-800 bg-emerald-200/60 px-2 py-0.5 rounded">
                              Returning patient
                            </span>
                            <span className="font-mono text-xs font-bold text-[#16233B]">{selectedExistingPatient.patient_id}</span>
                          </div>
                          <h4 className="text-xs font-bold text-[#16233B] mt-1 truncate">{selectedExistingPatient.full_name}</h4>
                          <p className="text-[11px] text-[#637188] mt-0.5">
                            {selectedExistingPatient.age ? `${selectedExistingPatient.age}y • ` : ''}
                            {selectedExistingPatient.gender || ''}
                            {selectedExistingPatient.blood_group ? ` • Blood: ${selectedExistingPatient.blood_group}` : ''}
                            {selectedExistingPatient.contact_phone ? ` • Tel: ${selectedExistingPatient.contact_phone}` : ''}
                          </p>
                          {selectedExistingPatient.prescriptions && selectedExistingPatient.prescriptions.length > 0 && (
                            <p className="text-[10px] font-medium text-emerald-800 mt-1">
                              Prior Visits: {selectedExistingPatient.prescriptions.length} recorded
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedExistingPatient(null);
                            setAdmitForm((prev) => ({ ...prev, patient_id: '', full_name: '' }));
                          }}
                          className="text-[10.5px] font-semibold text-emerald-800 hover:text-emerald-950 underline cursor-pointer shrink-0"
                        >
                          Change
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  /* ── NEW PATIENT MODE ── */
                  <div className="space-y-4">
                    {/* Duplicate Phone Notice */}
                    {duplicatePhonePatient && (
                      <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                          <span>
                            Existing record found for phone: <strong>{duplicatePhonePatient.full_name}</strong> ({duplicatePhonePatient.patient_id})
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleSelectExistingPatient(duplicatePhonePatient)}
                          className="px-2 py-1 rounded bg-amber-200/70 hover:bg-amber-200 text-[11px] font-semibold text-amber-900 cursor-pointer shrink-0"
                        >
                          Admit as Follow-Up
                        </button>
                      </div>
                    )}

                    {/* Section 1: Demographics */}
                    <div className="p-3 rounded-lg bg-slate-50/70 border border-slate-200/80 space-y-2.5">
                      <div className="text-[11px] font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                        <UserPlus className="w-3.5 h-3.5 text-blue-600" />
                        <span>1. Patient Demographics</span>
                      </div>

                      <div>
                        <label htmlFor="admit-full-name" className="block text-[11px] font-semibold text-[#16233B] mb-1">
                          Full Legal Name *
                        </label>
                        <input
                          id="admit-full-name"
                          name="full_name"
                          type="text"
                          required
                          value={admitForm.full_name}
                          onChange={(e) => setAdmitForm({ ...admitForm, full_name: e.target.value })}
                          placeholder="e.g. Arthur William Pendelton"
                          className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-[#CBD5E1] bg-white text-[#16233B] focus:outline-none focus:border-blue-600"
                        />
                      </div>

                      <div className="grid grid-cols-4 gap-2">
                        <div className="col-span-2">
                          <label htmlFor="admit-dob" className="block text-[11px] font-semibold text-[#16233B] mb-1">
                            Date of Birth
                          </label>
                          <input
                            id="admit-dob"
                            name="dob"
                            type="date"
                            value={admitForm.dob}
                            onChange={handleDobChange}
                            className="w-full px-2 py-1 text-xs rounded-lg border border-[#CBD5E1] bg-white text-[#16233B]"
                          />
                        </div>
                        <div>
                          <label htmlFor="admit-age" className="block text-[11px] font-semibold text-[#16233B] mb-1">Age</label>
                          <input
                            id="admit-age"
                            name="age"
                            type="number"
                            min="0"
                            max="125"
                            value={admitForm.age}
                            onChange={(e) => setAdmitForm({ ...admitForm, age: e.target.value })}
                            placeholder="Age"
                            className="w-full px-2 py-1 text-xs rounded-lg border border-[#CBD5E1] bg-white text-[#16233B]"
                          />
                        </div>
                        <div>
                          <label htmlFor="admit-gender" className="block text-[11px] font-semibold text-[#16233B] mb-1">Gender</label>
                          <select
                            id="admit-gender"
                            name="gender"
                            value={admitForm.gender}
                            onChange={(e) => setAdmitForm({ ...admitForm, gender: e.target.value })}
                            className="w-full px-1.5 py-1 text-xs rounded-lg border border-[#CBD5E1] bg-white text-[#16233B]"
                          >
                            <option value="Male">Male</option>
                            <option value="Female">Female</option>
                            <option value="Other">Other</option>
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label htmlFor="admit-phone" className="block text-[11px] font-semibold text-[#16233B] mb-1">
                            Contact Phone *
                          </label>
                          <input
                            id="admit-phone"
                            name="contact_phone"
                            type="tel"
                            required
                            value={admitForm.contact_phone}
                            onChange={(e) => {
                              setAdmitPhoneError('');
                              setAdmitForm({ ...admitForm, contact_phone: e.target.value });
                            }}
                            placeholder="+1 555-019-2834"
                            aria-invalid={admitPhoneError ? 'true' : 'false'}
                            className={`w-full px-2.5 py-1 text-xs rounded-lg border bg-white text-[#16233B] ${admitPhoneError ? 'border-[#AD1F1F]' : 'border-[#CBD5E1]'}`}
                          />
                          {admitPhoneError && (
                            <p role="alert" className="mt-1 text-[11px] font-medium text-[#AD1F1F]">{admitPhoneError}</p>
                          )}
                        </div>
                        <div>
                          <label htmlFor="admit-email" className="block text-[11px] font-semibold text-[#16233B] mb-1">
                            Email Address
                          </label>
                          <input
                            id="admit-email"
                            name="email"
                            type="email"
                            value={admitForm.email}
                            onChange={(e) => setAdmitForm({ ...admitForm, email: e.target.value })}
                            placeholder="patient@example.com"
                            className="w-full px-2.5 py-1 text-xs rounded-lg border border-[#CBD5E1] bg-white text-[#16233B]"
                          />
                        </div>
                      </div>

                      <div>
                        <label htmlFor="admit-address" className="block text-[11px] font-semibold text-[#16233B] mb-1">
                          Residential Address
                        </label>
                        <input
                          id="admit-address"
                          name="address"
                          type="text"
                          value={admitForm.address}
                          onChange={(e) => setAdmitForm({ ...admitForm, address: e.target.value })}
                          placeholder="Street, City, State, ZIP"
                          className="w-full px-2.5 py-1 text-xs rounded-lg border border-[#CBD5E1] bg-white text-[#16233B]"
                        />
                      </div>
                    </div>

                    {/* Section 2: Emergency Contact */}
                    <div className="p-3 rounded-lg bg-slate-50/70 border border-slate-200/80 space-y-2.5">
                      <div className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                        2. Emergency Contact
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label htmlFor="admit-emergency-name" className="block text-[11px] font-semibold text-[#16233B] mb-1">
                            Contact Name
                          </label>
                          <input
                            id="admit-emergency-name"
                            name="emergency_contact_name"
                            type="text"
                            value={admitForm.emergency_contact_name}
                            onChange={(e) => setAdmitForm({ ...admitForm, emergency_contact_name: e.target.value })}
                            placeholder="e.g. Eleanor Pendelton"
                            className="w-full px-2.5 py-1 text-xs rounded-lg border border-[#CBD5E1] bg-white text-[#16233B]"
                          />
                        </div>
                        <div>
                          <label htmlFor="admit-emergency-rel" className="block text-[11px] font-semibold text-[#16233B] mb-1">
                            Relationship
                          </label>
                          <select
                            id="admit-emergency-rel"
                            name="emergency_contact_relationship"
                            value={admitForm.emergency_contact_relationship}
                            onChange={(e) => setAdmitForm({ ...admitForm, emergency_contact_relationship: e.target.value })}
                            className="w-full px-2 py-1 text-xs rounded-lg border border-[#CBD5E1] bg-white text-[#16233B]"
                          >
                            <option value="Spouse">Spouse</option>
                            <option value="Parent">Parent</option>
                            <option value="Child">Child</option>
                            <option value="Sibling">Sibling</option>
                            <option value="Guardian">Guardian</option>
                            <option value="Friend">Friend</option>
                          </select>
                        </div>
                        <div>
                          <label htmlFor="admit-emergency-phone" className="block text-[11px] font-semibold text-[#16233B] mb-1">
                            Emergency Phone
                          </label>
                          <input
                            id="admit-emergency-phone"
                            name="emergency_contact_phone"
                            type="tel"
                            value={admitForm.emergency_contact_phone}
                            onChange={(e) => setAdmitForm({ ...admitForm, emergency_contact_phone: e.target.value })}
                            placeholder="+1 555-019-2835"
                            className="w-full px-2.5 py-1 text-xs rounded-lg border border-[#CBD5E1] bg-white text-[#16233B]"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Section 3: Clinical Baseline & Allergies */}
                    <div className="p-3 rounded-lg bg-slate-50/70 border border-slate-200/80 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                          3. Clinical Baseline &amp; Allergies
                        </span>
                        <div className="flex items-center gap-2">
                          <label htmlFor="admit-blood-group" className="text-[11px] font-semibold text-slate-700">
                            Blood Group:
                          </label>
                          <select
                            id="admit-blood-group"
                            name="blood_group"
                            value={admitForm.blood_group}
                            onChange={(e) => setAdmitForm({ ...admitForm, blood_group: e.target.value })}
                            className="px-2 py-0.5 text-xs rounded border border-[#CBD5E1] bg-white font-semibold text-rose-700"
                          >
                            {['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'].map((bg) => (
                              <option key={bg} value={bg}>{bg}</option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {/* Allergies Tag Selector */}
                      <div>
                        <div className="text-[11px] font-semibold text-[#16233B] mb-1.5">Drug &amp; Environmental Allergies</div>
                        <div className="flex flex-wrap gap-1.5">
                          {['Penicillin', 'Sulfa Drugs', 'Latex', 'Aspirin', 'NSAIDs', 'Contrast Dye', 'Peanuts'].map((tag) => {
                            const isSelected = admitForm.allergies.includes(tag);
                            return (
                              <button
                                key={tag}
                                type="button"
                                onClick={() => handleToggleAllergy(tag)}
                                className={`px-2 py-0.5 text-xs rounded-md border font-medium transition-colors cursor-pointer ${
                                  isSelected
                                    ? 'bg-rose-100 text-rose-800 border-rose-300 shadow-2xs'
                                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                                }`}
                              >
                                {isSelected ? `✓ ${tag}` : `+ ${tag}`}
                              </button>
                            );
                          })}
                        </div>
                        {/* Custom Allergy Adder */}
                        <div className="flex items-center gap-1.5 mt-2">
                          <input
                            id="admit-custom-allergy"
                            type="text"
                            value={admitForm.custom_allergy}
                            onChange={(e) => setAdmitForm({ ...admitForm, custom_allergy: e.target.value })}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleAddCustomAllergy();
                              }
                            }}
                            placeholder="Add custom allergy..."
                            className="px-2 py-1 text-xs rounded-md border border-[#CBD5E1] bg-white text-[#16233B] flex-1"
                          />
                          <button
                            type="button"
                            onClick={handleAddCustomAllergy}
                            className="px-2.5 py-1 text-xs font-semibold rounded-md bg-slate-200 hover:bg-slate-300 text-slate-800 cursor-pointer"
                          >
                            Add
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Section 4: Triage Vitals & Live Auto-BMI */}
                    <div className="p-3 rounded-lg bg-slate-50/70 border border-slate-200/80 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                          4. Triage Vital Signs &amp; Metrics
                        </span>
                        {/* Live BMI Pill */}
                        {calculatedBMI ? (
                          <div id="admit-bmi-pill" className={`px-2.5 py-0.5 rounded-md text-xs font-semibold border ${calculatedBMI.colorClass}`}>
                            BMI: <strong>{calculatedBMI.bmi}</strong> ({calculatedBMI.category})
                          </div>
                        ) : (
                          <span className="text-[10.5px] text-slate-400">Enter Ht &amp; Wt for BMI</span>
                        )}
                      </div>

                      {/* Critical Vitals Warning Badge */}
                      {abnormalVitalsAlert.length > 0 && (
                        <div id="admit-vitals-alert" className="p-2.5 rounded-lg bg-rose-50 border border-rose-300 text-rose-900 text-xs flex items-center gap-2">
                          <span className="w-2.5 h-2.5 rounded-full bg-rose-600 animate-pulse shrink-0" />
                          <div>
                            <span className="font-bold">CRITICAL TRIAGE ALERT: </span>
                            <span>{abnormalVitalsAlert.join(' | ')}</span>
                            <span className="ml-1 text-[11px] text-rose-700">(STAT priority recommended)</span>
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-4 gap-2">
                        <div>
                          <label htmlFor="admit-bp-systolic" className="block text-[11px] font-semibold text-[#16233B] mb-0.5">BP Systolic</label>
                          <input
                            id="admit-bp-systolic"
                            name="bp_systolic"
                            type="number"
                            value={admitForm.bp_systolic}
                            onChange={(e) => setAdmitForm({ ...admitForm, bp_systolic: e.target.value })}
                            placeholder="130"
                            className="w-full px-2 py-1 text-xs rounded border border-[#CBD5E1] bg-white font-mono"
                          />
                        </div>
                        <div>
                          <label htmlFor="admit-bp-diastolic" className="block text-[11px] font-semibold text-[#16233B] mb-0.5">BP Diastolic</label>
                          <input
                            id="admit-bp-diastolic"
                            name="bp_diastolic"
                            type="number"
                            value={admitForm.bp_diastolic}
                            onChange={(e) => setAdmitForm({ ...admitForm, bp_diastolic: e.target.value })}
                            placeholder="85"
                            className="w-full px-2 py-1 text-xs rounded border border-[#CBD5E1] bg-white font-mono"
                          />
                        </div>
                        <div>
                          <label htmlFor="admit-heart-rate" className="block text-[11px] font-semibold text-[#16233B] mb-0.5">Pulse (bpm)</label>
                          <input
                            id="admit-heart-rate"
                            name="heart_rate"
                            type="number"
                            value={admitForm.heart_rate}
                            onChange={(e) => setAdmitForm({ ...admitForm, heart_rate: e.target.value })}
                            placeholder="78"
                            className="w-full px-2 py-1 text-xs rounded border border-[#CBD5E1] bg-white font-mono"
                          />
                        </div>
                        <div>
                          <label htmlFor="admit-spo2" className="block text-[11px] font-semibold text-[#16233B] mb-0.5">SpO2 (%)</label>
                          <input
                            id="admit-spo2"
                            name="spo2"
                            type="number"
                            value={admitForm.spo2}
                            onChange={(e) => setAdmitForm({ ...admitForm, spo2: e.target.value })}
                            placeholder="98"
                            className="w-full px-2 py-1 text-xs rounded border border-[#CBD5E1] bg-white font-mono"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label htmlFor="admit-temp" className="block text-[11px] font-semibold text-[#16233B] mb-0.5">Temp (°F)</label>
                          <input
                            id="admit-temp"
                            name="temperature"
                            type="number"
                            step="0.1"
                            value={admitForm.temperature}
                            onChange={(e) => setAdmitForm({ ...admitForm, temperature: e.target.value })}
                            placeholder="98.6"
                            className="w-full px-2 py-1 text-xs rounded border border-[#CBD5E1] bg-white font-mono"
                          />
                        </div>
                        <div>
                          <label htmlFor="admit-height" className="block text-[11px] font-semibold text-[#16233B] mb-0.5">Height (cm)</label>
                          <input
                            id="admit-height"
                            name="height_cm"
                            type="number"
                            value={admitForm.height_cm}
                            onChange={(e) => setAdmitForm({ ...admitForm, height_cm: e.target.value })}
                            placeholder="178"
                            className="w-full px-2 py-1 text-xs rounded border border-[#CBD5E1] bg-white font-mono"
                          />
                        </div>
                        <div>
                          <label htmlFor="admit-weight" className="block text-[11px] font-semibold text-[#16233B] mb-0.5">Weight (kg)</label>
                          <input
                            id="admit-weight"
                            name="weight_kg"
                            type="number"
                            value={admitForm.weight_kg}
                            onChange={(e) => setAdmitForm({ ...admitForm, weight_kg: e.target.value })}
                            placeholder="75"
                            className="w-full px-2 py-1 text-xs rounded border border-[#CBD5E1] bg-white font-mono"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Section 5: Clinical Assignment & Chief Complaint */}
                <div className="p-3 rounded-lg bg-slate-50/70 border border-slate-200/80 space-y-2.5">
                  <div className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                    5. Clinical Assignment &amp; Chief Complaint
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label htmlFor="admit-urgency" className="block text-[11px] font-semibold text-[#16233B] mb-1">
                        Triage Priority
                      </label>
                      <select
                        id="admit-urgency"
                        name="urgency"
                        value={admitForm.urgency}
                        onChange={(e) => setAdmitForm({ ...admitForm, urgency: e.target.value })}
                        className="w-full px-2 py-1.5 text-xs rounded-lg border border-[#CBD5E1] bg-white font-semibold text-slate-800"
                      >
                        <option value="ROUTINE">Routine</option>
                        <option value="PRIORITY">Priority (Urgent)</option>
                        <option value="STAT">STAT / Emergency</option>
                      </select>
                    </div>

                    <div>
                      <label htmlFor="admit-visit-type" className="block text-[11px] font-semibold text-[#16233B] mb-1">
                        Visit Type
                      </label>
                      <select
                        id="admit-visit-type"
                        name="visit_type"
                        value={admitForm.visit_type}
                        onChange={(e) => setAdmitForm({ ...admitForm, visit_type: e.target.value })}
                        className="w-full px-2 py-1.5 text-xs rounded-lg border border-[#CBD5E1] bg-white text-slate-800"
                      >
                        <option value="Walk-in">Walk-in</option>
                        <option value="Scheduled">Scheduled</option>
                        <option value="Emergency">Emergency</option>
                      </select>
                    </div>

                    <div>
                      <label htmlFor="admit-doctor" className="block text-[11px] font-semibold text-[#16233B] mb-1">
                        Attending Physician *
                      </label>
                      <select
                        id="admit-doctor"
                        name="doctor_id"
                        required
                        value={admitForm.doctor_id}
                        onChange={(e) => setAdmitForm({ ...admitForm, doctor_id: e.target.value })}
                        className="w-full px-2 py-1.5 text-xs rounded-lg border border-[#CBD5E1] bg-white text-[#16233B]"
                      >
                        {doctors.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.full_name} ({d.room ? `${d.room} • ` : ''}{d.specialty || d.department})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="admit-clinical-notes" className="block text-[11px] font-semibold text-[#16233B] mb-1">
                      Chief Complaint &amp; Symptom Onset Duration
                    </label>
                    <textarea
                      id="admit-clinical-notes"
                      name="clinical_notes"
                      rows={2}
                      value={admitForm.clinical_notes}
                      onChange={(e) => setAdmitForm({ ...admitForm, clinical_notes: e.target.value })}
                      placeholder="e.g. Sudden onset crushing chest pain radiating to left jaw for 2 hours. Accompanied by diaphoresis."
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-[#CBD5E1] bg-white text-[#16233B] focus:outline-none focus:border-blue-600"
                    />
                  </div>
                </div>

                <div className="pt-2.5 border-t border-[#F1F5F9] flex items-center justify-end gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={handleCloseAdmitModal}
                    className="px-3 py-1.5 text-xs text-[#637188] hover:text-[#16233B] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <motion.button
                    type="button"
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.96 }}
                    disabled={isSubmittingAdmit || !queueStatus.is_open}
                    onClick={(e) => handleSubmitAdmit(e, false)}
                    className="px-3.5 py-1.5 text-xs font-semibold text-[#16233B] bg-[#F1F5F9] hover:bg-[#E2E8F0] border border-[#CBD5E1] rounded-lg transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {submittingMode === 'register' ? 'Saving...' : 'Register & Add to Queue'}
                  </motion.button>
                  <motion.button
                    type="button"
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.96 }}
                    disabled={isSubmittingAdmit || !queueStatus.is_open}
                    onClick={(e) => handleSubmitAdmit(e, true)}
                    style={{ backgroundColor: activeTheme.primary }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white rounded-lg hover:brightness-110 shadow-xs transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <ScanLine className="w-3.5 h-3.5" />
                    <span>{submittingMode === 'scans' ? 'Registering...' : 'Register & Ingest Scans'}</span>
                  </motion.button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── MODAL 2: Reassign Physician Modal with Framer Motion ── */}
      <AnimatePresence>
        {isReassignModalOpen && selectedPatientForReassign && (
          <motion.div
            key="reassign-modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-2xs"
          >
            <motion.div
              key="reassign-modal-card"
              initial={{ opacity: 0, scale: 0.95, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 8 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              className="bg-white rounded-xl max-w-sm w-full p-5 shadow-xl border border-[#DCE2EA] space-y-3.5"
            >
              <div className="flex items-center justify-between pb-2 border-b border-[#F1F5F9]">
                <div>
                  <h3 className="text-sm font-bold text-[#16233B]">Reassign Physician</h3>
                  <p className="text-[11px] text-[#637188]">{selectedPatientForReassign.full_name}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsReassignModalOpen(false)}
                  className="text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div>
                <label htmlFor="reassign-doctor-select" className="block text-[11px] font-semibold text-[#16233B] mb-1">
                  Target Physician
                </label>
                <select
                  id="reassign-doctor-select"
                  name="targetDoctorId"
                  value={targetDoctorId}
                  onChange={(e) => setTargetDoctorId(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-[#CBD5E1] bg-white text-[#16233B]"
                >
                  {doctors.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.full_name} ({d.room ? `${d.room} • ` : ''}{d.specialty || d.department}) • {d.availability_status}
                    </option>
                  ))}
                </select>
              </div>

              <div className="pt-2 border-t border-[#F1F5F9] flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsReassignModalOpen(false)}
                  className="px-3 py-1.5 text-xs text-[#637188] hover:text-[#16233B] cursor-pointer"
                >
                  Cancel
                </button>
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.96 }}
                  disabled={isReassigning}
                  onClick={handleConfirmReassign}
                  style={{ backgroundColor: activeTheme.primary }}
                  className="px-3.5 py-1.5 text-xs font-semibold text-white rounded-lg hover:brightness-110 cursor-pointer"
                >
                  {isReassigning ? 'Transferring...' : 'Confirm'}
                </motion.button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── MODAL 3: Remove Patient From Queue Confirmation with Framer Motion ── */}
      <AnimatePresence>
        {patientToRemoveFromQueue && (
          <motion.div
            key="remove-modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-2xs"
          >
            <motion.div
              key="remove-modal-card"
              initial={{ opacity: 0, scale: 0.95, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 8 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              className="bg-white rounded-xl max-w-md w-full p-5 shadow-xl border border-[#DCE2EA] space-y-4"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#FDEAEA] text-[#AD1F1F] flex items-center justify-center shrink-0">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[#16233B]">Remove Patient from Queue</h3>
                  <span className="text-xs text-[#637188] font-mono">
                    ID: {patientToRemoveFromQueue.patient_id || patientToRemoveFromQueue.id}
                  </span>
                </div>
              </div>

              <p className="text-xs text-[#637188] leading-relaxed">
                Are you sure you want to remove{' '}
                <strong className="text-[#16233B]">{patientToRemoveFromQueue.full_name}</strong> from the active queue?
                The patient&apos;s clinical file, medical history, and records will remain safely preserved in the patient database.
              </p>

              <div>
                <label htmlFor="cancel-reason-select" className="block text-[11px] font-semibold text-[#16233B] mb-1">
                  Cancellation Reason *
                </label>
                <select
                  id="cancel-reason-select"
                  name="cancellationReason"
                  value={cancellationReason}
                  onChange={(e) => setCancellationReason(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-[#CBD5E1] bg-white text-[#16233B]"
                >
                  <option value="Patient Request">Patient Request / Withdrawn</option>
                  <option value="Patient No-Show">Patient No-Show / Absent</option>
                  <option value="Clinical Rescheduling">Clinical Rescheduling</option>
                  <option value="Doctor Unavailable">Physician Reassigned / Unavailable</option>
                  <option value="Duplicate Entry">Duplicate Admission Record</option>
                </select>
              </div>

              <div className="pt-2 border-t border-[#F1F5F9] flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={isRemovingFromQueue}
                  onClick={() => setPatientToRemoveFromQueue(null)}
                  className="px-3.5 py-1.5 text-xs text-[#637188] hover:text-[#16233B] cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.96 }}
                  disabled={isRemovingFromQueue}
                  onClick={handleConfirmRemoveFromQueue}
                  className="px-4 py-1.5 text-xs font-semibold bg-[#AD1F1F] hover:bg-[#8E1717] text-white rounded-lg shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isRemovingFromQueue ? (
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

      {/* ── MODAL 4: Receptionist Prescription Print Slip Modal ── */}
      {isPrintModalOpen && selectedPrescriptionForPrint && (
        <PrescriptionPrintModal
          isOpen={isPrintModalOpen}
          onClose={() => {
            setIsPrintModalOpen(false);
            setSelectedPrescriptionForPrint(null);
            setPrintPatient(null);
          }}
          prescription={selectedPrescriptionForPrint}
          patient={printPatient}
          onPrinted={() => {
            showToast(`Prescription slip printed for ${selectedPrescriptionForPrint.patientName || 'patient'}.`);
          }}
        />
      )}

      {/* ── MODAL 5: Receptionist Workstation Settings Modal ── */}
      {isSettingsOpen && (
        <DoctorSettingsPage
          isDialog={true}
          onClose={() => setIsSettingsOpen(false)}
        />
      )}

      {/* ── MODAL 6: Outpatient Visit Token Print Slip Modal ── */}
      <AnimatePresence>
        {isTokenModalOpen && selectedPatientForToken && (
          <motion.div
            key="token-modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-2xs"
          >
            <motion.div
              key="token-modal-card"
              initial={{ opacity: 0, scale: 0.95, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 8 }}
              className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-2xl border border-slate-200 text-slate-800 space-y-4"
            >
              <div className="flex items-center justify-between pb-3 border-b border-dashed border-slate-200">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center font-bold text-xs">
                    MED
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-slate-900 tracking-tight leading-tight">
                      {displayedHospitalName}
                    </h4>
                    <span className="text-[10px] text-slate-500 block leading-tight">Outpatient Queue Slip</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setIsTokenModalOpen(false);
                    setSelectedPatientForToken(null);
                  }}
                  className="text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Thermal Token Content */}
              <div className="text-center py-2 bg-slate-50 rounded-xl border border-slate-200/60 space-y-1">
                <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-widest">QUEUE TOKEN</div>
                <div className="text-3xl font-extrabold text-slate-900 font-mono tracking-wider">
                  TK-{(selectedPatientForToken.patient_id || '01').slice(-2)}
                </div>
                <div className="text-[10.5px] font-medium text-emerald-700">
                  Priority: {getUrgency(selectedPatientForToken)}
                </div>
              </div>

              <div className="space-y-1.5 text-xs text-slate-600 py-1">
                <div className="flex justify-between">
                  <span className="text-slate-400">Patient:</span>
                  <span className="font-bold text-slate-800">{selectedPatientForToken.full_name}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">MRN / ID:</span>
                  <span className="font-mono font-semibold text-slate-800">{selectedPatientForToken.patient_id}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Physician:</span>
                  <span className="font-medium text-slate-800">
                    {doctorMap[selectedPatientForToken.doctor_id]?.full_name || 'Attending Physician'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Location:</span>
                  <span className="font-medium text-slate-800">
                    {doctorMap[selectedPatientForToken.doctor_id]?.room || 'Room 101'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Issued:</span>
                  <span className="font-mono text-slate-700">
                    {currentTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} • {selectedDate}
                  </span>
                </div>
              </div>

              {/* Barcode Graphic Placeholder */}
              <div className="pt-2 border-t border-dashed border-slate-200 text-center">
                <div className="font-mono text-[9px] tracking-widest text-slate-400 mb-1">
                  ||||| | |||| || |||||| | ||||| ||| ||||
                </div>
                <p className="text-[10px] text-slate-400 italic">Please wait until your token is called in the waiting hall.</p>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsTokenModalOpen(false);
                    setSelectedPatientForToken(null);
                  }}
                  className="px-3 py-1.5 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => {
                    showToast(`Visit slip printed for ${selectedPatientForToken.full_name}.`);
                    setIsTokenModalOpen(false);
                    setSelectedPatientForToken(null);
                  }}
                  className="px-4 py-1.5 text-xs font-semibold bg-slate-900 text-white hover:bg-slate-800 rounded-lg shadow-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Slip</span>
                </button>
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
        onNavigate={onNavigate}
        onCallPatient={handleCallPatient}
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
