import { test, expect } from "@playwright/test";
import { config } from "../../../fixtures/erp-fixtures.js";
import {
  signInAsPlatformAdmin,
  setTenantLifecycleStatus,
} from "./tenant-lifecycle-support.js";

const deactivationTenantSlug = process.env.SAAS_DEACTIVATION_TENANT_SLUG;

test.describe("SAAS-LIFECYCLE — irreversible tenant deactivation", () => {
  test("SAAS-LIFECYCLE-003: deactivated tenants remain unavailable and cannot be reactivated in the admin UI", async ({ page, browser }) => {
    test.skip(
      process.env.SAAS_TENANT_DEACTIVATION_E2E !== "true",
      "Opt in with SAAS_TENANT_DEACTIVATION_E2E=true. This permanently deactivates the configured dedicated test tenant.",
    );
    test.skip(!config.baseURL, "Set BASE_URL in .env.local before running SaaS tests.");
    test.skip(
      !deactivationTenantSlug,
      "Set SAAS_DEACTIVATION_TENANT_SLUG to a dedicated disposable tenant. Never use test-company-one or kba.",
    );

    await signInAsPlatformAdmin(page, test);
    await page.goto("/platform-admin#tenants");

    const row = page.getByRole("row").filter({ hasText: deactivationTenantSlug });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText("ACTIVE");
    await expect(row).toContainText("SHARED / READY");

    await setTenantLifecycleStatus(page, deactivationTenantSlug, "DEACTIVATED");
    await expect(row.locator('select[name="status"]')).toBeDisabled();
    await expect(row.getByRole("button", { name: "Save" })).toBeDisabled();

    const tenantContext = await browser.newContext();
    try {
      const tenantPage = await tenantContext.newPage();
      await tenantPage.goto("/login?tenant=" + encodeURIComponent(deactivationTenantSlug));
      await tenantPage.getByRole("button", { name: "Sign in" }).click();
      await expect(tenantPage).toHaveURL(/\/login\?error=workspace-unavailable/);
      await expect(tenantPage.getByRole("alert")).toContainText(
        "This company workspace is not currently available.",
      );
    } finally {
      await tenantContext.close();
    }
  });
});
