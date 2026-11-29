import { randomUUID } from "node:crypto";
import { test, expect } from "../../../fixtures/db-fixtures.js";
import {
  inventorySession,
  inventoryFixtures,
  nonVariantProduct,
  requireInventoryCredentials,
  balance,
  stock
} from "./inventory-test-support.js";

const UI_COST = "17.2500";

async function openStock(page, erpBaseURL) {
  requireInventoryCredentials(test);
  await inventorySession(page);
  await page.goto(new URL("/inventory/stock", erpBaseURL).toString());
  await expect(page.getByRole("heading", { name: "Stock management" })).toBeVisible();
}

async function chooseProduct(page, product) {
  await page.getByLabel("Search products").fill(product.sku);
  const productSelect = page.getByLabel('Product').nth(1)
  await expect(productSelect.locator("option").filter({ hasText: product.sku })).toHaveCount(1, { timeout: 10_000 });
  await productSelect.selectOption(product.id);
}

async function confirmMovement(page, expectedTitle) {
  await page.getByRole("button", { name: "Record movement" }).click();
  const confirmation = page.getByRole("dialog");
  await expect(confirmation).toBeVisible();
  await expect(confirmation).toContainText("Confirm stock movement");
  await confirmation.getByRole("button", { name: "Confirm and record" }).click();

  const success = page.getByRole("dialog");
  await expect(success).toContainText(expectedTitle, { timeout: 20_000 });
  await success.getByRole("button", { name: "Done" }).click();
}

async function setCommonMovementFields(page, product, location, reference, quantity = "1") {
  await page.getByLabel("Location").first().selectOption(location.id);
  await chooseProduct(page, product);
  await page.getByLabel("Quantity").fill(quantity);
  await page.getByLabel("Reference").fill(reference);
}

async function readBalance(db, productId, locationId) {
  return balance(db, productId, locationId, null);
}

test.describe("INV-UI · Inventory browser end-to-end", () => {

  test("INV-UI-001 · Stock management screen loads balances and ledger", async ({ page, erpBaseURL }) => {
    await openStock(page, erpBaseURL);

    await expect(page.getByRole("heading", { name: "Stock Transactions" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Current stock" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Stock ledger" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Record movement" })).toBeVisible();
    await expect(page.getByRole("table").first()).toBeVisible();
    await expect(page.getByRole("table").nth(1)).toBeVisible();
  });

  test("INV-UI-002 · Search current stock by product SKU and filter by location", async ({ page, erpBaseURL }) => {
    await openStock(page, erpBaseURL);
    const fixtures = await inventoryFixtures(page, erpBaseURL);
    const availableBalances = await stock(page, erpBaseURL);
    const existingBalance = availableBalances.find((item) => item.product?.sku && item.location?.id);
    test.skip(!existingBalance, "No existing stock balance is available for the UI search/filter scenario.");

    const stockSection = page.locator("section").filter({ has: page.getByRole("heading", { name: "Current stock" }) });
    const locationFilter = stockSection.getByLabel("Location");
    await locationFilter.selectOption(existingBalance.location.id);

    const search = stockSection.getByLabel("Search");
    await search.fill(existingBalance.product.sku);
    await expect(stockSection.getByText(existingBalance.product.sku, { exact: true })).toBeVisible();
    await expect(stockSection.locator('table tr').getByText(existingBalance.location.name, { exact: true })).toBeVisible();

    // Ensure the selected location exists in the locations endpoint as well;
    // this guards against silently testing a stale table value.
    expect(fixtures.locations.some((item) => item.id === existingBalance.location.id)).toBeTruthy();
  });

  test("INV-UI-003 · Record stock inward through the browser and verify persisted balance", async ({ page, erpBaseURL, db }) => {
    await openStock(page, erpBaseURL);
    const fixtures = await inventoryFixtures(page, erpBaseURL);
    const product = nonVariantProduct(fixtures);
    test.skip(!product, "No active non-variant product is available for the inward UI scenario.");
    test.skip(!fixtures.locations.length, "No stock location is configured.");

    const location = fixtures.locations[0];
    const before = await readBalance(db, product.id, location.id);
    const beforeQuantity = Number(before?.quantity ?? 0);
    const beforeAverageCost = Number(before?.averageCost ?? 0);
    const reference = `PW-INV-UI-IN-${randomUUID()}`;

    await setCommonMovementFields(page, product, location, reference, "2");
    await page.getByLabel("Unit cost").fill(UI_COST);
    await page.getByLabel("Inward reason").selectOption("Stock Received");
    await confirmMovement(page, "Stock inward recorded");

    await expect.poll(async () => {
      const after = await readBalance(db, product.id, location.id);
      return Number(after?.quantity ?? 0);
    }, { timeout: 15_000 }).toBeCloseTo(beforeQuantity + 2, 5);

    const after = await readBalance(db, product.id, location.id);
    const expectedAverageCost = beforeQuantity > 0
      ? ((beforeQuantity * beforeAverageCost) + (2 * Number(UI_COST))) / (beforeQuantity + 2)
      : Number(UI_COST);
    expect(Number(after.averageCost)).toBeCloseTo(expectedAverageCost, 4);

    const ledger = await db.query(
      'SELECT sm."reference", sm."type", sle."quantityDelta" FROM "StockMovement" sm JOIN "StockLedgerEntry" sle ON sle."movementId" = sm."id" WHERE sm."reference" = $1 AND sle."productId" = $2 AND sle."locationId" = $3',
      [reference, product.id, location.id]
    );
    expect(ledger.rows).toHaveLength(1);
    expect(ledger.rows[0].type).toBe("INWARD");
    expect(Number(ledger.rows[0].quantityDelta)).toBe(2);

    const ledgerSection = page.locator("section").filter({ has: page.getByRole("heading", { name: "Stock ledger" }) });
    await ledgerSection.getByLabel("Search").fill(reference);
    await expect(ledgerSection.getByText(reference, { exact: true })).toBeVisible();
  });

  test("INV-UI-004 · Record stock outward through the browser and verify persisted balance", async ({ page, erpBaseURL, db }) => {
    await openStock(page, erpBaseURL);
    const existingBalances = await stock(page, erpBaseURL);
    const existing = existingBalances.find((item) => Number(item.quantity) >= 1 && item.variant == null);
    test.skip(!existing, "No non-variant stock balance with at least one unit is available for the outward UI scenario.");

    const fixtures = await inventoryFixtures(page, erpBaseURL);
    const product = fixtures.products.find((item) => item.id === existing.product.id);
    test.skip(!product, "The stock balance product is not available in the active product list.");

    const before = await readBalance(db, product.id, existing.location.id);
    const beforeQuantity = Number(before?.quantity ?? 0);
    test.skip(beforeQuantity < 1, "The selected product has insufficient persisted stock.");
    const reference = `PW-INV-UI-OUT-${randomUUID()}`;

    await page.getByLabel("Movement type").selectOption("OUTWARD");
    await setCommonMovementFields(page, product, existing.location, reference, "1");
    await page.getByLabel("Outward reason (optional)").selectOption("Internal Use");
    await confirmMovement(page, "Stock outward recorded");

    await expect.poll(async () => {
      const after = await readBalance(db, product.id, existing.location.id);
      return Number(after?.quantity ?? 0);
    }, { timeout: 15_000 }).toBeCloseTo(beforeQuantity - 1, 5);

    const movement = await db.query(
      'SELECT sm."type", sle."quantityDelta" FROM "StockMovement" sm JOIN "StockLedgerEntry" sle ON sle."movementId" = sm."id" WHERE sm."reference" = $1 AND sle."productId" = $2',
      [reference, product.id]
    );
    expect(movement.rows).toHaveLength(1);
    expect(movement.rows[0].type).toBe("OUTWARD");
    expect(Number(movement.rows[0].quantityDelta)).toBe(-1);
  });

  test("INV-UI-005 · Record stock adjustment increase through the browser", async ({ page, erpBaseURL, db }) => {
    await openStock(page, erpBaseURL);
    const fixtures = await inventoryFixtures(page, erpBaseURL);
    const product = nonVariantProduct(fixtures);
    test.skip(!product, "No active non-variant product is available for the adjustment UI scenario.");
    test.skip(!fixtures.locations.length, "No stock location is configured.");

    const location = fixtures.locations[0];
    const before = await readBalance(db, product.id, location.id);
    const beforeQuantity = Number(before?.quantity ?? 0);
    const reference = `PW-INV-UI-ADJ-${randomUUID()}`;

    await page.getByLabel("Movement type").selectOption("ADJUSTMENT");
    await setCommonMovementFields(page, product, location, reference, "1");
    await page.getByLabel("AdjustmentIncrease").selectOption("INCREASE");
    await page.getByLabel("Unit cost").fill(UI_COST);
    await page.getByLabel("Adjustment reason").selectOption("Found / Recovered Stock");
    await confirmMovement(page, "Stock adjustment recorded");

    await expect.poll(async () => {
      const after = await readBalance(db, product.id, location.id);
      return Number(after?.quantity ?? 0);
    }, { timeout: 15_000 }).toBeCloseTo(beforeQuantity + 1, 5);

    const movement = await db.query(
      'SELECT sm."type", sle."quantityDelta" FROM "StockMovement" sm JOIN "StockLedgerEntry" sle ON sle."movementId" = sm."id" WHERE sm."reference" = $1 AND sle."productId" = $2',
      [reference, product.id]
    );
    expect(movement.rows).toHaveLength(1);
    expect(movement.rows[0].type).toBe("ADJUSTMENT");
    expect(Number(movement.rows[0].quantityDelta)).toBe(1);
  });

  test("INV-UI-006 · Prevent outward movement when requested quantity exceeds available stock", async ({ page, erpBaseURL }) => {
    await openStock(page, erpBaseURL);
    const fixtures = await inventoryFixtures(page, erpBaseURL);
    const existingBalances = await stock(page, erpBaseURL);
    const existing = existingBalances.find((item) => item.variant == null && Number(item.quantity) > 0);
    test.skip(!existing, "No positive non-variant stock balance is available for the insufficient-stock UI scenario.");

    const product = fixtures.products.find((item) => item.id === existing.product.id);
    test.skip(!product, "The selected stock product is not available in the active product list.");

    await page.getByLabel("Movement type").selectOption("OUTWARD");
    await setCommonMovementFields(page, product, existing.location, `PW-INV-UI-INSUFFICIENT-${randomUUID()}`, String(Number(existing.quantity) + 1));
    await expect(page.getByRole("alert").filter({ hasText: "Insufficient stock at the selected source" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Record movement" })).toBeDisabled();
  });

  test("INV-UI-007 · Transfer stock between locations through the browser", async ({ page, erpBaseURL, db }) => {
    await openStock(page, erpBaseURL);
    const fixtures = await inventoryFixtures(page, erpBaseURL);
    const existingBalances = await stock(page, erpBaseURL);
    const sourceBalance = existingBalances.find((item) =>
      item.variant == null &&
      Number(item.quantity) >= 1 &&
      fixtures.locations.some((location) => location.id === item.location.id) &&
      fixtures.locations.some((location) => location.id !== item.location.id)
    );
    test.skip(!sourceBalance, "No non-variant stock balance and second location are available for transfer.");
    const product = fixtures.products.find((item) => item.id === sourceBalance.product.id);
    test.skip(!product, "The selected source stock product is not available in the active product list.");
    const source = fixtures.locations.find((item) => item.id === sourceBalance.location.id);
    const destination = fixtures.locations.find((item) => item.id !== source.id);
    const sourceBefore = Number((await readBalance(db, product.id, source.id))?.quantity ?? 0);
    const destinationBefore = Number((await readBalance(db, product.id, destination.id))?.quantity ?? 0);
    test.skip(sourceBefore < 1, "The selected source location has insufficient persisted stock.");
    const reference = `PW-INV-UI-TRANSFER-${randomUUID()}`;

    await page.getByLabel("Movement type").selectOption("TRANSFER");
    await page.getByLabel("From location").selectOption(source.id);
    await page.getByLabel("To location").selectOption(destination.id);
    await page.pause()
    await chooseProduct(page, product);
    await page.getByLabel("Quantity").fill("1");
    await page.getByLabel("Reference").fill(reference);
    await page.getByLabel("Transfer reason").selectOption("Inter-location relocation");
    await expect(page.getByText("Transfer stock availability")).toBeVisible();
    await expect(page.getByRole("button", { name: "Record movement" })).toBeEnabled();
    await confirmMovement(page, "Stock transferred successfully");

    await expect.poll(async () => Number((await readBalance(db, product.id, source.id))?.quantity ?? 0), { timeout: 15_000 }).toBeCloseTo(sourceBefore - 1, 5);
    await expect.poll(async () => Number((await readBalance(db, product.id, destination.id))?.quantity ?? 0), { timeout: 15_000 }).toBeCloseTo(destinationBefore + 1, 5);

    const ledger = await db.query(
      'SELECT sm."type", sle."locationId", sle."quantityDelta" FROM "StockMovement" sm JOIN "StockLedgerEntry" sle ON sle."movementId" = sm."id" WHERE sm."reference" = $1 AND sle."productId" = $2 ORDER BY sle."locationId"',
      [reference, product.id]
    );
    expect(ledger.rows).toHaveLength(2);
    expect(ledger.rows.every((row) => row.type === "TRANSFER")).toBeTruthy();
    expect(ledger.rows.reduce((sum, row) => sum + Number(row.quantityDelta), 0)).toBeCloseTo(0, 6);
    expect(ledger.rows.find((row) => row.locationId === source.id)).toBeTruthy();
    expect(ledger.rows.find((row) => row.locationId === destination.id)).toBeTruthy();
  });

});
