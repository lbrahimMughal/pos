import { expect, test } from '@playwright/test'

const TEST_ITEM_NAME = 'VERIFY TEST ITEM'

async function getInventoryRow(page, name: string) {
  return page.locator('[data-testid^="inventory-row-"]', { hasText: name })
}

async function getItemIdFromRow(row) {
  const testId = await row.getAttribute('data-testid')
  return testId.replace('inventory-row-', '')
}

async function getPosCard(page, name: string) {
  return page.locator('[data-testid^="pos-item-"]', { hasText: name })
}

async function deleteTestItem(page, name: string) {
  await page.goto('/inventory')
  // Wait for the inventory table to render (either test item or seed data).
  await page.locator('[data-testid^="inventory-row-"]').first().waitFor({ timeout: 15000 })

  const rows = await page.locator('[data-testid^="inventory-row-"]', { hasText: name }).all()
  const itemIds = await Promise.all(rows.map(getItemIdFromRow))
  if (itemIds.length === 0) return

  await page.evaluate(async ({ ids }) => {
    const supabase = (window as any).supabase
    for (const id of ids) {
      const { error: ledgerError } = await supabase.from('stock_ledger').delete().eq('item_id', id)
      if (ledgerError) throw ledgerError
      const { error } = await supabase.from('items').delete().eq('id', id)
      if (error) throw error
    }
  }, { ids: itemIds })

  await page.reload()
  await expect(page.locator('[data-testid^="inventory-row-"]', { hasText: name })).not.toBeVisible()
}

test.describe('Inventory screen verification checklist', () => {
  test.beforeEach(async ({ page }) => {
    await deleteTestItem(page, TEST_ITEM_NAME)
  })

  test('cross-screen item creation, stock propagation, low stock, edit, validation, cleanup', async ({ page }) => {
    // --- 2. Cross-screen item creation ---
    await page.goto('/inventory')
    await page.getByTestId('add-item-button').click()

    await page.getByTestId('item-name-input').fill(TEST_ITEM_NAME)
    await page.getByTestId('item-price-input').fill('99')

    const categorySelect = page.getByTestId('item-category-select')
    const options = await categorySelect.locator('option').allInnerTexts()
    if (options.length > 1) {
      await categorySelect.selectOption({ index: 1 })
    }
    await page.getByTestId('item-track-stock-checkbox').check()
    await page.getByTestId('item-save-button').click()

    // 2c. Confirm new row appears without refresh.
    await expect(page.getByTestId('item-name-input')).not.toBeVisible()
    const row = await getInventoryRow(page, TEST_ITEM_NAME)
    await expect(row).toBeVisible()
    await expect(row.getByTestId('item-stock')).toHaveText('0')

    const itemId = await getItemIdFromRow(row)

    // 2d-e. Confirm item appears on /pos without refresh.
    await page.goto('/pos')
    const posCard = await getPosCard(page, TEST_ITEM_NAME)
    await expect(posCard).toBeVisible()
    await expect(posCard.getByTestId('pos-card-price')).toHaveText('Rs 99.00')
    await expect(posCard.getByTestId('pos-card-stock')).toHaveText('Stock: 0')

    // --- 3. Stock adjustment propagation ---
    await page.goto('/inventory')
    const stockRow = await getInventoryRow(page, TEST_ITEM_NAME)
    await expect(stockRow.getByTestId('item-stock')).toHaveText('0')

    await stockRow.getByTestId('adjust-stock-button').click()
    await page.getByTestId('adjust-direction-select').selectOption('in')
    await page.getByTestId('adjust-qty-input').fill('25')
    await page.getByTestId('adjust-save-button').click()

    // 3c. Inventory shows 25 without refresh.
    await expect(page.getByTestId('adjust-qty-input')).not.toBeVisible()
    await expect(stockRow.getByTestId('item-stock')).toHaveText('25')

    // 3d. POS shows 25 without refresh.
    await page.goto('/pos')
    await expect((await getPosCard(page, TEST_ITEM_NAME)).getByTestId('pos-card-stock')).toHaveText('Stock: 25')

    // 3e. Adjust down by 20; both screens reflect 5.
    await page.goto('/inventory')
    const rowForDown = await getInventoryRow(page, TEST_ITEM_NAME)
    await rowForDown.getByTestId('adjust-stock-button').click()
    await page.getByTestId('adjust-direction-select').selectOption('out')
    await page.getByTestId('adjust-qty-input').fill('20')
    await page.getByTestId('adjust-save-button').click()
    await expect(rowForDown.getByTestId('item-stock')).toHaveText('5')

    await page.goto('/pos')
    await expect((await getPosCard(page, TEST_ITEM_NAME)).getByTestId('pos-card-stock')).toHaveText('Stock: 5')

    // 3f. Direct stock_ledger query: exactly 2 rows, +25 and -20.
    const ledgerRows = await page.evaluate(async ({ id }) => {
      const { data, error } = await (window as any).supabase
        .from('stock_ledger')
        .select('delta_qty')
        .eq('item_id', id)
        .order('created_at', { ascending: true })
      if (error) throw error
      return data
    }, { id: itemId })

    expect(ledgerRows).toHaveLength(2)
    expect(Number(ledgerRows[0].delta_qty)).toBe(25)
    expect(Number(ledgerRows[1].delta_qty)).toBe(-20)

    // --- 4. Low stock badge ---
    await page.goto('/inventory')
    const rowForLow = await getInventoryRow(page, TEST_ITEM_NAME)
    await rowForLow.getByTestId('adjust-stock-button').click()
    await page.getByTestId('adjust-direction-select').selectOption('out')
    await page.getByTestId('adjust-qty-input').fill('2')
    await page.getByTestId('adjust-save-button').click()
    await expect(rowForLow.getByTestId('item-stock')).toHaveText('3')
    await expect(rowForLow.getByTestId('low-stock-badge')).toBeVisible()
    await expect(rowForLow.getByTestId('low-stock-badge')).toHaveText('Low Stock')

    // Confirm a non-low-stock item does NOT show the badge.
    const firstNonTestRow = page.locator('[data-testid^="inventory-row-"]').filter({ hasNotText: TEST_ITEM_NAME }).first()
    await expect(firstNonTestRow.getByTestId('low-stock-badge')).not.toBeVisible()

    // --- 5. Edit flow ---
    await rowForLow.getByTestId('edit-button').click()
    await page.getByTestId('item-price-input').fill('149')
    await page.getByTestId('item-save-button').click()
    await expect(page.getByTestId('item-price-input')).not.toBeVisible()
    await expect(rowForLow.getByTestId('item-price')).toHaveText('Rs 149.00')

    await page.goto('/pos')
    await expect((await getPosCard(page, TEST_ITEM_NAME)).getByTestId('pos-card-price')).toHaveText('Rs 149.00')

    // --- 6. Form validation ---
    await page.goto('/inventory')
    await page.getByTestId('add-item-button').click()
    await page.getByTestId('item-name-input').fill('')
    await page.getByTestId('item-price-input').fill('10')
    await page.getByTestId('item-save-button').click()
    await expect(page.getByTestId('item-name-input')).toBeVisible()
    await expect(page.locator('text=Name is required')).toBeVisible()

    const beforeEmpty = await page.evaluate(async () => {
      const { data, error } = await (window as any).supabase
        .from('items')
        .select('id')
        .ilike('name', 'VALIDATION EMPTY TEST')
      if (error) throw error
      return data
    })
    expect(beforeEmpty).toHaveLength(0)

    await page.getByTestId('item-name-input').fill('VALIDATION EMPTY TEST')
    await page.getByTestId('item-price-input').fill('-5')
    await page.getByTestId('item-save-button').click()
    await expect(page.getByTestId('item-price-input')).toBeVisible()
    await expect(page.locator('text=Price cannot be negative')).toBeVisible()

    const beforeNegative = await page.evaluate(async () => {
      const { data, error } = await (window as any).supabase
        .from('items')
        .select('id')
        .ilike('name', 'VALIDATION EMPTY TEST')
      if (error) throw error
      return data
    })
    expect(beforeNegative).toHaveLength(0)

    // Close modal.
    await page.getByRole('button', { name: 'Cancel' }).click()

    // --- 7. Cleanup ---
    await deleteTestItem(page, TEST_ITEM_NAME)
    await page.goto('/pos')
    await expect(page.locator('[data-testid^="pos-item-"]', { hasText: TEST_ITEM_NAME })).not.toBeVisible()
  })
})
