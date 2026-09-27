// Read-only audit for verification/test artifacts in the demo tenant.
import { createClient } from '@supabase/supabase-js'
import { readFileSync } from 'node:fs'

const env = Object.fromEntries(
  readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.includes('='))
    .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
)
const TENANT = '5c14b48a-1db6-4953-8f1a-d8e1835ef593'
const supabase = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY)
const PATTERN = /verify|test|bot|dummy|sample|e2e|tmp|zzz/i

function show(title, rows, fmt) {
  console.log(`\n== ${title}: ${rows.length} row(s) ==`)
  for (const r of rows) console.log('  ' + fmt(r))
}

const { data: customers } = await supabase.from('customers').select('*').eq('tenant_id', TENANT)
const flagCustomers = (customers ?? []).filter((c) => PATTERN.test(c.name) || PATTERN.test(c.phone ?? '') || PATTERN.test(c.email ?? '') || PATTERN.test(c.notes ?? ''))
show('CUSTOMERS flagged', flagCustomers, (c) => `${c.id} name="${c.name}" phone=${c.phone} notes=${c.notes} points=${c.loyalty_points} tier=${c.pricing_tier_id} created=${c.created_at}`)
console.log(`   (total customers: ${(customers ?? []).length})`)

const { data: cards } = await supabase.from('gift_cards').select('*').eq('tenant_id', TENANT)
const flagCards = (cards ?? []).filter((g) => PATTERN.test(g.code ?? ''))
show('GIFT_CARDS flagged (code pattern)', flagCards, (g) => `${g.id} code=${g.code} balance=${g.balance} customer=${g.customer_id} created=${g.created_at}`)
const creditOfFlagged = (cards ?? []).filter((g) => g.code === null && flagCustomers.some((c) => c.id === g.customer_id))
show('GIFT_CARDS store-credit of flagged customers', creditOfFlagged, (g) => `${g.id} balance=${g.balance} customer=${g.customer_id}`)

const { data: tiers } = await supabase.from('pricing_tiers').select('*').eq('tenant_id', TENANT)
const flagTiers = (tiers ?? []).filter((t) => PATTERN.test(t.name))
show('PRICING_TIERS flagged', flagTiers, (t) => `${t.id} name="${t.name}" created=${t.created_at}`)
console.log(`   (total tiers: ${(tiers ?? []).length})`)

const { data: items } = await supabase.from('items').select('id, name, barcode, price, is_active, created_at').eq('tenant_id', TENANT)
const flagItems = (items ?? []).filter((i) => PATTERN.test(i.name) || PATTERN.test(i.barcode ?? ''))
show('ITEMS flagged', flagItems, (i) => `${i.id} name="${i.name}" barcode=${i.barcode} price=${i.price} active=${i.is_active} created=${i.created_at}`)
console.log(`   (total items: ${(items ?? []).length}, active: ${(items ?? []).filter((i) => i.is_active).length})`)

const { data: orders } = await supabase.from('orders').select('id, customer_id, status, total, discount_reason, created_at').eq('tenant_id', TENANT).order('created_at', { ascending: false })
const flaggedCustomerIds = new Set(flagCustomers.map((c) => c.id))
const flagOrders = (orders ?? []).filter((o) => PATTERN.test(o.discount_reason ?? '') || flaggedCustomerIds.has(o.customer_id) || Number(o.total) === 0)
show('ORDERS flagged (reason/customer/zero-total)', flagOrders, (o) => `${o.id} status=${o.status} total=${o.total} reason=${o.discount_reason} customer=${o.customer_id} created=${o.created_at}`)
console.log(`   (total orders: ${(orders ?? []).length})`)

const { data: refunds } = await supabase.from('refunds').select('id, order_id, reason, total_refunded, created_at').eq('tenant_id', TENANT)
const flagRefunds = (refunds ?? []).filter((r) => PATTERN.test(r.reason ?? ''))
show('REFUNDS flagged (reason)', flagRefunds, (r) => `${r.id} order=${r.order_id} reason="${r.reason}" total=${r.total_refunded} created=${r.created_at}`)
console.log(`   (total refunds: ${(refunds ?? []).length})`)

// Also scan operational tables for pattern hits in text fields.
const { data: pos_ } = await supabase.from('purchase_orders').select('id, notes, status, created_at').eq('tenant_id', TENANT)
const flagPOs = (pos_ ?? []).filter((p) => PATTERN.test(p.notes ?? ''))
show('PURCHASE_ORDERS flagged', flagPOs, (p) => `${p.id} notes="${p.notes}" status=${p.status} created=${p.created_at}`)

const { data: transfers } = await supabase.from('stock_transfers').select('id, notes, status, created_at').eq('tenant_id', TENANT)
show('STOCK_TRANSFERS flagged', (transfers ?? []).filter((t) => PATTERN.test(t.notes ?? '')), (t) => `${t.id} notes="${t.notes}" status=${t.status} created=${t.created_at}`)

const { data: takes } = await supabase.from('stock_takes').select('id, notes, status, created_at').eq('tenant_id', TENANT)
show('STOCK_TAKES flagged', (takes ?? []).filter((t) => PATTERN.test(t.notes ?? '')), (t) => `${t.id} notes="${t.notes}" status=${t.status} created=${t.created_at}`)

// Recent orders (today) regardless of pattern — verify-script runs cluster by date.
const today = new Date().toISOString().slice(0, 10)
const recent = (orders ?? []).filter((o) => o.created_at >= today)
show(`ORDERS created today (${today})`, recent, (o) => `${o.id} status=${o.status} total=${o.total} reason=${o.discount_reason} customer=${o.customer_id} created=${o.created_at}`)
