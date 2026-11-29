import { randomUUID } from "node:crypto";
import { test, expect } from "../../../fixtures/db-fixtures.js";
import {
  salesEmail, salesPassword, signInForSales, uniqueToken,
  getSalesLocation, createTestProduct, createVariant, configureSalesUnit,
  receiveTestStock, getProductStock, createApiSale,
} from "./sales-test-support.js";

test.describe("Sales advanced inventory allocation · API + database reconciliation", () => {
  test.beforeEach(async ({ page, erpBaseURL }) => {
    test.skip(!salesEmail || !salesPassword,
      "Configure ERP_SALES_EMAIL / ERP_SALES_PASSWORD or ERP_ADMIN_EMAIL / ERP_ADMIN_PASSWORD.");
    await signInForSales(page, erpBaseURL);
  });

  test("SALE-ADV-001 creates a variant through Inventory, sells that variant, and deducts only its stock", async ({ page, erpBaseURL, db }) => {
    const location = await getSalesLocation(page, erpBaseURL);
    const product = await createTestProduct(page, erpBaseURL, {
      name: uniqueToken("PW Variant Product"), sellingPrice: "250.00", gstPercentage: "5",
    });
    const variant = await createVariant(page, erpBaseURL, product.id, { Finish: "Walnut", Size: "Large" });

    await receiveTestStock(page, erpBaseURL, {
      productId: product.id, variantId: variant.id, locationId: location.id, quantity: "5", unitCost: "100.00",
    });
    const discovered = await getProductStock(page, erpBaseURL, location.id, product.id);
    const variantBalance = discovered.stockBalances.find((item) => item.variantId === variant.id);
    expect(variantBalance).toBeTruthy();
    expect(Number(variantBalance.quantity)).toBe(5);

    const missingVariant = await createApiSale(page, erpBaseURL, {
      locationId: location.id, productId: product.id, quantity: "1",
    });
    expect(missingVariant.response.status()).toBe(400);
    expect(missingVariant.body.error).toContain("variant");

    const { response, body } = await createApiSale(page, erpBaseURL, {
      locationId: location.id, productId: product.id, variantId: variant.id, quantity: "1",
    });
    expect(response.status(), JSON.stringify(body)).toBe(201);

    const saleLine = await db.query(
      'SELECT sl."variantId", sl."quantity"::text AS quantity, sl."variantCode" FROM "SaleLine" sl WHERE sl."saleId" = $1',
      [body.saleId],
    );
    expect(saleLine.rows).toHaveLength(1);
    expect(saleLine.rows[0].variantId).toBe(variant.id);
    expect(Number(saleLine.rows[0].quantity)).toBe(1);

    const balances = await db.query(
      'SELECT sb."quantity"::text AS quantity FROM "StockBalance" sb WHERE sb."businessUnitId" = (SELECT "businessUnitId" FROM "Product" WHERE "id" = $1) AND sb."productId" = $1 AND sb."locationId" = $2 AND sb."stockKind" = \'STANDARD\' AND sb."variantId" = $3',
      [product.id, location.id, variant.id],
    );
    expect(balances.rows).toHaveLength(1);
    expect(Number(balances.rows[0].quantity)).toBe(4);
  });

  test("SALE-ADV-002 sells in an alternate unit and reconciles base-stock conversion", async ({ page, erpBaseURL, db }) => {
    const location = await getSalesLocation(page, erpBaseURL);
    const product = await createTestProduct(page, erpBaseURL, {
      name: uniqueToken("PW Unit Conversion"), baseUnit: "PCS", sellingPrice: "60.00", gstPercentage: "0",
    });
    await configureSalesUnit(page, erpBaseURL, product.id, { unit: "BOX", conversionFactor: "6", precision: 0 });
    await receiveTestStock(page, erpBaseURL, {
      productId: product.id, locationId: location.id, quantity: "12", unitCost: "10.00",
    });
    const discovered = await getProductStock(page, erpBaseURL, location.id, product.id);
    const balance = discovered.stockBalances.find((item) => item.variantId === null);
    expect(balance).toBeTruthy();

    const invalidUnit = await createApiSale(page, erpBaseURL, {
      locationId: location.id, productId: product.id, quantity: "1", saleUnit: "ROLL",
      allocations: [{ sourceType: "STANDARD", sourceId: balance.id, quantity: "1" }],
    });
    expect(invalidUnit.response.status()).toBe(400);

    const { response, body } = await createApiSale(page, erpBaseURL, {
      locationId: location.id, productId: product.id, quantity: "1", saleUnit: "BOX",
      allocations: [{ sourceType: "STANDARD", sourceId: balance.id, quantity: "6" }],
    });
    expect(response.status(), JSON.stringify(body)).toBe(201);

    const allocation = await db.query(
      'SELECT a."quantity"::text AS allocated_quantity, a."baseQuantity"::text AS base_quantity, a."unit", a."conversionFactor"::text AS factor FROM "SaleLineStockAllocation" a JOIN "SaleLine" sl ON sl."id" = a."saleLineId" WHERE sl."saleId" = $1',
      [body.saleId],
    );
    expect(allocation.rows).toHaveLength(1);
    expect(Number(allocation.rows[0].allocated_quantity)).toBe(6);
    expect(Number(allocation.rows[0].base_quantity)).toBe(1);
    expect(allocation.rows[0].unit).toBe("PCS");
    // Stored conversion factor is expressed as base-unit quantity per allocated stock unit.
    expect(Number(allocation.rows[0].factor)).toBeCloseTo(1 / 6, 8);

    const after = await db.query(
      'SELECT "quantity"::text AS quantity FROM "StockBalance" WHERE "id" = $1',
      [balance.id],
    );
    expect(Number(after.rows[0].quantity)).toBe(6);
  });

  test("SALE-ADV-003 creates a material remnant from a pack and consumes part of it in a later sale", async ({ page, erpBaseURL, db }) => {
    const location = await getSalesLocation(page, erpBaseURL);
    const product = await createTestProduct(page, erpBaseURL, {
      name: uniqueToken("PW Material Remnant"),
      productType: "MATERIAL",
      baseUnit: "BOX",
      materialUnit: "SQFT",
      materialUnitsPerBaseUnit: "100",
      isProcessingEnabled: true,
      sellingPrice: "200.00",
      gstPercentage: "0",
    });
    await receiveTestStock(page, erpBaseURL, {
      productId: product.id, locationId: location.id, quantity: "1", unitCost: "100.00",
    });
    const discovered = await getProductStock(page, erpBaseURL, location.id, product.id);
    const standardBalance = discovered.stockBalances.find((item) => item.variantId === null);
    expect(standardBalance).toBeTruthy();

    const { response: openingResponse, body: opening } = await createApiSale(page, erpBaseURL, {
      locationId: location.id,
      productId: product.id,
      quantity: "40",
      saleUnit: "SQFT",
      createRemnant: true,
      allocations: [{ sourceType: "STANDARD", sourceId: standardBalance.id, quantity: "1" }],
    });
    expect(openingResponse.status(), JSON.stringify(opening)).toBe(201);

    const opened = await page.request.get(new URL(`/api/inventory/remnants?productId=${product.id}&locationId=${location.id}&status=AVAILABLE`, erpBaseURL).toString());
    expect(opened.status()).toBe(200);
    const openedBody = await opened.json();
    const remnant = openedBody.items.find((item) => Number(item.quantity) === 60);
    expect(remnant, "Opening a partial pack sale should leave 60 SQFT available as a remnant").toBeTruthy();

    const consumed = await createApiSale(page, erpBaseURL, {
      locationId: location.id,
      productId: product.id,
      quantity: "10",
      saleUnit: "SQFT",
      allocations: [{ sourceType: "REMNANT", sourceId: remnant.id, quantity: "10" }],
    });
    expect(consumed.response.status(), JSON.stringify(consumed.body)).toBe(201);

    const remnantDb = await db.query(
      'SELECT r."quantity"::text AS quantity, r."unit", r."status" FROM "MaterialRemnant" r WHERE r."id" = $1',
      [remnant.id],
    );
    expect(remnantDb.rows).toHaveLength(1);
    expect(Number(remnantDb.rows[0].quantity)).toBe(50);
    expect(remnantDb.rows[0].unit).toBe("SQFT");
    expect(remnantDb.rows[0].status).toBe("AVAILABLE");

    const allocations = await db.query(
      'SELECT a."sourceType", a."quantity"::text AS quantity FROM "SaleLineStockAllocation" a JOIN "SaleLine" sl ON sl."id" = a."saleLineId" WHERE sl."saleId" = $1',
      [consumed.body.saleId],
    );
    expect(allocations.rows).toHaveLength(1);
    expect(allocations.rows[0].sourceType).toBe("REMNANT");
    expect(Number(allocations.rows[0].quantity)).toBe(10);
  });
});
