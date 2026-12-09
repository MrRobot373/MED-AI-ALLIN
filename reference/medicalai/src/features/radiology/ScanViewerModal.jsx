import React, { useEffect } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { resolveMediaUrl } from './RadiologyWorkspace';
import InteractiveScanStage from './InteractiveScanStage';

export default function ScanViewerModal({
  isOpen,
  onClose,
  study,
  scans = [],
  activeScanIndex = 0,
  onSelectScan = null,
  initialInvert = false,
  initialClahe = false,
  seriesSlices = [],
  currentSliceIndex = 0,
  onSliceChange = null,
  activeModalityTab = 'Chest X-Ray',
}) {
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !study) return null;

  const currentScanObj = scans && scans[activeScanIndex] ? scans[activeScanIndex] : null;
  const rawActiveSrc =
    currentScanObj?.imageSrc ||
    currentScanObj?.url ||
    currentScanObj?.preview_url ||
    currentScanObj?.file_path ||
    study?.imageSrc ||
    study?.url ||
    study?.preview_url ||
    study?.file_path;
  const rawEnhancedSrc =
    currentScanObj?.enhancedSrc ||
    currentScanObj?.enhanced_url ||
    currentScanObj?.enhanced_file_path ||
    study?.enhancedSrc ||
    study?.enhanced_url ||
    study?.enhanced_file_path;

  const activeSrc = resolveMediaUrl(rawActiveSrc) || rawActiveSrc || '';
  const enhancedSrc = resolveMediaUrl(rawEnhancedSrc) || rawEnhancedSrc || '';
  const pid = study.patientId || study.patient_id || 'PT-ID';

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-5 bg-slate-950/85 backdrop-blur-sm animate-in fade-in duration-150 font-sans"
      onClick={onClose}
    >
      <div
        className="w-full max-w-6xl h-[92vh] bg-[#020617] border border-[#1E293B] rounded-2xl shadow-elevated flex flex-col overflow-hidden text-white"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header Bar */}
        <div className="flex items-center justify-between px-5 py-3 border-b border-[#1E293B] bg-[#0A1224]/90 backdrop-blur-md select-none shrink-0">
          <div className="flex items-center gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-white tracking-tight">
                  {study.patientName || 'Diagnostic Scan Viewport'}
                </h3>
                <span className="text-xs px-2 py-0.5 rounded-full bg-[#1E293B] text-[#94A3B8] font-mono border border-[#334155]/60">
                  {pid}
                </span>
                <span className="text-xs px-2.5 py-0.5 rounded-full bg-[#E7EEFE] text-[#154CC1] font-semibold border border-[#246BFD]/30">
                  {study.modality || activeModalityTab}
                </span>
              </div>
              <p className="text-[11px] text-[#94A3B8] mt-0.5">
                {study.anatomicalRegion || 'Radiology Study'} • Full Diagnostic PACS Stage
              </p>
            </div>
          </div>

          <button
            type="button"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 border border-zinc-700/60 transition-colors cursor-pointer"
            onClick={onClose}
            title="Close viewer (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Full Interactive PACS Canvas Stage */}
        <div className="flex-1 min-h-0 relative flex flex-col">
          <InteractiveScanStage
            key={`${pid}-${activeScanIndex}-${activeSrc}`}
            imageSrc={activeSrc}
            enhancedSrc={enhancedSrc}
            patientId={pid}
            modality={study.modality || activeModalityTab}
            activeModalityTab={activeModalityTab}
            seriesSlices={seriesSlices}
            currentSliceIndex={currentSliceIndex}
            onSliceChange={onSliceChange}
            initialInvert={initialInvert}
            initialClahe={initialClahe}
            showAnnotationTools={false}
          />

          {/* Previous / Next Scan Navigation Buttons */}
          {scans.length > 1 && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  const prevIdx = activeScanIndex > 0 ? activeScanIndex - 1 : scans.length - 1;
                  if (onSelectScan) onSelectScan(prevIdx);
                }}
                className="absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/75 hover:bg-[#246BFD] border border-white/20 text-white flex items-center justify-center shadow-xl transition-all cursor-pointer z-30"
                title="Previous scan view"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  const nextIdx = activeScanIndex < scans.length - 1 ? activeScanIndex + 1 : 0;
                  if (onSelectScan) onSelectScan(nextIdx);
                }}
                className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/75 hover:bg-[#246BFD] border border-white/20 text-white flex items-center justify-center shadow-xl transition-all cursor-pointer z-30"
                title="Next scan view"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </>
          )}

          {/* Multi-scan bottom dock */}
          {scans.length > 1 && (
            <div
              className="absolute bottom-14 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 bg-black/85 backdrop-blur-md px-3 py-1.5 rounded-2xl border border-white/15 shadow-2xl max-w-[90%] overflow-x-auto"
              onClick={(e) => e.stopPropagation()}
            >
              {scans.map((s, idx) => {
                const isActive = idx === activeScanIndex;
                return (
                  <button
                    key={s.id || idx}
                    type="button"
                    onClick={() => {
                      if (onSelectScan) onSelectScan(idx);
                    }}
                    className={`shrink-0 flex items-center gap-2 px-2.5 py-1 rounded-xl transition-all cursor-pointer border ${
                      isActive
                        ? 'bg-[#246BFD]/30 border-[#246BFD] ring-1 ring-[#246BFD]'
                        : 'bg-zinc-900 border-zinc-700/60 hover:border-zinc-500 opacity-70 hover:opacity-100'
                    }`}
                  >
                    <div className="w-6 h-6 rounded overflow-hidden bg-black shrink-0 border border-white/10">
                      <img src={resolveMediaUrl(s.imageSrc || s.preview_url)} alt={s.label} className="w-full h-full object-cover" />
                    </div>
                    <span className="text-[11px] font-bold text-white truncate max-w-[100px]">
                      {s.label || `Scan ${idx + 1}`}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
