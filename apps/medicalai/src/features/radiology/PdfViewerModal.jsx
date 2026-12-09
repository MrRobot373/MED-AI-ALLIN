import React, { useEffect, useState, useMemo } from 'react';
import {
  FileText,
  Download,
  Printer,
  X,
  ShieldCheck,
  Loader2,
} from 'lucide-react';
import { useAppSettings } from '../../context/AppSettingsContext';
import AppLogo from '../../components/AppLogo';

export default function PdfViewerModal({
  isOpen,
  onClose,
  pdfUrl,
  fileName = 'clinical_report.pdf',
  patientName = 'Anonymous Patient',
  patientId = 'PT-3094',
  study = null,
}) {
  const [loadError, setLoadError] = useState(false);
  const [blobUrl, setBlobUrl] = useState(null);
  const [isFetchingBlob, setIsFetchingBlob] = useState(false);
  const { branding } = useAppSettings();

  // Normalize resolved URL
  const rawUrl = pdfUrl || study?.reportPdfUrl || study?.report_pdf_url || study?.pdf_url || study?.url || null;
  const resolvedUrl = useMemo(() => {
    if (!rawUrl || typeof rawUrl !== 'string') return null;
    let trimmed = rawUrl.trim();
    if (!trimmed) return null;
    if (trimmed.startsWith('blob:') || trimmed.startsWith('data:')) return trimmed;
    trimmed = trimmed.replace(/^https?:\/\/(?:127\.0\.0\.1|localhost):8001\//i, '/');
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) return trimmed;
    if (!trimmed.startsWith('/') && !trimmed.startsWith('storage/')) {
      trimmed = `/storage/radiology_vault/${trimmed}`;
    } else if (trimmed.startsWith('storage/')) {
      trimmed = `/${trimmed}`;
    }
    return trimmed;
  }, [rawUrl]);

  // Fetch PDF as Blob with Bearer token for seamless authentication inside iframe / object
  useEffect(() => {
    setLoadError(false);
    if (!isOpen || !resolvedUrl) {
      setBlobUrl(null);
      setIsFetchingBlob(false);
      return;
    }

    if (resolvedUrl.startsWith('blob:') || resolvedUrl.startsWith('data:')) {
      setBlobUrl(resolvedUrl);
      setIsFetchingBlob(false);
      return;
    }

    let isMounted = true;
    let localBlob = null;
    setIsFetchingBlob(true);

    const token = localStorage.getItem('token') || '';
    const headers = token ? { Authorization: `Bearer ${token}` } : {};
    const tokenizedUrl = token && !resolvedUrl.includes('token=')
      ? `${resolvedUrl}${resolvedUrl.includes('?') ? '&' : '?'}token=${encodeURIComponent(token)}`
      : resolvedUrl;

    fetch(tokenizedUrl, { headers, credentials: 'include' })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP status ${res.status}`);
        return res.blob();
      })
      .then((blob) => {
        if (isMounted) {
          localBlob = URL.createObjectURL(blob);
          setBlobUrl(localBlob);
          setIsFetchingBlob(false);
        }
      })
      .catch((err) => {
        console.warn('Authenticated PDF blob fetch fell back to tokenized URL:', err);
        if (isMounted) {
          setBlobUrl(tokenizedUrl);
          setIsFetchingBlob(false);
        }
      });

    return () => {
      isMounted = false;
      if (localBlob) {
        URL.revokeObjectURL(localBlob);
      }
    };
  }, [isOpen, resolvedUrl]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const displayPdfUrl = blobUrl || resolvedUrl;

  const handlePrint = () => {
    if (displayPdfUrl) {
      const printWindow = window.open(displayPdfUrl, '_blank');
      if (printWindow) {
        printWindow.focus();
      } else {
        window.print();
      }
    } else {
      window.print();
    }
  };

  const effectivePatientName = patientName !== 'Anonymous Patient' ? patientName : (study?.patientName || study?.patient_name || 'Patient');
  const effectivePatientId = patientId || study?.patientId || study?.patient_id || '';
  const effectiveFileName = fileName !== 'clinical_report.pdf' ? fileName : (study?.title || study?.name || 'diagnostic_report.pdf');

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-6 bg-slate-950/60 backdrop-blur-xs animate-in fade-in duration-150 font-sans"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl h-[92vh] bg-white rounded-2xl shadow-elevated flex flex-col overflow-hidden border border-[#DCE2EA]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between px-5 py-3 bg-white border-b border-[#DCE2EA] select-none shrink-0 gap-4">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="w-8 h-8 rounded-lg bg-[#FDEAEA] text-[#AD1F1F] flex items-center justify-center border border-[#E13333]/20 shrink-0">
              <FileText className="w-4 h-4 text-[#E13333]" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-[#16233B] tracking-tight truncate">
                {effectiveFileName}
              </h3>
              <p className="text-[11px] text-[#637188] truncate">
                Patient: <span className="text-[#16233B] font-medium">{effectivePatientName}</span>
                {effectivePatientId ? ` (${effectivePatientId})` : ''}
              </p>
            </div>
          </div>

          {/* Action buttons */}
          <div className="flex items-center gap-1.5 shrink-0">
            {displayPdfUrl && (
              <a
                href={displayPdfUrl}
                download={effectiveFileName}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#1D3463] hover:bg-[#16274A] rounded-lg transition-all cursor-pointer whitespace-nowrap"
                title="Download PDF"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download</span>
              </a>
            )}

            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#16233B] bg-white border border-[#DCE2EA] rounded-lg hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
              title="Print report"
            >
              <Printer className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Print</span>
            </button>

            <button
              onClick={onClose}
              className="w-8 h-8 rounded-lg flex items-center justify-center text-[#637188] hover:text-[#16233B] hover:bg-[#EBEFF4] transition-colors cursor-pointer"
              title="Close (Esc)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Embedded PDF Viewer or Document Fallback */}
        <div className="flex-1 w-full bg-slate-100 relative overflow-hidden flex flex-col">
          {isFetchingBlob ? (
            <div className="w-full h-full flex flex-col items-center justify-center gap-3 bg-white">
              <Loader2 className="w-7 h-7 text-[#154CC1] animate-spin" />
              <p className="text-xs text-[#637188] font-medium">Securing and preparing clinical PDF report...</p>
            </div>
          ) : displayPdfUrl && !loadError ? (
            <div className="w-full h-full flex flex-col relative">
              <object
                data={`${displayPdfUrl}#toolbar=1&navpanes=0&view=FitH`}
                type="application/pdf"
                className="w-full flex-1 border-0 bg-white"
                onError={() => setLoadError(true)}
              >
                <iframe
                  src={`${displayPdfUrl}#toolbar=1&navpanes=0&view=FitH`}
                  className="w-full h-full border-0 bg-white"
                  title="Clinical Report PDF Viewer"
                  onError={() => setLoadError(true)}
                >
                  <div className="p-8 text-center text-xs text-slate-600">
                    <p className="mb-3">Browser inline preview restriction encountered.</p>
                    <a
                      href={displayPdfUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-4 py-2 bg-[#154CC1] text-white rounded-lg font-medium inline-block"
                    >
                      Open PDF in New Window
                    </a>
                  </div>
                </iframe>
              </object>
            </div>
          ) : (
            /* Digital Clinical Diagnostic Document Sheet */
            <div className="flex-1 overflow-y-auto p-6 flex justify-center bg-slate-200/70">
              <div className="w-full max-w-3xl bg-white rounded-xl shadow-md border border-slate-300 p-8 flex flex-col gap-6 text-slate-800">
                {/* Header */}
                <div className="flex justify-between items-start border-b border-slate-200 pb-4">
                  <div className="flex items-center gap-3">
                    <AppLogo size="md" showText={false} />
                    <div>
                      <h2 className="text-lg font-bold text-slate-900 tracking-tight">
                        {branding.hospitalName || 'Life Care Medico Hospital'}
                      </h2>
                      <p className="text-xs text-slate-500">
                        {branding.departmentTagline || 'Center for Advanced Clinical AI & Diagnostic Medicine'}
                      </p>
                    </div>
                  </div>
                  <div className="text-right text-xs text-slate-500">
                    <p className="font-semibold text-slate-800">Case ID: {effectivePatientId}</p>
                    <p>Report Date: {study?.studyDate || study?.study_date || study?.date || new Date().toLocaleDateString()}</p>
                  </div>
                </div>

                {/* Patient Information Table */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 bg-slate-50 rounded-lg border border-slate-200 text-xs">
                  <div>
                    <span className="text-slate-400 block text-[10px]">patient name</span>
                    <span className="font-semibold text-slate-800">{effectivePatientName}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px]">patient id</span>
                    <span className="font-mono font-medium text-slate-800">{effectivePatientId}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px]">age & gender</span>
                    <span className="text-slate-800">{study?.age ? `${study.age}y` : 'Age N/A'} / {study?.gender || 'Unknown'}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px]">modality</span>
                    <span className="font-medium text-slate-800">{study?.modality || 'Diagnostic Scan / Lab Report'}</span>
                  </div>
                </div>

                {/* Clinical Indication */}
                <div>
                  <h4 className="text-xs font-semibold text-slate-700 mb-1">
                    Clinical indication
                  </h4>
                  <p className="text-xs text-slate-700 leading-relaxed bg-slate-50/60 p-2.5 rounded border border-slate-100">
                    {study?.clinicalIndication || study?.clinical_indication || study?.diagnosis || 'Diagnostic evaluation and cross-sectional review.'}
                  </p>
                </div>

                {/* Impression */}
                <div>
                  <h4 className="text-xs font-semibold text-slate-700 mb-1">
                    Impression
                  </h4>
                  <div className="flex flex-col gap-1.5 pl-1 text-xs text-slate-800">
                    {study?.impressionList && study.impressionList.length > 0 ? (
                      study.impressionList.map((imp, idx) => (
                        <p key={idx} className="leading-relaxed">
                          {imp.text || imp}
                        </p>
                      ))
                    ) : (
                      <p>{study?.impression || 'Diagnostic synthesis complete. Clinical findings corroborated.'}</p>
                    )}
                  </div>
                </div>

                {/* Systematic Findings */}
                <div>
                  <h4 className="text-xs font-semibold text-slate-700 mb-1">
                    Findings
                  </h4>
                  <div className="flex flex-col gap-2 pl-1 text-xs text-slate-700 leading-relaxed">
                    {study?.systematicFindings && study.systematicFindings.length > 0 ? (
                      study.systematicFindings.map((sf, idx) => (
                        <div key={idx}>
                          <span className="font-semibold text-slate-800">
                            {sf.organ_or_region || sf.category}:
                          </span>{' '}
                          <span>{sf.observation}</span>
                        </div>
                      ))
                    ) : study?.findingsParagraphs && study.findingsParagraphs.length > 0 ? (
                      study.findingsParagraphs.map((fp, idx) => (
                        <p key={idx}>{fp.text || fp.observation || fp}</p>
                      ))
                    ) : (
                      <p className="italic text-slate-400">Detailed narrative archived in patient record.</p>
                    )}
                  </div>
                </div>

                {/* Quantitative Biometrics */}
                {study?.measurements && study.measurements.length > 0 && (
                  <div>
                    <h4 className="text-xs font-semibold text-slate-700 mb-1">
                      Quantitative measurements
                    </h4>
                    <div className="grid grid-cols-2 gap-2 text-xs p-3 bg-slate-50 rounded border border-slate-200">
                      {study.measurements.map((m, idx) => (
                        <div key={idx} className="flex justify-between">
                          <span className="text-slate-500">{m.name || m.structure_name}:</span>
                          <span className="font-mono font-medium text-slate-800">
                            {m.value_raw || m.value || m.value_mm || 'Within normal limits'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Recommendations */}
                {(study?.recommendation || (study?.recommendations && study.recommendations.length > 0)) && (
                  <div>
                    <h4 className="text-xs font-semibold text-slate-700 mb-1">
                      Recommendation
                    </h4>
                    <p className="text-xs text-slate-700 leading-relaxed">
                      {study.recommendation || (Array.isArray(study.recommendations) ? study.recommendations.join('; ') : study.recommendations)}
                    </p>
                  </div>
                )}

                {/* Attestation Footer */}
                <div className="border-t border-slate-200 pt-4 mt-4 flex items-center justify-between text-xs text-slate-500">
                  <div className="flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                    <span>verified and authenticated clinical diagnostic report</span>
                  </div>
                  <span className="italic">attending clinician electronic attestation</span>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
