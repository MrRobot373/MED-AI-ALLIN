import { expect, test, type Page } from "@playwright/test";

// Imaging (M6): a scan is uploaded from the chart, the AI drafts the report, and it is checked and signed.
// The administrator stands in for the radiologist; run against a stack started with `use-mock-ai`.
const ADMIN = [process.env.E2E_ADMIN_EMAIL ?? "admin@demo-clinic.example", process.env.E2E_ADMIN_PASSWORD ?? "Admin@2026"] as const;

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/$/);
}

/** A small grey "chest film" drawn in the browser, so the test needs no fixture file. */
async function fakeXray(page: Page): Promise<Buffer> {
  const dataUrl = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 512; c.height = 560;
    const g = c.getContext("2d")!;
    g.fillStyle = "#141414"; g.fillRect(0, 0, 512, 560);
    g.fillStyle = "#5a5a5a"; g.beginPath(); g.ellipse(150, 280, 90, 200, 0, 0, Math.PI * 2); g.ellipse(362, 280, 90, 200, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#c8c8c8"; g.beginPath(); g.ellipse(270, 360, 80, 110, 0, 0, Math.PI * 2); g.fill();
    return c.toDataURL("image/png");
  });
  return Buffer.from(dataUrl.split(",")[1], "base64");
}

test("a chest X-ray uploaded from the chart gets an AI draft, is signed, and the report PDF is ready", async ({ page }) => {
  await signIn(page, ...ADMIN);
  const me = await (await page.request.get("/api/auth/me")).json();
  test.skip(!(me.modules ?? []).includes("imaging"), "imaging is not switched on for this hospital");
  await page.request.post("/api/admin/setup/done"); // a fresh install opens the set-up wizard first
  const stamp = Date.now().toString().slice(-6);
  const patient = await (await page.request.post("/api/patients", { data: { first_name: "Imaging", last_name: `Check ${stamp}`, mrn: `E2E-IMG-${stamp}`, sex: "male" } })).json();
  await page.request.post(`/api/patients/${patient.id}/consent`, { data: { purposes: ["records", "ai"], decision: "given", method: "verbal", witness: "E2E" } });

  await page.goto(`/patients/${patient.id}/imaging`);
  await page.getByRole("button", { name: "Upload" }).click();
  await page.locator("[role=dialog] input[type=file]").first().setInputFiles({ name: "chest-xray.png", mimeType: "image/png", buffer: await fakeXray(page) });
  await page.getByRole("dialog").getByLabel("Body part").fill("chest");
  await page.getByRole("dialog").getByRole("combobox").filter({ hasText: "Detect" }).first().click();
  await page.getByRole("option", { name: "X-ray", exact: true }).click();
  await page.getByTestId("study-upload-submit").click();

  await expect(page).toHaveURL(/\/imaging\/[0-9a-f]+$/);
  await expect(page.getByTestId("viewer-image")).toBeVisible();
  await expect(page.getByTestId("study-status")).toHaveText(/Draft to check/, { timeout: 30_000 });
  await expect(page.getByTestId("finding").first()).toBeVisible();

  const impression = page.getByTestId("impression");
  await impression.fill(`${await impression.inputValue()}\nChecked in the end-to-end test.`);
  await page.getByTestId("save-draft").click();
  await page.getByTestId("sign-open").click();
  await page.getByTestId("sign-password").fill(ADMIN[1]);
  await page.getByTestId("sign-submit").click();
  await expect(page.getByTestId("study-status")).toHaveText("Signed", { timeout: 15_000 });

  const studyId = page.url().split("/imaging/")[1];
  const pdf = await page.request.get(`/api/imaging/studies/${studyId}/report.pdf`);
  expect(pdf.status()).toBe(200);
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");

  await page.goto(`/patients/${patient.id}/imaging`);
  await expect(page.getByTestId("patient-scans")).toContainText("Checked in the end-to-end test.");
});
