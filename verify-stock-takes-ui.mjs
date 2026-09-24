import { chromium } from 'playwright'
import { createClient } from '@supabase/supabase-js'

const url = process.env.VITE_SUPABASE_URL
const key = process.env.VITE_SUPABASE_ANON_KEY
if (!url || !key) throw new Error('missing env')
const supabase = createClient(url, key)
const TENANT = '5c14b48a-1db6-4953-8f1a-d8e1835ef593'

;(async () => {
  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  await page.goto('http://localhost:5173/stock-takes')

  await page.waitForSelector('[data-testid="new-stock-take-button"]', { timeout: 10000 })
  await page.click('[data-testid="new-stock-take-button"]')
  await page.waitForSelector('[data-testid="new-stock-take-modal"]', { timeout: 10000 })

  // Pick a location.
  await page.selectOption('[data-testid="stock-take-location-select"]', { index: 1 })
  await page.keyboard.press('Escape')

  // Wait for items to load and select first item checkbox.
  const firstCheckbox = page.locator('input[type="checkbox"]').first()
  await firstCheckbox.waitFor({ state: 'visible', timeout: 10000 })
  await firstCheckbox.click()

  await page.waitForFunction(() => {
    const btn = document.querySelector('[data-testid="create-stock-take-button"]')
    return btn && !(btn instanceof HTMLButtonElement && btn.disabled)
  })
  await page.click('[data-testid="create-stock-take-button"]')
  await page.waitForTimeout(1200)
  await page.screenshot({ path: 'stock-take-modal.png', fullPage: false })
  console.log('modal still visible?', await page.locator('[data-testid="new-stock-take-modal"]').isVisible())
  console.log('message text:', await page.locator('[data-testid="stock-takes-message"]').textContent().catch(() => 'none'))
  console.log('page text snippet:', (await page.locator('body').textContent()).slice(0, 400))
  await page.locator('[data-testid="new-stock-take-modal"]').waitFor({ state: 'hidden', timeout: 10000 })

  // Created take should appear; open it.
  const row = page.locator('[data-testid^="stock-take-row-"]').first()
  await row.click()
  await page.waitForSelector('[data-testid="stock-take-detail-modal"]', { timeout: 10000 })

  // Enter count equal to system qty.
  const systemText = await page.locator('[data-testid^="line-system-"]').first().textContent()
  const qty = systemText?.trim() ?? '0'
  const input = page.locator('[data-testid^="count-input-"]').first()
  await input.fill(qty)

  await page.click('[data-testid="save-counts-button"]')
  await page.waitForTimeout(800)

  await page.click('[data-testid="cancel-take-button"]')

  // Modal closes on cancel; wait until the list row shows cancelled.
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-testid="stock-take-row-status"]')
    return el && el.textContent?.trim() === 'cancelled'
  }, { timeout: 10000 })
  const status = await page.locator('[data-testid="stock-take-row-status"]').first().textContent()

  await browser.close()

  // Confirm no ledger entries from the most recent cancelled take.
  const { data: cancelled } = await supabase
    .from('stock_takes')
    .select('id')
    .eq('tenant_id', TENANT)
    .eq('status', 'cancelled')
    .order('created_at', { ascending: false })
    .limit(1)
    .single()
  const { data: rows } = await supabase.from('stock_ledger').select('id').eq('reference_id', cancelled.id).eq('reason_type', 'adjustment')
  if (rows.length !== 0) throw new Error('cancelled take wrote ledger rows')

  console.log('UI SMOKE PASSED')
})().catch((err) => {
  console.error(err)
  process.exit(1)
})
