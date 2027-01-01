import { useQuery, useQueryClient } from "@tanstack/react-query";
import { isAdmin } from "@/lib/roles";
import { AlertTriangle, Bookmark, ChevronDown, Download, MessageSquareWarning, ScrollText, Search, Settings2, ShieldCheck, ThumbsDown, ThumbsUp, X } from "lucide-react";
import { Fragment, useEffect, useState } from "react";
import { Navigate, useSearchParams } from "react-router";
import { toast } from "sonner";
import { useMe } from "@/api/hooks";
import type { Department } from "@/api/types";
import { Badge, Button, Card, Dialog, DialogContent, EmptyState, Field, Input, PageHeader, Select, Skeleton, Table, TBody, TD, TH, THead, TR, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { cn, fmtDateTime, fmtRelative } from "@/lib/utils";

interface Filters { q?: string; action?: string; user_email?: string; outcome?: string; department_id?: string; patient_id?: string; since?: string; until?: string }
interface Alert { kind: string; severity: "high" | "medium"; title: string; who: string; count: number; last_at: string; filter: Filters }
interface View { name: string; filters: Filters }
const clean = (f: Filters) => Object.fromEntries(Object.entries(f).filter(([, v]) => v)) as Filters;

interface AuditRow { id: number; at: string; user_email: string | null; action: string; entity_type: string | null; entity_id: string | null; patient_id: string | null; summary: string; details: Record<string, any>; ip: string | null; outcome: string }

const ACTION_TONE = (a: string) => (a.startsWith("auth") ? "info" : a.startsWith("ai") ? "primary" : a.startsWith("settings") || a.startsWith("user") ? "warning" : a.includes("delete") ? "danger" : "neutral") as any;

function AuditLog() {
  const qc = useQueryClient();
  const [search] = useSearchParams();
  const [f, setF] = useState<Filters>(() => clean({ patient_id: search.get("patient") ?? undefined }));
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<number | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  const set = (k: keyof Filters, v: string | undefined) => { setF((x) => clean({ ...x, [k]: v === "all" ? undefined : v })); setPage(1); };
  const q = f.q ?? "", action = f.action ?? "all", user = f.user_email ?? "all", outcome = f.outcome ?? "all";
  const params = clean({ ...f, since: f.since ? `${f.since}T00:00:00` : undefined, until: f.until ? `${f.until}T23:59:59` : undefined });
  const { data: departments } = useQuery({ queryKey: ["departments", "all"], queryFn: () => api<Department[]>("/api/departments?include_inactive=true") });
  const { data: views } = useQuery({ queryKey: ["audit-views"], queryFn: () => api<View[]>("/api/audit/views") });
  const { data: alerts } = useQuery({ queryKey: ["audit-alerts"], queryFn: () => api<Alert[]>("/api/audit/alerts") });
  const saveViews = async (next: View[], msg: string) => {
    try { qc.setQueryData(["audit-views"], await api<View[]>("/api/audit/views", { method: "PUT", body: next })); toast.success(msg); }
    catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not save"); }
  };
  const { data, isLoading } = useQuery({ queryKey: ["audit", params, page], queryFn: () => api<{ total: number; items: AuditRow[] }>("/api/audit", { query: { ...params, page, page_size: 50 } }) });
  const { data: facets } = useQuery({ queryKey: ["audit-facets"], queryFn: () => api<{ actions: string[]; users: string[] }>("/api/audit/facets") });
  const groups = Array.from(new Set((facets?.actions ?? []).map((a) => a.split(".")[0])));
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / 50));
  const exportUrl = `/api/audit/export.csv?${new URLSearchParams(Object.entries(params) as [string, string][]).toString()}`;

  return (
    <div className="space-y-[var(--gap)]">
      {!!alerts?.length && (
        <Card className="overflow-hidden" data-testid="audit-alerts">
          <div className="flex items-center gap-2 border-b px-4 py-3 text-sm font-semibold"><AlertTriangle className="size-4 text-warning" /> Needs a look <span className="text-xs font-normal text-muted-foreground">last 7 days</span></div>
          <ul className="divide-y">
            {alerts.map((a, i) => (
              <li key={i} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                <Badge tone={a.severity === "high" ? "danger" : "warning"}>{a.severity === "high" ? "High" : "Check"}</Badge>
                <span className="min-w-0 flex-1 truncate">{a.title}</span>
                <span className="text-xs text-muted-foreground">{fmtRelative(a.last_at)}</span>
                <Button size="xs" variant="secondary" onClick={() => { setF(clean(a.filter)); setPage(1); }}>Show</Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
        <Input icon={<Search />} placeholder="Search summary or user…" value={q} onChange={(e) => set("q", e.target.value)} className="max-w-xs" />
        <Select size="sm" className="w-40" value={action} onValueChange={(v) => set("action", v)} options={[{ value: "all", label: "All actions" }, ...groups.map((g) => ({ value: g, label: g })), ...(action !== "all" && !groups.includes(action) ? [{ value: action, label: action }] : [])]} />
        <Select size="sm" className="w-52" value={user} onValueChange={(v) => set("user_email", v)} options={[{ value: "all", label: "All users" }, ...(facets?.users ?? []).map((u) => ({ value: u, label: u })), ...(user !== "all" && !facets?.users.includes(user) ? [{ value: user, label: user }] : [])]} />
        <Select size="sm" className="w-44" ariaLabel="Department" value={f.department_id ?? "all"} onValueChange={(v) => set("department_id", v)} options={[{ value: "all", label: "All departments" }, ...(departments ?? []).map((d) => ({ value: d.id, label: d.name }))]} />
        <Select size="sm" className="w-36" value={outcome} onValueChange={(v) => set("outcome", v)} options={[{ value: "all", label: "Any outcome" }, { value: "success", label: "Success" }, { value: "failure", label: "Failure" }]} />
        <Input type="date" aria-label="From" value={f.since ?? ""} onChange={(e) => set("since", e.target.value)} className="w-36" />
        <Input type="date" aria-label="To" value={f.until ?? ""} onChange={(e) => set("until", e.target.value)} className="w-36" />
        <div className="ml-auto flex items-center gap-2">
          {!!views?.length && <Select size="sm" className="w-44" value="" placeholder="Saved views" ariaLabel="Saved views" onValueChange={(v) => { const view = views.find((x) => x.name === v); if (view) { setF(clean(view.filters)); setPage(1); } }} options={views.map((v) => ({ value: v.name, label: v.name }))} />}
          <Button size="sm" variant="ghost" disabled={!Object.keys(f).length} onClick={() => setNaming("")}><Bookmark /> Save view</Button>
          <Button size="sm" variant="secondary" asChild><a href={exportUrl}><Download /> Export CSV</a></Button>
        </div>
      </div>
      {(f.patient_id || Object.keys(f).length > 0) && (
        <div className="flex flex-wrap items-center gap-1.5 border-b bg-subtle px-4 py-2 text-xs">
          {Object.entries(f).map(([k, v]) => <Badge key={k} tone="outline">{k.replace("_id", "").replace("_", " ")}: {k === "department_id" ? departments?.find((d) => d.id === v)?.name ?? v : v}</Badge>)}
          <button className="ml-1 inline-flex items-center gap-1 text-muted-foreground hover:text-foreground" onClick={() => { setF({}); setPage(1); }}><X className="size-3" /> Clear</button>
          {views?.some((v) => JSON.stringify(v.filters) === JSON.stringify(f)) && <button className="ml-auto text-muted-foreground hover:text-danger" onClick={() => saveViews(views.filter((v) => JSON.stringify(v.filters) !== JSON.stringify(f)), "View removed")}>Remove saved view</button>}
        </div>
      )}
      {isLoading ? <div className="space-y-2 p-4">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-8" />)}</div> : !data?.items.length ? <EmptyState icon={<ScrollText />} title="No matching events" /> : (
        <Table>
          <THead><TR><TH>Time</TH><TH>User</TH><TH>Action</TH><TH>Summary</TH><TH><span className="sr-only">Actions</span></TH></TR></THead>
          <TBody>
            {data.items.map((r) => (
              <Fragment key={r.id}>
                <TR data-clickable="true" onClick={() => setOpen(open === r.id ? null : r.id)}>
                  <TD className="whitespace-nowrap text-xs text-muted-foreground" title={fmtDateTime(r.at)}>{fmtRelative(r.at)}</TD>
                  <TD className="whitespace-nowrap text-[0.8rem]">{r.user_email ?? <span className="text-muted-foreground">anonymous</span>}</TD>
                  <TD><Badge tone={ACTION_TONE(r.action)} square className="font-mono">{r.action}</Badge>{r.outcome === "failure" && <Badge tone="danger" className="ml-1">failed</Badge>}</TD>
                  <TD className="max-w-xl truncate text-[0.82rem]">{r.summary}</TD>
                  <TD className="text-right"><ChevronDown className={cn("inline size-4 text-muted-foreground transition-transform", open === r.id && "rotate-180")} /></TD>
                </TR>
                {open === r.id && (
                  <tr className="border-b bg-subtle"><td colSpan={5} className="px-4 py-3 text-xs">
                    <div className="grid gap-x-6 gap-y-1 sm:grid-cols-3">
                      <div><span className="text-muted-foreground">Exact time:</span> {fmtDateTime(r.at)}</div>
                      <div><span className="text-muted-foreground">Entity:</span> {r.entity_type ?? "—"} {r.entity_id && <code className="text-[0.74rem]">{r.entity_id}</code>}</div>
                      <div><span className="text-muted-foreground">IP:</span> {r.ip ?? "—"}</div>
                    </div>
                    {Object.keys(r.details ?? {}).length > 0 && <pre className="mt-2 overflow-x-auto rounded-md bg-card p-2 font-mono text-[0.74rem]">{JSON.stringify(r.details, null, 2)}</pre>}
                  </td></tr>
                )}
              </Fragment>
            ))}
          </TBody>
        </Table>
      )}
      <div className="flex items-center justify-between border-t px-4 py-2.5 text-xs text-muted-foreground">
        <span>{data?.total ?? 0} events</span>
        <div className="flex items-center gap-2"><Button size="xs" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button><span>Page {page} of {pages}</span><Button size="xs" variant="secondary" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Next</Button></div>
      </div>
    </Card>
      <Dialog open={naming !== null} onOpenChange={(o) => !o && setNaming(null)}>
        <DialogContent size="sm" title="Save this view" description="Keep these filters to open them again in one click." footer={<><Button variant="secondary" onClick={() => setNaming(null)}>Cancel</Button><Button disabled={!naming?.trim()} onClick={async () => { await saveViews([...(views ?? []).filter((v) => v.name !== naming!.trim()), { name: naming!.trim(), filters: f }], "View saved"); setNaming(null); }}>Save</Button></>}>
          <Field label="Name"><Input autoFocus value={naming ?? ""} onChange={(e) => setNaming(e.target.value)} placeholder="e.g. Radiology desk, failed sign-ins" /></Field>
        </DialogContent>
      </Dialog>
    </div>
  );
}

interface AuditSettings { retention_days: number | null; after_hours_start: string; after_hours_end: string; failed_signin_threshold: number; min_retention_days: number }

/** Integrity (verify, anchor) and the hospital's log settings: retention, working hours, alert threshold. */
function LogSettings() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["audit-settings"], queryFn: () => api<AuditSettings>("/api/audit/settings") });
  const [draft, setDraft] = useState<AuditSettings | null>(null);
  const [check, setCheck] = useState<{ ok: boolean; message: string } | null>(null);
  const [anchorLine, setAnchorLine] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (data) setDraft(data); }, [data]);
  if (!draft) return <Skeleton className="h-64" />;
  const save = async () => {
    setBusy(true);
    try {
      const { min_retention_days: _min, ...body } = draft;
      qc.setQueryData(["audit-settings"], await api<AuditSettings>("/api/audit/settings", { method: "PUT", body }));
      qc.invalidateQueries({ queryKey: ["audit-alerts"] });
      toast.success("Log settings saved");
    } catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not save"); } finally { setBusy(false); }
  };
  const verify = async () => setCheck(await api<{ ok: boolean; message: string }>("/api/audit/verify", { query: anchorLine.trim() ? { anchor: anchorLine.trim() } : {} }));
  const takeAnchor = async () => { const a = await api<{ line: string | null }>("/api/audit/anchor"); if (a.line) { setAnchorLine(a.line); await navigator.clipboard?.writeText(a.line).catch(() => undefined); toast.success("Anchor copied. Keep it somewhere outside MED-AI."); } };
  return (
    <div className="grid gap-[var(--gap)] lg:grid-cols-2">
      <Card className="card-pad space-y-4">
        <div><h2 className="flex items-center gap-2 text-[0.95rem] font-semibold"><ShieldCheck className="size-4 text-primary" /> Integrity</h2><p className="text-[0.8rem] text-muted-foreground">Every entry is chained to the previous one with a secret key, so a changed or removed entry is detected. An anchor kept outside MED-AI (printed or e-mailed) also proves nothing was cut off.</p></div>
        <Field label="Anchor to check (optional)"><Input value={anchorLine} onChange={(e) => setAnchorLine(e.target.value)} placeholder="entry:hash" className="font-mono text-xs" /></Field>
        <div className="flex flex-wrap gap-2"><Button size="sm" onClick={verify}><ShieldCheck /> Verify the log</Button><Button size="sm" variant="secondary" onClick={takeAnchor}>Take an anchor</Button></div>
        {check && <p data-testid="verify-result" className={cn("rounded-md px-3 py-2 text-sm", check.ok ? "bg-success-soft text-success-foreground" : "bg-danger-soft text-danger-foreground")}>{check.message}</p>}
      </Card>
      <Card className="card-pad space-y-4">
        <div><h2 className="flex items-center gap-2 text-[0.95rem] font-semibold"><Settings2 className="size-4 text-primary" /> Settings</h2><p className="text-[0.8rem] text-muted-foreground">How long entries are kept and what counts as unusual.</p></div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Keep entries for" hint={`Days; at least ${draft.min_retention_days}. Empty keeps everything.`}><Input type="number" min={draft.min_retention_days} value={draft.retention_days ?? ""} onChange={(e) => setDraft({ ...draft, retention_days: e.target.value ? Number(e.target.value) : null })} placeholder="Keep everything" /></Field>
          <Field label="Alert after failed sign-ins" hint="For one account within a day"><Input type="number" min={2} max={100} value={draft.failed_signin_threshold} onChange={(e) => setDraft({ ...draft, failed_signin_threshold: Number(e.target.value) })} /></Field>
          <Field label="After hours from"><Input type="time" value={draft.after_hours_start} onChange={(e) => setDraft({ ...draft, after_hours_start: e.target.value })} /></Field>
          <Field label="After hours until"><Input type="time" value={draft.after_hours_end} onChange={(e) => setDraft({ ...draft, after_hours_end: e.target.value })} /></Field>
        </div>
        <div className="flex justify-end"><Button size="sm" loading={busy} onClick={save}>Save settings</Button></div>
      </Card>
    </div>
  );
}

function Feedback() {
  const { data, isLoading } = useQuery({ queryKey: ["feedback"], queryFn: () => api<{ summary: { up: number; down: number }; items: any[] }>("/api/audit/feedback") });
  if (isLoading) return <Skeleton className="h-64" />;
  return (
    <div className="space-y-4">
      <div className="grid gap-[var(--gap)] sm:grid-cols-3">
        <Card className="card-pad"><div className="text-xs text-muted-foreground">Helpful</div><div className="mt-1 flex items-center gap-2 text-2xl font-semibold num"><ThumbsUp className="size-5 text-success" /> {data?.summary.up ?? 0}</div></Card>
        <Card className="card-pad"><div className="text-xs text-muted-foreground">Not helpful</div><div className="mt-1 flex items-center gap-2 text-2xl font-semibold num"><ThumbsDown className="size-5 text-danger" /> {data?.summary.down ?? 0}</div></Card>
        <Card className="card-pad"><div className="text-xs text-muted-foreground">Satisfaction</div><div className="mt-1 text-2xl font-semibold num">{data && data.summary.up + data.summary.down ? `${Math.round((100 * data.summary.up) / (data.summary.up + data.summary.down))}%` : "—"}</div></Card>
      </div>
      <Card className="divide-y">
        {!data?.items.length ? <EmptyState icon={<MessageSquareWarning />} title="No feedback yet" description="Clinicians can rate answers with thumbs up/down in the assistant." /> : data.items.map((f) => (
          <div key={f.id} className="flex gap-3 px-5 py-3">
            {f.rating === "up" ? <ThumbsUp className="mt-0.5 size-4 shrink-0 text-success" /> : <ThumbsDown className="mt-0.5 size-4 shrink-0 text-danger" />}
            <div className="min-w-0 flex-1"><p className="line-clamp-2 text-sm">{f.content}</p>{f.note && <p className="mt-1 text-xs italic text-muted-foreground">“{f.note}”</p>}<div className="mt-1 text-xs text-muted-foreground">{f.model} · {fmtRelative(f.at)}</div></div>
          </div>
        ))}
      </Card>
    </div>
  );
}

export default function AuditPage() {
  const { data: me } = useMe();
  if (me && !isAdmin(me)) return <Navigate to="/" state={{ denied: "the audit log" }} replace />;
  return (
    <div>
      <PageHeader title="Audit log" description="A complete trail of sign-ins, chart access, AI usage, document handling and configuration changes." />
      <Tabs defaultValue="log">
        <TabsList className="mb-4"><TabsTrigger value="log"><ScrollText /> Events</TabsTrigger><TabsTrigger value="settings"><ShieldCheck /> Integrity &amp; settings</TabsTrigger><TabsTrigger value="feedback"><MessageSquareWarning /> Answer feedback</TabsTrigger></TabsList>
        <TabsContent value="log"><AuditLog /></TabsContent>
        <TabsContent value="settings"><LogSettings /></TabsContent>
        <TabsContent value="feedback"><Feedback /></TabsContent>
      </Tabs>
    </div>
  );
}
