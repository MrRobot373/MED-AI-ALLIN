import React from 'react';
import { CheckCircle2 } from 'lucide-react';

/**
 * Prescription sign-off: stamp and signature only.
 */
export default function PrescriptionFooter({
  footer = {},
  physician = {},
  section = {},
}) {
  if (section?.visible === false) return null;
  const doctorName = physician.doctorName || physician.full_name || 'Attending Physician';

  return (
    <section className="rx-section-signatures pt-4 mt-1 border-t border-[#E2E8F0] flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-end gap-6 text-xs">
        <div className="flex items-center gap-3">
          {footer.showDoctorStampBox !== false && (
            <div className="w-16 h-16 rounded-full border-2 border-dashed border-slate-300 flex flex-col items-center justify-center text-center p-1 text-[8px] text-slate-400 select-none">
              <span className="font-bold uppercase tracking-wider text-[7px]">Official Seal</span>
              <span>Hospital OPD</span>
            </div>
          )}

          <div className="text-right flex flex-col items-end gap-0.5">
            {footer.showDigitalSignature !== false && (
              <div className="border-b border-[#16233B] min-w-32 pb-0.5 text-center font-serif text-xs italic font-semibold text-[#16233B]">
                {doctorName}
              </div>
            )}
            <span className="text-[9.5px] text-[#8A97AB]">
              Attending Physician
            </span>
            <span className="text-[9px] text-emerald-600 font-mono flex items-center gap-1 mt-0.5">
              <CheckCircle2 className="w-2.5 h-2.5 text-emerald-600" />
              <span>Digitally Verified</span>
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
