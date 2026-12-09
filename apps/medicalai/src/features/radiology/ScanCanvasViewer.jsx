import React, { useState, useRef } from 'react';
import { resolveMediaUrl } from './RadiologyWorkspace';

const API_BASE = 'http://127.0.0.1:8001';

export default function ScanCanvasViewer({ study, onRefresh }) {
  // Viewer state
  const [activeLayer, setActiveLayer] = useState('ORIGINAL'); // 'ORIGINAL' | 'CLAHE' | 'PDF'
  const [zoom, setZoom] = useState(1.0);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [invert, setInvert] = useState(false);
  const [showAnnotations, setShowAnnotations] = useState(true);
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });

  const containerRef = useRef(null);

  // URLs
  const originalUrl = resolveMediaUrl(study?.preview_url || study?.imageSrc);
  const claheUrl = resolveMediaUrl(study?.enhanced_url || study?.enhancedSrc) || originalUrl;
  const pdfUrl = resolveMediaUrl(study?.report_pdf_url || study?.reportPdfUrl);

  // Active image source
  const currentImageUrl = activeLayer === 'CLAHE' ? claheUrl : originalUrl;

  const handleReset = () => {
    setZoom(1.0);
    setPan({ x: 0, y: 0 });
    setBrightness(100);
    setContrast(100);
    setInvert(false);
  };

  const handleMouseDown = (e) => {
    if (activeLayer === 'PDF') return;
    setIsDragging(true);
    setDragStart({ x: e.clientX - pan.x, y: e.clientY - pan.y });
  };

  const handleMouseMove = (e) => {
    if (!isDragging) return;
    setPan({
      x: e.clientX - dragStart.x,
      y: e.clientY - dragStart.y,
    });
  };

  const handleMouseUp = () => {
    setIsDragging(false);
  };

  const handleWheel = (e) => {
    if (activeLayer === 'PDF') return;
    e.preventDefault();
    const zoomDelta = e.deltaY < 0 ? 0.15 : -0.15;
    setZoom((prev) => Math.min(Math.max(0.5, prev + zoomDelta), 5.0));
  };

  return (
    <div className="flex flex-col h-full bg-white border border-border-subtle rounded overflow-hidden shadow-xs font-sans">
      {/* Top Clinical Toolbar */}
      <div className="flex items-center justify-between px-3.5 py-2 bg-surface-subtle border-b border-border-subtle flex-wrap gap-2">
        <div className="flex items-center gap-2.5">
          <span className="text-xs text-brand-400 tracking-wide font-medium">
            <strong className="text-brand-500 font-bold">VIEWPORT</strong> · {study?.modality || 'X-Ray'}
          </span>
          <span className="inline-flex items-center px-1.5 py-0.5 text-[10px] font-semibold text-brand-600 bg-brand-100 border border-brand-200 rounded">
            {activeLayer}
          </span>
          {study?.dicom_headers?.SliceThickness && (
            <span className="inline-flex items-center px-1.5 py-0.5 text-[10px] font-semibold text-brand-400 bg-white border border-border-subtle rounded">
              ST: {study.dicom_headers.SliceThickness}mm
            </span>
          )}
        </div>

        {/* Viewport Action Controls */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border transition-colors cursor-pointer ${
              invert
                ? 'bg-brand-500 text-white border-brand-500'
                : 'bg-white text-brand-500 border-border-medium hover:bg-surface-hover'
            }`}
            onClick={() => setInvert(!invert)}
            title="Invert Colors / Negative Mode (Bone & Pleural detail)"
          >
            <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="10" />
              <path d="M12 2a10 10 0 0 1 0 20z" fill="currentColor" />
            </svg>
            Invert
          </button>

          <button
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border transition-colors cursor-pointer ${
              activeLayer === 'CLAHE'
                ? 'bg-brand-500 text-white border-brand-500'
                : 'bg-white text-brand-500 border-border-medium hover:bg-surface-hover'
            }`}
            onClick={() => setActiveLayer(activeLayer === 'CLAHE' ? 'ORIGINAL' : 'CLAHE')}
            title="Toggle OpenCV CLAHE Contrast Enhanced Layer"
          >
            <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
            </svg>
            CLAHE Filter
          </button>

          <button
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border transition-colors cursor-pointer ${
              showAnnotations
                ? 'bg-brand-500 text-white border-brand-500'
                : 'bg-white text-brand-500 border-border-medium hover:bg-surface-hover'
            }`}
            onClick={() => setShowAnnotations(!showAnnotations)}
            title="Toggle Clinical Overlay Markers"
          >
            <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <circle cx="8.5" cy="8.5" r="1.5" />
              <polyline points="21 15 16 10 5 21" />
            </svg>
            Overlay
          </button>

          <div className="w-px h-5 bg-border-medium mx-1"></div>

          {/* Zoom controls */}
          <div className="flex items-center bg-white border border-border-medium rounded overflow-hidden">
            <button
              className="px-2 py-0.5 text-xs font-bold text-brand-500 hover:bg-surface-hover transition-colors"
              onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))}
              title="Zoom Out"
            >
              -
            </button>
            <span className="px-2 text-[11px] font-mono text-brand-400 min-w-10 text-center border-x border-border-subtle">
              {Math.round(zoom * 100)}%
            </span>
            <button
              className="px-2 py-0.5 text-xs font-bold text-brand-500 hover:bg-surface-hover transition-colors"
              onClick={() => setZoom((z) => Math.min(5.0, z + 0.25))}
              title="Zoom In"
            >
              +
            </button>
          </div>

          <button
            className="px-2.5 py-1 text-xs font-medium text-brand-400 bg-white border border-border-medium rounded hover:bg-surface-hover transition-colors cursor-pointer"
            onClick={handleReset}
            title="Reset Viewport"
          >
            Reset
          </button>
        </div>
      </div>

      {/* Sliders Bar (Brightness / Contrast) */}
      <div className="flex items-center gap-5 px-3.5 py-1.5 bg-[#FAFCFA] border-b border-border-subtle text-xs text-brand-400">
        <div className="flex items-center gap-2">
          <label className="font-medium text-brand-600">Brightness</label>
          <input
            type="range"
            min="50"
            max="180"
            value={brightness}
            onChange={(e) => setBrightness(Number(e.target.value))}
            className="w-20 accent-brand-500 cursor-pointer h-1"
          />
          <span className="font-mono text-[11px] w-8">{brightness}%</span>
        </div>
        <div className="flex items-center gap-2">
          <label className="font-medium text-brand-600">Contrast</label>
          <input
            type="range"
            min="50"
            max="200"
            value={contrast}
            onChange={(e) => setContrast(Number(e.target.value))}
            className="w-20 accent-brand-500 cursor-pointer h-1"
          />
          <span className="font-mono text-[11px] w-8">{contrast}%</span>
        </div>
      </div>

      {/* Interactive Main Viewport Canvas / PDF */}
      <div
        className="flex-1 relative bg-[#0C120C] overflow-hidden flex items-center justify-center min-h-[440px] cursor-grab active:cursor-grabbing select-none"
        ref={containerRef}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onWheel={handleWheel}
      >
        {activeLayer === 'PDF' && pdfUrl ? (
          <iframe
            src={`${pdfUrl}#toolbar=0`}
            title="Narrative Radiologist Report PDF"
            className="w-full h-full border-none bg-white"
          />
        ) : currentImageUrl ? (
          <div
            className="relative inline-block origin-center transition-transform duration-75"
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              filter: `brightness(${brightness}%) contrast(${contrast}%) ${
                invert ? 'invert(100%)' : ''
              }`,
            }}
          >
            <img
              src={currentImageUrl}
              alt="Diagnostic Medical Scan"
              className="max-w-full max-h-[520px] object-contain block pointer-events-none"
              draggable={false}
              onError={(e) => {
                const cur = e.target.src || '';
                if (cur.includes('127.0.0.1:8001') || cur.includes('localhost:8001')) {
                  const rel = cur.replace(/^https?:\/\/(?:127\.0\.0\.1|localhost):8001/i, '');
                  if (rel && rel !== cur) e.target.src = rel;
                } else if (cur.includes('/storage/')) {
                  const abs = `http://127.0.0.1:8001${cur.substring(cur.indexOf('/storage/'))}`;
                  if (abs !== cur) e.target.src = abs;
                }
              }}
            />

            {/* Diagnostic Clinical Overlay Callout (e.g. Pneumothorax edge or Calculus marker) */}
            {showAnnotations && study?.has_critical_red_flag && (
              <div className="absolute top-[25%] right-[28%] pointer-events-none">
                <div className="w-3.5 h-3.5 bg-red-600 rounded-full border-2 border-white shadow-[0_0_0_4px_rgba(220,38,38,0.4)] animate-ping"></div>
                <div className="absolute left-5 -top-2.5 bg-brand-700/95 text-white px-2 py-1 rounded text-[11px] whitespace-nowrap flex flex-col shadow-md">
                  <strong className="text-red-400">Critical Finding</strong>
                  <span className="text-[10px] text-zinc-300">Pleural line / separation</span>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center gap-3 text-brand-300 text-center p-6">
            <svg className="w-12 h-12 stroke-current" viewBox="0 0 24 24" fill="none" strokeWidth="1.5">
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <circle cx="8.5" cy="8.5" r="1.5" />
              <polyline points="21 15 16 10 5 21" />
            </svg>
            <p className="text-xs text-brand-300">Select or upload a radiology scan to inspect</p>
          </div>
        )}
      </div>

      {/* Multi-View Filmstrip Bar (Phase 4 Deliverable) */}
      <div className="flex items-center gap-3 px-3.5 py-2 bg-surface-subtle border-t border-border-subtle">
        <div className="text-xs font-semibold text-brand-400">
          Series filmstrip:
        </div>
        <div className="flex items-center gap-2 overflow-x-auto">
          {originalUrl && (
            <button
              className={`flex flex-col items-center gap-1 p-1 bg-white border rounded transition-all cursor-pointer min-w-18 ${
                activeLayer === 'ORIGINAL'
                  ? 'border-brand-500 ring-2 ring-brand-500 bg-surface-active'
                  : 'border-border-subtle hover:border-brand-300'
              }`}
              onClick={() => setActiveLayer('ORIGINAL')}
            >
              <img src={originalUrl} alt="Raw Scan" className="w-12 h-9 object-cover rounded-xs bg-black" />
              <span className="text-[9px] font-medium text-brand-700">Original Scan</span>
            </button>
          )}

          {claheUrl && (
            <button
              className={`flex flex-col items-center gap-1 p-1 bg-white border rounded transition-all cursor-pointer min-w-18 ${
                activeLayer === 'CLAHE'
                  ? 'border-brand-500 ring-2 ring-brand-500 bg-surface-active'
                  : 'border-border-subtle hover:border-brand-300'
              }`}
              onClick={() => setActiveLayer('CLAHE')}
            >
              <img src={claheUrl} alt="CLAHE Filter" className="w-12 h-9 object-cover rounded-xs bg-black" />
              <span className="text-[9px] font-medium text-brand-700">CLAHE Enhanced</span>
            </button>
          )}

          {pdfUrl && (
            <button
              className={`flex flex-col items-center gap-1 p-1 bg-white border rounded transition-all cursor-pointer min-w-18 ${
                activeLayer === 'PDF'
                  ? 'border-brand-500 ring-2 ring-brand-500 bg-surface-active'
                  : 'border-border-subtle hover:border-brand-300'
              }`}
              onClick={() => setActiveLayer('PDF')}
            >
              <div className="w-12 h-9 flex items-center justify-center bg-red-50 text-red-600 rounded-xs">
                <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                  <polyline points="14 2 14 8 20 8" />
                  <line x1="16" y1="13" x2="8" y2="13" />
                  <line x1="16" y1="17" x2="8" y2="17" />
                </svg>
              </div>
              <span className="text-[9px] font-medium text-brand-700">Report PDF</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
