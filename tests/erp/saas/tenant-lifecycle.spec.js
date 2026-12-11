import { test, expect } from "@playwright/test";
import { config } from "../../../fixtures/erp-fixtures.js";
import {
  keycloakIssuer,
  signInAsPlatformAdmin,
  setTenantLifecycleStatus,
} from "./tenant-lifecycle-support.js";

const lifecycleTenantSlug = process.env.SAAS_LIFECYCLE_TENANT_SLUG;

test.describe("SAAS-LIFECYCLE — tenant suspension and reactivation", () => {
  test("SAAS-LIFECYCLE-002: suspending blocks workspace login and reactivation restores it", async ({ page, browser }) => {
    test.skip(
      process.env.SAAS_TENANT_LIFECYCLE_E2E !== "true",
      "Opt in with SAAS_TENANT_LIFECYCLE_E2E=true. This test changes the configured dedicated lifecycle tenant status.",
    );
    test.skip(!config.baseURL, "Set BASE_URL in .env.local before running SaaS tests.");
    test.skip(
      !lifecycleTenantSlug,
      "Set SAAS_LIFECYCLE_TENANT_SLUG to a dedicated test tenant. Do not use test-company-one or kba.",
    );

    await signInAsPlatformAdmin(page, test);
    await page.goto("/platform-admin#tenants");

    await page.locator('input[type="search"]').fill(lifecycleTenantSlug);
    await page.getByRole('button', {name:"Search"}).click();
    const tenantTable = page.locator('[id="tenants"]');

    const tenantRow = tenantTable.getByRole("row").filter({ hasText: lifecycleTenantSlug});
    await expect(tenantRow).toHaveCount(1);
    await expect(tenantRow).toContainText("ACTIVE");
    await expect(tenantRow).toContainText("SHARED / READY");

    const tenantContext = await browser.newContext();
    const tenantPage = await tenantContext.newPage();
// await signInAsPlatformAdmin(tenantPage, test);
//     await tenantPage.goto("/platform-admin#tenants");

//     await tenantPage.locator('input[type="search"]').fill(lifecycleTenantSlug);
//     await tenantPage.getByRole('button', {name:"Search"}).click();
    try {
      await setTenantLifecycleStatus(page, lifecycleTenantSlug, "SUSPENDED");

      await tenantPage.goto("/login?tenant=" + encodeURIComponent(lifecycleTenantSlug));
      await tenantPage.getByRole("button", { name: "Sign in" }).click();
      await expect(tenantPage).toHaveURL(/\/login\?error=workspace-unavailable/);
      await expect(tenantPage.getByRole("alert").first()).toContainText(
        "This company workspace is not currently available.",
      );

      await page.goto("/platform-admin#tenants");
      await setTenantLifecycleStatus(page, lifecycleTenantSlug, "ACTIVE");

      await tenantPage.goto("/login?tenant=" + encodeURIComponent(lifecycleTenantSlug));
      await tenantPage.getByRole("button", { name: "Sign in" }).click();
      await expect
        .poll(
          () => {
            try {
              return new URL(tenantPage.url()).origin;
            } catch {
              return "";
            }
          },
          { timeout: 30_000 },
        )
        .toBe(new URL(keycloakIssuer).origin);
      await expect(tenantPage).toHaveURL(/\/protocol\/openid-connect\/auth/);

      await page.goto("/platform-admin#audit");
      await expect(
        page.locator("#audit").getByText("TENANT_STATUS_CHANGED").first(),
      ).toBeVisible();
    } finally {
      await tenantContext.close();
      // Best-effort recovery prevents a failed assertion from leaving the
      // dedicated test tenant suspended.
      try {
        await page.goto("/platform-admin#tenants");
        const row = page.getByRole("row").filter({ hasText: lifecycleTenantSlug });
        if (await row.count()) {
          const selector = row.locator('select[name="status"]');
          if (await selector.count() && await selector.inputValue() === "SUSPENDED") {
            await setTenantLifecycleStatus(page, lifecycleTenantSlug, "ACTIVE");
          }
        }
      } catch {
        // Preserve the original test result; inspect tenant status in Platform Admin if cleanup fails.
      }
    }
  });
});
