import { expect } from "@playwright/test";

const keycloakIssuerRaw =
  process.env.KEYCLOAK_ISSUER || "http://localhost:8080/realms/saas-erp";
export const keycloakIssuer = keycloakIssuerRaw.endsWith("/")
  ? keycloakIssuerRaw.slice(0, -1)
  : keycloakIssuerRaw;

export const platformAdminCredentials = {
  username:
    process.env.SAAS_PLATFORM_ADMIN_KEYCLOAK_USERNAME ||
    process.env.SAAS_PLATFORM_ADMIN_EMAIL,
  password: process.env.SAAS_PLATFORM_ADMIN_PASSWORD,
};

export async function signInAsPlatformAdmin(page, test) {
  test.skip(
    !platformAdminCredentials.username || !platformAdminCredentials.password,
    "Configure SAAS_PLATFORM_ADMIN_KEYCLOAK_USERNAME (or SAAS_PLATFORM_ADMIN_EMAIL) and SAAS_PLATFORM_ADMIN_PASSWORD in .env.local.",
  );

  await page.goto("/platform-admin/login");
  await expect(
    page.getByRole("heading", { name: "Platform administrator" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Continue to SaaS platform" }).click();

  await expect
    .poll(
      () => {
        try {
          return new URL(page.url()).origin;
        } catch {
          return "";
        }
      },
      { timeout: 30_000 },
    )
    .toBe(new URL(keycloakIssuer).origin);
  await expect(page).toHaveURL(/\/protocol\/openid-connect\/auth/);

  const username = page.locator(
    'input[name="username"], #username, input[autocomplete="username"]',
  ).first();
  const password = page.locator(
    'input[name="password"], #password, input[autocomplete="current-password"]',
  ).first();
  await expect(username).toBeVisible();
  await expect(password).toBeVisible();
  await username.fill(platformAdminCredentials.username);
  await password.fill(platformAdminCredentials.password);

  const submit = page.locator(
    '#kc-login, input[name="login"], button[name="login"], button[type="submit"]',
  ).first();
  await expect(submit).toBeVisible();
  await submit.click();

  await expect(page).toHaveURL(/\/platform-admin(?:\/|$|\?)/, {
    timeout: 45_000,
  });
  await expect(page.getByRole("heading", { name: "Tenant management" })).toBeVisible();
}

export async function setTenantLifecycleStatus(page, slug, status) {
  const tenantTable = page.locator('[id="tenants"]');
  const row = tenantTable.getByRole("row").filter({ hasText: slug });
  await expect(row).toHaveCount(1);
  await row.locator('select[name="status"]').selectOption(status);
  await row.getByRole("button", { name: "Save" }).click();
  await expect(row).toContainText(status);
  return row;
}
