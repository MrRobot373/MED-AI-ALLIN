import React from 'react';

/**
 * Modular Diagnostic Impression & Clinical Findings
 */
export default function PrescriptionDiagnosticImpression({
  impression = '',
  section = {},
  accentColor = '#1D3463',
}) {
  if (!impression) return null;

  return (
    <section className="rx-section-impression flex flex-col gap-1 text-xs">
      <h3
        className="text-[12px] font-medium text-[#16233B] flex items-center gap-1.5"
        style={{ color: accentColor }}
      >
        <span>{section.title || 'Diagnostic Impression & Clinical Findings'}</span>
      </h3>
      <p className="text-xs text-[#16233B] leading-relaxed pl-0.5">
        {impression}
      </p>
    </section>
  );
}
