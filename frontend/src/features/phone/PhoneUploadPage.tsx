import { Camera, Check, FileUp, Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router";

interface Info { hospital: string; patient: string; expires_at: number }

/** The phone side of "Upload from a phone": no sign-in, one patient, photos of a report's pages. */
export default function PhoneUploadPage() {
  const { token = "" } = useParams();
  const [info, setInfo] = useState<Info | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pages, setPages] = useState<File[]>([]);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(0);
  const camera = useRef<HTMLInputElement>(null);
  const pick = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch(`/api/phone/${encodeURIComponent(token)}`)
      .then(async (r) => { const d = await r.json(); if (!r.ok) throw new Error(d.detail || "This link does not work."); setInfo(d); })
      .catch((e) => setError(e.message));
  }, [token]);

  const add = (list: FileList | null) => { if (list?.length) setPages((p) => [...p, ...Array.from(list)]); };
  const upload = async () => {
    setBusy(true); setError(null);
    const form = new FormData();
    pages.forEach((f) => form.append("files", f));
    if (title.trim()) form.append("title", title.trim());
    try {
      const r = await fetch(`/api/phone/${encodeURIComponent(token)}/pages`, { method: "POST", body: form });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.detail || "Upload failed.");
      setSent((n) => n + 1); setPages([]); setTitle("");
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <div className="mx-auto min-h-dvh max-w-md bg-background p-4 text-foreground">
      <h1 className="text-lg font-semibold">Upload a report</h1>
      {info ? <p className="mt-1 text-sm text-muted-foreground">{info.hospital} · patient {info.patient}</p> : !error && <p className="mt-1 text-sm text-muted-foreground">Checking the link…</p>}
      {error && <p className="mt-4 rounded-lg bg-danger/10 p-3 text-sm text-danger-foreground">{error}</p>}
      {sent > 0 && <p className="mt-4 flex items-center gap-2 rounded-lg bg-success/10 p-3 text-sm text-success-foreground"><Check className="size-4" /> {sent} report{sent > 1 ? "s" : ""} sent to the chart. You can add another.</p>}
      {info && (
        <div className="mt-4 space-y-3">
          <p className="text-sm">Photograph each page in order, on a flat surface with good light.</p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="flex items-center justify-center gap-2 rounded-xl bg-primary px-3 py-3 font-medium text-primary-foreground" onClick={() => camera.current?.click()}><Camera className="size-5" /> {pages.length ? "Next page" : "Page 1"}</button>
            <button type="button" className="flex items-center justify-center gap-2 rounded-xl border px-3 py-3 font-medium" onClick={() => pick.current?.click()}><Plus className="size-5" /> From gallery</button>
          </div>
          <input ref={camera} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
          <input ref={pick} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
          {pages.length > 0 && (
            <ul className="grid grid-cols-3 gap-2">
              {pages.map((f, i) => (
                <li key={`${f.name}-${i}`} className="relative">
                  <img src={URL.createObjectURL(f)} alt={`Page ${i + 1}`} className="aspect-[3/4] w-full rounded-lg border object-cover" />
                  <span className="absolute left-1 top-1 rounded bg-black/60 px-1.5 text-xs text-white">{i + 1}</span>
                  <button type="button" aria-label={`Remove page ${i + 1}`} className="absolute right-1 top-1 rounded-full bg-black/60 p-1 text-white" onClick={() => setPages((p) => p.filter((_, j) => j !== i))}><X className="size-3" /></button>
                </li>
              ))}
            </ul>
          )}
          <label className="block text-sm">What is it? (optional)
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Blood test, March" className="mt-1 w-full rounded-lg border bg-background px-3 py-2" />
          </label>
          <button type="button" disabled={!pages.length || busy} className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-3 py-3 font-medium text-primary-foreground disabled:opacity-50" onClick={upload}>
            <FileUp className="size-5" /> {busy ? "Sending…" : `Send ${pages.length || ""} page${pages.length === 1 ? "" : "s"}`}
          </button>
        </div>
      )}
    </div>
  );
}
