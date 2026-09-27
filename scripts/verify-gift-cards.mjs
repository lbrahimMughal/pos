// Gift cards / store credit DB verification against the linked Supabase project.
// Runs as the anon role (same access path as the app). Usage: node scripts/verify-gift-cards.mjs
import { createClient } from '@supabase/supabase-js'
import { readFileSync } from 'node:fs'

const env = Object.fromEntries(
  readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.includes('='))
    .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
)

const TENANT = '5c14b48a-1db6-4953-8f1a-d8e1835ef593'
const CODE = `GC-VERIFY-${Date.now().toString(36).toUpperCase()}`
const supabase = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY)

let failures = 0
function check(name, condition, detail = '') {
  if (condition) {
    console.log(`PASS  ${name}`)
  } else {
    failures += 1
    console.log(`FAIL  ${name} ${detail}`)
  }
}

async function cardByCode(code) {
  const { data, error } = await supabase.from('gift_cards').select('*').eq('tenant_id', TENANT).eq('code', code).maybeSingle()
  if (error) throw error
  return data
}
async function storeCreditFor(customerId) {
  const { data, error } = await supabase.from('gift_cards').select('*').eq('tenant_id', TENANT).eq('customer_id', customerId).is('code', null)
  if (error) throw error
  return data ?? []
}
async function ledgerFor(cardId) {
  const { data, error } = await supabase.from('gift_card_ledger').select('*').eq('tenant_id', TENANT).eq('gift_card_id', cardId).order('created_at').order('id')
  if (error) throw error
  return data ?? []
}
async function quoteTotal(cart, customerId = null, points = 0) {
  const { data, error } = await supabase.rpc('quote_sale_order', {
    p_tenant_id: TENANT, p_cart: cart, p_order_discount: 0, p_customer_id: customerId, p_points_redeemed: points,
  })
  if (error) throw error
  return Number(data.total)
}
async function createSale(locationId, cart, payments, customerId = null, points = 0) {
  return supabase.rpc('create_sale_order', {
    p_tenant_id: TENANT, p_location_id: locationId, p_cart: cart, p_order_discount: 0,
    p_discount_reason: null, p_customer_id: customerId, p_points_redeemed: points, p_payments: payments,
  })
}

// --- Fixtures -------------------------------------------------------------
const { data: location } = await supabase.from('locations').select('id').eq('tenant_id', TENANT).limit(1).single()
const { data: item } = await supabase.from('items').select('id, price').eq('tenant_id', TENANT).eq('is_active', true).limit(1).single()
const { data: customers } = await supabase.from('customers').select('id, loyalty_points, pricing_tier_id').eq('tenant_id', TENANT).order('created_at').limit(50)
if (!location || !item) {
  console.error('Missing demo location/item fixtures')
  process.exit(1)
}
const customer = (customers ?? [])[0] ?? null
const cart = [{ item_id: item.id, qty: 1 }]
console.log(`fixtures: location=${location.id.slice(0, 8)} item=${item.id.slice(0, 8)} customer=${customer ? customer.id.slice(0, 8) : 'none'}`)

// --- 1. Issue a gift card --------------------------------------------------
const { data: issuedId, error: issueErr } = await supabase.rpc('issue_gift_card', {
  p_tenant_id: TENANT, p_amount: 500, p_customer_id: null, p_code: CODE,
})
check('1a issue_gift_card returns id', !issueErr && !!issuedId, issueErr?.message)
let card = await cardByCode(CODE)
check('1b balance is 500', card && Number(card.balance) === 500, `got ${card?.balance}`)
let ledger = await ledgerFor(card.id)
check("1c one 'issued' ledger row", ledger.length === 1 && ledger[0].reason_type === 'issued' && Number(ledger[0].delta_amount) === 500)

// --- 2. Split-tender sale: gift card + cash --------------------------------
const total1 = await quoteTotal(cart)
const giftPart = 10
const cashPart = Number((total1 - giftPart).toFixed(2))
const { data: order1, error: sale1Err } = await createSale(location.id, cart, [
  { method: 'gift_card', amount: giftPart, gift_card_code: CODE },
  { method: 'cash', amount: cashPart },
])
check('2a split sale succeeds', !sale1Err && !!order1, sale1Err?.message)
const expectedBalance = 500 - giftPart
card = await cardByCode(CODE)
check(`2b balance decremented to ${expectedBalance}`, card && Number(card.balance) === expectedBalance, `got ${card?.balance}`)
ledger = await ledgerFor(card.id)
const redeemed = ledger.filter((r) => r.reason_type === 'redeemed')
check("2c 'redeemed' ledger row references order", redeemed.length === 1 && redeemed[0].reference_id === order1 && Number(redeemed[0].delta_amount) === -giftPart)
const { data: paymentRows } = await supabase.from('payments').select('method, amount').eq('order_id', order1)
const gcPay = paymentRows?.find((p) => p.method === 'gift_card')
check('2d payments row records applied amount', gcPay && Number(gcPay.amount) === giftPart && paymentRows.some((p) => p.method === 'cash' && Number(p.amount) === cashPart))

// --- 3. Overpay attempt (total matches, but exceeds card balance) -----------
const bigCart = [{ item_id: item.id, qty: 10 }]
const bigTotal = await quoteTotal(bigCart)
const { count: ordersBefore } = await supabase.from('orders').select('id', { count: 'exact', head: true }).eq('tenant_id', TENANT)
const { error: overErr } = await createSale(location.id, bigCart, [{ method: 'gift_card', amount: bigTotal, gift_card_code: CODE }])
check('3a overpay rejected by RPC', !!overErr, 'expected error')
console.log(`     rpc message: ${overErr?.message}`)
const { count: ordersAfter } = await supabase.from('orders').select('id', { count: 'exact', head: true }).eq('tenant_id', TENANT)
check('3b no partial state written', ordersBefore === ordersAfter, `${ordersBefore} -> ${ordersAfter}`)
card = await cardByCode(CODE)
check('3c balance unchanged', card && Number(card.balance) === expectedBalance, `got ${card?.balance}`)

// --- 4. Unknown code (total matches so the lookup is actually reached) -------
const { error: badErr } = await createSale(location.id, cart, [{ method: 'gift_card', amount: total1, gift_card_code: 'GC-DOES-NOT-EXIST' }])
check('4a unknown code rejected', !!badErr, 'expected error')
console.log(`     rpc message: ${badErr?.message}`)

// --- 5. Refund as store credit ----------------------------------------------
if (!customer) {
  console.log('SKIP  5/6 — no customer in demo tenant')
} else {
  const total5 = await quoteTotal(cart, customer.id)
  const { data: order5, error: sale5Err } = await createSale(location.id, cart, [{ method: 'cash', amount: total5 }], customer.id)
  check('5a sale with customer succeeds', !sale5Err && !!order5, sale5Err?.message)

  const creditBefore = await storeCreditFor(customer.id)
  const balanceBefore = Number(creditBefore[0]?.balance ?? 0)

  const { data: orderItems5 } = await supabase.from('order_items').select('id').eq('order_id', order5)
  const { data: refundId, error: refErr } = await supabase.rpc('refund_order_items', {
    p_order_id: order5,
    p_lines: [{ order_item_id: orderItems5[0].id, qty_refunded: 1 }],
    p_reason: 'verify store credit',
    p_issue_as_store_credit: true,
  })
  check('5b store-credit refund succeeds', !refErr && !!refundId, refErr?.message)

  const creditAfter = await storeCreditFor(customer.id)
  check('5c store-credit account exists/reused', creditAfter.length === 1, `rows=${creditAfter.length}`)
  const creditLedger = await ledgerFor(creditAfter[0].id)
  const creditRow = creditLedger.find((r) => r.reason_type === 'refund_credit' && r.reference_id === refundId)
  check("5d 'refund_credit' ledger row references refund", !!creditRow && Number(creditRow.delta_amount) > 0)
  check('5e credit balance increased by refund total', Math.abs(Number(creditAfter[0].balance) - (balanceBefore + Number(creditRow.delta_amount))) < 0.005)

  // Second refund on another order must reuse the same account.
  const { data: order5b } = await createSale(location.id, cart, [{ method: 'cash', amount: total5 }], customer.id)
  const { data: orderItems5b } = await supabase.from('order_items').select('id').eq('order_id', order5b)
  const { error: refErr2 } = await supabase.rpc('refund_order_items', {
    p_order_id: order5b,
    p_lines: [{ order_item_id: orderItems5b[0].id, qty_refunded: 1 }],
    p_issue_as_store_credit: true,
  })
  const creditFinal = await storeCreditFor(customer.id)
  check('5f second refund reuses same account', !refErr2 && creditFinal.length === 1 && creditFinal[0].id === creditAfter[0].id)

  // --- 6. Store credit refund without customer ------------------------------
  const total6 = await quoteTotal(cart)
  const { data: order6 } = await createSale(location.id, cart, [{ method: 'cash', amount: total6 }])
  const { data: orderItems6 } = await supabase.from('order_items').select('id').eq('order_id', order6)
  const { error: noCustErr } = await supabase.rpc('refund_order_items', {
    p_order_id: order6,
    p_lines: [{ order_item_id: orderItems6[0].id, qty_refunded: 1 }],
    p_issue_as_store_credit: true,
  })
  check('6a no-customer credit refund rejected', !!noCustErr, 'expected error')
  console.log(`     rpc message: ${noCustErr?.message}`)
  const { data: order6After } = await supabase.from('orders').select('status').eq('id', order6).single()
  check('6b order untouched after rejection', order6After?.status === 'completed', `status=${order6After?.status}`)

  // --- 8. Plain refund regression -------------------------------------------
  const ledgerCountBefore = (await ledgerFor(creditFinal[0].id)).length
  const { data: order8 } = await createSale(location.id, cart, [{ method: 'cash', amount: total6 }], customer.id)
  const { data: orderItems8 } = await supabase.from('order_items').select('id').eq('order_id', order8)
  const { error: plainErr } = await supabase.rpc('refund_order_items', {
    p_order_id: order8,
    p_lines: [{ order_item_id: orderItems8[0].id, qty_refunded: 1 }],
    p_reason: 'plain refund',
  })
  check('8a plain refund still works', !plainErr, plainErr?.message)
  const ledgerCountAfter = (await ledgerFor(creditFinal[0].id)).length
  check('8b no gift-card involvement', ledgerCountBefore === ledgerCountAfter)
}

// --- 7. Sale regressions ------------------------------------------------------
const totalCash = await quoteTotal(cart)
const { error: cashErr } = await createSale(location.id, cart, [{ method: 'cash', amount: totalCash }])
check('7a cash-only sale works', !cashErr, cashErr?.message)

// Loyalty: earn points with a large sale, then redeem on the next one.
const { data: bot, error: botErr } = await supabase.from('customers').insert({ tenant_id: TENANT, name: 'GC Verify Bot' }).select('id').single()
if (botErr) {
  console.log(`SKIP  7b/7c — cannot create fixture customer: ${botErr.message}`)
} else {
  const earnCart = [{ item_id: item.id, qty: 200 }]
  const earnTotal = await quoteTotal(earnCart, bot.id)
  const { error: earnErr } = await createSale(location.id, earnCart, [{ method: 'cash', amount: earnTotal }], bot.id)
  const { data: botAfter } = await supabase.from('customers').select('loyalty_points').eq('id', bot.id).single()
  check('7b(i) points earned on large sale', !earnErr && botAfter.loyalty_points > 0, `points=${botAfter?.loyalty_points}`)

  const points = Math.min(10, botAfter?.loyalty_points ?? 0)
  const totalL = await quoteTotal(cart, bot.id, points)
  const { error: loyErr } = await createSale(location.id, cart, [{ method: 'cash', amount: totalL }], bot.id, points)
  check('7b loyalty redemption sale works', !loyErr && points > 0, loyErr?.message)

  // Tier: create a tier, attach the fixture customer, sell.
  const { data: tier, error: tierErr2 } = await supabase.from('pricing_tiers').insert({ tenant_id: TENANT, name: `VerifyTier-${Date.now().toString(36)}` }).select('id').single()
  const { error: attachErr } = tierErr2 ? { error: tierErr2 } : await supabase.from('customers').update({ pricing_tier_id: tier.id }).eq('id', bot.id)
  const totalT = await quoteTotal(cart, bot.id)
  const { error: tierSaleErr } = attachErr ? { error: attachErr } : await createSale(location.id, cart, [{ method: 'cash', amount: totalT }], bot.id)
  check('7c tier-priced sale works', !tierSaleErr, (tierErr2 ?? attachErr ?? tierSaleErr)?.message)
}

// --- Consistency: balance == sum(ledger) --------------------------------------
card = await cardByCode(CODE)
ledger = await ledgerFor(card.id)
const sum = ledger.reduce((s, r) => s + Number(r.delta_amount), 0)
check('9a cached balance equals ledger sum', Math.abs(sum - Number(card.balance)) < 0.005, `sum=${sum} balance=${card.balance}`)

console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`)
process.exit(failures === 0 ? 0 : 1)
