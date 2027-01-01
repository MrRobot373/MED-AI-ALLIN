import { useQuery } from "@tanstack/react-query";
import { api, ApiError } from "@/lib/api";

/** The MED-AI provider's console. Separate sign-in from any hospital (its own cookie). */

export interface PlatformMe {
  id: string; email: string; full_name: string; mfa_enabled: boolean; mfa_required: boolean;
  must_change_password: boolean; last_login_at: string | null; is_active?: boolean;
}
export interface ModuleInfo { key: string; label: string; description: string; planned: boolean }
export interface Package {
  id: string; code: string; name: string; description: string | null; modules: string[];
  limits: Record<string, number>; is_active: boolean; hospitals: number;
  /** What hospitals on this package may customize (white_label, menus, custom_fields). */
  customization: string[];
}
export interface LimitStatus { key: string; used: number; limit: number; near: boolean; over: boolean }
export interface Usage {
  clinicians: number; staff: number; admins: number; branches: number; patients: number;
  documents: number; ai_runs_month: number; storage_gb: number;
}
export interface PlatformAuditRow {
  id: number; at: string; user_email: string | null; action: string; hospital_id: string | null;
  summary: string; details: Record<string, unknown>; ip: string | null; outcome: string;
}
export interface Hospital {
  id: string; code: string; name: string; kind: string; status: "active" | "suspended" | "archived";
  status_reason: string | null; package: { id: string; name: string; modules: string[]; limits: Record<string, number> } | null;
  created_at: string; exported_at: string | null; contact_name: string | null; contact_email: string | null; domain?: string | null; ai_settings_by_admin?: boolean;
  contact_phone: string | null; city: string | null; country: string | null; notes: string | null;
  /** Subscription period, for information only: nothing changes when it ends. */
  subscription_start?: string | null; subscription_end?: string | null;
  usage: Usage; limits: LimitStatus[]; recent_actions?: PlatformAuditRow[];
  /** Modules the hospital's administrator switched off inside its package (detail view only). */
  modules_off?: string[];
}
export interface Dashboard {
  totals: { hospitals: number; active: number; clinicians: number; staff: number; patients: number; documents: number; ai_runs_month: number };
  attention: { id: string; name: string; code: string; limits: LimitStatus[] }[];
  hospitals: Hospital[];
  recent: PlatformAuditRow[];
}

export const pk = {
  me: ["platform", "me"] as const,
  dashboard: ["platform", "dashboard"] as const,
  hospitals: (q?: object) => ["platform", "hospitals", q ?? {}] as const,
  hospital: (id: string) => ["platform", "hospital", id] as const,
  packages: ["platform", "packages"] as const,
  modules: ["platform", "modules"] as const,
  audit: (q?: object) => ["platform", "audit", q ?? {}] as const,
  users: ["platform", "users"] as const,
};

export const usePlatformMe = () =>
  useQuery({
    queryKey: pk.me,
    queryFn: () => api<PlatformMe>("/api/platform/auth/me"),
    retry: (n, e) => !(e instanceof ApiError && e.status === 401) && n < 2,
  });
export const useModules = () =>
  useQuery({ queryKey: pk.modules, queryFn: () => api<{ modules: ModuleInfo[]; limits: string[]; always_on: string[]; customization: { key: string; label: string }[] }>("/api/platform/modules"), staleTime: 3600_000 });
export const usePackages = () => useQuery({ queryKey: pk.packages, queryFn: () => api<Package[]>("/api/platform/packages") });

export const KIND_LABEL: Record<string, string> = {
  clinic: "Clinic", hospital: "Hospital", laboratory: "Laboratory", imaging_centre: "Imaging centre", other: "Other",
};
export const LIMIT_LABEL: Record<string, string> = {
  clinicians: "Doctors", staff: "Other staff", branches: "Branches", patients: "Patients",
  ai_runs_month: "AI uses / month", storage_gb: "Storage (GB)",
};

/** Downloads a file the server answers a POST with (exports). */
export async function postDownload(path: string) {
  const res = await fetch(path, { method: "POST", credentials: "include" });
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try { msg = (await res.json()).detail ?? msg; } catch { /* not json */ }
    throw new ApiError(res.status, msg);
  }
  const name = /filename="?([^"]+)"?/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? "export.zip";
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
