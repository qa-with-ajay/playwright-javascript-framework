import { test, expect } from "../../../fixtures/erp-fixtures.js";
import { salesEmail, salesPassword, signInForSales } from "./sales-test-support.js";

test.describe("Sales API validation and authorization", () => {
  test("unauthenticated access to sales endpoints is rejected", async ({ request, erpBaseURL }) => {
    const list = await request.get(new URL("/api/sales", erpBaseURL).toString());
    expect(list.status()).toBe(401);
    const create = await request.post(new URL("/api/sales", erpBaseURL).toString(), { data: {} });
    expect(create.status()).toBe(401);
  });

  test("authenticated sale creation rejects malformed payloads and invalid invoice identifiers", async ({ page, erpBaseURL }) => {
    test.skip(!salesEmail || !salesPassword,
      "Configure ERP_SALES_EMAIL / ERP_SALES_PASSWORD or ERP_ADMIN_EMAIL / ERP_ADMIN_PASSWORD.");
    await signInForSales(page, erpBaseURL);

    const malformed = await page.request.post(new URL("/api/sales", erpBaseURL).toString(), {
      data: { taxMode: "GST", lines: [] },
    });
    expect(malformed.status()).toBe(400);

    const invalidList = await page.request.get(new URL("/api/sales?page=0&pageSize=1000", erpBaseURL).toString());
    expect(invalidList.status()).toBe(400);

    const invalidPayments = await page.request.get(new URL("/api/sales/not-a-uuid/payments", erpBaseURL).toString());
    expect(invalidPayments.status()).toBe(400);

    const invalidReturns = await page.request.get(new URL("/api/sales/not-a-uuid/returns", erpBaseURL).toString());
    expect(invalidReturns.status()).toBe(400);
  });
});
