// Hardcoded demo tenant used while auth is stripped out for POS demos.
// All Supabase queries must filter by this tenant_id explicitly until RLS + auth tenant scoping is restored.
export const DEMO_TENANT_ID = '5c14b48a-1db6-4953-8f1a-d8e1835ef593'

// Flat tax rate applied to POS sales. 0% while tax rules are not yet configurable.
export const TAX_RATE = 0

// Stock level below which an item is flagged as low stock.
// Shared by the inventory screen (badges) and the reports low-stock banner.
export const LOW_STOCK_THRESHOLD = 10
