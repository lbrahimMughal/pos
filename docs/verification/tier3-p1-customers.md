# Customer foundation verification

Verified 2026-09-23 with local Vite frontend and the linked live Supabase project. Frontend has not been deployed to Vercel in this task.

## Executed checklist

1. PASS: Created customer through /customers; found by name and phone.
2. PASS: Completed sale through POS picker; queried orders.customer_id and confirmed selected customer.
3. PASS: Opened customer detail and found exact completed order ID. Checked 390px mobile layout without horizontal overflow.
4. PASS: Completed walk-in sale after linked sale; customer_id was null.
5. PASS: Created customer inline, held order, reloaded page, resumed and completed same order; customer link survived every step.
6. PASS: Refunded linked sale; status became refunded and customer link remained. Voided walk-in sale; status became voided.
7. PASS: Legacy create_sale_order and hold_order calls omitting p_customer_id still work. Cancelled legacy held fixture.
8. PASS: Invalid customer IDs rejected by both RPCs. Foreign tenant calls, foreign customer insertion, and blank names rejected.
9. PASS: Separate live SQL transaction created foreign-tenant fixture. Anon could not read it; both RPCs rejected it; composite FK rejected direct cross-tenant order link. Transaction rolled back fixtures.
10. PASS: Isolated customer, order, refund, payment, item and ledger fixtures removed; customer/order/ledger absence checked. An interrupted browser run was explicitly cleaned before final successful run.
11. PASS: Production build and targeted ESLint for customer files, POS/refund hooks, TopBar, routes. No browser page exceptions in successful run.
12. EXISTING FAILURE: Full ESLint reports 10 errors and 1 warning: e2e/inventory-verification.spec.ts (4 any errors), AuthContext.tsx (1 refresh error), BrandingPage.tsx (1 effect error), PosPage.tsx (2 effect errors, 1 dependency warning), lib/supabase.ts (1 any error), main.tsx (1 refresh error). Existing code observed before this feature contains these patterns.

## Scope and implementation choices

- Customer selection on resumed held orders is read-only. Resume completes stored order in place; changing its customer is outside this task.
- Added nonblank name check and composite tenant/customer FK beyond the basic requested schema to prevent invalid names and cross-tenant links.
- Totals helper, quote pricing, stock ledger semantics, and refund/void SQL unchanged.
- New customer TEMP_DEMO policy is explicitly requested temporary debt. Real authentication and full RPC security hardening remain outstanding.
- Purchase orders, transfers, and refunds remain variant-unaware; regression used isolated base-item fixtures.
- Customers and history currently use ordinary Supabase result limits; pagination remains future work for larger datasets.

## Migration deployment

Applied 20260923180000_customers.sql through supabase db push. Initial generated SQL delimiter error caused partial schema application before migration recording. Restored original RPCs and rolled back empty partial schema with a data-presence guard. Corrected unapplied file and added explicit transaction. A subsequent connection drop rolled back safely; retry succeeded. No previously recorded migration was edited.
