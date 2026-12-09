import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext';

export default function InsightsPanel({
  study,
  onOpenVerifyModal,
  onOpenRagModal,
  onAnalyze,
  isAnalyzing,
}) {
  const { hasModuleAccess, canAccess, hospitalTier } = useAuth();
  const canRag = (hasModuleAccess ? hasModuleAccess('rag_chat') : true) && (canAccess ? canAccess('rag_medical_knowledge') : true);

  const [filterTab, setFilterTab] = useState('ALL'); // 'ALL' | 'ABNORMAL' | 'MEASUREMENTS'
  const [showPromptDetails, setShowPromptDetails] = useState(false);

  const clinicalContext = study?.file_metadata?.clinical_context;
  const promptPreview = study?.file_metadata?.prompt_preview;

  const aiOutput = study?.ai_structured_output;
  const isVerified = study?.status === 'VERIFIED';
  const hasFlags = study?.has_critical_red_flag;
  const hasDiscrepancy = study?.has_report_discrepancy;
  const isGeneral =
    study?.report_type === 'General' ||
    String(study?.modality || '').toLowerCase().includes('general') ||
    String(study?.modality || '').toLowerCase().includes('lab');

  const isBlank = (val) => {
    if (val === null || val === undefined) return true;
    const s = String(val).trim().toLowerCase();
    return s === '' || s === 'n/a' || s === 'none' || s === 'null' || s === 'not assessed' || s === 'not evaluated';
  };

  const redFlags = (aiOutput?.critical_red_flags || []).filter(rf => !isBlank(typeof rf === 'string' ? rf : rf.flag));
  const discrepancies = (aiOutput?.discrepancy_alerts || []).filter(da => !isBlank(typeof da === 'string' ? da : da.discrepancy_detail));
  const measurements = (aiOutput?.key_measurements || []).filter(km => !isBlank(km?.name) && !isBlank(km?.value_raw));
  const systematic = (aiOutput?.systematic_findings || []).filter(sf => {
    if (isBlank(sf?.observation)) return false;
    if (isGeneral) {
      const c = String(sf?.category || '').toLowerCase();
      if (c.includes('airway') || c.includes('breathing') || c.includes('cardiac') || c.includes('diaphragm') || c.includes('skeleton') || c.includes('edges')) {
        const obs = String(sf?.observation || '').toLowerCase();
        if (!obs.includes('mg/dl') && !obs.includes('mmol/l') && !obs.includes('g/dl') && !obs.includes('wbc') && !obs.includes('platelet') && !obs.includes('hb')) {
          return false;
        }
      }
    }
    return true;
  });
  const executiveSummary = (aiOutput?.executive_summary || []).filter(s => !isBlank(s));
  const differentials = (aiOutput?.differential_considerations || []).filter(d => !isBlank(typeof d === 'string' ? d : d.name));
  const nextSteps = (aiOutput?.recommended_next_steps || []).filter(s => !isBlank(s));
  const rawPrior = aiOutput?.comparison_with_prior;
  const priorDelta = isBlank(rawPrior) || String(rawPrior).toLowerCase().includes('none on record') ? null : rawPrior;

  // Filtered systematic findings
  const filteredFindings = systematic.filter((item) => {
    if (filterTab === 'ABNORMAL') {
      return item.status !== 'Normal';
    }
    return true;
  });

  const getStatusBadge = (status) => {
    switch (status) {
      case 'Critical':
        return (
          <span className="inline-flex items-center px-1.5 py-0.5 text-[10.5px] font-semibold text-red-700 bg-red-50 border border-red-200 rounded">
            Critical
          </span>
        );
      case 'Moderate_Abnormality':
        return (
          <span className="inline-flex items-center px-1.5 py-0.5 text-[10.5px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded">
            Moderate
          </span>
        );
      case 'Mild_Abnormality':
        return (
          <span className="inline-flex items-center px-1.5 py-0.5 text-[10.5px] font-semibold text-brand-600 bg-brand-100 border border-brand-200 rounded">
            Mild
          </span>
        );
      case 'Normal':
      default:
        return (
          <span className="inline-flex items-center px-1.5 py-0.5 text-[10.5px] font-medium text-brand-400 bg-surface-subtle border border-border-subtle rounded">
            Normal
          </span>
        );
    }
  };

  return (
    <div className="flex flex-col h-full bg-white border border-border-subtle rounded overflow-hidden shadow-xs font-sans">
      {/* Header bar */}
      <div className="flex items-center justify-between px-4 py-3 bg-surface-subtle border-b border-border-subtle gap-3">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="text-xs font-semibold text-brand-500">
              Structured clinical insights
            </span>
            {isVerified ? (
              <span className="inline-flex items-center px-2 py-0.5 text-[10px] font-semibold text-brand-600 bg-brand-100 border border-brand-200 rounded">
                Verified by {study.verified_by || 'Attending MD'}
              </span>
            ) : (
              <span className="inline-flex items-center px-2 py-0.5 text-[10px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded">
                AI Draft — Requires Doctor Verification
              </span>
            )}
          </div>
          <p className="text-xs text-brand-400">
            Modality: <strong className="text-brand-600">{study?.modality}</strong> · Region: <strong className="text-brand-600">{study?.anatomical_region}</strong>
          </p>
        </div>

        <div className="flex items-center gap-2">
          {study?.status === 'UPLOADED' && (
            <button
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-brand-500 text-white rounded hover:bg-brand-600 transition-colors shadow-xs"
              onClick={() => onAnalyze(study.scan_id)}
              disabled={isAnalyzing}
            >
              {isAnalyzing ? 'Analyzing Study...' : 'Run AI Analysis'}
            </button>
          )}

          {!isVerified && aiOutput && (
            <button
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-brand-500 text-white rounded hover:bg-brand-600 transition-colors shadow-xs cursor-pointer"
              onClick={onOpenVerifyModal}
            >
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <polyline points="20 6 9 17 4 12" />
              </svg>
              Doctor Sign-Off
            </button>
          )}

          {isVerified && canRag && (
            <button
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white text-brand-500 border border-border-medium rounded hover:bg-surface-hover transition-colors cursor-pointer"
              onClick={onOpenRagModal}
            >
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" y1="15" x2="12" y2="3" />
              </svg>
              RAG Markdown
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-4">
        {/* Clinical Synthesized Context Wireup Card */}
        {clinicalContext && (
          <div className="flex flex-col gap-2 p-3 bg-surface-subtle border border-border-subtle rounded text-xs shadow-2xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 font-semibold text-xs text-brand-600">
                <span className="w-2 h-2 rounded-full bg-emerald-600"></span>
                <span>Clinical context wireup</span>
              </div>
              <button
                type="button"
                onClick={() => setShowPromptDetails(!showPromptDetails)}
                className="text-[10px] text-emerald-800 hover:text-emerald-950 font-medium cursor-pointer underline underline-offset-2"
              >
                {showPromptDetails ? 'Hide Prompt Context' : 'View Synthesized Prompt'}
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2 text-[11px] text-brand-500 pt-1.5 border-t border-border-subtle">
              <div>
                <span className="text-brand-400 block text-[10px]">Protocol:</span>
                <span className="font-semibold text-brand-600">{clinicalContext.protocol_name || study?.modality}</span>
              </div>
              <div>
                <span className="text-brand-400 block text-[10px]">Demographics:</span>
                <span className="font-semibold text-brand-600">{clinicalContext.cohort || `${study?.age} yrs`} · {study?.gender}</span>
              </div>
              <div>
                <span className="text-brand-400 block text-[10px]">Analysis Mode:</span>
                <span className="font-semibold text-brand-600">
                  {clinicalContext.has_report ? 'Dual-Stream Verification' : 'Primary Scan Reading'}
                </span>
              </div>
            </div>
            {showPromptDetails && promptPreview && (
              <div className="mt-2 p-2.5 bg-white border border-border-subtle rounded text-[10px] font-mono text-zinc-700 max-h-48 overflow-y-auto whitespace-pre-wrap leading-relaxed select-text">
                {promptPreview}
              </div>
            )}
          </div>
        )}

        {/* Phase 4: Critical Red-Flag Banner (Crimson alert pinned to top) */}

        {hasFlags && redFlags.length > 0 && (
          <div className="flex items-start gap-3 p-3 bg-red-50 border border-red-200 rounded text-red-700">
            <div className="pt-0.5 shrink-0">
              <svg className="w-4.5 h-4.5 stroke-current" viewBox="0 0 24 24" fill="none" strokeWidth="2">
                <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                <line x1="12" y1="9" x2="12" y2="13" />
                <line x1="12" y1="17" x2="12.01" y2="17" />
              </svg>
            </div>
            <div className="flex flex-col gap-1 text-xs">
              <strong className="text-xs font-semibold text-red-800">
                Critical clinical alert
              </strong>
              {redFlags.map((rf, idx) => (
                <div key={idx} className="flex flex-col gap-0.5">
                  <span className="font-semibold text-red-900">{rf.flag}</span>
                  <span className="text-[11px] text-red-700">Recommendation: {rf.recommended_action}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Examination & Technical Quality Card (Phase 4 Standardized Report Section 1) */}
        {(study?.aiAnalysis?.examination_technique || study?.aiAnalysis?.technical_limitations) && (
          <div className="flex flex-col gap-1.5 p-3 bg-surface-subtle border border-border-subtle rounded text-xs">
            <div className="flex items-center justify-between text-xs font-semibold text-brand-600">
              <span>{isGeneral ? '1. Document & specimen evaluation' : '1. Examination technique & quality'}</span>
              <span className="text-[10px] font-medium text-brand-400">
                Quality: {study.aiAnalysis.image_quality || 'Diagnostic'}
              </span>
            </div>
            {study.aiAnalysis.examination_technique && (
              <p className="text-brand-700 leading-snug">
                <strong className="font-semibold text-brand-900">Technique: </strong>
                {study.aiAnalysis.examination_technique}
              </p>
            )}
            {study.aiAnalysis.technical_limitations && (
              <p className="text-brand-600 leading-snug text-[11.5px] italic">
                <strong className="font-semibold text-brand-800 not-italic">Limitations: </strong>
                {study.aiAnalysis.technical_limitations}
              </p>
            )}
          </div>
        )}

        {/* Phase 4: Discrepancy Diff Card (Human error caught in transcribed report) */}
        {hasDiscrepancy && discrepancies.length > 0 && (
          <div className="flex flex-col gap-2.5 p-3.5 bg-amber-50 border border-amber-200 rounded">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-800">
              <svg className="w-4 h-4 stroke-current" viewBox="0 0 24 24" fill="none" strokeWidth="2">
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
              <span>Human report discrepancy detected</span>
              <span className="inline-flex items-center px-1.5 py-0.5 text-[9px] font-semibold bg-amber-100 text-amber-900 rounded">
                High Risk
              </span>
            </div>

            {discrepancies.map((disc, idx) => (
              <div key={idx} className="flex flex-col gap-2">
                <p className="text-xs text-amber-900 leading-relaxed font-medium">
                  {disc.discrepancy_detail}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div className="bg-white border border-amber-200 rounded p-2 text-xs">
                    <span className="block text-[10px] font-semibold text-brand-400 mb-1">
                      Extracted findings body:
                    </span>
                    <p className="text-brand-700 italic leading-snug">"{disc.finding_text}"</p>
                  </div>
                  <div className="bg-white border border-amber-200 rounded p-2 text-xs">
                    <span className="block text-[10px] font-semibold text-brand-400 mb-1">
                      Summary impression:
                    </span>
                    <p className="text-brand-700 italic leading-snug">"{disc.impression_text}"</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Executive Summary (3-bullet clinical synthesis) */}
        {executiveSummary.length > 0 && (
          <div className="flex flex-col gap-2">
            <h4 className="text-xs font-semibold text-brand-500">
              Clinical executive summary
            </h4>
            <ul className="flex flex-col gap-1.5 bg-surface-subtle border border-border-subtle rounded p-3 text-xs text-brand-700 leading-relaxed">
              {executiveSummary.map((item, i) => (
                <li key={i} className="relative pl-3.5 before:content-['•'] before:absolute before:left-0 before:text-brand-300 before:font-bold">
                  {item}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Longitudinal Delta Comparison */}
        {priorDelta && (
          <div className="bg-[#F8FAF8] border-l-4 border-brand-400 p-2.5 rounded-r flex flex-col gap-1">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-brand-500">
              <svg className="w-3.5 h-3.5 stroke-current" viewBox="0 0 24 24" fill="none" strokeWidth="2">
                <circle cx="12" cy="12" r="10" />
                <polyline points="12 6 12 12 14 14" />
              </svg>
              <span>Longitudinal Comparison with Prior Study</span>
            </div>
            <p className="text-xs text-brand-700 leading-relaxed">{priorDelta}</p>
          </div>
        )}

        {/* Quantitative Measurements Bar & Filter Tabs */}
        {(systematic.length > 0 || measurements.length > 0) && (
          <div className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-semibold text-brand-500">
                {isGeneral ? 'Laboratory & clinical biomarker observations' : 'Systematic rubric observations'}
              </h4>
            <div className="flex gap-1">
              <button
                className={`px-2 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                  filterTab === 'ALL'
                    ? 'bg-brand-500 text-white font-semibold'
                    : 'bg-white text-brand-400 border border-border-medium hover:bg-surface-hover'
                }`}
                onClick={() => setFilterTab('ALL')}
              >
                All ({systematic.length})
              </button>
              <button
                className={`px-2 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                  filterTab === 'ABNORMAL'
                    ? 'bg-brand-500 text-white font-semibold'
                    : 'bg-white text-brand-400 border border-border-medium hover:bg-surface-hover'
                }`}
                onClick={() => setFilterTab('ABNORMAL')}
              >
                Abnormal ({systematic.filter((s) => s.status !== 'Normal').length})
              </button>
              <button
                className={`px-2 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                  filterTab === 'MEASUREMENTS'
                    ? 'bg-brand-500 text-white font-semibold'
                    : 'bg-white text-brand-400 border border-border-medium hover:bg-surface-hover'
                }`}
                onClick={() => setFilterTab('MEASUREMENTS')}
              >
                Measurements ({measurements.length})
              </button>
            </div>
          </div>

          {/* Measurements View */}
          {filterTab === 'MEASUREMENTS' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {measurements.length === 0 ? (
                <p className="text-xs text-brand-400 italic p-2">No numerical measurements extracted.</p>
              ) : (
                measurements.map((m, idx) => (
                  <div
                    key={idx}
                    className={`flex flex-col gap-1 p-2.5 rounded border ${
                      m.is_abnormal
                        ? 'bg-red-50 border-red-200'
                        : 'bg-surface-subtle border-border-subtle'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-brand-700">{m.name}</span>
                      {m.is_abnormal ? (
                        <span className="inline-flex items-center px-1.5 py-0.5 text-[9px] font-bold text-red-700 bg-red-100 rounded">
                          Abnormal
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-1.5 py-0.5 text-[9px] font-bold text-brand-600 bg-brand-100 rounded">
                          Normal
                        </span>
                      )}
                    </div>
                    <div className="text-lg font-bold text-brand-700">{m.value_raw}</div>
                    <div className="text-[10px] text-brand-400">Ref: {m.normal_reference_range}</div>
                  </div>
                ))
              )}
            </div>
          ) : (
            /* Organ / Systematic Protocol Cards */
            <div className="flex flex-col gap-2">
              {filteredFindings.length === 0 ? (
                <p className="text-xs text-brand-400 italic p-2">No abnormal findings matching filter.</p>
              ) : (
                filteredFindings.map((item, idx) => (
                  <div
                    key={idx}
                    className="flex items-start justify-between p-2.5 bg-white border border-border-subtle rounded gap-3 hover:border-border-medium transition-colors"
                  >
                    <div className="flex flex-col min-w-32">
                      <span className="text-[10px] text-brand-400 font-medium">
                        {item.category}
                      </span>
                      <strong className="text-xs text-brand-700 font-semibold">{item.organ_or_region}</strong>
                    </div>
                    <div className="flex-1">
                      <div className="flex items-center gap-1.5 mb-1">
                        {item.source_attribution === 'VISUAL_SCAN' ? (
                          <span className="inline-flex items-center text-[9px] font-mono font-medium px-1.5 py-0.2 rounded bg-sky-50 text-sky-700 border border-sky-200">
                            [VISUAL SCAN]
                          </span>
                        ) : item.source_attribution === 'ATTACHED_PDF_REPORT' ? (
                          <span className="inline-flex items-center text-[9px] font-mono font-medium px-1.5 py-0.2 rounded bg-purple-50 text-purple-700 border border-purple-200">
                            [DOC REPORT]
                          </span>
                        ) : item.source_attribution === 'PATIENT_RECORD' ? (
                          <span className="inline-flex items-center text-[9px] font-mono font-medium px-1.5 py-0.2 rounded bg-amber-50 text-amber-700 border border-amber-200">
                            [HISTORICAL CHART]
                          </span>
                        ) : null}
                      </div>
                      <p className="text-xs text-brand-700 leading-relaxed">{item.observation}</p>
                    </div>
                    <div className="shrink-0">{getStatusBadge(item.status)}</div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
        )}

        {/* Differential & Next Steps */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-1">
          {differentials.length > 0 && (
            <div className="bg-surface-subtle border border-border-subtle rounded p-3 flex flex-col gap-1.5">
              <h5 className="text-xs font-semibold text-brand-500">
                Differential considerations
              </h5>
              <ul className="list-disc pl-4 text-xs text-brand-700 flex flex-col gap-1">
                {differentials.map((d, idx) => (
                  <li key={idx}>{d}</li>
                ))}
              </ul>
            </div>
          )}

          {nextSteps.length > 0 && (
            <div className="bg-surface-subtle border border-border-subtle rounded p-3 flex flex-col gap-1.5">
              <h5 className="text-xs font-semibold text-brand-500">
                Recommended next steps
              </h5>
              <ul className="list-disc pl-4 text-xs text-brand-700 flex flex-col gap-1">
                {nextSteps.map((s, idx) => (
                  <li key={idx}>{s}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
        {/* Legal & CDS Regulatory Disclaimer (Phase 4 Standardized Report Section 6) */}
        <div className="p-2.5 rounded bg-slate-50 border border-slate-200/80 text-[10.5px] text-slate-500 leading-relaxed text-center">
          <p>
            {study?.aiAnalysis?.legal_disclaimer ||
              'AI-assisted diagnostic observation draft intended exclusively for review by a licensed clinician. Does not constitute a final diagnosis or treatment order.'}
          </p>
        </div>
      </div>
    </div>
  );
}
