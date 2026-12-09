import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  FileText,
  Printer,
  Save,
  RotateCcw,
  Download,
  Upload,
  CheckCircle2,
  AlertCircle,
  ArrowUp,
  ArrowDown,
  Layout,
  Type,
  PenTool,
  Sparkles,
  Layers,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Building2,
  Sliders,
  Palette,
  Check,
  ChevronRight,
  ShieldCheck,
  HelpCircle,
  GripVertical,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  PRESCRIPTION_TEMPLATES,
  MOCK_CLINICAL_SCENARIOS,
  getTemplateById,
  layoutSourceLabel,
} from '../../prescriptions/templates/prescriptionTemplatesCatalog.js';
import {
  fetchHospitalLayoutMeta,
  saveHospitalLayout,
  resetHospitalLayout,
  getStoredLayout,
  exportLayoutToJson,
  importLayoutFromJson,
} from '../../prescriptions/prescriptionLayoutStore.js';
import PrescriptionPaperCanvas from './PrescriptionPaperCanvas.jsx';
import { useAppSettings } from '../../../context/AppSettingsContext';
import { useAuth } from '../../../context/AuthContext';

/**
 * Curated Medical Color Swatches for quick brand picking
 */
const BRAND_SWATCHES = [
  { name: 'Hospital Navy', hex: '#1D3463' },
  { name: 'Clinical Teal', hex: '#0F766E' },
  { name: 'Cobalt Medical', hex: '#2563EB' },
  { name: 'Surgical Slate', hex: '#334155' },
  { name: 'Cardio Crimson', hex: '#881337' },
  { name: 'Diagnostic Emerald', hex: '#059669' },
];

/**
 * Studio Modes
 */
const SECTION_CATALOG = [
  { id: 'demographics', title: 'Patient information', showVitals: true, showAllergies: true },
  { id: 'physician', title: 'Attending physician', showLicense: true, showDegree: true },
  { id: 'impression', title: 'Clinical impression' },
  { id: 'medications', title: 'Medications' },
  { id: 'investigations', title: 'Investigations' },
  { id: 'advice', title: 'Advice and follow-up' },
  { id: 'footer_signatures', title: 'Signature' },
];

const MODES = [
  { id: 'letterhead', label: 'Letterhead', icon: PenTool, desc: 'Hospital name, logo, and whether the header prints' },
  { id: 'page', label: 'Page', icon: Layout, desc: 'Paper size, margins, section order, and the medicine table' },
  { id: 'look', label: 'Look', icon: Type, desc: 'Type, color, and the signature block' },
  { id: 'templates', label: 'Templates', icon: Sparkles, desc: 'Start from a preset. Publish before other workstations change.' },
];

function normalizeLoadedLayout(layout) {
  const clean = layout?.layout?.paper ? layout.layout : layout;
  if (!clean || typeof clean !== 'object') return layout;
  const known = PRESCRIPTION_TEMPLATES.some((tmpl) => tmpl.id === clean.templateId);
  return {
    ...clean,
    templateId: clean.templateId || 'custom',
    baseTemplateId: clean.baseTemplateId || (known ? clean.templateId : null),
  };
}

export default function PrescriptionLayoutStudio({
  hospitalId,
  hospitalName = 'Life Care Medico Hospital',
  onClose,
  isSuperadmin = false,
}) {
  const { activeTheme, logoConfig } = useAppSettings();
  const { token } = useAuth();
  const canvasRef = useRef(null);
  const fileInputRef = useRef(null);
  const stageRef = useRef(null);
  const zoomPinnedRef = useRef(false);

  const [layout, setLayout] = useState(() => {
    const stored = getStoredLayout(hospitalId);
    return normalizeLoadedLayout(stored?.paper ? stored : getTemplateById('apollo-standard'));
  });
  const [initialLayout, setInitialLayout] = useState(() => {
    const stored = getStoredLayout(hospitalId);
    return normalizeLoadedLayout(stored?.paper ? stored : getTemplateById('apollo-standard'));
  });
  const [activeMode, setActiveMode] = useState('letterhead');
  const [activeScenarioKey, setActiveScenarioKey] = useState('internal_medicine');
  const [zoomLevel, setZoomLevel] = useState(0.85);

  const fitZoomToStage = () => {
    const stage = stageRef.current;
    if (!stage) return;
    const size = layout?.paper?.size;
    const mm = size === 'Letter' ? 215.9 : size === 'A5' ? 148 : 210;
    const paperPx = (mm * 96) / 25.4;
    const available = Math.max(240, stage.clientWidth - 40);
    const fit = Math.min(0.85, Math.max(0.4, Math.round(((available - 8) / paperPx) * 20) / 20));
    setZoomLevel(fit);
  };

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return undefined;
    const onResize = () => {
      if (zoomPinnedRef.current) return;
      fitZoomToStage();
    };
    onResize();
    const observer = new ResizeObserver(onResize);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [layout?.paper?.size]);

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [syncState, setSyncState] = useState('local');
  const [toastMessage, setToastMessage] = useState(null);
  const [errorMessage, setErrorMessage] = useState(null);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [draggedIdx, setDraggedIdx] = useState(null);
  const [dragOverIdx, setDragOverIdx] = useState(null);

  useEffect(() => {
    let isMounted = true;
    async function loadBackendLayout() {
      setIsLoading(true);
      try {
        const meta = await fetchHospitalLayoutMeta(hospitalId, token, isSuperadmin);
        const remote = meta?.layout;
        const resolved = remote?.paper ? remote : (remote?.layout?.paper ? remote.layout : null);
        if (isMounted && resolved) {
          const normalized = normalizeLoadedLayout(resolved);
          setLayout(normalized);
          setInitialLayout(normalized);
          setSyncState(meta.remote ? 'published' : 'local');
        } else if (isMounted) {
          setSyncState('local');
        }
      } catch (err) {
        console.warn('[PrescriptionLayoutStudio] Failed to load remote layout:', err);
        if (isMounted) setSyncState('local');
      } finally {
        if (isMounted) setIsLoading(false);
      }
    }
    loadBackendLayout();
    return () => {
      isMounted = false;
    };
  }, [hospitalId, token, isSuperadmin]);

  const isDirty = useMemo(() => {
    return JSON.stringify(layout) !== JSON.stringify(initialLayout);
  }, [layout, initialLayout]);

  const statusLabel = isLoading
    ? 'Loading published layout'
    : isDirty
      ? 'Unsaved changes'
      : syncState === 'local'
        ? 'Saved on this computer only'
        : 'Published';

  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  const editLayout = (recipe) => {
    setLayout((prev) => {
      const next = recipe(prev);
      if (!next || next === prev) return prev;
      const baseId =
        prev.baseTemplateId ||
        (prev.templateId && prev.templateId !== 'custom' ? prev.templateId : null);
      return {
        ...next,
        baseTemplateId: baseId,
        templateId: 'custom',
      };
    });
  };

  const updatePaper = (patch) => {
    editLayout((prev) => ({
      ...prev,
      paper: { ...(prev?.paper || {}), ...patch },
    }));
  };

  const updateHeader = (patch) => {
    editLayout((prev) => ({
      ...prev,
      header: { ...(prev?.header || {}), ...patch },
    }));
  };

  const updateMedicationTable = (patch) => {
    editLayout((prev) => ({
      ...prev,
      medicationTable: { ...(prev?.medicationTable || {}), ...patch },
    }));
  };

  const updateFooter = (patch) => {
    editLayout((prev) => ({
      ...prev,
      footer: { ...(prev?.footer || {}), ...patch },
    }));
  };

  const updateStyling = (patch) => {
    editLayout((prev) => ({
      ...prev,
      styling: { ...(prev?.styling || {}), ...patch },
    }));
  };

  const updateSection = (sectionId, patch) => {
    editLayout((prev) => ({
      ...prev,
      sections: (prev?.sections || []).map((section) =>
        section.id === sectionId ? { ...section, ...patch } : section
      ),
    }));
  };

  const removeSection = (sectionId) => {
    editLayout((prev) => ({
      ...prev,
      sections: (prev?.sections || []).map((section) =>
        section.id === sectionId ? { ...section, visible: false } : section
      ),
    }));
  };

  const addSection = (sectionId) => {
    editLayout((prev) => {
      const sections = Array.isArray(prev?.sections) ? [...prev.sections] : [];
      const existingIndex = sections.findIndex((section) => section.id === sectionId);
      if (existingIndex >= 0) {
        sections[existingIndex] = { ...sections[existingIndex], visible: true };
        return { ...prev, sections };
      }
      const catalog = SECTION_CATALOG.find((section) => section.id === sectionId);
      if (!catalog) return prev;
      sections.push({ ...catalog, visible: true });
      return { ...prev, sections };
    });
  };

  const moveSection = (index, direction) => {
    editLayout((prev) => {
      const sections = Array.isArray(prev?.sections) ? [...prev.sections] : [];
      const visibleIndexes = sections
        .map((section, sectionIndex) => (section.visible === false ? null : sectionIndex))
        .filter((sectionIndex) => sectionIndex !== null);
      const position = visibleIndexes.indexOf(index);
      const targetPosition = position + direction;
      if (position < 0 || targetPosition < 0 || targetPosition >= visibleIndexes.length) return prev;
      const targetIndex = visibleIndexes[targetPosition];
      const temp = sections[index];
      sections[index] = sections[targetIndex];
      sections[targetIndex] = temp;
      return { ...prev, sections };
    });
  };

  const handleSectionDrop = (fromIdx, toIdx) => {
    if (fromIdx === null || toIdx === null || fromIdx === toIdx) return;
    editLayout((prev) => {
      const sections = Array.isArray(prev?.sections) ? [...prev.sections] : [];
      const [movedItem] = sections.splice(fromIdx, 1);
      if (movedItem) {
        sections.splice(toIdx, 0, movedItem);
      }
      return { ...prev, sections };
    });
  };

  const handleSaveAndPublish = async () => {
    setIsSaving(true);
    setErrorMessage(null);
    try {
      const cleanLayout = layout?.layout && layout.layout.paper ? layout.layout : layout;
      const res = await saveHospitalLayout(cleanLayout, hospitalId, token, isSuperadmin);
      const savedLayout = normalizeLoadedLayout(res?.layout || cleanLayout);
      setLayout(savedLayout);
      setInitialLayout(savedLayout);
      if (res?.offlineNotice) {
        setSyncState('local');
        showToast(res.offlineNotice);
      } else {
        setSyncState('published');
        showToast('Published. Doctors and reception will print this layout.');
      }
    } catch (err) {
      setErrorMessage(err.message || 'Failed to save prescription layout.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleReset = async () => {
    setIsSaving(true);
    try {
      const reset = await resetHospitalLayout(hospitalId, token, isSuperadmin);
      const resolved = normalizeLoadedLayout(reset?.layout || reset);
      setLayout(resolved);
      setInitialLayout(resolved);
      setShowResetConfirm(false);
      if (reset?.offlineNotice) {
        setSyncState('local');
        showToast(reset.offlineNotice);
      } else {
        setSyncState('published');
        showToast('Layout reset to Apollo Standard.');
      }
    } catch (err) {
      setErrorMessage(err.message || 'Failed to reset layout.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleApplyPreset = (templateId) => {
    const preset = getTemplateById(templateId);
    if (preset) {
      setLayout(preset);
      showToast(`${preset.name} is in this draft. Publish to update printouts.`);
    }
  };

  const handleExportJson = () => {
    exportLayoutToJson(layout, hospitalName);
    showToast('Exported layout JSON configuration file.');
  };

  const handleImportJsonFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const imported = normalizeLoadedLayout(await importLayoutFromJson(file));
      setLayout(imported);
      showToast(`Imported ${layoutSourceLabel(imported)}. Publish to update printouts.`);
    } catch (err) {
      setErrorMessage(err.message || 'This file is not a prescription layout.');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleTestPrint = () => {
    window.print();
  };

  // Current Scenario
  const activeScenario = MOCK_CLINICAL_SCENARIOS[activeScenarioKey] || MOCK_CLINICAL_SCENARIOS.internal_medicine;

  return (
    <div className="flex flex-col h-full bg-[#F8FAFC] text-[#16233B] relative select-none">
      {typeof document !== 'undefined' && createPortal(
        <>
          <style dangerouslySetInnerHTML={{ __html: `
            #rx-print-mount { display: none; }
            @media print {
              @page {
                size: ${layout?.paper?.size || 'A4'} portrait;
                margin: 0;
              }
              html, body {
                margin: 0 !important;
                padding: 0 !important;
                height: auto !important;
                overflow: hidden !important;
                background: #ffffff !important;
              }
              body > *:not(#rx-print-mount):not(style):not(script) {
                display: none !important;
              }
              #rx-print-mount {
                display: block !important;
                position: static !important;
                width: ${layout?.paper?.size === 'Letter' ? '215.9mm' : layout?.paper?.size === 'A5' ? '148mm' : '210mm'} !important;
                height: calc(${layout?.paper?.size === 'Letter' ? '279.4mm' : layout?.paper?.size === 'A5' ? '210mm' : '297mm'} - 1px) !important;
                margin: 0 !important;
                padding: 0 !important;
                overflow: hidden !important;
                background: #ffffff !important;
                page-break-after: avoid !important;
                break-after: avoid-page !important;
              }
              #rx-print-mount .rx-canvas-zoom {
                transform: none !important;
                zoom: 1 !important;
                display: block !important;
                width: 100% !important;
                height: 100% !important;
                overflow: hidden !important;
              }
              #printable-rx-canvas {
                position: static !important;
                width: 100% !important;
                max-width: 100% !important;
                height: calc(${layout?.paper?.size === 'Letter' ? '279.4mm' : layout?.paper?.size === 'A5' ? '210mm' : '297mm'} - 1px) !important;
                min-height: 0 !important;
                max-height: calc(${layout?.paper?.size === 'Letter' ? '279.4mm' : layout?.paper?.size === 'A5' ? '210mm' : '297mm'} - 1px) !important;
                margin: 0 !important;
                border: 0 !important;
                box-shadow: none !important;
                overflow: hidden !important;
                box-sizing: border-box !important;
                page-break-after: avoid !important;
                page-break-inside: avoid !important;
                break-inside: avoid !important;
                -webkit-print-color-adjust: exact;
                print-color-adjust: exact;
              }
              #printable-rx-canvas table {
                width: 100% !important;
                table-layout: fixed !important;
              }
              #printable-rx-canvas th,
              #printable-rx-canvas td,
              #printable-rx-canvas p,
              #printable-rx-canvas h1,
              #printable-rx-canvas li {
                overflow-wrap: anywhere;
                word-break: break-word;
              }
              table { page-break-inside: auto; break-inside: auto; }
              tr { page-break-inside: avoid; break-inside: avoid; }
              thead { display: table-header-group; }
              .rx-header,
              .rx-section-demographics,
              .rx-section-physician,
              .rx-section-signatures {
                page-break-inside: avoid;
                break-inside: avoid;
              }
            }
          ` }} />
          <div id="rx-print-mount" aria-hidden="true">
            {!isLoading && layout && (
              <PrescriptionPaperCanvas
                layout={layout}
                scenario={activeScenario}
                hospitalName={hospitalName}
                zoom={1}
                logoConfig={logoConfig}
                sheetId="printable-rx-canvas"
              />
            )}
          </div>
        </>,
        document.body
      )}

      {/* ════════════════ TOP STUDIO HEADER & TOOLBAR ════════════════ */}
      <header className="shrink-0 bg-white border-b border-[#DCE2EA] shadow-2xs z-20 print:hidden">
        <div className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-8 h-8 rounded-lg flex items-center justify-center text-white shadow-xs shrink-0"
              style={{ backgroundColor: activeTheme?.primary || '#1D3463' }}
            >
              <FileText className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm font-semibold text-[#16233B]">{hospitalName}</h2>
                <span
                  className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                    isLoading
                      ? 'bg-slate-100 text-[#475569] border-slate-200'
                      : isDirty || syncState === 'local'
                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                        : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  }`}
                >
                  {statusLabel}
                </span>
              </div>
              <p className="text-[11px] text-[#637188] truncate">
                {layoutSourceLabel(layout)}
                <span className="text-[#8A97AB]"> · </span>
                {layout?.paper?.size || 'A4'}
                {layout?.header?.mode === 'preprinted' ? ' pre-printed' : ' digital'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 px-2 py-1 bg-white border border-[#DCE2EA] rounded-lg text-xs">
              <span className="text-[11px] text-[#637188]">Sample patient</span>
              <select
                value={activeScenarioKey}
                onChange={(e) => setActiveScenarioKey(e.target.value)}
                className="text-xs font-medium text-[#16233B] bg-transparent outline-none cursor-pointer"
              >
                <option value="internal_medicine">Adult internal medicine</option>
                <option value="pediatrics">Pediatric bronchitis</option>
                <option value="cardiology">Cardiology hypertension</option>
              </select>
            </label>

            <input
              ref={fileInputRef}
              type="file"
              accept=".json"
              onChange={handleImportJsonFile}
              className="hidden"
            />

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#16233B] bg-white border border-[#DCE2EA] rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 text-[#637188]" />
              <span>Import</span>
            </button>

            <button
              type="button"
              onClick={handleExportJson}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#16233B] bg-white border border-[#DCE2EA] rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#637188]" />
              <span>Export</span>
            </button>

            <button
              type="button"
              onClick={() => setShowResetConfirm(true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#16233B] bg-white border border-[#DCE2EA] rounded-lg hover:bg-rose-50 hover:text-rose-700 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>

            <button
              type="button"
              onClick={handleTestPrint}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-[#16233B] bg-white border border-[#DCE2EA] rounded-lg hover:bg-slate-50 transition-all cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5 text-[#637188]" />
              <span>Print sample</span>
            </button>

            <button
              type="button"
              onClick={handleSaveAndPublish}
              disabled={isSaving || isLoading}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white rounded-lg transition-all cursor-pointer shadow-xs disabled:opacity-50"
              style={{ backgroundColor: activeTheme?.primary || '#1D3463' }}
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isSaving ? 'Publishing...' : 'Publish'}</span>
            </button>

            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="ml-1 text-xs font-medium text-[#637188] hover:text-[#16233B] px-2 py-1 rounded cursor-pointer"
              >
                Exit
              </button>
            )}
          </div>
        </div>

        <div className="px-4 pb-2.5 flex flex-wrap items-center gap-1">
          {MODES.map((mode) => {
            const Icon = mode.icon;
            const isActive = activeMode === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                onClick={() => setActiveMode(mode.id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  isActive
                    ? 'bg-[#F1F5F9] text-[#16233B]'
                    : 'text-[#637188] hover:text-[#16233B] hover:bg-[#F8FAFC]'
                }`}
                title={mode.desc}
              >
                <Icon
                  className="w-3.5 h-3.5"
                  style={isActive ? { color: activeTheme?.primary || '#1D3463' } : {}}
                />
                <span>{mode.label}</span>
              </button>
            );
          })}
        </div>
      </header>

      {/* ── Toast Notifications & Error Banners ── */}
      {toastMessage && (
        <div className="absolute top-14 right-6 z-50 bg-[#16233B] text-white text-xs px-4 py-2.5 rounded-xl shadow-lg flex items-center gap-2 animate-in fade-in slide-in-from-top-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          <span>{toastMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div className="bg-rose-50 border-b border-rose-200 px-4 py-2 text-xs text-rose-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            className="text-[11px] font-bold text-rose-700 hover:underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* ════════════════ WORKSPACE BODY (SPLIT PANE) ════════════════ */}
      <div className="flex-1 flex overflow-hidden">
        {/* ── LEFT PANE: CONTROLS ACCORDION & SETTINGS ── */}
        <aside className="w-[380px] xl:w-[420px] shrink-0 bg-white border-r border-[#DCE2EA] flex flex-col h-full overflow-y-auto">
          {/* Subheader info */}
          <div className="p-4 border-b border-[#DCE2EA] bg-[#F8FAFC]">
            <h3 className="text-xs font-bold text-[#16233B] uppercase tracking-wider flex items-center gap-1.5">
              <span>{MODES.find((m) => m.id === activeMode)?.label}</span>
            </h3>
            <p className="text-[11px] text-[#637188] mt-0.5">
              {MODES.find((m) => m.id === activeMode)?.desc}
            </p>
          </div>

          <div className="p-4 space-y-5">
            {/* ════════════════ MODE 1: WRITE & CONTENT ════════════════ */}
            {activeMode === 'letterhead' && (
              <div className="space-y-4">
                {/* Hospital Identity Fields */}
                <div className="space-y-3">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-[#637188] block">
                    Hospital Branding &amp; Identity
                  </label>

                  <div>
                    <span className="text-[11px] text-[#637188] block mb-1">Hospital / Clinic Display Name</span>
                    <input
                      type="text"
                      value={layout.header?.customHospitalName ?? hospitalName}
                      onChange={(e) => updateHeader({ customHospitalName: e.target.value })}
                      placeholder="e.g. Life Care Medico Hospital"
                      className="w-full text-xs px-3 py-2 border border-[#DCE2EA] rounded-lg outline-none focus:border-[#1D3463] text-[#16233B]"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[11px] text-[#637188]">Tagline</span>
                      <label className="flex items-center gap-1.5 text-[11px] text-[#637188] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={layout.header?.showTagline !== false}
                          onChange={(e) => updateHeader({ showTagline: e.target.checked })}
                          className="rounded border-[#DCE2EA] text-[#1D3463] cursor-pointer"
                        />
                        Show on sheet
                      </label>
                    </div>
                    <input
                      type="text"
                      value={layout.header?.customTagline ?? ''}
                      onChange={(e) => updateHeader({ customTagline: e.target.value })}
                      placeholder="Center for Diagnostic Medicine"
                      className="w-full text-xs px-3 py-2 border border-[#DCE2EA] rounded-lg outline-none focus:border-[#1D3463] text-[#16233B]"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[11px] text-[#637188]">Accreditation</span>
                      <label className="flex items-center gap-1.5 text-[11px] text-[#637188] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={layout.header?.showAccreditation !== false}
                          onChange={(e) => updateHeader({ showAccreditation: e.target.checked })}
                          className="rounded border-[#DCE2EA] text-[#1D3463] cursor-pointer"
                        />
                        Show on sheet
                      </label>
                    </div>
                    <input
                      type="text"
                      value={layout.header?.customAccreditation ?? ''}
                      onChange={(e) => updateHeader({ customAccreditation: e.target.value })}
                      placeholder="NABH accredited facility"
                      className="w-full text-xs px-3 py-2 border border-[#DCE2EA] rounded-lg outline-none focus:border-[#1D3463] text-[#16233B]"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[11px] text-[#637188]">Helpline</span>
                      <label className="flex items-center gap-1.5 text-[11px] text-[#637188] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={layout.header?.showContactInfo !== false}
                          onChange={(e) => updateHeader({ showContactInfo: e.target.checked })}
                          className="rounded border-[#DCE2EA] text-[#1D3463] cursor-pointer"
                        />
                        Show on sheet
                      </label>
                    </div>
                    <input
                      type="text"
                      value={layout.header?.customHelpline ?? ''}
                      onChange={(e) => updateHeader({ customHelpline: e.target.value })}
                      placeholder="+1 (555) 019-2000"
                      className="w-full text-xs px-3 py-2 border border-[#DCE2EA] rounded-lg outline-none focus:border-[#1D3463] text-[#16233B]"
                    />
                  </div>
                </div>

                <hr className="border-[#DCE2EA]" />

                {/* Logo Alignment & Toggles */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#16233B]">Display Hospital Logo</span>
                    <input
                      type="checkbox"
                      checked={layout.header?.showLogo !== false}
                      onChange={(e) => updateHeader({ showLogo: e.target.checked })}
                      className="rounded border-[#DCE2EA] text-[#1D3463] cursor-pointer"
                    />
                  </div>

                  {layout.header?.showLogo !== false && (
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <div>
                        <span className="text-[11px] text-[#637188] block mb-1">Logo Position</span>
                        <select
                          value={layout.header?.logoPosition || 'left'}
                          onChange={(e) => updateHeader({ logoPosition: e.target.value })}
                          className="w-full text-xs px-2.5 py-1.5 border border-[#DCE2EA] rounded-lg bg-white"
                        >
                          <option value="left">Left Aligned</option>
                          <option value="center">Centered</option>
                        </select>
                      </div>

                      <div>
                        <span className="text-[11px] text-[#637188] block mb-1">Logo Size</span>
                        <select
                          value={layout.header?.logoSize || 'medium'}
                          onChange={(e) => updateHeader({ logoSize: e.target.value })}
                          className="w-full text-xs px-2.5 py-1.5 border border-[#DCE2EA] rounded-lg bg-white"
                        >
                          <option value="small">Small (40px)</option>
                          <option value="medium">Medium (48px)</option>
                          <option value="large">Large (64px)</option>
                        </select>
                      </div>
                    </div>
                  )}
                </div>

                <hr className="border-[#DCE2EA]" />

                <div className="space-y-2">
                  <span className="text-xs font-semibold text-[#16233B] block">How the header prints</span>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => updateHeader({ mode: 'digital' })}
                      className={`p-2.5 rounded-xl border text-left cursor-pointer transition-all ${
                        layout.header?.mode !== 'preprinted'
                          ? 'border-[#1D3463] bg-[#E7EEFE]/50 text-[#1D3463] font-semibold'
                          : 'border-[#DCE2EA] bg-white text-[#637188] hover:border-slate-400'
                      }`}
                    >
                      <span className="text-xs font-bold block">Digital header</span>
                      <span className="text-[10px] text-[#637188] mt-0.5 block">
                        Print the name, logo, and contact lines on blank paper.
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => updateHeader({ mode: 'preprinted' })}
                      className={`p-2.5 rounded-xl border text-left cursor-pointer transition-all ${
                        layout.header?.mode === 'preprinted'
                          ? 'border-amber-600 bg-amber-50 text-amber-900 font-semibold'
                          : 'border-[#DCE2EA] bg-white text-[#637188] hover:border-slate-400'
                      }`}
                    >
                      <span className="text-xs font-bold block">Pre-printed pad</span>
                      <span className="text-[10px] text-[#637188] mt-0.5 block">
                        Leave the top blank for stationery that already has a header.
                      </span>
                    </button>
                  </div>
                  {layout.header?.mode === 'preprinted' && (
                    <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-xl space-y-2">
                      <div className="flex items-center justify-between text-xs text-amber-900 font-medium">
                        <span>Top clearance</span>
                        <span className="font-mono font-bold text-amber-700">
                          {layout.header?.preprintedTopOffset || '45mm'}
                        </span>
                      </div>
                      <input
                        type="range"
                        min="20"
                        max="85"
                        step="1"
                        value={parseInt(layout.header?.preprintedTopOffset || '45', 10)}
                        onChange={(e) => updateHeader({ preprintedTopOffset: `${e.target.value}mm` })}
                        className="w-full cursor-pointer accent-amber-600"
                      />
                      <span className="text-[11px] text-amber-800 block">
                        This is the top space the sheet uses in pre-printed mode.
                      </span>
                    </div>
                  )}
                </div>

                <hr className="border-[#DCE2EA]" />

                {/* Patient Demographics & Vitals Toggles */}
                <div className="space-y-2.5">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-[#637188] block">
                    Patient &amp; Clinical Safety Flags
                  </label>

                  <div className="flex items-center justify-between gap-3 p-2 rounded-lg bg-slate-50 border border-[#DCE2EA]">
                    <div>
                      <span className="text-xs font-semibold text-[#16233B] block">Show allergies</span>
                      <span className="text-[10px] text-[#637188]">Print the allergy alert on the sheet</span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={layout.sections?.find((s) => s.id === 'demographics')?.showAllergies !== false}
                      onClick={() => updateSection('demographics', {
                        showAllergies: layout.sections?.find((s) => s.id === 'demographics')?.showAllergies === false,
                      })}
                      className={`relative shrink-0 w-9 h-5 rounded-full cursor-pointer transition-colors ${
                        layout.sections?.find((s) => s.id === 'demographics')?.showAllergies !== false
                          ? 'bg-[#1D3463]'
                          : 'bg-[#DCE2EA]'
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow-sm transition-transform ${
                          layout.sections?.find((s) => s.id === 'demographics')?.showAllergies !== false
                            ? 'translate-x-4'
                            : ''
                        }`}
                      />
                    </button>
                  </div>

                  <div className="flex items-center justify-between p-2 rounded-lg bg-slate-50 border border-[#DCE2EA]">
                    <div>
                      <span className="text-xs font-semibold text-[#16233B] block">Patient Vitals Ribbon</span>
                      <span className="text-[10px] text-[#637188]">Show BP, pulse, SpO₂, weight bar</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={layout.sections?.find((s) => s.id === 'demographics')?.showVitals !== false}
                      onChange={(e) => updateSection('demographics', { showVitals: e.target.checked })}
                      className="rounded border-[#DCE2EA] text-[#1D3463] cursor-pointer"
                    />
                  </div>
                </div>

                <hr className="border-[#DCE2EA]" />

                {/* Attending Physician Credentials */}
                <div className="space-y-2.5">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-[#637188] block">
                    Physician Credentials
                  </label>

                  <div className="flex items-center justify-between">
                    <span className="text-xs text-[#16233B]">Show Doctor Qualifications / Degree</span>
                    <input
                      type="checkbox"
                      checked={layout.sections?.find((s) => s.id === 'physician')?.showDegree !== false}
                      onChange={(e) => updateSection('physician', { showDegree: e.target.checked })}
                      className="rounded border-[#DCE2EA] text-[#1D3463] cursor-pointer"
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-xs text-[#16233B]">Show Medical Registration License</span>
                    <input
                      type="checkbox"
                      checked={layout.sections?.find((s) => s.id === 'physician')?.showLicense !== false}
                      onChange={(e) => updateSection('physician', { showLicense: e.target.checked })}
                      className="rounded border-[#DCE2EA] text-[#1D3463] cursor-pointer"
                    />
                  </div>
                </div>

              </div>
            )}

            {/* ════════════════ MODE 2: STRUCTURE & LAYOUT ════════════════ */}
            {activeMode === 'page' && (
              <div className="space-y-4">
                {/* Paper Size & Geometry */}
                <div className="space-y-3">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-[#637188] block">
                    Paper Size &amp; Margins
                  </label>

                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { id: 'A4', label: 'A4 Portrait', sub: '210 × 297 mm' },
                      { id: 'Letter', label: 'US Letter', sub: '8.5 × 11 in' },
                      { id: 'A5', label: 'A5 Express', sub: '148 × 210 mm' },
                    ].map((p) => {
                      const isSelected = (layout.paper?.size || 'A4') === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => updatePaper({ size: p.id })}
                          className={`p-2 rounded-xl border text-center cursor-pointer transition-all ${
                            isSelected
                              ? 'border-[#1D3463] bg-[#E7EEFE]/40 text-[#1D3463] font-bold'
                              : 'border-[#DCE2EA] bg-white text-[#637188] hover:border-slate-400'
                          }`}
                        >
                          <span className="text-xs block">{p.label}</span>
                          <span className="text-[9.5px] font-mono text-[#8A97AB] block mt-0.5">{p.sub}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Margins Sliders */}
                  <div className="grid grid-cols-2 gap-2.5 pt-1">
                    <div>
                      <div className="flex items-center justify-between text-[11px] text-[#637188]">
                        <span>Top Margin</span>
                        <span className="font-mono font-semibold text-[#16233B]">
                          {layout.paper?.margins?.top || '16mm'}
                        </span>
                      </div>
                      <input
                        type="range"
                        min="6"
                        max="80"
                        value={parseInt(layout.paper?.margins?.top || '16')}
                        onChange={(e) =>
                          updatePaper({
                            margins: { ...layout.paper?.margins, top: `${e.target.value}mm` },
                          })
                        }
                        className="w-full cursor-pointer accent-[#1D3463]"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between text-[11px] text-[#637188]">
                        <span>Bottom Margin</span>
                        <span className="font-mono font-semibold text-[#16233B]">
                          {layout.paper?.margins?.bottom || '16mm'}
                        </span>
                      </div>
                      <input
                        type="range"
                        min="6"
                        max="60"
                        value={parseInt(layout.paper?.margins?.bottom || '16')}
                        onChange={(e) =>
                          updatePaper({
                            margins: { ...layout.paper?.margins, bottom: `${e.target.value}mm` },
                          })
                        }
                        className="w-full cursor-pointer accent-[#1D3463]"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between text-[11px] text-[#637188]">
                        <span>Left Margin</span>
                        <span className="font-mono font-semibold text-[#16233B]">
                          {layout.paper?.margins?.left || '14mm'}
                        </span>
                      </div>
                      <input
                        type="range"
                        min="6"
                        max="40"
                        value={parseInt(layout.paper?.margins?.left || '14')}
                        onChange={(e) =>
                          updatePaper({
                            margins: { ...layout.paper?.margins, left: `${e.target.value}mm` },
                          })
                        }
                        className="w-full cursor-pointer accent-[#1D3463]"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between text-[11px] text-[#637188]">
                        <span>Right Margin</span>
                        <span className="font-mono font-semibold text-[#16233B]">
                          {layout.paper?.margins?.right || '14mm'}
                        </span>
                      </div>
                      <input
                        type="range"
                        min="6"
                        max="40"
                        value={parseInt(layout.paper?.margins?.right || '14')}
                        onChange={(e) =>
                          updatePaper({
                            margins: { ...layout.paper?.margins, right: `${e.target.value}mm` },
                          })
                        }
                        className="w-full cursor-pointer accent-[#1D3463]"
                      />
                    </div>
                  </div>
                </div>

                <hr className="border-[#DCE2EA]" />

                <div className="space-y-3">
                  <div>
                    <span className="text-xs font-semibold text-[#16233B] block">Sections on this sheet</span>
                    <p className="text-[11px] text-[#637188] mt-0.5">
                      Remove a section to keep it off the printed prescription. Add it back whenever you need it.
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-3 p-2 rounded-lg bg-white border border-[#DCE2EA]">
                    <div>
                      <span className="text-xs font-semibold text-[#16233B] block">Allergies</span>
                      <span className="text-[10px] text-[#637188]">Show or hide the allergy alert under patient details</span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={layout.sections?.find((s) => s.id === 'demographics')?.showAllergies !== false}
                      aria-label="Show allergies on the sheet"
                      onClick={() => updateSection('demographics', {
                        showAllergies: layout.sections?.find((s) => s.id === 'demographics')?.showAllergies === false,
                      })}
                      className={`relative shrink-0 w-9 h-5 rounded-full cursor-pointer transition-colors ${
                        layout.sections?.find((s) => s.id === 'demographics')?.showAllergies !== false
                          ? 'bg-[#1D3463]'
                          : 'bg-[#DCE2EA]'
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow-sm transition-transform ${
                          layout.sections?.find((s) => s.id === 'demographics')?.showAllergies !== false
                            ? 'translate-x-4'
                            : ''
                        }`}
                      />
                    </button>
                  </div>

                  {(() => {
                    const placed = (layout.sections || [])
                      .map((section, index) => ({ section, index }))
                      .filter(({ section }) => section.visible !== false);
                    const available = SECTION_CATALOG.filter((catalog) => {
                      const existing = (layout.sections || []).find((section) => section.id === catalog.id);
                      return !existing || existing.visible === false;
                    });

                    return (
                      <>
                        <div className="divide-y divide-[#DCE2EA] border border-[#DCE2EA] rounded-xl overflow-hidden bg-white">
                          {placed.length === 0 && (
                            <p className="p-3 text-xs text-[#637188]">No sections on this sheet.</p>
                          )}
                          {placed.map(({ section, index }, placedIndex) => {
                            const isFirst = placedIndex === 0;
                            const isLast = placedIndex === placed.length - 1;
                            const isBeingDragged = draggedIdx === index;
                            const isDragTarget = dragOverIdx === index && draggedIdx !== index;
                            return (
                              <div
                                key={section.id}
                                draggable={true}
                                onDragStart={(e) => {
                                  setDraggedIdx(index);
                                  e.dataTransfer.setData('text/plain', String(index));
                                  e.dataTransfer.effectAllowed = 'move';
                                }}
                                onDragOver={(e) => {
                                  e.preventDefault();
                                  e.dataTransfer.dropEffect = 'move';
                                }}
                                onDragEnter={() => setDragOverIdx(index)}
                                onDragEnd={() => {
                                  setDraggedIdx(null);
                                  setDragOverIdx(null);
                                }}
                                onDrop={(e) => {
                                  e.preventDefault();
                                  handleSectionDrop(draggedIdx, index);
                                  setDraggedIdx(null);
                                  setDragOverIdx(null);
                                }}
                                onKeyDown={(e) => {
                                  if (e.altKey && e.key === 'ArrowUp') {
                                    e.preventDefault();
                                    moveSection(index, -1);
                                  } else if (e.altKey && e.key === 'ArrowDown') {
                                    e.preventDefault();
                                    moveSection(index, 1);
                                  }
                                }}
                                tabIndex={0}
                                role="listitem"
                                aria-grabbed={isBeingDragged}
                                className={`p-2.5 flex flex-col gap-1.5 text-xs outline-none focus:ring-1 focus:ring-[#1D3463] ${
                                  isBeingDragged
                                    ? 'opacity-40 border-2 border-dashed border-[#1D3463] bg-slate-100'
                                    : isDragTarget
                                    ? 'border-t-2 border-[#1D3463] bg-[#E7EEFE]/30'
                                    : 'bg-white'
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <div
                                    className="cursor-grab active:cursor-grabbing p-0.5 text-[#8A97AB] hover:text-[#16233B] shrink-0"
                                    title="Drag to reorder"
                                  >
                                    <GripVertical className="w-3.5 h-3.5" />
                                  </div>
                                  <input
                                    type="text"
                                    value={section.title || ''}
                                    onChange={(e) => updateSection(section.id, { title: e.target.value })}
                                    onMouseDown={(e) => e.stopPropagation()}
                                    aria-label={`Title for ${section.id}`}
                                    title={section.title || SECTION_CATALOG.find((item) => item.id === section.id)?.title || section.id}
                                    placeholder={SECTION_CATALOG.find((item) => item.id === section.id)?.title || section.id}
                                    className="w-full min-w-0 bg-transparent text-xs font-semibold text-[#16233B] text-ellipsis outline-none border-b border-transparent focus:border-[#DCE2EA]"
                                  />
                                </div>
                                <div className="flex items-center justify-between gap-1 pl-5">
                                  <div className="flex items-center gap-1">
                                    {['full', 'left', 'right'].map((place) => (
                                      <button
                                        key={place}
                                        type="button"
                                        onClick={() => updateSection(section.id, { align: place })}
                                        className={`px-1.5 py-0.5 text-[10px] rounded cursor-pointer ${(section.align || 'full') === place ? 'bg-[#16233B] text-white' : 'text-[#637188] hover:text-[#16233B]'}`}
                                      >
                                        {place === 'full' ? 'Full' : place === 'left' ? 'Left' : 'Right'}
                                      </button>
                                    ))}
                                  </div>
                                  <div className="flex items-center gap-0.5 shrink-0">
                                    <button
                                      type="button"
                                      disabled={isFirst}
                                      onClick={() => moveSection(index, -1)}
                                      className="p-1 text-[#637188] hover:text-[#16233B] disabled:opacity-30 cursor-pointer"
                                      aria-label="Move section up"
                                    >
                                      <ArrowUp className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isLast}
                                      onClick={() => moveSection(index, 1)}
                                      className="p-1 text-[#637188] hover:text-[#16233B] disabled:opacity-30 cursor-pointer"
                                      aria-label="Move section down"
                                    >
                                      <ArrowDown className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => removeSection(section.id)}
                                      className="p-1 text-rose-600 hover:text-rose-800 hover:bg-rose-50 rounded cursor-pointer"
                                      aria-label={`Remove ${section.title || 'section'}`}
                                      title="Remove section"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        <div className="space-y-2">
                          <span className="text-xs font-semibold text-[#16233B] block">Add a section</span>
                          {available.length === 0 ? (
                            <p className="text-[11px] text-[#637188]">Every section is already on this sheet.</p>
                          ) : (
                            <div className="flex flex-col gap-1.5">
                              {available.map((catalog) => {
                                const hidden = (layout.sections || []).find((section) => section.id === catalog.id);
                                return (
                                  <button
                                    key={catalog.id}
                                    type="button"
                                    onClick={() => addSection(catalog.id)}
                                    className="flex items-center justify-between gap-2 px-2.5 py-2 text-left text-xs border border-[#DCE2EA] rounded-lg bg-white hover:border-[#1D3463] cursor-pointer"
                                  >
                                    <span className="font-medium text-[#16233B]">{hidden?.title || catalog.title}</span>
                                    <span className="inline-flex items-center gap-1 font-semibold text-[#1D3463]">
                                      <Plus className="w-3.5 h-3.5" />
                                      Add
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </>
                    );
                  })()}
                </div>

                <hr className="border-[#DCE2EA]" />

                {/* Medications Table Column Customizer */}
                <div className="space-y-2.5">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-[#637188] block">
                    Medications Table Columns
                  </label>

                  <p className="text-[11px] text-[#637188]">
                    The medicine name and quantity share one column. Frequency and duration share the next.
                  </p>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    {[
                      { key: 'showIndex', label: 'Number beside name' },
                      { key: 'showGenericName', label: 'Generic under name' },
                      { key: 'showDosage', label: 'Quantity under name' },
                      { key: 'showFrequency', label: 'Frequency' },
                      { key: 'showDuration', label: 'Duration' },
                      { key: 'showMealTiming', label: 'Meal in schedule' },
                      { key: 'showInstructions', label: 'Instructions' },
                    ].map((col) => (
                      <label
                        key={col.key}
                        className="flex items-center gap-2 p-1.5 rounded-lg border border-[#DCE2EA] bg-slate-50 cursor-pointer text-[#16233B]"
                      >
                        <input
                          type="checkbox"
                          checked={
                            col.key === 'showGenericName'
                              ? layout.medicationTable?.showGenericName === true
                              : layout.medicationTable?.[col.key] !== false
                          }
                          onChange={(e) => updateMedicationTable({ [col.key]: e.target.checked })}
                          className="rounded border-[#DCE2EA] text-[#1D3463]"
                        />
                        <span className="text-[11px]">{col.label}</span>
                      </label>
                    ))}
                  </div>

                  <div className="pt-2">
                    <span className="text-[11px] text-[#637188] block mb-1">Table Row Density</span>
                    <div className="grid grid-cols-3 gap-2">
                      {['compact', 'standard', 'relaxed'].map((density) => {
                        const activeDensity = layout.medicationTable?.density === 'comfortable'
                          ? 'relaxed'
                          : (layout.medicationTable?.density || 'standard');
                        return (
                        <button
                          key={density}
                          type="button"
                          onClick={() => updateMedicationTable({ density })}
                          className={`py-1.5 px-2 rounded-lg border text-xs capitalize cursor-pointer transition-all ${
                            activeDensity === density
                              ? 'border-[#1D3463] bg-[#E7EEFE]/50 font-bold text-[#1D3463]'
                              : 'border-[#DCE2EA] text-[#637188] hover:border-slate-400'
                          }`}
                        >
                          {density}
                        </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* ════════════════ MODE 3: DESIGN & FONTS ════════════════ */}
            {activeMode === 'look' && (
              <div className="space-y-4">
                {/* Font Family Selection */}
                <div className="space-y-2">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-[#637188] block">
                    Typography &amp; Readability
                  </label>

                  <div className="space-y-2">
                    {[
                      { id: 'Inter, sans-serif', label: 'Clean Modern Sans (Inter)', sample: 'Inter / System Sans' },
                      { id: "'Plus Jakarta Sans', sans-serif", label: 'Contemporary Clean (Plus Jakarta)', sample: 'Plus Jakarta Sans' },
                      { id: 'Merriweather, Georgia, serif', label: 'Clinical serif (Merriweather)', sample: 'Merriweather Editorial' },
                      { id: 'Roboto, sans-serif', label: 'High-Legibility Medical (Roboto)', sample: 'Roboto Standard' },
                      { id: "'JetBrains Mono', monospace", label: 'High-Clarity Technical (JetBrains Mono)', sample: 'JetBrains Monospace' },
                    ].map((f) => {
                      const isSelected = (layout.styling?.fontFamily || 'Inter, sans-serif') === f.id;
                      return (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => updateStyling({ fontFamily: f.id })}
                          className={`w-full p-2.5 rounded-xl border text-left cursor-pointer transition-all ${
                            isSelected
                              ? 'border-[#1D3463] bg-[#E7EEFE]/40 text-[#1D3463]'
                              : 'border-[#DCE2EA] bg-white text-[#637188] hover:border-slate-400'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-[#16233B]">{f.label}</span>
                            {isSelected && <Check className="w-3.5 h-3.5 text-[#1D3463]" />}
                          </div>
                          <span
                            className="text-[11px] block mt-1"
                            style={{ fontFamily: f.id }}
                          >
                            The quick brown fox jumps over the lazy dog. ℞ 500mg
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Base Font Size */}
                  <div className="pt-2">
                    <span className="text-[11px] text-[#637188] block mb-1">Base Print Font Size</span>
                    <div className="flex flex-wrap gap-2">
                      {['9pt', '9.5pt', '10pt', '10.5pt', '11pt', '12pt'].map((size) => (
                        <button
                          key={size}
                          type="button"
                          onClick={() => updateStyling({ fontSize: size })}
                          className={`py-1.5 px-2 rounded-lg border text-xs cursor-pointer ${
                            (layout.styling?.fontSize || '11pt') === size
                              ? 'border-[#1D3463] bg-[#E7EEFE]/50 font-bold text-[#1D3463]'
                              : 'border-[#DCE2EA] text-[#637188] hover:border-slate-400'
                          }`}
                        >
                          {size}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <hr className="border-[#DCE2EA]" />

                {/* Brand Accent Color */}
                <div className="space-y-2.5">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-[#637188] block">
                    Primary Brand Color
                  </label>

                  <div className="grid grid-cols-2 gap-2">
                    {BRAND_SWATCHES.map((swatch) => {
                      const isSelected = (layout.styling?.accentColor || '#1D3463').toLowerCase() === swatch.hex.toLowerCase();
                      return (
                        <button
                          key={swatch.hex}
                          type="button"
                          onClick={() => updateStyling({ accentColor: swatch.hex })}
                          className={`p-2 rounded-xl border flex items-center gap-2 cursor-pointer transition-all ${
                            isSelected
                              ? 'border-[#16233B] shadow-2xs font-bold bg-slate-50'
                              : 'border-[#DCE2EA] hover:border-slate-400 bg-white'
                          }`}
                        >
                          <span
                            className="w-4 h-4 rounded-full border border-black/10 shrink-0"
                            style={{ backgroundColor: swatch.hex }}
                          />
                          <span className="text-[10px] text-[#16233B] truncate">{swatch.name}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <input
                      type="color"
                      value={layout.styling?.accentColor || '#1D3463'}
                      onChange={(e) => updateStyling({ accentColor: e.target.value })}
                      className="w-8 h-8 rounded border border-[#DCE2EA] cursor-pointer p-0.5 bg-white"
                    />
                    <input
                      type="text"
                      value={layout.styling?.accentColor || '#1D3463'}
                      onChange={(e) => updateStyling({ accentColor: e.target.value })}
                      placeholder="#1D3463"
                      className="text-xs font-mono uppercase px-3 py-1.5 border border-[#DCE2EA] rounded-lg w-28 text-[#16233B]"
                    />
                    <span className="text-[11px] text-[#8A97AB]">Hex Color Code</span>
                  </div>
                </div>

                <hr className="border-[#DCE2EA]" />

                <div className="space-y-2.5">
                  <span className="text-xs font-semibold text-[#16233B] block">Signature block</span>
                  {[
                    { key: 'showDigitalSignature', label: 'Signature line' },
                    { key: 'showDoctorStampBox', label: 'Doctor stamp box' },
                  ].map((flag) => (
                    <label
                      key={flag.key}
                      className="flex items-center justify-between gap-3 text-xs text-[#16233B] cursor-pointer"
                    >
                      <span>{flag.label}</span>
                      <input
                        type="checkbox"
                        checked={layout.footer?.[flag.key] !== false}
                        onChange={(e) => updateFooter({ [flag.key]: e.target.checked })}
                        className="rounded border-[#DCE2EA] text-[#1D3463] cursor-pointer"
                      />
                    </label>
                  ))}
                </div>

                <hr className="border-[#DCE2EA]" />

                {/* Custom CSS Overrides */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-bold uppercase tracking-wider text-[#637188]">
                      Custom CSS Overrides
                    </label>
                    <span className="text-[9.5px] font-mono text-[#8A97AB]">Scoped to Canvas</span>
                  </div>

                  <textarea
                    rows={4}
                    value={layout.styling?.customCss ?? ''}
                    onChange={(e) => updateStyling({ customCss: e.target.value })}
                    placeholder={`/* Add custom CSS rules here */\n.rx-header h1 { letter-spacing: -0.5px; }\n.rx-section-medications table { border-radius: 4px; }`}
                    className="w-full text-xs font-mono p-2.5 border border-[#DCE2EA] rounded-lg outline-none focus:border-[#1D3463] text-[#16233B] bg-slate-50"
                  />
                  <span className="text-[10px] text-[#637188] block">
                    Use class selectors such as <code className="font-mono text-[#1D3463]">.rx-header</code>, <code className="font-mono text-[#1D3463]">.rx-section-medications</code>, and <code className="font-mono text-[#1D3463]">.rx-section-signatures</code>.
                  </span>
                </div>
              </div>
            )}

            {/* ════════════════ MODE 4: TEMPLATE GALLERY ════════════════ */}
            {activeMode === 'templates' && (
              <div className="space-y-3">
                <div>
                  <p className="text-xs font-semibold text-[#16233B]">{layoutSourceLabel(layout)}</p>
                  <p className="text-[11px] text-[#637188] mt-1">
                    A template sets where each section sits, not only the type and color. Publish before doctors and reception print it.
                  </p>
                </div>

                <div className="space-y-1">
                  {(layout.sections || []).filter((section) => section.visible !== false).map((section) => (
                    <div key={section.id} className="flex items-center justify-between gap-2 py-1">
                      <span className="text-xs text-[#16233B] truncate">
                        {section.title || SECTION_CATALOG.find((item) => item.id === section.id)?.title || section.id}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        {['full', 'left', 'right'].map((place) => (
                          <button
                            key={place}
                            type="button"
                            onClick={() => updateSection(section.id, { align: place })}
                            className={`px-1.5 py-0.5 text-[10px] rounded cursor-pointer ${(section.align || 'full') === place ? 'bg-[#16233B] text-white' : 'text-[#637188] hover:text-[#16233B]'}`}
                          >
                            {place === 'full' ? 'Full' : place === 'left' ? 'Left' : 'Right'}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="space-y-3">
                  {PRESCRIPTION_TEMPLATES.map((tmpl) => {
                    const isCurrent = layout.templateId === tmpl.id;
                    return (
                      <div
                        key={tmpl.id}
                        className={`p-3 rounded-xl border transition-all ${
                          isCurrent
                            ? 'border-[#1D3463] bg-[#E7EEFE]/30 shadow-xs'
                            : 'border-[#DCE2EA] bg-white hover:border-slate-400'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2">
                              <h4 className="text-xs font-bold text-[#16233B]">{tmpl.name}</h4>
                              <span className="text-[9.5px] font-semibold px-2 py-0.2 rounded-full bg-slate-100 text-[#475569] border border-slate-200">
                                {tmpl.badge}
                              </span>
                            </div>
                            <p className="text-[11px] text-[#16233B] mt-1 leading-snug">
                              {tmpl.arrangement || tmpl.description}
                            </p>
                          </div>
                        </div>

                        <div className="mt-2.5 pt-2 border-t border-[#F1F5F9] flex items-center justify-between">
                          <span className="text-[10px] font-mono text-[#8A97AB]">
                            {tmpl.paper.size} • {tmpl.styling?.fontFamily?.split(',')[0]} • {tmpl.styling?.accentColor}
                          </span>

                          <button
                            type="button"
                            onClick={() => handleApplyPreset(tmpl.id)}
                            className={`px-3 py-1 text-xs font-semibold rounded-lg cursor-pointer transition-all ${
                              isCurrent
                                ? 'bg-[#1D3463] text-white shadow-2xs'
                                : 'bg-slate-100 text-[#16233B] hover:bg-slate-200'
                            }`}
                          >
                            {isCurrent ? 'Using this template' : 'Use this template'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </aside>

        {/* ── RIGHT MAIN STAGE: INTERACTIVE ARTBOARD CANVAS ── */}
        <main className="flex-1 flex flex-col h-full bg-[#EBEFF5] relative overflow-hidden">
          {/* Canvas Floating Control Bar */}
          <div className="shrink-0 px-4 py-2 bg-white/80 backdrop-blur-sm border-b border-[#DCE2EA] flex items-center justify-between gap-3 z-10 print:hidden">
            <p className="min-w-0 text-xs text-[#637188] truncate">
              <span className="font-semibold text-[#16233B]">Canvas</span>
              <span className="mx-1.5 text-[#C5CEDA]">·</span>
              <span>{layout?.paper?.size || 'A4'}</span>
              <span className="mx-1.5 text-[#C5CEDA]">·</span>
              <span>{activeScenario?.name || 'Scenario Preview'}</span>
            </p>

            {/* Zoom Controls */}
            <div className="flex items-center gap-1.5 bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-xs shrink-0">
              <button
                type="button"
                onClick={() => {
                  zoomPinnedRef.current = true;
                  setZoomLevel((z) => Math.max(0.4, +(z - 0.1).toFixed(2)));
                }}
                className="p-1 text-[#637188] hover:text-[#16233B] rounded cursor-pointer"
                title="Zoom Out"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="px-2 font-mono font-semibold text-[#16233B] text-[11px] min-w-12 text-center">
                {Math.round(zoomLevel * 100)}%
              </span>
              <button
                type="button"
                onClick={() => {
                  zoomPinnedRef.current = true;
                  setZoomLevel((z) => Math.min(1.5, +(z + 0.1).toFixed(2)));
                }}
                className="p-1 text-[#637188] hover:text-[#16233B] rounded cursor-pointer"
                title="Zoom In"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <div className="h-3 w-px bg-slate-300 mx-0.5" />
              <button
                type="button"
                onClick={() => {
                  zoomPinnedRef.current = false;
                  fitZoomToStage();
                }}
                className="inline-flex items-center gap-1 px-2 py-0.5 text-[10.5px] font-medium text-[#637188] hover:text-[#16233B] rounded cursor-pointer"
                title="Fit the sheet to the preview"
              >
                <Maximize2 className="w-3 h-3" />
                Fit
              </button>
            </div>
          </div>

          {/* Interactive Scrollable Viewport */}
          <div ref={stageRef} className="flex-1 min-h-0 overflow-auto">
            <div className="min-w-full w-max box-border p-4 sm:p-6 flex justify-center items-start">
            {isLoading ? (
              <p className="m-auto text-sm text-[#637188]">Loading the published layout…</p>
            ) : (
              <PrescriptionPaperCanvas
                layout={layout}
                scenario={activeScenario}
                hospitalName={hospitalName}
                zoom={zoomLevel}
                canvasRef={canvasRef}
                logoConfig={logoConfig}
                sheetId="rx-studio-sheet"
              />
            )}
            </div>
          </div>
        </main>
      </div>

      {/* ── Reset Confirmation Modal ── */}
      {showResetConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/40 backdrop-blur-xs">
          <div className="bg-white border border-[#DCE2EA] rounded-2xl p-5 max-w-sm w-full shadow-2xl flex flex-col gap-3">
            <h4 className="text-sm font-bold text-[#16233B]">Reset to Apollo Standard?</h4>
            <p className="text-xs text-[#637188] leading-relaxed">
              This replaces the published layout with Apollo Standard. Doctors and reception will print that sheet after the reset.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowResetConfirm(false)}
                className="px-3 py-1.5 text-xs font-medium text-[#637188] hover:text-[#16233B] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleReset}
                className="px-3.5 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg cursor-pointer shadow-xs"
              >
                Reset to Apollo Standard
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
