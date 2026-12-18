import { useQueryClient } from "@tanstack/react-query";
import { Building2, KeyRound, LayoutDashboard, LogOut, Moon, Package as PackageIcon, Router, ScrollText, ShieldCheck, Sun, Users } from "lucide-react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { toast } from "sonner";
import { useAppearance } from "@/app/appearance";
import {
  Button, Card, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator,
  DropdownMenuTrigger, Field, Input, Spinner, Tooltip,
} from "@/components/ui";
import { MfaEnrol } from "@/features/auth/Mfa";
import { api, ApiError } from "@/lib/api";
import { cn, initials } from "@/lib/utils";
import { pk, usePlatformMe, type PlatformMe } from "./api";

const NAV = [
  { to: "/platform", label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/platform/hospitals", label: "Hospitals", icon: Building2 },
  { to: "/platform/packages", label: "Packages", icon: PackageIcon },
  { to: "/platform/gateway", label: "AI gateway", icon: Router },
  { to: "/platform/audit", label: "Activity", icon: ScrollText },
  { to: "/platform/team", label: "Team", icon: Users },
];

const iconBtn = "glass relative flex size-10 items-center justify-center rounded-xl border border-white/70 text-muted-foreground shadow-card transition-colors hover:text-foreground dark:border-white/[0.06] [&_svg]:size-[18px]";

export function ConsoleMark() {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <img src="/brand-mark.svg" alt="" className="size-9 shrink-0 rounded-xl bg-white object-contain p-0.5 shadow-xs ring-1 ring-black/5" />
      <div className="min-w-0 leading-tight">
        <div className="truncate text-[1.05rem] font-semibold tracking-tight">MED-AI</div>
        <div className="truncate text-[0.74rem] text-muted-foreground">Provider console</div>
      </div>
    </div>
  );
}

function Frame({ icon, title, text, children }: { icon: ReactNode; title: string; text: string; children: ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <Card className="w-full max-w-lg p-7">
        <div className="mb-5 flex items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary-soft-foreground [&_svg]:size-5">{icon}</span>
          <div><h1 className="text-lg font-semibold tracking-tight">{title}</h1><p className="mt-0.5 text-sm text-muted-foreground">{text}</p></div>
        </div>
        {children}
      </Card>
    </div>
  );
}

function ChangePassword({ me }: { me: PlatformMe }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ current: "", next: "", confirm: "" });
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (f.next !== f.confirm) return toast.error("The new passwords don't match");
    setBusy(true);
    try {
      const updated = await api<PlatformMe>("/api/platform/auth/password", { method: "POST", body: { current_password: f.current, new_password: f.next } });
      qc.setQueryData(pk.me, updated);
      toast.success("Password changed");
    } catch (err) { toast.error(err instanceof ApiError ? err.message : "Failed"); }
    finally { setBusy(false); }
  };
  return (
    <Frame icon={<KeyRound />} title="Choose a new password" text={`${me.email} was given a temporary password. Console accounts need at least 14 characters.`}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Temporary password"><Input type="password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} autoComplete="current-password" autoFocus /></Field>
        <Field label="New password" hint="At least 14 characters; avoid common words, your name and simple sequences."><Input type="password" value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} autoComplete="new-password" /></Field>
        <Field label="Confirm new password"><Input type="password" value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} autoComplete="new-password" /></Field>
        <Button type="submit" className="w-full" loading={busy} disabled={!f.current || f.next.length < 14}>Save and continue</Button>
      </form>
    </Frame>
  );
}

function TopBar({ me }: { me: PlatformMe }) {
  const { resolvedTheme, update } = useAppearance();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const logout = async () => {
    await api("/api/platform/auth/logout", { method: "POST" }).catch(() => undefined);
    qc.removeQueries({ queryKey: ["platform"] });
    navigate("/platform/login", { replace: true });
  };
  return (
    <header className="no-print sticky top-0 z-30 bg-background/70 px-3 py-3 backdrop-blur-md md:px-6 md:py-4">
      <div className="flex items-center gap-3">
        <NavLink to="/platform" className="shrink-0"><ConsoleMark /></NavLink>
        <nav className="glass mx-auto hidden items-center gap-1 rounded-full border border-white/70 p-1 shadow-card dark:border-white/[0.06] md:flex">
          {NAV.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end}
              className={({ isActive }) => cn(
                "relative flex items-center gap-2 rounded-full px-4 py-2 text-[0.84rem] font-medium transition-all",
                isActive ? "bg-strong text-strong-foreground shadow-card" : "text-muted-foreground hover:bg-muted/80 hover:text-foreground",
              )}>
              <item.icon className="size-4" strokeWidth={1.9} /> {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2 md:ml-0">
          <Tooltip content={resolvedTheme === "dark" ? "Light theme" : "Dark theme"}>
            <button className={iconBtn} onClick={() => update({ theme: resolvedTheme === "dark" ? "light" : "dark" })} aria-label="Toggle theme">
              {resolvedTheme === "dark" ? <Sun /> : <Moon />}
            </button>
          </Tooltip>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="flex size-10 items-center justify-center rounded-xl bg-strong text-[0.8rem] font-semibold text-strong-foreground shadow-card ring-2 ring-white/60 dark:ring-white/10" aria-label="Account menu">
                {initials(me.full_name)}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-60">
              <DropdownMenuLabel>
                <div className="truncate text-sm font-semibold text-foreground">{me.full_name}</div>
                <div className="truncate text-xs font-normal text-muted-foreground">{me.email}</div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => navigate("/platform/team")}><ShieldCheck /> Two-step: {me.mfa_enabled ? "on" : "off"}</DropdownMenuItem>
              <DropdownMenuItem danger onSelect={logout}><LogOut /> Sign out</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      <nav className="mt-3 flex gap-1 overflow-x-auto md:hidden">
        {NAV.map((item) => (
          <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => cn("flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium", isActive ? "bg-strong text-strong-foreground" : "glass border text-muted-foreground")}>
            <item.icon className="size-3.5" /> {item.label}
          </NavLink>
        ))}
      </nav>
    </header>
  );
}

/** The console's frame: signs in, enforces a new password and two-step verification, then shows the pages. */
export default function PlatformShell() {
  const { data: me, isLoading, isError } = usePlatformMe();
  const navigate = useNavigate();
  const location = useLocation();
  const qc = useQueryClient();
  useEffect(() => {
    if (isError) navigate(`/platform/login?next=${encodeURIComponent(location.pathname)}`, { replace: true });
  }, [isError, navigate, location.pathname]);
  if (isLoading || !me) return <div className="flex h-screen items-center justify-center"><Spinner className="size-5" /></div>;
  if (me.must_change_password) return <ChangePassword me={me} />;
  if (me.mfa_required && !me.mfa_enabled) {
    return (
      <Frame icon={<ShieldCheck />} title="Set up two-step verification" text="Console accounts control every hospital, so they always need a code from a phone app.">
        <MfaEnrol base="/api/platform/auth" onFinished={() => qc.invalidateQueries({ queryKey: ["platform"] })} />
      </Frame>
    );
  }
  return (
    <div className="min-h-screen">
      <TopBar me={me} />
      <main className="mx-auto w-full max-w-[1480px] px-3 pb-10 md:px-6">
        <Outlet />
      </main>
    </div>
  );
}
