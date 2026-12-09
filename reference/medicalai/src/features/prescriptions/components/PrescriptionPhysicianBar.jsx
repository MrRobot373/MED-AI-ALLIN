import React from 'react';

/**
 * Modular Attending Physician Credentials Bar
 */
export default function PrescriptionPhysicianBar({
  physician = {},
  section = {},
}) {
  const doctorName = physician.doctorName || physician.full_name || 'Attending Physician';
  const specialty = physician.doctorSpecialty || physician.specialty || 'General & Diagnostic Medicine';
  const licenseNumber = physician.licenseNumber || physician.license_number || 'MD-84920-CA';

  return (
    <section className="rx-section-physician flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-xs min-w-0">
      <div className="min-w-0">
        <span className="font-medium text-[#16233B]">{doctorName}</span>
        {section.showDegree !== false && (
          <span className="text-[11px] text-[#637188] ml-2">{specialty}</span>
        )}
      </div>
      {section.showLicense !== false && (
        <div className="text-[10px] font-mono text-[#637188]">
          Reg: <strong className="text-[#16233B]">{licenseNumber}</strong>
        </div>
      )}
    </section>
  );
}
