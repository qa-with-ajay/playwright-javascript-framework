import { randomUUID } from "node:crypto";
import { test,expect } from "../../../fixtures/db-fixtures.js";
import { requireInventoryCredentials,inventorySession,inventoryFixtures,nonVariantProduct,variantProduct,payload,post,activeVariant } from "./inventory-test-support.js";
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
 test("INV-VAL-010 · rejects unavailable location",async({page,erpBaseURL})=>{expect(p(),"Inventory fixture must provide an active product").toBeTruthy();expect((await post(page,erpBaseURL,payload(p(),{id:randomUUID()},"OUTWARD","1"))).response.status()).toBe(400);});
 test("INV-VAL-011 · requires variant for variant product",async({page,erpBaseURL})=>{const x=variantProduct(f);expect(x,"Inventory fixture must provide a variant product").toBeTruthy();expect((await post(page,erpBaseURL,{type:"INWARD",productId:x.id,locationId:l()?.id||randomUUID(),quantity:"1",unitCost:"10.0000",idempotencyKey:randomUUID()})).response.status()).toBe(400);});
 test("INV-VAL-012 · rejects variant belonging to another product",async({page,erpBaseURL})=>{expect(p()&&variantProduct(f),"Inventory fixture must provide both product types").toBeTruthy();const v=await activeVariant(page,erpBaseURL,variantProduct(f));expect(v,"Inventory fixture must provide an active variant").toBeTruthy();expect((await post(page,erpBaseURL,{type:"INWARD",productId:p().id,variantId:v.id,locationId:l()?.id||randomUUID(),quantity:"1",unitCost:"10.0000",idempotencyKey:randomUUID()})).response.status()).toBe(400);});
 test("INV-VAL-013 · requires unit cost for inward movement",async({page,erpBaseURL})=>{expect(p()&&l(),"Inventory fixture must provide a product and location").toBeTruthy();expect((await post(page,erpBaseURL,payload(p(),l(),"INWARD","1"))).response.status()).toBe(400);});
 test("INV-VAL-014 · requires unit cost for increase adjustment",async({page,erpBaseURL})=>{expect(p()&&l(),"Inventory fixture must provide a product and location").toBeTruthy();expect((await post(page,erpBaseURL,payload(p(),l(),"ADJUSTMENT","1",{adjustmentDirection:"INCREASE",reason:"QA"}))).response.status()).toBe(400);});
 test("INV-VAL-015 · requires reason for adjustment",async({page,erpBaseURL})=>{expect(p()&&l(),"Inventory fixture must provide a product and location").toBeTruthy();expect((await post(page,erpBaseURL,payload(p(),l(),"ADJUSTMENT","1",{adjustmentDirection:"DECREASE",reason:""}))).response.status()).toBe(400);});
 test("INV-VAL-016 · rejects transfer to same location",async({page,erpBaseURL})=>{expect(p()&&l(),"Inventory fixture must provide a product and location").toBeTruthy();expect((await post(page,erpBaseURL,{type:"TRANSFER",productId:p().id,sourceLocationId:l().id,destinationLocationId:l().id,quantity:"1",idempotencyKey:randomUUID()})).response.status()).toBe(400);});
 test("INV-VAL-017 · rejects transfer with insufficient source quantity",async({page,erpBaseURL})=>{expect(p()&&f.locations.length>1,"Inventory fixture must provide a product and two locations").toBeTruthy();expect((await post(page,erpBaseURL,{type:"TRANSFER",productId:p().id,sourceLocationId:f.locations[0].id,destinationLocationId:f.locations[1].id,quantity:"999999",idempotencyKey:randomUUID()})).response.status()).toBe(409);});
 test("INV-VAL-018 · rejects invalid stock list pagination",async({page,erpBaseURL})=>{const r=await page.request.get(new URL("/api/inventory/stock?page=0&pageSize=101",erpBaseURL).toString());expect(r.status()).toBe(400);});
 test("INV-VAL-019a · rejects movement against an inactive product",async({page,erpBaseURL})=>{
  const token=randomUUID();
  const created=await page.request.post(new URL("/api/inventory/products",erpBaseURL).toString(),{data:{name:`PW Inactive Product ${token.slice(0,8)}`,sku:`PW-INACTIVE-${token.replace(/-/g,"").slice(0,12)}`,productType:"STANDARD",baseUnit:"PCS",sellingPrice:"100.00",gstPercentage:"0",minimumStock:"0"}});
  const raw=await created.text();expect(created.status(),raw).toBe(201);const product=JSON.parse(raw);
  const disabled=await page.request.patch(new URL(`/api/inventory/products/${product.id}`,erpBaseURL).toString(),{data:{isActive:false}});
  expect(disabled.status(),await disabled.text()).toBe(200);
  const response=await post(page,erpBaseURL,{type:"INWARD",productId:product.id,locationId:l().id,quantity:"1",unitCost:"10.0000",idempotencyKey:randomUUID()});
  expect(response.response.status()).toBe(400);
 });
 test("INV-VAL-019b · rejects movement against an inactive stock location",async({page,erpBaseURL})=>{
  const token=randomUUID();
  const created=await page.request.post(new URL("/api/inventory/locations",erpBaseURL).toString(),{data:{name:`PW Inactive Location ${token.slice(0,8)}`,code:`PW-INACTIVE-${token.replace(/-/g,"").slice(0,10)}`}});
  const raw=await created.text();expect(created.status(),raw).toBe(201);const location=JSON.parse(raw);
  const disabled=await page.request.patch(new URL(`/api/inventory/locations/${location.id}`,erpBaseURL).toString(),{data:{isActive:false}});
  expect(disabled.status(),await disabled.text()).toBe(200);
  const response=await post(page,erpBaseURL,payload(p(),location,"INWARD","1",{unitCost:"10.0000"}));
  expect(response.response.status()).toBe(400);
 });
 test("INV-VAL-019c · rejects an inactive product variant",async({page,erpBaseURL})=>{
  const token=randomUUID();
  const createdProduct=await page.request.post(new URL("/api/inventory/products",erpBaseURL).toString(),{data:{name:`PW Inactive Variant Product ${token.slice(0,8)}`,sku:`PW-INACTIVE-VAR-${token.replace(/-/g,"").slice(0,10)}`,productType:"STANDARD",baseUnit:"PCS",sellingPrice:"100.00",gstPercentage:"0",minimumStock:"0"}});
  const productRaw=await createdProduct.text();expect(createdProduct.status(),productRaw).toBe(201);const product=JSON.parse(productRaw);
  const createdVariant=await page.request.post(new URL(`/api/inventory/products/${product.id}/variants`,erpBaseURL).toString(),{data:{attributes:{Finish:`Inactive-${token.slice(0,8)}`}}});
  const raw=await createdVariant.text();expect(createdVariant.status(),raw).toBe(201);const variant=JSON.parse(raw);
  const disabled=await page.request.patch(new URL(`/api/inventory/products/${product.id}/variants/${variant.id}`,erpBaseURL).toString(),{data:{isActive:false}});
  expect(disabled.status(),await disabled.text()).toBe(200);
  const response=await post(page,erpBaseURL,inward(product,l(),"1","10.0000",{variantId:variant.id}));
  expect(response.response.status()).toBe(400);
 });
 test("INV-VAL-020 · rejects OPENING movement because it is not in the API request contract",async({page,erpBaseURL})=>{
  const r=await post(page,erpBaseURL,{type:"OPENING",productId:randomUUID(),locationId:randomUUID(),quantity:"1",unitCost:"10.0000",idempotencyKey:randomUUID()});
  expect(r.response.status()).toBe(400);
 });

});
