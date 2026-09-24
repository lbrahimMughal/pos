import { createClient } from '@supabase/supabase-js'

const url = process.env.VITE_SUPABASE_URL
const key = process.env.VITE_SUPABASE_ANON_KEY
if (!url || !key) throw new Error('missing env')

const supabase = createClient(url, key)
const TENANT = '5c14b48a-1db6-4953-8f1a-d8e1835ef593'

function assert(cond, msg) {
  if (!cond) throw new Error('ASSERT FAIL: ' + msg)
}

async function stockFor(itemId, locationId) {
  const { data, error } = await supabase
    .from('item_stock_levels')
    .select('qty')
    .eq('tenant_id', TENANT)
    .eq('location_id', locationId)
    .eq('item_id', itemId)
    .is('variant_id', null)
    .maybeSingle()
  if (error) throw error
  return Number(data?.qty ?? 0)
}

async function getTake(id) {
  const { data, error } = await supabase
    .from('stock_takes')
    .select('*, stock_take_lines(*)')
    .eq('id', id)
    .single()
  if (error) throw error
  return data
}

async function adjustmentRows(takeId) {
  const { data, error } = await supabase
    .from('stock_ledger')
    .select('*')
    .eq('reference_id', takeId)
    .eq('reason_type', 'adjustment')
  if (error) throw error
  return data ?? []
}

async function main() {
  const { data: locs } = await supabase.from('locations').select('id, name').eq('tenant_id', TENANT)
  const mainLoc = locs.find((l) => l.name === 'Main Location')
  assert(mainLoc, 'main location')

  const { data: items } = await supabase
    .from('items')
    .select('id, name')
    .eq('tenant_id', TENANT)
    .limit(3)
  assert(items.length === 3, 'need 3 items')
  const [itemA, itemB, itemC] = items

  const startA = await stockFor(itemA.id, mainLoc.id)
  const startB = await stockFor(itemB.id, mainLoc.id)
  const startC = await stockFor(itemC.id, mainLoc.id)
  console.log('start stocks', startA, startB, startC)

  console.log('1. create stock take')
  const { data: takeId, error: createErr } = await supabase.rpc('create_stock_take', {
    p_tenant_id: TENANT,
    p_location_id: mainLoc.id,
    p_items: items.map((i) => ({ item_id: i.id })),
  })
  if (createErr) throw createErr
  let take = await getTake(takeId)
  assert(take.status === 'draft', 'draft')
  assert(take.stock_take_lines.length === 3, '3 lines')
  take.stock_take_lines.forEach((line) => {
    const expected = line.item_id === itemA.id ? startA : line.item_id === itemB.id ? startB : startC
    assert(Number(line.system_qty) === expected, `system_qty snapshot ${line.item_id} expected ${expected} got ${line.system_qty}`)
    assert(line.counted_qty === null, 'counted_qty null')
  })
  console.log('snapshot ok')

  console.log('2. submit counts: A matches, B higher, C lower')
  const lineA = take.stock_take_lines.find((l) => l.item_id === itemA.id)
  const lineB = take.stock_take_lines.find((l) => l.item_id === itemB.id)
  const lineC = take.stock_take_lines.find((l) => l.item_id === itemC.id)
  const { error: submitErr } = await supabase.rpc('submit_stock_take_count', {
    p_stock_take_id: takeId,
    p_counts: [
      { stock_take_line_id: lineA.id, counted_qty: startA },
      { stock_take_line_id: lineB.id, counted_qty: startB + 5 },
      { stock_take_line_id: lineC.id, counted_qty: Math.max(0, startC - 3) },
    ],
  })
  if (submitErr) throw submitErr
  take = await getTake(takeId)
  assert(Number(take.stock_take_lines.find((l) => l.id === lineB.id).counted_qty) === startB + 5, 'B counted')
  console.log('counts submitted')

  console.log('3. finalize')
  const { error: finErr } = await supabase.rpc('finalize_stock_take', { p_stock_take_id: takeId })
  if (finErr) throw finErr
  take = await getTake(takeId)
  assert(take.status === 'completed', 'completed')
  const rows = await adjustmentRows(takeId)
  assert(rows.length === 2, `expected 2 ledger rows, got ${rows.length}`)
  const rowB = rows.find((r) => r.item_id === itemB.id)
  const rowC = rows.find((r) => r.item_id === itemC.id)
  assert(rowB && Number(rowB.delta_qty) === 5, 'B +5')
  assert(rowC && Number(rowC.delta_qty) === -3, 'C -3')
  assert(!rows.some((r) => r.item_id === itemA.id), 'no row for A')
  console.log('ledger ok')

  console.log('4. corrected stock levels')
  assert(await stockFor(itemA.id, mainLoc.id) === startA, 'A unchanged')
  assert(await stockFor(itemB.id, mainLoc.id) === startB + 5, 'B +5')
  assert(await stockFor(itemC.id, mainLoc.id) === startC - 3, 'C -3')
  console.log('stock levels corrected')

  console.log('5. finalize with uncounted line -> rejected')
  const { data: take2Id, error: c2Err } = await supabase.rpc('create_stock_take', {
    p_tenant_id: TENANT,
    p_location_id: mainLoc.id,
    p_items: [{ item_id: itemA.id }],
  })
  if (c2Err) throw c2Err
  const { error: fin2Err } = await supabase.rpc('finalize_stock_take', { p_stock_take_id: take2Id })
  assert(fin2Err !== null, 'finalize uncounted rejected')
  console.log('uncounted finalize rejected:', fin2Err.message)

  console.log('6. cancel draft -> no ledger')
  const { data: take3Id, error: c3Err } = await supabase.rpc('create_stock_take', {
    p_tenant_id: TENANT,
    p_location_id: mainLoc.id,
    p_items: [{ item_id: itemA.id }],
  })
  if (c3Err) throw c3Err
  const { error: cancelErr } = await supabase.rpc('cancel_stock_take', { p_stock_take_id: take3Id })
  if (cancelErr) throw cancelErr
  const rows3 = await adjustmentRows(take3Id)
  assert(rows3.length === 0, 'cancelled take no ledger')
  let take3 = await getTake(take3Id)
  assert(take3.status === 'cancelled', 'cancelled')
  console.log('cancel ok')

  console.log('7. ordinary POS sale still works')
  const { data: orderId, error: saleErr } = await supabase.rpc('create_sale_order', {
    p_tenant_id: TENANT,
    p_location_id: mainLoc.id,
    p_cart: [{ item_id: itemA.id, qty: 1, unit_price: 1, discount_amount: 0 }],
    p_order_discount: 0,
    p_payments: [{ method: 'cash', amount: 1 }],
  })
  if (saleErr) throw saleErr
  assert(orderId, 'sale ok')
  console.log('sale ok', orderId)

  console.log('ALL VERIFICATION PASSED')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
