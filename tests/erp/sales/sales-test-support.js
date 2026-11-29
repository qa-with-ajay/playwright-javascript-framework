import { randomUUID } from "node:crypto";
import { expect } from "../../../fixtures/erp-fixtures.js";

export const salesEmail = process.env.ERP_SALES_EMAIL || process.env.ERP_ADMIN_EMAIL;
export const salesPassword = process.env.ERP_SALES_PASSWORD || process.env.ERP_ADMIN_PASSWORD;
export const salesRoleCode = process.env.ERP_SALES_ROLE_CODE || process.env.ERP_ADMIN_ROLE_CODE || "ADMIN";

export async function signInForSales(page, erpBaseURL) {
  await page.goto(new URL("/login", erpBaseURL).toString());
  await page.locator('select[name="roleCode"]').selectOption(salesRoleCode);
  await page.locator('input[name="email"]').fill(salesEmail);
  await page.locator('input[name="password"]').fill(salesPassword);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).not.toHaveURL(/\/login(?:\?|$)/, { timeout: 20_000 });
}

export function uniqueToken(prefix) {
  return `${prefix}-${randomUUID()}`;
}

export async function getSalesLocation(page, erpBaseURL) {
  const response = await page.request.get(new URL("/api/sales/locations", erpBaseURL).toString());
  expect(response.status(), "Sales location discovery should be authorized").toBe(200);
  const body = await response.json();
  expect(body.items.length, "At least one active stock location is required").toBeGreaterThan(0);
  return body.items[0];
}

export async function createTestProduct(page, erpBaseURL, {
  name,
  productType = "STANDARD",
  baseUnit = "PCS",
  materialUnit = null,
  materialUnitsPerBaseUnit = null,
  isProcessingEnabled = false,
  sellingPrice = "100.00",
  gstPercentage = "0",
}) {
  const response = await page.request.post(new URL("/api/inventory/products", erpBaseURL).toString(), {
    data: {
      name,
      sku: name.toUpperCase().replace(/[^A-Z0-9]+/g, "-").slice(0, 70),
      productType,
      isProcessingEnabled,
      baseUnit,
      materialUnit,
      materialUnitsPerBaseUnit,
      sellingPrice,
      gstPercentage,
      minimumStock: "0",
    },
  });
  expect(response.status(), `Product creation failed: ${await response.text()}`).toBe(201);
  return response.json();
}

export async function createVariant(page, erpBaseURL, productId, attributes = { Finish: "Matte", Size: "Medium" }) {
  const response = await page.request.post(
    new URL(`/api/inventory/products/${productId}/variants`, erpBaseURL).toString(),
    { data: { attributes } },
  );
  expect(response.status(), `Variant creation failed: ${await response.text()}`).toBe(201);
  return response.json();
}

export async function configureSalesUnit(page, erpBaseURL, productId, {
  unit = "BOX",
  conversionFactor = "6",
  precision = 0,
}) {
  const response = await page.request.post(
    new URL(`/api/inventory/products/${productId}/units`, erpBaseURL).toString(),
    { data: {
      unit,
      conversionFactor,
      isPurchaseUnit: false,
      isSalesUnit: true,
      precision,
      roundingMode: "HALF_UP",
    } },
  );
  expect(response.status(), `Unit conversion setup failed: ${await response.text()}`).toBe(200);
  return response.json();
}

export async function receiveTestStock(page, erpBaseURL, {
  productId,
  locationId,
  quantity,
  variantId = null,
  unitCost = "20.00",
}) {
  const response = await page.request.post(new URL("/api/inventory/stock/movements", erpBaseURL).toString(), {
    data: {
      type: "INWARD",
      productId,
      variantId,
      locationId,
      quantity: String(quantity),
      unitCost,
      reference: uniqueToken("PW-SALES-SEED"),
      reason: "Automation fixture stock created through ERP inventory workflow API",
      idempotencyKey: randomUUID(),
    },
  });
  expect(response.status(), `Stock inward failed: ${await response.text()}`).toBe(201);
  return response.json();
}

export async function getProductStock(page, erpBaseURL, locationId, productId) {
  const url = new URL("/api/sales/products", erpBaseURL);
  url.searchParams.set("locationId", locationId);
  url.searchParams.set("page", "1");
  url.searchParams.set("pageSize", "100");
  const response = await page.request.get(url.toString());
  expect(response.status()).toBe(200);
  const body = await response.json();
  const product = body.items.find((item) => item.id === productId);
  expect(product, "Created test product should be discoverable by Sales").toBeTruthy();
  return product;
}

export async function createApiSale(page, erpBaseURL, {
  locationId,
  productId,
  variantId = null,
  quantity,
  saleUnit,
  allocations,
  createRemnant = false,
  customerName = uniqueToken("PW Sales Customer"),
}) {
  const response = await page.request.post(new URL("/api/sales", erpBaseURL).toString(), {
    data: {
      locationId,
      taxMode: "NON_GST",
      customerName,
      idempotencyKey: randomUUID(),
      lines: [{
        productId,
        ...(variantId ? { variantId } : {}),
        quantity: String(quantity),
        ...(saleUnit ? { saleUnit } : {}),
        ...(allocations ? { allocations } : {}),
        ...(createRemnant ? { createRemnant: true } : {}),
      }],
    },
  });
  const rawBody = await response.text();
  if (!rawBody.trim()) {
    throw new Error(
      `POST /api/sales returned an empty response (HTTP ${response.status()} ${response.statusText()}). ` +
      `Request: productId=${productId}, quantity=${quantity}, variantId=${variantId ?? "none"}, saleUnit=${saleUnit ?? "default"}. ` +
      "Check the ERP server terminal for the route/runtime error.",
    );
  }

  let body;
  try {
    body = JSON.parse(rawBody);
  } catch {
    throw new Error(
      `POST /api/sales returned non-JSON content (HTTP ${response.status()} ${response.statusText()}). ` +
      `Response preview: ${rawBody.slice(0, 1000)}`,
    );
  }
  return { response, body };
}
