import { randomUUID } from "node:crypto";
import { test, expect } from "../../../fixtures/db-fixtures.js";
import {
  requireProcurementCredentials, procurementSession, procurementFixtures,
  orderPayload, createOrder, receiptPayload, createReceipt, fetchOrder, round2
} from "./procurement-test-support.js";

test.describe.configure({ mode: "serial" });

test.describe("Procurement business E2E regression", () => {
  let fixtures;
  test.beforeEach(async ({ page, erpBaseURL }) => {
    requireProcurementCredentials(test);
    await procurementSession(page, erpBaseURL);
    fixtures = await procurementFixtures(page, erpBaseURL);
  });

  function basicProduct() {
    return fixtures.products.find(p => !p.variants?.length &&
      Number(p.purchasePrice) > 0 && Number(p.gstPercentage) >= 0 &&
      Number(p.gstPercentage) <= 100);
  }
  function secondProduct(first) {
    return fixtures.products.find(p => p.id !== first.id && !p.variants?.length && Number(p.purchasePrice) > 0);
  }
  function supplier() { return fixtures.suppliers[0]; }
  function location() { return fixtures.locations[0]; }
  async function need(value, message) { expect(value, message).toBeTruthy(); return value; }

  test("PRC-E2E-002 · creates a purchase order with multiple products", async ({ page, erpBaseURL, db }) => {
    await need(supplier() && location(), "Active supplier and location are required.");
    const first = basicProduct(); await need(first, "A purchasable non-variant product is required.");
    const second = secondProduct(first); await need(second, "A second purchasable product is required.");
    const payload = orderPayload(supplier(), [
      { product: first, quantity: "2" }, { product: second, quantity: "4" }
    ]);
    const { response, body } = await createOrder(page, erpBaseURL, payload);
    expect(response.status()).toBe(201);
    const rows = await fetchOrder(db, body.purchaseOrderId);
    expect(rows).toHaveLength(2);
    expect(new Set(rows.map(r => r.productId))).toEqual(new Set([first.id, second.id]));
    expect(rows.every(r => Number(r.receivedPurchaseQuantity) === 0)).toBe(true);
  });

  test("PRC-E2E-003 · GST purchase calculates line and order tax", async ({ page, erpBaseURL, db }) => {
    await need(supplier(), "Active supplier required.");
    const p = fixtures.products.find(x => !x.variants?.length && Number(x.purchasePrice) > 0 && Number(x.gstPercentage) > 0); await need(p, "GST-rated non-variant product required.");
    const qty = 3, cost = Number(p.purchasePrice).toFixed(4), gst = Number(p.gstPercentage);
    const subtotal = round2(qty * Number(cost)), tax = round2(subtotal * gst / 100);
    await need(tax > 0, "Selected product must produce a non-zero GST amount for this test.");
    const { response, body } = await createOrder(page, erpBaseURL, orderPayload(supplier(), [{ product:p, quantity:String(qty), unitCost:cost }], "GST"));
    expect(response.status()).toBe(201);
    const rows = await fetchOrder(db, body.purchaseOrderId);
    expect(round2(rows[0].purchaseQuantity * rows[0].purchaseUnitCost)).toBe(subtotal);
    const saved = await db.query('SELECT "subtotal","taxAmount","total","taxMode" FROM "PurchaseOrder" WHERE "id"=$1',[body.purchaseOrderId]);
    expect(saved.rows[0].taxMode).toBe("GST");
    expect(round2(saved.rows[0].subtotal)).toBe(subtotal);
    expect(round2(saved.rows[0].taxAmount)).toBe(tax);
    expect(round2(saved.rows[0].total)).toBe(round2(subtotal+tax));
  });

  test("PRC-E2E-004 · NON_GST purchase has zero tax", async ({ page, erpBaseURL, db }) => {
    await need(supplier(), "Active supplier required.");
    const p=basicProduct(); await need(p,"Purchasable product required.");
    const {response,body}=await createOrder(page,erpBaseURL,orderPayload(supplier(),[{product:p,quantity:"2"}],"NON_GST"));
    expect(response.status()).toBe(201);
    const r=await db.query('SELECT "subtotal","taxAmount","total","taxMode" FROM "PurchaseOrder" WHERE "id"=$1',[body.purchaseOrderId]);
    expect(r.rows).toHaveLength(1); expect(r.rows[0].taxMode).toBe("NON_GST");
    expect(Number(r.rows[0].taxAmount)).toBe(0);
    expect(round2(r.rows[0].total)).toBe(round2(r.rows[0].subtotal));
  });

  test("PRC-E2E-005 · variant product requires and persists selected variant", async ({page,erpBaseURL,db}) => {
    await need(supplier(),"Active supplier required.");
    const p=fixtures.products.find(x=>x.variants?.length && Number(x.purchasePrice)>0);
    await need(p,"No active variant product is configured.");
    const variant=p.variants[0];
    const {response,body}=await createOrder(page,erpBaseURL,orderPayload(supplier(),[{product:p,variantId:variant.id,quantity:"2"}]));
    expect(response.status()).toBe(201);
    const rows=await fetchOrder(db,body.purchaseOrderId);
    expect(rows).toHaveLength(1); expect(rows[0].variantId).toBe(variant.id);
  });

  test("PRC-E2E-006 · purchase unit conversion stores converted base quantity", async ({page,erpBaseURL,db}) => {
    await need(supplier(),"Active supplier required.");
    const p=fixtures.products.find(x=>!x.variants?.length && x.unitConversions?.length && Number(x.purchasePrice)>0);
    await need(p,"No product with configured alternate purchase unit is available.");
    const conversion=p.unitConversions[0];
    const {response,body}=await createOrder(page,erpBaseURL,orderPayload(supplier(),[{product:p,quantity:"2",unit:conversion.unit}],"NON_GST"));
    expect(response.status()).toBe(201);
    const rows=await fetchOrder(db,body.purchaseOrderId);
    expect(rows).toHaveLength(1);
    expect(Number(rows[0].quantity)).toBeCloseTo(2*Number(conversion.conversionFactor), Number(conversion.precision ?? 4));
  });

  test("PRC-E2E-007/008 · partial receipt then final receipt closes the PO", async ({page,erpBaseURL,db}) => {
    await need(supplier() && location(),"Supplier and location required.");
    const p=basicProduct(); await need(p,"Purchasable product required.");
    const {response,body}=await createOrder(page,erpBaseURL,orderPayload(supplier(),[{product:p,quantity:"5"}],"NON_GST"));
    expect(response.status()).toBe(201);
    let lines=await fetchOrder(db,body.purchaseOrderId); const line=lines[0];
    let receipt=await createReceipt(page,erpBaseURL,receiptPayload({id:body.purchaseOrderId},location(),null,[{lineId:line.lineId,quantity:"2"}]));
    expect(receipt.response.status()).toBe(201);
    lines=await fetchOrder(db,body.purchaseOrderId);
    expect(lines[0].status).toBe("PARTIALLY_RECEIVED"); expect(Number(lines[0].receivedPurchaseQuantity)).toBe(2);
    receipt=await createReceipt(page,erpBaseURL,receiptPayload({id:body.purchaseOrderId},location(),null,[{lineId:line.lineId,quantity:"3"}]));
    expect(receipt.response.status()).toBe(201);
    lines=await fetchOrder(db,body.purchaseOrderId);
    expect(lines[0].status).toBe("RECEIVED"); expect(Number(lines[0].receivedPurchaseQuantity)).toBe(5);
    const count=await db.query('SELECT COUNT(*)::int AS n FROM "PurchaseReceipt" WHERE "purchaseOrderId"=$1',[body.purchaseOrderId]);
    expect(count.rows[0].n).toBe(2);
  });

  test("PRC-E2E-009/012 · receives selected lines in separate deliveries", async ({page,erpBaseURL,db}) => {
    await need(supplier() && location(),"Supplier and location required.");
    const p1=basicProduct(); await need(p1,"Purchasable product required.");
    const p2=secondProduct(p1); await need(p2,"Second product required.");
    const {response,body}=await createOrder(page,erpBaseURL,orderPayload(supplier(),[{product:p1,quantity:"2"},{product:p2,quantity:"4"}],"NON_GST"));
    expect(response.status()).toBe(201);
    const lines=await fetchOrder(db,body.purchaseOrderId);
    const first=await createReceipt(page,erpBaseURL,receiptPayload({id:body.purchaseOrderId},location(),null,[{lineId:lines[0].lineId,quantity:"2"}]));
    expect(first.response.status()).toBe(201);
    const after=await fetchOrder(db,body.purchaseOrderId);
    expect(after[0].status).toBe("PARTIALLY_RECEIVED");
    expect(Number(after.find(x=>x.lineId===lines[1].lineId).receivedPurchaseQuantity)).toBe(0);
    const second=await createReceipt(page,erpBaseURL,receiptPayload({id:body.purchaseOrderId},location(),null,[{lineId:lines[1].lineId,quantity:"4"}]));
    expect(second.response.status()).toBe(201);
    const final=await fetchOrder(db,body.purchaseOrderId);
    expect(final[0].status).toBe("RECEIVED");
    expect(final.every(x=>Number(x.receivedPurchaseQuantity)===Number(x.purchaseQuantity))).toBe(true);
  });

  test("PRC-E2E-010 · over-receipt is rejected without stock or receipt side effects", async ({page,erpBaseURL,db}) => {
    await need(supplier() && location(),"Supplier and location required.");
    const p=basicProduct(); await need(p,"Purchasable product required.");
    const {response,body}=await createOrder(page,erpBaseURL,orderPayload(supplier(),[{product:p,quantity:"2"}],"NON_GST"));
    expect(response.status()).toBe(201);
    const line=(await fetchOrder(db,body.purchaseOrderId))[0];
    const before=await db.query('SELECT COUNT(*)::int AS n FROM "PurchaseReceipt" WHERE "purchaseOrderId"=$1',[body.purchaseOrderId]);
    const failed=await createReceipt(page,erpBaseURL,receiptPayload({id:body.purchaseOrderId},location(),null,[{lineId:line.lineId,quantity:"3"}]));
    expect(failed.response.status()).toBe(409);
    const after=await db.query('SELECT COUNT(*)::int AS n FROM "PurchaseReceipt" WHERE "purchaseOrderId"=$1',[body.purchaseOrderId]);
    expect(after.rows[0].n).toBe(before.rows[0].n);
    const unchanged=await fetchOrder(db,body.purchaseOrderId);
    expect(Number(unchanged[0].receivedPurchaseQuantity)).toBe(0);
  });

  test("PRC-E2E-011 · fully received PO rejects another receipt", async ({page,erpBaseURL,db}) => {
    await need(supplier() && location(),"Supplier and location required.");
    const p=basicProduct(); await need(p,"Purchasable product required.");
    const {response,body}=await createOrder(page,erpBaseURL,orderPayload(supplier(),[{product:p,quantity:"1"}],"NON_GST"));
    expect(response.status()).toBe(201);
    const line=(await fetchOrder(db,body.purchaseOrderId))[0];
    const first=await createReceipt(page,erpBaseURL,receiptPayload({id:body.purchaseOrderId},location(),null,[{lineId:line.lineId,quantity:"1"}]));
    expect(first.response.status()).toBe(201);
    const second=await createReceipt(page,erpBaseURL,receiptPayload({id:body.purchaseOrderId},location(),null,[{lineId:line.lineId,quantity:"1"}]));
    expect(second.response.status()).toBe(409);
    expect((await fetchOrder(db,body.purchaseOrderId))[0].status).toBe("RECEIVED");
  });

  test("PRC-E2E-013/014/015/016 · receipt updates stock, weighted cost, ledger and balanced journal", async ({page,erpBaseURL,db}) => {
    await need(supplier() && location(),"Supplier and location required.");
    const p=fixtures.products.find(x=>!x.variants?.length && Number(x.purchasePrice)>0 && Number(x.gstPercentage)>0); await need(p,"GST-rated non-variant product required.");
    const {response,body}=await createOrder(page,erpBaseURL,orderPayload(supplier(),[{product:p,quantity:"3",unitCost:"17.2500"}],"GST"));
    expect(response.status()).toBe(201);
    const line=(await fetchOrder(db,body.purchaseOrderId))[0];
    const before=await db.query('SELECT "quantity","averageCost" FROM "StockBalance" WHERE "businessUnitId"=(SELECT "businessUnitId" FROM "PurchaseOrder" WHERE "id"=$1) AND "locationId"=$2 AND "productId"=$3 AND "variantId" IS NULL AND "stockKind"=\'STANDARD\'',[body.purchaseOrderId,location().id,p.id]);
    const oldQty=Number(before.rows[0]?.quantity||0), oldCost=Number(before.rows[0]?.averageCost||0);
    const receipt=await createReceipt(page,erpBaseURL,receiptPayload({id:body.purchaseOrderId},location(),null,[{lineId:line.lineId,quantity:"3"}]));
    expect(receipt.response.status()).toBe(201);
    const after=await db.query('SELECT "quantity","averageCost" FROM "StockBalance" WHERE "businessUnitId"=(SELECT "businessUnitId" FROM "PurchaseOrder" WHERE "id"=$1) AND "locationId"=$2 AND "productId"=$3 AND "variantId" IS NULL AND "stockKind"=\'STANDARD\'',[body.purchaseOrderId,location().id,p.id]);
    expect(Number(after.rows[0].quantity)).toBeCloseTo(oldQty+3,6);
    const expectedCost=round2(((oldQty*oldCost)+(3*17.25))/(oldQty+3));
    expect(round2(after.rows[0].averageCost)).toBe(expectedCost);
    const led=await db.query('SELECT "quantityDelta","unitCost" FROM "StockLedgerEntry" WHERE "movementId"=(SELECT "stockMovementId" FROM "PurchaseReceipt" WHERE "id"=$1)',[receipt.body.receiptId]);
    expect(led.rows).toHaveLength(1); expect(Number(led.rows[0].quantityDelta)).toBe(3);
    const journal=await db.query('SELECT je."status",jl."debit",jl."credit",a."code" AS "code" FROM "JournalEntry" je JOIN "JournalLine" jl ON jl."journalEntryId"=je."id" JOIN "Account" a ON a."id"=jl."accountId" WHERE je."sourceType"=\'PURCHASE_RECEIPT\' AND je."sourceId"=$1',[receipt.body.receiptId]);
    expect(journal.rows).toHaveLength(3); expect(journal.rows.every(x=>x.status==="POSTED")).toBe(true);
    const debit=journal.rows.reduce((s,x)=>s+Number(x.debit),0), credit=journal.rows.reduce((s,x)=>s+Number(x.credit),0);
    expect(round2(debit)).toBe(round2(credit));
    const total=await db.query('SELECT "subtotal","taxAmount","total" FROM "PurchaseReceipt" WHERE "id"=$1',[receipt.body.receiptId]);
    const sum=(code,field)=>round2(journal.rows.filter(x=>x.code===code).reduce((s,x)=>s+Number(x[field]),0));
    expect(sum("1200","debit")).toBe(round2(total.rows[0].subtotal));
    expect(sum("1300","debit")).toBe(round2(total.rows[0].taxAmount));
    expect(sum("2000","credit")).toBe(round2(total.rows[0].total));
  });

  test("PRC-E2E-017 · each partial receipt posts its own journal", async ({page,erpBaseURL,db}) => {
    await need(supplier() && location(),"Supplier and location required.");
    const p=basicProduct(); await need(p,"Purchasable product required.");
    const {response,body}=await createOrder(page,erpBaseURL,orderPayload(supplier(),[{product:p,quantity:"4"}],"NON_GST"));
    expect(response.status()).toBe(201);
    const line=(await fetchOrder(db,body.purchaseOrderId))[0];
    const a=await createReceipt(page,erpBaseURL,receiptPayload({id:body.purchaseOrderId},location(),null,[{lineId:line.lineId,quantity:"1"}]));
    const b=await createReceipt(page,erpBaseURL,receiptPayload({id:body.purchaseOrderId},location(),null,[{lineId:line.lineId,quantity:"3"}]));
    expect(a.response.status()).toBe(201); expect(b.response.status()).toBe(201);
    const journals=await db.query('SELECT "sourceId","status" FROM "JournalEntry" WHERE "sourceType"=\'PURCHASE_RECEIPT\' AND "sourceId" IN ($1,$2)',[a.body.receiptId,b.body.receiptId]);
    expect(journals.rows).toHaveLength(2);
    expect(journals.rows.every(x=>x.status==="POSTED")).toBe(true);
  });

  test("PRC-E2E-018 · PO and receipt idempotency replays and conflicting payloads", async ({page,erpBaseURL,db}) => {
    await need(supplier() && location(),"Supplier and location required.");
    const p=basicProduct(); await need(p,"Purchasable product required.");
    const payload=orderPayload(supplier(),[{product:p,quantity:"2"}],"NON_GST");
    const first=await createOrder(page,erpBaseURL,payload); expect(first.response.status()).toBe(201);
    const replay=await createOrder(page,erpBaseURL,payload); expect(replay.response.status()).toBe(200);
    expect(replay.body.purchaseOrderId).toBe(first.body.purchaseOrderId); expect(replay.body.replayed).toBe(true);
    const conflict=await createOrder(page,erpBaseURL,{...payload,notes:"Changed payload"});
    expect(conflict.response.status()).toBe(409);
    const line=(await fetchOrder(db,first.body.purchaseOrderId))[0];
    const rp=receiptPayload({id:first.body.purchaseOrderId},location(),null,[{lineId:line.lineId,quantity:"1"}]);
    const rr1=await createReceipt(page,erpBaseURL,rp); expect(rr1.response.status()).toBe(201);
    const rr2=await createReceipt(page,erpBaseURL,rp); expect(rr2.response.status()).toBe(200);
    expect(rr2.body.receiptId).toBe(rr1.body.receiptId); expect(rr2.body.replayed).toBe(true);
    const rc=await createReceipt(page,erpBaseURL,{...rp,supplierInvoiceNumber:"different invoice"});
    expect(rc.response.status()).toBe(409);
    const count=await db.query('SELECT COUNT(*)::int AS n FROM "PurchaseReceipt" WHERE "purchaseOrderId"=$1',[first.body.purchaseOrderId]);
    expect(count.rows[0].n).toBe(1);
  });
});
