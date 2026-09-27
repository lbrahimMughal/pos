# Tiers 4-9 demo scaffold verification

Date: 2026-09-27

Implemented one shared ComingSoonPanel and static route definitions for /staff, /hardware, /tables, /admin. Every page states that features are not functional. Every new navigation link says Coming Soon. New links are grouped under a native disclosure dropdown to avoid adding four more top-level links. Existing links remain unchanged.

## Executed checks

1. All four direct URLs loaded in local Vite development and production preview. Each has its expected title, Coming Soon badge, explicit roadmap notice, and three bullets.
2. Browser network inspection on fresh direct loads: only existing /rest/v1/tenants and /rest/v1/locations requests. User explicitly approved these shared branding/location requests. Placeholder component and route data contain no queries, mutations, or Supabase calls.
3. Desktop/mobile layout checked. Existing gray background, white bordered rounded card, shared TopBar, spacing, and primary brand color reused. Dropdown clipping found at 320px, fixed, then verified within viewport at 320/390/1440px. Escape returns focus to summary; selecting a link closes dropdown. Hardware barcode link navigates to POS.
4. Existing /pos, /inventory, /purchasing, /refunds, /transfers, /stock-takes, /reports, /customers, /pricing-tiers, /settings/branding, /login direct routes loaded; expected headings present, no browser page exceptions. Sell Gift Card modal opens.
5. npm run build passed (tsc -b plus Vite). Changed-file ESLint passed. Full lint retains eight existing errors in inventory verification tests, AuthContext, BrandingPage, supabase.ts, and main.tsx. No new lint errors.
6. No migrations, schema, RPC, feature hooks, or transaction logic changed. No test records created; no database cleanup needed. Existing Vercel SPA rewrite covers new routes. No deployment performed.

## Verification limits

Route/modal smoke tests do not constitute full transaction regression. Sales, refunds, loyalty, gift-card issuance/redemption, holds, and inventory writes were not re-executed for this static scaffold. Existing feature implementation is unchanged. Auth/demo RLS and offline limitations remain unchanged.

Screenshots: Windows TEMP/roadmap-verified-320.png, roadmap-verified-390.png, roadmap-verified-1440.png. Reusable Playwright scripts: Windows TEMP/playwright-test-roadmap.cjs and playwright-test-roadmap-preview.cjs.
