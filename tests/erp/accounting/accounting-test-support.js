import { randomUUID } from "node:crypto";
import { expect } from "../../../fixtures/erp-fixtures.js";

export const accountingEmail = process.env.ERP_ACCOUNT_MANAGER_EMAIL || process.env.ERP_ADMIN_EMAIL;
export const accountingPassword = process.env.ERP_ACCOUNT_MANAGER_PASSWORD || process.env.ERP_ADMIN_PASSWORD;
export const accountingRoleCode = process.env.ERP_ACCOUNT_MANAGER_ROLE_CODE || process.env.ERP_ADMIN_ROLE_CODE || "ADMIN";

export async function signInForAccounting(page, erpBaseURL) {
  if (!accountingEmail || !accountingPassword) {
    throw new Error("Configure ERP_ACCOUNTING_EMAIL / ERP_ACCOUNTING_PASSWORD or ERP_ADMIN_EMAIL / ERP_ADMIN_PASSWORD.");
  }
  await page.goto(new URL("/login", erpBaseURL).toString());
  await page.locator('select[name="roleCode"]').selectOption(accountingRoleCode);
  await page.locator('input[name="email"]').fill(accountingEmail);
  await page.locator('input[name="password"]').fill(accountingPassword);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).not.toHaveURL(/\/login(?:\?|$)/, { timeout: 20_000 });
}

export function accountingToken(prefix = "PW-ACC") {
  return `${prefix}-${randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase()}`;
}

export function businessDateString(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
  const part = (type) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export async function getOpenAccountingPeriod(page, erpBaseURL, date = businessDateString()) {
  const response = await page.request.get(new URL("/api/financial/periods", erpBaseURL).toString());
  expect(response.status(), "Accounting periods should be accessible").toBe(200);
  const body = await response.json();
  const period = body.periods.find((item) =>
    item.status === "OPEN" &&
    item.startDate.slice(0, 10) <= date &&
    item.endDate.slice(0, 10) >= date
  );
  expect(period, `An OPEN accounting period must cover business date ${date}`).toBeTruthy();
  return period;
}

export async function createAccountingAccount(page, erpBaseURL, {
  code = accountingToken("AC").replaceAll("-", ""),
  name = accountingToken("Account"),
  type = "ASSET",
  parentAccountId = null,
} = {}) {
  const response = await page.request.post(new URL("/api/financial/accounts", erpBaseURL).toString(), {
    data: { code, name, type, parentAccountId },
  });
  const raw = await response.text();
  let body = {};
  try { body = raw ? JSON.parse(raw) : {}; } catch { /* retain response diagnostics */ }
  expect(response.status(), `Account creation failed: HTTP ${response.status()} ${raw}`).toBe(201);
  return body.account;
}

export async function createJournalDraft(page, erpBaseURL, {
  entryDate = businessDateString(),
  narration = accountingToken("Journal"),
  debitAccountId,
  creditAccountId,
  amount = "125.00",
} = {}) {
  const response = await page.request.post(new URL("/api/financial/journals", erpBaseURL).toString(), {
    data: {
      entryDate,
      narration,
      lines: [
        { accountId: debitAccountId, description: "Automation debit", debit: amount, credit: "0" },
        { accountId: creditAccountId, description: "Automation credit", debit: "0", credit: amount },
      ],
    },
  });
  const raw = await response.text();
  let body = {};
  try { body = raw ? JSON.parse(raw) : {}; } catch { /* retain response diagnostics */ }
  return { response, body, raw };
}
