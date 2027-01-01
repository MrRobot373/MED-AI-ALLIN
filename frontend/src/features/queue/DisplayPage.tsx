import { useQuery } from "@tanstack/react-query";
import { Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router";
import { api, ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";

interface Token { token: number; name: string | null; with_doctor?: boolean; called_at?: string | null }
interface Screen {
  name: string; organization: string; logo_data_url: string | null; accent: string; message: string | null; powered_by: string | null;
  queues: { name: string; room: string | null; now: Token[]; next: Token[] }[];
}

function chime() {
  try {
    const ctx = new AudioContext();
    [880, 660].forEach((f, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = f;
      o.connect(g); g.connect(ctx.destination);
      const t = ctx.currentTime + i * 0.35;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.3, t + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
      o.start(t); o.stop(t + 0.32);
    });
  } catch { /* no audio */ }
}

function say(text: string) {
  try {
    if (!("speechSynthesis" in window)) return;
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 0.9;
    window.speechSynthesis.speak(u);
  } catch { /* no speech */ }
}

function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 15_000); return () => clearInterval(t); }, []);
  return <span className="num">{now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>;
}

/** The waiting-room screen (M3.2): opened by a secret link, no sign-in, tokens only. */
export default function DisplayPage() {
  const { key = "" } = useParams();
  const { data, error, isFetching } = useQuery({
    queryKey: ["display", key], queryFn: () => api<Screen>(`/api/display/${encodeURIComponent(key)}`), refetchInterval: 4000,
    // a wrong or deleted screen link is final; a network drop is retried
    retry: (n, e) => !(e instanceof ApiError && (e.status === 404 || e.status === 403)) && n < 2,
  });
  const [sound, setSound] = useState(false);
  const seen = useRef<Map<string, string>>(new Map());
  const [flash, setFlash] = useState<string | null>(null);

  useEffect(() => {
    if (!data) return;
    const first = seen.current.size === 0;
    for (const q of data.queues) {
      for (const t of q.now) {
        const id = `${q.name}#${t.token}`;
        const stamp = t.called_at ?? "";
        if (seen.current.get(id) !== stamp) {
          seen.current.set(id, stamp);
          if (!first && !t.with_doctor) {
            setFlash(id);
            if (sound) { chime(); say(`Token ${t.token}${q.room ? `, room ${q.room}` : `, ${q.name}`}`); }
          }
        }
      }
    }
  }, [data, sound]);
  useEffect(() => { if (flash) { const t = setTimeout(() => setFlash(null), 6000); return () => clearTimeout(t); } }, [flash]);

  const gone = error instanceof ApiError && (error.status === 404 || error.status === 403);
  if (gone || (error && !data)) {
    return (
      <div role="alert" className="flex min-h-screen flex-col items-center justify-center gap-3 bg-slate-950 p-8 text-center text-white/80">
        <div className="text-3xl font-semibold text-white">{gone ? "Screen not found" : "Cannot reach the server"}</div>
        <div className="text-xl">{gone ? "This waiting-room link is wrong or the screen was removed. Copy the link again from Settings → Waiting-room screens." : "Retrying… Check this screen's network connection."}</div>
      </div>
    );
  }
  if (!data) {
    return <div className="flex min-h-screen items-center justify-center bg-slate-950 text-xl text-white/60">{isFetching ? "Connecting…" : ""}</div>;
  }
  const offline = !!error; // the last board stays up, but nobody must think it is live
  const accent = data?.accent ?? "#246BFD";
  const cols = Math.min(Math.max(data?.queues.length ?? 1, 1), 3);
  return (
    <div className="flex min-h-screen flex-col bg-slate-950 text-white" style={{ ["--screen-accent" as string]: accent }} data-testid="display">
      {offline && (
        <div role="alert" className="bg-amber-500 px-8 py-2 text-center text-lg font-semibold text-slate-950">
          Connection lost — this board is not up to date. Retrying…
        </div>
      )}
      <header className="flex items-center gap-4 border-b border-white/10 px-8 py-5">
        {data?.logo_data_url && <img src={data.logo_data_url} alt="" className="size-12 rounded-xl bg-white object-contain p-1" />}
        <div className="min-w-0">
          <div className="truncate text-2xl font-semibold">{data?.organization}</div>
          <div className="text-sm text-white/60">{data?.name}</div>
        </div>
        <div className="ml-auto flex items-center gap-5 text-3xl font-semibold">
          <button onClick={() => { setSound((s) => !s); if (!sound) chime(); }} className="rounded-full p-2 text-white/60 hover:bg-white/10 hover:text-white" aria-label={sound ? "Sound off" : "Sound on"} title={sound ? "Sound off" : "Sound on (tap once so the browser allows it)"}>
            {sound ? <Volume2 className="size-6" /> : <VolumeX className="size-6" />}
          </button>
          <Clock />
        </div>
      </header>
      <main className="grid flex-1 gap-6 p-8" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {!data ? null : !data.queues.length ? (
          <div className="col-span-full flex items-center justify-center text-3xl text-white/50">Please wait — you will be called by your token number.</div>
        ) : data.queues.map((q) => (
          <section key={q.name} className="flex flex-col overflow-hidden rounded-3xl border border-white/10 bg-white/[0.04]">
            <div className="px-6 py-4" style={{ background: accent }}>
              <div className="truncate text-2xl font-semibold">{q.name}</div>
              {q.room && <div className="text-lg opacity-85">Room {q.room}</div>}
            </div>
            <div className="px-6 pt-5 text-sm font-semibold uppercase tracking-widest text-white/50">Now calling</div>
            <div className="flex flex-wrap gap-4 px-6 py-3">
              {q.now.length ? q.now.map((t) => (
                <div key={t.token} className={cn("rounded-2xl px-6 py-3 text-center transition-all", flash === `${q.name}#${t.token}` ? "animate-pulse bg-white text-slate-950" : t.with_doctor ? "bg-white/10" : "bg-white/20")}>
                  <div className="text-7xl font-bold num leading-none">{t.token}</div>
                  {t.name && <div className="mt-1 text-lg">{t.name}</div>}
                  {t.with_doctor && <div className="mt-1 text-xs uppercase tracking-wider opacity-60">with doctor</div>}
                </div>
              )) : <div className="text-3xl text-white/40">—</div>}
            </div>
            <div className="mt-auto border-t border-white/10 px-6 py-4">
              <div className="mb-2 text-sm font-semibold uppercase tracking-widest text-white/50">Next</div>
              <div className="flex flex-wrap gap-3">
                {q.next.length ? q.next.map((t) => <span key={t.token} className="rounded-xl bg-white/10 px-4 py-2 text-3xl font-semibold num">{t.token}{t.name ? <span className="ml-2 text-base font-normal text-white/70">{t.name}</span> : null}</span>) : <span className="text-xl text-white/40">Nobody waiting</span>}
              </div>
            </div>
          </section>
        ))}
      </main>
      {(data?.message || data?.powered_by) && (
        <footer className="flex items-center gap-6 border-t border-white/10 px-8 py-3 text-lg text-white/80">
          <span className="min-w-0 flex-1 truncate">{data?.message}</span>
          {data?.powered_by && <span className="shrink-0 text-sm text-white/40">Powered by {data.powered_by}</span>}
        </footer>
      )}
    </div>
  );
}
