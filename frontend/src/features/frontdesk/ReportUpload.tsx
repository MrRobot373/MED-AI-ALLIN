import { useQueryClient } from "@tanstack/react-query";
import { Camera, Check, FileUp, Images, Link2, Plus, RotateCw, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useOrders } from "@/api/hooks";
import type { DocumentItem } from "@/api/types";
import { Dropzone } from "@/components/clinical/Dropzone";
import { Button, Field, Input, Segmented, Select } from "@/components/ui";
import { ApiError, uploadWithProgress } from "@/lib/api";
import { cn, fmtBytes, fmtDate } from "@/lib/utils";
import { PhoneUploadButton } from "./PhoneUploadButton";

type Mode = "files" | "pages";
interface Item { key: string; name: string; size: number; progress: number; state: "waiting" | "uploading" | "done" | "error"; error?: string; retry?: () => void }

let seq = 0;

/** Old reports the patient brought in (M3.5): several files at once, photos taken with the phone or tablet
 * camera, or several photos that are the pages of one report. Each upload shows its progress. */
export function ReportUpload({ patientId, compact }: { patientId: string; compact?: boolean }) {
  const { data: orders } = useOrders(patientId, "ordered");
  const [orderId, setOrderId] = useState("auto");
  const [mode, setMode] = useState<Mode>("files");
  const [items, setItems] = useState<Item[]>([]);
  const [pages, setPages] = useState<{ key: string; file: File; url: string }[]>([]);
  const [title, setTitle] = useState("");
  const camera = useRef<HTMLInputElement>(null);
  const pageCamera = useRef<HTMLInputElement>(null);
  const pagePick = useRef<HTMLInputElement>(null);
  const qc = useQueryClient();

  useEffect(() => () => pages.forEach((p) => URL.revokeObjectURL(p.url)), []); // eslint-disable-line react-hooks/exhaustive-deps

  const patch = (key: string, p: Partial<Item>) => setItems((cur) => cur.map((i) => (i.key === key ? { ...i, ...p } : i)));
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["patient", patientId] });
    qc.invalidateQueries({ queryKey: ["today"] });
  };

  const send = async (key: string, path: string, form: FormData) => {
    patch(key, { state: "uploading", progress: 0, error: undefined });
    try {
      await uploadWithProgress<DocumentItem>(path, form, (f) => patch(key, { progress: f }));
      patch(key, { state: "done", progress: 1 });
      return true;
    } catch (e) {
      patch(key, { state: "error", error: e instanceof ApiError ? e.message : "Upload failed" });
      return false;
    }
  };

  const withOrder = (form: FormData) => { if (orderId !== "auto") form.append("order_id", orderId); return form; };

  const uploadFiles = async (files: File[]) => {
    const batch = files.map((file) => ({ file, key: `u${++seq}` }));
    setItems((cur) => [...batch.map(({ file, key }) => ({ key, name: file.name, size: file.size, progress: 0, state: "waiting" as const })), ...cur]);
    for (const { file, key } of batch) {
      const make = () => { const f = new FormData(); f.append("file", file); return withOrder(f); };
      const retry = () => void send(key, `/api/patients/${patientId}/documents`, make()).then(refresh);
      patch(key, { retry });
      await send(key, `/api/patients/${patientId}/documents`, make());
    }
    setOrderId("auto");
    refresh();
  };

  const addPages = (files: File[]) => setPages((cur) => [...cur, ...files.filter((f) => f.type.startsWith("image/")).map((file) => ({ key: `p${++seq}`, file, url: URL.createObjectURL(file) }))]);
  const removePage = (key: string) => setPages((cur) => { const p = cur.find((x) => x.key === key); if (p) URL.revokeObjectURL(p.url); return cur.filter((x) => x.key !== key); });

  const uploadPages = async () => {
    const key = `u${++seq}`;
    const list = pages;
    const name = title.trim() || `Report (${list.length} page${list.length === 1 ? "" : "s"})`;
    const make = () => {
      const f = new FormData();
      list.forEach((p) => f.append("files", p.file));
      if (title.trim()) f.append("title", title.trim());
      return withOrder(f);
    };
    const retry = () => void send(key, `/api/patients/${patientId}/documents/pages`, make()).then(refresh);
    setItems((cur) => [{ key, name, size: list.reduce((n, p) => n + p.file.size, 0), progress: 0, state: "waiting", retry }, ...cur]);
    const ok = await send(key, `/api/patients/${patientId}/documents/pages`, make());
    if (ok) { list.forEach((p) => URL.revokeObjectURL(p.url)); setPages([]); setTitle(""); setOrderId("auto"); }
    refresh();
  };

  const open = orders ?? [];
  const picked = (input: HTMLInputElement, fn: (f: File[]) => void) => { const f = Array.from(input.files ?? []); if (f.length) fn(f); input.value = ""; };

  return (
    <div className="space-y-3" data-testid="report-upload">
      <Field label="This report is for" hint={open.length ? "Pick the test the doctor ordered, or let it match automatically." : "No open orders — the report is filed and the doctor is notified."}>
        <Select value={orderId} onValueChange={setOrderId} options={[
          { value: "auto", label: "Match automatically", description: "Recommended" },
          ...open.map((o) => ({ value: o.id, label: o.test_name, description: `Ordered ${fmtDate(o.ordered_at)}` })),
        ]} />
      </Field>
      <Segmented<Mode> size="sm" value={mode} onChange={setMode} options={[
        { value: "files", label: "Files", icon: <FileUp /> },
        { value: "pages", label: "Photos of one report", icon: <Images /> },
      ]} />

      {mode === "files" ? (
        <div className="space-y-2">
          <Dropzone compact={compact} onFiles={uploadFiles}>
            <div className="mb-2 flex size-10 items-center justify-center rounded-full bg-card text-primary shadow-xs ring-1 ring-border">{orderId === "auto" ? <FileUp className="size-5" /> : <Link2 className="size-5" />}</div>
            <p className="text-sm font-medium">Drop reports or scans here, or <span className="font-semibold text-primary-soft-foreground underline underline-offset-2">browse</span></p>
            <p className="mt-1 text-xs text-muted-foreground">Several at once · PDF, photos of printed reports, Word, DICOM</p>
          </Dropzone>
          <Button type="button" variant="secondary" size="sm" className="w-full" onClick={() => camera.current?.click()}><Camera /> Take a photo</Button>
          <input ref={camera} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => picked(e.target, uploadFiles)} />
          <PhoneUploadButton patientId={patientId} />
        </div>
      ) : (
        <div className="space-y-3 rounded-xl border bg-subtle p-3">
          <p className="text-xs text-muted-foreground">Photograph each page in order. They are filed together as one report.</p>
          {pages.length > 0 && (
            <ol className="grid grid-cols-3 gap-2 sm:grid-cols-4" data-testid="page-tray">
              {pages.map((p, i) => (
                <li key={p.key} className="group relative overflow-hidden rounded-lg border bg-card">
                  <img src={p.url} alt={`Page ${i + 1}`} className="aspect-[3/4] w-full object-cover" />
                  <span className="absolute left-1 top-1 rounded bg-black/60 px-1.5 text-[0.74rem] font-semibold text-white">{i + 1}</span>
                  <button type="button" onClick={() => removePage(p.key)} aria-label={`Remove page ${i + 1}`} className="absolute right-1 top-1 rounded-full bg-black/60 p-0.5 text-white"><X className="size-3.5" /></button>
                </li>
              ))}
            </ol>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="secondary" onClick={() => pageCamera.current?.click()}><Camera /> {pages.length ? "Next page" : "Photograph page 1"}</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => pagePick.current?.click()}><Plus /> Add photos</Button>
            <input ref={pageCamera} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => picked(e.target, addPages)} />
            <input ref={pagePick} type="file" accept="image/*" multiple className="hidden" data-testid="page-files" onChange={(e) => picked(e.target, addPages)} />
          </div>
          {pages.length > 0 && (
            <div className="flex flex-wrap items-end gap-2">
              <Field label="Name (optional)" className="min-w-40 flex-1"><Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Blood test, March" maxLength={120} /></Field>
              <Button type="button" onClick={uploadPages} data-testid="upload-pages"><FileUp /> File {pages.length} page{pages.length === 1 ? "" : "s"} as one report</Button>
            </div>
          )}
        </div>
      )}

      {items.length > 0 && (
        <ul className="space-y-1.5" data-testid="upload-list" aria-live="polite">
          {items.map((i) => (
            <li key={i.key} className="rounded-lg border bg-card px-3 py-2 text-[0.82rem]">
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate font-medium">{i.name}</span>
                <span className="text-xs text-muted-foreground">{fmtBytes(i.size)}</span>
                {i.state === "done" && <span className="flex items-center gap-1 text-xs font-medium text-success-foreground"><Check className="size-3.5" /> Filed</span>}
                {i.state === "waiting" && <span className="text-xs text-muted-foreground">Waiting</span>}
                {i.state === "uploading" && <span className="text-xs tabular-nums text-muted-foreground">{Math.round(i.progress * 100)}%</span>}
                {i.state === "error" && i.retry && <Button size="xs" variant="ghost" onClick={i.retry} aria-label={`Try ${i.name} again`}><RotateCw /> Retry</Button>}
              </div>
              {(i.state === "uploading" || i.state === "waiting") && (
                <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-muted"><div className={cn("h-full rounded-full bg-primary transition-[width]")} style={{ width: `${Math.max(3, i.progress * 100)}%` }} /></div>
              )}
              {i.state === "error" && <p className="mt-1 text-xs text-danger">{i.error}</p>}
            </li>
          ))}
          {items.every((i) => i.state === "done" || i.state === "error") && (
            <li className="flex justify-end"><Button size="xs" variant="ghost" onClick={() => setItems([])}>Clear list</Button></li>
          )}
        </ul>
      )}
    </div>
  );
}
