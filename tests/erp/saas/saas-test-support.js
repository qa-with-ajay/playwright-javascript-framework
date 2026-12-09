import { expect } from "@playwright/test";

const keycloakIssuerRaw =
  process.env.KEYCLOAK_ISSUER || "http://localhost:8080/realms/saas-erp";
const keycloakIssuer = keycloakIssuerRaw.endsWith("/")
  ? keycloakIssuerRaw.slice(0, -1)
  : keycloakIssuerRaw;

export const tenantA = {
  label: "Tenant A",
  slug: process.env.SAAS_TENANT_A_SLUG || "test-company-one",
  email: process.env.SAAS_TENANT_A_ADMIN_EMAIL || process.env.ERP_ADMIN_EMAIL,
  username:
    process.env.SAAS_TENANT_A_KEYCLOAK_USERNAME ||
    process.env.SAAS_TENANT_A_ADMIN_EMAIL ||
    process.env.ERP_ADMIN_EMAIL,
  password: process.env.SAAS_TENANT_A_ADMIN_PASSWORD || process.env.ERP_ADMIN_PASSWORD,
};

export const tenantB = {
  label: "Tenant B",
  slug: process.env.SAAS_TENANT_B_SLUG || "kba",
  email: process.env.SAAS_TENANT_B_ADMIN_EMAIL || process.env.ERP_ADMIN_EMAIL,
  username:
    process.env.SAAS_TENANT_B_KEYCLOAK_USERNAME ||
    process.env.SAAS_TENANT_B_ADMIN_EMAIL ||
    process.env.ERP_ADMIN_EMAIL,
  password: process.env.SAAS_TENANT_B_ADMIN_PASSWORD || process.env.ERP_ADMIN_PASSWORD,
};

export function requireTenantCredentials(test, tenant) {
  test.skip(
    !tenant.slug || !tenant.email || !tenant.username || !tenant.password,
    `Configure the ${tenant.label} workspace slug, Keycloak username, email and password in .env.local.`,
  );
}

async function fillFirstVisible(page, selectors, value, description) {
  for (const selector of selectors) {
    const field = page.locator(selector).first();
    if (await field.count() && await field.isVisible().catch(() => false)) {
      await field.fill(value);
      return;
    }
  }
  throw new Error(
    `Could not find the visible Keycloak ${description} field. Inspect your Keycloak login theme and update the selectors in saas-test-support.js.`,
  );
}

export async function signInToTenantWithKeycloakCredentials(page, tenant, credentials) {
  await page.goto(`/login?tenant=${encodeURIComponent(tenant.slug)}`);
  await expect(page.getByRole("heading", { name: "Welcome to KB ERP" })).toBeVisible();

  const workspace = page.locator('input[name="tenant"]');
  await expect(workspace).toHaveValue(tenant.slug);
  await page.getByRole("button", { name: "Sign in" }).click();

  const expectedOrigin = new URL(keycloakIssuer).origin;
  await expect
    .poll(() => {
      try {
        return new URL(page.url()).origin;
      } catch {
        return "";
      }
    }, { timeout: 30_000 })
    .toBe(expectedOrigin);

  await expect(page).toHaveURL(/\/protocol\/openid-connect\/auth/);
  await fillFirstVisible(
    page,
    ['input[name="username"]', "#username", 'input[autocomplete="username"]'],
    credentials.username,
    "username",
  );
  await fillFirstVisible(
    page,
    ['input[name="password"]', "#password", 'input[autocomplete="current-password"]'],
    credentials.password,
    "password",
  );

  const submitSelectors = ['#kc-login', 'input[name="login"]', 'button[name="login"]', 'button[type="submit"]'];
  let submitted = false;
  for (const selector of submitSelectors) {
    const button = page.locator(selector).first();
    if (await button.count() && await button.isVisible().catch(() => false)) {
      await button.click();
      submitted = true;
      break;
    }
  }
  if (!submitted) {
    throw new Error("Could not find the Keycloak sign-in submit button (#kc-login or a submit button).");
  }

  await expect(page).toHaveURL(/\/(?:tenant-post-login|dashboard|inventory|access-denied|login)(?:\/|\?|$)/, {
    timeout: 45_000,
  });

  const response = await page.request.get("/api/auth/session");
  expect(response.status()).toBe(200);
  return response.json();
}

export async function signInToTenant(page, tenant) {
  const session = await signInToTenantWithKeycloakCredentials(page, tenant, {
    username: tenant.username,
    password: tenant.password,
  });

  expect(session?.user?.id, "A successful tenant login must return an authenticated user.").toBeTruthy();
  expect(session.user.accountType).toBe("TENANT_USER");
  expect(session.user.tenantSlug).toBe(tenant.slug);
  expect(session.user.tenantId).toBeTruthy();
  expect(session.user.email?.toLowerCase()).toBe(tenant.email.toLowerCase());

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
