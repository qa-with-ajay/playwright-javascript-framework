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

test.describe("SAAS-SEC — trusted tenant context and API protection", () => {
  test("SAAS-SEC-001: forged tenant headers cannot switch an authenticated session to another tenant", async ({ browser }) => {
    requireTenantCredentials(test, tenantA);
    requireTenantCredentials(test, tenantB);
    test.skip(!config.baseURL, "Set BASE_URL in .env.local before running SaaS tests.");

    const contextA = await browser.newContext({ baseURL: config.baseURL });
    const contextB = await browser.newContext({ baseURL: config.baseURL });

    try {
      const pageA = await contextA.newPage();
      const pageB = await contextB.newPage();
      const [sessionA, sessionB] = await Promise.all([
        signInToTenant(pageA, tenantA),
        signInToTenant(pageB, tenantB),
      ]);

      expect(sessionA.user.tenantId).not.toBe(sessionB.user.tenantId);

      const forgedHeadersForA = {
        "x-tenant-id": sessionB.user.tenantId,
        "x-tenant-user-id": sessionB.user.id,
        "x-tenant-password-version": String(sessionB.user.passwordVersion ?? 999999),
      };
      const forgedHeadersForB = {
        "x-tenant-id": sessionA.user.tenantId,
        "x-tenant-user-id": sessionA.user.id,
        "x-tenant-password-version": String(sessionA.user.passwordVersion ?? 999999),
      };

      for (const [page, forgedHeaders, ownTenantId] of [
        [pageA, forgedHeadersForA, sessionA.user.tenantId],
        [pageB, forgedHeadersForB, sessionB.user.tenantId],
      ]) {
        const [normalUnits, forgedUnits] = await Promise.all([
          readTenantBusinessUnits(page),
          page.request.get("/api/business-units", { headers: forgedHeaders }),
        ]);
        expect(forgedUnits.status()).toBe(200);
        const forgedUnitPayload = await forgedUnits.json();
        expect(forgedUnitPayload.items.map((unit) => unit.id).sort())
          .toEqual(normalUnits.map((unit) => unit.id).sort());

        const [normalDirectory, forgedDirectoryResponse] = await Promise.all([
          readTenantAdminDirectory(page),
          page.request.get("/api/admin/users", { headers: forgedHeaders }),
        ]);
        expect(forgedDirectoryResponse.status()).toBe(200);
        const forgedDirectory = await forgedDirectoryResponse.json();
        expect(forgedDirectory.users.map((user) => user.id).sort())
          .toEqual(normalDirectory.users.map((user) => user.id).sort());
        expect(forgedDirectory.businessUnits.map((unit) => unit.id).sort())
          .toEqual(normalDirectory.businessUnits.map((unit) => unit.id).sort());

        // The session endpoint is authoritative: request headers must never rewrite its tenant identity.
        const sessionResponse = await page.request.get("/api/auth/session", { headers: forgedHeaders });
        expect(sessionResponse.status()).toBe(200);
        const sessionAfterForgery = await sessionResponse.json();
        expect(sessionAfterForgery.user.tenantId).toBe(ownTenantId);
        expect(sessionAfterForgery.user.id).toBe(page === pageA ? sessionA.user.id : sessionB.user.id);
      }
    } finally {
      await contextA.close();
      await contextB.close();
    }
  });

  test("SAAS-SEC-002: unauthenticated requests cannot retrieve tenant-scoped business units", async ({ browser }) => {
    test.skip(!config.baseURL, "Set BASE_URL in .env.local before running SaaS tests.");
    const context = await browser.newContext({ baseURL: config.baseURL });
    try {
      const response = await context.request.get("/api/business-units");
      expect(response.status()).toBe(401);
      const body = await response.json();
      expect(body.error).toBe("Authentication required.");
    } finally {
      await context.close();
    }
  });
});
