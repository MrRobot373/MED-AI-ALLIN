import React from 'react';

/**
 * Modular Doctor Advice & Follow-Up Section
 */
export default function PrescriptionAdvice({
  advice = [],
  nextVisit = '',
  section = {},
  accentColor = '#1D3463',
}) {
  const adviceList = Array.isArray(advice)
    ? advice
    : typeof advice === 'string' && advice.trim()
    ? [advice]
    : [];

  if (section?.visible === false) return null;
  if (adviceList.length === 0 && !nextVisit) return null;

  return (
    <section className="rx-section-advice flex flex-col gap-2 text-xs">
      <h3
        className="text-[12px] font-medium text-[#16233B]"
        style={{ color: accentColor }}
      >
        {section.title || "Doctor's Advice & Follow-Up"}
      </h3>
      {adviceList.length > 0 && (
        <ul className="list-disc list-inside space-y-1.5 pl-0.5 text-xs text-[#16233B]">
          {adviceList.map((item, idx) => (
            <li key={idx} className="leading-relaxed">
              {item}
            </li>
          ))}
        </ul>
      )}
      {nextVisit && (
        <p className="text-[11px] text-[#637188] font-semibold mt-0.5">
          Review in OPD: <span className="text-[#16233B]">{nextVisit}</span>
        </p>
      )}
    </section>
  );
}
