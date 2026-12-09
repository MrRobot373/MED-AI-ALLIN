import { useInfiniteQuery, useMutation, useQuery } from "@tanstack/react-query";
import { History, ShieldCheck, ShieldAlert } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { Badge, Button, Card, EmptyState, PageHeader, Select, Skeleton, Table, TBody, TD, TH, THead, TR } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { fmtDateTime } from "@/lib/utils";
import { pk, type Hospital, type PlatformAuditRow } from "./api";

const ALL = "__all__";
const ACTIONS = [
  { value: ALL, label: "All actions" },
  { value: "hospital.", label: "Hospitals" },
  { value: "package.", label: "Packages" },
  { value: "platform.", label: "Console sign-ins and team" },
];
const PAGE = 100;

export default function PlatformAuditPage() {
  const [hospital, setHospital] = useState(ALL);
  const [action, setAction] = useState(ALL);
  const { data: hospitals } = useQuery({ queryKey: pk.hospitals({}), queryFn: () => api<Hospital[]>("/api/platform/hospitals") });
  const filter = { hospital_id: hospital === ALL ? undefined : hospital, action: action === ALL ? undefined : action };
  const q = useInfiniteQuery({
    queryKey: pk.audit(filter),
    initialPageParam: undefined as number | undefined,
    queryFn: ({ pageParam }) => api<PlatformAuditRow[]>("/api/platform/audit", { query: { ...filter, limit: PAGE, before_id: pageParam } }),
    getNextPageParam: (last) => (last.length === PAGE ? last[last.length - 1].id : undefined),
  });
  const verify = useMutation({
    mutationFn: () => api<{ ok: boolean; checked: number; message: string }>("/api/platform/audit/verify"),
    onSuccess: (r) => (r.ok ? toast.success(r.message) : toast.error(r.message)),
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Could not verify"),
  });
  const names = Object.fromEntries((hospitals ?? []).map((h) => [h.id, h.name]));
  const rows = q.data?.pages.flat() ?? [];

  return (
    <div>
      <PageHeader eyebrow="MED-AI console" title="Activity" description="Everything done in the console. Each entry is chained to the one before it, so changes after the fact are detectable."
        actions={<Button variant="secondary" loading={verify.isPending} onClick={() => verify.mutate()}>
          {verify.data && !verify.data.ok ? <ShieldAlert /> : <ShieldCheck />} Verify the log
        </Button>} />
      <div className="mb-[var(--gap)] flex flex-wrap gap-2">
        <Select className="w-64" value={hospital} onValueChange={setHospital} ariaLabel="Hospital" options={[{ value: ALL, label: "All hospitals" }, ...(hospitals ?? []).map((h) => ({ value: h.id, label: h.name }))]} />
        <Select className="w-64" value={action} onValueChange={setAction} ariaLabel="Action" options={ACTIONS} />
      </div>
      <Card className="overflow-hidden">
        {q.isLoading ? <div className="space-y-2 p-5">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-8" />)}</div>
          : !rows.length ? <EmptyState icon={<History />} title="Nothing recorded" />
          : (
            <Table>
              <THead><TR><TH className="w-44">When</TH><TH>Who</TH><TH>What</TH><TH>Hospital</TH><TH>IP</TH></TR></THead>
              <TBody>
                {rows.map((r) => (
                  <TR key={r.id}>
                    <TD className="whitespace-nowrap text-muted-foreground num">{fmtDateTime(r.at)}</TD>
                    <TD className="whitespace-nowrap">{r.user_email ?? "system"}</TD>
                    <TD>
                      <div className="flex items-center gap-2">{r.summary}{r.outcome !== "success" && <Badge tone="danger">{r.outcome}</Badge>}</div>
                      <div className="font-mono text-[0.68rem] text-muted-foreground">{r.action}</div>
                    </TD>
                    <TD>{r.hospital_id ? (names[r.hospital_id] ? <Link className="hover:underline" to={`/platform/hospitals/${r.hospital_id}`}>{names[r.hospital_id]}</Link> : <span className="text-muted-foreground">Deleted</span>) : "—"}</TD>
                    <TD className="font-mono text-xs text-muted-foreground">{r.ip ?? ""}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
      </Card>
      {q.hasNextPage && <div className="mt-4 flex justify-center"><Button variant="secondary" loading={q.isFetchingNextPage} onClick={() => q.fetchNextPage()}>Load older</Button></div>}
    </div>
  );
}
