import { test, expect } from "@playwright/test";
import { config } from "../../../fixtures/erp-fixtures.js";

test.describe("SAAS-LIFECYCLE — platform administration access", () => {
  test("SAAS-LIFECYCLE-001: unauthenticated users cannot access the platform administration page", async ({ page }) => {
    test.skip(!config.baseURL, "Set BASE_URL in .env.local before running SaaS tests.");

    await page.goto("/platform-admin");
    await expect(page).toHaveURL(/\/platform-admin\/login(?:\?|$)/);
    await expect(
      page.getByRole("heading", { name: "Platform administrator" }),
    ).toBeVisible();
  });
});
