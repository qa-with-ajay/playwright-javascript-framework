import { test, expect } from "@playwright/test";
import { config } from "../../../fixtures/erp-fixtures.js";

const registrationBody = {
  companyName: "Playwright Registration Contract",
  tenantSlug: "pw-registration-contract",
  adminName: "Playwright Contract Admin",
  email: "pw-registration-contract@example.invalid",
};

test.describe("SAAS-REG-VERIFY — registration verification and plan contract", () => {
  test("SAAS-REG-VERIFY-001: verification rejects a missing token", async ({ request }) => {
    test.skip(!config.baseURL, "Set BASE_URL in .env.local before running SaaS tests.");

    const response = await request.post("/api/auth/register/verify", {
      headers: { origin: config.baseURL },
      data: {},
    });

    expect(response.status()).toBe(400);
    expect(await response.json()).toEqual({
      error: "This verification link is invalid or expired.",
    });
  });

  test("SAAS-REG-VERIFY-002: verification rejects a malformed token", async ({ request }) => {
    test.skip(!config.baseURL, "Set BASE_URL in .env.local before running SaaS tests.");

    const response = await request.post("/api/auth/register/verify", {
      headers: { origin: config.baseURL },
      data: { token: "not-a-verification-token" },
    });

    expect(response.status()).toBe(400);
    expect(await response.json()).toEqual({
      error: "This verification link is invalid or expired.",
    });
  });

  test("SAAS-REG-VERIFY-003: verification rejects a well-formed but unknown token", async ({ request }) => {
    test.skip(!config.baseURL, "Set BASE_URL in .env.local before running SaaS tests.");

    const response = await request.post("/api/auth/register/verify", {
      headers: { origin: config.baseURL },
      data: { token: "a".repeat(64) },
    });

    expect(response.status()).toBe(400);
    expect(await response.json()).toEqual({
      error: "This verification link is invalid or expired.",
    });
  });

  test("SAAS-REG-VERIFY-004: verification endpoint enforces same-origin requests", async ({ request }) => {
    test.skip(!config.baseURL, "Set BASE_URL in .env.local before running SaaS tests.");

    const response = await request.post("/api/auth/register/verify", {
      headers: { origin: "https://untrusted.example.invalid" },
      data: { token: "a".repeat(64) },
    });

    expect(response.status()).toBe(403);
    expect(await response.json()).toEqual({ error: "Invalid request origin." });
  });

  test("SAAS-REG-VERIFY-005: registration rejects a UUID that is not an eligible public plan", async ({ request }) => {
    test.skip(!config.baseURL, "Set BASE_URL in .env.local before running SaaS tests.");

    const response = await request.post("/api/auth/register", {
      headers: { origin: config.baseURL },
      data: {
        ...registrationBody,
        planPriceId: "00000000-0000-4000-8000-000000000001",
      },
    });

    expect(response.status()).toBe(400);
    expect(await response.json()).toEqual({
      error: "Select an available subscription plan.",
    });
  });
});
