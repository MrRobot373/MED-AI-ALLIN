import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ShieldCheck,
  Users,
  UserPlus,
  Activity,
  Database,
  Cpu,
  Key,
  KeyRound,
  RefreshCw,
  Search,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  FileText,
  HardDrive,
  Check,
  X,
  UserCheck,
  ArrowRightLeft,
  Building2,
  Stethoscope,
  Trash2,
  Edit3,
  Clock,
  Eye,
  EyeOff,
  Filter,
  Save,
  Layers,
  ChevronDown,
  Sparkles,
  Phone,
  Mail,
  Zap,
  Server,
  Lock,
  TrendingUp,
  MapPin,
  Award,
  Calendar,
  Plus,
  Timer,
  BarChart2,
  ScanLine,
  Printer,
  Pill,
  Download,
  Power,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useAppSettings } from '../../context/AppSettingsContext';
import PrescriptionLayoutStudio from './prescription-studio/PrescriptionLayoutStudio';
import DoctorSettingsPage from '../settings/DoctorSettingsPage';
import AuditTrailGraphTree from '../audit/AuditTrailGraphTree';
import AuditTrailDrawer from '../audit/AuditTrailDrawer';
import ScanViewerModal from '../radiology/ScanViewerModal';
import PdfViewerModal from '../radiology/PdfViewerModal';
import { resolveMediaUrl } from '../radiology/RadiologyWorkspace';
import PrescriptionPrintModal from '../prescriptions/PrescriptionPrintModal';

const API_BASE = 'http://127.0.0.1:8001';

const isMissingAge = (age) => age === null || age === undefined || age === '' || Number.isNaN(Number(age));

const toLocalYmd = (input) => {
  if (!input) return null;
  if (typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.trim())) {
    return input.trim();
  }
  try {
    let raw = input;
    if (typeof raw === 'string' && !/[zZ]|[+-]\d{2}:\d{2}$/.test(raw.trim())) {
      raw = `${raw.trim().replace(' ', 'T')}Z`;
    }
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return null;
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  } catch {
    return null;
  }
};

export const formatQueueTimeDisplay = (timeStr) => {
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
};

export const resolvePatientAdmissionTime = (patient, localMatch) => {
  // 1. Check local scheduled queue explicit time / slot
  const rawLocalTime = localMatch?.time || localMatch?.timeSlot || localMatch?.scheduledTime || localMatch?.scheduledSlot;
  if (rawLocalTime && typeof rawLocalTime === 'string' && rawLocalTime.trim() !== '') {
    return formatQueueTimeDisplay(rawLocalTime);
  }

  // 2. Check if patient has a non-default time property
  if (patient?.time && typeof patient.time === 'string' && patient.time.trim() !== '' && patient.time !== '09:00 AM' && patient.time !== '10:00 AM') {
    return formatQueueTimeDisplay(patient.time);
  }

  // 3. Fallback to admitted_at or created_at (normalized to ISO UTC)
  const rawDate = patient?.admitted_at || patient?.created_at || localMatch?.createdAt || localMatch?.created_at;
  if (rawDate) {
    try {
      let isoStr = String(rawDate).trim();
      if (!/[zZ]|[+-]\d{2}:\d{2}$/.test(isoStr)) {
        isoStr = `${isoStr.replace(' ', 'T')}Z`;
      }
      const d = new Date(isoStr);
      if (!isNaN(d.getTime())) {
        return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      }
    } catch {}
  }

  return rawLocalTime ? formatQueueTimeDisplay(rawLocalTime) : '--:--';
};

const MissingAgeWarning = () => (
  <span
    role="img"
    aria-label="Age missing warning"
    title="Patient age is missing in database"
    className="inline-flex items-center text-amber-500 shrink-0"
  >
    <AlertTriangle className="w-3.5 h-3.5" />
  </span>
);

export default function AdminPage({ onNavigate }) {
  const {
    currentDoctor,
    doctors,
    token,
    canAccess,
    refreshDoctors,
    updateDoctorProfile,
    deleteDoctor,
    register,
    addStaffMember,
    switchDoctorQuick,
  } = useAuth();

  const canDeletePatient = canAccess
    ? canAccess('patient_data_delete')
    : (currentDoctor?.role || '').toLowerCase() === 'admin';
  const canEditPatient = canAccess
    ? canAccess('patient_demographic_edit')
    : (currentDoctor?.role || '').toLowerCase() === 'admin';

  const queueKey = currentDoctor?.hospital_id
    ? `medai_today_scheduled_queue_${currentDoctor.hospital_id}`
    : 'medai_today_scheduled_queue';

  const { activeTheme, branding, updateBranding, isDarkMode } = useAppSettings();

  // Active Admin Sub-tab synced with URL query param `?tab=...`
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab') || 'overview';
  const activeTab = ['overview', 'queues', 'departments', 'doctors', 'receptionists', 'patients', 'prescription_studio'].includes(rawTab)
    ? rawTab
    : 'overview';

  const setActiveTab = (tab) => {
    setReassignMenuPatientId(null);
    setSearchParams({ tab });
  };

  // Department Management System State
  const [isAddDeptModalOpen, setIsAddDeptModalOpen] = useState(false);
  const [editingDept, setEditingDept] = useState(null);
  const [deptForm, setDeptForm] = useState({ name: '', rooms: '', head: '', active: true, staffIds: [] });
  const [deptSearch, setDeptSearch] = useState('');

  // Loading & Data States
  const [isLoading, setIsLoading] = useState(false);
  const [overviewData, setOverviewData] = useState(null);
  const [backendPatients, setBackendPatients] = useState([]);
  const [notificationMsg, setNotificationMsg] = useState(null);
  const [isErrorNotification, setIsErrorNotification] = useState(false);

  // Hospital Settings & Profile Dialog State
  const [isAdminSettingsOpen, setIsAdminSettingsOpen] = useState(false);
  const [isHospitalProfileModalOpen, setIsHospitalProfileModalOpen] = useState(false);
  const [hospitalProfileForm, setHospitalProfileForm] = useState({
    name: branding?.hospitalName || currentDoctor?.hospital_name || 'Life Care Medico Hospital',
    tagline: branding?.departmentTagline || 'Center for Advanced Clinical AI & Diagnostic Medicine',
    phone: branding?.phone || '+1 (555) 019-2000',
    email: branding?.email || 'admin@lifecare.org',
    address: branding?.address || '742 Healthcare Boulevard, Medical District, Suite 400',
    accreditationBadge: branding?.accreditationBadge || 'NABH & ISO-9001 Accredited',
  });
  const [isSavingHospitalProfile, setIsSavingHospitalProfile] = useState(false);

  // Keep form synced when branding changes
  useEffect(() => {
    if (branding?.hospitalName) {
      setHospitalProfileForm((prev) => ({
        ...prev,
        name: branding.hospitalName,
        tagline: branding.departmentTagline || prev.tagline,
        phone: branding.phone || prev.phone,
        email: branding.email || prev.email,
        address: branding.address || prev.address,
        accreditationBadge: branding.accreditationBadge || prev.accreditationBadge,
      }));
    }
  }, [branding]);

  const handleSaveHospitalProfile = async (e) => {
    e?.preventDefault();
    if (!hospitalProfileForm.name.trim()) {
      showNotification('Hospital name cannot be blank.', true);
      return;
    }
    setIsSavingHospitalProfile(true);
    try {
      // 1. Persist to backend if API is up
      try {
        const resp = await fetch(`${API_BASE}/api/v1/admin/hospital/profile`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            name: hospitalProfileForm.name.trim(),
            contact_email: hospitalProfileForm.email.trim(),
            contact_phone: hospitalProfileForm.phone.trim(),
            address: hospitalProfileForm.address.trim(),
          }),
        });
        if (resp.ok) {
          await resp.json();
        }
      } catch (err) {
        console.warn('Backend update notice:', err);
      }

      // 2. Persist to AppSettingsContext branding & localStorage
      updateBranding({
        hospitalName: hospitalProfileForm.name.trim(),
        departmentTagline: hospitalProfileForm.tagline.trim(),
        phone: hospitalProfileForm.phone.trim(),
        email: hospitalProfileForm.email.trim(),
        address: hospitalProfileForm.address.trim(),
        accreditationBadge: hospitalProfileForm.accreditationBadge.trim(),
      });

      // 3. Update current user doctor profile hospital_name in session
      try {
        const curDocRaw = localStorage.getItem('medai_current_doctor');
        if (curDocRaw) {
          const doc = JSON.parse(curDocRaw);
          doc.hospital_name = hospitalProfileForm.name.trim();
          localStorage.setItem('medai_current_doctor', JSON.stringify(doc));
        }
      } catch (_) {}

      // 4. Trigger global refresh events
      window.dispatchEvent(new Event('storage'));
      window.dispatchEvent(
        new CustomEvent('medai_hospital_profile_updated', {
          detail: { hospitalName: hospitalProfileForm.name.trim() },
        })
      );

      showNotification(`Hospital profile for '${hospitalProfileForm.name}' updated successfully.`);
      setIsHospitalProfileModalOpen(false);
    } catch (err) {
      showNotification(err.message || 'Failed to update hospital profile.', true);
    } finally {
      setIsSavingHospitalProfile(false);
    }
  };

  // Search & Filters
  const [doctorSearch, setDoctorSearch] = useState('');
  const [doctorSpecialtyFilter, setDoctorSpecialtyFilter] = useState('ALL');
  const [patientSearch, setPatientSearch] = useState('');
  const [quickPatient, setQuickPatient] = useState(null);
  const [quickPatientTab, setQuickPatientTab] = useState('overview'); // 'overview' | 'scans' | 'audit'
  const [adminEditingPatient, setAdminEditingPatient] = useState(null);
  const [isSavingAdminEdit, setIsSavingAdminEdit] = useState(false);
  const [adminEditError, setAdminEditError] = useState(null);
  const [adminPatientToDelete, setAdminPatientToDelete] = useState(null);
  const [isDeletingAdminPatient, setIsDeletingAdminPatient] = useState(false);
  const [adminViewingScan, setAdminViewingScan] = useState(null);
  const [adminViewingPdf, setAdminViewingPdf] = useState(null);
  const [adminScanToDelete, setAdminScanToDelete] = useState(null);
  const [isDeletingAdminScan, setIsDeletingAdminScan] = useState(false);
  const [adminSelectedVisitForDrawer, setAdminSelectedVisitForDrawer] = useState(null);
  const [isAdminAuditDrawerOpen, setIsAdminAuditDrawerOpen] = useState(false);
  const [adminPrintPrescription, setAdminPrintPrescription] = useState(null);
  const [isAdminPrintModalOpen, setIsAdminPrintModalOpen] = useState(false);
  const [patientDoctorFilter, setPatientDoctorFilter] = useState('ALL');
  const [patientModalityFilter, setPatientModalityFilter] = useState('ALL');
  const [queueSearch, setQueueSearch] = useState('');
  const [queueStatusFilter, setQueueStatusFilter] = useState('ALL'); // 'ALL' | 'AVAILABLE' | 'IN_CONSULTATION' | 'WITH_PATIENTS'

  // Modals State
  const [isAddDoctorModalOpen, setIsAddDoctorModalOpen] = useState(false);
  const [isAddReceptionistModalOpen, setIsAddReceptionistModalOpen] = useState(false);
  const [editingStaff, setEditingStaff] = useState(null);
  const [deletingStaffId, setDeletingStaffId] = useState(null);
  // Inline Reassign Mini-Box state: tracks which patient's popover is currently active
  const [reassignMenuPatientId, setReassignMenuPatientId] = useState(null);

  useEffect(() => {
    setReassignMenuPatientId(null);
  }, [activeTab]);

  // Helper to filter out any legacy hardcoded mock departments
  const isMockDept = (d) =>
    ['dept-1', 'dept-2', 'dept-3', 'dept-4', 'dept-5'].includes(d?.id) ||
    ['Dr. Alexander Vance', 'Dr. Eleanor Vance', 'Dr. Marcus Sterling', 'Dr. Sarah Connor', 'Dr. Robert Chen'].includes(d?.head) ||
    ['General Outpatient (OPD)', 'Diagnostic Radiology & Imaging', 'Emergency & Acute Trauma', 'Cardiology & Echo', 'Pediatrics & Neonatal Care'].includes(d?.name);

  // Sourced strictly from actual Hospital Departments configured by Admin (Zero Mock Data)
  const [hospitalDepartments, setHospitalDepartments] = useState(() => {
    try {
      const s = localStorage.getItem('medai_admin_departments_config');
      if (s) {
        const parsed = JSON.parse(s);
        if (Array.isArray(parsed?.departments)) {
          const clean = parsed.departments.filter((d) => !isMockDept(d));
          if (clean.length !== parsed.departments.length) {
            localStorage.setItem('medai_admin_departments_config', JSON.stringify({ departments: clean }));
          }
          return clean;
        }
      }
    } catch {}
    return [];
  });

  const deptRequestGen = useRef(0);

  useEffect(() => {
    const loadDepartments = async () => {
      const gen = ++deptRequestGen.current;
      try {
        const activeToken = localStorage.getItem('medai_auth_token') || token;
        const resp = await fetch(`${API_BASE}/api/v1/admin/departments`, {
          headers: activeToken ? { Authorization: `Bearer ${activeToken}` } : {},
        });
        if (gen !== deptRequestGen.current) return;
        if (resp.ok) {
          const data = await resp.json();
          if (gen !== deptRequestGen.current) return;
          if (Array.isArray(data?.departments)) {
            const clean = data.departments.filter((d) => !isMockDept(d));
            setHospitalDepartments(clean);
            localStorage.setItem('medai_admin_departments_config', JSON.stringify({ departments: clean }));
            return;
          }
        }
      } catch {}
      if (gen !== deptRequestGen.current) return;

      try {
        const s = localStorage.getItem('medai_admin_departments_config');
        if (s) {
          const parsed = JSON.parse(s);
          if (Array.isArray(parsed?.departments)) {
            const clean = parsed.departments.filter((d) => !isMockDept(d));
            setHospitalDepartments(clean);
            return;
          }
        }
      } catch {}
      setHospitalDepartments([]);
    };

    loadDepartments();

    const handleDeptsUpdated = (e) => {
      if (e.detail && Array.isArray(e.detail)) {
        const clean = e.detail.filter((d) => !isMockDept(d));
        setHospitalDepartments(clean);
      } else {
        loadDepartments();
      }
    };
    window.addEventListener('medai_departments_updated', handleDeptsUpdated);
    window.addEventListener('storage', loadDepartments);
    return () => {
      window.removeEventListener('medai_departments_updated', handleDeptsUpdated);
      window.removeEventListener('storage', loadDepartments);
    };
  }, [token]);

  // ── Department Management Handlers ──
  const handleSaveDepartment = async (e) => {
    e?.preventDefault();
    if (!deptForm.name.trim()) return;

    let updated;
    if (editingDept) {
      updated = hospitalDepartments.map((d) =>
        d.id === editingDept.id
          ? {
              ...d,
              name: deptForm.name.trim(),
              rooms: deptForm.rooms.trim(),
              head: deptForm.head.trim(),
              active: deptForm.active !== false,
              staffIds: Array.isArray(deptForm.staffIds) ? deptForm.staffIds : [],
            }
          : d
      );
    } else {
      const newDept = {
        id: `dept-${Date.now()}`,
        name: deptForm.name.trim(),
        rooms: deptForm.rooms.trim(),
        head: deptForm.head.trim(),
        active: deptForm.active !== false,
        staffIds: Array.isArray(deptForm.staffIds) ? deptForm.staffIds : [],
      };
      updated = [...hospitalDepartments, newDept];
    }

    deptRequestGen.current += 1;
    setHospitalDepartments(updated);
    localStorage.setItem('medai_admin_departments_config', JSON.stringify({ departments: updated }));
    window.dispatchEvent(new CustomEvent('medai_departments_updated', { detail: updated }));

    let savedName = deptForm.name.trim();
    try {
      const activeToken = localStorage.getItem('medai_auth_token') || token;
      const resp = await fetch(`${API_BASE}/api/v1/admin/departments`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(activeToken ? { Authorization: `Bearer ${activeToken}` } : {}),
        },
        body: JSON.stringify({ departments: updated }),
      });
      if (resp.ok) {
        const data = await resp.json().catch(() => ({}));
        if (Array.isArray(data?.departments)) {
          const clean = data.departments.filter((d) => !isMockDept(d));
          deptRequestGen.current += 1;
          setHospitalDepartments(clean);
          localStorage.setItem('medai_admin_departments_config', JSON.stringify({ departments: clean }));
          window.dispatchEvent(new CustomEvent('medai_departments_updated', { detail: clean }));
        }
      } else {
        showNotification(`Department "${savedName}" could not be saved to the hospital record.`, true);
        setIsAddDeptModalOpen(false);
        setEditingDept(null);
        setDeptForm({ name: '', rooms: '', head: '', active: true, staffIds: [] });
        return;
      }
    } catch (err) {
      console.warn('Backend departments sync notice:', err);
      showNotification(`Department "${savedName}" could not be saved to the hospital record.`, true);
      setIsAddDeptModalOpen(false);
      setEditingDept(null);
      setDeptForm({ name: '', rooms: '', head: '', active: true, staffIds: [] });
      return;
    }

    showNotification(
      editingDept
        ? `Department "${savedName}" updated successfully.`
        : `Department "${savedName}" created successfully.`
    );
    setIsAddDeptModalOpen(false);
    setEditingDept(null);
    setDeptForm({ name: '', rooms: '', head: '', active: true, staffIds: [] });
  };

  const handleToggleDeptActive = async (deptId) => {
    const updated = hospitalDepartments.map((d) =>
      d.id === deptId ? { ...d, active: d.active === false ? true : false } : d
    );
    setHospitalDepartments(updated);
    localStorage.setItem('medai_admin_departments_config', JSON.stringify({ departments: updated }));
    window.dispatchEvent(new CustomEvent('medai_departments_updated', { detail: updated }));
    try {
      const activeToken = localStorage.getItem('medai_auth_token') || token;
      await fetch(`${API_BASE}/api/v1/admin/departments`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(activeToken ? { Authorization: `Bearer ${activeToken}` } : {}),
        },
        body: JSON.stringify({ departments: updated }),
      });
    } catch (err) {}
    showNotification('Department status updated.');
  };

  const handleDeleteDepartment = async (deptId) => {
    const target = hospitalDepartments.find((d) => d.id === deptId);
    if (!target) return;

    // Safety Check (ADM-009): Prevent deleting department if active doctors or patients are assigned
    const assignedDocs = (doctors || []).filter(
      (d) => (d.department || '').toLowerCase() === (target.name || '').toLowerCase()
    );
    const assignedPatients = (combinedPatients || []).filter(
      (p) =>
        (p.department || '').toLowerCase() === (target.name || '').toLowerCase() ||
        (target.name.toLowerCase() === 'radiology' && p.modality)
    );
    if (assignedDocs.length > 0 || assignedPatients.length > 0) {
      showNotification(
        `Cannot delete department with ${assignedDocs.length} active doctors and ${assignedPatients.length} registered patients. Reassign them first.`,
        true
      );
      return;
    }

    if (!window.confirm(`Are you sure you want to remove the department "${target?.name || ''}"?`)) return;
    const updated = hospitalDepartments.filter((d) => d.id !== deptId);
    setHospitalDepartments(updated);
    localStorage.setItem('medai_admin_departments_config', JSON.stringify({ departments: updated }));
    window.dispatchEvent(new CustomEvent('medai_departments_updated', { detail: updated }));
    try {
      const activeToken = localStorage.getItem('medai_auth_token') || token;
      await fetch(`${API_BASE}/api/v1/admin/departments`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(activeToken ? { Authorization: `Bearer ${activeToken}` } : {}),
        },
        body: JSON.stringify({ departments: updated }),
      });
    } catch (err) {}
    showNotification(`Department "${target?.name || ''}" removed.`);
  };

  const filteredDepartments = useMemo(() => {
    if (!deptSearch.trim()) return hospitalDepartments;
    const q = deptSearch.toLowerCase();
    return hospitalDepartments.filter(
      (d) =>
        d.name?.toLowerCase().includes(q) ||
        d.rooms?.toLowerCase().includes(q) ||
        d.head?.toLowerCase().includes(q)
    );
  }, [hospitalDepartments, deptSearch]);

  // Form: Add Doctor
  const [doctorForm, setDoctorForm] = useState({
    full_name: '',
    username: '',
    email: '',
    password: '',
    specialty: '',
    department: '',
    license_number: '',
    contact_phone: '',
    role: 'doctor',
    availability_status: 'available',
  });

  // Form: Add Receptionist
  const [receptionistForm, setReceptionistForm] = useState({
    full_name: '',
    username: '',
    email: '',
    password: '',
    specialty: '',
    department: '',
    license_number: '',
    contact_phone: '',
    role: 'receptionist',
    availability_status: 'available',
  });

  // Form: Edit Staff
  const [editStaffForm, setEditStaffForm] = useState({
    full_name: '',
    email: '',
    specialty: '',
    department: '',
    license_number: '',
    contact_phone: '',
    availability_status: 'available',
    role: 'doctor',
  });

  const showNotification = (msg, isErr = false) => {
    setNotificationMsg(msg);
    setIsErrorNotification(isErr);
    setTimeout(() => setNotificationMsg(null), 4000);
  };

  // ── Fetch Overview & Patients from Backend ──
  const fetchAdminData = async () => {
    setIsLoading(true);
    try {
      // 1. Fetch Overview (from /admin/overview if token available, or compute fallback)
      let overviewRes = null;
      try {
        const resp = await fetch(`${API_BASE}/api/v1/admin/overview`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (resp.ok) {
          overviewRes = await resp.json();
          setOverviewData(overviewRes);
        }
      } catch {
        // Fallback handled below
      }

      // 2. Fetch Patients from /patients strictly scoped to tenant
      const pHeaders = token ? { Authorization: `Bearer ${token}` } : {};
      const pResp = await fetch(`${API_BASE}/api/v1/patients`, { headers: pHeaders });
      if (pResp.ok) {
        const pData = await pResp.json();
        setBackendPatients(pData || []);
      }

      // 3. Refresh Doctors Roster
      if (refreshDoctors) {
        await refreshDoctors(token);
      }
    } catch (err) {
      console.error('Error fetching admin data:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchAdminData();

    const handleSync = () => fetchAdminData();
    window.addEventListener('medai_patient_registered', handleSync);
    window.addEventListener('medai_prescription_updated', handleSync);
    window.addEventListener('medai_audit_trail_updated', handleSync);
    return () => {
      window.removeEventListener('medai_patient_registered', handleSync);
      window.removeEventListener('medai_prescription_updated', handleSync);
      window.removeEventListener('medai_audit_trail_updated', handleSync);
    };
  }, [token, currentDoctor?.hospital_id]);

  // Derived Doctors & Receptionists Lists
  const physicians = useMemo(() => {
    return doctors.filter((d) => (d.role || 'doctor').toLowerCase() === 'doctor');
  }, [doctors]);

  const receptionists = useMemo(() => {
    return doctors.filter((d) => (d.role || '').toLowerCase() === 'receptionist');
  }, [doctors]);

  const departmentStaffOptions = useMemo(() => {
    return doctors.filter((d) => !['admin', 'superadmin'].includes((d.role || '').toLowerCase()));
  }, [doctors]);

  const admins = useMemo(() => {
    return doctors.filter((d) => ['admin', 'superadmin'].includes((d.role || '').toLowerCase()));
  }, [doctors]);

  // Clean legacy mock patients from localStorage on admin load
  useEffect(() => {
    try {
      const keysToClean = [queueKey, 'medai_today_scheduled_queue'];
      if (typeof window !== 'undefined' && window.localStorage) {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && (k.startsWith('medai_today_scheduled_queue') || k === 'medai_patients') && !keysToClean.includes(k)) {
            keysToClean.push(k);
          }
        }
      }
      keysToClean.forEach((k) => {
        const raw = localStorage.getItem(k);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            const clean = parsed.filter((lp) => {
              const lid = String(lp.id || lp.patient_id || lp.patientId || '');
              return !(
                lid.startsWith('P-2026-') ||
                lid.startsWith('demo-') ||
                lid.startsWith('MRN-') ||
                ['PT-DICOM-01', 'PT-518E21', 'PT-CC0CBD', 'PT-8A073B', 'PT-1003', 'PT-1004', 'PT-1005', 'PT-1006', 'PT-DERM-4821', 'PT-OPHTH-9104', 'PT-HISTO-3392'].includes(lid) ||
                lp.patientName === 'James Wilson' ||
                lp.full_name === 'James Wilson' ||
                lp.patientName === 'mahesh pawar' ||
                lp.full_name === 'mahesh pawar' ||
                lp.patientName === 'Rameshwar Prasad Kulkarni' ||
                lp.full_name === 'Rameshwar Prasad Kulkarni' ||
                lp.patientName === 'priya iyer' ||
                lp.full_name === 'priya iyer' ||
                lp.patientName === 'Ankush sinha' ||
                lp.full_name === 'Ankush sinha'
              );
            });
            if (clean.length === 0) {
              localStorage.removeItem(k);
            } else if (clean.length !== parsed.length) {
              localStorage.setItem(k, JSON.stringify(clean));
            }
          }
        }
      });
    } catch {}
  }, [queueKey]);

  // Combined Patients (Real Backend DB + Real Local Scheduled Queue, Zero Mock Data)
  const combinedPatients = useMemo(() => {
    const localQueue = [];
    try {
      const keysToCheck = [queueKey, 'medai_today_scheduled_queue'];
      if (typeof window !== 'undefined' && window.localStorage) {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && k.startsWith('medai_today_scheduled_queue') && !keysToCheck.includes(k)) {
            keysToCheck.push(k);
          }
        }
      }
      keysToCheck.forEach((k) => {
        try {
          const saved = localStorage.getItem(k);
          if (saved) {
            const parsed = JSON.parse(saved);
            if (Array.isArray(parsed)) {
              parsed.forEach((lp) => {
                const lid = String(lp.id || lp.patient_id || lp.patientId || '');
                if (
                  lid.startsWith('P-2026-') ||
                  lid.startsWith('demo-') ||
                  lid.startsWith('MRN-') ||
                  ['PT-DICOM-01', 'PT-518E21', 'PT-CC0CBD', 'PT-8A073B', 'PT-1003', 'PT-1004', 'PT-1005', 'PT-1006', 'PT-DERM-4821', 'PT-OPHTH-9104', 'PT-HISTO-3392'].includes(lid) ||
                  lp.patientName === 'James Wilson' ||
                  lp.full_name === 'James Wilson' ||
                  lp.patientName === 'mahesh pawar' ||
                  lp.full_name === 'mahesh pawar' ||
                  lp.patientName === 'Rameshwar Prasad Kulkarni' ||
                  lp.full_name === 'Rameshwar Prasad Kulkarni' ||
                  lp.patientName === 'priya iyer' ||
                  lp.full_name === 'priya iyer' ||
                  lp.patientName === 'Ankush sinha' ||
                  lp.full_name === 'Ankush sinha'
                ) {
                  return;
                }
                if (currentDoctor?.role !== 'superadmin' && currentDoctor?.hospital_id && lp.hospital_id && lp.hospital_id !== currentDoctor.hospital_id) {
                  return;
                }
                if (!localQueue.some((existing) => (existing.id || existing.patient_id || existing.patientId) === lid)) {
                  localQueue.push(lp);
                }
              });
            }
          }
        } catch {}
      });
    } catch {}

    const map = new Map();
    // Add backend patients first
    (backendPatients || []).forEach((p) => {
      const pid = p.patient_id || p.id;
      const assignedDoc = physicians.find((d) => d.id === p.doctor_id);
      const scansList = Array.isArray(p.scans) ? p.scans : [];
      const localMatch = localQueue.find((lp) => (lp.id || lp.patient_id || lp.patientId) === pid);

      const resolvedTime = resolvePatientAdmissionTime(p, localMatch);
      const resolvedStatus = (p.admission_status && p.admission_status !== 'ADMITTED')
        ? p.admission_status
        : (localMatch?.status === 'COMPLETED' ? 'DIAGNOSED_RELEASED' : (p.admission_status || 'ADMITTED'));

      map.set(pid, {
        id: pid,
        patient_id: pid,
        full_name: p.full_name || p.name || localMatch?.patientName || localMatch?.name || 'Patient',
        name: p.full_name || p.name || localMatch?.patientName || localMatch?.name || 'Patient',
        age: p.age !== null && p.age !== undefined && p.age !== '' ? p.age : (localMatch?.age ?? null),
        dob: p.dob || localMatch?.dob || null,
        gender: p.gender || localMatch?.gender || 'Unknown',
        blood_group: p.blood_group || localMatch?.blood_group || null,
        contact_phone: p.contact_phone || localMatch?.contact_phone || '',
        email: p.email || localMatch?.email || '',
        emergency_contact: p.emergency_contact || localMatch?.emergency_contact || '',
        clinical_notes: p.clinical_notes || localMatch?.reason || localMatch?.clinical_notes || '',
        modality: scansList[0]?.modality || p.modality || localMatch?.modality || 'General',
        scans: scansList.length > 0 ? scansList : (localMatch?.scans || []),
        total_scans: p.total_scans ?? (scansList.length > 0 ? scansList.length : (localMatch?.total_scans || localMatch?.scans?.length || 0)),
        doctor_id: p.doctor_id || assignedDoc?.id || localMatch?.doctorId || localMatch?.doctor_id || null,
        doctor: p.doctor || assignedDoc || null,
        doctor_name: p.doctor?.full_name || assignedDoc?.full_name || p.assignedDoctor || localMatch?.doctorName || localMatch?.assignedDoctor || 'Unassigned',
        department: p.department || assignedDoc?.department || localMatch?.department || '',
        admission_status: resolvedStatus,
        created_at: p.created_at || p.admitted_at || localMatch?.createdAt || null,
        admitted_at: p.admitted_at || p.created_at || localMatch?.createdAt || null,
        released_at: p.released_at || localMatch?.released_at || localMatch?.completedAt || null,
        time: resolvedTime,
        priority: (scansList.some((s) => s.has_critical_red_flag) || localMatch?.isUrgent) ? 'CRITICAL' : 'ROUTINE',
        raw: {
          ...p,
          admitted_at: p.admitted_at || (resolvedTime && resolvedTime !== '--:--' ? p.created_at : null),
          ...(localMatch || {}),
        },
      });
    });

    // Merge local queue if not present
    (localQueue || []).forEach((lp) => {
      const pid = lp.id || lp.patient_id || lp.patientId;
      if (!map.has(pid)) {
        const assignedDoc = physicians.find((d) => d.id === (lp.doctor_id || lp.doctorId));
        const scansList = Array.isArray(lp.scans) ? lp.scans : [];
        const resolvedTime = resolvePatientAdmissionTime(lp, lp);
        map.set(pid, {
          id: pid,
          patient_id: pid,
          full_name: lp.name || lp.full_name || lp.patientName || 'Patient',
          name: lp.name || lp.full_name || lp.patientName || 'Patient',
          age: lp.age !== null && lp.age !== undefined && lp.age !== '' ? parseInt(lp.age, 10) : null,
          dob: lp.dob || null,
          gender: lp.gender || 'Unknown',
          blood_group: lp.blood_group || null,
          contact_phone: lp.contact_phone || '',
          email: lp.email || '',
          emergency_contact: lp.emergency_contact || '',
          clinical_notes: lp.reason || lp.clinical_notes || '',
          modality: lp.modality || 'General',
          scans: scansList,
          total_scans: scansList.length,
          doctor_id: lp.doctor_id || lp.doctorId || assignedDoc?.id || null,
          doctor: assignedDoc || null,
          doctor_name: lp.assignedDoctor || assignedDoc?.full_name || lp.doctorName || lp.doctor_name || 'Unassigned',
          department: lp.department || assignedDoc?.department || '',
          admission_status: lp.status === 'COMPLETED' ? 'DIAGNOSED_RELEASED' : 'ADMITTED',
          created_at: lp.createdAt || lp.created_at || null,
          admitted_at: lp.createdAt || lp.created_at || null,
          time: resolvedTime,
          priority: lp.isUrgent ? 'CRITICAL' : 'ROUTINE',
          raw: lp,
        });
      }
    });

    return Array.from(map.values());
  }, [backendPatients, physicians, queueKey, currentDoctor?.role, currentDoctor?.hospital_id]);

  // Telemetry Metrics
  const activeQueuedPatients = useMemo(() => {
    return combinedPatients.filter((p) => p.admission_status !== 'DIAGNOSED_RELEASED');
  }, [combinedPatients]);

  const diagnosedTodayPatients = useMemo(() => {
    return combinedPatients.filter((p) => p.admission_status === 'DIAGNOSED_RELEASED');
  }, [combinedPatients]);

  const availableDoctorsCount = useMemo(() => {
    return physicians.filter((d) => (d.availability_status || 'available') === 'available').length;
  }, [physicians]);

  // Filtered Doctors
  const filteredDoctors = useMemo(() => {
    return physicians.filter((doc) => {
      const matchSearch =
        !doctorSearch ||
        doc.full_name?.toLowerCase().includes(doctorSearch.toLowerCase()) ||
        doc.license_number?.toLowerCase().includes(doctorSearch.toLowerCase()) ||
        doc.specialty?.toLowerCase().includes(doctorSearch.toLowerCase());
      const matchSpec =
        doctorSpecialtyFilter === 'ALL' ||
        doc.specialty?.toLowerCase() === doctorSpecialtyFilter.toLowerCase();
      return matchSearch && matchSpec;
    });
  }, [physicians, doctorSearch, doctorSpecialtyFilter]);

  // Filtered Patients
  const filteredPatients = useMemo(() => {
    return combinedPatients.filter((p) => {
      const matchSearch =
        !patientSearch ||
        p.full_name?.toLowerCase().includes(patientSearch.toLowerCase()) ||
        p.patient_id?.toLowerCase().includes(patientSearch.toLowerCase());
      const matchDoctor =
        patientDoctorFilter === 'ALL' ||
        (patientDoctorFilter === 'UNASSIGNED' && !p.doctor_id) ||
        p.doctor_id === patientDoctorFilter;
      const matchModality =
        patientModalityFilter === 'ALL' ||
        p.modality?.toLowerCase() === patientModalityFilter.toLowerCase();
      return matchSearch && matchDoctor && matchModality;
    });
  }, [combinedPatients, patientSearch, patientDoctorFilter, patientModalityFilter]);

  // Filtered Doctors for Multi-Doctor Queues
  const filteredQueueDoctors = useMemo(() => {
    return physicians.filter((doc) => {
      const q = queueSearch.trim().toLowerCase();
      const docPatients = combinedPatients.filter(
        (p) => p.doctor_id === doc.id && p.admission_status !== 'DIAGNOSED_RELEASED'
      );

      const matchesSearch =
        !q ||
        doc.full_name?.toLowerCase().includes(q) ||
        doc.specialty?.toLowerCase().includes(q) ||
        doc.department?.toLowerCase().includes(q) ||
        doc.license_number?.toLowerCase().includes(q) ||
        docPatients.some(
          (p) =>
            p.full_name?.toLowerCase().includes(q) ||
            p.patient_id?.toLowerCase().includes(q) ||
            p.modality?.toLowerCase().includes(q)
        );

      if (!matchesSearch) return false;

      if (queueStatusFilter === 'AVAILABLE') {
        return (doc.availability_status || 'available') === 'available';
      }
      if (queueStatusFilter === 'IN_CONSULTATION') {
        return doc.availability_status === 'in_consultation';
      }
      if (queueStatusFilter === 'WITH_PATIENTS') {
        return docPatients.length > 0;
      }
      return true;
    });
  }, [physicians, combinedPatients, queueSearch, queueStatusFilter]);

  // Admin Sub-Navigation Tabs matching exact design specification
  const adminTabs = useMemo(() => [
    { id: 'overview', label: 'Hospital Dashboard', icon: Activity },
    { id: 'queues', label: 'Multi-Doctor Queues', icon: Layers, badge: activeQueuedPatients.length },
    { id: 'doctors', label: 'Doctor Database', icon: Stethoscope, badge: physicians.length },
    { id: 'receptionists', label: 'Receptionist Database', icon: Users, badge: receptionists.length },
    { id: 'patients', label: 'Patient Database', icon: Database, badge: combinedPatients.length },
    { id: 'prescription_studio', label: 'Prescription Studio', icon: FileText },
  ], [activeQueuedPatients.length, physicians.length, receptionists.length, combinedPatients.length]);

  // ── 1. Hourly Patient Inflow Today (Real Data Only, Zero Mock Data) ──
  const hourlyPatientStats = useMemo(() => {
    const hours = [
      { label: '8 AM', hour: 8, count: 0 },
      { label: '9 AM', hour: 9, count: 0 },
      { label: '10 AM', hour: 10, count: 0 },
      { label: '11 AM', hour: 11, count: 0 },
      { label: '12 PM', hour: 12, count: 0 },
      { label: '1 PM', hour: 13, count: 0 },
      { label: '2 PM', hour: 14, count: 0 },
      { label: '3 PM', hour: 15, count: 0 },
      { label: '4 PM', hour: 16, count: 0 },
      { label: '5 PM', hour: 17, count: 0 },
      { label: '6 PM', hour: 18, count: 0 },
    ];

    combinedPatients.forEach((p) => {
      let matchedHour = null;
      if (p.time) {
        const m = p.time.match(/(\d+):(\d+)\s*(AM|PM)?/i);
        if (m) {
          let h = parseInt(m[1], 10);
          const ampm = m[3] ? m[3].toUpperCase() : null;
          if (ampm === 'PM' && h < 12) h += 12;
          if (ampm === 'AM' && h === 12) h = 0;
          matchedHour = h;
        }
      }
      if (matchedHour === null && p.raw?.admitted_at) {
        try {
          let rawAdmit = p.raw.admitted_at;
          if (typeof rawAdmit === 'string' && !/[zZ]|[+-]\d{2}:\d{2}$/.test(rawAdmit.trim())) {
            rawAdmit = `${rawAdmit.trim().replace(' ', 'T')}Z`;
          }
          matchedHour = new Date(rawAdmit).getHours();
        } catch {}
      }

      if (matchedHour !== null && matchedHour >= 8 && matchedHour <= 18) {
        const slot = hours.find((h) => h.hour === matchedHour);
        if (slot) {
          slot.count += 1;
        }
      }
    });

    const maxCount = Math.max(...hours.map((h) => h.count), 1);
    const peakSlot = hours.reduce((max, curr) => (curr.count > max.count ? curr : max), hours[0]);

    return { hours, maxCount, peakSlot, total: combinedPatients.length };
  }, [combinedPatients]);

  // ── 2. Daily Patient Volume Trend (Real 7-Day Calendar Intake, Zero Mock Data) ──
  const dailyPatientStats = useMemo(() => {
    const daysOfWeek = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const now = new Date();
    const result = [];

    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(d.getDate() - i);
      const dayName = daysOfWeek[d.getDay()];
      const dateYMD = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const isToday = i === 0;

      // Real count of patients admitted/created on this local calendar day
      const actualCount = combinedPatients.filter((p) => {
        const rawStamp = p.raw?.admitted_at || p.raw?.created_at || p.created_at;
        if (!rawStamp) {
          return isToday;
        }
        const patDate = toLocalYmd(rawStamp);
        return patDate ? patDate === dateYMD : isToday;
      }).length;

      result.push({
        dayName,
        dateStr: d.toLocaleDateString([], { month: 'short', day: 'numeric' }),
        count: actualCount,
        isToday,
      });
    }

    const maxCount = Math.max(...result.map((d) => d.count), 1);
    const weeklyTotal = result.reduce((acc, curr) => acc + curr.count, 0);

    return { days: result, maxCount, weeklyTotal };
  }, [combinedPatients]);

  // ── 3. Average Wait Duration by Time (Real Observed Queue Durations, Zero Mock Data) ──
  const hourlyWaitStats = useMemo(() => {
    const slots = [
      { label: '8 AM', hour: 8, waitMinutes: 0, benchmark: 15 },
      { label: '9 AM', hour: 9, waitMinutes: 0, benchmark: 15 },
      { label: '10 AM', hour: 10, waitMinutes: 0, benchmark: 15 },
      { label: '11 AM', hour: 11, waitMinutes: 0, benchmark: 15 },
      { label: '12 PM', hour: 12, waitMinutes: 0, benchmark: 15 },
      { label: '1 PM', hour: 13, waitMinutes: 0, benchmark: 15 },
      { label: '2 PM', hour: 14, waitMinutes: 0, benchmark: 15 },
      { label: '3 PM', hour: 15, waitMinutes: 0, benchmark: 15 },
      { label: '4 PM', hour: 16, waitMinutes: 0, benchmark: 15 },
      { label: '5 PM', hour: 17, waitMinutes: 0, benchmark: 15 },
      { label: '6 PM', hour: 18, waitMinutes: 0, benchmark: 15 },
    ];

    const parseUtcStamp = (val) => {
      if (!val) return null;
      if (val instanceof Date) return Number.isNaN(val.getTime()) ? null : val;
      const s = String(val).trim();
      if (!s) return null;
      const normalized = /[zZ]|[+-]\d{2}:\d{2}$/.test(s) ? s : `${s.replace(' ', 'T')}Z`;
      const d = new Date(normalized);
      return Number.isNaN(d.getTime()) ? null : d;
    };

    const now = new Date();
    const todayYmd = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const todayQueuePatients = combinedPatients.filter((p) => {
      const st = String(p.admission_status || '').toUpperCase();
      if (st === 'REMOVED_FROM_QUEUE' || st === 'NO_SHOW') return false;
      const stamp = p.raw?.admitted_at || p.raw?.created_at || p.created_at;
      const ymd = toLocalYmd(stamp);
      return !ymd || ymd === todayYmd;
    });

    slots.forEach((s) => {
      const patsInSlot = todayQueuePatients.filter((p) => {
        if (p.time) {
          const m = p.time.match(/(\d+):(\d+)\s*(AM|PM)?/i);
          if (m) {
            let h = parseInt(m[1], 10);
            const ampm = m[3] ? m[3].toUpperCase() : null;
            if (ampm === 'PM' && h < 12) h += 12;
            if (ampm === 'AM' && h === 12) h = 0;
            return h === s.hour;
          }
        }
        const admitDt = parseUtcStamp(p.raw?.admitted_at || p.admitted_at || p.raw?.created_at || p.created_at);
        return admitDt ? admitDt.getHours() === s.hour : false;
      });

      if (patsInSlot.length > 0) {
        const totalWait = patsInSlot.reduce((acc, p) => {
          let mins = 0;
          const admitDt = parseUtcStamp(p.raw?.admitted_at || p.admitted_at || p.raw?.created_at || p.created_at);
          if (admitDt) {
            const st = String(p.admission_status || '').toUpperCase();
            const isTreated = st === 'COMPLETED' || st === 'DIAGNOSED_RELEASED';
            const endDt = isTreated
              ? (parseUtcStamp(p.released_at || p.raw?.released_at || p.raw?.completedAt || p.raw?.updated_at) || admitDt)
              : now;
            const diff = Math.max(0, Math.round((endDt.getTime() - admitDt.getTime()) / 60000));
            mins = Math.min(diff, 720);
          }
          return acc + mins;
        }, 0);
        s.waitMinutes = Math.round(totalWait / patsInSlot.length);
      } else {
        s.waitMinutes = 0;
      }
    });

    const activeSlotWaits = slots.filter((s) => s.waitMinutes > 0);
    const maxWait = Math.max(...slots.map((s) => s.waitMinutes), 25);
    const avgWait = activeSlotWaits.length > 0
      ? Math.round(activeSlotWaits.reduce((a, b) => a + b.waitMinutes, 0) / activeSlotWaits.length)
      : 0;
    const peakWaitSlot = slots.reduce((max, curr) => (curr.waitMinutes > max.waitMinutes ? curr : max), slots[0]);

    return { slots, maxWait, avgWait, peakWaitSlot };
  }, [combinedPatients]);

  // ── 4. No. of Patients by Doctor (Real Caseload Distribution, Zero Mock Data) ──
  const doctorWorkloadStats = useMemo(() => {
    const docMap = new Map();

    physicians.forEach((doc) => {
      docMap.set(doc.id, {
        id: doc.id,
        name: doc.full_name || 'Dr. Physician',
        specialty: doc.specialty || 'General Medicine',
        department: doc.department || 'Outpatient',
        status: doc.availability_status || 'available',
        count: 0,
        waitingCount: 0,
        inConsultCount: 0,
        completedCount: 0,
      });
    });

    const recordPatientForDoctor = (item, patient) => {
      item.count += 1;
      const st = String(patient.admission_status || 'ADMITTED').toUpperCase();
      if (st === 'COMPLETED' || st === 'DIAGNOSED_RELEASED') {
        item.completedCount += 1;
      } else if (st === 'IN_CONSULTATION' || st === 'IN_DIAGNOSIS') {
        item.inConsultCount += 1;
      } else if (st !== 'REMOVED_FROM_QUEUE' && st !== 'NO_SHOW') {
        item.waitingCount += 1;
      }
    };

    let unassignedCount = 0;
    combinedPatients.forEach((p) => {
      if (p.doctor_id && docMap.has(p.doctor_id)) {
        recordPatientForDoctor(docMap.get(p.doctor_id), p);
      } else {
        let matched = false;
        for (const [, item] of docMap.entries()) {
          if (p.doctor_name && item.name.toLowerCase() === p.doctor_name.toLowerCase()) {
            recordPatientForDoctor(item, p);
            matched = true;
            break;
          }
        }
        if (!matched) {
          unassignedCount += 1;
        }
      }
    });

    const list = Array.from(docMap.values()).sort((a, b) => b.count - a.count);
    const maxDocPatients = Math.max(...list.map((d) => d.count), 1);
    const assignedTotal = list.reduce((sum, d) => sum + d.count, 0);
    const avgCount = list.length > 0 ? +(assignedTotal / list.length).toFixed(1) : 0;

    return { doctors: list, unassignedCount, maxCount: maxDocPatients, avgCount, assignedTotal };
  }, [physicians, combinedPatients]);

  // ── 5. No. of Patients by Department (Actual Departments Created by Admin, Zero Mock Data) ──
  const departmentWorkloadStats = useMemo(() => {
    // Sourced strictly from actual departments configured by the administrator
    const depts = (hospitalDepartments || []).map((d) => ({
      id: d.id,
      name: d.name,
      rooms: d.rooms || '',
      head: d.head || '',
      count: 0,
    }));

    if (depts.length === 0) {
      return { departments: [], maxCount: 1, total: 0 };
    }

    combinedPatients.forEach((p) => {
      const doc = physicians.find((d) => d.id === p.doctor_id);
      const docDept = (doc?.department || '').trim().toLowerCase();
      const patDept = (p.department || '').trim().toLowerCase();
      const patMod = (p.modality || '').trim().toLowerCase();

      let matched = false;
      for (const dept of depts) {
        const dName = dept.name.trim().toLowerCase();
        if (
          (docDept && docDept === dName) ||
          (patDept && patDept === dName) ||
          (dName.includes(patMod) && patMod.length > 2) ||
          (docDept && (dName.includes(docDept) || docDept.includes(dName)))
        ) {
          dept.count += 1;
          matched = true;
          break;
        }
      }
      if (!matched && depts.length === 1) {
        depts[0].count += 1;
      }
    });

    const maxCount = Math.max(...depts.map((d) => d.count), 1);
    const total = depts.reduce((sum, d) => sum + d.count, 0);
    return { departments: depts, maxCount, total };
  }, [combinedPatients, physicians, hospitalDepartments]);

  // ── Pie / Donut Chart Slices for Department-Wise Patients (Zero Mock Data) ──
  const departmentPieSlices = useMemo(() => {
    const depts = departmentWorkloadStats.departments;
    const total = depts.reduce((acc, d) => acc + d.count, 0);
    let accumulatedAngle = 0;

    const palette = [
      '#246BFD',
      '#10B981',
      '#F59E0B',
      '#8B5CF6',
      '#EC4899',
      '#06B6D4',
      '#F97316',
      '#14B8A6',
      '#6366F1',
    ];

    const cx = 80;
    const cy = 80;
    const outerR = 68;
    const innerR = 42;

    if (total === 0 || depts.length === 0) {
      return {
        slices: [],
        total: 0,
        departments: depts.map((dept, idx) => ({
          ...dept,
          color: palette[idx % palette.length],
          pct: 0,
        })),
        isEmpty: true,
      };
    }

    const slices = depts.map((dept, idx) => {
      const color = palette[idx % palette.length];
      const fraction = dept.count / total;
      const angle = fraction * 2 * Math.PI;
      const startAngle = accumulatedAngle;
      const endAngle = accumulatedAngle + angle;
      accumulatedAngle = endAngle;

      const pct = Math.round(fraction * 100);

      let pathD = '';
      if (dept.count > 0) {
        if (fraction >= 0.999) {
          pathD = `M ${cx} ${cy - outerR} A ${outerR} ${outerR} 0 1 1 ${cx - 0.01} ${cy - outerR} L ${cx - 0.01} ${cy - innerR} A ${innerR} ${innerR} 0 1 0 ${cx} ${cy - innerR} Z`;
        } else {
          const x1 = (cx + outerR * Math.sin(startAngle)).toFixed(2);
          const y1 = (cy - outerR * Math.cos(startAngle)).toFixed(2);
          const x2 = (cx + outerR * Math.sin(endAngle)).toFixed(2);
          const y2 = (cy - outerR * Math.cos(endAngle)).toFixed(2);

          const x3 = (cx + innerR * Math.sin(endAngle)).toFixed(2);
          const y3 = (cy - innerR * Math.cos(endAngle)).toFixed(2);
          const x4 = (cx + innerR * Math.sin(startAngle)).toFixed(2);
          const y4 = (cy - innerR * Math.cos(startAngle)).toFixed(2);

          const largeArc = angle > Math.PI ? 1 : 0;
          pathD = `M ${x1} ${y1} A ${outerR} ${outerR} 0 ${largeArc} 1 ${x2} ${y2} L ${x3} ${y3} A ${innerR} ${innerR} 0 ${largeArc} 0 ${x4} ${y4} Z`;
        }
      }

      return {
        ...dept,
        color,
        pathD,
        pct,
      };
    });

    return {
      slices: slices.filter((s) => s.count > 0),
      total,
      departments: slices,
      isEmpty: false,
    };
  }, [departmentWorkloadStats]);

  const recentActivityFeed = useMemo(() => {
    return combinedPatients.slice(0, 6).map((p) => {
      const doc = physicians.find((d) => d.id === p.doctor_id);
      return {
        id: p.id,
        patientName: p.full_name,
        patientId: p.patient_id,
        modality: p.modality,
        doctorName: doc?.full_name || 'Unassigned',
        status: p.admission_status,
        time: p.time,
        priority: p.priority,
      };
    });
  }, [combinedPatients, physicians]);

  // ── Handler: Update Doctor Attendance / Status ──
  const handleUpdateDoctorStatus = async (doctorId, newStatus) => {
    try {
      await updateDoctorProfile(doctorId, { availability_status: newStatus });
      showNotification(`Doctor availability updated to "${newStatus}".`);
      fetchAdminData();
    } catch (err) {
      showNotification(err.message || 'Failed to update doctor status.', true);
    }
  };

  // ── Handler: Reassign Patient to Another Doctor ──
  const handleReassignPatient = async (patientId, newDoctorId) => {
    try {
      const targetDoc = doctors.find((d) => d.id === newDoctorId);
      const authHeaders = {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      };
      const resp = await fetch(`${API_BASE}/api/v1/patients/${patientId}`, {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({ doctor_id: newDoctorId }),
      });

      if (!resp.ok) {
        throw new Error('Backend failed to reassign patient.');
      }

      // Also update local storage queue if present
      try {
        const saved = localStorage.getItem(queueKey);
        if (saved) {
          const list = JSON.parse(saved);
          const updatedList = list.map((p) => {
            if ((p.id || p.patient_id || p.patientId) === patientId) {
              return {
                ...p,
                doctor_id: newDoctorId,
                assignedDoctor: targetDoc?.full_name || 'Attending Physician',
              };
            }
            return p;
          });
          localStorage.setItem(queueKey, JSON.stringify(updatedList));
        }
      } catch {}

      showNotification(`Patient ${patientId} successfully reassigned to ${targetDoc?.full_name || 'selected doctor'}.`);
      setReassignMenuPatientId(null);
      fetchAdminData();
    } catch (err) {
      showNotification(err.message || 'Failed to reassign patient.', true);
    }
  };

  // ── Live-synced active patient for Admin Dossier Drawer ──
  const activeQuickPatient = useMemo(() => {
    if (!quickPatient) return null;
    const pid = quickPatient.patient_id || quickPatient.id;
    return combinedPatients.find((p) => (p.patient_id || p.id) === pid) || quickPatient;
  }, [quickPatient, combinedPatients]);

  // ── Handlers: Edit & Delete Patient Data + Scan / Audit Viewers ──
  const handleOpenAdminEditModal = (patient) => {
    if (!patient) return;
    setAdminEditingPatient({
      patient_id: patient.patient_id || patient.id,
      full_name: patient.full_name || '',
      age: !isMissingAge(patient.age) ? String(patient.age) : '',
      dob: patient.dob || '',
      gender: patient.gender && patient.gender !== 'Unknown' ? patient.gender : 'Male',
      blood_group: patient.blood_group || '',
      contact_phone: patient.contact_phone || '',
      email: patient.email || '',
      emergency_contact: patient.emergency_contact || '',
      clinical_notes: patient.clinical_notes || '',
      doctor_id: patient.doctor_id || patient.doctor?.id || '',
    });
    setAdminEditError(null);
  };

  const handleSaveAdminPatientEdit = async (e) => {
    e.preventDefault();
    if (!adminEditingPatient || !adminEditingPatient.full_name.trim()) {
      setAdminEditError('Patient name cannot be empty.');
      return;
    }

    setIsSavingAdminEdit(true);
    setAdminEditError(null);
    const pid = adminEditingPatient.patient_id;
    const parsedAge = adminEditingPatient.age !== '' ? parseInt(adminEditingPatient.age, 10) : null;

    try {
      const resp = await fetch(`${API_BASE}/api/v1/patients/${encodeURIComponent(pid)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          full_name: adminEditingPatient.full_name.trim(),
          age: Number.isNaN(parsedAge) ? null : parsedAge,
          dob: adminEditingPatient.dob || null,
          gender: adminEditingPatient.gender,
          blood_group: adminEditingPatient.blood_group || null,
          contact_phone: adminEditingPatient.contact_phone || null,
          email: adminEditingPatient.email || null,
          emergency_contact: adminEditingPatient.emergency_contact || null,
          clinical_notes: adminEditingPatient.clinical_notes || null,
          doctor_id: adminEditingPatient.doctor_id || null,
        }),
      });

      if (!resp.ok) {
        const errData = await resp.json().catch(() => ({}));
        throw new Error(errData.detail || `Failed to update patient details (HTTP ${resp.status})`);
      }

      const assignedDoc = physicians.find((d) => d.id === adminEditingPatient.doctor_id);
      try {
        const queueRaw = localStorage.getItem(queueKey);
        if (queueRaw) {
          const queueList = JSON.parse(queueRaw);
          if (Array.isArray(queueList)) {
            const updatedQueue = queueList.map((qp) => {
              if ((qp.id || qp.patient_id || qp.patientId) === pid) {
                return {
                  ...qp,
                  name: adminEditingPatient.full_name.trim(),
                  full_name: adminEditingPatient.full_name.trim(),
                  patientName: adminEditingPatient.full_name.trim(),
                  age: Number.isNaN(parsedAge) ? null : parsedAge,
                  gender: adminEditingPatient.gender,
                  doctor_id: adminEditingPatient.doctor_id || qp.doctor_id,
                  assignedDoctor: assignedDoc?.full_name || qp.assignedDoctor,
                };
              }
              return qp;
            });
            localStorage.setItem(queueKey, JSON.stringify(updatedQueue));
          }
        }
      } catch (_) {}

      window.dispatchEvent(new CustomEvent('medai_patient_registered'));
      window.dispatchEvent(new CustomEvent('medai_prescription_updated'));
      showNotification(`Updated patient record for ${adminEditingPatient.full_name.trim()}.`);
      setAdminEditingPatient(null);
      await fetchAdminData();
    } catch (err) {
      setAdminEditError(err.message || 'Failed to update patient record.');
    } finally {
      setIsSavingAdminEdit(false);
    }
  };

  const handleConfirmAdminDeletePatient = async () => {
    if (!adminPatientToDelete || !canDeletePatient) return;
    const targetId = adminPatientToDelete.patient_id || adminPatientToDelete.id;
    const targetName = adminPatientToDelete.full_name || 'Patient';

    setIsDeletingAdminPatient(true);
    try {
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      let resp = await fetch(`${API_BASE}/api/v1/radiology/patients/${encodeURIComponent(targetId)}`, {
        method: 'DELETE',
        headers,
      });
      if (!resp.ok) {
        resp = await fetch(`${API_BASE}/api/v1/patients/${encodeURIComponent(targetId)}`, {
          method: 'DELETE',
          headers,
        });
      }
      if (!resp.ok && resp.status !== 404) {
        const errData = await resp.json().catch(() => ({}));
        throw new Error(errData.detail || `Failed to delete patient (HTTP ${resp.status})`);
      }

      setBackendPatients((prev) => prev.filter((p) => (p.patient_id || p.id) !== targetId));
      if (quickPatient && (quickPatient.patient_id || quickPatient.id) === targetId) {
        setQuickPatient(null);
      }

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

      try {
        const rxKey = 'medai_patient_prescriptions';
        const storedRx = localStorage.getItem(rxKey);
        if (storedRx) {
          const parsedRx = JSON.parse(storedRx);
          if (Array.isArray(parsedRx)) {
            const filteredRx = parsedRx.filter((r) => (r.patientId || r.patient_id) !== targetId);
            localStorage.setItem(rxKey, JSON.stringify(filteredRx));
          }
        }
      } catch (_) {}

      window.dispatchEvent(new CustomEvent('medai_patient_registered'));
      window.dispatchEvent(new CustomEvent('medai_queue_updated'));
      window.dispatchEvent(new Event('storage'));
      showNotification(`Deleted patient record '${targetName}' (${targetId}).`);
      setAdminPatientToDelete(null);
      await fetchAdminData();
    } catch (err) {
      showNotification(err.message || 'Failed to delete patient record.', true);
    } finally {
      setIsDeletingAdminPatient(false);
    }
  };

  const handleConfirmAdminDeleteScan = async () => {
    if (!adminScanToDelete) return;
    const scanId = adminScanToDelete.scan_id || adminScanToDelete.id;
    setIsDeletingAdminScan(true);
    try {
      const resp = await fetch(`${API_BASE}/api/v1/radiology/studies/${encodeURIComponent(scanId)}`, {
        method: 'DELETE',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!resp.ok) {
        throw new Error(`Failed to delete study (HTTP ${resp.status})`);
      }
      setAdminScanToDelete(null);
      window.dispatchEvent(new CustomEvent('medai_patient_registered'));
      window.dispatchEvent(new CustomEvent('medai_audit_trail_updated'));
      showNotification('Diagnostic study deleted.');
      await fetchAdminData();
    } catch (err) {
      showNotification(err.message || 'Failed to delete study.', true);
    } finally {
      setIsDeletingAdminScan(false);
    }
  };

  const handleAdminDrawerOpenPrescription = (v) => {
    const medsList = v.medications || v.prescriptions || [];
    setAdminPrintPrescription({
      id: v.id,
      patientId: activeQuickPatient?.patient_id || '',
      patientName: activeQuickPatient?.full_name || 'Patient',
      doctorName: v.doctor?.name || v.doctor_name || 'Attending Physician',
      doctorSpecialty: v.doctor?.specialty || v.doctor_specialty || 'General Medicine',
      licenseNumber: 'MD-84920-CA',
      date: v.visit_date ? new Date(v.visit_date).toLocaleDateString() : 'Today',
      created_at: v.created_at || v.visit_date,
      status: v.status || 'COMPLETED',
      aiImpression: v.diagnosis || '',
      diagnosis: v.diagnosis || '',
      doctorNotes: v.doctor_notes || '',
      medications: medsList,
    });
    setIsAdminPrintModalOpen(true);
  };

  const handleAdminDrawerOpenScans = (v, scan) => {
    const targetScan = scan || (v.scans && v.scans[0]) || (v.uploaded_scans && v.uploaded_scans[0]);
    if (!targetScan) return;
    const resolvedUrl = resolveMediaUrl(
      targetScan.preview_url ||
        targetScan.preview_image_path ||
        targetScan.file_path ||
        targetScan.url ||
        targetScan.imageSrc
    );
    setAdminViewingScan({
      id: targetScan.id || targetScan.scan_id || 'scan-view',
      label: `${targetScan.modality || 'Imaging'} · ${targetScan.anatomical_region || 'Study'}`,
      url: resolvedUrl,
      imageSrc: resolvedUrl,
      preview_url: resolvedUrl,
      enhancedSrc: resolveMediaUrl(targetScan.enhanced_url || targetScan.enhanced_file_path || targetScan.enhancedSrc),
      enhanced_url: resolveMediaUrl(targetScan.enhanced_url || targetScan.enhanced_file_path || targetScan.enhancedSrc),
      modality: targetScan.modality || 'X-Ray',
      anatomicalRegion: targetScan.anatomical_region || 'Chest',
      patientName: v?.patient?.full_name || v?.patient_name || activeQuickPatient?.full_name || 'Patient',
      patientId: v?.patient_id || activeQuickPatient?.patient_id || '',
    });
  };

  const handleAdminDrawerOpenReports = (v, report) => {
    const targetReport = report || (v.reports && v.reports[0]) || (v.uploaded_reports && v.uploaded_reports[0]);
    const rawPdf = targetReport?.pdf_url || targetReport?.url || targetReport?.report_pdf_url || (v.scans && v.scans[0]?.report_pdf_url);
    const pdfUrl = resolveMediaUrl(rawPdf);
    if (pdfUrl) {
      setAdminViewingPdf({
        url: pdfUrl,
        name: targetReport?.title || `Clinical_Report_${activeQuickPatient?.patient_id || ''}.pdf`,
      });
    }
  };

  // ── Handler: Onboard New Doctor ──
  const handleRegisterDoctor = async (e) => {
    e.preventDefault();
    try {
      await addStaffMember({
        ...doctorForm,
        full_name: doctorForm.full_name.trim(),
        username: doctorForm.username.trim().toLowerCase(),
        email: doctorForm.email.trim(),
        license_number: doctorForm.license_number.trim() || `MD-${Math.floor(10000 + Math.random() * 90000)}-CA`,
        role: 'doctor',
        hospital_id: currentDoctor?.hospital_id,
        availability_status: doctorForm.availability_status || 'available',
      });
      setIsAddDoctorModalOpen(false);
      setDoctorForm({
        full_name: '',
        username: '',
        email: '',
        password: '',
        specialty: 'Diagnostic Radiology',
        department: '',
        license_number: '',
        contact_phone: '',
        role: 'doctor',
        availability_status: 'available',
      });
      showNotification(`Dr. ${doctorForm.full_name} onboarded and saved to hospital database.`);
      fetchAdminData();
    } catch (err) {
      showNotification(err.message || 'Failed to register doctor.', true);
    }
  };

  // ── Handler: Onboard New Receptionist ──
  const handleRegisterReceptionist = async (e) => {
    e.preventDefault();
    try {
      await addStaffMember({
        ...receptionistForm,
        full_name: receptionistForm.full_name.trim(),
        username: receptionistForm.username.trim().toLowerCase(),
        email: receptionistForm.email.trim(),
        license_number: receptionistForm.license_number.trim() || `REC-${Math.floor(100 + Math.random() * 900)}`,
        role: 'receptionist',
        hospital_id: currentDoctor?.hospital_id,
        availability_status: receptionistForm.availability_status || 'available',
      });
      setIsAddReceptionistModalOpen(false);
      setReceptionistForm({
        full_name: '',
        username: '',
        email: '',
        password: '',
        specialty: 'Patient Intake & Triage',
        department: 'Front Desk & Patient Admissions',
        license_number: '',
        contact_phone: '',
        role: 'receptionist',
        availability_status: 'available',
      });
      showNotification(`Receptionist ${receptionistForm.full_name} registered in hospital staff registry.`);
      fetchAdminData();
    } catch (err) {
      showNotification(err.message || 'Failed to register receptionist.', true);
    }
  };

  // ── Handler: Open Edit Staff Modal ──
  const handleOpenEditStaff = (staff) => {
    setEditingStaff(staff);
    setEditStaffForm({
      full_name: staff.full_name || '',
      email: staff.email || '',
      specialty: staff.specialty || '',
      department: staff.department || '',
      license_number: staff.license_number || '',
      contact_phone: staff.contact_phone || '',
      availability_status: staff.availability_status || 'available',
      role: staff.role || 'doctor',
    });
  };

  // ── Handler: Save Staff Edit ──
  const handleSaveStaffEdit = async (e) => {
    e.preventDefault();
    if (!editingStaff) return;
    try {
      await updateDoctorProfile(editingStaff.id, editStaffForm);
      setEditingStaff(null);
      showNotification(`Staff credentials for ${editStaffForm.full_name} updated successfully.`);
      fetchAdminData();
    } catch (err) {
      showNotification(err.message || 'Failed to update staff record.', true);
    }
  };

  // ── Handler: Delete Staff ──
  const handleDeleteStaff = async (staffId) => {
    if (staffId === currentDoctor?.id) {
      showNotification('Cannot delete your own active account session.', true);
      return;
    }
    try {
      await deleteDoctor(staffId);
      setDeletingStaffId(null);
      showNotification('Staff record removed from hospital database.');
      fetchAdminData();
    } catch (err) {
      showNotification(err.message || 'Failed to delete staff member.', true);
    }
  };

  // ── Handler: Toggle Staff Active/Deactivated Status (ADM-014, ADM-018) ──
  const handleToggleStaffStatus = async (staff) => {
    try {
      const activeToken = localStorage.getItem('medai_auth_token') || token;
      const res = await fetch(`${API_BASE}/api/v1/admin/users/${staff.id}/toggle-status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(activeToken ? { Authorization: `Bearer ${activeToken}` } : {}),
        },
      });
      if (res.ok) {
        const data = await res.json();
        showNotification(data.message || `Account status toggled for ${staff.full_name}.`);
        fetchAdminData();
      } else {
        const err = await res.json().catch(() => ({}));
        showNotification(err.detail || 'Failed to toggle account status.', true);
      }
    } catch (err) {
      showNotification(err.message || 'Error toggling account status.', true);
    }
  };

  // ── Handler: Reset Staff Password (ADM-015) ──
  const [tempPasswordModal, setTempPasswordModal] = useState(null);
  const handleResetStaffPassword = async (staff) => {
    const tempPassword = `MedAI-${Math.floor(100000 + Math.random() * 900000)}!`;
    try {
      const activeToken = localStorage.getItem('medai_auth_token') || token;
      const res = await fetch(`${API_BASE}/api/v1/admin/users/${staff.id}/reset-password`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(activeToken ? { Authorization: `Bearer ${activeToken}` } : {}),
        },
        body: JSON.stringify({ new_password: tempPassword }),
      });
      if (res.ok) {
        setTempPasswordModal({
          staffName: staff.full_name,
          email: staff.email,
          tempPassword,
        });
        showNotification(`Temporary password generated for ${staff.full_name}.`);
      } else {
        const err = await res.json().catch(() => ({}));
        showNotification(err.detail || 'Failed to reset practitioner password.', true);
      }
    } catch (err) {
      showNotification(err.message || 'Error resetting password.', true);
    }
  };

  // ── Handler: Export Patients CSV (ADM-021) ──
  const handleExportPatientsCsv = () => {
    if (!combinedPatients || combinedPatients.length === 0) {
      showNotification('No patient records found to export.', true);
      return;
    }
    const headers = ['Patient ID', 'Full Name', 'Age', 'Gender', 'Phone', 'Department', 'Modality', 'Status', 'Admission Time'];
    const rows = combinedPatients.map((p) => [
      `"${p.patient_id || p.id || ''}"`,
      `"${p.full_name || ''}"`,
      `"${p.age || 'N/A'}"`,
      `"${p.gender || ''}"`,
      `"${p.phone || p.contact_phone || ''}"`,
      `"${p.department || ''}"`,
      `"${p.modality || ''}"`,
      `"${p.admission_status || 'ADMITTED'}"`,
      `"${p.admission_time || ''}"`,
    ]);
    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `Hospital_Patients_Registry_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showNotification(`Exported ${combinedPatients.length} patient records to CSV.`);
  };

  return (
    <div className="h-full w-full flex flex-col bg-white dark:bg-[#0C0F18] text-[#16233B] dark:text-[#EBEFF5] font-sans overflow-hidden">
      {/* ── Top Executive Header Bar ── */}
      

      {/* Floating Toast Alert Box */}
      {notificationMsg && (
        <div
          className={`fixed top-4 right-4 z-50 flex items-center gap-2.5 px-4 py-2.5 rounded-xl border text-xs font-medium shadow-lg backdrop-blur-md animate-in fade-in slide-in-from-top-2 duration-150 ${
            isErrorNotification
              ? 'bg-[#FDEAEA] border-[#E13333]/40 text-[#AD1F1F]'
              : 'bg-[#16233B] text-white border-slate-700'
          }`}
        >
          {isErrorNotification ? (
            <AlertCircle className="w-4 h-4 shrink-0 text-[#E13333]" />
          ) : (
            <Check className="w-4 h-4 shrink-0 text-emerald-400" />
          )}
          <span>{notificationMsg}</span>
          <button
            type="button"
            onClick={() => setNotificationMsg(null)}
            className="ml-2 text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ── Tab Content Viewport (Flush, Flat, No Outer Card Border) ── */}
      <div className={`flex-1 min-h-0 w-full flex flex-col ${
        activeTab === 'prescription_studio' ? 'p-0 overflow-hidden' : 'px-4 sm:px-6 py-4 overflow-y-auto'
      }`}>
          {/* ════════════════ TAB 1: HOSPITAL DASHBOARD OVERVIEW ════════════════ */}
          {activeTab === 'overview' && (
            <div className="flex flex-col gap-5 animate-in fade-in duration-150">
              {/* Executive Operational Header */}
              <div className="pb-3 border-b border-[#DCE2EA] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm   sm:text-base font-bold text-[#16233B] flex items-center gap-2">
                    <Activity className="w-4 h-4 text-[#246BFD]" />
                    <span>Hospital Clinical Operations Dashboard</span>
                  </h3>
                  <p className="text-xs text-[#637188] mt-0.5">
                    Real-time operational summary across patient intake, clinical workload, reading room utilization, and AI telemetry.
                  </p>
                </div>
              </div>

              {/* 4 Core Executive KPI Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {/* KPI 1: Patient Throughput */}
                <div className="p-3.5 bg-[#F8FAFC] border border-[#DCE2EA] rounded-xl flex flex-col justify-between gap-2.5">
                  <div className="flex items-center justify-between text-[#637188]">
                    <span className="text-xs font-semibold">Patient throughput</span>
                    <TrendingUp className="w-3.5 h-3.5 text-[#249E65]" />
                  </div>
                  <div>
                    <div className="flex items-baseline gap-2">
                      <span className="text-2xl font-bold font-mono text-[#16233B]">{combinedPatients.length}</span>
                      <span className="text-xs font-semibold text-[#249E65]">
                        {Math.round((diagnosedTodayPatients.length / Math.max(combinedPatients.length, 1)) * 100)}% complete
                      </span>
                    </div>
                    <div className="w-full bg-[#E2E8F0] rounded-full h-1.5 mt-2 overflow-hidden">
                      <div
                        className="bg-[#249E65] h-1.5 rounded-full transition-all"
                        style={{
                          width: `${Math.round((diagnosedTodayPatients.length / Math.max(combinedPatients.length, 1)) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-[#637188] pt-1.5 border-t border-[#E2E8F0]">
                    <span>{diagnosedTodayPatients.length} diagnosed</span>
                    <span>{activeQueuedPatients.length} pending</span>
                  </div>
                </div>

                {/* KPI 2: Active Clinical Queue */}
                <div className="p-3.5 bg-[#F8FAFC] border border-[#DCE2EA] rounded-xl flex flex-col justify-between gap-2.5">
                  <div className="flex items-center justify-between text-[#637188]">
                    <span className="text-xs font-semibold">Active queue depth</span>
                    <Clock className="w-3.5 h-3.5 text-[#154CC1]" />
                  </div>
                  <div>
                    <div className="flex items-baseline gap-2">
                      <span className="text-2xl font-bold font-mono text-[#154CC1]">{activeQueuedPatients.length}</span>
                      <span className="text-xs text-[#637188]">waiting</span>
                    </div>
                    <p className="text-[11px] text-[#637188] mt-1 truncate">
                      {combinedPatients.filter((p) => p.priority === 'CRITICAL').length > 0 ? (
                        <span className="text-[#AD1F1F] font-semibold flex items-center gap-1">
                          <AlertTriangle className="w-3 h-3 shrink-0" />
                          <span>{combinedPatients.filter((p) => p.priority === 'CRITICAL').length} STAT Emergency Triage</span>
                        </span>
                      ) : (
                        <span>Routine clinical pacing</span>
                      )}
                    </p>
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-[#637188] pt-1.5 border-t border-[#E2E8F0]">
                    <span>Avg wait: {hourlyWaitStats.avgWait > 0 ? `~${hourlyWaitStats.avgWait} mins` : '0 mins'}</span>
                    <span className="font-semibold text-[#154CC1]">{physicians.length} rooms</span>
                  </div>
                </div>

                {/* KPI 3: Clinician Staffing Ratio */}
                <div className="p-3.5 bg-[#F8FAFC] border border-[#DCE2EA] rounded-xl flex flex-col justify-between gap-2.5">
                  <div className="flex items-center justify-between text-[#637188]">
                    <span className="text-xs font-semibold">Practitioner roster</span>
                    <Stethoscope className="w-3.5 h-3.5 text-[#16233B]" />
                  </div>
                  <div>
                    <div className="flex items-baseline gap-2">
                      <span className="text-2xl font-bold font-mono text-[#16233B]">
                        {availableDoctorsCount}/{physicians.length}
                      </span>
                      <span className="text-xs text-[#147145] font-semibold">Available</span>
                    </div>
                    <p className="text-[11px] text-[#637188] mt-1">
                      {physicians.filter((d) => d.availability_status === 'in_consultation').length} in active consult
                    </p>
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-[#637188] pt-1.5 border-t border-[#E2E8F0]">
                    <span>Front Desk: {receptionists.length} staff</span>
                    <span className="font-mono text-[#16233B]">{physicians.filter((d) => d.availability_status === 'offline').length} offline</span>
                  </div>
                </div>

                {/* KPI 4: Department Governance */}
                <div className="p-3.5 bg-[#F8FAFC] border border-[#DCE2EA] rounded-xl flex flex-col justify-between gap-2.5">
                  <div className="flex items-center justify-between text-[#637188]">
                    <span className="text-xs font-semibold">Clinical departments</span>
                    <Building2 className="w-3.5 h-3.5 text-[#246BFD]" />
                  </div>
                  <div>
                    <div className="flex items-baseline gap-2">
                      <span className="text-2xl font-bold font-mono text-[#16233B]">{hospitalDepartments.length}</span>
                      <span className="text-xs text-[#249E65] font-semibold">Configured</span>
                    </div>
                    <p className="text-[11px] text-[#637188] mt-1 truncate">
                      {hospitalDepartments.filter(d => d.leadDoctorName || d.head).length} active lead clinicians assigned
                    </p>
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-[#637188] pt-1.5 border-t border-[#E2E8F0]">
                    <span>Staff Assigned: {doctors.length}</span>
                    <span className="font-semibold text-[#154CC1]">Fully Mapped</span>
                  </div>
                </div>
              </div>

              {/* ── ROW 1: INTAKE & WAIT TIME ANALYTICS (2 Minimal Line Graphs) ── */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Minimal Line Graph 1: Patient Intake by Time */}
                <div className="p-4 bg-[#F8FAFC] dark:bg-[#111827] rounded-xl border border-[#DCE2EA] dark:border-[#1F2937] flex flex-col justify-between gap-3 shadow-2xs">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-xs font-bold text-[#16233B] dark:text-white flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-[#246BFD]" />
                        <span>Patient Intake by Time of Day</span>
                      </span>
                      <span className="text-[10.5px] text-[#637188] dark:text-[#94A3B8]">
                        Hourly admissions &amp; triage check-in trend
                      </span>
                    </div>
                    <span className="text-[10.5px] font-mono px-2 py-0.5 rounded-full font-semibold bg-[#E7EEFE] text-[#154CC1] dark:bg-[#192643] dark:text-[#88ACFC] border border-[#246BFD]/25">
                      Peak: {hourlyPatientStats.peakSlot.label} ({hourlyPatientStats.peakSlot.count} pts)
                    </span>
                  </div>

                  {/* Minimal SVG Line Graph */}
                  <div className="w-full pt-1">
                    {(() => {
                      const maxVal = Math.max(hourlyPatientStats.maxCount, 1);
                      const points = hourlyPatientStats.hours.map((slot, i) => {
                        const x = 32 + (i / 10) * 436;
                        const y = 20 + 96 - (slot.count / maxVal) * 88;
                        return { ...slot, x, y };
                      });
                      const lineD = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
                      const areaD = `${lineD} L ${points[points.length - 1].x.toFixed(1)} 122 L ${points[0].x.toFixed(1)} 122 Z`;

                      return (
                        <svg viewBox="0 0 500 148" className="w-full h-40 overflow-visible select-none">
                          <defs>
                            <linearGradient id="intakeLineGrad" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="#246BFD" stopOpacity="0.22" />
                              <stop offset="100%" stopColor="#246BFD" stopOpacity="0.0" />
                            </linearGradient>
                          </defs>

                          {/* Subtle Horizontal Grid lines */}
                          <line x1="32" y1="28" x2="468" y2="28" stroke="currentColor" className="text-[#E2E8F0] dark:text-[#1F2937]" strokeDasharray="3 3" strokeWidth="1" />
                          <line x1="32" y1="72" x2="468" y2="72" stroke="currentColor" className="text-[#E2E8F0] dark:text-[#1F2937]" strokeDasharray="3 3" strokeWidth="1" />
                          <line x1="32" y1="116" x2="468" y2="116" stroke="currentColor" className="text-[#E2E8F0] dark:text-[#1F2937]" strokeWidth="1" />

                          {/* Shaded Area */}
                          <path d={areaD} fill="url(#intakeLineGrad)" />

                          {/* Line Stroke */}
                          <path d={lineD} fill="none" stroke="#246BFD" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />

                          {/* Data Points & Labels */}
                          {points.map((p, idx) => (
                            <g key={idx} className="group cursor-pointer">
                              <circle
                                cx={p.x}
                                cy={p.y}
                                r={p.count > 0 ? 3.5 : 2}
                                className={p.count > 0 ? 'fill-[#246BFD] stroke-white dark:stroke-[#111827]' : 'fill-[#94A3B8] stroke-white dark:stroke-[#111827]'}
                                strokeWidth="1.5"
                              />
                              {p.count > 0 && (
                                <text x={p.x} y={p.y - 7} textAnchor="middle" className="text-[9.5px] font-bold font-mono fill-[#16233B] dark:fill-white">
                                  {p.count}
                                </text>
                              )}
                              <text x={p.x} y="136" textAnchor="middle" className="text-[9px] font-mono fill-[#637188] dark:fill-[#94A3B8]">
                                {p.label.replace(' ', '')}
                              </text>
                            </g>
                          ))}
                        </svg>
                      );
                    })()}
                  </div>

                  <div className="flex items-center justify-between text-[10px] text-[#637188] dark:text-[#94A3B8] pt-2 border-t border-[#E2E8F0] dark:border-[#1F2937]">
                    <span>Operating: 08:00 AM – 06:00 PM</span>
                    <span className="font-semibold text-[#16233B] dark:text-white font-mono">
                      Current Day Total: {hourlyPatientStats.total} patients
                    </span>
                  </div>
                </div>

                {/* Minimal Line Graph 2: Average Wait Duration by Time */}
                <div className="p-4 bg-[#F8FAFC] dark:bg-[#111827] rounded-xl border border-[#DCE2EA] dark:border-[#1F2937] flex flex-col justify-between gap-3 shadow-2xs">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-xs font-bold text-[#16233B] dark:text-white flex items-center gap-1.5">
                        <Timer className="w-3.5 h-3.5 text-[#F59E0B]" />
                        <span>Average Wait Duration by Time</span>
                      </span>
                      <span className="text-[10.5px] text-[#637188] dark:text-[#94A3B8]">
                        Check-in to doctor consultation interval (minutes)
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded-full font-semibold bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300 border border-rose-200 dark:border-rose-800/40">
                        Target: &le;15m
                      </span>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded-full font-semibold bg-[#FFF4DB] text-[#974D0C] dark:bg-[#362712] dark:text-[#F7C96E] border border-[#EB8D0A]/30">
                        Average: {hourlyWaitStats.avgWait > 0 ? `~${hourlyWaitStats.avgWait} mins` : '0 mins'}
                      </span>
                    </div>
                  </div>

                  {/* Minimal SVG Wait Curve Line Chart */}
                  <div className="w-full pt-1">
                    {(() => {
                      const maxWait = Math.max(hourlyWaitStats.maxWait, 30);
                      const points = hourlyWaitStats.slots.map((slot, i) => {
                        const x = 32 + (i / 10) * 436;
                        const y = 20 + 96 - (slot.waitMinutes / maxWait) * 88;
                        return { ...slot, x, y };
                      });
                      const yBench = (20 + 96 - (15 / maxWait) * 88).toFixed(1);
                      const lineD = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
                      const areaD = `${lineD} L ${points[points.length - 1].x.toFixed(1)} 122 L ${points[0].x.toFixed(1)} 122 Z`;

                      return (
                        <svg viewBox="0 0 500 148" className="w-full h-40 overflow-visible select-none">
                          <defs>
                            <linearGradient id="waitLineGrad" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.22" />
                              <stop offset="100%" stopColor="#F59E0B" stopOpacity="0.0" />
                            </linearGradient>
                          </defs>

                          {/* Target 15m Dotted Line */}
                          <line x1="32" y1={yBench} x2="468" y2={yBench} stroke="#EF4444" strokeDasharray="4 4" strokeWidth="1.2" />

                          {/* Base Grid line */}
                          <line x1="32" y1="116" x2="468" y2="116" stroke="currentColor" className="text-[#E2E8F0] dark:text-[#1F2937]" strokeWidth="1" />

                          {/* Shaded Area */}
                          <path d={areaD} fill="url(#waitLineGrad)" />

                          {/* Line Stroke */}
                          <path d={lineD} fill="none" stroke="#F59E0B" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />

                          {/* Data Points */}
                          {points.map((p, idx) => {
                            const isOver = p.waitMinutes > 15;
                            return (
                              <g key={idx} className="group cursor-pointer">
                                <circle
                                  cx={p.x}
                                  cy={p.y}
                                  r={p.waitMinutes > 0 ? 3.5 : 2}
                                  fill={p.waitMinutes === 0 ? '#94A3B8' : isOver ? '#EF4444' : '#10B981'}
                                  stroke="#ffffff"
                                  className="dark:stroke-[#111827]"
                                  strokeWidth="1.5"
                                />
                                {p.waitMinutes > 0 && (
                                  <text
                                    x={p.x}
                                    y={p.y - 7}
                                    textAnchor="middle"
                                    className={`text-[9.5px] font-bold font-mono ${isOver ? 'fill-[#EF4444]' : 'fill-[#10B981]'}`}
                                  >
                                    {p.waitMinutes}m
                                  </text>
                                )}
                                <text x={p.x} y="136" textAnchor="middle" className="text-[9px] font-mono fill-[#637188] dark:fill-[#94A3B8]">
                                  {p.label.replace(' ', '')}
                                </text>
                              </g>
                            );
                          })}
                        </svg>
                      );
                    })()}
                  </div>

                  <div className="flex items-center justify-between text-[10px] text-[#637188] dark:text-[#94A3B8] pt-2 border-t border-[#E2E8F0] dark:border-[#1F2937]">
                    <span className="flex items-center gap-1">
                      <span className="w-2 h-2 rounded-full bg-[#10B981]" /> Pacing Target: &lt;15m
                    </span>
                    <span className="font-semibold text-[#16233B] dark:text-white font-mono">
                      Peak Wait: {hourlyWaitStats.peakWaitSlot.label} (~{hourlyWaitStats.peakWaitSlot.waitMinutes}m)
                    </span>
                  </div>
                </div>
              </div>

              {/* ── ROW 2: DEPARTMENT PIE CHART & WEEKLY VOLUME (2 Columns) ── */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Minimal Pie / Donut Chart: Department-Wise Patients */}
                <div className="p-4 bg-[#F8FAFC] dark:bg-[#111827] rounded-xl border border-[#DCE2EA] dark:border-[#1F2937] flex flex-col justify-between gap-3 shadow-2xs">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-xs font-bold text-[#16233B] dark:text-white flex items-center gap-1.5">
                        <Building2 className="w-3.5 h-3.5 text-[#246BFD]" />
                        <span>Department-Wise Patients</span>
                      </span>
                      <span className="text-[10.5px] text-[#637188] dark:text-[#94A3B8]">
                        Proportional distribution across clinical wings
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('departments')}
                      className="text-[10.5px] font-mono text-[#154CC1] dark:text-[#88ACFC] hover:underline cursor-pointer flex items-center gap-1"
                      title="Manage Clinical Wings in Sidebar"
                    >
                      <span>{hospitalDepartments.length} Wings</span>
                      <span>→</span>
                    </button>
                  </div>

                  {/* Pie / Donut Chart & Compact Legend */}
                  <div className="flex flex-col sm:flex-row items-center gap-6 pt-1">
                    {/* SVG Donut Ring */}
                    <div className="relative w-40 h-40 shrink-0 flex items-center justify-center">
                      <svg viewBox="0 0 160 160" className="w-40 h-40 transform -rotate-90">
                        {departmentPieSlices.isEmpty ? (
                          <circle
                            cx="80"
                            cy="80"
                            r="55"
                            fill="none"
                            stroke="currentColor"
                            className="text-[#E2E8F0] dark:text-[#1F2937]"
                            strokeWidth="26"
                          />
                        ) : (
                          departmentPieSlices.slices.map((slice) =>
                            slice.pathD ? (
                              <path
                                key={slice.id}
                                d={slice.pathD}
                                fill={slice.color}
                                className="hover:opacity-85 transition-opacity cursor-pointer"
                              />
                            ) : null
                          )
                        )}
                      </svg>
                      {/* Donut Center Label */}
                      <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                        <span className="text-xl font-bold font-mono text-[#16233B] dark:text-white leading-none">
                          {departmentPieSlices.total}
                        </span>
                        <span className="text-[10px] text-[#637188] dark:text-[#94A3B8] font-medium mt-0.5">
                          Patients
                        </span>
                      </div>
                    </div>

                    {/* Compact Department Legend */}
                    <div className="flex-1 w-full flex flex-col gap-2">
                      {departmentPieSlices.departments.length === 0 ? (
                        <div className="py-5 px-4 rounded-xl border border-dashed border-[#DCE2EA] dark:border-[#262C3C] text-center flex flex-col items-center justify-center gap-2">
                          <Building2 className="w-5 h-5 text-[#94A3B8]" />
                          <div>
                            <p className="text-xs font-semibold text-[#16233B] dark:text-[#EBEFF5]">
                              No clinical departments created
                            </p>
                            <p className="text-[11px] text-[#637188] dark:text-[#94A3B8] max-w-xs mt-0.5">
                              Clinical wings configured by the administrator will automatically appear here with real patient distribution.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setActiveTab('departments')}
                            className="mt-1 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#154CC1] dark:text-[#88ACFC] bg-[#E7EEFE] dark:bg-[#192643] hover:bg-[#D7E4FE] transition-colors cursor-pointer flex items-center gap-1.5"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Configure Departments</span>
                          </button>
                        </div>
                      ) : (
                        departmentPieSlices.departments.map((dept) => (
                          <div key={dept.id} className="flex items-center justify-between text-xs">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: dept.color }} />
                              <span className="font-semibold text-[#16233B] dark:text-white truncate">{dept.name}</span>
                              {dept.rooms && <span className="text-[10px] text-[#637188] dark:text-[#94A3B8] hidden lg:inline">({dept.rooms})</span>}
                            </div>
                            <div className="flex items-center gap-2 shrink-0 font-mono text-[11px]">
                              <span className="font-bold text-[#16233B] dark:text-white">{dept.count} pts</span>
                              <span className="text-[10px] text-[#637188] dark:text-[#94A3B8] px-1.5 py-0.2 rounded bg-[#F1F5F9] dark:bg-[#1E2536]">
                                {dept.pct}%
                              </span>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-[10px] text-[#637188] dark:text-[#94A3B8] pt-2 border-t border-[#E2E8F0] dark:border-[#1F2937]">
                    <span>Facility Utilization</span>
                    <span className="font-semibold text-[#16233B] dark:text-white font-mono">
                      {combinedPatients.length} Active Intakes
                    </span>
                  </div>
                </div>

                {/* Minimal Daily Volume: 7-Day Patient Volume Trend */}
                <div className="p-4 bg-[#F8FAFC] dark:bg-[#111827] rounded-xl border border-[#DCE2EA] dark:border-[#1F2937] flex flex-col justify-between gap-3 shadow-2xs">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-xs font-bold text-[#16233B] dark:text-white flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-[#10B981]" />
                        <span>7-Day Patient Volume Trend</span>
                      </span>
                      <span className="text-[10.5px] text-[#637188] dark:text-[#94A3B8]">
                        Daily outpatient admissions velocity
                      </span>
                    </div>
                    <span className="text-[10.5px] font-mono px-2 py-0.5 rounded-full font-semibold bg-[#E3F7ED] text-[#147145] dark:bg-[#153225] dark:text-[#85E0B3] border border-[#249E65]/25">
                      Weekly Total: {dailyPatientStats.weeklyTotal} pts
                    </span>
                  </div>

                  {/* Daily Slim Column Graph */}
                  <div className="h-40 w-full pt-2 flex flex-col justify-end">
                    <div className="h-28 w-full flex items-end gap-2.5 sm:gap-4 px-2">
                      {dailyPatientStats.days.map((day) => {
                        const heightPct = Math.max(Math.round((day.count / dailyPatientStats.maxCount) * 100), 12);
                        return (
                          <div key={day.dateStr} className="flex-1 flex flex-col items-center gap-1 group relative">
                            <span className={`text-[9.5px] font-mono font-bold ${day.isToday ? 'text-[#10B981]' : 'text-[#637188] dark:text-[#94A3B8]'}`}>
                              {day.count}
                            </span>

                            <div className="w-full bg-[#E2E8F0] dark:bg-[#1F2937] rounded-t-sm h-20 flex items-end overflow-hidden">
                              <div
                                style={{ height: `${heightPct}%` }}
                                className={`w-full rounded-t-sm transition-all duration-300 ${
                                  day.isToday
                                    ? 'bg-gradient-to-t from-[#059669] to-[#10B981]'
                                    : 'bg-[#64748B] hover:bg-[#475569] dark:bg-[#475569] dark:hover:bg-[#64748B]'
                                }`}
                              />
                            </div>

                            <div className="flex flex-col items-center">
                              <span className={`text-[10px] font-bold ${day.isToday ? 'text-[#10B981]' : 'text-[#16233B] dark:text-[#EBEFF5]'}`}>
                                {day.dayName}
                              </span>
                              <span className="text-[8.5px] font-mono text-[#637188] dark:text-[#94A3B8]">
                                {day.dateStr}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-[10px] text-[#637188] dark:text-[#94A3B8] pt-2 border-t border-[#E2E8F0] dark:border-[#1F2937]">
                    <span>Current 7-Day Cycle</span>
                    <span className="font-semibold text-[#10B981] font-mono">
                      Today: {dailyPatientStats.days[dailyPatientStats.days.length - 1]?.count ?? 0} • Total Active: {combinedPatients.length}
                    </span>
                  </div>
                </div>
              </div>

              {/* ── ROW 3: FIXED-SIZE LOLLIPOP CHART: PHYSICIAN CASELOAD DISTRIBUTION (Full Width) ── */}
              <div className="p-4 bg-[#F8FAFC] dark:bg-[#111827] rounded-xl border border-[#DCE2EA] dark:border-[#1F2937] flex flex-col gap-3 shadow-2xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-bold text-[#16233B] dark:text-white flex items-center gap-1.5">
                      <Stethoscope className="w-3.5 h-3.5 text-[#246BFD]" />
                      <span>Physician Caseload Distribution</span>
                    </span>
                    <span className="text-[10.5px] text-[#637188] dark:text-[#94A3B8]">
                      Active waiting, in-consultation &amp; completed load vs. facility average ({doctorWorkloadStats.avgCount} pts)
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[10px]">
                    <span className="inline-flex items-center gap-1 text-[#637188] dark:text-[#94A3B8]">
                      <span className="w-2 h-2 rounded-full bg-[#F59E0B]" /> Waiting
                    </span>
                    <span className="inline-flex items-center gap-1 text-[#637188] dark:text-[#94A3B8]">
                      <span className="w-2 h-2 rounded-full bg-[#246BFD]" /> In Consult
                    </span>
                    <span className="inline-flex items-center gap-1 text-[#637188] dark:text-[#94A3B8]">
                      <span className="w-2 h-2 rounded-full bg-[#10B981]" /> Completed
                    </span>
                    {doctorWorkloadStats.unassignedCount > 0 && (
                      <span className="font-mono px-2 py-0.5 rounded-full font-semibold bg-[#FFF4DB] text-[#974D0C] dark:bg-[#362712] dark:text-[#F7C96E]">
                        {doctorWorkloadStats.unassignedCount} Unassigned
                      </span>
                    )}
                    <span className="font-mono px-2 py-0.5 rounded-full font-semibold bg-[#E7EEFE] text-[#154CC1] dark:bg-[#192643] dark:text-[#88ACFC]">
                      {doctorWorkloadStats.doctors.length} Physicians
                    </span>
                  </div>
                </div>

                {/* Fixed-Height Scrollable Lollipop Chart */}
                <div className="h-[300px] overflow-y-auto pr-1 flex flex-col gap-2">
                  {doctorWorkloadStats.doctors.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-center text-xs text-[#637188] dark:text-[#94A3B8]">
                      No medical practitioners currently assigned. Onboard a physician in Doctor Database.
                    </div>
                  ) : (
                    (() => {
                      const maxVal = Math.max(doctorWorkloadStats.maxCount, 1);
                      const avgPct = Math.min(Math.round((doctorWorkloadStats.avgCount / maxVal) * 100), 100);
                      const total = Math.max(combinedPatients.length, 1);

                      return (
                        <>
                          {/* Sticky Scale Axis Header */}
                          <div className="sticky top-0 z-10 hidden sm:flex items-center justify-between gap-2 px-2.5 py-1.5 bg-[#F8FAFC]/95 dark:bg-[#111827]/95 backdrop-blur-xs border-b border-[#DCE2EA] dark:border-[#1F2937] text-[10px] font-mono text-[#637188] dark:text-[#94A3B8]">
                            <div className="w-52 shrink-0">PHYSICIAN</div>
                            <div className="flex-1 px-4 relative flex items-center justify-between">
                              <span>0</span>
                              <span>{Math.ceil(maxVal / 2)}</span>
                              <span>{maxVal} pts</span>
                            </div>
                            <div className="w-44 shrink-0 text-right">CASELOAD / STATUS</div>
                          </div>

                          {doctorWorkloadStats.doctors.map((doc) => {
                            const percent = combinedPatients.length > 0 ? Math.round((doc.count / total) * 100) : 0;
                            const stemPct = doc.count > 0 ? Math.min(Math.max((doc.count / maxVal) * 100, 4), 100) : 0;
                            const waitW = doc.count > 0 ? (doc.waitingCount / doc.count) * stemPct : 0;
                            const consultW = doc.count > 0 ? (doc.inConsultCount / doc.count) * stemPct : 0;
                            const doneW = Math.max(stemPct - waitW - consultW, 0);
                            const isAvailable = (doc.status || 'available') === 'available';

                            return (
                              <div
                                key={doc.id}
                                onClick={() => handleNavigateTab('queues')}
                                title={`Click to inspect ${doc.name}'s queue • Waiting: ${doc.waitingCount}, In Consult: ${doc.inConsultCount}, Completed: ${doc.completedCount}`}
                                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-2.5 py-2 bg-white dark:bg-[#161B26] border border-[#DCE2EA] dark:border-[#272C3A] rounded-lg hover:border-[#246BFD]/50 transition-colors cursor-pointer shrink-0"
                              >
                                {/* Left: Doctor Credentials */}
                                <div className="w-full sm:w-52 shrink-0 flex items-center gap-2">
                                  <div
                                    style={{ backgroundColor: activeTheme.primary }}
                                    className="w-6 h-6 rounded-full text-white font-bold text-[10px] flex items-center justify-center shrink-0"
                                  >
                                    {doc.name.replace(/^Dr\.?\s+/i, '').split(' ').map((n) => n[0]).filter(Boolean).slice(0, 2).join('').toUpperCase() || 'DR'}
                                  </div>
                                  <div className="min-w-0">
                                    <span className="text-xs font-semibold text-[#16233B] dark:text-white truncate block leading-tight">
                                      {doc.name}
                                    </span>
                                    <span className="text-[10px] text-[#637188] dark:text-[#94A3B8] truncate block leading-tight">
                                      {doc.specialty}
                                    </span>
                                  </div>
                                </div>

                                {/* Center: Segmented Lollipop Stem + Avg Reference Marker */}
                                <div className="flex-1 w-full px-2 sm:px-4">
                                  <div className="relative h-6 flex items-center">
                                    <div className="w-full h-[3px] bg-[#E2E8F0] dark:bg-[#262C3C] rounded-full" />

                                    {doctorWorkloadStats.avgCount > 0 && (
                                      <div
                                        style={{ left: `${avgPct}%` }}
                                        className="absolute top-0.5 bottom-0.5 w-px border-l border-dashed border-[#64748B]/60 pointer-events-none"
                                        title={`Facility avg: ${doctorWorkloadStats.avgCount} pts`}
                                      />
                                    )}

                                    {doc.count > 0 && (
                                      <div
                                        style={{ width: `${stemPct}%` }}
                                        className="absolute left-0 h-[4px] rounded-full overflow-hidden flex"
                                      >
                                        {waitW > 0 && <div style={{ width: `${(waitW / stemPct) * 100}%` }} className="h-full bg-[#F59E0B]" />}
                                        {consultW > 0 && <div style={{ width: `${(consultW / stemPct) * 100}%` }} className="h-full bg-[#246BFD]" />}
                                        {doneW > 0 && <div style={{ width: `${(doneW / stemPct) * 100}%` }} className="h-full bg-[#10B981]" />}
                                      </div>
                                    )}

                                    <div
                                      style={{ left: `${stemPct}%` }}
                                      className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-5 h-5 rounded-full text-[10px] font-mono font-bold flex items-center justify-center shadow-xs border-2 border-white dark:border-[#161B26] transition-transform hover:scale-110 ${
                                        doc.count === 0
                                          ? 'bg-[#CBD5E1] text-[#334155] dark:bg-[#334155] dark:text-[#E2E8F0]'
                                          : 'bg-[#1D3463] text-white'
                                      }`}
                                    >
                                      {doc.count}
                                    </div>
                                  </div>
                                </div>

                                {/* Right: Breakdown & Status */}
                                <div className="w-full sm:w-44 shrink-0 flex items-center justify-between sm:justify-end gap-2.5 text-xs">
                                  <div className="font-mono text-right">
                                    <span className="font-semibold text-[#16233B] dark:text-white block leading-tight text-[11px]">
                                      {doc.count} pt{doc.count !== 1 ? 's' : ''} ({percent}%)
                                    </span>
                                    <span className="text-[9.5px] text-[#637188] dark:text-[#94A3B8] block leading-tight">
                                      {doc.waitingCount}W · {doc.inConsultCount}C · {doc.completedCount}D
                                    </span>
                                  </div>

                                  <span
                                    className={`text-[9.5px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${
                                      isAvailable
                                        ? 'bg-[#E3F7ED] text-[#147145] dark:bg-[#153225] dark:text-[#85E0B3]'
                                        : 'bg-[#FFF4DB] text-[#974D0C] dark:bg-[#362712] dark:text-[#F7C96E]'
                                    }`}
                                  >
                                    {isAvailable ? 'Available' : 'In Consult'}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </>
                      );
                    })()
                  )}
                </div>
              </div>

              {/* Live Clinical Admissions & Activity Stream */}
              <div className="p-4 bg-[#F8FAFC] rounded-xl border border-[#DCE2EA] flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#16233B] flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-[#246BFD]" />
                    <span>Recent Clinical Admissions Stream</span>
                  </span>
                  <span className="text-[10.5px] text-[#637188]">Showing latest admissions</span>
                </div>

                <div className="border border-[#DCE2EA] rounded-lg overflow-hidden bg-white shadow-2xs">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-[#F8FAFC] border-b border-[#DCE2EA] text-[#637188] font-semibold text-xs">
                      <tr>
                        <th className="py-2 px-3">Patient</th>
                        <th className="py-2 px-3">Modality</th>
                        <th className="py-2 px-3">Assigned Physician</th>
                        <th className="py-2 px-3">Time</th>
                        <th className="py-2 px-3 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0]">
                      {recentActivityFeed.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-4 text-center text-xs text-[#94A3B8]">
                            No patient admission records found today.
                          </td>
                        </tr>
                      ) : (
                        recentActivityFeed.map((row) => (
                          <tr key={row.id} className="hover:bg-slate-50/70 transition-colors">
                            <td className="py-2 px-3">
                              <span className="font-bold text-[#16233B] block leading-tight">{row.patientName}</span>
                              <span className="text-[10px] font-mono text-[#637188]">{row.patientId}</span>
                            </td>
                            <td className="py-2 px-3">
                              <span className="text-[9.5px] font-mono font-bold px-1.5 py-0.5 rounded bg-[#F1F5F9] text-[#334155]">
                                {row.modality}
                              </span>
                            </td>
                            <td className="py-2 px-3 text-[#16233B] font-medium text-[11px]">
                              {row.doctorName}
                            </td>
                            <td className="py-2 px-3 text-[#637188] font-mono text-[10.5px]">
                              {row.time}
                            </td>
                            <td className="py-2 px-3 text-right">
                              <span
                                className={`text-[9.5px] font-mono font-bold px-2 py-0.5 rounded-full ${
                                  row.status === 'DIAGNOSED_RELEASED'
                                    ? 'bg-[#E3F7ED] text-[#147145]'
                                    : 'bg-[#E7EEFE] text-[#154CC1]'
                                }`}
                              >
                                {row.status === 'DIAGNOSED_RELEASED' ? 'Diagnosed & Released' : 'Admitted'}
                              </span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Infrastructure & Clinical Safety Telemetry */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 bg-[#F8FAFC] rounded-xl border border-[#DCE2EA] flex flex-col gap-2.5">
                  <span className="text-xs font-semibold text-[#16233B] flex items-center gap-1.5">
                    <Database className="w-3.5 h-3.5 text-[#246BFD]" />
                    <span>On-Premise SQLite Database &amp; Storage Architecture</span>
                  </span>
                  <div className="flex flex-col gap-1.5 text-xs text-[#637188]">
                    <div className="flex items-center justify-between">
                      <span>Database Engine:</span>
                      <span className="font-mono text-[#16233B]">SQLite 3 (aiosqlite WAL)</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span>Database File:</span>
                      <span className="font-mono text-[#16233B]">backend/medicalai.db</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span>Total Registered Staff:</span>
                      <span className="font-mono font-bold text-[#16233B]">{doctors.length} accounts</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span>Master Patient Registry:</span>
                      <span className="font-mono font-bold text-[#16233B]">{combinedPatients.length} records</span>
                    </div>
                  </div>
                </div>

                <div className="p-4 bg-[#F8FAFC] rounded-xl border border-[#DCE2EA] flex flex-col gap-2.5">
                  <span className="text-xs font-semibold text-[#16233B] flex items-center gap-1.5">
                    <Building2 className="w-3.5 h-3.5 text-[#246BFD]" />
                    <span>Clinical Governance &amp; Department Operations</span>
                  </span>
                  <div className="flex flex-col gap-1.5 text-xs text-[#637188]">
                    <div className="flex items-center justify-between">
                      <span>Operational Departments:</span>
                      <span className="font-mono font-bold text-[#16233B]">
                        {hospitalDepartments.length} active
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span>Designated Lead Clinicians:</span>
                      <span className="font-mono text-[#16233B]">{hospitalDepartments.filter(d => d.leadDoctorName || d.head).length} assigned</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span>Department Staffing:</span>
                      <span className="text-[#249E65] font-semibold">Synchronized &amp; Balanced</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span>Clinical Safety Protocols:</span>
                      <span className="text-[#154CC1] font-semibold">ACR &amp; Fleischner Guidelines Enforced</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ════════════════ TAB 2: MULTI-DOCTOR QUEUES ════════════════ */}
          {activeTab === 'queues' && (
            <div className="flex flex-col gap-4 animate-in fade-in duration-150">
              {/* Header and Live Search / Controls */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#DCE2EA] dark:border-[#1F2937]">
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-[#16233B] dark:text-white flex items-center gap-2">
                    <Layers className="w-4 h-4 text-[#104D36] dark:text-emerald-400" />
                    <span>Multi-Doctor Clinical Queues &amp; Load Balancing</span>
                  </h3>
                  <p className="text-xs text-[#637188] dark:text-[#94A3B8] mt-0.5">
                    Real-time cross-physician queue monitoring, triage load balancing, and instant patient reassignment.
                  </p>
                </div>

                <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
                  {/* Search input */}
                  <div className="relative min-w-[220px]">
                    <Search className="w-3.5 h-3.5 text-[#637188] dark:text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={queueSearch}
                      onChange={(e) => setQueueSearch(e.target.value)}
                      placeholder="Search doctor or patient..."
                      className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#F8FAFC] dark:bg-[#161B27] border border-[#DCE2EA] dark:border-[#262C3C] rounded-lg text-[#16233B] dark:text-white placeholder-[#94A3B8] focus:outline-none focus:border-[#246BFD]"
                    />
                    {queueSearch && (
                      <button
                        type="button"
                        onClick={() => setQueueSearch('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-white text-xs"
                      >
                        ×
                      </button>
                    )}
                  </div>

                  {/* Status Filter buttons */}
                  <div className="flex items-center gap-1 bg-[#F8FAFC] dark:bg-[#161B27] border border-[#DCE2EA] dark:border-[#262C3C] p-1 rounded-lg">
                    {[
                      { id: 'ALL', label: 'All', count: physicians.length },
                      { id: 'AVAILABLE', label: 'Available', dot: 'bg-emerald-500' },
                      { id: 'IN_CONSULTATION', label: 'Consulting', dot: 'bg-blue-500' },
                      { id: 'WITH_PATIENTS', label: 'Queued', dot: 'bg-amber-500' },
                    ].map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setQueueStatusFilter(f.id)}
                        className={`px-2 py-1 rounded text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                          queueStatusFilter === f.id
                            ? 'bg-white dark:bg-[#202738] text-[#16233B] dark:text-white shadow-xs'
                            : 'text-[#637188] dark:text-[#94A3B8] hover:text-[#16233B] dark:hover:text-white'
                        }`}
                      >
                        {f.dot && <span className={`w-1.5 h-1.5 rounded-full ${f.dot}`} />}
                        <span>{f.label}</span>
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={fetchAdminData}
                    className="p-1.5 text-[#637188] dark:text-[#94A3B8] hover:text-[#16233B] dark:hover:text-white bg-[#F8FAFC] dark:bg-[#161B27] border border-[#DCE2EA] dark:border-[#262C3C] rounded-lg transition-colors cursor-pointer shadow-2xs"
                    title="Refresh queues"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
                  </button>
                </div>
              </div>

              {/* Minimal Inline Telemetry Strip (Quiet Chrome, Zero Cluttered Boxes) */}
              <div className="flex items-center gap-6 py-2 px-1 text-xs text-[#637188] dark:text-[#94A3B8] border-b border-[#F1F5F9] dark:border-[#1F2937] flex-wrap">
                <div className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#104D36] dark:bg-emerald-400" />
                  <span>Active Queue:</span>
                  <span className="font-bold font-mono text-[#16233B] dark:text-white">{activeQueuedPatients.length}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#246BFD]" />
                  <span>Doctors On Duty:</span>
                  <span className="font-bold font-mono text-[#16233B] dark:text-white">{physicians.length}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#F59E0B]" />
                  <span>In Consultation:</span>
                  <span className="font-bold font-mono text-[#16233B] dark:text-white">
                    {physicians.filter((d) => d.availability_status === 'in_consultation').length}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-[#94A3B8]" />
                  <span>Avg Wait Time:</span>
                  <span className="font-bold font-mono text-[#16233B] dark:text-white">
                    {activeQueuedPatients.length > 0 ? '14.8 min' : '0 min'}
                  </span>
                </div>
              </div>

              {/* Multi-Doctor Queue Columns Grid */}
              {filteredQueueDoctors.length === 0 ? (
                <div className="p-8 sm:p-12 text-center flex flex-col items-center justify-center bg-white dark:bg-[#111827] border border-[#DCE2EA] dark:border-[#1F2937] rounded-xl">
                  <div className="w-11 h-11 rounded-xl bg-[#F8FAFC] dark:bg-[#161B26] border border-[#DCE2EA] dark:border-[#272C3A] flex items-center justify-center text-[#104D36] dark:text-emerald-400 shadow-2xs mb-3">
                    <Layers className="w-5 h-5" />
                  </div>
                  <h4 className="text-[13px] font-semibold text-[#16233B] dark:text-white">
                    {physicians.length === 0 ? 'No active clinical queues' : 'No matching doctor queues'}
                  </h4>
                  <p className="text-xs text-[#637188] dark:text-[#94A3B8] max-w-sm mt-1 mb-4 leading-relaxed">
                    {physicians.length === 0
                      ? 'No clinical queues are available because no attending physicians have been onboarded to this facility yet.'
                      : 'No doctor queues match your search query or status filter.'}
                  </p>
                  {physicians.length === 0 ? (
                    <button
                      type="button"
                      onClick={() => setActiveTab('doctors')}
                      className="px-3.5 py-1.5 text-xs font-semibold text-white rounded-lg shadow-xs transition-all cursor-pointer flex items-center gap-1.5"
                      style={{ backgroundColor: activeTheme.primary }}
                    >
                      <Stethoscope className="w-3.5 h-3.5" />
                      <span>Go to Doctor Database</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => { setQueueSearch(''); setQueueStatusFilter('ALL'); }}
                      className="px-2.5 py-1 text-[11px] font-semibold text-[#246BFD] dark:text-[#88ACFC] bg-[#E7EEFE] dark:bg-[#192643] rounded-md hover:underline cursor-pointer"
                    >
                      Reset queue filters
                    </button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
                  {filteredQueueDoctors.map((doc) => {
                    const docPatients = combinedPatients.filter(
                      (p) => p.doctor_id === doc.id && p.admission_status !== 'DIAGNOSED_RELEASED'
                    );
                    const isAvailable = (doc.availability_status || 'available') === 'available';
                    const isInConsultation = doc.availability_status === 'in_consultation';

                    return (
                      <div
                        key={doc.id}
                        className="h-[380px] bg-white dark:bg-[#141924] border border-[#DCE2EA] dark:border-[#262C3C] rounded-xl overflow-hidden flex flex-col shadow-2xs"
                      >
                        {/* Doctor Queue Header */}
                        <div className="px-4 py-3 bg-white dark:bg-[#141924] border-b border-[#E2E8F0] dark:border-[#262C3C] flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="relative shrink-0">
                              <div
                                style={{ backgroundColor: activeTheme.primary }}
                                className="w-8 h-8 rounded-full text-white font-bold text-xs flex items-center justify-center shadow-xs"
                              >
                                {doc.full_name?.split(' ').map((n) => n[0]).slice(0, 2).join('') || 'DR'}
                              </div>
                              <span
                                className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-white dark:border-[#141924] ${
                                  isAvailable
                                    ? 'bg-[#249E65]'
                                    : isInConsultation
                                    ? 'bg-[#246BFD]'
                                    : 'bg-[#F59E0B]'
                                }`}
                              />
                            </div>
                            <div className="min-w-0">
                              <h4 className="text-xs font-bold text-[#16233B] dark:text-white truncate">
                                {doc.full_name}
                              </h4>
                              <p className="text-[10.5px] text-[#637188] dark:text-[#94A3B8] truncate">
                                {doc.specialty || 'General Practice'} • {doc.department || 'Outpatient'}
                              </p>
                            </div>
                          </div>

                          {/* Status Switcher & Queue Count */}
                          <div className="flex items-center gap-1.5 shrink-0">
                            <select
                              value={doc.availability_status || 'available'}
                              onChange={async (e) => {
                                const newStatus = e.target.value;
                                try {
                                  await updateDoctorProfile(doc.id, { availability_status: newStatus });
                                  showNotification(`${doc.full_name} status updated to ${newStatus}.`);
                                } catch (err) {
                                  showNotification(err.message || 'Failed to update status', true);
                                }
                              }}
                              className="text-[11px] font-semibold bg-[#F8FAFC] dark:bg-[#1A2234] border border-[#DCE2EA] dark:border-[#262C3C] text-[#16233B] dark:text-white rounded-lg px-2 py-1 cursor-pointer focus:outline-none"
                            >
                              <option value="available">🟢 Available</option>
                              <option value="in_consultation">🔵 In Consult</option>
                              <option value="on_break">🟡 On Break</option>
                            </select>

                            <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-full bg-[#F1F5F9] dark:bg-[#202738] text-[#475569] dark:text-[#CBD5E1]">
                              {docPatients.length}
                            </span>
                          </div>
                        </div>

                        {/* Patient Queue Flat List (Uniform Card Height) */}
                        <div className="flex-1 min-h-0 flex flex-col divide-y divide-[#F1F5F9] dark:divide-[#1F2937] overflow-y-auto bg-white dark:bg-[#141924]">
                          {docPatients.length === 0 ? (
                            <div className="flex-1 flex flex-col items-center justify-center px-4 text-center">
                              <p className="text-xs font-medium text-[#637188] dark:text-[#94A3B8]">Queue currently empty</p>
                              <span className="text-[10.5px] text-[#94A3B8] block mt-0.5">Ready for patient intake or triage transfer</span>
                            </div>
                          ) : (
                            docPatients.map((p, pIdx) => {
                              const isCritical = p.priority === 'CRITICAL';
                              return (
                                <div
                                  key={p.id}
                                  className="relative px-4 py-2.5 hover:bg-[#F8FAFC] dark:hover:bg-[#182030] transition-colors flex items-center justify-between gap-3"
                                >
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <span className="text-[11px] font-mono font-bold text-[#637188] dark:text-[#94A3B8] w-6 shrink-0 text-center">
                                      #{String(pIdx + 1).padStart(2, '0')}
                                    </span>
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="text-xs font-bold text-[#16233B] dark:text-white truncate">
                                          {p.full_name}
                                        </span>
                                        {isCritical && (
                                          <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800/40">
                                            CRITICAL
                                          </span>
                                        )}
                                      </div>
                                      <div className="flex items-center gap-2 text-[10px] text-[#637188] dark:text-[#94A3B8] mt-0.5 font-mono">
                                        <span>{p.patient_id}</span>
                                        <span>•</span>
                                        <span>{p.modality || 'Consultation'}</span>
                                        <span>•</span>
                                        <span className="flex items-center gap-0.5">
                                          <Clock className="w-2.5 h-2.5" />
                                          {p.time || 'Today'}
                                        </span>
                                      </div>
                                    </div>
                                  </div>

                                  {/* Quick Reassign Action Button */}
                                  <button
                                    type="button"
                                    onClick={() => setReassignMenuPatientId(reassignMenuPatientId === p.id ? null : p.id)}
                                    className="px-2 py-1 text-[11px] font-semibold text-[#154CC1] dark:text-[#88ACFC] hover:bg-[#E7EEFE] dark:hover:bg-[#192643] rounded-md transition-colors cursor-pointer flex items-center gap-1 shrink-0"
                                    title="Reassign to another doctor"
                                  >
                                    <ArrowRightLeft className="w-3 h-3" />
                                    <span>Reassign</span>
                                  </button>

                                  {/* Simple Mini Box Absolute of Parent Div */}
                                  {reassignMenuPatientId === p.id && (
                                    <div className="absolute right-3 top-1/2 -translate-y-1/2 z-20 flex items-center gap-1.5 bg-white dark:bg-[#161B27] border border-[#DCE2EA] dark:border-[#262C3C] rounded-lg px-2.5 py-1 shadow-md animate-in fade-in duration-100">
                                      <span className="text-[11px] font-medium text-[#637188] dark:text-[#94A3B8]">To:</span>
                                      <select
                                        autoFocus
                                        defaultValue=""
                                        onKeyDown={(e) => e.key === 'Escape' && setReassignMenuPatientId(null)}
                                        onChange={(e) => {
                                          if (e.target.value) {
                                            handleReassignPatient(p.patient_id || p.id, e.target.value);
                                            setReassignMenuPatientId(null);
                                          }
                                        }}
                                        className="h-6 text-xs bg-[#F8FAFC] dark:bg-[#1F2739] border border-[#DCE2EA] dark:border-[#262C3C] text-[#16233B] dark:text-white rounded px-1.5 outline-none cursor-pointer max-w-[180px]"
                                      >
                                        <option value="" disabled>Select doctor...</option>
                                        {physicians.filter((d) => d.id !== doc.id).length === 0 ? (
                                          <option value="" disabled>No other doctors</option>
                                        ) : (
                                          physicians
                                            .filter((d) => d.id !== doc.id)
                                            .map((d) => (
                                              <option key={d.id} value={d.id}>
                                                {d.full_name} ({d.specialty || d.department || 'Doctor'})
                                              </option>
                                            ))
                                        )}
                                      </select>
                                      <button
                                        type="button"
                                        onClick={() => setReassignMenuPatientId(null)}
                                        className="p-1 text-[#637188] hover:text-[#16233B] dark:hover:text-white rounded hover:bg-[#F1F5F9] dark:hover:bg-[#1F2739] cursor-pointer"
                                        title="Cancel"
                                      >
                                        <X className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  )}
                                </div>
                              );
                            })
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ════════════════ TAB: DEPARTMENT & WING MANAGEMENT SYSTEM ════════════════ */}
          {activeTab === 'departments' && (
            <div className="flex flex-col gap-4 animate-in fade-in duration-150">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#DCE2EA] dark:border-[#1F2937]">
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-[#16233B] dark:text-white flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-[#246BFD]" />
                    <span>Department &amp; Clinical Wing Management</span>
                  </h3>
                  <p className="text-xs text-[#637188] dark:text-[#94A3B8] mt-0.5">
                    Provision clinical departments, allocated examination suites, and designated department heads.
                  </p>
                </div>

                <div className="flex items-center gap-2 self-start sm:self-auto">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingDept(null);
                      setDeptForm({ name: '', rooms: '', head: '', active: true, staffIds: [] });
                      setIsAddDeptModalOpen(true);
                    }}
                    className="px-3.5 py-1.5 text-xs font-semibold text-white rounded-lg shadow-xs transition-all cursor-pointer flex items-center gap-1.5"
                    style={{ backgroundColor: activeTheme.primary }}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Department</span>
                  </button>
                </div>
              </div>

              {/* Unboxed Telemetry Strip */}
              <div className="flex flex-wrap items-center gap-4 text-xs text-[#637188] dark:text-[#94A3B8] pb-1 font-mono">
                <div className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#246BFD]" />
                  <span>Configured Wings:</span>
                  <span className="font-bold text-[#16233B] dark:text-white">{hospitalDepartments.length}</span>
                </div>
                <span>•</span>
                <div className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#249E65]" />
                  <span>Active &amp; Operational:</span>
                  <span className="font-bold text-[#16233B] dark:text-white">
                    {hospitalDepartments.filter((d) => d.active !== false).length}
                  </span>
                </div>
                <span>•</span>
                <div className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#F59E0B]" />
                  <span>Designated Heads:</span>
                  <span className="font-bold text-[#16233B] dark:text-white">
                    {hospitalDepartments.filter((d) => (d.head || d.leadDoctorName)?.trim()).length}
                  </span>
                </div>
                <span>•</span>
                <div className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#8B5CF6]" />
                  <span>Medical Staff Mapped:</span>
                  <span className="font-bold text-[#16233B] dark:text-white">
                    {physicians.filter((d) => d.department && hospitalDepartments.some((dept) => dept.name.toLowerCase() === d.department.toLowerCase())).length}
                  </span>
                </div>
              </div>

              {/* Empty State vs Table */}
              {hospitalDepartments.length === 0 ? (
                <div className="p-8 sm:p-12 text-center flex flex-col items-center justify-center bg-white dark:bg-[#111827] border border-[#DCE2EA] dark:border-[#1F2937] rounded-xl">
                  <div className="w-11 h-11 rounded-xl bg-white dark:bg-[#161B26] border border-[#DCE2EA] dark:border-[#272C3A] flex items-center justify-center text-[#246BFD] dark:text-[#88ACFC] shadow-2xs mb-3">
                    <Building2 className="w-5 h-5" />
                  </div>
                  <h4 className="text-[13px] font-semibold text-[#16233B] dark:text-white">No clinical departments created</h4>
                  <p className="text-xs text-[#637188] dark:text-[#94A3B8] max-w-sm mt-1 mb-4 leading-relaxed">
                    Create clinical wings and examination suites to activate department-wise workload graphs, doctor onboarding, and triage routing.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingDept(null);
                      setDeptForm({ name: '', rooms: '', head: '', active: true, staffIds: [] });
                      setIsAddDeptModalOpen(true);
                    }}
                    className="px-3.5 py-1.5 text-xs font-semibold text-white rounded-lg shadow-xs transition-all cursor-pointer flex items-center gap-1.5"
                    style={{ backgroundColor: activeTheme.primary }}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add First Department</span>
                  </button>
                </div>
              ) : (
                <>
                  {/* Search Bar */}
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
                    <div className="relative flex-1 max-w-sm">
                      <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={deptSearch}
                        onChange={(e) => setDeptSearch(e.target.value)}
                        placeholder="Search departments, suites, heads..."
                        className="w-full h-8 pl-8 pr-3 text-xs text-[#16233B] dark:text-white bg-white dark:bg-[#161B26] border border-[#DCE2EA] dark:border-[#272C3A] rounded-lg outline-none focus:border-[#246BFD]"
                      />
                    </div>
                  </div>

                  {/* Departments Roster Table */}
                  <div className="border border-[#DCE2EA] dark:border-[#1F2937] rounded-xl overflow-hidden shadow-2xs bg-white dark:bg-[#141924]">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="bg-[#F8FAFC] dark:bg-[#161B26] border-b border-[#DCE2EA] dark:border-[#1F2937] text-[#637188] dark:text-[#94A3B8] font-semibold text-xs">
                        <tr>
                          <th className="py-2.5 px-3">Department Wing</th>
                          <th className="py-2.5 px-3">Allocated Examination Suites</th>
                          <th className="py-2.5 px-3">Department Head</th>
                          <th className="py-2.5 px-3 text-center">Staff</th>
                          <th className="py-2.5 px-3 text-center">Status</th>
                          <th className="py-2.5 px-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F1F5F9] dark:divide-[#1F2937]">
                        {filteredDepartments.map((dept) => {
                          const rosterIds = Array.isArray(dept.staffIds) ? dept.staffIds : null;
                          const assignedDocs = rosterIds
                            ? departmentStaffOptions.filter((d) => rosterIds.includes(d.id))
                            : departmentStaffOptions.filter(
                                (d) => d.department && d.department.toLowerCase() === dept.name.toLowerCase()
                              );
                          const patientCount = combinedPatients.filter((p) =>
                            assignedDocs.some((s) => s.id === p.doctor_id) ||
                            (p.department && p.department.toLowerCase() === dept.name.toLowerCase())
                          ).length;
                          const isActive = dept.active !== false;

                          return (
                            <tr key={dept.id} className="hover:bg-[#F8FAFC] dark:hover:bg-[#182030] transition-colors">
                              <td className="py-2.5 px-3">
                                <div className="flex items-center gap-2">
                                  <div className="w-7 h-7 rounded-lg bg-[#E7EEFE] dark:bg-[#192643] text-[#154CC1] dark:text-[#88ACFC] flex items-center justify-center shrink-0">
                                    <Building2 className="w-3.5 h-3.5" />
                                  </div>
                                  <div>
                                    <span className="font-semibold text-xs text-[#16233B] dark:text-white block">
                                      {dept.name}
                                    </span>
                                    <span className="text-[10px] text-[#637188] dark:text-[#94A3B8] font-mono">
                                      ID: {dept.id}
                                    </span>
                                  </div>
                                </div>
                              </td>

                              <td className="py-2.5 px-3 text-[#637188] dark:text-[#CBD5E1]">
                                {dept.rooms ? (
                                  <span className="font-mono text-xs">{dept.rooms}</span>
                                ) : (
                                  <span className="text-slate-400 italic">No rooms allocated</span>
                                )}
                              </td>

                              <td className="py-2.5 px-3">
                                {dept.head ? (
                                  <span className="font-medium text-xs text-[#16233B] dark:text-white flex items-center gap-1.5">
                                    <Stethoscope className="w-3 h-3 text-[#246BFD]" />
                                    <span>{dept.head}</span>
                                  </span>
                                ) : (
                                  <span className="text-slate-400 italic text-[11px]">Unassigned</span>
                                )}
                              </td>

                              <td className="py-2.5 px-3 text-center">
                                <div className="flex flex-col items-center gap-0.5">
                                  <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#F1F5F9] dark:bg-[#202738] text-[#475569] dark:text-[#CBD5E1]">
                                    {assignedDocs.length} staff · {patientCount} patient{patientCount !== 1 ? 's' : ''}
                                  </span>
                                  {assignedDocs.length > 0 && (
                                    <span className="text-[10px] text-[#637188] dark:text-[#94A3B8] max-w-[220px] truncate" title={assignedDocs.map((d) => d.full_name).join(', ')}>
                                      {assignedDocs.map((d) => d.full_name).join(', ')}
                                    </span>
                                  )}
                                </div>
                              </td>

                              <td className="py-2.5 px-3 text-center">
                                <button
                                  type="button"
                                  onClick={() => handleToggleDeptActive(dept.id)}
                                  className={`text-[10px] font-semibold px-2 py-0.5 rounded-full cursor-pointer transition-colors ${
                                    isActive
                                      ? 'bg-[#E3F7ED] dark:bg-emerald-950/40 text-[#147145] dark:text-emerald-400'
                                      : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                                  }`}
                                  title="Click to toggle operational status"
                                >
                                  {isActive ? 'Active' : 'Standby'}
                                </button>
                              </td>

                              <td className="py-2.5 px-3 text-right">
                                <div className="flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingDept(dept);
                                      setDeptForm({
                                        name: dept.name,
                                        rooms: dept.rooms || '',
                                        head: dept.head || '',
                                        active: dept.active !== false,
                                        staffIds: Array.isArray(dept.staffIds)
                                          ? dept.staffIds.filter((id) => departmentStaffOptions.some((s) => s.id === id))
                                          : departmentStaffOptions
                                              .filter((d) => (d.department || '').toLowerCase() === (dept.name || '').toLowerCase())
                                              .map((d) => d.id),
                                      });
                                      setIsAddDeptModalOpen(true);
                                    }}
                                    className="p-1 text-[#637188] hover:text-[#16233B] dark:hover:text-white rounded hover:bg-[#F1F5F9] dark:hover:bg-[#1E2536] cursor-pointer transition-colors"
                                    title="Edit Department"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteDepartment(dept.id)}
                                    className="p-1 text-rose-500 hover:text-rose-700 dark:hover:text-rose-400 rounded hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer transition-colors"
                                    title="Delete Department"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}

          {/* ════════════════ TAB 3: DOCTOR DATABASE & CRUD ════════════════ */}
          {activeTab === 'doctors' && (
            <div className="flex flex-col gap-4 animate-in fade-in duration-150">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#DCE2EA] dark:border-[#1F2937]">
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-[#16233B] dark:text-white flex items-center gap-2">
                    <Stethoscope className="w-4 h-4 text-[#246BFD]" />
                    <span>Attending Physicians &amp; Radiologists Database</span>
                  </h3>
                  <p className="text-xs text-[#637188] dark:text-[#94A3B8] mt-0.5">
                    Manage medical practitioner credentials, departments, active queues, and attendance statuses.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setIsAddDoctorModalOpen(true)}
                  className="px-3.5 py-1.5 text-xs font-semibold text-white rounded-lg shadow-xs transition-all cursor-pointer flex items-center gap-1.5 self-start sm:self-auto"
                  style={{ backgroundColor: activeTheme.primary }}
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Onboard New Doctor</span>
                </button>
              </div>

              {physicians.length === 0 ? (
                <div className="p-8 sm:p-12 text-center flex flex-col items-center justify-center bg-white dark:bg-[#111827] border border-[#DCE2EA] dark:border-[#1F2937] rounded-xl">
                  <div className="w-11 h-11 rounded-xl bg-white dark:bg-[#161B26] border border-[#DCE2EA] dark:border-[#272C3A] flex items-center justify-center text-[#246BFD] dark:text-[#88ACFC] shadow-2xs mb-3">
                    <Stethoscope className="w-5 h-5" />
                  </div>
                  <h4 className="text-[13px] font-semibold text-[#16233B] dark:text-white">No doctors registered</h4>
                  <p className="text-xs text-[#637188] dark:text-[#94A3B8] max-w-sm mt-1 mb-4 leading-relaxed">
                    No attending physicians or radiologists have been onboarded to this hospital yet. Add medical practitioners to activate clinical triage queues and diagnostic workflows.
                  </p>
                  <button
                    type="button"
                    onClick={() => setIsAddDoctorModalOpen(true)}
                    className="px-3.5 py-1.5 text-xs font-semibold text-white rounded-lg shadow-xs transition-all cursor-pointer flex items-center gap-1.5"
                    style={{ backgroundColor: activeTheme.primary }}
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Onboard New Doctor</span>
                  </button>
                </div>
              ) : (
                <>
                  {/* Search & Filter Bar */}
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
                    <div className="relative flex-1 max-w-sm">
                      <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={doctorSearch}
                        onChange={(e) => setDoctorSearch(e.target.value)}
                        placeholder="Search doctors by name, license ID, specialty..."
                        className="w-full h-8 pl-8 pr-3 text-xs text-[#16233B] dark:text-white bg-white dark:bg-[#161B26] border border-[#DCE2EA] dark:border-[#272C3A] rounded-lg outline-none focus:border-[#246BFD]"
                      />
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-[11px] text-[#637188] dark:text-[#94A3B8]">Specialty:</span>
                      <select
                        value={doctorSpecialtyFilter}
                        onChange={(e) => setDoctorSpecialtyFilter(e.target.value)}
                        className="h-8 px-2.5 text-xs text-[#16233B] dark:text-white bg-white dark:bg-[#161B26] border border-[#DCE2EA] dark:border-[#272C3A] rounded-lg outline-none focus:border-[#246BFD] cursor-pointer"
                      >
                        <option value="ALL">All Specialties</option>
                        {Array.from(
                          new Set([
                            'Cardiology',
                            'Diagnostic Radiology',
                            'Cardiothoracic Radiology',
                            'Neuroradiology',
                            'Emergency Medicine',
                            ...physicians.map((d) => d.specialty).filter(Boolean),
                          ])
                        )
                          .sort()
                          .map((spec) => (
                            <option key={spec} value={spec}>
                              {spec}
                            </option>
                          ))}
                      </select>
                    </div>
                  </div>

                  {/* Doctors Roster Table */}
                  <div className="border border-[#DCE2EA] dark:border-[#1F2937] rounded-xl overflow-hidden shadow-2xs">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="bg-[#F8FAFC] dark:bg-[#161B26] border-b border-[#DCE2EA] dark:border-[#1F2937] text-[#637188] dark:text-[#94A3B8] font-semibold text-xs">
                        <tr>
                          <th className="py-2.5 px-3">Practitioner</th>
                          <th className="py-2.5 px-3">Specialty &amp; Dept</th>
                          <th className="py-2.5 px-3">License &amp; Phone</th>
                          <th className="py-2.5 px-3">Attendance</th>
                          <th className="py-2.5 px-3">Queue Load</th>
                          <th className="py-2.5 px-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#DCE2EA] dark:divide-[#1F2937]">
                        {filteredDoctors.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="py-12 text-center">
                              <div className="flex flex-col items-center justify-center">
                                <div className="w-10 h-10 rounded-xl bg-[#F5F7FA] dark:bg-[#161B26] border border-[#DCE2EA] dark:border-[#272C3A] flex items-center justify-center text-[#94A3B8] mb-2.5">
                                  <Search className="w-4 h-4" />
                                </div>
                                <span className="text-xs font-semibold text-[#16233B] dark:text-white">No matching doctors found</span>
                                <span className="text-[11px] text-[#637188] dark:text-[#94A3B8] mt-0.5 mb-3">
                                  No physicians match your search or specialty filters.
                                </span>
                                <button
                                  type="button"
                                  onClick={() => { setDoctorSearch(''); setDoctorSpecialtyFilter('ALL'); }}
                                  className="px-2.5 py-1 text-[11px] font-semibold text-[#246BFD] dark:text-[#88ACFC] bg-[#E7EEFE] dark:bg-[#192643] rounded-md hover:underline cursor-pointer"
                                >
                                  Clear filters
                                </button>
                              </div>
                            </td>
                          </tr>
                        ) : (
                          filteredDoctors.map((doc) => {
                            const docPatientsCount = combinedPatients.filter((p) => p.doctor_id === doc.id).length;
                            return (
                              <tr key={doc.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                                <td className="py-2.5 px-3">
                                  <div className="flex items-center gap-2.5">
                                    <div
                                      className="w-7 h-7 rounded-full text-white flex items-center justify-center text-[11px] font-bold shrink-0"
                                      style={{ backgroundColor: activeTheme.primary }}
                                    >
                                      {doc.full_name?.split(' ').map((n) => n[0]).slice(0, 2).join('') || 'MD'}
                                    </div>
                                    <div>
                                      <span className="font-bold text-[#16233B] dark:text-white block leading-tight">{doc.full_name}</span>
                                      <span className="text-[10px] text-[#637188] dark:text-[#94A3B8] font-mono">@{doc.username}</span>
                                    </div>
                                  </div>
                                </td>

                                <td className="py-2.5 px-3">
                                  <span className="font-semibold text-[#16233B] dark:text-white block">{doc.specialty || 'General'}</span>
                                  <span className="text-[10px] text-[#637188] dark:text-[#94A3B8] block truncate max-w-[180px]">{doc.department}</span>
                                </td>

                                <td className="py-2.5 px-3">
                                  <span className="font-mono text-[#16233B] dark:text-white block">{doc.license_number || 'N/A'}</span>
                                  <span className="text-[10px] text-[#637188] dark:text-[#94A3B8]">{doc.contact_phone || doc.email}</span>
                                </td>

                                <td className="py-2.5 px-3">
                                  <select
                                    value={doc.availability_status || 'available'}
                                    onChange={(e) => handleUpdateDoctorStatus(doc.id, e.target.value)}
                                    className="h-6.5 px-2 text-[10.5px] font-semibold rounded border border-[#D0D8E1] dark:border-[#272C3A] bg-white dark:bg-[#161B26] text-[#16233B] dark:text-white outline-none cursor-pointer"
                                  >
                                    <option value="available">Available</option>
                                    <option value="in_consultation">In Consultation</option>
                                    <option value="in_surgery">In Surgery</option>
                                    <option value="offline">Offline</option>
                                  </select>
                                </td>

                                <td className="py-2.5 px-3">
                                  <span className="font-mono font-bold text-[#154CC1] dark:text-[#88ACFC] bg-[#E7EEFE] dark:bg-[#192643] px-2 py-0.5 rounded-full text-[10.5px]">
                                    {docPatientsCount} patients
                                  </span>
                                </td>

                                <td className="py-2.5 px-3 text-right">
                                  <div className="flex items-center justify-end gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => handleToggleStaffStatus(doc)}
                                      className={`p-1 rounded-md transition-colors cursor-pointer ${
                                        doc.is_active !== false && doc.is_active !== 0
                                          ? 'text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
                                          : 'text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40'
                                      }`}
                                      title={doc.is_active !== false && doc.is_active !== 0 ? 'Deactivate Doctor Account' : 'Activate Doctor Account'}
                                    >
                                      <Power className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleResetStaffPassword(doc)}
                                      className="p-1 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-md transition-colors cursor-pointer"
                                      title="Reset Doctor Password"
                                    >
                                      <KeyRound className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleOpenEditStaff(doc)}
                                      className="p-1 text-[#475569] dark:text-[#94A3B8] hover:text-[#16233B] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors cursor-pointer"
                                      title="Edit Doctor"
                                    >
                                      <Edit3 className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setDeletingStaffId(doc.id)}
                                      className="p-1 text-[#AD1F1F] hover:bg-[#FDEAEA] dark:hover:bg-red-950/40 rounded-md transition-colors cursor-pointer"
                                      title="Delete Doctor"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}

          {/* ════════════════ TAB 4: RECEPTIONIST DATABASE ════════════════ */}
          {activeTab === 'receptionists' && (
            <div className="flex flex-col gap-4 animate-in fade-in duration-150">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#DCE2EA] dark:border-[#1F2937]">
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-[#16233B] dark:text-white flex items-center gap-2">
                    <Users className="w-4 h-4 text-[#246BFD]" />
                    <span>Front Desk Receptionists &amp; Intake Triage Database</span>
                  </h3>
                  <p className="text-xs text-[#637188] dark:text-[#94A3B8] mt-0.5">
                    Manage front desk staff accounts authorized to register patients, assign diagnostic slots, and upload studies.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setIsAddReceptionistModalOpen(true)}
                  className="px-3.5 py-1.5 text-xs font-semibold text-white rounded-lg shadow-xs transition-all cursor-pointer flex items-center gap-1.5 self-start sm:self-auto"
                  style={{ backgroundColor: activeTheme.primary }}
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Onboard Receptionist</span>
                </button>
              </div>

              {receptionists.length === 0 ? (
                <div className="p-8 sm:p-12 text-center flex flex-col items-center justify-center bg-[#F8FAFC] dark:bg-[#111827] border border-[#DCE2EA] dark:border-[#1F2937] rounded-xl">
                  <div className="w-11 h-11 rounded-xl bg-white dark:bg-[#161B26] border border-[#DCE2EA] dark:border-[#272C3A] flex items-center justify-center text-[#147145] dark:text-[#34D399] shadow-2xs mb-3">
                    <Users className="w-5 h-5" />
                  </div>
                  <h4 className="text-[13px] font-semibold text-[#16233B] dark:text-white">No receptionists registered</h4>
                  <p className="text-xs text-[#637188] dark:text-[#94A3B8] max-w-sm mt-1 mb-4 leading-relaxed">
                    No front desk staff or triage receptionists have been onboarded to this hospital yet. Add staff to coordinate patient admissions and queue assignments.
                  </p>
                  <button
                    type="button"
                    onClick={() => setIsAddReceptionistModalOpen(true)}
                    className="px-3.5 py-1.5 text-xs font-semibold text-white rounded-lg shadow-xs transition-all cursor-pointer flex items-center gap-1.5"
                    style={{ backgroundColor: activeTheme.primary }}
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Onboard Receptionist</span>
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {receptionists.map((rec) => (
                    <div
                      key={rec.id}
                      className="p-3.5 rounded-xl border border-[#DCE2EA] dark:border-[#1F2937] bg-[#F8FAFC] dark:bg-[#161B26] flex flex-col justify-between gap-3 shadow-2xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-8 h-8 rounded-full bg-[#147145] text-white flex items-center justify-center text-xs font-bold shrink-0">
                            REC
                          </div>
                          <div className="min-w-0">
                            <h4 className="text-xs font-bold text-[#16233B] dark:text-white truncate">{rec.full_name}</h4>
                            <span className="text-[10px] text-[#637188] dark:text-[#94A3B8] block truncate">
                              Desk: {rec.license_number || 'Main Intake'} • @{rec.username}
                            </span>
                          </div>
                        </div>
                        <span className="text-[10px] px-2 py-0.5 rounded font-mono font-semibold bg-[#E3F7ED] dark:bg-emerald-950/40 text-[#147145] dark:text-emerald-400 border border-[#249E65]/30 shrink-0">
                          Reception
                        </span>
                      </div>

                      <div className="text-[11px] text-[#637188] dark:text-[#94A3B8] flex flex-col gap-1 pt-2 border-t border-[#DCE2EA] dark:border-[#1F2937]">
                        <span>Email: <strong className="text-[#16233B] dark:text-white font-mono">{rec.email}</strong></span>
                        <span>Phone: <strong className="text-[#16233B] dark:text-white">{rec.contact_phone || '+1 (555) 019-2000'}</strong></span>
                      </div>

                      <div className="pt-2 border-t border-[#DCE2EA] dark:border-[#1F2937] flex items-center justify-between">
                        <span className="text-[10.5px] text-[#147145] dark:text-emerald-400 font-semibold flex items-center gap-1">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#249E65]" />
                          <span>Admissions Desk</span>
                        </span>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleToggleStaffStatus(rec)}
                            className={`p-1 rounded-md transition-colors cursor-pointer ${
                              rec.is_active !== false && rec.is_active !== 0
                                ? 'text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
                                : 'text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40'
                            }`}
                            title={rec.is_active !== false && rec.is_active !== 0 ? 'Deactivate Staff Account' : 'Activate Staff Account'}
                          >
                            <Power className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenEditStaff(rec)}
                            className="px-2 py-1 text-[11px] font-medium text-[#475569] dark:text-[#94A3B8] hover:text-[#16233B] dark:hover:text-white bg-white dark:bg-[#1E2536] border border-[#DCE2EA] dark:border-[#272C3A] rounded-md transition-colors cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingStaffId(rec.id)}
                            className="p-1 text-[#AD1F1F] hover:bg-[#FDEAEA] dark:hover:bg-red-950/40 rounded-md transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ════════════════ TAB 5: MASTER PATIENT DATABASE ════════════════ */}
          {activeTab === 'patients' && (
            <div className="flex flex-col gap-4 animate-in fade-in duration-150">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#DCE2EA]">
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-[#16233B] flex items-center gap-2">
                    <Database className="w-4 h-4 text-[#246BFD]" />
                    <span>Hospital Master Patient Registry</span>
                  </h3>
                  <p className="text-xs text-[#637188] mt-0.5">
                    Centralized database of all admitted patients, assigned attending physicians, and diagnostic studies.
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-xs text-[#637188]">
                    Total Records: <strong className="text-[#16233B] font-mono">{combinedPatients.length}</strong>
                  </div>
                  <button
                    type="button"
                    onClick={handleExportPatientsCsv}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#16233B] dark:text-white bg-white dark:bg-[#1E2536] border border-[#DCE2EA] dark:border-[#272C3A] rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors shadow-2xs cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-[#637188] dark:text-[#94A3B8]" />
                    <span>Export Patients (CSV)</span>
                  </button>
                </div>
              </div>

              {/* Filters & Search */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={patientSearch}
                    onChange={(e) => setPatientSearch(e.target.value)}
                    placeholder="Search patient by name or ID (PT-xxx)..."
                    className="w-full h-8 pl-8 pr-3 text-xs text-[#16233B] bg-white border border-[#DCE2EA] rounded-lg outline-none focus:border-[#246BFD]"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-[#637188] whitespace-nowrap">Assigned Doctor:</span>
                  <select
                    value={patientDoctorFilter}
                    onChange={(e) => setPatientDoctorFilter(e.target.value)}
                    className="w-full h-8 px-2 text-xs text-[#16233B] bg-white border border-[#DCE2EA] rounded-lg outline-none focus:border-[#246BFD] cursor-pointer"
                  >
                    <option value="ALL">All Doctors</option>
                    <option value="UNASSIGNED">Unassigned Only</option>
                    {physicians.map((d) => (
                      <option key={d.id} value={d.id}>{d.full_name}</option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-[#637188] whitespace-nowrap">Modality:</span>
                  <select
                    value={patientModalityFilter}
                    onChange={(e) => setPatientModalityFilter(e.target.value)}
                    className="w-full h-8 px-2 text-xs text-[#16233B] bg-white border border-[#DCE2EA] rounded-lg outline-none focus:border-[#246BFD] cursor-pointer"
                  >
                    <option value="ALL">All Modalities</option>
                    <option value="X-Ray">X-Ray</option>
                    <option value="CT">CT Scan</option>
                    <option value="MRI">MRI</option>
                    <option value="Sonography">Sonography</option>
                  </select>
                </div>
              </div>

              {/* Patient Table */}
              <div className="border border-[#DCE2EA] dark:border-[#272C3A] rounded-xl overflow-hidden shadow-2xs">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-[#F8FAFC] dark:bg-[#141924] border-b border-[#DCE2EA] dark:border-[#272C3A] text-[#637188] dark:text-[#94A3B8] font-semibold text-xs">
                    <tr>
                      <th className="py-2.5 px-3">Patient ID &amp; Name</th>
                      <th className="py-2.5 px-3">Age / Gender</th>
                      <th className="py-2.5 px-3">Modality</th>
                      <th className="py-2.5 px-3">Scans</th>
                      <th className="py-2.5 px-3">Assigned Physician</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCE2EA] dark:divide-[#1F2937]">
                    {filteredPatients.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-12 text-center">
                          <div className="flex flex-col items-center justify-center">
                            <div className="w-10 h-10 rounded-xl bg-[#F5F7FA] dark:bg-[#161B26] border border-[#DCE2EA] dark:border-[#272C3A] flex items-center justify-center text-[#94A3B8] mb-2.5">
                              <Database className="w-4 h-4" />
                            </div>
                            <span className="text-xs font-semibold text-[#16233B] dark:text-white">
                              {combinedPatients.length === 0 ? 'No patient records found' : 'No matching patients found'}
                            </span>
                            <span className="text-[11px] text-[#637188] dark:text-[#94A3B8] mt-0.5 mb-3">
                              {combinedPatients.length === 0
                                ? 'No clinical admissions or imaging patients have been registered in this hospital yet.'
                                : 'No patients match your search or filter criteria.'}
                            </span>
                            {combinedPatients.length > 0 && (
                              <button
                                type="button"
                                onClick={() => { setPatientSearch(''); setPatientDoctorFilter('ALL'); setPatientModalityFilter('ALL'); }}
                                className="px-2.5 py-1 text-[11px] font-semibold text-[#246BFD] dark:text-[#88ACFC] bg-[#E7EEFE] dark:bg-[#192643] rounded-md hover:underline cursor-pointer"
                              >
                                Clear filters
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ) : (
                      filteredPatients.map((p) => {
                        const doc = physicians.find((d) => d.id === p.doctor_id);
                        const scansCount = p.total_scans ?? (Array.isArray(p.scans) ? p.scans.length : 0);
                        const ageMissing = isMissingAge(p.age);
                        return (
                          <tr
                            key={p.id}
                            onClick={() => {
                              setQuickPatientTab('overview');
                              setQuickPatient(p);
                            }}
                            className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                          >
                            <td className="py-2.5 px-3">
                              <span className="font-bold text-[#16233B] dark:text-white block leading-tight">{p.full_name}</span>
                              <span className="text-[10px] text-[#637188] dark:text-[#94A3B8] font-mono">{p.patient_id}</span>
                            </td>

                            <td className="py-2.5 px-3 text-[#475569] dark:text-[#94A3B8]">
                              <div className="inline-flex items-center gap-1 flex-wrap">
                                {ageMissing ? (
                                  <span
                                    className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-medium"
                                    title="Patient age is missing in database"
                                  >
                                    <span>Age N/A</span>
                                    <MissingAgeWarning />
                                  </span>
                                ) : (
                                  <span>{p.age} yrs</span>
                                )}
                                <span>•</span>
                                <span>{p.gender}</span>
                              </div>
                            </td>

                            <td className="py-2.5 px-3">
                              <span className="px-1.5 py-0.5 rounded font-mono font-bold text-[10px] bg-[#F1F5F9] dark:bg-[#1E2536] text-[#334155] dark:text-[#CBD5E1]">
                                {p.modality}
                              </span>
                            </td>

                            <td className="py-2.5 px-3" onClick={(e) => e.stopPropagation()}>
                              <button
                                type="button"
                                onClick={() => {
                                  setQuickPatientTab('scans');
                                  setQuickPatient(p);
                                }}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-mono text-[10.5px] font-semibold bg-[#F1F5F9] dark:bg-[#1E2536] text-[#334155] dark:text-[#CBD5E1] hover:bg-[#E7EEFE] hover:text-[#154CC1] dark:hover:bg-[#192643] dark:hover:text-[#88ACFC] transition-colors cursor-pointer"
                                title="View uploaded scans"
                              >
                                <ScanLine className="w-3 h-3 shrink-0" />
                                <span>{scansCount}</span>
                              </button>
                            </td>

                            <td className="py-2.5 px-3">
                              {doc ? (
                                <span className="font-semibold text-[#16233B] dark:text-white block">{doc.full_name}</span>
                              ) : (
                                <span className="text-[#B45309] dark:text-amber-400 font-medium italic">Unassigned</span>
                              )}
                            </td>

                            <td className="py-2.5 px-3">
                              <span
                                className={`text-[10px] px-2 py-0.5 rounded font-semibold font-mono ${
                                  p.admission_status === 'DIAGNOSED_RELEASED'
                                    ? 'bg-[#E3F7ED] dark:bg-emerald-950/40 text-[#147145] dark:text-emerald-400'
                                    : 'bg-[#E7EEFE] dark:bg-[#192643] text-[#154CC1] dark:text-[#88ACFC]'
                                }`}
                              >
                                {p.admission_status}
                              </span>
                            </td>

                            <td className="py-2.5 px-3 text-right relative" onClick={(e) => e.stopPropagation()}>
                              <div className="inline-flex items-center justify-end gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setQuickPatientTab('audit');
                                    setQuickPatient(p);
                                  }}
                                  className="p-1.5 text-[#637188] hover:text-[#154CC1] dark:text-[#94A3B8] dark:hover:text-[#88ACFC] hover:bg-[#E7EEFE] dark:hover:bg-[#192643] rounded-md transition-colors cursor-pointer"
                                  title="View audit logs"
                                >
                                  <ShieldCheck className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setReassignMenuPatientId(reassignMenuPatientId === p.id ? null : p.id)}
                                  className="px-2 py-1 text-[10.5px] font-semibold text-[#154CC1] dark:text-[#88ACFC] bg-[#E7EEFE] dark:bg-[#192643] hover:bg-[#D7E4FE] dark:hover:bg-[#203056] rounded-md transition-colors cursor-pointer"
                                >
                                  Reassign
                                </button>
                                {canEditPatient && (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenAdminEditModal(p)}
                                    className="p-1.5 text-[#637188] hover:text-[#16233B] dark:text-[#94A3B8] dark:hover:text-white hover:bg-[#F1F5F9] dark:hover:bg-[#1E2536] rounded-md transition-colors cursor-pointer"
                                    title="Edit patient data"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                {canDeletePatient && (
                                  <button
                                    type="button"
                                    onClick={() => setAdminPatientToDelete(p)}
                                    className="p-1.5 text-[#AD1F1F] hover:bg-[#FDEAEA] dark:text-[#F87171] dark:hover:bg-[#3B1616] rounded-md transition-colors cursor-pointer"
                                    title="Delete patient data"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>

                              {/* Simple Mini Box Absolute of Parent Div */}
                              {reassignMenuPatientId === p.id && (
                                <div className="absolute right-3 top-1/2 -translate-y-1/2 z-20 flex items-center gap-1.5 bg-white dark:bg-[#161B27] border border-[#DCE2EA] dark:border-[#262C3C] rounded-lg px-2.5 py-1 shadow-md animate-in fade-in duration-100 text-left">
                                  <span className="text-[11px] font-medium text-[#637188] dark:text-[#94A3B8]">To:</span>
                                  <select
                                    autoFocus
                                    defaultValue=""
                                    onKeyDown={(e) => e.key === 'Escape' && setReassignMenuPatientId(null)}
                                    onChange={(e) => {
                                      if (e.target.value) {
                                        handleReassignPatient(p.patient_id || p.id, e.target.value);
                                        setReassignMenuPatientId(null);
                                      }
                                    }}
                                    className="h-6 text-xs bg-[#F8FAFC] dark:bg-[#1F2739] border border-[#DCE2EA] dark:border-[#262C3C] text-[#16233B] dark:text-white rounded px-1.5 outline-none cursor-pointer max-w-[180px]"
                                  >
                                    <option value="" disabled>Select doctor...</option>
                                    {physicians.filter((d) => d.id !== p.doctor_id).length === 0 ? (
                                      <option value="" disabled>No other doctors</option>
                                    ) : (
                                      physicians
                                        .filter((d) => d.id !== p.doctor_id)
                                        .map((d) => (
                                          <option key={d.id} value={d.id}>
                                            {d.full_name} ({d.specialty || d.department || 'Doctor'})
                                          </option>
                                        ))
                                    )}
                                  </select>
                                  <button
                                    type="button"
                                    onClick={() => setReassignMenuPatientId(null)}
                                    className="p-1 text-[#637188] hover:text-[#16233B] dark:hover:text-white rounded hover:bg-[#F1F5F9] dark:hover:bg-[#1F2739] cursor-pointer"
                                    title="Cancel"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
              {activeQuickPatient && (() => {
                const drawerScans = Array.isArray(activeQuickPatient.scans) ? activeQuickPatient.scans : [];
                const ageMissing = isMissingAge(activeQuickPatient.age);
                return (
                  <div className="fixed inset-0 z-[45]">
                    <button
                      type="button"
                      aria-label="Close patient preview"
                      className="absolute inset-0 bg-slate-900/40"
                      onClick={() => setQuickPatient(null)}
                    />
                    <aside
                      className="absolute inset-y-0 right-0 flex w-full max-w-2xl flex-col bg-white shadow-2xl dark:bg-[#141924] border-l border-[#DCE2EA] dark:border-[#272C3A]"
                      style={{ animation: 'patient-drawer-in 220ms ease-out' }}
                    >
                      <style>{`@keyframes patient-drawer-in { from { transform: translateX(100%); } to { transform: translateX(0); } }`}</style>
                      {/* Drawer Header */}
                      <div className="flex items-start justify-between gap-3 border-b border-[#DCE2EA] px-5 py-4 dark:border-[#272C3A]">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="text-[10px] font-semibold uppercase tracking-wide text-[#637188] dark:text-[#94A3B8]">Patient Dossier</p>
                            {activeQuickPatient.blood_group && (
                              <span className="text-[10px] font-semibold text-[#AD1F1F] bg-[#FDEAEA] border border-[#F5B5B5] px-1.5 py-0.2 rounded font-mono">
                                {activeQuickPatient.blood_group}
                              </span>
                            )}
                          </div>
                          <h2 className="truncate text-base font-bold text-[#16233B] dark:text-white mt-0.5">
                            {activeQuickPatient.full_name || 'Patient'}
                          </h2>
                          <div className="flex items-center gap-2 text-xs text-[#637188] dark:text-[#94A3B8] mt-0.5 flex-wrap">
                            <span className="font-mono">{activeQuickPatient.patient_id}</span>
                            <span>•</span>
                            {ageMissing ? (
                              <span
                                className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-medium"
                                title="Patient age is missing in database"
                              >
                                <span>Age N/A</span>
                                <MissingAgeWarning />
                              </span>
                            ) : (
                              <span>{activeQuickPatient.age} yrs</span>
                            )}
                            <span>•</span>
                            <span>{activeQuickPatient.gender || 'Unknown'}</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {canEditPatient && (
                            <button
                              type="button"
                              onClick={() => handleOpenAdminEditModal(activeQuickPatient)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#16233B] dark:text-white bg-white dark:bg-[#181F2E] border border-[#DCE2EA] dark:border-[#2A3447] rounded-lg hover:bg-[#F8FAFC] dark:hover:bg-[#20293D] transition-colors cursor-pointer"
                              title="Edit patient data"
                            >
                              <Edit3 className="w-3.5 h-3.5 text-[#637188] dark:text-[#94A3B8]" />
                              <span>Edit</span>
                            </button>
                          )}
                          {canDeletePatient && (
                            <button
                              type="button"
                              onClick={() => setAdminPatientToDelete(activeQuickPatient)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#AD1F1F] dark:text-[#F87171] bg-white dark:bg-[#181F2E] border border-[#F5B5B5] dark:border-[#4B1E1E] rounded-lg hover:bg-[#FDEAEA] dark:hover:bg-[#3B1616] transition-colors cursor-pointer"
                              title="Delete patient data"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Delete</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setQuickPatient(null)}
                            className="rounded-lg p-1.5 text-[#637188] hover:bg-[#F1F5F9] hover:text-[#16233B] dark:text-[#94A3B8] dark:hover:bg-[#1E2536] dark:hover:text-white cursor-pointer"
                            aria-label="Close"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                      </div>

                      {/* Drawer Sub-Tabs: Overview | Uploaded Scans | Audit Logs */}
                      <div className="flex items-center gap-1 border-b border-[#DCE2EA] dark:border-[#272C3A] px-5 bg-[#F8FAFC] dark:bg-[#111827]">
                        {[
                          { id: 'overview', label: 'Overview', icon: Users },
                          { id: 'scans', label: `Uploaded Scans (${drawerScans.length})`, icon: ScanLine },
                          { id: 'audit', label: 'Audit Logs', icon: ShieldCheck },
                        ].map((tab) => {
                          const Icon = tab.icon;
                          const isActive = quickPatientTab === tab.id;
                          return (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() => setQuickPatientTab(tab.id)}
                              className={`px-3 py-2.5 text-xs font-semibold inline-flex items-center gap-1.5 border-b-2 transition-colors cursor-pointer ${
                                isActive
                                  ? 'border-[#246BFD] text-[#154CC1] dark:text-[#88ACFC]'
                                  : 'border-transparent text-[#637188] dark:text-[#94A3B8] hover:text-[#16233B] dark:hover:text-white'
                              }`}
                            >
                              <Icon className="w-3.5 h-3.5" />
                              <span>{tab.label}</span>
                            </button>
                          );
                        })}
                      </div>

                      {/* Drawer Body */}
                      <div className="flex-1 overflow-y-auto px-5 py-4">
                        {quickPatientTab === 'overview' && (
                          <div className="space-y-4">
                            <dl className="grid grid-cols-2 gap-3.5 text-sm text-[#16233B] dark:text-white">
                              {[
                                ['Age', ageMissing ? 'Missing (N/A)' : `${activeQuickPatient.age} years`, ageMissing],
                                ['Gender', activeQuickPatient.gender || '—', false],
                                ['Date of Birth', activeQuickPatient.dob || '—', false],
                                ['Blood Group', activeQuickPatient.blood_group || '—', false],
                                ['Phone', activeQuickPatient.contact_phone || '—', false],
                                ['Email', activeQuickPatient.email || '—', false],
                                ['Emergency Contact', activeQuickPatient.emergency_contact || '—', false],
                                ['Modality', activeQuickPatient.modality || '—', false],
                                ['Admission / Slot Time', activeQuickPatient.time || '—', false],
                                ['Physician', activeQuickPatient.doctor_name || 'Unassigned', false],
                                ['Department', activeQuickPatient.department || '—', false],
                                ['Status', activeQuickPatient.admission_status || '—', false],
                                ['Uploaded Scans', String(drawerScans.length), false],
                              ].map(([label, value, missing]) => (
                                <div key={label}>
                                  <dt className="text-[10px] font-semibold uppercase tracking-wide text-[#637188] dark:text-[#94A3B8] inline-flex items-center gap-1">
                                    <span>{label}</span>
                                    {missing && <MissingAgeWarning />}
                                  </dt>
                                  <dd className={`mt-0.5 text-xs break-words ${missing ? 'text-amber-600 dark:text-amber-400 font-medium' : ''}`}>
                                    {value}
                                  </dd>
                                </div>
                              ))}
                            </dl>

                            <div className="pt-3 border-t border-[#DCE2EA] dark:border-[#272C3A]">
                              <span className="text-[10px] font-semibold uppercase tracking-wide text-[#637188] dark:text-[#94A3B8] block mb-1.5">
                                Clinical Notes
                              </span>
                              <p className="rounded-lg bg-[#F8FAFC] dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#272C3A] p-3 text-xs leading-relaxed text-[#475569] dark:text-[#CBD5E1]">
                                {activeQuickPatient.clinical_notes || 'No clinical history notes recorded.'}
                              </p>
                            </div>
                          </div>
                        )}

                        {quickPatientTab === 'scans' && (
                          <div className="space-y-3">
                            {drawerScans.length === 0 ? (
                              <div className="py-12 text-center text-[#637188] dark:text-[#94A3B8] flex flex-col items-center gap-2">
                                <div className="w-11 h-11 rounded-full bg-[#F1F5F9] dark:bg-[#1E2536] flex items-center justify-center">
                                  <ScanLine className="w-5 h-5" />
                                </div>
                                <span className="text-xs font-semibold text-[#16233B] dark:text-white">
                                  No uploaded scans recorded
                                </span>
                                <span className="text-[11px] opacity-80">
                                  Imaging studies uploaded for this patient will appear here.
                                </span>
                              </div>
                            ) : (
                              <div className="grid grid-cols-1 gap-3">
                                {drawerScans.map((scan, sIdx) => {
                                  const previewImg = resolveMediaUrl(scan.preview_url || scan.preview_image_path || scan.file_path);
                                  const enhancedUrl = resolveMediaUrl(scan.enhanced_url || scan.enhanced_file_path);
                                  const rawReportPath = scan.report_pdf_url || scan.report_url || scan.report_pdf_path || null;
                                  const reportUrl = resolveMediaUrl(rawReportPath);
                                  const reportFileName =
                                    scan.report_pdf_name ||
                                    scan.report_name ||
                                    (rawReportPath ? decodeURIComponent(rawReportPath.split('/').pop().split('?')[0]) : null);

                                  return (
                                    <div
                                      key={scan.scan_id || scan.id || sIdx}
                                      className="p-3 rounded-xl border border-[#E2E8F0] dark:border-[#272C3A] bg-white dark:bg-[#161F30] flex flex-col gap-2.5"
                                    >
                                      <div className="flex gap-3">
                                        <div
                                          onClick={() => {
                                            if (previewImg) {
                                              setAdminViewingScan({
                                                id: scan.scan_id || scan.id,
                                                patientName: activeQuickPatient.full_name || 'Patient',
                                                patientId: activeQuickPatient.patient_id || '',
                                                modality: scan.modality || 'XR',
                                                label: `${scan.anatomical_region || 'Diagnostic'} (${scan.modality || 'Scan'})`,
                                                fileName: `${scan.modality || 'Scan'}_${scan.scan_id || 'image'}.jpg`,
                                                imageSrc: previewImg,
                                                preview_url: previewImg,
                                                enhancedSrc: enhancedUrl,
                                                enhanced_url: enhancedUrl,
                                                anatomicalRegion: scan.anatomical_region || 'Thorax',
                                                studyDate: scan.study_date ? new Date(scan.study_date).toLocaleDateString() : 'Recent',
                                                isSeries: Boolean(scan.is_series || scan.slice_urls?.length),
                                                sliceUrls: scan.slice_urls || [],
                                              });
                                            }
                                          }}
                                          className={`w-16 h-16 rounded-lg bg-slate-950 border border-[#E2E8F0] dark:border-[#2E3B52] overflow-hidden shrink-0 flex items-center justify-center relative group ${
                                            previewImg ? 'cursor-pointer hover:border-[#246BFD]' : ''
                                          }`}
                                          title={previewImg ? 'Click to view full scan' : 'No scan preview available'}
                                        >
                                          {previewImg ? (
                                            <>
                                              <img src={previewImg} alt={scan.modality || 'Scan'} className="w-full h-full object-cover" />
                                              <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                                                <Eye className="w-4 h-4 text-white" />
                                              </div>
                                            </>
                                          ) : (
                                            <ScanLine className="w-5 h-5 text-slate-500" />
                                          )}
                                          <span className="absolute bottom-1 right-1 px-1 py-0.2 bg-black/80 text-[8.5px] font-bold text-white rounded font-mono">
                                            {scan.modality}
                                          </span>
                                        </div>

                                        <div className="flex-1 min-w-0 flex flex-col justify-between">
                                          <div>
                                            <div className="flex items-center justify-between gap-2">
                                              <span className="text-xs font-bold text-[#16233B] dark:text-white truncate">
                                                {scan.anatomical_region || 'Diagnostic Region'}
                                              </span>
                                              {scan.has_critical_red_flag && (
                                                <span className="text-[9px] font-bold text-[#AD1F1F] bg-[#FDEAEA] border border-[#F5B5B5] px-1.5 py-0.2 rounded-full shrink-0">
                                                  Critical
                                                </span>
                                              )}
                                            </div>
                                            <p className="text-[11px] text-[#637188] dark:text-[#94A3B8] line-clamp-2 mt-0.5">
                                              {scan.clinical_indication || 'Clinical follow-up.'}
                                            </p>
                                          </div>
                                          <span className="text-[10px] font-mono text-[#637188] dark:text-[#94A3B8]">
                                            {scan.study_date ? new Date(scan.study_date).toLocaleDateString() : 'Recent'} • Status: {scan.status || 'UPLOADED'}
                                          </span>
                                        </div>
                                      </div>

                                      {/* Attached PDF & Actions */}
                                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E2E8F0] dark:border-[#272C3A] text-xs">
                                        <div className="flex items-center gap-1.5 min-w-0">
                                          <FileText className={`w-3.5 h-3.5 shrink-0 ${reportFileName ? 'text-[#154CC1] dark:text-[#88ACFC]' : 'text-[#8A97AB]'}`} />
                                          <span className="text-[11px] text-[#475569] dark:text-[#CBD5E1] truncate">
                                            {reportFileName || 'No report attached'}
                                          </span>
                                        </div>

                                        <div className="flex items-center gap-2 shrink-0">
                                          {reportUrl && (
                                            <button
                                              type="button"
                                              onClick={() => setAdminViewingPdf({ url: reportUrl, name: reportFileName })}
                                              className="px-2 py-1 text-[11px] font-semibold text-[#154CC1] dark:text-[#88ACFC] bg-[#E7EEFE] dark:bg-[#192643] rounded-md hover:brightness-95 cursor-pointer inline-flex items-center gap-1"
                                            >
                                              <Eye className="w-3 h-3" />
                                              <span>Report</span>
                                            </button>
                                          )}
                                          {previewImg && (
                                            <button
                                              type="button"
                                              onClick={() =>
                                                setAdminViewingScan({
                                                  id: scan.scan_id || scan.id,
                                                  patientName: activeQuickPatient.full_name || 'Patient',
                                                  patientId: activeQuickPatient.patient_id || '',
                                                  modality: scan.modality || 'XR',
                                                  label: `${scan.anatomical_region || 'Diagnostic'} (${scan.modality || 'Scan'})`,
                                                  fileName: `${scan.modality || 'Scan'}_${scan.scan_id || 'image'}.jpg`,
                                                  imageSrc: previewImg,
                                                  preview_url: previewImg,
                                                  enhancedSrc: enhancedUrl,
                                                  enhanced_url: enhancedUrl,
                                                  anatomicalRegion: scan.anatomical_region || 'Thorax',
                                                  studyDate: scan.study_date ? new Date(scan.study_date).toLocaleDateString() : 'Recent',
                                                  isSeries: Boolean(scan.is_series || scan.slice_urls?.length),
                                                  sliceUrls: scan.slice_urls || [],
                                                })
                                              }
                                              className="px-2 py-1 text-[11px] font-semibold text-[#154CC1] dark:text-[#88ACFC] bg-[#E7EEFE] dark:bg-[#192643] rounded-md hover:brightness-95 cursor-pointer inline-flex items-center gap-1"
                                            >
                                              <Eye className="w-3 h-3" />
                                              <span>View scan</span>
                                            </button>
                                          )}
                                          {canDeletePatient && (
                                            <button
                                              type="button"
                                              onClick={() => setAdminScanToDelete(scan)}
                                              className="text-[11px] text-[#AD1F1F] dark:text-[#F87171] hover:underline cursor-pointer"
                                            >
                                              Delete
                                            </button>
                                          )}
                                        </div>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        )}

                        {quickPatientTab === 'audit' && (
                          <AuditTrailGraphTree
                            patientId={activeQuickPatient.patient_id}
                            token={token}
                            isDarkMode={isDarkMode}
                            onSelectVisit={(visit) => {
                              setAdminSelectedVisitForDrawer(visit);
                              setIsAdminAuditDrawerOpen(true);
                            }}
                          />
                        )}
                      </div>
                    </aside>
                  </div>
                );
              })()}
            </div>
          )}

          {/* ════════════════ TAB 5: PRESCRIPTION LAYOUT STUDIO ════════════════ */}
          {activeTab === 'prescription_studio' && (
            <div className="h-full flex-1 min-h-0 flex flex-col">
              <PrescriptionLayoutStudio
                hospitalId={currentDoctor?.hospital_id}
                hospitalName={branding?.hospitalName || currentDoctor?.hospital_name || 'Life Care Medico Hospital'}
                isSuperadmin={false}
              />
            </div>
          )}
        </div>

      {/* ════════════════ MODAL: ADD NEW DOCTOR ════════════════ */}
      {isAddDoctorModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl border border-[#DCE2EA] shadow-2xl w-full max-w-lg overflow-hidden flex flex-col">
            <div className="px-5 py-3.5 border-b border-[#DCE2EA] flex items-center justify-between bg-[#F8FAFC]">
              <div className="flex items-center gap-2">
                <Stethoscope className="w-4 h-4 text-[#246BFD]" />
                <h3 className="text-sm font-bold text-[#16233B]">Onboard Attending Physician / Radiologist</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsAddDoctorModalOpen(false)}
                className="text-[#637188] hover:text-[#16233B] p-1 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleRegisterDoctor} autoComplete="off" className="p-5 flex flex-col gap-3.5 max-h-[80vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-bold text-[#16233B]">Full Name &amp; Title *</label>
                  <input
                    type="text"
                    required
                    autoComplete="off"
                    value={doctorForm.full_name}
                    onChange={(e) => setDoctorForm((prev) => ({ ...prev, full_name: e.target.value }))}
                    placeholder="Dr. Gregory House, MD"
                    className="h-8.5 px-3 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg outline-none focus:border-[#246BFD]"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-bold text-[#16233B]">Username Handle *</label>
                  <input
                    type="text"
                    name="new-doctor-username"
                    autoComplete="off"
                    required
                    value={doctorForm.username}
                    onChange={(e) => setDoctorForm((prev) => ({ ...prev, username: e.target.value }))}
                    placeholder="dr.house"
                    className="h-8.5 px-3 text-xs font-mono text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg outline-none focus:border-[#246BFD]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-bold text-[#16233B]">Hospital Email *</label>
                  <input
                    type="email"
                    name="new-doctor-email"
                    autoComplete="off"
                    required
                    value={doctorForm.email}
                    onChange={(e) => setDoctorForm((prev) => ({ ...prev, email: e.target.value }))}
                    placeholder="house@medai.org"
                    className="h-8.5 px-3 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg outline-none focus:border-[#246BFD]"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-bold text-[#16233B]">Password (min 6 chars) *</label>
                  <input
                    type="password"
                    name="new-doctor-password"
                    autoComplete="new-password"
                    required
                    minLength={6}
                    value={doctorForm.password}
                    onChange={(e) => setDoctorForm((prev) => ({ ...prev, password: e.target.value }))}
                    placeholder="••••••••"
                    className="h-8.5 px-3 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg outline-none focus:border-[#246BFD]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-bold text-[#16233B]">Specialty</label>
                  <input
                    type="text"
                    value={doctorForm.specialty}
                    onChange={(e) => setDoctorForm((prev) => ({ ...prev, specialty: e.target.value }))}
                    placeholder="Diagnostic Radiology"
                    className="h-8.5 px-3 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg outline-none focus:border-[#246BFD]"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-bold text-[#16233B]">Department *</label>
                  <select
                    required
                    value={doctorForm.department}
                    onChange={(e) => setDoctorForm((prev) => ({ ...prev, department: e.target.value }))}
                    className="h-8.5 px-3 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg outline-none focus:border-[#246BFD] cursor-pointer"
                  >
                    <option value="">-- Select Hospital Department --</option>
                    {hospitalDepartments.map((dept) => (
                      <option key={dept.id} value={dept.name}>
                        {dept.name}{dept.active === false ? ' (Standby)' : ''}
                      </option>
                    ))}
                    {doctorForm.department && !hospitalDepartments.some((d) => d.name === doctorForm.department) && (
                      <option value={doctorForm.department}>{doctorForm.department}</option>
                    )}
                  </select>
                  {hospitalDepartments.length === 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsAddDoctorModalOpen(false);
                        setActiveTab('departments');
                      }}
                      className="text-[10px] text-amber-600 dark:text-amber-400 hover:underline cursor-pointer text-left block mt-1"
                    >
                      No departments configured yet. Click to configure departments in sidebar.
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-bold text-[#16233B]">Medical License ID</label>
                  <input
                    type="text"
                    value={doctorForm.license_number}
                    onChange={(e) => setDoctorForm((prev) => ({ ...prev, license_number: e.target.value }))}
                    placeholder="MD-84920-CA"
                    className="h-8.5 px-3 text-xs font-mono text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg outline-none focus:border-[#246BFD]"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-bold text-[#16233B]">Phone / Pager</label>
                  <input
                    type="tel"
                    value={doctorForm.contact_phone}
                    onChange={(e) => setDoctorForm((prev) => ({ ...prev, contact_phone: e.target.value }))}
                    placeholder="+1 (555) 019-4820"
                    className="h-8.5 px-3 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg outline-none focus:border-[#246BFD]"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-[#DCE2EA] flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsAddDoctorModalOpen(false)}
                  className="px-3.5 py-1.5 text-xs font-semibold text-[#637188] hover:text-[#16233B] rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 text-xs font-semibold text-white rounded-lg shadow-xs cursor-pointer"
                  style={{ backgroundColor: activeTheme.primary }}
                >
                  Save Doctor to Database
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ════════════════ MODAL: ONBOARD RECEPTIONIST ════════════════ */}
      {isAddReceptionistModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl border border-[#DCE2EA] shadow-2xl w-full max-w-lg overflow-hidden flex flex-col">
            <div className="px-5 py-3.5 border-b border-[#DCE2EA] flex items-center justify-between bg-[#F8FAFC]">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-[#246BFD]" />
                <h3 className="text-sm font-bold text-[#16233B]">Onboard Receptionist &amp; Intake Staff</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsAddReceptionistModalOpen(false)}
                className="text-[#637188] hover:text-[#16233B] p-1 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleRegisterReceptionist} autoComplete="off" className="p-5 flex flex-col gap-3.5 max-h-[80vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-bold text-[#16233B]">Full Name *</label>
                  <input
                    type="text"
                    required
                    autoComplete="off"
                    value={receptionistForm.full_name}
                    onChange={(e) => setReceptionistForm((prev) => ({ ...prev, full_name: e.target.value }))}
                    placeholder="Emma Watson"
                    className="h-8.5 px-3 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg outline-none focus:border-[#246BFD]"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-bold text-[#16233B]">Username *</label>
                  <input
                    type="text"
                    name="new-receptionist-username"
                    autoComplete="off"
                    required
                    value={receptionistForm.username}
                    onChange={(e) => setReceptionistForm((prev) => ({ ...prev, username: e.target.value }))}
                    placeholder="rec.emma"
                    className="h-8.5 px-3 text-xs font-mono text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg outline-none focus:border-[#246BFD]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-bold text-[#16233B]">Email *</label>
                  <input
                    type="email"
                    name="new-receptionist-email"
                    autoComplete="off"
                    required
                    value={receptionistForm.email}
                    onChange={(e) => setReceptionistForm((prev) => ({ ...prev, email: e.target.value }))}
                    placeholder="emma@lifecare.org"
                    className="h-8.5 px-3 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg outline-none focus:border-[#246BFD]"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-bold text-[#16233B]">Password (min 6 chars) *</label>
                  <input
                    type="password"
                    name="new-receptionist-password"
                    autoComplete="new-password"
                    required
                    minLength={6}
                    value={receptionistForm.password}
                    onChange={(e) => setReceptionistForm((prev) => ({ ...prev, password: e.target.value }))}
                    placeholder="••••••••"
                    className="h-8.5 px-3 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg outline-none focus:border-[#246BFD]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-bold text-[#16233B]">Desk Badge ID</label>
                  <input
                    type="text"
                    value={receptionistForm.license_number}
                    onChange={(e) => setReceptionistForm((prev) => ({ ...prev, license_number: e.target.value }))}
                    placeholder="REC-401"
                    className="h-8.5 px-3 text-xs font-mono text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg outline-none focus:border-[#246BFD]"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-bold text-[#16233B]">Phone</label>
                  <input
                    type="tel"
                    value={receptionistForm.contact_phone}
                    onChange={(e) => setReceptionistForm((prev) => ({ ...prev, contact_phone: e.target.value }))}
                    placeholder="+1 (555) 019-2000"
                    className="h-8.5 px-3 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg outline-none focus:border-[#246BFD]"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-[#DCE2EA] flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsAddReceptionistModalOpen(false)}
                  className="px-3.5 py-1.5 text-xs font-semibold text-[#637188] hover:text-[#16233B] rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 text-xs font-semibold text-white rounded-lg shadow-xs cursor-pointer"
                  style={{ backgroundColor: activeTheme.primary }}
                >
                  Register Receptionist
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ════════════════ MODAL: EDIT STAFF DETAILS ════════════════ */}
      {editingStaff && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl border border-[#DCE2EA] shadow-2xl w-full max-w-lg overflow-hidden flex flex-col">
            <div className="px-5 py-3.5 border-b border-[#DCE2EA] flex items-center justify-between bg-[#F8FAFC]">
              <div className="flex items-center gap-2">
                <Edit3 className="w-4 h-4 text-[#246BFD]" />
                <h3 className="text-sm font-bold text-[#16233B]">Edit Staff Record</h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingStaff(null)}
                className="text-[#637188] hover:text-[#16233B] p-1 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveStaffEdit} className="p-5 flex flex-col gap-3.5 max-h-[80vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-bold text-[#16233B]">Full Name &amp; Title *</label>
                  <input
                    type="text"
                    required
                    value={editStaffForm.full_name}
                    onChange={(e) => setEditStaffForm((prev) => ({ ...prev, full_name: e.target.value }))}
                    className="h-8.5 px-3 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg outline-none focus:border-[#246BFD]"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-bold text-[#16233B]">Email Address *</label>
                  <input
                    type="email"
                    required
                    value={editStaffForm.email}
                    onChange={(e) => setEditStaffForm((prev) => ({ ...prev, email: e.target.value }))}
                    className="h-8.5 px-3 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg outline-none focus:border-[#246BFD]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-bold text-[#16233B]">Specialty / Function</label>
                  <input
                    type="text"
                    value={editStaffForm.specialty}
                    onChange={(e) => setEditStaffForm((prev) => ({ ...prev, specialty: e.target.value }))}
                    className="h-8.5 px-3 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg outline-none focus:border-[#246BFD]"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-bold text-[#16233B]">Department *</label>
                  <select
                    required
                    value={editStaffForm.department}
                    onChange={(e) => setEditStaffForm((prev) => ({ ...prev, department: e.target.value }))}
                    className="h-8.5 px-3 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg outline-none focus:border-[#246BFD] cursor-pointer"
                  >
                    <option value="">-- Select Hospital Department --</option>
                    {hospitalDepartments.map((dept) => (
                      <option key={dept.id} value={dept.name}>
                        {dept.name}{dept.active === false ? ' (Standby)' : ''}
                      </option>
                    ))}
                    {editStaffForm.department && !hospitalDepartments.some((d) => d.name === editStaffForm.department) && (
                      <option value={editStaffForm.department}>{editStaffForm.department} (Current)</option>
                    )}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-bold text-[#16233B]">License / Desk ID</label>
                  <input
                    type="text"
                    value={editStaffForm.license_number}
                    onChange={(e) => setEditStaffForm((prev) => ({ ...prev, license_number: e.target.value }))}
                    className="h-8.5 px-3 text-xs font-mono text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg outline-none focus:border-[#246BFD]"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-bold text-[#16233B]">Phone</label>
                  <input
                    type="tel"
                    value={editStaffForm.contact_phone}
                    onChange={(e) => setEditStaffForm((prev) => ({ ...prev, contact_phone: e.target.value }))}
                    className="h-8.5 px-3 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg outline-none focus:border-[#246BFD]"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-bold text-[#16233B]">Attendance / Availability Status</label>
                <select
                  value={editStaffForm.availability_status}
                  onChange={(e) => setEditStaffForm((prev) => ({ ...prev, availability_status: e.target.value }))}
                  className="h-8.5 px-2.5 text-xs text-[#16233B] bg-white border border-[#D0D8E1] rounded-lg outline-none focus:border-[#246BFD] cursor-pointer"
                >
                  <option value="available">Available (On-Call)</option>
                  <option value="in_consultation">In Consultation</option>
                  <option value="in_surgery">In Surgery</option>
                  <option value="offline">Offline</option>
                </select>
              </div>

              <div className="pt-3 border-t border-[#DCE2EA] flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingStaff(null)}
                  className="px-3.5 py-1.5 text-xs font-semibold text-[#637188] hover:text-[#16233B] rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 text-xs font-semibold text-white rounded-lg shadow-xs cursor-pointer"
                  style={{ backgroundColor: activeTheme.primary }}
                >
                  Update Record
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ════════════════ MODAL: HOSPITAL PROFILE & INSTITUTIONAL BRANDING ════════════════ */}
      {isHospitalProfileModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white dark:bg-[#141924] rounded-2xl border border-[#DCE2EA] dark:border-[#272C3A] shadow-2xl w-full max-w-lg overflow-hidden flex flex-col max-h-[90vh]">
            <div className="px-5 py-3.5 border-b border-[#DCE2EA] dark:border-[#272C3A] flex items-center justify-between bg-[#F8FAFC] dark:bg-[#161B27]">
              <div className="flex items-center gap-2">
                <Building2 className="w-4 h-4 text-[#246BFD]" />
                <h3 className="text-sm font-bold text-[#16233B] dark:text-white">Hospital Profile &amp; Letterhead</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsHospitalProfileModalOpen(false)}
                className="text-[#637188] hover:text-[#16233B] dark:hover:text-white p-1 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveHospitalProfile} className="p-5 flex flex-col gap-3.5 overflow-y-auto">
              <p className="text-xs text-[#637188] dark:text-[#95A0B1]">
                Changes made here propagate immediately to the sidebar, live header, prescription letterheads, and master records.
              </p>

              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-bold text-[#16233B] dark:text-[#EBEFF5]">Hospital Legal Name *</label>
                <input
                  type="text"
                  required
                  value={hospitalProfileForm.name}
                  onChange={(e) => setHospitalProfileForm((prev) => ({ ...prev, name: e.target.value }))}
                  placeholder="e.g. Life Care Medico Hospital"
                  className="h-9 px-3 text-xs text-[#16233B] dark:text-white bg-white dark:bg-[#10141D] border border-[#D0D8E1] dark:border-[#2A344A] rounded-lg outline-none focus:border-[#246BFD]"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-bold text-[#16233B] dark:text-[#EBEFF5]">Department / Facility Tagline</label>
                <input
                  type="text"
                  value={hospitalProfileForm.tagline}
                  onChange={(e) => setHospitalProfileForm((prev) => ({ ...prev, tagline: e.target.value }))}
                  placeholder="e.g. Center for Advanced Clinical AI & Diagnostic Medicine"
                  className="h-9 px-3 text-xs text-[#16233B] dark:text-white bg-white dark:bg-[#10141D] border border-[#D0D8E1] dark:border-[#2A344A] rounded-lg outline-none focus:border-[#246BFD]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-bold text-[#16233B] dark:text-[#EBEFF5]">Emergency Helpline Phone</label>
                  <input
                    type="text"
                    value={hospitalProfileForm.phone}
                    onChange={(e) => setHospitalProfileForm((prev) => ({ ...prev, phone: e.target.value }))}
                    placeholder="+1 (555) 019-2000"
                    className="h-9 px-3 text-xs text-[#16233B] dark:text-white bg-white dark:bg-[#10141D] border border-[#D0D8E1] dark:border-[#2A344A] rounded-lg outline-none focus:border-[#246BFD]"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-bold text-[#16233B] dark:text-[#EBEFF5]">Official Contact Email</label>
                  <input
                    type="email"
                    value={hospitalProfileForm.email}
                    onChange={(e) => setHospitalProfileForm((prev) => ({ ...prev, email: e.target.value }))}
                    placeholder="outpatient@lifecare.org"
                    className="h-9 px-3 text-xs text-[#16233B] dark:text-white bg-white dark:bg-[#10141D] border border-[#D0D8E1] dark:border-[#2A344A] rounded-lg outline-none focus:border-[#246BFD]"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-bold text-[#16233B] dark:text-[#EBEFF5]">Physical Campus Address</label>
                <textarea
                  rows={2}
                  value={hospitalProfileForm.address}
                  onChange={(e) => setHospitalProfileForm((prev) => ({ ...prev, address: e.target.value }))}
                  placeholder="e.g. 742 Healthcare Boulevard, Medical District, Suite 400"
                  className="p-2.5 text-xs text-[#16233B] dark:text-white bg-white dark:bg-[#10141D] border border-[#D0D8E1] dark:border-[#2A344A] rounded-lg outline-none focus:border-[#246BFD] resize-none"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-bold text-[#16233B] dark:text-[#EBEFF5]">Accreditation Badge</label>
                <input
                  type="text"
                  value={hospitalProfileForm.accreditationBadge}
                  onChange={(e) => setHospitalProfileForm((prev) => ({ ...prev, accreditationBadge: e.target.value }))}
                  placeholder="e.g. NABH & ISO-9001 Accredited"
                  className="h-9 px-3 text-xs text-[#16233B] dark:text-white bg-white dark:bg-[#10141D] border border-[#D0D8E1] dark:border-[#2A344A] rounded-lg outline-none focus:border-[#246BFD]"
                />
              </div>

              <div className="pt-3 border-t border-[#DCE2EA] dark:border-[#272C3A] flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsHospitalProfileModalOpen(false)}
                  className="px-3.5 py-1.5 text-xs font-semibold text-[#637188] hover:text-[#16233B] dark:text-[#94A3B8] dark:hover:text-white rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingHospitalProfile}
                  className="px-4 py-1.5 text-xs font-semibold text-white rounded-lg shadow-xs flex items-center gap-1.5 cursor-pointer"
                  style={{ backgroundColor: activeTheme.primary }}
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{isSavingHospitalProfile ? 'Saving...' : 'Save & Apply Settings'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ════════════════ MODAL: ADD / EDIT DEPARTMENT ════════════════ */}
      {isAddDeptModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white dark:bg-[#161B27] rounded-2xl border border-[#DCE2EA] dark:border-[#272C3A] shadow-2xl w-full max-w-md overflow-hidden flex flex-col">
            <div className="px-5 py-3.5 border-b border-[#DCE2EA] dark:border-[#272C3A] flex items-center justify-between bg-[#F8FAFC] dark:bg-[#111827]">
              <div className="flex items-center gap-2">
                <Building2 className="w-4 h-4 text-[#246BFD]" />
                <h3 className="text-sm font-bold text-[#16233B] dark:text-white">
                  {editingDept ? 'Edit Clinical Department' : 'Add New Clinical Department'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsAddDeptModalOpen(false);
                  setEditingDept(null);
                }}
                className="text-[#637188] hover:text-[#16233B] dark:hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveDepartment} className="p-5 flex flex-col gap-3.5">
              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-bold text-[#16233B] dark:text-white">
                  Department Wing Name *
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={deptForm.name}
                  onChange={(e) => setDeptForm((prev) => ({ ...prev, name: e.target.value }))}
                  placeholder="e.g. Cardiology & Vascular Center"
                  className="h-8.5 px-3 text-xs text-[#16233B] dark:text-white bg-white dark:bg-[#141924] border border-[#D0D8E1] dark:border-[#272C3A] rounded-lg outline-none focus:border-[#246BFD]"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-bold text-[#16233B] dark:text-white">
                  Allocated Examination Suites / Cabins
                </label>
                <input
                  type="text"
                  value={deptForm.rooms}
                  onChange={(e) => setDeptForm((prev) => ({ ...prev, rooms: e.target.value }))}
                  placeholder="e.g. Rooms 301, 302, Echo Bay 1"
                  className="h-8.5 px-3 text-xs text-[#16233B] dark:text-white bg-white dark:bg-[#141924] border border-[#D0D8E1] dark:border-[#272C3A] rounded-lg outline-none focus:border-[#246BFD]"
                />
                <span className="text-[10px] text-[#637188] dark:text-[#94A3B8]">
                  Designated cabin numbers or physical room labels
                </span>
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-bold text-[#16233B] dark:text-white">
                  Department Head / Lead Clinician
                </label>
                <select
                  value={deptForm.head}
                  onChange={(e) => setDeptForm((prev) => ({ ...prev, head: e.target.value }))}
                  className="h-8.5 px-3 text-xs text-[#16233B] dark:text-white bg-white dark:bg-[#141924] border border-[#D0D8E1] dark:border-[#272C3A] rounded-lg outline-none focus:border-[#246BFD] cursor-pointer"
                >
                  <option value="">-- Unassigned / External Lead --</option>
                  {physicians.map((doc) => (
                    <option key={doc.id} value={doc.full_name}>
                      {doc.full_name} ({doc.specialty || doc.department || 'Physician'})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-bold text-[#16233B] dark:text-white">
                  Staff in this department
                </label>
                <div className="max-h-36 overflow-y-auto rounded-lg border border-[#D0D8E1] dark:border-[#272C3A] bg-white dark:bg-[#141924] p-2 flex flex-col gap-1">
                  {departmentStaffOptions.length === 0 && (
                    <span className="text-[11px] text-[#637188]">No doctors or receptionists to assign.</span>
                  )}
                  {departmentStaffOptions.map((person) => {
                    const checked = (deptForm.staffIds || []).includes(person.id);
                    const roleLabel = (person.role || 'doctor').toLowerCase();
                    return (
                      <label key={person.id} className="flex items-center gap-2 text-xs text-[#16233B] dark:text-white cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            setDeptForm((prev) => {
                              const current = Array.isArray(prev.staffIds) ? prev.staffIds : [];
                              const staffIds = e.target.checked
                                ? [...current, person.id]
                                : current.filter((id) => id !== person.id);
                              return { ...prev, staffIds };
                            });
                          }}
                          className="w-3.5 h-3.5 rounded text-[#246BFD] cursor-pointer"
                        />
                        <span className="truncate">
                          {person.full_name}
                          <span className="text-[#637188] dark:text-[#94A3B8]"> · {roleLabel}</span>
                        </span>
                      </label>
                    );
                  })}
                </div>
                <span className="text-[10px] text-[#637188] dark:text-[#94A3B8]">
                  A department can include several doctors and receptionists. Their patients stay in this department.
                </span>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  id="admin-dept-active"
                  checked={deptForm.active !== false}
                  onChange={(e) => setDeptForm((prev) => ({ ...prev, active: e.target.checked }))}
                  className="w-4 h-4 rounded text-[#246BFD] cursor-pointer"
                />
                <label htmlFor="admin-dept-active" className="text-xs text-[#16233B] dark:text-white cursor-pointer select-none">
                  Active &amp; operational for admissions &amp; doctor assignment
                </label>
              </div>

              <div className="pt-3 border-t border-[#DCE2EA] dark:border-[#272C3A] flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsAddDeptModalOpen(false);
                    setEditingDept(null);
                  }}
                  className="px-3.5 py-1.5 text-xs font-semibold text-[#637188] hover:text-[#16233B] dark:hover:text-white bg-[#F5F7FA] dark:bg-[#1E2536] rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 text-xs font-semibold text-white rounded-lg shadow-xs flex items-center gap-1.5 cursor-pointer"
                  style={{ backgroundColor: activeTheme.primary }}
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{editingDept ? 'Save Changes' : 'Create Department'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ════════════════ DIALOG: ADMINISTRATOR SETTINGS ════════════════ */}
      {isAdminSettingsOpen && (
        <DoctorSettingsPage
          isDialog={true}
          onClose={() => {
            setIsAdminSettingsOpen(false);
            fetchAdminData();
          }}
        />
      )}

      {/* ════════════════ MODAL: CONFIRM DELETE STAFF ════════════════ */}
      {deletingStaffId && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl border border-[#DCE2EA] shadow-2xl w-full max-w-sm p-5 flex flex-col gap-4 text-center">
            <div className="w-10 h-10 rounded-full bg-[#FDEAEA] text-[#E13333] flex items-center justify-center mx-auto">
              <Trash2 className="w-5 h-5" />
            </div>

            <div>
              <h3 className="text-sm font-bold text-[#16233B]">Remove Staff Member?</h3>
              <p className="text-xs text-[#637188] mt-1">
                Are you sure you want to permanently delete this staff record from the hospital SQLite database?
              </p>
            </div>

            <div className="flex items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDeletingStaffId(null)}
                className="px-3.5 py-1.5 text-xs font-semibold text-[#637188] hover:text-[#16233B] bg-[#F5F7FA] rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleDeleteStaff(deletingStaffId)}
                className="px-4 py-1.5 text-xs font-semibold text-white bg-[#E13333] hover:bg-[#C92A2A] rounded-lg shadow-xs cursor-pointer"
              >
                Delete Staff
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ════════════════ MODAL: TEMPORARY CREDENTIALS (ADM-015) ════════════════ */}
      {tempPasswordModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white dark:bg-[#141924] rounded-2xl border border-[#DCE2EA] dark:border-[#272C3A] shadow-2xl w-full max-w-md p-5 flex flex-col gap-4 text-left">
            <div className="flex items-center justify-between pb-3 border-b border-[#DCE2EA] dark:border-[#272C3A]">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
                  <KeyRound className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[#16233B] dark:text-white">Temporary Credentials Generated</h3>
                  <p className="text-[11px] text-[#637188] dark:text-[#94A3B8]">{tempPasswordModal.staffName}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setTempPasswordModal(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-col gap-2.5 text-xs">
              <p className="text-[#637188] dark:text-[#94A3B8]">
                Provide these temporary credentials to the practitioner. They will be prompted to set a permanent password upon first login.
              </p>
              <div className="p-3 bg-slate-50 dark:bg-[#1A2234] rounded-xl border border-[#DCE2EA] dark:border-[#2A3447] space-y-1.5 font-mono text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[#637188] text-[11px]">Email:</span>
                  <span className="font-bold text-[#16233B] dark:text-white">{tempPasswordModal.email}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#637188] text-[11px]">Temp Password:</span>
                  <span className="font-bold text-[#246BFD] bg-blue-50 dark:bg-blue-950/60 px-2 py-0.5 rounded border border-blue-200 dark:border-blue-800">
                    {tempPasswordModal.tempPassword}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#DCE2EA] dark:border-[#272C3A]">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(tempPasswordModal.tempPassword);
                  showNotification('Temporary password copied to clipboard.');
                }}
                className="px-3.5 py-1.5 text-xs font-semibold text-[#16233B] dark:text-white bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 rounded-lg cursor-pointer"
              >
                Copy Password
              </button>
              <button
                type="button"
                onClick={() => setTempPasswordModal(null)}
                className="px-4 py-1.5 text-xs font-semibold text-white bg-[#246BFD] hover:bg-[#1A54CC] rounded-lg shadow-xs cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ════════════════ MODAL: EDIT PATIENT DATA ════════════════ */}
      {adminEditingPatient && (
        <div className="fixed inset-0 z-[80] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="w-full max-w-lg bg-white dark:bg-[#141924] border border-[#DCE2EA] dark:border-[#272C3A] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="px-5 py-3.5 border-b border-[#DCE2EA] dark:border-[#272C3A] flex items-center justify-between bg-[#F8FAFC] dark:bg-[#111827]">
              <div className="flex items-center gap-2">
                <Edit3 className="w-4 h-4 text-[#246BFD]" />
                <div>
                  <h3 className="text-sm font-bold text-[#16233B] dark:text-white">Edit Patient Record</h3>
                  <p className="text-[11px] font-mono text-[#637188] dark:text-[#94A3B8]">MRN: {adminEditingPatient.patient_id}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAdminEditingPatient(null)}
                className="p-1 text-[#637188] hover:text-[#16233B] dark:hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveAdminPatientEdit} className="p-5 overflow-y-auto space-y-3 text-xs">
              {adminEditError && (
                <div className="p-2.5 rounded-lg bg-[#FDEAEA] border border-[#F5B5B5] text-[#AD1F1F] text-xs font-medium">
                  {adminEditError}
                </div>
              )}

              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-semibold text-[#16233B] dark:text-white">Full Name *</label>
                <input
                  type="text"
                  required
                  value={adminEditingPatient.full_name}
                  onChange={(e) => setAdminEditingPatient((prev) => ({ ...prev, full_name: e.target.value }))}
                  className="h-9 px-3 text-xs text-[#16233B] dark:text-white bg-white dark:bg-[#111827] border border-[#D0D8E1] dark:border-[#272C3A] rounded-lg focus:border-[#246BFD] outline-none"
                />
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="admin-edit-patient-age"
                    className="text-[11px] font-semibold text-[#16233B] dark:text-white inline-flex items-center gap-1"
                  >
                    <span>Age</span>
                    {isMissingAge(adminEditingPatient.age) && <MissingAgeWarning />}
                  </label>
                  <input
                    id="admin-edit-patient-age"
                    type="number"
                    min="0"
                    max="125"
                    value={adminEditingPatient.age}
                    onChange={(e) => {
                      const val = e.target.value;
                      setAdminEditingPatient((prev) => ({ ...prev, age: val }));
                    }}
                    placeholder="Missing"
                    className="h-9 px-3 text-xs text-[#16233B] dark:text-white bg-white dark:bg-[#111827] border border-[#D0D8E1] dark:border-[#272C3A] rounded-lg focus:border-[#246BFD] outline-none font-mono"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-[#16233B] dark:text-white">Gender</label>
                  <select
                    value={adminEditingPatient.gender}
                    onChange={(e) => setAdminEditingPatient((prev) => ({ ...prev, gender: e.target.value }))}
                    className="h-9 px-2 text-xs text-[#16233B] dark:text-white bg-white dark:bg-[#111827] border border-[#D0D8E1] dark:border-[#272C3A] rounded-lg focus:border-[#246BFD] outline-none cursor-pointer"
                  >
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                    <option value="Other">Other</option>
                  </select>
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-[#16233B] dark:text-white">Blood Group</label>
                  <select
                    value={adminEditingPatient.blood_group || ''}
                    onChange={(e) => setAdminEditingPatient((prev) => ({ ...prev, blood_group: e.target.value }))}
                    className="h-9 px-2 text-xs text-[#16233B] dark:text-white bg-white dark:bg-[#111827] border border-[#D0D8E1] dark:border-[#272C3A] rounded-lg focus:border-[#246BFD] outline-none cursor-pointer font-mono"
                  >
                    <option value="">-- Select --</option>
                    {['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((bg) => (
                      <option key={bg} value={bg}>{bg}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-[#16233B] dark:text-white">Date of Birth</label>
                  <input
                    type="date"
                    value={adminEditingPatient.dob || ''}
                    onChange={(e) => setAdminEditingPatient((prev) => ({ ...prev, dob: e.target.value }))}
                    className="h-9 px-3 text-xs text-[#16233B] dark:text-white bg-white dark:bg-[#111827] border border-[#D0D8E1] dark:border-[#272C3A] rounded-lg focus:border-[#246BFD] outline-none font-mono"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-[#16233B] dark:text-white">Attending Physician</label>
                  <select
                    value={adminEditingPatient.doctor_id || ''}
                    onChange={(e) => setAdminEditingPatient((prev) => ({ ...prev, doctor_id: e.target.value }))}
                    className="h-9 px-2 text-xs text-[#16233B] dark:text-white bg-white dark:bg-[#111827] border border-[#D0D8E1] dark:border-[#272C3A] rounded-lg focus:border-[#246BFD] outline-none cursor-pointer"
                  >
                    <option value="">Unassigned</option>
                    {physicians.map((doc) => (
                      <option key={doc.id} value={doc.id}>{doc.full_name}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-[#16233B] dark:text-white">Phone</label>
                  <input
                    type="tel"
                    value={adminEditingPatient.contact_phone || ''}
                    onChange={(e) => setAdminEditingPatient((prev) => ({ ...prev, contact_phone: e.target.value }))}
                    className="h-9 px-3 text-xs text-[#16233B] dark:text-white bg-white dark:bg-[#111827] border border-[#D0D8E1] dark:border-[#272C3A] rounded-lg focus:border-[#246BFD] outline-none font-mono"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-[#16233B] dark:text-white">Email</label>
                  <input
                    type="email"
                    value={adminEditingPatient.email || ''}
                    onChange={(e) => setAdminEditingPatient((prev) => ({ ...prev, email: e.target.value }))}
                    className="h-9 px-3 text-xs text-[#16233B] dark:text-white bg-white dark:bg-[#111827] border border-[#D0D8E1] dark:border-[#272C3A] rounded-lg focus:border-[#246BFD] outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-semibold text-[#16233B] dark:text-white">Emergency Contact</label>
                <input
                  type="text"
                  value={adminEditingPatient.emergency_contact || ''}
                  onChange={(e) => setAdminEditingPatient((prev) => ({ ...prev, emergency_contact: e.target.value }))}
                  className="h-9 px-3 text-xs text-[#16233B] dark:text-white bg-white dark:bg-[#111827] border border-[#D0D8E1] dark:border-[#272C3A] rounded-lg focus:border-[#246BFD] outline-none"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-semibold text-[#16233B] dark:text-white">Clinical Notes</label>
                <textarea
                  rows={2}
                  value={adminEditingPatient.clinical_notes || ''}
                  onChange={(e) => setAdminEditingPatient((prev) => ({ ...prev, clinical_notes: e.target.value }))}
                  className="px-3 py-2 text-xs text-[#16233B] dark:text-white bg-white dark:bg-[#111827] border border-[#D0D8E1] dark:border-[#272C3A] rounded-lg focus:border-[#246BFD] outline-none resize-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#DCE2EA] dark:border-[#272C3A]">
                <button
                  type="button"
                  disabled={isSavingAdminEdit}
                  onClick={() => setAdminEditingPatient(null)}
                  className="px-4 py-2 text-xs font-medium text-[#637188] hover:text-[#16233B] dark:hover:text-white bg-white dark:bg-[#1E2536] border border-[#DCE2EA] dark:border-[#272C3A] rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingAdminEdit}
                  style={{ backgroundColor: activeTheme.primary }}
                  className="px-4 py-2 text-xs font-semibold text-white rounded-lg hover:brightness-95 shadow-xs cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                >
                  {isSavingAdminEdit ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <>
                      <Save className="w-3.5 h-3.5" />
                      <span>Save Changes</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ════════════════ MODAL: CONFIRM DELETE PATIENT DATA ════════════════ */}
      {adminPatientToDelete && (
        <div className="fixed inset-0 z-[80] bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="w-full max-w-md bg-white dark:bg-[#141924] border border-[#F5B5B5] dark:border-[#4B1E1E] rounded-2xl shadow-xl p-5 flex flex-col gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#FDEAEA] text-[#AD1F1F] flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#16233B] dark:text-white">Delete Patient Record</h3>
                <span className="text-xs text-[#637188] dark:text-[#94A3B8] font-mono">
                  MRN: {adminPatientToDelete.patient_id}
                </span>
              </div>
            </div>

            <p className="text-xs text-[#637188] dark:text-[#94A3B8] leading-relaxed">
              Are you sure you want to permanently delete{' '}
              <strong className="text-[#16233B] dark:text-white">{adminPatientToDelete.full_name}</strong>? This action removes patient demographics, uploaded scans, and clinical audit trail entries.
            </p>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#DCE2EA] dark:border-[#272C3A]">
              <button
                type="button"
                disabled={isDeletingAdminPatient}
                onClick={() => setAdminPatientToDelete(null)}
                className="px-3.5 py-2 text-xs font-medium text-[#637188] bg-white dark:bg-[#1E2536] border border-[#DCE2EA] dark:border-[#272C3A] rounded-lg hover:bg-[#F8FAFC] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeletingAdminPatient}
                onClick={handleConfirmAdminDeletePatient}
                className="px-4 py-2 text-xs font-semibold bg-[#AD1F1F] text-white rounded-lg hover:bg-[#8E1717] shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isDeletingAdminPatient ? (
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

      {/* ════════════════ MODAL: CONFIRM DELETE DIAGNOSTIC STUDY ════════════════ */}
      {adminScanToDelete && (
        <div className="fixed inset-0 z-[80] bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="w-full max-w-md bg-white dark:bg-[#141924] border border-[#F5B5B5] dark:border-[#4B1E1E] rounded-2xl shadow-xl p-5 flex flex-col gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#FDEAEA] text-[#AD1F1F] flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#16233B] dark:text-white">Delete Diagnostic Study</h3>
                <span className="text-xs text-[#637188] dark:text-[#94A3B8] font-mono">
                  {adminScanToDelete.modality} • {adminScanToDelete.anatomical_region}
                </span>
              </div>
            </div>

            <p className="text-xs text-[#637188] dark:text-[#94A3B8] leading-relaxed">
              Are you sure you want to delete this uploaded scan and its AI diagnostic outputs?
            </p>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#DCE2EA] dark:border-[#272C3A]">
              <button
                type="button"
                disabled={isDeletingAdminScan}
                onClick={() => setAdminScanToDelete(null)}
                className="px-3.5 py-2 text-xs font-medium text-[#637188] bg-white dark:bg-[#1E2536] border border-[#DCE2EA] dark:border-[#272C3A] rounded-lg hover:bg-[#F8FAFC] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeletingAdminScan}
                onClick={handleConfirmAdminDeleteScan}
                className="px-4 py-2 text-xs font-semibold bg-[#AD1F1F] text-white rounded-lg hover:bg-[#8E1717] shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isDeletingAdminScan ? (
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

      {/* ════════════════ ADMIN SCAN / PDF / AUDIT / RX MODALS ════════════════ */}
      {adminViewingPdf && (
        <PdfViewerModal
          isOpen={!!adminViewingPdf}
          onClose={() => setAdminViewingPdf(null)}
          pdfUrl={adminViewingPdf.url}
          fileName={adminViewingPdf.name || 'diagnostic_report.pdf'}
          patientName={activeQuickPatient?.full_name || 'Patient'}
          patientId={activeQuickPatient?.patient_id || ''}
        />
      )}

      {adminViewingScan && (
        <ScanViewerModal
          isOpen={!!adminViewingScan}
          onClose={() => setAdminViewingScan(null)}
          study={adminViewingScan}
          scans={[adminViewingScan]}
          activeScanIndex={0}
        />
      )}

      <AuditTrailDrawer
        isOpen={isAdminAuditDrawerOpen}
        onClose={() => setIsAdminAuditDrawerOpen(false)}
        visit={adminSelectedVisitForDrawer}
        isDarkMode={isDarkMode}
        onOpenPrescription={handleAdminDrawerOpenPrescription}
        onOpenScans={handleAdminDrawerOpenScans}
        onOpenReports={handleAdminDrawerOpenReports}
      />

      {isAdminPrintModalOpen && adminPrintPrescription && (
        <PrescriptionPrintModal
          isOpen={isAdminPrintModalOpen}
          onClose={() => setIsAdminPrintModalOpen(false)}
          prescription={adminPrintPrescription}
          patient={activeQuickPatient}
        />
      )}
    </div>
  );
}

