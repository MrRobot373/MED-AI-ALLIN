import { EyeOff, Hash, ListPlus, Lock, Menu, Plus, Trash2 } from "lucide-react";
import type { CustomField } from "@/api/types";
import { Badge, Button, Field, Input, Select, Switch } from "@/components/ui";
import { NAV } from "@/components/layout/nav";
import { cn } from "@/lib/utils";
import { SaveBar, SettingsCard } from "../parts";
import { useSection, useSettingsView } from "../useSection";

const TYPES = [
  { value: "text", label: "Text" }, { value: "number", label: "Number" }, { value: "date", label: "Date" },
  { value: "select", label: "Choice from a list" }, { value: "yes_no", label: "Yes / no" },
];
const DEFAULT_LABELS = Object.fromEntries(NAV.flatMap((g) => g.items).map((i) => [i.to, i.label]));

/** Shown instead of a card's controls when the hospital's package does not include it. */
function NotInPackage({ what }: { what: string }) {
  return (
    <p className="flex items-center gap-2 rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
      <Lock className="size-4" /> Your package does not include {what}. Ask MED-AI to change your package.
    </p>
  );
}

function useAllowed() {
  const { data } = useSettingsView();
  return new Set<string>(data?.customization?.allowed ?? []);
}

function MenusCard() {
  const s = useSection("menus");
  const { data: view } = useSettingsView();
  const allowed = useAllowed().has("menus");
  if (!s.server) return null;
  const items: string[] = view?.customization?.menu_items ?? [];
  const hideable: string[] = view?.customization?.hideable ?? [];
  const labels: Record<string, string> = s.draft.labels ?? {};
  const hidden: string[] = s.draft.hidden ?? [];
  return (
    <SettingsCard title={<span className="flex items-center gap-2"><Menu className="size-4 text-primary" /> Menu names</span>} description="Use your hospital's own words, for example “Registrations” for Patients. Hidden items leave the menu only; who may open what is still decided by roles and modules." footer={allowed ? <SaveBar dirty={s.dirty} saving={s.saving} onSave={s.save} onReset={s.reset} /> : undefined}>
      {!allowed ? <NotInPackage what="renaming or hiding menu items" /> : (
        <div className="divide-y rounded-xl border" data-testid="menu-names">
          {items.map((to) => (
            <div key={to} className="flex items-center gap-3 px-3 py-2">
              <div className="w-40 shrink-0 text-sm text-muted-foreground">{DEFAULT_LABELS[to] ?? to}</div>
              <Input aria-label={`Name for ${DEFAULT_LABELS[to] ?? to}`} value={labels[to] ?? ""} placeholder={DEFAULT_LABELS[to]} maxLength={30} disabled={hidden.includes(to)}
                onChange={(e) => s.set({ labels: { ...labels, [to]: e.target.value } })} className="max-w-xs" />
              {hideable.includes(to) ? (
                <label className="ml-auto flex items-center gap-2 text-sm text-muted-foreground">
                  <EyeOff className="size-4" /> Hide
                  <Switch checked={hidden.includes(to)} onCheckedChange={(v) => s.set({ hidden: v ? [...hidden, to] : hidden.filter((x) => x !== to) })} aria-label={`Hide ${DEFAULT_LABELS[to] ?? to}`} />
                </label>
              ) : <span className="ml-auto text-xs text-muted-foreground">Always shown</span>}
            </div>
          ))}
        </div>
      )}
    </SettingsCard>
  );
}

const slug = (label: string, taken: string[]) => {
  const base = (label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").replace(/^(\d)/, "f_$1") || "field").slice(0, 36);
  let key = base, n = 2;
  while (taken.includes(key)) key = `${base}_${n++}`;
  return key;
};

function FieldList({ form, title, hint, value, saved, onChange }: { form: "patient" | "visit"; title: string; hint: string; value: CustomField[]; saved: CustomField[]; onChange: (v: CustomField[]) => void }) {
  const savedKeys = saved.map((f) => f.key);
  const set = (i: number, patch: Partial<CustomField>) => onChange(value.map((f, j) => (j === i ? { ...f, ...patch, key: savedKeys.includes(f.key) ? f.key : slug(patch.label ?? f.label, value.filter((_, k) => k !== i).map((x) => x.key)) } : f)));
  const add = () => onChange([...value, { key: slug("New field", value.map((f) => f.key)), label: "New field", type: "text", options: [], required: false, print: false, active: true }]);
  return (
    <div className="space-y-2" data-testid={`fields-${form}`}>
      <div className="flex items-end justify-between gap-3">
        <div><div className="text-sm font-semibold">{title}</div><p className="text-xs text-muted-foreground">{hint}</p></div>
        <Button size="sm" variant="secondary" onClick={add} disabled={value.length >= 20}><Plus /> Add field</Button>
      </div>
      {value.length === 0 && <p className="rounded-xl border border-dashed p-4 text-center text-sm text-muted-foreground">No fields of your own yet.</p>}
      {value.map((f, i) => (
        <div key={i} className={cn("space-y-3 rounded-xl border p-3", !f.active && "opacity-60")}>
          <div className="grid gap-3 md:grid-cols-[1fr_200px_auto]">
            <Field label="Name"><Input value={f.label} maxLength={60} onChange={(e) => set(i, { label: e.target.value })} /></Field>
            <Field label="Kind"><Select value={f.type} onValueChange={(v) => set(i, { type: v as CustomField["type"] })} options={TYPES} /></Field>
            <div className="flex items-end">
              {savedKeys.includes(f.key)
                ? <Badge tone="neutral" className="mb-2 font-mono" title="Answers are stored under this key">{f.key}</Badge>
                : <Button size="sm" variant="ghost" onClick={() => onChange(value.filter((_, j) => j !== i))} aria-label="Remove field"><Trash2 /></Button>}
            </div>
          </div>
          {f.type === "select" && (
            <Field label="Choices" hint="Separate with commas.">
              <Input value={f.options.join(", ")} onChange={(e) => set(i, { options: e.target.value.split(",").map((o) => o.trimStart()) })} onBlur={() => set(i, { options: f.options.map((o) => o.trim()).filter(Boolean) })} />
            </Field>
          )}
          <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
            <label className="flex items-center gap-2"><Switch checked={f.required} onCheckedChange={(v) => set(i, { required: v })} /> Required{form === "visit" ? " to complete the visit" : ""}</label>
            <label className="flex items-center gap-2"><Switch checked={f.print} onCheckedChange={(v) => set(i, { print: v })} /> Print on prescriptions</label>
            <label className="flex items-center gap-2"><Switch checked={f.active} onCheckedChange={(v) => set(i, { active: v })} /> In use</label>
          </div>
        </div>
      ))}
    </div>
  );
}

function FieldsCard() {
  const s = useSection("fields");
  const allowed = useAllowed().has("custom_fields");
  if (!s.server) return null;
  return (
    <SettingsCard title={<span className="flex items-center gap-2"><ListPlus className="size-4 text-primary" /> Your own fields</span>} description="Extra questions on registration and on the visit, such as ABHA ID or insurance number. A field no longer in use stops being asked; answers already given are kept." footer={allowed ? <SaveBar dirty={s.dirty} saving={s.saving} onSave={s.save} onReset={s.reset} /> : undefined}>
      {!allowed ? <NotInPackage what="your own fields" /> : (
        <div className="space-y-6">
          <FieldList form="patient" title="Patient registration" hint="Asked when a patient is registered or their details are edited." value={s.draft.patient ?? []} saved={s.server.patient ?? []} onChange={(v) => s.set({ patient: v })} />
          <FieldList form="visit" title="Visit" hint="Asked in the consultation." value={s.draft.visit ?? []} saved={s.server.visit ?? []} onChange={(v) => s.set({ visit: v })} />
        </div>
      )}
    </SettingsCard>
  );
}

function NumbersCard() {
  const s = useSection("numbering");
  const { data: view } = useSettingsView();
  if (!s.server) return null;
  const d = s.draft;
  return (
    <SettingsCard title={<span className="flex items-center gap-2"><Hash className="size-4 text-primary" /> Numbers</span>} description="How new patient numbers (MRN / UHID) and letter numbers look. Numbers already given never change." footer={<SaveBar dirty={s.dirty} saving={s.saving} onSave={s.save} onReset={s.reset} extra={view?.customization?.next_mrn ? <span className="text-xs text-muted-foreground" data-testid="next-mrn">Next patient: <b className="font-mono">{view.customization.next_mrn}</b></span> : undefined} />}>
      <div className="grid gap-4 md:grid-cols-3">
        <Field label="Patient number prefix" hint="Blank: your organisation's initials."><Input value={d.mrn_prefix} maxLength={12} onChange={(e) => s.set({ mrn_prefix: e.target.value.replace(/[^A-Za-z0-9/]/g, "") })} placeholder="e.g. CH" /></Field>
        <Field label="Separator"><Select value={d.mrn_separator === "" ? "none" : d.mrn_separator} onValueChange={(v) => s.set({ mrn_separator: v === "none" ? "" : v })} options={[{ value: "-", label: "Dash  (CH-00012)" }, { value: "/", label: "Slash  (CH/00012)" }, { value: "none", label: "None  (CH00012)" }]} /></Field>
        <Field label="Digits"><Select value={String(d.mrn_digits)} onValueChange={(v) => s.set({ mrn_digits: Number(v) })} options={[3, 4, 5, 6, 7, 8, 9, 10].map((n) => ({ value: String(n), label: `${n} digits` }))} /></Field>
        <Field label="Letter number prefix" className="md:col-span-3" hint="Put before every certificate and letter number, e.g. “CH/” gives CH/MC-2026-0001."><Input value={d.letter_prefix} maxLength={12} className="max-w-xs" onChange={(e) => s.set({ letter_prefix: e.target.value.replace(/[^A-Za-z0-9/-]/g, "") })} /></Field>
        <Field label="Order number prefix" className="md:col-span-3" hint="Put before every investigation order number, e.g. “CH/” gives CH/ORD-2026-00001."><Input value={d.order_prefix ?? ""} maxLength={12} className="max-w-xs" onChange={(e) => s.set({ order_prefix: e.target.value.replace(/[^A-Za-z0-9/-]/g, "") })} /></Field>
      </div>
    </SettingsCard>
  );
}

export function CustomizationSection() {
  return (
    <div className="space-y-[var(--gap)]">
      <MenusCard />
      <FieldsCard />
      <NumbersCard />
    </div>
  );
}
