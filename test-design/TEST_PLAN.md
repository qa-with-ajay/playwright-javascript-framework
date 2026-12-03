# SaaS ERP – Master Test Strategy and Test Plan

**Application:** KB ERP SaaS  
**Application branch:** `feature/saas`  
**Automation repository:** `playwright-javascript-framework`  
**Automation branch:** `feature/saas-test-suites`  
**Environment:** Local development – `http://localhost:3000/`  
**Database:** PostgreSQL  
**Automation:** Playwright JavaScript

---

## 1. Testing objectives

Verify the complete SaaS ERP application across:

- Functional UI testing
- API testing
- Database verification
- UI + API + DB hybrid testing
- Tenant isolation and SaaS security
- Role-based access control
- Business workflow integration
- Regression testing
- Error handling and data integrity
- Performance and reliability

The application must behave like a genuine multi-tenant SaaS ERP, not merely an existing ERP with tenant login added.

## 2. Test coverage layers

| Layer | What we verify |
|---|---|
| UI | Screens, forms, navigation, validation, workflows, displayed values |
| API | HTTP status, payload, authentication, authorization, business rules |
| Database | Records, relationships, tenant IDs, business-unit IDs, balances, audit data |
| Hybrid | UI operation followed by API and independent DB verification |
| Security | Tenant isolation, RBAC, RLS, session validation |
| Regression | Existing ERP functionality remains intact |

Every major business operation should have at least one hybrid test.

## 3. Application module coverage

### A. SaaS platform and administration

| Module | Main testing scope |
|---|---|
| Tenant registration | Workspace registration, duplicate slug, validation |
| Tenant management | Active/inactive tenants, tenant configuration |
| Authentication | Login, logout, invalid credentials, sessions |
| Tenant context | Correct tenant resolution and switching restrictions |
| User management | Create, update, activate, deactivate users |
| Role management | Create roles, permissions, assign roles |
| Business-unit management | Create and manage business units |
| Branch management | Branch creation and business-unit association |
| Group administration | Group-wide access and restrictions |
| Audit logs | User activity, administrative changes |

### B. Master data

| Module | Main testing scope |
|---|---|
| Categories | Create, edit, deactivate, hierarchy |
| Products | SKU, barcode, pricing, units, categories |
| Product variants | Attributes and variants, where supported |
| Units of measurement | Unit creation and conversion |
| Customers | Customer profiles, addresses, credit information |
| Suppliers | Supplier profiles and payment information |
| Tax configuration | Tax rates and calculations |
| Warehouses / locations | Stock locations and assignments |
| Financial masters | Accounts, payment methods, configuration |

### C. Procurement

| Module | Main testing scope |
|---|---|
| Purchase requisition | Create, submit, approve |
| Purchase orders | Create, edit, approve |
| Goods receipt | Receive ordered goods |
| Purchase invoices | Supplier invoice entry |
| Purchase returns | Return stock to supplier |
| Supplier payments | Payment and outstanding balance |
| Procurement reporting | Purchase history and supplier balances |

### D. Inventory

| Module | Main testing scope |
|---|---|
| Stock overview | Available, reserved, and on-hand stock |
| Stock adjustments | Increase, decrease, adjustment reasons |
| Stock transfers | Warehouse/branch transfers |
| Stock movements | Inward and outward transactions |
| Stock valuation | Valuation and cost calculations |
| Reorder management | Reorder levels and low-stock alerts |
| Inventory ledger | Complete movement history |
| Opening stock | Initial stock and valuation |

### E. Sales

| Module | Main testing scope |
|---|---|
| Quotations | Create, edit, convert |
| Sales orders | Create and process |
| Invoices | Create invoices and calculate taxes |
| Cash sales | Immediate payment |
| Credit sales | Outstanding customer balance |
| Partial payments | Multiple payment transactions |
| Sales returns | Return and stock adjustment |
| Discounts | Item-level and invoice-level discounts |
| Customer ledger | Receivables and transactions |

### F. Accounting and finance

| Module | Main testing scope |
|---|---|
| Chart of accounts | Account setup and hierarchy |
| Journal entries | Create, validate, post |
| General ledger | Debit and credit movements |
| Accounts receivable | Customer outstanding |
| Accounts payable | Supplier outstanding |
| Cash and bank | Receipts, payments, balances |
| Payment vouchers | Payment recording |
| Receipt vouchers | Receipt recording |
| Financial periods | Period management and closing |
| Trial balance | Debit/credit balance verification |
| Profit and loss | Income and expense calculations |
| Balance sheet | Assets, liabilities and equity |

### G. Other ERP functionality

Inspect the repository and existing navigation/API structure to identify every additional module, including reports, dashboards, settings and integrations. No existing module should be excluded simply because it is not listed above.

## 4. Hybrid UI + API + Database scenarios

These are the most important tests in the suite.

### Scenario 1: Product creation

1. Login to Tenant A.
2. Navigate to product management.
3. Create a product using the UI.
4. Capture the generated product ID and API response.
5. Query the database using the product ID.
6. Verify:
   - Product name
   - SKU and barcode
   - Category and unit relationships
   - Tenant ID
   - Business-unit association
   - Active status
7. Search for the product in the UI and verify the saved values.

### Scenario 2: Purchase-to-stock workflow

1. Create a supplier through the UI.
2. Create a purchase order.
3. Approve the purchase order.
4. Receive goods through the UI.
5. Capture the receipt and purchase transaction IDs.
6. Verify API responses.
7. Query the database and verify:
   - Purchase order and line items
   - Goods receipt and received quantities
   - Stock movement records
   - Product stock balance
   - Supplier relationship
   - Tenant and business-unit ownership
8. Verify the updated stock in the inventory UI.

### Scenario 3: Sales-to-accounting workflow

1. Create a customer.
2. Create a product with available stock.
3. Create a sales invoice through the UI.
4. Add products and quantities.
5. Apply taxes and discounts.
6. Submit or post the invoice.
7. Capture invoice ID and API response.
8. Verify database records:
   - Invoice header
   - Invoice lines
   - Tax and discount calculations
   - Stock movement
   - Customer ledger
   - Accounting journal entries
   - Debit and credit totals
9. Verify invoice and customer balance in the UI.

### Scenario 4: Partial payment

1. Create a credit sale.
2. Record a partial customer payment through the UI.
3. Verify payment API response.
4. Verify payment transaction and allocations in the DB.
5. Verify customer outstanding balance.
6. Record the remaining payment.
7. Verify invoice settlement and accounting entries.

### Scenario 5: Purchase return

1. Complete a purchase receipt.
2. Create a purchase return.
3. Verify returned quantity and stock reduction.
4. Verify supplier outstanding adjustment.
5. Verify corresponding accounting entries.
6. Confirm the updated stock and supplier ledger in the UI.

### Scenario 6: Stock transfer

1. Select source and destination locations.
2. Create a stock transfer.
3. Complete the transfer.
4. Verify stock reduction at source.
5. Verify stock increase at destination.
6. Verify both movement records and transfer references in the database.
7. Confirm both location balances in the UI.

### Scenario 7: Role and permission enforcement

1. Login as Group Admin.
2. Create a restricted user through the UI.
3. Assign a role and business-unit scope.
4. Login using the restricted user in a separate browser context.
5. Verify permitted screens and actions.
6. Call restricted APIs directly.
7. Verify access is denied server-side.
8. Verify the database contains the correct role assignment and scope.

## 5. API test strategy

For every module, test:

- Successful GET, POST, PUT/PATCH and DELETE operations where supported.
- Request schema validation.
- Required and optional fields.
- Invalid IDs.
- Duplicate records.
- Invalid relationships.
- Unauthorized requests.
- Forbidden role access.
- Cross-tenant requests.
- Cross-business-unit access.
- Pagination, sorting and filtering.
- Correct error response structures.
- Idempotency and duplicate submission behavior where applicable.
- Business-rule enforcement.

API tests should verify both successful and unsuccessful operations.

## 6. Database verification strategy

Database verification must use the actual Prisma schema and migrations as the source of truth.

For each business operation, verify:

1. Correct record creation.
2. Correct record update.
3. Correct tenant ownership.
4. Correct business-unit and branch association.
5. Correct foreign-key relationships.
6. Correct transaction status.
7. Correct quantity and monetary calculations.
8. Correct audit trail.
9. Correct ledger and stock movement records.
10. No unintended duplicate records.

### Financial integrity checks

- Total debits equal total credits for posted balanced journal entries.
- Invoice totals reconcile with their line items, discounts and taxes.
- Payments reconcile with allocations and outstanding balances.
- Purchase receipt quantities reconcile with inventory movements.
- Sales quantities reconcile with stock deductions.
- Returns reverse the appropriate quantities and values.

### Database safety

- Use a dedicated QA database and test tenants.
- Keep automated DB verification read-only.
- Never directly modify or delete existing business records from test scripts.
- Use synthetic test records and unique test references.
- Do not weaken the existing database allowlist or read-only DB helper.
- Inspect the actual schema before implementing SQL assertions.

## 7. SaaS tenant isolation

Test with at least two tenants:

- Tenant A: `test-company-one`
- Tenant B: `kba`

Verify:

- Tenant A cannot read Tenant B's products.
- Tenant B cannot read Tenant A's customers.
- Tenant A cannot access Tenant B's invoices.
- Tenant A cannot access Tenant B's suppliers.
- Cross-tenant API requests are rejected.
- Database RLS prevents unauthorized access.
- Business-unit restrictions are enforced.
- User memberships are checked during session validation.
- Disabled users and memberships lose access.
- Tenant identity cannot be changed by manipulating request parameters.
- Reports and dashboard totals are tenant-scoped.

Repeat important security tests using multiple roles, not just Group Admin.

## 8. UI test strategy

For every module:

- Page loading and navigation.
- List, search, filters and pagination.
- Create and edit forms.
- Required-field validation.
- Invalid input validation.
- Dropdown and autocomplete behavior.
- Confirmation dialogs.
- Save and cancel operations.
- Duplicate submission prevention.
- Loading indicators.
- Error and success messages.
- Responsive layout and usability.
- Data persistence after refresh.
- Role-based visibility and access.

## 9. Test data strategy

Use deterministic, uniquely identifiable test records.

Example naming convention:

- Product: `PW-SKU-{unique-reference}`
- Customer: `PW-CUSTOMER-{unique-reference}`
- Supplier: `PW-SUPPLIER-{unique-reference}`
- Purchase order: `PW-PO-{unique-reference}`
- Sales invoice: `PW-SALE-{unique-reference}`

Each test should capture generated IDs and use them for API and DB verification.

Do not depend on randomly selected existing business records when a controlled synthetic record can be created.

## 10. Execution phases

| Phase | Scope | Priority |
|---|---|---|
| 0 | Framework and environment validation | Critical |
| 1 | Tenant authentication and sessions | Critical |
| 2 | Tenant isolation and RLS | Critical |
| 3 | Users, roles and permissions | Critical |
| 4 | Master data | High |
| 5 | Procurement | High |
| 6 | Inventory | High |
| 7 | Sales | High |
| 8 | Accounting and finance | Critical |
| 9 | End-to-end hybrid workflows | Critical |
| 10 | Reports, dashboards and remaining modules | High |
| 11 | Regression and performance | High |

## 11. Automation structure

Keep the existing Playwright framework and its separate repository.

Suggested organization:

- `tests/erp/saas/`
- `tests/erp/master-data/`
- `tests/erp/procurement/`
- `tests/erp/inventory/`
- `tests/erp/sales/`
- `tests/erp/accounting/`
- `tests/erp/financial-operations/`
- `tests/erp/hybrid/`
- `tests/erp/security/`

Use shared fixtures and helpers for:

- Tenant login
- Role-based sessions
- API clients
- Database read-only verification
- Test data generation
- Transaction reference capture
- Assertions and reporting

Each test should have a unique test ID and meaningful Allure reporting.

## 12. Exit criteria

We should not declare the SaaS ERP production-ready until:

- All critical authentication and tenant-isolation tests pass.
- Every active module has UI, API and database coverage.
- Critical business workflows pass end-to-end hybrid tests.
- Financial calculations and ledger integrity are verified.
- Role and permission enforcement is verified at the API layer.
- No critical or high-severity defects remain unresolved.
- Existing ERP regression tests pass.
- No existing tenant or business data has been damaged.
- Test results and execution evidence are documented.

**Important:** A test marked skipped is not a passing test. All skips must be reviewed and explained.
