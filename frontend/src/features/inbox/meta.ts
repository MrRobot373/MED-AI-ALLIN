import { Activity, CalendarClock, FileCheck2, FilePen, FileWarning, FlaskConical, Inbox, Microscope, ScanLine, ShieldAlert, Signature, Sparkles, TestTubeDiagonal } from "lucide-react";
import type { InboxItem } from "@/api/types";

export const INBOX_META: Record<InboxItem["type"], { icon: typeof Inbox; label: string; tone: string }> = {
  identity: { icon: ShieldAlert, label: "Identity", tone: "bg-danger-soft text-danger-foreground" },
  ingestion: { icon: FileWarning, label: "Processing", tone: "bg-danger-soft text-danger-foreground" },
  lab: { icon: FlaskConical, label: "Result", tone: "bg-warning-soft text-warning-foreground" },
  review: { icon: FileCheck2, label: "Document", tone: "bg-info-soft text-info-foreground" },
  draft: { icon: Sparkles, label: "AI draft", tone: "bg-primary-soft text-primary-soft-foreground" },
  result: { icon: Microscope, label: "Result back", tone: "bg-warning-soft text-warning-foreground" },
  ecg_alert: { icon: Activity, label: "ECG", tone: "bg-danger-soft text-danger-foreground" },
  imaging_alert: { icon: ScanLine, label: "Scan", tone: "bg-danger-soft text-danger-foreground" },
  to_verify: { icon: TestTubeDiagonal, label: "To verify", tone: "bg-warning-soft text-warning-foreground" },
  to_sign: { icon: Signature, label: "To sign", tone: "bg-info-soft text-info-foreground" },
  unfinished: { icon: FilePen, label: "Unfinished", tone: "bg-muted text-muted-foreground" },
  follow_up: { icon: CalendarClock, label: "Follow-up", tone: "bg-info-soft text-info-foreground" },
};

/** Where an inbox item opens. */
export function inboxLink(i: InboxItem): string {
  switch (i.type) {
    case "ecg_alert": return `/ecg/${i.ref_id}`;
    case "imaging_alert": return `/imaging/${i.ref_id}`;
    case "to_sign": return i.module === "ecg" ? `/ecg/${i.ref_id}` : `/imaging/${i.ref_id}`;
    case "to_verify": return "/worklist";
  }
  if (!i.patient_id) return "/library";
  switch (i.type) {
    case "lab": return `/patients/${i.patient_id}/results`;
    case "draft": return `/patients/${i.patient_id}/tools?run=${i.ref_id}`;
    case "result": return `/patients/${i.patient_id}/orders`;
    case "follow_up": return `/patients/${i.patient_id}/prescriptions`;
    case "unfinished": return `/patients/${i.patient_id}/${i.module === "letters" ? "letters" : "prescriptions"}`;
    default: return `/patients/${i.patient_id}/documents?doc=${i.ref_id}${i.type === "identity" || i.type === "ingestion" ? "&details=1" : ""}`;
  }
}
