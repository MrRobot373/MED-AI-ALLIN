import { createRequire } from "node:module";
const { chromium } = createRequire("/home/user/med-ai-allin/frontend/package.json")("playwright");
export const BASE = process.env.UXBASE ?? "http://localhost:8050";
export async function launch(w = 1440, h = 900, theme = "light") {
  const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium", args: ["--no-sandbox"] });
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, colorScheme: theme });
  await ctx.addInitScript(() => {
    window.__ux = { clicks: 0, keys: 0, tabs: 0 };
    addEventListener("click", (e) => { if (e.isTrusted) window.__ux.clicks++; }, true);
    addEventListener("keydown", (e) => { if (e.isTrusted) { if (e.key === "Tab") window.__ux.tabs++; else if (e.key.length === 1 || e.key === "Enter" || e.key === "Backspace") window.__ux.keys++; } }, true);
  });
  const page = await ctx.newPage();
  return { browser, ctx, page };
}
export async function signIn(page, email, pw) {
  await page.goto(BASE + "/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(pw);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
}
export const counts = (page) => page.evaluate(() => ({ ...window.__ux }));
export async function interactive(page, scope = "body") {
  return page.evaluate((scope) => {
    const root = document.querySelector(scope) || document.body;
    const vis = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== "hidden"; };
    return [...root.querySelectorAll("button,a[href],input:not([type=hidden]),select,textarea,[role=tab],[role=combobox],[role=switch]")].filter(vis)
      .map((e) => `${e.tagName.toLowerCase()}${e.type ? "[" + e.type + "]" : ""} "${(e.getAttribute("aria-label") || e.innerText || e.placeholder || e.value || "").trim().replace(/\s+/g, " ").slice(0, 50)}"`);
  }, scope);
}
