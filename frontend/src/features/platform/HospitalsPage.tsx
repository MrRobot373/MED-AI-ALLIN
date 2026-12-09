import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Plus, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";
import {
  Badge, Button, Card, Dialog, DialogContent, EmptyState, Field, Input, PageHeader, Segmented, Select, Skeleton,
  Table, TBody, TD, TH, THead, TR,
} from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { fmtDate, fmtNum } from "@/lib/utils";
import { KIND_LABEL, pk, usePackages, type Hospital } from "./api";
import { OneTimeSecret, StatusBadge } from "./parts";

type StatusFilter = "all" | "active" | "suspended";

export default function HospitalsPage() {
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const navigate = useNavigate();
  const query = { q: q.trim() || undefined, status: status === "all" ? undefined : status };
  const { data, isLoading } = useQuery({
    queryKey: pk.hospitals(query),
    queryFn: () => api<Hospital[]>("/api/platform/hospitals", { query }),
  });
  const creating = params.get("new") === "1";
  const setCreating = (open: boolean) => {
    const next = new URLSearchParams(params);
    if (open) next.set("new", "1");
    else next.delete("new");
    setParams(next, { replace: true });
  };

  return (
    <div>
      <PageHeader eyebrow="MED-AI console" title="Hospitals" description="Each hospital, clinic or lab has its own patients, staff and settings. Nothing is shared between them."
        actions={<Button variant="strong" onClick={() => setCreating(true)}><Plus /> New hospital</Button>} />
      <div className="mb-[var(--gap)] flex flex-wrap items-center gap-2">
        <Input className="w-72" icon={<Search />} placeholder="Search name, code or city" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search hospitals" />
        <Segmented<StatusFilter> value={status} onChange={setStatus} options={[{ value: "all", label: "All" }, { value: "active", label: "Active" }, { value: "suspended", label: "Suspended" }]} />
      </div>
      <Card className="overflow-hidden">
        {isLoading ? <div className="space-y-2 p-5">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-10" />)}</div>
          : !data?.length ? (
            <EmptyState icon={<Building2 />} title={q || status !== "all" ? "No hospital matches" : "No hospitals yet"}
              action={<Button onClick={() => setCreating(true)}><Plus /> New hospital</Button>} />
          ) : (
            <Table>
              <THead><TR><TH>Hospital</TH><TH>Kind</TH><TH>Package</TH><TH className="text-right">Doctors</TH><TH className="text-right">Staff</TH><TH className="text-right">Patients</TH><TH>Since</TH><TH>Status</TH></TR></THead>
              <TBody>
                {data.map((h) => (
                  <TR key={h.id} data-clickable="true" onClick={() => navigate(`/platform/hospitals/${h.id}`)}>
                    <TD><div className="font-medium">{h.name}</div><div className="font-mono text-xs text-muted-foreground">{h.code}{h.city ? <span className="font-sans"> · {h.city}</span> : null}</div></TD>
                    <TD>{KIND_LABEL[h.kind] ?? h.kind}</TD>
                    <TD>{h.package ? <Badge tone="primary">{h.package.name}</Badge> : <Badge tone="outline">Licence</Badge>}</TD>
                    <TD className="text-right num">{h.usage.clinicians}</TD>
                    <TD className="text-right num">{h.usage.staff}</TD>
                    <TD className="text-right num">{fmtNum(h.usage.patients)}</TD>
                    <TD className="text-muted-foreground">{fmtDate(h.created_at)}</TD>
                    <TD><StatusBadge status={h.status} /></TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
      </Card>
      <NewHospitalDialog open={creating} onClose={() => setCreating(false)} />
    </div>
  );
}

const KIND_OPTIONS = Object.entries(KIND_LABEL).map(([value, label]) => ({ value, label }));
const NONE = "__none__";

function NewHospitalDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { data: packages } = usePackages();
  const blank = { name: "", code: "", kind: "clinic", package_id: NONE, admin_name: "", admin_email: "", city: "", contact_phone: "" };
  const [f, setF] = useState(blank);
  const [codeTouched, setCodeTouched] = useState(false);
  const [created, setCreated] = useState<{ id: string; email: string; password: string } | null>(null);
  useEffect(() => { if (open) { setF(blank); setCodeTouched(false); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k: keyof typeof blank) => (v: string) => setF((p) => {
    const next = { ...p, [k]: v };
    if (k === "name" && !codeTouched) next.code = suggestCode(v);
    return next;
  });
  const create = useMutation({
    mutationFn: () =>
      api<Hospital & { admin: { email: string; temporary_password: string } }>("/api/platform/hospitals", {
        method: "POST",
        body: { ...f, code: f.code.trim().toUpperCase(), package_id: f.package_id === NONE ? null : f.package_id, city: f.city || null, contact_phone: f.contact_phone || null },
      }),
    onSuccess: (h) => {
      qc.invalidateQueries({ queryKey: ["platform"] });
      toast.success(`${h.name} is ready`);
      onClose();
      setCreated({ id: h.id, email: h.admin.email, password: h.admin.temporary_password });
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Could not create the hospital"),
  });
  const ok = f.name.trim() && f.code.trim() && f.admin_name.trim() && f.admin_email.includes("@");
  const pkgOptions = [{ value: NONE, label: "No package (licence decides)" }, ...(packages ?? []).filter((p) => p.is_active).map((p) => ({ value: p.id, label: p.name }))];

  return (
    <>
      <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
        <DialogContent size="lg" title="New hospital" icon={<Building2 />} description="Creates an empty, separate hospital and its first administrator."
          footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={!ok} loading={create.isPending} onClick={() => create.mutate()}>Create hospital</Button></>}>
          <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); if (ok) create.mutate(); }}>
            <Field label="Name" required className="sm:col-span-2"><Input autoFocus value={f.name} onChange={(e) => set("name")(e.target.value)} placeholder="Sunrise Clinic" /></Field>
            <Field label="Code" required hint="Short and unique. Staff type it when one email is used at several hospitals.">
              <Input className="font-mono uppercase" value={f.code} maxLength={16} onChange={(e) => { setCodeTouched(true); set("code")(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, "")); }} />
            </Field>
            <Field label="Kind"><Select value={f.kind} onValueChange={set("kind")} options={KIND_OPTIONS} /></Field>
            <Field label="Package" className="sm:col-span-2" hint="Decides which modules the hospital can use and its limits. You can change it later.">
              <Select value={f.package_id} onValueChange={set("package_id")} options={pkgOptions} />
            </Field>
            <Field label="Administrator's name" required><Input value={f.admin_name} onChange={(e) => set("admin_name")(e.target.value)} /></Field>
            <Field label="Administrator's email" required><Input type="email" value={f.admin_email} onChange={(e) => set("admin_email")(e.target.value)} /></Field>
            <Field label="City"><Input value={f.city} onChange={(e) => set("city")(e.target.value)} /></Field>
            <Field label="Phone"><Input value={f.contact_phone} onChange={(e) => set("contact_phone")(e.target.value)} /></Field>
            <button type="submit" hidden />
          </form>
        </DialogContent>
      </Dialog>
      <OneTimeSecret open={!!created} title="Administrator's temporary password" who={created?.email ?? ""} secret={created?.password ?? ""}
        onClose={() => { const id = created?.id; setCreated(null); if (id) navigate(`/platform/hospitals/${id}`); }} />
    </>
  );
}

function suggestCode(name: string) {
  const words = name.toUpperCase().replace(/[^A-Z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
  if (!words.length) return "";
  const code = words.length === 1 ? words[0].slice(0, 8) : words.map((w) => w[0]).join("").slice(0, 8);
  return code.length >= 2 ? code : words[0].slice(0, 6);
}
