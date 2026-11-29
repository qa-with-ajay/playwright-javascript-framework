import { faker } from "@faker-js/faker";
import { test, expect } from "../../../fixtures/db-fixtures.js";
import {
  salesEmail, salesPassword, signInForSales, uniqueToken,
  getSalesLocation, createTestProduct, createVariant, configureSalesUnit, receiveTestStock,
} from "./sales-test-support.js";

async function openSales(page, erpBaseURL, location) {
  await page.goto(new URL("/sales", erpBaseURL).toString());
  await expect(page.getByRole("heading", { name: "Sales & billing" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Create invoice" })).toBeVisible();
  await page.getByLabel("Stock location").selectOption(location.id);
  await page.getByLabel("Invoice Type").selectOption("NON_GST");
}

async function selectProduct(page, product) {
  const search = page.getByPlaceholder("Search product name, SKU or barcode…").first();
  await search.fill(product.name);
  const option = page.getByRole("option").filter({ hasText: product.sku }).first();
  await expect(option).toBeVisible({ timeout: 10_000 });
  await option.click();
  await page.locator("summary.flex").click();
}

async function completeCashSale(page, amount) {
  await page.getByLabel("Amount received").fill(amount.toFixed(2));
  await page.getByLabel("Payment method").selectOption("CASH");
  await page.getByRole("button", { name: "Complete sale" }).click();
  await expect(page.getByRole("heading", { name: "Complete this sale?" })).toBeVisible();
  await page.getByRole("button", { name: "Complete", exact: true }).click();
  await expect(page).toHaveURL(/\/sales\/[0-9a-f-]{36}$/i, { timeout: 20_000 });
  return new URL(page.url()).pathname.split("/").pop();
}

test.describe("Sales browser E2E · variants, unit conversion, collections and returns", () => {
  test.beforeEach(async ({ page, erpBaseURL }) => {
    test.skip(!salesEmail || !salesPassword,
      "Configure ERP_SALES_EMAIL / ERP_SALES_PASSWORD or ERP_ADMIN_EMAIL / ERP_ADMIN_PASSWORD.");
    await signInForSales(page, erpBaseURL);
  });

  test("SALE-UI-003 sells a selected product variant and deducts only that variant stock", async ({ page, erpBaseURL, db }) => {
    const location = await getSalesLocation(page, erpBaseURL);
    const product = await createTestProduct(page, erpBaseURL, {
      name: uniqueToken("PW Variant UI Sale"),
      productType: "STANDARD",
      baseUnit: "PCS",
      sellingPrice: "125.00",
      gstPercentage: "0",
    });
    const variant = await createVariant(page, erpBaseURL, product.id, { Finish: "Matte", Size: "Large" });
    await receiveTestStock(page, erpBaseURL, {
      productId: product.id, variantId: variant.id, locationId: location.id, quantity: 3, unitCost: "40.00",
    });

    await openSales(page, erpBaseURL, location);
    await selectProduct(page, product);
    await page.getByLabel("Variant").selectOption(variant.id);
    await page.getByPlaceholder("Quantity to take").fill("1");
    const saleId = await completeCashSale(page, 125);

    const sale = await db.query(
      'SELECT s."id", sl."productId", sl."variantId", sl."quantity" FROM "Sale" s JOIN "SaleLine" sl ON sl."saleId" = s."id" WHERE s."id" = $1',
      [saleId],
    );
    expect(sale.rows).toHaveLength(1);
    expect(sale.rows[0].productId).toBe(product.id);
    expect(sale.rows[0].variantId).toBe(variant.id);
    const balance = await db.query(
      'SELECT "quantity" FROM "StockBalance" WHERE "productId" = $1 AND "locationId" = $2 AND "variantId" = $3',
      [product.id, location.id, variant.id],
    );
    expect(balance.rows).toHaveLength(1);
    expect(Number(balance.rows[0].quantity)).toBe(2);
    const otherVariantStock = await db.query(
      'SELECT COALESCE(SUM("quantity"), 0)::text AS "quantity" FROM "StockBalance" WHERE "productId" = $1 AND "locationId" = $2 AND "variantId" IS NULL',
      [product.id, location.id],
    );
    expect(Number(otherVariantStock.rows[0].quantity)).toBe(0);
  });

  test("SALE-UI-005 collects the remaining balance through the invoice payment panel", async ({ page, erpBaseURL, db }) => {
    const location = await getSalesLocation(page, erpBaseURL);
    const product = await createTestProduct(page, erpBaseURL, {
      name: uniqueToken("PW Balance Collection UI Sale"),
      productType: "STANDARD",
      baseUnit: "PCS",
      sellingPrice: "125.00",
      gstPercentage: "0",
    });
    await receiveTestStock(page, erpBaseURL, {
      productId: product.id, locationId: location.id, quantity: 2, unitCost: "40.00",
    });

    await openSales(page, erpBaseURL, location);
    const customerName = uniqueToken("PW Balance Customer");
    const customerPhone = faker.string.numeric(10);
    await page.getByLabel("Mobile number or customer name").fill(customerName);
    await expect(page.getByText("No registered customer found.", { exact: false })).toBeVisible({ timeout: 10_000 });
    await page.getByRole("button", { name: "New Customer" }).click();
    await page.getByLabel("Customer name", { exact: true }).fill(customerName);
    await page.getByLabel("Mobile number", { exact: true }).fill(customerPhone);

    await selectProduct(page, product);
    await page.getByPlaceholder("Quantity to take").fill("1");
    await page.getByLabel("Amount received").fill("50.00");
    await page.getByLabel("Payment method").selectOption("CASH");
    await page.getByRole("button", { name: "Complete sale" }).click();
    await expect(page.getByRole("heading", { name: "Complete this sale?" })).toBeVisible();
    await page.getByRole("button", { name: "Complete", exact: true }).click();
    await expect(page).toHaveURL(/\/sales\/[0-9a-f-]{36}$/i, { timeout: 20_000 });
    const saleId = new URL(page.url()).pathname.split("/").pop();

    await expect(page.getByRole("heading", { name: "Payments" })).toBeVisible();
    await expect(page.getByText("Record a payment", { exact: true })).toBeVisible();
    await page.getByLabel("Amount *").fill("75.00");
    await page.getByLabel("Method *").selectOption("UPI");
    await page.getByLabel("Reference").fill("PW-BALANCE-UPI");
    await page.getByLabel("Notes").fill("Final collection through invoice detail UI");
    await page.getByRole("button", { name: "Record payment" }).click();
    await expect(page.getByRole("status")).toContainText("Payment recorded.");

    const paymentResponse = await page.request.get(new URL(`/api/sales/${saleId}/payments`, erpBaseURL).toString());
    expect(paymentResponse.status()).toBe(200);
    const paymentSummary = await paymentResponse.json();
    expect(Number(paymentSummary.total)).toBe(125);
    expect(Number(paymentSummary.paidAmount)).toBe(125);
    expect(Number(paymentSummary.balanceDue)).toBe(0);
    expect(paymentSummary.payments.filter((item) => !item.reversedAt)).toHaveLength(2);

    const payments = await db.query(
      'SELECT "id", "amount", "method", "reversedAt" FROM "Payment" WHERE "saleId" = $1 ORDER BY "createdAt"',
      [saleId],
    );
    expect(payments.rows).toHaveLength(2);
    expect(payments.rows.every((item) => item.reversedAt === null)).toBe(true);
    expect(payments.rows.reduce((sum, item) => sum + Number(item.amount), 0)).toBe(125);
    expect(payments.rows.map((item) => item.method).sort()).toEqual(["CASH", "UPI"]);

    const journals = await db.query(
      'SELECT je."id", COALESCE(SUM(jl."debit"), 0)::text AS "debit", COALESCE(SUM(jl."credit"), 0)::text AS "credit" FROM "JournalEntry" je JOIN "JournalLine" jl ON jl."journalEntryId" = je."id" WHERE je."sourceType" = \'PAYMENT\' AND je."sourceId" IN (SELECT "id" FROM "Payment" WHERE "saleId" = $1) GROUP BY je."id"',
      [saleId],
    );
    expect(journals.rows).toHaveLength(2);
    expect(journals.rows.every((item) => Number(item.debit) === Number(item.credit))).toBe(true);
  });

  test("SALE-UI-006 records a customer return and restores the original stock source", async ({ page, erpBaseURL, db }) => {
    const location = await getSalesLocation(page, erpBaseURL);
    const product = await createTestProduct(page, erpBaseURL, {
      name: uniqueToken("PW Sales Return UI"),
      productType: "STANDARD",
      baseUnit: "PCS",
      sellingPrice: "125.00",
      gstPercentage: "0",
    });
    await receiveTestStock(page, erpBaseURL, {
      productId: product.id, locationId: location.id, quantity: 2, unitCost: "40.00",
    });

    await openSales(page, erpBaseURL, location);
    await selectProduct(page, product);
    await page.getByPlaceholder("Quantity to take").fill("1");
    const saleId = await completeCashSale(page, 125);

    const soldBalance = await db.query(
      'SELECT "quantity" FROM "StockBalance" WHERE "productId" = $1 AND "locationId" = $2 AND "variantId" IS NULL',
      [product.id, location.id],
    );
    expect(Number(soldBalance.rows[0].quantity)).toBe(1);

    await page.getByRole("heading", { name: "Sales returns" }).waitFor();
    await page.getByRole("button", { name: "Create sales return" }).click();
    await page.getByLabel("Stock location *").selectOption(location.id);
    await page.getByLabel("Reason *").fill("Customer returned the item");
    await page.getByLabel("Return quantity from Standard stock").fill("1");
    await page.getByRole("button", { name: "Record return" }).click();
    await expect(page.getByRole("status")).toContainText("recorded.");

    const returnResponse = await page.request.get(new URL(`/api/sales/${saleId}/returns`, erpBaseURL).toString());
    expect(returnResponse.status()).toBe(200);
    const returnSummary = await returnResponse.json();
    expect(Number(returnSummary.returnedAmount)).toBe(125);
    expect(Number(returnSummary.creditBalance)).toBe(125);
    expect(returnSummary.returns).toHaveLength(1);
    expect(returnSummary.returns[0].lines).toHaveLength(1);
    expect(returnSummary.returns[0].lines[0].disposition).toBe("RESTOCK");

    const returnedBalance = await db.query(
      'SELECT "quantity" FROM "StockBalance" WHERE "productId" = $1 AND "locationId" = $2 AND "variantId" IS NULL',
      [product.id, location.id],
    );
    expect(Number(returnedBalance.rows[0].quantity)).toBe(2);
    const persistedReturn = await db.query(
      'SELECT sr."id", sr."total", srl."quantity", srl."disposition" FROM "SaleReturn" sr JOIN "SaleReturnLine" srl ON srl."saleReturnId" = sr."id" WHERE sr."saleId" = $1',
      [saleId],
    );
    expect(persistedReturn.rows).toHaveLength(1);
    expect(Number(persistedReturn.rows[0].quantity)).toBe(1);
    expect(persistedReturn.rows[0].disposition).toBe("RESTOCK");
  });

  test("SALE-UI-004 sells in an alternate configured unit and converts stock allocation to base units", async ({ page, erpBaseURL, db }) => {
    const location = await getSalesLocation(page, erpBaseURL);
    const product = await createTestProduct(page, erpBaseURL, {
      name: uniqueToken("PW Alternate Unit UI Sale"),
      productType: "STANDARD",
      baseUnit: "PCS",
      sellingPrice: "100.00",
      gstPercentage: "0",
    });
    await configureSalesUnit(page, erpBaseURL, product.id, {
      unit: "BOX", conversionFactor: "6", precision: 0,
    });
    await receiveTestStock(page, erpBaseURL, {
      productId: product.id, locationId: location.id, quantity: 12, unitCost: "20.00",
    });

    await openSales(page, erpBaseURL, location);
    await selectProduct(page, product);
    await page.getByLabel("Sales unit").selectOption("BOX");
    await page.getByPlaceholder("Quantity to take").fill("6");
    await expect(page.getByText("Invoice Quantity (BOX)")).toBeVisible();
    const saleId = await completeCashSale(page, 600);

    const sale = await db.query(
      'SELECT s."id", sl."id" AS "saleLineId", sl."productId", sl."quantity" FROM "Sale" s JOIN "SaleLine" sl ON sl."saleId" = s."id" WHERE s."id" = $1',
      [saleId],
    );
    expect(sale.rows).toHaveLength(1);
    expect(sale.rows[0].productId).toBe(product.id);
    expect(Number(sale.rows[0].quantity)).toBe(1);
    const allocation = await db.query(
      'SELECT "quantity"::text AS "quantity", "baseQuantity"::text AS "baseQuantity", "unit", "conversionFactor"::text AS "conversionFactor" FROM "SaleLineStockAllocation" WHERE "saleLineId" = $1',
      [sale.rows[0].saleLineId],
    );
    expect(allocation.rows).toHaveLength(1);
    expect(Number(allocation.rows[0].quantity)).toBe(6);
    expect(Number(allocation.rows[0].baseQuantity)).toBe(1);
    expect(allocation.rows[0].unit).toBe("PCS");
    // Stored conversion factor is normalized sale-unit quantity per allocated base-stock unit.
    expect(Number(allocation.rows[0].conversionFactor)).toBeCloseTo(1 / 6, 8);
    const balance = await db.query(
      'SELECT "quantity" FROM "StockBalance" WHERE "productId" = $1 AND "locationId" = $2 AND "variantId" IS NULL',
      [product.id, location.id],
    );
    expect(balance.rows).toHaveLength(1);
    expect(Number(balance.rows[0].quantity)).toBe(6);
  });
});
