# Tier 4 prompt 1: staff roster and shifts

Implemented 2026-09-27. Migration: 20260927190000_staff_shifts.sql (applied to linked Supabase).

## Scope and decisions

- /staff is now a real roster page, with name, display-only role label, optional commission rate, and active toggle. Staff moved out of Coming Soon into normal navigation.
- Commission rate is a fraction between 0 and 1 (0.05 = 5%). Stored only; no commission calculation or account/permission linkage.
- Persistent TopBar widget uses the active location. Open/close forms are inline. Location changes reset forms; externally changed shift identity invalidates an open form. Active shift refreshes every 15 seconds and on query invalidation/focus.
- Inactive staff cannot open a new shift. Deactivating someone does not prevent closing their existing shift.
- Expected cash intentionally equals opening float only. Sales/refunds are not linked. Variance is rounded counted cash minus opening float, computed in close_shift and displayed from its returned row.
- open_shift returns UUID; close_shift returns the saved shift row so the UI can show committed expected/count/variance. A useSetStaffActive hook was added for the requested toggle.
- Same-tenant foreign keys enforce staff/location ownership. Shift writes are RPC-only, with SELECT RLS for tenant/demo access; tighter than generic read/write demo policies to prevent bypassing lifecycle validation. Staff allows insert/select and active-column update. Both RPCs are SECURITY DEFINER with fixed search_path, explicit tenant checks, and anon/authenticated execute grants.
- Partial unique index enforces one open shift per tenant/location. Row locks serialize concurrent closes and coordinate opening with staff deactivation. No checkout/order/RPC changes.
- Shared TopBar now queries staff and active shifts on all app routes, including remaining roadmap pages; placeholder content itself remains static.

## Executed verification

1. Created two fixture staff through the browser, with role labels and optional 0.05 commission. Both appeared in roster. Active toggle persisted; inactive-staff open rejected.
2. Opened Main Location with first staff and Rs 2000 float through UI; TopBar displayed staff name and open state.
3. Second open at Main Location rejected with PostgreSQL 23505 from the partial unique index.
4. Opened Downtown Branch with second staff while Main remained open; switched locations and confirmed correct TopBar staff.
5. Closed Main via UI with Rs 2000. Database confirmed expected 2000, counted 2000, variance 0, closed status and timestamp. Repeated close rejected.
6. Closed Downtown via UI with Rs 1950 and notes. Database confirmed expected 2000, variance -50. UI explicitly showed short.
7. Concurrent opens with different staff at one location: exactly one success and one unique violation. Concurrent closes: exactly one success and one rejection. Negative/null/NaN opening floats and negative counted cash rejected. Direct shift update denied.
8. Rolled-back live isolation test: foreign staff/shifts invisible to anon; foreign open/close denied; foreign staff insertion denied; cross-tenant FK rejected; direct shift update denied.
9. Completed a real browser cash sale for Rs 100 with no open shift. Receipt displayed, saved order completed. Checkout logic remains independent of shift state.
10. Browser reported no page errors. Staff page checked at 1440px and 390px; no horizontal overflow. Screenshots in Windows TEMP/staff-shifts-desktop.png and staff-shifts-mobile.png.
11. npm run build (tsc -b plus Vite) and changed-file ESLint passed. Full ESLint still reports the same eight existing errors: inventory verification spec (4), AuthContext, BrandingPage, supabase.ts, main.tsx. git diff --check passed.
12. Exact-ID cleanup removed verification staff, shifts, sale, payments, test item and stock ledger rows; remaining_fixture_rows = 0. Isolation fixture transaction rolled back. Earlier interrupted selector runs were separately cleaned with zero remaining rows.

## Limits and existing debt

- Expected cash is float-only by design for this prompt; no sales/refunds, reconciliation accounting, attendance, account login, or permissions integration.
- No persisted closed-shift history UI yet; close result is shown in the current widget until dismissed/location changes. Closed rows remain in the database.
- Existing POS disables zero-stock items even when track_stock=false. Verification therefore seeded isolated append-only stock ledger entries; no production logic was changed.
- Demo anon RLS remains deliberate debt. Existing full-lint errors remain. Staff list uses the existing unpaginated query convention.
- Frontend not deployed or pushed in this feature task. Prior deployed scaffold remains until a new deployment.

Test scripts: Windows TEMP/playwright-test-staff-shifts.cjs, playwright-test-staff-checkout.cjs, staff-shifts-isolation.sql. Browser selectors were corrected for asynchronous toggle persistence and accessible select names. Live query latency required extending the no-open-shift assertion timeout.
