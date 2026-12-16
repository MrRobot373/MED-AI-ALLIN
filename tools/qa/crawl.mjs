// Visits every screen as each role on a live demo server and records what goes wrong.
// node crawl.mjs http://localhost:8050 out-dir
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import fs from "node:fs";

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
const PATIENT_TABS = ["", "consult", "orders", "imaging", "ecg", "prescriptions", "letters", "timeline", "documents", "results",
  "medications", "problems", "encounters", "assistant", "tools"];

const findings = [];
const visited = [];

async function api(page, path) {
  return page.evaluate(async (p) => { const r = await fetch(p); return r.ok ? r.json() : null; }, path);
}

async function visit(page, role, path, viewport) {
  const problems = [];
  const onConsole = (m) => { if (m.type() === "error") problems.push({ kind: "console", text: m.text().slice(0, 300) }); };
  const onError = (e) => problems.push({ kind: "page error", text: String(e).slice(0, 300) });
  const onResponse = (r) => {
    const s = r.status();
    const u = new URL(r.url());
    if (u.origin !== new URL(BASE).origin) return;
    if (s >= 500) problems.push({ kind: `HTTP ${s}`, text: `${r.request().method()} ${u.pathname}${u.search}` });
    else if (s >= 400 && ![401, 403, 404].includes(s)) problems.push({ kind: `HTTP ${s}`, text: `${r.request().method()} ${u.pathname}${u.search}` });
  };
  page.on("console", onConsole); page.on("pageerror", onError); page.on("response", onResponse);
  const t0 = Date.now();
  try {
    await page.goto(BASE + path, { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => problems.push({ kind: "slow", text: "network not idle after 15 s" }));
    await page.waitForTimeout(400);
    const body = await page.locator("body").innerText().catch(() => "");
    for (const marker of ["Something went wrong", "Unexpected Application Error", "Cannot read properties", "is not a function", "undefined is not"]) {
      if (body.includes(marker)) problems.push({ kind: "error screen", text: marker });
    }
    if (!body.trim()) problems.push({ kind: "blank page", text: "no text on the page" });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (viewport === "phone" && overflow > 8) problems.push({ kind: "layout", text: `content is ${overflow}px wider than the phone screen` });
    const ms = Date.now() - t0;
    if (ms > 8000) problems.push({ kind: "slow", text: `${ms} ms to settle` });
    const name = `${role}-${viewport}-${path.replace(/[^a-z0-9]+/gi, "_").slice(0, 60) || "home"}`;
    if (problems.length || viewport === "phone") await page.screenshot({ path: `${OUT}/shots/${name}.png` }).catch(() => {});
    visited.push({ role, viewport, path, ms, landed: new URL(page.url()).pathname, problems: problems.length });
  } catch (e) {
    problems.push({ kind: "navigation", text: String(e).slice(0, 200) });
  } finally {
    page.off("console", onConsole); page.off("pageerror", onError); page.off("response", onResponse);
  }
  for (const p of problems) findings.push({ role, viewport, path, ...p });
}

async function signIn(page, r) {
  await page.goto(BASE + "/login");
  await page.getByLabel("Email").fill(r.email);
  await page.getByLabel("Password", { exact: true }).fill(r.pw);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 20000 });
}

const browser = await chromium.launch();
for (const r of ROLES) {
  for (const viewport of ["desktop", "phone"]) {
    if (viewport === "phone" && !["doctor", "desk", "radiologist"].includes(r.who)) continue;
    const ctx = await browser.newContext(viewport === "phone"
      ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 }
      : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    try { await signIn(page, r); } catch (e) { findings.push({ role: r.who, viewport, path: "/login", kind: "sign-in", text: String(e).slice(0, 200) }); await ctx.close(); continue; }
    if (r.who === "admin") await page.evaluate(() => fetch("/api/admin/setup/done", { method: "POST" }));
    const pts = (await api(page, "/api/patients?q=Journey")) || (await api(page, "/api/patients")) || [];
    const pid = pts[0]?.id;
    const studies = (await api(page, "/api/imaging/studies")) || [];
    const sid = (Array.isArray(studies) ? studies : studies.items || [])[0]?.id;
    const recs = (await api(page, "/api/ecg/recordings")) || [];
    const rid = (Array.isArray(recs) ? recs : recs.items || [])[0]?.id;
    const wls = (await api(page, "/api/worklists")) || [];
    const did = (Array.isArray(wls) ? wls : wls.departments || [])[0]?.id;
    const paths = ["/", "/inbox", "/patients", "/worklist", "/imaging", "/ecg", "/ecg/live", "/assistant", "/tools", "/library",
      "/audit", "/admin", "/admin/dashboard"];
    if (did) paths.push(`/worklist/${did}`);
    if (sid) paths.push(`/imaging/${sid}`);
    if (rid) paths.push(`/ecg/${rid}`);
    if (pid) for (const t of PATIENT_TABS) paths.push(`/patients/${pid}${t ? "/" + t : ""}`);
    if (viewport === "desktop") for (const s of SETTINGS) paths.push(`/settings/${s}`);
    for (const p of viewport === "phone" ? paths.filter((x) => !x.startsWith("/settings")).slice(0, 22) : paths) await visit(page, r.who, p, viewport);
    await ctx.close();
  }
}
// The provider's console
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.goto(BASE + "/platform/login");
  await page.getByLabel("Email").fill("owner@med-ai.test");
  await page.getByLabel("Password", { exact: true }).fill("Console-Pass-2026!x");
  await page.getByRole("button", { name: /Continue|Sign in/ }).click();
  await page.waitForTimeout(2500);
  const hs = (await api(page, "/api/platform/hospitals")) || [];
  for (const p of ["/platform", "/platform/hospitals", ...(hs[0] ? [`/platform/hospitals/${hs[0].id}`] : []), "/platform/packages",
    "/platform/gateway", "/platform/audit", "/platform/team"]) await visit(page, "console", p, "desktop");
  await ctx.close();
}
// Public pages
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  for (const p of ["/login", "/platform/login", "/display/not-a-real-key", "/phone/not-a-real-token"]) await visit(page, "anonymous", p, "desktop");
  await ctx.close();
}
await browser.close();
fs.writeFileSync(`${OUT}/crawl.json`, JSON.stringify({ visited, findings }, null, 1));
console.log(`${visited.length} screens visited, ${findings.length} problems`);
const by = {};
for (const f of findings) { const k = `${f.kind} | ${f.text}`; (by[k] ??= []).push(`${f.role}/${f.viewport} ${f.path}`); }
for (const [k, v] of Object.entries(by).sort((a, b) => b[1].length - a[1].length)) console.log(`${v.length}× ${k}\n    e.g. ${v.slice(0, 3).join(" ; ")}`);
