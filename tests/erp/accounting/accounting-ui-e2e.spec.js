import { test, expect } from "../../../fixtures/erp-fixtures.js";
import {
  accountingEmail, accountingPassword, signInForAccounting, accountingToken,
  businessDateString, getOpenAccountingPeriod,
} from "./accounting-test-support.js";

test.describe("Accounting UI E2E · Chart of Accounts and Journal Vouchers", () => {
  test.beforeEach(async ({ page, erpBaseURL }) => {
    test.skip(!accountingEmail || !accountingPassword,
      "Configure ERP_ACCOUNTING_EMAIL / ERP_ACCOUNTING_PASSWORD or ERP_ADMIN_EMAIL / ERP_ADMIN_PASSWORD.");
    await signInForAccounting(page, erpBaseURL);
  });

  test("creates chart accounts, saves a balanced journal draft, and posts it from the register", async ({ page, erpBaseURL }) => {
    const date = businessDateString();
    await getOpenAccountingPeriod(page, erpBaseURL, date);
    const debitCode = accountingToken("UIA").replaceAll("-", "");
    const creditCode = accountingToken("UIL").replaceAll("-", "");
    const debitName = accountingToken("UI Asset");
    const creditName = accountingToken("UI Income");

    await page.goto(new URL("/financial/accounts", erpBaseURL).toString());
    await expect(page.getByRole("heading", { name: "Chart of Accounts" })).toBeVisible();

    await page.getByLabel("Account code").fill(debitCode);
    await page.getByLabel("Account name").fill(debitName);
    await page.getByLabel("Account type").selectOption("ASSET");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByText(debitCode,{exact:true})).toBeVisible();

    await page.getByLabel("Account code").fill(creditCode);
    await page.getByLabel("Account name").fill(creditName);
    await page.getByLabel("Account type").selectOption("INCOME");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByText(creditCode)).toBeVisible();

    const accountsResponse = await page.request.get(new URL("/api/financial/accounts", erpBaseURL).toString());
    expect(accountsResponse.status()).toBe(200);
    const accounts = (await accountsResponse.json()).accounts;
    const debitAccount = accounts.find((account) => account.code === debitCode);
    const creditAccount = accounts.find((account) => account.code === creditCode);
    expect(debitAccount).toBeTruthy();
    expect(creditAccount).toBeTruthy();

    const narration = accountingToken("UI Journal");
    await page.goto(new URL("/financial/journals", erpBaseURL).toString());
    await expect(page.getByRole("heading", { name: "Journal Vouchers" })).toBeVisible();
    const form = page.locator("form").first();
    await form.locator('input[type="date"]').fill(date);
    await form.locator('input[placeholder="Reason for this journal entry"]').fill(narration);
    const accountSelects = form.locator("select");
    await accountSelects.nth(0).selectOption(debitAccount.id);
    await accountSelects.nth(1).selectOption(creditAccount.id);
    const amounts = form.locator('input[type="number"]');
    await amounts.nth(0).fill("250.00");
    await amounts.nth(3).fill("250.00");
    await expect(page.getByText("Debits and credits balance")).toBeVisible();
    await form.getByRole("button", { name: "Save draft" }).click();

    const row = page.getByRole("row").filter({ hasText: narration });
    await expect(row).toBeVisible();
    await expect(row).toContainText("DRAFT");
    await row.getByRole("button", { name: "Post" }).click();
    await expect(row).toContainText("POSTED");
    await expect(row.getByRole("button", { name: "Reverse" })).toBeVisible();

    await page.goto(new URL("/financial/reports/trial-balance", erpBaseURL).toString());
    // Keep this assertion non-interactive so the UI suite is CI-safe.
    await expect(page.getByRole('heading', { name: 'Trial Balance' })).toBeVisible();
    await expect(page.getByText(debitName)).toBeVisible();
    await expect(page.getByText(creditName)).toBeVisible();
  });
});
