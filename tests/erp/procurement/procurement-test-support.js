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
  const getOptions = async () => {
    const response = await page.request.get(new URL("/api/purchases/options?page=1&pageSize=100", erpBaseURL).toString());
    expect(response.status(), "Procurement supplier/location discovery must succeed").toBe(200);
    return response.json();
  };
  const getProducts = async () => {
    const response = await page.request.get(new URL("/api/purchases/products?page=1&pageSize=100", erpBaseURL).toString());
    expect(response.status(), "Procurement product discovery must succeed").toBe(200);
    return response.json();
  };

  let options = await getOptions();
  let productsBody = await getProducts();
  const suppliers = options.suppliers || [];
  const locations = options.locations || [];
  const products = productsBody.items || [];

  // Provision isolated, business-unit-scoped test fixtures through ERP APIs.
  // This avoids relying on manually curated QA master data and never writes to the DB directly.
  if (!suppliers.length) {
    const response = await page.request.post(new URL("/api/suppliers", erpBaseURL).toString(), {
      data: { name: `AAA PW Procurement Supplier ${randomUUID()}` },
    });
    const raw = await response.text();
    expect(response.status(), `Supplier fixture creation failed: ${raw}`).toBe(201);
    options = await getOptions();
  }

  if (!(options.locations || []).length) {
    const code = `PWPRC${randomUUID().replace(/-/g, "").slice(0, 10)}`.toUpperCase();
    const response = await page.request.post(new URL("/api/inventory/locations", erpBaseURL).toString(), {
      data: { name: `PW Procurement Location ${code}`, code },
    });
    const raw = await response.text();
    expect(response.status(), `Stock location fixture creation failed: ${raw}`).toBe(201);
    options = await getOptions();
  }

  const createProduct = async (label, gstPercentage = "18") => {
    const token = randomUUID();
    const response = await page.request.post(new URL("/api/inventory/products", erpBaseURL).toString(), {
      data: {
        name: `AAA PW Procurement ${label} ${token.slice(0, 8)}`,
        sku: `PW-PRC-${label}-${token.replace(/-/g, "").slice(0, 12)}`,
        productType: "STANDARD",
        baseUnit: "PCS",
        sellingPrice: "25.00",
        gstPercentage,
        minimumStock: "0",
      },
    });
    const raw = await response.text();
    expect(response.status(), `Product fixture creation failed: ${raw}`).toBe(201);
    const product = JSON.parse(raw);
    // Purchase unit cost is supplied explicitly in orderPayload; the purchase master
    // price is not writable through the product create contract.
    return { ...product, purchasePrice: "10.0000", gstPercentage };
  };

  const ensureProductCount = async (count) => {
    const eligible = products.filter((item) => !item.variants?.length && !(item.unitConversions || []).length && Number(item.purchasePrice) > 0);
    const created = [];
    while (eligible.length + created.length < count) created.push(await createProduct(`BASE-${created.length + 1}`));
    return [...eligible, ...created];
  };

  const ensureVariantProduct = async () => {
    const existing = products.find((item) => item.variants?.length);
    if (existing) return { ...existing, purchasePrice: Number(existing.purchasePrice) > 0 ? existing.purchasePrice : "10.0000" };
    const product = await createProduct("VARIANT");
    const response = await page.request.post(new URL(`/api/inventory/products/${product.id}/variants`, erpBaseURL).toString(), {
      data: { attributes: { Finish: "Matte" } },
    });
    const raw = await response.text();
    expect(response.status(), `Variant fixture creation failed: ${raw}`).toBe(201);
    const variant = JSON.parse(raw);
    return { ...product, variants: [variant] };
  };

  const ensureConversionProduct = async () => {
    const existing = products.find((item) => item.unitConversions?.length);
    if (existing) return { ...existing, purchasePrice: Number(existing.purchasePrice) > 0 ? existing.purchasePrice : "10.0000" };
    const product = await createProduct("CONVERSION", "0");
    const response = await page.request.post(new URL(`/api/inventory/products/${product.id}/units`, erpBaseURL).toString(), {
      data: {
        unit: "BOX",
        conversionFactor: "6",
        isPurchaseUnit: true,
        isSalesUnit: false,
        precision: 0,
        roundingMode: "HALF_UP",
      },
    });
    const raw = await response.text();
    expect(response.status(), `Purchase unit conversion fixture creation failed: ${raw}`).toBe(200);
    return { ...product, unitConversions: [{ unit: "BOX", conversionFactor: "6", precision: 0, roundingMode: "HALF_UP" }] };
  };

  let finalProducts = await ensureProductCount(2);
  const variantProduct = await ensureVariantProduct();
  const conversionProduct = await ensureConversionProduct();
  finalProducts = [
    ...finalProducts.filter((item) => item.id !== variantProduct.id && item.id !== conversionProduct.id),
    variantProduct,
    conversionProduct,
  ];
  return {
    suppliers: options.suppliers || [],
    locations: options.locations || [],
    products: finalProducts,
  };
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

export async function createInactiveSupplier(page, erpBaseURL) {
  const created = await page.request.post(new URL("/api/suppliers", erpBaseURL).toString(), {
    data: { name: `PW Inactive Supplier ${randomUUID()}` },
  });
  const raw = await created.text();
  expect(created.status(), `Inactive supplier fixture creation failed: ${raw}`).toBe(201);
  const supplier = JSON.parse(raw);
  const updated = await page.request.patch(new URL(`/api/suppliers/${supplier.id}`, erpBaseURL).toString(), {
    data: { isActive: false },
  });
  expect(updated.status(), `Inactive supplier fixture update failed: ${await updated.text()}`).toBe(200);
  return supplier.id;
}

export async function createInactiveProduct(page, erpBaseURL) {
  const token = randomUUID();
  const created = await page.request.post(new URL("/api/inventory/products", erpBaseURL).toString(), {
    data: {
      name: `PW Inactive Product ${token.slice(0, 8)}`,
      sku: `PW-INACTIVE-${token.replace(/-/g, "").slice(0, 12)}`,
      productType: "STANDARD", baseUnit: "PCS", sellingPrice: "10.00",
      gstPercentage: "0", minimumStock: "0",
    },
  });
  const raw = await created.text();
  expect(created.status(), `Inactive product fixture creation failed: ${raw}`).toBe(201);
  const product = JSON.parse(raw);
  const updated = await page.request.patch(new URL(`/api/inventory/products/${product.id}`, erpBaseURL).toString(), {
    data: { isActive: false },
  });
  expect(updated.status(), `Inactive product fixture update failed: ${await updated.text()}`).toBe(200);
  return product.id;
}

export async function createInactiveLocation(page, erpBaseURL) {
  const token = randomUUID();
  const code = `PWLOC${token.replace(/-/g, "").slice(0, 10)}`.toUpperCase();
  const created = await page.request.post(new URL("/api/inventory/locations", erpBaseURL).toString(), {
    data: { name: `PW Inactive Location ${token.slice(0, 8)}`, code },
  });
  const raw = await created.text();
  expect(created.status(), `Inactive location fixture creation failed: ${raw}`).toBe(201);
  const location = JSON.parse(raw);
  const updated = await page.request.patch(new URL(`/api/inventory/locations/${location.id}`, erpBaseURL).toString(), {
    data: { isActive: false },
  });
  expect(updated.status(), `Inactive location fixture update failed: ${await updated.text()}`).toBe(200);
  return location.id;
}
