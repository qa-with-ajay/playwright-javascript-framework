import { test, expect } from "../../../fixtures/erp-fixtures.js";
import {
  accountingEmail, accountingPassword, signInForAccounting, accountingToken,
  businessDateString, getOpenAccountingPeriod, createAccountingAccount, createJournalDraft,
} from "./accounting-test-support.js";

test.describe("Accounting API · chart of accounts, journals and reports", () => {
  test("unauthenticated users cannot read or mutate accounting endpoints", async ({ request, erpBaseURL }) => {
    const endpoints = [
      ["/api/financial/accounts", "GET"],
      ["/api/financial/accounts", "POST"],
      ["/api/financial/journals", "GET"],
      ["/api/financial/journals", "POST"],
      ["/api/financial/periods", "GET"],
      ["/api/financial/reports/trial-balance", "GET"],
    ];
    for (const [path, method] of endpoints) {
      const response = method === "GET"
        ? await request.get(new URL(path, erpBaseURL).toString())
        : await request.post(new URL(path, erpBaseURL).toString(), { data: {} });
      expect(response.status(), `${method} ${path} should require authentication`).toBe(401);
    }
  });

  test.describe("authenticated accounting workflows", () => {
    test.beforeEach(async ({ page, erpBaseURL }) => {
      test.skip(!accountingEmail || !accountingPassword,
        "Configure ERP_ACCOUNTING_EMAIL / ERP_ACCOUNTING_PASSWORD or ERP_ADMIN_EMAIL / ERP_ADMIN_PASSWORD.");
      await signInForAccounting(page, erpBaseURL);
    });

    test("creates accounts, validates duplicate and parent types, then posts and reverses a balanced journal", async ({ page, erpBaseURL }) => {
      const date = businessDateString();
      await getOpenAccountingPeriod(page, erpBaseURL, date);

      const debitCode = accountingToken("A").replaceAll("-", "");
      const creditCode = accountingToken("L").replaceAll("-", "");
      const debitAccount = await createAccountingAccount(page, erpBaseURL, {
        code: debitCode, name: accountingToken("Automation Asset"), type: "ASSET",
      });
      const creditAccount = await createAccountingAccount(page, erpBaseURL, {
        code: creditCode, name: accountingToken("Automation Income"), type: "INCOME",
      });

      const duplicate = await page.request.post(new URL("/api/financial/accounts", erpBaseURL).toString(), {
        data: { code: debitCode.toLowerCase(), name: "Duplicate automation account", type: "ASSET" },
      });
      expect(duplicate.status()).toBe(409);

      const mismatchedParent = await page.request.post(new URL("/api/financial/accounts", erpBaseURL).toString(), {
        data: { code: accountingToken("CHILD").replaceAll("-", ""), name: "Invalid child account", type: "LIABILITY", parentAccountId: debitAccount.id },
      });
      expect(mismatchedParent.status()).toBe(400);

      const unbalanced = await page.request.post(new URL("/api/financial/journals", erpBaseURL).toString(), {
        data: {
          entryDate: date, narration: accountingToken("Unbalanced"),
          lines: [
            { accountId: debitAccount.id, debit: "100.00", credit: "0" },
            { accountId: creditAccount.id, debit: "0", credit: "99.00" },
          ],
        },
      });
      expect(unbalanced.status()).toBe(400);

      const invalidDate = await page.request.get(new URL("/api/financial/reports/trial-balance?asOf=2026-02-30", erpBaseURL).toString());
      expect(invalidDate.status()).toBe(400);

      const created = await createJournalDraft(page, erpBaseURL, {
        entryDate: date, narration: accountingToken("Balanced Journal"),
        debitAccountId: debitAccount.id, creditAccountId: creditAccount.id, amount: "125.00",
      });
      expect(created.response.status(), created.raw).toBe(201);
      const journalId = created.body.entry.id;
      expect(created.body.entry.status).toBe("DRAFT");
      expect(created.body.entry.lines).toHaveLength(2);

      const post = await page.request.post(new URL(`/api/financial/journals/${journalId}/post`, erpBaseURL).toString(), { data: {} });
      expect(post.status(), await post.text()).toBe(200);
      const posted = await page.request.get(new URL(`/api/financial/journals?status=POSTED`, erpBaseURL).toString());
      expect(posted.status()).toBe(200);
      const postedEntry = (await posted.json()).entries.find((item) => item.id === journalId);
      expect(postedEntry).toBeTruthy();
      expect(postedEntry.status).toBe("POSTED");

      const editPosted = await page.request.patch(new URL(`/api/financial/journals/${journalId}`, erpBaseURL).toString(), {
        data: {
          entryDate: date, narration: "Attempt to edit posted voucher",
          lines: [
            { accountId: debitAccount.id, debit: "125.00", credit: "0" },
            { accountId: creditAccount.id, debit: "0", credit: "125.00" },
          ],
        },
      });
      expect(editPosted.status()).toBe(409);

      const trialBalanceResponse = await page.request.get(new URL(`/api/financial/reports/trial-balance?asOf=${date}`, erpBaseURL).toString());
      expect(trialBalanceResponse.status()).toBe(200);
      const trialBalance = await trialBalanceResponse.json();
      expect(trialBalance.totals.isBalanced).toBe(true);
      expect(trialBalance.rows.find((row) => row.id === debitAccount.id).totalDebit).toBe("125.00");
      expect(trialBalance.rows.find((row) => row.id === creditAccount.id).totalCredit).toBe("125.00");

      const ledgerResponse = await page.request.get(new URL(`/api/financial/reports/general-ledger?accountId=${debitAccount.id}&from=${date}&to=${date}`, erpBaseURL).toString());
      expect(ledgerResponse.status()).toBe(200);
      const ledger = await ledgerResponse.json();
      expect(ledger.rows.some((row) => row.voucherNumber === created.body.entry.voucherNumber)).toBe(true);
      expect(ledger.closingBalance).toBe("125.00");

      const reverse = await page.request.post(new URL(`/api/financial/journals/${journalId}/reverse`, erpBaseURL).toString(), {
        data: { reason: "Automation reversal validation" },
      });
      expect(reverse.status(), await reverse.text()).toBe(201);
      const reversalBody = await reverse.json();
      expect(reversalBody.reversal.status).toBe("POSTED");

      const doubleReverse = await page.request.post(new URL(`/api/financial/journals/${journalId}/reverse`, erpBaseURL).toString(), {
        data: { reason: "Duplicate reversal must be rejected" },
      });
      expect(doubleReverse.status()).toBe(409);

      const finalList = await page.request.get(new URL("/api/financial/journals?status=REVERSED", erpBaseURL).toString());
      const reversedEntry = (await finalList.json()).entries.find((item) => item.id === journalId);
      expect(reversedEntry).toBeTruthy();
      expect(reversedEntry.reversedByEntryId).toBe(reversalBody.reversal.id);

      // A reversal must offset the original posted voucher in both financial reports.
      const reversedTrialBalanceResponse = await page.request.get(new URL(`/api/financial/reports/trial-balance?asOf=${date}`, erpBaseURL).toString());
      expect(reversedTrialBalanceResponse.status()).toBe(200);
      const reversedTrialBalance = await reversedTrialBalanceResponse.json();
      expect(reversedTrialBalance.rows.find((row) => row.id === debitAccount.id).debitBalance).toBe("0.00");
      expect(reversedTrialBalance.rows.find((row) => row.id === debitAccount.id).creditBalance).toBe("0.00");
      expect(reversedTrialBalance.rows.find((row) => row.id === creditAccount.id).debitBalance).toBe("0.00");
      expect(reversedTrialBalance.rows.find((row) => row.id === creditAccount.id).creditBalance).toBe("0.00");

      const reversedLedgerResponse = await page.request.get(new URL(`/api/financial/reports/general-ledger?accountId=${debitAccount.id}&from=${date}&to=${date}`, erpBaseURL).toString());
      expect(reversedLedgerResponse.status()).toBe(200);
      const reversedLedger = await reversedLedgerResponse.json();
      expect(reversedLedger.rows).toHaveLength(2);
      expect(reversedLedger.closingBalance).toBe("0.00");
    });

    test("rejects overlapping accounting periods and invalid journal period dates", async ({ page, erpBaseURL }) => {
      const date = businessDateString();
      const period = await getOpenAccountingPeriod(page, erpBaseURL, date);
      const overlap = await page.request.post(new URL("/api/financial/periods", erpBaseURL).toString(), {
        data: {
          name: accountingToken("Overlap"),
          startDate: period.startDate.slice(0, 10),
          endDate: period.endDate.slice(0, 10),
        },
      });
      expect(overlap.status()).toBe(409);

      const account = await createAccountingAccount(page, erpBaseURL, {
        name: accountingToken("Out of period account"), type: "ASSET",
      });
      const outsideDate = period.endDate.slice(0, 10) < "9999-12-31"
        ? new Date(new Date(period.endDate).getTime() + 86_400_000).toISOString().slice(0, 10)
        : "1900-01-01";
      const outside = await page.request.post(new URL("/api/financial/journals", erpBaseURL).toString(), {
        data: {
          entryDate: outsideDate, narration: accountingToken("Outside period"),
          lines: [
            { accountId: account.id, debit: "10.00", credit: "0" },
            { accountId: account.id, debit: "0", credit: "10.00" },
          ],
        },
      });
      expect(outside.status()).toBe(400);
    });
  });
});
