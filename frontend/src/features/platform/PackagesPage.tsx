import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Boxes, Pencil, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  Badge, Button, Card, Checkbox, Dialog, DialogContent, EmptyState, Field, Input, PageHeader, Skeleton, Switch, Textarea,
} from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import { LIMIT_LABEL, pk, useModules, usePackages, type ModuleInfo, type Package } from "./api";

export default function PackagesPage() {
  const { data: packages, isLoading } = usePackages();
  const { data: catalogue } = useModules();
  const [editing, setEditing] = useState<Package | "new" | null>(null);
  const labels = Object.fromEntries((catalogue?.modules ?? []).map((m) => [m.key, m]));

  return (
    <div>
      <PageHeader eyebrow="MED-AI console" title="Packages" description="What each kind of customer buys: the modules they can switch on and how much they can use. Changes apply to every hospital on the package straight away."
        actions={<Button variant="strong" onClick={() => setEditing("new")}><Plus /> New package</Button>} />
      {isLoading ? <div className="grid gap-[var(--gap)] lg:grid-cols-2">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-48" />)}</div>
        : !packages?.length ? <EmptyState icon={<Boxes />} title="No packages" />
        : (
          <div className="grid gap-[var(--gap)] lg:grid-cols-2 2xl:grid-cols-3">
            {packages.map((p) => (
              <Card key={p.id} className={cn("flex flex-col p-5", !p.is_active && "opacity-60")}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2"><h2 className="truncate font-semibold tracking-tight">{p.name}</h2>{!p.is_active && <Badge>Retired</Badge>}</div>
                    <div className="font-mono text-[0.74rem] text-muted-foreground">{p.code}</div>
                  </div>
                  <Button size="sm" variant="ghost" onClick={() => setEditing(p)} aria-label={`Edit ${p.name}`}><Pencil /> Edit</Button>
                </div>
                {p.description && <p className="mt-2 text-[0.8rem] text-muted-foreground">{p.description}</p>}
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {p.modules.map((m) => <Badge key={m} tone={labels[m]?.planned ? "outline" : "primary"}>{labels[m]?.label ?? m}</Badge>)}
                </div>
                {(p.customization ?? []).length > 0 && <div className="mt-2 text-[0.74rem] text-muted-foreground">Customize: {(catalogue?.customization ?? []).filter((c) => p.customization.includes(c.key)).map((c) => c.key === "white_label" ? "white-label" : c.key === "menus" ? "menus" : "own fields").join(", ")}</div>}
                <dl className="mt-4 grid grid-cols-3 gap-x-3 gap-y-2 border-t pt-3 text-xs">
                  {(catalogue?.limits ?? Object.keys(LIMIT_LABEL)).map((k) => (
                    <div key={k} className="min-w-0"><dt className="truncate text-muted-foreground">{LIMIT_LABEL[k] ?? k}</dt><dd className="num font-medium">{p.limits[k] ?? "No limit"}</dd></div>
                  ))}
                </dl>
                <div className="mt-auto pt-3 text-[0.74rem] text-muted-foreground">{p.hospitals === 1 ? "1 hospital" : `${p.hospitals} hospitals`} on this package</div>
              </Card>
            ))}
          </div>
        )}
      <PackageDialog pkg={editing} modules={catalogue?.modules ?? []} alwaysOn={catalogue?.always_on ?? []} customization={catalogue?.customization ?? []} limitKeys={catalogue?.limits ?? Object.keys(LIMIT_LABEL)} onClose={() => setEditing(null)} />
    </div>
  );
}

function PackageDialog({ pkg, modules, alwaysOn, customization, limitKeys, onClose }: { pkg: Package | "new" | null; modules: ModuleInfo[]; alwaysOn: string[]; customization: { key: string; label: string }[]; limitKeys: string[]; onClose: () => void }) {
  const qc = useQueryClient();
  const isNew = pkg === "new";
  const [f, setF] = useState({ code: "", name: "", description: "", modules: [] as string[], limits: {} as Record<string, string>, customization: [] as string[], is_active: true });
  useEffect(() => {
    if (!pkg) return;
    if (pkg === "new") setF({ code: "", name: "", description: "", modules: [...alwaysOn], limits: {}, customization: [], is_active: true });
    else setF({ code: pkg.code, name: pkg.name, description: pkg.description ?? "", modules: [...pkg.modules], limits: Object.fromEntries(Object.entries(pkg.limits).map(([k, v]) => [k, String(v)])), customization: [...(pkg.customization ?? [])], is_active: pkg.is_active });
  }, [pkg]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = useMutation({
    mutationFn: () => {
      const limits = Object.fromEntries(Object.entries(f.limits).filter(([, v]) => v.trim() !== "").map(([k, v]) => [k, Number(v)]));
      const body = { name: f.name.trim(), description: f.description.trim() || null, modules: f.modules, limits, customization: f.customization };
      return isNew
        ? api<Package>("/api/platform/packages", { method: "POST", body: { ...body, code: f.code.trim() } })
        : api<Package>(`/api/platform/packages/${(pkg as Package).id}`, { method: "PATCH", body: { ...body, is_active: f.is_active } });
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["platform"] }); qc.invalidateQueries({ queryKey: pk.packages }); toast.success("Package saved"); onClose(); },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Could not save the package"),
  });
  const toggle = (key: string, on: boolean) => setF((p) => ({ ...p, modules: on ? [...new Set([...p.modules, key])] : p.modules.filter((m) => m !== key) }));
  const badLimit = Object.values(f.limits).some((v) => v.trim() !== "" && !/^\d+$/.test(v.trim()));
  const ok = f.name.trim() && (!isNew || /^[a-z0-9_]{2,40}$/.test(f.code.trim())) && !badLimit;

  return (
    <Dialog open={!!pkg} onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="xl" title={isNew ? "New package" : `Edit ${f.name || "package"}`} icon={<Boxes />}
        footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={!ok} loading={save.isPending} onClick={() => save.mutate()}>Save package</Button></>}>
        <div className="grid gap-6 lg:grid-cols-[1fr_280px]">
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Name" required><Input value={f.name} onChange={(e) => setF((p) => ({ ...p, name: e.target.value }))} /></Field>
              <Field label="Code" required={isNew} hint={isNew ? "Lower-case letters, digits and _" : "Cannot be changed"}>
                <Input className="font-mono" disabled={!isNew} value={f.code} onChange={(e) => setF((p) => ({ ...p, code: e.target.value.toLowerCase() }))} />
              </Field>
            </div>
            <Field label="Description"><Textarea rows={2} value={f.description} onChange={(e) => setF((p) => ({ ...p, description: e.target.value }))} /></Field>
            <div>
              <div className="text-label mb-2">Modules</div>
              <div className="grid gap-2 sm:grid-cols-2">
                {modules.map((m) => {
                  const locked = alwaysOn.includes(m.key);
                  const on = locked || f.modules.includes(m.key);
                  return (
                    <label key={m.key} className={cn("flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors", on ? "border-primary/40 bg-primary-soft/40" : "hover:bg-muted/40", locked && "cursor-default")}>
                      <Checkbox checked={on} disabled={locked} onCheckedChange={(v) => toggle(m.key, v === true)} className="mt-0.5" />
                      <span className="min-w-0">
                        <span className="flex items-center gap-1.5 text-sm font-medium">{m.label}{m.planned && <Badge tone="outline">Coming</Badge>}{locked && <Badge>Always on</Badge>}</span>
                        <span className="mt-0.5 block text-[0.75rem] text-muted-foreground">{m.description}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>
          <div className="space-y-4">
            <div className="text-label">Limits</div>
            <p className="-mt-2 text-[0.75rem] text-muted-foreground">Leave empty for no limit.</p>
            {limitKeys.map((k) => (
              <Field key={k} label={LIMIT_LABEL[k] ?? k} error={f.limits[k] && !/^\d+$/.test(f.limits[k].trim()) ? "A whole number" : undefined}>
                <Input inputMode="numeric" placeholder="No limit" value={f.limits[k] ?? ""} onChange={(e) => setF((p) => ({ ...p, limits: { ...p.limits, [k]: e.target.value } }))} />
              </Field>
            ))}
            <div className="space-y-2 border-t pt-4" data-testid="package-customization">
              <div className="text-label">Hospitals may customize</div>
              {customization.map((c) => (
                <label key={c.key} className="flex cursor-pointer items-start gap-2.5 text-sm">
                  <Checkbox className="mt-0.5" checked={f.customization.includes(c.key)} onCheckedChange={(v) => setF((p) => ({ ...p, customization: v === true ? [...new Set([...p.customization, c.key])] : p.customization.filter((x) => x !== c.key) }))} />
                  <span>{c.label}</span>
                </label>
              ))}
              <p className="text-[0.75rem] text-muted-foreground">Logo, colours, letterhead and numbering are always the hospital's own.</p>
            </div>
            {!isNew && (
              <label className="flex items-center justify-between gap-3 border-t pt-4 text-sm">
                <span><span className="font-medium">Offered to new hospitals</span><span className="block text-[0.75rem] text-muted-foreground">Retiring keeps it on existing hospitals.</span></span>
                <Switch checked={f.is_active} onCheckedChange={(v) => setF((p) => ({ ...p, is_active: v }))} />
              </label>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
