import { expect, test, type Page } from '@playwright/test'
import { APP_ROUTES, forEachViewport, gotoApp, gotoLegacy, test as parity } from './helpers'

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

/** What each route of the new app must show once it is ready (kept loose while screens are ported). */
const ROUTE_CHECKS: Record<(typeof APP_ROUTES)[number], (page: Page) => Promise<void>> = {
  '/': async (page) => {
    await expect(page.locator('#mainLayout')).toHaveClass(/\bview-unitboard\b/)
    await expect(page.locator('#mainLayout')).toBeVisible()
  },
  '/checklist': async (page) => {
    await expect(page.locator('#mainLayout')).toHaveClass(/\bview-checklist\b/)
    await expect(page.locator('#mainLayout')).toBeVisible()
  },
  '/builder': async (page) => {
    await expect(page.locator('#mainLayout')).toBeHidden()
    await expect(page.locator('#buildDirectPane')).toBeAttached()
  },
  '/popout/materials': async (page) => {
    await expect(page.locator('#mainLayout')).toBeAttached()
  },
}

// Page errors and console errors also fail these tests at fixture teardown (helpers/fixtures.ts).
forEachViewport(parity, () => {
  parity('the legacy site boots in main mode', async ({ legacyPage }) => {
    const errors = await gotoLegacy(legacyPage)
    expect(await legacyPage.evaluate(() => (window as unknown as { NEXUS_WINDOW_MODE?: string }).NEXUS_WINDOW_MODE)).toBe('main')
    await expect(legacyPage.locator('#globalHeader')).toBeVisible()
    await expect(legacyPage.locator('#mainLayout')).toHaveClass(/\bview-unitboard\b/)
    await expect(legacyPage.locator('#tabContent .unit-card').first()).toBeVisible()
    expect(errors).toEqual([])
  })

  for (const route of APP_ROUTES) {
    parity(`the new app boots at ${route}`, async ({ appPage }) => {
      const errors = await gotoApp(appPage, route)
      await ROUTE_CHECKS[route](appPage)
      expect(errors).toEqual([])
    })
  }
})
