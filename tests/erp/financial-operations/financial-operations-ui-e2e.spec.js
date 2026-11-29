import { test, expect } from "../../../fixtures/erp-fixtures.js";
import {
  accountingEmail, accountingPassword, signInForAccounting, accountingToken,
  businessDateString, getOpenAccountingPeriod, createAccountingAccount,
  createPaymentAccount,
} from "./financial-operations-test-support.js";

test.describe("Financial Operations UI E2E · Cash & Bank and Expenses", () => {
  test.beforeEach(async ({ page, erpBaseURL }) => {
    test.skip(!accountingEmail || !accountingPassword,
      "Configure ERP_ACCOUNTING_EMAIL / ERP_ACCOUNTING_PASSWORD or ERP_ADMIN_EMAIL / ERP_ADMIN_PASSWORD.");
    await signInForAccounting(page, erpBaseURL);
  });

  test("creates a bank account, posts a receipt and displays it in the cash book", async ({ page, erpBaseURL }) => {
    const date = businessDateString();
    await getOpenAccountingPeriod(page, erpBaseURL, date);
    const bankLedger = await createAccountingAccount(page, erpBaseURL, { type: "ASSET", name: accountingToken("UI bank ledger") });
    const incomeLedger = await createAccountingAccount(page, erpBaseURL, { type: "INCOME", name: accountingToken("UI receipt ledger") });

    await page.goto(new URL("/financial/cash-bank", erpBaseURL).toString());
    await expect(page.getByRole("heading", { name: "Cash & Bank" })).toBeVisible();
    await page.getByLabel("Account name").fill(accountingToken("UI bank account"));
    await page.getByLabel("Type").first().selectOption("BANK");
    await page.getByLabel("Ledger account").first().selectOption(bankLedger.id);
    await page.getByLabel("Bank name").fill("Automation Bank");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByRole("status")).toContainText("Payment account created.");

    const accountsResponse = await page.request.get(new URL("/api/financial/payment-accounts", erpBaseURL).toString());
    const accounts = (await accountsResponse.json()).accounts;
    const bank = accounts.find((item) => item.ledgerAccountId === bankLedger.id);
    expect(bank).toBeTruthy();

    await page.getByLabel("Transaction type").selectOption("RECEIPT");
    await page.getByLabel("From account").selectOption(bank.id);
    await page.getByLabel("Offset ledger account").selectOption(incomeLedger.id);
    await page.getByLabel("Amount").fill("875.00");
    await page.getByRole('textbox', { name: 'Date', exact: true }).fill(date);
    await page.getByLabel("Narration").fill(accountingToken("UI customer receipt"));
    await page.getByLabel("Reference (optional)").fill("UI-PW-RECEIPT");
    await page.getByRole("button", { name: "Post transaction" }).click();
    await expect(page.getByRole("status")).toContainText("Cash/bank transaction posted to the ledger.");
    await expect(page.getByRole("heading", { name: "Cash book / Bank book" })).toBeVisible();
    await expect(page.getByRole("cell", { name: "RECEIPT" })).toBeVisible();
    await expect(page.getByText("UI-PW-RECEIPT")).toBeVisible();
  });

  test("creates an expense category and records an expense through the UI", async ({ page, erpBaseURL }) => {
    const date = businessDateString();
    await getOpenAccountingPeriod(page, erpBaseURL, date);
    const bankLedger = await createAccountingAccount(page, erpBaseURL, { type: "ASSET", name: accountingToken("UI expense bank") });
    const expenseLedger = await createAccountingAccount(page, erpBaseURL, { type: "EXPENSE", name: accountingToken("UI expense ledger") });
    const bank = await createPaymentAccount(page, erpBaseURL, { type: "BANK", ledgerAccountId: bankLedger.id });

    await page.goto(new URL("/financial/expenses", erpBaseURL).toString());
    await expect(page.getByRole("heading", { name: "Expense Management" })).toBeVisible();

    const categoryName = accountingToken("UI Marketing");
    await page.getByLabel("Category name").fill(categoryName);
    await page.getByLabel("Expense ledger account").selectOption(expenseLedger.id);
    await page.getByRole("button", { name: "Add category" }).click();
    await expect(page.getByRole("status")).toContainText("Expense category created.");

    const categoryResponse = await page.request.get(new URL("/api/financial/expenses/categories", erpBaseURL).toString());
    const categories = (await categoryResponse.json()).categories;
    const category = categories.find((item) => item.name === categoryName);
    expect(category).toBeTruthy();

    await page.getByLabel("Expense category").selectOption(category.id);
    await page.getByLabel("Paid from").selectOption(bank.id);
    await page.getByLabel("Expense date").fill(date);
    await page.getByLabel("Amount (₹)").fill("325.75");
    const description = accountingToken("UI office expense");
    await page.getByLabel("Description").fill(description);
    await page.getByLabel("Bill / reference number").fill("UI-PW-EXPENSE");
    await page.getByRole("button", { name: "Record & post expense" }).click();
    await expect(page.getByRole("status")).toContainText("Expense recorded and posted to the General Ledger.");
    await expect(page.getByRole("heading", { name: "Expense register" })).toBeVisible();
    await expect(page.getByText(description)).toBeVisible();
    await expect(page.getByText("UI-PW-EXPENSE")).toBeVisible();
  });

  test("creates and completes a balanced bank reconciliation through the UI", async ({ page, erpBaseURL }) => {
    const date = businessDateString();
    await getOpenAccountingPeriod(page, erpBaseURL, date);
    const bankLedger = await createAccountingAccount(page, erpBaseURL, { type: "ASSET", name: accountingToken("UI reconciliation bank ledger") });
    const incomeLedger = await createAccountingAccount(page, erpBaseURL, { type: "INCOME", name: accountingToken("UI reconciliation income") });
    const bank = await createPaymentAccount(page, erpBaseURL, { type: "BANK", ledgerAccountId: bankLedger.id });
    const narration = accountingToken("UI reconciliation receipt");

    const transactionResponse = await page.request.post(new URL("/api/financial/cash-bank", erpBaseURL).toString(), {
      data: { type: "RECEIPT", paymentAccountId: bank.id, offsetAccountId: incomeLedger.id, amount: "300.00", transactionDate: date, narration },
    });
    const transactionRaw = await transactionResponse.text();
    expect(transactionResponse.status(), transactionRaw).toBe(201);

    await page.goto(new URL("/financial/cash-bank", erpBaseURL).toString());
    await expect(page.getByRole("heading", { name: "Cash & Bank" })).toBeVisible();
    await page.getByLabel("Bank / UPI account").selectOption(bank.id);
    await page.getByLabel("Statement date").fill(date);
    await page.getByLabel("Statement opening balance").fill("1000.00");
    await page.getByLabel("Statement closing balance").fill("1300.00");
    await page.getByLabel("Notes (optional)").fill(accountingToken("Balanced UI reconciliation"));
    await page.getByLabel(new RegExp(narration)).check();
    await page.getByRole("button", { name: "Create reconciliation" }).click();

    await expect(page.getByRole("status")).toContainText("Reconciliation draft created.");
    const history = page.getByRole("heading", { name: "Reconciliation history" }).locator("..");
    const reconciliation = history.locator("article").filter({ hasText: bank.name });
    await expect(reconciliation).toContainText("DRAFT");
    await expect(reconciliation).toContainText("0.00");
    await expect(reconciliation).toContainText("1 matched transactions");

    await reconciliation.getByRole("button", { name: "Complete if balanced" }).click();
    await expect(page.getByRole("status")).toContainText("Bank reconciliation completed.");
    await expect(reconciliation).toContainText("RECONCILED");
    await expect(reconciliation).not.toContainText("Complete if balanced");

    const persistedResponse = await page.request.get(new URL("/api/financial/reconciliations", erpBaseURL).toString());
    expect(persistedResponse.status()).toBe(200);
    const persisted = await persistedResponse.json();
    const saved = persisted.reconciliations.find((item) =>
      item.paymentAccount.id === bank.id &&
      item.statementDate.slice(0, 10) === date &&
      Number(item.difference) === 0
    );
    expect(saved).toBeTruthy();
    expect(saved.status).toBe("RECONCILED");
    expect(saved._count.items).toBe(1);
    expect(saved.items).toHaveLength(1);
  });

  test("prevents completing a reconciliation with a non-zero difference through the UI", async ({ page, erpBaseURL }) => {
    const date = businessDateString();
    await getOpenAccountingPeriod(page, erpBaseURL, date);
    const bankLedger = await createAccountingAccount(page, erpBaseURL, { type: "ASSET", name: accountingToken("UI mismatch bank ledger") });
    const bank = await createPaymentAccount(page, erpBaseURL, { type: "BANK", ledgerAccountId: bankLedger.id });

    await page.goto(new URL("/financial/cash-bank", erpBaseURL).toString());
    await expect(page.getByRole("heading", { name: "Cash & Bank" })).toBeVisible();
    await page.getByLabel("Bank / UPI account").selectOption(bank.id);
    await page.getByLabel("Statement date").fill(date);
    await page.getByLabel("Statement opening balance").fill("1000.00");
    await page.getByLabel("Statement closing balance").fill("1100.00");
    await page.getByLabel("Notes (optional)").fill(accountingToken("Mismatched UI reconciliation"));
    await page.getByRole("button", { name: "Create reconciliation" }).click();

    await expect(page.getByRole("status")).toContainText("Reconciliation draft created.");
    const history = page.getByRole("heading", { name: "Reconciliation history" }).locator("..");
    const reconciliation = history.locator("article").filter({ hasText: bank.name });
    await expect(reconciliation).toContainText("DRAFT");
    await expect(reconciliation).toContainText("100.00");

    await reconciliation.getByRole("button", { name: "Complete if balanced" }).click();
    await expect(page.getByRole("alert")).toContainText("Resolve the difference before completing reconciliation.");
    await expect(reconciliation).toContainText("DRAFT");
    await expect(reconciliation).not.toContainText("RECONCILED");

    const persistedResponse = await page.request.get(new URL("/api/financial/reconciliations", erpBaseURL).toString());
    expect(persistedResponse.status()).toBe(200);
    const persisted = await persistedResponse.json();
    const saved = persisted.reconciliations.find((item) =>
      item.paymentAccount.id === bank.id &&
      item.statementDate.slice(0, 10) === date &&
      Number(item.difference) === 100
    );
    expect(saved).toBeTruthy();
    expect(saved.status).toBe("DRAFT");
    expect(saved._count.items).toBe(0);
  });

});
