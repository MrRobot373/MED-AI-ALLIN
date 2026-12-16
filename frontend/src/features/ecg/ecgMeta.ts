import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { EcgKind, EcgMeta, EcgPriority, EcgRecording, EcgRow, EcgStatus, EcgWaveform } from "@/api/types";
import type { Tone } from "@/components/ui";
import { api } from "@/lib/api";

export const ECG_STATUS: Record<EcgStatus, { label: string; tone: Tone }> = {
  processing: { label: "Analysing…", tone: "info" },
  new: { label: "To read", tone: "primary" },
  in_review: { label: "Being read", tone: "primary" },
  repeat: { label: "Repeat asked", tone: "warning" },
  signed: { label: "Signed", tone: "success" },
  failed: { label: "Could not be read", tone: "warning" },
};

export const PRIORITY: Record<EcgPriority, { label: string; tone: Tone }> = {
  critical: { label: "Critical", tone: "danger" },
  urgent: { label: "Urgent", tone: "warning" },
  routine: { label: "Routine", tone: "neutral" },
  normal: { label: "Normal", tone: "success" },
};

export const KIND_LABEL: Record<EcgKind, string> = { ecg12: "12-lead ECG", holter: "Holter" };

/** The interval measurements, in the order a cardiologist reads them. */
export const MEASURES: { key: string; label: string; unit: string }[] = [
  { key: "heart_rate_bpm", label: "Heart rate", unit: "bpm" },
  { key: "pr_ms", label: "PR", unit: "ms" },
  { key: "qrs_ms", label: "QRS", unit: "ms" },
  { key: "qt_ms", label: "QT", unit: "ms" },
  { key: "qtc_bazett_ms", label: "QTc (Bazett)", unit: "ms" },
  { key: "p_axis_deg", label: "P axis", unit: "°" },
  { key: "qrs_axis_deg", label: "QRS axis", unit: "°" },
  { key: "t_axis_deg", label: "T axis", unit: "°" },
];

export const BEAT: Record<string, { label: string; short: string; color: string }> = {
  N: { label: "Normal", short: "N", color: "var(--color-muted-foreground, #64748b)" },
  S: { label: "Supraventricular", short: "S", color: "#2563eb" },
  V: { label: "Ventricular", short: "V", color: "#dc2626" },
  F: { label: "Fusion", short: "F", color: "#9333ea" },
};

export const ACCEPT_ECG = ".xml,.dcm,.scp,.edf,.csv,.txt,.pdf,.png,.jpg,.jpeg,.dat,.hea,application/dicom,application/pdf,image/*,text/csv,text/xml";

/** int16 microvolts (base64, little-endian) → millivolts. */
export function decodeUv(b64: string): Float32Array {
  const bin = atob(b64);
  const n = bin.length >> 1;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let v = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8);
    if (v & 0x8000) v -= 0x10000;
    out[i] = v / 1000;
  }
  return out;
}

export const fmtDuration = (s: number | null | undefined) => {
  if (!s) return "—";
  if (s < 120) return `${Math.round(s)} s`;
  const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60);
  return h ? `${h} h ${m} min` : `${m} min`;
};

export const fmtClock = (t: number) => {
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = Math.floor(t % 60);
  return `${h ? `${h}:` : ""}${String(m).padStart(h ? 2 : 1, "0")}:${String(s).padStart(2, "0")}`;
};

export const useEcg = (id: string | undefined) =>
  useQuery({
    queryKey: ["ecg", id],
    enabled: !!id,
    queryFn: () => api<EcgRecording>(`/api/ecg/recordings/${id}`),
    refetchInterval: (q) => (q.state.data?.status === "processing" ? 2500 : false),
  });

export const useEcgList = (params: { status: string; kind?: string; q?: string }, enabled = true) =>
  useQuery({
    queryKey: ["ecg-list", params],
    enabled,
    queryFn: () => api<{ recordings: EcgRow[]; counts: Record<string, number> }>("/api/ecg/recordings", { query: params }),
    refetchInterval: (q) => (q.state.data?.recordings.some((r) => r.status === "processing") ? 3000 : 20_000),
  });

export const usePatientEcgs = (patientId: string, enabled = true) =>
  useQuery({
    queryKey: ["ecg-patient", patientId],
    enabled,
    queryFn: () => api<EcgRow[]>(`/api/patients/${patientId}/ecg`),
    refetchInterval: (q) => (q.state.data?.some((r) => r.status === "processing") ? 3000 : false),
  });

export const useEcgMeta = () => useQuery({ queryKey: ["ecg-meta"], queryFn: () => api<EcgMeta>("/api/ecg/meta"), staleTime: Infinity });

export const useWaveform = (id: string, enabled: boolean) =>
  useQuery({ queryKey: ["ecg-wave", id], enabled, staleTime: Infinity, queryFn: () => api<EcgWaveform>(`/api/ecg/recordings/${id}/waveform`) });

export function useEcgRefresh() {
  const qc = useQueryClient();
  return (rec?: EcgRecording) => {
    if (rec) qc.setQueryData(["ecg", rec.id], rec);
    for (const k of ["ecg-list", "ecg-patient", "ecg-alerts", "worklist", "patient", "inbox", "orders"]) qc.invalidateQueries({ queryKey: [k] });
  };
}
