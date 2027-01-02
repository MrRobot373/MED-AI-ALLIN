import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ImagingStatus, ImagingStudy, ImagingStudyRow } from "@/api/types";
import type { Tone } from "@/components/ui";
import { api } from "@/lib/api";

export const STUDY_STATUS: Record<ImagingStatus, { label: string; tone: Tone }> = {
  uploaded: { label: "Uploaded", tone: "neutral" },
  processing: { label: "AI reading…", tone: "info" },
  draft_ready: { label: "Draft to check", tone: "primary" },
  signed: { label: "Signed", tone: "success" },
  failed: { label: "AI draft failed", tone: "warning" },
};

/** Mirrors backend/app/services/imaging/detect.py MODALITIES. */
export const MODALITIES: { value: string; label: string; discipline: string }[] = [
  { value: "xray", label: "X-ray", discipline: "Radiology" },
  { value: "ct", label: "CT", discipline: "Radiology" },
  { value: "mri", label: "MRI", discipline: "Radiology" },
  { value: "ultrasound", label: "Ultrasound", discipline: "Radiology" },
  { value: "mammography", label: "Mammography", discipline: "Radiology" },
  { value: "fluoroscopy", label: "Fluoroscopy", discipline: "Radiology" },
  { value: "nuclear", label: "Nuclear medicine / PET", discipline: "Radiology" },
  { value: "fundus", label: "Fundus photograph", discipline: "Ophthalmology" },
  { value: "oct", label: "OCT", discipline: "Ophthalmology" },
  { value: "slit_lamp", label: "Slit-lamp photograph", discipline: "Ophthalmology" },
  { value: "dermoscopy", label: "Dermoscopy", discipline: "Dermatology" },
  { value: "clinical_photo", label: "Clinical photograph", discipline: "Dermatology" },
  { value: "slide", label: "Histopathology slide", discipline: "Histopathology" },
  { value: "cytology", label: "Cytology smear", discipline: "Histopathology" },
  { value: "other", label: "Other image", discipline: "General" },
];
export const DISCIPLINES = [
  { value: "radiology", label: "Radiology" },
  { value: "histopathology", label: "Histopathology" },
  { value: "ophthalmology", label: "Ophthalmology" },
  { value: "dermatology", label: "Dermatology" },
  { value: "general", label: "General" },
];
export const modalityLabel = (m: string | null | undefined) => MODALITIES.find((x) => x.value === m)?.label ?? m ?? "—";

export const useStudy = (id: string | undefined) =>
  useQuery({
    queryKey: ["imaging-study", id],
    enabled: !!id,
    queryFn: () => api<ImagingStudy>(`/api/imaging/studies/${id}`),
    // While the AI is reading, look again every few seconds.
    refetchInterval: (q) => (q.state.data?.status === "processing" ? 3000 : false),
  });

export const useReadingList = (params: { status: string; q?: string }, enabled = true) =>
  useQuery({
    queryKey: ["imaging-studies", params],
    enabled,
    queryFn: () => api<{ studies: ImagingStudyRow[]; counts: Record<string, number> }>("/api/imaging/studies", { query: params }),
    refetchInterval: 20_000,
  });

export const usePatientStudies = (patientId: string, enabled = true) =>
  useQuery({
    queryKey: ["imaging-patient", patientId],
    enabled,
    queryFn: () => api<ImagingStudyRow[]>(`/api/patients/${patientId}/imaging`),
    refetchInterval: (q) => (q.state.data?.some((s) => s.status === "processing") ? 4000 : false),
  });

export function useImagingRefresh() {
  const qc = useQueryClient();
  return (study?: ImagingStudy) => {
    if (study) qc.setQueryData(["imaging-study", study.id], study);
    qc.invalidateQueries({ queryKey: ["imaging-studies"] });
    qc.invalidateQueries({ queryKey: ["imaging-patient"] });
    qc.invalidateQueries({ queryKey: ["worklist"] });
    qc.invalidateQueries({ queryKey: ["patient"] });
    qc.invalidateQueries({ queryKey: ["inbox"] });
  };
}

export const previewUrl = (imageId: string, frame?: number | null, enhanced = false, window?: string | null) =>
  `/api/imaging/images/${imageId}/preview?${new URLSearchParams({ ...(frame != null ? { frame: String(frame) } : {}), ...(enhanced ? { enhanced: "true" } : {}), ...(window ? { window } : {}) })}`;

/** CT windows the server renders from Hounsfield units (Round 1, S03-5). */
export const CT_WINDOWS = [
  { key: "lung", label: "Lung", hint: "L −600 / W 1500" },
  { key: "mediastinum", label: "Mediastinum", hint: "L 40 / W 400" },
  { key: "soft_tissue", label: "Soft tissue", hint: "L 50 / W 350" },
  { key: "liver", label: "Liver", hint: "L 60 / W 160" },
  { key: "bone", label: "Bone", hint: "L 400 / W 1800" },
  { key: "brain", label: "Brain", hint: "L 40 / W 80" },
  { key: "subdural", label: "Subdural", hint: "L 75 / W 215" },
] as const;
