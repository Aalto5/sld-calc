import { expect, test } from '@playwright/test'

test('the legacy site boots at /site/', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/site/')
  await page.waitForFunction(() => (window as unknown as { __nexusAppReady?: boolean }).__nexusAppReady === true)
  await expect(page.locator('html')).not.toHaveClass(/nexus-booting/)
  await expect(page.locator('#tabContent .unit-card').first()).toBeVisible()
  expect(errors).toEqual([])
})

test('the new app boots at /site/next/', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/site/next/')
  await expect(page.locator('html')).toHaveAttribute('data-app-ready', '1')
  await expect(page.locator('#mainLayout')).toHaveClass(/view-unitboard/)
  await page.goto('/site/next/checklist')
  await expect(page.locator('#mainLayout')).toHaveClass(/view-checklist/)
  expect(errors).toEqual([])
})
