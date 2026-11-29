import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import { signInThroughUI, requireCredentials } from "../helpers/auth.js";
const email=process.env.ERP_ADMIN_EMAIL, password=process.env.ERP_ADMIN_PASSWORD, roleCode=process.env.ERP_ADMIN_ROLE_CODE||"GROUP_ADMIN";
export function requireInventoryCredentials(test){ requireCredentials(test,{email,password},"inventory admin"); }
export async function inventorySession(page){ await signInThroughUI(page,{roleCode,email,password}); }
export async function inventoryFixtures(page,base){
 const [pr,lr]=await Promise.all([page.request.get(new URL("/api/inventory/products?page=1&pageSize=100",base).toString()),page.request.get(new URL("/api/inventory/stock/locations",base).toString())]);
 expect(pr.status()).toBe(200); expect(lr.status()).toBe(200);
 const p=await pr.json(),l=await lr.json(); return {products:p.items||[],locations:l.items||[]};
}
export const nonVariantProduct=f=>f.products.find(p=>p.isActive&&Number(p._count?.variants||0)===0);
export const variantProduct=f=>f.products.find(p=>p.isActive&&Number(p._count?.variants||0)>0);
export const key=()=>randomUUID();
export function payload(product,location,type,quantity,extra={}){return {type,productId:product.id,locationId:location.id,quantity:String(quantity),idempotencyKey:key(),...extra};}
export const inward=(p,l,q,c="10.0000",extra={})=>payload(p,l,"INWARD",q,{unitCost:c,...extra});
export async function post(page,base,data){const response=await page.request.post(new URL("/api/inventory/stock/movements",base).toString(),{data});return {response,body:await response.json().catch(()=>({}))};}
export async function balance(db,p,l,v=null){const r=await db.query('SELECT "quantity","averageCost" FROM "StockBalance" WHERE "productId"=$1 AND "locationId"=$2 AND "variantId" IS NOT DISTINCT FROM $3::uuid AND "stockKind"=\'STANDARD\'',[p,l,v]);return r.rows[0]||null;}
export async function ledger(db,id){const r=await db.query('SELECT sm."type",sle."productId",sle."variantId",sle."locationId",sle."quantityDelta",sle."unitCost" FROM "StockMovement" sm JOIN "StockLedgerEntry" sle ON sle."movementId"=sm."id" WHERE sm."id"=$1 ORDER BY sle."locationId"',[id]);return r.rows;}
export async function stock(page,base,locationId,search=""){const u=new URL("/api/inventory/stock",base);u.searchParams.set("pageSize","100");if(locationId)u.searchParams.set("locationId",locationId);if(search)u.searchParams.set("search",search);const r=await page.request.get(u.toString());expect(r.status()).toBe(200);return (await r.json()).items||[];}
export async function movements(page,base,search=""){const u=new URL("/api/inventory/stock/movements",base);u.searchParams.set("pageSize","100");if(search)u.searchParams.set("search",search);const r=await page.request.get(u.toString());expect(r.status()).toBe(200);return (await r.json()).items||[];}
export async function activeVariant(page,base,p){const r=await page.request.get(new URL(`/api/inventory/products/${p.id}/variants`,base).toString());if(r.status()!==200)return null;const b=await r.json();return (b.items||b.variants||[]).find(v=>v.isActive)||null;}
export function need(test,value,message){test.skip(!value,message);return value;}
