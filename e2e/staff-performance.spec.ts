import { test, expect } from '@playwright/test'

test('staff performance derives current net sales across ranges and refunds', async ({ page }) => {
  const user = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', email: 'test@example.com' }
  const expires = Math.floor(Date.now() / 1000) + 3600
  const token = `${Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')}.${Buffer.from(JSON.stringify({ sub: user.id, exp: expires })).toString('base64url')}.test`
  await page.route('**/auth/v1/token**', route => route.fulfill({ json: { access_token: token, refresh_token: 'test-refresh', token_type: 'bearer', expires_in: 3600, expires_at: expires, user } }))
  const date = (days: number) => { const d = new Date(); d.setDate(d.getDate() - days); return d.toISOString() }
  const staff = [
    { id: 'paid', name: 'Commission Staff', commission_rate: 0.05, is_active: true },
    { id: 'none', name: 'No Commission', commission_rate: null, is_active: true },
    { id: 'inactive', name: 'Inactive Staff', commission_rate: 1, is_active: false },
  ]
  const orders = [
    { id: 'a', staff_id: 'paid', total: 1000, status: 'completed', created_at: date(0), refunds: [] as { total_refunded: number }[] },
    { id: 'b', staff_id: 'paid', total: 1000, status: 'completed', created_at: date(0), refunds: [] as { total_refunded: number }[] },
    { id: 'c', staff_id: 'paid', total: 200, status: 'completed', created_at: date(3), refunds: [] },
    { id: 'd', staff_id: 'paid', total: 400, status: 'completed', created_at: date(15), refunds: [] },
    { id: 'e', staff_id: 'none', total: 1000, status: 'completed', created_at: date(0), refunds: [] },
    { id: 'f', staff_id: 'paid', total: 9000, status: 'voided', created_at: date(0), refunds: [] },
  ]
  await page.route('**/rest/v1/**', async route => {
    const url = new URL(route.request().url())
    const table = url.pathname.split('/').pop()
    let body: unknown = []
    if (table === 'staff') body = staff
    if (table === 'tenants') body = { id: 'tenant', name: 'Test Store', settings: {} }
    if (table === 'orders' && url.searchParams.get('status') !== 'eq.held') {
      expect(url.searchParams.get('tenant_id')).toBe('eq.5c14b48a-1db6-4953-8f1a-d8e1835ef593')
      expect(url.searchParams.get('status')).toBe('in.(completed,partially_refunded)')
      const start = url.searchParams.getAll('created_at').find(v => v.startsWith('gte.'))!.slice(4)
      const offset = Number(url.searchParams.get('offset') ?? 0)
      const limit = Number(url.searchParams.get('limit') ?? 500)
      body = orders.filter(o => ['completed', 'partially_refunded'].includes(o.status) && o.created_at >= start).slice(offset, offset + limit)
    }
    await route.fulfill({ json: body })
  })
  await page.goto('/login')
  await page.getByLabel('Email', { exact: true }).fill(user.email)
  await page.getByLabel('Password', { exact: true }).fill('test-password')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).toHaveURL(/\/pos$/)
  await page.getByRole('link', { name: 'Staff', exact: true }).click()
  const section = page.getByRole('region', { name: 'Performance' })
  const paid = section.getByRole('row', { name: /Commission Staff/ })
  await section.getByRole('button', { name: 'Today', exact: true }).click()
  await expect(paid).toHaveText('Commission Staff2Rs 2000.00Rs 100.00')
  await expect(section.getByRole('row', { name: /No Commission/ })).toContainText('Rs 0.00')
  await expect(section.getByRole('row', { name: /Inactive Staff/ })).toHaveCount(0)
  orders[0].status = 'refunded'; orders[0].refunds = [{ total_refunded: 1000 }]
  await section.getByRole('button', { name: 'Last 7 Days', exact: true }).click()
  await expect(paid).toHaveText('Commission Staff2Rs 1200.00Rs 60.00')
  await section.getByRole('button', { name: 'Today', exact: true }).click()
  await expect(paid).toHaveText('Commission Staff1Rs 1000.00Rs 50.00')
  orders[1].status = 'partially_refunded'; orders[1].refunds = [{ total_refunded: 200 }, { total_refunded: 300 }]
  await section.getByRole('button', { name: 'Last 30 Days', exact: true }).click()
  await expect(paid).toHaveText('Commission Staff3Rs 1100.00Rs 55.00')
  await section.getByRole('button', { name: 'Today', exact: true }).click()
  await expect(paid).toHaveText('Commission Staff1Rs 500.00Rs 25.00')
  for (let i = 0; i < 1001; i++) orders.push({ id: `bulk-${i}`, staff_id: 'paid', total: 10, status: 'completed', created_at: date(0), refunds: [] })
  await section.getByRole('button', { name: 'Last 7 Days', exact: true }).click()
  await expect(paid).toHaveText('Commission Staff1003Rs 10710.00Rs 535.50')
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})
