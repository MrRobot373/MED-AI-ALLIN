import { Clock } from "lucide-react";
import { useHealth } from "@/api/hooks";

/** This computer's clock against the server's (Round 1, D-45): a wrong date on a PC puts visits, reports and
 * follow-ups on the wrong day without anyone noticing. */
export function ClockBanner() {
  const { data, dataUpdatedAt } = useHealth();
  if (!data?.server_time || !dataUpdatedAt) return null;
  // the server's time when the answer arrived, against this computer's time at that moment
  const skewMin = Math.round((dataUpdatedAt - new Date(data.server_time).getTime()) / 60000);
  if (Math.abs(skewMin) < 5) return null;
  const amount = Math.abs(skewMin) >= 120 ? `${Math.round(Math.abs(skewMin) / 60)} hours` : `${Math.abs(skewMin)} minutes`;
  return (
    <div role="alert" className="no-print mb-3 flex items-center gap-2 rounded-lg border border-warning/50 bg-warning/10 px-3 py-2 text-sm">
      <Clock className="size-4 shrink-0 text-warning" />
      <span>This computer's clock is {amount} {skewMin > 0 ? "ahead of" : "behind"} the server. Dates you type may land on the wrong day — set the date and time of this computer.</span>
    </div>
  );
}
