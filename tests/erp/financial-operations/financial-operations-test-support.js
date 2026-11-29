import { randomUUID } from "node:crypto";
import { expect } from "../../../fixtures/erp-fixtures.js";
import {
  accountingEmail, accountingPassword, accountingRoleCode, signInForAccounting,
  accountingToken, businessDateString, getOpenAccountingPeriod, createAccountingAccount,
} from "../accounting/accounting-test-support.js";

export {
  accountingEmail, accountingPassword, accountingRoleCode, signInForAccounting,
  accountingToken, businessDateString, getOpenAccountingPeriod, createAccountingAccount,
};

export async function createPaymentAccount(page, erpBaseURL, {
  type = "BANK",
  name = accountingToken("Payment"),
  ledgerAccountId,
} = {}) {
  const response = await page.request.post(new URL("/api/financial/payment-accounts", erpBaseURL).toString(), {
    data: { name, type, ledgerAccountId, bankName: type === "BANK" ? "Automation Bank" : null },
  });
  const raw = await response.text();
  let body = {};
  try { body = raw ? JSON.parse(raw) : {}; } catch {}
  expect(response.status(), \`Payment account creation failed: HTTP \${response.status()} \${raw}\`).toBe(201);
  return body.account;
}

export async function createExpenseCategory(page, erpBaseURL, {
  name = accountingToken("Expense Category"),
  expenseAccountId,
} = {}) {
  const response = await page.request.post(new URL("/api/financial/expenses/categories", erpBaseURL).toString(), {
    data: { name, expenseAccountId },
  });
  const raw = await response.text();
  let body = {};
  try { body = raw ? JSON.parse(raw) : {}; } catch {}
  expect(response.status(), \`Expense category creation failed: HTTP \${response.status()} \${raw}\`).toBe(201);
  return body.category;
}

export function randomIdempotencyKey(prefix = "PW-FIN") {
  return \`\${prefix}-\${randomUUID()}\`;
}
