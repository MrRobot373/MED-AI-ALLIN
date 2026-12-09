import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X, Printer } from 'lucide-react';
import { markPrescriptionPrinted } from './prescriptionStore';
import { useAppSettings } from '../../context/AppSettingsContext';
import { useAuth } from '../../context/AuthContext';
import {
  getStoredLayout,
  fetchHospitalLayout,
  LAYOUT_UPDATED_EVENT,
} from './prescriptionLayoutStore.js';
import { getTemplateById, layoutSourceLabel } from './templates/prescriptionTemplatesCatalog.js';
import { rxBodyFontCss } from './prescriptionLayoutStore.js';
import { groupPrescriptionRows, sectionGapFor } from './sectionLayout.js';
import {
  PrescriptionHeader,
  PrescriptionDemographics,
  PrescriptionPhysicianBar,
  PrescriptionDiagnosticImpression,
  PrescriptionRxTable,
  PrescriptionInvestigations,
  PrescriptionAdvice,
  PrescriptionFooter,
} from './components/index.js';

export default function PrescriptionPrintModal({ isOpen, onClose, prescription, patient, onPrinted }) {
  const { branding, logoConfig, activeTheme } = useAppSettings();
  const { currentDoctor, token } = useAuth();

  // Active hospital prescription layout
  const hospitalId = currentDoctor?.hospital_id;
  const [layout, setLayout] = useState(() => {
    const stored = getStoredLayout(hospitalId);
    return stored?.paper ? stored : getTemplateById('apollo-standard');
  });
  const [layoutReady, setLayoutReady] = useState(false);

  // Sync layout from backend and listen to live layout broadcasts
  useEffect(() => {
    let isMounted = true;
    setLayoutReady(false);

    // Refresh from backend API
    fetchHospitalLayout(hospitalId, token)
      .then((remote) => {
        const resolved = remote?.paper ? remote : (remote?.layout?.paper ? remote.layout : null);
        if (isMounted && resolved) {
          setLayout(resolved);
        }
      })
      .catch((err) => {
        console.warn('[PrescriptionPrintModal] Error refreshing remote layout:', err);
      })
      .finally(() => {
        if (isMounted) setLayoutReady(true);
      });

    // Reactive listener for real-time layout changes from Prescription Studio
    const handleLayoutUpdate = (e) => {
      if (e.detail?.layout && (!e.detail.hospitalId || e.detail.hospitalId === hospitalId)) {
        const incoming = e.detail.layout;
        const resolved = incoming?.paper ? incoming : (incoming?.layout?.paper ? incoming.layout : null);
        if (resolved) {
          setLayout(resolved);
        }
      }
    };

    if (typeof window !== 'undefined') {
      window.addEventListener(LAYOUT_UPDATED_EVENT, handleLayoutUpdate);
    }

    return () => {
      isMounted = false;
      if (typeof window !== 'undefined') {
        window.removeEventListener(LAYOUT_UPDATED_EVENT, handleLayoutUpdate);
      }
    };
  }, [hospitalId, token]);

  if (!isOpen || !prescription) return null;

  const handlePrint = () => {
    if (prescription.id) {
      markPrescriptionPrinted(prescription.id);
      if (onPrinted) onPrinted(prescription.id);
    }
    window.print();
  };

  const medications = Array.isArray(prescription.medications)
    ? prescription.medications
    : Array.isArray(prescription.prescriptions)
    ? prescription.prescriptions
    : [];

  // Effective layout resolution
  const resolvedLayout = layout?.paper ? layout : (layout?.layout?.paper ? layout.layout : getTemplateById('apollo-standard'));

  // Layout parameters
  const isPreprinted = resolvedLayout?.header?.mode === 'preprinted';
  const preprintedOffset = resolvedLayout?.header?.preprintedTopOffset || '45mm';
  const paperSize = resolvedLayout?.paper?.size || 'A4';
  const paperMargins = resolvedLayout?.paper?.margins || { top: '16mm', bottom: '16mm', left: '14mm', right: '14mm' };
  const accentColor = resolvedLayout?.styling?.accentColor || activeTheme?.primary || '#1D3463';
  const fontFamily = resolvedLayout?.styling?.fontFamily || 'Inter, sans-serif';
  const fontSize = resolvedLayout?.styling?.fontSize || '11pt';

  const fallbackSections = [
    { id: 'demographics', visible: true, title: 'Patient Information', showVitals: true, showAllergies: true },
    { id: 'physician', visible: true, title: 'Attending Physician', showLicense: true, showDegree: true },
    { id: 'impression', visible: true, title: 'Clinical Impression & Diagnosis' },
    { id: 'medications', visible: true, title: 'Medications (℞)' },
    { id: 'investigations', visible: false, title: 'Recommended Diagnostic Tests' },
    { id: 'advice', visible: true, title: 'General Advice & Dietary Precautions' },
    { id: 'footer_signatures', visible: true, title: 'Sign-Off & Attestation' },
  ];
  const sections = Array.isArray(resolvedLayout?.sections) && resolvedLayout.sections.length > 0
    ? resolvedLayout.sections
    : fallbackSections;

  const medicationTable = resolvedLayout?.medicationTable || {};
  const footer = resolvedLayout?.footer || {};
  const header = resolvedLayout?.header || {};

  // Resolved clinical entities
  const patientData = {
    patientName: prescription.patientName || prescription.patient_name || patient?.full_name || patient?.patientName || patient?.name || 'Patient Name',
    patientId: prescription.patientId || prescription.patient_id || patient?.patient_id || patient?.patientId || patient?.id || 'PT-000000',
    age: prescription.age !== undefined && prescription.age !== null ? prescription.age : (patient?.age ?? 'N/A'),
    gender: prescription.gender || patient?.gender || 'N/A',
    bloodGroup: prescription.bloodGroup || prescription.blood_group || patient?.blood_group || patient?.bloodGroup || 'N/A',
    allergies: prescription.allergies || patient?.allergies || 'NKDA',
    vitals: prescription.vitals || patient?.vitals || null,
  };

  const physicianData = {
    doctorName: prescription.doctorName || prescription.doctor_name || currentDoctor?.full_name || 'Attending Physician',
    doctorSpecialty: prescription.doctorSpecialty || prescription.doctor_specialty || currentDoctor?.specialty || 'General & Diagnostic Medicine',
    licenseNumber: prescription.licenseNumber || prescription.license_number || currentDoctor?.license_number || 'MD-84920-CA',
  };

  const rxId = prescription.id || prescription.rx_number || prescription.rxNumber || 'RX-000000';
  const rxDate = prescription.date || prescription.visit_date || prescription.created_at || new Date().toISOString().split('T')[0];

  const modalContent = (
    <>
      {/* ── Dynamic @media print CSS injection respecting published layout geometry ── */}
      <style dangerouslySetInnerHTML={{ __html: `
        @media print {
          @page {
            size: ${paperSize} portrait;
            margin: ${isPreprinted ? preprintedOffset : paperMargins.top} ${paperMargins.right} ${paperMargins.bottom} ${paperMargins.left};
          }
          /* Hide the main web application background */
          #root {
            display: none !important;
          }
          html, body {
            background: #ffffff !important;
            margin: 0 !important;
            padding: 0 !important;
            height: auto !important;
            overflow: visible !important;
          }
          .print-prescription-portal {
            position: static !important;
            padding: 0 !important;
            margin: 0 !important;
            background: transparent !important;
            backdrop-filter: none !important;
            overflow: visible !important;
            inset: auto !important;
            display: block !important;
            width: 100% !important;
            height: auto !important;
            z-index: auto !important;
          }
          .print-prescription-card {
            position: static !important;
            border: none !important;
            border-radius: 0 !important;
            box-shadow: none !important;
            margin: 0 !important;
            width: 100% !important;
            max-width: 100% !important;
            max-height: none !important;
            height: auto !important;
            overflow: visible !important;
            padding: 0 !important;
          }
          #printable-prescription-document {
            padding: 0 !important;
            margin: 0 !important;
            width: 100% !important;
            max-width: 100% !important;
            overflow: visible !important;
            box-shadow: none !important;
            border: none !important;
            font-family: ${fontFamily} !important;
            font-size: ${fontSize} !important;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          #printable-prescription-document table {
            width: 100% !important;
            table-layout: fixed !important;
          }
          #printable-prescription-document th,
          #printable-prescription-document td,
          #printable-prescription-document p,
          #printable-prescription-document h1,
          #printable-prescription-document li {
            overflow-wrap: anywhere;
            word-break: break-word;
          }
          body > *:not(.print-prescription-portal):not(style):not(script) {
            display: none !important;
          }
          /* Multi-Page Table & Page-Break Safeguards */
          table {
            page-break-inside: auto;
            break-inside: auto;
          }
          tr {
            page-break-inside: avoid;
            break-inside: avoid;
          }
          thead {
            display: table-header-group;
          }
          tfoot {
            display: table-footer-group;
          }
          .rx-header,
          .rx-section-demographics,
          .rx-section-physician,
          .rx-section-signatures {
            page-break-inside: avoid;
            break-inside: avoid;
          }
        }
      ` }} />

      <style dangerouslySetInnerHTML={{ __html: rxBodyFontCss('#printable-prescription-document', fontSize) }} />
      {/* Scoped custom CSS overrides if defined in Studio */}
      {resolvedLayout?.styling?.customCss && (
        <style dangerouslySetInnerHTML={{ __html: resolvedLayout.styling.customCss }} />
      )}

      <div className="print-prescription-portal fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-950/45 backdrop-blur-[2px] overflow-y-auto">
        <div className="print-prescription-card w-full max-w-2xl bg-white border border-[#DCE2EA] rounded-2xl shadow-xl overflow-hidden flex flex-col my-auto max-h-[92vh]">
          {/* Modal Action Header (Hidden during browser print) */}
          <div className="shrink-0 px-5 py-3 bg-[#F8FAFC] border-b border-[#DCE2EA] flex items-center justify-between print:hidden">
            <div className="flex items-center gap-2">
              <span className="font-serif font-black text-lg" style={{ color: accentColor }}>℞</span>
              <h3 className="text-xs font-bold text-[#16233B]">
                Prescription Slip <span className="font-mono font-normal text-[#637188]">({prescription.id})</span>
              </h3>
              {isPreprinted && (
                <span className="text-[9.5px] font-semibold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                  Pre-Printed Letterhead Clearance ({preprintedOffset})
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handlePrint}
                className="px-3.5 py-1.5 text-xs font-semibold text-white rounded-lg shadow-xs flex items-center gap-1.5 cursor-pointer transition-all"
                style={{ backgroundColor: accentColor }}
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 text-[#637188] hover:text-[#16233B] hover:bg-[#EBEFF4] rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* ── PRINTABLE PRESCRIPTION SLIP DOCUMENT ── */}
          <div
            id="printable-prescription-document"
            className="rx-paper-sheet flex-1 overflow-y-auto p-6 sm:p-8 bg-white text-[#16233B] flex flex-col gap-4 print:p-0 print:overflow-visible print:gap-4 print:w-full select-text"
            style={{
              backgroundColor: '#FFFFFF',
              color: '#16233B',
              fontFamily: fontFamily,
              fontSize: fontSize,
            }}
          >
            {/* ── Pre-Printed Letterhead Notice on Screen (Hidden on physical print) ── */}
            {isPreprinted && (
              <div
                className="border-b-2 border-dashed border-amber-300 bg-amber-50/60 p-2 text-center rounded print:hidden flex flex-col items-center justify-center select-none"
                style={{ minHeight: '36px' }}
              >
                <span className="text-[10px] font-mono font-bold text-amber-800 uppercase tracking-wider">
                  Pre-Printed Letterhead Offset Active ({preprintedOffset})
                </span>
                <span className="text-[9.5px] text-amber-700">
                  Digital header omitted • Document prints directly below physical stationery
                </span>
              </div>
            )}

            {/* ── Digital Hospital Letterhead Header ── */}
            {!isPreprinted && (
              <PrescriptionHeader
                header={header}
                hospitalName={header.customHospitalName || branding?.hospitalName || currentDoctor?.hospital_name || 'Life Care Medico Hospital'}
                rxNumber={rxId}
                date={rxDate}
                accentColor={accentColor}
                logoConfig={logoConfig}
              />
            )}

            {/* ── Render Dynamic Ordered Sections ── */}
            <div className="flex flex-col" style={{ gap: sectionGapFor(resolvedLayout, resolvedLayout?.paper?.size) }} data-layout-ready={layoutReady ? 'true' : 'false'}>
              {!layoutReady && (
                <p className="text-xs text-[#637188] print:hidden">Loading the published layout…</p>
              )}
              {layoutReady && groupPrescriptionRows(sections).map((row) => {
                const renderSection = (section) => {
                if (!section || section.visible === false) return null;
                switch (section.id) {
                  case 'demographics':
                    return (
                      <PrescriptionDemographics
                        key="demographics"
                        patient={patientData}
                        section={section}
                      />
                    );

                  case 'physician':
                    return (
                      <PrescriptionPhysicianBar
                        key="physician"
                        physician={physicianData}
                        section={section}
                        accentColor={accentColor}
                      />
                    );

                  case 'impression':
                    return (
                      <PrescriptionDiagnosticImpression
                        key="impression"
                        impression={prescription.aiImpression || prescription.diagnosis || prescription.clinicalIndication || ''}
                        section={section}
                        accentColor={accentColor}
                      />
                    );

                  case 'medications':
                    return (
                      <PrescriptionRxTable
                        key="medications"
                        medications={medications}
                        medicationTable={medicationTable}
                        section={section}
                        accentColor={accentColor}
                      />
                    );

                  case 'investigations':
                    return (
                      <PrescriptionInvestigations
                        key="investigations"
                        investigations={prescription.investigations || []}
                        section={section}
                        accentColor={accentColor}
                      />
                    );

                  case 'advice':
                    return (
                      <PrescriptionAdvice
                        key="advice"
                        advice={prescription.doctorNotes || prescription.advice || []}
                        nextVisit={prescription.nextVisit || prescription.next_visit || prescription.next_visit_date}
                        section={section}
                        accentColor={accentColor}
                      />
                    );

                  case 'footer_signatures':
                    return (
                      <PrescriptionFooter
                        key="footer_signatures"
                        footer={footer}
                        physician={physicianData}
                        rxNumber={rxId}
                      />
                    );

                  default:
                    return null;
                }
                };

                if (row.type === 'pair') {
                  return (
                    <div key={`${row.left.id}-${row.right.id}`} className="grid grid-cols-2 items-start min-w-0" style={{ gap: sectionGapFor(resolvedLayout, resolvedLayout?.paper?.size) }}>
                      {renderSection(row.left)}
                      {renderSection(row.right)}
                    </div>
                  );
                }
                return renderSection(row.section);
              })}
            </div>
          </div>

          {/* Modal Bottom Print Button Footer (Hidden during browser print) */}
          <div className="shrink-0 px-6 py-3 bg-[#F8FAFC] border-t border-[#DCE2EA] flex items-center justify-between print:hidden">
            <span className="text-[11px] text-[#8A97AB]">
              {layoutSourceLabel(resolvedLayout)} • {paperSize}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-1.5 text-xs font-medium text-[#637188] hover:text-[#16233B] bg-white border border-[#DCE2EA] rounded-lg cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={handlePrint}
                className="px-4 py-1.5 text-xs font-semibold text-white rounded-lg shadow-xs flex items-center gap-1.5 cursor-pointer transition-all"
                style={{ backgroundColor: accentColor }}
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print Slip</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );

  return typeof document !== 'undefined'
    ? createPortal(modalContent, document.body)
    : modalContent;
}
