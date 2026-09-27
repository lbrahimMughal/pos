// Post-cleanup sanity checks against the demo tenant (read-only).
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
const PATTERN = /verify|validation|GC-VERIFY|VerifyTier|Verify Bot/i

let failures = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ' ' + detail}`)
  if (!ok) failures += 1
}
const count = async (table, filter = {}) => {
  let q = supabase.from(table).select('id', { count: 'exact', head: true }).eq('tenant_id', TENANT)
  for (const [k, v] of Object.entries(filter)) q = q.eq(k, v)
  const { count: c, error } = await q
  if (error) throw error
  return c
}

check('12 active demo items', (await count('items', { is_active: true })) === 12, `got ${await count('items', { is_active: true })}`)
check('2 demo locations', (await count('locations')) === 2)

for (const [table, field] of [['customers', 'name'], ['gift_cards', 'code'], ['pricing_tiers', 'name']]) {
  const { data } = await supabase.from(table).select('*').eq('tenant_id', TENANT)
  const hits = (data ?? []).filter((r) => PATTERN.test(r[field] ?? '') || PATTERN.test(r.notes ?? ''))
  check(`no VERIFY/TEST rows in ${table}`, hits.length === 0, JSON.stringify(hits.map((r) => r[field])))
}

const { data: itemHits } = await supabase.from('items').select('name, barcode').eq('tenant_id', TENANT)
check('no VERIFY/TEST items', (itemHits ?? []).filter((i) => PATTERN.test(i.name) || PATTERN.test(i.barcode ?? '')).length === 0)

check('customers table empty (both test customers removed)', (await count('customers')) === 0, `got ${await count('customers')}`)
check('gift_cards empty', (await count('gift_cards')) === 0)
check('gift_card_ledger empty', (await count('gift_card_ledger')) === 0)
check('pricing_tiers empty', (await count('pricing_tiers')) === 0)
check('orders back to demo set (39)', (await count('orders')) === 39, `got ${await count('orders')}`)
check('no zero-total orders', (await supabase.from('orders').select('id', { count: 'exact', head: true }).eq('tenant_id', TENANT).lte('total', 0)).count === 0)

// Orphan checks: children whose parents are gone.
const { data: orphanLoyalty } = await supabase.from('loyalty_ledger').select('id, customer_id').eq('tenant_id', TENANT)
check('loyalty_ledger empty (no orphans possible)', (orphanLoyalty ?? []).length === 0, `${(orphanLoyalty ?? []).length} rows left`)

const { data: refundsLeft } = await supabase.from('refunds').select('id, order_id').eq('tenant_id', TENANT)
const { data: ordersLeft } = await supabase.from('orders').select('id').eq('tenant_id', TENANT)
const orderIds = new Set((ordersLeft ?? []).map((o) => o.id))
check('no refund orphans', (refundsLeft ?? []).every((r) => orderIds.has(r.order_id)))

const { data: riLeft } = await supabase.from('refund_items').select('id, refund_id')
const refundIds = new Set((refundsLeft ?? []).map((r) => r.id))
check('no refund_item orphans', (riLeft ?? []).every((r) => refundIds.has(r.refund_id)))

const { data: payLeft } = await supabase.from('payments').select('id, order_id')
check('no payment orphans', (payLeft ?? []).every((p) => orderIds.has(p.order_id)))

console.log(failures === 0 ? '\nCLEANUP SANITY: ALL PASSED' : `\n${failures} CHECK(S) FAILED`)
process.exit(failures === 0 ? 0 : 1)
