import { createRequire } from "node:module";
// Full axe sweep: 3 roles x ~37 screens. Needs a demo from fresh.sh. THEME=dark for the dark theme.
import { launch, signIn } from "./flow-lib.mjs";
const BASE = process.env.UXBASE ?? "http://localhost:8050";
const req = createRequire("/home/user/med-ai-allin/frontend/package.json");
const AxeBuilder = req("@axe-core/playwright").default ?? req("@axe-core/playwright");
const who = [["admin@demo-clinic.example","Admin@2026"],["ananya.rao@demo-clinic.example","Clinic@2026"],["meera.pillai@demo-clinic.example","Desk@2026"]];
const theme = process.env.THEME ?? "light";
const agg = {};
for (const [e,pw] of who) {
  const { browser, page } = await launch();
  await signIn(page, e, pw);
  if (theme === "dark") { await page.getByRole("button", { name: /theme/i }).first().click(); await page.waitForTimeout(400); }
  const pts = await page.evaluate(async () => (await (await fetch("/api/patients?q=Verma")).json()));
  const pid = pts[0].id;
  const tabs = ["", "/consultation", "/orders", "/results", "/imaging", "/ecg", "/documents", "/prescriptions", "/medications", "/timeline", "/encounters", "/problems", "/letters", "/assistant", "/tools"].map((t) => `/patients/${pid}${t}`);
  const pages = ["/", "/patients", "/inbox", "/assistant", "/library", "/audit", "/worklist", "/imaging", "/ecg", "/ecg/live", "/queue", "/admin/dashboard", "/settings/profile", "/settings/print", "/settings/clinical", "/settings/models", "/settings/retrieval", "/settings/branding", "/settings/users", "/settings/orders", "/settings/departments", "/settings/customization", ...tabs];
  for (const p of pages) {
    try { await page.goto(BASE + p); await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {}); await page.waitForTimeout(500); } catch { continue; }
    if (!page.url().includes(p.split("?")[0]) && p !== "/") continue;
    const r = await new AxeBuilder({ page }).analyze();
    for (const v of r.violations) {
      const k = `${v.impact} ${v.id}`; agg[k] ??= { n: 0, pages: new Set(), ex: [] };
      agg[k].n += v.nodes.length; agg[k].pages.add(p.replace(pid, "ID"));
      for (const n of v.nodes.slice(0, 2)) if (agg[k].ex.length < 6) agg[k].ex.push(`${p.replace(pid,"ID")} :: ${n.target.join(" ").slice(0,90)} :: ${n.html.replace(/class="[^"]*"/g, "").slice(0, 120)} :: ${(n.any[0]?.message || n.all[0]?.message || "").slice(0, 110)}`);
    }
  }
  await browser.close();
}
for (const [k, v] of Object.entries(agg).sort()) { console.log(`\n## ${k}: ${v.n} nodes on ${v.pages.size} pages: ${[...v.pages].slice(0,12).join(" ")}`); v.ex.forEach((x) => console.log("   ", x)); }
