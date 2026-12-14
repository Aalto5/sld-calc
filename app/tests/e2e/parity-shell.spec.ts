/**
 * Parity of the shell: header, pop-out menu, font size, language, navigation rules, builder
 * host, toasts and boot screen, legacy main window (/site/) against the app (/site/next/).
 */
import type { Frame, Page } from '@playwright/test'
import {
  appUrl,
  expect,
  expectRegionParity,
  expectVisualParity,
  forEachViewport,
  gotoApp,
  gotoLegacy,
  legacyUrl,
  nexusStorage,
  readStorage,
  settle,
  test,
  VIEWPORTS,
  waitForAppReady,
  waitForLegacyReady,
  waitForStorage,
  type RegionParityOptions,
  type ViewportPreset,
} from './helpers'

type View = 'unitboard' | 'checklist' | 'builder'
type Lang = 'ko' | 'en'

const ROUTES: Record<View, string> = { unitboard: '/', checklist: '/checklist', builder: '/builder' }

/** Legacy shows "· V4", the app "· V5": compare the label without the version number. */
const HEADER_OPTIONS: RegionParityOptions = {
  text: (text, { node }) => (node.id === 'nexusHeaderVersion' ? text.replace(/V\d+$/, 'V#') : text),
}

/** Opens the same view in both apps (legacy has no URL per view: it restores or switches). */
async function openView(legacyPage: Page, appPage: Page, view: View): Promise<void> {
  await gotoLegacy(legacyPage)
  if (view === 'checklist') {
    await legacyPage.locator('#btnViewChecklist').click()
    await legacyPage.mouse.move(0, 0)
  }
  await gotoApp(appPage, ROUTES[view])
}

function seedFor(view: View, lang: Lang) {
  return nexusStorage({
    save: { active: { '특공대 레이너': 1 } },
    lastMainView: view === 'builder' ? 'builder' : 'unitboard',
    language: lang,
  })
}

/** The <html> state the legacy CSS reads. */
function htmlState(page: Page) {
  return page.evaluate(() => {
    const html = document.documentElement
    const classes = ['nexus-builder-active', 'nexus-lang-en', 'nexus-booting', 'nexus-boot-error', 'nexus-tab-focus'].filter((name) => html.classList.contains(name))
    return { classes, pivot: html.dataset.pivotColumns ?? null, fs: html.style.getPropertyValue('--fs-scale') }
  })
}

/** The legacy lang bug (nexus/app.js:2503 resets lang="ko" after i18n chose English). */
async function undoLegacyLangBug(legacyPage: Page): Promise<void> {
  await legacyPage.evaluate(() => {
    if (document.documentElement.classList.contains('nexus-lang-en')) document.documentElement.lang = 'en'
  })
}

/* ── 1 · Header region and pixels: 3 viewports × ko/en × 3 views ── */

forEachViewport(test, (viewport: ViewportPreset) => {
  for (const lang of ['ko', 'en'] as const) {
    for (const view of ['unitboard', 'checklist', 'builder'] as const) {
      test.describe(`${lang} ${view}`, () => {
        test.use({ seed: seedFor(view, lang) })

        test('header DOM and pixels', async ({ legacyPage, appPage }) => {
          await openView(legacyPage, appPage, view)
          await expectRegionParity(legacyPage, appPage, '#globalHeader', HEADER_OPTIONS)
          await expectRegionParity(legacyPage, appPage, '#independentWindowMenu')
          expect(await htmlState(appPage)).toEqual(await htmlState(legacyPage))
          if (lang === 'en') {
            // The app keeps lang="en"; legacy's reset makes its generic sans-serif buttons
            // (건의하기, EN/KO) use the Korean font. Undo the bug to compare the rest.
            expect(await legacyPage.evaluate(() => document.documentElement.lang)).toBe('ko')
            expect(await appPage.evaluate(() => document.documentElement.lang)).toBe('en')
            await undoLegacyLangBug(legacyPage)
          }
          await expectVisualParity(legacyPage, appPage, {
            selector: '#globalHeader',
            // The version label is the only intended difference.
            mask: ['#nexusHeaderVersion'],
            // Touch tablets: a few anti-aliased pixels on the preset button's rounded corner.
            maxDiffRatio: view === 'builder' ? 0.0002 : 0,
          })
        })
      })
    }
  }
})

/* ── 2 · Font size popup ── */

test.describe('font size popup', () => {
  test.use({ seed: nexusStorage({ fontScale: 1.1 }) })

  test('opens, steps the scale (pointer and keyboard), stores it and closes', async ({ legacyPage, appPage }) => {
    await gotoLegacy(legacyPage)
    await gotoApp(appPage)
    const pages = [legacyPage, appPage]
    for (const page of pages) await page.locator('#btnFontSizePopup').click()
    for (const page of pages) await expect(page.locator('#fontSizePopup')).toBeVisible()
    await expectRegionParity(legacyPage, appPage, '#globalHeader', HEADER_OPTIONS)
    await expectVisualParity(legacyPage, appPage, { clip: { x: 1100, y: 0, width: 340, height: 200 }, maxDiffRatio: 0 })

    // A mouse click is one step through pointerdown (the click itself is ignored).
    for (const page of pages) {
      await page.locator('[data-action="increaseFont"]').click()
      await page.locator('[data-action="increaseFont"]').click()
    }
    // A keyboard activation steps once.
    for (const page of pages) {
      await page.locator('[data-action="decreaseFont"]').focus()
      await page.keyboard.press('Enter')
    }
    const expected = String(1.1 + 0.05 + 0.05 - 0.05)
    for (const page of pages) await waitForStorage(page, 'nexusFontScaleV2', expected)
    expect(await htmlState(appPage)).toEqual(await htmlState(legacyPage))
    expect((await htmlState(appPage)).fs).toBe(expected)
    for (const page of pages) await expect(page.locator('#fontSizeLabel')).toHaveText('115%')
    await expectRegionParity(legacyPage, appPage, '#globalHeader', HEADER_OPTIONS)

    // Holding repeats: one step, then after 600 ms every 300 ms.
    for (const page of pages) {
      const box = (await page.locator('[data-action="decreaseFont"]').boundingBox())!
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      await page.mouse.down()
      await page.waitForTimeout(1050)
      await page.mouse.up()
    }
    const held = await Promise.all(pages.map((page) => readStorage(page, { keys: ['nexusFontScaleV2'] })))
    expect(held[1]).toEqual(held[0])
    expect(Number(held[0]!.nexusFontScaleV2)).toBeLessThan(1.15)

    // Escape closes it and returns focus to the trigger.
    for (const page of pages) {
      await page.keyboard.press('Escape')
      await expect(page.locator('#fontSizePopup')).toBeHidden()
      expect(await page.evaluate(() => document.activeElement?.id)).toBe('btnFontSizePopup')
    }
    // An outside click closes it too.
    for (const page of pages) {
      await page.locator('#btnFontSizePopup').click()
      await page.mouse.click(700, 400)
      await expect(page.locator('#fontSizePopup')).toBeHidden()
    }
    await expectRegionParity(legacyPage, appPage, '#globalHeader', HEADER_OPTIONS)
  })
})

/* ── 3 · Language toggle ── */

test.describe('language toggle', () => {
  test.use({ seed: nexusStorage({}) })

  test('switches to English and back, in storage, on <html> and in the header', async ({ legacyPage, appPage }) => {
    await gotoLegacy(legacyPage)
    await gotoApp(appPage)
    const pages = [legacyPage, appPage]
    for (const page of pages) await page.locator('#btnLanguage').click()
    for (const page of pages) {
      await waitForStorage(page, 'nexusLanguage', 'en')
      await expect(page.locator('html')).toHaveClass(/nexus-lang-en/)
      await expect(page.locator('#btnLanguage')).toBeEnabled()
      await expect(page.locator('#btnLanguage .gh-lang-code')).toHaveText('KO')
      await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    }
    await settle(legacyPage)
    await settle(appPage)
    expect(await htmlState(appPage)).toEqual(await htmlState(legacyPage))
    await expectRegionParity(legacyPage, appPage, '#globalHeader', HEADER_OPTIONS)
    await expectRegionParity(legacyPage, appPage, '#independentWindowMenu')
    for (const page of pages) await page.mouse.move(0, 400)
    await expectVisualParity(legacyPage, appPage, { selector: '#globalHeader', mask: ['#nexusHeaderVersion'], maxDiffRatio: 0 })
    expect(await appPage.title()).toBe(await legacyPage.title())

    for (const page of pages) await page.locator('#btnLanguage').click()
    for (const page of pages) {
      await waitForStorage(page, 'nexusLanguage', 'ko')
      await expect(page.locator('html')).not.toHaveClass(/nexus-lang-en/)
      await expect(page.locator('html')).toHaveAttribute('lang', 'ko')
    }
    await expectRegionParity(legacyPage, appPage, '#globalHeader', HEADER_OPTIONS)
    expect(await appPage.title()).toBe(await legacyPage.title())
  })
})

/* ── 4 · Pop-out menu ── */

interface OpenCall {
  url: string
  name: string
  features: string
  /** The builder state was saved before the window opened. */
  saved: boolean
}

/** Replaces window.open: records the calls and returns a fake open window (or null: blocked). */
async function stubWindowOpen(page: Page, blocked = false): Promise<void> {
  await page.evaluate((blockedFlag) => {
    const w = window as unknown as { __opens: unknown[] }
    w.__opens = []
    window.open = ((url?: string | URL, name?: string, features?: string) => {
      w.__opens.push({ url: String(url), name: String(name), features: String(features), saved: localStorage.getItem('gbd_dps_calculator:personal_state') !== null })
      return blockedFlag ? null : ({ closed: false, focus() {} } as unknown as Window)
    }) as typeof window.open
  }, blocked)
}

function openCalls(page: Page): Promise<OpenCall[]> {
  return page.evaluate(() => (window as unknown as { __opens: OpenCall[] }).__opens)
}

/** The app opens its own materials window where legacy opened ?nexusStandalone=build. */
function legacyToAppCall(call: OpenCall, origin: string): OpenCall {
  const url = call.url === `${origin}${legacyUrl('?nexusStandalone=build')}` ? `${origin}${appUrl('/popout/materials')}` : call.url
  return { ...call, url }
}

async function clickMenu(page: Page, view: string): Promise<void> {
  await page.locator('#btnBuildStandalone').click()
  await expect(page.locator('#independentWindowMenu')).toBeVisible()
  await page.locator(`#independentWindowMenu [data-window-view="${view}"]`).click()
  await expect(page.locator('#independentWindowMenu')).toBeHidden()
}

test.describe('pop-out menu', () => {
  test.use({ seed: nexusStorage({}) })

  test('opens beside its button and opens the same windows', async ({ legacyPage, appPage, baseURL }) => {
    await gotoLegacy(legacyPage)
    await gotoApp(appPage)
    const pages = [legacyPage, appPage]
    for (const page of pages) {
      await stubWindowOpen(page)
      await page.locator('#btnBuildStandalone').click()
      await expect(page.locator('#independentWindowMenu')).toBeVisible()
      await page.mouse.move(0, 400)
    }
    await expectRegionParity(legacyPage, appPage, '#independentWindowMenu')
    await expectRegionParity(legacyPage, appPage, '#globalHeader', HEADER_OPTIONS)
    const menuBox = await Promise.all(pages.map((page) => page.locator('#independentWindowMenu').boundingBox()))
    expect(menuBox[1]).toEqual(menuBox[0])
    await expectVisualParity(legacyPage, appPage, { clip: { x: 1000, y: 0, width: 440, height: 400 }, mask: ['#nexusHeaderVersion'], maxDiffRatio: 0 })

    // An outside click closes it.
    for (const page of pages) {
      await page.mouse.click(700, 500)
      await expect(page.locator('#independentWindowMenu')).toBeHidden()
    }
    // Every entry, then nexus/both/all again: their open windows are focused, not reopened.
    for (const view of ['nexus', 'board', 'utility', 'both', 'all', 'nexus', 'both', 'all']) {
      for (const page of pages) await clickMenu(page, view)
    }
    const origin = new URL(baseURL!).origin
    const legacyCalls = (await openCalls(legacyPage)).map((call) => legacyToAppCall(call, origin))
    const appCalls = await openCalls(appPage)
    expect(appCalls).toEqual(legacyCalls)
    expect(appCalls.map((call) => call.name)).toEqual(['nexusBuildStandalone', '_blank', '_blank', 'nexusBuilderBothStandalone', 'nexusCombinedStandalone'])
    // The materials window marks the button.
    await expectRegionParity(legacyPage, appPage, '#globalHeader', HEADER_OPTIONS)
    await expect(appPage.locator('#btnBuildStandalone')).toHaveClass(/is-active/)
  })
})

test.describe('pop-out menu in the builder view', () => {
  test.use({ seed: nexusStorage({ lastMainView: 'builder' }) })

  test('saves the builder state before opening a builder window', async ({ legacyPage, appPage, baseURL }) => {
    await gotoLegacy(legacyPage)
    await gotoApp(appPage, '/builder')
    const pages = [legacyPage, appPage]
    for (const page of pages) {
      await stubWindowOpen(page)
      await page.evaluate(() => localStorage.removeItem('gbd_dps_calculator:personal_state'))
      await clickMenu(page, 'board')
    }
    const origin = new URL(baseURL!).origin
    const legacyCalls = (await openCalls(legacyPage)).map((call) => legacyToAppCall(call, origin))
    expect(legacyCalls).toEqual([{ url: `${origin}${legacyUrl('?dpsWindow=board')}`, name: '_blank', features: 'popup=yes,width=620,height=690,resizable=yes,scrollbars=yes', saved: true }])
    expect(await openCalls(appPage)).toEqual(legacyCalls)
  })
})

/* ── 5 · Toasts ── */

test.describe('toasts', () => {
  test.use({ seed: nexusStorage({}) })

  test('the blocked pop-up warnings: markup, dedupe, close', async ({ legacyPage, appPage }) => {
    await gotoLegacy(legacyPage)
    await gotoApp(appPage)
    const pages = [legacyPage, appPage]
    for (const page of pages) await stubWindowOpen(page, true)
    // board and utility share one text: the second is not repeated.
    for (const view of ['board', 'utility', 'nexus', 'all']) {
      for (const page of pages) await clickMenu(page, view)
    }
    for (const page of pages) {
      await expect(page.locator('#toastRoot .toast.show')).toHaveCount(3)
      expect(await page.locator('#toastRoot').evaluate((root) => root.matches(':popover-open'))).toBe(true)
    }
    await expectRegionParity(legacyPage, appPage, '#toastRoot')
    for (const page of pages) await page.mouse.move(0, 400)
    await expectVisualParity(legacyPage, appPage, { selector: '#toastRoot', maxDiffRatio: 0 })

    for (const page of pages) await page.locator('#toastRoot .toast-close').first().click()
    for (const page of pages) await expect(page.locator('#toastRoot .toast')).toHaveCount(2)
    await expectRegionParity(legacyPage, appPage, '#toastRoot')
  })

  test.describe('in English', () => {
    test.use({ seed: nexusStorage({ language: 'en' }) })

    test('default title and texts are translated', async ({ legacyPage, appPage }) => {
      await gotoLegacy(legacyPage)
      await gotoApp(appPage)
      for (const page of [legacyPage, appPage]) {
        await stubWindowOpen(page, true)
        await clickMenu(page, 'all')
        await expect(page.locator('#toastRoot .toast.show')).toHaveCount(1)
      }
      // Legacy keys the toast by its Korean source text, the app by the displayed text.
      await expectRegionParity(legacyPage, appPage, '#toastRoot', { ignoreAttributes: ['data-toast-key'] })
    })
  })
})

/* ── 6 · Navigation rules ── */

function historyLength(page: Page): Promise<number> {
  return page.evaluate(() => history.length)
}

test.describe('remembered builder view', () => {
  test.use({ seed: nexusStorage({ lastMainView: 'builder' }) })

  test('a main window opened on the unit board shows the builder', async ({ legacyPage, appPage }) => {
    await gotoLegacy(legacyPage)
    const entries = await historyLength(appPage)
    await gotoApp(appPage, '/')
    expect(new URL(appPage.url()).pathname).toBe(appUrl('/builder'))
    // The redirect replaces the entry: one navigation, one new history entry.
    expect(await historyLength(appPage)).toBe(entries + 1)
    await expectRegionParity(legacyPage, appPage, '#globalHeader', HEADER_OPTIONS)
    for (const page of [legacyPage, appPage]) await expect(page.locator('#mainLayout')).toBeHidden()

    // Switching away remembers the unit board (the checklist counts as the unit board).
    for (const page of [legacyPage, appPage]) {
      await page.locator('#btnViewChecklist').click()
      await waitForStorage(page, 'nexusLastMainView', 'unitboard')
    }
    expect(new URL(appPage.url()).pathname).toBe(appUrl('/checklist'))
    await expectRegionParity(legacyPage, appPage, '#globalHeader', HEADER_OPTIONS)
    expect(await htmlState(appPage)).toEqual(await htmlState(legacyPage))
  })
})

test.describe('legacy window URLs', () => {
  test.use({ seed: nexusStorage({}) })

  test('?nexusStandalone=build opens the materials pop-out route', async ({ appPage }) => {
    const entries = await historyLength(appPage)
    await appPage.goto(appUrl('/', 'nexusStandalone=build'))
    await waitForAppReady(appPage)
    const url = new URL(appPage.url())
    expect(url.pathname + url.search).toBe(appUrl('/popout/materials'))
    expect(await historyLength(appPage)).toBe(entries + 1)
  })

  for (const query of ['dpsWindow=board', 'dpsWindow=both', 'nexusStandalone=all&dpsWindow=both', 'nexusStandalone=all']) {
    test(`?${query} goes to the legacy page`, async ({ appPage }) => {
      const entries = await historyLength(appPage)
      await appPage.goto(appUrl('/checklist', query))
      await appPage.waitForURL((url) => url.pathname === legacyUrl())
      await waitForLegacyReady(appPage)
      expect(new URL(appPage.url()).search).toBe(`?${query}`)
      expect(await historyLength(appPage)).toBe(entries + 1)
    })
  }
})

/* ── 7 · Builder host ── */

function builderFrame(appPage: Page): Frame {
  const frame = appPage.frames().find((candidate) => candidate.url().includes('nexusEmbed=builder'))
  if (!frame) throw new Error('builder iframe not found')
  return frame
}

test.describe('builder route', () => {
  test.use({ seed: nexusStorage({ lastMainView: 'builder' }) })

  test('boots the iframe, mirrors the preset button and toggles the manager inside it', async ({ legacyPage, appPage }) => {
    await gotoLegacy(legacyPage)
    await gotoApp(appPage, '/builder')
    const frame = builderFrame(appPage)
    await expect(appPage.locator('#buildDirectPane')).toBeVisible()
    await expect(appPage.locator('#buildDirectPane')).not.toHaveClass(/dps-booting/)
    await expect(appPage.locator('#dpsBootScreen')).toBeHidden()
    // The iframe fills the pane below the header.
    const [pane, iframe] = await Promise.all([appPage.locator('#buildDirectPane').boundingBox(), appPage.locator('#buildDirectPane iframe').boundingBox()])
    expect(iframe).toEqual(pane)
    const legacyPane = await legacyPage.locator('#buildDirectPane').boundingBox()
    expect(pane).toEqual(legacyPane)

    const managerOpen = (target: Page | Frame) => target.locator('#traitPresetManagerOverlay').isVisible()
    await expectRegionParity(legacyPage, appPage, '#btnGlobalPreset')
    expect(await managerOpen(frame)).toBe(await managerOpen(legacyPage))

    // Toggle: closes (focus back on the header button), then opens again.
    for (const page of [legacyPage, appPage]) await page.locator('#btnGlobalPreset').click()
    await expect(legacyPage.locator('#traitPresetManagerOverlay')).toBeHidden()
    await expect(frame.locator('#traitPresetManagerOverlay')).toBeHidden()
    for (const page of [legacyPage, appPage]) {
      await expect(page.locator('#btnGlobalPreset')).toHaveAttribute('aria-expanded', 'false')
      await expect(page.locator('#btnGlobalPreset')).toBeFocused()
    }
    await expectRegionParity(legacyPage, appPage, '#btnGlobalPreset')
    for (const page of [legacyPage, appPage]) await page.locator('#btnGlobalPreset').click()
    await expect(legacyPage.locator('#traitPresetManagerOverlay')).toBeVisible()
    await expect(frame.locator('#traitPresetManagerOverlay')).toBeVisible()
    for (const page of [legacyPage, appPage]) await expect(page.locator('#btnGlobalPreset')).toHaveAttribute('aria-expanded', 'true')
    await expectRegionParity(legacyPage, appPage, '#btnGlobalPreset')

    // Leaving closes the manager and hides the builder; coming back reopens it (no preset applied).
    for (const page of [legacyPage, appPage]) await page.locator('#btnViewUnitboard').click()
    for (const page of [legacyPage, appPage]) {
      await expect(page.locator('#buildDirectPane')).toBeHidden()
      await expect(page.locator('#btnGlobalPreset')).toBeHidden()
      await expect(page.locator('#btnGlobalPreset')).toHaveAttribute('aria-expanded', 'false')
    }
    await expect(frame.locator('#traitPresetManagerOverlay')).toBeHidden()
    await expectRegionParity(legacyPage, appPage, '#globalHeader', HEADER_OPTIONS)
    expect(await htmlState(appPage)).toEqual(await htmlState(legacyPage))
    for (const page of [legacyPage, appPage]) await page.locator('#btnViewBuilder').click()
    await expect(legacyPage.locator('#traitPresetManagerOverlay')).toBeVisible()
    await expect(frame.locator('#traitPresetManagerOverlay')).toBeVisible()
    await expectRegionParity(legacyPage, appPage, '#globalHeader', HEADER_OPTIONS)
  })

  test('font size changes reach the builder at once', async ({ legacyPage, appPage }) => {
    await gotoLegacy(legacyPage)
    await gotoApp(appPage, '/builder')
    const frame = builderFrame(appPage)
    for (const page of [legacyPage, appPage]) {
      await page.locator('#btnFontSizePopup').click()
      await page.locator('[data-action="increaseFont"]').click()
    }
    const scale = (target: Page | Frame) => target.evaluate(() => document.getElementById('buildDirectPane')!.style.getPropertyValue('--app-font-scale'))
    expect(await scale(frame)).toBe('1.05')
    expect(await scale(frame)).toBe(await scale(legacyPage))
  })
})

/* ── 8 · Boot screen ── */

test.describe('boot screen', () => {
  test.use({ seed: nexusStorage({}) })

  test('is hidden once the app is ready', async ({ legacyPage, appPage }) => {
    await gotoLegacy(legacyPage)
    await gotoApp(appPage)
    await expectRegionParity(legacyPage, appPage, '#nexusBootScreen')
    expect(await htmlState(appPage)).toEqual(await htmlState(legacyPage))
  })

  test.describe('on a failed resource', () => {
    // One pattern: Playwright reads a list whose second item is an object (a RegExp) as a
    // [value, options] fixture tuple.
    test.use({ allowPageErrors: [/Failed to load resource|\[NEXUS nexus E1004\]/] })

    test('shows the error code and copies it', async ({ legacyPage, appPage }) => {
      // The header logo is a required image in both (legacy waitForResources).
      await legacyPage.route('**/site/asset/brand/favicon-64.png*', (route) => route.abort())
      await appPage.route('**/site/next/asset/brand/favicon-64.png*', (route) => route.abort())
      await legacyPage.goto(legacyUrl())
      await appPage.goto(appUrl('/'))
      for (const page of [legacyPage, appPage]) {
        await expect(page.locator('#nexusBootScreen')).toHaveAttribute('data-error', 'E1004')
        await expect(page.locator('html')).toHaveClass(/nexus-boot-error/)
      }
      await expectRegionParity(legacyPage, appPage, '#nexusBootScreen')
      expect(await htmlState(appPage)).toEqual(await htmlState(legacyPage))
      await expectVisualParity(legacyPage, appPage, { maxDiffRatio: 0 })

      for (const page of [legacyPage, appPage]) await page.locator('#nexusBootScreen .boot-action-btn').click()
      for (const page of [legacyPage, appPage]) await expect(page.locator('#nexusBootScreen .boot-action-btn')).toBeDisabled()
      await expectRegionParity(legacyPage, appPage, '#nexusBootScreen')
      for (const page of [legacyPage, appPage]) await expect(page.locator('#nexusBootScreen .boot-action-btn span')).toHaveText('오류 코드 복사', { timeout: 3000 })
    })
  })
})

/* ── 9 · Whole window ── */

test.describe('unit board window', () => {
  test.use({ seed: nexusStorage({ save: { active: { '특공대 레이너': 1 } } }) })

  test('full page at desktop', async ({ legacyPage, appPage }) => {
    await gotoLegacy(legacyPage)
    await gotoApp(appPage)
    await expectVisualParity(legacyPage, appPage, {
      fullPage: true,
      // The panels belong to other regions; the version label differs on purpose.
      mask: ['#panelLeft', '.build-inspector', '#nexusHeaderVersion'],
      maxDiffRatio: 0,
    })
  })
})
