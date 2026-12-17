import { expect, test, type Page } from "@playwright/test";

// Desktop usability that is easy to lose by accident: tab titles, keyboard entry, a header that fits laptop windows,
// focus returning after a dialog, and an explanation when someone is sent away from a page.
const ADMIN = [process.env.E2E_ADMIN_EMAIL ?? "admin@demo-clinic.example", process.env.E2E_ADMIN_PASSWORD ?? "Admin@2026"] as const;
const DESK = ["meera.pillai@demo-clinic.example", "Desk@2026"] as const;

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.request.post("/api/admin/setup/done");
}

test("each screen has its own browser tab title", async ({ page }) => {
  await signIn(page, ...ADMIN);
  for (const [path, title] of [["/", /^Dashboard · /], ["/patients", /^Patients · /], ["/inbox", /^Inbox · /], ["/settings/users", /^Settings — Users · /]] as const) {
    await page.goto(path);
    await expect(page).toHaveTitle(title);
  }
  const patients = (await (await page.request.get("/api/patients")).json()) as { id: string; first_name: string; last_name: string }[];
  await page.goto(`/patients/${patients[0].id}/orders`);
  await expect(page).toHaveTitle(new RegExp(`^${patients[0].first_name} ${patients[0].last_name} — Orders · `));
});

test("the first Tab stop skips to the main content", async ({ page }) => {
  await signIn(page, ...ADMIN);
  await page.goto("/patients");
  const skip = page.getByRole("link", { name: "Skip to main content" });
  await expect(skip).toBeAttached(); // the page has loaded
  await expect(page.getByRole("heading", { name: "Patients", level: 1 })).toBeVisible();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("Tab");
  await expect(skip).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("main#main")).toBeFocused();
});

test("the whole header, with the account menu, fits a 1280 and a 1024 wide window", async ({ page }) => {
  await signIn(page, ...ADMIN); // the person with the most menu items
  for (const width of [1366, 1280, 1024]) {
    await page.setViewportSize({ width, height: 768 });
    await page.goto("/");
    const box = await page.getByRole("button", { name: /account menu/ }).boundingBox();
    expect(box, `account menu at ${width}px`).not.toBeNull();
    expect(box!.x + box!.width, `account menu inside a ${width}px window`).toBeLessThanOrEqual(width);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `page wider than a ${width}px window`).toBeLessThanOrEqual(0);
  }
});

test("closing a dialog gives focus back to the button that opened it", async ({ page }) => {
  await signIn(page, ...ADMIN);
  await page.goto("/patients");
  const open = page.getByRole("button", { name: "Register patient" });
  await open.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(open).toBeFocused();
});

test("someone sent away from a page they may not open is told why", async ({ page }) => {
  await signIn(page, ...DESK);
  await page.goto("/audit");
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText(/Your role does not include/)).toBeVisible();
});
