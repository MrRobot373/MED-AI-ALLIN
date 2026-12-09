import React, { useState } from 'react';
import { Calendar } from 'lucide-react';

/**
 * Modular Prescription Digital Letterhead Header
 */
export default function PrescriptionHeader({
  header = {},
  hospitalName = 'Life Care Medico Hospital',
  rxNumber = 'RX-000000',
  date = new Date().toISOString().split('T')[0],
  accentColor = '#1D3463',
  logoConfig = null,
  dense = false,
}) {
  const [imgError, setImgError] = useState(false);

  if (header.mode === 'preprinted') {
    return null;
  }

  const isCentered = header.logoPosition === 'center';
  const showLogo = header.showLogo !== false;
  const logoSizeClass =
    header.logoSize === 'small'
      ? 'w-10 h-10'
      : header.logoSize === 'large'
      ? 'w-16 h-16'
      : 'w-12 h-12';

  return (
    <header className={`rx-header flex flex-col border-b border-[#E2E8F0] ${dense ? 'pb-3 mb-1' : 'pb-5 mb-1'}`}>
      <div className={`flex items-start justify-between gap-3 min-w-0 ${isCentered ? 'flex-col items-center text-center' : ''}`}>
        {/* Logo and Hospital Name */}
        <div className={`flex items-center gap-3 min-w-0 ${isCentered ? 'flex-col items-center' : 'flex-1'}`}>
          {showLogo && (
            <div
              className={`rounded-lg flex items-center justify-center font-bold text-base overflow-hidden shrink-0 border border-slate-200 bg-slate-50 ${logoSizeClass}`}
            >
              {logoConfig?.type === 'custom' && logoConfig?.customImageUrl ? (
                <img src={logoConfig.customImageUrl} alt="Logo" className="w-full h-full object-contain" />
              ) : imgError ? (
                <span className="text-xs font-bold font-mono text-[#1D3463]">HSP</span>
              ) : (
                <img
                  src="/logo.png"
                  alt="Hospital Logo"
                  className="w-full h-full object-contain"
                  onError={() => setImgError(true)}
                />
              )}
            </div>
          )}

          <div className="min-w-0">
            <h1
              className="text-sm font-bold tracking-tight leading-tight break-words"
              style={{ color: accentColor }}
            >
              {header.customHospitalName || hospitalName}
            </h1>

            {header.showTagline !== false && (
              <p className="text-[11px] text-[#637188] font-medium mt-0.5">
                {header.customTagline || 'Center for Diagnostic Medicine & Clinical AI'}
              </p>
            )}

            {header.showAccreditation !== false && header.customAccreditation && (
              <p className="text-[10.5px] text-[#8A97AB] mt-1 break-words">
                {header.customAccreditation}
              </p>
            )}
          </div>
        </div>

        {/* Prescription Metadata */}
        <div className={`text-right flex flex-col gap-0.5 shrink-0 ${isCentered ? 'items-center mt-2' : 'items-end'}`}>
          <span className="text-[9.5px] font-bold tracking-wider uppercase text-[#8A97AB]">
            Official Outpatient Prescription
          </span>
          <span className="font-mono text-xs font-bold text-[#16233B]">
            {rxNumber}
          </span>
          <div className="flex items-center gap-1 text-[10.5px] text-[#637188]">
            <Calendar className="w-3 h-3" />
            <span>Date: {date}</span>
          </div>
          {header.showContactInfo !== false && header.customHelpline && (
            <span className="text-[10px] text-[#8A97AB] mt-0.5">
              Helpline: {header.customHelpline}
            </span>
          )}
        </div>
      </div>
    </header>
  );
}
