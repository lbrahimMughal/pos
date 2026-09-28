# Tier 9 prompt 1: restore Supabase Auth

Implemented and migration applied to linked Supabase on 2026-09-28. Frontend verified locally against live Supabase; not deployed or pushed.

## Changes

- Reused ProtectedRoute around AppLayout. Every requested route redirects signed-out users to /login; the same guard also covers pricing tiers and roadmap pages inside that layout.
- Existing login form supports signup, email-confirmation feedback, errors, and redirect to /pos after successful authentication. Existing sessions restore through Supabase's INITIAL_SESSION event. TopBar offers sign out and displays failures.
- Query cache clears on identity changes, including logout. Session refresh does not discard the cache. No DEMO_TENANT_ID query filters were changed.
- Migration 20260928010000_restore_auth.sql adds an auth.users AFTER INSERT trigger creating a demo-tenant cashier profile. The existing role column already has NOT NULL DEFAULT 'cashier', so making roles nullable or adding a client profile-insert policy was unnecessary. Trigger values ignore user-provided role/tenant metadata; the SECURITY DEFINER function uses an empty search_path and explicitly qualified table.
- staff.user_profile_id is nullable, references user_profiles(id), and becomes null if the linked profile is deleted. Staff can remain independent of login accounts. No automatic cashier selection, linking UI, role enforcement, tenant-selection workflow, or TEMP_DEMO policy changes.

## Executed verification

1. Live schema preflight: cashier role default already present; no signup triggers; no auth users missing profiles. Migration dry-run identified only this migration, then application succeeded.
2. Browser test e2e/auth.spec.ts: unauthenticated direct visits to all ten requested routes plus /pricing-tiers redirect to /login and never render the app's location controls. Signup form is reachable.
3. Public signup UI reached Supabase. Reserved example.com addresses were rejected; the example.org attempt returned over_email_send_rate_limit. Global email settings were not modified. Public email-delivery/confirmation signup was therefore not completed.
4. With explicit user approval, used the existing CLI-authenticated project's service-role key only in process memory to create a confirmed disposable Auth account. No service key was printed, saved, or added to the frontend. This exercised the actual auth.users trigger: profile had DEMO_TENANT_ID and cashier role despite owner/foreign-tenant user metadata. Optional staff link was verified.
5. Real browser password login redirected to /pos. Reload preserved the session. Authenticated demo-tenant profile/catalog/staff/order/refund/shift queries succeeded.
6. Real UI: opened shift with Rs 1000 float; completed Rs 300 cash sale; refunded Rs 100 cash; closed with expected/count Rs 1200 and zero variance. Database confirmed staff/shift attribution, cash payment, and partially_refunded status. Staff Performance showed one sale, Rs 200 net revenue, Rs 10 commission across all ranges.
7. Staff deactivate/reactivate persisted through authenticated requests. Logout redirected both open tabs to /login; a subsequent /pos visit remained guarded. Browser page errors: none. Test-only selector/context corrections were needed for async checkbox persistence and multiple tabs.
8. Prior transactional live shift suite passed: cash/store-credit refunds, split tender, later-shift refunds, voids, closed-shift rejection, held attribution, wrong-location rejection, and no-shift checkout. Its fixtures rolled back.
9. e2e/auth.spec.ts and updated e2e/staff-performance.spec.ts passed (2 tests). npm run build and scoped ESLint passed, except AuthContext's pre-existing react-refresh/only-export-components complaint about its shared hook/provider export. git diff --check passed.
10. Privileged exact-ID cleanup removed the disposable Auth account and all staff/location/item/stock/order/payment/refund/shift fixtures. Verification returned remaining_fixture_rows = 0. Saved fixture password was removed afterward.
11. Final schema inspection confirmed the active signup trigger, nullable staff login link, and 27 TEMP_DEMO policies, matching the preflight count.

## Reproduction artifacts

Windows TEMP contains auth-live-results.json, auth-live-performance.png, playwright-test-auth-signup.cjs, playwright-test-auth-live.cjs, playwright-test-auth-finish.cjs, auth-live-cleanup.sql, and fixture IDs (password removed). The live browser scripts require newly seeded fixtures and fresh disposable credentials before another run.

Public self-signup email delivery remains unverified because the hosted email service rate-limited the test. Confirmed-account login, the actual profile-creation trigger, and authenticated POS regression passed.
