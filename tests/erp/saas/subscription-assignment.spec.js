import { test, expect } from "@playwright/test";
import { signInAsPlatformAdmin } from "./tenant-lifecycle-support.js";

const assignmentTenantSlug = process.env.SAAS_SUBSCRIPTION_TEST_TENANT_SLUG;

function disposablePlan() {
  const suffix = Date.now().toString();
  return {
    code: "PW_PRIVATE_" + suffix,
    name: "Playwright Private Plan " + suffix,
  };
}

test.describe("SAAS-SUBSCRIPTION — tenant subscription assignment", () => {
  test("SAAS-SUB-001: admin assigns a private paid plan without exposing it to public registration", async ({ page }) => {
    test.setTimeout(120_000);
    test.skip(
      !assignmentTenantSlug,
      "Set SAAS_SUBSCRIPTION_TEST_TENANT_SLUG to a dedicated ACTIVE test tenant. Never use test-company-one or kba.",
    );

    await signInAsPlatformAdmin(page, test);
    await page.goto("/platform-admin#tenants");
    await page.locator('input[type="search"]').fill(assignmentTenantSlug);
    await page.getByRole("button", { name: "Search" }).click();

    const tenantRow = page.locator("#tenants").getByRole("row").filter({ hasText: assignmentTenantSlug });
    await expect(tenantRow).toHaveCount(1);
    const tenantLink = tenantRow.getByRole("link", { name: assignmentTenantSlug });
    const tenantHref = await tenantLink.getAttribute("href");
    expect(tenantHref).toMatch(/^\/platform-admin\/tenants\/[0-9a-f-]{36}$/i);

    await page.goto(tenantHref);
    const assignmentPanel = page.locator("#subscription");
    const originalPriceId = await assignmentPanel.getAttribute("data-current-plan-price-id");
    const originalProvider = await assignmentPanel.getAttribute("data-subscription-provider");
    const originalStatus = await assignmentPanel.getAttribute("data-current-subscription-status");
    const originalAmountMinor = await assignmentPanel.getAttribute("data-current-plan-price-amount-minor");
    test.skip(
      !originalPriceId || originalProvider !== "MANUAL" || originalStatus !== "ACTIVE" || originalAmountMinor !== "0",
      "Use a dedicated ACTIVE tenant with a free MANUAL subscription so the test can safely restore its baseline plan.",
    );

    const plan = disposablePlan();
    let planCreated = false;
    let originalPlanRestored = false;

    try {
      await page.goto("/platform-admin/plans/new");
      await page.locator('input[name="code"]').fill(plan.code);
      await page.locator('input[name="name"]').fill(plan.name);
      await page.locator('input[name="description"]').fill("Private plan for subscription assignment automation.");
      await page.locator('select[name="interval"]').selectOption("MONTHLY");
      await page.locator('input[name="amountRupees"]').fill("500");
      await page.locator('input[name="trialDays"]').fill("0");
      // Leave isPublic unchecked: private paid plans without trials are admin-assignment only.
      await page.getByRole("button", { name: "Create plan" }).click();
      await expect(page).toHaveURL(/\/platform-admin\/plans\?planCreated=1/);
      planCreated = true;

      await page.goto("/register");
      await expect(page.getByText(plan.name, { exact: false })).toHaveCount(0);
      await expect(page.locator("body")).not.toContainText(plan.code);

      await page.goto(tenantHref);
      const planSelect = page.locator('#subscription select[name="planPriceId"]');
      const privatePlanOption = planSelect.locator("option").filter({ hasText: plan.name });
      await expect(privatePlanOption).toHaveCount(1);
      await expect(privatePlanOption).toContainText("Private");
      const newPriceId = await privatePlanOption.getAttribute("value");
      expect(newPriceId).toBeTruthy();
      expect(newPriceId).not.toBe(originalPriceId);

      await planSelect.selectOption(newPriceId);
      await page.getByRole("button", { name: "Assign / change plan" }).click();
      await expect(page).toHaveURL(/subscriptionUpdated=1/);
      await expect(page.locator("#subscription")).toHaveAttribute("data-current-plan-price-id", newPriceId);
      await expect(page.locator("#subscription")).toContainText("INCOMPLETE");

      const subscriptionSummary = page.locator("section").filter({
        has: page.getByRole("heading", { name: "Subscription", exact: true }),
      });
      await expect(subscriptionSummary).toContainText(plan.name);
      await expect(subscriptionSummary).toContainText("INCOMPLETE");

      // Restore the tenant's original active plan before archiving the disposable plan.
      const restoreSelect = page.locator('#subscription select[name="planPriceId"]');
      const originalOption = restoreSelect.locator('option[value="' + originalPriceId + '"]');
      await expect(originalOption).toHaveCount(1);
      await restoreSelect.selectOption(originalPriceId);
      await page.getByRole("button", { name: "Assign / change plan" }).click();
      await expect(page).toHaveURL(/subscriptionUpdated=1/);
      await expect(page.locator("#subscription")).toHaveAttribute("data-current-plan-price-id", originalPriceId);
      originalPlanRestored = true;
    } finally {
      // Always attempt to restore the free baseline plan, including after a failed assertion.
      if (planCreated && !originalPlanRestored) {
        try {
          await page.goto(tenantHref);
          const restoreSelect = page.locator('#subscription select[name="planPriceId"]');
          const currentPriceId = await page.locator("#subscription").getAttribute("data-current-plan-price-id");
          if (currentPriceId === originalPriceId) {
            originalPlanRestored = true;
          } else {
            const originalOption = restoreSelect.locator('option[value="' + originalPriceId + '"]');
            if (await originalOption.count()) {
              await restoreSelect.selectOption(originalPriceId);
              await page.getByRole("button", { name: "Assign / change plan" }).click();
              await expect(page).toHaveURL(/subscriptionUpdated=1/);
              await expect(page.locator("#subscription")).toHaveAttribute("data-current-plan-price-id", originalPriceId);
              originalPlanRestored = true;
            }
          }
        } catch {
          // Do not archive a plan if the tenant may still depend on it.
        }
      }
      // If restoration fails, leave the private plan active rather than archive a plan
      // that may still be assigned to the dedicated test tenant.
      if (planCreated && originalPlanRestored) {
        try {
          await page.goto("/platform-admin/plans");
          const planRow = page.getByRole("row").filter({ hasText: plan.code });
          if (await planRow.count()) {
            await planRow.getByRole("link", { name: /View details/ }).click();
            const archiveButton = page.getByRole("button", { name: "Archive plan" });
            if (await archiveButton.isVisible().catch(() => false)) await archiveButton.click();
          }
        } catch {
          // Preserve the primary test result; the disposable plan can be archived manually.
        }
      }
    }
  });
});
