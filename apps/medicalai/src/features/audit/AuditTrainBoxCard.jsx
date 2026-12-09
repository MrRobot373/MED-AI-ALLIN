import React from 'react';
import { Calendar, Stethoscope, ChevronRight } from 'lucide-react';
import { formatAuditDate } from './auditTrailService';
import { useAppSettings } from '../../context/AppSettingsContext';

export default function AuditTrainBoxCard({
  visit,
  isLatest = false,
  isRoot = false,
  isDarkMode,
  onClick,
  compact = false,
}) {
  let appSettings = null;
  try {
    appSettings = useAppSettings();
  } catch (_) {}

  const activeDarkMode =
    (appSettings && typeof appSettings.isDarkMode === 'boolean')
      ? appSettings.isDarkMode
      : (typeof isDarkMode === 'boolean' && isDarkMode)
      ? isDarkMode
      : (typeof document !== 'undefined' && document.documentElement.classList.contains('dark'));

  const docName = visit.doctor?.name || visit.doctor_name || 'Attending Physician';
  const department =
    visit.doctor?.department ||
    visit.doctor?.specialty ||
    visit.doctor_specialty ||
    visit.department ||
    'General Medicine';
  const visitId = visit.id
    ? visit.id.length > 14
      ? `${visit.id.slice(0, 12)}…`
      : visit.id
    : `ENC-#${visit.visit_number || 1}`;
  const formattedDate = formatAuditDate(visit.visit_date || visit.created_at);

  return (
    <div
      onClick={onClick}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick && onClick();
        }
      }}
      className={`group w-full text-left rounded-xl border p-3 transition-all duration-150 cursor-pointer select-none ${
        activeDarkMode
          ? 'bg-[#141924]/90 border-[#272C3A] hover:border-[#246BFD]/60 hover:bg-[#181F2D]'
          : 'bg-white border-[#DCE2EA] hover:border-[#246BFD]/60 hover:bg-[#F9FBFF] hover:shadow-xs'
      }`}
    >
      {/* ── Top Row: Visit ID & Visit Date ── */}
      <div className="flex items-center justify-between gap-2 mb-2">
        <span
          className={`font-mono text-[11px] font-semibold px-2 py-0.5 rounded tracking-wide ${
            activeDarkMode ? 'bg-[#1D2433] text-[#93C5FD]' : 'bg-[#EFF6FF] text-[#1D4ED8]'
          }`}
        >
          {visitId}
        </span>

        <span
          className={`text-[11px] font-medium flex items-center gap-1.5 ${
            activeDarkMode ? 'text-[#95A0B1]' : 'text-[#637188]'
          }`}
        >
          <Calendar className="w-3.5 h-3.5 text-[#94A3B8]" />
          <span>{formattedDate}</span>
        </span>
      </div>

      {(visit.audit_events || [])
        .filter((evt) => evt && evt.type === 'DEMOGRAPHICS' && evt.title)
        .map((evt) => (
          <p
            key={`${evt.time || ''}-${evt.title}`}
            className={`text-[11px] leading-snug mb-2 ${activeDarkMode ? 'text-[#FECACA]' : 'text-[#1D3463]'}`}
          >
            {evt.title}
          </p>
        ))}

      {/* ── Bottom Row: Doctor Name & Department ── */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div
            className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
              activeDarkMode ? 'bg-[#1E2638] text-[#93C5FD]' : 'bg-[#EBF0F7] text-[#1D3463]'
            }`}
          >
            <Stethoscope className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0">
            <p
              className={`text-xs font-semibold truncate ${
                activeDarkMode ? 'text-[#EBEFF5]' : 'text-[#16233B]'
              }`}
            >
              {docName}
            </p>
            <p
              className={`text-[11px] truncate ${
                activeDarkMode ? 'text-[#95A0B1]' : 'text-[#637188]'
              }`}
            >
              {department}
            </p>
          </div>
        </div>

        <ChevronRight className="w-4 h-4 text-[#94A3B8] group-hover:text-[#246BFD] group-hover:translate-x-0.5 transition-all shrink-0" />
      </div>
    </div>
  );
}
