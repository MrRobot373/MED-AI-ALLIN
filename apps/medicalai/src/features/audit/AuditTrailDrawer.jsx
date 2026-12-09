import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  Calendar,
  Stethoscope,
  Pill,
  ScanLine,
  FileText,
  ShieldCheck,
  Printer,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  ArrowUpRight,
  GitBranch,
  Hash,
  Download,
  ArrowRight,
} from 'lucide-react';
import { formatAuditDate, formatAuditDateTime } from './auditTrailService';
import { useAppSettings } from '../../context/AppSettingsContext';
import { useAuth } from '../../context/AuthContext';
import { getStoredUserRole } from '../../utils/roleUtils';
import { resolveMediaUrl } from '../radiology/RadiologyWorkspace';

export default function AuditTrailDrawer({
  isOpen,
  onClose,
  visit,
  isDarkMode,
  isReceptionist: propIsReceptionist,
  onOpenPrescription,
  onOpenScans,
  onOpenReports,
  onOpenAiReport,
}) {
  let appSettings = null;
  try {
    appSettings = useAppSettings();
  } catch (_) { }

  let auth = null;
  try {
    auth = useAuth();
  } catch (_) { }

  // Theme support
  const activeTheme = appSettings?.activeTheme;
  const themeBrand = activeTheme?.primary || '#1D3463';
  const themeSoftBg = activeTheme?.softBg || '#E7EEFE';

  // Determine user role and RBAC visibility (Receptionist cannot see AI generated reports)
  const userRole = (
    auth?.role ||
    auth?.currentDoctor?.role ||
    getStoredUserRole() ||
    'doctor'
  ).toLowerCase().trim();

  const isReceptionist =
    typeof propIsReceptionist === 'boolean'
      ? propIsReceptionist
      : auth?.isReceptionist ?? (userRole === 'receptionist');

  // Determine dark mode seamlessly across app context, document classes, or props
  const activeDarkMode =
    (appSettings && typeof appSettings.isDarkMode === 'boolean')
      ? appSettings.isDarkMode
      : (typeof isDarkMode === 'boolean' && isDarkMode)
        ? isDarkMode
        : (typeof document !== 'undefined' && document.documentElement.classList.contains('dark'));

  // State for expanding/collapsing clinical impression in audit log
  const [isImpressionExpanded, setIsImpressionExpanded] = useState(false);

  useEffect(() => {
    setIsImpressionExpanded(false);
  }, [visit?.id]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose?.();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!visit) return null;

  const isFollowUp = visit.visit_type === 'FOLLOW_UP' || visit.visit_number > 1;
  const docName = visit.doctor?.name || visit.doctor_name || 'Attending Physician';
  const patientName = visit.patient?.full_name || visit.patient?.name || visit.patient_name || 'Patient Record';
  const patientId = visit.patient_id || visit.patient?.patient_id || visit.patient?.id || 'PT-77219';
  const department =
    visit.doctor?.department ||
    visit.doctor?.specialty ||
    visit.doctor_specialty ||
    visit.department ||
    'General Medicine';
  const meds = visit.medications || visit.prescriptions || [];
  const rawScans = visit.scans || visit.uploaded_scans || [];

  // Helper to determine whether an item is purely a PDF document and NOT an image scan
  const isPdfDocument = (s) => {
    if (!s) return false;
    if (s.is_pdf_only || s.file_metadata?.is_pdf_only) return true;
    const scanPath = String(s.scan_file_path || s.file_path || s.url || '').toLowerCase();
    const prevPath = String(s.preview_url || s.preview_image_path || '').toLowerCase();
    const pdfPath = String(s.report_pdf_url || s.report_pdf_path || s.pdf_url || '').toLowerCase();
    if (scanPath.endsWith('.pdf') || prevPath.endsWith('.pdf')) return true;
    if (pdfPath && !prevPath && !scanPath) return true;
    if (pdfPath && (!s.preview_url && !s.preview_image_path)) return true;
    return false;
  };

  // Strictly filter out PDF reports from image scans
  const scans = rawScans.filter((s) => !isPdfDocument(s));

  // Collect and deduplicate all PDF reports
  const rawReports = visit.reports || visit.uploaded_reports || [];
  const pdfScansAsReports = rawScans
    .filter((s) => isPdfDocument(s) || s.report_pdf_url || s.report_pdf_path)
    .map((s, idx) => {
      const pdfUrl = s.report_pdf_url || s.report_pdf_path || s.pdf_url || s.scan_file_path || s.url;
      const pdfFname =
        s.report_pdf_name ||
        s.report_name ||
        s.name ||
        (typeof pdfUrl === 'string' ? pdfUrl.split('/').pop().split('?')[0] : `${s.modality || 'Clinical'} Report.pdf`);
      return {
        id: s.id || `rep-${idx}`,
        title: s.report_name || s.title || (pdfFname.endsWith('.pdf') ? pdfFname : `${s.modality || 'Clinical'} Report (${pdfFname})`),
        name: pdfFname,
        pdf_url: pdfUrl,
        url: pdfUrl,
        report_pdf_url: pdfUrl,
        date: s.study_date || visit.visit_date,
        modality: s.modality,
      };
    });

  const seenReportKeys = new Set();
  const reports = [];
  [...rawReports, ...pdfScansAsReports].forEach((r) => {
    const key = r.pdf_url || r.url || r.report_pdf_url || r.id;
    if (key && !seenReportKeys.has(key)) {
      seenReportKeys.add(key);
      reports.push(r);
    }
  });
  const aiReport = visit.ai_report || visit.ai_report_snapshot || {};
  const hasAi = Boolean(visit.has_ai_report || (aiReport && Object.keys(aiReport).length > 0));
  const auditEvents = visit.audit_events || [];

  // Initials for avatar
  const initials = docName
    .replace(/^Dr\.\s*/i, '')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('') || 'MD';

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex justify-end overflow-hidden">
          {/* Backdrop Overlay with subtle blur */}
          <motion.div
            key="audit-drawer-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/50 backdrop-blur-xs cursor-pointer"
          />

          {/* Slide-Over Drawer Container (Slides from Right to Left) */}
          <motion.div
            key="audit-drawer-panel"
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', damping: 30, stiffness: 300 }}
            className={`relative w-full max-w-xl md:max-w-2xl h-full shadow-2xl flex flex-col z-10 overflow-hidden border-l transition-colors duration-200 ${
              activeDarkMode
                ? 'bg-[#111827] border-[#1F2937] text-white'
                : 'bg-white border-[#E2E8F0] text-[#16233B]'
            }`}
          >
            {/* ── 1. Header (Clean & Unboxed) ── */}
            <div
              className={`px-6 py-4 border-b flex items-center justify-between shrink-0 transition-colors duration-200 ${
                activeDarkMode
                  ? 'bg-[#111827] border-[#1F2937]'
                  : 'bg-white border-[#E2E8F0]'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div
                  style={{ backgroundColor: themeSoftBg, color: themeBrand }}
                  className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                >
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3
                      className={`text-sm font-semibold tracking-tight ${
                        activeDarkMode ? 'text-white' : 'text-[#16233B]'
                      }`}
                    >
                      Encounter Record · Visit #{visit.visit_number || 1}
                    </h3>
                    <span
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                        isFollowUp
                          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                          : 'bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300'
                      }`}
                    >
                      {isFollowUp ? 'Follow-Up' : 'Initial Visit'}
                    </span>
                  </div>
                  <p className="text-[11px] truncate mt-0.5 font-mono text-[#64748B] dark:text-[#94A3B8]">
                    ID: {visit.id} &bull; {formatAuditDateTime(visit.visit_date || visit.created_at)}
                  </p>
                </div>
              </div>

              <button
                type="button"
                id="btn-close-audit-drawer"
                onClick={onClose}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-[#64748B] hover:text-[#16233B] dark:text-[#94A3B8] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                title="Close drawer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* ── 2. Unified Plain Background Canvas Body (Zero Boxed Cards) ── */}
            <div className="flex-1 overflow-y-auto px-6 py-2 text-xs font-sans divide-y divide-[#F1F5F9] dark:divide-[#1F2937]">

              {/* ── Section 1: Attending Physician & Encounter Overview ── */}
              <div className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    style={{ backgroundColor: themeSoftBg, color: themeBrand }}
                    className="w-9 h-9 rounded-full font-bold text-xs flex items-center justify-center shrink-0"
                  >
                    {initials}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className={`font-semibold text-xs sm:text-sm truncate ${
                        activeDarkMode ? 'text-white' : 'text-[#16233B]'
                      }`}>
                        {docName}
                      </span>
                      <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8] truncate">
                        &bull; {department}
                      </span>
                    </div>
                    <div className="text-[10.5px] text-[#64748B] dark:text-[#94A3B8] flex items-center gap-2 mt-0.5 font-mono">
                      <span>Verified Encounter</span>
                      <span>&bull;</span>
                      <span>{formatAuditDateTime(visit.visit_date || visit.created_at)}</span>
                    </div>
                  </div>
                </div>

                <div className="shrink-0 flex items-center gap-2">
                  {visit.next_visit_date ? (
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium bg-[#EFF6FF] dark:bg-[#1E293B] text-[#1D4ED8] dark:text-[#93C5FD]">
                      <Calendar className="w-3.5 h-3.5" />
                      <span>Return: <strong className="font-mono">{visit.next_visit_date}</strong></span>
                    </div>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Signed & Verified</span>
                    </span>
                  )}
                </div>
              </div>

              {/* ── Section 2: Clinical Findings & AI Impression ── */}
              {(visit.diagnosis || (!isReceptionist && (aiReport.impression || aiReport.summary || aiReport.executive_summary))) && (
                <div className="py-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <h4 className={`text-xs font-semibold ${
                        activeDarkMode ? 'text-white' : 'text-[#16233B]'
                      }`}>
                        Clinical impression
                      </h4>
                      {hasAi && (
                        <span className="text-[10px] font-mono font-semibold px-2 py-0.2 rounded bg-[#E7EEFE] text-[#154CC1] dark:bg-[#192643] dark:text-[#88ACFC]">
                          AI Verified
                        </span>
                      )}
                    </div>

                    {!isReceptionist && aiReport.confidence && (
                      <span className="text-[11px] font-mono font-semibold text-[#64748B] dark:text-[#94A3B8]">
                        {Math.round(aiReport.confidence * (aiReport.confidence <= 1 ? 100 : 1))}% Confidence
                      </span>
                    )}
                  </div>

                  {/* Critical Red Flag (Clean Left-Accent Line instead of a boxed card) */}
                  {aiReport.critical_red_flags && aiReport.critical_red_flags.length > 0 && (
                    <div className="border-l-2 border-[#E13333] pl-3 py-1 space-y-1 bg-[#FDEAEA]/30 dark:bg-[#3D1418]/20 rounded-r-md">
                      <span className="text-xs font-semibold text-[#AD1F1F] dark:text-[#F87171] block">
                        Critical alert ({aiReport.critical_red_flags.length})
                      </span>
                      {aiReport.critical_red_flags.map((flag, fIdx) => (
                        <p key={fIdx} className="text-xs text-[#AD1F1F] dark:text-[#FCA5A5] leading-relaxed">
                          &bull; {typeof flag === 'string' ? flag : flag.flag || flag.description || JSON.stringify(flag)}
                        </p>
                      ))}
                    </div>
                  )}

                  {/* Discrepancy Bar (Clean Left-Accent Line) */}
                  {aiReport.discrepancy_alerts && aiReport.discrepancy_alerts.length > 0 && (
                    <div className="border-l-2 border-amber-500 pl-3 py-1 space-y-1 bg-amber-50/40 dark:bg-amber-950/20 rounded-r-md">
                      <span className="text-xs font-semibold text-amber-700 dark:text-amber-400 block">
                        Clinical discrepancy detected
                      </span>
                      {aiReport.discrepancy_alerts.map((disc, dIdx) => (
                        <p key={dIdx} className="text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
                          &bull; {typeof disc === 'string' ? disc : disc.description || disc.finding}
                        </p>
                      ))}
                    </div>
                  )}

                  {/* Primary Impression Narrative / Summary */}
                  <div className={`text-xs leading-relaxed ${activeDarkMode ? 'text-[#D1D5DB]' : 'text-[#334155]'}`}>
                    {Array.isArray(aiReport.summary || aiReport.executive_summary) ? (
                      <ul className="space-y-1.5">
                        {(aiReport.summary || aiReport.executive_summary).map((item, idx) => (
                          <li key={idx} className="flex items-start gap-2">
                            <span className="text-[#246BFD] font-bold mt-0.5">&bull;</span>
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className={`font-medium text-xs sm:text-sm leading-relaxed ${
                        activeDarkMode ? 'text-white' : 'text-[#16233B]'
                      }`}>
                        {aiReport.summary || aiReport.executive_summary || visit.diagnosis}
                      </p>
                    )}
                  </div>

                  {/* Expanded Report Details: Systematic Region Findings, Differentials, Recommendations */}
                  {isImpressionExpanded && !isReceptionist && (
                    <div className="space-y-4 pt-3 text-xs border-t border-[#F1F5F9] dark:border-[#1F2937]">
                      {/* Multiple Impressions List */}
                      {aiReport.impression_list && aiReport.impression_list.length > 1 && (
                        <div className="space-y-1.5">
                          <span className="text-xs font-semibold text-[#64748B] dark:text-[#94A3B8] block">
                            Diagnostic impressions ({aiReport.impression_list.length})
                          </span>
                          <div className="space-y-1">
                            {aiReport.impression_list.map((imp, impIdx) => {
                              const impText = typeof imp === 'string' ? imp : imp.text || imp.impression || JSON.stringify(imp);
                              return (
                                <div key={impIdx} className="py-1">
                                  <span className={`leading-relaxed ${activeDarkMode ? 'text-[#E2E8F0]' : 'text-[#16233B]'}`}>
                                    {impText}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Systematic Findings by Region (Clean Hairline Rows) */}
                      {((aiReport.systematic_findings && aiReport.systematic_findings.length > 0) || (aiReport.keyFindings && aiReport.keyFindings.length > 0) || aiReport.findings) && (
                        <div className="space-y-1.5">
                          <span className="text-xs font-semibold text-[#64748B] dark:text-[#94A3B8] block">
                            Systematic findings by region
                          </span>
                          {typeof aiReport.findings === 'string' && (!aiReport.systematic_findings || aiReport.systematic_findings.length === 0) ? (
                            <p className="text-xs leading-relaxed text-[#475569] dark:text-[#94A3B8]">
                              {aiReport.findings}
                            </p>
                          ) : (
                            <div className="divide-y divide-[#F1F5F9] dark:divide-[#1F2937]">
                              {(aiReport.systematic_findings || aiReport.keyFindings || []).map((item, idx) => (
                                <div key={idx} className="py-2 flex items-start gap-3">
                                  <span className={`w-32 shrink-0 font-semibold text-xs ${
                                    activeDarkMode ? 'text-white' : 'text-[#16233B]'
                                  }`}>
                                    {typeof item === 'string' ? `Region ${idx + 1}` : item.category || item.organ_or_region || item.organ || `Region ${idx + 1}`}
                                  </span>
                                  <span className="flex-1 text-[#475569] dark:text-[#94A3B8] leading-relaxed text-xs">
                                    {typeof item === 'string' ? item : item.observation || item.finding || item.status}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Differential Considerations */}
                      {(aiReport.differential_considerations || aiReport.differentialDiagnosis) && (aiReport.differential_considerations || aiReport.differentialDiagnosis).length > 0 && (
                        <div className="space-y-1.5">
                          <span className="text-xs font-semibold text-[#64748B] dark:text-[#94A3B8] block">
                            Differential considerations
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {(aiReport.differential_considerations || aiReport.differentialDiagnosis).map((dd, dIdx) => (
                              <span
                                key={dIdx}
                                className="px-2 py-0.5 rounded text-[11px] font-medium bg-[#F1F5F9] dark:bg-[#1E293B] text-[#334155] dark:text-[#E2E8F0]"
                              >
                                {typeof dd === 'string' ? dd : dd.name || dd.diagnosis || dd.condition}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Recommended Next Steps */}
                      {(aiReport.recommendations || aiReport.recommended_next_steps) && (aiReport.recommendations || aiReport.recommended_next_steps).length > 0 && (
                        <div className="space-y-1.5">
                          <span className="text-xs font-semibold text-[#64748B] dark:text-[#94A3B8] block">
                            Recommended next steps
                          </span>
                          <ul className="space-y-1 text-[#475569] dark:text-[#94A3B8]">
                            {(aiReport.recommendations || aiReport.recommended_next_steps).map((rec, rIdx) => (
                              <li key={rIdx} className="flex items-start gap-1.5">
                                <span className="text-[#246BFD] font-bold mt-0.5">&bull;</span>
                                <span>{typeof rec === 'string' ? rec : rec.action || rec.step}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Toggle button */}
                  {!isReceptionist && (hasAi || visit.diagnosis) && (
                    <button
                      type="button"
                      onClick={() => setIsImpressionExpanded(!isImpressionExpanded)}
                      className="text-[11px] font-semibold text-[#154CC1] dark:text-[#88ACFC] hover:underline cursor-pointer flex items-center gap-1 pt-1"
                    >
                      <span>{isImpressionExpanded ? 'Show less' : 'View full findings & region analysis'}</span>
                      {isImpressionExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}
                </div>
              )}

              {/* ── Section 3: Attending Notes ── */}
              {visit.doctor_notes && (
                <div className="py-4 space-y-1">
                  <span className="text-xs font-semibold text-[#64748B] dark:text-[#94A3B8] block">
                    Attending physician notes
                  </span>
                  <p className={`text-xs leading-relaxed italic ${activeDarkMode ? 'text-[#94A3B8]' : 'text-[#475569]'}`}>
                    "{visit.doctor_notes}"
                  </p>
                </div>
              )}

              {/* ── Section 4: Prescriptions & Medications ── */}
              <div className="py-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <h4 className={`text-xs font-semibold ${
                      activeDarkMode ? 'text-white' : 'text-[#16233B]'
                    }`}>
                      Prescriptions ({meds.length})
                    </h4>
                  </div>

                  {meds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => onOpenPrescription && onOpenPrescription(visit)}
                      className={`px-2.5 py-1 text-xs font-semibold rounded-lg border transition-all cursor-pointer flex items-center gap-1.5 ${
                        activeDarkMode
                          ? 'bg-[#181F2E] text-white border-[#2E3B52] hover:bg-[#20293D]'
                          : 'bg-white text-[#16233B] border-[#DCE2EA] hover:bg-[#F8FAFC] shadow-2xs'
                      }`}
                    >
                      <Printer className="w-3.5 h-3.5 text-[#246BFD]" />
                      <span>Print Slip</span>
                    </button>
                  )}
                </div>

                {meds.length > 0 ? (
                  <div className="divide-y divide-[#F1F5F9] dark:divide-[#1F2937]">
                    {meds.map((m, idx) => (
                      <div key={idx} className="py-2.5 flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className={`font-semibold text-xs ${
                              activeDarkMode ? 'text-white' : 'text-[#16233B]'
                            }`}>
                              {m.name || m.drug_name}
                            </span>
                            {m.dosage && (
                              <span className="font-mono text-[10.5px] px-1.5 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-medium">
                                {m.dosage}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                            <span>{m.frequency || m.timesPerDay || 'As directed'}</span>
                            {m.duration && <span> &bull; {m.duration}</span>}
                            {m.instructions && <span> &bull; {m.instructions}</span>}
                          </p>
                        </div>
                        <span className="text-[10px] font-mono text-[#94A3B8] shrink-0">
                          #{idx + 1}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-[#94A3B8] italic py-0.5">
                    No medications prescribed during this visit.
                  </p>
                )}
              </div>

              {/* ── Section 5: Studies & Diagnostic Artifacts ── */}
              <div className="py-4 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                  {/* Scans Column */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <h4 className={`text-xs font-semibold ${
                        activeDarkMode ? 'text-white' : 'text-[#16233B]'
                      }`}>
                        Image scans ({scans.length})
                      </h4>
                      {scans.length > 0 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (onOpenScans) onOpenScans(visit, scans[0]);
                          }}
                          className="text-[11px] font-semibold text-[#154CC1] dark:text-[#88ACFC] hover:underline cursor-pointer flex items-center gap-1"
                        >
                          <span>Viewer</span>
                          <ArrowUpRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>

                    {scans.length > 0 ? (
                      <div className="space-y-1">
                        {scans.map((scan, sIdx) => {
                          const thumbUrl = resolveMediaUrl(scan.preview_url || scan.preview_image_path || scan.file_path || scan.url);
                          return (
                            <div
                              key={scan.id || scan.scan_id || sIdx}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (onOpenScans) onOpenScans(visit, scan);
                              }}
                              className={`p-2 rounded-lg flex items-center gap-2.5 transition-colors cursor-pointer group ${
                                activeDarkMode ? 'hover:bg-[#181F2E]' : 'hover:bg-[#F8FAFC]'
                              }`}
                            >
                              <div className="w-10 h-10 rounded-md bg-[#0B0F19] flex items-center justify-center shrink-0 overflow-hidden text-white border border-[#1E293B]">
                                {thumbUrl ? (
                                  <img
                                    src={thumbUrl}
                                    alt="Scan"
                                    className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                                    onError={(e) => {
                                      e.target.onerror = null;
                                      e.target.style.display = 'none';
                                    }}
                                  />
                                ) : (
                                  <ScanLine className="w-4 h-4 text-[#93C5FD]" />
                                )}
                              </div>
                              <div className="min-w-0 flex-1">
                                <span className={`font-semibold text-xs block truncate ${
                                  activeDarkMode ? 'text-white' : 'text-[#16233B]'
                                }`}>
                                  {scan.modality || 'Imaging'} · {scan.anatomical_region || 'Study'}
                                </span>
                                <span className="text-[10px] text-[#64748B] dark:text-[#94A3B8] font-mono block">
                                  {formatAuditDate(scan.study_date)}
                                </span>
                              </div>
                              <ChevronRight className="w-3.5 h-3.5 text-[#94A3B8] group-hover:text-[#246BFD] group-hover:translate-x-0.5 transition-all shrink-0" />
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="text-xs text-[#94A3B8] italic py-0.5">
                        No image scans recorded
                      </p>
                    )}
                  </div>

                  {/* PDF Reports Column */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <h4 className={`text-xs font-semibold ${
                        activeDarkMode ? 'text-white' : 'text-[#16233B]'
                      }`}>
                        PDF files ({reports.length})
                      </h4>
                      {reports.length > 0 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (onOpenReports) onOpenReports(visit, reports[0]);
                          }}
                          className="text-[11px] font-semibold text-[#154CC1] dark:text-[#88ACFC] hover:underline cursor-pointer flex items-center gap-1"
                        >
                          <span>Open</span>
                          <ArrowUpRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>

                    {reports.length > 0 ? (
                      <div className="space-y-1">
                        {reports.map((report, rIdx) => (
                          <div
                            key={report.id || rIdx}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (onOpenReports) onOpenReports(visit, report);
                            }}
                            className={`p-2 rounded-lg flex items-center justify-between gap-2.5 transition-colors cursor-pointer group ${
                              activeDarkMode ? 'hover:bg-[#181F2E]' : 'hover:bg-[#F8FAFC]'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="w-8 h-8 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
                                <FileText className="w-4 h-4" />
                              </div>
                              <div className="min-w-0">
                                <span className={`font-semibold text-xs block truncate ${
                                  activeDarkMode ? 'text-white' : 'text-[#16233B]'
                                }`}>
                                  {report.title || report.name || `Report_${rIdx + 1}.pdf`}
                                </span>
                                <span className="text-[10px] text-[#64748B] dark:text-[#94A3B8] font-mono block">
                                  {report.date ? formatAuditDate(report.date) : 'PDF Document'}
                                </span>
                              </div>
                            </div>
                            <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 group-hover:underline shrink-0">
                              Open
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-[#94A3B8] italic py-0.5">
                        No PDF reports attached
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {/* ── Section 6: Chronological Audit Event Trail ── */}
              {auditEvents.length > 0 && (
                <div className="py-4 space-y-3">
                  <h4 className={`text-xs font-semibold ${
                    activeDarkMode ? 'text-white' : 'text-[#16233B]'
                  }`}>
                    Encounter event log
                  </h4>

                  <div className="relative pl-5 space-y-3.5 pt-1 before:absolute before:left-[5px] before:top-2 before:bottom-2 before:w-px before:bg-[#E2E8F0] dark:before:bg-[#1F2937]">
                    {auditEvents.map((evt, eIdx) => (
                      <div key={eIdx} className="relative">
                        <div className="absolute -left-[19px] top-1 w-2 h-2 rounded-full bg-[#246BFD] ring-2 ring-white dark:ring-[#111827]" />
                        <div className={`text-xs font-semibold ${
                          activeDarkMode ? 'text-white' : 'text-[#16233B]'
                        }`}>
                          {evt.title}
                        </div>
                        <div className="text-[10.5px] text-[#64748B] dark:text-[#94A3B8] flex items-center gap-1.5 mt-0.5 font-mono">
                          <span>{evt.actor}</span>
                          {evt.time && <span>&bull; {formatAuditDateTime(evt.time)}</span>}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
