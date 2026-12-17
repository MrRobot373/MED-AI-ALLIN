import { defineConfig, devices } from "@playwright/test";

// Runs against an already-running, seeded stack:
//   backend: python -m app.seed demo  (optionally `use-mock-ai` first) then uvicorn
//   E2E_BASE_URL defaults to the backend serving the built UI on :8000.
export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  retries: 0,
  // E2E_BROWSER=firefox|webkit repeats the suite in another engine (default chromium)
  projects: [{ name: process.env.E2E_BROWSER ?? "chromium", use: { ...devices[{ firefox: "Desktop Firefox", webkit: "Desktop Safari" }[process.env.E2E_BROWSER ?? ""] ?? "Desktop Chrome"] } }],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:8000",
    ignoreHTTPSErrors: !!process.env.E2E_INSECURE_TLS, // the clinic's own certificate authority is not trusted by the test browser
    viewport: { width: 1440, height: 900 },
    trace: "retain-on-failure",
    launchOptions: process.env.CHROMIUM_PATH && !process.env.E2E_BROWSER ? { executablePath: process.env.CHROMIUM_PATH } : undefined,
  },
});
