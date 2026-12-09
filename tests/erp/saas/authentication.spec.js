import { test, expect } from "@playwright/test";
import {
  tenantA,
  tenantB,
  requireTenantCredentials,
  signInToTenant,
  signInToTenantWithKeycloakCredentials,
} from "./saas-test-support.js";

test.describe("SAAS-AUTH — Keycloak tenant authentication and sessions", () => {
  test("SAAS-AUTH-001: Tenant A administrator authenticates into Tenant A", async ({ page }) => {
    requireTenantCredentials(test, tenantA);
    const session = await signInToTenant(page, tenantA);

    expect(session.user.accountType).toBe("TENANT_USER");
    expect(session.user.tenantSlug).toBe(tenantA.slug);
    expect(session.user.email.toLowerCase()).toBe(tenantA.email.toLowerCase());
    expect(session.user.selectedRoleCode).toBeUndefined();
  });

  test("SAAS-AUTH-002: Tenant B administrator authenticates into Tenant B", async ({ page }) => {
    requireTenantCredentials(test, tenantB);
    const session = await signInToTenant(page, tenantB);

    expect(session.user.accountType).toBe("TENANT_USER");
    expect(session.user.tenantSlug).toBe(tenantB.slug);
    expect(session.user.email.toLowerCase()).toBe(tenantB.email.toLowerCase());
    expect(session.user.selectedRoleCode).toBeUndefined();
  });

  test("SAAS-AUTH-003: Tenant A identity cannot authenticate through the Tenant B workspace", async ({ page }) => {
    requireTenantCredentials(test, tenantA);
    requireTenantCredentials(test, tenantB);
    test.skip(
      tenantA.username.toLowerCase() === tenantB.username.toLowerCase(),
      "This negative case requires distinct Keycloak identities for Tenant A and Tenant B.",
    );

    const session = await signInToTenantWithKeycloakCredentials(page, tenantB, {
      username: tenantA.username,
      password: tenantA.password,
    });

    expect(session?.user?.id).toBeFalsy();
    expect(session?.user?.tenantId).toBeUndefined();
    expect(session?.user?.tenantSlug).toBeUndefined();
    expect(session?.user?.accountType).not.toBe("TENANT_USER");
  });

  test("SAAS-AUTH-004: unauthenticated session does not expose tenant identity", async ({ page }) => {
    const response = await page.request.get("/api/auth/session");

    expect(response.status()).toBe(200);
    const session = await response.json();
    expect(session?.user?.id).toBeFalsy();
    expect(session?.user?.tenantId).toBeUndefined();
    expect(session?.user?.tenantSlug).toBeUndefined();
  });

  test("SAAS-AUTH-005: tenant post-login route rejects an unauthenticated browser", async ({ page }) => {
    await page.goto("/tenant-post-login");
    await expect(page).toHaveURL(/\/login(?:\?|$)/);
  });
});
