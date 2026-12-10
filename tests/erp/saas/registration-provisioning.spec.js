import { randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";
import { config } from "../../../fixtures/erp-fixtures.js";

const keycloakIssuerRaw =
  process.env.KEYCLOAK_ISSUER || "http://localhost:8080/realms/saas-erp";
const keycloakIssuer = keycloakIssuerRaw.endsWith("/")
  ? keycloakIssuerRaw.slice(0, -1)
  : keycloakIssuerRaw;

test.describe("SAAS-PROVISION — opt-in self-service provisioning end-to-end", () => {
  test("SAAS-PROVISION-001: a new registration provisions an active workspace that can start Keycloak login", async ({
    page,
    request,
  }) => {
    test.skip(
      process.env.SAAS_REGISTRATION_PROVISIONING_E2E !== "true",
      "Opt in by setting SAAS_REGISTRATION_PROVISIONING_E2E=true. This test creates a real tenant and administrator.",
    );
    test.skip(
      !config.baseURL,
      "Set BASE_URL in .env.local before running SaaS tests.",
    );

    await page.goto("/register");
    const planOption = page.locator('select[name="planPriceId"] option').first();
    const planPriceId = await planOption.getAttribute("value").catch(() => null);
    test.skip(!planPriceId, "No public registration plan is configured in the local Control Plane.");

    const unique = randomUUID().replace(/-/g, "").slice(0, 12);
    const tenantSlug = `pw-e2e-${unique}`;
    const email = `pw-e2e-${unique}@example.invalid`;

    const response = await request.post("/api/auth/register", {
      headers: { origin: config.baseURL },
      data: {
        companyName: `Playwright Provisioning ${unique}`,
        tenantSlug,
        adminName: "Playwright Provisioning Admin",
        email,
        planPriceId,
      },
    });

    expect(
      response.status(),
      "Immediate provisioning must finish successfully. Configure the app in development with EMAIL_VERIFICATION_REQUIRED=false for this opt-in test.",
    ).toBe(201);

    const payload = await response.json();
    expect(payload).toEqual({ tenantSlug, status: "READY" });

    await page.goto(`/login?tenant=${encodeURIComponent(tenantSlug)}`);
    await expect(page.getByRole("heading", { name: "Welcome to KB ERP" })).toBeVisible();
    await expect(page.locator('input[name="tenant"]')).toHaveValue(tenantSlug);
    await page.getByRole("button", { name: "Sign in" }).click();

    await expect
      .poll(() => {
        try {
          return new URL(page.url()).origin;
        } catch {
          return "";
        }
      }, { timeout: 30_000 })
      .toBe(new URL(keycloakIssuer).origin);
    await expect(page).toHaveURL(/\/protocol\/openid-connect\/auth/);
  });
});
