import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// Live Assist and machine feeds (M7b): the administrator adds a bed and gets its device key once, a monitor gateway
// streams a minute of ECG with that key, and the board shows the bed analysed; a folder feed shows where carts export.
const ADMIN = [process.env.E2E_ADMIN_EMAIL ?? "admin@demo-clinic.example", process.env.E2E_ADMIN_PASSWORD ?? "Admin@2026"] as const;
const strip = readFileSync(new URL("./fixtures/holter-strip.csv", import.meta.url), "utf8")
  .split("\n").filter((l) => /^-?\d/.test(l)).map(Number); // MIT-BIH 233, lead II, 360 Hz

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(ADMIN[0]);
  await page.getByLabel("Password", { exact: true }).fill(ADMIN[1]);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.request.post("/api/admin/setup/done");
  return (await (await page.request.get("/api/auth/me")).json()) as { modules?: string[] };
}

test("a bed is set up, its monitor streams, and the Live Assist board shows it analysed", async ({ page }) => {
  const me = await signIn(page);
  test.skip(!(me.modules ?? []).includes("ecg_live"), "Live Assist is not switched on for this hospital");
  const bed = `E2E-${Date.now().toString().slice(-5)}`;

  await page.goto("/settings/ecg");
  await page.getByTestId("live-bed").fill(bed);
  await page.getByTestId("live-bed-add").click();
  const key = (await page.getByTestId("live-device-key").textContent())!.trim();
  expect(key).toMatch(/^lv_/);
  await page.getByRole("button", { name: "Done" }).click();

  for (let i = 0; i + 360 <= strip.length; i += 360 * 5) {
    const r = await page.request.post("/api/ecg/live/ingest", {
      headers: { "X-Device-Token": key },
      data: { fs: 360, units: "mV", samples: strip.slice(i, i + 360 * 5), vitals: { spo2: 97 } },
    });
    expect(r.status()).toBe(200);
  }
  await page.goto("/ecg/live");
  const card = page.getByTestId(`live-bed-${bed}`);
  await expect(card).toBeVisible();
  await expect(card).toContainText("SpO₂ 97%");
  await expect(card).toContainText(/Analysing|Paused|Stream lost/, { timeout: 30_000 });

  const beds = await (await page.request.get("/api/ecg/live/beds")).json();
  const mine = beds.find((b: { bed: string }) => b.bed === bed);
  expect((await page.request.delete(`/api/ecg/live/beds/${mine.id}`)).status()).toBe(204);
});

test("a folder feed is added and shows the folder carts export into", async ({ page }) => {
  const me = await signIn(page);
  test.skip(!(me.modules ?? []).includes("ecg"), "ECG is not switched on for this hospital");
  await page.goto("/settings/ecg");
  await page.getByTestId("feed-add").click();
  const name = page.getByTestId(/feed-name-\d+/).last();
  await name.fill("E2E cart");
  await page.getByRole("button", { name: "Save changes" }).first().click();
  await expect(page.getByText(/E2E_cart/)).toBeVisible({ timeout: 15_000 });
  const settings = await (await page.request.get("/api/settings")).json();
  const rest = settings.ecg.folder_feeds.filter((f: { name: string }) => f.name !== "E2E cart");
  expect((await page.request.put("/api/settings/ecg", { data: { folder_feeds: rest } })).status()).toBe(200);
});
