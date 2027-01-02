import { useQuery, useQueryClient } from "@tanstack/react-query";
import { isAdminRole } from "@/lib/roles";
import { Plus, Workflow } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import type { Branch, Department, User } from "@/api/types";
import { Badge, Button, Card, Checkbox, Dialog, DialogContent, Field, Input, Select, Skeleton, Table, TBody, TD, TH, THead, TR } from "@/components/ui";
import { api, ApiError } from "@/lib/api";

interface Draft {
  id?: string; name: string; kind: string; branch_id: string; rooms: string; hours: string; phone: string;
  modules_off: string[]; member_ids: string[]; is_active: boolean;
}
interface PlanModule { key: string; label: string; allowed: boolean; on: boolean; locked: boolean }

const EMPTY: Draft = { name: "", kind: "opd", branch_id: "", rooms: "", hours: "", phone: "", modules_off: [], member_ids: [], is_active: true };
const ANY_BRANCH = "__any__";

/** Departments: where orders go and who works where. People can be limited to their department's patients
 * (Users → "Works for…"), and a department can switch modules off for everyone in it. */
export function DepartmentsSection() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["departments", "all"], queryFn: () => api<Department[]>("/api/departments?include_inactive=true") });
  const { data: kinds } = useQuery({ queryKey: ["departments", "kinds"], queryFn: () => api<{ value: string; label: string }[]>("/api/departments/kinds") });
  const { data: branches } = useQuery({ queryKey: ["branches", "all"], queryFn: () => api<Branch[]>("/api/branches?all=true") });
  const { data: users } = useQuery({ queryKey: ["users"], queryFn: () => api<User[]>("/api/users") });
  const { data: plan } = useQuery({ queryKey: ["plan"], queryFn: () => api<{ modules: PlanModule[] }>("/api/plan") });
  const [edit, setEdit] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = () => { qc.invalidateQueries({ queryKey: ["departments"] }); qc.invalidateQueries({ queryKey: ["users"] }); qc.invalidateQueries({ queryKey: ["me"] }); };

  const open = async (d?: Department) => {
    if (!d) return setEdit({ ...EMPTY });
    try {
      const full = await api<Department>(`/api/departments/${d.id}`);
      setEdit({
        id: d.id, name: d.name, kind: d.kind, branch_id: d.branch_id ?? "", rooms: d.rooms ?? "", hours: d.hours ?? "", phone: d.phone ?? "",
        modules_off: d.modules_off, member_ids: (full.people ?? []).map((p) => p.id), is_active: d.is_active,
      });
    } catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not open"); }
  };
  const save = async () => {
    if (!edit) return;
    setBusy(true);
    const { id, branch_id, rooms, hours, phone, ...rest } = edit;
    const body = { ...rest, rooms: rooms || null, hours: hours || null, phone: phone || null, ...(branch_id ? { branch_id } : id ? { clear_branch: true } : {}) };
    try {
      if (id) await api(`/api/departments/${id}`, { method: "PATCH", body }); else await api("/api/departments", { method: "POST", body });
      toast.success(id ? "Department updated" : "Department added"); setEdit(null); refresh();
    } catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not save"); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!edit?.id) return;
    try { await api(`/api/departments/${edit.id}`, { method: "DELETE" }); toast.success("Department deleted"); setEdit(null); refresh(); }
    catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not delete"); }
  };

  const switchable = (plan?.modules ?? []).filter((m) => m.allowed && m.on && !m.locked);
  const branchName = (id: string | null) => branches?.find((b) => b.id === id)?.name;
  const staff = (users ?? []).filter((u) => u.is_active && !isAdminRole(u.role));
  const toggle = (list: string[], v: string, on: boolean) => (on ? [...list, v] : list.filter((x) => x !== v));

  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between border-b px-[var(--card-pad)] py-4">
        <div>
          <h2 className="flex items-center gap-2 text-[0.95rem] font-semibold"><Workflow className="size-4 text-primary" /> Departments</h2>
          <p className="text-[0.8rem] text-muted-foreground">OPD, radiology, lab, cardiology… Orders go to the department of the right kind, and its desk can be limited to its own patients.</p>
        </div>
        <Button size="sm" onClick={() => open()}><Plus /> Add department</Button>
      </div>
      {isLoading ? <div className="p-4"><Skeleton className="h-32" /></div> : !data?.length ? (
        <p className="px-[var(--card-pad)] py-8 text-center text-sm text-muted-foreground">No departments yet. Add one for each desk that works on its own: radiology, lab, an OPD…</p>
      ) : (
        <Table>
          <THead><TR><TH>Department</TH><TH>Where</TH><TH>People</TH><TH>Modules off</TH><TH>Status</TH><TH><span className="sr-only">Actions</span></TH></TR></THead>
          <TBody>
            {data.map((d) => (
              <TR key={d.id}>
                <TD><div className="font-medium">{d.name}</div><div className="text-xs text-muted-foreground">{d.kind_label}</div></TD>
                <TD className="text-xs text-muted-foreground">{[branchName(d.branch_id) ?? "All branches", d.rooms, d.hours].filter(Boolean).join(" · ")}</TD>
                <TD className="num">{d.members}</TD>
                <TD className="text-xs text-muted-foreground">{d.modules_off.length ? d.modules_off.map((k) => switchable.find((m) => m.key === k)?.label ?? k).join(", ") : "—"}</TD>
                <TD><Badge tone={d.is_active ? "success" : "neutral"}>{d.is_active ? "Active" : "Off"}</Badge></TD>
                <TD className="text-right"><Button size="xs" variant="ghost" onClick={() => open(d)}>Edit</Button></TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent
          size="lg"
          title={edit?.id ? "Edit department" : "Add department"}
          footer={<>
            {edit?.id && <Button variant="ghost" className="mr-auto text-danger" onClick={remove}>Delete</Button>}
            {edit?.id && <Button variant="secondary" onClick={() => setEdit((x) => x && { ...x, is_active: !x.is_active })}>{edit.is_active ? "Switch off" : "Switch on"}</Button>}
            <Button variant="secondary" onClick={() => setEdit(null)}>Cancel</Button>
            <Button onClick={save} loading={busy} disabled={!edit?.name.trim()}>Save department</Button>
          </>}
        >
          {edit && (
            <div className="space-y-5">
              {!edit.is_active && <p className="rounded-md bg-warning-soft px-3 py-2 text-xs text-warning-foreground">Switched off: no new orders or bookings go here. Save to apply.</p>}
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Name"><Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="e.g. Radiology" autoFocus /></Field>
                <Field label="Kind"><Select value={edit.kind} onValueChange={(v) => setEdit({ ...edit, kind: v })} options={kinds ?? []} /></Field>
                <Field label="Branch" hint="Orders prefer a department at the patient's branch"><Select value={edit.branch_id || ANY_BRANCH} onValueChange={(v) => setEdit({ ...edit, branch_id: v === ANY_BRANCH ? "" : v })} options={[{ value: ANY_BRANCH, label: "All branches" }, ...(branches ?? []).filter((b) => b.is_active).map((b) => ({ value: b.id, label: b.name }))]} /></Field>
                <Field label="Phone"><Input value={edit.phone} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} /></Field>
                <Field label="Rooms"><Input value={edit.rooms} onChange={(e) => setEdit({ ...edit, rooms: e.target.value })} placeholder="e.g. Ground floor, rooms 4–6" /></Field>
                <Field label="Hours"><Input value={edit.hours} onChange={(e) => setEdit({ ...edit, hours: e.target.value })} placeholder="e.g. 8 am – 8 pm" /></Field>
              </div>
              <div>
                <div className="text-label mb-1.5">People</div>
                <p className="mb-2 text-xs text-muted-foreground">Who works here. To limit someone to this department's patients, set them to “Only assigned” under Users.</p>
                <div className="grid max-h-48 gap-0.5 overflow-y-auto sm:grid-cols-2">
                  {staff.map((u) => (
                    <label key={u.id} className="flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm hover:bg-muted">
                      <Checkbox checked={edit.member_ids.includes(u.id)} onCheckedChange={(v) => setEdit({ ...edit, member_ids: toggle(edit.member_ids, u.id, v === true) })} />
                      <span className="truncate">{u.full_name}</span>
                    </label>
                  ))}
                  {!staff.length && <p className="text-xs text-muted-foreground">No staff accounts yet.</p>}
                </div>
              </div>
              <div>
                {/* ticked = used here; unticked is struck through — a tick used to mean "off" (Round 1, T-SET-10) */}
                <div className="text-label mb-1.5">Modules used here</div>
                <p className="mb-2 text-xs text-muted-foreground">Untick a module this department does not use. It is hidden from someone only when every department they work in has it off.</p>
                <div className="grid gap-0.5 sm:grid-cols-2">
                  {switchable.map((m) => {
                    const off = edit.modules_off.includes(m.key);
                    return (
                      <label key={m.key} className="flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm hover:bg-muted">
                        <Checkbox checked={!off} onCheckedChange={(v) => setEdit({ ...edit, modules_off: toggle(edit.modules_off, m.key, v !== true) })} />
                        <span className={off ? "text-muted-foreground line-through" : undefined}>{m.label}</span>
                        {off && <span className="text-[0.7rem] font-medium uppercase tracking-wide text-muted-foreground">off</span>}
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </Card>
  );
}
