import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, ExternalLink, MonitorPlay, Pencil, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import type { Bookable } from "@/api/types";
import { Button, Dialog, DialogContent, EmptyState, Field, Input, SwitchRow } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { cn, fmtRelative } from "@/lib/utils";
import { SettingsCard } from "../parts";

interface Screen { id: string; name: string; prefix: string; doctor_ids: string[]; department_ids: string[]; branch_id: string | null; show_names: boolean; message: string | null; last_seen_at: string | null }
type Draft = Pick<Screen, "name" | "doctor_ids" | "department_ids" | "show_names"> & { message: string };
const EMPTY: Draft = { name: "", doctor_ids: [], department_ids: [], show_names: false, message: "" };
const KEY = ["displays"];

function Chips({ items, chosen, onToggle }: { items: { id: string; label: string }[]; chosen: string[]; onToggle: (id: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map((i) => (
        <button key={i.id} type="button" aria-pressed={chosen.includes(i.id)} onClick={() => onToggle(i.id)}
          className={cn("rounded-full border px-3 py-1 text-sm transition-colors", chosen.includes(i.id) ? "border-primary/40 bg-primary-soft text-primary-soft-foreground" : "text-muted-foreground hover:bg-muted")}>{i.label}</button>
      ))}
    </div>
  );
}

function ScreenDialog({ screen, open, onOpenChange, onCreated }: { screen: Screen | null; open: boolean; onOpenChange: (o: boolean) => void; onCreated: (key: string) => void }) {
  const qc = useQueryClient();
  const { data: bookable } = useQuery({ queryKey: ["bookable"], queryFn: () => api<Bookable>("/api/departments/bookable"), enabled: open });
  const [d, setD] = useState<Draft>(EMPTY);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setD(screen ? { ...screen, message: screen.message ?? "" } : EMPTY); }, [open, screen]);
  const toggle = (k: "doctor_ids" | "department_ids", id: string) => setD((x) => ({ ...x, [k]: x[k].includes(id) ? x[k].filter((y) => y !== id) : [...x[k], id] }));
  const save = async () => {
    setBusy(true);
    try {
      const body = { ...d, message: d.message.trim() || null };
      if (screen) await api(`/api/displays/${screen.id}`, { method: "PUT", body });
      else onCreated((await api<Screen & { key: string }>("/api/displays", { method: "POST", body })).key);
      qc.invalidateQueries({ queryKey: KEY });
      onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not save");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg" icon={<MonitorPlay />} title={screen ? `Edit ${screen.name}` : "New waiting-room screen"} description="Choose whose tokens it shows. Leave both empty to show every queue."
        footer={<><Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button><Button disabled={!d.name.trim()} loading={busy} onClick={save}>{screen ? "Save" : "Create screen"}</Button></>}>
        <div className="space-y-4">
          <Field label="Name" required><Input value={d.name} maxLength={120} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder="e.g. OPD waiting hall" /></Field>
          {!!bookable?.doctors.length && <Field label="Doctors"><Chips items={bookable.doctors.map((x) => ({ id: x.id, label: x.full_name }))} chosen={d.doctor_ids} onToggle={(id) => toggle("doctor_ids", id)} /></Field>}
          {!!bookable?.departments.length && <Field label="Departments" hint="Tokens booked with the department rather than a doctor."><Chips items={bookable.departments.map((x) => ({ id: x.id, label: x.name }))} chosen={d.department_ids} onToggle={(id) => toggle("department_ids", id)} /></Field>}
          <Field label="Message along the bottom"><Input value={d.message} maxLength={300} onChange={(e) => setD({ ...d, message: e.target.value })} placeholder="e.g. Please keep your reports ready." /></Field>
          <SwitchRow label="Show patients' first names" description="Off: token numbers only (recommended). On: first name and initial, e.g. “Asha R.”." checked={d.show_names} onCheckedChange={(v) => setD({ ...d, show_names: v })} />
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function DisplaysSection() {
  const qc = useQueryClient();
  const { data: screens } = useQuery({ queryKey: KEY, queryFn: () => api<Screen[]>("/api/displays") });
  const [editing, setEditing] = useState<Screen | null>(null);
  const [open, setOpen] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const remove = async (s: Screen) => {
    if (!window.confirm(`Switch off the screen “${s.name.replace(/[.\s]+$/, "")}”? Its link will stop working`)) return;
    await api(`/api/displays/${s.id}`, { method: "DELETE" });
    qc.invalidateQueries({ queryKey: KEY });
  };
  return (
    <SettingsCard title={<span className="flex items-center gap-2"><MonitorPlay className="size-4 text-primary" /> Waiting-room screens</span>}
      description="A TV or monitor in the waiting area shows who is being called and who is next. It opens with a secret link — no sign-in, no clinical details."
      badge={<Button size="sm" onClick={() => { setEditing(null); setOpen(true); }}><Plus /> New screen</Button>}>
      {link && (
        <div className="space-y-2 rounded-xl border border-primary/30 bg-primary-soft/40 p-3 text-sm" data-testid="display-link">
          <div className="font-semibold">Open this link on the screen's browser. It is shown only now.</div>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded bg-card px-2 py-1 text-xs">{link}</code>
            <Button size="sm" variant="secondary" onClick={() => { navigator.clipboard?.writeText(link); toast.success("Link copied"); }}><Copy /> Copy</Button>
            <Button size="sm" variant="secondary" onClick={() => window.open(link, "_blank", "noopener")}><ExternalLink /> Open</Button>
          </div>
          <Button size="xs" variant="ghost" onClick={() => setLink(null)}>Done</Button>
        </div>
      )}
      {!screens?.length ? <EmptyState compact icon={<MonitorPlay />} title="No screens yet" description="Create one for each waiting area." /> : (
        <ul className="divide-y rounded-xl border">
          {screens.map((s) => (
            <li key={s.id} className="flex items-center gap-3 px-3 py-2.5">
              <MonitorPlay className="size-4 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium">{s.name}</div>
                <div className="text-xs text-muted-foreground">
                  {s.doctor_ids.length + s.department_ids.length ? [s.doctor_ids.length && `${s.doctor_ids.length} doctor${s.doctor_ids.length === 1 ? "" : "s"}`, s.department_ids.length && `${s.department_ids.length} department${s.department_ids.length === 1 ? "" : "s"}`].filter(Boolean).join(", ") : "Every queue"}
                  {s.show_names ? " · first names shown" : " · tokens only"} · {s.last_seen_at ? `last on ${fmtRelative(s.last_seen_at)}` : "not opened yet"} · <span className="font-mono">{s.prefix}…</span>
                </div>
              </div>
              <Button size="icon-sm" variant="ghost" aria-label={`Edit ${s.name}`} onClick={() => { setEditing(s); setOpen(true); }}><Pencil /></Button>
              <Button size="icon-sm" variant="ghost" aria-label={`Switch off ${s.name}`} onClick={() => remove(s)}><Trash2 /></Button>
            </li>
          ))}
        </ul>
      )}
      <ScreenDialog screen={editing} open={open} onOpenChange={setOpen} onCreated={(key) => setLink(`${window.location.origin}/display/${key}`)} />
    </SettingsCard>
  );
}
