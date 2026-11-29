import { test, expect } from "../../../fixtures/db-fixtures.js";

test.describe("Accounting database integrity · read-only QA verification", () => {
  test("every posted journal has at least two lines and equal debit and credit totals", async ({ db }) => {
    const result = await db.query(`
      SELECT
        je."id",
        je."voucherNumber",
        COUNT(jl."id")::int AS line_count,
        COALESCE(SUM(jl."debit"), 0)::text AS debit_total,
        COALESCE(SUM(jl."credit"), 0)::text AS credit_total
      FROM "JournalEntry" je
      LEFT JOIN "JournalLine" jl
        ON jl."businessUnitId" = je."businessUnitId"
       AND jl."journalEntryId" = je."id"
      WHERE je."status" = 'POSTED'
      GROUP BY je."businessUnitId", je."id", je."voucherNumber"
      HAVING COUNT(jl."id") < 2 OR COALESCE(SUM(jl."debit"), 0) <= 0
         OR COALESCE(SUM(jl."debit"), 0) <> COALESCE(SUM(jl."credit"), 0)
      LIMIT 50
    `);
    expect(result.rows, "Posted journal vouchers must be balanced and contain at least two lines").toEqual([]);
  });

  test("journal entries reference an accounting period in the same business unit", async ({ db }) => {
    const result = await db.query(`
      SELECT je."id", je."voucherNumber"
      FROM "JournalEntry" je
      LEFT JOIN "AccountingPeriod" ap
        ON ap."businessUnitId" = je."businessUnitId"
       AND ap."id" = je."periodId"
      WHERE ap."id" IS NULL
      LIMIT 50
    `);
    expect(result.rows, "Every journal must reference a period belonging to its business unit").toEqual([]);
  });

  test("journal lines reference accounts in the same business unit", async ({ db }) => {
    const result = await db.query(`
      SELECT jl."id"
      FROM "JournalLine" jl
      LEFT JOIN "Account" a
        ON a."businessUnitId" = jl."businessUnitId"
       AND a."id" = jl."accountId"
      WHERE a."id" IS NULL
      LIMIT 50
    `);
    expect(result.rows, "Every journal line must reference an account belonging to its business unit").toEqual([]);
  });
});
