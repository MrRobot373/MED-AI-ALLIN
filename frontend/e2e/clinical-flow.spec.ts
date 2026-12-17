import { expect, test, type Page } from "@playwright/test";

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/$/);
}

test("clinician reviews a chart and asks an evidence-grounded question", async ({ page }) => {
  await signIn(page, "ananya.rao@demo-clinic.example", "Clinic@2026");
  await expect(page.getByText(/Good (morning|afternoon|evening)/).first()).toBeVisible();

  await page.goto("/patients");
  await page.getByText("Kavita Joshi").first().click();
  await expect(page.getByText("LCM-10238").first()).toBeVisible();
  await expect(page.getByText("Diabetic nephropathy").first()).toBeVisible();

  const chart = page.getByRole("navigation", { name: "Patient chart" });
  await chart.getByRole("button", { name: /Orders & results/ }).click();
  await page.getByRole("menuitem", { name: "Results" }).click();
  await expect(page.getByText("Creatinine").first()).toBeVisible();

  await chart.getByRole("button", { name: /^More/ }).click();
  await page.getByRole("menuitem", { name: "Assistant" }).click();
  await page.getByPlaceholder(/Ask about Kavita Joshi/).fill("How has kidney function changed?");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: /Why this answer/ }).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: "R", exact: true }).first()).toBeVisible();
});

test("a wrong-patient document is quarantined and surfaced in the inbox", async ({ page }) => {
  await signIn(page, "ananya.rao@demo-clinic.example", "Clinic@2026");
  await page.goto("/inbox");
  const item = page.getByText("Possible wrong-patient document").first();
  await expect(item).toBeVisible();
  await item.click();
  await expect(page.getByText("This document may belong to another patient")).toBeVisible();
});

test("administrator can test the configured language model", async ({ page }) => {
  await signIn(page, process.env.E2E_ADMIN_EMAIL ?? "admin@demo-clinic.example", process.env.E2E_ADMIN_PASSWORD ?? "Admin@2026");
  await page.request.post("/api/admin/setup/done"); // on a fresh install the first-run wizard would cover the page
  await page.goto("/settings/models");
  await page.getByRole("button", { name: "Test connection" }).click();
  await expect(page.getByText(/Connection (successful|failed)/)).toBeVisible({ timeout: 30_000 });
});

test("viewer accounts are read-only", async ({ page }) => {
  await signIn(page, "rahul.menon@demo-clinic.example", "Audit@2026");
  await page.goto("/patients");
  await expect(page.getByRole("button", { name: "Register patient" })).toHaveCount(0);
});
