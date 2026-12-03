import { expect } from "@playwright/test";

export const tenantA = {
  label: "Tenant A",
  slug: process.env.SAAS_TENANT_A_SLUG || "test-company-one",
  email: process.env.SAAS_TENANT_A_ADMIN_EMAIL || process.env.ERP_ADMIN_EMAIL,
  password: process.env.SAAS_TENANT_A_ADMIN_PASSWORD || process.env.ERP_ADMIN_PASSWORD,
  roleCode: process.env.SAAS_TENANT_A_ADMIN_ROLE_CODE || process.env.ERP_ADMIN_ROLE_CODE || "GROUP_ADMIN",
};

export const tenantB = {
  label: "Tenant B",
  slug: process.env.SAAS_TENANT_B_SLUG || "kba",
  email: process.env.SAAS_TENANT_B_ADMIN_EMAIL || process.env.ERP_ADMIN_EMAIL,
  password: process.env.SAAS_TENANT_B_ADMIN_PASSWORD || process.env.ERP_ADMIN_PASSWORD,
  roleCode: process.env.SAAS_TENANT_B_ADMIN_ROLE_CODE || process.env.ERP_ADMIN_ROLE_CODE || "GROUP_ADMIN",
};

export function requireTenantCredentials(test, tenant) {
  test.skip(
    !tenant.slug || !tenant.email || !tenant.password || !tenant.roleCode,
    `Configure the ${tenant.label} slug, administrator email, password and role code in .env.local.`,
  );
}

export async function signInToTenant(page, tenant) {
  await page.goto(`/login?tenant=${encodeURIComponent(tenant.slug)}`);

  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  await expect(page.locator('input[name="tenantSlug"]')).toHaveValue(tenant.slug);
  await page.locator('select[name="roleCode"]').selectOption(tenant.roleCode);
  await page.locator('input[name="email"]').fill(tenant.email);
  await page.locator('input[name="password"]').fill(tenant.password);
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page).not.toHaveURL(/\/login(?:\?|$)/, { timeout: 20_000 });

  const response = await page.request.get("/api/auth/session");
  expect(response.status()).toBe(200);
  const session = await response.json();

  expect(session?.user?.id, "A successful login must return an authenticated user.").toBeTruthy();
  expect(session.user.tenantSlug).toBe(tenant.slug);
  expect(session.user.selectedRoleCode).toBe(tenant.roleCode);

  return session;
}

export async function readTenantBusinessUnits(page) {
  const response = await page.request.get("/api/business-units");
  expect(response.status()).toBe(200);
  const payload = await response.json();
  expect(payload.items).toEqual(expect.any(Array));
  return payload.items;
}

export async function readTenantAdminDirectory(page) {
  const response = await page.request.get("/api/admin/users");
  expect(response.status()).toBe(200);
  const payload = await response.json();
  expect(payload.users).toEqual(expect.any(Array));
  expect(payload.roles).toEqual(expect.any(Array));
  expect(payload.businessUnits).toEqual(expect.any(Array));
  return payload;
}
