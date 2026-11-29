import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import { signInThroughUI, requireCredentials } from "../helpers/auth.js";

const email = process.env.ERP_ADMIN_EMAIL;
const password = process.env.ERP_ADMIN_PASSWORD;
const roleCode = process.env.ERP_ADMIN_ROLE_CODE || "GROUP_ADMIN";

export function requireProcurementCredentials(test) {
  requireCredentials(test, { email, password }, "procurement admin");
}

export async function procurementSession(page, erpBaseURL) {
  await signInThroughUI(page, { roleCode, email, password });
  await page.goto(new URL("/purchases", erpBaseURL).toString());
  await expect(page.getByRole("heading", { name: "Purchases", exact: true })).toBeVisible();
}

export async function procurementFixtures(page, erpBaseURL) {
  const optionsResponse = await page.request.get(new URL("/api/purchases/options?page=1&pageSize=100", erpBaseURL).toString());
  expect(optionsResponse.status()).toBe(200);
  const options = await optionsResponse.json();
  const productsResponse = await page.request.get(new URL("/api/purchases/products?page=1&pageSize=100", erpBaseURL).toString());
  expect(productsResponse.status()).toBe(200);
  const products = await productsResponse.json();
  return { suppliers: options.suppliers || [], locations: options.locations || [], products: products.items || [] };
}

export function orderPayload(supplier, productLines, taxMode = "GST", overrides = {}) {
  return {
    supplierId: supplier.id,
    taxMode,
    idempotencyKey: randomUUID(),
    notes: "Playwright procurement E2E",
    lines: productLines.map(({ product, quantity = "3", unit, unitCost, gst, variantId }) => ({
      productId: product.id,
      ...(variantId ? { variantId } : {}),
      purchaseQuantity: quantity,
      purchaseUnit: unit || product.baseUnit,
      unitCost: unitCost ?? Number(product.purchasePrice || 10).toFixed(4),
      gstPercentage: gst ?? Number(product.gstPercentage || 0).toFixed(2)
    })),
    ...overrides
  };
}

export async function createOrder(page, erpBaseURL, payload) {
  const response = await page.request.post(new URL("/api/purchases/orders", erpBaseURL).toString(), { data: payload });
  const body = await response.json().catch(() => ({}));
  return { response, body };
}

export function receiptPayload(order, location, invoice, lines, overrides = {}) {
  return {
    purchaseOrderId: order.id,
    locationId: location.id,
    supplierInvoiceNumber: invoice || `PW-PRC-${randomUUID()}`,
    idempotencyKey: randomUUID(),
    lines: lines.map(({ lineId, quantity }) => ({ purchaseOrderLineId: lineId, purchaseQuantity: quantity })),
    ...overrides
  };
}

export async function createReceipt(page, erpBaseURL, payload) {
  const response = await page.request.post(new URL("/api/purchases/receipts", erpBaseURL).toString(), { data: payload });
  const body = await response.json().catch(() => ({}));
  return { response, body };
}

export async function fetchOrder(db, orderId) {
  const result = await db.query(
    'SELECT po."id", po."status", po."taxMode", po."subtotal", po."taxAmount", po."total", pol."id" AS "lineId", pol."productId", pol."variantId", pol."purchaseQuantity", pol."receivedPurchaseQuantity", pol."quantity", pol."unitCost", pol."purchaseUnitCost", pol."gstPercentage" FROM "PurchaseOrder" po JOIN "PurchaseOrderLine" pol ON pol."purchaseOrderId" = po."id" WHERE po."id" = $1 ORDER BY pol."lineNumber"',
    [orderId]
  );
  return result.rows;
}

export function round2(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}
