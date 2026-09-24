# Customer-tier pricing verification

Verified 2026-09-24: local Vite frontend against linked live Supabase. Migration 20260924100000_pricing_tiers.sql passed a rolled-back SQL preflight and was applied using supabase db push. Frontend has not been deployed to Vercel in this task.

## Implemented behavior and explicit choices

- Administration lives at /pricing-tiers, linked from /customers through Manage pricing tiers. Supports tier creation and per-item override creation, replacement, editing, and removal. Customer create/edit forms include Standard/none and tenant tiers.
- Pricing order: database catalog price plus variant delta; tier override; manual line discount; line tax; ordinary order discount and loyalty redemption; loyalty earning on final payable total. Tier pricing comes first so a manual line discount stacks with it instead of replacing it.
- Percentage overrides apply to variant-inclusive normal price and round effective unit price to two decimals. Fixed overrides replace the entire unit price, including variant delta. Missing override or no tier uses normal catalog price.
- Catalog prices are authoritative. Incoming cart unit_price no longer overrides catalog price, preventing stale customer prices or caller-supplied values from leaking into base pricing.
- compute_order_totals remains the source of tier/discount/tax math. Quotes return effective unit price, list price, tier metadata, and line totals. Sale and hold RPCs persist these exact computed lines instead of separately recalculating unit prices. No new sale RPC parameter.
- POS cards, variant picker, cart lines and receipts expose effective price and tier explanation. Cards obtain prices from the server quote path; React contains no tier-discount formula.
- Held order prices and tier labels are snapshots in existing order_items.modifiers.pricing. Resume keeps those snapshots after customer or override changes. Held cart edits are disabled because resume completes the stored order rather than saving cart changes.
- pricing_tier_overrides includes tenant_id in addition to requested fields, following the project-wide convention. Composite foreign keys prevent cross-tenant tier assignment and cross-tenant item/tier overrides. New column grants preserve loyalty-cache write protection.

## Executed checklist

1. PASS: Created Wholesale through the admin UI. Set one item to 20% off and a second to fixed Rs 450; third had no override. Assigned fixture customer through Edit Customer.
2. PASS: Rs 1,000 / Rs 600 / Rs 200 catalog items quoted and saved as Rs 800 / Rs 450 / Rs 200. Tier labels and effective prices appeared on item cards, cart, and receipt.
3. PASS: Added Rs 50 manual line discount to the first item. Net lines totaled Rs 1,400; fixture category tax of 10% produced Rs 140. Both quote and create_sale_order totaled Rs 1,540. Persisted order_items prices and metadata matched quote.
4. PASS: Combined the same tier/cart with Rs 20 order discount and five loyalty points. Final total Rs 1,515; earned 15 points from that total, with separate redeemed -5 and earned +15 rows. Receipt displayed the committed points.
5. PASS: Walk-in sale used Rs 1,000 / Rs 600 / Rs 200 and totaled Rs 1,980 including tax; no loyalty entries. Direct quotes with deliberately stale unit_price=1 still used catalog prices.
6. PASS: Held order stored Rs 1,595 without the manual line discount. Changed percentage override from 20% to 10% after holding; resumed cart still showed original Rs 800 / 20% label, saved total remained Rs 1,595, edits were disabled, and completion earned points once on saved total.
7. PASS: Refund of first item's saved line returned Rs 750 net (tier Rs 800 less manual Rs 50), using existing refund behavior. Void succeeded. Held cancellation succeeded. No refund/void SQL changed.
8. PASS: Variant with +Rs 100 used (1000 + 100) less 10% = Rs 990. Fixed-price item with +Rs 50 still cost Rs 450. Variant picker, cart and saved variant lines agreed.
9. PASS: Editing an override upserted one row rather than duplicating it. Duplicate direct insert, percentage over 100, and negative fixed price were rejected. Removing override restored normal price. Standard/none assignment restored catalog pricing.
10. PASS: Admin page at 390px had no horizontal overflow. Successful browser run had no page exceptions.
11. PASS: Separate live SQL transaction confirmed foreign tiers/overrides were hidden; foreign-tier customer assignment, foreign-tier overrides, and foreign-item overrides failed. Loyalty cache remained non-writable by anon. All isolation fixtures rolled back.
12. PASS: Exact-ID cleanup performed for both browser runs. Removed customers, tiers, overrides, orders, refunds, payments, stock/loyalty entries, variants, catalog items, category and tax fixtures; zero remaining fixture rows verified.
13. PASS: Production build; scoped ESLint for customer and POS features plus routes; git diff --check.
14. EXISTING FAILURE: Full lint has eight errors, zero warnings: four any errors in e2e/inventory-verification.spec.ts; refresh errors in AuthContext.tsx and main.tsx; effect error in BrandingPage.tsx; any error in lib/supabase.ts. POS callback warning removed while ensuring scanner sees current pricing/held state.

## Remaining debt

Real authentication/admin-role enforcement is still absent; TEMP_DEMO access is intentionally retained. Existing refund/void loyalty reversal and held-order loyalty redemption remain unimplemented. Refunds, purchasing and transfers remain variant-unaware; refund/void regression used base items. Refund tax/order-discount allocation follows existing behavior and was not expanded. Customer/catalog/history queries still use ordinary Supabase result limits. Tier rename/deletion and bulk pricing import are not included.
