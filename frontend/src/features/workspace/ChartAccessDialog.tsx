import { useQuery } from "@tanstack/react-query";
import { Eye } from "lucide-react";
import { Link } from "react-router";
import { Avatar, Badge, Dialog, DialogContent, Skeleton, Table, TBody, TD, TH, THead, TR } from "@/components/ui";
import { api } from "@/lib/api";
import { fmtDateTime, fmtRelative } from "@/lib/utils";

interface Access { user_id: string | null; user_email: string | null; full_name: string | null; role: string | null; views: number; changes: number; first_at: string; last_at: string; is_support?: boolean }

/** Who opened or changed this chart (administrators, M2.6). Checking it is itself logged. */
export function ChartAccessDialog({ patientId, open, onOpenChange }: { patientId: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { data, isLoading } = useQuery({ queryKey: ["chart-access", patientId], queryFn: () => api<Access[]>(`/api/audit/patients/${patientId}/access`), enabled: open, staleTime: 0 });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg" icon={<Eye />} title="Who opened this chart" description="Everyone who viewed or changed it, from the audit log. Checking this is recorded too.">
        {isLoading ? <Skeleton className="h-40" /> : !data?.length ? <p className="text-sm text-muted-foreground">Nobody yet.</p> : (
          <div className="max-h-[55vh] overflow-y-auto rounded-lg border">
            <Table>
              <THead><TR><TH>Person</TH><TH className="text-right">Views</TH><TH className="text-right">Changes</TH><TH>Last</TH></TR></THead>
              <TBody>
                {data.map((p) => (
                  <TR key={p.user_id ?? p.user_email ?? "system"}>
                    <TD><div className="flex items-center gap-2.5"><Avatar name={p.full_name ?? p.user_email ?? "?"} size="xs" /><div><div className="text-sm font-medium">{p.full_name ?? p.user_email ?? "System"}{p.is_support && <Badge tone="warning" className="ml-1.5">MED-AI support</Badge>}</div><div className="text-xs text-muted-foreground">{[p.role, p.user_email].filter(Boolean).join(" · ")}</div></div></div></TD>
                    <TD className="num text-right">{p.views}</TD>
                    <TD className="num text-right">{p.changes}</TD>
                    <TD className="whitespace-nowrap text-xs text-muted-foreground" title={fmtDateTime(p.last_at)}>{fmtRelative(p.last_at)}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </div>
        )}
        <Link to={`/audit?patient=${patientId}`} className="mt-3 inline-block text-xs text-primary hover:underline">See every entry in the audit log</Link>
      </DialogContent>
    </Dialog>
  );
}
