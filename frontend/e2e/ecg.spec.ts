import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// ECG (M8): a 12-lead ECG ordered by the doctor is uploaded, pre-read by the engine, reviewed and signed, and the
// doctor sees the result; a Holter strip is paged through and a beat relabelled. The administrator stands in for
// the cardiologist. The engine runs on the server, so no AI stand-in is needed.
const ADMIN = [process.env.E2E_ADMIN_EMAIL ?? "admin@demo-clinic.example", process.env.E2E_ADMIN_PASSWORD ?? "Admin@2026"] as const;
const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url));

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/$/);
}

async function setUp(page: Page, tag: string) {
  await signIn(page, ...ADMIN);
  const me = await (await page.request.get("/api/auth/me")).json();
  test.skip(!(me.modules ?? []).includes("ecg"), "ECG is not switched on for this hospital");
  await page.request.post("/api/admin/setup/done"); // a fresh install opens the set-up wizard first
  const stamp = Date.now().toString().slice(-6);
  return (await (await page.request.post("/api/patients", { data: { first_name: "Ecg", last_name: `${tag} ${stamp}`, mrn: `E2E-${tag}-${stamp}`, sex: "female" } })).json()) as { id: string };
}

test("an ordered 12-lead ECG is uploaded, reviewed, signed and answers the order", async ({ page }) => {
  const patient = await setUp(page, "ECG");
  const cat = await (await page.request.get("/api/order-catalogue", { params: { q: "ECG (12-lead)" } })).json();
  test.skip(!cat.items?.length, "no ECG test in the order catalogue");
  const order = await (await page.request.post(`/api/patients/${patient.id}/orders`, { data: { catalogue_id: cat.items[0].id, reason: "Chest pain since morning" } })).json();

  await page.goto(`/patients/${patient.id}/ecg`);
  await page.getByTestId("patient-ecg-upload").click();
  await page.locator("[role=dialog] input[type=file]").first().setInputFiles({ name: "ecg.csv", mimeType: "text/csv", buffer: fixture("ecg-12lead.csv") });
  await page.getByTestId("ecg-upload-submit").click();

  await expect(page).toHaveURL(/\/ecg\/[0-9a-f]+$/);
  await expect(page.getByTestId("ecg-status")).toHaveText(/To read/, { timeout: 60_000 });
  await expect(page.getByTestId("ecg-trace")).toBeVisible();
  await expect(page.getByText(/Chest pain since morning/)).toBeVisible();
  await expect(page.getByTestId("ecg-statement").first()).toBeVisible();

  await page.getByRole("radio", { name: "Median beats" }).click();
  await expect(page.getByRole("img", { name: "Median beats" })).toBeVisible();

  await page.getByTestId("ecg-statement").first().getByTestId("ecg-reject").click();
  await page.getByTestId("ecg-accept-rest").click();
  await page.getByTestId("ecg-measure-qt_ms").fill("372");
  await page.getByTestId("ecg-note").fill("Checked in the end-to-end test.");
  await page.getByTestId("ecg-save").click();
  await expect(page.getByTestId("ecg-status")).toHaveText("Being read");

  await page.getByTestId("ecg-sign").click();
  await page.getByTestId("ecg-sign-password").fill(ADMIN[1]);
  await page.getByTestId("ecg-sign-submit").click();
  await expect(page.getByTestId("ecg-status")).toHaveText("Signed", { timeout: 20_000 });

  const id = page.url().split("/ecg/")[1];
  const pdf = await page.request.get(`/api/ecg/recordings/${id}/report.pdf`);
  expect(pdf.status()).toBe(200);
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
  const hl7 = await (await page.request.get(`/api/ecg/recordings/${id}/hl7`)).text();
  expect(hl7).toContain("ORU^R01");
  expect(hl7).toContain("|372|");

  const orders = await (await page.request.get(`/api/patients/${patient.id}/orders`)).json();
  expect(orders.find((o: { id: string }) => o.id === order.id).status).toBe("verified");
  await page.goto(`/patients/${patient.id}/orders`);
  await expect(page.getByTestId("order-open-ecg")).toContainText("View the ECG");
  await page.goto(`/patients/${patient.id}/ecg`);
  await expect(page.getByTestId("patient-ecgs")).toContainText("Signed");
});

test("a Holter strip is paged through and a beat is relabelled", async ({ page }) => {
  const patient = await setUp(page, "HOL");
  await page.goto(`/patients/${patient.id}/ecg`);
  await page.getByTestId("patient-ecg-upload").click();
  await page.locator("[role=dialog] input[type=file]").first().setInputFiles({ name: "holter.csv", mimeType: "text/csv", buffer: fixture("holter-strip.csv") });
  await page.getByTestId("ecg-upload-submit").click();
  await expect(page).toHaveURL(/\/ecg\/[0-9a-f]+$/);
  await expect(page.getByTestId("holter-strip")).toBeVisible({ timeout: 60_000 });

  const v = Number(await page.getByTestId("holter-count-V").textContent());
  await page.getByTestId("holter-next").click();
  const normal = page.locator('[data-testid=holter-beat][data-label="N"]').first();
  await normal.click();
  await page.getByTestId("relabel-V").click();
  await expect(page.getByTestId("holter-count-V")).toHaveText(String(v + 1));
});
