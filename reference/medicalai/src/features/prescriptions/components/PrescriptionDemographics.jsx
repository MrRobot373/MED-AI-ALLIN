import React from 'react';

/**
 * Modular Patient Demographics, Vitals & Allergy Ribbon
 */
export default function PrescriptionDemographics({
  patient = {},
  section = {},
}) {
  const patientName = patient.patientName || patient.full_name || patient.name || 'Patient Name';
  const patientId = patient.patientId || patient.patient_id || patient.id || 'PT-000000';
  const age = patient.age !== undefined && patient.age !== null ? `${patient.age} Y` : 'N/A';
  const gender = patient.gender || 'N/A';
  const bloodGroup = patient.bloodGroup || patient.blood_group || 'N/A';

  const allergyItems = (() => {
    const raw = patient.allergies;
    const asText = (item) => (
      typeof item === 'object' && item !== null
        ? item.name || item.allergen || ''
        : String(item || '')
    );
    const isClear = (value) => {
      const text = String(value || '').trim().toLowerCase();
      return !text || text === 'nkda' || text === 'none' || text.includes('no known');
    };
    if (!raw) return [];
    if (Array.isArray(raw)) {
      return raw.map(asText).map((item) => item.trim()).filter((item) => item && !isClear(item));
    }
    if (typeof raw === 'string') {
      if (isClear(raw)) return [];
      return raw.split(/[,;]/).map((item) => item.trim()).filter(Boolean);
    }
    const text = asText(raw).trim();
    return text && !isClear(text) ? [text] : [];
  })();

  const hasAllergies = allergyItems.length > 0;

  const vitals = patient.vitals || null;

  const vitalLine = section.showVitals !== false && vitals
    ? [
        vitals.blood_pressure && `BP ${vitals.blood_pressure}`,
        vitals.pulse && `Pulse ${vitals.pulse}`,
        vitals.spo2 && `SpO₂ ${vitals.spo2}`,
        vitals.weight && `Weight ${vitals.weight}`,
      ].filter(Boolean).join('   ')
    : '';

  return (
    <section className="rx-section-demographics flex flex-col text-xs" style={{ gap: '3mm' }}>
      <div className="grid gap-x-4 gap-y-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(28mm, 1fr))' }}>
        {[
          ['Patient', patientName],
          ['ID', patientId],
          ['Age / sex', `${age} · ${gender}`],
          ['Blood', bloodGroup],
        ].map(([label, value]) => (
          <div key={label} className="min-w-0">
            <span className="text-[10px] text-[#8A97AB] block">{label}</span>
            <span className="font-medium text-[#16233B] break-words">{value}</span>
          </div>
        ))}
      </div>
      {vitalLine && (
        <p className="text-[11px] text-[#475569] leading-relaxed">{vitalLine}</p>
      )}
      {section.showAllergies !== false && (
        <p className={`rx-allergies text-[11px] leading-relaxed ${hasAllergies ? 'text-rose-800' : 'text-emerald-800'}`}>
          {hasAllergies ? `Allergies  ${allergyItems.join(', ')}` : 'No known drug allergies'}
        </p>
      )}
    </section>
  );
}
