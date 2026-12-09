import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, UserPlus, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  Avatar, Badge, Button, Card, Dialog, DialogContent, EmptyState, Field, Input, PageHeader, Skeleton, Switch,
  Table, TBody, TD, TH, THead, TR,
} from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { fmtRelative } from "@/lib/utils";
import { pk, usePlatformMe, type PlatformMe } from "./api";
import { OneTimeSecret } from "./parts";

type Member = PlatformMe & { is_active: boolean };

export default function TeamPage() {
  const qc = useQueryClient();
  const { data: me } = usePlatformMe();
  const { data, isLoading } = useQuery({ queryKey: pk.users, queryFn: () => api<Member[]>("/api/platform/users") });
  const [adding, setAdding] = useState(false);
  const [secret, setSecret] = useState<{ email: string; password: string } | null>(null);
  const setActive = useMutation({
    mutationFn: ({ id, is_active }: { id: string; is_active: boolean }) => api<Member>(`/api/platform/users/${id}`, { method: "PATCH", body: { is_active } }),
    onSuccess: (u) => { qc.invalidateQueries({ queryKey: pk.users }); toast.success(u.is_active ? `${u.full_name} can sign in again` : `${u.full_name} can no longer sign in`); },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Could not change the account"),
  });

  return (
    <div>
      <PageHeader eyebrow="MED-AI console" title="Team" description="People at your organisation who can use this console. They manage every hospital, so keep the list short."
        actions={<Button variant="strong" onClick={() => setAdding(true)}><UserPlus /> Add person</Button>} />
      <Card className="overflow-hidden">
        {isLoading ? <div className="space-y-2 p-5">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-10" />)}</div>
          : !data?.length ? <EmptyState icon={<Users />} title="No one yet" />
          : (
            <Table>
              <THead><TR><TH>Person</TH><TH>Two-step sign-in</TH><TH>Last sign-in</TH><TH className="text-right">Can sign in</TH></TR></THead>
              <TBody>
                {data.map((u) => (
                  <TR key={u.id}>
                    <TD>
                      <div className="flex items-center gap-3">
                        <Avatar name={u.full_name} size="sm" />
                        <div className="min-w-0"><div className="font-medium">{u.full_name}{u.id === me?.id && <span className="ml-1.5 text-xs text-muted-foreground">(you)</span>}</div><div className="text-xs text-muted-foreground">{u.email}</div></div>
                      </div>
                    </TD>
                    <TD>{u.mfa_enabled ? <Badge tone="success">On</Badge> : u.must_change_password ? <Badge tone="warning">Not signed in yet</Badge> : <Badge>Off</Badge>}</TD>
                    <TD className="text-muted-foreground">{u.last_login_at ? fmtRelative(u.last_login_at) : "Never"}</TD>
                    <TD className="text-right">
                      <Switch aria-label={`${u.full_name} can sign in`} checked={u.is_active} disabled={u.id === me?.id || setActive.isPending} onCheckedChange={(v) => setActive.mutate({ id: u.id, is_active: v })} />
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
      </Card>
      <AddDialog open={adding} onClose={() => setAdding(false)} onCreated={(s) => { setAdding(false); setSecret(s); }} />
      <OneTimeSecret open={!!secret} title="Temporary password" who={secret?.email ?? ""} secret={secret?.password ?? ""} onClose={() => setSecret(null)} />
    </div>
  );
}

function AddDialog({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (s: { email: string; password: string }) => void }) {
  const qc = useQueryClient();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  useEffect(() => { if (open) { setEmail(""); setName(""); } }, [open]);
  const go = useMutation({
    mutationFn: () => api<Member & { temporary_password: string }>("/api/platform/users", { method: "POST", body: { email, full_name: name } }),
    onSuccess: (u) => { qc.invalidateQueries({ queryKey: pk.users }); onCreated({ email: u.email, password: u.temporary_password }); },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Could not add the person"),
  });
  const ok = name.trim() && email.includes("@");
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm" title="Add a person to the console" icon={<Plus />} description="They choose their own password and set up two-step sign-in the first time."
        footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={!ok} loading={go.isPending} onClick={() => go.mutate()}>Add</Button></>}>
        <div className="space-y-4">
          <Field label="Name"><Input autoFocus value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Email"><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        </div>
      </DialogContent>
    </Dialog>
  );
}
