import { randomUUID } from "node:crypto";
import { test, expect } from "../../../fixtures/db-fixtures.js";
import { requireInventoryCredentials,inventorySession,inventoryFixtures,nonVariantProduct,variantProduct,payload,inward,post,balance,ledger,stock,movements,activeVariant } from "./inventory-test-support.js";
test.describe.configure({mode:"serial"});
test.describe("Inventory business E2E regression",()=>{
 let f; test.beforeEach(async({page,erpBaseURL})=>{requireInventoryCredentials(test);await inventorySession(page);f=await inventoryFixtures(page,erpBaseURL);});
 const p=()=>nonVariantProduct(f), l=()=>f.locations[0], l2=()=>f.locations.find(x=>x.id!==l()?.id);
 test("INV-E2E-001 · inward movement increases stock and writes ledger",async({page,erpBaseURL,db})=>{
  expect(p()&&l(),"Inventory fixture setup must provide a product and location").toBeTruthy();const x=p(),y=l(),b=await balance(db,x.id,y.id);
  const r=await post(page,erpBaseURL,inward(x,y,"7","12.5000"));expect(r.response.status()).toBe(201);
  expect(Number((await balance(db,x.id,y.id)).quantity)).toBeCloseTo(Number(b?.quantity||0)+7,6);
  const rows=await ledger(db,r.body.movementId);expect(rows).toHaveLength(1);expect(rows[0].type).toBe("INWARD");expect(Number(rows[0].quantityDelta)).toBe(7);expect(Number(rows[0].unitCost)).toBe(12.5);
 });
 test("INV-E2E-002 · outward movement decreases stock",async({page,erpBaseURL,db})=>{
  expect(p()&&l(),"Inventory fixture setup must provide a product and location").toBeTruthy();const x=p(),y=l();expect((await post(page,erpBaseURL,inward(x,y,"8"))).response.status()).toBe(201);
  const b=await balance(db,x.id,y.id),r=await post(page,erpBaseURL,payload(x,y,"OUTWARD","3"));expect(r.response.status()).toBe(201);
  expect(Number((await balance(db,x.id,y.id)).quantity)).toBeCloseTo(Number(b.quantity)-3,6);expect(Number((await ledger(db,r.body.movementId))[0].quantityDelta)).toBe(-3);
 });
 test("INV-E2E-003 · adjustment increase requires reason and increases balance",async({page,erpBaseURL,db})=>{
  expect(p()&&l(),"Inventory fixture setup must provide a product and location").toBeTruthy();const x=p(),y=l(),b=await balance(db,x.id,y.id);
  const r=await post(page,erpBaseURL,payload(x,y,"ADJUSTMENT","4",{adjustmentDirection:"INCREASE",unitCost:"15.0000",reason:"QA positive adjustment"}));expect(r.response.status()).toBe(201);
  expect(Number((await balance(db,x.id,y.id)).quantity)).toBeCloseTo(Number(b?.quantity||0)+4,6);
 });
 test("INV-E2E-004 · adjustment decrease reduces balance",async({page,erpBaseURL,db})=>{
  expect(p()&&l(),"Inventory fixture setup must provide a product and location").toBeTruthy();const x=p(),y=l();expect((await post(page,erpBaseURL,inward(x,y,"9"))).response.status()).toBe(201);
  const b=await balance(db,x.id,y.id),r=await post(page,erpBaseURL,payload(x,y,"ADJUSTMENT","2",{adjustmentDirection:"DECREASE",reason:"QA negative adjustment"}));expect(r.response.status()).toBe(201);
  expect(Number((await balance(db,x.id,y.id)).quantity)).toBeCloseTo(Number(b.quantity)-2,6);
 });
 test("INV-E2E-005 · transfer moves stock and creates equal debit/credit ledger quantities",async({page,erpBaseURL,db})=>{
  expect(p()&&l()&&l2(),"Inventory fixture setup must provide a product and two locations").toBeTruthy();const x=p(),a=l(),b=l2();
  expect((await post(page,erpBaseURL,inward(x,a,"10","20.0000"))).response.status()).toBe(201);
  const ba=await balance(db,x.id,a.id),bb=await balance(db,x.id,b.id);
  const r=await post(page,erpBaseURL,{type:"TRANSFER",productId:x.id,sourceLocationId:a.id,destinationLocationId:b.id,quantity:"4",idempotencyKey:randomUUID()});
  expect(r.response.status()).toBe(201);expect(Number((await balance(db,x.id,a.id)).quantity)).toBeCloseTo(Number(ba.quantity)-4,6);expect(Number((await balance(db,x.id,b.id)).quantity)).toBeCloseTo(Number(bb?.quantity||0)+4,6);
  const rows=await ledger(db,r.body.movementId);expect(rows).toHaveLength(2);expect(rows.reduce((s,z)=>s+Number(z.quantityDelta),0)).toBeCloseTo(0,6);
 });
 test("INV-E2E-006 · transfer preserves weighted average cost at destination",async({page,erpBaseURL,db})=>{
  expect(p()&&l()&&l2(),"Inventory fixture setup must provide a product and two locations").toBeTruthy();const x=p(),a=l(),b=l2();
  expect((await post(page,erpBaseURL,inward(x,a,"5","18.0000"))).response.status()).toBe(201);
  const sourceBefore=await balance(db,x.id,a.id),destBefore=await balance(db,x.id,b.id);
  const sourceCost=Number(sourceBefore?.averageCost||0),destQty=Number(destBefore?.quantity||0),destCost=Number(destBefore?.averageCost||0);
  const r=await post(page,erpBaseURL,{type:"TRANSFER",productId:x.id,sourceLocationId:a.id,destinationLocationId:b.id,quantity:"2",idempotencyKey:randomUUID()});expect(r.response.status()).toBe(201);
  const expected=(destQty*destCost+2*sourceCost)/(destQty+2);
  expect(Number((await balance(db,x.id,b.id)).averageCost)).toBeCloseTo(expected,4);
 });
 test("INV-E2E-007 · prevents negative stock on outward movement",async({page,erpBaseURL,db})=>{
  expect(p()&&l(),"Inventory fixture setup must provide a product and location").toBeTruthy();const x=p(),y=l(),b=await balance(db,x.id,y.id),old=Number(b?.quantity||0);
  const r=await post(page,erpBaseURL,payload(x,y,"OUTWARD",String(old+100000)));expect(r.response.status()).toBe(409);expect(Number((await balance(db,x.id,y.id))?.quantity||0)).toBe(old);
 });
 test("INV-E2E-008 · prevents transfer beyond source balance",async({page,erpBaseURL})=>{
  expect(p()&&l()&&l2(),"Inventory fixture setup must provide a product and two locations").toBeTruthy();const r=await post(page,erpBaseURL,{type:"TRANSFER",productId:p().id,sourceLocationId:l().id,destinationLocationId:l2().id,quantity:"999999",idempotencyKey:randomUUID()});expect(r.response.status()).toBe(409);
 });
 test("INV-E2E-009 · recalculates weighted average cost after inward",async({page,erpBaseURL,db})=>{
  expect(p()&&l(),"Inventory fixture setup must provide a product and location").toBeTruthy();const x=p(),y=l(),b=await balance(db,x.id,y.id),q=5,c=23.5,old=Number(b?.quantity||0),cost=Number(b?.averageCost||0);
  expect((await post(page,erpBaseURL,inward(x,y,String(q),c.toFixed(4)))).response.status()).toBe(201);
  const a=await balance(db,x.id,y.id),expected=old+q>0?(old*cost+q*c)/(old+q):c;expect(Number(a.averageCost)).toBeCloseTo(expected,4);
 });
 test("INV-E2E-010 · filters stock balances by location",async({page,erpBaseURL})=>{
  expect(l(),"Inventory fixture setup must provide a location").toBeTruthy();const rows=await stock(page,erpBaseURL,l().id);expect(rows.every(x=>x.locationId===l().id)).toBe(true);
 });
 test("INV-E2E-011 · searches stock by product SKU",async({page,erpBaseURL})=>{
  expect(p(),"Inventory fixture setup must provide a product").toBeTruthy();const rows=await stock(page,erpBaseURL,null,p().sku);expect(rows.some(x=>x.productId===p().id)).toBe(true);
 });
 test("INV-E2E-012 · movement history searches by reference and includes ledger",async({page,erpBaseURL})=>{
  expect(p()&&l(),"Inventory fixture setup must provide a product and location").toBeTruthy();const ref="PW-INV-"+Date.now(),r=await post(page,erpBaseURL,inward(p(),l(),"2","9.0000",{reference:ref}));expect(r.response.status()).toBe(201);
  const rows=await movements(page,erpBaseURL,ref);expect(rows.some(x=>x.id===r.body.movementId&&x.ledgerEntries?.length===1)).toBe(true);
 });
 test("INV-E2E-013 · identical idempotent request does not duplicate stock",async({page,erpBaseURL,db})=>{
  expect(p()&&l(),"Inventory fixture setup must provide a product and location").toBeTruthy();const x=p(),y=l(),b=await balance(db,x.id,y.id),body=inward(x,y,"3","10.0000");
  const a=await post(page,erpBaseURL,body),r=await post(page,erpBaseURL,body);expect(a.response.status()).toBe(201);expect(r.response.status()).toBe(200);expect(r.body.replayed).toBe(true);expect(r.body.movementId).toBe(a.body.movementId);
  expect(Number((await balance(db,x.id,y.id)).quantity)).toBeCloseTo(Number(b?.quantity||0)+3,6);
 });
 test("INV-E2E-014 · idempotency key conflict returns 409",async({page,erpBaseURL})=>{
  expect(p()&&l(),"Inventory fixture setup must provide a product and location").toBeTruthy();const body=inward(p(),l(),"2");expect((await post(page,erpBaseURL,body)).response.status()).toBe(201);expect((await post(page,erpBaseURL,{...body,quantity:"3"})).response.status()).toBe(409);
 });
 test("INV-E2E-015 · variant stock is stored separately from standard product stock",async({page,erpBaseURL,db})=>{
  expect(variantProduct(f)&&l(),"Inventory fixture setup must provide a variant product and location").toBeTruthy();const x=variantProduct(f),v=await activeVariant(page,erpBaseURL,x);expect(v,"Inventory fixture setup must provide an active variant").toBeTruthy();const y=l(),b=await balance(db,x.id,y.id,v.id);
  const r=await post(page,erpBaseURL,inward(x,y,"2","14.0000",{variantId:v.id}));expect(r.response.status()).toBe(201);expect(Number((await balance(db,x.id,y.id,v.id)).quantity)).toBeCloseTo(Number(b?.quantity||0)+2,6);
 });
 test("INV-E2E-016 · inventory API excludes another business unit product",async({page,erpBaseURL,db})=>{
  const current=await db.query('SELECT "businessUnitId" FROM "Product" WHERE "id"=$1',[p().id]);
  const other=await db.query('SELECT "id","sku" FROM "Product" WHERE "businessUnitId"<>$1 AND "isActive"=true LIMIT 1',[current.rows[0].businessUnitId]);
  const id=process.env.ERP_CROSS_UNIT_PRODUCT_ID || other.rows[0]?.id;
  test.skip(!id,"The QA database needs an active product in a second business unit for this isolation test.");
  const source=id===other.rows[0]?.id?other:await db.query('SELECT "id","sku" FROM "Product" WHERE "id"=$1',[id]);
  test.skip(!source.rows[0],"Configured cross-unit product ID does not exist in QA database.");
  const r=await page.request.get(new URL("/api/inventory/products?page=1&pageSize=100&search="+encodeURIComponent(source.rows[0].sku),erpBaseURL).toString());
  expect(r.status()).toBe(200);expect((await r.json()).items.some(x=>x.id===id)).toBe(false);
 });
 test("INV-E2E-017 · stock balance reconciles to cumulative stock ledger quantity",async({page,erpBaseURL,db})=>{
  expect(p()&&l(),"Inventory fixture setup must provide a product and location").toBeTruthy();const x=p(),y=l(),ref="PW-INV-RECON-"+Date.now();
  const r=await post(page,erpBaseURL,inward(x,y,"2","13.0000",{reference:ref}));expect(r.response.status()).toBe(201);
  const total=await db.query('SELECT COALESCE(SUM("quantityDelta"),0)::numeric AS "ledgerQuantity" FROM "StockLedgerEntry" WHERE "productId"=$1 AND "locationId"=$2 AND "variantId" IS NULL AND "stockKind"=\'STANDARD\'',[x.id,y.id]);
  const current=await balance(db,x.id,y.id);
  expect(Number(current.quantity)).toBeCloseTo(Number(total.rows[0].ledgerQuantity),6);
 });

 test("INV-E2E-018 · transfer idempotency replays without moving stock twice",async({page,erpBaseURL,db})=>{
  expect(p()&&l()&&l2(),"Inventory fixture setup must provide a product and two locations").toBeTruthy();const x=p(),a=l(),d=l2();
  expect((await post(page,erpBaseURL,inward(x,a,"6","16.0000"))).response.status()).toBe(201);
  const beforeA=await balance(db,x.id,a.id),beforeD=await balance(db,x.id,d.id);
  const body={type:"TRANSFER",productId:x.id,sourceLocationId:a.id,destinationLocationId:d.id,quantity:"2",idempotencyKey:randomUUID()};
  const first=await post(page,erpBaseURL,body);
  const replay=await post(page,erpBaseURL,body);
  expect(first.response.status()).toBe(201);
  expect(replay.response.status()).toBe(200);
  expect(replay.body.replayed).toBe(true);
  expect(replay.body.movementId).toBe(first.body.movementId);
  expect(Number((await balance(db,x.id,a.id)).quantity)).toBeCloseTo(Number(beforeA.quantity)-2,6);
  expect(Number((await balance(db,x.id,d.id)).quantity)).toBeCloseTo(Number(beforeD?.quantity||0)+2,6);
 });

});
