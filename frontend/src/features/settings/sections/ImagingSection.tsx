import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Eye, Pencil, Plus, ScanLine, ScrollText, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import type { Department, ImagingPrompt } from "@/api/types";
import { Badge, Button, Dialog, DialogContent, EmptyState, Field, Segmented, Select, SwitchRow, Textarea } from "@/components/ui";
import { DISCIPLINES, MODALITIES, modalityLabel } from "@/features/imaging/imagingMeta";
import { api, ApiError } from "@/lib/api";
import { fmtRelative } from "@/lib/utils";
import { NumberField, SaveBar, SettingsCard } from "../parts";
import { useSection } from "../useSection";

const KEY = ["imaging-prompts"];
type Draft = Pick<ImagingPrompt, "discipline" | "modality" | "department_id" | "mode" | "instructions" | "is_active">;
const EMPTY: Draft = { discipline: "radiology", modality: null, department_id: null, mode: "extend", instructions: "", is_active: true };

/** Imaging settings (M6.6): when the AI drafts, and the hospital's own reading instructions per modality. */
export function ImagingSection() {
  const s = useSection("imaging");
  const qc = useQueryClient();
  const { data: rows } = useQuery({ queryKey: KEY, queryFn: () => api<ImagingPrompt[]>("/api/imaging-prompts") });
  const { data: departments } = useQuery({ queryKey: ["departments", "all"], queryFn: () => api<Department[]>("/api/departments?include_inactive=true") });
  const [editing, setEditing] = useState<ImagingPrompt | "new" | null>(null);
  const [preview, setPreview] = useState(false);
  const deptName = (id: string | null) => (id ? departments?.find((d) => d.id === id)?.name ?? "A department" : "Every department");
  const remove = async (r: ImagingPrompt) => {
    if (!confirm("Remove these reading instructions?")) return;
    try {
      await api(`/api/imaging-prompts/${r.id}`, { method: "DELETE" });
      qc.invalidateQueries({ queryKey: KEY });
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not remove");
    }
  };
  return (
    <div className="space-y-[var(--gap)]">
      {s.server && (
        <SettingsCard title={<span className="flex items-center gap-2"><ScanLine className="size-4 text-primary" /> AI drafts</span>}
          description="Every scan is read by a person who signs the report. The AI only writes a first draft for them to check."
          footer={<SaveBar dirty={s.dirty} saving={s.saving} onSave={s.save} onReset={s.reset} />}>
          <div className="space-y-3">
            <SwitchRow label="Draft as soon as a study is uploaded" description="Off: the radiologist presses “Draft with AI” when they open the study."
              checked={!!s.draft.auto_analyze} onCheckedChange={(v) => s.set({ auto_analyze: v })} />
            <SwitchRow label="Send the contrast-enhanced picture to the AI" description="Can help with faint, low-contrast X-rays. The radiologist always sees the original."
              checked={!!s.draft.enhance_for_ai} onCheckedChange={(v) => s.set({ enhance_for_ai: v })} />
            <SwitchRow label="Doctors may sign their own scan reports" description="For clinics without a radiologist: the doctor who ordered the scan (or uploaded it) can edit and sign its report. The report says it was reported by the treating doctor."
              checked={!!s.draft.doctors_may_sign} onCheckedChange={(v) => s.set({ doctors_may_sign: v })} />
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Files in one study"><NumberField value={s.draft.max_files ?? 40} min={1} max={300} onChange={(v) => s.set({ max_files: v })} /></Field>
              <Field label="Frames of a series the AI looks at" hint="CT and MRI series: frames spread through the study."><NumberField value={s.draft.max_key_frames ?? 4} min={1} max={12} onChange={(v) => s.set({ max_key_frames: v })} /></Field>
              <Field label="Picture size for the AI" hint="Longest side, in pixels."><NumberField value={s.draft.ai_image_dimension ?? 1024} min={256} max={2048} step={128} suffix="px" onChange={(v) => s.set({ ai_image_dimension: v })} /></Field>
            </div>
          </div>
        </SettingsCard>
      )}
      <SettingsCard title={<span className="flex items-center gap-2"><ScrollText className="size-4 text-primary" /> Reading instructions</span>}
        description="MED-AI has built-in instructions for every kind of scan. Add your own — your reporting style, what to always mention, local protocols. “Add to” keeps the built-in ones; “Replace” uses yours instead."
        footer={<div className="flex gap-2"><Button size="sm" variant="ghost" onClick={() => setPreview(true)}><Eye /> See what the AI is told</Button><Button size="sm" className="ml-auto" onClick={() => setEditing("new")} data-testid="prompt-add"><Plus /> Add instructions</Button></div>}>
        {!rows?.length ? <EmptyState compact icon={<ScrollText />} title="Only the built-in instructions" description="That is fine for most hospitals." /> : (
          <ul className="divide-y" data-testid="prompt-list">
            {rows.map((r) => (
              <li key={r.id} className="flex items-start gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
                    {r.modality ? modalityLabel(r.modality) : `All ${DISCIPLINES.find((d) => d.value === r.discipline)?.label ?? r.discipline}`}
                    <Badge tone={r.mode === "replace" ? "warning" : "neutral"}>{r.mode === "replace" ? "Replaces built-in" : "Adds to built-in"}</Badge>
                    {!r.is_active && <Badge tone="neutral">Off</Badge>}
                  </div>
                  <p className="line-clamp-2 text-[0.8rem] text-muted-foreground">{r.instructions}</p>
                  <div className="text-[0.72rem] text-muted-foreground">{deptName(r.department_id)} · version {r.version}{r.updated_at ? ` · ${fmtRelative(r.updated_at)}` : ""}</div>
                </div>
                <Button size="icon-sm" variant="ghost" aria-label="Edit" onClick={() => setEditing(r)}><Pencil /></Button>
                <Button size="icon-sm" variant="ghost" aria-label="Remove" onClick={() => remove(r)}><Trash2 /></Button>
              </li>
            ))}
          </ul>
        )}
      </SettingsCard>
      {editing && <PromptDialog row={editing === "new" ? null : editing} departments={departments ?? []} onClose={() => setEditing(null)} />}
      {preview && <PreviewDialog departments={departments ?? []} onClose={() => setPreview(false)} />}
    </div>
  );
}

function PromptDialog({ row, departments, onClose }: { row: ImagingPrompt | null; departments: Department[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [d, setD] = useState<Draft>(row ? { ...row } : EMPTY);
  const [busy, setBusy] = useState(false);
  const modalities = MODALITIES.filter((m) => m.discipline.toLowerCase() === d.discipline);
  const save = async () => {
    setBusy(true);
    try {
      if (row) await api(`/api/imaging-prompts/${row.id}`, { method: "PUT", body: d });
      else await api("/api/imaging-prompts", { method: "POST", body: d });
      qc.invalidateQueries({ queryKey: KEY });
      toast.success("Reading instructions saved");
      onClose();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not save");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="lg" icon={<ScrollText />} title={row ? "Edit reading instructions" : "New reading instructions"}
        footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={d.instructions.trim().length < 10} loading={busy} onClick={save} data-testid="prompt-save">Save</Button></>}>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Speciality"><Select value={d.discipline} onValueChange={(v) => setD({ ...d, discipline: v, modality: null })} options={DISCIPLINES} /></Field>
            <Field label="Kind of scan"><Select value={d.modality ?? "all"} onValueChange={(v) => setD({ ...d, modality: v === "all" ? null : v })}
              options={[{ value: "all", label: "All of them" }, ...modalities.map((m) => ({ value: m.value, label: m.label }))]} /></Field>
            <Field label="Department"><Select value={d.department_id ?? "all"} onValueChange={(v) => setD({ ...d, department_id: v === "all" ? null : v })}
              options={[{ value: "all", label: "Every department" }, ...departments.filter((x) => x.kind !== "opd").map((x) => ({ value: x.id, label: x.name }))]} /></Field>
          </div>
          <Segmented<Draft["mode"]> value={d.mode} onChange={(mode) => setD({ ...d, mode })}
            options={[{ value: "extend", label: "Add to the built-in instructions" }, { value: "replace", label: "Replace them" }]} />
          {d.mode === "replace" && <p className="rounded-lg bg-warning-soft px-3 py-2 text-[0.78rem] text-warning-foreground">The safety rules and the report format always stay — only the reading checklist is replaced.</p>}
          <Field label="Instructions" required hint="Write as you would brief a junior colleague.">
            <Textarea rows={8} value={d.instructions} onChange={(e) => setD({ ...d, instructions: e.target.value })} data-testid="prompt-text"
              placeholder="e.g. Always comment on the position of lines and tubes. Report the cardiothoracic ratio on PA films." />
          </Field>
          <SwitchRow label="In use" checked={d.is_active} onCheckedChange={(v) => setD({ ...d, is_active: v })} />
        </div>
      </DialogContent>
    </Dialog>
  );
}

function PreviewDialog({ departments, onClose }: { departments: Department[]; onClose: () => void }) {
  const [modality, setModality] = useState("xray");
  const [dept, setDept] = useState("all");
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    setText(null);
    api<{ text: string }>("/api/imaging-prompts/preview", { query: { modality, department_id: dept === "all" ? undefined : dept } })
      .then((r) => setText(r.text)).catch((e) => setText(e instanceof ApiError ? e.message : "Could not load"));
  }, [modality, dept]);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="lg" icon={<Eye />} title="What the AI is told" description="The full instructions sent with a study, including yours.">
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Select value={modality} onValueChange={setModality} ariaLabel="Kind of scan" options={MODALITIES.map((m) => ({ value: m.value, label: m.label, group: m.discipline }))} />
            <Select value={dept} onValueChange={setDept} ariaLabel="Department" options={[{ value: "all", label: "No department" }, ...departments.filter((x) => x.kind !== "opd").map((x) => ({ value: x.id, label: x.name }))]} />
          </div>
          <pre className="max-h-[55vh] overflow-auto whitespace-pre-wrap rounded-xl bg-subtle p-3 text-[0.76rem]" data-testid="prompt-preview">{text ?? "Loading…"}</pre>
        </div>
      </DialogContent>
    </Dialog>
  );
}
