import { Check, Copy, KeyRound } from "lucide-react";
import { useState } from "react";
import { Badge, Button, Dialog, DialogContent } from "@/components/ui";
import { cn } from "@/lib/utils";
import { LIMIT_LABEL, type Hospital, type LimitStatus } from "./api";

export function StatusBadge({ status }: { status: Hospital["status"] }) {
  const tone = status === "active" ? "success" : status === "suspended" ? "danger" : "neutral";
  return <Badge tone={tone}>{status === "active" ? "Active" : status === "suspended" ? "Suspended" : "Archived"}</Badge>;
}

/** One limit of a package against what the hospital uses. */
export function LimitMeter({ l, compact }: { l: LimitStatus; compact?: boolean }) {
  const pct = l.limit > 0 ? Math.min(100, Math.round((100 * l.used) / l.limit)) : l.used > 0 ? 100 : 0;
  const tone = l.over ? "bg-danger" : l.near ? "bg-warning" : "bg-primary";
  return (
    <div className={cn("min-w-0", compact ? "space-y-1" : "space-y-1.5")}>
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="truncate text-muted-foreground">{LIMIT_LABEL[l.key] ?? l.key}</span>
        <span className={cn("num font-medium", l.over && "text-danger")}>{l.used} / {l.limit}</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className={cn("h-full rounded-full", tone)} style={{ width: `${pct}%` }} /></div>
    </div>
  );
}

export function StatTile({ label, value, hint }: { label: string; value: number | string; hint?: string }) {
  return (
    <div className="glass rounded-2xl border border-white/70 p-4 shadow-card dark:border-white/[0.06]">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 text-2xl font-semibold tracking-tight num">{value}</div>
      {hint && <div className="mt-0.5 text-[0.74rem] text-muted-foreground">{hint}</div>}
    </div>
  );
}

/** Shows a password exactly once, with a copy button. */
export function OneTimeSecret({ open, onClose, title, who, secret }: { open: boolean; onClose: () => void; title: string; who: string; secret: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard?.writeText(secret).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm" title={title} icon={<KeyRound />} description="Shown only now. Hand it over securely; the person must choose their own password when they first sign in."
        footer={<Button onClick={onClose}>Done</Button>}>
        <div className="space-y-3 text-sm">
          <div><span className="text-muted-foreground">Account:</span> <span className="font-medium">{who}</span></div>
          <div className="flex items-center gap-2">
            <code className="flex-1 break-all rounded-md border bg-subtle px-3 py-2 font-mono text-sm" data-testid="one-time-secret">{secret}</code>
            <Button size="sm" variant="secondary" onClick={copy} aria-label="Copy">{copied ? <Check /> : <Copy />}</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
