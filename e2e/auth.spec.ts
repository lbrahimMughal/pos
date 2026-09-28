import { test, expect } from '@playwright/test'

const protectedPaths = ['/pos', '/inventory', '/reports', '/purchasing', '/transfers', '/stock-takes', '/customers', '/refunds', '/staff', '/settings/branding', '/pricing-tiers']

test('signed-out users are redirected from every protected route', async ({ page }) => {
  for (const path of protectedPaths) {
    await page.goto(path)
    await expect(page).toHaveURL(/\/login$/)
    await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible()
    await expect(page.getByTestId('location-switcher')).toHaveCount(0)
  }
  await page.getByRole('button', { name: 'Create an account', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Create account', exact: true })).toBeVisible()
  await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('autocomplete', 'new-password')
})
