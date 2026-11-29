import { randomUUID } from "node:crypto";
import { test, expect } from "../../../fixtures/db-fixtures.js";
import {
  requireProcurementCredentials, procurementSession, procurementFixtures,
  orderPayload, createOrder, receiptPayload, createReceipt,
  createInactiveSupplier, createInactiveProduct, createInactiveLocation
} from "./procurement-test-support.js";

test.describe("Procurement request validation and isolation", () => {
  let fixtures;
  test.beforeEach(async ({page,erpBaseURL}) => {
    requireProcurementCredentials(test);
    await procurementSession(page,erpBaseURL);
    fixtures=await procurementFixtures(page,erpBaseURL);
  });
  const supplier=()=>fixtures.suppliers[0];
  const product=()=>fixtures.products.find(p=>!p.variants?.length && !(p.unitConversions||[]).length);
  const location=()=>fixtures.locations[0];
  async function orderCount(db) {
    const r=await db.query('SELECT COUNT(*)::int AS n FROM "PurchaseOrder"');
    return r.rows[0].n;
  }
  async function expectNoOrderSideEffect(db,before) { expect(await orderCount(db)).toBe(before); }

  test("PRC-VAL-001 · inactive supplier is rejected",async({page,erpBaseURL,db})=>{
    const id=await createInactiveSupplier(page,erpBaseURL);
    const p=product(); expect(p, "Procurement fixture must include a base-unit product").toBeTruthy();
    const before=await orderCount(db);
    const r=await createOrder(page,erpBaseURL,orderPayload({id},[{product:p}]));
    expect(r.response.status()).toBe(400); await expectNoOrderSideEffect(db,before);
  });

  test("PRC-VAL-002 · supplier from another business unit is rejected",async({page,erpBaseURL,db})=>{
    const current = await db.query('SELECT "businessUnitId" FROM "Supplier" WHERE "id"=$1',[supplier().id]);
    const other = await db.query('SELECT "id" FROM "Supplier" WHERE "businessUnitId"<>$1 AND "isActive"=true LIMIT 1',[current.rows[0].businessUnitId]);
    const id = process.env.ERP_CROSS_UNIT_SUPPLIER_ID || other.rows[0]?.id;
    test.skip(!id,"The QA database needs an active supplier in a second business unit for this isolation test.");
    const p=product(); expect(p, "Procurement fixture must include a base-unit product").toBeTruthy();
    const before=await orderCount(db);
    const r=await createOrder(page,erpBaseURL,orderPayload({id},[{product:p}]));
    expect(r.response.status()).toBe(400); await expectNoOrderSideEffect(db,before);
  });

  test("PRC-VAL-003 · inactive product is rejected",async({page,erpBaseURL,db})=>{
    const id=await createInactiveProduct(page,erpBaseURL);
    const before=await orderCount(db);
    const r=await createOrder(page,erpBaseURL,orderPayload(supplier(),[{product:{id,baseUnit:"PCS",purchasePrice:1,gstPercentage:0}}]));
    expect(r.response.status()).toBe(400); await expectNoOrderSideEffect(db,before);
  });

  test("PRC-VAL-003b · product from another business unit is rejected",async({page,erpBaseURL,db})=>{
    const current = await db.query('SELECT "businessUnitId" FROM "Product" WHERE "id"=$1',[product().id]);
    const other = await db.query('SELECT "id" FROM "Product" WHERE "businessUnitId"<>$1 AND "isActive"=true LIMIT 1',[current.rows[0].businessUnitId]);
    const id = process.env.ERP_CROSS_UNIT_PRODUCT_ID || other.rows[0]?.id;
    test.skip(!id,"The QA database needs an active product in a second business unit for this isolation test.");
    const before=await orderCount(db);
    const r=await createOrder(page,erpBaseURL,orderPayload(supplier(),[{product:{id,baseUnit:"PCS",purchasePrice:10,gstPercentage:0}}]));
    expect(r.response.status()).toBe(400); await expectNoOrderSideEffect(db,before);
  });

  test("PRC-VAL-004 · variant product without variant is rejected",async({page,erpBaseURL,db})=>{
    const p=fixtures.products.find(x=>x.variants?.length);
    expect(p, "Procurement fixtures must provision a variant product").toBeTruthy();
    const before=await orderCount(db);
    const r=await createOrder(page,erpBaseURL,orderPayload(supplier(),[{product:p}]));
    expect(r.response.status()).toBe(400); await expectNoOrderSideEffect(db,before);
  });

  test("PRC-VAL-005 · invalid or inactive variant is rejected",async({page,erpBaseURL,db})=>{
    const p=fixtures.products.find(x=>x.variants?.length);
    expect(p, "Procurement fixture must include a variant product").toBeTruthy();
    const before=await orderCount(db);
    const r=await createOrder(page,erpBaseURL,orderPayload(supplier(),[{product:p,variantId:randomUUID()}]));
    expect(r.response.status()).toBe(400); await expectNoOrderSideEffect(db,before);
  });

  test("PRC-VAL-005b · inactive product variant is rejected",async({page,erpBaseURL,db})=>{
    const p=fixtures.products.find(x=>x.variants?.length);
    expect(p, "Procurement fixture must include a variant product").toBeTruthy();
    const token=randomUUID();
    const created=await page.request.post(new URL(`/api/inventory/products/${p.id}/variants`,erpBaseURL).toString(),{data:{attributes:{Finish:`Inactive-${token.slice(0,8)}`}}});
    const raw=await created.text();expect(created.status(),raw).toBe(201);const variant=JSON.parse(raw);
    const disabled=await page.request.patch(new URL(`/api/inventory/products/${p.id}/variants/${variant.id}`,erpBaseURL).toString(),{data:{isActive:false}});
    expect(disabled.status(),await disabled.text()).toBe(200);
    const before=await orderCount(db);
    const r=await createOrder(page,erpBaseURL,orderPayload(supplier(),[{product:p,variantId:variant.id}]));
    expect(r.response.status()).toBe(400);await expectNoOrderSideEffect(db,before);
  });

  test("PRC-VAL-006 · unsupported purchase unit is rejected",async({page,erpBaseURL,db})=>{
    const p=product(); expect(p, "Procurement fixture must include a base-unit product").toBeTruthy();
    const unsupported=["PCS","SQFT","BOX","RFT","ROLL","METER","KG","LITRE","BUNDLE","SET"].find(u=>u!==p.baseUnit && !(p.unitConversions||[]).some(c=>c.unit===u));
    expect(unsupported, "Base-unit fixture must leave at least one purchase unit unsupported").toBeTruthy();
    const before=await orderCount(db);
    const r=await createOrder(page,erpBaseURL,orderPayload(supplier(),[{product:p,unit:unsupported}]));
    expect(r.response.status()).toBe(400); await expectNoOrderSideEffect(db,before);
  });

  test("PRC-VAL-007 · conversion that rounds to zero is rejected",async({page,erpBaseURL,db})=>{
    const p=fixtures.products.find(x=>!x.variants?.length && (x.unitConversions||[]).some(c=>Number(c.conversionFactor)>0 && Number(c.precision)>=0));
    expect(p, "Procurement fixture must include an alternate purchase-unit product").toBeTruthy();
    const conversion=p.unitConversions.find(c=>Number(c.conversionFactor)>0);
    const qty=(0.1/Number(conversion.conversionFactor)).toFixed(4);
    expect(Number(qty)>0 && Number(qty)*Number(conversion.conversionFactor)<Math.pow(10,-Number(conversion.precision))/2).toBe(true);
    const before=await orderCount(db);
    const r=await createOrder(page,erpBaseURL,orderPayload(supplier(),[{product:p,unit:conversion.unit,quantity:qty}]));
    expect(r.response.status()).toBe(400); await expectNoOrderSideEffect(db,before);
  });

  test("PRC-VAL-008a · zero quantity is rejected by schema",async({page,erpBaseURL,db})=>{
    const p=product(); expect(p, "Procurement fixture must include a base-unit product").toBeTruthy();
    const before=await orderCount(db);
    const r=await createOrder(page,erpBaseURL,orderPayload(supplier(),[{product:p,quantity:"0"}]));
    expect(r.response.status()).toBe(400); await expectNoOrderSideEffect(db,before);
  });

  test("PRC-VAL-008b · negative quantity is rejected by schema",async({page,erpBaseURL,db})=>{
    const p=product(); expect(p, "Procurement fixture must include a base-unit product").toBeTruthy();
    const before=await orderCount(db);
    const r=await createOrder(page,erpBaseURL,orderPayload(supplier(),[{product:p,quantity:"-1"}]));
    expect(r.response.status()).toBe(400); await expectNoOrderSideEffect(db,before);
  });

  test("PRC-VAL-009 · duplicate product/variant/unit PO lines are rejected",async({page,erpBaseURL,db})=>{
    const p=product(); expect(p, "Procurement fixture must include a base-unit product").toBeTruthy();
    const before=await orderCount(db);
    const payload=orderPayload(supplier(),[{product:p,quantity:"1"},{product:p,quantity:"2"}]);
    const r=await createOrder(page,erpBaseURL,payload);
    expect(r.response.status()).toBe(400); await expectNoOrderSideEffect(db,before);
  });

  test("PRC-VAL-010 · duplicate PO line in one receipt is rejected",async({page,erpBaseURL,db})=>{
    expect(supplier()).toBeTruthy(); expect(location()).toBeTruthy();
    const p=product(); expect(p, "Procurement fixture must include a base-unit product").toBeTruthy();
    const created=await createOrder(page,erpBaseURL,orderPayload(supplier(),[{product:p,quantity:"3"}],"NON_GST"));
    expect(created.response.status()).toBe(201);
    const lines=await db.query('SELECT "id" FROM "PurchaseOrderLine" WHERE "purchaseOrderId"=$1',[created.body.purchaseOrderId]);
    const base=receiptPayload({id:created.body.purchaseOrderId},location(),null,[{lineId:lines.rows[0].id,quantity:"1"}]);
    const before=await db.query('SELECT COUNT(*)::int AS n FROM "PurchaseReceipt" WHERE "purchaseOrderId"=$1',[created.body.purchaseOrderId]);
    const r=await createReceipt(page,erpBaseURL,{...base,lines:[...base.lines,...base.lines]});
    expect(r.response.status()).toBe(400);
    const after=await db.query('SELECT COUNT(*)::int AS n FROM "PurchaseReceipt" WHERE "purchaseOrderId"=$1',[created.body.purchaseOrderId]);
    expect(after.rows[0].n).toBe(before.rows[0].n);
  });

  test("PRC-VAL-011 · inactive location is rejected",async({page,erpBaseURL,db})=>{
    expect(supplier()).toBeTruthy();
    const p=product(); expect(p, "Procurement fixture must include a base-unit product").toBeTruthy();
    const created=await createOrder(page,erpBaseURL,orderPayload(supplier(),[{product:p,quantity:"2"}],"NON_GST"));
    expect(created.response.status()).toBe(201);
    const lines=await db.query('SELECT "id" FROM "PurchaseOrderLine" WHERE "purchaseOrderId"=$1',[created.body.purchaseOrderId]);
    const id=await createInactiveLocation(page,erpBaseURL);
    const r=await createReceipt(page,erpBaseURL,receiptPayload({id:created.body.purchaseOrderId},{id},null,[{lineId:lines.rows[0].id,quantity:"1"}]));
    expect(r.response.status()).toBe(400);
    const count=await db.query('SELECT COUNT(*)::int AS n FROM "PurchaseReceipt" WHERE "purchaseOrderId"=$1',[created.body.purchaseOrderId]);
    expect(count.rows[0].n).toBe(0);
  });

  test("PRC-VAL-011b · location from another business unit is rejected",async({page,erpBaseURL,db})=>{
    const current = await db.query('SELECT "businessUnitId" FROM "StockLocation" WHERE "id"=$1',[location().id]);
    const other = await db.query('SELECT "id" FROM "StockLocation" WHERE "businessUnitId"<>$1 AND "isActive"=true LIMIT 1',[current.rows[0].businessUnitId]);
    const id = other.rows[0]?.id;
    test.skip(!id,"The QA database needs an active stock location in a second business unit for this isolation test.");
    const p=product();
    const created=await createOrder(page,erpBaseURL,orderPayload(supplier(),[{product:p,quantity:"2"}],"NON_GST"));
    expect(created.response.status()).toBe(201);
    const lines=await db.query('SELECT "id" FROM "PurchaseOrderLine" WHERE "purchaseOrderId"=$1',[created.body.purchaseOrderId]);
    const r=await createReceipt(page,erpBaseURL,receiptPayload({id:created.body.purchaseOrderId},{id},null,[{lineId:lines.rows[0].id,quantity:"1"}]));
    expect(r.response.status()).toBe(400);
    const count=await db.query('SELECT COUNT(*)::int AS n FROM "PurchaseReceipt" WHERE "purchaseOrderId"=$1',[created.body.purchaseOrderId]);
    expect(count.rows[0].n).toBe(0);
  });

  test("PRC-VAL-012 · unknown PO line reference is rejected",async({page,erpBaseURL,db})=>{
    expect(supplier()).toBeTruthy(); expect(location()).toBeTruthy();
    const p=product(); expect(p, "Procurement fixture must include a base-unit product").toBeTruthy();
    const created=await createOrder(page,erpBaseURL,orderPayload(supplier(),[{product:p,quantity:"2"}],"NON_GST"));
    expect(created.response.status()).toBe(201);
    const r=await createReceipt(page,erpBaseURL,receiptPayload({id:created.body.purchaseOrderId},location(),null,[{lineId:randomUUID(),quantity:"1"}]));
    expect(r.response.status()).toBe(400);
    const count=await db.query('SELECT COUNT(*)::int AS n FROM "PurchaseReceipt" WHERE "purchaseOrderId"=$1',[created.body.purchaseOrderId]);
    expect(count.rows[0].n).toBe(0);
  });

  test("PRC-VAL-013 · empty receipt lines are rejected",async({page,erpBaseURL,db})=>{
    expect(supplier()).toBeTruthy(); expect(location()).toBeTruthy();
    const p=product(); expect(p, "Procurement fixture must include a base-unit product").toBeTruthy();
    const created=await createOrder(page,erpBaseURL,orderPayload(supplier(),[{product:p,quantity:"2"}],"NON_GST"));
    expect(created.response.status()).toBe(201);
    const before=await db.query('SELECT COUNT(*)::int AS n FROM "PurchaseReceipt" WHERE "purchaseOrderId"=$1',[created.body.purchaseOrderId]);
    const r=await createReceipt(page,erpBaseURL,receiptPayload({id:created.body.purchaseOrderId},location(),null,[]));
    expect(r.response.status()).toBe(400);
    const after=await db.query('SELECT COUNT(*)::int AS n FROM "PurchaseReceipt" WHERE "purchaseOrderId"=$1',[created.body.purchaseOrderId]);
    expect(after.rows[0].n).toBe(before.rows[0].n);
  });

  test("PRC-VAL-014 · GST percentage above 100 is rejected",async({page,erpBaseURL,db})=>{
    const p=product(); expect(p, "Procurement fixture must include a base-unit product").toBeTruthy();
    const before=await orderCount(db);
    const r=await createOrder(page,erpBaseURL,orderPayload(supplier(),[{product:p,gst:"100.01"}]));
    expect(r.response.status()).toBe(400); await expectNoOrderSideEffect(db,before);
  });

  test("PRC-VAL-015 · amount exceeding supported limit is rejected",async({page,erpBaseURL,db})=>{
    const p=product(); expect(p, "Procurement fixture must include a base-unit product").toBeTruthy();
    const before=await orderCount(db);
    const r=await createOrder(page,erpBaseURL,orderPayload(supplier(),[{product:p,quantity:"99999999999999",unitCost:"9999999999.9999",gst:"100"}]));
    expect([400,500]).toContain(r.response.status());
    await expectNoOrderSideEffect(db,before);
  });
});
