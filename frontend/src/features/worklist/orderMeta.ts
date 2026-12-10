import type { Tone } from "@/components/ui";
import type { OrderStatus, OrderUrgency } from "@/api/types";

/** How an order's status reads for the doctor (their own orders) and on the department's worklist. */
export const ORDER_STATUS: Record<OrderStatus, { label: string; doctor: string; tone: Tone }> = {
  ordered: { label: "Ordered", doctor: "Awaiting result", tone: "neutral" },
  scheduled: { label: "Scheduled", doctor: "Scheduled", tone: "info" },
  in_progress: { label: "In progress", doctor: "Being done", tone: "info" },
  result_ready: { label: "Result ready — verify", doctor: "Result being checked", tone: "primary" },
  verified: { label: "Result sent to doctor", doctor: "Result back — review", tone: "warning" },
  reviewed: { label: "Reviewed by doctor", doctor: "Reviewed", tone: "success" },
  cancelled: { label: "Cancelled", doctor: "Cancelled", tone: "outline" },
};

/** Waiting for the department (or for its result). */
export const OPEN_STATUSES: OrderStatus[] = ["ordered", "scheduled", "in_progress", "result_ready"];

export const URGENCY: Record<OrderUrgency, { label: string; tone: Tone }> = {
  routine: { label: "Routine", tone: "neutral" },
  urgent: { label: "Urgent", tone: "danger" },
  stat: { label: "STAT", tone: "danger" },
};

export const MODALITY_LABEL: Record<string, string> = {
  xray: "X-ray", ct: "CT", mri: "MRI", ultrasound: "Ultrasound", mammography: "Mammography",
  ecg: "ECG", echo: "Echo", tmt: "TMT", holter: "Holter", endoscopy: "Endoscopy", pft: "PFT",
};

export const printOrderSlip = (orderId: string) => window.open(`/api/orders/${orderId}/slip`, "_blank", "noopener");
