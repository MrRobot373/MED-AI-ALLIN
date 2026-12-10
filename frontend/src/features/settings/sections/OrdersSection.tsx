import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ListChecks, Plus, Search, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import type { CatalogueItem, Department } from "@/api/types";
import { Badge, Button, Card, Dialog, DialogContent, EmptyState, Field, Input, Select, Skeleton, SwitchRow, Table, TBody, TD, TH, THead, TR, Textarea } from "@/components/ui";
import { MODALITY_LABEL } from "@/features/worklist/orderMeta";
import { api, ApiError } from "@/lib/api";
import { SaveBar, SettingsCard } from "../parts";
import { useSection } from "../useSection";

type Draft = Omit<CatalogueItem, "id" | "department_name"> & { id?: string };
const EMPTY: Draft = { name: "", category: "lab", department_id: null, modality: null, body_part: null, preparation: null, aliases: null, is_active: true };
const CATEGORY = { lab: "Laboratory", radiology: "Radiology", cardiology: "Cardiology", other: "Other" } as const;
const NONE = "__none__";

/** Orders (M4): the tests doctors can order, where each goes, what the patient is told — and whether a department's
 * results are verified before the doctor sees them. */
export function OrdersSection() {
  const s = useSection("orders");
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ["order-catalogue", "all"],
    queryFn: () => api<{ items: CatalogueItem[]; modalities: string[] }>("/api/order-catalogue", { query: { all: "true" } }),
  });
  const { data: departments } = useQuery({ queryKey: ["departments", "all"], queryFn: () => api<Department[]>("/api/departments?include_inactive=true") });
  const [q, setQ] = useState("");
  const [edit, setEdit] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ["order-catalogue"] });
  const items = (data?.items ?? []).filter((c) => !q.trim() || `${c.name} ${c.aliases ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()));

  const starter = async () => {
    setBusy(true);
    try {
      const r = await api<{ added: number }>("/api/order-catalogue/starter", { method: "POST" });
      toast.success(r.added ? `Added ${r.added} tests` : "All starter tests are already in the list");
      refresh();
    } catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not load"); } finally { setBusy(false); }
  };
  const save = async () => {
    if (!edit) return;
    setBusy(true);
    const { id, ...body } = edit;
    try {
      await api(id ? `/api/order-catalogue/${id}` : "/api/order-catalogue", { method: id ? "PATCH" : "POST", body });
      toast.success(id ? "Saved" : `Added ${edit.name}`);
      setEdit(null);
      refresh();
    } catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not save"); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!edit?.id) return;
    setBusy(true);
    try {
      await api(`/api/order-catalogue/${edit.id}`, { method: "DELETE" });
      toast.success(`Removed ${edit.name}`);
      setEdit(null);
      refresh();
    } catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not remove"); } finally { setBusy(false); }
  };
  const set = (patch: Partial<Draft>) => setEdit((d) => (d ? { ...d, ...patch } : d));
  const deptOptions = [
    { value: NONE, label: "Routed by kind of test" },
    ...(departments ?? []).filter((d) => d.is_active).map((d) => ({ value: d.id, label: d.name })),
  ];

  return (
    <div className="space-y-[var(--gap)]">
      {s.server && (
        <SettingsCard
          title={<span className="flex items-center gap-2"><ShieldCheck className="size-4 text-primary" /> Results from departments</span>}
          description="A result a department adds (an X-ray report, a lab report) can be checked by someone in that department before it reaches the doctor."
          footer={<SaveBar dirty={s.dirty} saving={s.saving} onSave={s.save} onReset={s.reset} />}
        >
          <SwitchRow
            label="Verify results before they go to the doctor"
            description="On: a radiologist, pathologist or cardiologist of the department verifies each result. Off: the result goes to the doctor as soon as it is added. Reports brought from outside always go straight to the doctor."
            checked={!!s.draft.verify_results}
            onCheckedChange={(v) => s.set({ verify_results: v })}
          />
        </SettingsCard>
      )}
      <Card>
        <div className="flex flex-col gap-3 border-b px-[var(--card-pad)] py-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h3 className="text-[0.95rem] font-semibold tracking-tight">Tests doctors can order</h3>
            <p className="mt-0.5 text-[0.8rem] text-muted-foreground">Doctors pick from this list. Each test goes to its department, and its preparation is printed on the patient's order slip. Doctors can still type a test that is not here.</p>
          </div>
          <div className="flex shrink-0 gap-2">
            <Button size="sm" variant="secondary" loading={busy && !edit} onClick={starter}><ListChecks /> Load starter list</Button>
            <Button size="sm" onClick={() => setEdit({ ...EMPTY })}><Plus /> Add test</Button>
          </div>
        </div>
        <div className="card-pad space-y-3">
          {!!data?.items.length && (
            <div className="relative max-w-sm">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a test" className="pl-8" aria-label="Find a test" />
            </div>
          )}
          {isLoading ? <Skeleton className="h-40" /> : !data?.items.length ? (
            <EmptyState compact icon={<ListChecks />} title="No tests yet" description="Load the starter list of common tests and change it to suit your hospital, or add your own." />
          ) : (
            <Table data-testid="catalogue">
              <THead><TR><TH>Test</TH><TH>Kind</TH><TH>Goes to</TH><TH>Preparation</TH></TR></THead>
              <TBody>
                {items.map((c) => (
                  <TR key={c.id} className="cursor-pointer" onClick={() => setEdit({ ...c })}>
                    <TD className="font-medium">{c.name}{!c.is_active && <Badge tone="outline" className="ml-2">Hidden</Badge>}</TD>
                    <TD className="text-muted-foreground">{CATEGORY[c.category]}{c.modality ? ` · ${MODALITY_LABEL[c.modality] ?? c.modality}` : ""}</TD>
                    <TD className="text-muted-foreground">{c.department_name ?? "By kind"}</TD>
                    <TD className="max-w-[18rem] truncate text-muted-foreground">{c.preparation ?? "—"}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </div>
      </Card>
      {edit && (
        <Dialog open onOpenChange={(o) => !o && setEdit(null)}>
          <DialogContent size="md" title={edit.id ? edit.name || "Test" : "Add a test"} icon={<ListChecks />}
            footer={<>
              {edit.id && <Button variant="danger-ghost" className="mr-auto" disabled={busy} onClick={remove}>Remove</Button>}
              <Button variant="secondary" onClick={() => setEdit(null)}>Cancel</Button>
              <Button loading={busy} disabled={edit.name.trim().length < 2} onClick={save}>Save</Button>
            </>}>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Name" className="sm:col-span-2" required><Input value={edit.name} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. X-ray chest PA view" /></Field>
              <Field label="Kind">
                <Select value={edit.category} onValueChange={(v) => set({ category: v as Draft["category"] })} options={Object.entries(CATEGORY).map(([value, label]) => ({ value, label }))} />
              </Field>
              <Field label="Type of test">
                <Select value={edit.modality ?? NONE} onValueChange={(v) => set({ modality: v === NONE ? null : v })}
                  options={[{ value: NONE, label: "—" }, ...(data?.modalities ?? []).map((m) => ({ value: m, label: MODALITY_LABEL[m] ?? m }))]} />
              </Field>
              <Field label="Department" hint="Where it is carried out.">
                <Select value={edit.department_id ?? NONE} onValueChange={(v) => set({ department_id: v === NONE ? null : v })} options={deptOptions} />
              </Field>
              <Field label="Body part"><Input value={edit.body_part ?? ""} onChange={(e) => set({ body_part: e.target.value || null })} placeholder="e.g. Chest" /></Field>
              <Field label="Preparation" className="sm:col-span-2" hint="Printed on the order slip for the patient.">
                <Textarea rows={3} value={edit.preparation ?? ""} onChange={(e) => set({ preparation: e.target.value || null })} placeholder="e.g. Fasting 10–12 hours (water allowed)." />
              </Field>
              <Field label="Other names" className="sm:col-span-2" hint="Comma separated — doctors find the test by these too.">
                <Input value={edit.aliases ?? ""} onChange={(e) => set({ aliases: e.target.value || null })} placeholder="e.g. cxr, chest x-ray" />
              </Field>
              <div className="sm:col-span-2">
                <SwitchRow label="Doctors can order it" checked={edit.is_active} onCheckedChange={(v) => set({ is_active: v })} />
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
