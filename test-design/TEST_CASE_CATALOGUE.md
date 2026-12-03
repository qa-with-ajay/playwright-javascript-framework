# SaaS ERP – Test Case Catalogue (Design Baseline)

Status legend: **Designed** = expected behavior and assertions defined; **Ready for automation** = exact screen, selector, route, schema fields and data preconditions have been verified. No case in this catalogue is claimed executed.

## A. SaaS tenant and authentication

| ID | Scenario | Layer | Expected result / key assertion | Priority |
|---|---|---|---|---|
| SAAS-AUTH-001 | Login to Tenant A with valid membership and role | UI + API | Session contains Tenant A ID/slug and selected role | P0 |
| SAAS-AUTH-002 | Login to Tenant B with valid membership and role | UI + API | Session contains Tenant B ID/slug and selected role | P0 |
| SAAS-AUTH-003 | Tenant A-only user attempts Tenant B login | UI + API | Authentication rejected; no tenant session created | P0 |
| SAAS-AUTH-004 | Unknown tenant slug | UI + API | No workspace login; expected not-found behavior | P1 |
| SAAS-AUTH-005 | Inactive tenant | API + DB | Login/session denied | P0 |
| SAAS-AUTH-006 | Inactive tenant membership | API + DB | Existing session no longer authorizes requests | P0 |
| SAAS-AUTH-007 | Deactivated user | API + DB | Existing session rejected | P0 |
| SAAS-AUTH-008 | Password version changes | API + DB | Old session invalidated | P1 |
| SAAS-AUTH-009 | Logout | UI + API | Session cleared; protected APIs return 401 | P1 |
| SAAS-AUTH-010 | Tamper tenant query/header/cookie | API | Tenant context cannot be overridden by client input | P0 |
| SAAS-REG-001 | Invalid password length | API | Registration returns 400 | P1 |
| SAAS-REG-002 | Invalid tenant slug | API | Registration returns 400 | P1 |
| SAAS-REG-003 | Duplicate existing tenant slug | API + DB | No second tenant provisioned; response follows verification mode | P0 |
| SAAS-REG-004 | Duplicate admin email | API + DB | No duplicate user/workspace provisioned | P0 |
| SAAS-REG-005 | Cross-origin registration | API | 403 Invalid request origin | P1 |
| SAAS-REG-006 | Verification required | API + DB | Pending registration only; expiry is 30 minutes; no active tenant yet | P1 |
| SAAS-REG-007 | Registration mail delivery failure | API | 503; no active workspace provisioned | P1 |
| SAAS-REG-008 | Successful registration without verification | API + DB | 201; tenant, company, admin, membership and initial setup provisioned consistently | P1 |

## B. Tenant and business-unit isolation

| ID | Scenario | Layer | Expected result / key assertion | Priority |
|---|---|---|---|---|
| SAAS-ISO-001 | Tenant A business-unit list | API + DB | Only active units assigned/available to Tenant A | P0 |
| SAAS-ISO-002 | Tenant B business-unit list | API + DB | Only active units assigned/available to Tenant B | P0 |
| SAAS-ISO-003 | Tenant A reads Tenant B product by ID | API + DB | No record disclosure; expected 404/403 per route contract | P0 |
| SAAS-ISO-004 | Tenant B reads Tenant A customer by ID | API + DB | No record disclosure | P0 |
| SAAS-ISO-005 | Cross-tenant invoice access | API + DB | No record disclosure | P0 |
| SAAS-ISO-006 | Cross-tenant supplier access | API + DB | No record disclosure | P0 |
| SAAS-ISO-007 | Tenant A tries to submit Tenant B BU ID | API | Rejected; no write occurs | P0 |
| SAAS-ISO-008 | BU-scoped user selects unassigned BU | UI + API | Not selectable or server rejects request | P0 |
| SAAS-ISO-009 | BU-scoped user reads assigned BU | UI + API + DB | Only authorized BU data returned | P0 |
| SAAS-ISO-010 | BU-scoped user reads another BU's stock | API + DB | No stock disclosure | P0 |
| SAAS-ISO-011 | RLS with missing tenant context | DB | Tenant-scoped rows not visible; no implicit default tenant | P0 |
| SAAS-ISO-012 | RLS with Tenant A context | DB | Tenant A rows visible; Tenant B rows invisible | P0 |
| SAAS-ISO-013 | RLS with Tenant B context | DB | Tenant B rows visible; Tenant A rows invisible | P0 |
| SAAS-ISO-014 | Concurrent requests in separate tenant contexts | API + DB | No tenant context leakage across pooled connections/transactions | P0 |

## C. Users, roles and permissions

| ID | Scenario | Layer | Expected result / key assertion | Priority |
|---|---|---|---|---|
| SAAS-RBAC-001 | Group Admin creates group-scoped user | UI + API + DB | User, membership and group role assignment created for current tenant |
| SAAS-RBAC-002 | Create Unit Manager with exactly one BU | UI + API + DB | One valid BU assignment persisted |
| SAAS-RBAC-003 | Unit Manager with zero BU | API | 400 validation error |
| SAAS-RBAC-004 | Unit Manager with multiple BUs | API | 400 validation error |
| SAAS-RBAC-005 | Group role assigned BU IDs | API | 400 validation error |
| SAAS-RBAC-006 | BU role assigned inactive/foreign BU | API | 400 validation error |
| SAAS-RBAC-007 | Duplicate user email | API + DB | 409; no duplicate user |
| SAAS-RBAC-008 | Non-admin invokes user management API | API | 403 |
| SAAS-RBAC-009 | Non-admin invokes role management API | API | 403 |
| SAAS-RBAC-010 | Modify role permissions | UI + API + DB | Only allowed permissions persist; audit entry created |
| SAAS-RBAC-011 | System role modification attempt | UI + API | Protected system role cannot be changed |
| SAAS-RBAC-012 | Last active admin deactivation | UI + API + DB | Operation rejected; at least one active admin remains |

## D. Master data

| ID | Scenario | Layer | Expected result / key assertion | Priority |
|---|---|---|---|---|
| MD-CAT-001 | Create category | UI + API + DB | Category linked to current tenant and BU |
| MD-CAT-002 | Duplicate category | UI + API + DB | Validation/conflict; no unintended duplicate |
| MD-BRAND-001 | Create brand | UI + API + DB | Brand linked to current BU |
| MD-CUST-001 | Create customer | UI + API + DB | Customer details and tenant/BU ownership correct |
| MD-CUST-002 | Duplicate customer phone/name rules | API + DB | Defined duplicate handling enforced |
| MD-SUP-001 | Create supplier | UI + API + DB | Supplier details and tenant/BU ownership correct |
| MD-PROD-001 | Create standard product | UI + API + DB | Product, generated SKU/barcode, category/brand and audit data correct |
| MD-PROD-002 | Duplicate SKU/barcode | API + DB | 409; no duplicate product |
| MD-PROD-003 | Invalid category/brand from another BU | API | 400; no product created |
| MD-PROD-004 | Create product with opening stock | UI + API + DB | Product and initial stock movement are atomic |
| MD-PROD-005 | Create MATERIAL product | UI + API + DB | Material unit and positive conversion factor enforced |
| MD-PROD-006 | Product variant create/edit | UI + API + DB | Variant belongs to correct product/BU |
| MD-PROD-007 | Product unit conversion | UI + API + DB | Conversion precision and factor applied consistently |
| MD-PROD-008 | Change base unit after stock/conversion use | API + DB | 409; persisted unit remains unchanged |
| MD-PROD-009 | Product search/filter/sort/pagination | UI + API | Results and totals match filters |
| MD-PROD-010 | Product inactive | UI + API + DB | Excluded from active selection and new sale/purchase as specified |

## E. Inventory

| ID | Scenario | Layer | Expected result / key assertion | Priority |
|---|---|---|---|---|
| INV-001 | Opening stock inward | UI + API + DB | Movement, ledger delta and balance agree |
| INV-002 | Stock adjustment inward | UI + API + DB | Positive ledger delta; correct balance |
| INV-003 | Stock adjustment outward | UI + API + DB | Negative ledger delta; no negative stock unless supported |
| INV-004 | Stock transfer | UI + API + DB | Source decrease and destination increase reconcile |
| INV-005 | Insufficient stock transfer | API + DB | Rejected; no partial movement |
| INV-006 | Stock ledger history | UI + API + DB | Ordered movements reconcile to balance |
| INV-007 | Average cost/valuation | API + DB | Valuation follows documented costing rule |
| INV-008 | Low stock threshold | UI + API + DB | Notification/indicator generated for correct BU |
| INV-009 | Concurrent stock deduction | API + DB | No overselling or lost update |
| INV-010 | Duplicate idempotency key | API + DB | Replay is safe; no duplicate movement |
| INV-011 | Cross-tenant stock lookup | API + DB | No stock disclosure |
| INV-012 | Cross-BU stock lookup | API + DB | No stock disclosure |

## F. Procurement

| ID | Scenario | Layer | Expected result / key assertion | Priority |
|---|---|---|---|---|
| PRC-001 | Create purchase order | UI + API + DB | Header/lines, supplier, BU, quantities and totals correct |
| PRC-002 | Invalid supplier/product | API + DB | Rejected; no order persisted |
| PRC-003 | Receive full quantity | UI + API + DB | Receipt, stock movement and received quantity reconcile |
| PRC-004 | Partial receipt | UI + API + DB | Remaining open quantity correct |
| PRC-005 | Over-receipt | API + DB | Rejected or controlled by documented rule |
| PRC-006 | Supplier invoice/tax calculation | UI + API + DB | Header totals equal line totals/taxes |
| PRC-007 | Purchase return | UI + API + DB | Return movement reduces stock and links to receipt |
| PRC-008 | Reverse purchase return | UI + API + DB | Reversal movement restores stock exactly once |
| PRC-009 | Supplier payment | UI + API + DB | Payment, allocations and payable ledger reconcile |
| PRC-010 | Duplicate submission/idempotency | API + DB | No duplicate order, receipt or movement |

## G. Sales and receivables

| ID | Scenario | Layer | Expected result / key assertion | Priority |
|---|---|---|---|---|
| SAL-001 | Cash sale with full payment | UI + API + DB | Sale, lines, stock movement, payment and journals linked |
| SAL-002 | Credit sale | UI + API + DB | Sale posted; customer balance due correct |
| SAL-003 | Partial payment | UI + API + DB | Payment amount and outstanding balance correct |
| SAL-004 | Complete remaining payment | UI + API + DB | Invoice settled; payment and journals reconcile |
| SAL-005 | Insufficient stock | UI + API + DB | 409; no sale/payment/journal/stock side effects |
| SAL-006 | Invalid product/customer/location | API + DB | Request rejected; no transaction |
| SAL-007 | Tax inclusive/exclusive calculations | UI + API + DB | Subtotal, tax and total match configured rule |
| SAL-008 | Discount calculations | UI + API + DB | Discount and tax base are correct |
| SAL-009 | Duplicate idempotency replay | API + DB | Same sale ID; no duplicate invoice, movement or journal |
| SAL-010 | Reuse idempotency key with different payload | API + DB | 409 conflict |
| SAL-011 | Sale return | UI + API + DB | Return, stock-in and credit/refund accounting reconcile |
| SAL-012 | Reverse sale return | UI + API + DB | Reversal restores correct stock/accounting once |
| SAL-013 | Cross-tenant sale lookup | API + DB | No invoice disclosure |
| SAL-014 | Cross-BU sale lookup | API + DB | No invoice disclosure |

## H. Accounting and finance

| ID | Scenario | Layer | Expected result / key assertion | Priority |
|---|---|---|---|---|
| ACC-001 | Create draft journal | UI + API + DB | Header and lines persist as draft |
| ACC-002 | Post balanced journal | UI + API + DB | Posted status, poster/time and balanced debit/credit |
| ACC-003 | Post unbalanced journal | API + DB | Rejected; remains unposted |
| ACC-004 | Post into closed period | API + DB | Rejected |
| ACC-005 | Reverse posted journal | UI + API + DB | Reversal entry linked and balanced |
| ACC-006 | Sales source journal | Hybrid + DB | Journal source references sale; debit/credit correct |
| ACC-007 | Purchase/payment source journal | Hybrid + DB | Source and accounting entries reconcile |
| ACC-008 | Expense entry | UI + API + DB | Expense and journal linkage correct |
| ACC-009 | Cash/bank transaction | UI + API + DB | Transaction and account balance reconcile |
| ACC-010 | Bank reconciliation | UI + API + DB | Matched/unmatched items and reconciliation status correct |
| ACC-011 | Trial balance | UI + API + DB | Debit/credit totals agree with posted journal lines |
| ACC-012 | Profit and loss | UI + API + DB | Income/expense totals agree with account movements |
| ACC-013 | Balance sheet | UI + API + DB | Assets = liabilities + equity under configured accounting rules |
| ACC-014 | Cross-tenant financial report | API + DB | No cross-tenant aggregation |

## I. Cross-module and regression

| ID | Scenario | Layer | Expected result | Priority |
|---|---|---|---|---|
| E2E-001 | Product + opening stock | UI → API → DB → UI | Product and initial stock are atomically persisted |
| E2E-002 | Purchase order → receipt → stock | UI → API → DB → UI | Received quantity appears in location stock |
| E2E-003 | Sale → stock deduction → journal | UI → API → DB → UI | Stock, invoice and accounting all reconcile |
| E2E-004 | Sale → partial payment → final payment | UI → API → DB → UI | Balance due reaches zero; journals balance |
| E2E-005 | Purchase → supplier payment | UI → API → DB → UI | Supplier payable and cash/bank reflect payment |
| E2E-006 | Sale return → stock and credit | UI → API → DB → UI | Returned stock and customer credit reconcile |
| E2E-007 | Transfer → sale from destination | UI → API → DB → UI | Destination stock supports sale; source stock unchanged by sale |
| E2E-008 | Same workflow in both tenants | UI → API → DB → UI | Data remains tenant-isolated |
| E2E-009 | Role-restricted workflow | UI + API + DB | UI and API enforce same permissions |
| E2E-010 | Dashboard/report after transactions | UI + API + DB | Aggregate values reconcile to underlying records |

## Test execution status

All cases above are design candidates. Exact selectors, request payloads, response contracts, route paths and database assertions must be confirmed against source/UI before implementation. Existing automation coverage must be mapped to these IDs to avoid duplicating tests.
