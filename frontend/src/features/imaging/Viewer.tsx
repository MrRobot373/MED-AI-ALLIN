import { Contrast, Expand, FlipHorizontal2, ImageOff, Minus, Plus, RotateCw, ScanEye, Shrink, SlidersHorizontal, Sparkles, Undo2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { ImagingFile } from "@/api/types";
import { Button, Popover, PopoverContent, PopoverTrigger, Slider, Spinner, Tooltip, Select } from "@/components/ui";
import { cn } from "@/lib/utils";
import { previewUrl, CT_WINDOWS } from "./imagingMeta";

type View = { zoom: number; x: number; y: number; rotate: number; flip: boolean; invert: boolean; brightness: number; contrast: number; enhanced: boolean };
const START: View = { zoom: 1, x: 0, y: 0, rotate: 0, flip: false, invert: false, brightness: 100, contrast: 100, enhanced: false };
const clampZoom = (z: number) => Math.min(8, Math.max(0.25, z));

/** The study viewer (M6.2): zoom, pan, brightness, contrast, invert, rotate, mirror, the contrast-enhanced view
 * (CLAHE, made by the server), scrolling through the frames of a DICOM series, and full screen.
 *
 * Mouse: drag to pan, wheel to zoom (over a series: wheel scrolls frames, Ctrl + wheel zooms), double-click to reset.
 * Keys: + − zoom, R rotate, I invert, E enhanced view, 0 reset, ← → or ↑ ↓ frames, F full screen. */
export function Viewer({ files, className, ct = false }: { files: ImagingFile[]; className?: string; ct?: boolean }) {
  const images = files.filter((f) => f.kind !== "report");
  const [index, setIndex] = useState(0);
  const file = images[Math.min(index, images.length - 1)];
  const middle = file ? (file.key_frames.length ? file.key_frames[Math.floor(file.key_frames.length / 2)] : Math.floor(file.frames / 2)) : 0;
  const [frame, setFrame] = useState(middle);
  const [view, setView] = useState<View>(START);
  const [ctWindow, setCtWindow] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [broken, setBroken] = useState(false);
  const [full, setFull] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);

  useEffect(() => { setFrame(middle); setView((v) => ({ ...START, enhanced: v.enhanced })); }, [file?.id, middle]);
  useEffect(() => { setLoading(true); setBroken(false); }, [file?.id, frame, view.enhanced, ctWindow]);
  useEffect(() => {
    const onChange = () => setFull(document.fullscreenElement === box.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const frames = file?.frames ?? 1;
  const step = useCallback((d: number) => setFrame((f) => Math.min(frames - 1, Math.max(0, f + d))), [frames]);
  const set = (patch: Partial<View>) => setView((v) => ({ ...v, ...patch }));
  const toggleFull = () => (document.fullscreenElement ? document.exitFullscreen() : box.current?.requestFullscreen?.());

  // Wheel: frames on a series, zoom otherwise. Registered by hand so it can prevent the page from scrolling.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (frames > 1 && !e.ctrlKey && !e.metaKey) step(e.deltaY > 0 ? 1 : -1);
      else setView((v) => ({ ...v, zoom: clampZoom(v.zoom * (e.deltaY > 0 ? 0.9 : 1.1)) }));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [frames, step]);

  const onKey = (e: React.KeyboardEvent) => {
    const k = e.key.toLowerCase();
    const map: Record<string, () => void> = {
      "+": () => set({ zoom: clampZoom(view.zoom * 1.2) }), "=": () => set({ zoom: clampZoom(view.zoom * 1.2) }),
      "-": () => set({ zoom: clampZoom(view.zoom / 1.2) }), r: () => set({ rotate: (view.rotate + 90) % 360 }),
      i: () => set({ invert: !view.invert }), e: () => set({ enhanced: !view.enhanced }), "0": () => setView((v) => ({ ...START, enhanced: v.enhanced })),
      f: toggleFull, arrowright: () => step(1), arrowdown: () => step(1), arrowleft: () => step(-1), arrowup: () => step(-1),
    };
    if (map[k]) { e.preventDefault(); map[k](); }
  };

  if (!file) {
    return (
      <div className={cn("flex flex-col items-center justify-center gap-2 rounded-2xl bg-slate-950 text-slate-400", className)}>
        <ImageOff className="size-6" /><p className="text-sm">No images in this study — only a report.</p>
      </div>
    );
  }

  const transform = `translate(${view.x}px, ${view.y}px) scale(${view.zoom}) rotate(${view.rotate}deg) scaleX(${view.flip ? -1 : 1})`;
  const filter = `brightness(${view.brightness}%) contrast(${view.contrast}%)${view.invert ? " invert(1)" : ""}`;
  return (
    <div ref={box} tabIndex={0} onKeyDown={onKey} data-testid="viewer"
      className={cn("relative flex flex-col overflow-hidden rounded-2xl bg-slate-950 text-slate-100 outline-none focus-visible:ring-2 focus-visible:ring-primary", full && "rounded-none", className)}>
      <div className="flex flex-wrap items-center gap-1 border-b border-white/10 bg-slate-900/80 px-2 py-1.5">
        <Tool label="Zoom out (−)" onClick={() => set({ zoom: clampZoom(view.zoom / 1.2) })}><Minus /></Tool>
        <span className="w-12 text-center text-[0.74rem] tabular-nums text-slate-300">{Math.round(view.zoom * 100)}%</span>
        <Tool label="Zoom in (+)" onClick={() => set({ zoom: clampZoom(view.zoom * 1.2) })}><Plus /></Tool>
        <span className="mx-1 h-5 w-px bg-white/10" />
        <Popover>
          <PopoverTrigger asChild><Button size="icon-sm" variant="ghost" className="text-slate-200 hover:bg-white/10 hover:text-white" aria-label="Brightness and contrast"><SlidersHorizontal /></Button></PopoverTrigger>
          <PopoverContent className="w-64 space-y-3">
            <Level label="Brightness" value={view.brightness} onChange={(v) => set({ brightness: v })} />
            <Level label="Contrast" value={view.contrast} onChange={(v) => set({ contrast: v })} />
          </PopoverContent>
        </Popover>
        {ct && file?.kind === "dicom" && (
          <Select size="sm" className="w-36" ariaLabel="CT window" value={ctWindow ?? "auto"} onValueChange={(v) => setCtWindow(v === "auto" ? null : v)}
            options={[{ value: "auto", label: "Window: as stored" }, ...CT_WINDOWS.map((w) => ({ value: w.key, label: `${w.label} (${w.hint})` }))]} />
        )}
        <Tool label="Invert (I)" active={view.invert} onClick={() => set({ invert: !view.invert })}><Contrast /></Tool>
        <Tool label="Contrast-enhanced view (E)" active={view.enhanced} onClick={() => set({ enhanced: !view.enhanced })}><Sparkles /></Tool>
        <Tool label="Rotate (R)" onClick={() => set({ rotate: (view.rotate + 90) % 360 })}><RotateCw /></Tool>
        <Tool label="Mirror" active={view.flip} onClick={() => set({ flip: !view.flip })}><FlipHorizontal2 /></Tool>
        <Tool label="Reset (0)" onClick={() => setView((v) => ({ ...START, enhanced: v.enhanced }))}><Undo2 /></Tool>
        <span className="ml-auto" />
        <Tool label={full ? "Leave full screen (F)" : "Full screen (F)"} onClick={toggleFull}>{full ? <Shrink /> : <Expand />}</Tool>
      </div>
      <div className="relative min-h-0 flex-1 cursor-grab select-none active:cursor-grabbing"
        onDoubleClick={() => setView((v) => ({ ...START, enhanced: v.enhanced }))}
        onPointerDown={(e) => { (e.target as Element).setPointerCapture?.(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y }; }}
        onPointerMove={(e) => { const d = drag.current; if (d) set({ x: d.vx + e.clientX - d.x, y: d.vy + e.clientY - d.y }); }}
        onPointerUp={() => { drag.current = null; }}>
        <img key={`${file.id}:${frame}:${view.enhanced}:${ctWindow}`} src={previewUrl(file.id, frame, view.enhanced, file.kind === "dicom" ? ctWindow : null)} alt={`${file.filename}${frames > 1 ? `, frame ${frame + 1}` : ""}`}
          draggable={false} onLoad={() => setLoading(false)} onError={() => { setLoading(false); setBroken(true); }} data-testid="viewer-image"
          className="pointer-events-none absolute inset-0 m-auto max-h-full max-w-full object-contain transition-[filter]" style={{ transform, filter }} />
        {loading && <div className="absolute inset-0 flex items-center justify-center"><Spinner className="size-6 text-slate-300" /></div>}
        {broken && <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-sm text-slate-400"><ImageOff className="size-6" />This image could not be shown.</div>}
        <div className="pointer-events-none absolute left-3 top-2 text-[0.74rem] leading-4 text-slate-300/90">
          <div>{file.filename}</div>
          {frames > 1 && <div data-testid="viewer-frame">Frame {frame + 1} / {frames}</div>}
          {view.enhanced && <div className="text-sky-300">Enhanced view</div>}
        </div>
      </div>
      {frames > 1 && (
        <div className="flex items-center gap-3 border-t border-white/10 bg-slate-900/80 px-3 py-2">
          <ScanEye className="size-4 shrink-0 text-slate-400" />
          <Slider aria-label="Frame" min={0} max={frames - 1} step={1} value={[frame]} onValueChange={([v]) => setFrame(v)} />
          <div className="flex shrink-0 gap-1">
            {file.key_frames.map((k) => (
              <button key={k} onClick={() => setFrame(k)} className={cn("rounded px-1.5 text-[0.74rem] tabular-nums", k === frame ? "bg-white/20 text-white" : "text-slate-400 hover:text-white")}>{k + 1}</button>
            ))}
          </div>
        </div>
      )}
      {images.length > 1 && (
        <div className="flex gap-2 overflow-x-auto border-t border-white/10 bg-slate-900/80 p-2" role="tablist" aria-label="Images of the study">
          {images.map((f, i) => (
            <button key={f.id} role="tab" aria-selected={i === index} onClick={() => setIndex(i)} title={f.filename}
              className={cn("relative size-14 shrink-0 overflow-hidden rounded-md bg-black ring-2", i === index ? "ring-primary" : "ring-transparent opacity-70 hover:opacity-100")}>
              <img src={previewUrl(f.id)} alt="" loading="lazy" className="size-full object-cover" />
              {f.frames > 1 && <span className="absolute bottom-0 right-0 rounded-tl bg-black/70 px-1 text-[0.74rem]">{f.frames}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Tool({ label, onClick, active, children }: { label: string; onClick: () => void; active?: boolean; children: ReactNode }) {
  return (
    <Tooltip content={label}>
      <Button size="icon-sm" variant="ghost" aria-label={label} aria-pressed={active} onClick={onClick}
        className={cn("text-slate-200 hover:bg-white/10 hover:text-white", active && "bg-white/15 text-white")}>{children}</Button>
    </Tooltip>
  );
}

function Level({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <div>
      <div className="mb-1 flex justify-between text-[0.75rem]"><span>{label}</span><span className="tabular-nums text-muted-foreground">{value}%</span></div>
      <Slider aria-label={label} min={20} max={250} step={5} value={[value]} onValueChange={([v]) => onChange(v)} />
    </div>
  );
}
