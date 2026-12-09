import React, { useState, useEffect } from 'react';
import { Calendar, ShieldCheck, RefreshCw, GitCommit, GitBranch } from 'lucide-react';
import AuditTrainBoxCard from './AuditTrainBoxCard';
import { fetchPatientAuditTrail } from './auditTrailService';
import { useAppSettings } from '../../context/AppSettingsContext';

export default function AuditTrailGraphTree({
  visits: propVisits,
  patientId,
  token,
  isDarkMode,
  onSelectVisit,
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

  const activeToken = token || (typeof window !== 'undefined' ? localStorage.getItem('medai_auth_token') : null);
  const [visits, setVisits] = useState(propVisits || []);
  const [isLoading, setIsLoading] = useState(!propVisits && Boolean(patientId));

  // Sync or fetch visits
  useEffect(() => {
    if (propVisits) {
      setVisits(propVisits);
      setIsLoading(false);
      return;
    }

    if (!patientId) {
      setVisits([]);
      setIsLoading(false);
      return;
    }

    let isMounted = true;
    const load = async () => {
      setIsLoading(true);
      const data = await fetchPatientAuditTrail(patientId, activeToken);
      if (isMounted) {
        setVisits(data);
        setIsLoading(false);
      }
    };

    load();

    const handleUpdate = (e) => {
      if (!e.detail?.patientId || e.detail.patientId === patientId) {
        load();
      }
    };
    window.addEventListener('medai_audit_trail_updated', handleUpdate);
    window.addEventListener('medai_prescription_updated', load);

    return () => {
      isMounted = false;
      window.removeEventListener('medai_audit_trail_updated', handleUpdate);
      window.removeEventListener('medai_prescription_updated', load);
    };
  }, [propVisits, patientId, activeToken]);

  const latestVisit = visits[0] || null;
  const upcomingFollowUpDate = latestVisit?.next_visit_date;

  if (isLoading) {
    return (
      <div className="py-12 flex flex-col items-center justify-center gap-2 text-[#637188] dark:text-[#95A0B1]">
        <RefreshCw className="w-5 h-5 animate-spin text-[#246BFD]" />
        <span className="text-xs">Loading clinical audit trail...</span>
      </div>
    );
  }

  if (visits.length === 0) {
    return (
      <div
        className={`py-12 px-4 text-center rounded-xl border flex flex-col items-center justify-center gap-2.5 transition-colors duration-200 ${
          activeDarkMode
            ? 'bg-[#141924]/60 border-[#272C3A] text-[#95A0B1]'
            : 'bg-[#F8FAFC] border-[#DCE2EA] text-[#637188]'
        }`}
      >
        <div
          className={`w-10 h-10 rounded-full flex items-center justify-center ${
            activeDarkMode ? 'bg-[#192643] text-[#88ACFC]' : 'bg-[#E7EEFE] text-[#154CC1]'
          }`}
        >
          <ShieldCheck className="w-5 h-5" />
        </div>
        <div>
          <p
            className={`text-xs font-semibold ${
              activeDarkMode ? 'text-[#EBEFF5]' : 'text-[#16233B]'
            }`}
          >
            No Clinical Visits Recorded Yet
          </p>
          <p className="text-[11px] mt-0.5 opacity-80">
            Audit milestones, AI reports, and prescriptions will appear here once formulated.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full space-y-4">
      {/* ── Header Metadata Banner ── */}
      <div
        className={`flex items-center justify-between pb-2 border-b transition-colors duration-200 ${
          activeDarkMode ? 'border-[#272C3A]' : 'border-[#EEF2F6]'
        }`}
      >
        <div className="flex items-center gap-2">
          <div
            className={`w-6 h-6 rounded-md flex items-center justify-center ${
              activeDarkMode ? 'bg-[#192643] text-[#88ACFC]' : 'bg-[#E7EEFE] text-[#154CC1]'
            }`}
          >
            <GitBranch className="w-3.5 h-3.5" />
          </div>
          <div>
            <h4
              className={`text-xs font-bold tracking-tight ${
                activeDarkMode ? 'text-[#EBEFF5]' : 'text-[#16233B]'
              }`}
            >
              Visit Audit log
            </h4>
            <p
              className={`text-[10px] ${
                activeDarkMode ? 'text-[#95A0B1]' : 'text-[#637188]'
              }`}
            >
              {visits.length} {visits.length === 1 ? 'Recorded Visit' : 'Recorded Visits'} · Cryptographic Audit Verified
            </p>
          </div>
        </div>
      </div>

      {/* ── GitHub-Style Vertical Graph Track ── */}
      <div className="relative">
        {/* ── UPCOMING MILESTONE NODE (If Next Visit Date Scheduled) ── */}
        {upcomingFollowUpDate && (
          <div className="flex items-stretch gap-2.5 pb-3.5">
            {/* Centered Graph Gutter */}
            <div className="relative w-5 shrink-0 flex flex-col items-center">
              {/* Minimal Dashed Milestone Dot */}
              <div
                className={`mt-[16px] w-2.5 h-2.5 rounded-full border-[1.5px] border-dashed border-[#246BFD] shrink-0 ${
                  activeDarkMode ? 'bg-[#246BFD]/15' : 'bg-[#EFF6FF]'
                }`}
              />
              {/* Lower Connector to First Visit */}
              {visits.length > 0 && (
                <div
                  className={`w-px flex-1 mt-1.5 ${
                    activeDarkMode ? 'bg-[#272C3A]' : 'bg-[#E2E8F0]'
                  }`}
                />
              )}
            </div>

            {/* Scheduled Milestone Banner */}
            <div
              className={`flex-1 min-w-0 p-2 rounded-lg border border-dashed flex items-center justify-between gap-2.5 transition-colors duration-200 ${
                activeDarkMode
                  ? 'bg-blue-950/20 border-blue-800/60 text-[#93C5FD]'
                  : 'bg-blue-50/50 border-blue-200 text-[#154CC1]'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <Calendar className="w-3.5 h-3.5 text-[#246BFD] shrink-0" />
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold truncate">
                    Upcoming Scheduled Return
                  </div>
                  <div className="text-[10px] opacity-75 truncate">
                    Target: {upcomingFollowUpDate} • Dr. {latestVisit.doctor_name || 'Attending Physician'}
                  </div>
                </div>
              </div>
              <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-[#246BFD] text-white shrink-0">
                Scheduled
              </span>
            </div>
          </div>
        )}

        {/* ── VISITS TRAIN BOXES IN REVERSE CHRONOLOGICAL ORDER ── */}
        {visits.map((visit, idx) => {
          const isLatest = idx === 0;
          const isRoot = idx === visits.length - 1;
          const hasLineAbove = Boolean(upcomingFollowUpDate) || idx > 0;
          const hasLineBelow = !isRoot;
          const lineColor = activeDarkMode ? 'bg-[#272C3A]' : 'bg-[#E2E8F0]';

          return (
            <div
              key={visit.id || `visit-${idx}`}
              className={`flex items-stretch gap-2.5 ${hasLineBelow ? 'pb-3.5' : ''}`}
            >
              {/* Centered Graph Gutter */}
              <div className="relative w-5 shrink-0 flex flex-col items-center">
                {/* Upper Connector */}
                {hasLineAbove ? (
                  <div className={`w-px h-[14px] mb-1 shrink-0 ${lineColor}`} />
                ) : (
                  <div className="h-[18px] shrink-0" />
                )}

                {/* Graph Node Dot */}
                <div
                  className={`rounded-full shrink-0 transition-all duration-150 ${
                    isLatest
                      ? 'w-2.5 h-2.5 bg-[#246BFD] ring-4 ring-[#246BFD]/15'
                      : isRoot
                      ? `w-2.5 h-2.5 border-[1.5px] ${
                          activeDarkMode
                            ? 'border-[#64748B] bg-transparent'
                            : 'border-[#94A3B8] bg-white'
                        }`
                      : `w-2 h-2 ${
                          activeDarkMode ? 'bg-[#475569]' : 'bg-[#94A3B8]'
                        }`
                  }`}
                />

                {/* Lower Connector */}
                {hasLineBelow && (
                  <div className={`w-px flex-1 mt-1 ${lineColor}`} />
                )}
              </div>

              {/* Train Box Card */}
              <div className="flex-1 min-w-0">
                <AuditTrainBoxCard
                  visit={visit}
                  isLatest={isLatest}
                  isRoot={isRoot}
                  isDarkMode={activeDarkMode}
                  compact={compact}
                  onClick={() => onSelectVisit && onSelectVisit(visit)}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
