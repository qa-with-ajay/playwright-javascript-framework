# SaaS ERP – Requirements / UI / API / DB Traceability Matrix

This is the source-aligned initial matrix. Exact UI page paths, API route paths and DB columns must be completed during route/screen inventory. Do not mark a row fully covered until all layers have executable tests and evidence.

| Domain | UI capability to inventory | Verified API evidence | Primary DB models | Planned test IDs |
|---|---|---|---|---|
| Tenant registration | Register workspace, verify email | `POST /api/auth/register` | TenantRegistration, Tenant, TenantMembership, Company, BusinessUnit, User | SAAS-REG-* |
| Tenant login/session | Tenant-aware login, logout | NextAuth handler; tenant context helpers | User, Tenant, TenantMembership | SAAS-AUTH-* |
| Business units | BU list/selection | `GET /api/business-units` | Tenant, BusinessUnit, UserBusinessUnitRole | SAAS-ISO-* |
| User administration | User list/create/edit/activate | `GET/POST /api/admin/users`; detail route must be inventoried | User, TenantMembership, UserGroupRole, UserBusinessUnitRole, Role, AuditLog | SAAS-RBAC-* |
| Role administration | Role list/create/edit/permissions | `GET/POST /api/admin/roles`; detail route must be inventoried | Role, Permission, RolePermission, AuditLog | SAAS-RBAC-* |
| Categories | Category list/create/edit | Exact routes to inventory | Category | MD-CAT-* |
| Brands | Brand list/create/edit | Exact routes to inventory | Brand | MD-BRAND-* |
| Customers | Customer list/create/edit | Exact routes to inventory | Customer | MD-CUST-* |
| Suppliers | Supplier list/create/edit | Exact routes to inventory | Supplier | MD-SUP-* |
| Products | Product list/create/edit, opening stock | `GET/POST /api/inventory/products` | Product, ProductVariant, ProductUnitConversion, Category, Brand, AuditLog | MD-PROD-*, E2E-001 |
| Stock | Stock list, adjustments, transfers, ledger | `GET /api/inventory/stock`; mutation routes to inventory | StockLocation, StockMovement, StockLedgerEntry, StockBalance | INV-* |
| Purchase orders | PO create/edit/approve | Exact routes to inventory | PurchaseOrder, PurchaseOrderLine | PRC-001, E2E-002 |
| Purchase receipts | Receive full/partial goods | Exact routes to inventory | PurchaseReceipt, PurchaseReceiptLine, StockMovement, StockLedgerEntry, StockBalance | PRC-003..006, E2E-002 |
| Purchase returns | Return/reverse goods | Exact routes to inventory | PurchaseReturn, PurchaseReturnLine, StockMovement, StockLedgerEntry, StockBalance | PRC-007..008 |
| Sales | Create/list invoices, checkout | `GET/POST /api/sales` | Sale, SaleLine, SaleLineStockAllocation, StockMovement, StockLedgerEntry, StockBalance | SAL-*, E2E-003..004 |
| Payments | Receive/reverse payments | Payment route to inventory | Payment, JournalEntry, JournalLine, AuditLog | SAL-003..004, E2E-004 |
| Sales returns | Return/reverse sale | Exact routes to inventory | SaleReturn, SaleReturnLine, StockMovement, StockLedgerEntry | SAL-011..012 |
| Accounting periods | Period list/open/close | Exact routes to inventory | AccountingPeriod | ACC-004 |
| Chart of accounts | Account list/create/edit | Exact routes to inventory | Account | ACC-* |
| Journals | Create/post/reverse | Exact routes to inventory | JournalEntry, JournalLine, AccountingPeriod, Account | ACC-001..006 |
| Expenses | Expense create/approve/post | Exact routes to inventory | Expense, ExpenseCategory, JournalEntry, JournalLine | ACC-008 |
| Cash/bank | Cash/bank transactions | Exact routes to inventory | PaymentAccount, CashBankTransaction, Account, JournalEntry, JournalLine | ACC-009 |
| Bank reconciliation | Reconcile bank transactions | Exact routes to inventory | BankReconciliation, BankReconciliationItem | ACC-010 |
| Reports/dashboard | Dashboard and financial/operational reports | Exact routes to inventory | Relevant tenant/BU models; aggregate queries | ACC-011..014, E2E-010 |
| Audit logs | Audit activity views | Exact routes to inventory | AuditLog | SAAS-RBAC-*, E2E-* |
| Notifications | Low stock and alerts | Exact routes to inventory | LowStockNotification | INV-008 |

## Layer coverage definition

- **UI:** actual page and action identified; stable selectors and assertions designed.
- **API:** exact source route, method, permission, request schema, status and response fields verified.
- **DB:** actual table/model, tenant/BU columns, relations and read-only query assertion verified.
- **Hybrid:** UI initiates operation; API response ID is captured; DB validates the same transaction; UI reads back the result.

## Coverage states

Use only these states in future updates:
- Not inventoried
- Inventoried
- Designed
- Ready for automation
- Automated
- Executed – Pass
- Executed – Fail
- Blocked
- Skipped (with reason)

A route or model appearing in this matrix is not evidence that a test exists or passes.
