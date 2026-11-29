import { randomUUID } from "node:crypto";
import { test,expect } from "../../../fixtures/db-fixtures.js";
import { requireInventoryCredentials,inventorySession,inventoryFixtures,nonVariantProduct,variantProduct,payload,post,activeVariant,need } from "./inventory-test-support.js";
test.describe("Inventory validation regression",()=>{
 let f;test.beforeEach(async({page,erpBaseURL})=>{requireInventoryCredentials(test);await inventorySession(page);f=await inventoryFixtures(page,erpBaseURL);});
 const p=()=>nonVariantProduct(f),l=()=>f.locations[0];
 test("INV-VAL-001 · rejects malformed JSON",async({page,erpBaseURL})=>{const r=await page.request.post(new URL("/api/inventory/stock/movements",erpBaseURL).toString(),{data:"{"});expect(r.status()).toBe(400);});
 test("INV-VAL-002 · rejects unsupported movement type",async({page,erpBaseURL})=>{expect((await post(page,erpBaseURL,{type:"INVALID",productId:randomUUID(),locationId:randomUUID(),quantity:"1",idempotencyKey:randomUUID()})).response.status()).toBe(400);});
 test("INV-VAL-003 · rejects zero quantity",async({page,erpBaseURL})=>{expect((await post(page,erpBaseURL,payload({id:randomUUID()},{id:randomUUID()},"OUTWARD","0"))).response.status()).toBe(400);});
 test("INV-VAL-004 · rejects negative quantity",async({page,erpBaseURL})=>{expect((await post(page,erpBaseURL,payload({id:randomUUID()},{id:randomUUID()},"OUTWARD","-1"))).response.status()).toBe(400);});
 test("INV-VAL-005 · rejects more than four decimal places",async({page,erpBaseURL})=>{expect((await post(page,erpBaseURL,payload({id:randomUUID()},{id:randomUUID()},"OUTWARD","1.12345"))).response.status()).toBe(400);});
 test("INV-VAL-006 · rejects malformed product UUID",async({page,erpBaseURL})=>{expect((await post(page,erpBaseURL,{type:"OUTWARD",productId:"bad",locationId:randomUUID(),quantity:"1",idempotencyKey:randomUUID()})).response.status()).toBe(400);});
 test("INV-VAL-007 · rejects malformed location UUID",async({page,erpBaseURL})=>{expect((await post(page,erpBaseURL,{type:"OUTWARD",productId:randomUUID(),locationId:"bad",quantity:"1",idempotencyKey:randomUUID()})).response.status()).toBe(400);});
 test("INV-VAL-008 · rejects invalid idempotency UUID",async({page,erpBaseURL})=>{expect((await post(page,erpBaseURL,{type:"OUTWARD",productId:randomUUID(),locationId:randomUUID(),quantity:"1",idempotencyKey:"bad"})).response.status()).toBe(400);});
 test("INV-VAL-009 · rejects unavailable product",async({page,erpBaseURL})=>{expect((await post(page,erpBaseURL,{type:"OUTWARD",productId:randomUUID(),locationId:l()?.id||randomUUID(),quantity:"1",idempotencyKey:randomUUID()})).response.status()).toBe(400);});
 test("INV-VAL-010 · rejects unavailable location",async({page,erpBaseURL})=>{need(test,p(),"Active product required.");expect((await post(page,erpBaseURL,payload(p(),{id:randomUUID()},"OUTWARD","1"))).response.status()).toBe(400);});
 test("INV-VAL-011 · requires variant for variant product",async({page,erpBaseURL})=>{const x=variantProduct(f);need(test,x,"Variant product fixture required.");expect((await post(page,erpBaseURL,{type:"INWARD",productId:x.id,locationId:l()?.id||randomUUID(),quantity:"1",unitCost:"10.0000",idempotencyKey:randomUUID()})).response.status()).toBe(400);});
 test("INV-VAL-012 · rejects variant belonging to another product",async({page,erpBaseURL})=>{need(test,p()&&variantProduct(f),"Non-variant and variant products required.");const v=await activeVariant(page,erpBaseURL,variantProduct(f));need(test,v,"Active variant required.");expect((await post(page,erpBaseURL,{type:"INWARD",productId:p().id,variantId:v.id,locationId:l()?.id||randomUUID(),quantity:"1",unitCost:"10.0000",idempotencyKey:randomUUID()})).response.status()).toBe(400);});
 test("INV-VAL-013 · requires unit cost for inward movement",async({page,erpBaseURL})=>{need(test,p()&&l(),"Product and location required.");expect((await post(page,erpBaseURL,payload(p(),l(),"INWARD","1"))).response.status()).toBe(400);});
 test("INV-VAL-014 · requires unit cost for increase adjustment",async({page,erpBaseURL})=>{need(test,p()&&l(),"Product and location required.");expect((await post(page,erpBaseURL,payload(p(),l(),"ADJUSTMENT","1",{adjustmentDirection:"INCREASE",reason:"QA"}))).response.status()).toBe(400);});
 test("INV-VAL-015 · requires reason for adjustment",async({page,erpBaseURL})=>{need(test,p()&&l(),"Product and location required.");expect((await post(page,erpBaseURL,payload(p(),l(),"ADJUSTMENT","1",{adjustmentDirection:"DECREASE",reason:""}))).response.status()).toBe(400);});
 test("INV-VAL-016 · rejects transfer to same location",async({page,erpBaseURL})=>{need(test,p()&&l(),"Product and location required.");expect((await post(page,erpBaseURL,{type:"TRANSFER",productId:p().id,sourceLocationId:l().id,destinationLocationId:l().id,quantity:"1",idempotencyKey:randomUUID()})).response.status()).toBe(400);});
 test("INV-VAL-017 · rejects transfer with insufficient source quantity",async({page,erpBaseURL})=>{need(test,p()&&f.locations.length>1,"Product and two locations required.");expect((await post(page,erpBaseURL,{type:"TRANSFER",productId:p().id,sourceLocationId:f.locations[0].id,destinationLocationId:f.locations[1].id,quantity:"999999",idempotencyKey:randomUUID()})).response.status()).toBe(409);});
 test("INV-VAL-018 · rejects invalid stock list pagination",async({page,erpBaseURL})=>{const r=await page.request.get(new URL("/api/inventory/stock?page=0&pageSize=101",erpBaseURL).toString());expect(r.status()).toBe(400);});
 test("INV-VAL-019 · rejects OPENING movement because it is not in the API request contract",async({page,erpBaseURL})=>{
  const r=await post(page,erpBaseURL,{type:"OPENING",productId:randomUUID(),locationId:randomUUID(),quantity:"1",unitCost:"10.0000",idempotencyKey:randomUUID()});
  expect(r.response.status()).toBe(400);
 });

});
