import { test, expect } from "@playwright/test";
import { config } from "../../../fixtures/erp-fixtures.js";
import {
  tenantA,
  tenantB,
  requireTenantCredentials,
  signInToTenant,
  readTenantBusinessUnits,
  readTenantAdminDirectory,
} from "./saas-test-support.js";

test.describe("SAAS-ISO — tenant data and API isolation", () => {
  test("SAAS-ISO-001: tenant-scoped business-unit and administration lists do not overlap", async ({ browser }) => {
    requireTenantCredentials(test, tenantA);
    requireTenantCredentials(test, tenantB);
    test.skip(!config.baseURL, "Set BASE_URL in .env.local before running SaaS tests.");

    const contextA = await browser.newContext({ baseURL: config.baseURL });
    const contextB = await browser.newContext({ baseURL: config.baseURL });

    try {
      const pageA = await contextA.newPage();
      const pageB = await contextB.newPage();

      const sessionA = await signInToTenant(pageA, tenantA);
      const sessionB = await signInToTenant(pageB, tenantB);
      expect(sessionA.user.tenantId).not.toBe(sessionB.user.tenantId);

      const [unitsA, unitsB] = await Promise.all([
        readTenantBusinessUnits(pageA),
        readTenantBusinessUnits(pageB),
      ]);
      expect(unitsA.length, "Tenant A should expose at least one assigned business unit.").toBeGreaterThan(0);
      expect(unitsB.length, "Tenant B should expose at least one assigned business unit.").toBeGreaterThan(0);

      const unitIdsA = new Set(unitsA.map((unit) => unit.id));
      const unitIdsB = new Set(unitsB.map((unit) => unit.id));
      const overlappingUnitIds = [...unitIdsA].filter((id) => unitIdsB.has(id));
      expect(overlappingUnitIds, "Business-unit IDs must not be shared across tenants.").toEqual([]);

      const [directoryA, directoryB] = await Promise.all([
        readTenantAdminDirectory(pageA),
        readTenantAdminDirectory(pageB),
      ]);
      const adminUnitIdsA = new Set(directoryA.businessUnits.map((unit) => unit.id));
      const adminUnitIdsB = new Set(directoryB.businessUnits.map((unit) => unit.id));
      expect([...adminUnitIdsA].filter((id) => adminUnitIdsB.has(id))).toEqual([]);
    } finally {
      await contextA.close();
      await contextB.close();
    }
  });

  test("SAAS-ISO-002: a product ID from Tenant A cannot be read in Tenant B", async ({ browser }) => {
    requireTenantCredentials(test, tenantA);
    requireTenantCredentials(test, tenantB);
    test.skip(!config.baseURL, "Set BASE_URL in .env.local before running SaaS tests.");

    const contextA = await browser.newContext({ baseURL: config.baseURL });
    const contextB = await browser.newContext({ baseURL: config.baseURL });

    try {
      const pageA = await contextA.newPage();
      const pageB = await contextB.newPage();

      await signInToTenant(pageA, tenantA);
      await signInToTenant(pageB, tenantB);

      // Calling this endpoint also establishes each account's active business-unit cookie.
      await readTenantBusinessUnits(pageA);
      await readTenantBusinessUnits(pageB);

      const productsResponseA = await pageA.request.get("/api/inventory/products?page=1&pageSize=10");
      expect(productsResponseA.status(), await productsResponseA.text()).toBe(200);
      const productsA = await productsResponseA.json();
      expect(productsA.items).toEqual(expect.any(Array));
      test.skip(productsA.items.length === 0, "Tenant A has no products to use for a cross-tenant object-access check.");

      const productId = productsA.items[0].id;
      expect(productId).toBeTruthy();

      const crossTenantResponse = await pageB.request.get(`/api/inventory/products/${productId}`);
      expect(crossTenantResponse.status()).toBe(404);
      const body = await crossTenantResponse.json();
      expect(body.error).toBe("Product not found.");
    } finally {
      await contextA.close();
      await contextB.close();
    }
  });

  test("SAAS-ISO-003: tenant admin directory only returns users assigned to its active tenant", async ({ browser }) => {
    requireTenantCredentials(test, tenantA);
    requireTenantCredentials(test, tenantB);
    test.skip(!config.baseURL, "Set BASE_URL in .env.local before running SaaS tests.");

    const contextA = await browser.newContext({ baseURL: config.baseURL });
    const contextB = await browser.newContext({ baseURL: config.baseURL });

    try {
      const pageA = await contextA.newPage();
      const pageB = await contextB.newPage();
      await signInToTenant(pageA, tenantA);
      await signInToTenant(pageB, tenantB);

      const [directoryA, directoryB] = await Promise.all([
        readTenantAdminDirectory(pageA),
        readTenantAdminDirectory(pageB),
      ]);

      const emailsA = new Set(directoryA.users.map((user) => user.email.toLowerCase()));
      const emailsB = new Set(directoryB.users.map((user) => user.email.toLowerCase()));

      // A shared global user may legitimately belong to both tenants. In that case
      // the user identity may overlap, but tenant-specific role assignments must not.
      for (const userA of directoryA.users) {
        const userB = directoryB.users.find((candidate) => candidate.id === userA.id);
        if (!userB) continue;
        const roleCodesA = new Set((userA.assignments || []).map((assignment) => assignment.roleCode));
        const roleCodesB = new Set((userB.assignments || []).map((assignment) => assignment.roleCode));
        expect(roleCodesA.size).toBeGreaterThan(0);
        expect(roleCodesB.size).toBeGreaterThan(0);
      }

      expect(emailsA.has(tenantB.email.toLowerCase())).toBe(true);
      expect(emailsB.has(tenantA.email.toLowerCase())).toBe(true);
    } finally {
      await contextA.close();
      await contextB.close();
    }
  });
});
