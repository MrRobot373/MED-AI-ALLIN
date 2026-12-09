import { useQueryClient } from "@tanstack/react-query";
import { AlertCircle, ArrowRight, Eye, EyeOff } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { Button, Card, Field, Input } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { pk, type PlatformMe } from "./api";
import { ConsoleMark } from "./PlatformShell";

/** Sign-in for the MED-AI provider's people. Hospital staff sign in at /login. */
export default function PlatformLogin() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [challenge, setChallenge] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const qc = useQueryClient();

  const finish = (me: PlatformMe) => {
    qc.setQueryData(pk.me, me);
    const next = params.get("next");
    navigate(next && next.startsWith("/platform") ? next : "/platform", { replace: true });
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (challenge) {
        finish(await api<PlatformMe>("/api/platform/auth/mfa/verify", { method: "POST", body: { mfa_token: challenge, code } }));
        return;
      }
      const r = await api<PlatformMe | { mfa_required: true; mfa_token: string }>("/api/platform/auth/login", { method: "POST", body: { email, password } });
      if ("mfa_token" in r) { setChallenge(r.mfa_token); setCode(""); return; }
      finish(r);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Sign-in failed";
      setError(msg);
      if (challenge && err instanceof ApiError && /expired/i.test(msg)) { setChallenge(null); setPassword(""); }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <Card className="w-full max-w-[420px] p-8 animate-slide-up">
        <ConsoleMark />
        <h1 className="mt-8 text-2xl font-semibold tracking-tight">Console sign-in</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">For the MED-AI team. Hospital staff sign in on their hospital's page.</p>
        <form onSubmit={submit} className="mt-7 space-y-4">
          {error && (
            <div role="alert" className="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger-soft px-3 py-2.5 text-sm text-danger-foreground">
              <AlertCircle className="mt-0.5 size-4 shrink-0" /> {error}
            </div>
          )}
          {challenge ? (
            <Field label="6-digit code" htmlFor="code" hint="From your authenticator app — or use a recovery code.">
              <Input id="code" autoComplete="one-time-code" required autoFocus value={code} onChange={(e) => setCode(e.target.value)} placeholder="123456" className="font-mono tracking-widest" />
            </Field>
          ) : (
            <>
              <Field label="Email" htmlFor="email">
                <Input id="email" type="email" autoComplete="username" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
              </Field>
              <Field label="Password" htmlFor="password">
                <Input id="password" type={show ? "text" : "password"} autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)}
                  suffix={<button type="button" onClick={() => setShow((s) => !s)} className="rounded p-1 text-muted-foreground hover:text-foreground" aria-label={show ? "Hide password" : "Show password"}>{show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button>} />
              </Field>
            </>
          )}
          <Button type="submit" size="lg" variant="strong" className="w-full rounded-full" loading={loading}>
            {challenge ? "Verify" : "Continue"} <ArrowRight />
          </Button>
        </form>
      </Card>
    </div>
  );
}
