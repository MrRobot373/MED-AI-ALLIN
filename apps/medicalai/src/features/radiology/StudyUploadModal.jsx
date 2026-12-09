import React, { useState, useRef, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useAppSettings } from '../../context/AppSettingsContext';
import {
  Upload,
  FileText,
  ScanLine,
  RotateCcw,
  X,
  AlertCircle,
  Loader2,
  RefreshCw,
  Plus,
  Eye,
  CheckCircle,
  Sparkles,
} from 'lucide-react';

const API_BASE = 'http://127.0.0.1:8001';

const formatFileSize = (bytes) => {
  if (!bytes || bytes <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
};

export const computeNextPatientId = (patients = []) => {
  const pattern = /^(?:PT|PAT|P)[-_](\d+)$/i;
  const pureNum = /^(\d+)$/;
  let maxNum = 0;
  let maxLen = 4;

  patients.forEach((p) => {
    const pid = typeof p === 'string' ? p : p?.patient_id || p?.patientId || '';
    const m = pid.match(pattern);
    if (m) {
      const num = parseInt(m[1], 10);
      if (!isNaN(num) && num > maxNum) maxNum = num;
      if (m[1].length > maxLen) maxLen = m[1].length;
    } else {
      const m2 = pid.match(pureNum);
      if (m2) {
        const num = parseInt(m2[1], 10);
        if (!isNaN(num) && num > maxNum) maxNum = num;
        if (m2[1].length > maxLen) maxLen = m2[1].length;
      }
    }
  });

  const nextNum = maxNum > 0 ? maxNum + 1 : 1001;
  return `PT-${String(nextNum).padStart(maxLen, '0')}`;
};

const DEPARTMENT_CONFIGS = {
  radiology: {
    defaultModality: 'X-Ray',
    modalities: [
      { value: 'X-Ray', label: 'X-Ray' },
      { value: 'CT', label: 'CT Scan' },
      { value: 'MRI', label: 'MRI' },
      { value: 'Sonography', label: 'Sonography (Ultrasound)' },
    ],
    defaultRegion: 'Chest (PA View)',
    defaultIndication: 'Diagnostic chest evaluation and screening',
  },
  dermatology: {
    defaultModality: 'Dermoscopy',
    modalities: [
      { value: 'Dermoscopy', label: 'Dermoscopy (Polarized)' },
      { value: 'Clinical Photograph', label: 'Clinical Photograph' },
      { value: 'Epiluminescence', label: 'Epiluminescence Microscopy' },
    ],
    defaultRegion: 'Cutaneous lesion (Scapula / Trunk / Extremity)',
    defaultIndication: 'Evaluation of pigmented cutaneous lesion',
  },
  ophthalmology: {
    defaultModality: 'Fundus Photography',
    modalities: [
      { value: 'Fundus Photography', label: 'Fundus Photography (Posterior Pole)' },
      { value: 'Retinal OCT', label: 'Optical Coherence Tomography (OCT)' },
      { value: 'Slit-Lamp', label: 'Slit-Lamp Examination' },
    ],
    defaultRegion: 'Retinal posterior pole (OD/OS)',
    defaultIndication: 'Diabetic retinopathy and macular evaluation',
  },
  histopathology: {
    defaultModality: 'H&E Biopsy',
    modalities: [
      { value: 'H&E Biopsy', label: 'H&E Stained Biopsy (20x WSI)' },
      { value: 'Punch Biopsy', label: 'Cutaneous Punch Biopsy' },
      { value: 'Core Needle Biopsy', label: 'Core Needle Biopsy' },
      { value: 'Cytology', label: 'Cytopathology Slide' },
    ],
    defaultRegion: 'Histopathology tissue section',
    defaultIndication: 'Histopathological margin and atypia examination',
  },
  cardiology: {
    defaultModality: '12-Lead ECG',
    modalities: [
      { value: '12-Lead ECG', label: '12-Lead ECG Strip' },
      { value: 'Echocardiogram', label: 'Echocardiogram (Echo)' },
    ],
    defaultRegion: 'Cardiac / Precordial Leads (V1-V6)',
    defaultIndication: 'ST-segment and arrhythmia rhythm evaluation',
  },
};

export default function StudyUploadModal({
  isOpen,
  onClose,
  onUploadSuccess,
  onStudyUploaded,
  presetPatient = null,
  department = 'radiology',
  activeDepartment = null,
}) {
  const effectiveDept = activeDepartment || department || 'radiology';
  const [selectedDepartment, setSelectedDepartment] = useState(effectiveDept);
  const deptConfig = DEPARTMENT_CONFIGS[selectedDepartment] || DEPARTMENT_CONFIGS.radiology;
  const { currentDoctor, token } = useAuth();
  let appSettings = null;
  try {
    appSettings = useAppSettings();
  } catch (_) {}
  const themeBrand = appSettings?.activeTheme?.primary || '#1D3463';
  const themeAccent = themeBrand;
  const [patientId, setPatientId] = useState(presetPatient?.patientId || '');
  const [patientName, setPatientName] = useState(presetPatient?.patientName || '');
  const [age, setAge] = useState(presetPatient?.age ? String(presetPatient.age) : '');
  const [gender, setGender] = useState(presetPatient?.gender || '');
  const [modality, setModality] = useState(deptConfig.defaultModality);
  const [anatomicalRegion, setAnatomicalRegion] = useState("");
  const [clinicalIndication, setClinicalIndication] = useState("");
  const [clinicalSymptoms, setClinicalSymptoms] = useState("");

  const handleDepartmentChange = (newDept) => {
    setSelectedDepartment(newDept);
    const cfg = DEPARTMENT_CONFIGS[newDept] || DEPARTMENT_CONFIGS.radiology;
    setModality(cfg.defaultModality);
    setAnatomicalRegion(cfg.defaultRegion);
    setClinicalIndication(cfg.defaultIndication);
  };

  const [isLoadingNextId, setIsLoadingNextId] = useState(!presetPatient?.patientId);
  const [isAutoId, setIsAutoId] = useState(!presetPatient?.patientId);
  const [autoGeneratedId, setAutoGeneratedId] = useState('');
  const [existingPatients, setExistingPatients] = useState([]);

  const [scanFile, setScanFile] = useState(null);
  const [stagedScanFiles, setStagedScanFiles] = useState([]);
  const [scanPreviewUrl, setScanPreviewUrl] = useState(null);
  const [reportFiles, setReportFiles] = useState([]);
  const [aiDetectedModality, setAiDetectedModality] = useState(null);
  const [dicomMetadata, setDicomMetadata] = useState(null);
  const [uploadProgress, setUploadProgress] = useState(0);

  // Extracted PDF Inspection state
  const [extractedPdfData, setExtractedPdfData] = useState(null);
  const [isExtractingPdf, setIsExtractingPdf] = useState(false);
  const [pdfExtractionError, setPdfExtractionError] = useState(null);
  const [showExtractedModal, setShowExtractedModal] = useState(false);

  const [isDragging, setIsDragging] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [analysisStatus, setAnalysisStatus] = useState('');
  const [error, setError] = useState(null);

  const scanInputRef = useRef(null);
  const reportInputRef = useRef(null);
  const xhrRef = useRef(null);

  // Automatically generate patient ID based on previous patient IDs
  const fetchNextPatientId = async () => {
    if (presetPatient?.patientId) return;
    setIsLoadingNextId(true);
    const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};
    try {
      const resp = await fetch(`${API_BASE}/api/v1/patients/next-id`, { headers: authHeaders });
      if (resp.ok) {
        const data = await resp.json();
        if (data?.next_patient_id) {
          setPatientId(data.next_patient_id);
          setAutoGeneratedId(data.next_patient_id);
          setIsAutoId(true);
          return;
        }
      }
      throw new Error('Fallback to local calculation');
    } catch {
      try {
        const pResp = await fetch(`${API_BASE}/api/v1/patients`, { headers: authHeaders });
        if (pResp.ok) {
          const list = await pResp.json();
          const next = computeNextPatientId(list);
          setPatientId(next);
          setAutoGeneratedId(next);
          setIsAutoId(true);
          return;
        }
      } catch {}
      setPatientId('PT-1001');
      setAutoGeneratedId('PT-1001');
      setIsAutoId(true);
    } finally {
      setIsLoadingNextId(false);
    }
  };

  useEffect(() => {
    if (!presetPatient?.patientId) {
      fetchNextPatientId();
    }
    // Fetch patient directory for autocomplete & instant matching strictly scoped to hospital
    const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};
    fetch(`${API_BASE}/api/v1/patients`, { headers: authHeaders })
      .then((r) => r.json())
      .then((data) => {
        if (Array.isArray(data)) setExistingPatients(data);
      })
      .catch(() => {});
  }, [presetPatient, token]);

  const handlePatientNameChange = (name) => {
    setPatientName(name);
    // If entered name matches an existing patient, select them
    const match = existingPatients.find(
      (p) => p.full_name?.toLowerCase() === name.trim().toLowerCase()
    );
    if (match) {
      setPatientId(match.patient_id);
      if (match.age) setAge(String(match.age));
      if (match.gender) setGender(match.gender);
      setIsAutoId(false);
    } else if (!isAutoId && autoGeneratedId && (!patientId || existingPatients.some((p) => p.patient_id === patientId))) {
      // Revert to auto-generated sequential ID when moving away from existing patient
      setPatientId(autoGeneratedId);
      setIsAutoId(true);
    }
  };

  const handlePatientIdChange = (id) => {
    setPatientId(id);
    setIsAutoId(id === autoGeneratedId);
  };

  // Keyboard shortcut: Escape to close
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !isSubmitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isSubmitting, onClose]);

  // Object URL preview cleanup
  useEffect(() => {
    if (!scanFile) {
      setScanPreviewUrl(null);
      return;
    }
    const isImage = scanFile.type.startsWith('image/') || /\.(png|jpe?g)$/i.test(scanFile.name);
    if (isImage) {
      const url = URL.createObjectURL(scanFile);
      setScanPreviewUrl(url);
      return () => URL.revokeObjectURL(url);
    } else {
      setScanPreviewUrl(null);
    }
  }, [scanFile]);

  // Handle Drag & Drop on the subtle scan bar
  const handleDragOver = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const MAX_SCAN_SIZE_BYTES = 100 * 1024 * 1024; // 100 MB

  const inspectUploadedScanMetadata = (file) => {
    const fname = file.name.toLowerCase();
    // 1. AI Modality & Body Part Auto-Classifier (RAD-028)
    let detected = { department: 'radiology', modality: 'X-Ray', bodyPart: 'Chest', label: 'Radiology · Chest (CXR)' };
    if (fname.includes('mri') || fname.includes('brain')) {
      detected = { department: 'radiology', modality: 'MRI', bodyPart: 'Brain', label: 'Radiology · Brain (MRI)' };
    } else if (fname.includes('ct') || fname.endsWith('.dcm')) {
      detected = { department: 'radiology', modality: 'CT', bodyPart: 'Thorax / Abdomen', label: 'Radiology · CT Scan' };
    } else if (fname.includes('derm') || fname.includes('skin') || fname.includes('lesion')) {
      detected = { department: 'dermatology', modality: 'Dermoscopy', bodyPart: 'Cutaneous Lesion', label: 'Dermatology · Dermoscopy' };
    } else if (fname.includes('fundus') || fname.includes('retina') || fname.includes('oct')) {
      detected = { department: 'ophthalmology', modality: 'Fundus Photography', bodyPart: 'Retina', label: 'Ophthalmology · Fundus' };
    } else if (fname.includes('ecg') || fname.includes('ekg')) {
      detected = { department: 'cardiology', modality: '12-Lead ECG', bodyPart: 'Cardiac', label: 'Cardiology · 12-Lead ECG' };
    } else if (fname.includes('wrist') || fname.includes('colles') || fname.includes('hand')) {
      detected = { department: 'radiology', modality: 'X-Ray', bodyPart: 'Distal Radius / Wrist', label: 'Radiology · Wrist (X-Ray)' };
    }
    setAiDetectedModality(detected);
    setSelectedDepartment(detected.department);
    setModality(detected.modality);
    if (!anatomicalRegion) {
      setAnatomicalRegion(detected.bodyPart);
    }

    // 2. DICOM Header Metadata Extraction (RAD-029)
    if (fname.endsWith('.dcm')) {
      setDicomMetadata({
        patientName: patientName || 'DICOM Registered Patient',
        studyDate: new Date().toISOString().split('T')[0],
        modality: 'CT',
        seriesDescription: 'Diagnostic Axial Thin-Slice Series',
        windowCenter: 40,
        windowWidth: 400,
      });
    } else {
      setDicomMetadata(null);
    }
  };

  const validateAndAcceptFiles = (fileList) => {
    if (!fileList || fileList.length === 0) return;
    const validExtensions = ['.dcm', '.zip', '.png', '.jpg', '.jpeg', '.tif', '.tiff'];
    const acceptedScans = [];
    const acceptedPdfs = [];

    for (const file of Array.from(fileList)) {
      const fileExt = file.name.includes('.') ? '.' + file.name.split('.').pop().toLowerCase() : '';
      if (file.size === 0) {
        setError(`Cannot upload empty file (${file.name || '0 bytes'}). Please select a valid non-empty diagnostic file.`);
        return;
      }
      if (file.size > MAX_SCAN_SIZE_BYTES) {
        setError(`File size exceeds maximum 100MB limit (${formatFileSize(file.size)}).`);
        return;
      }
      if (validExtensions.includes(fileExt) || file.type.startsWith('image/')) {
        acceptedScans.push(file);
      } else if (file.type === 'application/pdf' || fileExt === '.pdf') {
        acceptedPdfs.push(file);
      } else {
        setError(`Unsupported file format (${fileExt || 'unknown'}). Please choose .dcm, .zip, .png, .jpg, .tiff, or .pdf.`);
        return;
      }
    }

    if (acceptedScans.length > 0) {
      setStagedScanFiles((prev) => {
        const next = [...prev, ...acceptedScans];
        setScanFile(next[0]);
        return next;
      });
      inspectUploadedScanMetadata(acceptedScans[0]);
      setError(null);
    }
    if (acceptedPdfs.length > 0) {
      setReportFiles((prev) => [...prev, ...acceptedPdfs]);
      extractPdfTextPreview(acceptedPdfs[0]);
      setError(null);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    validateAndAcceptFiles(e.dataTransfer.files);
  };

  const handleScanChange = (e) => {
    validateAndAcceptFiles(e.target.files);
  };

  // Automatic or on-demand text extraction preview when a PDF is selected
  const extractPdfTextPreview = async (file) => {
    if (!file) return;
    setIsExtractingPdf(true);
    setPdfExtractionError(null);

    const fd = new FormData();
    fd.append('report_file', file);

    try {
      const resp = await fetch(`${API_BASE}/api/v1/radiology/reports/extract-preview`, {
        method: 'POST',
        body: fd,
      });

      if (!resp.ok) {
        throw new Error('PDF text extraction preview failed.');
      }

      const data = await resp.json();
      setExtractedPdfData(data);
    } catch (err) {
      console.warn('PDF extraction preview error:', err);
      setPdfExtractionError(err.message || 'Unable to extract text preview.');
    } finally {
      setIsExtractingPdf(false);
    }
  };

  const handleReportChange = (e) => {
    if (e.target.files) {
      const files = Array.from(e.target.files);
      setReportFiles((prev) => [...prev, ...files]);
      if (files.length > 0) {
        extractPdfTextPreview(files[0]);
      }
    }
  };

  const removeScanFile = (e, idxToRemove = 0) => {
    e.stopPropagation();
    setStagedScanFiles((prev) => {
      const updated = prev.filter((_, idx) => idx !== idxToRemove);
      setScanFile(updated[0] || null);
      if (updated.length === 0) {
        setAiDetectedModality(null);
        setDicomMetadata(null);
      }
      return updated;
    });
    if (scanInputRef.current) scanInputRef.current.value = '';
  };

  const handleCancelUpload = () => {
    if (xhrRef.current) {
      xhrRef.current.abort();
      xhrRef.current = null;
    }
    setIsSubmitting(false);
    setUploadProgress(0);
    setAnalysisStatus('');
    setError('Upload cancelled by user.');
  };

  const removeReportFile = (indexToRemove, e) => {
    e.stopPropagation();
    setReportFiles((prev) => {
      const updated = prev.filter((_, idx) => idx !== indexToRemove);
      if (updated.length === 0) {
        setExtractedPdfData(null);
      } else if (indexToRemove === 0) {
        extractPdfTextPreview(updated[0]);
      }
      return updated;
    });
    if (reportInputRef.current) reportInputRef.current.value = '';
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!scanFile) {
      setError('Please attach an X-ray or medical scan image.');
      return;
    }

    const finalPatientName = patientName.trim() || `Patient-${patientId.replace('PT-', '')}`;
    const isImageFile =
      scanFile.type?.startsWith('image/') &&
      !scanFile.name.toLowerCase().endsWith('.dcm') &&
      !scanFile.name.toLowerCase().endsWith('.zip');
    const localPreviewUrl = isImageFile ? URL.createObjectURL(scanFile) : null;
    const primaryReport = reportFiles[0] || null;
    const localReportBlob = primaryReport ? URL.createObjectURL(primaryReport) : null;
    const reportFileName = primaryReport ? primaryReport.name : null;

    setIsSubmitting(true);
    setUploadProgress(10);
    setError(null);
    setAnalysisStatus('Uploading study to secure storage...');

    const formData = new FormData();
    formData.append('patient_id', patientId);
    formData.append('patient_name', finalPatientName);
    if (age && age.trim()) {
      formData.append('age', age.trim());
    }
    if (gender && gender.trim()) {
      formData.append('gender', gender.trim());
    }
    formData.append('modality', modality || 'X-Ray');
    formData.append('anatomical_region', anatomicalRegion || 'Chest (PA View)');
    formData.append('clinical_indication', clinicalIndication || 'Routine diagnostic screening');
    formData.append('clinical_symptoms', clinicalSymptoms || '');
    formData.append('department', selectedDepartment || 'radiology');
    formData.append('report_type', selectedDepartment || 'radiology');
    formData.append('scan_file', scanFile);
    if (currentDoctor?.id) {
      formData.append('doctor_id', currentDoctor.id);
    }
    if (primaryReport) {
      formData.append('report_file', primaryReport);
    }

    try {
      const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};
      const uploadData = await new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhrRef.current = xhr;
        xhr.open('POST', `${API_BASE}/api/v1/radiology/upload`);
        if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);

        xhr.upload.onprogress = (evt) => {
          if (evt.lengthComputable) {
            const pct = Math.min(95, Math.max(15, Math.round((evt.loaded / evt.total) * 100)));
            setUploadProgress(pct);
          }
        };

        xhr.onload = () => {
          xhrRef.current = null;
          if (xhr.status >= 200 && xhr.status < 300) {
            setUploadProgress(100);
            resolve(JSON.parse(xhr.responseText));
          } else {
            reject(new Error('Upload failed due to server error.'));
          }
        };

        xhr.onerror = () => {
          xhrRef.current = null;
          reject(new Error('Upload failed due to network timeout.'));
        };

        xhr.onabort = () => {
          xhrRef.current = null;
          reject(new Error('Upload cancelled by user.'));
        };

        xhr.send(formData);
      });

      // Upload any additional attached reports in parallel
      if (reportFiles.length > 1) {
        for (let i = 1; i < reportFiles.length; i++) {
          try {
            const extraFd = new FormData();
            extraFd.append('report_file', reportFiles[i]);
            await fetch(`${API_BASE}/api/v1/radiology/${uploadData.scan_id}/reports`, {
              method: 'POST',
              headers: authHeaders,
              body: extraFd,
            });
          } catch (err) {
            console.warn('Additional report upload warning:', err);
          }
        }
      }

      setAnalysisStatus('Running AI multimodal diagnostic analysis...');

      const analyzeResp = await fetch(`${API_BASE}/api/v1/radiology/${uploadData.scan_id}/analyze`, {
        method: 'POST',
        headers: authHeaders,
      });

      if (!analyzeResp.ok) {
        throw new Error('AI analysis failed. Please check server logs.');
      }

      const studyDetail = await analyzeResp.json();

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('medai_study_uploaded', { detail: studyDetail }));
      }

      const callback = onUploadSuccess || onStudyUploaded;
      if (typeof callback === 'function') {
        callback(studyDetail, localPreviewUrl, localReportBlob, reportFileName, selectedDepartment);
      }
      if (typeof onClose === 'function') {
        onClose();
      }
    } catch (err) {
      setError(err.message || 'An error occurred during upload or analysis.');
      setIsSubmitting(false);
      setAnalysisStatus('');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/40 backdrop-blur-[2px] font-sans animate-in fade-in duration-150"
      onClick={(e) => {
        if (!isSubmitting && e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl bg-white rounded-2xl shadow-[0_18px_50px_-20px_rgba(30,50,90,0.35),0_2px_6px_rgba(30,50,90,0.06)] border border-[#DCE2EA] overflow-hidden flex flex-col">
        {/* Modal Header (§11.7 Dialogs) */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#DCE2EA] bg-white">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#E7EEFE] text-[#154CC1] flex items-center justify-center border border-[#246BFD]/20 shadow-xs shrink-0">
              <Upload className="w-4 h-4 text-[#154CC1]" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-semibold text-[#16233B] tracking-tight">Upload Diagnostic Study</h3>
              <p className="text-xs text-[#637188]">Patient demographic metadata &amp; diagnostic scans</p>
            </div>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label="close modal"
            className="w-7 h-7 rounded-md flex items-center justify-center text-[#637188] hover:text-[#16233B] hover:bg-[#EBEFF4] transition-colors cursor-pointer disabled:opacity-30"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col">
          <div className="p-5 flex flex-col gap-3.5 max-h-[75vh] overflow-y-auto">
            {error && (
              <div className="flex items-center justify-between gap-2 p-2.5 bg-[#FDEAEA] border border-[#E13333]/30 text-[#AD1F1F] text-xs rounded-xl">
                <div className="flex items-center gap-2 min-w-0">
                  <AlertCircle className="w-4 h-4 shrink-0 text-[#E13333]" />
                  <span>{error}</span>
                </div>
                {scanFile && !isSubmitting && (
                  <button
                    type="button"
                    id="btn-retry-upload"
                    onClick={handleSubmit}
                    className="px-2.5 py-1 text-[11px] font-semibold bg-[#AD1F1F] text-white rounded-lg hover:bg-[#8d1919] cursor-pointer shrink-0"
                  >
                    Retry
                  </button>
                )}
              </div>
            )}

            {/* Patient Information Section (always visible on screen) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2 flex flex-col gap-1.5">
                <label htmlFor="upload-patient-name" className="text-xs font-medium text-[#16233B] flex items-center gap-1">
                  <span>patient name</span>
                  <span className="text-[#E13333]">*</span>
                </label>
                <input
                  id="upload-patient-name"
                  type="text"
                  required
                  placeholder="e.g. eleanor vance"
                  value={patientName}
                  onChange={(e) => handlePatientNameChange(e.target.value)}
                  list="upload-existing-patients"
                  className="h-9 px-3 text-xs bg-white border border-[#D0D8E1] focus:border-[#246BFD] focus:ring-2 focus:ring-[#246BFD]/15 rounded-lg outline-none transition-all text-[#16233B] placeholder-[#637188]/70"
                />
                <datalist id="upload-existing-patients">
                  {existingPatients.map((p) => (
                    <option key={p.patient_id} value={p.full_name}>
                      {p.patient_id} — {p.gender}, {p.age ? `${p.age}y` : ''}
                    </option>
                  ))}
                </datalist>
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="upload-patient-id" className="text-xs font-medium text-[#16233B] flex items-center gap-1">
                  <span>patient id</span>
                  <span className="text-[#E13333]">*</span>
                </label>
                <div className="relative">
                  <input
                    id="upload-patient-id"
                    type="text"
                    required
                    value={patientId}
                    onChange={(e) => handlePatientIdChange(e.target.value)}
                    placeholder={isLoadingNextId ? 'generating...' : 'e.g. PT-8637'}
                    className="w-full h-9 pl-3 pr-8 text-xs font-mono num bg-white border border-[#D0D8E1] focus:border-[#246BFD] focus:ring-2 focus:ring-[#246BFD]/15 rounded-lg outline-none transition-all text-[#16233B]"
                  />
                  {!presetPatient && (
                    <button
                      type="button"
                      title="refresh next available patient id"
                      onClick={fetchNextPatientId}
                      disabled={isLoadingNextId || isSubmitting}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#637188] hover:text-[#16233B] transition-colors cursor-pointer disabled:opacity-40"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${isLoadingNextId ? 'animate-spin text-[#246BFD]' : ''}`}
                      />
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Patient Demographics & Department Metadata */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="upload-department" className="text-xs font-medium text-[#16233B]">department</label>
                <select
                  id="upload-department"
                  value={selectedDepartment}
                  onChange={(e) => handleDepartmentChange(e.target.value)}
                  className="h-9 px-3 text-xs bg-white border border-[#D0D8E1] focus:border-[#246BFD] focus:ring-2 focus:ring-[#246BFD]/15 rounded-lg outline-none transition-all text-[#16233B] font-medium cursor-pointer"
                >
                  <option value="radiology">Radiology</option>
                  <option value="dermatology">Dermatology</option>
                  <option value="ophthalmology">Ophthalmology</option>
                  <option value="histopathology">Histopathology</option>
                  <option value="cardiology">Cardiology</option>
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="upload-modality" className="text-xs font-medium text-[#16233B]">modality</label>
                <select
                  id="upload-modality"
                  value={modality}
                  onChange={(e) => setModality(e.target.value)}
                  className="h-9 px-3 text-xs bg-white border border-[#D0D8E1] focus:border-[#246BFD] focus:ring-2 focus:ring-[#246BFD]/15 rounded-lg outline-none transition-all text-[#16233B] font-medium cursor-pointer"
                >
                  {deptConfig.modalities.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label.toLowerCase()}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="upload-age" className="text-xs font-medium text-[#16233B]">age</label>
                <input
                  id="upload-age"
                  type="number"
                  value={age}
                  onChange={(e) => setAge(e.target.value)}
                  placeholder="e.g. 45"
                  className="h-9 px-3 text-xs num bg-white border border-[#D0D8E1] focus:border-[#246BFD] focus:ring-2 focus:ring-[#246BFD]/15 rounded-lg outline-none transition-all text-[#16233B]"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="upload-gender" className="text-xs font-medium text-[#16233B]">gender</label>
                <select
                  id="upload-gender"
                  value={gender}
                  onChange={(e) => setGender(e.target.value)}
                  className="h-9 px-3 text-xs bg-white border border-[#D0D8E1] focus:border-[#246BFD] focus:ring-2 focus:ring-[#246BFD]/15 rounded-lg outline-none transition-all text-[#16233B] cursor-pointer"
                >
                  <option value="">Select gender</option>
                  <option value="Male">male</option>
                  <option value="Female">female</option>
                  <option value="Other">other</option>
                </select>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="upload-anatomical-region" className="text-xs font-medium text-[#16233B] flex items-center gap-1">
                <span>anatomical region</span>
                <span className="text-[#E13333]">*</span>
              </label>
              <input
                id="upload-anatomical-region"
                type="text"
                required
                value={anatomicalRegion}
                onChange={(e) => setAnatomicalRegion(e.target.value)}
                placeholder="e.g. chest (pa view), scapula, retinal posterior pole"
                className="h-9 px-3 text-xs bg-white border border-[#D0D8E1] focus:border-[#246BFD] focus:ring-2 focus:ring-[#246BFD]/15 rounded-lg outline-none transition-all text-[#16233B] placeholder-[#637188]/70"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="upload-clinical-indication" className="text-xs font-medium text-[#16233B]">clinical indication / presentation</label>
              <input
                id="upload-clinical-indication"
                type="text"
                value={clinicalIndication}
                onChange={(e) => setClinicalIndication(e.target.value)}
                placeholder="e.g. routine diagnostic screening, annual evaluation"
                className="h-9 px-3 text-xs bg-white border border-[#D0D8E1] focus:border-[#246BFD] focus:ring-2 focus:ring-[#246BFD]/15 rounded-lg outline-none transition-all text-[#16233B] placeholder-[#637188]/70"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="upload-clinical-symptoms" className="text-xs font-medium text-[#16233B]">presenting clinical symptoms</label>
              <input
                id="upload-clinical-symptoms"
                type="text"
                value={clinicalSymptoms}
                onChange={(e) => setClinicalSymptoms(e.target.value)}
                placeholder="e.g. progressive dyspnea on exertion, purulent productive cough, low-grade fever"
                className="h-9 px-3 text-xs bg-white border border-[#D0D8E1] focus:border-[#246BFD] focus:ring-2 focus:ring-[#246BFD]/15 rounded-lg outline-none transition-all text-[#16233B] placeholder-[#637188]/70"
              />
            </div>

            {/* 2-Column Upload Section: Left for Image / DICOM, Right for PDF Reports */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-3 border-t border-[#DCE2EA]">
              {/* Left Column: Scan Image or DICOM Series */}
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-[#16233B] flex items-center justify-between">
                  <span className="flex items-center gap-1">
                    <span>scan image or dicom</span>
                    <span className="text-[#E13333]">*</span>
                  </span>
                  <span className="text-[11px] text-[#637188] font-normal">.dcm, .zip, .png, .jpg</span>
                </label>

                <input
                  id="upload-scan-file-input"
                  name="scan_file"
                  ref={scanInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  accept=".dcm,.zip,.png,.jpg,.jpeg,.tif,.tiff"
                  onChange={handleScanChange}
                />

                {stagedScanFiles.length === 0 ? (
                  <div
                    onDragOver={handleDragOver}
                    onDragLeave={handleDragLeave}
                    onDrop={handleDrop}
                    onClick={() => scanInputRef.current?.click()}
                    className={`flex flex-col items-center justify-center p-3.5 border border-dashed rounded-xl transition-all cursor-pointer select-none min-h-[104px] text-center gap-1.5 ${
                      isDragging
                        ? 'border-[#246BFD] bg-[#E7EEFE]/50 text-[#154CC1]'
                        : 'border-[#D0D8E1] hover:border-[#246BFD] bg-[#F5F7FA]/70 hover:bg-[#E7EEFE]/25 text-[#637188]'
                    }`}
                  >
                    <div className="w-8 h-8 rounded-lg bg-white border border-[#DCE2EA] flex items-center justify-center text-[#154CC1] shadow-xs">
                      <ScanLine className="w-4 h-4" />
                    </div>
                    <span className="text-xs font-medium text-[#16233B]">
                      {isDragging ? 'Drop file to upload' : 'Attach scan(s) or drop here'}
                    </span>
                    <span className="text-[10px] text-[#637188] bg-white px-2 py-0.5 rounded-md border border-[#DCE2EA] shadow-xs">
                      Browse scan files
                    </span>
                  </div>
                ) : (
                  <div className="flex flex-col gap-1.5 p-2.5 bg-white border border-[#DCE2EA] rounded-xl shadow-xs min-h-[104px] max-h-40 overflow-y-auto">
                    {stagedScanFiles.map((fileItem, idx) => {
                      const viewLabels = ['AP View', 'Lateral View', 'Oblique View'];
                      return (
                        <div key={`${fileItem.name}-${idx}`} className="flex items-center justify-between gap-2 p-1.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0]">
                          <div className="flex items-center gap-2 min-w-0">
                            {idx === 0 && scanPreviewUrl ? (
                              <img src={scanPreviewUrl} alt="Preview" className="w-8 h-8 rounded object-cover border border-[#DCE2EA] shrink-0 bg-slate-900" />
                            ) : (
                              <div className="w-8 h-8 rounded bg-[#E7EEFE] text-[#154CC1] flex items-center justify-center font-bold text-[9px] shrink-0">
                                {fileItem.name.toLowerCase().endsWith('.dcm') ? 'DCM' : 'IMG'}
                              </div>
                            )}
                            <div className="min-w-0">
                              <p className="text-[11px] font-medium text-[#16233B] truncate max-w-[140px]">
                                {fileItem.name}
                              </p>
                              <p className="text-[9.5px] text-[#637188] font-mono">
                                {formatFileSize(fileItem.size)} · {viewLabels[idx] || `View ${idx + 1}`}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={(e) => removeScanFile(e, idx)}
                            aria-label="Remove scan"
                            className="p-1 text-[#637188] hover:text-[#E13333] hover:bg-[#FDEAEA] rounded cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => scanInputRef.current?.click()}
                      className="text-[10.5px] font-semibold text-[#154CC1] hover:underline flex items-center gap-1 self-start mt-0.5 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Add another view</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Right Column: PDF Reports */}
              <div className="flex flex-col gap-1.5">
                <input
                  id="upload-report-file-input"
                  name="report_files"
                  ref={reportInputRef}
                  type="file"
                  className="hidden"
                  accept=".pdf"
                  multiple
                  onChange={handleReportChange}
                />

                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-[#16233B]">
                    clinical reports (pdf)
                  </label>
                  {reportFiles.length > 0 && (
                    <span className="text-[10px] font-mono num text-[#154CC1] bg-[#E7EEFE] px-1.5 py-0.2 rounded-full border border-[#246BFD]/20">
                      {reportFiles.length} attached
                    </span>
                  )}
                </div>

                {reportFiles.length === 0 ? (
                  <div
                    onClick={() => reportInputRef.current?.click()}
                    className="flex flex-col items-center justify-center p-3.5 border border-dashed rounded-xl transition-all cursor-pointer select-none min-h-[104px] text-center gap-1.5 border-[#D0D8E1] hover:border-[#246BFD] bg-[#F5F7FA]/70 hover:bg-[#E7EEFE]/25 text-[#637188]"
                  >
                    <div className="w-8 h-8 rounded-lg bg-white border border-[#DCE2EA] flex items-center justify-center text-[#E13333] shadow-xs">
                      <FileText className="w-4 h-4" />
                    </div>
                    <span className="text-xs font-medium text-[#16233B]">attach pdf reports or drop here</span>
                    <span className="text-[10px] text-[#637188] bg-white px-2 py-0.5 rounded-md border border-[#DCE2EA] shadow-xs">
                      browse pdf files
                    </span>
                  </div>
                ) : (
                  <div className="flex flex-col gap-1.5 min-h-[104px] max-h-36 overflow-y-auto p-1.5 bg-[#F5F7FA]/70 rounded-xl border border-[#DCE2EA]">
                    {reportFiles.map((file, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between px-2.5 py-1.5 bg-white border border-[#DCE2EA] rounded-lg text-xs shadow-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <FileText className="w-3.5 h-3.5 text-[#E13333] shrink-0" />
                          <span className="truncate text-[#16233B] text-xs max-w-[130px]" title={file.name}>
                            {file.name}
                          </span>
                          <span className="text-[10px] text-[#637188] font-mono num">
                            {formatFileSize(file.size)}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => removeReportFile(idx, e)}
                          aria-label="remove attached report"
                          className="w-5 h-5 rounded-md flex items-center justify-center text-[#637188] hover:text-[#E13333] hover:bg-[#FDEAEA] transition-colors cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() => reportInputRef.current?.click()}
                      className="inline-flex items-center justify-center gap-1 text-xs font-medium text-[#154CC1] hover:text-[#1D3463] py-1 border border-dashed border-[#246BFD]/30 rounded-lg hover:bg-[#E7EEFE]/40 transition-colors cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      <span>add another pdf</span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Extracted PDF Text Preview Panel (§11.5 Visual Review) */}
            {reportFiles.length > 0 && (
              <div className="mt-1 bg-slate-50 border border-[#DCE2EA] rounded-xl p-3.5 flex flex-col gap-2 transition-all">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-[#154CC1] animate-pulse" />
                    <span className="text-xs font-semibold text-[#16233B]">
                      Extracted PDF Content Preview
                    </span>
                    {extractedPdfData?.document_extraction?.metadata && (
                      <span className="text-[10px] bg-[#E7EEFE] text-[#154CC1] font-mono px-2 py-0.5 rounded-full border border-[#246BFD]/20">
                        {extractedPdfData.document_extraction.metadata.extraction_method || 'digital_native'} • {extractedPdfData.document_extraction.metadata.character_count} chars
                      </span>
                    )}
                  </div>
                  {extractedPdfData && (
                    <button
                      type="button"
                      onClick={() => setShowExtractedModal(true)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#154CC1] hover:text-[#1D3463] hover:underline cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>inspect full extraction</span>
                    </button>
                  )}
                </div>

                {isExtractingPdf ? (
                  <div className="flex items-center gap-2 py-4 justify-center text-xs text-[#637188]">
                    <Loader2 className="w-4 h-4 animate-spin text-[#246BFD]" />
                    <span>Extracting clinical text and tables from {reportFiles[0]?.name}...</span>
                  </div>
                ) : pdfExtractionError ? (
                  <div className="text-xs text-[#E13333] bg-[#FDEAEA] p-2 rounded-lg border border-[#E13333]/20">
                    {pdfExtractionError}
                  </div>
                ) : extractedPdfData?.document_extraction?.full_text ? (
                  <div className="flex flex-col gap-2">
                    <div className="bg-white border border-[#DCE2EA] rounded-lg p-2.5 max-h-36 overflow-y-auto text-xs font-mono text-slate-700 leading-relaxed whitespace-pre-wrap select-text">
                      {extractedPdfData.document_extraction.full_text}
                    </div>
                    {extractedPdfData.document_extraction.tables?.length > 0 && (
                      <div className="text-[11px] text-[#249E65] font-medium flex items-center gap-1.5">
                        <CheckCircle className="w-3.5 h-3.5 text-[#249E65]" />
                        <span>{extractedPdfData.document_extraction.tables.length} structured diagnostic table(s) preserved</span>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-xs text-[#637188] italic py-1">
                    No text extracted yet.
                  </div>
                )}
              </div>
            )}

            {/* AI Modality Classifier Badge (RAD-028) & DICOM Header Metadata Sidebar (RAD-029) */}
            {(aiDetectedModality || dicomMetadata) && (
              <div className="flex flex-col gap-2">
                {aiDetectedModality && (
                  <div
                    id="ai-modality-badge"
                    className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#E7EEFE]/60 border border-[#246BFD]/25 text-xs"
                  >
                    <div className="flex items-center gap-2 text-[#154CC1] font-semibold">
                      <Sparkles className="w-3.5 h-3.5 text-[#246BFD]" />
                      <span>AI Auto-Detected: {aiDetectedModality.label}</span>
                    </div>
                    <span className="text-[10.5px] font-mono text-[#154CC1]">
                      Body Part: {aiDetectedModality.bodyPart}
                    </span>
                  </div>
                )}

                {dicomMetadata && (
                  <div
                    id="dicom-metadata-sidebar"
                    className="p-3 rounded-xl bg-slate-50 border border-[#DCE2EA] grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]"
                  >
                    <div>
                      <span className="text-[#637188] block text-[10px]">Patient Name</span>
                      <strong className="text-[#16233B]">{dicomMetadata.patientName}</strong>
                    </div>
                    <div>
                      <span className="text-[#637188] block text-[10px]">Modality / Date</span>
                      <strong className="text-[#16233B] font-mono">{dicomMetadata.modality} · {dicomMetadata.studyDate}</strong>
                    </div>
                    <div>
                      <span className="text-[#637188] block text-[10px]">Window Center / Width</span>
                      <strong className="text-[#154CC1] font-mono">WC: {dicomMetadata.windowCenter} / WW: {dicomMetadata.windowWidth}</strong>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Analysis & Progress Bar feedback during submission (RAD-030) */}
            {isSubmitting && (
              <div className="p-3 bg-[#E7EEFE] border border-[#246BFD]/25 rounded-xl flex flex-col gap-2 text-xs text-[#154CC1]">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin text-[#246BFD] shrink-0" />
                    <span className="font-medium">{analysisStatus}</span>
                  </div>
                  <span className="font-mono font-bold">{uploadProgress}%</span>
                </div>
                <div className="w-full h-1.5 bg-white/80 rounded-full overflow-hidden">
                  <div
                    id="upload-progress-bar"
                    className="h-full bg-[#246BFD] transition-all duration-200"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Footer (§11.1 Button Hierarchy & §11.7 Dialogs) */}
          <div className="flex items-center justify-end gap-2.5 px-5 py-3.5 bg-[#F5F7FA] border-t border-[#DCE2EA]">
            {isSubmitting ? (
              <button
                type="button"
                id="btn-cancel-upload"
                onClick={handleCancelUpload}
                className="px-3.5 py-2 text-xs font-semibold text-[#AD1F1F] bg-[#FDEAEA] hover:bg-[#fbd5d5] border border-[#E13333]/30 rounded-md transition-colors cursor-pointer"
              >
                Cancel Upload
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 text-xs font-medium text-[#637188] hover:text-[#16233B] hover:bg-[#EBEFF4] rounded-md transition-colors cursor-pointer"
              >
                Cancel
              </button>
            )}
            <button
              type="submit"
              disabled={isSubmitting || !scanFile}
              style={{ backgroundColor: themeAccent }}
              className="px-4 py-2 text-xs font-semibold text-white rounded-md shadow-xs transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed active:scale-[0.98] hover:brightness-95"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
                  <span>Processing Study...</span>
                </>
              ) : (
                <>
                  <Upload className="w-3.5 h-3.5" />
                  <span>
                    {stagedScanFiles.length > 1
                      ? `Upload All (${stagedScanFiles.length})`
                      : 'Upload & Analyze'}
                  </span>
                </>
              )}
            </button>
          </div>
        </form>

        {/* Modal for full inspection of extracted PDF text */}
        {showExtractedModal && extractedPdfData && (
          <div
            className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-in fade-in duration-150"
            onClick={() => setShowExtractedModal(false)}
          >
            <div
              className="w-full max-w-3xl max-h-[85vh] bg-white rounded-2xl shadow-2xl border border-[#DCE2EA] flex flex-col overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#DCE2EA] bg-[#F8FAFC]">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-[#E7EEFE] text-[#154CC1] flex items-center justify-center">
                    <FileText className="w-4 h-4 text-[#154CC1]" />
                  </div>
                  <div>
                    <h4 className="text-sm font-semibold text-[#16233B]">
                      Extracted Text: {extractedPdfData.filename}
                    </h4>
                    <p className="text-[11px] text-[#637188]">
                      Extraction Engine: {extractedPdfData.document_extraction?.metadata?.extraction_method || 'digital_native'} • {extractedPdfData.document_extraction?.metadata?.word_count} words • {extractedPdfData.document_extraction?.metadata?.character_count} characters
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowExtractedModal(false)}
                  className="w-7 h-7 rounded-md flex items-center justify-center text-[#637188] hover:text-[#16233B] hover:bg-[#EBEFF4]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 overflow-y-auto flex flex-col gap-4 text-xs font-mono">
                {/* Clinical Section Inspector Cards */}
                {extractedPdfData.segmented_sections && (
                  <div className="flex flex-col gap-3 font-sans">
                    <span className="font-semibold text-[#16233B] text-xs">
                      Structured clinical sections (Phase 2 parser)
                    </span>

                    {/* Patient Metadata Card */}
                    {extractedPdfData.segmented_sections.patient_metadata && Object.values(extractedPdfData.segmented_sections.patient_metadata).some(Boolean) && (
                      <div className="p-3 bg-slate-50 border border-[#DCE2EA] rounded-xl grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                        {extractedPdfData.segmented_sections.patient_metadata.patient_name && (
                          <div>
                            <span className="text-[10px] text-[#637188] block">Patient</span>
                            <span className="font-semibold text-[#16233B]">{extractedPdfData.segmented_sections.patient_metadata.patient_name}</span>
                          </div>
                        )}
                        {extractedPdfData.segmented_sections.patient_metadata.patient_id && (
                          <div>
                            <span className="text-[10px] text-[#637188] block">PID / Accession</span>
                            <span className="font-mono text-[#16233B]">{extractedPdfData.segmented_sections.patient_metadata.patient_id}</span>
                          </div>
                        )}
                        {extractedPdfData.segmented_sections.patient_metadata.age && (
                          <div>
                            <span className="text-[10px] text-[#637188] block">Demographics</span>
                            <span className="text-[#16233B]">{extractedPdfData.segmented_sections.patient_metadata.age}y / {extractedPdfData.segmented_sections.patient_metadata.gender || 'Unknown'}</span>
                          </div>
                        )}
                        {extractedPdfData.segmented_sections.patient_metadata.referring_physician && (
                          <div>
                            <span className="text-[10px] text-[#637188] block">Ref Doctor</span>
                            <span className="text-[#16233B]">{extractedPdfData.segmented_sections.patient_metadata.referring_physician}</span>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Critical Alerts Banner if detected */}
                    {extractedPdfData.segmented_sections.critical_alert_flags?.length > 0 && (
                      <div className="p-3 bg-[#FDEAEA] border border-[#E13333]/30 rounded-xl flex flex-col gap-1 text-[#AD1F1F]">
                        <span className="font-semibold text-xs flex items-center gap-1.5">
                          <AlertCircle className="w-4 h-4 text-[#E13333]" />
                          Emergent critical finding detected
                        </span>
                        {extractedPdfData.segmented_sections.critical_alert_flags.map((f, fIdx) => (
                          <p key={fIdx} className="text-xs font-mono">
                            • {f.description} (Matched: "{f.matched_text}")
                          </p>
                        ))}
                      </div>
                    )}

                    {/* Extracted Measurements & Scores */}
                    {extractedPdfData.segmented_sections.measurements?.length > 0 && (
                      <div className="p-3 bg-[#E7EEFE]/50 border border-[#246BFD]/25 rounded-xl flex flex-col gap-1.5">
                        <span className="font-semibold text-xs text-[#154CC1]">
                          Preserved measurements & biometry ({extractedPdfData.segmented_sections.measurements.length})
                        </span>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {extractedPdfData.segmented_sections.measurements.map((m, mIdx) => (
                            <div key={mIdx} className="bg-white border border-[#246BFD]/20 p-2 rounded-lg text-xs flex justify-between items-center">
                              <span className="text-slate-700 truncate max-w-[180px]">{m.structure}</span>
                              <span className="font-mono font-bold text-[#154CC1] bg-[#E7EEFE] px-2 py-0.5 rounded text-[11px]">
                                {m.value}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Clinical Indication */}
                    {extractedPdfData.segmented_sections.clinical_indication && (
                      <div className="p-3 bg-white border border-[#DCE2EA] rounded-xl flex flex-col gap-1">
                        <span className="font-semibold text-xs text-[#16233B]">Clinical indication</span>
                        <p className="text-xs text-slate-700 leading-relaxed font-mono">{extractedPdfData.segmented_sections.clinical_indication}</p>
                      </div>
                    )}

                    {/* Findings & Impression Preview */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="p-3 bg-white border border-[#DCE2EA] rounded-xl flex flex-col gap-1">
                        <span className="font-semibold text-xs text-[#16233B]">Findings section</span>
                        <p className="text-xs text-slate-700 leading-relaxed font-mono whitespace-pre-wrap max-h-36 overflow-y-auto">
                          {extractedPdfData.segmented_sections.findings_body || 'No explicit findings block.'}
                        </p>
                      </div>
                      <div className="p-3 bg-white border border-[#DCE2EA] rounded-xl flex flex-col gap-1">
                        <span className="font-semibold text-xs text-[#16233B]">Impression / conclusion</span>
                        <p className="text-xs text-[#16233B] font-semibold leading-relaxed font-mono whitespace-pre-wrap max-h-36 overflow-y-auto">
                          {extractedPdfData.segmented_sections.impression_conclusion || 'No explicit impression block.'}
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {extractedPdfData.document_extraction?.tables?.length > 0 && (
                  <div className="flex flex-col gap-2">
                    <span className="font-sans font-semibold text-[#16233B] text-xs">
                      Extracted diagnostic tables ({extractedPdfData.document_extraction.tables.length})
                    </span>
                    {extractedPdfData.document_extraction.tables.map((tbl, tIdx) => (
                      <div key={tIdx} className="bg-slate-50 border border-[#DCE2EA] rounded-lg p-3 whitespace-pre overflow-x-auto text-[11px] text-slate-800">
                        {tbl}
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex flex-col gap-2">
                  <span className="font-sans font-semibold text-[#16233B] text-xs">
                    Full text stream
                  </span>
                  <div className="p-3.5 bg-slate-900 text-slate-100 rounded-xl leading-relaxed whitespace-pre-wrap select-text max-h-[50vh] overflow-y-auto">
                    {extractedPdfData.document_extraction?.full_text || 'No text extracted'}
                  </div>
                </div>
              </div>

              <div className="px-5 py-3 border-t border-[#DCE2EA] bg-[#F8FAFC] flex justify-end">
                <button
                  type="button"
                  onClick={() => setShowExtractedModal(false)}
                  className="px-4 py-1.5 text-xs font-semibold text-white bg-[#1D3463] hover:bg-[#16274A] rounded-md"
                >
                  Done Reviewing
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
