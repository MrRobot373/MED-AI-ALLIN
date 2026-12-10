import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUp, Sparkles, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { ChatMessage, ImagingStudy } from "@/api/types";
import { Button, Spinner, Textarea } from "@/components/ui";
import { Markdown } from "@/components/clinical/Markdown";
import { api, ApiError, streamSSE } from "@/lib/api";
import { cn } from "@/lib/utils";

const SUGGESTIONS = [
  "Is there anything here that needs action today?",
  "How does this compare with the earlier study?",
  "Explain the impression in plain words for the patient",
];

/** Ask about this study (M6.5): answers look at the key images, the report and the patient's record, with citations. */
export function ScanChat({ study }: { study: ImagingStudy }) {
  const qc = useQueryClient();
  const key = ["imaging-chat", study.id];
  const { data } = useQuery({ queryKey: key, queryFn: () => api<{ conversation_id: string | null; messages: ChatMessage[] }>(`/api/imaging/studies/${study.id}/chat`) });
  const [input, setInput] = useState("");
  const [pending, setPending] = useState<{ q: string; text: string; stage: string } | null>(null);
  const abort = useRef<AbortController | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const messages = data?.messages ?? [];
  useEffect(() => { scroller.current?.scrollTo({ top: scroller.current.scrollHeight }); }, [messages.length, pending?.text]);

  const send = async (text: string) => {
    const q = text.trim();
    if (!q || pending) return;
    setInput("");
    setPending({ q, text: "", stage: "Starting…" });
    abort.current = new AbortController();
    try {
      await streamSSE(`/api/imaging/studies/${study.id}/chat`, { content: q }, (event, d) => {
        if (event === "status") setPending((p) => p && { ...p, stage: d.label });
        else if (event === "token") setPending((p) => p && { ...p, text: p.text + d.text, stage: "" });
        else if (event === "error") toast.error(d.message ?? "The assistant failed");
      }, abort.current.signal);
    } catch (e) {
      if ((e as Error).name !== "AbortError") toast.error(e instanceof ApiError ? e.message : "Connection lost");
    }
    await qc.refetchQueries({ queryKey: key });
    setPending(null);
  };

  if (!study.ai_allowed) return <p className="p-1 text-sm text-muted-foreground">The patient has not agreed to AI help, so questions about this study are switched off.</p>;

  return (
    <div className="flex min-h-[24rem] flex-col" data-testid="scan-chat">
      <div ref={scroller} className="min-h-0 flex-1 space-y-4 overflow-y-auto pb-3">
        {!messages.length && !pending && (
          <div className="space-y-2 text-sm text-muted-foreground">
            <p>Ask about this study. Answers use the images, the report and the patient's record, and cite them: [I] images, [S] study details, [R] report, [P1]… record.</p>
            <div className="flex flex-wrap gap-1.5">{SUGGESTIONS.map((s) => <Button key={s} size="xs" variant="secondary" onClick={() => send(s)}>{s}</Button>)}</div>
          </div>
        )}
        {messages.map((m) => (m.role === "user"
          ? <div key={m.id} className="ml-auto max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-tr-md bg-primary-soft px-3.5 py-2 text-sm">{m.content}</div>
          : <Answer key={m.id} text={m.content} error={m.status === "error"} />))}
        {pending && (
          <>
            <div className="ml-auto max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-tr-md bg-primary-soft px-3.5 py-2 text-sm">{pending.q}</div>
            {pending.text ? <Answer text={pending.text} /> : <div className="flex items-center gap-2 text-sm text-muted-foreground"><Spinner className="size-4" /> {pending.stage || "Thinking…"}</div>}
          </>
        )}
      </div>
      <form className="flex items-end gap-2 border-t pt-3" onSubmit={(e) => { e.preventDefault(); send(input); }}>
        <Textarea rows={2} value={input} onChange={(e) => setInput(e.target.value)} placeholder="Ask about this study…" aria-label="Question" data-testid="scan-chat-input"
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input); } }} />
        {pending
          ? <Button type="button" size="icon" variant="secondary" aria-label="Stop" onClick={() => abort.current?.abort()}><Square /></Button>
          : <Button type="submit" size="icon" aria-label="Ask" disabled={!input.trim()}><ArrowUp /></Button>}
      </form>
    </div>
  );
}

function Answer({ text, error }: { text: string; error?: boolean }) {
  return (
    <div className="flex gap-2.5">
      <div className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground"><Sparkles className="size-3" /></div>
      <div className={cn("min-w-0 flex-1 text-sm", error && "text-danger")}>{error ? text || "No answer was generated." : <Markdown>{text}</Markdown>}</div>
    </div>
  );
}
