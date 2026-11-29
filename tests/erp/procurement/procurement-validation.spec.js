import { randomUUID } from "node:crypto";
import { test, expect } from "../../../fixtures/db-fixtures.js";
import {
  requireProcurementCredentials, procurementSession, procurementFixtures,
  orderPayload, createOrder, receiptPayload, createReceipt
} from "./procurement-test-support.js";

test.describe("Procurement request validation and isolation", () => {
  let fixtures;
  test.beforeEach(async ({page,erpBaseURL}) => {
    requireProcurementCredentials(test);
    await procurementSession(page,erpBaseURL);
    fixtures=await procurementFixtures(page,erpBaseURL);
    test.skip(!fixtures.suppliers[0], "An active supplier is required for procurement validation setup.");
  });
  const supplier=()=>fixtures.suppliers[0];
  const product=()=>fixtures.products.find(p=>!p.variants?.length);
  const location=()=>fixtures.locations[0];
  async function orderCount(db) {
    const r=await db.query('SELECT COUNT(*)::int AS n FROM "PurchaseOrder"');
    return r.rows[0].n;
  }
  async function expectNoOrderSideEffect(db,before) { expect(await orderCount(db)).toBe(before); }

  test("PRC-VAL-001 · inactive supplier is rejected",async({page,erpBaseURL,db})=>{
    const id=process.env.ERP_INACTIVE_SUPPLIER_ID;
    test.skip(!id,"Set ERP_INACTIVE_SUPPLIER_ID to an inactive supplier in the QA business unit.");
    const p=product(); test.skip(!p,"Purchasable product required.");
    const before=await orderCount(db);
    const r=await createOrder(page,erpBaseURL,orderPayload({id},[{product:p}]));
    expect(r.response.status()).toBe(400); await expectNoOrderSideEffect(db,before);
  });

  test("PRC-VAL-002 · supplier from another business unit is rejected",async({page,erpBaseURL,db})=>{
    const id=process.env.ERP_CROSS_UNIT_SUPPLIER_ID;
    test.skip(!id,"Set ERP_CROSS_UNIT_SUPPLIER_ID to a supplier from another BU.");
    const p=product(); test.skip(!p,"Purchasable product required.");
    const before=await orderCount(db);
    const r=await createOrder(page,erpBaseURL,orderPayload({id},[{product:p}]));
    expect(r.response.status()).toBe(400); await expectNoOrderSideEffect(db,before);
  });

  test("PRC-VAL-003 · inactive or foreign-BU product is rejected",async({page,erpBaseURL,db})=>{
    const id=process.env.ERP_UNAVAILABLE_PRODUCT_ID || process.env.ERP_CROSS_UNIT_PRODUCT_ID;
    test.skip(!id,"Set ERP_UNAVAILABLE_PRODUCT_ID or ERP_CROSS_UNIT_PRODUCT_ID to an inactive/foreign-BU product.");
    const before=await orderCount(db);
    const r=await createOrder(page,erpBaseURL,orderPayload(supplier(),[{product:{id,baseUnit:"PCS",purchasePrice:1,gstPercentage:0}}]));
    expect(r.response.status()).toBe(400); await expectNoOrderSideEffect(db,before);
  });

  test("PRC-VAL-004 · variant product without variant is rejected",async({page,erpBaseURL,db})=>{
    const p=fixtures.products.find(x=>x.variants?.length);
    test.skip(!p,"Variant product required.");
    const before=await orderCount(db);
    const r=await createOrder(page,erpBaseURL,orderPayload(supplier(),[{product:p}]));
    expect(r.response.status()).toBe(400); await expectNoOrderSideEffect(db,before);
  });

  test("PRC-VAL-005 · invalid or inactive variant is rejected",async({page,erpBaseURL,db})=>{
    const p=fixtures.products.find(x=>x.variants?.length);
    test.skip(!p,"Variant product required.");
    const before=await orderCount(db);
    const r=await createOrder(page,erpBaseURL,orderPayload(supplier(),[{product:p,variantId:randomUUID()}]));
    expect(r.response.status()).toBe(400); await expectNoOrderSideEffect(db,before);
  });

  test("PRC-VAL-006 · unsupported purchase unit is rejected",async({page,erpBaseURL,db})=>{
    const p=product(); test.skip(!p,"Purchasable product required.");
    const unsupported=["PCS","SQFT","BOX","RFT","ROLL","METER","KG","LITRE","BUNDLE","SET"].find(u=>u!==p.baseUnit && !(p.unitConversions||[]).some(c=>c.unit===u));
    test.skip(!unsupported,"Product has every supported purchase unit configured; select a different fixture product.");
    const before=await orderCount(db);
    const r=await createOrder(page,erpBaseURL,orderPayload(supplier(),[{product:p,unit:unsupported}]));
    expect(r.response.status()).toBe(400); await expectNoOrderSideEffect(db,before);
  });

  test("PRC-VAL-007 · conversion that rounds to zero is rejected",async({page,erpBaseURL,db})=>{
    const p=fixtures.products.find(x=>!x.variants?.length && (x.unitConversions||[]).some(c=>Number(c.conversionFactor)>0 && Number(c.precision)>=0));
    test.skip(!p,"A product with alternate purchase-unit conversion is required.");
    const conversion=p.unitConversions.find(c=>Number(c.conversionFactor)>0);
    const qty=(0.1/Number(conversion.conversionFactor)).toFixed(4);
    test.skip(Number(qty)<=0 || Number(qty)*Number(conversion.conversionFactor)>=Math.pow(10,-Number(conversion.precision))/2,"No quantity small enough to round to zero for this conversion.");
    const before=await orderCount(db);
    const r=await createOrder(page,erpBaseURL,orderPayload(supplier(),[{product:p,unit:conversion.unit,quantity:qty}]));
    expect(r.response.status()).toBe(400); await expectNoOrderSideEffect(db,before);
  });

  test("PRC-VAL-008a · zero quantity is rejected by schema",async({page,erpBaseURL,db})=>{
    const p=product(); test.skip(!p,"Purchasable product required.");
    const before=await orderCount(db);
    const r=await createOrder(page,erpBaseURL,orderPayload(supplier(),[{product:p,quantity:"0"}]));
    expect(r.response.status()).toBe(400); await expectNoOrderSideEffect(db,before);
  });

  test("PRC-VAL-008b · negative quantity is rejected by schema",async({page,erpBaseURL,db})=>{
    const p=product(); test.skip(!p,"Purchasable product required.");
    const before=await orderCount(db);
    const r=await createOrder(page,erpBaseURL,orderPayload(supplier(),[{product:p,quantity:"-1"}]));
    expect(r.response.status()).toBe(400); await expectNoOrderSideEffect(db,before);
  });

  test("PRC-VAL-009 · duplicate product/variant/unit PO lines are rejected",async({page,erpBaseURL,db})=>{
    const p=product(); test.skip(!p,"Purchasable product required.");
    const before=await orderCount(db);
    const payload=orderPayload(supplier(),[{product:p,quantity:"1"},{product:p,quantity:"2"}]);
    const r=await createOrder(page,erpBaseURL,payload);
    expect(r.response.status()).toBe(400); await expectNoOrderSideEffect(db,before);
  });

  test("PRC-VAL-010 · duplicate PO line in one receipt is rejected",async({page,erpBaseURL,db})=>{
    test.skip(!supplier() || !location(),"Active supplier and location required.");
    const p=product(); test.skip(!p,"Purchasable product required.");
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

  test("PRC-VAL-011 · inactive or foreign-BU location is rejected",async({page,erpBaseURL,db})=>{
    test.skip(!supplier(),"Active supplier required.");
    const p=product(); test.skip(!p,"Purchasable product required.");
    const created=await createOrder(page,erpBaseURL,orderPayload(supplier(),[{product:p,quantity:"2"}],"NON_GST"));
    expect(created.response.status()).toBe(201);
    const lines=await db.query('SELECT "id" FROM "PurchaseOrderLine" WHERE "purchaseOrderId"=$1',[created.body.purchaseOrderId]);
    const id=process.env.ERP_UNAVAILABLE_LOCATION_ID || randomUUID();
    const r=await createReceipt(page,erpBaseURL,receiptPayload({id:created.body.purchaseOrderId},{id},null,[{lineId:lines.rows[0].id,quantity:"1"}]));
    expect(r.response.status()).toBe(400);
    const count=await db.query('SELECT COUNT(*)::int AS n FROM "PurchaseReceipt" WHERE "purchaseOrderId"=$1',[created.body.purchaseOrderId]);
    expect(count.rows[0].n).toBe(0);
  });

  test("PRC-VAL-012 · unknown PO line reference is rejected",async({page,erpBaseURL,db})=>{
    test.skip(!supplier() || !location(),"Active supplier and location required.");
    const p=product(); test.skip(!p,"Purchasable product required.");
    const created=await createOrder(page,erpBaseURL,orderPayload(supplier(),[{product:p,quantity:"2"}],"NON_GST"));
    expect(created.response.status()).toBe(201);
    const r=await createReceipt(page,erpBaseURL,receiptPayload({id:created.body.purchaseOrderId},location(),null,[{lineId:randomUUID(),quantity:"1"}]));
    expect(r.response.status()).toBe(400);
    const count=await db.query('SELECT COUNT(*)::int AS n FROM "PurchaseReceipt" WHERE "purchaseOrderId"=$1',[created.body.purchaseOrderId]);
    expect(count.rows[0].n).toBe(0);
  });

  test("PRC-VAL-013 · empty receipt lines are rejected",async({page,erpBaseURL,db})=>{
    test.skip(!supplier() || !location(),"Active supplier and location required.");
    const p=product(); test.skip(!p,"Purchasable product required.");
    const created=await createOrder(page,erpBaseURL,orderPayload(supplier(),[{product:p,quantity:"2"}],"NON_GST"));
    expect(created.response.status()).toBe(201);
    const before=await db.query('SELECT COUNT(*)::int AS n FROM "PurchaseReceipt" WHERE "purchaseOrderId"=$1',[created.body.purchaseOrderId]);
    const r=await createReceipt(page,erpBaseURL,receiptPayload({id:created.body.purchaseOrderId},location(),null,[]));
    expect(r.response.status()).toBe(400);
    const after=await db.query('SELECT COUNT(*)::int AS n FROM "PurchaseReceipt" WHERE "purchaseOrderId"=$1',[created.body.purchaseOrderId]);
    expect(after.rows[0].n).toBe(before.rows[0].n);
  });

  test("PRC-VAL-014 · GST percentage above 100 is rejected",async({page,erpBaseURL,db})=>{
    const p=product(); test.skip(!p,"Purchasable product required.");
    const before=await orderCount(db);
    const r=await createOrder(page,erpBaseURL,orderPayload(supplier(),[{product:p,gst:"100.01"}]));
    expect(r.response.status()).toBe(400); await expectNoOrderSideEffect(db,before);
  });

  test("PRC-VAL-015 · amount exceeding supported limit is rejected",async({page,erpBaseURL,db})=>{
    const p=product(); test.skip(!p,"Purchasable product required.");
    const before=await orderCount(db);
    const r=await createOrder(page,erpBaseURL,orderPayload(supplier(),[{product:p,quantity:"99999999999999",unitCost:"9999999999.9999",gst:"100"}]));
    expect([400,500]).toContain(r.response.status());
    await expectNoOrderSideEffect(db,before);
  });
});
