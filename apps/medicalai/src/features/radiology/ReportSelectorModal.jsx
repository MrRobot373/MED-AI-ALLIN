import React, { useState } from 'react';
import {
  Search,
  FolderOpen,
  X,
  FileText,
  Calendar,
  CheckCircle2,
  AlertCircle,
  Columns2,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  ArrowLeft,
} from 'lucide-react';
import chestXRaySample from '../../assets/chest-xray-sample.png';

export default function ReportSelectorModal({
  isOpen,
  onClose,
  studies = [],
  onSelectStudy,
  onOpenPatientManager,
  onUploadNew,
  currentStudy = null,
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPriorForSplit, setSelectedPriorForSplit] = useState(null);
  const [syncZoom, setSyncZoom] = useState(1);
  const [syncPan, setSyncPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const [syncEnabled, setSyncEnabled] = useState(true);

  if (!isOpen) return null;

  const filteredStudies = studies.filter((study) => {
    const q = searchQuery.toLowerCase();
    const nameMatch = study.patientName?.toLowerCase().includes(q);
    const idMatch = study.patientId?.toLowerCase().includes(q);
    const modalityMatch = study.modality?.toLowerCase().includes(q);
    const titleMatch = study.title?.toLowerCase().includes(q);
    return nameMatch || idMatch || modalityMatch || titleMatch;
  });

  const handleCloseAll = () => {
    setSelectedPriorForSplit(null);
    setSyncZoom(1);
    setSyncPan({ x: 0, y: 0 });
    onClose();
  };

  // ── Split-Screen Synchronized Comparison View (RAD-034) ──
  if (selectedPriorForSplit) {
    const priorSrc = selectedPriorForSplit.imageSrc || selectedPriorForSplit.preview_url || chestXRaySample;
    const currentSrc = currentStudy?.imageSrc || currentStudy?.preview_url || chestXRaySample;

    const handleMouseDown = (e) => {
      if (e.button !== 0) return;
      setIsDragging(true);
      setDragStart({ x: e.clientX - syncPan.x, y: e.clientY - syncPan.y });
    };

    const handleMouseMove = (e) => {
      if (!isDragging) return;
      setSyncPan({ x: e.clientX - dragStart.x, y: e.clientY - dragStart.y });
    };

    const handleMouseUp = () => setIsDragging(false);

    return (
      <div
        id="prior-comparison-split-modal"
        className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-950/85 backdrop-blur-sm p-3 sm:p-5"
        onClick={handleCloseAll}
      >
        <div
          className="bg-[#020617] text-white rounded-2xl border border-[#1E293B] shadow-2xl w-full max-w-6xl h-[90vh] flex flex-col overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="px-5 py-3 border-b border-[#1E293B] bg-[#0A1224] flex items-center justify-between flex-wrap gap-2 shrink-0">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setSelectedPriorForSplit(null)}
                className="p-1.5 rounded-lg bg-[#1E293B] text-zinc-300 hover:text-white cursor-pointer"
                title="Back to study list"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <div>
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <Columns2 className="w-4 h-4 text-[#38BDF8]" />
                  <span>Side-by-Side Study Comparison</span>
                </h3>
                <p className="text-[11px] text-[#94A3B8]">
                  Prior ({selectedPriorForSplit.studyDate || '6 months ago'}) vs. Current ({currentStudy?.studyDate || 'Today'})
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSyncEnabled((v) => !v)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold border cursor-pointer ${
                  syncEnabled
                    ? 'bg-[#246BFD] text-white border-[#246BFD]'
                    : 'bg-[#1E293B] text-zinc-300 border-[#334155]'
                }`}
              >
                {syncEnabled ? 'Sync Pan/Zoom: ON' : 'Sync Pan/Zoom: OFF'}
              </button>

              <div className="flex items-center bg-[#1E293B] rounded-lg border border-[#334155] p-0.5">
                <button
                  type="button"
                  onClick={() => setSyncZoom((z) => Math.max(0.5, +(z - 0.25).toFixed(2)))}
                  className="px-2 py-1 text-xs hover:text-white text-zinc-300 cursor-pointer"
                  title="Zoom Out"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="px-2 text-xs font-mono">{Math.round(syncZoom * 100)}%</span>
                <button
                  type="button"
                  onClick={() => setSyncZoom((z) => Math.min(4, +(z + 0.25).toFixed(2)))}
                  className="px-2 py-1 text-xs hover:text-white text-zinc-300 cursor-pointer"
                  title="Zoom In"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  setSyncZoom(1);
                  setSyncPan({ x: 0, y: 0 });
                }}
                className="p-1.5 rounded-lg bg-[#1E293B] text-zinc-300 hover:text-white border border-[#334155] cursor-pointer"
                title="Reset sync zoom/pan"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={handleCloseAll}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
                aria-label="Close comparison"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Synchronized Split Viewport */}
          <div className="flex-1 grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[#1E293B] min-h-0">
            {/* Left: Prior Study */}
            <div className="flex flex-col min-h-0 relative bg-[#020617]">
              <div className="px-3 py-1.5 bg-[#0F172A] border-b border-[#1E293B] flex items-center justify-between text-[11px]">
                <span className="font-semibold text-amber-300">PRIOR STUDY · {selectedPriorForSplit.studyDate || 'Baseline'}</span>
                <span className="font-mono text-zinc-400">{selectedPriorForSplit.modality || 'X-Ray'}</span>
              </div>
              <div
                className="flex-1 overflow-hidden flex items-center justify-center cursor-grab active:cursor-grabbing select-none"
                onMouseDown={handleMouseDown}
                onMouseMove={handleMouseMove}
                onMouseUp={handleMouseUp}
                onMouseLeave={handleMouseUp}
              >
                <img
                  src={priorSrc}
                  alt="Prior study"
                  draggable={false}
                  className="max-h-[75vh] max-w-[90%] object-contain pointer-events-none transition-transform duration-75"
                  style={{
                    transform: `translate(${syncEnabled ? syncPan.x : 0}px, ${syncEnabled ? syncPan.y : 0}px) scale(${syncEnabled ? syncZoom : 1})`,
                  }}
                />
              </div>
            </div>

            {/* Right: Current Study */}
            <div className="flex flex-col min-h-0 relative bg-[#020617]">
              <div className="px-3 py-1.5 bg-[#0F172A] border-b border-[#1E293B] flex items-center justify-between text-[11px]">
                <span className="font-semibold text-emerald-400">CURRENT STUDY · {currentStudy?.studyDate || 'Active'}</span>
                <span className="font-mono text-zinc-400">{currentStudy?.modality || 'X-Ray'}</span>
              </div>
              <div
                className="flex-1 overflow-hidden flex items-center justify-center cursor-grab active:cursor-grabbing select-none"
                onMouseDown={handleMouseDown}
                onMouseMove={handleMouseMove}
                onMouseUp={handleMouseUp}
                onMouseLeave={handleMouseUp}
              >
                <img
                  src={currentSrc}
                  alt="Current study"
                  draggable={false}
                  className="max-h-[75vh] max-w-[90%] object-contain pointer-events-none transition-transform duration-75"
                  style={{
                    transform: `translate(${syncPan.x}px, ${syncPan.y}px) scale(${syncZoom})`,
                  }}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      id="report-selector-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-2xs p-4 animate-fadeIn"
      onClick={handleCloseAll}
    >
      <div
        className="bg-white rounded-2xl border border-zinc-200 shadow-xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden animate-scaleUp"
        onClick={(e) => e.stopPropagation()}
      >
        {/* ── Modal Header ── */}
        <div className="px-5 py-4 border-b border-zinc-200 flex items-center justify-between bg-zinc-50/70">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#E7EEFE] text-[#154CC1] border border-[#246BFD]/25 flex items-center justify-center shadow-2xs">
              <Columns2 className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-zinc-900 tracking-tight">
                Compare Prior Study / Select Archived Report
              </h3>
              <p className="text-[11px] text-zinc-500">
                Select an archived patient study to launch synchronized side-by-side split-screen comparison
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleCloseAll}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 transition-colors cursor-pointer"
            aria-label="Close dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* ── Search Bar ── */}
        <div className="p-4 border-b border-zinc-200/80 bg-white">
          <div className="relative">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by patient name, ID (e.g. PT-1001), or modality..."
              className="w-full pl-9 pr-3 py-2 text-xs text-zinc-900 bg-zinc-50 border border-zinc-200 rounded-lg focus:outline-none focus:border-[#246BFD] focus:bg-white transition-all placeholder:text-zinc-400"
              autoFocus
            />
          </div>
        </div>

        {/* ── Studies List ── */}
        <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-2.5 bg-[#FAFBF9]">
          {filteredStudies.length > 0 ? (
            filteredStudies.map((study) => {
              const isVerified = study.isVerified || study.status === 'VERIFIED';

              return (
                <div
                  key={study.id}
                  onClick={() => setSelectedPriorForSplit(study)}
                  className="group bg-white border border-zinc-200 hover:border-[#246BFD]/50 hover:bg-[#E7EEFE]/20 rounded-xl p-3.5 transition-all shadow-2xs flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-lg bg-zinc-100 group-hover:bg-[#E7EEFE] text-zinc-500 group-hover:text-[#154CC1] flex items-center justify-center shrink-0 border border-zinc-200 transition-colors">
                      <FileText className="w-5 h-5" />
                    </div>

                    <div className="flex flex-col min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-bold text-zinc-900 truncate">
                          {study.patientName}
                        </span>
                        <span className="text-[10px] font-mono text-zinc-500 bg-zinc-100 px-1.5 py-0.2 rounded">
                          {study.patientId}
                        </span>
                        <span className="text-[10px] font-semibold text-[#154CC1] bg-[#E7EEFE] px-1.5 py-0.2 rounded border border-[#246BFD]/20">
                          {study.modality}
                        </span>
                      </div>

                      <div className="flex items-center gap-3 mt-1 text-[11px] text-zinc-500">
                        <span className="flex items-center gap-1">
                          <Calendar className="w-3 h-3 text-zinc-400" />
                          {study.studyDate}
                        </span>
                        {isVerified ? (
                          <span className="flex items-center gap-1 text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.2 rounded">
                            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                            Doctor Verified
                          </span>
                        ) : (
                          <span className="flex items-center gap-1 text-[10px] font-semibold text-amber-700 bg-amber-50 px-1.5 py-0.2 rounded">
                            <AlertCircle className="w-3 h-3 text-amber-600" />
                            Baseline / Prior
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedPriorForSplit(study);
                      }}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-[#1D3463] hover:bg-[#15274d] rounded-lg transition-all shadow-2xs cursor-pointer flex items-center gap-1.5"
                    >
                      <Columns2 className="w-3.5 h-3.5" />
                      <span>Compare Split-Screen</span>
                    </button>
                    {onSelectStudy && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectStudy(study.id);
                        }}
                        className="px-2.5 py-1.5 text-xs font-medium text-zinc-700 bg-zinc-100 hover:bg-zinc-200 rounded-lg transition-colors cursor-pointer"
                      >
                        Open
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          ) : (
            <div className="py-12 flex flex-col items-center justify-center text-center">
              <div className="w-12 h-12 rounded-xl bg-zinc-100 text-zinc-400 flex items-center justify-center mb-3">
                <FolderOpen className="w-6 h-6" />
              </div>
              <h4 className="text-xs font-bold text-zinc-800 mb-1">
                {searchQuery ? 'No matching studies found' : 'No archived studies available'}
              </h4>
              <p className="text-[11px] text-zinc-400 max-w-xs mb-4">
                {searchQuery ? 'Try searching with another patient name or ID.' : 'Upload a scan to begin comparison.'}
              </p>
              {onUploadNew && (
                <button
                  type="button"
                  onClick={onUploadNew}
                  className="px-3.5 py-1.5 text-xs font-semibold bg-[#246BFD] text-white rounded-lg hover:bg-[#1a56d6] transition-colors shadow-2xs cursor-pointer"
                >
                  Upload New Scan
                </button>
              )}
            </div>
          )}
        </div>

        {/* ── Modal Footer ── */}
        <div className="px-5 py-3 border-t border-zinc-200 bg-zinc-50 flex items-center justify-between text-xs">
          <span className="text-[11px] text-zinc-500 font-medium">
            Total Available: <strong>{studies.length}</strong> studies
          </span>
          <button
            type="button"
            onClick={handleCloseAll}
            className="px-3.5 py-1.5 text-xs font-semibold bg-white border border-zinc-300 text-zinc-700 hover:bg-zinc-100 rounded-lg transition-colors cursor-pointer"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
