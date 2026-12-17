import { setBaseTitle } from "@/lib/pageTitle";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useBranding, useMe, useSavePreferences } from "@/api/hooks";
import type { LockableAppearance, Preferences } from "@/api/types";
import { accentVars } from "@/lib/color";

export type Appearance = Required<Pick<Preferences, "theme" | "density" | "radius" | "font_scale" | "font_family" | "contrast" | "reduce_motion" | "sidebar_collapsed">> & { accent: string | null };

const DEFAULTS: Appearance = {
  theme: "light", accent: null, density: "comfortable", radius: "default", font_scale: "md",
  font_family: "inter", contrast: "normal", reduce_motion: false, sidebar_collapsed: false,
};
const STORAGE_KEY = "medai.appearance";
const OLD_STORAGE_KEY = "gms.appearance"; // before the rename: read once, then moved

interface Ctx {
  appearance: Appearance;
  resolvedTheme: "light" | "dark";
  effectiveAccent: string;
  update: (patch: Partial<Appearance>) => void;
  reset: () => void;
  /** Settings the hospital decided for everyone (Settings → Branding). */
  locked: ReadonlySet<LockableAppearance>;
}

const AppearanceContext = createContext<Ctx | null>(null);

function readLocal(): Partial<Appearance> {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || localStorage.getItem(OLD_STORAGE_KEY) || "{}");
  } catch {
    return {};
  }
}

function useSystemDark() {
  const [dark, setDark] = useState(() => typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches);
  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!mq) return;
    const fn = (e: MediaQueryListEvent) => setDark(e.matches);
    mq.addEventListener("change", fn);
    return () => mq.removeEventListener("change", fn);
  }, []);
  return dark;
}

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const { data: branding } = useBranding();
  const { data: me } = useMe();
  const save = useSavePreferences();
  const [local, setLocal] = useState<Partial<Appearance>>(readLocal);
  const systemDark = useSystemDark();
  const syncedFor = useRef<string | null>(null);
  const saveTimer = useRef<number>();

  // When a user signs in, their saved preferences win over this browser's.
  useEffect(() => {
    if (me && syncedFor.current !== me.id) {
      syncedFor.current = me.id;
      const prefs = me.preferences ?? {};
      if (Object.keys(prefs).length) setLocal((cur) => ({ ...cur, ...(prefs as Partial<Appearance>) }));
    }
  }, [me]);

  const locked = useMemo(() => new Set<LockableAppearance>(branding?.locked_appearance ?? []), [branding?.locked_appearance]);
  const appearance: Appearance = useMemo(() => {
    const hospital: Appearance = {
      ...DEFAULTS,
      theme: branding?.default_theme ?? DEFAULTS.theme,
      density: branding?.default_density ?? DEFAULTS.density,
      radius: branding?.default_radius ?? DEFAULTS.radius,
      font_scale: branding?.default_font_scale ?? DEFAULTS.font_scale,
      font_family: branding?.default_font_family ?? DEFAULTS.font_family,
    };
    // A blank (null) personal choice means "the hospital's default".
    const own = Object.fromEntries(Object.entries(local).filter(([, v]) => v !== null && v !== undefined));
    const mine = { ...hospital, ...own } as Appearance;
    for (const k of locked) (mine as Record<string, unknown>)[k] = (hospital as Record<string, unknown>)[k];
    return mine;
  }, [branding, local, locked]);
  const resolvedTheme = appearance.theme === "system" ? (systemDark ? "dark" : "light") : appearance.theme;
  const effectiveAccent = appearance.accent || branding?.default_accent || "#246BFD";

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("dark", resolvedTheme === "dark");
    root.dataset.density = appearance.density;
    root.dataset.contrast = appearance.contrast;
    root.dataset.reduceMotion = String(appearance.reduce_motion);
    root.style.setProperty("--radius", { sharp: "0.4rem", default: "0.875rem", round: "1.2rem" }[appearance.radius]);
    root.style.setProperty("--root-size", { sm: "14px", md: "15px", lg: "16.5px" }[appearance.font_scale]);
    root.style.setProperty("--font-sans", appearance.font_family === "system" ? "system-ui, -apple-system, 'Segoe UI'" : "'Inter Variable', Inter");
    for (const [k, v] of Object.entries(accentVars(effectiveAccent, resolvedTheme === "dark"))) root.style.setProperty(k, v);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", effectiveAccent);
  }, [appearance, resolvedTheme, effectiveAccent]);

  useEffect(() => {
    setBaseTitle(branding?.product_name);
    const href = branding?.favicon_data_url || branding?.logo_data_url;
    if (href) {
      document.querySelector<HTMLLinkElement>('link[rel="icon"]')?.setAttribute("href", href);
      let touch = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
      if (!touch) {
        touch = Object.assign(document.createElement("link"), { rel: "apple-touch-icon" });
        document.head.appendChild(touch);
      }
      touch.href = href;
    }
  }, [branding?.product_name, branding?.logo_data_url, branding?.favicon_data_url]);

  const update = useCallback(
    (patch: Partial<Appearance>) => {
      patch = Object.fromEntries(Object.entries(patch).filter(([k]) => !locked.has(k as LockableAppearance)));
      if (!Object.keys(patch).length) return;
      setLocal((cur) => {
        const next = { ...cur, ...patch };
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
          localStorage.removeItem(OLD_STORAGE_KEY);
        } catch {
          /* storage unavailable */
        }
        return next;
      });
      if (me) {
        window.clearTimeout(saveTimer.current);
        saveTimer.current = window.setTimeout(() => save.mutate(patch), 400);
      }
    },
    [me, save, locked],
  );

  const reset = useCallback(() => {
    setLocal({});
    try {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(OLD_STORAGE_KEY);
    } catch {
      /* ignore */
    }
    // Back to the hospital's defaults: the person's own choices are cleared.
    if (me) save.mutate({ theme: null, accent: null, density: null, radius: null, font_scale: null, font_family: null, contrast: "normal", reduce_motion: false } as unknown as Preferences);
  }, [me, save]);

  return <AppearanceContext.Provider value={{ appearance, resolvedTheme, effectiveAccent, update, reset, locked }}>{children}</AppearanceContext.Provider>;
}

export function useAppearance() {
  const ctx = useContext(AppearanceContext);
  if (!ctx) throw new Error("useAppearance outside provider");
  return ctx;
}
