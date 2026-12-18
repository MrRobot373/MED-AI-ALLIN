import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Plus, ShieldCheck } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useMe } from "@/api/hooks";
import { Avatar, Badge, Button, Card, Checkbox, Dialog, DialogContent, Field, Input, Select, Skeleton, Table, TBody, TD, TH, THead, TR, Textarea } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { hasModule, type ModuleKey } from "@/lib/modules";

export interface RoleRow {
  id: string | null; key?: string; name: string; description: string | null; base_role: string; permissions: string[];
  is_active: boolean; user_count: number; builtin: boolean; people: { id: string; full_name: string; is_active: boolean }[];
}
interface Perm { key: string; module: string; label: string; planned: boolean }
interface Template { key: string; name: string; base_role: string; description: string; permissions: string[] }
interface Draft { id?: string; name: string; description: string; base_role: string; permissions: string[]; is_active: boolean }

export const BASE_ROLES = [
  { value: "clinician", label: "Clinician", description: "Uses a clinician seat when they can be the treating clinician" },
  { value: "viewer", label: "Read-only", description: "Staff seat" },
  { value: "front_desk", label: "Front desk", description: "Staff seat; opens on the front desk screen" },
  { value: "admin", label: "Administrator", description: "Needed for “Administer the system”" },
];
const BASE_LABEL = Object.fromEntries(BASE_ROLES.map((b) => [b.value, b.label]));

/** Permission groups that belong to a module: hidden when the hospital does not have it. */
const GROUP_MODULE: Record<string, ModuleKey> = { Imaging: "imaging", ECG: "ecg" };

export const rolesKey = ["roles"] as const;

/** Roles: built-in roles (fixed) and the hospital's own, made by ticking permissions or copying a template (M2.4). */
export function RolesSection() {
  const qc = useQueryClient();
  const { data: me } = useMe();
  const { data: roles, isLoading } = useQuery({ queryKey: rolesKey, queryFn: () => api<RoleRow[]>("/api/roles") });
  const { data: catalog } = useQuery({ queryKey: ["permissions"], queryFn: () => api<Perm[]>("/api/permissions") });
  const { data: templates } = useQuery({ queryKey: ["roles", "templates"], queryFn: () => api<Template[]>("/api/roles/templates") });
  const [edit, setEdit] = useState<Draft | null>(null);
  const [view, setView] = useState<RoleRow | null>(null);
  const [busy, setBusy] = useState(false);

  const groups = useMemo(() => {
    const out: Record<string, Perm[]> = {};
    for (const p of catalog ?? []) {
      const mod = GROUP_MODULE[p.module];
      if (mod && !hasModule(me, mod)) continue;
      (out[p.module] ??= []).push(p);
    }
    return out;
  }, [catalog, me]);
  const label = (k: string) => catalog?.find((p) => p.key === k)?.label ?? k;

  const refresh = () => { qc.invalidateQueries({ queryKey: rolesKey }); qc.invalidateQueries({ queryKey: ["users"] }); };
  const save = async () => {
    if (!edit) return;
    setBusy(true);
    const { id, ...body } = edit;
    try {
      if (id) await api(`/api/roles/${id}`, { method: "PATCH", body: { ...body, description: body.description || null } });
      else await api("/api/roles", { method: "POST", body: { ...body, description: body.description || null } });
      toast.success(id ? "Role saved" : "Role created"); setEdit(null); refresh();
    } catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not save"); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!edit?.id) return;
    try { await api(`/api/roles/${edit.id}`, { method: "DELETE" }); toast.success("Role deleted"); setEdit(null); refresh(); }
    catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not delete"); }
  };
  const fromTemplate = (key: string) => {
    const t = templates?.find((x) => x.key === key);
    if (t) setEdit({ name: t.name, description: t.description, base_role: t.base_role, permissions: t.permissions, is_active: true });
  };
  const copy = (r: RoleRow) => setEdit({ name: `${r.name} (copy)`, description: r.description ?? "", base_role: r.base_role, permissions: r.permissions, is_active: true });
  const toggle = (k: string, on: boolean) => setEdit((d) => d && { ...d, permissions: on ? [...d.permissions, k] : d.permissions.filter((x) => x !== k) });

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-[var(--card-pad)] py-4">
        <div>
          <h2 className="flex items-center gap-2 text-[0.95rem] font-semibold"><ShieldCheck className="size-4 text-primary" /> Roles</h2>
          <p className="text-[0.8rem] text-muted-foreground">A role is what someone may do. Where it applies (whole hospital or only some doctors and departments) is set per person under Users.</p>
        </div>
        <div className="flex items-center gap-2">
          <Select size="sm" className="w-52" value="" placeholder="Start from a template…" ariaLabel="Start from a template" onValueChange={fromTemplate} options={(templates ?? []).map((t) => ({ value: t.key, label: t.name, description: t.description }))} />
          <Button size="sm" onClick={() => setEdit({ name: "", description: "", base_role: "viewer", permissions: ["clinical.read"], is_active: true })}><Plus /> New role</Button>
        </div>
      </div>
      {isLoading ? <div className="p-4"><Skeleton className="h-40" /></div> : (
        <Table>
          <THead><TR><TH>Role</TH><TH>Can</TH><TH>People</TH><TH><span className="sr-only">Actions</span></TH></TR></THead>
          <TBody>
            {roles?.map((r) => (
              <TR key={r.id ?? r.key}>
                <TD className="w-64">
                  <div className="flex items-center gap-1.5 font-medium">{r.name}{r.builtin && <Badge tone="neutral">Built-in</Badge>}{!r.is_active && <Badge tone="neutral">Off</Badge>}</div>
                  <div className="text-xs text-muted-foreground">{r.description || `Based on ${BASE_LABEL[r.base_role] ?? r.base_role}`}</div>
                </TD>
                <TD className="text-xs text-muted-foreground"><span className="line-clamp-2">{r.permissions.filter((p) => !catalog?.find((c) => c.key === p)?.planned).map(label).join(" · ") || "—"}</span></TD>
                <TD><button className="num text-sm hover:underline" onClick={() => setView(r)}>{r.user_count}</button></TD>
                <TD className="space-x-1 whitespace-nowrap text-right">
                  {r.builtin
                    ? <Button size="xs" variant="ghost" onClick={() => copy(r)}><Copy /> Copy</Button>
                    : <Button size="xs" variant="ghost" onClick={() => setEdit({ id: r.id!, name: r.name, description: r.description ?? "", base_role: r.base_role, permissions: r.permissions, is_active: r.is_active })}>Edit</Button>}
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}

      <Dialog open={!!view} onOpenChange={(o) => !o && setView(null)}>
        <DialogContent size="sm" title={`People in ${view?.name ?? ""}`} description="Change someone's role under Users.">
          <ul className="-my-1 divide-y">
            {view?.people.map((p) => <li key={p.id} className="flex items-center gap-2.5 py-2 text-sm"><Avatar name={p.full_name} size="xs" />{p.full_name}{!p.is_active && <Badge tone="neutral">Deactivated</Badge>}</li>)}
            {!view?.people.length && <li className="py-3 text-sm text-muted-foreground">Nobody yet.</li>}
          </ul>
        </DialogContent>
      </Dialog>

      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent
          size="lg"
          title={edit?.id ? "Edit role" : "New role"}
          footer={<>
            {edit?.id && <Button variant="ghost" className="mr-auto text-danger" onClick={remove}>Delete</Button>}
            <Button variant="secondary" onClick={() => setEdit(null)}>Cancel</Button>
            <Button loading={busy} disabled={!edit?.name.trim()} onClick={save}>Save role</Button>
          </>}
        >
          {edit && (
            <div className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Name" required><Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="e.g. Ward nurse" autoFocus /></Field>
                <Field label="Based on" hint="Decides the licence seat and two-step sign-in rules"><Select value={edit.base_role} onValueChange={(v) => setEdit({ ...edit, base_role: v, permissions: v === "admin" ? edit.permissions : edit.permissions.filter((p) => p !== "admin.manage") })} options={BASE_ROLES} /></Field>
                <Field label="Description" className="sm:col-span-2"><Textarea rows={2} value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
              </div>
              <div className="space-y-4">
                {Object.entries(groups).map(([group, perms]) => (
                  <div key={group}>
                    <div className="text-label mb-1">{group}</div>
                    <div className="grid gap-0.5 sm:grid-cols-2">
                      {perms.map((p) => {
                        const implied = p.key !== "clinical.write" && edit.permissions.includes("clinical.write") && ["notes.write", "vitals.write", "prescriptions.write", "orders.create", "results.review"].includes(p.key);
                        const adminOnly = p.key === "admin.manage" && edit.base_role !== "admin";
                        return (
                          <label key={p.key} className="flex items-start gap-2.5 rounded-md px-2 py-1.5 text-sm hover:bg-muted">
                            <Checkbox className="mt-0.5" disabled={implied || adminOnly} checked={implied || edit.permissions.includes(p.key)} onCheckedChange={(v) => toggle(p.key, v === true)} />
                            <span>{p.label}{p.planned && <span className="ml-1.5 text-[0.74rem] text-muted-foreground">(coming with the module)</span>}{implied && <span className="ml-1.5 text-[0.74rem] text-muted-foreground">(included)</span>}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </Card>
  );
}
