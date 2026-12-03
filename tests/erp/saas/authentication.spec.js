import { test, expect } from "@playwright/test";
import {
  tenantA,
  tenantB,
  requireTenantCredentials,
  signInToTenant,
} from "./saas-test-support.js";

test.describe("SAAS-AUTH — tenant-aware authentication and sessions", () => {
  test("SAAS-AUTH-001: Tenant A administrator signs in with the Tenant A context", async ({ page }) => {
    requireTenantCredentials(test, tenantA);
    const session = await signInToTenant(page, tenantA);

    expect(session.user.tenantSlug).toBe(tenantA.slug);
    expect(session.user.email.toLowerCase()).toBe(tenantA.email.toLowerCase());
  });

  test("SAAS-AUTH-002: Tenant B administrator signs in with the Tenant B context", async ({ page }) => {
    requireTenantCredentials(test, tenantB);
    const session = await signInToTenant(page, tenantB);

    expect(session.user.tenantSlug).toBe(tenantB.slug);
    expect(session.user.email.toLowerCase()).toBe(tenantB.email.toLowerCase());
  });

  test("SAAS-AUTH-003: credentials belonging only to Tenant A cannot authenticate into Tenant B", async ({ page }) => {
    requireTenantCredentials(test, tenantA);
    requireTenantCredentials(test, tenantB);
    test.skip(
      tenantA.email.toLowerCase() === tenantB.email.toLowerCase(),
      "Tenant A and Tenant B use the same email; this cross-tenant negative case requires distinct accounts.",
    );

    await page.goto(`/login?tenant=${encodeURIComponent(tenantB.slug)}`);
    await expect(page.locator('input[name="tenantSlug"]')).toHaveValue(tenantB.slug);
    await page.locator('select[name="roleCode"]').selectOption(tenantB.roleCode);
    await page.locator('input[name="email"]').fill(tenantA.email);
    await page.locator('input[name="password"]').fill(tenantA.password);
    await page.getByRole("button", { name: "Sign in" }).click();

    await expect(page.locator('[role="alert"]').first()).toHaveText("Invalid email or password.");
    await expect(page).toHaveURL(new RegExp(`/login\\?tenant=${tenantB.slug}`));

    const sessionResponse = await page.request.get("/api/auth/session");
    expect(sessionResponse.status()).toBe(200);
    const session = await sessionResponse.json();
    expect(session?.user?.id).toBeFalsy();
    expect(session?.user?.tenantSlug).toBeUndefined();
  });

  test("SAAS-AUTH-004: unknown tenant slug is not offered a login workspace", async ({ page }) => {
    const response = await page.goto("/login?tenant=pw-unknown-tenant-404");
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "Welcome back" })).toHaveCount(0);
  });

  test("SAAS-AUTH-005: unauthenticated session does not expose tenant identity", async ({ page }) => {
    const response = await page.request.get("/api/auth/session");
    expect(response.status()).toBe(200);
    const session = await response.json();
    expect(session?.user?.id).toBeFalsy();
    expect(session?.user?.tenantId).toBeUndefined();
    expect(session?.user?.tenantSlug).toBeUndefined();
  });
});
