// Desktop UX audit: every screen as every role, accessibility (axe), layout at laptop and large-monitor sizes, titles,
// headings, keyboard focus. Needs a running demo (tools/qa/fresh.sh) and the frontend's node_modules.
//   CHROMIUM_PATH=/path/to/chromium node tools/qa/ux-audit.mjs http://localhost:8050 /tmp/ux-out
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const req = createRequire(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../frontend/package.json"));
const { chromium } = req("playwright");
const AxeBuilder = req("@axe-core/playwright").default ?? req("@axe-core/playwright");

const BASE = process.argv[2];
const OUT = process.argv[3];
fs.mkdirSync(`${OUT}/shots`, { recursive: true });
const BIG = "Demo-Hospital@2026-New9";
const ROLES = [
  { who: "admin", email: "admin@demo-clinic.example", pw: "Admin@2026" },
  { who: "doctor", email: "ananya.rao@demo-clinic.example", pw: "Clinic@2026" },
  { who: "desk", email: "meera.pillai@demo-clinic.example", pw: "Desk@2026" },
  { who: "viewer", email: "rahul.menon@demo-clinic.example", pw: "Audit@2026" },
  { who: "radiologist", email: "farah.khan@hospital.example", pw: BIG },
  { who: "cardiologist", email: "arjun.nair@hospital.example", pw: BIG },
  { who: "radiology-desk", email: "sunita.radiology@hospital.example", pw: BIG },
];
const SETTINGS = ["profile", "appearance", "models", "embeddings", "retrieval", "vector", "clinical", "plan", "branding",
  "customization", "print", "branches", "departments", "orders", "imaging", "ecg", "consent", "displays", "users", "roles",
  "mail", "messaging", "security", "integrations", "licence", "backup", "system"];
const TABS = ["", "consult", "orders", "imaging", "ecg", "prescriptions", "letters", "timeline", "documents", "results",
  "medications", "problems", "encounters", "assistant", "tools"];
const SHOT_PATHS = new Set(["/", "/inbox", "/patients", "/worklist", "/imaging", "/ecg", "/ecg/live", "/assistant", "/tools",
  "/library", "/audit", "/admin", "/admin/dashboard", "PT", "PT/consult", "PT/orders", "PT/imaging", "PT/ecg", "PT/prescriptions",
  "PT/timeline", "PT/documents", "PT/results", "PT/medications", "PT/problems", "PT/assistant", "STUDY", "ECGREC",
  "/settings/profile", "/settings/appearance", "/settings/models", "/settings/users", "/settings/roles", "/settings/print",
  "/settings/messaging", "/settings/clinical", "/settings/ecg", "/settings/imaging", "/settings/departments", "/settings/backup",
  "/settings/security", "/settings/integrations", "/settings/branding", "/settings/consent"]);

const results = [];

async function api(page, p) {
  return page.evaluate(async (u) => { const r = await fetch(u); return r.ok ? r.json() : null; }, p);
}

async function inspect(page, vp) {
  return page.evaluate((vp) => {
    const out = {};
    out.title = document.title;
    out.h1 = [...document.querySelectorAll("h1")].map((h) => h.innerText.trim().slice(0, 80));
    const levels = [...document.querySelectorAll("h1,h2,h3,h4,h5,h6")].map((h) => +h.tagName[1]);
    out.headingSkips = levels.some((l, i) => i && l - levels[i - 1] > 1);
    out.landmarks = { main: document.querySelectorAll("main,[role=main]").length, nav: document.querySelectorAll("nav,[role=navigation]").length };
    out.overflowX = document.documentElement.scrollWidth - window.innerWidth;
    const vis = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none"; };
    const cut = [];
    for (const e of document.querySelectorAll("body *")) {
      if (!vis(e)) continue;
      const r = e.getBoundingClientRect();
      if (r.right > window.innerWidth + 2 && getComputedStyle(e).position !== "fixed" && e.children.length === 0 && (e.innerText || "").trim()) cut.push((e.innerText || "").trim().slice(0, 40));
    }
    out.offscreenText = cut.slice(0, 5);
    const small = new Map();
    for (const e of document.querySelectorAll("body *")) {
      if (!vis(e) || e.children.length) continue;
      const t = (e.innerText || "").trim();
      if (!t) continue;
      const fs = parseFloat(getComputedStyle(e).fontSize);
      if (fs < 11.5) small.set(t.slice(0, 30), fs);
    }
    out.smallText = [...small].slice(0, 6);
    const ell = [];
    for (const e of document.querySelectorAll("body *")) {
      if (!vis(e)) continue;
      const s = getComputedStyle(e);
      if (s.textOverflow === "ellipsis" && e.scrollWidth > e.clientWidth + 1) ell.push((e.innerText || e.textContent || "").trim().slice(0, 50));
    }
    out.truncated = ell.slice(0, 8);
    out.truncatedCount = ell.length;
    const tiny = [];
    for (const e of document.querySelectorAll("button,a[href],[role=button],input:not([type=hidden]),select,[role=tab],[role=switch]")) {
      if (!vis(e)) continue;
      const r = e.getBoundingClientRect();
      if (r.height < 24 || r.width < 24) tiny.push(((e.getAttribute("aria-label") || e.innerText || e.title || e.tagName) + "").trim().slice(0, 30) + ` ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    out.tinyTargets = tiny.slice(0, 8);
    out.tinyTargetCount = tiny.length;
    const unnamed = [];
    for (const e of document.querySelectorAll("button,[role=button],a[href]")) {
      if (!vis(e)) continue;
      const n = (e.getAttribute("aria-label") || e.innerText || e.getAttribute("title") || e.querySelector("img")?.alt || "").trim();
      if (!n) unnamed.push(e.outerHTML.slice(0, 100));
    }
    out.unnamedControls = unnamed.slice(0, 5);
    out.textLen = document.body.innerText.trim().length;
    out.visibleButtons = [...document.querySelectorAll("button")].filter(vis).length;
    out.primaryButtons = [...document.querySelectorAll("button")].filter((b) => vis(b) && /bg-primary|bg-strong/.test(b.className)).map((b) => b.innerText.trim()).filter(Boolean).slice(0, 5);
    return out;
  }, vp);
}

async function focusCheck(page) {
  const seen = [];
  await page.evaluate(() => document.activeElement?.blur());
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press("Tab");
    seen.push(await page.evaluate(() => {
      const e = document.activeElement; if (!e || e === document.body) return null;
      const s = getComputedStyle(e);
      const ring = (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) || (s.boxShadow && s.boxShadow !== "none");
      return { el: (e.getAttribute("aria-label") || e.innerText || e.tagName).trim().slice(0, 30), ring: !!ring };
    }));
  }
  return seen;
}

async function signIn(page, r) {
  await page.goto(BASE + "/login");
  await page.getByLabel("Email").fill(r.email);
  await page.getByLabel("Password", { exact: true }).fill(r.pw);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 20000 });
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ["--no-sandbox"] });
async function newCtx(theme, w = 1440, h = 900) {
  return browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, colorScheme: theme });
}

for (const r of ROLES) {
  for (const theme of ["light", "dark"]) {
    if (theme === "dark" && !["admin", "doctor", "desk"].includes(r.who)) continue;
    const ctx = await newCtx(theme);
    const page = await ctx.newPage();
    try { await signIn(page, r); } catch (e) { results.push({ role: r.who, theme, path: "/login", error: String(e).slice(0, 200) }); await ctx.close(); continue; }
    if (r.who === "admin") await page.evaluate(() => fetch("/api/admin/setup/done", { method: "POST" }));
    const pts = (await api(page, "/api/patients?q=Journey")) || [];
    const pid = pts[0]?.id;
    const studies = (await api(page, "/api/imaging/studies")) || {};
    const sid = (Array.isArray(studies) ? studies : studies.studies || [])[0]?.id;
    const recs = (await api(page, "/api/ecg/recordings")) || {};
    const rid = (Array.isArray(recs) ? recs : recs.recordings || [])[0]?.id;
    const navText = await page.evaluate(() => [...document.querySelectorAll("header a, nav a")].map((a) => a.innerText.trim()).filter(Boolean));
    const paths = [["/", "/"], ["/inbox", "/inbox"], ["/patients", "/patients"], ["/worklist", "/worklist"], ["/imaging", "/imaging"], ["/ecg", "/ecg"],
      ["/ecg/live", "/ecg/live"], ["/assistant", "/assistant"], ["/tools", "/tools"], ["/library", "/library"], ["/audit", "/audit"],
      ["/admin", "/admin"], ["/admin/dashboard", "/admin/dashboard"]];
    if (sid) paths.push([`/imaging/${sid}`, "STUDY"]);
    if (rid) paths.push([`/ecg/${rid}`, "ECGREC"]);
    if (pid) for (const t of TABS) paths.push([`/patients/${pid}${t ? "/" + t : ""}`, `PT${t ? "/" + t : ""}`]);
    if (theme === "light") for (const s of SETTINGS) paths.push([`/settings/${s}`, `/settings/${s}`]);
    results.push({ role: r.who, theme, path: "NAV", nav: navText });
    for (const [path, key] of paths) {
      const rec = { role: r.who, theme, path, key };
      const problems = [];
      page.on("pageerror", (e) => problems.push(String(e).slice(0, 200)));
      const t0 = Date.now();
      try {
        await page.goto(BASE + path, { waitUntil: "domcontentloaded", timeout: 30000 });
        await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
        await page.waitForTimeout(350);
        rec.ms = Date.now() - t0;
        rec.landed = new URL(page.url()).pathname;
        Object.assign(rec, await inspect(page));
        const ax = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"]).analyze();
        rec.axe = ax.violations.map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length, help: v.help, sample: v.nodes[0]?.html.slice(0, 140), target: v.nodes[0]?.target?.join(" ") }));
        if (theme === "light") rec.focus = await focusCheck(page);
        if (SHOT_PATHS.has(key)) await page.screenshot({ path: `${OUT}/shots/${r.who}-${theme}-${key.replace(/[^a-z0-9]+/gi, "_") || "home"}.png` });
        rec.pageErrors = problems.splice(0);
      } catch (e) { rec.error = String(e).slice(0, 200); }
      page.removeAllListeners("pageerror");
      results.push(rec);
    }
    await ctx.close();
  }
}
// small and large desktop windows: overflow, truncation, text size on the main screens
for (const [w, h] of [[1024, 768], [1280, 720], [1920, 1080], [2560, 1440]]) {
  for (const r of ROLES.slice(0, 5)) {
    const ctx = await newCtx("light", w, h);
    const page = await ctx.newPage();
    try { await signIn(page, r); } catch { await ctx.close(); continue; }
    const pts = (await api(page, "/api/patients?q=Journey")) || [];
    const pid = pts[0]?.id;
    const list = ["/", "/inbox", "/patients", ...(pid ? [`/patients/${pid}`, `/patients/${pid}/consult`, `/patients/${pid}/orders`, `/patients/${pid}/prescriptions`, `/patients/${pid}/timeline`, `/patients/${pid}/results`] : []), "/settings/profile", "/settings/users", "/settings/print"];
    for (const path of list) {
      const rec = { role: r.who, theme: "light", path, viewport: `${w}x${h}` };
      try {
        await page.goto(BASE + path, { waitUntil: "domcontentloaded" });
        await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
        await page.waitForTimeout(300);
        const i = await inspect(page);
        Object.assign(rec, { overflowX: i.overflowX, offscreenText: i.offscreenText, truncatedCount: i.truncatedCount, truncated: i.truncated, tinyTargetCount: i.tinyTargetCount });
        if ([1024, 2560].includes(w) && ["doctor", "desk"].includes(r.who) && ["/", `/patients/${pid}`, `/patients/${pid}/consult`].includes(path))
          await page.screenshot({ path: `${OUT}/shots/${r.who}-w${w}-${path.replace(/[^a-z0-9]+/gi, "_") || "home"}.png` });
      } catch (e) { rec.error = String(e).slice(0, 160); }
      results.push(rec);
    }
    await ctx.close();
  }
}
await browser.close();
fs.writeFileSync(`${OUT}/audit.json`, JSON.stringify(results, null, 1));
console.log(`${results.length} records`);
