# Tier 4: staff performance and commission

- Existing live schema verified by read-only queries: `staff.commission_rate`, `orders.staff_id`, and the orders/refunds relationship are present. No migration, view, stored commission, or override model added.
- `useStaffPerformance` fetches completed and partially refunded orders by original sale `created_at`, using the same local-calendar range boundaries as Reports. Queries span all locations and paginate in batches of 500.
- Each sale contributes `max(0, total - sum(refunds.total_refunded))`. Refunds have no date restriction: later refunds revise earlier-period commission. Fully refunded and voided orders are excluded, including their sales counts. Partially refunded orders count once.
- Active roster members appear even without sales. Commission is net revenue times the current flat staff rate; null rates yield zero. Display rounds to two decimal places. No payout accounting or historical rate snapshots.
- Reports and Staff share RangeTabs. Top Staff on Reports was skipped because it duplicates Staff Performance.
- Checkout, held-sale completion, refund, and void success invalidate performance queries. Mounted performance queries also refresh every 15 seconds and on mount/focus; values are derived again from source rows, never persisted as commission snapshots.

## Executed checks

- `npm run build`: passed.
- Changed-file ESLint and `git diff --check`: passed.
- `npx playwright test e2e/staff-performance.spec.ts --headed`: passed. Controlled API responses verify Rs 2000 at 5% = Rs 100; full refund reduces to Rs 50; two partial refunds reduce remaining commission to Rs 25. Also verifies null rate, inactive exclusion, void exclusion, all three date ranges, mobile overflow, and pagination past 1000 sales.
- Live Supabase read-only staff and embedded orders/refunds queries: passed.

## Live verification follow-up — 2026-09-28

Privileged access recovered through the existing authenticated Supabase CLI: npx supabase db query --linked --file <sql-file>. A read-only probe confirmed current_user = postgres. No connector installation, credential change, or schema change was needed; the earlier claim that SQL access was unavailable was incorrect.

Real browser UI against live Supabase (no mocked responses), using isolated exact-ID location/staff/item fixtures:

1. Opened shift with Rs 1000 float and staff commission rate 0.05.
2. Completed one cash sale of three Rs 100 units. Database confirmed Rs 300 cash payment and matching staff/shift attribution. Staff Performance showed one sale, Rs 300 revenue, Rs 15 commission.
3. Refunded one unit through Refunds UI as cash. Database confirmed partially_refunded status, original total Rs 300, refund Rs 100, and matching processing shift.
4. Close preview showed Rs 1000 + Rs 300 - Rs 100 = Rs 1200. Closed with counted Rs 1200. Database confirmed closed status, expected/counted Rs 1200, variance zero.
5. Navigated back to Staff without reloading. Today, Last 7 Days, and Last 30 Days each showed one sale, Rs 200 net revenue, Rs 10 commission. No browser page errors.
6. Reran the previous live SQL regression suite: two cash sales, cash/store-credit refunds, split tender, later-shift refund, void, closed-shift rejection, held original attribution/snapshot, wrong location, and no-shift checkout all passed. SQL test fixtures rolled back.

The initial browser attempt stopped before opening a shift because of an overly strict accessible-label selector. Corrected selector; complete second pass succeeded.

Artifacts in Windows TEMP: playwright-test-commission-live.cjs, commission-live-results.json, commission-live-performance.png, commission-live-fixtures.json, commission-live-seed.sql, commission-live-cleanup.sql. Prior SQL suite: shift-wiring-verification.sql.

Cleanup completed through privileged SQL: exact fixture refunds/refund items, payments, stock ledger, orders/order items, shift, item, staff and location removed. Post-cleanup verification returned remaining_fixture_rows = 0.
