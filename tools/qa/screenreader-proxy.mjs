import { createRequire } from "module";
const require = createRequire("/home/user/med-ai-allin/frontend/"); const { chromium } = require("playwright");
const b = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium", args: ["--no-sandbox"] });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
const U="http://localhost:8050";
await p.goto(U+"/login");
await p.getByLabel("Email").fill("ananya.rao@demo-clinic.example"); await p.getByLabel("Password", { exact: true }).fill("Clinic@2026");
await p.getByRole("button", { name: "Continue" }).click(); await p.waitForURL(/\/$/);
const pts = await (await p.request.get(U+"/api/patients?q=Verma")).json(); const id = pts[0].id;
const pages = { home: "/", chart: `/patients/${id}`, results: `/patients/${id}/results`, consult: `/patients/${id}/consultation`, patients: "/patients", worklist: "/worklist", inbox: "/inbox" };
let issues = 0;
for (const [n, u] of Object.entries(pages)) {
  await p.goto(U+u); await p.waitForTimeout(1500);
  // what a screen reader would announce for every interactive element and landmark
  const rep = await p.evaluate(() => {
    const out = []; const vis = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== "hidden"; };
    const name = (e) => (e.getAttribute("aria-label") || (e.getAttribute("aria-labelledby") && e.getAttribute("aria-labelledby").split(" ").map((i) => document.getElementById(i)?.textContent).join(" ")) || e.labels?.[0]?.textContent || e.textContent || e.getAttribute("title") || e.getAttribute("placeholder") || "").trim().replace(/\s+/g, " ");
    document.querySelectorAll("a,button,input,select,textarea,[role=button],[role=tab],[role=switch],[role=combobox],[role=checkbox],[role=menuitem]").forEach((e) => { if (vis(e) && !e.closest("[aria-hidden=true]")) { const nm = name(e); if (!nm) out.push(`unnamed ${e.tagName.toLowerCase()}${e.getAttribute("role") ? "[" + e.getAttribute("role") + "]" : ""} ${e.outerHTML.slice(0, 90)}`); } });
    const h = [...document.querySelectorAll("h1,h2,h3")].filter(vis).map((e) => e.tagName + ":" + e.textContent.trim().slice(0, 30));
    const lm = [...document.querySelectorAll("header,nav,main,aside,footer,[role=banner],[role=navigation],[role=main],[role=region]")].filter(vis).map((e) => (e.getAttribute("role") || e.tagName.toLowerCase()) + (e.getAttribute("aria-label") ? `"${e.getAttribute("aria-label")}"` : ""));
    const imgs = [...document.querySelectorAll("img")].filter((e) => vis(e) && !e.hasAttribute("alt")).length;
    return { out, h1: h.filter((x) => x.startsWith("H1")).length, headings: h.length, lm, imgs, live: document.querySelectorAll("[aria-live],[role=status],[role=alert]").length };
  });
  issues += rep.out.length + rep.imgs;
  console.log(n.padEnd(9), "H1:", rep.h1, "headings:", rep.headings, "landmarks:", [...new Set(rep.lm)].join(" "), "| live regions:", rep.live, "| unnamed controls:", rep.out.length, "| img w/o alt:", rep.imgs);
  rep.out.slice(0, 4).forEach((x) => console.log("   ", x));
}
// consent dialog: announced as a dialog with a name?
await p.goto(U+"/patients"); await p.getByRole("button", { name: /Register new patient|Register patient/ }).first().click();
console.log("dialog name:", await p.getByRole("dialog").first().getAttribute("aria-labelledby").then(async (i) => i ? await p.locator("#" + i.replace(/:/g, "\\:")).textContent() : "none"));
console.log("aria snapshot of the register dialog (first 25 lines):\n" + (await p.getByRole("dialog").ariaSnapshot()).split("\n").slice(0, 25).join("\n"));
console.log("total issues", issues);
await b.close();
