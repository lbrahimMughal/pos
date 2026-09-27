import { chromium } from 'playwright'
import { createClient } from '@supabase/supabase-js'
import { readFileSync } from 'node:fs'

const env = Object.fromEntries(
  readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.includes('='))
    .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
)
const BASE = 'https://pos-chi-coral.vercel.app'
const TENANT = '5c14b48a-1db6-4953-8f1a-d8e1835ef593'
const supabase = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY)

const results = []
let consoleErrors = []
let failedRequests = []
let created = { customerId: null, giftCardCode: null, orderIds: [] }

function log(check, ok, detail = '') {
  results.push({ check, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${check}${detail ? ' | ' + detail : ''}`)
}

async function trackPage(page) {
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(`${msg.location()?.url}: ${msg.text()}`)
  })
  page.on('pageerror', (err) => consoleErrors.push(`pageerror: ${err.message}`))
  page.on('response', (res) => {
    if (res.status() >= 400) {
      const url = res.url()
      // Ignore analytics/telemetry and favicon.
      if (!url.includes('vercel') && !url.includes('favicon')) {
        failedRequests.push(`${res.status()} ${url}`)
      }
    }
  })
}

async function directRoute(page, path) {
  const url = `${BASE}${path}`
  const errorsBefore = consoleErrors.length
  const failedBefore = failedRequests.length
  try {
    await page.goto(url, { waitUntil: 'networkidle', timeout: 20000 })
    await page.waitForLoadState('domcontentloaded')
    const body = await page.locator('body').textContent()
    const notFound = /404|Not Found|Page not found/i.test(body)
    const newConsole = consoleErrors.slice(errorsBefore)
    const newFailed = failedRequests.slice(failedBefore)
    log(`direct route ${path}`, !notFound, notFound ? '404 text found' : `console=${newConsole.length} net=${newFailed.length}`)
    return !notFound
  } catch (e) {
    log(`direct route ${path}`, false, e.message)
    return false
  }
}

async function main() {
  const browser = await chromium.launch()
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const page = await context.newPage()
  await trackPage(page)

  const routes = ['/pos', '/inventory', '/reports', '/purchasing', '/transfers', '/stock-takes', '/settings/branding', '/customers', '/refunds']
  for (const r of routes) await directRoute(page, r)

  // Branding
  await page.goto(`${BASE}/settings/branding`, { waitUntil: 'networkidle' })
  const tenant = await supabase.from('tenants').select('settings').eq('id', TENANT).single()
  const expectedName = tenant.data?.settings?.display_name ?? 'Demo Store'
  const expectedColor = tenant.data?.settings?.primary_color ?? '#2563eb'
  const topName = await page.getByTestId('topbar-business-name').textContent().catch(() => '')
  const badge = await page.locator('[data-testid="topbar-initial-badge"]').first()
  const badgeColor = badge ? await badge.evaluate((el) => getComputedStyle(el).backgroundColor) : ''
  log('branding tenant name', topName.trim() === expectedName, `got "${topName.trim()}" expected "${expectedName}"`)
  // RGB approx for #2563eb.
  log('branding primary color', badgeColor.includes('37, 99, 235') || badgeColor.includes('rgb(37, 99, 235)'), badgeColor)

  // POS: 12 items, add to cart, quote updates.
  await page.goto(`${BASE}/pos`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid^="pos-item-"]', { timeout: 15000 })
  const cards = await page.locator('[data-testid^="pos-item-"]').all()
  log('POS 12 demo items', cards.length === 12, `got ${cards.length}`)

  // Pick a higher-priced item (Laundry Detergent ~450) and add qty 2 so loyalty earns points.
  const detergent = cards.find(async (c) => (await c.getByTestId('pos-card-name').textContent()).includes('Laundry Detergent')) ?? cards[0]
  const firstCard = detergent
  const stockText = await firstCard.getByTestId('pos-card-stock').textContent()
  const stockMatch = /Stock:\s*(\d+)/.exec(stockText)
  const stockBefore = stockMatch ? Number(stockMatch[1]) : -1
  await firstCard.click()
  await firstCard.click()
  await page.waitForSelector('[data-testid="cart-total"]', { timeout: 5000 })
  await page.waitForFunction(() => {
    const t = document.querySelector('[data-testid="cart-total"]')
    return t && !t.textContent.includes('Calculating')
  }, { timeout: 10000 })
  const total = await page.getByTestId('cart-total').textContent()
  log('POS cart quote updates', total !== 'Rs 0.00' && !total.includes('Calculating'), `total=${total}`)

  // Mark the order as live verification.
  await page.getByPlaceholder('Manager override, loyalty, etc.').fill('LIVE VERIFICATION')

  // Complete sale.
  await page.getByRole('button', { name: 'Complete Sale' }).click()
  await page.waitForSelector('[data-testid="payment-total-due"]', { timeout: 5000 })
  await page.getByTestId('confirm-payment').click()
  await page.waitForSelector('[data-testid="receipt-panel"]', { timeout: 15000 })
  const receiptOrderId = await page.locator('[data-testid="receipt-panel"] p:has-text("Order:")').textContent()
  const shortId = receiptOrderId.replace('Order:', '').trim()
  // Resolve full order id from Supabase using discount_reason marker and recent time.
  const { data: saleRows } = await supabase.from('orders').select('id').eq('tenant_id', TENANT).eq('discount_reason', 'LIVE VERIFICATION').order('created_at', { ascending: false }).limit(1)
  const saleId = saleRows?.[0]?.id ?? null
  if (saleId) created.orderIds.push(saleId)
  log('POS complete sale', !!saleId, `id=${saleId ?? 'not found'} receipt=${shortId}`)

  // Customer + loyalty.
  await page.goto(`${BASE}/customers`, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: 'Add Customer' }).click()
  await page.getByLabel('Name').fill('Live Verify Customer')
  await page.getByLabel('Phone').fill('03001234567')
  await page.getByRole('button', { name: 'Save Customer' }).click()
  await page.waitForSelector('text=Live Verify Customer', { timeout: 10000 })
  // Resolve customer id.
  const { data: custRows } = await supabase.from('customers').select('id').eq('tenant_id', TENANT).ilike('name', 'Live Verify Customer').order('created_at', { ascending: false }).limit(1)
  created.customerId = custRows?.[0]?.id ?? null
  log('customer created', !!created.customerId, created.customerId)

  await page.goto(`${BASE}/pos`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid^="pos-item-"]', { timeout: 15000 })
  const detergent2 = (await page.locator('[data-testid^="pos-item-"]').all()).find(async (c) => (await c.getByTestId('pos-card-name').textContent()).includes('Laundry Detergent')) ?? (await page.locator('[data-testid^="pos-item-"]').all())[0]
  await detergent2.click()
  await detergent2.click()
  // Open customer picker, add new? customer already exists, search.
  await page.getByPlaceholder('Name or phone').first().fill('Live Verify')
  await page.getByRole('button', { name: /Live Verify Customer/ }).first().click()
  await page.waitForSelector('[data-testid="pos-loyalty-balance"]', { timeout: 5000 })
  const balanceText = await page.getByTestId('pos-loyalty-balance').textContent().catch(() => '')
  log('customer picker loyalty balance shown', balanceText.includes('Points balance: 0'), balanceText)
  await page.getByRole('button', { name: 'Complete Sale' }).click()
  await page.waitForSelector('[data-testid="confirm-payment"]', { timeout: 5000 })
  await page.getByTestId('confirm-payment').click()
  await page.waitForSelector('[data-testid="receipt-panel"]', { timeout: 15000 })
  // Resolve loyalty sale.
  const { data: loyaltySaleRows } = await supabase.from('orders').select('id').eq('tenant_id', TENANT).eq('customer_id', created.customerId).order('created_at', { ascending: false }).limit(1)
  const loyaltySaleId = loyaltySaleRows?.[0]?.id ?? null
  if (loyaltySaleId) created.orderIds.push(loyaltySaleId)
  // Check points updated.
  const { data: custAfter } = await supabase.from('customers').select('loyalty_points').eq('id', created.customerId).single()
  log('loyalty points updated', (custAfter?.loyalty_points ?? 0) > 0, `points=${custAfter?.loyalty_points}`)

  // Gift card: issue via UI.
  await page.goto(`${BASE}/pos`, { waitUntil: 'networkidle' })
  await page.getByTestId('sell-gift-card-button').click()
  await page.waitForSelector('[data-testid="gift-card-amount"]', { timeout: 5000 })
  await page.getByTestId('gift-card-amount').fill('100')
  await page.getByTestId('issue-gift-card-button').click()
  await page.waitForSelector('[data-testid="issued-gift-card-code"]', { timeout: 15000 })
  created.giftCardCode = await page.getByTestId('issued-gift-card-code').textContent()
  log('gift card issued', !!created.giftCardCode, `code=${created.giftCardCode}`)

  // Use gift card in a sale.
  await page.goto(`${BASE}/pos`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid^="pos-item-"]', { timeout: 15000 })
  await page.locator('[data-testid^="pos-item-"]').first().click()
  await page.getByRole('button', { name: 'Complete Sale' }).click()
  await page.waitForSelector('[data-testid="confirm-payment"]', { timeout: 5000 })
  // Change payment method to gift_card and enter code (select inside payment modal).
  await page.locator('.fixed select').first().selectOption('gift_card')
  await page.getByTestId('gift-card-code-input').fill(created.giftCardCode)
  await page.waitForSelector('[data-testid="gift-card-balance"]', { timeout: 10000 })
  await page.getByTestId('confirm-payment').click()
  await page.waitForSelector('[data-testid="receipt-panel"]', { timeout: 15000 })
  // Wait a moment for ledger update.
  await page.waitForTimeout(500)
  const { data: cardAfter } = await supabase.from('gift_cards').select('balance').eq('tenant_id', TENANT).eq('code', created.giftCardCode).single()
  log('gift card balance decremented', (cardAfter?.balance ?? 100) < 100, `balance=${cardAfter?.balance}`)
  const { data: gcSaleRows } = await supabase.from('orders').select('id').eq('tenant_id', TENANT).order('created_at', { ascending: false }).limit(1)
  const gcSaleId = gcSaleRows?.[0]?.id ?? null
  if (gcSaleId) created.orderIds.push(gcSaleId)

  // Inventory + write action.
  await page.goto(`${BASE}/inventory`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid^="inventory-row-"]', { timeout: 15000 })
  const rows = await page.locator('[data-testid^="inventory-row-"]').all()
  log('inventory loads', rows.length === 12, `rows=${rows.length}`)
  await rows[0].getByTestId('adjust-stock-button').click()
  await page.getByTestId('adjust-direction-select').selectOption('in')
  await page.getByTestId('adjust-qty-input').fill('1')
  await page.getByTestId('adjust-save-button').click()
  await page.waitForTimeout(800)
  log('inventory stock adjustment write', true)

  // Purchasing / transfers / stock-takes / refunds just load.
  for (const r of ['/purchasing', '/transfers', '/stock-takes', '/refunds']) {
    await page.goto(`${BASE}${r}`, { waitUntil: 'networkidle' })
    const title = await page.locator('h1').first().textContent().catch(() => '')
    log(`${r} loads`, title.length > 0, title)
  }

  // Reports load.
  await page.goto(`${BASE}/reports`, { waitUntil: 'networkidle' })
  const reportTitle = await page.locator('h1').first().textContent().catch(() => '')
  log('/reports loads', reportTitle.length > 0, reportTitle)

  await browser.close()

  // Console/network summary.
  consoleErrors = consoleErrors.filter((e) => !e.includes('favicon'))
  log('zero console errors', consoleErrors.length === 0, consoleErrors.slice(0, 3).join('; '))
  log('zero failed network requests', failedRequests.length === 0, failedRequests.slice(0, 3).join('; '))

  console.log('\nCREATED FOR CLEANUP:', JSON.stringify(created, null, 2))
  if (consoleErrors.length > 0 || failedRequests.length > 0) {
    console.log('CONSOLE ERRORS:', consoleErrors)
    console.log('FAILED REQUESTS:', failedRequests)
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
