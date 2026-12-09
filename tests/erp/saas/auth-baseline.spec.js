import { test, expect } from "@playwright/test";

const keycloakIssuerRaw =
  process.env.KEYCLOAK_ISSUER || "http://localhost:8080/realms/saas-erp";
const keycloakIssuer = keycloakIssuerRaw.endsWith("/")
  ? keycloakIssuerRaw.slice(0, -1)
  : keycloakIssuerRaw;
const baselineTenantSlug =
  process.env.SAAS_BASELINE_TENANT_SLUG ||
  process.env.SAAS_TENANT_A_SLUG ||
  "test-company-one";

test.describe("SAAS-AUTH-BASELINE — Keycloak workspace authentication", () => {
  test("AUTH-001: login page loads with the current workspace-first experience", async ({ page }) => {
    const response = await page.goto("/login");

    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { name: "Welcome to KB ERP" })).toBeVisible();
    await expect(page.locator('input[name="tenant"]')).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
    await expect(page.locator('input[name="email"]')).toHaveCount(0);
    await expect(page.locator('input[name="password"]')).toHaveCount(0);
    await expect(page.locator('select[name="roleCode"]')).toHaveCount(0);
  });

  test("AUTH-002: workspace field is required before submitting", async ({ page }) => {
    await page.goto("/login");

    const workspace = page.locator('input[name="tenant"]');
    await expect(workspace).toHaveAttribute("required", "");
    await expect(workspace).toHaveAttribute("minlength", "2");
    await expect(workspace).toHaveAttribute("maxlength", "120");

    const isValid = await workspace.evaluate((element) =>
      element instanceof HTMLInputElement ? element.checkValidity() : true
    );
    expect(isValid).toBe(false);
  });

  test("AUTH-003: workspace-specific error messages are displayed accessibly", async ({ page }) => {
    await page.goto("/login?error=workspace-not-found");
    console.log(await page.getByRole("alert").first().textContent())
    await expect(page.getByRole("alert").first()).toContainText(
      "We couldn't find an active company workspace"
    );

    await page.goto("/login?error=authentication-unavailable");
    await expect(page.getByRole("alert").first()).toContainText(
      "Secure sign-in is temporarily unavailable"
    );
  });

  test("AUTH-004: Keycloak publishes a reachable OIDC discovery document", async ({ request }) => {
    const response = await request.get(`${keycloakIssuer}/.well-known/openid-configuration`);

    expect(response.status()).toBe(200);
    const discovery = await response.json();
    expect(discovery.issuer).toBe(keycloakIssuer);
    expect(discovery.authorization_endpoint).toContain("/protocol/openid-connect/auth");
    expect(discovery.token_endpoint).toContain("/protocol/openid-connect/token");
  });

  test("AUTH-005: an unknown workspace is rejected without creating a session", async ({ page }) => {
    await page.goto("/login");
    await page.locator('input[name="tenant"]').fill("pw-unknown-workspace-baseline-404");
    await page.getByRole("button", { name: "Sign in" }).click();

    await expect(page).toHaveURL(/\/login\?error=workspace-not-found$/);
    await expect(page.getByRole("alert").first()).toContainText(
      "We couldn't find an active company workspace"
    );

    const sessionResponse = await page.request.get("/api/auth/session");
    expect(sessionResponse.status()).toBe(200);
    const session = await sessionResponse.json();
    expect(session?.user?.id).toBeFalsy();
    expect(session?.user?.tenantId).toBeUndefined();
  });

  test("AUTH-006: a registered workspace hands off authentication to Keycloak", async ({ page }) => {
    test.setTimeout(45_000);

    await page.goto("/login");
    await page.locator('input[name="tenant"]').fill(baselineTenantSlug);
    await page.getByRole("button", { name: "Sign in" }).click();

    const expectedOrigin = new URL(keycloakIssuer).origin;
    await expect
      .poll(() => {
        try {
          return new URL(page.url()).origin;
        } catch {
          return "";
        }
      }, { timeout: 30_000 })
      .toBe(expectedOrigin);

    await expect(page).toHaveURL(/\/protocol\/openid-connect\/auth/);
  });

  test("AUTH-007: unauthenticated users cannot open the protected dashboard", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login(?:\?|$)/);
  });

  test("AUTH-008: unauthenticated session endpoint exposes no tenant identity", async ({ page }) => {
    const response = await page.request.get("/api/auth/session");

    expect(response.status()).toBe(200);
    const session = await response.json();
    expect(session?.user?.id).toBeFalsy();
    expect(session?.user?.tenantId).toBeUndefined();
    expect(session?.user?.tenantSlug).toBeUndefined();
  });
});
