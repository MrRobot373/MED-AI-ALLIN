/** Vitals: names, units and what a value must look like (Round 1, T-RX-01 / T-PAT-07). The server checks the same. */
export interface VitalDef { key: string; label: string; unit: string; placeholder: string }

export const VITAL_DEFS: VitalDef[] = [
  { key: "bp", label: "BP", unit: "mmHg", placeholder: "120/80" },
  { key: "hr", label: "Pulse", unit: "/min", placeholder: "76" },
  { key: "temp_f", label: "Temp", unit: "°F", placeholder: "98.6" },
  { key: "temp_c", label: "Temp", unit: "°C", placeholder: "37.0" },
  { key: "spo2", label: "SpO₂", unit: "%", placeholder: "98" },
  { key: "weight_kg", label: "Weight", unit: "kg", placeholder: "70" },
  { key: "rr", label: "Resp. rate", unit: "/min", placeholder: "16" },
];
const BY_KEY = Object.fromEntries(VITAL_DEFS.map((d) => [d.key, d]));

/** "BP 120/80 mmHg", never the stored key ("temp_f 100.4"). */
export const vitalText = (key: string, value: unknown) => {
  const d = BY_KEY[key];
  return d ? `${d.label} ${String(value)} ${d.unit}` : `${key.replace(/_/g, " ")} ${String(value)}`;
};
export const vitalLabel = (key: string) => BY_KEY[key]?.label ?? key.replace(/_/g, " ");

type Range = { min: number; max: number; low?: number; high?: number; name: string };
const RANGES: Record<string, Range> = {
  hr: { min: 20, max: 250, low: 50, high: 120, name: "Pulse" },
  temp_f: { min: 86, max: 110, low: 95, high: 100.4, name: "Temperature" },
  temp_c: { min: 30, max: 43.5, low: 35, high: 38, name: "Temperature" },
  spo2: { min: 40, max: 100, low: 92, name: "SpO₂" },
  weight_kg: { min: 0.3, max: 400, name: "Weight" },
  rr: { min: 4, max: 80, low: 10, high: 24, name: "Respiratory rate" },
};

/** error: the value cannot be true and is not saved. alert: a true but worrying value, shown highlighted. */
export function checkVital(key: string, raw: unknown): { error?: string; alert?: string } {
  const v = String(raw ?? "").trim();
  if (!v) return {};
  if (key === "bp") {
    const m = v.match(/^(\d{2,3})\s*\/\s*(\d{2,3})$/);
    if (!m) return { error: "Write BP as systolic/diastolic, e.g. 120/80." };
    const [s, d] = [Number(m[1]), Number(m[2])];
    if (s < 50 || s > 300 || d < 20 || d > 200 || d >= s) return { error: "This blood pressure cannot be right. Check it." };
    if (s >= 180 || d >= 120) return { alert: "Very high blood pressure." };
    if (s < 90) return { alert: "Low blood pressure." };
    return {};
  }
  const r = RANGES[key];
  if (!r) return {};
  if (!/^\d+(\.\d+)?$/.test(v)) return { error: `${r.name} must be a number.` };
  const n = Number(v);
  if (n < r.min || n > r.max) return { error: `${r.name} ${v} cannot be right. Check it.` };
  if (r.low !== undefined && n < r.low) return { alert: key === "spo2" && n < 88 ? "Very low oxygen saturation." : `Low ${r.name.toLowerCase()}.` };
  if (r.high !== undefined && n > r.high) return { alert: `High ${r.name.toLowerCase()}.` };
  return {};
}

/** Only values that can be true are saved; the rest stay on screen with their message. */
export const savableVitals = (vitals: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(vitals).filter(([k, v]) => String(v ?? "").trim() !== "" && !checkVital(k, v).error));
