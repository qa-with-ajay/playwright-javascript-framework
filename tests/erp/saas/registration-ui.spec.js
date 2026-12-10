import { test, expect } from "@playwright/test";
import { config } from "../../../fixtures/erp-fixtures.js";

test.describe("SAAS-REG-UI — self-service workspace registration page", () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!config.baseURL, "Set BASE_URL in .env.local before running SaaS tests.");
    await page.goto("/register");
  });

  test("SAAS-REG-UI-001: registration page exposes the required workspace fields", async ({ page }) => {
    await expect(page.getByRole("heading", { name: "Register your company" })).toBeVisible();

    const companyName = page.locator('input[name="companyName"]');
    const tenantSlug = page.locator('input[name="tenantSlug"]');
    const adminName = page.locator('input[name="adminName"]');
    const adminEmail = page.locator('input[name="email"]');
    const plan = page.locator('select[name="planPriceId"]');

    if (!(await companyName.count())) {
      await expect(page.getByText(/no public subscription plans are configured/i)).toBeVisible();
      return;
    }

    await expect(companyName).toBeVisible();
    await expect(tenantSlug).toBeVisible();
    await expect(plan).toBeVisible();
    await expect(adminName).toBeVisible();
    await expect(adminEmail).toBeVisible();
    await expect(page.getByRole("button", { name: "Create workspace" })).toBeVisible();
  });

  test("SAAS-REG-UI-002: workspace URL is generated from the company name", async ({ page }) => {
    const companyName = page.locator('input[name="companyName"]');
    test.skip(!(await companyName.count()), "The local Control Plane has no public registration plan.");

    const tenantSlug = page.locator('input[name="tenantSlug"]');
    await companyName.fill("Acme Retail & Distribution");
    await expect(tenantSlug).toHaveValue("acme-retail-distribution");
  });

  test("SAAS-REG-UI-003: a manually edited workspace URL is not overwritten by later company-name edits", async ({ page }) => {
    const companyName = page.locator('input[name="companyName"]');
    test.skip(!(await companyName.count()), "The local Control Plane has no public registration plan.");

    const tenantSlug = page.locator('input[name="tenantSlug"]');
    await companyName.fill("Acme Retail");
    await tenantSlug.fill("acme-custom-workspace");
    await companyName.fill("Acme Retail India Private Limited");
    await expect(tenantSlug).toHaveValue("acme-custom-workspace");
  });

  test("SAAS-REG-UI-004: registration controls enforce browser-side required and format constraints", async ({ page }) => {
    const companyName = page.locator('input[name="companyName"]');
    test.skip(!(await companyName.count()), "The local Control Plane has no public registration plan.");

    const slug = page.locator('input[name="tenantSlug"]');
    const email = page.locator('input[name="email"]');
    const adminName = page.locator('input[name="adminName"]');

    await expect(companyName).toHaveAttribute("required", "");
    await expect(companyName).toHaveAttribute("minlength", "2");
    await expect(companyName).toHaveAttribute("maxlength", "120");
    await expect(slug).toHaveAttribute("required", "");
    await expect(slug).toHaveAttribute("pattern", /a-z0-9/);
    await expect(adminName).toHaveAttribute("required", "");
    await expect(adminName).toHaveAttribute("minlength", "2");
    await expect(email).toHaveAttribute("type", "email");
    await expect(email).toHaveAttribute("required", "");

    const formIsValid = await page.locator("form").evaluate((form) =>
      form instanceof HTMLFormElement ? form.checkValidity() : true
    );
    expect(formIsValid).toBe(false);
  });
});
