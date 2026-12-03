# KB ERP SaaS – Master Test Design

## Document control

| Attribute | Value |
|---|---|
| Application | KB ERP SaaS |
| Application source | `qa-with-ajay/kb-erp-suite`, branch `feature/saas` |
| Automation | `qa-with-ajay/playwright-javascript-framework`, branch `feature/saas-test-design` |
| Target | Local application at `http://localhost:3000` |
| Architecture observed | Next.js 15, NextAuth v5, Prisma 6, PostgreSQL |
| Tenants under test | `test-company-one`, `kba` |
| Primary automation | Playwright JavaScript |
| Database assertion policy | Read-only SQL only; approved QA database allowlist must remain enforced |

## 1. Purpose

Design and execute a risk-based test programme for the complete SaaS ERP. The scope is not limited to tenant login. It covers every implemented module through UI, API, database and cross-layer workflows.

A feature is not considered fully tested because its UI works or its API returns success. Critical business actions must be traced from the UI through the API to persisted database state and back to the UI.

## 2. Architecture facts verified from source

The current Prisma schema contains **48 models and 24 enums**. Important domain models include:

- SaaS / organization: Tenant, TenantMembership, TenantRegistration, Company, Branch, BranchBusinessUnit, BusinessUnit.
- Identity / authorization: User, Role, Permission, RolePermission, UserGroupRole, UserBusinessUnitRole, PasswordResetToken.
- Master data: Category, Brand, Customer, Supplier, Product, ProductVariant, ProductUnitConversion, StockLocation.
- Inventory: StockMovement, StockLedgerEntry, StockBalance, LowStockNotification, MaterialProcessing, MaterialRemnant, MaterialRemnantMovement.
- Procurement: PurchaseOrder, PurchaseOrderLine, PurchaseReceipt, PurchaseReceiptLine, PurchaseReturn, PurchaseReturnLine.
- Sales: Sale, SaleLine, SaleLineStockAllocation, SaleReturn, SaleReturnLine, Payment.
- Finance: AccountingPeriod, Account, JournalEntry, JournalLine, PaymentAccount, CashBankTransaction, BankReconciliation, BankReconciliationItem, ExpenseCategory, Expense.
- Cross-cutting: AuditLog, BusinessProfile, OrganizationProfile.

Tenant isolation is implemented using session tenant claims, tenant-aware transaction helpers and PostgreSQL session setting `app.tenant_id`. Business operations are also scoped to a selected/assigned business unit. Test both layers separately.

Verified route examples:
- `GET/POST /api/inventory/products`
- `GET /api/inventory/stock`
- `GET /api/business-units`
- `GET/POST /api/sales`
- `GET/POST /api/admin/users`
- `GET/POST /api/admin/roles`
- `POST /api/auth/register`
- NextAuth handler at `/api/auth/[...nextauth]`

Do not infer endpoint paths for modules that have not yet been inventoried. Record exact routes from the app source before writing API tests.

## 3. Test principles

1. Preserve existing tenant data and configuration.
2. Use the two existing tenants for non-destructive read/security checks.
3. Use uniquely named synthetic records for create/update business tests.
4. No automated test may delete tenants, users, master data or business transactions.
5. Database assertions remain read-only. No direct SQL INSERT/UPDATE/DELETE.
6. Capture IDs from the operation under test; do not identify newly created records only by a name or timestamp.
7. Verify tenant ID and business-unit ID on every applicable record.
8. Use independent browser contexts for different users/tenants.
9. Use deterministic monetary/quantity values and explicit rounding expectations.
10. Separate test setup from test assertion; prefer UI/API setup for synthetic data.
11. A skipped test is not a pass. Record the reason and resolve or formally accept it.
12. A test failure must preserve evidence: request/response, screenshot, trace, relevant IDs and read-only DB query output with secrets redacted.

## 4. Test layers and minimum expectations

### UI
- Navigation, visibility, page load, forms, controls, validation, list/search/filter/sort/pagination.
- Create/edit/activate/deactivate where supported.
- Confirmation, cancellation, loading, duplicate-click and error handling.
- Data remains correct after refresh and re-login.
- UI permissions must agree with server-side permissions.

### API
- Success and validation responses.
- Authentication (401), authorization (403), not-found (404), conflict (409) and server errors.
- Request schema, invalid IDs, invalid references and inactive references.
- Pagination/filtering and response shape.
- Idempotency and concurrent duplicate submission where supported.
- Cross-tenant and cross-business-unit object access.

### Database
- Correct row created/updated and linked.
- Correct tenant and business-unit ownership.
- Foreign-key and relationship integrity.
- Quantities, amounts, status and timestamps.
- Stock ledger and balance reconciliation.
- Journal entries and debit/credit balancing.
- Audit records and source references.
- No unintended duplicate records.

### Hybrid
For every critical workflow: UI action → capture API response/ID → assert API contract → read-only DB assertions → UI read-back.

## 5. Module coverage

| Domain | Modules | Key persisted models |
|---|---|---|
| SaaS platform | Registration, tenant, membership, company, branch, BU | Tenant, TenantMembership, TenantRegistration, Company, Branch, BranchBusinessUnit, BusinessUnit |
| Identity | Login, logout, sessions, password/session invalidation | User, PasswordResetToken, TenantMembership |
| Administration | Users, roles, permissions, assignments | Role, Permission, RolePermission, UserGroupRole, UserBusinessUnitRole, AuditLog |
| Master data | Categories, brands, customers, suppliers, products, variants, units | Category, Brand, Customer, Supplier, Product, ProductVariant, ProductUnitConversion |
| Inventory | Locations, opening stock, movements, transfers, adjustments, ledger, balances | StockLocation, StockMovement, StockLedgerEntry, StockBalance |
| Procurement | Purchase orders, receipts, purchase returns, supplier payments | PurchaseOrder, PurchaseOrderLine, PurchaseReceipt, PurchaseReceiptLine, PurchaseReturn, PurchaseReturnLine, Payment |
| Sales | Sales, invoices, line allocations, payments, returns | Sale, SaleLine, SaleLineStockAllocation, Payment, SaleReturn, SaleReturnLine |
| Accounting | Periods, accounts, journals, expenses, cash/bank, reconciliation | AccountingPeriod, Account, JournalEntry, JournalLine, ExpenseCategory, Expense, PaymentAccount, CashBankTransaction, BankReconciliation, BankReconciliationItem |
| Cross-cutting | Audit, dashboard, notifications, reports, profile/settings | AuditLog, LowStockNotification, BusinessProfile, OrganizationProfile |

This is a model-based starting inventory, not proof that every UI page or route is present. The next repository inventory must map every actual screen and route.

## 6. Execution phases and exit gates

| Phase | Scope | Exit gate |
|---|---|---|
| 0 | Framework, environment, data and route inventory | Test runner and approved read-only DB connection are understood |
| 1 | Authentication, tenant resolution, sessions | Correct tenant identity and invalid-session cases pass |
| 2 | Tenant isolation, RLS, BU isolation | Cross-tenant and cross-BU access is denied |
| 3 | Users, roles, permissions, administration | API enforcement and assignment constraints pass |
| 4 | Master data | CRUD, validation, relationships and tenant/BU ownership pass |
| 5 | Inventory | Stock movements and balances reconcile |
| 6 | Procurement | PO → receipt → stock and supplier accounting reconcile |
| 7 | Sales | Sale → stock deduction → invoice → payment/accounting reconcile |
| 8 | Accounting / finance | Journals balance; periods and ledgers reconcile |
| 9 | Hybrid end-to-end | Critical cross-module business workflows pass |
| 10 | Reports, dashboards, settings and remaining screens | Totals agree with underlying scoped records |
| 11 | Full regression and non-functional checks | No open critical/high defects; results documented |

## 7. Test data and isolation

Use a unique test run reference, for example `PW-20261203-<run-id>`, and append it to synthetic product SKUs, customer/supplier names, invoice references and notes where the application permits.

Test tenant A and tenant B independently. Do not assume that the same email or user identity is exclusive to one tenant; assert membership and assigned roles from the application data. If an account is legitimately shared, verify tenant-specific role assignments and scoped results rather than asserting the identity must not exist in the other tenant.

For cross-BU tests, use two active business units in the same tenant and accounts with deliberately different assignment scopes.

## 8. Database verification guardrails

The current automation DB helper:
- allows only database `kb_erp_qa`;
- permits SELECT / WITH queries only;
- opens read-only transactions;
- rejects mutating SQL.

Keep these controls. First confirm the local QA database and read-only account. If the configured DB is not `kb_erp_qa`, do not change the allowlist casually; agree on an isolated QA database and explicit approval before changing the helper.

Use parameterized SQL and query by captured primary keys. Avoid broad queries that expose unrelated tenant data.

## 9. Reporting

Every test must include:
- Test ID and requirement/module mapping.
- Tenant, business unit and role.
- Preconditions and test data reference.
- UI action and API route/method (verified from source).
- Expected HTTP status and key response fields.
- DB tables/columns and expected values.
- Cleanup policy (no destructive cleanup; synthetic records retained or handled through an approved application-level archival policy).
- Actual result, evidence and defect reference.

## 10. Completion criteria

- All identified screens, routes and models are mapped to tests or explicitly marked out of scope with rationale.
- All critical tenant, BU and role security cases pass.
- Each critical business module has UI, API and DB coverage.
- Critical business journeys have hybrid UI/API/DB/UI verification.
- Inventory, customer/supplier balances and financial ledgers reconcile.
- No critical/high defect remains unresolved.
- Existing regression suites are run and reviewed.
- No existing tenant or business data is damaged.
