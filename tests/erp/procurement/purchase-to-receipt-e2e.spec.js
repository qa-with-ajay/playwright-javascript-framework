import { randomUUID } from "node:crypto";
import { test, expect } from "../../../fixtures/db-fixtures.js";
import { signInThroughUI, requireCredentials } from "../helpers/auth.js";

const adminEmail = process.env.ERP_ADMIN_EMAIL;
const adminPassword = process.env.ERP_ADMIN_PASSWORD;
const adminRoleCode = process.env.ERP_ADMIN_ROLE_CODE || "GROUP_ADMIN";

const ORDER_QUANTITY = "3";

function roundMoney(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function amount(value) {
  return Number(Number(value).toFixed(2));
}

function roundCost(value) {
  return Number(Number(value).toFixed(4));
}

function sumByAccount(lines, code, field) {
  return lines
    .filter((line) => line.accountCode === code)
    .reduce((sum, line) => sum + Number(line[field] || 0), 0);
}

test.describe("PRC-E2E-001 · Purchase order to goods receipt", () => {
  test("creates a GST purchase order, receives the goods and reconciles stock and accounting", async ({
    page,
    erpBaseURL,
    db
  }) => {
    test.setTimeout(90_000);
    requireCredentials(test, { email: adminEmail, password: adminPassword }, "ERP admin");

    await signInThroughUI(page, {
      roleCode: adminRoleCode,
      email: adminEmail,
      password: adminPassword
    });

    await page.goto(new URL("/purchases", erpBaseURL).toString());
    await expect(page.getByRole("heading", { name: "Purchases", exact: true })).toBeVisible();

    // Discover valid records through the same authenticated endpoints used by
    // the purchase screen. Use a simple non-variant product in its base unit.
    const optionsResponse = await page.request.get(
      new URL("/api/purchases/options?page=1&pageSize=100", erpBaseURL).toString()
    );
    expect(optionsResponse.status()).toBe(200);
    const options = await optionsResponse.json();
    const supplier = options.suppliers?.[0];
    const location = options.locations?.[0];
    test.skip(!supplier, "The active business unit has no active supplier for the procurement scenario.");
    test.skip(!location, "The active business unit has no active stock location for goods receipt.");

    const productsResponse = await page.request.get(
      new URL("/api/purchases/products?page=1&pageSize=100", erpBaseURL).toString()
    );
    expect(productsResponse.status()).toBe(200);
    const productsBody = await productsResponse.json();
    const product = productsBody.items.find((item) =>
      item.variants.length === 0 &&
      Number(item.gstPercentage) > 0 &&
      Number(item.gstPercentage) <= 100 &&
      Number(item.purchasePrice) > 0 &&
      Number(item.purchasePrice) <= 9_999_999_999.9999
    );
    test.skip(
      !product,
      "No active non-variant product with a positive purchase price and GST rate is available in this business unit."
    );

    const purchaseUnit = product.baseUnit;
    const purchaseUnitCost = Number(product.purchasePrice).toFixed(4);
    const gstPercentage = Number(product.gstPercentage).toFixed(2);
    const expectedSubtotal = roundMoney(Number(ORDER_QUANTITY) * Number(purchaseUnitCost));
    const expectedTax = roundMoney(expectedSubtotal * Number(gstPercentage) / 100);
    test.skip(expectedTax <= 0, "Selected purchase cost and GST rate produce no rounded tax amount.");
    const expectedTotal = roundMoney(expectedSubtotal + expectedTax);
    const supplierInvoiceNumber = `PW-PRC-${randomUUID()}`;

    // Capture the starting stock state from the read-only QA database.
    const stockBeforeResult = await db.query(
      'SELECT p."businessUnitId", sb."id" AS "stockBalanceId", sb."quantity", sb."averageCost" ' +
      'FROM "Product" p LEFT JOIN "StockBalance" sb ON ' +
      'sb."businessUnitId" = p."businessUnitId" AND sb."productId" = p."id" ' +
      'AND sb."locationId" = $2 AND sb."variantId" IS NULL AND sb."stockKind" = \'STANDARD\' ' +
      'WHERE p."id" = $1',
      [product.id, location.id]
    );
    expect(stockBeforeResult.rows).toHaveLength(1);
    const stockBefore = stockBeforeResult.rows[0];
    const initialQuantity = Number(stockBefore.quantity ?? 0);
    const initialAverageCost = Number(stockBefore.averageCost ?? 0);

    // Create the purchase order through the actual Purchases screen.
    await page.getByRole("button", { name: "Create purchase order", exact: true }).click();
    await page.getByLabel("Supplier").selectOption(supplier.id);
    await page.getByLabel("Tax mode").selectOption("GST");
    await page.getByLabel("Product").selectOption(product.id);
    await page.getByLabel("Quantity").fill(ORDER_QUANTITY);
    await page.getByLabel("Unit cost").fill(purchaseUnitCost);
    await page.getByLabel("GST percentage").fill(gstPercentage);

    await page.getByRole("button", { name: "Create purchase order", exact: true }).click();
    const orderResponsePromise = page.waitForResponse((response) =>
      response.url().includes("/api/purchases/orders") &&
      response.request().method() === "POST"
    );
    await page.getByRole("alertdialog")
      .getByRole("button", { name: "Create purchase order", exact: true })
      .click();
    const orderResponse = await orderResponsePromise;
    expect(orderResponse.status()).toBe(201);
    const orderBody = await orderResponse.json();
    expect(orderBody.purchaseOrderId).toBeTruthy();
    expect(orderBody.orderNumber).toMatch(/-PO-\d{6}$/);
    expect(orderBody.replayed).toBe(false);

    await expect(page.getByRole("heading", { name: orderBody.orderNumber, exact: true })).toBeVisible();
    await expect(page.getByText("ORDERED", { exact: true })).toBeVisible();

    const orderResult = await db.query(
      'SELECT po."id", po."businessUnitId", po."status", po."taxMode", po."subtotal", ' +
      'po."taxAmount", po."total", pol."id" AS "lineId", pol."purchaseQuantity", ' +
      'pol."receivedPurchaseQuantity", pol."quantity", pol."unitCost", pol."purchaseUnitCost", ' +
      'pol."gstPercentage" FROM "PurchaseOrder" po JOIN "PurchaseOrderLine" pol ' +
      'ON pol."purchaseOrderId" = po."id" WHERE po."id" = $1',
      [orderBody.purchaseOrderId]
    );
    expect(orderResult.rows).toHaveLength(1);
    const savedOrder = orderResult.rows[0];
    expect(savedOrder.status).toBe("ORDERED");
    expect(savedOrder.taxMode).toBe("GST");
    expect(amount(savedOrder.subtotal)).toBe(expectedSubtotal);
    expect(amount(savedOrder.taxAmount)).toBe(expectedTax);
    expect(amount(savedOrder.total)).toBe(expectedTotal);
    expect(Number(savedOrder.purchaseQuantity)).toBe(Number(ORDER_QUANTITY));
    expect(Number(savedOrder.receivedPurchaseQuantity)).toBe(0);
    expect(Number(savedOrder.quantity)).toBe(Number(ORDER_QUANTITY));
    expect(Number(savedOrder.unitCost)).toBe(roundCost(purchaseUnitCost));
    expect(Number(savedOrder.purchaseUnitCost)).toBe(roundCost(purchaseUnitCost));

    // Receive the full order into the selected active stock location.
    await page.getByRole("button", { name: "Receive stock", exact: true }).click();
    await page.getByLabel("Stock location *").selectOption(location.id);
    await page.getByLabel("Supplier invoice number *").fill(supplierInvoiceNumber);
    await page.getByLabel(`Receive quantity for ${product.name}`).fill(ORDER_QUANTITY);

    await page.getByRole("button", { name: "Confirm receipt", exact: true }).click();
    const receiptResponsePromise = page.waitForResponse((response) =>
      response.url().includes("/api/purchases/receipts") &&
      response.request().method() === "POST"
    );
    await page.getByRole("alertdialog")
      .getByRole("button", { name: "Confirm receipt", exact: true })
      .click();
    const receiptResponse = await receiptResponsePromise;
    expect(receiptResponse.status()).toBe(201);
    const receiptBody = await receiptResponse.json();
    expect(receiptBody.receiptId).toBeTruthy();
    expect(receiptBody.replayed).toBe(false);

    await expect(page.getByText("Goods receipt recorded", { exact: false })).toBeVisible();
    await expect(page.getByText("RECEIVED", { exact: true })).toBeVisible();

    // Purchase receipt, order closure, stock ledger and accounting must all
    // reconcile to the same supplier invoice and independently calculated value.
    const receiptResult = await db.query(
      'SELECT pr."id", pr."purchaseOrderId", pr."stockMovementId", pr."supplierInvoiceNumber", ' +
      'pr."subtotal", pr."taxAmount", pr."total", prl."quantity", prl."purchaseQuantity", ' +
      'prl."unitCost", sm."type" AS "movementType" ' +
      'FROM "PurchaseReceipt" pr JOIN "PurchaseReceiptLine" prl ON prl."purchaseReceiptId" = pr."id" ' +
      'JOIN "StockMovement" sm ON sm."id" = pr."stockMovementId" WHERE pr."id" = $1',
      [receiptBody.receiptId]
    );
    expect(receiptResult.rows).toHaveLength(1);
    const receipt = receiptResult.rows[0];
    expect(receipt.purchaseOrderId).toBe(orderBody.purchaseOrderId);
    expect(receipt.supplierInvoiceNumber).toBe(supplierInvoiceNumber);
    expect(receipt.movementType).toBe("PURCHASE_IN");
    expect(amount(receipt.subtotal)).toBe(expectedSubtotal);
    expect(amount(receipt.taxAmount)).toBe(expectedTax);
    expect(amount(receipt.total)).toBe(expectedTotal);
    expect(Number(receipt.purchaseQuantity)).toBe(Number(ORDER_QUANTITY));
    expect(Number(receipt.quantity)).toBe(Number(ORDER_QUANTITY));

    const orderAfterResult = await db.query(
      'SELECT po."status", pol."receivedPurchaseQuantity", pol."receivedQuantity" ' +
      'FROM "PurchaseOrder" po JOIN "PurchaseOrderLine" pol ON pol."purchaseOrderId" = po."id" ' +
      'WHERE po."id" = $1',
      [orderBody.purchaseOrderId]
    );
    expect(orderAfterResult.rows).toHaveLength(1);
    expect(orderAfterResult.rows[0].status).toBe("RECEIVED");
    expect(Number(orderAfterResult.rows[0].receivedPurchaseQuantity)).toBe(Number(ORDER_QUANTITY));
    expect(Number(orderAfterResult.rows[0].receivedQuantity)).toBe(Number(ORDER_QUANTITY));

    const stockAfterResult = await db.query(
      'SELECT sb."quantity", sb."averageCost" FROM "StockBalance" sb ' +
      'WHERE sb."businessUnitId" = $1 AND sb."locationId" = $2 AND sb."productId" = $3 ' +
      'AND sb."variantId" IS NULL AND sb."stockKind" = \'STANDARD\' ORDER BY sb."updatedAt" DESC LIMIT 1',
      [stockBefore.businessUnitId, location.id, product.id]
    );
    expect(stockAfterResult.rows).toHaveLength(1);
    const stockAfter = stockAfterResult.rows[0];
    const expectedQuantity = initialQuantity + Number(ORDER_QUANTITY);
    const expectedAverageCost = expectedQuantity > 0
      ? roundCost(((initialQuantity * initialAverageCost) + (Number(ORDER_QUANTITY) * Number(purchaseUnitCost))) / expectedQuantity)
      : roundCost(purchaseUnitCost);
    expect(Number(stockAfter.quantity)).toBeCloseTo(expectedQuantity, 6);
    expect(Number(stockAfter.averageCost)).toBe(expectedAverageCost);

    const ledgerResult = await db.query(
      'SELECT sle."quantityDelta", sle."unitCost" FROM "StockLedgerEntry" sle ' +
      'WHERE sle."movementId" = $1 AND sle."productId" = $2 AND sle."locationId" = $3',
      [receipt.stockMovementId, product.id, location.id]
    );
    expect(ledgerResult.rows).toHaveLength(1);
    expect(Number(ledgerResult.rows[0].quantityDelta)).toBe(Number(ORDER_QUANTITY));
    expect(Number(ledgerResult.rows[0].unitCost)).toBe(roundCost(purchaseUnitCost));

    const journalResult = await db.query(
      'SELECT je."status", jl."debit", jl."credit", a."code" AS "accountCode" ' +
      'FROM "JournalEntry" je JOIN "JournalLine" jl ON jl."journalEntryId" = je."id" ' +
      'JOIN "Account" a ON a."id" = jl."accountId" ' +
      'WHERE je."sourceType" = $1 AND je."sourceId" = $2',
      ["PURCHASE_RECEIPT", receiptBody.receiptId]
    );
    expect(journalResult.rows).toHaveLength(3);
    expect(journalResult.rows.every((line) => line.status === "POSTED")).toBe(true);
    const journalLines = journalResult.rows;
    const totalDebits = journalLines.reduce((sum, line) => sum + Number(line.debit), 0);
    const totalCredits = journalLines.reduce((sum, line) => sum + Number(line.credit), 0);
    expect(amount(totalDebits)).toBe(amount(totalCredits));
    expect(amount(sumByAccount(journalLines, "1200", "debit"))).toBe(expectedSubtotal);
    expect(amount(sumByAccount(journalLines, "1300", "debit"))).toBe(expectedTax);
    expect(amount(sumByAccount(journalLines, "2000", "credit"))).toBe(expectedTotal);

    await test.info().attach("prc-e2e-001-result.json", {
      body: JSON.stringify({
        scenario: "PRC-E2E-001",
        orderNumber: orderBody.orderNumber,
        receiptId: receiptBody.receiptId,
        supplier: supplier.name,
        product: product.name,
        quantity: Number(ORDER_QUANTITY),
        purchaseUnit,
        subtotal: expectedSubtotal,
        gst: expectedTax,
        total: expectedTotal,
        stockBefore: initialQuantity,
        stockAfter: Number(stockAfter.quantity),
        stockAverageCost: Number(stockAfter.averageCost),
        accounting: "posted and balanced"
      }, null, 2),
      contentType: "application/json"
    });
  });
});
