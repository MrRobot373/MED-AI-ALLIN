import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, Plus, Router } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  Badge, Button, Card, CardHeader, Dialog, DialogContent, EmptyState, Field, Input, PageHeader, Skeleton, Switch,
  Table, TBody, TD, TH, THead, TR,
} from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { fmtNum, fmtRelative } from "@/lib/utils";
import { OneTimeSecret } from "./parts";

interface GatewayKey {
  id: string; name: string; hint: string; hospital_id: string | null; is_active: boolean;
  monthly_token_limit: number | null; requests_per_minute: number; tokens_this_month: number;
  last_used_at: string | null; created_at: string;
}
interface UsageRow { key_id: string; day: string; requests: number; errors: number; prompt_tokens: number; completion_tokens: number }
interface Overview { configured: boolean; endpoint: string; keys: GatewayKey[]; usage: UsageRow[] }

const KEY = ["platform", "gateway"] as const;

/** D2: the provider's AI gateway — keys for site installs and hosted hospitals, their limits and what they used. */
export default function GatewayPage() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: KEY, queryFn: () => api<Overview>("/api/platform/gateway") });
  const [adding, setAdding] = useState(false);
  const [secret, setSecret] = useState<{ name: string; key: string } | null>(null);
  const patch = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) => api<GatewayKey>(`/api/platform/gateway/keys/${id}`, { method: "PATCH", body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Could not change the key"),
  });
  const totals = useMemo(() => {
    const t: Record<string, { requests: number; errors: number; tokens: number }> = {};
    for (const u of data?.usage ?? []) {
      const r = (t[u.key_id] ??= { requests: 0, errors: 0, tokens: 0 });
      r.requests += u.requests; r.errors += u.errors; r.tokens += u.prompt_tokens + u.completion_tokens;
    }
    return t;
  }, [data]);
  const endpoint = `${window.location.origin}${data?.endpoint ?? "/gateway/v1"}`;

  return (
    <div>
      <PageHeader eyebrow="MED-AI console" title="AI gateway"
        description="One OpenAI-compatible address in front of your models. Site installs and hosted hospitals use it with a key; it masks phone numbers, e-mails and ID numbers, and counts use per key."
        actions={<Button variant="strong" onClick={() => setAdding(true)}><Plus /> New key</Button>} />
      <Card className="mb-[var(--gap)]">
        <CardHeader title="Address" icon={<Router />} actions={data && (data.configured ? <Badge tone="success">Model server set</Badge> : <Badge tone="warning">GATEWAY_UPSTREAM_URL not set</Badge>)} />
        <div className="card-pad pt-0 text-sm">
          <code className="rounded bg-muted px-2 py-1 font-mono text-[0.8rem]">{endpoint}</code>
          <p className="mt-2 text-muted-foreground">In the hospital's Settings → AI models: provider "OpenAI-compatible", this address, the key as API key, and "De-identify what is sent" on.</p>
        </div>
      </Card>
      <Card className="overflow-hidden">
        {isLoading ? <div className="space-y-2 p-5">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-10" />)}</div>
          : !data?.keys.length ? <EmptyState icon={<KeyRound />} title="No keys yet" description="Issue one per customer installation or hosted hospital." />
          : (
            <Table>
              <THead><TR><TH>Key</TH><TH>This month</TH><TH>Last 31 days</TH><TH>Limits</TH><TH>Last used</TH><TH className="text-right">On</TH></TR></THead>
              <TBody>
                {data.keys.map((k) => {
                  const t = totals[k.id];
                  const near = k.monthly_token_limit != null && k.tokens_this_month >= 0.8 * k.monthly_token_limit;
                  return (
                    <TR key={k.id}>
                      <TD><div className="font-medium">{k.name}</div><div className="font-mono text-xs text-muted-foreground">mgw_{k.hint}</div></TD>
                      <TD>{fmtNum(k.tokens_this_month)} tokens{near && <Badge tone="warning" className="ml-2">near limit</Badge>}</TD>
                      <TD className="text-muted-foreground">{t ? `${fmtNum(t.requests)} requests · ${fmtNum(t.tokens)} tokens${t.errors ? ` · ${t.errors} failed` : ""}` : "—"}</TD>
                      <TD className="text-muted-foreground">{k.requests_per_minute}/min · {k.monthly_token_limit ? `${fmtNum(k.monthly_token_limit)} tokens/month` : "no monthly limit"}</TD>
                      <TD className="text-muted-foreground">{k.last_used_at ? fmtRelative(k.last_used_at) : "Never"}</TD>
                      <TD className="text-right"><Switch aria-label={`${k.name} on`} checked={k.is_active} disabled={patch.isPending} onCheckedChange={(v) => patch.mutate({ id: k.id, body: { is_active: v } })} /></TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          )}
      </Card>
      <NewKey open={adding} onClose={() => setAdding(false)} onCreated={(s) => { setAdding(false); setSecret(s); }} />
      <OneTimeSecret open={!!secret} title="Gateway key" who={secret?.name ?? ""} secret={secret?.key ?? ""} onClose={() => setSecret(null)} />
    </div>
  );
}

function NewKey({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (s: { name: string; key: string }) => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [rpm, setRpm] = useState("60");
  const [limit, setLimit] = useState("");
  useEffect(() => { if (open) { setName(""); setRpm("60"); setLimit(""); } }, [open]);
  const go = useMutation({
    mutationFn: () => api<GatewayKey & { key: string }>("/api/platform/gateway/keys", {
      method: "POST", body: { name, requests_per_minute: Number(rpm) || 60, monthly_token_limit: limit ? Number(limit) : null },
    }),
    onSuccess: (k) => { qc.invalidateQueries({ queryKey: KEY }); onCreated({ name: k.name, key: k.key }); },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Could not issue the key"),
  });
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm" title="New gateway key" icon={<KeyRound />} description="The key is shown once. Give it to the customer's administrator, not by e-mail in plain text."
        footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={name.trim().length < 2} loading={go.isPending} onClick={() => go.mutate()}>Issue key</Button></>}>
        <div className="space-y-4">
          <Field label="Whose key" hint="e.g. City Hospital (on-site)"><Input autoFocus value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Requests per minute"><Input inputMode="numeric" value={rpm} onChange={(e) => setRpm(e.target.value.replace(/\D/g, ""))} /></Field>
          <Field label="Tokens per month" hint="Blank: no limit. Requests stop for the rest of the month when it is reached."><Input inputMode="numeric" value={limit} onChange={(e) => setLimit(e.target.value.replace(/\D/g, ""))} /></Field>
        </div>
      </DialogContent>
    </Dialog>
  );
}
