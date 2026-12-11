import { test, expect } from "@playwright/test";
import { signInAsPlatformAdmin } from "./tenant-lifecycle-support.js";

const disposablePlan = () => {
  const suffix = Date.now().toString();
  return {
    code: `PW_PLAN_${suffix}`,
    name: `Playwright Plan ${suffix}`,
    description: "Disposable plan created by SaaS plan-management automation.",
  };
};

test.describe("SAAS-PLANS — platform subscription plan management", () => {
  test("SAAS-PLANS-001: unauthenticated users cannot open plan management pages", async ({ page }) => {
    await page.goto("/platform-admin/plans");
    await expect(page).toHaveURL(/\/platform-admin\/login(?:\?|$)/);

    await page.goto("/platform-admin/plans/new");
    await expect(page).toHaveURL(/\/platform-admin\/login(?:\?|$)/);

    await page.goto("/platform-admin/plans/00000000-0000-4000-8000-000000000000");
    await expect(page).toHaveURL(/\/platform-admin\/login(?:\?|$)/);
  });

  test("SAAS-PLANS-002: platform admin creates, searches, inspects and archives a disposable plan", async ({ page }) => {
    test.setTimeout(90_000);
    await signInAsPlatformAdmin(page, test);

    const plan = disposablePlan();
    let created = false;
    let archived = false;

    try {
      await page.goto("/platform-admin/plans/new");
      await expect(page.getByRole("heading", { name: "Create subscription plan" })).toBeVisible();

      await page.locator('input[name="code"]').fill(plan.code);
      await page.locator('input[name="name"]').fill(plan.name);
      await page.locator('input[name="description"]').fill(plan.description);
      await page.locator('select[name="interval"]').selectOption("MONTHLY");
      await page.locator('input[name="amountRupees"]').fill("499");
      await page.locator('input[name="trialDays"]').fill("7");
      await page.locator('input[name="isPublic"]').check();
      await page.locator('textarea[name="entitlements"]').fill(JSON.stringify({
        "inventory.enabled": true,
        "sales.enabled": true,
        "users.max": 5,
        "branches.max": -1,
      }));

      created = true;
      await page.getByRole("button", { name: "Create plan" }).click();
      await expect(page).toHaveURL(/\/platform-admin\/plans\?planCreated=1/);

      await expect(page.getByRole("status")).toContainText("Plan created successfully.");
      const planRow = page.getByRole("row").filter({ hasText: plan.code });
      await expect(planRow).toHaveCount(1);
      await expect(planRow).toContainText(plan.name);
      await expect(planRow).toContainText("ACTIVE");
      await expect(planRow).toContainText("Public");
      await expect(planRow).toContainText("499");
      await expect(planRow).toContainText("7-day trial");
      await expect(planRow.getByRole("link", { name: /View details/ })).toBeVisible();

      await page.locator('input[name="q"]').fill(plan.code);
      await page.locator('select[name="status"]').selectOption("ACTIVE");
      await page.locator('select[name="visibility"]').selectOption("PUBLIC");
      await page.getByRole("button", { name: "Filter" }).click();
      await expect(page).toHaveURL(new RegExp(`q=${plan.code}.*status=ACTIVE.*visibility=PUBLIC`));
      await expect(page.getByRole("row").filter({ hasText: plan.code })).toHaveCount(1);

      await page.getByRole("row").filter({ hasText: plan.code })
        .getByRole("link", { name: /View details/ }).click();
      await expect(page.getByRole("heading", { name: plan.name })).toBeVisible();
      await expect(page.getByText("Feature entitlements and limits")).toBeVisible();
      await expect(page.getByText("inventory.enabled", { exact: true })).toBeVisible();
      await expect(page.getByText("sales.enabled", { exact: true })).toBeVisible();
      await expect(page.getByText("branches.max", { exact: true })).toBeVisible();
      await expect(page.getByText("SUBSCRIPTION_PLAN_CREATED")).toBeVisible();

      await page.getByRole("button", { name: "Archive plan" }).click();
      await expect(page).toHaveURL(/\/platform-admin\/plans\?planArchived=1/);
      archived = true;
      await expect(page.getByRole("status")).toContainText("Plan archived.");
      const archivedRow = page.getByRole("row").filter({ hasText: plan.code });
      await expect(archivedRow).toContainText("ARCHIVED");
      await expect(archivedRow).toContainText("Public");
    } finally {
      // Keep the catalogue clean if an assertion fails after the disposable plan is created.
      if (created && !archived) {
        try {
          await page.goto("/platform-admin/plans");
          const row = page.getByRole("row").filter({ hasText: plan.code });
          if (await row.count()) {
            await row.getByRole("link", { name: /View details/ }).click();
            const archiveButton = page.getByRole("button", { name: "Archive plan" });
            if (await archiveButton.isVisible().catch(() => false)) {
              await archiveButton.click();
            }
          }
        } catch {
          // Preserve the primary assertion failure; inspect the disposable plan in Platform Admin if cleanup fails.
        }
      }
    }
  });

  test("SAAS-PLANS-003: plan creation rejects invalid free-plan and public-paid trial combinations", async ({ page }) => {
    await signInAsPlatformAdmin(page, test);
    await page.goto("/platform-admin/plans/new");

    await page.locator('input[name="code"]').fill(`PW_FREE_TRIAL_${Date.now()}`);
    await page.locator('input[name="name"]').fill("Invalid free trial test");
    await page.locator('input[name="amountRupees"]').fill("0");
    await page.locator('input[name="trialDays"]').fill("14");
    await page.getByRole("button", { name: "Create plan" }).click();

    await expect(page).toHaveURL(/planError=FREE_PLAN_DOES_NOT_NEED_TRIAL_DAYS/);
    await expect(page.getByRole("alert")).toContainText("A free plan cannot have trial days.");

    await page.locator('input[name="code"]').fill(`PW_PUBLIC_PAID_${Date.now()}`);
    await page.locator('input[name="name"]').fill("Invalid public paid test");
    await page.locator('input[name="amountRupees"]').fill("100");
    await page.locator('input[name="trialDays"]').fill("0");
    await page.locator('input[name="isPublic"]').check();
    await page.getByRole("button", { name: "Create plan" }).click();

    await expect(page).toHaveURL(/planError=PUBLIC_PAID_PLAN_REQUIRES_TRIAL/);
    await expect(page.getByRole("alert")).toContainText("A public paid plan must include at least one trial day.");
  });
});
