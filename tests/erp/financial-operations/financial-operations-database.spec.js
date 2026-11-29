import { test, expect } from "../../../fixtures/db-fixtures.js";

test.describe("Financial Operations database integrity · read-only QA verification", () => {
  test("every cash/bank transaction references a posted journal with matching amount", async ({ db }) => {
    const result = await db.query(`
      SELECT cb."id", cb."transactionNumber"
      FROM "CashBankTransaction" cb
      LEFT JOIN "JournalEntry" je
        ON je."businessUnitId" = cb."businessUnitId"
       AND je."id" = cb."journalEntryId"
      LEFT JOIN LATERAL (
        SELECT SUM(jl."debit") AS debit_total, SUM(jl."credit") AS credit_total
        FROM "JournalLine" jl
        WHERE jl."businessUnitId" = je."businessUnitId"
          AND jl."journalEntryId" = je."id"
      ) totals ON true
      WHERE je."id" IS NULL OR je."status" <> 'POSTED'
         OR COALESCE(totals.debit_total, 0) <> cb."amount"
         OR COALESCE(totals.credit_total, 0) <> cb."amount"
      LIMIT 50
    `);
    expect(result.rows, "Cash/bank transactions must have posted balanced journals for the transaction amount").toEqual([]);
  });

  test("every expense references a posted journal and the journal debits the configured expense account", async ({ db }) => {
    const result = await db.query(`
      SELECT e."id", e."expenseNumber"
      FROM "Expense" e
      JOIN "ExpenseCategory" ec
        ON ec."businessUnitId" = e."businessUnitId" AND ec."id" = e."categoryId"
      LEFT JOIN "JournalEntry" je
        ON je."businessUnitId" = e."businessUnitId" AND je."id" = e."journalEntryId"
      LEFT JOIN "JournalLine" debit_line
        ON debit_line."businessUnitId" = je."businessUnitId"
       AND debit_line."journalEntryId" = je."id"
       AND debit_line."accountId" = ec."expenseAccountId"
       AND debit_line."debit" = e."amount"
      WHERE je."id" IS NULL OR je."status" <> 'POSTED' OR debit_line."id" IS NULL
      LIMIT 50
    `);
    expect(result.rows, "Expenses must post to their configured expense ledger account").toEqual([]);
  });

  test("reconciled bank statements have zero difference and unique matched transactions", async ({ db }) => {
    const result = await db.query(`
      SELECT br."id"
      FROM "BankReconciliation" br
      WHERE (br."status" = 'RECONCILED' AND (br."difference" <> 0 OR br."bookBalance" <> br."statementBalance"))
         OR br."id" IN (
           SELECT bri."reconciliationId"
           FROM "BankReconciliationItem" bri
           GROUP BY bri."businessUnitId", bri."reconciliationId"
           HAVING COUNT(*) <> COUNT(DISTINCT bri."transactionId")
         )
      LIMIT 50
    `);
    expect(result.rows, "Completed reconciliations must balance and cannot duplicate matched transactions").toEqual([]);
  });

  test("payment accounts and their ledger accounts belong to the same business unit", async ({ db }) => {
    const result = await db.query(`
      SELECT pa."id"
      FROM "PaymentAccount" pa
      LEFT JOIN "Account" a
        ON a."businessUnitId" = pa."businessUnitId"
       AND a."id" = pa."ledgerAccountId"
      WHERE a."id" IS NULL OR a."type" <> 'ASSET'
      LIMIT 50
    `);
    expect(result.rows, "Every payment account must use an asset ledger account in its business unit").toEqual([]);
  });
});
