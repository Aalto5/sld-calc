/**
 * The builder opens its preset manager by itself while no preset is loaded. On wide layouts a
 * click on the page behind it must close it and still reach what was clicked: the trait
 * optimization "run" button used to swallow its first click. On narrow layouts the manager is a
 * centred dialog and a click outside only closes it. Checked in the legacy page and in the app's
 * builder iframe, which run the same legacy code.
 */
import type { Frame, Page } from '@playwright/test'
import { expect, gotoApp, gotoLegacy, nexusStorage, test } from './helpers'

type Host = 'legacy' | 'app'

function builderFrame(appPage: Page): Frame {
  const frame = appPage.frames().find((candidate) => candidate.url().includes('nexusEmbed=builder'))
  if (!frame) throw new Error('builder iframe not found')
  return frame
}

/** Opens the builder; returns the page to click on and the document that runs the builder. */
async function openBuilder(host: Host, legacyPage: Page, appPage: Page): Promise<{ page: Page; doc: Page | Frame }> {
  if (host === 'legacy') {
    await gotoLegacy(legacyPage)
    return { page: legacyPage, doc: legacyPage }
  }
  await gotoApp(appPage, '/builder')
  return { page: appPage, doc: builderFrame(appPage) }
}

/** Sum of invested trait levels. INV is a script-level binding of the builder, not a window property. */
const investedLevels = (doc: Page | Frame) =>
  doc.evaluate<number>('Object.values(INV).reduce((sum, value) => sum + (Number(value) || 0), 0)')

async function setStartSp(doc: Page | Frame, value: string): Promise<void> {
  await doc.locator('#sp').fill(value)
  await doc.locator('#sp').dispatchEvent('change')
}

/** A real mouse click at the centre of the element, wherever the pointer lands. */
async function clickAt(page: Page, doc: Page | Frame, selector: string): Promise<void> {
  const box = await doc.locator(selector).boundingBox()
  if (!box) throw new Error(`${selector} is not on screen`)
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
}

test.describe('trait optimization while the preset manager is open', () => {
  // A desktop layout: at 1280×720 and below the builder switches to tabs, with traits on their own tab.
  test.use({ seed: nexusStorage({ lastMainView: 'builder' }), viewport: { width: 1440, height: 900 } })

  for (const host of ['legacy', 'app'] as const) {
    test(`${host}: the first click on run closes the manager and optimizes`, async ({ legacyPage, appPage }) => {
      const { page, doc } = await openBuilder(host, legacyPage, appPage)
      const overlay = doc.locator('#traitPresetManagerOverlay')
      await expect(overlay).toBeVisible()
      await setStartSp(doc, '3000')
      expect(await investedLevels(doc)).toBe(0)

      await clickAt(page, doc, '[data-action="optimizeSP"]')
      await expect(overlay).toBeHidden()
      await expect.poll(() => investedLevels(doc)).toBeGreaterThan(0)
    })

    test(`${host}: a click on an input behind the manager focuses it`, async ({ legacyPage, appPage }) => {
      const { page, doc } = await openBuilder(host, legacyPage, appPage)
      await expect(doc.locator('#traitPresetManagerOverlay')).toBeVisible()
      await clickAt(page, doc, '#sp')
      await expect(doc.locator('#traitPresetManagerOverlay')).toBeHidden()
      await expect(doc.locator('#sp')).toBeFocused()
    })

    test(`${host}: running with nothing to invest says so`, async ({ legacyPage, appPage }) => {
      const { page, doc } = await openBuilder(host, legacyPage, appPage)
      await expect(doc.locator('#sp')).toHaveValue('0')
      await clickAt(page, doc, '[data-action="optimizeSP"]')
      await expect(doc.locator('#toastRoot .toast.warn strong')).toHaveText('투자할 특성 없음')
      await expect(doc.locator('#toastRoot .toast.warn span')).toHaveText('남은 SP·EP·RP·혼과 종료 구간을 확인해 주세요.')
      expect(await investedLevels(doc)).toBe(0)
    })
  }

  test('narrow layout: a click outside the dialog only closes it', async ({ legacyPage }) => {
    await legacyPage.setViewportSize({ width: 760, height: 900 })
    await gotoLegacy(legacyPage)
    const overlay = legacyPage.locator('#traitPresetManagerOverlay')
    await expect(overlay).toBeVisible()
    // Find a text input under the backdrop, outside the dialog.
    const point = await legacyPage.evaluate(() => {
      const overlayEl = document.getElementById('traitPresetManagerOverlay')!
      const panel = overlayEl.querySelector('.trait-preset-panel')!.getBoundingClientRect()
      overlayEl.style.visibility = 'hidden'
      try {
        for (let y = 60; y < innerHeight - 10; y += 12) {
          for (let x = 10; x < innerWidth - 10; x += 12) {
            if (x >= panel.left && x <= panel.right && y >= panel.top && y <= panel.bottom) continue
            const input = document.elementFromPoint(x, y)?.closest('input[type="text"], input:not([type])')
            if (input?.id) return { x, y, id: input.id }
          }
        }
        return null
      } finally {
        overlayEl.style.visibility = ''
      }
    })
    expect(point, 'a text input outside the dialog').not.toBeNull()
    await legacyPage.mouse.click(point!.x, point!.y)
    await expect(overlay).toBeHidden()
    await expect(legacyPage.locator(`#${point!.id}`)).not.toBeFocused()
  })
})

/*
 * English display translates option text, and an <option> without a value attribute takes its
 * value from its text: the end tier read "Rookie" instead of "루키" and the optimizer found no
 * traits. The translator now pins the Korean text as the value before translating.
 */
test.describe('English display keeps Korean option values', () => {
  test.use({ seed: nexusStorage({ lastMainView: 'builder', language: 'en' }), viewport: { width: 1440, height: 900 } })

  for (const host of ['legacy', 'app'] as const) {
    test(`${host}: the run button optimizes in English`, async ({ legacyPage, appPage }) => {
      const { page, doc } = await openBuilder(host, legacyPage, appPage)
      await expect(doc.locator('#optTier option:checked')).toHaveText('Rookie')
      expect(await doc.locator('#optTier').inputValue()).toBe('루키')
      await setStartSp(doc, '3000')
      await clickAt(page, doc, '[data-action="optimizeSP"]')
      await expect.poll(() => investedLevels(doc)).toBeGreaterThan(0)
    })
  }

  test('legacy: values stay Korean, are saved in Korean, and switching back removes the pins', async ({ legacyPage }) => {
    const ids = ['optTier', 'utilOptTier', 'raceOpt', 'diff']
    const values = () => legacyPage.evaluate((list) => list.map((id) => (document.getElementById(id) as HTMLSelectElement).value), ids)
    await gotoLegacy(legacyPage)
    await expect(legacyPage.locator('#optTier option:checked')).toHaveText('Rookie')
    await expect(legacyPage.locator('#raceOpt option', { hasText: 'Terran Bionic' })).toHaveAttribute('value', '테란 바이오닉')

    await legacyPage.locator('#optTier').selectOption({ label: 'Master' })
    expect(await legacyPage.locator('#optTier').inputValue()).toBe('마스터')
    const savedState = () =>
      legacyPage.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('gbd_dps_calculator:')).map((key) => localStorage.getItem(key)).join('\n'))
    await expect.poll(savedState).toContain('"optTier":"마스터"')
    expect(await savedState()).not.toContain('"optTier":"Master"')
    const inEnglish = await values()
    expect(inEnglish.join(' ')).not.toMatch(/Rookie|Master|Terran/)

    await legacyPage.locator('#btnLanguage').click()
    await expect(legacyPage.locator('html')).toHaveAttribute('lang', 'ko')
    await expect(legacyPage.locator('#optTier option:checked')).toHaveText('마스터')
    expect(await values()).toEqual(inEnglish)
    // The pins are gone: the markup is back to the authored options.
    await expect(legacyPage.locator('#optTier option[value], #utilOptTier option[value]')).toHaveCount(0)
  })
})
