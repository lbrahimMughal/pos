# Loyalty verification

Verified 2026-09-24 using local Vite frontend against the linked live Supabase project. Migration 20260924090000_loyalty.sql passed a rolled-back SQL preflight, then was applied through supabase db push. Frontend was not deployed to Vercel during this task.

## Rules implemented

- Demo defaults: loyalty_earn_rate = 0.01 (one point per Rs 100); loyalty_redeem_value = 1 (Rs 1 per point). Existing configured values are preserved by the migration; absent settings use these defaults.
- Earn floor(final payable total * earn rate), after manual and loyalty discounts, including tax. Shared compute_order_totals delegates loyalty math to compute_loyalty_totals, which also calculates earning for completion of stored held orders.
- Both manual and loyalty discounts persist together in orders.discount. UI/receipt show their components separately.
- Customer row is locked before checkout balance validation. Ledger is authoritative; a trigger derives the cache from ledger sum inside the same transaction. Client roles cannot write the cache or insert/update/delete ledger entries.
- Redemption posts before earning, as two rows. A zero-earned sale with a customer records an earned row of zero. Walk-ins create no loyalty rows.
- Receipt points come from committed ledger records, not a client-side estimate.
- Holding does not reserve/redeem/earn points. Held completion earns once against its stored final total and current earn rate. Redemption is available only for new sales; UI blocks holding a cart while redemption is selected and explains why.
- Refunds, voids, and held cancellation retain existing behavior; no automatic loyalty reversal in this phase. Retaining earned points after refunds is known business debt. Partial refunds and spent-point clawbacks need separate rules.

## Executed checklist

1. PASS: Created isolated customer/item fixtures; completed Rs 1,000 sale through UI; earned 10 points, one earned ledger row, cache matched ledger sum, receipt showed earned 10/redeemed 0.
2. PASS: Second UI sale combined Rs 10 manual discount and five points (Rs 5). Quote and stored total both Rs 985, stored discount Rs 15. Earned nine points on post-discount Rs 985; separate -5 redeemed and +9 earned entries; balance 14. Receipt verified.
3. PASS: Backend rejected above-balance redemption, no-customer redemption, negative points, and mismatched payment. Failed attempts did not change ledger or cache. Quote rejected above-balance points.
4. PASS: Walk-in UI had no redemption input. Completed walk-in order had no ledger entries; receipt showed zero earned/redeemed.
5. PASS: Hold, page reload, resume, and completion preserved customer; no early points, exactly one earned entry at completion. Second completion attempt rejected. Held cancellation did not change points.
6. PASS: Existing full refund and void RPCs succeeded. Points and ledger intentionally unchanged.
7. PASS: Anon direct cache update and ledger insert/update/delete attempts denied. Cache still matched ledger.
8. PASS: Two simultaneous full-balance redemption calls produced exactly one successful sale and one rejection. Cache matched remaining ledger balance. This also exercised a fully covered, zero-payment sale.
9. PASS: Customer detail showed fresh balance, dated ledger entries, and working links to corresponding order history. 390px mobile layout had no horizontal overflow. No browser page exceptions.
10. PASS: Exact-ID cleanup removed fixture ledger/customer/item/order/refund/payment/stock records; query reported zero remaining fixture rows. Separate tenant-isolation fixture transaction was rolled back.
11. PASS: Foreign tenant ledger hidden from anon; foreign customer and foreign tenant quotes rejected. Privileged adjustment entry derived cache correctly; transaction rolled back. Live audit found zero cache/ledger mismatches.
12. PASS: Production build. Scoped ESLint reports zero errors, with one existing barcode-hook dependency warning. git diff --check passes.
13. EXISTING FAILURE: Full ESLint reports eight errors and one warning: four any errors in e2e/inventory-verification.spec.ts; refresh errors in AuthContext.tsx and main.tsx; effect error in BrandingPage.tsx; any error in lib/supabase.ts; barcode-hook dependency warning in PosPage.tsx. The two previous POS effect errors disappeared when stale quote state was removed for safe redemption quoting.

## Remaining limitations

Demo auth/TEMP_DEMO access remains deliberate debt. Refund/void loyalty reversal, held-order redemption, and paginated customer/ledger history are not implemented. Variant-unaware refunds/purchasing/transfers remain unchanged. Database row locking prevents balance overspending but does not add general checkout request idempotency.
