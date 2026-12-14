/**
 * Parity of the "나의 조합" aside (aside.build-inspector) and of the materials pop-out
 * (/popout/materials vs legacy ?nexusStandalone=build).
 *
 *   E2E_PORT=3203 npx playwright test tests/e2e/parity-inspector.spec.ts [-g @desktop]
 *
 * - States: seeded saves compared DOM and pixels at the three viewports, in Korean and English.
 * - Flows: the same clicks on both pages; after each step the aside DOM and the stored
 *   nexusSaveData / nexusFavorites strings must match.
 * - Pop-out: DOM, title, html class and pixels at the legacy window size, then a main window of
 *   the same context changes nexusSaveData and the pop-out must follow without writing.
 */
import type { BrowserContext, Page } from '@playwright/test'
import {
  NEXUS_KEYS,
  VIEWPORTS,
  compareScreenshots,
  expect,
  expectRegionParity,
  expectVisualParity,
  forEachViewport,
  gotoApp,
  gotoLegacy,
  nexusStorage,
  readStorage,
  settle,
  takeShot,
  test,
  type SaveDataInput,
  type ViewportPreset,
} from './helpers'

type Lang = 'ko' | 'en'
const LANGS: readonly Lang[] = ['ko', 'en']

const ASIDE = 'aside.build-inspector'

/** A cart on every tab: stepper rows, one-time rows (×n, and none when paused), done rows. */
const CART: SaveDataInput = {
  active: { '특공대 레이너': 2, 아몬: 1, 과학선: 3, 광부: 1, 모한다르: 1 },
  paused: { '원시 케리건': 2, 나루드: 1, 셀렌디스: 3 },
  completedTargets: { '고르곤 전투 순양함': 1, 테라트론: 1, 구속실: 1 },
  completed: { 전쟁광: 3, 노바: 1, '짐 레이너': 1, 코브라: 2 },
}

interface Scenario {
  readonly name: string
  /** undefined: empty storage. */
  readonly save?: SaveDataInput
  /** Also compare the full-materials view (전체재료 전환). */
  readonly expand?: boolean
}

const SCENARIOS: readonly Scenario[] = [
  { name: 'empty cart' },
  { name: 'empty 선택 tab with paused units', save: { paused: { '원시 케리건': 1 } } },
  { name: '선택 tab', save: { ...CART, cartTab: 'active' } },
  { name: '보류 tab', save: { ...CART, cartTab: 'paused' } },
  { name: '완료 tab', save: { ...CART, cartTab: 'done' } },
  { name: 'full materials', save: { ...CART, cartTab: 'active' }, expand: true },
  {
    name: 'over-completion',
    save: { active: { '특공대 레이너': 1 }, completed: { 전쟁광: 40, 저격수: 40, '망치 경호대': 40, 노바: 3, 스투코프: 5, '짐 레이너': 2 } },
    expand: true,
  },
  { name: '공허포격기 slot', save: { active: { 모한다르: 1, 히페리온: 2, '공허의 구도자': 1 }, completed: { '공허 포격기': 2 } }, expand: true },
  { name: 'ARES', save: { active: { 과학선: 2, '드라켄 레이저 천공기': 1, 대천사: 1 }, completed: { ARES: 3, 코브라: 1 } }, expand: true },
]

function seedFor(save: SaveDataInput | undefined, lang: Lang) {
  return nexusStorage({ ...(save ? { save } : {}), language: lang })
}

/** Legacy translates the DOM after its dictionary loads; wait until the aside is English. */
async function waitForLegacyLanguage(page: Page, lang: Lang): Promise<void> {
  if (lang !== 'en') return
  await page.waitForFunction(() => {
    const h2 = document.querySelector('.build-overview h2')
    return document.documentElement.classList.contains('nexus-lang-en') && !!h2 && !/[가-힣]/.test(h2.textContent ?? '')
  })
  await settle(page)
}

async function openMain(legacyPage: Page, appPage: Page, lang: Lang): Promise<void> {
  await gotoLegacy(legacyPage)
  await waitForLegacyLanguage(legacyPage, lang)
  await gotoApp(appPage, '/')
}

/** Moves the pointer off the page so no hover state differs between the shots. */
async function parkPointer(...pages: Page[]): Promise<void> {
  for (const page of pages) await page.mouse.move(0, 0)
}

async function expectAsideParity(legacyPage: Page, appPage: Page): Promise<void> {
  await expectRegionParity(legacyPage, appPage, ASIDE)
}

/**
 * Shots measure this region only. The codex panel next to the aside changes how Chrome
 * composites it (with the legacy codex in place, the anti-aliasing of the aside's rounded
 * top-left corner differs by 3 pixels; hiding #panelLeft in legacy gives exactly the app's
 * pixels), and the fixed header covers the top of whatever sits under it after scrolling, which
 * depends on the height of the panels above. Both are left out on both sides.
 */
const ISOLATE_STYLE = '#panelLeft, #globalHeader { display: none !important; }'

/**
 * Desktop shows the aside as a box; narrower layouts dissolve it (display: contents). Exact
 * pixels, with one fresh pair of shots before failing: about one comparison in a hundred saw 2–6
 * anti-aliasing pixels differ and never again on a retake (no markup or style difference behind
 * them), while a real difference fails both.
 */
async function expectAsidePixels(legacyPage: Page, appPage: Page, viewport: ViewportPreset, name: string): Promise<void> {
  await parkPointer(legacyPage, appPage)
  const selectors = viewport.name === 'desktop' ? [ASIDE] : ['.build-overview', '#panelCart']
  for (const selector of selectors) {
    const shot = { selector, style: ISOLATE_STYLE }
    const first = await compareScreenshots(legacyPage, await takeShot(legacyPage, shot), await takeShot(appPage, shot), { attach: 'never' })
    if (first.pass) continue
    await expectVisualParity(legacyPage, appPage, { ...shot, name: `${name} ${selector}`, soft: true })
  }
}

async function nexusValues(page: Page): Promise<Record<string, string>> {
  return readStorage(page, { keys: [NEXUS_KEYS.saveData, NEXUS_KEYS.favorites] })
}

async function expectSameStorage(legacyPage: Page, appPage: Page, step: string): Promise<Record<string, string>> {
  await Promise.all([settle(legacyPage), settle(appPage)])
  const [legacy, app] = await Promise.all([nexusValues(legacyPage), nexusValues(appPage)])
  expect(app, `storage after: ${step}`).toEqual(legacy)
  return app
}

// ---------------------------------------------------------------------------------------------
// Seeded states

forEachViewport(test, (viewport) => {
  for (const lang of LANGS) {
    for (const scenario of SCENARIOS) {
      test.describe(`${scenario.name} (${lang})`, () => {
        test.use({ seed: seedFor(scenario.save, lang) })

        test(`aside matches legacy`, async ({ legacyPage, appPage }) => {
          await openMain(legacyPage, appPage, lang)
          await expectAsideParity(legacyPage, appPage)
          await expectAsidePixels(legacyPage, appPage, viewport, 'core')
          await expectSameStorage(legacyPage, appPage, 'boot')
          if (scenario.expand) {
            for (const page of [legacyPage, appPage]) await page.locator('#buildMaterialModeBtn').click()
            await expectAsideParity(legacyPage, appPage)
            await expectAsidePixels(legacyPage, appPage, viewport, 'full materials')
          }
        })
      })
    }
  }
})

// ---------------------------------------------------------------------------------------------
// Interaction flows

interface Step {
  readonly name: string
  readonly run: (page: Page) => Promise<void>
  /** The step must not change the stored strings (legacy saves a tab switch with the next commit). */
  readonly unchanged?: boolean
  /** Compare pixels after this step. */
  readonly shoot?: boolean
}

const click = (selector: string) => (page: Page) => page.locator(selector).first().click()
const tab = (key: 'active' | 'paused' | 'done'): Step => ({ name: `tab ${key}`, run: click(`#cartTabBar [data-tab="${key}"]`), unchanged: true })
const row = (action: string, uid: string): Step => ({ name: `${action} ${uid}`, run: click(`#cartListArea [data-action="${action}"][data-uid="${uid}"]`) })
const bulk = (action: string, shoot = false): Step => ({ name: action, run: click(`#cartHeaderActions [data-action="${action}"]`), shoot })
const stepper = (uid: string, delta: 1 | -1): Step => ({
  name: `stepper ${uid} ${delta}`,
  run: click(`#ci-${uid} [data-action="smartChange"][data-delta="${delta}"]`),
})

const ROW_FLOW: readonly Step[] = [
  stepper('특공대레이너', 1),
  stepper('과학선', -1),
  {
    name: 'stepper by keyboard',
    run: async (page) => {
      await page.locator('#ci-과학선 [data-delta="1"]').focus()
      await page.keyboard.press('Enter')
      // Legacy re-renders the list and drops focus; leave both pages unfocused.
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    },
  },
  row('pauseCartItem', '과학선'),
  tab('paused'),
  row('restorePausedUnit', '셀렌디스'),
  row('removePausedUnit', '원시케리건'),
  { ...tab('done'), shoot: true },
  row('restoreUnit', '구속실'),
  row('removeCompletedUnit', '테라트론'),
  tab('active'),
  row('removeActiveUnit', '모한다르'),
  { name: 'materials: full', run: click('#buildMaterialModeBtn'), unchanged: true, shoot: true },
  { name: 'materials: core', run: click('#buildMaterialModeBtn'), unchanged: true },
  { name: 'click outside the buttons', run: click('#panelCart h3'), unchanged: true },
  stepper('특공대레이너', -1),
  stepper('특공대레이너', -1),
  { ...stepper('특공대레이너', 1), shoot: true },
  // 셀렌디스 came back from 보류 with qty 3: stepping to 0 removes the row.
  stepper('셀렌디스', -1),
  stepper('셀렌디스', -1),
  stepper('셀렌디스', -1),
]

const BULK_FLOW: readonly Step[] = [
  tab('paused'),
  bulk('restoreAllPausedUnits'),
  tab('done'),
  bulk('restoreAllCompletedUnits', true),
  tab('active'),
  bulk('pauseAllActiveUnits', true),
  tab('paused'),
  bulk('clearCartItems', true),
]

const CLEAR_FLOW: readonly Step[] = [
  bulk('clearCartItems', true),
  tab('done'),
  bulk('clearCartItems'),
  tab('paused'),
  { ...bulk('clearCartItems'), shoot: true },
  tab('active'),
]

const FLOWS: readonly { name: string; steps: readonly Step[] }[] = [
  { name: 'row actions, tabs and the materials toggle', steps: ROW_FLOW },
  { name: 'bulk restore and pause', steps: BULK_FLOW },
  { name: 'bulk clear on every tab', steps: CLEAR_FLOW },
]

async function runFlow(legacyPage: Page, appPage: Page, viewport: ViewportPreset, steps: readonly Step[]): Promise<void> {
  let stored = await expectSameStorage(legacyPage, appPage, 'boot')
  for (const step of steps) {
    // Sequentially: each page's own update must land before the comparison.
    await step.run(legacyPage)
    await step.run(appPage)
    await expectAsideParity(legacyPage, appPage)
    const next = await expectSameStorage(legacyPage, appPage, step.name)
    if (step.unchanged) expect(next, `${step.name} must not write`).toEqual(stored)
    stored = next
    if (step.shoot) await expectAsidePixels(legacyPage, appPage, viewport, step.name)
  }
}

forEachViewport(test, (viewport) => {
  for (const lang of LANGS) {
    // English only on desktop: the flows exercise behaviour, the states cover the texts.
    if (lang === 'en' && viewport.name !== 'desktop') continue
    test.describe(`flows (${lang})`, () => {
      test.use({ seed: seedFor({ ...CART, cartTab: 'active' }, lang) })
      for (const flow of FLOWS) {
        test(flow.name, async ({ legacyPage, appPage }) => {
          await openMain(legacyPage, appPage, lang)
          await runFlow(legacyPage, appPage, viewport, flow.steps)
        })
      }
    })
  }
})

// 조합 추적 is the checklist's, but legacy ends it from a document listener: a click in the aside
// that misses every [data-action] element ends it and runs the update pipeline, which saves a
// pending cart tab; a click on a cart button keeps it.
forEachViewport(
  test,
  () => {
    test.describe('tracking', () => {
      test.use({ seed: seedFor({ ...CART, cartTab: 'active' }, 'ko') })
      test('a click in the aside off the buttons ends tracking and saves the pending tab', async ({ legacyPage, appPage }) => {
        await gotoLegacy(legacyPage)
        await legacyPage.locator('#btnViewChecklist').click()
        await gotoApp(appPage, '/checklist')
        const tracking = (page: Page) => page.locator('#checklistContent').evaluate((el) => el.classList.contains('highlight-mode'))
        const steps: readonly (Step & { tracked: boolean })[] = [
          { name: 'track', run: click('#checklistContent .d-target-badge:not([hidden])'), tracked: true },
          { ...tab('paused'), tracked: true },
          { name: 'click the cart heading', run: click('#panelCart h3'), tracked: false },
        ]
        let stored = await expectSameStorage(legacyPage, appPage, 'boot')
        for (const step of steps) {
          await step.run(legacyPage)
          await step.run(appPage)
          await expectAsideParity(legacyPage, appPage)
          expect([await tracking(legacyPage), await tracking(appPage)], `tracking after: ${step.name}`).toEqual([step.tracked, step.tracked])
          const next = await expectSameStorage(legacyPage, appPage, step.name)
          if (step.unchanged) expect(next, `${step.name} must not write`).toEqual(stored)
          stored = next
        }
        expect(stored[NEXUS_KEYS.saveData]).toContain('"cartTab":"paused"')
      })
    })
  },
  [VIEWPORTS.desktop],
)

// ---------------------------------------------------------------------------------------------
// Pop-out

/** Records every localStorage write the page makes (installed before any page script). */
async function recordStorageWrites(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const log: string[] = []
    ;(window as unknown as { __storageWrites: string[] }).__storageWrites = log
    const proto = Storage.prototype
    const setItem = proto.setItem
    const removeItem = proto.removeItem
    const clear = proto.clear
    proto.setItem = function (key: string, value: string) {
      log.push(`set ${key}`)
      return setItem.call(this, key, value)
    }
    proto.removeItem = function (key: string) {
      log.push(`remove ${key}`)
      return removeItem.call(this, key)
    }
    proto.clear = function () {
      log.push('clear')
      return clear.call(this)
    }
  })
}

const storageWrites = (page: Page) => page.evaluate(() => (window as unknown as { __storageWrites: string[] }).__storageWrites)

async function openMainWindow(context: BrowserContext, legacy: boolean, lang: Lang): Promise<Page> {
  const page = await context.newPage()
  if (legacy) {
    await gotoLegacy(page)
    await waitForLegacyLanguage(page, lang)
  } else await gotoApp(page, '/')
  return page
}

const POPOUT_SIZE = { width: 420, height: 540 }

test.describe('materials pop-out', () => {
  test.use({ viewport: POPOUT_SIZE, isMobile: false, hasTouch: false, deviceScaleFactor: 1 })
  for (const lang of LANGS) {
    test.describe(lang, () => {
      test.use({ seed: seedFor({ ...CART, cartTab: 'active' }, lang) })

      test('matches the legacy standalone window and follows the main window', async ({ legacyPage, appPage, legacyContext, appContext }) => {
        await recordStorageWrites(appPage)
        await gotoLegacy(legacyPage, 'nexusStandalone=build')
        await waitForLegacyLanguage(legacyPage, lang)
        await gotoApp(appPage, '/popout/materials')

        // The legacy window still holds the cart, hidden by the standalone CSS.
        const options = { ignoreSelectors: ['.panel-cart'] }
        await expectRegionParity(legacyPage, appPage, ASIDE, options)
        expect(await appPage.title()).toBe(await legacyPage.title())
        const htmlClasses = (page: Page) => page.evaluate(() => [...document.documentElement.classList].sort())
        expect(await htmlClasses(appPage)).toEqual(await htmlClasses(legacyPage))
        expect(await htmlClasses(appPage)).toContain('nexus-standalone-build')
        await parkPointer(legacyPage, appPage)
        await expectVisualParity(legacyPage, appPage, { name: 'pop-out', soft: true })
        await expectVisualParity(legacyPage, appPage, { name: 'pop-out full page', fullPage: true, soft: true })

        // The toggle is per window.
        for (const page of [legacyPage, appPage]) await page.locator('#buildMaterialModeBtn').click()
        await expectRegionParity(legacyPage, appPage, ASIDE, options)
        await parkPointer(legacyPage, appPage)
        await expectVisualParity(legacyPage, appPage, { name: 'pop-out full materials', fullPage: true, soft: true })
        for (const page of [legacyPage, appPage]) await page.locator('#buildMaterialModeBtn').click()

        // A main window of the same context changes the save; the pop-outs follow it.
        const legacyMain = await openMainWindow(legacyContext, true, lang)
        const appMain = await openMainWindow(appContext, false, lang)
        const changes: readonly Step[] = [
          bulk('pauseAllActiveUnits'),
          tab('paused'),
          // Saves cartTab 'paused': the pop-out's essence follows the 보류 tab.
          row('restorePausedUnit', '셀렌디스'),
        ]
        for (const change of changes) {
          await change.run(legacyMain)
          await change.run(appMain)
          await expectSameStorage(legacyMain, appMain, change.name)
          await Promise.all([settle(legacyPage), settle(appPage)])
          await expectRegionParity(legacyPage, appPage, ASIDE, options)
        }
        const saved = await readStorage(appMain, { keys: [NEXUS_KEYS.saveData] })
        expect(saved[NEXUS_KEYS.saveData]).toContain('"cartTab":"paused"')
        await expect(appPage.locator('#cartEssenceSummary .cart-essence-value').first()).not.toHaveText('0')
        await parkPointer(legacyPage, appPage)
        await expectVisualParity(legacyPage, appPage, { name: 'pop-out after the change', fullPage: true, soft: true })

        expect(await storageWrites(appPage), 'the pop-out must not write localStorage').toEqual([])
      })
    })
  }
})
