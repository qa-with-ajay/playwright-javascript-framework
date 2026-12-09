import { test, expect } from "@playwright/test";
import { config } from "../../../fixtures/erp-fixtures.js";
import { tenantA, tenantB } from "./saas-test-support.js";

const registrationBody = {
  companyName: "Playwright SaaS Validation",
  tenantSlug: "pw-validation-workspace",
  adminName: "Playwright Test Admin",
  email: "pw-validation-admin@example.invalid",
};

async function getPublicPlanPriceId(page, test) {
  await page.goto("/register");
  const option = page.locator('select[name="planPriceId"] option').first();
  const planPriceId = await option.getAttribute("value").catch(() => null);
  test.skip(!planPriceId, "No public registration plan is configured in the local Control Plane.");
  return planPriceId;
}

test.describe("SAAS-REG — safe tenant registration validation", () => {
  test("SAAS-REG-001: registration rejects an invalid subscription plan ID", async ({ request }) => {
    test.skip(!config.baseURL, "Set BASE_URL in .env.local before running SaaS tests.");

    const response = await request.post("/api/auth/register", {
      headers: { origin: config.baseURL },
      data: { ...registrationBody, planPriceId: "not-a-valid-plan-id" },
    });

    expect(response.status()).toBe(400);
    expect(await response.json()).toEqual({ error: "Enter valid registration details." });
  });

  test("SAAS-REG-002: registration rejects malformed tenant slugs", async ({ request, page }) => {
    test.skip(!config.baseURL, "Set BASE_URL in .env.local before running SaaS tests.");

    const planPriceId = await getPublicPlanPriceId(page, test);
    const response = await request.post("/api/auth/register", {
      headers: { origin: config.baseURL },
      data: { ...registrationBody, tenantSlug: "Invalid Slug With Spaces", planPriceId },
    });

    expect(response.status()).toBe(400);
  });

  test("SAAS-REG-003: registration cannot create a duplicate existing tenant slug", async ({ page }) => {
    test.skip(!config.baseURL, "Set BASE_URL in .env.local before running SaaS tests.");

    // The current registration contract requires a public planPriceId and no longer
    // accepts a self-service password. Read the same plan option exposed by the UI.
    const planPriceId = await getPublicPlanPriceId(page, test);

    for (const tenant of [tenantA, tenantB]) {
      const response = await page.request.post("/api/auth/register", {
        headers: { origin: config.baseURL },
        data: {
          companyName: `Duplicate ${tenant.label}`,
          tenantSlug: tenant.slug,
          adminName: registrationBody.adminName,
          email: `pw-duplicate-${tenant.slug}@example.invalid`,
          planPriceId,
        },
      });

      // With verification enabled, the endpoint deliberately returns a generic
      // 202 response to avoid disclosing whether a tenant slug already exists.
      expect([202, 409]).toContain(response.status());
      const payload = await response.json();
      expect(payload.tenantSlug).toBeUndefined();
    }
  });

  test("SAAS-REG-004: registration endpoint enforces same-origin requests", async ({ request }) => {
    test.skip(!config.baseURL, "Set BASE_URL in .env.local before running SaaS tests.");

    const response = await request.post("/api/auth/register", {
      headers: { origin: "https://untrusted.example.invalid" },
      data: { ...registrationBody, tenantSlug: "pw-cross-origin-check" },
    });

    expect(response.status()).toBe(403);
    expect(await response.json()).toEqual({ error: "Invalid request origin." });
  });

  test("SAAS-REG-005: duplicate administrator email is not accepted for a new workspace", async ({ request, page }) => {
    test.skip(!config.baseURL, "Set BASE_URL in .env.local before running SaaS tests.");
    test.skip(!tenantA.email, "Configure SAAS_TENANT_A_ADMIN_EMAIL to test duplicate administrator email handling.");

    const planPriceId = await getPublicPlanPriceId(page, test);
    const response = await request.post("/api/auth/register", {
      headers: { origin: config.baseURL },
      data: {
        ...registrationBody,
        tenantSlug: "pw-duplicate-admin-email",
        email: tenantA.email,
        planPriceId,
      },
    });

    // A generic 202 is intentional when email verification is enabled.
    expect([202, 409]).toContain(response.status());
    const payload = await response.json();
    expect(payload.tenantSlug).toBeUndefined();
  });
});
