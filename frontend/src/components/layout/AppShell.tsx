import * as DialogPrimitive from "@radix-ui/react-dialog";
import { ClockBanner } from "./ClockBanner";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Menu, MessageSquarePlus, Moon, Plus, Search, Sun, Upload, UserPlus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { useBranding, useInbox, useMe, useSavePreferences, useSite } from "@/api/hooks";
import { ForcePasswordChange, MfaEnrolmentRequired } from "@/features/auth/SecurityGate";
import { useAppearance } from "@/app/appearance";
import { useDefaultTitle } from "@/lib/pageTitle";
import { Button, Select, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, Kbd, SheetContent, Spinner, Tooltip } from "@/components/ui";
import { cn } from "@/lib/utils";
import { AdminBanner } from "./AdminBanner";
import { AutoOnboarding } from "@/features/admin/OnboardingWizard";
import { SupportBanner } from "./SupportBanner";
import { BrandMark } from "./BrandMark";
import { CommandPaletteProvider, usePalette } from "./CommandPalette";
import { hasModule } from "@/lib/modules";
import { coveredByLonger, NAV, PRIMARY_NAV, RAIL_NAV, visibleFor } from "./nav";
import { canSeeClinical, isAdmin } from "@/lib/roles";
import { StatusIndicator } from "./StatusIndicator";
import { UserMenu } from "./UserMenu";

/** Keyboard "go to" shortcuts: G then H/I/P/A/L/S/M. */
function useGoShortcuts() {
  const navigate = useNavigate();
  const pending = useRef(false);
  useEffect(() => {
    const map: Record<string, string> = { h: "/", i: "/inbox", p: "/patients", a: "/assistant", l: "/library", s: "/settings", m: "/admin" };
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName) || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (pending.current && map[k]) {
        navigate(map[k]);
        pending.current = false;
        return;
      }
      pending.current = k === "g";
      if (pending.current) setTimeout(() => (pending.current = false), 1200);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate]);
}

const iconBtn = "glass relative flex size-10 items-center justify-center rounded-xl border border-white/70 text-muted-foreground shadow-card transition-colors hover:text-foreground dark:border-white/[0.06] [&_svg]:size-[18px]";

function TopBar() {
  const palette = usePalette();
  const { resolvedTheme, update } = useAppearance();
  const { data: me } = useMe();
  const { data: site } = useSite(!!me);
  const clinical = canSeeClinical(me?.role);
  const { data: inbox } = useInbox(clinical);
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const primary = visibleFor(PRIMARY_NAV, me, site);
  const urgent = inbox?.filter((i) => i.priority !== "low").length ?? 0;
  const qc = useQueryClient();
  const savePrefs = useSavePreferences();
  const saveBranch = (branch_id: string) => savePrefs.mutate({ ...(me?.preferences ?? {}), branch_id }, { onSuccess: () => qc.invalidateQueries() });
  const isMac = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform);

  return (
    <header className="no-print sticky top-0 z-30 bg-background/70 px-3 py-3 backdrop-blur-md md:px-6 md:py-4">
      <div className="flex items-center gap-3">
        <DialogPrimitive.Root open={mobileOpen} onOpenChange={setMobileOpen}>
          <DialogPrimitive.Trigger asChild>
            <button className={cn(iconBtn, "md:hidden")} aria-label="Open navigation"><Menu /></button>
          </DialogPrimitive.Trigger>
          <SheetContent title={<BrandMark />} width="max-w-[290px] left-0 right-auto border-l-0 border-r">
            <nav aria-label="Menu" className="space-y-4 p-3">
              {NAV.map((g) => (
                <div key={g.group}>
                  <div className="text-label mb-1 px-2">{g.group}</div>
                  {visibleFor(g.items, me, site).map((i) => (
                    <NavLink key={i.to} to={i.to} end={i.to === "/"} onClick={() => setMobileOpen(false)} className={({ isActive }) => cn("flex items-center gap-2.5 rounded-full px-3 py-2 text-sm font-medium", isActive && !coveredByLonger(i.to, window.location.pathname) ? "bg-strong text-strong-foreground" : "hover:bg-muted")}>
                      <i.icon className="size-4" /> {i.label}
                    </NavLink>
                  ))}
                </div>
              ))}
            </nav>
          </SheetContent>
        </DialogPrimitive.Root>

        <BrandMark className="shrink-0" showText />

        <nav aria-label="Main" className="glass mx-auto hidden min-w-0 items-center gap-1 rounded-full border border-white/70 p-1 shadow-card dark:border-white/[0.06] md:flex">
          {primary.map((item) => (
            <NavLink
              key={item.to} to={item.to} end={item.to === "/"} title={item.label}
              className={({ isActive }) => cn(
                "relative flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-[0.84rem] font-medium transition-all",
                // Labels give way to icons (still read by screen readers, and shown as tooltips) when the window is too
                // narrow for the whole header: earlier for people with more menu items.
                primary.length >= 8 ? "max-[1419px]:px-3" : "max-[1169px]:px-3",
                isActive && !coveredByLonger(item.to, window.location.pathname) ? "bg-strong text-strong-foreground shadow-card" : "text-muted-foreground hover:bg-muted/80 hover:text-foreground",
              )}
            >
              <item.icon className="size-4" strokeWidth={1.9} />
              <span className={primary.length >= 8 ? "max-[1419px]:sr-only" : "max-[1169px]:sr-only"}>{item.label}</span>
              {item.badge === "inbox" && urgent > 0 && <span className="ml-0.5 rounded-full bg-[#d63232] px-1.5 text-[0.74rem] font-semibold leading-[1.1rem] text-white num" title={`${urgent} need attention`}>{urgent > 999 ? "999+" : urgent}<span className="sr-only"> need attention</span></span>}
            </NavLink>
          ))}
        </nav>

        <div className="ml-auto flex shrink-0 items-center gap-2 md:ml-0">
          {me && me.branches.length > 1 && (
            <Select size="sm" className="hidden w-44 sm:flex" value={me.branch_id ?? undefined} options={me.branches.map((b) => ({ value: b.id, label: b.name }))}
              onValueChange={(v) => saveBranch(v)} />
          )}
          <Tooltip content={<span className="flex items-center gap-1">Search <Kbd className="bg-transparent text-background/80">{isMac ? "⌘K" : "Ctrl K"}</Kbd></span>}>
            <button className={iconBtn} onClick={palette.open} aria-label="Search"><Search /></button>
          </Tooltip>
          <Tooltip content={resolvedTheme === "dark" ? "Light theme" : "Dark theme"}>
            <button className={cn(iconBtn, "hidden sm:flex")} onClick={() => update({ theme: resolvedTheme === "dark" ? "light" : "dark" })} aria-label="Toggle theme">
              {resolvedTheme === "dark" ? <Sun /> : <Moon />}
            </button>
          </Tooltip>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="strong" className="hidden h-10 rounded-xl px-3.5 sm:inline-flex"><Plus /> New</Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-56">
              {me?.role !== "viewer" && <DropdownMenuItem onSelect={() => navigate("/patients?new=1")}><UserPlus /> Patient</DropdownMenuItem>}
              {clinical && hasModule(me, "ai_assistant") && <DropdownMenuItem onSelect={() => navigate("/assistant?new=1")}><MessageSquarePlus /> Conversation</DropdownMenuItem>}
              {isAdmin(me) && hasModule(me, "knowledge") && <DropdownMenuItem onSelect={() => navigate("/library?upload=1")}><Upload /> Library document</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>
          <UserMenu />
        </div>
      </div>
      <nav aria-label="Main (narrow window)" className="mt-3 flex gap-1 overflow-x-auto md:hidden">
        {primary.map((item) => (
          <NavLink key={item.to} to={item.to} end={item.to === "/"} className={({ isActive }) => cn("flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium", isActive && !coveredByLonger(item.to, window.location.pathname) ? "bg-strong text-strong-foreground" : "glass border text-muted-foreground")}>
            <item.icon className="size-3.5" /> {item.label}
          </NavLink>
        ))}
      </nav>
    </header>
  );
}

function Rail() {
  const { data: me } = useMe();
  const { data: site } = useSite(!!me);
  return (
    <aside aria-label="Tools and settings" className="no-print sticky top-[88px] hidden h-fit shrink-0 md:block">
      <div className="glass flex flex-col items-center gap-1.5 rounded-full border border-white/70 p-1.5 shadow-card dark:border-white/[0.06]">
        {visibleFor(RAIL_NAV, me, site).map((item) => (
          <Tooltip key={item.to} content={item.label} side="right">
            {/* span wrapper: Radix Slot would stringify NavLink's function className */}
            <span className="block">
            <NavLink
              to={item.to}
              className={({ isActive }) => cn(
                "flex size-10 items-center justify-center rounded-full transition-all",
                isActive && !coveredByLonger(item.to, window.location.pathname) ? "bg-strong text-strong-foreground shadow-card" : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
              aria-label={item.label}
            >
              <item.icon className="size-[18px]" strokeWidth={1.85} />
            </NavLink>
            </span>
          </Tooltip>
        ))}
        <div className="my-1 h-px w-6 bg-border" />
        <div className="w-10"><StatusIndicator collapsed /></div>
      </div>
    </aside>
  );
}

/** The tab title for an address: the menu item it belongs to (a screen can refine it, e.g. with a patient's name). */
function titleFor(path: string): string | null {
  if (path === "/") return "Dashboard";
  const hit = [...PRIMARY_NAV, ...RAIL_NAV]
    .filter((i) => i.to !== "/" && (path === i.to || path.startsWith(i.to + "/")))
    .sort((a, b) => b.to.length - a.to.length)[0];
  return hit?.label ?? null;
}

export function AppShell() {
  const { data: me, isLoading, isError } = useMe();
  const { data: branding } = useBranding();
  const navigate = useNavigate();
  const location = useLocation();
  const qc = useQueryClient();
  useGoShortcuts();
  useDefaultTitle(titleFor(location.pathname));
  // Once two-step set-up starts it stays on screen until the person has seen their recovery codes, even if the
  // account refreshes in between (Round 1, S29-1).
  const [mfaGate, setMfaGate] = useState(false);
  useEffect(() => { if (me?.mfa_required && !me.mfa_enabled) setMfaGate(true); }, [me?.mfa_required, me?.mfa_enabled]);

  // Said once, then forgotten: someone sent away from a page they may not open (or that does not exist) is told why.
  useEffect(() => {
    const st = location.state as { denied?: string; missing?: boolean } | null;
    if (!st?.denied && !st?.missing) return;
    toast.info(st.denied ? `Your role does not include ${st.denied}.` : "That page does not exist, so you were brought here.");
    navigate(location.pathname + location.search, { replace: true, state: null });
  }, [location.state, location.pathname, location.search, navigate]);

  useEffect(() => {
    const onUnauthorized = () => {
      qc.removeQueries({ queryKey: ["me"] });
      navigate(`/login?next=${encodeURIComponent(location.pathname + location.search)}`, { replace: true });
    };
    window.addEventListener("medai:unauthorized", onUnauthorized);
    return () => window.removeEventListener("medai:unauthorized", onUnauthorized);
  }, [navigate, location, qc]);

  useEffect(() => {
    if (isError) navigate(`/login?next=${encodeURIComponent(location.pathname + location.search)}`, { replace: true });
  }, [isError, navigate, location]);

  if (isLoading || !me) {
    return <div className="flex h-screen items-center justify-center"><Spinner className="size-5" /></div>;
  }
  if (me.must_change_password) return <ForcePasswordChange me={me} />;
  if ((me.mfa_required && !me.mfa_enabled) || mfaGate) return <MfaEnrolmentRequired me={me} onDone={() => setMfaGate(false)} />;

  const fullBleed = location.pathname.startsWith("/assistant");
  return (
    <CommandPaletteProvider>
      <div className="min-h-screen">
        <a href="#main" className="no-print sr-only z-50 rounded-md bg-card px-3 py-2 text-sm font-medium shadow-pop focus:not-sr-only focus:relative focus:mx-auto focus:mt-2 focus:block focus:w-fit" /* in the flow when shown: it covered the logo (Round 1, S22-1) */
          onClick={(e) => { e.preventDefault(); document.getElementById("main")?.focus(); }}>Skip to main content</a>
        <TopBar />
        <div className="mx-auto flex w-full max-w-[1680px] gap-4 px-3 pb-6 md:px-6">
          <Rail />
          <main id="main" tabIndex={-1} className={cn("min-w-0 flex-1 focus:outline-none", !fullBleed && "pb-2")}>
            {me.is_support && <SupportBanner until={me.support_until ?? null} />}
            <ClockBanner />
            {isAdmin(me) && !fullBleed && !me.is_support && <AdminBanner />}
            {isAdmin(me) && !me.is_support && <AutoOnboarding />}
            <Outlet />
            {!fullBleed && <footer className="no-print mt-8 text-[0.74rem] text-muted-foreground">{branding?.disclaimer}</footer>}
          </main>
        </div>
      </div>
    </CommandPaletteProvider>
  );
}
