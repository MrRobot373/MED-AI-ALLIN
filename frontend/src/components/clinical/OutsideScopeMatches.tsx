import { useQueryClient } from "@tanstack/react-query";
import { CalendarPlus, SearchCheck } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import type { PatientListItem } from "@/api/types";
import { Avatar, Button, Card } from "@/components/ui";
import { api, ApiError } from "@/lib/api";

/** Patients found by their exact MRN or phone number who are not (yet) the person's own patients (M2.2).
 * They can only be booked: booking links them to the person's doctor or department, and then they open normally. */
export function OutsideScopeMatches({ items }: { items: PatientListItem[] }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  if (!items.length) return null;
  const book = async (p: PatientListItem) => {
    setBusy(p.id);
    try {
      await api("/api/appointments", { method: "POST", body: { patient_id: p.id } });
      toast.success(`${p.full_name} booked for today`);
      qc.invalidateQueries({ queryKey: ["patients"] });
      qc.invalidateQueries({ queryKey: ["today"] });
    } catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not book"); } finally { setBusy(null); }
  };
  return (
    <Card className="mt-[var(--gap)] overflow-hidden" data-testid="outside-scope">
      <div className="flex items-center gap-2 border-b px-[var(--card-pad)] py-3 text-sm">
        <SearchCheck className="size-4 text-primary" />
        <span className="font-medium">Found by exact MRN or phone</span>
        <span className="text-xs text-muted-foreground">Not on your list yet. Book them to see their chart.</span>
      </div>
      <ul className="divide-y">
        {items.map((p) => (
          <li key={p.id} className="flex items-center gap-3 px-[var(--card-pad)] py-2.5">
            <Avatar name={p.full_name} size="sm" />
            <div className="min-w-0 flex-1"><div className="truncate text-sm font-medium">{p.full_name}</div><div className="text-xs text-muted-foreground">{p.mrn}{p.age != null ? ` · ${p.age} y` : ""}{p.phone ? ` · ${p.phone}` : ""}</div></div>
            <Button size="sm" variant="secondary" loading={busy === p.id} onClick={() => book(p)}><CalendarPlus /> Book for today</Button>
          </li>
        ))}
      </ul>
    </Card>
  );
}
