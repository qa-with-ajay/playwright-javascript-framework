# Playwright JavaScript Automation Framework

Reusable JavaScript automation framework using Playwright Test, with optional Cucumber support. Existing learning/demo tests remain separate from the KB ERP fixture entry point.

## Requirements and setup

- Node.js 20.9 or later and npm
- Chromium installed through Playwright
- KB ERP available locally or in a test/staging environment

```bash
npm install
npx playwright install chromium
cp .env.example .env.local
```

On Windows PowerShell use `Copy-Item .env.example .env.local`. Set `BASE_URL` and `API_URL` in the private `.env.local` file. Never commit credentials or private environment files.

## Commands

```bash
npm test
npm run test:headed
npm run test:ui
npm run test:debug
npm run test:smoke
npm run report
npm run cucumber
```

Run one test file with `npx playwright test tests/path/to/test.spec.js`. Select another environment with `ENV=qa npm test` (PowerShell: `$env:ENV="qa"; npm test`). The loader reads `.env.local` by default or `.env.<ENV>`; process/CI variables take precedence.

## ERP test conventions

- Put ERP tests under `tests/erp/`.
- Import `test` and `expect` from `fixtures/erp-fixtures.js`.
- Use the `erpBaseURL` fixture for the application URL.
- Keep test accounts in private environment variables.
- Use unique test data and clean up records where supported.
- Assert business outcomes (stock, balances, invoice/payment state), not only success notifications.

Example:

```js
import { test, expect } from "../../fixtures/erp-fixtures.js";

test("@smoke ERP login page is reachable", async ({ page, erpBaseURL }) => {
  await page.goto(`${erpBaseURL}/login`);
  await expect(page).toHaveURL(/login/);
});
```

Adjust the route and assertion to match the actual ERP login UI.

## Cucumber and reports

Cucumber is optional and runs separately from Playwright Test. Hooks create a browser, context, and page on the Cucumber World (`this`); use regular `function` callbacks in steps to access `this.page`.

Playwright HTML output is opened with `npm run report`. Allure results are written to `allure-results/`; generate and open them with `npm run allure:generate` and `npm run allure:open`.

## Structure

`config/` environment and runtime config · `fixtures/` shared and ERP fixtures · `features/` Cucumber features · `pageobjects/` page objects · `services/` API/domain helpers · `step-definitions/` Cucumber steps · `testdata/` data files · `tests/erp/` ERP tests · `utils/` logging and data utilities.

Playwright Test is the primary runner. Keep demo-site tests isolated from ERP tests. Run `npm install` after package changes so the lockfile is synchronized.

## Phase 2 — KB ERP smoke tests

The initial ERP smoke suite lives in `tests/erp/smoke.spec.js` and covers login UI, unauthenticated route/API protection, invalid credentials, Group Admin dashboard access, product-list API access, and optional Unit Manager access checks.

Configure a private `.env.local` using `.env.example`. Set `BASE_URL` to the KB ERP test/staging URL. Provide a dedicated non-production Group Admin account in `ERP_ADMIN_EMAIL` and `ERP_ADMIN_PASSWORD`; optionally provide a Unit Manager account in the corresponding `ERP_MANAGER_*` variables. The default role codes are `ADMIN` and `UNIT_MANAGER`; override them if the database uses different role codes. Do not use production credentials or commit `.env.local`.

Run only the ERP smoke suite with:

```bash
npx playwright test tests/erp/smoke.spec.js
```

Credential-dependent cases are skipped until their test-account variables are configured. The tests are scaffolding until run against a seeded non-production ERP environment; the Unit Manager denial assertion should be aligned with the deployed route's actual authorization behavior if it differs.

## Phase 3 — Sales API and PostgreSQL verification foundation

New ERP support files:

- `services/api/erpApiClient.js` — reusable API wrapper.
- `fixtures/api-fixtures.js` — API fixture for tests.
- `services/database/postgresClient.js` — parameterized, read-only PostgreSQL query helper.
- `fixtures/db-fixtures.js` — opt-in database fixture with a test-database name guard.
- `tests/erp/sales/sales-api.spec.js` — unauthenticated sales API access checks.
- `tests/erp/database/database-connectivity.spec.js` — optional read-only database connectivity check.

Install the new PostgreSQL driver and synchronize the npm lockfile:

```bash
npm install
```

Database verification is opt-in. Create a separate local database such as `kb_erp_test`; do not point automation at the working development or production database. Add the connection string to the private `.env.local` and set:

```dotenv
DATABASE_URL=postgresql://USER:PASSWORD@localhost:5432/kb_erp_test
ENABLE_DB_VERIFICATION=true
```

The database fixture refuses database names that do not contain `test`, and exposes SELECT-only queries inside read-only transactions. It is not a substitute for a dedicated least-privilege PostgreSQL user. Create one with read-only grants for the tables used by assertions.

Run the new foundation checks:

```bash
npx playwright test tests/erp/sales/sales-api.spec.js
npx playwright test tests/erp/database/database-connectivity.spec.js
```

## Phase 4 — SALE-001 GST cash sale end-to-end

Added `tests/erp/sales/sale-001-gst-cash-e2e.spec.js`. This scenario:

1. Signs in through the ERP login UI.
2. Discovers an active stock location and a GST-taxable, non-variant product with standard stock and a non-zero average cost.
3. Creates a one-unit GST cash invoice through the sales UI.
4. Verifies the persisted sale, payment, invoice line, stock balance, stock movement and stock ledger.
5. Verifies the posted SALE and PAYMENT journals independently by account code and amount.

Configure a user with both `billing.read` and `billing.manage` permissions. You can set `ERP_SALES_EMAIL`, `ERP_SALES_PASSWORD` and `ERP_SALES_ROLE_CODE`; otherwise the test falls back to the Group Admin credentials. The scenario chooses a walk-in customer and pays the invoice in full.

Before running database-backed tests, create and seed the dedicated `kb_erp_qa` database with an open accounting period, required system accounts and payment account mapping. Do not use a development or production database. In the private `config/env/.env.qa`, set `DATABASE_URL` to the `kb_erp_qa` database and set `ENABLE_DB_VERIFICATION=true`. The read-only database fixture rejects every database except the exact name `kb_erp_qa`.

Run the scenario:

```bash
npx playwright test tests/erp/sales/sale-001-gst-cash-e2e.spec.js
```

The test is data-driven: it discovers its location and eligible product at runtime and skips with a clear reason if the required fixture data is not present. It does not seed or mutate test data directly; the only business mutation is the sale created through the ERP UI.


## Procurement regression suite

The procurement module is covered by three Playwright specs:

- `purchase-to-receipt-e2e.spec.js` — PRC-E2E-001, the UI-driven GST purchase order and full goods receipt baseline.
- `procurement-business-e2e.spec.js` — PRC-E2E-002 through PRC-E2E-018, including multiple products, GST/NON_GST, variants, unit conversion, partial and multiple receipts, over-receipt/closed-order protection, inventory valuation, stock ledger, accounting and idempotency.
- `procurement-validation.spec.js` — PRC-VAL-001 through PRC-VAL-015 plus cross-business-unit and inactive-variant cases, including request-schema validation, supplier/product/variant/unit/location availability, duplicate lines, invalid references and monetary limits.

The business and validation specs sign in through the ERP UI, then submit authenticated requests to the same purchase APIs used by the screen. They use SELECT-only assertions against `kb_erp_qa` for persisted stock, receipt and accounting effects. PRC-E2E-001 additionally drives the purchase workflow through the UI.

### Run procurement tests

PowerShell:

```powershell
$env:ENV = "qa"
npm run test:procurement
```

Run individual suites:

```powershell
npm run test:procurement:business
npm run test:procurement:validation
npm run test:procurement:headed
```

Required QA settings in `config/env/.env.qa`:

- `BASE_URL` / `API_URL` — running QA ERP application.
- `ERP_ADMIN_EMAIL`, `ERP_ADMIN_PASSWORD`, and `ERP_ADMIN_ROLE_CODE` — account with `purchases.manage` access.
- `DATABASE_URL` — dedicated `kb_erp_qa` database.
- `ENABLE_DB_VERIFICATION=true` — explicitly enables read-only database checks.

The procurement fixture helper now provisions an active supplier, two purchasable base-unit products, a variant product, a purchase-unit conversion product and an active stock location through authenticated ERP APIs when suitable records are not already available. Validation tests also create inactive suppliers, products and locations through ERP APIs, then assert that the purchase APIs reject them. No SQL writes are used.

Cross-business-unit isolation tests discover a matching record in another business unit through SELECT-only queries. If the QA database contains no second business unit with the required active supplier/product, only that cross-unit case is skipped. You can override discovery with `ERP_CROSS_UNIT_SUPPLIER_ID` or `ERP_CROSS_UNIT_PRODUCT_ID`. All created purchase orders, receipts and master-data fixtures are uniquely named and should be retained only in the isolated QA database.


## Inventory regression suite

The Inventory module suite is implemented under `tests/erp/inventory/`:

- `inventory-business-e2e.spec.js` — INV-E2E-001 through INV-E2E-018: inward/outward stock, adjustments, inter-location transfers, insufficient-stock protection, weighted-average cost, stock filtering/search, movement history, idempotency, variant-specific balances, business-unit isolation and stock-ledger reconciliation.
- `inventory-validation.spec.js` — INV-VAL-001 through INV-VAL-020: malformed payloads, unsupported movement types, quantity and UUID validation, inactive/unavailable products, locations and variants, required unit cost/reason, invalid transfers and pagination, and the currently unsupported OPENING movement type.
- `inventory-test-support.js` — authenticated API helpers and SELECT-only database assertions.

The test support provisions two active stock locations, a non-variant product and a product with an active variant through authenticated ERP APIs when required. Validation scenarios create isolated inactive products, locations and variants through ERP APIs and verify that movements reject them. Movement tests create uniquely keyed stock transactions through the ERP API. No SQL writes are used. Cross-business-unit isolation discovers a product from another business unit with a SELECT-only query; that case is skipped only when the QA database has no second business unit with an active product. `ERP_CROSS_UNIT_PRODUCT_ID` can override the discovered ID.

The ERP exposes inward, outward, adjustment and transfer movements. Although `OPENING` exists in the Prisma movement enum/service, it is not currently accepted by the stock-movement request schema; no passing opening-stock API test is claimed. Inventory valuation assertions cover the weighted-average cost persisted by the stock service. General-ledger posting for purchase receipts remains covered by the Procurement suite.

Run with PowerShell:

```powershell
$env:ENV = "qa"
npm run test:inventory
```

Run business and validation suites separately:

```powershell
npm run test:inventory:business
npm run test:inventory:validation
npm run test:inventory:headed
```


### Inventory UI end-to-end layer

- `inventory-ui-e2e.spec.js` — INV-UI-001 through INV-UI-007. These tests use the real login page and browser UI at `/inventory/stock` to load the stock screen, search/filter balances, record inward stock, record outward stock, record an adjustment increase, validate insufficient-stock prevention and transfer stock between locations.
- UI-created transactions are checked with SELECT-only queries against the dedicated `kb_erp_qa` database. The tests do not write directly to PostgreSQL.
- The UI fixture helper provisions a non-variant product, two locations and starting stock through the ERP APIs when required. Browser scenarios therefore do not depend on manually prepared stock balances. Credential/configuration failures remain explicit skips; test data is not inserted directly into PostgreSQL.

The Inventory suite now follows the agreed three-layer architecture:

1. **UI E2E:** `inventory-ui-e2e.spec.js` — browser-driven workflows.
2. **API:** `inventory-business-e2e.spec.js` and `inventory-validation.spec.js` — business rules, contracts, validation and error handling.
3. **Database:** SELECT-only assertions in the suites — persisted stock balances, average cost and ledger entries.

Run only against the isolated QA environment:

```powershell
$env:ENV = "qa"
npm run test:inventory:ui
npm run test:inventory:business
npm run test:inventory:validation
# Or run all three layers:
npm run test:inventory
```

The UI test suite has been added to the repository but has not been executed against the user's local ERP instance in this environment. Run it locally and review any data-dependent skips or application-specific failures before treating the scenarios as passing.


## Sales regression suite

The Sales module suite is under `tests/erp/sales/` and retains the existing browser-driven GST cash and partial-payment workflows while adding advanced inventory allocation coverage.

- `sale-001-gst-cash-e2e.spec.js` — SALE-001: browser login and GST cash invoice workflow, followed by read-only verification of the sale, payment, stock movement/ledger and posted accounting journals.
- `sale-002-gst-partial-payment.spec.js` — SALE-002: browser-driven identified-customer GST invoice with a partial cash payment and balance/status checks.
- `sales-advanced-business-e2e.spec.js` — SALE-ADV-001 to SALE-ADV-003: creates test products, variants, unit conversions and stock through authenticated ERP APIs; then creates sales through the Sales API and reconciles persisted variant stock, converted base quantities, and material-remnant quantities in PostgreSQL.
- `sales-ui-advanced.spec.js` — SALE-UI-003 through SALE-UI-006: sells a selected variant through the browser UI; sells using an alternate unit and verifies persisted base-stock allocation; collects a remaining invoice balance through the invoice payment panel and verifies payment journals; and records a customer return while verifying original stock restoration.
- `sales-api-validation.spec.js` and `sales-api.spec.js` — unauthenticated access, malformed sale payload, invalid pagination and invalid invoice identifier checks.
- `sales-test-support.js` — reusable sign-in, product/variant/unit setup, stock receipt and sale helpers. All fixture mutations go through supported ERP endpoints; no SQL writes are used.

### Advanced Sales scenarios

1. **Variant inventory:** create a product and a variant, receive stock specifically for that variant, confirm the API rejects a sale without the required variant, sell one unit of the selected variant, and verify only that variant's stock balance decreases.
2. **Unit conversion:** create a product with a sales conversion (1 BOX = 6 PCS), receive 12 PCS, sell 1 BOX with a 6-PCS source allocation, and verify the saved allocation and remaining 6 PCS.
3. **Material remnants:** create a processing-enabled MATERIAL product (1 BOX = 100 SQFT), receive one box, sell 40 SQFT while opening the remaining material as a remnant, then sell 10 SQFT from that remnant and verify that 50 SQFT remains.

These scenarios deliberately create their own unique test data through the Inventory and Sales APIs. Run only against an isolated QA environment with an open accounting period and the required chart-of-accounts setup. The Sales test account must have `billing.read`, `billing.manage`, `customers.manage`, and `inventory.manage` permissions for the customer, payment collection and return browser scenarios. Configure `ERP_SALES_EMAIL`, `ERP_SALES_PASSWORD`, and optionally `ERP_SALES_ROLE_CODE`; otherwise the existing `ERP_ADMIN_*` credentials are used. Database verification requires `DATABASE_URL` to point to exactly `kb_erp_qa` and `ENABLE_DB_VERIFICATION=true`. The database helper permits SELECT-only queries in read-only transactions.

PowerShell:

```powershell
$env:ENV = "qa"
npm run test:sales:ui
npm run test:sales:business
npm run test:sales:validation
# All active Sales specs:
npm run test:sales
```

The advanced API scenarios and the browser scenarios for variants, alternate units, later payment collection and customer returns are implemented but have not been executed against the local ERP environment from this GitHub session. Treat them as ready for local execution, not as passing, until the test run completes. The material-remnant scenario remains API-driven with database verification.


## Accounting module automation

Accounting coverage follows the ERP's three-layer test strategy:

- **UI E2E:** `tests/erp/accounting/accounting-ui-e2e.spec.js` — create Chart of Accounts entries, create and post a balanced Journal Voucher, and verify Trial Balance visibility.
- **API:** `tests/erp/accounting/accounting-api.spec.js` — authentication, account creation and duplicate/type validation, balanced-journal validation, posting, posted-journal immutability, Trial Balance, General Ledger, reversal, period overlap, and out-of-period journal rejection.
- **Database:** `tests/erp/accounting/accounting-database.spec.js` — read-only integrity checks for posted journal balance, period references, and account references.

Shared helpers are in `tests/erp/accounting/accounting-test-support.js`.

Commands:

```bash
npm run test:accounting
npm run test:accounting:ui
npm run test:accounting:api
npm run test:accounting:db
npm run test:accounting:headed
```

Authenticated tests use `ERP_ACCOUNTING_EMAIL`, `ERP_ACCOUNTING_PASSWORD`, and optionally `ERP_ACCOUNTING_ROLE_CODE`; they fall back to the ERP admin credentials. Database checks require `DATABASE_URL` pointing to `kb_erp_qa` and `ENABLE_DB_VERIFICATION=true`. The database fixture permits SELECT-only queries.

## Phase 1 — Close existing module gaps

Phase 1 consolidates the current module-level regression coverage and makes its fixture requirements explicit:

- **Procurement:** API-created supplier/product/location fixtures; base-unit, active-variant and purchase-unit conversion fixtures; inactive supplier/product/location/variant rejection; cross-business-unit supplier/product/location isolation; purchase order → receipt → inventory/accounting checks.
- **Inventory:** API-created active locations, non-variant and active-variant products; isolated inactive product/location/variant validation; stock movement, transfer, valuation, idempotency and ledger-to-balance checks. Cross-business-unit product isolation remains data-dependent if the QA database has no second business unit.
- **Sales:** browser coverage for variant sales, alternate-unit sales, later balance collection and customer returns, with database assertions for stock allocation, payment journals and restored stock. Existing GST cash and partial-payment UI scenarios remain in the suite.
- **Financial Operations:** browser coverage for cash/bank receipts, expenses, balanced bank reconciliation and rejection of an unbalanced reconciliation; reconciliation status and matched-item persistence are asserted.
- **Accounting:** existing UI, API and database regression suites remain part of the Phase 1 run.

Run all Phase 1 module suites serially against the isolated QA environment:

```powershell
npm run test:phase1
```

Run individual suites when diagnosing a failure:

```powershell
npm run test:procurement
npm run test:inventory
npm run test:sales
npm run test:accounting
npm run test:financial-operations
```

The test fixtures use authenticated ERP APIs for setup and SELECT-only database queries for verification. Do not point these suites at production data. Credential-dependent UI suites and cross-business-unit cases can still be skipped when their documented prerequisites are unavailable; review the Playwright summary and resolve every skip before declaring Phase 1 verified.

## Financial Operations Automation

The Financial Operations suite covers Cash & Bank, Expense Management, and Bank Reconciliation across three independent layers:

- **UI E2E:** Create payment accounts, post receipts, create expense categories, record expenses, and verify the registers. Bank Reconciliation UI coverage includes creating/completing a balanced statement and rejecting completion when the difference is non-zero, with persisted reconciliation status and matched-item assertions.
- **API:** Validate payment account-backed receipts, payments and transfers; expense posting and category validation; reconciliation matching, completion, duplicate matching and balance mismatch handling.
- **Database:** Read-only checks for posted journal integrity, expense-to-ledger posting, reconciled statement balances, and payment-account ledger relationships.

Run the suite:

```powershell
npm run test:financial-operations:api
npm run test:financial-operations:ui
npm run test:financial-operations:db
npm run test:financial-operations
```

Database tests require `DATABASE_URL` to target `kb_erp_qa` and `ENABLE_DB_VERIFICATION=true`. Authenticated tests use `ERP_ACCOUNTING_EMAIL` / `ERP_ACCOUNTING_PASSWORD` or the existing admin credentials.



## Stage 3 — Cross-module ERP integration journeys

The integration suite is in `tests/erp/integration/erp-integration-journeys.spec.js`. It complements the module suites by following a business transaction across module boundaries and validating the persisted operational and accounting records.

Implemented journeys:

- **INT-PRC-001 — Purchase → Receipt → Inventory → Accounting:** covered by the existing UI-driven `tests/erp/procurement/purchase-to-receipt-e2e.spec.js`. It creates a GST purchase order in the Purchases UI, receives the goods, and verifies receipt/order state, stock balance and average cost, stock ledger movement, and the posted balanced purchase-receipt journal.
- **INT-SAL-001 — Sales → Payment → Inventory → Accounting:** creates a product and stock through ERP APIs, creates a sale through the Sales API, records a full customer payment through the invoice payment endpoint, then checks stock deduction, payment status/balance, the PAYMENT journal, and its linked cash/bank receipt.
- **INT-EXP-001 — Expense → Cash/Bank → Accounting:** creates a bank payment account and expense category, records an expense through the Expenses API, and verifies the expense, PAYMENT cash/bank transaction, posted journal, expense and bank General Ledger lines, and Trial Balance.
- **INT-REC-001 — Reconciliation → Financial reports:** posts a bank receipt, creates and completes a zero-difference reconciliation, then verifies the persisted matched transaction and reconciled status alongside Trial Balance and bank General Ledger results.
- **Journal reversal → Trial Balance → General Ledger:** already covered by the authenticated Accounting API workflow in `tests/erp/accounting/accounting-api.spec.js`. It posts a balanced journal, verifies the original in Trial Balance and General Ledger, reverses it, rejects a second reversal, and verifies the net-zero Trial Balance balances and the two General Ledger entries net to zero.

Run the Stage 3 integration specs:

```powershell
$env:ENV = "qa"
npm run test:integration
```

Run the broader cross-module Stage 3 pack (integration journeys, procurement UI purchase-to-receipt, and accounting reversal/report workflow):

```powershell
npm run test:phase3
```

Prerequisites:

- Use only the isolated QA ERP environment and the dedicated `kb_erp_qa` database.
- Configure the Sales and Accounting/admin credentials and role codes documented above. The Sales user needs `billing.read`, `billing.manage`, and `inventory.manage`; the Accounting user needs the relevant financial, cash/bank, expense and reconciliation permissions.
- Keep `ENABLE_DB_VERIFICATION=true` and `DATABASE_URL` pointed at `kb_erp_qa`. All database assertions are SELECT-only.
- Seed an OPEN accounting period and required system accounting mappings. Integration-created products, stock, accounts, transactions, expenses and reconciliations are retained in the isolated QA database and use unique identifiers.

**Execution status:** these tests have been added to the automation branch but have not been executed against the user's local ERP instance in this session. Do not treat them as passing until the local Playwright run completes. Resolve any failures and data-dependent skips, and inspect the HTML report and traces before marking Stage 3 complete.

## SaaS tenant authentication and isolation tests

The SaaS suite is in `tests/erp/saas/` and targets the existing tenant-aware login and API boundaries without changing application data.

Implemented scenarios:

- **Authentication:** successful Tenant A and Tenant B sign-in, tenant identity and selected-role session claims, rejection of Tenant A credentials when signing into Tenant B, unknown tenant handling, and unauthenticated session checks.
- **Tenant isolation:** business-unit and user-administration API scope checks, plus an object-level check that a product ID from Tenant A cannot be read using Tenant B's session.
- **Registration validation:** password and slug validation, duplicate tenant slug and administrator email handling, and same-origin enforcement. These cases do not create a new tenant or delete existing records.

### Local configuration

Copy `.env.example` to `.env.local` and add the two existing tenant administrator accounts. Keep passwords private; do not commit `.env.local`.

```dotenv
BASE_URL=http://localhost:3000
API_URL=http://localhost:3000
START_WEB_SERVER=false
HEADLESS=true

SAAS_TENANT_A_SLUG=test-company-one
SAAS_TENANT_A_ADMIN_EMAIL=
SAAS_TENANT_A_ADMIN_PASSWORD=
SAAS_TENANT_A_ADMIN_ROLE_CODE=GROUP_ADMIN

SAAS_TENANT_B_SLUG=kba
SAAS_TENANT_B_ADMIN_EMAIL=
SAAS_TENANT_B_ADMIN_PASSWORD=
SAAS_TENANT_B_ADMIN_ROLE_CODE=GROUP_ADMIN
```

If the SaaS-specific email/password values are blank, the test helper falls back to the existing `ERP_ADMIN_EMAIL`, `ERP_ADMIN_PASSWORD` and `ERP_ADMIN_ROLE_CODE` values for both tenants. This is useful when the same Group Admin account is an active member of both tenants; set Tenant B-specific values when it has a separate administrator. Set each role code to a role that is active and assigned to that administrator in the corresponding tenant. The test runner loads root `.env.local` first, then fills missing values from `config/env/.env.<ENV>`. Existing process/CI environment variables take precedence over both files. Secret values are never logged. SaaS variables are optional for the existing ERP test suites.

### Run from Windows PowerShell

```powershell
npm install
npx playwright install chromium
npm run test:saas
```

Run individual groups:

```powershell
npm run test:saas:auth
npm run test:saas:isolation
npm run test:saas:registration
```

The SaaS tests use the real login form and authenticated application APIs. They do not use the PostgreSQL helper, do not require `ENABLE_DB_VERIFICATION`, and do not write directly to the database. The duplicate-registration cases are designed to verify validation/anti-enumeration behavior without provisioning a workspace. The product object-isolation case requires at least one product in Tenant A; it reports a skip with a reason if none exists.

**Execution status:** scripts are committed for local execution. They have not yet been run against the user's local application. Review all failures and skips from the Playwright output before treating tenant isolation as verified.

