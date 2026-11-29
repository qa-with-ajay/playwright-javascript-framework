import { randomUUID } from "node:crypto";
import { test, expect } from "../../../fixtures/db-fixtures.js";
import {
  accountingEmail, accountingPassword, signInForAccounting, accountingToken,
  businessDateString, getOpenAccountingPeriod, createAccountingAccount,
} from "../accounting/accounting-test-support.js";
import {
  createPaymentAccount, createExpenseCategory,
} from "../financial-operations/financial-operations-test-support.js";
import {
  salesEmail, salesPassword, signInForSales, uniqueToken,
  getSalesLocation, createTestProduct, receiveTestStock, createApiSale,
} from "../sales/sales-test-support.js";

test.describe("ERP cross-module integration journeys · Sales, Expenses and Reconciliation", () => {
  test("INT-SAL-001 sale → customer payment → stock deduction → posted accounting", async ({ page, erpBaseURL, db }) => {
    test.skip(!salesEmail || !salesPassword,
      "Configure ERP_SALES_EMAIL / ERP_SALES_PASSWORD or ERP_ADMIN_EMAIL / ERP_ADMIN_PASSWORD.");
    await signInForSales(page, erpBaseURL);

    const location = await getSalesLocation(page, erpBaseURL);
    const product = await createTestProduct(page, erpBaseURL, {
      name: uniqueToken("PW integration sale"),
      sellingPrice: "125.00",
      gstPercentage: "0",
    });
    await receiveTestStock(page, erpBaseURL, {
      productId: product.id, locationId: location.id, quantity: "5", unitCost: "50.00",
    });

    const before = await db.query(
      'SELECT "id", "quantity"::text AS quantity FROM "StockBalance" WHERE "productId" = $1 AND "locationId" = $2 AND "variantId" IS NULL AND "stockKind" = \'STANDARD\'',
      [product.id, location.id],
    );
    expect(before.rows).toHaveLength(1);
    expect(Number(before.rows[0].quantity)).toBe(5);

    const saleResult = await createApiSale(page, erpBaseURL, {
      locationId: location.id, productId: product.id, quantity: "2",
    });
    expect(saleResult.response.status(), JSON.stringify(saleResult.body)).toBe(201);
    const saleId = saleResult.body.saleId;
    const sale = await db.query('SELECT "total"::text AS total FROM "Sale" WHERE "id" = $1', [saleId]);
    expect(sale.rows).toHaveLength(1);
    const total = Number(sale.rows[0].total);
    expect(total).toBe(250);

    const paymentDate = businessDateString();
    const paymentResponse = await page.request.post(
      new URL(`/api/sales/${saleId}/payments`, erpBaseURL).toString(),
      { data: {
        idempotencyKey: randomUUID(),
        amount: total.toFixed(2),
        method: "CASH",
        paidAt: paymentDate,
        reference: uniqueToken("PW-SALE-COLLECTION"),
      } },
    );
    const paymentRaw = await paymentResponse.text();
    expect(paymentResponse.status(), paymentRaw).toBe(201);
    const paymentId = JSON.parse(paymentRaw).paymentId;
    expect(paymentId).toBeTruthy();

    const after = await db.query(
      'SELECT "quantity"::text AS quantity FROM "StockBalance" WHERE "id" = $1',
      [before.rows[0].id],
    );
    expect(Number(after.rows[0].quantity)).toBe(3);

    const paymentLedger = await db.query(
      'SELECT p."amount"::text AS amount, je."id" AS "journalId", je."status", je."sourceType", je."sourceId", ' +
      'cb."id" AS "cashBankId", cb."type", cb."amount"::text AS "cashBankAmount", ' +
      'COALESCE(SUM(jl."debit"), 0)::text AS debit, COALESCE(SUM(jl."credit"), 0)::text AS credit ' +
      'FROM "Payment" p JOIN "JournalEntry" je ON je."businessUnitId" = p."businessUnitId" AND je."sourceType" = \'PAYMENT\' AND je."sourceId" = p."id" ' +
      'JOIN "JournalLine" jl ON jl."businessUnitId" = je."businessUnitId" AND jl."journalEntryId" = je."id" ' +
      'LEFT JOIN "CashBankTransaction" cb ON cb."businessUnitId" = je."businessUnitId" AND cb."journalEntryId" = je."id" ' +
      'WHERE p."id" = $1 GROUP BY p."id", je."id", cb."id"',
      [paymentId],
    );
    expect(paymentLedger.rows).toHaveLength(1);
    const posted = paymentLedger.rows[0];
    expect(posted.status).toBe("POSTED");
    expect(posted.sourceType).toBe("PAYMENT");
    expect(posted.sourceId).toBe(paymentId);
    expect(posted.type).toBe("RECEIPT");
    expect(Number(posted.amount)).toBe(total);
    expect(Number(posted.cashBankAmount)).toBe(total);
    expect(Number(posted.debit)).toBe(total);
    expect(Number(posted.credit)).toBe(total);

    const paymentSummary = await page.request.get(new URL(`/api/sales/${saleId}/payments`, erpBaseURL).toString());
    expect(paymentSummary.status()).toBe(200);
    const summary = await paymentSummary.json();
    expect(Number(summary.paidAmount)).toBe(total);
    expect(Number(summary.balanceDue)).toBe(0);
  });

  test("INT-EXP-001 expense → cash/bank payment → expense ledger and General Ledger / Trial Balance", async ({ page, erpBaseURL, db }) => {
    test.skip(!accountingEmail || !accountingPassword,
      "Configure ERP_ACCOUNTING_EMAIL / ERP_ACCOUNTING_PASSWORD or ERP_ADMIN_EMAIL / ERP_ADMIN_PASSWORD.");
    await signInForAccounting(page, erpBaseURL);
    const date = businessDateString();
    await getOpenAccountingPeriod(page, erpBaseURL, date);

    const bankLedger = await createAccountingAccount(page, erpBaseURL, {
      type: "ASSET", name: accountingToken("Integration expense bank ledger"),
    });
    const expenseLedger = await createAccountingAccount(page, erpBaseURL, {
      type: "EXPENSE", name: accountingToken("Integration expense ledger"),
    });
    const bank = await createPaymentAccount(page, erpBaseURL, {
      type: "BANK", ledgerAccountId: bankLedger.id,
    });
    const category = await createExpenseCategory(page, erpBaseURL, {
      expenseAccountId: expenseLedger.id,
    });
    const amount = "487.25";
    const description = accountingToken("Integration expense");
    const response = await page.request.post(new URL("/api/financial/expenses", erpBaseURL).toString(), {
      data: {
        categoryId: category.id, paymentAccountId: bank.id, expenseDate: date,
        amount, description, reference: "PW-INT-EXPENSE",
      },
    });
    const raw = await response.text();
    expect(response.status(), raw).toBe(201);
    const expense = JSON.parse(raw).expense;
    expect(expense.journalEntry.status).toBe("POSTED");
    expect(expense.paymentAccount.id).toBe(bank.id);

    const persisted = await db.query(
      'SELECT e."id", e."journalEntryId", je."status", je."sourceType", je."sourceId", ' +
      'cb."id" AS "cashBankId", cb."type", cb."paymentAccountId", cb."amount"::text AS "cashBankAmount", ' +
      'SUM(jl."debit")::text AS debit, SUM(jl."credit")::text AS credit ' +
      'FROM "Expense" e JOIN "JournalEntry" je ON je."businessUnitId" = e."businessUnitId" AND je."id" = e."journalEntryId" ' +
      'JOIN "JournalLine" jl ON jl."businessUnitId" = je."businessUnitId" AND jl."journalEntryId" = je."id" ' +
      'JOIN "CashBankTransaction" cb ON cb."businessUnitId" = e."businessUnitId" AND cb."journalEntryId" = je."id" ' +
      'WHERE e."id" = $1 GROUP BY e."id", je."id", cb."id"',
      [expense.id],
    );
    expect(persisted.rows).toHaveLength(1);
    expect(persisted.rows[0].status).toBe("POSTED");
    expect(persisted.rows[0].sourceType).toBe("EXPENSE");
    expect(persisted.rows[0].sourceId).toBe(expense.id);
    expect(persisted.rows[0].type).toBe("PAYMENT");
    expect(persisted.rows[0].paymentAccountId).toBe(bank.id);
    expect(Number(persisted.rows[0].cashBankAmount)).toBe(Number(amount));
    expect(Number(persisted.rows[0].debit)).toBe(Number(amount));
    expect(Number(persisted.rows[0].credit)).toBe(Number(amount));

    const [trialResponse, expenseLedgerResponse, bankLedgerResponse] = await Promise.all([
      page.request.get(new URL(`/api/financial/reports/trial-balance?asOf=${date}`, erpBaseURL).toString()),
      page.request.get(new URL(`/api/financial/reports/general-ledger?accountId=${expenseLedger.id}&from=${date}&to=${date}`, erpBaseURL).toString()),
      page.request.get(new URL(`/api/financial/reports/general-ledger?accountId=${bankLedger.id}&from=${date}&to=${date}`, erpBaseURL).toString()),
    ]);
    expect(trialResponse.status()).toBe(200);
    expect(expenseLedgerResponse.status()).toBe(200);
    expect(bankLedgerResponse.status()).toBe(200);
    const trial = await trialResponse.json();
    const expenseGL = await expenseLedgerResponse.json();
    const bankGL = await bankLedgerResponse.json();
    expect(trial.totals.isBalanced).toBe(true);
    expect(expenseGL.rows.some((row) => row.voucherNumber === expense.journalEntry.voucherNumber)).toBe(true);
    expect(expenseGL.totalDebit).toBe(amount);
    expect(bankGL.rows.some((row) => row.voucherNumber === expense.journalEntry.voucherNumber)).toBe(true);
    expect(bankGL.totalCredit).toBe(amount);
  });

  test("INT-REC-001 bank reconciliation → reconciled statement → Trial Balance and General Ledger", async ({ page, erpBaseURL, db }) => {
    test.skip(!accountingEmail || !accountingPassword,
      "Configure ERP_ACCOUNTING_EMAIL / ERP_ACCOUNTING_PASSWORD or ERP_ADMIN_EMAIL / ERP_ADMIN_PASSWORD.");
    await signInForAccounting(page, erpBaseURL);
    const date = businessDateString();
    await getOpenAccountingPeriod(page, erpBaseURL, date);

    const bankLedger = await createAccountingAccount(page, erpBaseURL, {
      type: "ASSET", name: accountingToken("Integration reconciliation bank ledger"),
    });
    const incomeLedger = await createAccountingAccount(page, erpBaseURL, {
      type: "INCOME", name: accountingToken("Integration reconciliation income"),
    });
    const bank = await createPaymentAccount(page, erpBaseURL, {
      type: "BANK", ledgerAccountId: bankLedger.id,
    });
    const transactionResponse = await page.request.post(new URL("/api/financial/cash-bank", erpBaseURL).toString(), {
      data: {
        type: "RECEIPT", paymentAccountId: bank.id, offsetAccountId: incomeLedger.id,
        amount: "640.00", transactionDate: date, narration: accountingToken("Integration bank receipt"),
        reference: "PW-INT-RECON",
      },
    });
    const transactionRaw = await transactionResponse.text();
    expect(transactionResponse.status(), transactionRaw).toBe(201);
    const transaction = JSON.parse(transactionRaw).transaction;

    const draftResponse = await page.request.post(new URL("/api/financial/reconciliations", erpBaseURL).toString(), {
      data: {
        paymentAccountId: bank.id, statementDate: date, openingBalance: "1000.00",
        statementBalance: "1640.00", transactionIds: [transaction.id],
        notes: "Playwright integration reconciliation",
      },
    });
    const draftRaw = await draftResponse.text();
    expect(draftResponse.status(), draftRaw).toBe(201);
    const draft = JSON.parse(draftRaw).reconciliation;
    expect(draft.bookBalance).toBe("1640");
    expect(draft.difference).toBe("0");

    const completeResponse = await page.request.post(
      new URL(`/api/financial/reconciliations/${draft.id}/complete`, erpBaseURL).toString(),
      { data: {} },
    );
    const completeRaw = await completeResponse.text();
    expect(completeResponse.status(), completeRaw).toBe(200);
    expect(JSON.parse(completeRaw).reconciliation.status).toBe("RECONCILED");

    const [listResponse, trialResponse, ledgerResponse] = await Promise.all([
      page.request.get(new URL("/api/financial/reconciliations", erpBaseURL).toString()),
      page.request.get(new URL(`/api/financial/reports/trial-balance?asOf=${date}`, erpBaseURL).toString()),
      page.request.get(new URL(`/api/financial/reports/general-ledger?accountId=${bankLedger.id}&from=${date}&to=${date}`, erpBaseURL).toString()),
    ]);
    expect(listResponse.status()).toBe(200);
    expect(trialResponse.status()).toBe(200);
    expect(ledgerResponse.status()).toBe(200);
    const reconciliation = (await listResponse.json()).reconciliations.find((item) => item.id === draft.id);
    expect(reconciliation.status).toBe("RECONCILED");
    expect(reconciliation._count.items).toBe(1);
    const trial = await trialResponse.json();
    const ledger = await ledgerResponse.json();
    expect(trial.totals.isBalanced).toBe(true);
    expect(ledger.rows.some((row) => row.voucherNumber === transaction.journalEntry.voucherNumber)).toBe(true);
    expect(ledger.totalDebit).toBe("640.00");

    const dbCheck = await db.query(
      'SELECT br."status", br."difference"::text AS difference, COUNT(bri."id")::int AS items ' +
      'FROM "BankReconciliation" br LEFT JOIN "BankReconciliationItem" bri ' +
      'ON bri."businessUnitId" = br."businessUnitId" AND bri."reconciliationId" = br."id" ' +
      'WHERE br."id" = $1 GROUP BY br."id"',
      [draft.id],
    );
    expect(dbCheck.rows).toHaveLength(1);
    expect(dbCheck.rows[0].status).toBe("RECONCILED");
    expect(Number(dbCheck.rows[0].difference)).toBe(0);
    expect(dbCheck.rows[0].items).toBe(1);
  });
});
