import { expect, type Page } from "@playwright/test";

// Round 1: the administrator no longer signs scans or ECGs, so tests that need a radiologist or a cardiologist make
// one from the built-in role template (once per database) and sign in as them.
export const ADMIN = [process.env.E2E_ADMIN_EMAIL ?? "admin@demo-clinic.example", process.env.E2E_ADMIN_PASSWORD ?? "Admin@2026"] as const;
/** The specialist's password, also asked for again when they sign a report. */
export const SPECIALIST_PASSWORD = "E2e-Specialist-2027!x";
const FINAL = SPECIALIST_PASSWORD;

export async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/$/);
}

/** A person with a role made from the template (e.g. "radiologist", "cardiologist"), signed in. The administrator's
 * session (signed in first) makes them; their own first sign-in chooses the password. */
export async function signInAs(page: Page, template: "radiologist" | "cardiologist"): Promise<void> {
  const email = `e2e.${template}@demo-clinic.example`;
  const req = page.request;
  // already made on this database?
  let r = await req.post("/api/auth/login", { data: { email, password: FINAL } });
  if (!r.ok()) {
    await req.post("/api/auth/login", { data: { email: ADMIN[0], password: ADMIN[1] } });
    const templates = (await (await req.get("/api/roles/templates")).json()) as { key: string; name: string; base_role: string; permissions: string[] }[];
    const t = templates.find((x) => x.key === template)!;
    const roles = (await (await req.get("/api/roles")).json()) as { id: string | null; name: string }[];
    let role = roles.find((x) => x.name === `E2E ${t.name}`);
    if (!role) role = await (await req.post("/api/roles", { data: { name: `E2E ${t.name}`, base_role: t.base_role, permissions: t.permissions } })).json();
    const temp = "E2e-Temporary-2027!x";
    // in every department, so the specialist reads the department's scans and ECGs
    const deps = (await (await req.get("/api/departments")).json()) as { id: string }[];
    const made = await req.post("/api/users", { data: { email, full_name: `Dr E2E ${t.name}`, role_id: role!.id, password: temp, department_ids: deps.map((d) => d.id) } });
    expect(made.ok(), await made.text()).toBeTruthy();
    await req.post("/api/auth/logout");
    r = await req.post("/api/auth/login", { data: { email, password: temp } });
    expect(r.ok(), await r.text()).toBeTruthy();
    const changed = await req.post("/api/auth/me/password", { data: { current_password: temp, new_password: FINAL } });
    expect(changed.ok(), await changed.text()).toBeTruthy();
  }
  await req.post("/api/auth/logout");
  await signIn(page, email, FINAL);
}
