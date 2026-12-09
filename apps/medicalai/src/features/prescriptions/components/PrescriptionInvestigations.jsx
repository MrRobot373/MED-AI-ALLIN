import React from 'react';

/**
 * Modular Investigations & Lab Tests Section
 */
export default function PrescriptionInvestigations({
  investigations = [],
  section = {},
  accentColor = '#1D3463',
}) {
  if (section?.visible === false) return null;
  const items = Array.isArray(investigations) ? investigations.filter(Boolean) : [];
  if (items.length === 0 && section?.visible !== true) return null;

  return (
    <section data-rx-section="investigations" className="rx-section-investigations flex flex-col gap-1.5 text-xs">
      <h3
        className="text-[12px] font-medium text-[#16233B]"
        style={{ color: accentColor }}
      >
        {section.title || 'Recommended Investigations & Labs'}
      </h3>
      {items.length > 0 ? (
        <ul className="space-y-1 text-xs text-[#16233B]">
          {items.map((test, idx) => (
            <li key={idx} className="leading-relaxed">{test}</li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-[#64748B]">None recorded.</p>
      )}
    </section>
  );
}
