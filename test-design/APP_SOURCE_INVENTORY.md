# SaaS ERP Application Source Inventory

**Application repository:** `qa-with-ajay/kb-erp-suite`  
**Inspected branch:** `feature/saas`  
**Inventory date:** 2026-12-03  
**Purpose:** Establish the source-of-truth inventory for UI, API, persistence, SaaS tenancy, and automation coverage before expanding test implementation.

> This is a source-code inventory, not a claim that every route or workflow has been executed. HTTP methods, validation edge cases, permission codes, and complete model relationships still need route-by-route inspection before test scripts are finalized.

## 1. Inventory snapshot

| Layer | Source inventory | Initial finding |
|---|---:|---|
| Next.js UI route pages | 42 | Covers SaaS access, workspace, inventory, procurement, sales, financial management and administration |
| API route handlers | 77 | REST-style handlers under `app/api`; several resource handlers expose multiple HTTP methods |
| Prisma models | 48 | Tenant, identity, business, inventory, transaction and accounting data |
| Prisma enums | 24 | Status, role, product, stock, payment and accounting classifications |
| Prisma migrations | 8 migration directories including lock file | Initial ERP schema, accounting/finance and SaaS foundation/RLS/registration migrations |
| Existing ERP automation files | See framework inventory below | Broad UI/API/business-flow coverage already exists; avoid duplicating it blindly |

## 2. UI route inventory

### SaaS, access and account
- `/`
- `/login`
- `/register`
- `/register/verify`
- `/forgot-password`
- `/reset-password`
- `/post-login`
- `/access-denied`

### Workspace and administration
- `/dashboard`
- `/group-dashboard`
- `/admin/users`
- `/admin/roles`
- `/settings`

### Master data
- `/customers`
- `/suppliers`

### Inventory
- `/inventory`
- `/inventory/products`
- `/inventory/products/new`
- `/inventory/products/[id]`
- `/inventory/products/[id]/edit`
- `/inventory/categories`
- `/inventory/brands`
- `/inventory/locations`
- `/inventory/stock`
- `/inventory/import`
- `/inventory/remnants`
- `/inventory/scanner`

### Procurement
- `/purchases`

### Sales
- `/sales`
- `/sales/[id]`

### Financial management
- `/financial`
- `/financial/group`
- `/financial/units/[businessUnitId]`
- `/financial/accounts`
- `/financial/journals`
- `/financial/cash-bank`
- `/financial/expenses`
- `/financial/periods`
- `/financial/reports/trial-balance`
- `/financial/reports/profit-loss`
- `/financial/reports/balance-sheet`
- `/financial/reports/general-ledger`

### UI observations
- The application shell groups navigation into Workspace, Financial Management and Administration.
- Business-unit selection is surfaced through a business-unit switcher and dashboard scope switcher.
- Several pages enforce permissions server-side before rendering. Tests must verify both direct URL access and API access, not just whether a navigation link is visible.
- Product form supports optional initial stock entry; this is a high-value first hybrid test candidate.
- Inventory includes variants, unit conversions, standard stock and material remnants. Test data must distinguish these concepts.
- Purchases supports purchase orders and goods receipts; payments and returns are handled through shared panels and dedicated APIs.
- Sales supports customer selection/new/walk-in flows, GST/non-GST, product variants, stock allocation and payments/returns.
- Financial UI includes chart of accounts, journal vouchers, cash/bank, expenses, periods, reconciliations and reports.

## 3. API route inventory

The following 77 route-handler files were found. Dynamic segments are shown in brackets.

### SaaS identity, registration and administration
- `/api/auth/[...nextauth]`
- `/api/auth/register`
- `/api/auth/register/verify`
- `/api/auth/forgot-password`
- `/api/auth/reset-password`
- `/api/admin/users`
- `/api/admin/users/[id]`
- `/api/admin/roles`
- `/api/admin/roles/[id]`
- `/api/business-units`
- `/api/business-units/active`
- `/api/profile`
- `/api/profile/password`

### Master data
- `/api/customers`
- `/api/customers/[id]`
- `/api/suppliers`
- `/api/suppliers/[id]`

### Inventory catalog and product management
- `/api/inventory/products`
- `/api/inventory/products/[id]`
- `/api/inventory/products/[id]/units`
- `/api/inventory/products/[id]/variants`
- `/api/inventory/products/[id]/variants/[variantId]`
- `/api/inventory/categories`
- `/api/inventory/categories/[id]`
- `/api/inventory/brands`
- `/api/inventory/brands/[id]`
- `/api/inventory/locations`
- `/api/inventory/locations/[id]`
- `/api/inventory/import/template`
- `/api/inventory/import/validate`
- `/api/inventory/import/commit`
- `/api/inventory/import/history`
- `/api/inventory/scan`

### Inventory stock and remnants
- `/api/inventory/stock`
- `/api/inventory/stock/movements`
- `/api/inventory/stock/locations`
- `/api/inventory/remnants`
- `/api/inventory/remnants/[id]`

### Procurement
- `/api/purchases/options`
- `/api/purchases/products`
- `/api/purchases/orders`
- `/api/purchases/orders/[id]`
- `/api/purchases/receipts`
- `/api/purchases/receipts/[id]/payments`
- `/api/purchases/receipts/[id]/payments/[paymentId]/reverse`
- `/api/purchases/receipts/[id]/returns`
- `/api/purchases/receipts/[id]/returns/[returnId]/reverse`

### Sales
- `/api/sales`
- `/api/sales/[id]`
- `/api/sales/products`
- `/api/sales/locations`
- `/api/sales/[id]/payments`
- `/api/sales/[id]/payments/[paymentId]/reverse`
- `/api/sales/[id]/returns`
- `/api/sales/[id]/returns/[returnId]/reverse`

### Financial management
- `/api/financial/accounts`
- `/api/financial/journals`
- `/api/financial/journals/[id]`
- `/api/financial/journals/[id]/post`
- `/api/financial/journals/[id]/reverse`
- `/api/financial/periods`
- `/api/financial/periods/[id]/close`
- `/api/financial/payment-accounts`
- `/api/financial/cash-bank`
- `/api/financial/cash-bank/offset-accounts`
- `/api/financial/expenses`
- `/api/financial/expenses/accounts`
- `/api/financial/expenses/categories`
- `/api/financial/reconciliations`
- `/api/financial/reconciliations/[id]`
- `/api/financial/reconciliations/[id]/complete`
- `/api/financial/reports/trial-balance`
- `/api/financial/reports/profit-loss`
- `/api/financial/reports/balance-sheet`
- `/api/financial/reports/general-ledger`

### Platform and notifications
- `/api/notifications/low-stock`
- `/api/health`

## 4. Prisma persistence inventory

### SaaS tenancy, identity and authorization
`Tenant`, `TenantMembership`, `TenantRegistration`, `User`, `PasswordResetToken`, `Role`, `Permission`, `RolePermission`, `UserGroupRole`, `UserBusinessUnitRole`.

### Organization and audit
`Company`, `Branch`, `BranchBusinessUnit`, `BusinessUnit`, `BusinessProfile`, `OrganizationProfile`, `AuditLog`.

### Product and master data
`Category`, `Brand`, `Customer`, `Supplier`, `Product`, `ProductVariant`, `ProductUnitConversion`.

### Inventory and stock
`StockLocation`, `StockMovement`, `StockLedgerEntry`, `StockBalance`, `MaterialProcessing`, `MaterialRemnant`, `MaterialRemnantMovement`, `LowStockNotification`.

### Procurement
`PurchaseOrder`, `PurchaseOrderLine`, `PurchaseReceipt`, `PurchaseReceiptLine`, `PurchaseReturn`, `PurchaseReturnLine`.

### Sales and payments
`Sale`, `SaleLine`, `SaleLineStockAllocation`, `SaleReturn`, `SaleReturnLine`, `Payment`.

### Accounting and finance
`AccountingPeriod`, `Account`, `JournalEntry`, `JournalLine`, `PaymentAccount`, `CashBankTransaction`, `BankReconciliation`, `BankReconciliationItem`, `ExpenseCategory`, `Expense`.

### Prisma enum inventory
`AccountType`, `AccountingPeriodStatus`, `JournalEntryStatus`, `PaymentAccountType`, `CashBankTransactionType`, `BankReconciliationStatus`, `BarcodeType`, `TenantStatus`, `UserRole`, `BusinessUnits`, `RoleScope`, `MeasurementUnit`, `ProductType`, `RoundingMode`, `StockMovementType`, `SaleTaxMode`, `PurchaseTaxMode`, `PaymentMethod`, `SaleReturnDisposition`, `PurchaseStatus`, `StockKind`, `MaterialProcessingType`, `MaterialRemnantStatus`, `MaterialRemnantMovementType`.

## 5. SaaS architecture and security checkpoints discovered

1. Tenant login is selected by tenant slug. In development only, a default tenant ID can be configured when no slug is supplied.
2. Authentication verifies an active tenant, active membership, selected role, and a matching group or business-unit role assignment.
3. JWT/session context carries tenant ID, tenant slug, password version and selected role code.
4. Middleware removes client-supplied tenant headers before setting tenant context from the authenticated session.
5. Tenant database work uses transaction-local PostgreSQL settings, including `app.tenant_id`; tenant context is checked against authenticated request headers.
6. RLS migration enables and forces row-level security for tenant-owned tables. Tenant policy compares each row's `tenantId` with the transaction-local tenant setting.
7. The RLS migration also has a business-unit/tenant ownership trigger. This needs explicit negative tests for insert/update ownership mismatch.
8. `Role` and `Permission` support global records (`tenantId IS NULL`) as well as tenant-specific records. Tests must verify intended global visibility without allowing tenant-owned role leakage.
9. Business data is also partitioned by `businessUnitId`. Cross-business-unit tests are separate from cross-tenant tests.
10. `User` is globally unique by email in the Prisma schema, while tenant access is represented by memberships. This has implications for account reuse and tenant-switch tests.
11. Some older business models declare `tenantId` nullable in Prisma. Test coverage must verify migration backfill, constraints/triggers and actual runtime behavior rather than assuming every column is non-null from the Prisma type alone.

## 6. Important API behavior confirmed from source

- Product list: `GET /api/inventory/products` is scoped by active business-unit context and supports search, status, category, brand, product type, sort and pagination.
- Product create: `POST /api/inventory/products` requires `inventory.manage`; validates product data and optional initial stock. It supports a request ID/idempotency path. Initial stock must be validated as part of the same business operation.
- Product detail: `GET /api/inventory/products/[id]` constrains lookup by both product ID and current business-unit ID; a product from another unit is not returned.
- Stock list: `GET /api/inventory/stock` reads standard stock balances for the current business unit.
- Stock movements: `GET/POST /api/inventory/stock/movements` reads movement history and creates a stock movement with idempotency handling and explicit domain errors (e.g. insufficient stock, invalid location, duplicate-key conflict).
- Sales create: `POST /api/sales` creates a sale through the sales service and supports an optional initial payment. It validates customer, product, variant, allocation, stock, quantity and idempotency.
- Purchase orders: `POST /api/purchases/orders` creates a purchase order through the purchase service with supplier/product/variant/unit validation and idempotency.
- Goods receipts: `POST /api/purchases/receipts` receives against purchase-order lines and validates over-receipt, location, supplier, product and unit conversion.
- Customers: `GET/POST /api/customers` supports listing/search and creation, scoped to the current business unit.
- Admin users: `GET /api/admin/users` returns tenant members, tenant/global roles and active tenant business units; user creation validates group-vs-unit role scope and enforces exactly one unit for `UNIT_MANAGER`.

## 7. Existing Playwright ERP test inventory

The current automation branch already contains these areas:
- SaaS: authentication, registration validation, tenant isolation.
- Authentication and security: authentication, authorization, business-unit isolation.
- Inventory: business E2E, UI E2E, validation and test support.
- Master data: category functional tests.
- Procurement: business E2E, purchase-to-receipt E2E, validation and test support.
- Sales: GST cash sale, partial payment, advanced business E2E, API validation, API tests, UI advanced and test support.
- Accounting: API, database, UI E2E and support.
- Financial operations: API, database, UI E2E and support.
- Cross-module integration journeys.
- Database connectivity and UI smoke.

Existing test files are not proof of full feature coverage. Next, inspect their assertions and data setup to classify each scenario as covered, partial, skipped or missing.

## 8. Gaps / follow-up inventory work

The next source-audit pass must complete these items before declaring the traceability matrix final:

- Enumerate HTTP methods, request schemas, response contracts and status codes for all 77 route handlers.
- Map each handler to the exact permission helper/code and identify routes with intentionally public behavior.
- Map every UI route to its components, visible controls, API calls and permission gates.
- Map each transaction service to the Prisma models it reads/writes, including side effects and transaction boundaries.
- Inspect the full Prisma relation graph, unique constraints, indexes, nullable tenant fields and RLS coverage table-by-table.
- Compare current test assertions with actual source behavior and identify untested branches.
- Identify routes/models with no UI entry point (internal APIs), and UI functions without dedicated API routes.
- Confirm which tenant and business-unit test fixtures exist in the safe QA database before any data-creating test is enabled.

## 9. Safety rules for test implementation

- Use synthetic, uniquely identifiable test records and a dedicated QA tenant/business unit.
- UI/API tests may create records only in the agreed QA tenant.
- Database verification remains read-only. Do not use direct SQL inserts, updates or deletes.
- Preserve the existing database helper allowlist; do not add a new database name or weaken the allowlist without explicit approval.
- Do not automatically delete records created by tests. Prefer unique test identifiers and document any approved cleanup path.
- Never print passwords, tokens, connection strings or session cookies in logs or reports.
- Treat skipped tests as not covered, not as passing.
