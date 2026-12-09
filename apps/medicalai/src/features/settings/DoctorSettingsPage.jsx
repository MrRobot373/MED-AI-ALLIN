import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Stethoscope,
  Pill,
  Layers,
  Clock,
  User,
  Sparkles,
  FileSignature,
  ShieldCheck,
  Check,
  CheckCircle2,
  Save,
  Upload,
  Trash2,
  Plus,
  Moon,
  Sun,
  Palette,
  Lock,
  AlertCircle,
  X,
  Radio,
  Sliders,
  Eye,
  EyeOff,
  KeyRound,
  CheckCircle,
  Users,
  Zap,
  FolderUp,
  Building2,
  Database,
  HardDrive,
  Download,
  Search,
  FileText,
  RefreshCw,
  FileSpreadsheet,
  ArrowRight,
  Shield,
  Activity,
  Calendar,
  AlertTriangle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useAppSettings } from '../../context/AppSettingsContext';
import { fetchHospitalLayout } from '../prescriptions/prescriptionLayoutStore';
import { layoutSourceLabel } from '../prescriptions/templates/prescriptionTemplatesCatalog';

// ── Curated Clinical Palette Presets (from plans/DESIGN (1).md) ──
const CLINICAL_THEME_SWATCHES = [
  { id: 'clinical-navy', name: 'Clinical Navy', hex: '#1D3463', accent: '#246BFD' },
  { id: 'sapphire-clinical', name: 'Deep Sapphire', hex: '#1E40AF', accent: '#3B82F6' },
  { id: 'emerald-care', name: 'Emerald Care', hex: '#064E3B', accent: '#10B981' },
  { id: 'nordic-teal', name: 'Nordic Teal', hex: '#134E4A', accent: '#14B8A6' },
  { id: 'crimson-health', name: 'Cardio Crimson', hex: '#881337', accent: '#F43F5E' },
  { id: 'slate-indigo', name: 'Deep Indigo', hex: '#312E81', accent: '#6366F1' },
  { id: 'royal-plum', name: 'Royal Plum', hex: '#581C87', accent: '#9333EA' },
  { id: 'amber-triage', name: 'Amber Pulse', hex: '#92400E', accent: '#D97706' },
  { id: 'ocean-cyan', name: 'Ocean Cyan', hex: '#155E75', accent: '#06B6D4' },
  { id: 'slate-graphite', name: 'Slate Graphite', hex: '#334155', accent: '#64748B' },
];

export default function DoctorSettingsPage({ onNavigate, isDialog = false, onClose }) {
  const navigate = useNavigate();
  const {
    currentDoctor,
    token,
    updateDoctorProfile,
    availabilityStatus,
    updateAvailabilityStatus,
    isDoctor,
    doctors = [],
  } = useAuth();

  const userRole = (currentDoctor?.role || '').toLowerCase();
  const isReceptionist = userRole === 'receptionist' || userRole === 'reception';
  const isAdmin = userRole === 'admin';

  const {
    themeId,
    setThemeId,
    isDarkMode,
    toggleDarkMode,
    uiDensity,
    updateUiDensity,
    activeTheme,
    branding,
    updateBranding,
    hospitalLogo,
    updateHospitalLogo,
  } = useAppSettings();

  // Escape key handler for dialog modal
  useEffect(() => {
    function handleKeyDown(e) {
      if (e.key === 'Escape') {
        onClose?.();
      }
    }
    if (isDialog || onClose) {
      window.addEventListener('keydown', handleKeyDown);
      return () => window.removeEventListener('keydown', handleKeyDown);
    }
  }, [isDialog, onClose]);

  // ── Tabs for Workstation (Doctor vs Receptionist vs Admin) ──
  const [activeTab, setActiveTab] = useState(() => (isReceptionist ? 'desk_queue' : isAdmin ? 'facility' : 'clinical'));

  useEffect(() => {
    if (isReceptionist && !['desk_queue', 'account'].includes(activeTab)) {
      setActiveTab('desk_queue');
    } else if (isAdmin && !['facility', 'queue_policies', 'clinical_governance', 'audit_security', 'account'].includes(activeTab)) {
      setActiveTab('facility');
    }
  }, [isReceptionist, isAdmin]);

  // Toast feedback state
  const [toastMessage, setToastMessage] = useState(null);
  const showToast = (msg, isError = false) => {
    setToastMessage({ text: msg, isError });
    setTimeout(() => setToastMessage(null), 3000);
  };

  // ─────────────────────────────────────────────────────────────
  // HOSPITAL ADMIN FACILITY, POLICIES & GOVERNANCE STATE
  // ─────────────────────────────────────────────────────────────
  const [adminBrandingForm, setAdminBrandingForm] = useState({
    name: branding?.hospitalName || currentDoctor?.hospital_name || 'Life Care Medico Hospital',
    tagline: branding?.departmentTagline || 'Center for Advanced Clinical AI & Diagnostic Medicine',
    phone: branding?.phone || '+1 (555) 019-2000',
    email: branding?.email || 'admin@lifecare.org',
    address: branding?.address || '742 Healthcare Boulevard, Medical District, Suite 400',
    accreditationBadge: branding?.accreditationBadge || 'NABH & ISO-9001 Accredited',
    aiName: branding?.appTitle && branding.appTitle !== 'GMS Clinical AI' ? branding.appTitle : 'Info care AI',
    registrationNo: localStorage.getItem('medai_hospital_reg_no') || 'HOSP-REG-2024-9981',
    taxId: localStorage.getItem('medai_hospital_tax_id') || 'MED-TX-440192',
  });
  const [isSavingBranding, setIsSavingBranding] = useState(false);

  // Hospital Logo & Official Seal State
  const [hospitalSeal, setHospitalSeal] = useState(() => localStorage.getItem('medai_hospital_seal') || null);

  const handleLogoUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      updateHospitalLogo(event.target?.result || null);
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveLogo = () => {
    updateHospitalLogo(null);
  };

  const handleSealUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const dataUrl = event.target?.result;
      localStorage.setItem('medai_hospital_seal', dataUrl);
      setHospitalSeal(dataUrl);
      showToast('Official circular hospital seal uploaded.');
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveSeal = () => {
    localStorage.removeItem('medai_hospital_seal');
    setHospitalSeal(null);
    showToast('Hospital seal removed.');
  };

  // Hospital Operating Hours & Shift Timings State
  const [operatingHours, setOperatingHours] = useState(() => {
    try {
      const saved = localStorage.getItem('medai_hospital_operating_hours');
      return saved
        ? JSON.parse(saved)
        : {
            morningStart: '08:00',
            morningEnd: '14:00',
            eveningStart: '16:00',
            eveningEnd: '21:00',
            autoCloseQueue: true,
          };
    } catch {
      return {
        morningStart: '08:00',
        morningEnd: '14:00',
        eveningStart: '16:00',
        eveningEnd: '21:00',
        autoCloseQueue: true,
      };
    }
  });

  const updateOperatingHours = (key, val) => {
    setOperatingHours((prev) => {
      const next = { ...prev, [key]: val };
      localStorage.setItem('medai_hospital_operating_hours', JSON.stringify(next));
      return next;
    });
    showToast('Operating shift schedule updated. Click Save to apply.');
  };

  useEffect(() => {
    if (!isAdmin) return;
    const activeToken = localStorage.getItem('medai_auth_token');
    if (!activeToken) return;
    fetch('http://127.0.0.1:8001/api/v1/admin/hospital/profile', {
      headers: { Authorization: `Bearer ${activeToken}` },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.operating_hours) {
          setOperatingHours((prev) => {
            const next = { ...prev, ...data.operating_hours };
            localStorage.setItem('medai_hospital_operating_hours', JSON.stringify(next));
            return next;
          });
        }
      })
      .catch(() => {});
  }, [isAdmin]);

  const [publishedLayoutLabel, setPublishedLayoutLabel] = useState('the published hospital layout');

  useEffect(() => {
    let mounted = true;
    fetchHospitalLayout(currentDoctor?.hospital_id, token)
      .then((layout) => {
        if (mounted) setPublishedLayoutLabel(layoutSourceLabel(layout));
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [currentDoctor?.hospital_id, token]);

  // Hospital Policies State (Synced with Backend /admin/policies)
  const [hospitalPolicies, setHospitalPolicies] = useState(() => {
    try {
      const saved = localStorage.getItem('medai_hospital_policies');
      return saved
        ? JSON.parse(saved)
        : {
            noteEditGracePeriod: '15 mins',
            defaultTreatmentDuration: 5,
            rapidIntakeMode: false,
            duplicateDetectionRule: 'Phone + Name',
            queueOrderingStrategy: 'Acuity / Triage First',
            emergencyPriorityBypass: true,
            doctorStatusOverride: true,
            crossDoctorReassignment: true,
            noShowGracePeriod: 15,
            defaultPrescriptionLayout: 'apollo-standard',
            patientDemographicEditing: 'Full Edit',
            rawDicomExport: 'Audit Logged',
          };
    } catch {
      return {
        noteEditGracePeriod: '15 mins',
        defaultTreatmentDuration: 5,
        rapidIntakeMode: false,
        duplicateDetectionRule: 'Phone + Name',
        queueOrderingStrategy: 'Acuity / Triage First',
        emergencyPriorityBypass: true,
        doctorStatusOverride: true,
        crossDoctorReassignment: true,
        noShowGracePeriod: 15,
        defaultPrescriptionLayout: 'apollo-standard',
        patientDemographicEditing: 'Full Edit',
        rawDicomExport: 'Audit Logged',
      };
    }
  });

  const fetchHospitalPolicies = async () => {
    try {
      const activeToken = localStorage.getItem('medai_auth_token');
      const resp = await fetch('http://127.0.0.1:8001/api/v1/admin/policies', {
        headers: activeToken ? { Authorization: `Bearer ${activeToken}` } : {},
      });
      if (resp.ok) {
        const data = await resp.json();
        if (data.policies) {
          setHospitalPolicies((prev) => ({ ...prev, ...data.policies }));
          localStorage.setItem('medai_hospital_policies', JSON.stringify(data.policies));
        }
      }
    } catch (err) {
      console.warn('Failed to load policies from backend:', err);
    }
  };

  useEffect(() => {
    if (isAdmin) {
      fetchHospitalPolicies();
    }
  }, [isAdmin]);

  const updateHospitalPolicy = async (key, val) => {
    setHospitalPolicies((prev) => {
      const next = { ...prev, [key]: val };
      localStorage.setItem('medai_hospital_policies', JSON.stringify(next));
      window.dispatchEvent(new CustomEvent('medai_hospital_policies_updated', { detail: next }));
      window.dispatchEvent(new Event('storage'));
      return next;
    });
    try {
      const activeToken = localStorage.getItem('medai_auth_token');
      const current = { ...hospitalPolicies, [key]: val };
      const resp = await fetch('http://127.0.0.1:8001/api/v1/admin/policies', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(activeToken ? { Authorization: `Bearer ${activeToken}` } : {}),
        },
        body: JSON.stringify({ policies: current }),
      });
      if (!resp.ok) {
        showToast('Hospital policy could not be saved.', true);
        return;
      }
      showToast('Hospital policy updated.');
    } catch (err) {
      console.warn('Backend policies sync notice:', err);
      showToast('Hospital policy could not be saved.', true);
    }
  };

  // Governance & HIPAA Audit Logs State
  const [auditLogs, setAuditLogs] = useState([]);
  const [isLoadingAuditLogs, setIsLoadingAuditLogs] = useState(false);
  const [auditSearchQuery, setAuditSearchQuery] = useState('');
  const [auditActionFilter, setAuditActionFilter] = useState('ALL');
  const [snapshotsList, setSnapshotsList] = useState(() => {
    try {
      const saved = localStorage.getItem('medai_database_snapshots');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [isCreatingSnapshot, setIsCreatingSnapshot] = useState(false);

  const formatAuditDetails = (details) => {
    if (details === null || details === undefined) return '—';
    if (typeof details === 'string') return details || '—';
    if (typeof details === 'object') {
      if (typeof details.summary === 'string' && details.summary.trim()) return details.summary;
      const parts = [];
      if (details.report_type || details.report_subtype) {
        parts.push([details.report_type, details.report_subtype].filter(Boolean).join(' · '));
      }
      if (details.analysis_mode) parts.push(`Mode: ${details.analysis_mode}`);
      if (details.confidence !== undefined && details.confidence !== null) {
        parts.push(`Confidence: ${details.confidence}`);
      }
      if (Array.isArray(details.critical_flags) && details.critical_flags.length > 0) {
        parts.push(`Flags: ${details.critical_flags.length}`);
      }
      if (parts.length > 0) return parts.join(' | ');
      try {
        return JSON.stringify(details);
      } catch {
        return String(details);
      }
    }
    return String(details);
  };

  const fetchAuditLogs = async () => {
    setIsLoadingAuditLogs(true);
    try {
      const activeToken = localStorage.getItem('medai_auth_token');
      const resp = await fetch('http://127.0.0.1:8001/api/v1/admin/audit-logs?limit=50', {
        headers: activeToken ? { Authorization: `Bearer ${activeToken}` } : {},
      });
      if (resp.ok) {
        const data = await resp.json();
        if (Array.isArray(data)) {
          setAuditLogs(data);
        }
      }
    } catch (err) {
      console.warn('Failed to load audit logs:', err);
    } finally {
      setIsLoadingAuditLogs(false);
    }
  };

  useEffect(() => {
    if (isAdmin && activeTab === 'audit_security') {
      fetchAuditLogs();
    }
  }, [isAdmin, activeTab]);

  const filteredAuditLogs = useMemo(() => {
    return auditLogs.filter((log) => {
      const q = auditSearchQuery.toLowerCase();
      const detailsText = formatAuditDetails(log.details);
      const matchSearch =
        !auditSearchQuery ||
        String(log.actor || '').toLowerCase().includes(q) ||
        String(log.action || '').toLowerCase().includes(q) ||
        detailsText.toLowerCase().includes(q) ||
        String(log.scan_id || '').toLowerCase().includes(q);
      const matchAction =
        auditActionFilter === 'ALL' ||
        String(log.action || '').toUpperCase() === auditActionFilter.toUpperCase();
      return matchSearch && matchAction;
    });
  }, [auditLogs, auditSearchQuery, auditActionFilter]);

  const handleExportAuditCSV = () => {
    if (!auditLogs.length) {
      showToast('No audit entries to export.', true);
      return;
    }
    const headers = ['Timestamp', 'Actor', 'Action', 'Scan/Entity ID', 'Details'];
    const rows = auditLogs.map((l) => [
      `"${l.timestamp || ''}"`,
      `"${String(l.actor || '').replace(/"/g, '""')}"`,
      `"${String(l.action || '').replace(/"/g, '""')}"`,
      `"${String(l.scan_id || '').replace(/"/g, '""')}"`,
      `"${formatAuditDetails(l.details).replace(/"/g, '""')}"`,
    ]);
    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `medicalai_hipaa_audit_trail_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast('HIPAA audit trail exported to CSV.');
  };

  const handleCreateSnapshot = async () => {
    setIsCreatingSnapshot(true);
    try {
      const activeToken = localStorage.getItem('medai_auth_token');
      const resp = await fetch('http://127.0.0.1:8001/api/v1/admin/backup/snapshot', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(activeToken ? { Authorization: `Bearer ${activeToken}` } : {}),
        },
      });
      if (resp.ok) {
        const data = await resp.json();
        const newSnap = {
          id: data.snapshot_id,
          timestamp: data.timestamp || new Date().toISOString(),
          size_kb: data.size_kb,
          file: data.file,
        };
        const updated = [newSnap, ...snapshotsList].slice(0, 10);
        setSnapshotsList(updated);
        localStorage.setItem('medai_database_snapshots', JSON.stringify(updated));
        showToast(`Immediate database snapshot '${data.snapshot_id}' created (${data.size_kb} KB).`);
        fetchAuditLogs();
      } else {
        throw new Error('Backend failed to create snapshot');
      }
    } catch (err) {
      showToast(err.message || 'Snapshot creation failed.', true);
    } finally {
      setIsCreatingSnapshot(false);
    }
  };

  useEffect(() => {
    if (branding?.hospitalName) {
      setAdminBrandingForm((prev) => ({
        ...prev,
        name: branding.hospitalName,
        tagline: branding.departmentTagline || prev.tagline,
        phone: branding.phone || prev.phone,
        email: branding.email || prev.email,
        address: branding.address || prev.address,
        accreditationBadge: branding.accreditationBadge || prev.accreditationBadge,
        aiName: branding.appTitle && branding.appTitle !== 'GMS Clinical AI' ? branding.appTitle : (prev.aiName || 'Info care AI'),
      }));
    }
  }, [branding]);

  const handleSaveAdminBranding = async (e) => {
    e?.preventDefault();
    if (!adminBrandingForm.name.trim()) {
      showToast('Hospital name cannot be blank.', true);
      return;
    }
    setIsSavingBranding(true);
    try {
      const activeToken = localStorage.getItem('medai_auth_token');
      try {
        await fetch('http://127.0.0.1:8001/api/v1/admin/hospital/profile', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            ...(activeToken ? { Authorization: `Bearer ${activeToken}` } : {}),
          },
          body: JSON.stringify({
            name: adminBrandingForm.name.trim(),
            contact_email: adminBrandingForm.email.trim(),
            contact_phone: adminBrandingForm.phone.trim(),
            address: adminBrandingForm.address.trim(),
            ai_name: (adminBrandingForm.aiName || 'Info care AI').trim(),
            operating_hours: operatingHours,
          }),
        });
        localStorage.setItem('medai_hospital_operating_hours', JSON.stringify(operatingHours));
        window.dispatchEvent(new CustomEvent('medai_operating_hours_updated', { detail: operatingHours }));
      } catch (err) {
        console.warn('Backend update notice:', err);
      }

      updateBranding({
        hospitalName: adminBrandingForm.name.trim(),
        departmentTagline: adminBrandingForm.tagline.trim(),
        phone: adminBrandingForm.phone.trim(),
        email: adminBrandingForm.email.trim(),
        address: adminBrandingForm.address.trim(),
        accreditationBadge: adminBrandingForm.accreditationBadge.trim(),
        appTitle: (adminBrandingForm.aiName || 'Info care AI').trim(),
      });

      if (adminBrandingForm.registrationNo) {
        localStorage.setItem('medai_hospital_reg_no', adminBrandingForm.registrationNo.trim());
      }
      if (adminBrandingForm.taxId) {
        localStorage.setItem('medai_hospital_tax_id', adminBrandingForm.taxId.trim());
      }

      try {
        const curDocRaw = localStorage.getItem('medai_current_doctor');
        if (curDocRaw) {
          const doc = JSON.parse(curDocRaw);
          doc.hospital_name = adminBrandingForm.name.trim();
          doc.ai_name = (adminBrandingForm.aiName || 'Info care AI').trim();
          localStorage.setItem('medai_current_doctor', JSON.stringify(doc));
        }
      } catch (_) {}

      window.dispatchEvent(new Event('storage'));
      window.dispatchEvent(
        new CustomEvent('medai_hospital_profile_updated', {
          detail: { hospitalName: adminBrandingForm.name.trim() },
        })
      );

      showToast(`Hospital facility settings saved and applied.`);
    } catch (err) {
      showToast(err.message || 'Failed to update hospital branding.', true);
    } finally {
      setIsSavingBranding(false);
    }
  };

  // ─────────────────────────────────────────────────────────────
  // RECEPTIONIST PREFERENCES STATE (SETTINGS_UI_SECTIONS_LAYOUT_PLAN.md)
  // ─────────────────────────────────────────────────────────────
  const [receptionPrefs, setReceptionPrefs] = useState(() => {
    try {
      const saved = localStorage.getItem('medai_reception_prefs');
      return saved
        ? JSON.parse(saved)
        : {
            rapidIntakeMode: false,
            demographicEditLevel: 'full', // 'full' | 'contact_only' | 'locked'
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

  const updateReceptionPref = (key, value) => {
    setReceptionPrefs((prev) => {
      const next = { ...prev, [key]: value };
      localStorage.setItem('medai_reception_prefs', JSON.stringify(next));
      window.dispatchEvent(new CustomEvent('medai_reception_prefs_updated', { detail: next }));
      return next;
    });
    showToast('Front desk setting updated.');
  };

  // ─────────────────────────────────────────────────────────────
  // 1. CLINICAL & AI COPILOT STATE
  // ─────────────────────────────────────────────────────────────
  const [clinicalPrefs, setClinicalPrefs] = useState(() => {
    try {
      const saved = localStorage.getItem('medai_clinical_prefs');
      return saved
        ? JSON.parse(saved)
        : {
            aiDiagnosticSuggestions: true,
            confidenceThreshold: 85,
            ragLiteratureEnabled: true,
            defaultNoteFormat: 'SOAP',
            scanChatEnabled: true,
            claheAutoApply: true,
            claheClipLimit: 2.0,
            directScanUpload: true,
          };
    } catch {
      return {
        aiDiagnosticSuggestions: true,
        confidenceThreshold: 85,
        ragLiteratureEnabled: true,
        defaultNoteFormat: 'SOAP',
        scanChatEnabled: true,
        claheAutoApply: true,
        claheClipLimit: 2.0,
        directScanUpload: true,
      };
    }
  });

  const updateClinicalPref = (key, value) => {
    setClinicalPrefs((prev) => {
      const next = { ...prev, [key]: value };
      localStorage.setItem('medai_clinical_prefs', JSON.stringify(next));
      return next;
    });
    showToast('Preference updated.');
  };

  // ─────────────────────────────────────────────────────────────
  // 2. PRESCRIPTIONS & SIGNATURE STATE
  // ─────────────────────────────────────────────────────────────
  const [prescriptionDefaults, setPrescriptionDefaults] = useState(() => {
    try {
      const saved = localStorage.getItem('medai_prescription_defaults');
      return saved
        ? JSON.parse(saved)
        : {
            durationDays: 5,
            printLayout: 'a4_full',
          };
    } catch {
      return {
        durationDays: 5,
        printLayout: 'a4_full',
      };
    }
  });

  const updatePrescriptionDefault = (key, value) => {
    setPrescriptionDefaults((prev) => {
      const next = { ...prev, [key]: value };
      localStorage.setItem('medai_prescription_defaults', JSON.stringify(next));
      return next;
    });
    showToast('Prescription layout saved.');
  };

  // Medication Bundles State
  const [medicationBundles, setMedicationBundles] = useState(() => {
    try {
      const saved = localStorage.getItem('medai_favorite_medication_bundles');
      return saved
        ? JSON.parse(saved)
        : [
            {
              id: 'b1',
              name: 'Acute Bronchitis Kit',
              drugs: ['Amoxicillin 500mg', 'Paracetamol 650mg', 'Levocetirizine 5mg'],
            },
            {
              id: 'b2',
              name: 'Standard Hypertension Regimen',
              drugs: ['Amlodipine 5mg', 'Telmisartan 40mg'],
            },
            {
              id: 'b3',
              name: 'Post-Op Wound & Pain Care',
              drugs: ['Cefuroxime 500mg', 'Ibuprofen 400mg', 'Pantoprazole 40mg'],
            },
          ];
    } catch {
      return [];
    }
  });

  const [newBundleName, setNewBundleName] = useState('');
  const [newBundleDrugs, setNewBundleDrugs] = useState('');

  const handleAddBundle = (e) => {
    e.preventDefault();
    if (!newBundleName.trim() || !newBundleDrugs.trim()) return;
    const newKit = {
      id: `bundle_${Date.now()}`,
      name: newBundleName.trim(),
      drugs: newBundleDrugs
        .split(',')
        .map((d) => d.trim())
        .filter(Boolean),
    };
    const updated = [...medicationBundles, newKit];
    setMedicationBundles(updated);
    localStorage.setItem('medai_favorite_medication_bundles', JSON.stringify(updated));
    setNewBundleName('');
    setNewBundleDrugs('');
    showToast(`Added '${newKit.name}' bundle.`);
  };

  const handleDeleteBundle = (id) => {
    const updated = medicationBundles.filter((b) => b.id !== id);
    setMedicationBundles(updated);
    localStorage.setItem('medai_favorite_medication_bundles', JSON.stringify(updated));
    showToast('Bundle removed.');
  };

  // ── Digital Signature Typography & PIN State ──
  const SIGNATURE_STYLES = [
    {
      id: 'dancing_script',
      name: 'Flowing Cursive',
      fontFamily: "'Dancing Script', 'Brush Script MT', cursive",
      styleClass: "font-['Dancing_Script',_cursive] text-2xl font-bold tracking-wide",
    },
    {
      id: 'caveat',
      name: 'Authentic Script',
      fontFamily: "'Caveat', cursive",
      styleClass: "font-['Caveat',_cursive] text-2xl font-bold tracking-wider",
    },
    {
      id: 'great_vibes',
      name: 'Executive Calligraphy',
      fontFamily: "'Great Vibes', cursive",
      styleClass: "font-['Great_Vibes',_cursive] text-3xl font-normal tracking-wide",
    },
    {
      id: 'playfair_italic',
      name: 'Formal Classical',
      fontFamily: "'Playfair Display', Georgia, serif",
      styleClass: "font-['Playfair_Display',_serif] italic text-xl font-medium tracking-wide",
    },
  ];

  const docId = currentDoctor?.id || 'default_doc';

  const [signatureText, setSignatureText] = useState(() => {
    return (
      localStorage.getItem(`medai_doctor_sign_text_${docId}`) ||
      currentDoctor?.full_name ||
      'Dr. Arvind Rao'
    );
  });

  const [signatureStyleId, setSignatureStyleId] = useState(() => {
    return localStorage.getItem(`medai_doctor_sign_style_${docId}`) || 'dancing_script';
  });

  const [councilStamp, setCouncilStamp] = useState(() => {
    return localStorage.getItem(`medai_doctor_stamp_${docId}`) || null;
  });

  const [signaturePinPrefs, setSignaturePinPrefs] = useState(() => {
    try {
      const saved = localStorage.getItem(`medai_doctor_pin_${docId}`);
      return saved ? JSON.parse(saved) : { requirePin: false, pin: '1234' };
    } catch {
      return { requirePin: false, pin: '1234' };
    }
  });

  const [pinInput, setPinInput] = useState(signaturePinPrefs.pin || '');
  const [isChangingPin, setIsChangingPin] = useState(false);

  const handleSelectSignatureStyle = (styleId) => {
    setSignatureStyleId(styleId);
    localStorage.setItem(`medai_doctor_sign_style_${docId}`, styleId);
    showToast('Signature typography style saved.');
  };

  const handleSaveSignatureText = (val) => {
    setSignatureText(val);
    localStorage.setItem(`medai_doctor_sign_text_${docId}`, val);
  };

  const handleStampUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const dataUrl = event.target?.result;
      const docId = currentDoctor?.id || 'default_doc';
      localStorage.setItem(`medai_doctor_stamp_${docId}`, dataUrl);
      setCouncilStamp(dataUrl);
      showToast('Medical council seal uploaded.');
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveStamp = () => {
    const docId = currentDoctor?.id || 'default_doc';
    localStorage.removeItem(`medai_doctor_stamp_${docId}`);
    setCouncilStamp(null);
    showToast('Council seal removed.');
  };

  const handleTogglePinRequirement = (checked) => {
    const docId = currentDoctor?.id || 'default_doc';
    const updated = { ...signaturePinPrefs, requirePin: checked };
    setSignaturePinPrefs(updated);
    localStorage.setItem(`medai_doctor_pin_${docId}`, JSON.stringify(updated));
    showToast(checked ? 'Signature PIN protection activated.' : 'Signature PIN requirement turned off.');
  };

  const handleSavePin = () => {
    if (pinInput.length !== 4 || isNaN(Number(pinInput))) {
      showToast('PIN must be exactly 4 numeric digits.', true);
      return;
    }
    const docId = currentDoctor?.id || 'default_doc';
    const updated = { ...signaturePinPrefs, pin: pinInput };
    setSignaturePinPrefs(updated);
    localStorage.setItem(`medai_doctor_pin_${docId}`, JSON.stringify(updated));
    setIsChangingPin(false);
    showToast('4-digit signature PIN updated.');
  };

  // ─────────────────────────────────────────────────────────────
  // 3. QUEUE & AVAILABILITY STATE
  // ─────────────────────────────────────────────────────────────
  const [queuePrefs, setQueuePrefs] = useState(() => {
    try {
      const saved = localStorage.getItem('medai_doctor_queue_prefs');
      return saved
        ? JSON.parse(saved)
        : {
            emergencyBypassPermitted: true,
            acceptReassignedPatients: true,
          };
    } catch {
      return {
        emergencyBypassPermitted: true,
        acceptReassignedPatients: true,
      };
    }
  });

  const updateQueuePref = (key, value) => {
    setQueuePrefs((prev) => {
      const next = { ...prev, [key]: value };
      localStorage.setItem('medai_doctor_queue_prefs', JSON.stringify(next));
      return next;
    });
    showToast('Queue preference updated.');
  };

  const currentStatus = availabilityStatus || currentDoctor?.availability_status || 'active';

  const handleStatusChange = async (newStatus) => {
    try {
      if (updateAvailabilityStatus) {
        await updateAvailabilityStatus(newStatus);
      } else if (currentDoctor?.id) {
        await updateDoctorProfile(currentDoctor.id, { availability_status: newStatus });
      }
      showToast(`Availability status updated to ${newStatus.replace('_', ' ')}.`);
    } catch {
      showToast('Failed to update status.', true);
    }
  };

  // ─────────────────────────────────────────────────────────────
  // 4. ACCOUNT, PROFILE & DISPLAY STATE
  // ─────────────────────────────────────────────────────────────
  const [profileForm, setProfileForm] = useState({
    full_name: currentDoctor?.full_name || '',
    email: currentDoctor?.email || '',
    contact_phone: currentDoctor?.contact_phone || '',
    license_number: currentDoctor?.license_number || '',
    specialty: currentDoctor?.specialty || '',
    department: currentDoctor?.department || '',
    consultation_room: currentDoctor?.room || currentDoctor?.consultation_room || (currentDoctor?.id ? localStorage.getItem(`medai_doctor_room_${currentDoctor.id}`) : '') || '',
    avatar_url: currentDoctor?.avatar_url || '',
  });

  const [isSavingProfile, setIsSavingProfile] = useState(false);

  const handleProfileChange = (field, val) => {
    setProfileForm((prev) => ({ ...prev, [field]: val }));
  };

  const handleAvatarUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const dataUrl = event.target?.result;
      setProfileForm((prev) => ({ ...prev, avatar_url: dataUrl }));
      showToast('Avatar preview updated. Click Save Profile to persist.');
    };
    reader.readAsDataURL(file);
  };

  const handleSaveProfile = async (e) => {
    e?.preventDefault();
    if (!currentDoctor?.id) return;
    setIsSavingProfile(true);
    try {
      await updateDoctorProfile(currentDoctor.id, {
        full_name: profileForm.full_name,
        email: profileForm.email,
        contact_phone: profileForm.contact_phone,
        license_number: profileForm.license_number,
        specialty: profileForm.specialty,
        department: profileForm.department,
      });
      localStorage.setItem(`medai_doctor_room_${currentDoctor.id}`, profileForm.consultation_room);
      if (profileForm.avatar_url) {
        localStorage.setItem(`medai_doctor_avatar_${currentDoctor.id}`, profileForm.avatar_url);
      }
      showToast(isReceptionist ? 'Profile & desk station updated successfully.' : 'Doctor credentials & profile updated successfully.');
    } catch (err) {
      showToast(err.message || 'Failed to update profile.', true);
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleDensityChange = (density) => {
    updateUiDensity(density);
    showToast(`Display density set to ${density}.`);
  };

  // Password Change State
  const [passwordForm, setPasswordForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [showPassword, setShowPassword] = useState(false);
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);

  const handlePasswordSubmit = async (e) => {
    e.preventDefault();
    if (!passwordForm.newPassword || passwordForm.newPassword.length < 6) {
      showToast('New password must be at least 6 characters.', true);
      return;
    }
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      showToast('New password and confirmation do not match.', true);
      return;
    }
    if (!currentDoctor?.id) return;

    setIsUpdatingPassword(true);
    try {
      await updateDoctorProfile(currentDoctor.id, {
        password: passwordForm.newPassword,
      });
      setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      showToast('Password updated securely with bcrypt encryption.');
    } catch (err) {
      showToast(err.message || 'Failed to update password.', true);
    } finally {
      setIsUpdatingPassword(false);
    }
  };

  // Get Initials for Avatar
  const doctorInitials = (currentDoctor?.full_name || 'Dr. Practitioner')
    .replace(/^Dr\.?\s+/i, '')
    .split(' ')
    .map((n) => n[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();

  // ─────────────────────────────────────────────────────────────
  // TABS DEFINITIONS (Doctor 5 Tabs vs Receptionist 2 Tabs)
  // ─────────────────────────────────────────────────────────────
  const RECEPTIONIST_TABS = [
    {
      id: 'desk_queue',
      label: 'Front Desk & Queue',
      desc: 'Intake speed & queue controls',
      icon: Users,
    },
    {
      id: 'account',
      label: 'Account & Preferences',
      desc: 'Profile, theme & password',
      icon: User,
    },
  ];

  const DOCTOR_TABS = [
    {
      id: 'clinical',
      label: 'Clinical & AI',
      desc: 'Diagnostics & note format',
      icon: Stethoscope,
    },
    {
      id: 'prescriptions',
      label: 'Prescriptions & Sign',
      desc: 'Rx defaults, kits & stamp',
      icon: Pill,
    },
    {
      id: 'radiology',
      label: 'Radiology & PACS',
      desc: 'CLAHE, DICOM & scan chat',
      icon: Layers,
    },
    {
      id: 'queue',
      label: 'Queue & Availability',
      desc: 'Duty status & triage bypass',
      icon: Clock,
    },
    {
      id: 'account',
      label: 'Account & Display',
      desc: 'Profile, theme & password',
      icon: User,
    },
  ];

  const ADMIN_TABS = [
    {
      id: 'facility',
      label: 'Facility Profile',
      desc: 'Hospital branding, logo, official seal & shifts',
      icon: Building2,
    },
    {
      id: 'queue_policies',
      label: 'Queue & Triage',
      desc: 'Prioritization logic, emergency bypass & pacing',
      icon: Sliders,
    },
    {
      id: 'clinical_governance',
      label: 'Clinical Governance',
      desc: 'EMR note locking, prescription layouts & safety',
      icon: FileSignature,
    },
    {
      id: 'audit_security',
      label: 'Audit & Database',
      desc: 'HIPAA event logging & SQLite snapshots',
      icon: ShieldCheck,
    },
    {
      id: 'account',
      label: 'Account & Display',
      desc: 'Administrator credentials & clinical visual theme',
      icon: User,
    },
  ];

  const activeRoleTabs = isReceptionist ? RECEPTIONIST_TABS : isAdmin ? ADMIN_TABS : DOCTOR_TABS;

  // ─────────────────────────────────────────────────────────────
  // RENDER CONTAINER
  // ─────────────────────────────────────────────────────────────
  return (
    <div
      className={
        isDialog
          ? 'fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/40 backdrop-blur-xs'
          : 'w-full h-full flex-1 min-h-0 p-4 sm:p-6 bg-[#F4F7FB] dark:bg-[#0B0F19] overflow-y-auto flex flex-col'
      }
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.98, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.98, y: 8 }}
        transition={{ duration: 0.18, ease: 'easeOut' }}
        className={`w-full max-w-5xl bg-white dark:bg-[#141924] rounded-2xl flex flex-col overflow-hidden text-[#16233B] dark:text-[#EBEFF5] ${
          isDialog
            ? 'h-[88vh] max-h-[860px] shadow-float border border-white/70 dark:border-white/10'
            : 'flex-1 min-h-0 shadow-xs border border-[#DCE2EA] dark:border-[#272C3A] mx-auto'
        }`}
      >
        {/* ── HEADER ── */}
        <div className="px-6 py-4 border-b border-[#DCE2EA] dark:border-[#272C3A] flex items-center justify-between shrink-0 bg-white dark:bg-[#141924]">
          <div>
            <h2 className="text-sm font-bold text-[#16233B] dark:text-[#EBEFF5]">
              {isReceptionist
                ? 'Front Desk & Receptionist Settings'
                : isAdmin
                ? 'Hospital & Facility Settings'
                : 'Doctor Workstation Settings'}
            </h2>
            <p className="text-[11px] text-[#637188] dark:text-[#95A0B1] mt-0.5">
              {isReceptionist
                ? 'Configure desk intake, queue coordination, appearance, and account security'
                : isAdmin
                ? 'Manage hospital identity, queue policies, governance, and display preferences'
                : 'Customize clinical AI, prescriptions, PACS ergonomics, themes, and account security'}
            </p>
          </div>

          <div className="flex items-center gap-3">
            {/* Live Saved Pill */}
            <AnimatePresence>
              {toastMessage && (
                <motion.div
                  initial={{ opacity: 0, x: 10 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 10 }}
                  className={`hidden sm:flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium ${
                    toastMessage.isError
                      ? 'bg-[#FDEAEA] text-[#AD1F1F] dark:bg-[#3B1616] dark:text-[#F98B8B]'
                      : 'bg-[#E3F7ED] text-[#147145] dark:bg-[#153225] dark:text-[#85E0B3]'
                  }`}
                >
                  {toastMessage.isError ? (
                    <AlertCircle className="w-3.5 h-3.5" />
                  ) : (
                    <CheckCircle className="w-3.5 h-3.5" />
                  )}
                  <span>{toastMessage.text}</span>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Close Button */}
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-[#637188] hover:text-[#16233B] dark:text-[#95A0B1] dark:hover:text-white hover:bg-[#EBEFF4] dark:hover:bg-[#202532] transition-colors cursor-pointer"
                title="Close settings (Esc)"
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>

        {/* ── ROLE NOTICE (Only if unknown guest role logged in) ── */}
        {!isDoctor && !isReceptionist && !isAdmin && (
          <div className="px-6 py-2 bg-[#FFF4DB] dark:bg-[#362712] border-b border-[#EB8D0A]/30 text-[#974D0C] dark:text-[#F7C96E] text-xs flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>
                <strong>Settings Preview:</strong> Previewing workstation settings panel.
              </span>
            </div>
            <span className="font-medium text-xs">Preview mode</span>
          </div>
        )}

        {/* ── BODY LAYOUT (Navigation Tabs on Left, Direct Content on Right) ── */}
        <div className="flex-1 flex flex-col md:flex-row overflow-hidden">
          {/* Left Navigation Pills */}
          <div className="w-full md:w-64 p-3 md:p-4 border-b md:border-b-0 md:border-r border-[#DCE2EA] dark:border-[#272C3A] bg-[#F5F7FA] dark:bg-[#11151F] shrink-0 flex md:flex-col gap-1.5 overflow-x-auto md:overflow-y-auto">
            {activeRoleTabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  style={isActive ? { backgroundColor: activeTheme?.primary || '#1D3463', color: '#FFFFFF' } : {}}
                  className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-medium transition-all text-left cursor-pointer shrink-0 ${
                    isActive
                      ? 'shadow-xs'
                      : 'text-[#435270] dark:text-[#B6BFCE] hover:bg-[#EBEFF4] dark:hover:bg-[#202532]'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <div className="flex flex-col">
                    <span className="leading-tight">{tab.label}</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right Content View */}
          <div className="flex-1 p-5 sm:p-7 overflow-y-auto space-y-6">
            {/* ═════════════════════════════════════════════════════════ */}
            {/* RECEPTIONIST TAB 1: FRONT DESK & QUEUE OPERATIONS         */}
            {/* ═════════════════════════════════════════════════════════ */}
            {isReceptionist && activeTab === 'desk_queue' && (
              <div className="space-y-6 max-w-3xl">
                {/* Card 1: Admissions & Document Ingestion */}
                <div className="p-5 rounded-xl border border-[#DCE2EA] dark:border-[#272C3A] bg-white dark:bg-[#141924] shadow-xs space-y-4">
                  <div className="flex items-center gap-2 pb-2.5 border-b border-[#DCE2EA] dark:border-[#272C3A]">
                    <div className="w-7 h-7 rounded-full bg-[#E7EEFE] dark:bg-[#192643] text-[#154CC1] dark:text-[#88ACFC] flex items-center justify-center">
                      <Zap className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-[#16233B] dark:text-[#EBEFF5]">
                        Admissions &amp; Document Ingestion
                      </h3>
                      <p className="text-xs text-[#637188] dark:text-[#95A0B1]">
                        Intake speed acceleration, demographic profile permissions, and external scan ingestion.
                      </p>
                    </div>
                  </div>

                  <div className="divide-y divide-[#DCE2EA]/60 dark:divide-[#272C3A] text-sm">
                    {/* Setting 5.1: Rapid Intake Mode */}
                    <div className="py-3.5 flex items-start justify-between gap-4">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-[#16233B] dark:text-[#EBEFF5]">
                            Rapid Intake Mode
                          </span>
                          <span
                            className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                              receptionPrefs.rapidIntakeMode
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                            }`}
                          >
                            {receptionPrefs.rapidIntakeMode ? 'Active (<30s check-in)' : 'Standard'}
                          </span>
                        </div>
                        <div className="text-xs text-[#637188] dark:text-[#95A0B1] mt-0.5">
                          Bypasses optional demographic fields (email, address) during peak hours for ultra-fast check-in.
                        </div>
                      </div>
                      <input
                        id="pref-rapid-intake-mode"
                        name="rapidIntakeMode"
                        type="checkbox"
                        aria-label="Rapid Intake Mode"
                        checked={Boolean(receptionPrefs.rapidIntakeMode)}
                        onChange={(e) => updateReceptionPref('rapidIntakeMode', e.target.checked)}
                        style={{ accentColor: activeTheme?.accent || '#246BFD' }}
                        className="w-4 h-4 mt-1 cursor-pointer"
                      />
                    </div>

                    {/* Setting 5.5: Demographic Profile Editing */}
                    <div className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <div className="font-medium text-[#16233B] dark:text-[#EBEFF5]">
                          Patient Demographic Editing Scope
                        </div>
                        <div className="text-xs text-[#637188] dark:text-[#95A0B1] mt-0.5">
                          Governs whether desk staff can update patient phone, address, and insurance contacts.
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 p-1 bg-[#F1F5F9] dark:bg-[#1C2028] rounded-lg shrink-0">
                        {[
                          { id: 'full', label: 'Full Edit' },
                          { id: 'contact_only', label: 'Contact Only' },
                          { id: 'locked', label: 'Locked' },
                        ].map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => updateReceptionPref('demographicEditLevel', opt.id)}
                            className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-all cursor-pointer ${
                              receptionPrefs.demographicEditLevel === opt.id
                                ? 'bg-white dark:bg-[#141924] text-[#16233B] dark:text-[#EBEFF5] shadow-xs'
                                : 'text-[#637188] dark:text-[#95A0B1] hover:text-[#16233B]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Setting 4.4: Direct DICOM / Scan Ingestion */}
                    <div className="py-3.5 flex items-start justify-between gap-4">
                      <div>
                        <div className="font-medium text-[#16233B] dark:text-[#EBEFF5]">
                          Direct Scan &amp; DICOM Ingestion
                        </div>
                        <div className="text-xs text-[#637188] dark:text-[#95A0B1] mt-0.5">
                          Allows desk staff to directly upload patient imaging studies brought on USB, CD, or external referrals.
                        </div>
                      </div>
                      <input
                        id="pref-direct-scan-ingestion"
                        name="directScanIngestion"
                        type="checkbox"
                        aria-label="Direct Scan and DICOM Ingestion"
                        checked={Boolean(receptionPrefs.directScanIngestion)}
                        onChange={(e) => updateReceptionPref('directScanIngestion', e.target.checked)}
                        style={{ accentColor: activeTheme?.accent || '#246BFD' }}
                        className="w-4 h-4 mt-1 cursor-pointer"
                      />
                    </div>
                  </div>
                </div>

                {/* Card 2: Live Queue & Doctor Coordination */}
                <div className="p-5 rounded-xl border border-[#DCE2EA] dark:border-[#272C3A] bg-white dark:bg-[#141924] shadow-xs space-y-4">
                  <div className="flex items-center gap-2 pb-2.5 border-b border-[#DCE2EA] dark:border-[#272C3A]">
                    <div className="w-7 h-7 rounded-full bg-[#E7EEFE] dark:bg-[#192643] text-[#154CC1] dark:text-[#88ACFC] flex items-center justify-center">
                      <Clock className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-[#16233B] dark:text-[#EBEFF5]">
                        Live Queue &amp; Doctor Coordination
                      </h3>
                      <p className="text-xs text-[#637188] dark:text-[#95A0B1]">
                        STAT bypass authorizations, cross-doctor queue reassignment, and no-show thresholds.
                      </p>
                    </div>
                  </div>

                  <div className="divide-y divide-[#DCE2EA]/60 dark:divide-[#272C3A] text-sm">
                    {/* Setting 6.1: Emergency Priority Bypass */}
                    <div className="py-3.5 flex items-start justify-between gap-4">
                      <div>
                        <div className="font-medium text-[#16233B] dark:text-[#EBEFF5]">
                          Emergency STAT Priority Queue Bypass
                        </div>
                        <div className="text-xs text-[#637188] dark:text-[#95A0B1] mt-0.5">
                          Enables one-click immediate jump to #1 position for emergency and triage walk-in cases.
                        </div>
                      </div>
                      <input
                        id="pref-emergency-bypass"
                        name="emergencyBypassAllowed"
                        type="checkbox"
                        aria-label="Emergency STAT Priority Queue Bypass"
                        checked={Boolean(receptionPrefs.emergencyBypassAllowed)}
                        onChange={(e) => updateReceptionPref('emergencyBypassAllowed', e.target.checked)}
                        style={{ accentColor: activeTheme?.accent || '#246BFD' }}
                        className="w-4 h-4 mt-1 cursor-pointer"
                      />
                    </div>

                    {/* Setting 6.5: Cross-Doctor Patient Reassignment */}
                    <div className="py-3.5 flex items-start justify-between gap-4">
                      <div>
                        <div className="font-medium text-[#16233B] dark:text-[#EBEFF5]">
                          Cross-Doctor Patient Reassignment
                        </div>
                        <div className="text-xs text-[#637188] dark:text-[#95A0B1] mt-0.5">
                          Authorizes receptionist to transfer patients between doctors when a physician is delayed in surgery.
                        </div>
                      </div>
                      <input
                        id="pref-cross-doctor-reassign"
                        name="crossDoctorReassignAllowed"
                        type="checkbox"
                        aria-label="Cross-Doctor Patient Reassignment"
                        checked={Boolean(receptionPrefs.crossDoctorReassignAllowed)}
                        onChange={(e) => updateReceptionPref('crossDoctorReassignAllowed', e.target.checked)}
                        style={{ accentColor: activeTheme?.accent || '#246BFD' }}
                        className="w-4 h-4 mt-1 cursor-pointer"
                      />
                    </div>

                    {/* Setting 6.6: Patient No-Show Grace Period */}
                    <div className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <div className="font-medium text-[#16233B] dark:text-[#EBEFF5]">
                          Patient No-Show Grace Period
                        </div>
                        <div className="text-xs text-[#637188] dark:text-[#95A0B1] mt-0.5">
                          Automatic archive threshold to remove abandoned tickets and keep queue wait estimates accurate.
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {[10, 15, 20, 30].map((mins) => {
                          const isSelected = receptionPrefs.noShowGraceMinutes === mins;
                          return (
                            <button
                              key={mins}
                              type="button"
                              onClick={() => updateReceptionPref('noShowGraceMinutes', mins)}
                              style={
                                isSelected
                                  ? {
                                      backgroundColor: activeTheme?.primary || '#1D3463',
                                      borderColor: activeTheme?.primary || '#1D3463',
                                      color: '#FFFFFF',
                                    }
                                  : {}
                              }
                              className={`px-2.5 py-1 text-xs font-semibold rounded-md border transition-all cursor-pointer ${
                                isSelected
                                  ? 'shadow-xs'
                                  : 'border-[#CBD5E1] dark:border-[#272C3A] text-[#637188] hover:border-slate-400'
                              }`}
                            >
                              {mins}m
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* ═════════════════════════════════════════════════════════ */}
            {/* ADMIN TAB 1: FACILITY & STAFF                            */}
            {/* ═════════════════════════════════════════════════════════ */}
            {isAdmin && activeTab === 'facility' && (
              <form onSubmit={handleSaveAdminBranding} className="max-w-xl space-y-8">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-5">
                  <label className="sm:col-span-2 flex flex-col gap-1">
                    <span className="text-xs text-[#637188] dark:text-[#95A0B1]">Hospital name</span>
                    <input
                      type="text"
                      required
                      value={adminBrandingForm.name}
                      onChange={(e) => setAdminBrandingForm((p) => ({ ...p, name: e.target.value }))}
                      className="bg-transparent border-0 border-b border-[#DCE2EA] dark:border-[#343B4B] px-0 py-1.5 text-sm text-[#16233B] dark:text-[#EBEFF5] outline-none focus:border-[#16233B] dark:focus:border-white"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-xs text-[#637188] dark:text-[#95A0B1]">AI name</span>
                    <input
                      type="text"
                      value={adminBrandingForm.aiName || ''}
                      onChange={(e) => setAdminBrandingForm((p) => ({ ...p, aiName: e.target.value }))}
                      className="bg-transparent border-0 border-b border-[#DCE2EA] dark:border-[#343B4B] px-0 py-1.5 text-sm text-[#16233B] dark:text-[#EBEFF5] outline-none focus:border-[#16233B] dark:focus:border-white"
                      placeholder="Info care AI"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-xs text-[#637188] dark:text-[#95A0B1]">Tagline</span>
                    <input
                      type="text"
                      value={adminBrandingForm.tagline}
                      onChange={(e) => setAdminBrandingForm((p) => ({ ...p, tagline: e.target.value }))}
                      className="bg-transparent border-0 border-b border-[#DCE2EA] dark:border-[#343B4B] px-0 py-1.5 text-sm text-[#16233B] dark:text-[#EBEFF5] outline-none focus:border-[#16233B] dark:focus:border-white"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-xs text-[#637188] dark:text-[#95A0B1]">Phone</span>
                    <input
                      type="text"
                      value={adminBrandingForm.phone}
                      onChange={(e) => setAdminBrandingForm((p) => ({ ...p, phone: e.target.value }))}
                      className="bg-transparent border-0 border-b border-[#DCE2EA] dark:border-[#343B4B] px-0 py-1.5 text-sm text-[#16233B] dark:text-[#EBEFF5] outline-none focus:border-[#16233B] dark:focus:border-white"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-xs text-[#637188] dark:text-[#95A0B1]">Email</span>
                    <input
                      type="email"
                      value={adminBrandingForm.email}
                      onChange={(e) => setAdminBrandingForm((p) => ({ ...p, email: e.target.value }))}
                      className="bg-transparent border-0 border-b border-[#DCE2EA] dark:border-[#343B4B] px-0 py-1.5 text-sm text-[#16233B] dark:text-[#EBEFF5] outline-none focus:border-[#16233B] dark:focus:border-white"
                    />
                  </label>
                  <label className="sm:col-span-2 flex flex-col gap-1">
                    <span className="text-xs text-[#637188] dark:text-[#95A0B1]">Address</span>
                    <input
                      type="text"
                      value={adminBrandingForm.address}
                      onChange={(e) => setAdminBrandingForm((p) => ({ ...p, address: e.target.value }))}
                      className="bg-transparent border-0 border-b border-[#DCE2EA] dark:border-[#343B4B] px-0 py-1.5 text-sm text-[#16233B] dark:text-[#EBEFF5] outline-none focus:border-[#16233B] dark:focus:border-white"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-xs text-[#637188] dark:text-[#95A0B1]">Accreditation</span>
                    <input
                      type="text"
                      value={adminBrandingForm.accreditationBadge}
                      onChange={(e) => setAdminBrandingForm((p) => ({ ...p, accreditationBadge: e.target.value }))}
                      className="bg-transparent border-0 border-b border-[#DCE2EA] dark:border-[#343B4B] px-0 py-1.5 text-sm text-[#16233B] dark:text-[#EBEFF5] outline-none focus:border-[#16233B] dark:focus:border-white"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-xs text-[#637188] dark:text-[#95A0B1]">Registration no.</span>
                    <input
                      type="text"
                      value={adminBrandingForm.registrationNo}
                      onChange={(e) => setAdminBrandingForm((p) => ({ ...p, registrationNo: e.target.value }))}
                      className="bg-transparent border-0 border-b border-[#DCE2EA] dark:border-[#343B4B] px-0 py-1.5 text-sm text-[#16233B] dark:text-[#EBEFF5] outline-none focus:border-[#16233B] dark:focus:border-white"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-x-10 gap-y-4">
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-[#637188] dark:text-[#95A0B1] w-10">Logo</span>
                    <span className="h-8 w-8 flex items-center justify-center overflow-hidden">
                      {hospitalLogo ? (
                        <img src={hospitalLogo} alt="" className="h-full w-full object-contain" />
                      ) : (
                        <Building2 className="h-4 w-4 text-[#94A3B8]" />
                      )}
                    </span>
                    <label className="p-1.5 text-[#637188] hover:text-[#16233B] dark:hover:text-white cursor-pointer" aria-label="Upload logo">
                      <Upload className="h-4 w-4" />
                      <input type="file" accept="image/*" onChange={handleLogoUpload} className="hidden" />
                    </label>
                    {hospitalLogo && (
                      <button type="button" onClick={handleRemoveLogo} aria-label="Remove logo" className="p-1.5 text-[#637188] hover:text-[#E13333] cursor-pointer">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-[#637188] dark:text-[#95A0B1] w-10">Seal</span>
                    <span className="h-8 w-8 flex items-center justify-center overflow-hidden">
                      {hospitalSeal ? (
                        <img src={hospitalSeal} alt="" className="h-full w-full object-contain" />
                      ) : (
                        <ShieldCheck className="h-4 w-4 text-[#94A3B8]" />
                      )}
                    </span>
                    <label className="p-1.5 text-[#637188] hover:text-[#16233B] dark:hover:text-white cursor-pointer" aria-label="Upload seal">
                      <Upload className="h-4 w-4" />
                      <input type="file" accept="image/*" onChange={handleSealUpload} className="hidden" />
                    </label>
                    {hospitalSeal && (
                      <button type="button" onClick={handleRemoveSeal} aria-label="Remove seal" className="p-1.5 text-[#637188] hover:text-[#E13333] cursor-pointer">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-10">
                  <label className="flex items-center gap-3 text-xs text-[#637188] dark:text-[#95A0B1]">
                    <span className="w-16">Morning</span>
                    <input type="time" value={operatingHours.morningStart} onChange={(e) => updateOperatingHours('morningStart', e.target.value)} className="bg-transparent text-sm text-[#16233B] dark:text-[#EBEFF5] outline-none" />
                    <span>–</span>
                    <input type="time" value={operatingHours.morningEnd} onChange={(e) => updateOperatingHours('morningEnd', e.target.value)} className="bg-transparent text-sm text-[#16233B] dark:text-[#EBEFF5] outline-none" />
                  </label>
                  <label className="flex items-center gap-3 text-xs text-[#637188] dark:text-[#95A0B1]">
                    <span className="w-16">Evening</span>
                    <input type="time" value={operatingHours.eveningStart} onChange={(e) => updateOperatingHours('eveningStart', e.target.value)} className="bg-transparent text-sm text-[#16233B] dark:text-[#EBEFF5] outline-none" />
                    <span>–</span>
                    <input type="time" value={operatingHours.eveningEnd} onChange={(e) => updateOperatingHours('eveningEnd', e.target.value)} className="bg-transparent text-sm text-[#16233B] dark:text-[#EBEFF5] outline-none" />
                  </label>
                </div>

                <label className="flex items-center gap-2 text-sm text-[#16233B] dark:text-[#EBEFF5] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(operatingHours.autoCloseQueue)}
                    onChange={(e) => updateOperatingHours('autoCloseQueue', e.target.checked)}
                    style={{ accentColor: activeTheme?.accent || '#246BFD' }}
                    className="h-4 w-4 cursor-pointer"
                  />
                  Close the queue after hours
                </label>

                <button
                  type="submit"
                  disabled={isSavingBranding}
                  className="text-sm font-medium text-white px-3 py-1.5 rounded-md cursor-pointer disabled:opacity-50"
                  style={{ backgroundColor: activeTheme.primary }}
                >
                  {isSavingBranding ? 'Saving' : 'Save'}
                </button>
              </form>
            )}

            {/* ═════════════════════════════════════════════════════════ */}
            {/* ADMIN TAB 2: QUEUE & TRIAGE POLICIES                     */}
            {/* ═════════════════════════════════════════════════════════ */}
            {isAdmin && activeTab === 'queue_policies' && (
              <div className="space-y-6 max-w-3xl">
                {/* Card 1: Queue Flow & Triage Strategy */}
                <div className="p-5 rounded-xl border border-[#DCE2EA] dark:border-[#272C3A] bg-white dark:bg-[#141924] shadow-xs space-y-4">
                  <div className="flex items-center gap-2 pb-2.5 border-b border-[#DCE2EA] dark:border-[#272C3A]">
                    <div className="w-7 h-7 rounded-full bg-[#E7EEFE] dark:bg-[#192643] text-[#154CC1] dark:text-[#88ACFC] flex items-center justify-center">
                      <Clock className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-[#16233B] dark:text-[#EBEFF5]">
                        Queue Flow &amp; Triage Strategy
                      </h3>
                      <p className="text-xs text-[#637188] dark:text-[#95A0B1]">
                        Pacing algorithms, emergency priority rules, and cross-doctor reassignments.
                      </p>
                    </div>
                  </div>

                  <div className="divide-y divide-[#DCE2EA]/60 dark:divide-[#272C3A] text-sm">
                    {/* Setting 6.2: Queue Ordering Strategy */}
                    <div className="py-3.5 space-y-2">
                      <div>
                        <span className="font-medium text-[#16233B] dark:text-[#EBEFF5]">
                          Queue Prioritization Algorithm
                        </span>
                        <p className="text-xs text-[#637188] dark:text-[#95A0B1]">
                          Determines patient sequence in outpatient waiting lobbies and doctor examination queues.
                        </p>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                        {[
                          { id: 'Strict FIFO', label: 'Strict FIFO', desc: 'First-in, first-out strictly by arrival order' },
                          { id: 'Acuity / Triage First', label: 'Acuity / Triage First', desc: 'Emergency and critical patients elevated automatically' },
                          { id: 'Slot Booking', label: 'Slot Booking', desc: 'Scheduled appointment time window prioritized' },
                        ].map((strat) => {
                          const isSelected = (hospitalPolicies.queueOrderingStrategy || 'Acuity / Triage First') === strat.id;
                          return (
                            <button
                              key={strat.id}
                              type="button"
                              onClick={() => updateHospitalPolicy('queueOrderingStrategy', strat.id)}
                              className={`p-3 text-left rounded-lg border transition-all cursor-pointer ${
                                isSelected
                                  ? 'border-[#246BFD] bg-[#F4F8FF] dark:bg-[#192643] shadow-xs'
                                  : 'border-[#DCE2EA] dark:border-[#272C3A] bg-white dark:bg-[#141924] hover:border-slate-400'
                              }`}
                            >
                              <div className="flex items-center justify-between">
                                <span className={`text-xs font-semibold ${isSelected ? 'text-[#154CC1] dark:text-[#88ACFC]' : 'text-[#16233B] dark:text-[#EBEFF5]'}`}>
                                  {strat.label}
                                </span>
                                {isSelected && <Check className="w-3.5 h-3.5 text-[#246BFD]" />}
                              </div>
                              <span className="text-[11px] text-[#637188] dark:text-[#95A0B1] block mt-1 leading-snug">
                                {strat.desc}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Setting 6.1: Emergency STAT Priority Bypass */}
                    <div className="py-3.5 flex items-start justify-between gap-4">
                      <div>
                        <span className="font-medium text-[#16233B] dark:text-[#EBEFF5]">
                          Emergency STAT Priority Queue Bypass
                        </span>
                        <p className="text-xs text-[#637188] dark:text-[#95A0B1]">
                          Authorizes triage staff to advance critical patients immediately to position #1.
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={Boolean(hospitalPolicies.emergencyPriorityBypass)}
                        onChange={(e) => updateHospitalPolicy('emergencyPriorityBypass', e.target.checked)}
                        style={{ accentColor: activeTheme?.accent || '#246BFD' }}
                        className="w-4 h-4 cursor-pointer mt-0.5"
                      />
                    </div>

                    {/* Setting 6.4: Doctor Availability Status Override */}
                    <div className="py-3.5 flex items-start justify-between gap-4">
                      <div>
                        <span className="font-medium text-[#16233B] dark:text-[#EBEFF5]">
                          Doctor Availability Status Override
                        </span>
                        <p className="text-xs text-[#637188] dark:text-[#95A0B1]">
                          Authorizes administrators to update physician duty status during emergency surgeries or delays.
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={Boolean(hospitalPolicies.doctorStatusOverride)}
                        onChange={(e) => updateHospitalPolicy('doctorStatusOverride', e.target.checked)}
                        style={{ accentColor: activeTheme?.accent || '#246BFD' }}
                        className="w-4 h-4 cursor-pointer mt-0.5"
                      />
                    </div>

                    {/* Setting 6.5: Cross-Doctor Patient Reassignment */}
                    <div className="py-3.5 flex items-start justify-between gap-4">
                      <div>
                        <span className="font-medium text-[#16233B] dark:text-[#EBEFF5]">
                          Cross-Doctor Patient Reassignment
                        </span>
                        <p className="text-xs text-[#637188] dark:text-[#95A0B1]">
                          Permits transferring waiting patients between peer clinicians when OPD room queues spike.
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={Boolean(hospitalPolicies.crossDoctorReassignment)}
                        onChange={(e) => updateHospitalPolicy('crossDoctorReassignment', e.target.checked)}
                        style={{ accentColor: activeTheme?.accent || '#246BFD' }}
                        className="w-4 h-4 cursor-pointer mt-0.5"
                      />
                    </div>

                    {/* Setting 6.6: Patient No-Show Grace Period */}
                    <div className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <span className="font-medium text-[#16233B] dark:text-[#EBEFF5]">
                          Patient No-Show Grace Period
                        </span>
                        <p className="text-xs text-[#637188] dark:text-[#95A0B1]">
                          Duration before an unattended queue ticket is automatically archived from active wait estimates.
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {[10, 15, 20, 30].map((mins) => (
                          <button
                            key={mins}
                            type="button"
                            onClick={() => updateHospitalPolicy('noShowGracePeriod', mins)}
                            className={`px-2.5 py-1 text-xs font-semibold rounded-md border transition-all cursor-pointer ${
                              (hospitalPolicies.noShowGracePeriod || 15) === mins
                                ? 'bg-[#246BFD] border-[#246BFD] text-white shadow-xs'
                                : 'border-[#CBD5E1] dark:border-[#272C3A] text-[#637188] hover:border-slate-400'
                            }`}
                          >
                            {mins}m
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* ═════════════════════════════════════════════════════════ */}
            {/* ADMIN TAB 4: CLINICAL GOVERNANCE & SAFETY                */}
            {/* ═════════════════════════════════════════════════════════ */}
            {isAdmin && activeTab === 'clinical_governance' && (
              <div className="space-y-6 max-w-3xl">
                {/* Card 1: Admissions & Clinical Governance */}
                <div className="p-5 rounded-xl border border-[#DCE2EA] dark:border-[#272C3A] bg-white dark:bg-[#141924] shadow-xs space-y-4">
                  <div className="flex items-center gap-2 pb-2.5 border-b border-[#DCE2EA] dark:border-[#272C3A]">
                    <div className="w-7 h-7 rounded-full bg-[#E7EEFE] dark:bg-[#192643] text-[#154CC1] dark:text-[#88ACFC] flex items-center justify-center">
                      <ShieldCheck className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-[#16233B] dark:text-[#EBEFF5]">
                        Admissions &amp; Clinical Governance
                      </h3>
                      <p className="text-xs text-[#637188] dark:text-[#95A0B1]">
                        Govern clinical documentation grace windows, intake policies, and treatment standards.
                      </p>
                    </div>
                  </div>

                  <div className="divide-y divide-[#DCE2EA]/60 dark:divide-[#272C3A] text-sm">
                    {/* Setting 2.6: Post-Encounter Note Edit Grace Period */}
                    <div className="py-3.5 flex items-start justify-between gap-4">
                      <div>
                        <span className="font-medium text-[#16233B] dark:text-[#EBEFF5]">
                          Clinical Note Lock Window
                        </span>
                        <p className="text-xs text-[#637188] dark:text-[#95A0B1]">
                          Duration after finalising an encounter before clinical notes become permanently immutable.
                        </p>
                      </div>
                      <div className="flex items-center gap-1 bg-[#EBEFF4] dark:bg-[#202532] p-1 rounded-lg shrink-0">
                        {['Immediate Lock', '15 mins', '24 hours'].map((window) => (
                          <button
                            key={window}
                            type="button"
                            onClick={() => updateHospitalPolicy('noteEditGracePeriod', window)}
                            className={`px-2.5 py-1 text-xs rounded-md font-medium transition-colors cursor-pointer ${
                              hospitalPolicies.noteEditGracePeriod === window
                                ? 'bg-white dark:bg-[#141924] text-[#16233B] dark:text-[#EBEFF5] shadow-xs'
                                : 'text-[#637188] dark:text-[#95A0B1] hover:text-[#16233B]'
                            }`}
                          >
                            {window}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Setting 3.4: Default Medication Treatment Duration */}
                    <div className="py-3.5 flex items-start justify-between gap-4">
                      <div>
                        <span className="font-medium text-[#16233B] dark:text-[#EBEFF5]">
                          Default Treatment Duration
                        </span>
                        <p className="text-xs text-[#637188] dark:text-[#95A0B1]">
                          Standard outpatient prescription duration pre-filled when clinicians add medicines.
                        </p>
                      </div>
                      <div className="flex items-center gap-1 bg-[#EBEFF4] dark:bg-[#202532] p-1 rounded-lg shrink-0">
                        {[3, 5, 7, 10, 14].map((days) => (
                          <button
                            key={days}
                            type="button"
                            onClick={() => updateHospitalPolicy('defaultTreatmentDuration', days)}
                            className={`px-2.5 py-1 text-xs rounded-md font-medium transition-colors cursor-pointer ${
                              hospitalPolicies.defaultTreatmentDuration === days
                                ? 'bg-white dark:bg-[#141924] text-[#16233B] dark:text-[#EBEFF5] shadow-xs'
                                : 'text-[#637188] dark:text-[#95A0B1] hover:text-[#16233B]'
                            }`}
                          >
                            {days}d
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Prescription stationery is edited in Prescription Studio, not here. */}
                    <div className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <span className="font-medium text-[#16233B] dark:text-[#EBEFF5]">
                          Prescription stationery
                        </span>
                        <p className="text-xs text-[#637188] dark:text-[#95A0B1]">
                          Doctors and reception print {publishedLayoutLabel}. Hospital admins change the sheet in Prescription Studio.
                        </p>
                      </div>
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose?.();
                            navigate('/admin?tab=prescription_studio');
                          }}
                          className="px-3 py-1.5 text-xs font-semibold rounded-lg text-white shrink-0 cursor-pointer"
                          style={{ backgroundColor: activeTheme?.primary || '#1D3463' }}
                        >
                          Edit
                        </button>
                      )}
                    </div>

                    {/* Setting 5.1: Rapid Intake Mode */}
                    <div className="py-3.5 flex items-start justify-between gap-4">
                      <div>
                        <span className="font-medium text-[#16233B] dark:text-[#EBEFF5]">
                          Facility Rapid Intake Mode
                        </span>
                        <p className="text-xs text-[#637188] dark:text-[#95A0B1]">
                          Allow admissions desk to bypass optional fields for high-throughput registration during rush.
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={Boolean(hospitalPolicies.rapidIntakeMode)}
                        onChange={(e) => updateHospitalPolicy('rapidIntakeMode', e.target.checked)}
                        style={{ accentColor: activeTheme?.accent || '#246BFD' }}
                        className="w-4 h-4 cursor-pointer mt-0.5"
                      />
                    </div>

                    {/* Setting 5.4: Duplicate Patient Detection Rule */}
                    <div className="py-3.5 flex items-start justify-between gap-4">
                      <div>
                        <span className="font-medium text-[#16233B] dark:text-[#EBEFF5]">
                          Duplicate Detection Threshold
                        </span>
                        <p className="text-xs text-[#637188] dark:text-[#95A0B1]">
                          Criteria used by registration system to warn of existing patient records.
                        </p>
                      </div>
                      <div className="flex items-center gap-1 bg-[#EBEFF4] dark:bg-[#202532] p-1 rounded-lg shrink-0">
                        {['Strict Phone Only', 'Phone + Name', 'National ID'].map((rule) => (
                          <button
                            key={rule}
                            type="button"
                            onClick={() => updateHospitalPolicy('duplicateDetectionRule', rule)}
                            className={`px-2.5 py-1 text-xs rounded-md font-medium transition-colors cursor-pointer ${
                              hospitalPolicies.duplicateDetectionRule === rule
                                ? 'bg-white dark:bg-[#141924] text-[#16233B] dark:text-[#EBEFF5] shadow-xs'
                                : 'text-[#637188] dark:text-[#95A0B1] hover:text-[#16233B]'
                            }`}
                          >
                            {rule}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Setting 5.5: Demographic Profile Editing */}
                    <div className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <span className="font-medium text-[#16233B] dark:text-[#EBEFF5]">
                          Patient Demographic Editing Scope
                        </span>
                        <p className="text-xs text-[#637188] dark:text-[#95A0B1]">
                          Governs whether front desk operators can update patient contact details and insurance.
                        </p>
                      </div>
                      <div className="flex items-center gap-1 bg-[#EBEFF4] dark:bg-[#202532] p-1 rounded-lg shrink-0">
                        {['Full Edit', 'Contact Info Only', 'Locked'].map((perm) => (
                          <button
                            key={perm}
                            type="button"
                            onClick={() => updateHospitalPolicy('patientDemographicEditing', perm)}
                            className={`px-2.5 py-1 text-xs rounded-md font-medium transition-colors cursor-pointer ${
                              (hospitalPolicies.patientDemographicEditing || 'Full Edit') === perm
                                ? 'bg-white dark:bg-[#141924] text-[#16233B] dark:text-[#EBEFF5] shadow-xs'
                                : 'text-[#637188] dark:text-[#95A0B1] hover:text-[#16233B]'
                            }`}
                          >
                            {perm}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Setting 4.5: Raw DICOM Study Export */}
                    <div className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <span className="font-medium text-[#16233B] dark:text-[#EBEFF5]">
                          Raw DICOM Study Export Restriction
                        </span>
                        <p className="text-xs text-[#637188] dark:text-[#95A0B1]">
                          HIPAA compliance control for external USB/Disk downloads of uncompressed medical imaging.
                        </p>
                      </div>
                      <div className="flex items-center gap-1 bg-[#EBEFF4] dark:bg-[#202532] p-1 rounded-lg shrink-0">
                        {['Audit Logged', 'Restricted (Admins Only)'].map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => updateHospitalPolicy('rawDicomExport', opt)}
                            className={`px-2.5 py-1 text-xs rounded-md font-medium transition-colors cursor-pointer ${
                              (hospitalPolicies.rawDicomExport || 'Audit Logged') === opt
                                ? 'bg-white dark:bg-[#141924] text-[#16233B] dark:text-[#EBEFF5] shadow-xs'
                                : 'text-[#637188] dark:text-[#95A0B1] hover:text-[#16233B]'
                            }`}
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* ═════════════════════════════════════════════════════════ */}
            {/* ADMIN TAB 5: AUDIT TRAIL & DATABASE MAINTENANCE          */}
            {/* ═════════════════════════════════════════════════════════ */}
            {isAdmin && activeTab === 'audit_security' && (
              <div className="space-y-6 max-w-3xl">
                {/* Card 1: HIPAA Tamper-Evident Audit Trail */}
                <div className="p-5 rounded-xl border border-[#DCE2EA] dark:border-[#272C3A] bg-white dark:bg-[#141924] shadow-xs space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-[#DCE2EA] dark:border-[#272C3A] gap-3">
                    <div className="flex items-center gap-2">
                      <div className="w-7 h-7 rounded-full bg-[#E7EEFE] dark:bg-[#192643] text-[#154CC1] dark:text-[#88ACFC] flex items-center justify-center">
                        <ShieldCheck className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="text-sm font-semibold text-[#16233B] dark:text-[#EBEFF5]">
                          HIPAA Tamper-Evident Audit Trail
                        </h3>
                        <p className="text-xs text-[#637188] dark:text-[#95A0B1]">
                          Immutable chronological log tracking scan reviews, prescriptions, logins, and patient reassignments.
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 self-start sm:self-auto">
                      <button
                        type="button"
                        onClick={handleExportAuditCSV}
                        aria-label="Export"
                        className="p-1.5 text-[#637188] hover:text-[#16233B] cursor-pointer"
                      >
                        <Download className="w-4 h-4" />
                      </button>

                      <button
                        type="button"
                        onClick={fetchAuditLogs}
                        disabled={isLoadingAuditLogs}
                        aria-label="Refresh"
                        className="p-1.5 text-[#637188] hover:text-[#16233B] dark:text-[#95A0B1] dark:hover:text-white cursor-pointer"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${isLoadingAuditLogs ? 'animate-spin' : ''}`} />
                      </button>
                    </div>
                  </div>

                  {/* Filter & Search Bar */}
                  <div className="flex flex-col sm:flex-row items-center gap-2 text-xs">
                    <div className="relative flex-1 w-full">
                      <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[#637188]" />
                      <input
                        type="text"
                        value={auditSearchQuery}
                        onChange={(e) => setAuditSearchQuery(e.target.value)}
                        placeholder="Search audit trail by actor, action, scan ID, or keywords..."
                        className="w-full h-8 pl-8 pr-3 text-xs rounded-lg border border-[#DCE2EA] dark:border-[#272C3A] bg-white dark:bg-[#1A202C] text-[#16233B] dark:text-[#EBEFF5] outline-none"
                      />
                    </div>
                    <select
                      value={auditActionFilter}
                      onChange={(e) => setAuditActionFilter(e.target.value)}
                      className="h-8 px-2.5 rounded-lg border border-[#DCE2EA] dark:border-[#272C3A] bg-white dark:bg-[#1A202C] text-[#16233B] dark:text-[#EBEFF5] outline-none text-xs w-full sm:w-auto"
                    >
                      <option value="ALL">All Actions</option>
                      <option value="VIEW_SCAN">Scan Views</option>
                      <option value="EDIT_PRESCRIPTION">Prescriptions</option>
                      <option value="REASSIGN_PATIENT">Reassignments</option>
                      <option value="HOSPITAL_POLICIES_UPDATED">Policy Updates</option>
                      <option value="DATABASE_SNAPSHOT_CREATED">Snapshots</option>
                      <option value="LOGIN">User Logins</option>
                    </select>
                  </div>

                  {/* Audit Trail Table */}
                  <div className="border border-[#DCE2EA] dark:border-[#272C3A] rounded-lg overflow-hidden max-h-72 overflow-y-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="bg-[#F8FAFC] dark:bg-[#11151F] sticky top-0 z-10">
                        <tr className="border-b border-[#DCE2EA] dark:border-[#272C3A] text-[#637188] dark:text-[#95A0B1]">
                          <th className="py-2 px-3 font-semibold">Timestamp</th>
                          <th className="py-2 px-3 font-semibold">Staff Member</th>
                          <th className="py-2 px-3 font-semibold">Action</th>
                          <th className="py-2 px-3 font-semibold">Details</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#DCE2EA]/60 dark:divide-[#272C3A]">
                        {filteredAuditLogs.length === 0 ? (
                          <tr>
                            <td colSpan={4} className="py-6 text-center text-xs text-[#637188] dark:text-[#95A0B1]">
                              {isLoadingAuditLogs ? 'Loading audit records...' : 'No audit log events match the query.'}
                            </td>
                          </tr>
                        ) : (
                          filteredAuditLogs.map((log, idx) => {
                            const detailsText = formatAuditDetails(log.details);
                            return (
                            <tr key={log.id || idx} className="hover:bg-[#F8FAFC] dark:hover:bg-[#161B26] transition-colors">
                              <td className="py-2 px-3 font-mono text-[11px] text-[#637188] dark:text-[#95A0B1] whitespace-nowrap">
                                {log.timestamp ? new Date(log.timestamp).toLocaleString() : 'Recent'}
                              </td>
                              <td className="py-2 px-3 font-medium text-[#16233B] dark:text-[#EBEFF5] whitespace-nowrap">
                                {String(log.actor || 'System')}
                              </td>
                              <td className="py-2 px-3 whitespace-nowrap">
                                <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                                  String(log.action || '').includes('LOGIN')
                                    ? 'bg-[#E3F7ED] text-[#147145] dark:bg-[#153225] dark:text-[#85E0B3]'
                                    : String(log.action || '').includes('SNAPSHOT')
                                    ? 'bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-300'
                                    : String(log.action || '').includes('POLICIES')
                                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                                    : 'bg-[#E7EEFE] text-[#154CC1] dark:bg-[#192643] dark:text-[#88ACFC]'
                                }`}>
                                  {String(log.action || 'EVENT')}
                                </span>
                              </td>
                              <td className="py-2 px-3 text-[#637188] dark:text-[#95A0B1] truncate max-w-xs" title={detailsText}>
                                {detailsText}
                              </td>
                            </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Card 2: Database Backup & Snapshots */}
                <div className="p-5 rounded-xl border border-[#DCE2EA] dark:border-[#272C3A] bg-white dark:bg-[#141924] shadow-xs space-y-4">
                  <div className="flex items-center justify-between pb-3 border-b border-[#DCE2EA] dark:border-[#272C3A]">
                    <div className="flex items-center gap-2">
                      <div className="w-7 h-7 rounded-full bg-[#E7EEFE] dark:bg-[#192643] text-[#154CC1] dark:text-[#88ACFC] flex items-center justify-center">
                        <HardDrive className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="text-sm font-semibold text-[#16233B] dark:text-[#EBEFF5]">
                          Database Backup &amp; Instant Snapshots
                        </h3>
                        <p className="text-xs text-[#637188] dark:text-[#95A0B1]">
                          Live SQLite clinical database maintenance, immediate snapshots, and automated schedule.
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleCreateSnapshot}
                      disabled={isCreatingSnapshot}
                      className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#246BFD] hover:bg-[#1B56D3] rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 shadow-xs disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isCreatingSnapshot ? 'animate-spin' : ''}`} />
                      <span>{isCreatingSnapshot ? 'Saving' : 'Snapshot'}</span>
                    </button>
                  </div>

                  {/* Database Status Pills */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div className="p-3 rounded-lg border border-[#DCE2EA] dark:border-[#272C3A] bg-[#F8FAFC] dark:bg-[#11151F]">
                      <span className="text-[11px] text-[#637188] dark:text-[#95A0B1] block">Database Engine</span>
                      <span className="font-semibold text-[#16233B] dark:text-[#EBEFF5]">SQLite 3 (WAL Mode)</span>
                    </div>

                    <div className="p-3 rounded-lg border border-[#DCE2EA] dark:border-[#272C3A] bg-[#F8FAFC] dark:bg-[#11151F]">
                      <span className="text-[11px] text-[#637188] dark:text-[#95A0B1] block">Storage File</span>
                      <span className="font-semibold font-mono text-[#16233B] dark:text-[#EBEFF5]">medicalai.db</span>
                    </div>

                    <div className="p-3 rounded-lg border border-[#DCE2EA] dark:border-[#272C3A] bg-[#F8FAFC] dark:bg-[#11151F]">
                      <span className="text-[11px] text-[#637188] dark:text-[#95A0B1] block">Backup Schedule</span>
                      <span className="font-semibold text-[#10B981]">Daily at 02:00 UTC</span>
                    </div>
                  </div>

                  {/* Recent Snapshots List */}
                  {snapshotsList.length > 0 && (
                    <div className="space-y-2 pt-2">
                      <span className="text-xs font-semibold text-[#16233B] dark:text-[#EBEFF5] block">
                        Recent Database Snapshots
                      </span>
                      <div className="space-y-1.5">
                        {snapshotsList.map((snap) => (
                          <div
                            key={snap.id}
                            className="p-2.5 rounded-lg border border-[#DCE2EA] dark:border-[#272C3A] bg-[#F8FAFC] dark:bg-[#11151F] flex items-center justify-between text-xs"
                          >
                            <div className="flex items-center gap-2.5">
                              <Database className="w-4 h-4 text-[#246BFD]" />
                              <div>
                                <span className="font-mono font-semibold text-[#16233B] dark:text-[#EBEFF5]">{snap.id}</span>
                                <span className="text-[11px] text-[#637188] dark:text-[#95A0B1] block">
                                  {new Date(snap.timestamp).toLocaleString()} · {snap.size_kb} KB
                                </span>
                              </div>
                            </div>
                            <span className="text-[11px] font-semibold text-[#10B981] bg-[#E3F7ED] dark:bg-[#153225] px-2 py-0.5 rounded">
                              Verified Integrity
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

              </div>
            )}

            {/* ═════════════════════════════════════════════════════════ */}
            {/* DOCTOR TAB 1: CLINICAL & AI COPILOT                      */}
            {/* ═════════════════════════════════════════════════════════ */}
            {!isReceptionist && !isAdmin && activeTab === 'clinical' && (
              <div className="space-y-6 max-w-3xl">
                <div className="flex items-center gap-2 pb-2 border-b border-[#DCE2EA] dark:border-[#272C3A]">
                  <div className="w-7 h-7 rounded-full bg-[#E7EEFE] dark:bg-[#192643] text-[#154CC1] dark:text-[#88ACFC] flex items-center justify-center">
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-[#16233B] dark:text-[#EBEFF5]">
                      Diagnostic AI Copilot &amp; Note Protocols
                    </h3>
                    <p className="text-xs text-[#637188] dark:text-[#95A0B1]">
                      Calibrate differential diagnosis threshold, peer-reviewed medical citations, and encounter note templates.
                    </p>
                  </div>
                </div>

                <div className="divide-y divide-[#DCE2EA]/60 dark:divide-[#272C3A] text-sm">
                  {/* Setting 2.1: AI Diagnostic Suggestions & Confidence */}
                  <div className="py-3.5 flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="font-medium text-[#16233B] dark:text-[#EBEFF5]">
                          Real-time AI Diagnostic Suggestions
                        </div>
                        <div className="text-xs text-[#637188] dark:text-[#95A0B1]">
                          Automated differential diagnosis and clinical impressions based on patient symptoms.
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={clinicalPrefs.aiDiagnosticSuggestions}
                        onChange={(e) => updateClinicalPref('aiDiagnosticSuggestions', e.target.checked)}
                        className="w-4 h-4 accent-[#246BFD] cursor-pointer"
                      />
                    </div>

                    {clinicalPrefs.aiDiagnosticSuggestions && (
                      <div className="flex items-center gap-3 pt-1.5 pl-4 border-l-2 border-[#246BFD]/30">
                        <span className="text-xs text-[#637188] dark:text-[#95A0B1]">Confidence Sensitivity:</span>
                        <input
                          type="range"
                          min="70"
                          max="95"
                          step="5"
                          value={clinicalPrefs.confidenceThreshold}
                          onChange={(e) => updateClinicalPref('confidenceThreshold', Number(e.target.value))}
                          className="w-40 accent-[#246BFD] cursor-pointer"
                        />
                        <span className="text-xs font-semibold px-2 py-0.5 rounded bg-[#EBEFF4] dark:bg-[#202532] text-[#16233B] dark:text-[#EBEFF5]">
                          {clinicalPrefs.confidenceThreshold}%
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Setting 2.2: Clinical Literature RAG Search */}
                  <div className="py-3.5 flex items-center justify-between">
                    <div>
                      <div className="font-medium text-[#16233B] dark:text-[#EBEFF5]">
                        Clinical Literature Grounding (PubMed &amp; Harrison's)
                      </div>
                      <div className="text-xs text-[#637188] dark:text-[#95A0B1]">
                        Anchors AI diagnostic reasoning to peer-reviewed citations and clinical guidelines.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={clinicalPrefs.ragLiteratureEnabled}
                      onChange={(e) => updateClinicalPref('ragLiteratureEnabled', e.target.checked)}
                      className="w-4 h-4 accent-[#246BFD] cursor-pointer"
                    />
                  </div>

                  {/* Setting 2.3: Default Consultation Note Format */}
                  <div className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <div className="font-medium text-[#16233B] dark:text-[#EBEFF5]">
                        Default Consultation Note Scaffolding
                      </div>
                      <div className="text-xs text-[#637188] dark:text-[#95A0B1]">
                        Initial structure pre-populated when opening blank clinical encounter notes.
                      </div>
                    </div>
                    <div className="flex items-center gap-1 bg-[#EBEFF4] dark:bg-[#202532] p-1 rounded-lg">
                      {['SOAP', 'H&P', 'Problem-Oriented', 'Freeform'].map((fmt) => (
                        <button
                          key={fmt}
                          type="button"
                          onClick={() => updateClinicalPref('defaultNoteFormat', fmt)}
                          className={`px-2.5 py-1 text-xs rounded-md font-medium transition-colors cursor-pointer ${
                            clinicalPrefs.defaultNoteFormat === fmt
                              ? 'bg-white dark:bg-[#141924] text-[#16233B] dark:text-[#EBEFF5] shadow-xs'
                              : 'text-[#637188] dark:text-[#95A0B1] hover:text-[#16233B]'
                          }`}
                        >
                          {fmt}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* ═════════════════════════════════════════════════════════ */}
            {/* TAB 2: PRESCRIPTIONS & SIGNATURE                         */}
            {/* ═════════════════════════════════════════════════════════ */}
            {!isReceptionist && !isAdmin && activeTab === 'prescriptions' && (
              <div className="space-y-7 max-w-3xl">
                {/* Section A: Prescription Formatting & Bundles */}
                <div className="space-y-4">
                  <div className="flex items-center gap-2 pb-2 border-b border-[#DCE2EA] dark:border-[#272C3A]">
                    <div className="w-7 h-7 rounded-full bg-[#E7EEFE] dark:bg-[#192643] text-[#154CC1] dark:text-[#88ACFC] flex items-center justify-center">
                      <Pill className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-[#16233B] dark:text-[#EBEFF5]">
                        Prescription Standards &amp; Quick Bundles
                      </h3>
                      <p className="text-xs text-[#637188] dark:text-[#95A0B1]">
                        Treatment duration defaults, paper stationery formatting, and favorite medication kits.
                      </p>
                    </div>
                  </div>

                  <div className="divide-y divide-[#DCE2EA]/60 dark:divide-[#272C3A] text-sm">
                    {/* Setting 3.4: Default Treatment Duration */}
                    <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <div className="font-medium text-[#16233B] dark:text-[#EBEFF5]">
                          Default Treatment Duration
                        </div>
                        <div className="text-xs text-[#637188] dark:text-[#95A0B1]">
                          Pre-fills course duration when prescribing acute outpatient medications.
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 bg-[#EBEFF4] dark:bg-[#202532] p-1 rounded-lg">
                        {[3, 5, 7, 10, 14].map((days) => (
                          <button
                            key={days}
                            type="button"
                            onClick={() => updatePrescriptionDefault('durationDays', days)}
                            className={`px-2.5 py-1 text-xs rounded-md font-medium transition-colors cursor-pointer ${
                              prescriptionDefaults.durationDays === days
                                ? 'bg-white dark:bg-[#141924] text-[#16233B] dark:text-[#EBEFF5] shadow-xs'
                                : 'text-[#637188] dark:text-[#95A0B1] hover:text-[#16233B]'
                            }`}
                          >
                            {days} Days
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Setting 3.6: Prescription PDF Layout */}
                    <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <div className="font-medium text-[#16233B] dark:text-[#EBEFF5]">
                          Prescription Paper Format
                        </div>
                        <div className="text-xs text-[#637188] dark:text-[#95A0B1]">
                          Stationery generated when generating printable prescription PDFs.
                        </div>
                      </div>
                      <select
                        value={prescriptionDefaults.printLayout}
                        onChange={(e) => updatePrescriptionDefault('printLayout', e.target.value)}
                        className="bg-[#EBEFF4] dark:bg-[#202532] border border-[#DCE2EA] dark:border-[#272C3A] rounded-lg px-3 py-1.5 text-xs text-[#16233B] dark:text-[#EBEFF5] cursor-pointer"
                      >
                        <option value="a4_full">Standard A4 (Digital Header &amp; Seal)</option>
                        <option value="a5_pad">A5 Compact Prescription Pad</option>
                        <option value="blank_preprinted">Blank Pre-Printed (Omit Header)</option>
                      </select>
                    </div>

                    {/* Setting 3.7: Favorite Medication Bundles */}
                    <div className="py-3 space-y-3">
                      <div>
                        <div className="font-medium text-[#16233B] dark:text-[#EBEFF5]">
                          Favorite Medication Bundles
                        </div>
                        <div className="text-xs text-[#637188] dark:text-[#95A0B1]">
                          Saved regimens for rapid 1-click prescribing during busy OPD hours.
                        </div>
                      </div>

                      {/* Existing Kits */}
                      <div className="space-y-2">
                        {medicationBundles.map((b) => (
                          <div
                            key={b.id}
                            className="p-2.5 rounded-lg border border-[#DCE2EA] dark:border-[#272C3A] bg-[#F8FAFC] dark:bg-[#11151F] flex items-center justify-between"
                          >
                            <div>
                              <div className="text-xs font-semibold text-[#16233B] dark:text-[#EBEFF5]">
                                {b.name}
                              </div>
                              <div className="text-[11px] text-[#637188] dark:text-[#95A0B1] flex flex-wrap gap-1 mt-0.5">
                                {b.drugs.map((d, i) => (
                                  <span
                                    key={i}
                                    className="px-1.5 py-0.5 rounded bg-white dark:bg-[#141924] border border-[#DCE2EA] dark:border-[#272C3A]"
                                  >
                                    {d}
                                  </span>
                                ))}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleDeleteBundle(b.id)}
                              className="text-[#E13333] hover:text-[#AD1F1F] p-1.5 rounded hover:bg-[#FDEAEA] dark:hover:bg-[#3B1616] transition-colors cursor-pointer"
                              title="Delete bundle"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>

                      {/* Inline Add Kit Form */}
                      <form onSubmit={handleAddBundle} className="flex flex-col sm:flex-row gap-2 pt-1">
                        <input
                          type="text"
                          placeholder="Bundle Name (e.g., Viral Fever Kit)"
                          value={newBundleName}
                          onChange={(e) => setNewBundleName(e.target.value)}
                          className="flex-1 bg-white dark:bg-[#141924] border border-[#DCE2EA] dark:border-[#272C3A] rounded-lg px-3 py-1.5 text-xs text-[#16233B] dark:text-[#EBEFF5]"
                        />
                        <input
                          type="text"
                          placeholder="Medicines comma-separated (e.g. Paracetamol 650mg, Cetirizine 10mg)"
                          value={newBundleDrugs}
                          onChange={(e) => setNewBundleDrugs(e.target.value)}
                          className="flex-2 bg-white dark:bg-[#141924] border border-[#DCE2EA] dark:border-[#272C3A] rounded-lg px-3 py-1.5 text-xs text-[#16233B] dark:text-[#EBEFF5]"
                        />
                        <button
                          type="submit"
                          className="px-3 py-1.5 bg-[#1D3463] dark:bg-[#4C80F0] text-white dark:text-[#0C111D] rounded-lg text-xs font-semibold flex items-center justify-center gap-1 shadow-xs cursor-pointer"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </form>
                    </div>
                  </div>
                </div>

                {/* Section B: Digital Signature & Verification PIN */}
                <div className="space-y-4">
                  <div className="flex items-center gap-2 pb-2 border-b border-[#DCE2EA] dark:border-[#272C3A]">
                    <div className="w-7 h-7 rounded-full bg-[#E7EEFE] dark:bg-[#192643] text-[#154CC1] dark:text-[#88ACFC] flex items-center justify-center">
                      <FileSignature className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-[#16233B] dark:text-[#EBEFF5]">
                        Digital Signature &amp; Security PIN
                      </h3>
                      <p className="text-xs text-[#637188] dark:text-[#95A0B1]">
                        Select your legal prescription signature script typography, upload council seal, and enable PIN lock.
                      </p>
                    </div>
                  </div>

                  <div className="divide-y divide-[#DCE2EA]/60 dark:divide-[#272C3A] text-sm">
                    {/* Setting 3.1: Typography-Based Digital Signature */}
                    <div className="py-3.5 space-y-3">
                      <div>
                        <div className="font-medium text-[#16233B] dark:text-[#EBEFF5]">
                          Signature Typography &amp; Printed Name
                        </div>
                        <div className="text-xs text-[#637188] dark:text-[#95A0B1]">
                          Select a distinct script style for your name to be applied automatically to finalized prescriptions.
                        </div>
                      </div>

                      {/* Doctor Signature Name Input */}
                      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                        <label className="text-xs text-[#637188] dark:text-[#95A0B1] shrink-0 font-medium">
                          Signed Name:
                        </label>
                        <input
                          type="text"
                          value={signatureText}
                          onChange={(e) => handleSaveSignatureText(e.target.value)}
                          placeholder="e.g. Dr. Arvind Rao, MD"
                          className="flex-1 max-w-sm px-3 py-1.5 text-xs rounded-lg border border-[#DCE2EA] dark:border-[#272C3A] bg-white dark:bg-[#141924] text-[#16233B] dark:text-[#EBEFF5]"
                        />
                      </div>

                      {/* 4 Typography Font Options */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                        {SIGNATURE_STYLES.map((st) => {
                          const isSelected = signatureStyleId === st.id;
                          return (
                            <button
                              key={st.id}
                              type="button"
                              onClick={() => handleSelectSignatureStyle(st.id)}
                              className={`p-3 rounded-xl border text-left flex flex-col justify-between gap-1 transition-all cursor-pointer ${
                                isSelected
                                  ? 'bg-white dark:bg-[#141924] border-[#246BFD] ring-2 ring-[#246BFD]/25 shadow-xs'
                                  : 'bg-[#F8FAFC] dark:bg-[#11151F] border-[#DCE2EA] dark:border-[#272C3A] hover:bg-white dark:hover:bg-[#141924]'
                              }`}
                            >
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-medium text-[#637188] dark:text-[#95A0B1]">
                                  {st.name}
                                </span>
                                {isSelected && <CheckCircle2 className="w-3.5 h-3.5 text-[#246BFD]" />}
                              </div>
                              <div
                                className={`text-[#1D3463] dark:text-[#4C80F0] py-1 ${st.styleClass}`}
                                style={{ fontFamily: st.fontFamily }}
                              >
                                {signatureText || 'Dr. Practitioner'}
                              </div>
                            </button>
                          );
                        })}
                      </div>

                      {/* Live Sign-Off Stamp Preview */}
                      <div className="p-3.5 rounded-xl border border-[#DCE2EA] dark:border-[#272C3A] bg-[#F8FAFC] dark:bg-[#11151F] flex flex-col sm:flex-row items-center justify-between gap-3">
                        <div className="space-y-1 w-full sm:w-auto">
                          <span className="text-xs font-semibold text-[#637188] dark:text-[#95A0B1]">
                            Prescription sign-off preview
                          </span>
                          <div
                            className="text-[#1D3463] dark:text-[#4C80F0] text-2xl pt-0.5"
                            style={{
                              fontFamily:
                                SIGNATURE_STYLES.find((s) => s.id === signatureStyleId)?.fontFamily ||
                                'cursive',
                            }}
                          >
                            {signatureText || 'Dr. Practitioner'}
                          </div>
                          <div className="text-[10px] text-[#637188] dark:text-[#95A0B1] border-t border-[#DCE2EA] dark:border-[#272C3A] pt-1">
                            Electronically Signed &bull; Reg No: {currentDoctor?.license_number || 'SMC-ACTIVE'}
                          </div>
                        </div>

                        {councilStamp && (
                          <div className="flex items-center gap-2 shrink-0">
                            <img
                              src={councilStamp}
                              alt="Council Seal"
                              className="w-12 h-12 object-contain rounded-full border border-[#DCE2EA] dark:border-[#272C3A] bg-white p-0.5"
                            />
                            <div className="text-[10px] text-[#249E65] font-semibold">
                              Seal Attached
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Setting 3.1: Medical Council Seal Upload */}
                    <div className="py-3 flex items-center justify-between">
                      <div>
                        <div className="font-medium text-[#16233B] dark:text-[#EBEFF5]">
                          Medical Council Official Seal / Stamp
                        </div>
                        <div className="text-xs text-[#637188] dark:text-[#95A0B1]">
                          Circular stamp PNG rendered adjacent to your prescription signature line.
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        {councilStamp ? (
                          <div className="flex items-center gap-2">
                            <img
                              src={councilStamp}
                              alt="Council Seal"
                              className="w-10 h-10 object-contain rounded-full border border-[#DCE2EA] dark:border-[#272C3A] bg-white"
                            />
                            <button
                              type="button"
                              onClick={handleRemoveStamp}
                              className="text-xs text-[#E13333] hover:underline cursor-pointer"
                            >
                              Remove
                            </button>
                          </div>
                        ) : (
                          <label className="px-3 py-1.5 rounded-lg border border-[#DCE2EA] dark:border-[#272C3A] bg-white dark:bg-[#141924] text-xs font-medium text-[#16233B] dark:text-[#EBEFF5] hover:bg-[#F5F7FA] dark:hover:bg-[#202532] cursor-pointer flex items-center gap-1.5">
                            <Upload className="w-3.5 h-3.5" />
                            <span>Upload Seal</span>
                            <input
                              type="file"
                              accept="image/png,image/jpeg"
                              onChange={handleStampUpload}
                              className="hidden"
                            />
                          </label>
                        )}
                      </div>
                    </div>

                    {/* Setting 3.2: Signature PIN / Biometric Re-Auth */}
                    <div className="py-3 flex flex-col gap-2">
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="font-medium text-[#16233B] dark:text-[#EBEFF5]">
                            Require 4-Digit Security PIN on Prescription Signing
                          </div>
                          <div className="text-xs text-[#637188] dark:text-[#95A0B1]">
                            Demands PIN verification before issuing digital prescriptions in shared examination rooms.
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={signaturePinPrefs.requirePin}
                          onChange={(e) => handleTogglePinRequirement(e.target.checked)}
                          className="w-4 h-4 accent-[#246BFD] cursor-pointer"
                        />
                      </div>

                      {signaturePinPrefs.requirePin && (
                        <div className="flex items-center gap-3 pt-1 pl-4 border-l-2 border-[#246BFD]/30">
                          {isChangingPin ? (
                            <div className="flex items-center gap-2">
                              <input
                                type="password"
                                maxLength={4}
                                placeholder="4-digit PIN"
                                value={pinInput}
                                onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
                                className="w-24 px-2 py-1 text-xs text-center tracking-widest border border-[#DCE2EA] dark:border-[#272C3A] rounded bg-white dark:bg-[#141924]"
                              />
                              <button
                                type="button"
                                onClick={handleSavePin}
                                className="px-2.5 py-1 text-xs font-semibold bg-[#249E65] text-white rounded cursor-pointer"
                              >
                                Save PIN
                              </button>
                              <button
                                type="button"
                                onClick={() => setIsChangingPin(false)}
                                className="text-xs text-[#637188] hover:underline cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center gap-2">
                              <span className="text-xs text-[#637188] dark:text-[#95A0B1]">Active PIN:</span>
                              <span className="font-mono text-xs px-2 py-0.5 rounded bg-[#EBEFF4] dark:bg-[#202532]">
                                ••••
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setPinInput(signaturePinPrefs.pin || '');
                                  setIsChangingPin(true);
                                }}
                                className="text-xs font-medium text-[#246BFD] hover:underline cursor-pointer"
                              >
                                Change PIN
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* ═════════════════════════════════════════════════════════ */}
            {/* TAB 3: RADIOLOGY & PACS                                  */}
            {/* ═════════════════════════════════════════════════════════ */}
            {!isReceptionist && !isAdmin && activeTab === 'radiology' && (
              <div className="space-y-6 max-w-3xl">
                <div className="flex items-center gap-2 pb-2 border-b border-[#DCE2EA] dark:border-[#272C3A]">
                  <div className="w-7 h-7 rounded-full bg-[#E7EEFE] dark:bg-[#192643] text-[#154CC1] dark:text-[#88ACFC] flex items-center justify-center">
                    <Layers className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-[#16233B] dark:text-[#EBEFF5]">
                      Radiology PACS Viewer Ergonomics
                    </h3>
                    <p className="text-xs text-[#637188] dark:text-[#95A0B1]">
                      Contrast enhancement algorithms, multimodal scan reasoning, and in-encounter study ingestion.
                    </p>
                  </div>
                </div>

                <div className="divide-y divide-[#DCE2EA]/60 dark:divide-[#272C3A] text-sm">
                  {/* Setting 4.1: CLAHE Enhancement */}
                  <div className="py-3.5 flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="font-medium text-[#16233B] dark:text-[#EBEFF5]">
                          Auto-Apply CLAHE Contrast Enhancement
                        </div>
                        <div className="text-xs text-[#637188] dark:text-[#95A0B1]">
                          Contrast-Limited Adaptive Histogram Equalization reveals subtle hairline fractures and lung nodules.
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={clinicalPrefs.claheAutoApply}
                        onChange={(e) => updateClinicalPref('claheAutoApply', e.target.checked)}
                        className="w-4 h-4 accent-[#246BFD] cursor-pointer"
                      />
                    </div>

                    {clinicalPrefs.claheAutoApply && (
                      <div className="flex items-center gap-3 pt-1.5 pl-4 border-l-2 border-[#246BFD]/30">
                        <span className="text-xs text-[#637188] dark:text-[#95A0B1]">Clip Limit:</span>
                        <input
                          type="range"
                          min="1.0"
                          max="4.0"
                          step="0.5"
                          value={clinicalPrefs.claheClipLimit}
                          onChange={(e) => updateClinicalPref('claheClipLimit', Number(e.target.value))}
                          className="w-36 accent-[#246BFD] cursor-pointer"
                        />
                        <span className="text-xs font-semibold px-2 py-0.5 rounded bg-[#EBEFF4] dark:bg-[#202532] text-[#16233B] dark:text-[#EBEFF5]">
                          {clinicalPrefs.claheClipLimit.toFixed(1)}x
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Setting 4.4: Direct DICOM / Scan Ingestion */}
                  <div className="py-3.5 flex items-center justify-between">
                    <div>
                      <div className="font-medium text-[#16233B] dark:text-[#EBEFF5]">
                        In-Encounter Direct DICOM &amp; Scan Upload
                      </div>
                      <div className="text-xs text-[#637188] dark:text-[#95A0B1]">
                        Allows dragging and dropping raw DICOM (.dcm), JPEG, or PNG studies directly into patient charts.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={clinicalPrefs.directScanUpload}
                      onChange={(e) => updateClinicalPref('directScanUpload', e.target.checked)}
                      className="w-4 h-4 accent-[#246BFD] cursor-pointer"
                    />
                  </div>

                  {/* Setting 4.6: Multimodal AI Scan Chat & Heatmaps */}
                  <div className="py-3.5 flex items-center justify-between">
                    <div>
                      <div className="font-medium text-[#16233B] dark:text-[#EBEFF5]">
                        Multimodal Scan Chat &amp; Attention Heatmaps
                      </div>
                      <div className="text-xs text-[#637188] dark:text-[#95A0B1]">
                        Enables conversational Q&amp;A on ingested X-rays and overlays AI visual attention heatmaps.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={clinicalPrefs.scanChatEnabled}
                      onChange={(e) => updateClinicalPref('scanChatEnabled', e.target.checked)}
                      className="w-4 h-4 accent-[#246BFD] cursor-pointer"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* ═════════════════════════════════════════════════════════ */}
            {/* TAB 4: QUEUE & AVAILABILITY                              */}
            {/* ═════════════════════════════════════════════════════════ */}
            {!isReceptionist && !isAdmin && activeTab === 'queue' && (
              <div className="space-y-6 max-w-3xl">
                {/* Section A: Practice Duty & Availability Status */}
                <div className="space-y-4">
                  <div className="flex items-center gap-2 pb-2 border-b border-[#DCE2EA] dark:border-[#272C3A]">
                    <div className="w-7 h-7 rounded-full bg-[#E7EEFE] dark:bg-[#192643] text-[#154CC1] dark:text-[#88ACFC] flex items-center justify-center">
                      <Clock className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-[#16233B] dark:text-[#EBEFF5]">
                        Practice Duty &amp; Live Availability Status
                      </h3>
                      <p className="text-xs text-[#637188] dark:text-[#95A0B1]">
                        Controls your active presence across triage monitors and receptionist booking queues.
                      </p>
                    </div>
                  </div>

                  <div className="space-y-3">
                    <div className="text-xs text-[#637188] dark:text-[#95A0B1]">
                      Click to switch your current duty status immediately:
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      {[
                        { id: 'active', label: 'Active (In Clinic)', color: '#249E65', desc: 'Ready for patient check-in' },
                        { id: 'in_procedure', label: 'In Procedure / Rounds', color: '#EB8D0A', desc: 'Consultation paused' },
                        { id: 'on_break', label: 'On Break', color: '#D97706', desc: 'Temporary absence' },
                        { id: 'offline', label: 'Offline / Duty Ended', color: '#637188', desc: 'Duty ended' },
                      ].map((st) => {
                        const isSelected = currentStatus === st.id;
                        return (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() => handleStatusChange(st.id)}
                            className={`p-3 rounded-xl border text-left flex flex-col gap-1 transition-all cursor-pointer ${
                              isSelected
                                ? 'bg-white dark:bg-[#141924] border-[#246BFD] ring-2 ring-[#246BFD]/25 shadow-card'
                                : 'bg-[#F8FAFC] dark:bg-[#11151F] border-[#DCE2EA] dark:border-[#272C3A] hover:bg-white dark:hover:bg-[#141924]'
                            }`}
                          >
                            <div className="flex items-center justify-between">
                              <span
                                className="w-2.5 h-2.5 rounded-full"
                                style={{ backgroundColor: st.color }}
                              />
                              {isSelected && <Check className="w-3.5 h-3.5 text-[#246BFD]" />}
                            </div>
                            <span className="text-xs font-semibold text-[#16233B] dark:text-[#EBEFF5] mt-1">
                              {st.label}
                            </span>
                            <span className="text-[10px] text-[#637188] dark:text-[#95A0B1]">
                              {st.desc}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Section B: Patient Queue Routing & Triage */}
                <div className="space-y-4">
                  <div className="flex items-center gap-2 pb-2 border-b border-[#DCE2EA] dark:border-[#272C3A]">
                    <div className="w-7 h-7 rounded-full bg-[#E7EEFE] dark:bg-[#192643] text-[#154CC1] dark:text-[#88ACFC] flex items-center justify-center">
                      <Radio className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-[#16233B] dark:text-[#EBEFF5]">
                        Patient Queue Routing &amp; Triage Overrides
                      </h3>
                      <p className="text-xs text-[#637188] dark:text-[#95A0B1]">
                        Emergency bypass permissions and cross-department overflow routing.
                      </p>
                    </div>
                  </div>

                  <div className="divide-y divide-[#DCE2EA]/60 dark:divide-[#272C3A] text-sm">
                    {/* Setting 6.1: Emergency Priority Bypass */}
                    <div className="py-3 flex items-center justify-between">
                      <div>
                        <div className="font-medium text-[#16233B] dark:text-[#EBEFF5]">
                          Emergency Stat Queue Priority Bypass
                        </div>
                        <div className="text-xs text-[#637188] dark:text-[#95A0B1]">
                          Authorizes front desk and triage staff to insert critical walk-ins directly to #1 position.
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={queuePrefs.emergencyBypassPermitted}
                        onChange={(e) => updateQueuePref('emergencyBypassPermitted', e.target.checked)}
                        className="w-4 h-4 accent-[#246BFD] cursor-pointer"
                      />
                    </div>

                    {/* Setting 6.5: Cross-Doctor Patient Reassignment */}
                    <div className="py-3 flex items-center justify-between">
                      <div>
                        <div className="font-medium text-[#16233B] dark:text-[#EBEFF5]">
                          Accept Reassigned Overflow Patients
                        </div>
                        <div className="text-xs text-[#637188] dark:text-[#95A0B1]">
                          Allows administrators or triage staff to route waiting patients from busy peers to your room.
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={queuePrefs.acceptReassignedPatients}
                        onChange={(e) => updateQueuePref('acceptReassignedPatients', e.target.checked)}
                        className="w-4 h-4 accent-[#246BFD] cursor-pointer"
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* ═════════════════════════════════════════════════════════ */}
            {/* ALL ROLES TAB: ACCOUNT & DISPLAY                         */}
            {/* ═════════════════════════════════════════════════════════ */}
            {activeTab === 'account' && (
              <div className="space-y-6 max-w-3xl">
                {/* Section A: Profile & Medical Credentials */}
                <form onSubmit={handleSaveProfile} className="p-5 rounded-xl border border-[#DCE2EA] dark:border-[#272C3A] bg-white dark:bg-[#141924] shadow-xs space-y-4">
                  <div className="flex items-center justify-between pb-3 border-b border-[#DCE2EA] dark:border-[#272C3A]">
                    <div className="flex items-center gap-2">
                      <div className="w-7 h-7 rounded-full bg-[#E7EEFE] dark:bg-[#192643] text-[#154CC1] dark:text-[#88ACFC] flex items-center justify-center">
                        <User className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="text-sm font-semibold text-[#16233B] dark:text-[#EBEFF5]">
                          {isAdmin ? 'Administrator Profile & Credentials' : isReceptionist ? 'Personal Profile & Desk Station' : 'Personal Profile & Medical Credentials'}
                        </h3>
                        <p className="text-xs text-[#637188] dark:text-[#95A0B1]">
                          {isAdmin
                            ? 'Executive administrator credentials, institutional email, phone, and avatar.'
                            : isReceptionist
                            ? 'Reception desk workstation location, contact details, and avatar.'
                            : 'Council license number, consultation room, contact details, and avatar.'}
                        </p>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={isSavingProfile}
                      style={{ backgroundColor: activeTheme?.primary || '#1D3463' }}
                      className="px-3 py-1.5 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-50 hover:opacity-90 transition-opacity"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{isSavingProfile ? 'Saving' : 'Save'}</span>
                    </button>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-5 items-start">
                    {/* Avatar Preview */}
                    <div className="flex flex-col items-center gap-2 shrink-0">
                      <div className="w-20 h-20 rounded-full border-2 border-[#DCE2EA] dark:border-[#272C3A] overflow-hidden bg-[#E7EEFE] dark:bg-[#192643] flex items-center justify-center text-lg font-bold text-[#154CC1] dark:text-[#88ACFC] shadow-inner">
                        {profileForm.avatar_url ? (
                          <img
                            src={profileForm.avatar_url}
                            alt="Avatar"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <span>{doctorInitials}</span>
                        )}
                      </div>
                      <label htmlFor="settings-avatar-upload" className="text-xs text-[#246BFD] hover:underline cursor-pointer font-medium" aria-label="Upload avatar">
                        <Upload className="h-4 w-4" />
                        <input
                          id="settings-avatar-upload"
                          name="avatar"
                          type="file"
                          accept="image/*"
                          onChange={handleAvatarUpload}
                          className="hidden"
                        />
                      </label>
                      {profileForm.avatar_url && (
                        <button
                          type="button"
                          onClick={() => setProfileForm((p) => ({ ...p, avatar_url: '' }))}
                          className="text-[11px] text-[#E13333] hover:underline cursor-pointer"
                        >
                          Remove
                        </button>
                      )}
                    </div>

                    {/* Inputs Grid */}
                    <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs w-full">
                      <div>
                        <label htmlFor="settings-full-name" className="block text-[#637188] dark:text-[#95A0B1] mb-1 font-medium">
                          Full Name with Title
                        </label>
                        <input
                          id="settings-full-name"
                          name="full_name"
                          type="text"
                          value={profileForm.full_name}
                          onChange={(e) => handleProfileChange('full_name', e.target.value)}
                          className="w-full px-3 py-1.5 rounded-lg border border-[#DCE2EA] dark:border-[#272C3A] bg-white dark:bg-[#141924] text-[#16233B] dark:text-[#EBEFF5]"
                        />
                      </div>

                      <div>
                        <label htmlFor="settings-email" className="block text-[#637188] dark:text-[#95A0B1] mb-1 font-medium">
                          Email Address
                        </label>
                        <input
                          id="settings-email"
                          name="email"
                          type="email"
                          value={profileForm.email}
                          onChange={(e) => handleProfileChange('email', e.target.value)}
                          className="w-full px-3 py-1.5 rounded-lg border border-[#DCE2EA] dark:border-[#272C3A] bg-white dark:bg-[#141924] text-[#16233B] dark:text-[#EBEFF5]"
                        />
                      </div>

                      <div>
                        <label htmlFor="settings-contact-phone" className="block text-[#637188] dark:text-[#95A0B1] mb-1 font-medium">
                          Contact Phone / Intercom
                        </label>
                        <input
                          id="settings-contact-phone"
                          name="contact_phone"
                          type="text"
                          value={profileForm.contact_phone}
                          onChange={(e) => handleProfileChange('contact_phone', e.target.value)}
                          className="w-full px-3 py-1.5 rounded-lg border border-[#DCE2EA] dark:border-[#272C3A] bg-white dark:bg-[#141924] text-[#16233B] dark:text-[#EBEFF5]"
                        />
                      </div>

                      <div>
                        <label htmlFor="settings-consultation-room" className="block text-[#637188] dark:text-[#95A0B1] mb-1 font-medium">
                          {isReceptionist ? 'Reception Desk / Workstation' : 'Consultation Room / Office'}
                        </label>
                        <input
                          id="settings-consultation-room"
                          name="consultation_room"
                          type="text"
                          value={profileForm.consultation_room}
                          onChange={(e) => handleProfileChange('consultation_room', e.target.value)}
                          placeholder={isReceptionist ? 'e.g. Desk 01 - Main Lobby' : 'e.g. Room 104 - OPD'}
                          className="w-full px-3 py-1.5 rounded-lg border border-[#DCE2EA] dark:border-[#272C3A] bg-white dark:bg-[#141924] text-[#16233B] dark:text-[#EBEFF5]"
                        />
                      </div>

                      {!isReceptionist && (
                        <div className="sm:col-span-2">
                          <label className="block text-[#637188] dark:text-[#95A0B1] mb-1 font-medium">
                            State Medical Council Registration No.
                          </label>
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={profileForm.license_number}
                              onChange={(e) => handleProfileChange('license_number', e.target.value)}
                              placeholder="e.g. SMC-2019-948201"
                              className="flex-1 px-3 py-1.5 rounded-lg border border-[#DCE2EA] dark:border-[#272C3A] bg-white dark:bg-[#141924] text-[#16233B] dark:text-[#EBEFF5]"
                            />
                            <span className="px-2 py-1 rounded bg-[#E3F7ED] dark:bg-[#153225] text-[#147145] dark:text-[#85E0B3] text-[11px] font-semibold flex items-center gap-1 shrink-0">
                              <Check className="w-3 h-3" /> Verified
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </form>

                {/* Section B: Display & Dark Mode Ergonomics */}
                <div className="p-5 rounded-xl border border-[#DCE2EA] dark:border-[#272C3A] bg-white dark:bg-[#141924] shadow-xs space-y-4">
                  <div className="flex items-center gap-2 pb-3 border-b border-[#DCE2EA] dark:border-[#272C3A]">
                    <div className="w-7 h-7 rounded-full bg-[#E7EEFE] dark:bg-[#192643] text-[#154CC1] dark:text-[#88ACFC] flex items-center justify-center">
                      <Palette className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-[#16233B] dark:text-[#EBEFF5]">
                        Display, Ergonomics &amp; Dark Mode
                      </h3>
                      <p className="text-xs text-[#637188] dark:text-[#95A0B1]">
                        Visual styling, dark diagnostic reading mode, and monitor text scaling.
                      </p>
                    </div>
                  </div>

                  <div className="divide-y divide-[#DCE2EA]/60 dark:divide-[#272C3A] text-sm">
                    {/* Setting 11.1: Color Theme Palette */}
                    <div className="py-3 space-y-2">
                      <div className="font-medium text-[#16233B] dark:text-[#EBEFF5]">
                        Primary Clinical Theme Palette
                      </div>
                      <div className="flex flex-wrap gap-2.5 pt-1">
                        {CLINICAL_THEME_SWATCHES.map((swatch) => {
                          const isSelected = themeId === swatch.id;
                          return (
                            <button
                              key={swatch.id}
                              type="button"
                              onClick={() => {
                                setThemeId(swatch.id);
                                showToast(`Theme updated to ${swatch.name}.`);
                              }}
                              className={`flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs font-medium transition-all cursor-pointer ${
                                isSelected
                                  ? 'border-[#1D3463] dark:border-[#4C80F0] ring-2 ring-[#246BFD]/30 bg-white dark:bg-[#141924] shadow-xs'
                                  : 'border-[#DCE2EA] dark:border-[#272C3A] bg-[#F8FAFC] dark:bg-[#11151F] hover:bg-white dark:hover:bg-[#141924]'
                              }`}
                            >
                              <span
                                className="w-3.5 h-3.5 rounded-full shrink-0"
                                style={{ backgroundColor: swatch.hex }}
                              />
                              <span className="text-[#16233B] dark:text-[#EBEFF5]">{swatch.name}</span>
                              {isSelected && <Check className="w-3 h-3 text-[#246BFD]" />}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Setting 11.2: Dark Diagnostic Mode */}
                    <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <div className="font-medium text-[#16233B] dark:text-[#EBEFF5]">
                          Dark Diagnostic Mode
                        </div>
                        <div className="text-xs text-[#637188] dark:text-[#95A0B1]">
                          Optimized for low-light radiology reading rooms and reduced glare.
                        </div>
                      </div>
                      <div className="flex items-center gap-1 bg-[#EBEFF4] dark:bg-[#202532] p-1 rounded-lg">
                        <button
                          type="button"
                          onClick={() => {
                            if (isDarkMode) toggleDarkMode();
                            showToast('Light mode active.');
                          }}
                          className={`flex items-center gap-1.5 px-3 py-1 text-xs rounded-md font-medium transition-colors cursor-pointer ${
                            !isDarkMode
                              ? 'bg-white text-[#16233B] shadow-xs'
                              : 'text-[#637188] hover:text-[#16233B]'
                          }`}
                        >
                          <Sun className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (!isDarkMode) toggleDarkMode();
                            showToast('Dark Diagnostic mode active.');
                          }}
                          className={`flex items-center gap-1.5 px-3 py-1 text-xs rounded-md font-medium transition-colors cursor-pointer ${
                            isDarkMode
                              ? 'bg-[#141924] text-[#EBEFF5] shadow-xs'
                              : 'text-[#95A0B1] hover:text-gray-600'
                          }`}
                        >
                          <Moon className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Setting 11.3: UI Density & Font Scaling */}
                    <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <div className="font-medium text-[#16233B] dark:text-[#EBEFF5]">
                          UI Density &amp; Text Scaling
                        </div>
                        <div className="text-xs text-[#637188] dark:text-[#95A0B1]">
                          Adjust element sizing for high-resolution monitors or touch tablets.
                        </div>
                      </div>
                      <div className="flex items-center gap-1 bg-[#EBEFF4] dark:bg-[#202532] p-1 rounded-lg">
                        {[
                          { id: 'compact', label: 'Compact' },
                          { id: 'comfortable', label: 'Comfortable' },
                          { id: 'large', label: 'Large' },
                        ].map((d) => (
                          <button
                            key={d.id}
                            type="button"
                            onClick={() => handleDensityChange(d.id)}
                            className={`px-2.5 py-1 text-xs rounded-md font-medium transition-colors cursor-pointer ${
                              uiDensity === d.id
                                ? 'bg-white dark:bg-[#141924] text-[#16233B] dark:text-[#EBEFF5] shadow-xs'
                                : 'text-[#637188] dark:text-[#95A0B1] hover:text-[#16233B]'
                            }`}
                          >
                            {d.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Section C: Account Security */}
                <form onSubmit={handlePasswordSubmit} className="p-5 rounded-xl border border-[#DCE2EA] dark:border-[#272C3A] bg-white dark:bg-[#141924] shadow-xs space-y-4">
                  <div className="flex items-center justify-between pb-3 border-b border-[#DCE2EA] dark:border-[#272C3A]">
                    <div className="flex items-center gap-2">
                      <div className="w-7 h-7 rounded-full bg-[#E7EEFE] dark:bg-[#192643] text-[#154CC1] dark:text-[#88ACFC] flex items-center justify-center">
                        <Lock className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="text-sm font-semibold text-[#16233B] dark:text-[#EBEFF5]">
                          Account Security &amp; Password Change
                        </h3>
                        <p className="text-xs text-[#637188] dark:text-[#95A0B1]">
                          Self-service password update with bcrypt cryptographic hashing.
                        </p>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={isUpdatingPassword}
                      style={{ backgroundColor: activeTheme?.primary || '#1D3463' }}
                      className="px-3 py-1.5 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-50 hover:opacity-90 transition-opacity"
                    >
                      <span>{isUpdatingPassword ? 'Saving' : 'Save'}</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs max-w-lg">
                    <div>
                      <label htmlFor="settings-new-password" className="block text-[#637188] dark:text-[#95A0B1] mb-1 font-medium">
                        New Password (min. 6 characters)
                      </label>
                      <div className="relative">
                        <input
                          id="settings-new-password"
                          name="newPassword"
                          autoComplete="new-password"
                          type={showPassword ? 'text' : 'password'}
                          value={passwordForm.newPassword}
                          onChange={(e) =>
                            setPasswordForm((p) => ({ ...p, newPassword: e.target.value }))
                          }
                          className="w-full px-3 py-1.5 pr-8 rounded-lg border border-[#DCE2EA] dark:border-[#272C3A] bg-white dark:bg-[#141924] text-[#16233B] dark:text-[#EBEFF5]"
                        />
                        <button
                          type="button"
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          onClick={() => setShowPassword(!showPassword)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#637188] hover:text-[#16233B]"
                        >
                          {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label htmlFor="settings-confirm-password" className="block text-[#637188] dark:text-[#95A0B1] mb-1 font-medium">
                        Confirm New Password
                      </label>
                      <input
                        id="settings-confirm-password"
                        name="confirmPassword"
                        autoComplete="new-password"
                        type={showPassword ? 'text' : 'password'}
                        value={passwordForm.confirmPassword}
                        onChange={(e) =>
                          setPasswordForm((p) => ({ ...p, confirmPassword: e.target.value }))
                        }
                        className="w-full px-3 py-1.5 rounded-lg border border-[#DCE2EA] dark:border-[#272C3A] bg-white dark:bg-[#141924] text-[#16233B] dark:text-[#EBEFF5]"
                      />
                    </div>
                  </div>
                </form>
              </div>
            )}
          </div>
        </div>
      </motion.div>
    </div>
  );
}
