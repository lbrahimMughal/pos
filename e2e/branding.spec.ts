import { createClient } from '@supabase/supabase-js'
import { expect, test } from '@playwright/test'

const DEMO_TENANT_ID = '5c14b48a-1db6-4953-8f1a-d8e1835ef593'
const PLACEHOLDER_LOGO =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

const supabase = createClient(
  'https://ndkmjdxabbehwdgmymcc.supabase.co',
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5ka21qZHhhYmJlaHdkZ215bWNjIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODk0OTA3OTAsImV4cCI6MjEwNTA2Njc5MH0.vgFppIl1hosQ-FXRx-LcxrScnCMG6-Xana03EIAH6pQ',
)

async function resetBranding() {
  const { error } = await supabase
    .from('tenants')
    .update({
      settings: {
        display_name: 'Demo Store',
        primary_color: '#2563eb',
        logo_url: null,
      },
    })
    .eq('id', DEMO_TENANT_ID)
  if (error) throw error
}

async function getCssPrimary(page) {
  return page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--color-primary').trim(),
  )
}

test.describe('Tenant branding', () => {
  test.beforeEach(async ({ page }) => {
    await resetBranding()
    await page.goto('/settings/branding')
    await page.getByTestId('branding-save').waitFor({ timeout: 10000 })
  })

  test.afterEach(async () => {
    await resetBranding()
  })

  test('reactive primary color, display name, logo_url, and persistence', async ({ page }) => {
    // Initial state from seeded tenant settings.
    await expect(page.getByTestId('topbar-business-name')).toHaveText('Demo Store')
    await expect(page.getByTestId('topbar-initial-badge')).toBeVisible()
    await expect(page.getByTestId('topbar-logo')).not.toBeVisible()
    expect(await getCssPrimary(page)).toBe('#2563eb')

    // Change primary color to red and save.
    await page.getByTestId('branding-primary-color').fill('#ef4444')
    await page.getByTestId('branding-save').click()
    await expect(page.getByTestId('branding-saved')).toBeVisible()
    await expect.poll(async () => getCssPrimary(page)).toBe('#ef4444')

    // Navigate to POS without reload and verify the Complete Sale button uses the new color.
    await page.goto('/pos')
    const buttonColor = await page.locator('button:has-text("Complete Sale")').evaluate((el) => {
      return getComputedStyle(el).backgroundColor
    })
    expect(buttonColor).toBe('rgb(239, 68, 68)')

    // Change display_name and verify TopBar updates reactively.
    await page.goto('/settings/branding')
    await page.getByTestId('branding-display-name').fill('Branded Store')
    await page.getByTestId('branding-save').click()
    await expect(page.getByTestId('topbar-business-name')).toHaveText('Branded Store')

    // Verify display_name propagates to other routes without refresh.
    await page.goto('/inventory')
    await expect(page.getByTestId('topbar-business-name')).toHaveText('Branded Store')
    await page.goto('/reports')
    await expect(page.getByTestId('topbar-business-name')).toHaveText('Branded Store')

    // Set a logo URL and verify it appears in the TopBar.
    await page.goto('/settings/branding')
    await page.getByTestId('branding-logo-url').fill(PLACEHOLDER_LOGO)
    await page.getByTestId('branding-save').click()
    await expect(page.getByTestId('topbar-logo')).toBeVisible()
    await expect(page.getByTestId('topbar-initial-badge')).not.toBeVisible()

    // Reload from scratch and confirm persistence.
    await page.reload()
    await expect(page.getByTestId('topbar-business-name')).toHaveText('Branded Store')
    await expect(page.getByTestId('topbar-logo')).toBeVisible()
    expect(await getCssPrimary(page)).toBe('#ef4444')
  })
})
