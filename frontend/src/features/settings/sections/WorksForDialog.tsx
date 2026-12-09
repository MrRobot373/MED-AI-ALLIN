import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import type { Department, User } from "@/api/types";
import { Button, Checkbox, Dialog, DialogContent, Segmented } from "@/components/ui";
import { api, ApiError } from "@/lib/api";

/** Where a person's role applies (M2.2): the whole hospital, or only the patients of the doctors they work for and
 * the departments they work in. Administrators always see the whole hospital. */
export function WorksForDialog({ user, users, onClose }: { user: User | null; users: User[]; onClose: () => void }) {
  const qc = useQueryClient();
  const { data: departments } = useQuery({ queryKey: ["departments", "all"], queryFn: () => api<Department[]>("/api/departments?include_inactive=true"), enabled: !!user });
  const [scope, setScope] = useState<"hospital" | "assigned">("hospital");
  const [deps, setDeps] = useState<string[]>([]);
  const [docs, setDocs] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!user) return;
    setScope(user.scope ?? "hospital");
    setDeps((user.departments ?? []).map((d) => d.id));
    setDocs((user.doctors ?? []).map((d) => d.id));
  }, [user]);

  // Treating doctors: clinicians (built-in or custom roles based on it) other than the person themselves.
  const doctors = users.filter((u) => u.is_active && u.role === "clinician" && u.id !== user?.id);
  const toggle = (list: string[], v: string, on: boolean) => (on ? [...list, v] : list.filter((x) => x !== v));
  const isAdmin = user?.role === "admin";
  const empty = scope === "assigned" && !deps.length && !docs.length && user?.role !== "clinician";

  const save = async () => {
    if (!user) return;
    setBusy(true);
    try {
      await api(`/api/users/${user.id}`, { method: "PATCH", body: { scope, department_ids: deps, doctor_ids: docs } });
      toast.success("Saved. It applies from their next page load.");
      qc.invalidateQueries({ queryKey: ["users"] });
      qc.invalidateQueries({ queryKey: ["departments"] });
      onClose();
    } catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not save"); } finally { setBusy(false); }
  };

  return (
    <Dialog open={!!user} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        size="lg"
        title={`Where they work · ${user?.full_name ?? ""}`}
        description="Which patients their role applies to. Departments also decide which modules they see."
        footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={save}>Save</Button></>}
      >
        <div className="space-y-5">
          <div className="space-y-2">
            <Segmented<"hospital" | "assigned"> value={scope} onChange={setScope} options={[{ value: "hospital", label: "Whole hospital" }, { value: "assigned", label: "Only assigned" }]} />
            <p className="text-xs text-muted-foreground">
              {isAdmin
                ? "Administrators always see the whole hospital."
                : scope === "hospital"
                  ? "They see every patient of the hospital."
                  : "They see only patients of the doctors and departments below (and patients they register or book). Anyone else can still be found by exact MRN or phone number to book them in."}
            </p>
            {empty && <p className="rounded-md bg-warning-soft px-3 py-2 text-xs text-warning-foreground">Choose at least one doctor or department, or they will only see patients they register themselves.</p>}
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <div>
              <div className="text-label mb-1.5">Works for these doctors</div>
              <div className="max-h-56 space-y-0.5 overflow-y-auto">
                {doctors.map((d) => (
                  <label key={d.id} className="flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm hover:bg-muted">
                    <Checkbox checked={docs.includes(d.id)} onCheckedChange={(v) => setDocs(toggle(docs, d.id, v === true))} />
                    <span className="truncate">{d.full_name}</span>{d.specialty && <span className="truncate text-xs text-muted-foreground">{d.specialty}</span>}
                  </label>
                ))}
                {!doctors.length && <p className="px-2 text-xs text-muted-foreground">No doctors yet.</p>}
              </div>
            </div>
            <div>
              <div className="text-label mb-1.5">Works in these departments</div>
              <div className="max-h-56 space-y-0.5 overflow-y-auto">
                {(departments ?? []).filter((d) => d.is_active || deps.includes(d.id)).map((d) => (
                  <label key={d.id} className="flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm hover:bg-muted">
                    <Checkbox checked={deps.includes(d.id)} onCheckedChange={(v) => setDeps(toggle(deps, d.id, v === true))} />
                    <span className="truncate">{d.name}</span><span className="text-xs text-muted-foreground">{d.kind_label}</span>
                  </label>
                ))}
                {!departments?.length && <p className="px-2 text-xs text-muted-foreground">No departments yet: add them under Settings → Departments.</p>}
              </div>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
