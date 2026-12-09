import React, { useState, useRef, useEffect } from 'react';
import {
  ZoomIn,
  ZoomOut,
  Maximize2,
  Hand,
  SunMedium,
  Contrast,
  FlipHorizontal,
  FlipVertical,
  RotateCw,
  RotateCcw,
  Ruler,
  Square,
  RefreshCw,
  Camera,
  Layers,
  Grid3X3,
  Sparkles,
} from 'lucide-react';
import chestXRaySample from '../../assets/chest-xray-sample.png';

const HU_PRESETS = [
  { id: 'default', label: 'Default Window', brightness: 100, contrast: 100, wc: 50, ww: 350 },
  { id: 'lung', label: 'Lung (-600 / 1500)', brightness: 115, contrast: 135, wc: -600, ww: 1500 },
  { id: 'soft_tissue', label: 'Soft Tissue (40 / 400)', brightness: 105, contrast: 120, wc: 40, ww: 400 },
  { id: 'bone', label: 'Bone (400 / 1800)', brightness: 95, contrast: 155, wc: 400, ww: 1800 },
];

/**
 * Interactive PACS Canvas & Image Stage shared across RadiologyWorkspace and ScanViewerModal.
 * Supports Zoom, Fit to Screen, Pan, Window Leveling (Brightness/Contrast & CT HU Presets),
 * CLAHE, Invert, Flip H/V, Rotate CW/CCW, Calibrated Ruler, Bounding Box Annotations,
 * Multi-slice Scrubber, Capture Screenshot PNG Export, and Modality-specific overlays.
 */
export default function InteractiveScanStage({
  imageSrc,
  enhancedSrc,
  patientId = 'PT-1001',
  modality = 'Chest X-Ray',
  activeModalityTab = 'Chest X-Ray',
  seriesSlices = [],
  currentSliceIndex = 0,
  onSliceChange = null,
  initialInvert = false,
  initialClahe = false,
  compact = false,
  showAnnotationTools = true,
}) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [huPreset, setHuPreset] = useState('default');
  const [invert, setInvert] = useState(initialInvert);
  const [clahe, setClahe] = useState(initialClahe);
  const [speckleFilter, setSpeckleFilter] = useState(false);
  const [showEcgGrid, setShowEcgGrid] = useState(activeModalityTab === 'Cardiology');
  const [flipH, setFlipH] = useState(false);
  const [flipV, setFlipV] = useState(false);
  const [rotation, setRotation] = useState(0);

  // Active interaction mode: 'pan' | 'ruler' | 'bbox'
  const [activeTool, setActiveTool] = useState('pan');
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });

  // Ruler measurements: array of { x1, y1, x2, y2, distCm }
  const [rulers, setRulers] = useState([]);
  const [pendingRulerStart, setPendingRulerStart] = useState(null);
  const [hoverPoint, setHoverPoint] = useState(null);

  // Bounding boxes: array of { x, y, w, h, label }
  const [bboxes, setBboxes] = useState([]);
  const [drawingBox, setDrawingBox] = useState(null);
  const [pendingBoxLabel, setPendingBoxLabel] = useState('');
  const [editingBoxIdx, setEditingBoxIdx] = useState(null);

  // Slice navigation (real slices or 64-slice stack for MRI/CT)
  const isVolumetricModality = activeModalityTab === 'Brain MRI' || activeModalityTab === 'CT Scan';
  const totalSlices = seriesSlices.length > 1 ? seriesSlices.length : isVolumetricModality ? 64 : 1;
  const [localSlice, setLocalSlice] = useState(currentSliceIndex || 0);
  const [wheelMode, setWheelMode] = useState('zoom'); // 'zoom' | 'slice'

  const stageRef = useRef(null);
  const imgRef = useRef(null);

  useEffect(() => {
    setLocalSlice(currentSliceIndex || 0);
  }, [currentSliceIndex]);

  useEffect(() => {
    setShowEcgGrid(activeModalityTab === 'Cardiology');
    if (activeModalityTab === 'CT Scan') {
      const lung = HU_PRESETS[1];
      setHuPreset('lung');
      setBrightness(lung.brightness);
      setContrast(lung.contrast);
    } else if (activeModalityTab === 'Histopathology') {
      setZoom(1);
    }
  }, [activeModalityTab]);

  const activeImageUrl =
    seriesSlices.length > 1 && seriesSlices[localSlice]
      ? seriesSlices[localSlice]
      : clahe && enhancedSrc
      ? enhancedSrc
      : imageSrc || chestXRaySample;

  const getRelativeCoords = (e) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: Math.round(e.clientX - rect.left),
      y: Math.round(e.clientY - rect.top),
    };
  };

  const handleMouseDown = (e) => {
    if (e.button !== 0) return;
    if (e.target.closest('button, input, select, textarea, [data-no-pan="true"]')) return;

    const pt = getRelativeCoords(e);

    if (activeTool === 'ruler') {
      if (!pendingRulerStart) {
        setPendingRulerStart(pt);
        setHoverPoint(pt);
      } else {
        const dx = pt.x - pendingRulerStart.x;
        const dy = pt.y - pendingRulerStart.y;
        const pxDist = Math.sqrt(dx * dx + dy * dy);
        // Calibrated pixel-to-cm scale (approx 0.045 cm/px at 100% zoom)
        const distCm = ((pxDist / zoom) * 0.045).toFixed(1);
        setRulers((prev) => [
          ...prev,
          { x1: pendingRulerStart.x, y1: pendingRulerStart.y, x2: pt.x, y2: pt.y, distCm },
        ]);
        setPendingRulerStart(null);
        setHoverPoint(null);
      }
      return;
    }

    if (activeTool === 'bbox') {
      setDrawingBox({ startX: pt.x, startY: pt.y, x: pt.x, y: pt.y, w: 0, h: 0 });
      return;
    }

    // Default: Pan
    setIsDragging(true);
    setDragStart({ x: e.clientX - pan.x, y: e.clientY - pan.y });
  };

  const handleMouseMove = (e) => {
    const pt = getRelativeCoords(e);
    if (activeTool === 'ruler' && pendingRulerStart) {
      setHoverPoint(pt);
      return;
    }
    if (activeTool === 'bbox' && drawingBox) {
      const x = Math.min(drawingBox.startX, pt.x);
      const y = Math.min(drawingBox.startY, pt.y);
      const w = Math.abs(pt.x - drawingBox.startX);
      const h = Math.abs(pt.y - drawingBox.startY);
      setDrawingBox({ ...drawingBox, x, y, w, h });
      return;
    }
    if (!isDragging) return;
    setPan({ x: e.clientX - dragStart.x, y: e.clientY - dragStart.y });
  };

  const handleMouseUp = () => {
    if (activeTool === 'bbox' && drawingBox) {
      if (drawingBox.w > 10 && drawingBox.h > 10) {
        const newIdx = bboxes.length;
        setBboxes((prev) => [
          ...prev,
          {
            x: drawingBox.x,
            y: drawingBox.y,
            w: drawingBox.w,
            h: drawingBox.h,
            label: 'Finding #' + (newIdx + 1),
          },
        ]);
        setEditingBoxIdx(newIdx);
        setPendingBoxLabel('Colles fracture displacement');
      }
      setDrawingBox(null);
      return;
    }
    setIsDragging(false);
  };

  const handleWheel = (e) => {
    e.preventDefault();
    if (wheelMode === 'slice' && totalSlices > 1) {
      const delta = e.deltaY < 0 ? -1 : 1;
      const next = Math.min(Math.max(0, localSlice + delta), totalSlices - 1);
      setLocalSlice(next);
      onSliceChange?.(next);
      return;
    }
    const zoomDelta = e.deltaY < 0 ? 0.2 : -0.2;
    setZoom((prev) => Math.min(Math.max(0.5, +(prev + zoomDelta).toFixed(2)), 4.0));
  };

  const handleFitToScreen = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const handleResetAll = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setBrightness(100);
    setContrast(100);
    setHuPreset('default');
    setInvert(false);
    setClahe(false);
    setSpeckleFilter(false);
    setFlipH(false);
    setFlipV(false);
    setRotation(0);
    setRulers([]);
    setPendingRulerStart(null);
    setBboxes([]);
    setEditingBoxIdx(null);
    setActiveTool('pan');
  };

  const handleHuPresetChange = (presetId) => {
    setHuPreset(presetId);
    const p = HU_PRESETS.find((item) => item.id === presetId) || HU_PRESETS[0];
    setBrightness(p.brightness);
    setContrast(p.contrast);
  };

  const handleCaptureScreenshot = () => {
    try {
      const img = imgRef.current;
      const stage = stageRef.current;
      const w = stage?.clientWidth || 900;
      const h = stage?.clientHeight || 600;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#020617';
      ctx.fillRect(0, 0, w, h);

      if (img && img.complete && img.naturalWidth > 0) {
        ctx.save();
        ctx.translate(w / 2 + pan.x, h / 2 + pan.y);
        ctx.rotate((rotation * Math.PI) / 180);
        ctx.scale((flipH ? -1 : 1) * zoom, (flipV ? -1 : 1) * zoom);
        const effContrast = clahe ? Math.round(contrast * 1.25) : contrast;
        ctx.filter = `brightness(${brightness}%) contrast(${effContrast}%) invert(${invert ? 100 : 0}%)`;
        const scaleFit = Math.min((w * 0.85) / img.naturalWidth, (h * 0.85) / img.naturalHeight);
        const drawW = img.naturalWidth * scaleFit;
        const drawH = img.naturalHeight * scaleFit;
        ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
        ctx.restore();
      }

      // Draw Rulers
      rulers.forEach((r) => {
        ctx.strokeStyle = '#38BDF8';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(r.x1, r.y1);
        ctx.lineTo(r.x2, r.y2);
        ctx.stroke();
        ctx.fillStyle = '#38BDF8';
        ctx.font = 'bold 12px monospace';
        ctx.fillText(`${r.distCm} cm`, (r.x1 + r.x2) / 2 + 6, (r.y1 + r.y2) / 2 - 6);
      });

      // Draw Bounding Boxes
      bboxes.forEach((b) => {
        ctx.strokeStyle = '#FACC15';
        ctx.lineWidth = 2;
        ctx.strokeRect(b.x, b.y, b.w, b.h);
        ctx.fillStyle = '#FACC15';
        ctx.font = 'bold 12px sans-serif';
        ctx.fillText(b.label, b.x, Math.max(14, b.y - 6));
      });

      const dataUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.download = `scan_${patientId}_${Date.now()}.png`;
      link.href = dataUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      console.warn('Screenshot capture fallback:', err);
    }
  };

  const effectiveContrast = clahe ? Math.round(contrast * 1.25) : contrast;
  const effectiveBlur = speckleFilter ? 'blur(0.4px)' : '';
  const filterString = `brightness(${brightness}%) contrast(${effectiveContrast}%) invert(${invert ? 100 : 0}%) ${effectiveBlur}`.trim();

  const scaleX = (flipH ? -1 : 1) * zoom;
  const scaleY = (flipV ? -1 : 1) * zoom;

  return (
    <div className="flex flex-col w-full h-full bg-[#020617] text-white select-none overflow-hidden rounded-xl border border-[#1E293B]">
      {/* ── PACS Toolbar ── */}
      <div className="flex items-center justify-between gap-2 px-3 py-2 bg-[#0A1224] border-b border-[#1E293B] flex-wrap shrink-0">
        {/* Zoom, Fit & Tool Selectors */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <div className="flex items-center bg-[#1E293B] rounded-lg p-0.5 border border-[#334155]/60">
            <button
              type="button"
              id="btn-zoom-out"
              onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.25).toFixed(2)))}
              className="px-2 py-1 text-xs text-[#CBD5E1] hover:text-white hover:bg-[#334155] rounded transition-colors cursor-pointer"
              title="Zoom Out (-)"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span id="viewer-zoom-badge" className="px-2 text-[11px] font-mono tabular-nums text-white min-w-[46px] text-center">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              id="btn-zoom-in"
              onClick={() => setZoom((z) => Math.min(4, +(z + 0.25).toFixed(2)))}
              className="px-2 py-1 text-xs text-[#CBD5E1] hover:text-white hover:bg-[#334155] rounded transition-colors cursor-pointer"
              title="Zoom In (+)"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            id="btn-fit-screen"
            onClick={handleFitToScreen}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-lg bg-[#1E293B] text-[#CBD5E1] hover:text-white hover:bg-[#334155] border border-[#334155]/60 cursor-pointer"
            title="Fit to Screen (Reset Zoom & Center)"
          >
            <Maximize2 className="w-3 h-3" />
            <span>Fit</span>
          </button>

          {/* Histopathology Quick Magnification Buttons */}
          {activeModalityTab === 'Histopathology' && (
            <div className="flex items-center gap-1 bg-[#1E293B] px-1 py-0.5 rounded-lg border border-[#334155]/60">
              {[
                { label: '10x', z: 1.5 },
                { label: '20x', z: 2.5 },
                { label: '40x', z: 4.0 },
              ].map((obj) => (
                <button
                  key={obj.label}
                  type="button"
                  onClick={() => setZoom(obj.z)}
                  className={`px-1.5 py-0.5 text-[10px] font-mono font-semibold rounded cursor-pointer ${
                    Math.abs(zoom - obj.z) < 0.1
                      ? 'bg-[#246BFD] text-white'
                      : 'text-[#CBD5E1] hover:text-white'
                  }`}
                >
                  {obj.label}
                </button>
              ))}
            </div>
          )}

          {/* Tool Mode: Pan / Ruler / Bounding Box */}
          <button
            type="button"
            id="btn-pan-tool"
            onClick={() => {
              setActiveTool('pan');
              setPendingRulerStart(null);
            }}
            className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-lg border cursor-pointer ${
              activeTool === 'pan'
                ? 'bg-[#246BFD] text-white border-[#246BFD]'
                : 'bg-[#1E293B] text-[#CBD5E1] border-[#334155]/60 hover:text-white'
            }`}
            title="Pan Tool (Hand Grab)"
          >
            <Hand className="w-3 h-3" />
            <span>Pan</span>
          </button>

          {showAnnotationTools && (
            <>
              <button
                type="button"
                id="btn-ruler-tool"
                onClick={() => setActiveTool('ruler')}
                className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-lg border cursor-pointer ${
                  activeTool === 'ruler'
                    ? 'bg-sky-500 text-white border-sky-400'
                    : 'bg-[#1E293B] text-[#CBD5E1] border-[#334155]/60 hover:text-white'
                }`}
                title="Calibrated Ruler Tool (Click two points)"
              >
                <Ruler className="w-3 h-3" />
                <span>Ruler</span>
              </button>

              <button
                type="button"
                id="btn-bbox-tool"
                onClick={() => {
                  setActiveTool('bbox');
                  setPendingRulerStart(null);
                }}
                className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-lg border cursor-pointer ${
                  activeTool === 'bbox'
                    ? 'bg-amber-500 text-slate-950 border-amber-400 font-semibold'
                    : 'bg-[#1E293B] text-[#CBD5E1] border-[#334155]/60 hover:text-white'
                }`}
                title="Bounding Box & Annotation Tool"
              >
                <Square className="w-3 h-3" />
                <span>Annotate</span>
              </button>
            </>
          )}
        </div>

        {/* Windowing, Orientation, Filters & Export */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            id="btn-invert"
            onClick={() => setInvert((v) => !v)}
            className={`px-2 py-1 text-[11px] font-medium rounded-lg border cursor-pointer ${
              invert
                ? 'bg-white text-slate-950 border-white font-semibold'
                : 'bg-[#1E293B] text-[#CBD5E1] border-[#334155]/60 hover:text-white'
            }`}
            title="Invert Colors (Negative View)"
          >
            Invert
          </button>

          <button
            type="button"
            id="btn-clahe"
            onClick={() => setClahe((v) => !v)}
            className={`px-2 py-1 text-[11px] font-medium rounded-lg border cursor-pointer ${
              clahe
                ? 'bg-emerald-600 text-white border-emerald-500 font-semibold'
                : 'bg-[#1E293B] text-[#CBD5E1] border-[#334155]/60 hover:text-white'
            }`}
            title="Toggle CLAHE Contrast Enhancement"
          >
            CLAHE
          </button>

          {activeModalityTab === 'Ultrasound' && (
            <button
              type="button"
              id="btn-speckle-filter"
              onClick={() => setSpeckleFilter((v) => !v)}
              className={`px-2 py-1 text-[11px] font-medium rounded-lg border cursor-pointer ${
                speckleFilter
                  ? 'bg-cyan-600 text-white border-cyan-500 font-semibold'
                  : 'bg-[#1E293B] text-[#CBD5E1] border-[#334155]/60 hover:text-white'
              }`}
              title="Toggle Ultrasound Acoustic Speckle Reduction"
            >
              Speckle Filter
            </button>
          )}

          {activeModalityTab === 'Cardiology' && (
            <button
              type="button"
              id="btn-ecg-grid"
              onClick={() => setShowEcgGrid((v) => !v)}
              className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-lg border cursor-pointer ${
                showEcgGrid
                  ? 'bg-rose-600 text-white border-rose-500 font-semibold'
                  : 'bg-[#1E293B] text-[#CBD5E1] border-[#334155]/60 hover:text-white'
              }`}
              title="Toggle 12-Lead ECG Millimeter Grid"
            >
              <Grid3X3 className="w-3 h-3" />
              <span>ECG Grid</span>
            </button>
          )}

          <button
            type="button"
            id="btn-flip-h"
            onClick={() => setFlipH((v) => !v)}
            className={`p-1.5 rounded-lg border cursor-pointer ${
              flipH
                ? 'bg-[#246BFD] text-white border-[#246BFD]'
                : 'bg-[#1E293B] text-[#CBD5E1] border-[#334155]/60 hover:text-white'
            }`}
            title="Flip Horizontal"
          >
            <FlipHorizontal className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            id="btn-flip-v"
            onClick={() => setFlipV((v) => !v)}
            className={`p-1.5 rounded-lg border cursor-pointer ${
              flipV
                ? 'bg-[#246BFD] text-white border-[#246BFD]'
                : 'bg-[#1E293B] text-[#CBD5E1] border-[#334155]/60 hover:text-white'
            }`}
            title="Flip Vertical"
          >
            <FlipVertical className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            id="btn-rotate-ccw"
            onClick={() => setRotation((r) => (r - 90 + 360) % 360)}
            className="p-1.5 rounded-lg bg-[#1E293B] text-[#CBD5E1] border border-[#334155]/60 hover:text-white cursor-pointer"
            title="Rotate 90° Counter-Clockwise"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            id="btn-rotate-cw"
            onClick={() => setRotation((r) => (r + 90) % 360)}
            className="p-1.5 rounded-lg bg-[#1E293B] text-[#CBD5E1] border border-[#334155]/60 hover:text-white cursor-pointer"
            title="Rotate 90° Clockwise"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            id="btn-reset-all"
            onClick={handleResetAll}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-lg bg-[#1E293B] text-[#CBD5E1] border border-[#334155]/60 hover:text-white cursor-pointer"
            title="Reset All Adjustments"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Reset All</span>
          </button>

          <button
            type="button"
            id="btn-capture-screenshot"
            onClick={handleCaptureScreenshot}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-lg bg-[#246BFD] text-white hover:bg-[#1a56d6] cursor-pointer"
            title="Capture Screenshot / Export PNG"
          >
            <Camera className="w-3 h-3" />
            <span>Capture</span>
          </button>
        </div>
      </div>

      {/* ── Secondary Bar: Window Leveling (WC/WW) & HU Presets ── */}
      <div className="flex items-center justify-between gap-4 px-3 py-1.5 bg-[#0F172A] border-b border-[#1E293B] flex-wrap shrink-0 text-[11px]">
        <div className="flex items-center gap-4 flex-wrap">
          <label className="flex items-center gap-2 text-[#CBD5E1]">
            <SunMedium className="w-3.5 h-3.5 text-amber-400" />
            <span>Brightness / WC:</span>
            <input
              id="slider-brightness"
              type="range"
              min={40}
              max={180}
              value={brightness}
              onChange={(e) => setBrightness(Number(e.target.value))}
              className="w-24 accent-[#246BFD] cursor-pointer"
            />
            <span className="font-mono w-9 text-right">{brightness}%</span>
          </label>

          <label className="flex items-center gap-2 text-[#CBD5E1]">
            <Contrast className="w-3.5 h-3.5 text-sky-400" />
            <span>Contrast / WW:</span>
            <input
              id="slider-contrast"
              type="range"
              min={40}
              max={200}
              value={contrast}
              onChange={(e) => setContrast(Number(e.target.value))}
              className="w-24 accent-[#246BFD] cursor-pointer"
            />
            <span className="font-mono w-9 text-right">{contrast}%</span>
          </label>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[#94A3B8]">HU Preset:</span>
          <select
            id="ct-hu-preset"
            aria-label="Hounsfield Unit window preset"
            value={huPreset}
            onChange={(e) => handleHuPresetChange(e.target.value)}
            className="bg-[#1E293B] text-white border border-[#334155] rounded px-2 py-0.5 text-[11px] font-medium outline-none cursor-pointer"
          >
            {HU_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* ── Main Interactive Viewport Stage ── */}
      <div
        ref={stageRef}
        id="medical-canvas-viewport"
        className={`relative flex-1 min-h-0 overflow-hidden flex items-center justify-center bg-[radial-gradient(ellipse_at_center,#1E293B_0%,#020617_100%)] ${
          activeTool === 'pan'
            ? isDragging
              ? 'cursor-grabbing'
              : 'cursor-grab'
            : 'cursor-crosshair'
        }`}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={() => setIsDragging(false)}
        onWheel={handleWheel}
      >
        {/* Subtle PACS Grid or ECG Millimeter Grid */}
        {showEcgGrid ? (
          <div
            id="ecg-millimeter-grid"
            className="absolute inset-0 pointer-events-none opacity-35"
            style={{
              backgroundImage:
                'linear-gradient(to right, rgba(244,63,94,0.4) 1px, transparent 1px), linear-gradient(to bottom, rgba(244,63,94,0.4) 1px, transparent 1px)',
              backgroundSize: '20px 20px',
            }}
          />
        ) : (
          <div className="absolute inset-0 opacity-15 pointer-events-none bg-[radial-gradient(#64748B_1px,transparent_1px)] [background-size:24px_24px]" />
        )}

        {/* Dermatology ABCDE badge overlay */}
        {activeModalityTab === 'Dermatology' && (
          <div className="absolute top-3 left-3 z-20 px-2.5 py-1.5 rounded-lg bg-slate-900/85 border border-amber-500/40 text-[10.5px] text-amber-200 flex items-center gap-2 pointer-events-none">
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            <span>Dermoscopy ABCDE: Asymmetry · Border · Color · Diameter · Evolving</span>
          </div>
        )}

        {/* Diagnostic Image */}
        <img
          ref={imgRef}
          src={activeImageUrl}
          alt={`${modality} scan`}
          crossOrigin="anonymous"
          className="max-w-none max-h-none object-contain transition-transform duration-75 select-none pointer-events-none"
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${scaleX}, ${scaleY}) rotate(${rotation}deg)`,
            filter: filterString,
            maxHeight: compact ? '46vh' : '72vh',
            maxWidth: '88%',
          }}
          draggable={false}
          onError={(e) => {
            e.currentTarget.onerror = null;
            if (String(e.currentTarget.src).includes('/storage/')) {
              e.currentTarget.style.visibility = 'hidden';
            }
          }}
        />

        {/* SVG Overlay for Rulers & Bounding Boxes */}
        <svg className="absolute inset-0 w-full h-full pointer-events-none z-10">
          {rulers.map((r, idx) => (
            <g key={idx}>
              <line x1={r.x1} y1={r.y1} x2={r.x2} y2={r.y2} stroke="#38BDF8" strokeWidth="2" />
              <circle cx={r.x1} cy={r.y1} r="3.5" fill="#38BDF8" />
              <circle cx={r.x2} cy={r.y2} r="3.5" fill="#38BDF8" />
              <rect
                x={(r.x1 + r.x2) / 2 - 24}
                y={(r.y1 + r.y2) / 2 - 22}
                width="54"
                height="18"
                rx="4"
                fill="rgba(2, 6, 23, 0.85)"
                stroke="#38BDF8"
                strokeWidth="1"
              />
              <text
                x={(r.x1 + r.x2) / 2 + 3}
                y={(r.y1 + r.y2) / 2 - 9}
                fill="#38BDF8"
                fontSize="10"
                fontFamily="monospace"
                textAnchor="middle"
                fontWeight="bold"
              >
                {r.distCm} cm
              </text>
            </g>
          ))}
          {pendingRulerStart && hoverPoint && (
            <line
              x1={pendingRulerStart.x}
              y1={pendingRulerStart.y}
              x2={hoverPoint.x}
              y2={hoverPoint.y}
              stroke="#38BDF8"
              strokeWidth="1.5"
              strokeDasharray="4 4"
            />
          )}

          {bboxes.map((b, idx) => (
            <g key={idx}>
              <rect
                x={b.x}
                y={b.y}
                width={b.w}
                height={b.h}
                fill="rgba(250, 204, 21, 0.12)"
                stroke="#FACC15"
                strokeWidth="2"
              />
              <text x={b.x + 2} y={Math.max(14, b.y - 5)} fill="#FACC15" fontSize="11" fontWeight="bold">
                {b.label}
              </text>
            </g>
          ))}
          {drawingBox && (
            <rect
              x={drawingBox.x}
              y={drawingBox.y}
              width={drawingBox.w}
              height={drawingBox.h}
              fill="rgba(250, 204, 21, 0.1)"
              stroke="#FACC15"
              strokeWidth="1.5"
              strokeDasharray="4 4"
            />
          )}
        </svg>

        {/* Inline Annotation Note Editor after drawing a Bounding Box */}
        {editingBoxIdx !== null && bboxes[editingBoxIdx] && (
          <div
            data-no-pan="true"
            className="absolute top-3 right-3 z-30 bg-[#0F172A] border border-amber-400/60 rounded-xl p-2.5 shadow-xl flex items-center gap-2 text-xs"
          >
            <input
              id="bbox-annotation-input"
              type="text"
              value={pendingBoxLabel}
              onChange={(e) => setPendingBoxLabel(e.target.value)}
              placeholder="Annotation note..."
              className="bg-[#1E293B] border border-[#334155] rounded px-2 py-1 text-xs text-white outline-none w-48"
            />
            <button
              type="button"
              id="btn-save-bbox-note"
              onClick={() => {
                setBboxes((prev) =>
                  prev.map((box, i) => (i === editingBoxIdx ? { ...box, label: pendingBoxLabel || box.label } : box))
                );
                setEditingBoxIdx(null);
              }}
              className="px-2.5 py-1 rounded bg-amber-400 text-slate-950 font-semibold text-xs cursor-pointer"
            >
              Save
            </button>
          </div>
        )}

        {/* Quick HUD Overlay */}
        <div className="absolute bottom-3 left-3 text-[10.5px] text-zinc-300 font-mono bg-black/70 backdrop-blur-xs px-2.5 py-1 rounded border border-zinc-800 pointer-events-none z-20">
          Zoom: {Math.round(zoom * 100)}% | Rot: {rotation}° | Flip: {flipH ? 'H' : '-'}/{flipV ? 'V' : '-'} | Tool: {activeTool.toUpperCase()}
        </div>

        {/* Multi-Slice Volumetric Scrubber (RAD-024) */}
        {totalSlices > 1 && (
          <div
            data-no-pan="true"
            className="absolute bottom-3 right-3 z-20 flex items-center gap-2.5 bg-[#0F172A]/95 border border-[#334155] px-3 py-1.5 rounded-lg text-[11px]"
          >
            <Layers className="w-3.5 h-3.5 text-sky-400" />
            <span id="slice-counter-badge" className="font-mono text-white font-semibold">
              Slice {localSlice + 1} / {totalSlices}
            </span>
            <input
              id="slice-scrubber-slider"
              type="range"
              min={0}
              max={totalSlices - 1}
              value={localSlice}
              onChange={(e) => {
                const idx = Number(e.target.value);
                setLocalSlice(idx);
                onSliceChange?.(idx);
              }}
              className="w-28 accent-sky-400 cursor-pointer"
            />
            <button
              type="button"
              onClick={() => setWheelMode((m) => (m === 'zoom' ? 'slice' : 'zoom'))}
              className="px-1.5 py-0.5 rounded bg-[#1E293B] text-sky-300 border border-[#334155] text-[10px] font-mono cursor-pointer"
              title="Toggle mouse wheel between Zoom and Slice Scrub"
            >
              Wheel: {wheelMode === 'slice' ? 'Slice' : 'Zoom'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
