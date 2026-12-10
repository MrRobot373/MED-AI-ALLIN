import { useId, useMemo } from "react";
import type { EcgBeat, EcgWaveform } from "@/api/types";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui";
import { cn } from "@/lib/utils";
import { BEAT, decodeUv, fmtClock } from "./ecgMeta";

export type Layout = "3x4" | "12x1" | "median";
const ROWS_3x4 = [["I", "AVR", "V1", "V4"], ["II", "AVL", "V2", "V5"], ["III", "AVF", "V3", "V6"]];
const ORDER = ["I", "II", "III", "AVR", "AVL", "AVF", "V1", "V2", "V3", "V4", "V5", "V6"];
const LABEL: Record<string, string> = { AVR: "aVR", AVL: "aVL", AVF: "aVF" };
const SPEED = 25; // mm per second

/** ECG paper: 1 mm and 5 mm squares, in millimetre units. */
function Paper({ w, h }: { w: number; h: number }) {
  const id = useId().replace(/:/g, "");
  return (
    <>
      <defs>
        <pattern id={`mi${id}`} width="1" height="1" patternUnits="userSpaceOnUse"><path d="M1 0H0V1" fill="none" stroke="#f4c7c7" strokeWidth="0.06" /></pattern>
        <pattern id={`ma${id}`} width="5" height="5" patternUnits="userSpaceOnUse"><rect width="5" height="5" fill={`url(#mi${id})`} /><path d="M5 0H0V5" fill="none" stroke="#e59b9b" strokeWidth="0.14" /></pattern>
      </defs>
      <rect width={w} height={h} fill="#fffafa" />
      <rect width={w} height={h} fill={`url(#ma${id})`} />
    </>
  );
}

function path(y: Float32Array, fs: number, from: number, to: number, x0: number, base: number, gain: number, clip: number) {
  const a = Math.max(0, Math.floor(from * fs)), b = Math.min(y.length, Math.floor(to * fs));
  const step = Math.max(1, Math.round(fs / 250));
  let d = "";
  for (let i = a; i < b; i += step) {
    const v = Math.max(-clip, Math.min(clip, y[i]));
    d += `${i === a ? "M" : "L"}${(x0 + ((i - a) / fs) * SPEED).toFixed(2)} ${(base - v * gain).toFixed(2)}`;
  }
  return d;
}

const Calibration = ({ x, base, gain }: { x: number; base: number; gain: number }) => (
  <path d={`M${x} ${base}h1.5v${-gain}h5v${gain}h1.5`} fill="none" stroke="#111827" strokeWidth="0.25" />
);

/** A 12-lead ECG on paper (25 mm/s): 3×4 with a lead II rhythm strip, 12×1, or the median beats. */
export function EcgTrace({ wave, layout, gain = 10, className }: { wave: EcgWaveform; layout: Layout; gain?: number; className?: string }) {
  const leads = useMemo(() => Object.fromEntries(Object.entries(wave.leads).map(([k, v]) => [k, decodeUv(v)])), [wave]);
  const median = useMemo(
    () => (wave.median ? Object.fromEntries(Object.entries(wave.median.leads).map(([k, v]) => [k, decodeUv(v)])) : null),
    [wave],
  );
  const W = 260, left = 10;
  const stroke = { fill: "none", stroke: "#111827", strokeWidth: 0.28, strokeLinejoin: "round" as const };
  const text = (x: number, y: number, s: string) => <text x={x} y={y} fontSize="3.2" fontWeight="700" fill="#111827">{s}</text>;

  if (layout === "median" && median && wave.median) {
    const fs = wave.median.fs, n = median.II.length, dur = n / fs, cellW = 62.5, rowH = Math.max(28, gain * 3);
    const H = rowH * 3;
    return (
      <svg viewBox={`0 0 ${W} ${H}`} className={cn("w-full", className)} role="img" aria-label="Median beats" data-testid="ecg-trace">
        <Paper w={W} h={H} />
        {ROWS_3x4.map((row, r) => row.map((name, c) => {
          const x0 = left + c * cellW, base = r * rowH + rowH * 0.6, sp = (cellW - 4) / dur; // stretch one beat to the cell
          const y = median[name];
          let d = "";
          for (let i = 0; i < n; i += 1) d += `${i ? "L" : "M"}${(x0 + i / fs * sp).toFixed(2)} ${(base - Math.max(-3, Math.min(3, y[i])) * gain).toFixed(2)}`;
          return <g key={name}>{text(x0 + 1, r * rowH + 5, LABEL[name] ?? name)}<path d={d} {...stroke} strokeWidth={0.35} /></g>;
        }))}
        <text x={W - 2} y={H - 1.5} fontSize="2.6" textAnchor="end" fill="#475569">Median of {wave.median.n_beats} beats · {gain} mm/mV</text>
      </svg>
    );
  }
  if (layout === "12x1") {
    const rowH = Math.max(16, gain * 2.2), H = rowH * 12 + 4;
    return (
      <svg viewBox={`0 0 ${W} ${H}`} className={cn("w-full", className)} role="img" aria-label="12-lead ECG, one lead per row" data-testid="ecg-trace">
        <Paper w={W} h={H} />
        {ORDER.map((name, r) => {
          const base = r * rowH + rowH * 0.62;
          return <g key={name}><Calibration x={0.5} base={base} gain={gain} />{text(left, r * rowH + 4, LABEL[name] ?? name)}<path d={path(leads[name], wave.fs, 0, 10, left, base, gain, rowH / gain / 1.1)} {...stroke} /></g>;
        })}
        <text x={W - 2} y={H - 1} fontSize="2.6" textAnchor="end" fill="#475569">{SPEED} mm/s · {gain} mm/mV</text>
      </svg>
    );
  }
  const rowH = Math.max(26, gain * 3), H = rowH * 4 + 4;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={cn("w-full", className)} role="img" aria-label="12-lead ECG" data-testid="ecg-trace">
      <Paper w={W} h={H} />
      {ROWS_3x4.map((row, r) => {
        const base = r * rowH + rowH * 0.6;
        return (
          <g key={r}>
            <Calibration x={0.5} base={base} gain={gain} />
            {row.map((name, c) => {
              const x0 = left + c * 2.5 * SPEED;
              return (
                <g key={name}>
                  {text(x0 + 1, r * rowH + 5, LABEL[name] ?? name)}
                  {c > 0 && <path d={`M${x0} ${base - 2.5}v5`} stroke="#111827" strokeWidth="0.3" />}
                  <path d={path(leads[name], wave.fs, c * 2.5, (c + 1) * 2.5, x0, base, gain, rowH / gain / 1.6)} {...stroke} />
                </g>
              );
            })}
          </g>
        );
      })}
      <Calibration x={0.5} base={3 * rowH + rowH * 0.6} gain={gain} />
      {text(left + 1, 3 * rowH + 5, "II")}
      <path d={path(leads.II, wave.fs, 0, 10, left, 3 * rowH + rowH * 0.6, gain, rowH / gain / 1.6)} {...stroke} />
      <text x={W - 2} y={H - 1} fontSize="2.6" textAnchor="end" fill="#475569">{SPEED} mm/s · {gain} mm/mV</text>
    </svg>
  );
}

/** A window of a Holter recording with each beat's label above it; a beat's label can be changed when allowed. */
export function HolterStrip({ signal, fs, start, beats, gain = 10, onRelabel, focus }: {
  signal: Float32Array; fs: number; start: number; beats: EcgBeat[]; gain?: number; focus?: number | null;
  onRelabel?: (beat: EcgBeat, label: string) => void;
}) {
  const secs = signal.length / fs, W = Math.max(50, secs * SPEED), H = Math.max(36, gain * 3.6), base = H * 0.6;
  const d = path(signal, fs, 0, secs, 0, base, gain, H / gain / 1.4);
  return (
    <div className="relative" data-testid="holter-strip">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`Holter ${fmtClock(start)} to ${fmtClock(start + secs)}`}>
        <Paper w={W} h={H} />
        <path d={d} fill="none" stroke="#111827" strokeWidth="0.28" strokeLinejoin="round" />
        {beats.map((b) => {
          const x = (b.time_s - start) * SPEED;
          const c = BEAT[b.label] ?? BEAT.N;
          return <line key={b.time_s} x1={x} x2={x} y1={7} y2={H - 2} stroke={c.color} strokeWidth={b.label === "N" ? 0 : 0.18} strokeDasharray="0.8 0.8" opacity={0.7} />;
        })}
        {focus != null && <rect x={(focus - start) * SPEED - 2} y={0} width={4} height={H} fill="#f59e0b" opacity={0.18} />}
      </svg>
      {beats.map((b) => {
        const c = BEAT[b.label] ?? BEAT.N;
        const style = { left: `${(((b.time_s - start) * SPEED) / W) * 100}%`, color: c.color };
        const chip = (
          <span className={cn("absolute top-0.5 -translate-x-1/2 rounded px-1 text-[0.68rem] font-bold leading-4", b.label !== b.class && "bg-warning-soft ring-1 ring-warning/40", b.label !== "N" && "bg-card")} style={style}
            title={`${BEAT[b.label]?.label ?? b.label} beat at ${fmtClock(b.time_s)}${b.label !== b.class ? ` (engine: ${b.class})` : ""}`}>{c.short}</span>
        );
        if (!onRelabel) return <span key={b.time_s}>{chip}</span>;
        return (
          <DropdownMenu key={b.time_s}>
            <DropdownMenuTrigger asChild>
              <button type="button" className="absolute top-0.5 h-4 w-3 -translate-x-1/2" style={{ left: style.left }} aria-label={`Beat at ${b.time_s.toFixed(2)} s: ${BEAT[b.label]?.label ?? b.label}`} data-testid="holter-beat" data-label={b.label}>{chip}</button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuLabel>Beat at {fmtClock(b.time_s)}</DropdownMenuLabel>
              {Object.entries(BEAT).map(([k, v]) => (
                <DropdownMenuItem key={k} onSelect={() => onRelabel(b, k)} data-testid={`relabel-${k}`}>
                  <span className="w-4 font-bold" style={{ color: v.color }}>{k}</span> {v.label}{k === b.class ? " (engine)" : ""}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        );
      })}
    </div>
  );
}
