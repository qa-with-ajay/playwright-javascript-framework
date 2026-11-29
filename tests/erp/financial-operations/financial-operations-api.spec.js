import { test, expect } from "../../../fixtures/erp-fixtures.js";
import {
  accountingEmail, accountingPassword, signInForAccounting, accountingToken,
  businessDateString, getOpenAccountingPeriod, createAccountingAccount,
  createPaymentAccount, createExpenseCategory,
} from "./financial-operations-test-support.js";

test.describe("Financial Operations API · Cash & Bank, Expenses, Reconciliation", () => {
  test("unauthenticated users cannot access financial operations", async ({ request, erpBaseURL }) => {
    for (const [path, method] of [
      ["/api/financial/payment-accounts", "GET"],
      ["/api/financial/payment-accounts", "POST"],
      ["/api/financial/cash-bank", "GET"],
      ["/api/financial/cash-bank", "POST"],
      ["/api/financial/expenses", "GET"],
      ["/api/financial/expenses", "POST"],
      ["/api/financial/expenses/categories", "POST"],
      ["/api/financial/reconciliations", "POST"],
    ]) {
      const response = method === "GET"
        ? await request.get(new URL(path, erpBaseURL).toString())
        : await request.post(new URL(path, erpBaseURL).toString(), { data: {} });
      expect(response.status(), \`\${method} \${path} must require authentication\`).toBe(401);
    }
  });

  test.describe("authenticated workflows", () => {
    test.beforeEach(async ({ page, erpBaseURL }) => {
      test.skip(!accountingEmail || !accountingPassword,
        "Configure ERP_ACCOUNTING_EMAIL / ERP_ACCOUNTING_PASSWORD or ERP_ADMIN_EMAIL / ERP_ADMIN_PASSWORD.");
      await signInForAccounting(page, erpBaseURL);
    });

    test("posts receipt, payment and transfer transactions to the correct ledger accounts", async ({ page, erpBaseURL }) => {
      const date = businessDateString();
      await getOpenAccountingPeriod(page, erpBaseURL, date);

      const bankLedger = await createAccountingAccount(page, erpBaseURL, { type: "ASSET", name: accountingToken("Bank ledger") });
      const cashLedger = await createAccountingAccount(page, erpBaseURL, { type: "ASSET", name: accountingToken("Cash ledger") });
      const incomeLedger = await createAccountingAccount(page, erpBaseURL, { type: "INCOME", name: accountingToken("Receipt income") });
      const expenseLedger = await createAccountingAccount(page, erpBaseURL, { type: "EXPENSE", name: accountingToken("Payment expense") });
      const bank = await createPaymentAccount(page, erpBaseURL, { type: "BANK", ledgerAccountId: bankLedger.id });
      const cash = await createPaymentAccount(page, erpBaseURL, { type: "CASH", ledgerAccountId: cashLedger.id });

      const receiptResponse = await page.request.post(new URL("/api/financial/cash-bank", erpBaseURL).toString(), {
        data: { type: "RECEIPT", paymentAccountId: bank.id, offsetAccountId: incomeLedger.id, amount: "1500.00", transactionDate: date, narration: accountingToken("Customer receipt"), reference: "PW-RECEIPT" },
      });
      const receiptRaw = await receiptResponse.text();
      expect(receiptResponse.status(), receiptRaw).toBe(201);
      const receipt = JSON.parse(receiptRaw).transaction;
      expect(receipt.type).toBe("RECEIPT");
      expect(receipt.journalEntry.status).toBe("POSTED");

      const paymentResponse = await page.request.post(new URL("/api/financial/cash-bank", erpBaseURL).toString(), {
        data: { type: "PAYMENT", paymentAccountId: bank.id, offsetAccountId: expenseLedger.id, amount: "250.00", transactionDate: date, narration: accountingToken("Supplier payment"), reference: "PW-PAYMENT" },
      });
      const paymentRaw = await paymentResponse.text();
      expect(paymentResponse.status(), paymentRaw).toBe(201);
      const payment = JSON.parse(paymentRaw).transaction;
      expect(payment.type).toBe("PAYMENT");

      const transferResponse = await page.request.post(new URL("/api/financial/cash-bank", erpBaseURL).toString(), {
        data: { type: "TRANSFER", paymentAccountId: bank.id, destinationAccountId: cash.id, amount: "100.00", transactionDate: date, narration: accountingToken("Bank to cash transfer") },
      });
      const transferRaw = await transferResponse.text();
      expect(transferResponse.status(), transferRaw).toBe(201);
      const transfer = JSON.parse(transferRaw).transaction;
      expect(transfer.destinationAccount.id).toBe(cash.id);

      const listResponse = await page.request.get(new URL("/api/financial/cash-bank", erpBaseURL).toString());
      expect(listResponse.status()).toBe(200);
      const listed = (await listResponse.json()).transactions;
      expect(listed.some((item) => item.id === receipt.id)).toBe(true);
      expect(listed.some((item) => item.id === payment.id)).toBe(true);
      expect(listed.some((item) => item.id === transfer.id)).toBe(true);

      const invalidTransfer = await page.request.post(new URL("/api/financial/cash-bank", erpBaseURL).toString(), {
        data: { type: "TRANSFER", paymentAccountId: bank.id, destinationAccountId: bank.id, amount: "10.00", transactionDate: date, narration: "Invalid same account transfer" },
      });
      expect(invalidTransfer.status()).toBe(400);

      const invalidRange = await page.request.get(new URL("/api/financial/cash-bank?from=2026-12-31&to=2026-01-01", erpBaseURL).toString());
      expect(invalidRange.status()).toBe(400);
    });

    test("records an expense, posts its journal and rejects invalid category or payment account", async ({ page, erpBaseURL }) => {
      const date = businessDateString();
      await getOpenAccountingPeriod(page, erpBaseURL, date);
      const bankLedger = await createAccountingAccount(page, erpBaseURL, { type: "ASSET", name: accountingToken("Expense bank ledger") });
      const expenseLedger = await createAccountingAccount(page, erpBaseURL, { type: "EXPENSE", name: accountingToken("Office expense ledger") });
      const incomeLedger = await createAccountingAccount(page, erpBaseURL, { type: "INCOME", name: accountingToken("Wrong category ledger") });
      const bank = await createPaymentAccount(page, erpBaseURL, { type: "BANK", ledgerAccountId: bankLedger.id });
      const category = await createExpenseCategory(page, erpBaseURL, { expenseAccountId: expenseLedger.id });

      const createdResponse = await page.request.post(new URL("/api/financial/expenses", erpBaseURL).toString(), {
        data: { categoryId: category.id, paymentAccountId: bank.id, expenseDate: date, amount: "425.50", description: accountingToken("Office supplies"), reference: "PW-EXPENSE" },
      });
      const createdRaw = await createdResponse.text();
      expect(createdResponse.status(), createdRaw).toBe(201);
      const expense = JSON.parse(createdRaw).expense;
      expect(expense.amount).toBe("425.50");
      expect(expense.journalEntry.status).toBe("POSTED");
      expect(expense.category.id).toBe(category.id);

      const registerResponse = await page.request.get(new URL("/api/financial/expenses", erpBaseURL).toString());
      expect(registerResponse.status()).toBe(200);
      expect((await registerResponse.json()).expenses.some((item) => item.id === expense.id)).toBe(true);

      const invalidCategory = await page.request.post(new URL("/api/financial/expenses/categories", erpBaseURL).toString(), {
        data: { name: accountingToken("Invalid category"), expenseAccountId: incomeLedger.id },
      });
      expect(invalidCategory.status()).toBe(400);

      const invalidExpense = await page.request.post(new URL("/api/financial/expenses", erpBaseURL).toString(), {
        data: { categoryId: category.id, paymentAccountId: bank.id, expenseDate: date, amount: "0", description: "Invalid zero amount" },
      });
      expect(invalidExpense.status()).toBe(400);

      const duplicateCategory = await page.request.post(new URL("/api/financial/expenses/categories", erpBaseURL).toString(), {
        data: { name: category.name, expenseAccountId: expenseLedger.id },
      });
      expect(duplicateCategory.status()).toBe(409);
    });

    test("reconciles a bank statement only when matched transactions produce a zero difference", async ({ page, erpBaseURL }) => {
      const date = businessDateString();
      await getOpenAccountingPeriod(page, erpBaseURL, date);
      const bankLedger = await createAccountingAccount(page, erpBaseURL, { type: "ASSET", name: accountingToken("Reconciliation bank ledger") });
      const incomeLedger = await createAccountingAccount(page, erpBaseURL, { type: "INCOME", name: accountingToken("Reconciliation income") });
      const bank = await createPaymentAccount(page, erpBaseURL, { type: "BANK", ledgerAccountId: bankLedger.id });
      const transactionResponse = await page.request.post(new URL("/api/financial/cash-bank", erpBaseURL).toString(), {
        data: { type: "RECEIPT", paymentAccountId: bank.id, offsetAccountId: incomeLedger.id, amount: "300.00", transactionDate: date, narration: accountingToken("Reconciliation receipt") },
      });
      const transactionRaw = await transactionResponse.text();
      expect(transactionResponse.status(), transactionRaw).toBe(201);
      const transaction = JSON.parse(transactionRaw).transaction;

      const draftResponse = await page.request.post(new URL("/api/financial/reconciliations", erpBaseURL).toString(), {
        data: { paymentAccountId: bank.id, statementDate: date, openingBalance: "1000.00", statementBalance: "1300.00", transactionIds: [transaction.id], notes: "Automation reconciliation" },
      });
      const draftRaw = await draftResponse.text();
      expect(draftResponse.status(), draftRaw).toBe(201);
      const draft = JSON.parse(draftRaw).reconciliation;
      expect(draft.bookBalance).toBe("1300");
      expect(draft.difference).toBe("0");
      expect(draft.status).toBe("DRAFT");

      const completeResponse = await page.request.post(new URL(\`/api/financial/reconciliations/\${draft.id}/complete\`, erpBaseURL).toString(), { data: {} });
      const completeRaw = await completeResponse.text();
      expect(completeResponse.status(), completeRaw).toBe(200);
      expect(JSON.parse(completeRaw).reconciliation.status).toBe("RECONCILED");

      const secondDraft = await page.request.post(new URL("/api/financial/reconciliations", erpBaseURL).toString(), {
        data: { paymentAccountId: bank.id, statementDate: date, openingBalance: "1000.00", statementBalance: "1300.00", transactionIds: [transaction.id] },
      });
      expect(secondDraft.status()).toBe(409);

      const mismatchDraft = await page.request.post(new URL("/api/financial/reconciliations", erpBaseURL).toString(), {
        data: { paymentAccountId: bank.id, statementDate: date, openingBalance: "1000.00", statementBalance: "1400.00", transactionIds: [] },
      });
      const mismatchRaw = await mismatchDraft.text();
      expect(mismatchDraft.status(), mismatchRaw).toBe(201);
      const mismatch = JSON.parse(mismatchRaw).reconciliation;
      const rejectedCompletion = await page.request.post(new URL(\`/api/financial/reconciliations/\${mismatch.id}/complete\`, erpBaseURL).toString(), { data: {} });
      expect(rejectedCompletion.status()).toBe(409);
    });
  });
});
