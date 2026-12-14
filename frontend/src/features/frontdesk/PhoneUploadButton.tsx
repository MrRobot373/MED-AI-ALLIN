import { Smartphone } from "lucide-react";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button, Dialog, DialogContent } from "@/components/ui";
import { api, ApiError } from "@/lib/api";

/** A QR code that opens a 20-minute upload page on a phone, for this patient only. */
export function PhoneUploadButton({ patientId }: { patientId: string }) {
  const [open, setOpen] = useState(false);
  const [qr, setQr] = useState<string | null>(null);
  const [link, setLink] = useState<{ url: string; expires_at: number } | null>(null);
  useEffect(() => {
    if (!open) { setQr(null); setLink(null); return; }
    api<{ path: string; expires_at: number }>(`/api/patients/${patientId}/phone-link`, { method: "POST" })
      .then(async (r) => {
        const url = `${window.location.origin}${r.path}`;
        setLink({ url, expires_at: r.expires_at });
        setQr(await QRCode.toDataURL(url, { margin: 1, width: 240 }));
      })
      .catch((e) => { toast.error(e instanceof ApiError ? e.message : "Could not make the link"); setOpen(false); });
  }, [open, patientId]);
  const until = link ? new Date(link.expires_at * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
  return (
    <>
      <Button type="button" variant="ghost" size="sm" className="w-full" onClick={() => setOpen(true)}><Smartphone /> From a phone</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent size="sm" title="Upload from a phone" icon={<Smartphone />}
          description="Scan with the phone's camera. The page there takes photos of the report's pages and files them in this patient's chart."
          footer={<Button variant="ghost" onClick={() => setOpen(false)}>Done</Button>}>
          <div className="flex flex-col items-center gap-3 py-2">
            {qr ? <img src={qr} alt="QR code for the phone upload page" className="size-60 rounded-lg border bg-white p-2" /> : <div className="size-60 animate-pulse rounded-lg bg-muted" />}
            {link && <p className="text-center text-xs text-muted-foreground">Works until {until}, for this patient only. The phone must be on the hospital network or reach this address.</p>}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
