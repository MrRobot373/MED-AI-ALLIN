import { LifeBuoy } from "lucide-react";
import { useEffect, useState } from "react";
import { fmtDateTime } from "@/lib/utils";

/** Always visible while MED-AI support works inside a hospital, so nobody mistakes it for a staff account. */
export function SupportBanner({ until }: { until: string | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const left = until ? Math.max(0, Math.round((new Date(until).getTime() - now) / 60_000)) : null;
  return (
    <div role="status" className="no-print mb-3 flex items-center gap-2 rounded-lg border border-info/40 bg-info/10 px-3 py-2 text-sm">
      <LifeBuoy className="size-4 shrink-0 text-info" />
      <span><span className="font-medium">MED-AI support session.</span> Everything done here is recorded in this hospital's audit log.</span>
      {until && <span className="ml-auto whitespace-nowrap text-xs text-muted-foreground" title={fmtDateTime(until)}>Ends in {left} min</span>}
    </div>
  );
}
