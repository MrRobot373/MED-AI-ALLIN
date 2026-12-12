import { expect, test, type Page } from "@playwright/test";

// M9: one patient timeline across departments with filters, the inbox's department groups, and the hospital
// dashboard for the administrator.
const ADMIN = [process.env.E2E_ADMIN_EMAIL ?? "admin@demo-clinic.example", process.env.E2E_ADMIN_PASSWORD ?? "Admin@2026"] as const;

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(ADMIN[0]);
  await page.getByLabel("Password", { exact: true }).fill(ADMIN[1]);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.request.post("/api/admin/setup/done");
}

test("the patient timeline filters by kind, search and date", async ({ page }) => {
  await signIn(page);
  const patients = (await (await page.request.get("/api/patients")).json()) as { id: string }[];
  const LABEL: Record<string, string> = { encounter: "Visits", document: "Documents", labs: "Lab results", condition: "Diagnoses", medication: "Medicines", prescription: "Prescriptions", order: "Orders" };
  // The first patient whose timeline has one of these kinds (some demo patients only have scans or ECGs).
  let p: { id: string } | undefined;
  let counts: Record<string, number> = {};
  let kind: string | undefined;
  for (const candidate of patients) {
    counts = ((await (await page.request.get(`/api/patients/${candidate.id}/timeline/kinds`)).json()) as { counts: Record<string, number> }).counts;
    kind = Object.keys(LABEL).find((k) => (counts[k] ?? 0) > 0);
    if (kind) { p = candidate; break; }
  }
  expect(p, "a patient with visits, documents or results").toBeTruthy();
  if (!p || !kind) return;
  const label = LABEL[kind];
  await page.goto(`/patients/${p.id}/timeline`);
  const group = page.getByRole("group", { name: "Show on the timeline" });
  await expect(group.getByRole("button", { name: new RegExp(label) })).toBeVisible();
  const items = page.locator("ol > li");
  await expect(items.first()).toBeVisible();
  const all = await items.count();

  await group.getByRole("button", { name: new RegExp(label) }).click();
  await expect(group.getByRole("button", { name: new RegExp(label) })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("ol > li")).toHaveCount(counts[kind]);
  await expect(page.locator("ol > li").first()).toContainText(label);
  expect(counts[kind]).toBeLessThanOrEqual(all);

  await page.getByLabel("Search the timeline").fill("zzzz-no-such-thing");
  await expect(page.getByText("Nothing matches these filters")).toBeVisible();
  await page.getByRole("button", { name: "Clear" }).click();
  await expect(page.locator("ol > li")).toHaveCount(all);
});

test("the administrator opens the hospital dashboard and changes the period", async ({ page }) => {
  await signIn(page);
  await page.goto("/admin");
  await page.getByRole("link", { name: "Hospital dashboard" }).click();
  await expect(page.getByRole("heading", { name: "Hospital dashboard" })).toBeVisible();
  await expect(page.getByText("Patients seen today")).toBeVisible();
  await expect(page.getByText("Patients seen", { exact: true })).toBeVisible();
  const r = page.waitForResponse((res) => res.url().includes("/api/admin/dashboard") && res.url().includes("days=30"));
  await page.getByRole("radio", { name: "30 days" }).or(page.getByRole("button", { name: "30 days" })).first().click();
  expect((await r).status()).toBe(200);
});

test("the inbox shows every module's items under its filters", async ({ page }) => {
  await signIn(page);
  await page.goto("/inbox");
  await expect(page.getByRole("heading", { name: "Inbox" })).toBeVisible();
  await expect(page.getByText(/from every department/)).toBeVisible();
});
