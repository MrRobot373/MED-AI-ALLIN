import { createRequire } from "module"; import { execSync } from "child_process";
const require = createRequire("/home/user/med-ai-allin/frontend/"); const { chromium } = require("playwright");
const O="/tmp/claude-0/s/677464601003/scratchpad/print";
const b = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium", args: ["--no-sandbox"] });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
await p.goto("http://localhost:8050/login");
await p.getByLabel("Email").fill("ananya.rao@demo-clinic.example"); await p.getByLabel("Password", { exact: true }).fill("Clinic@2026");
await p.getByRole("button", { name: "Continue" }).click(); await p.waitForURL(/\/$/);
const pts = await (await p.request.get("http://localhost:8050/api/patients?q=Verma")).json(); const id = pts[0].id;
const img = (await (await p.request.get("http://localhost:8050/api/imaging/studies")).json()); const im = (img.items ?? img)[0]?.id;
const ecg = (await (await p.request.get("http://localhost:8050/api/ecg/recordings")).json()); const ec = (ecg.items ?? ecg)[0]?.id;
const pages = { home: "/", patient: `/patients/${id}`, results: `/patients/${id}/results`, rx: `/patients/${id}/prescriptions`, timeline: `/patients/${id}/timeline`, imaging: im && `/imaging/${im}`, ecg: ec && `/ecg/${ec}`, inbox: "/inbox" };
for (const [n, u] of Object.entries(pages)) {
  if (!u) { console.log(n, "no data"); continue; }
  await p.goto("http://localhost:8050" + u); await p.waitForTimeout(1800);
  await p.emulateMedia({ media: "print" });
  await p.pdf({ path: `${O}/p-${n}.pdf`, format: "A4", printBackground: true });
  await p.emulateMedia({ media: "screen" });
  const txt = execSync(`pdftotext -layout ${O}/p-${n}.pdf -`).toString();
  const pg = execSync(`pdfinfo ${O}/p-${n}.pdf | grep Pages`).toString().trim();
  const leaks = ["Skip to main", "Toggle theme", "Clinical decision support", "Back to patients"].filter((t) => txt.includes(t));
  console.log(n.padEnd(9), pg, "chars", txt.length, "chrome leaking:", leaks.join(", ") || "none");
  execSync(`pdftoppm -r 50 -png -f 1 -l 1 ${O}/p-${n}.pdf ${O}/p-${n}`);
}
await b.close();
