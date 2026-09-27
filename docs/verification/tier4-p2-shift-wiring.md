# Tier 4 prompt 2: shift checkout wiring and reconciliation

Migration `20260927200000_shift_wiring.sql` applied to linked Supabase on 2026-09-27. Frontend verified locally against live Supabase; not pushed/deployed in this task.

## Implementation and explicit schema adjustment

`orders.staff_id` already existed and referenced `user_profiles`. It was renamed to `legacy_user_profile_id`, preserving historical values and that foreign key. New nullable `staff_id` references the roster. Orders/refunds gained nullable `shift_id`, with tenant-composite foreign keys and indexes.

New sale/hold parameters default to null, preserving existing callers. Roster staff is validated as active and same-tenant. Supplied shifts must be open and belong to the same tenant/location. Refunds and voids use the processing shift, independently of the original sale. Their order rows are locked to serialize concurrent refund/void processing; shift rows are locked to coordinate writes with closing.

TopBar has a per-location cashier selection, defaulting to the open shift's staff. The explicit Unassigned option is supported. New checkout and hold hooks refresh the current shift before submitting; query failures are surfaced rather than silently dropping attribution. Payment panel shows cashier/shift information. Refund/void hooks also refresh the selected location's current shift, and the server rejects mismatched order locations. Held completion never changes original attribution.

## Exact reconciliation rule

`expected_cash = opening_float + cash_sales - cash_refunds`.

- Cash sales: SUM(payments.amount), joined to orders by order ID AND tenant ID, filtered by orders.shift_id and payments.method = 'cash'. Payment rows remain included after refund/void; corresponding cash refunds are subtracted separately. Card, other, and gift-card tender do not count.
- Cash refunds: SUM(refunds.total_refunded) for the processing shift, excluding any refund with a gift_card_ledger entry matching **ledger.tenant_id = refunds.tenant_id AND ledger.reference_id = refunds.id AND ledger.reason_type = 'refund_credit'**.
- Confirmed from the existing refund RPC and a live test: refund_credit.reference_id stores the newly inserted **refund ID**, not order ID or gift-card ID. NOT EXISTS avoids multiplication from ledger joins.
- Shared quote_shift_close returns the breakdown and variance. close_shift locks the shift and calls that same function again before saving, so preview math is not duplicated in React. Preview refreshes every five seconds while open and after relevant mutations.

## Held-order timing limitation

As explicitly requested, a held order resumed after its original shift closes retains that old shift/staff. The saved closed expected_cash/counted_cash/variance remains the closing-time snapshot. A later dynamic quote of that old shift includes the late payment, while the new shift excludes it. This means late receipts are not reconciled against the newly opened drawer under this attribution rule. UI states that closed snapshots are not revised; no reassignment or separate settlement-shift model was introduced.

## Executed verification checklist

1. Live SQL: float 1000 + cash sales 200 and 150 => expected 1350, counted 1350, variance 0; preview and saved result match.
2. Live SQL: float 1000 + cash sale 300 - cash refund 100 => expected 1200, variance 0.
3. Live SQL: same sale and 100 store-credit refund => expected 1300. Verified refund_credit ledger reference is refund ID; cash-refunds sum is zero.
4. Live SQL: sale 300 with 150 cash + 150 card => expected 1150. Only cash included.
5. Live SQL: sale with a closed shift rejected. Wrong-location hold rejected. Shared validator covers sale/hold/refund/void.
6. Live SQL: held order attached to shift A; close A, open B, resume => original staff and shift A retained. B has zero cash sales from that order; A's saved close snapshot stays unchanged.
7. Live SQL and browser: checkout with shift_id null succeeds normally.
8. Live SQL: refund processed in later shift attributed/deducted there; void records shift and offsets cash sale correctly.
9. Live browser: selected cashier B while shift belonged to staff A; completed order persisted B and the active shift. Refund and void screens persisted processing shift. Close form displayed 1000 + 400 - 200 = 1200 and variance 0; saved close result matched. No browser page errors.
10. Build (tsc -b + Vite), scoped ESLint, and git diff --check passed. Full lint still has the same eight pre-existing errors in inventory-verification.spec.ts (4), AuthContext, BrandingPage, supabase.ts, main.tsx.
11. SQL scenarios were rolled back, including store-credit/loyalty/stock fixtures. Browser fixtures deleted by exact IDs (refunds/items, payments, stock ledger, orders/items, shifts, staff). Cleanup query returned zero remaining fixture rows.

Screenshot: Windows TEMP/shift-wiring-breakdown.png. Reusable checks: Windows TEMP/shift-wiring-verification.sql and playwright-test-wiring.cjs.

## Known limitations

- Per requested formula, all non-store-credit refunds count as cash outflow. The existing refund schema does not distinguish cash refunds from card reversals; no additional refund-tender model was invented.
- Existing variant-unaware refund/void stock handling, refund tax/order-discount allocation, and absent loyalty reversal remain unchanged.
- No real auth/permission enforcement, offline support, or attendance integration added. Cashier selection is session UI state and resets on reload.
- Initial migration application encountered a delimiter typo and rolled back atomically; corrected before successful recording. One retry hit a connection timeout. No already-applied migration was edited.
