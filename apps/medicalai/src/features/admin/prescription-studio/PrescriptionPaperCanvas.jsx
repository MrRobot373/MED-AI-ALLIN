import React, { useEffect, useRef } from 'react';
import {
  PrescriptionHeader,
  PrescriptionDemographics,
  PrescriptionPhysicianBar,
  PrescriptionDiagnosticImpression,
  PrescriptionRxTable,
  PrescriptionInvestigations,
  PrescriptionAdvice,
  PrescriptionFooter,
} from '../../prescriptions/components/index.js';
import { rxBodyFontCss } from '../../prescriptions/prescriptionLayoutStore.js';
import { groupPrescriptionRows, sectionGapFor } from '../../prescriptions/sectionLayout.js';

/**
 * Paper dimensions mapped to standard CSS mm units.
 */
const PAPER_DIMENSIONS = {
  A4: { width: '210mm', minHeight: '297mm' },
  Letter: { width: '215.9mm', minHeight: '279.4mm' },
  A5: { width: '148mm', minHeight: '210mm' },
};

/**
 * PrescriptionPaperCanvas
 * Renders the reactive, physical-scale prescription paper artboard.
 * Consumes the exact same modular clinical components as the live print engine.
 */
export default function PrescriptionPaperCanvas({
  layout,
  scenario,
  hospitalName = 'Life Care Medico Hospital',
  zoom = 1,
  canvasRef,
  logoConfig = null,
  sheetId = 'printable-rx-canvas',
}) {
  if (!layout) return null;

  const resolvedLayout = layout?.layout && layout.layout.paper ? layout.layout : layout;

  const {
    paper = { size: 'A4', orientation: 'portrait', margins: { top: '16mm', bottom: '16mm', left: '14mm', right: '14mm' } },
    header = {},
    sections = [],
    medicationTable = {},
    footer = {},
    styling = {},
  } = resolvedLayout || {};

  const dimensions = PAPER_DIMENSIONS[paper?.size || 'A4'] || PAPER_DIMENSIONS.A4;
  const dense = (paper?.size || 'A4') === 'A5';
  const isPreprinted = header?.mode === 'preprinted';
  const preprintedOffset = header?.preprintedTopOffset || '45mm';
  const accentColor = styling?.accentColor || '#1D3463';
  const fontFamily = styling?.fontFamily || 'Inter, sans-serif';
  const baseFontSize = styling?.fontSize || '11pt';

  const fallbackSections = [
    { id: 'demographics', visible: true, title: 'Patient Information', showVitals: true, showAllergies: true },
    { id: 'physician', visible: true, title: 'Attending Physician', showLicense: true, showDegree: true },
    { id: 'impression', visible: true, title: 'Clinical Impression & Diagnosis' },
    { id: 'medications', visible: true, title: 'Medications (℞)' },
    { id: 'investigations', visible: false, title: 'Recommended Diagnostic Tests' },
    { id: 'advice', visible: true, title: 'General Advice & Dietary Precautions' },
    { id: 'footer_signatures', visible: true, title: 'Sign-Off & Attestation' },
  ];
  const activeSections = Array.isArray(sections) && sections.length > 0 ? sections : fallbackSections;

  const localSheetRef = useRef(null);
  const frameRef = useRef(null);

  const assignSheet = (node) => {
    localSheetRef.current = node;
    if (typeof canvasRef === 'function') canvasRef(node);
    else if (canvasRef) canvasRef.current = node;
  };

  // transform: scale() does not shrink the layout box, so a centered sheet
  // overflows both sides of a narrow pane and the left edge cannot be scrolled
  // back into view. The frame matches the scaled size and clips the leftover.
  useEffect(() => {
    const sheet = localSheetRef.current;
    const frame = frameRef.current;
    if (!sheet || !frame || zoom === 1) return undefined;
    const sync = () => {
      if (!sheet.offsetWidth || !sheet.offsetHeight) return;
      frame.style.width = `${Math.ceil(sheet.offsetWidth * zoom)}px`;
      frame.style.height = `${Math.ceil(sheet.offsetHeight * zoom)}px`;
    };
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(sheet);
    return () => observer.disconnect();
  }, [zoom, layout, scenario, hospitalName, logoConfig]);

  const patient = scenario?.patient || {
    full_name: 'Arthur Pendelton',
    patient_id: 'PT-000000',
    age: 45,
    gender: 'Male',
    blood_group: 'O+',
    contact_phone: '+1 (555) 000-0000',
    allergies: ['Penicillin (Hives)'],
    vitals: { blood_pressure: '120/80 mmHg', pulse: '72 bpm', spo2: '99%', weight: '70 kg' },
  };

  const visit = scenario?.visit || {
    rx_number: 'RX-PREVIEW-001',
    date: new Date().toISOString().split('T')[0],
    diagnosis: 'Acute Upper Respiratory Tract Infection',
    next_visit: '7 days',
    advice: ['Hydrate well with warm fluids.', 'Adequate vocal rest and sleep.'],
    medications: [
      {
        name: 'Amoxicillin-Clavulanate (Augmentin 625)',
        generic_name: 'Amoxicillin 500mg + Clavulanic Acid 125mg',
        dosage: '625 mg',
        frequency: 'Twice daily (1-0-1)',
        duration: '5 Days',
        meal_timing: 'After meals',
        instructions: 'Complete the entire course.',
      },
    ],
    investigations: ['Complete Blood Count (CBC)'],
  };

  return (
    <div
      ref={frameRef}
      className="rx-canvas-zoom shrink-0"
      style={zoom === 1 ? undefined : {
        overflow: 'hidden',
        width: `calc(${dimensions.width} * ${zoom})`,
        height: `calc(${dimensions.minHeight} * ${zoom})`,
      }}
    >
      <div
        className={zoom === 1 ? undefined : 'origin-top-left'}
        style={zoom === 1 ? undefined : {
          transform: `scale(${zoom})`,
          transformOrigin: 'top left',
          width: 'fit-content',
        }}
      >
      {/* ── Virtual Sheet of Paper ── */}
      <div
        ref={assignSheet}
        id={sheetId}
        className="rx-paper-sheet bg-white text-[#16233B] shadow-2xl relative select-text print:shadow-none print:m-0"
        style={{
          backgroundColor: '#FFFFFF',
          color: '#16233B',
          width: dimensions.width,
          minHeight: dimensions.minHeight,
          fontFamily: fontFamily,
          fontSize: baseFontSize,
          paddingTop: isPreprinted ? preprintedOffset : (paper.margins?.top || '12mm'),
          paddingBottom: paper.margins?.bottom || '12mm',
          paddingLeft: paper.margins?.left || '12mm',
          paddingRight: paper.margins?.right || '12mm',
          boxSizing: 'border-box',
          overflowX: 'hidden',
          overflowWrap: 'break-word',
        }}
      >
        <style dangerouslySetInnerHTML={{ __html: rxBodyFontCss(`#${sheetId}`, baseFontSize) }} />
        {/* Scoped Custom CSS Overrides */}
        {styling.customCss && (
          <style dangerouslySetInnerHTML={{ __html: styling.customCss }} />
        )}

        {/* ── Pre-Printed Letterhead Clearance Indicator (Hidden in physical print) ── */}
        {isPreprinted && (
          <div
            className="absolute top-0 left-0 right-0 border-b-2 border-dashed border-amber-300 bg-amber-50/50 flex flex-col items-center justify-center text-center px-4 print:hidden pointer-events-none select-none transition-all"
            style={{ height: preprintedOffset }}
          >
            <span className="text-[10px] font-mono font-bold tracking-wider text-amber-700 uppercase">
              Pre-Printed Physical Letterhead Margin ({preprintedOffset})
            </span>
            <span className="text-[9px] text-amber-600/80">
              Digital header omitted • Document text begins directly below this clearance
            </span>
          </div>
        )}

        {/* ── Digital Hospital Letterhead Header ── */}
        {!isPreprinted && (
          <PrescriptionHeader
            header={header}
            hospitalName={header.customHospitalName || hospitalName}
            rxNumber={visit.rx_number}
            date={visit.date}
            accentColor={accentColor}
            logoConfig={logoConfig}
            dense={dense}
          />
        )}

        {/* ── Render Dynamic Ordered Sections ── */}
        <div className="flex flex-col min-w-0" style={{ gap: sectionGapFor(resolvedLayout, paper?.size) }}>
          {groupPrescriptionRows(activeSections).map((row) => {
            const renderSection = (section) => {
            if (!section || section.visible === false) return null;
            switch (section.id) {
              case 'demographics':
                return (
                  <PrescriptionDemographics
                    key="demographics"
                    patient={patient}
                    section={section}
                  />
                );

              case 'physician':
                return (
                  <PrescriptionPhysicianBar
                    key="physician"
                    physician={{
                      doctorName: 'Dr. Alexander Vance',
                      doctorSpecialty: 'Internal Medicine & Cardiology',
                      licenseNumber: 'MED-CA-92819',
                    }}
                    section={section}
                    accentColor={accentColor}
                  />
                );

              case 'impression':
                return (
                  <PrescriptionDiagnosticImpression
                    key="impression"
                    impression={visit.diagnosis}
                    section={section}
                    accentColor={accentColor}
                  />
                );

              case 'medications':
                return (
                  <PrescriptionRxTable
                    key="medications"
                    medications={visit.medications || []}
                    medicationTable={medicationTable}
                    section={section}
                    accentColor={accentColor}
                  />
                );

              case 'investigations':
                return (
                  <PrescriptionInvestigations
                    key="investigations"
                    investigations={visit.investigations || []}
                    section={section}
                    accentColor={accentColor}
                  />
                );

              case 'advice':
                return (
                  <PrescriptionAdvice
                    key="advice"
                    advice={visit.advice || []}
                    nextVisit={visit.next_visit}
                    section={section}
                    accentColor={accentColor}
                  />
                );

              case 'footer_signatures':
                return (
                  <PrescriptionFooter
                    key="footer_signatures"
                    footer={footer}
                    physician={{ doctorName: 'Dr. Alexander Vance' }}
                    rxNumber={visit.rx_number}
                  />
                );

              default:
                return null;
            }
            };

            if (row.type === 'pair') {
              return (
                <div key={`${row.left.id}-${row.right.id}`} className="grid grid-cols-2 items-start min-w-0" style={{ gap: sectionGapFor(resolvedLayout, paper?.size) }}>
                  {renderSection(row.left)}
                  {renderSection(row.right)}
                </div>
              );
            }
            return renderSection(row.section);
          })}
        </div>
      </div>
      </div>
    </div>
  );
}
