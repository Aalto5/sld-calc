/**
 * Parity of section#panelLeft (유닛도감) between the legacy site and the app: the DOM and the
 * pixels of the region at the three viewports in Korean and English, for seeded states, every
 * tab, and interaction flows driven the same way on both pages, comparing nexusSaveData and
 * nexusFavorites after every step.
 *
 *   E2E_PORT=3202 npx playwright test tests/e2e/parity-codex.spec.ts
 *
 * Masks (each is the only way the two pages may differ):
 * - FAVORITE_TOOLTIP: after a star is toggled on a category card, legacy keeps that card's
 *   data-nexus-tooltip as rendered (a stale "즐겨찾기 추가"); the app follows the state, a
 *   deliberate fix. Applied only to steps after such a toggle.
 * - The card stepper keyboard step is a deliberate fix (legacy ignored it); it is asserted as
 *   a difference, not compared.
 * - 'a re-selected completed target' pins a store difference: legacy drew the tab count and
 *   전체 선택 해제 before its save-time sanitize dropped a completed target from the selection,
 *   the app draws after it. The next update makes them agree.
 *
 * Allowed page error: the shell's update check requests /site/next/version.json, which the dev
 * server does not serve (404). It is outside this region; see allowPageErrors below.
 */
import type { Page } from '@playwright/test'
import {
  expect,
  expectRegionParity,
  expectVisualParity,
  forEachViewport,
  gotoApp,
  gotoLegacy,
  nexusStorage,
  readStorage,
  settle,
  test,
  type RegionParityOptions,
  type StorageSeed,
  type ViewportPreset,
} from './helpers'

const KEYS = ['nexusSaveData', 'nexusFavorites']

/** Attributes, live properties and computed styles compared besides the helper defaults. */
const REGION: RegionParityOptions = {
  includeAttributes: ['tabindex', 'placeholder', 'autocomplete', 'spellcheck', 'focusable', 'viewBox'],
  includeProperties: ['value', 'open'],
  includeStyles: ['display', 'color'],
}

/** See the header: the stale tooltip legacy leaves on category cards after a star toggle. */
const FAVORITE_TOOLTIP: RegionParityOptions = { ...REGION, ignoreAttributes: ['data-nexus-tooltip'] }

const SEEDS: Readonly<Record<string, StorageSeed>> = {
  empty: {},
  selections: nexusStorage({
    save: {
      active: { '특공대 레이너': 1, '타이커스 핀들레이': 3, 광부: 1, '황제의 증인': 2, 아몬: 1, '땅굴 파괴자': 8, '불새 케리건': 1 },
      paused: { '가브리엘 토시': 2 },
      // Not in a tab the flows select all of: see 'a re-selected completed target'.
      completedTargets: { 아르타니스: 1 },
      completed: { 전쟁광: 2 },
    },
    favorites: ['나루드', '특공대 레이너', '데하카 고치', '황제의 증인', '자이언트 플라워'],
  }),
  restricted: nexusStorage({
    save: { active: { '데하카 고치': 1, '데하카의 오른팔': 1, '특공대 레이너': 2 } },
    favorites: ['데하카의 오른팔', '노바', '아몬'],
  }),
}

// The shell's version check 404s on the dev server (not this region's concern).
test.use({ allowPageErrors: [/version\.json/] })

function withLanguage(seed: StorageSeed, lang: 'ko' | 'en'): StorageSeed {
  return { ...seed, nexusLanguage: lang }
}

interface Pages {
  readonly legacy: Page
  readonly app: Page
}

async function open(legacy: Page, app: Page): Promise<Pages> {
  expect(await gotoLegacy(legacy)).toEqual([])
  expect(await gotoApp(app, '/')).toEqual([])
  return { legacy, app }
}

/** Runs the same step on both pages (legacy first). */
async function both(pages: Pages, step: (page: Page) => Promise<unknown>): Promise<void> {
  await step(pages.legacy)
  await step(pages.app)
}

/** Ends running CSS transitions (hover, :disabled) so computed colors are final, as screenshots do. */
const finishAnimations = (page: Page) =>
  page.evaluate(() => {
    for (const animation of document.getAnimations()) {
      try {
        animation.finish()
      } catch {
        // Infinite animations cannot finish; none are in this region.
      }
    }
  })

/** Compares the stored selection and favorites, then the region's DOM. */
async function check(pages: Pages, label: string, options: RegionParityOptions = REGION): Promise<void> {
  await Promise.all([settle(pages.legacy), settle(pages.app)])
  await Promise.all([finishAnimations(pages.legacy), finishAnimations(pages.app)])
  const [legacy, app] = await Promise.all([readStorage(pages.legacy, { keys: KEYS }), readStorage(pages.app, { keys: KEYS })])
  expect(app, `${label}: storage`).toEqual(legacy)
  await expectRegionParity(pages.legacy, pages.app, '#panelLeft', { ...options, labels: [`legacy · ${label}`, `app · ${label}`] })
}

async function visual(pages: Pages, label: string): Promise<void> {
  await expectVisualParity(pages.legacy, pages.app, { selector: '#panelLeft', name: `#panelLeft · ${label}` })
}

const activeId = (page: Page) => page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName || '')

async function expectSameFocus(pages: Pages, label: string): Promise<void> {
  const [legacy, app] = await Promise.all([activeId(pages.legacy), activeId(pages.app)])
  expect(app, `${label}: focused element`).toBe(legacy)
}

for (const lang of ['ko', 'en'] as const) {
  test.describe(`codex ${lang}`, () => {
    forEachViewport(test, (viewport: ViewportPreset) => {
      for (const [name, seed] of Object.entries(SEEDS)) {
        test.describe(name, () => {
          test.use({ seed: withLanguage(seed, lang) })
          test(`renders the ${name} state`, async ({ legacyPage, appPage }) => {
            const pages = await open(legacyPage, appPage)
            // Both pages really show the language under test.
            await expect(appPage.locator('#archiveCategoryTitle')).toHaveText(lang === 'en' ? 'T-Bio' : '테바')
            await check(pages, `${name} ${viewport.name}`)
            await visual(pages, `${name} ${viewport.name}`)
          })
        })
      }

      test.describe('tabs', () => {
        test.use({ seed: withLanguage(SEEDS.selections!, lang) })
        test('every category tab and the favorites collection', async ({ legacyPage, appPage }) => {
          const pages = await open(legacyPage, appPage)
          const tabs = ['#tab-btn-favorites', ...Array.from({ length: 7 }, (_, i) => `#tab-btn-${i}`), '#tab-btn-favorites', '#tab-btn-2']
          for (const tab of tabs) {
            await both(pages, (page) => page.locator(tab).click())
            await check(pages, `tab ${tab}`)
            await visual(pages, `tab ${tab} ${viewport.name}`)
          }
        })
      })
    })
  })
}

// ── Interaction flows ────────────────────────────────────────────────────────────────────

const card = (uid: string, prefix = '') => `#card-${prefix}${uid}`
const stepper = (uid: string, delta: 1 | -1, prefix = '') => `${card(uid, prefix)} button[data-delta="${delta}"]`

/** The messages of the toasts on screen (legacy markup: .toast-copy > strong + span). */
const toastMessages = (page: Page) =>
  page.evaluate(() => [...document.querySelectorAll('#toastRoot .toast .toast-copy > span')].map((element) => element.textContent ?? ''))

async function expectSameToasts(pages: Pages, label: string): Promise<void> {
  await Promise.all([settle(pages.legacy), settle(pages.app)])
  const [legacy, app] = await Promise.all([toastMessages(pages.legacy), toastMessages(pages.app)])
  expect(legacy.length, `${label}: legacy shows a toast`).toBeGreaterThan(0)
  expect(app, `${label}: toasts`).toEqual(legacy)
}

/** Presses and holds a stepper for `ms` of page time on a paused fake clock (needs clockMode 'flowing'). */
async function hold(page: Page, selector: string, ms: number, shift = false): Promise<void> {
  await page.locator(selector).scrollIntoViewIfNeeded()
  const box = (await page.locator(selector).boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  const now = await page.evaluate(() => Date.now())
  await page.clock.pauseAt(now + 1000)
  if (shift) await page.keyboard.down('Shift')
  await page.mouse.down()
  await page.clock.runFor(ms)
  await page.mouse.up()
  if (shift) await page.keyboard.up('Shift')
  await page.clock.resume()
}

/**
 * Dispatches a touch swipe (touchstart, then touchend dx/dy away) on the first match. Only
 * changedTouches[0].screenX/screenY are read by both apps, so plain events carry them.
 */
async function swipe(page: Page, selector: string, dx: number, dy = 0, times = 1): Promise<void> {
  // Past the 300 ms lock of an earlier swipe.
  await page.waitForTimeout(350)
  await page.locator(selector).first().evaluate(
    (element, { dx, dy, times }) => {
      const rect = element.getBoundingClientRect()
      const x = rect.left + rect.width / 2
      const y = rect.top + Math.min(rect.height / 2, 40)
      const fire = (type: string, sx: number, sy: number) => {
        const event = new Event(type, { bubbles: true, cancelable: true })
        Object.defineProperty(event, 'changedTouches', { value: [{ identifier: 1, target: element, screenX: sx, screenY: sy, clientX: sx, clientY: sy }] })
        element.dispatchEvent(event)
      }
      for (let i = 0; i < times; i++) {
        fire('touchstart', x, y)
        fire('touchend', x + dx, y + dy)
      }
    },
    { dx, dy, times },
  )
}

forEachViewport(test, (viewport) => {
  test.describe('cards and steppers', () => {
    test.use({ seed: SEEDS.selections, clockMode: 'flowing' })
    test('card clicks, stepper clicks, Shift and hold', async ({ legacyPage, appPage }) => {
      const pages = await open(legacyPage, appPage)
      // A selected card deselects; a paused unit's card selects qty 1; a one-time card selects.
      for (const uid of ['특공대레이너', '가브리엘토시', '비밀작전노바']) {
        await both(pages, (page) => page.locator(`${card(uid)} .uc-name-row`).click())
        await check(pages, `card click ${uid}`)
      }
      // Clicks in the control area do nothing (legacy guard), also on a restricted card.
      await both(pages, (page) => page.locator(`${card('마일스블레이즈루이스')} .uc-selection-state`).click())
      await check(pages, 'control area click')
      await both(pages, (page) => page.locator('#tab-btn-4').click())
      await both(pages, (page) => page.locator(`${card('데하카고치')} .uc-name-row`).click())
      await check(pages, 'restricted card click')
      await both(pages, (page) => page.locator('#tab-btn-0').click())
      // Stepper clicks: one tick on pointerdown, the card click that follows is swallowed.
      await both(pages, (page) => page.locator(stepper('타이커스핀들레이', 1)).click())
      await check(pages, 'stepper +')
      await expect(appPage.locator(`${card('타이커스핀들레이')} .ss-val`)).toHaveText('4')
      await both(pages, async (page) => {
        await page.locator(stepper('타이커스핀들레이', -1)).click()
        await page.locator(stepper('타이커스핀들레이', -1)).click()
      })
      await check(pages, 'stepper − twice')
      await both(pages, (page) => page.locator(stepper('타이커스핀들레이', 1)).click({ modifiers: ['Shift'] }))
      await check(pages, 'stepper Shift +')
      await expect(appPage.locator(`${card('타이커스핀들레이')} .ss-val`)).toHaveText('7')
      // Releasing off the button but on the card: the click is still swallowed.
      await both(pages, async (page) => {
        await page.locator(card('가브리엘토시')).scrollIntoViewIfNeeded()
        const button = (await page.locator(stepper('가브리엘토시', 1)).boundingBox())!
        const name = (await page.locator(`${card('가브리엘토시')} .uc-name-row`).boundingBox())!
        await page.mouse.move(button.x + button.width / 2, button.y + button.height / 2)
        await page.mouse.down()
        await page.mouse.move(name.x + 5, name.y + name.height / 2)
        await page.mouse.up()
      })
      await check(pages, 'press on stepper, release on card')
      await expect(appPage.locator(`${card('가브리엘토시')} .ss-val`)).toHaveText('2')
      // Hold-repeat: 400 ms, then accelerating ticks.
      await both(pages, (page) => hold(page, stepper('가브리엘토시', 1), 1500))
      await check(pages, 'hold + 1.5 s')
      await expect(appPage.locator(`${card('가브리엘토시')} .ss-val`)).toHaveText('16')
      await both(pages, (page) => hold(page, stepper('타이커스핀들레이', 1), 600, true))
      await check(pages, 'hold Shift + 0.6 s')
      await both(pages, async (page) => {
        await hold(page, stepper('가브리엘토시', -1), 3000)
        // The button is disabled at 0 and gets no pointerup: end the hold with another press.
        await page.locator('#archiveCategoryTitle').click()
      })
      await check(pages, 'hold − to zero')
      await expect(appPage.locator(`${card('가브리엘토시')} .ss-val`)).toHaveText('-')
      await visual(pages, `steppers ${viewport.name}`)
    })

    test('copy card info', async ({ legacyPage, appPage, legacyContext, appContext }) => {
      await legacyContext.grantPermissions(['clipboard-read', 'clipboard-write'])
      await appContext.grantPermissions(['clipboard-read', 'clipboard-write'])
      const pages = await open(legacyPage, appPage)
      for (const uid of ['비밀작전노바', '로리스완']) {
        await both(pages, (page) => page.locator(`${card(uid)} .uc-copy-btn`).click())
        const [legacy, app] = await Promise.all([
          legacyPage.evaluate(() => navigator.clipboard.readText()),
          appPage.evaluate(() => navigator.clipboard.readText()),
        ])
        expect(app, `copied text of ${uid}`).toBe(legacy)
        await expectSameToasts(pages, `copy ${uid}`)
        await check(pages, `copy ${uid}`)
      }
      await both(pages, (page) => page.locator('#tab-btn-4').click())
      await both(pages, (page) => page.locator(`${card('데하카의오른팔')} .uc-copy-btn`).click())
      expect(await appPage.evaluate(() => navigator.clipboard.readText())).toBe(await legacyPage.evaluate(() => navigator.clipboard.readText()))
    })
  })

  test.describe('select all, reset and favorites', () => {
    test.use({ seed: SEEDS.selections })
    test('select all, 선택 초기화 and favorites', async ({ legacyPage, appPage }) => {
      const pages = await open(legacyPage, appPage)
      await both(pages, (page) => page.locator('#btnSelectAllTab').click())
      await check(pages, 'select all 테바')
      await expect(appPage.locator('#btnSelectAllTab')).toContainText('전체 선택 해제')
      await both(pages, (page) => page.locator('#btnSelectAllTab').click())
      await check(pages, 'deselect all 테바')
      await both(pages, (page) => page.locator('#tab-btn-4').click())
      await both(pages, (page) => page.locator('#btnSelectAllTab').click())
      await check(pages, 'select all 저그 (restricted skipped)')
      await both(pages, (page) => page.locator('#btnResetSelection').click())
      await check(pages, '선택 초기화')
      await expectSameToasts(pages, '선택 초기화')
      await both(pages, (page) => page.locator('#tab-btn-0').click())
      // Stars on category cards (tooltips masked from here on: see the header).
      await both(pages, (page) => page.locator(`${card('특공대레이너')} .uc-fav-btn`).click())
      await check(pages, 'unstar a category card', FAVORITE_TOOLTIP)
      await both(pages, (page) => page.locator(`${card('비밀작전노바')} .uc-fav-btn`).click())
      await check(pages, 'star a category card', FAVORITE_TOOLTIP)
      await both(pages, (page) => page.locator('#tab-btn-favorites').click())
      await check(pages, 'favorites', FAVORITE_TOOLTIP)
      await visual(pages, `favorites ${viewport.name}`)
      await both(pages, (page) => page.locator('#btnSelectAllTab').click())
      await check(pages, 'select all favorites', FAVORITE_TOOLTIP)
      await both(pages, (page) => page.locator(`${card('나루드', 'fav-')} .uc-fav-btn`).click())
      await check(pages, 'unstar in favorites', FAVORITE_TOOLTIP)
      // Keyboard: the star's card leaves the panel, focus goes to the favorites tab.
      await both(pages, async (page) => {
        await page.locator('#tabContent .unitboard-fav-grid .uc-fav-btn').first().focus()
        await page.keyboard.press('Enter')
      })
      await check(pages, 'keyboard unstar in favorites', FAVORITE_TOOLTIP)
      await expectSameFocus(pages, 'keyboard unstar in favorites')
      await both(pages, (page) => page.locator('#tab-btn-0').click())
      await check(pages, 'back to 테바 (stale favorites panel)', FAVORITE_TOOLTIP)
      // Empty all favorites, then the empty state and its button.
      await both(pages, async (page) => {
        await page.locator('#tab-btn-favorites').click()
        while (await page.locator('#tabContent .unitboard-fav-grid .uc-fav-btn').count()) {
          await page.locator('#tabContent .unitboard-fav-grid .uc-fav-btn').first().click()
        }
      })
      await check(pages, 'favorites empty state', FAVORITE_TOOLTIP)
      await visual(pages, `favorites empty ${viewport.name}`)
      await both(pages, (page) => page.locator('#cat-group-favorites .collection-empty button').click())
      await check(pages, 'browse button', FAVORITE_TOOLTIP)
    })
  })

  test.describe('search', () => {
    test.use({ seed: SEEDS.selections })
    test('suggestions, keys and commands', async ({ legacyPage, appPage }) => {
      const pages = await open(legacyPage, appPage)
      const input = '#unitSearchInput'
      await both(pages, async (page) => {
        await page.locator(input).click()
        await page.locator(input).pressSequentially('노바')
      })
      await check(pages, 'typed 노바')
      await both(pages, async (page) => {
        await page.keyboard.press('ArrowDown')
        await page.keyboard.press('ArrowDown')
        await page.keyboard.press('ArrowUp')
      })
      await check(pages, 'arrows')
      await visual(pages, `suggestions ${viewport.name}`)
      await both(pages, (page) => page.keyboard.press('Enter'))
      await check(pages, 'Enter picks')
      await both(pages, (page) => page.locator(input).pressSequentially('*3'))
      await check(pages, 'typed *3')
      await both(pages, (page) => page.keyboard.press('Enter'))
      await check(pages, 'Enter runs')
      await expect(appPage.locator(card('비밀작전노바'))).toHaveClass(/\bactive\b/)
      await expectSameFocus(pages, 'after running')
      // Arrow keys reopen a closed list; ArrowUp from nothing goes to the last option.
      await both(pages, async (page) => {
        await page.locator(input).click()
        await page.locator(input).pressSequentially('불')
        await page.keyboard.press('Escape')
        await page.keyboard.press('ArrowUp')
      })
      await check(pages, 'Escape, then ArrowUp')
      await both(pages, (page) => page.locator('#unit-search-option-0').click())
      await check(pages, 'option click')
      await expectSameFocus(pages, 'option click keeps focus')
      await both(pages, async (page) => {
        await page.keyboard.press('Escape')
      })
      await expectSameFocus(pages, 'Escape blurs')
      // Junk around valid parts, run with the button.
      await both(pages, async (page) => {
        await page.locator(input).fill('///  나루드*abc/없는유닛*3/데하카고치/ 아몬 *2/*5/ 테라트론*99')
        await page.locator('#btnRunUnitSearch').click()
      })
      await check(pages, 'junk command')
      for (const command of ['없는유닛', '데하카고치']) {
        await both(pages, async (page) => {
          await page.locator(input).fill(command)
          await page.locator(input).press('Enter')
        })
        await check(pages, `failed command ${command}`)
        await expectSameToasts(pages, `failed command ${command}`)
      }
      await both(pages, async (page) => {
        await page.locator(input).fill('   ')
        await page.locator(input).press('Enter')
      })
      await check(pages, 'blank command')
      await both(pages, async (page) => {
        await page.locator(input).click()
        await page.locator(input).pressSequentially('땅굴/아')
      })
      await check(pages, 'second segment suggestions')
      await both(pages, async (page) => {
        await page.locator(input).clear()
      })
      await check(pages, 'cleared input keeps hidden options')
    })
  })

  test.describe('presets', () => {
    test.use({ seed: {} })
    test('preset tabs, runs, final goals and closing', async ({ legacyPage, appPage }) => {
      const pages = await open(legacyPage, appPage)
      await both(pages, (page) => page.locator('.preset-disclosure > summary').click())
      await check(pages, 'open presets')
      await visual(pages, `presets ${viewport.name}`)
      await both(pages, async (page) => {
        await page.locator('#unitSearchInput').fill('나루드')
        await page.locator('[data-action="runPreset"][data-preset-idx="0"]').click()
      })
      await check(pages, 'preset 불나아 (input cleared)')
      await expect(appPage.locator('[data-action="runPreset"][data-preset-idx="0"]')).toBeDisabled()
      await both(pages, (page) => page.locator('[data-action="runPreset"][data-preset-idx="3"]').click())
      await check(pages, 'preset 땅굴*8')
      await both(pages, (page) => page.locator('[data-action="switchPresetTab"][data-tab="최종목표 프리셋"]').click())
      await check(pages, 'final goal tab')
      for (const idx of [4, 6, 8]) {
        await both(pages, (page) => page.locator(`[data-action="runPreset"][data-preset-idx="${idx}"]`).click())
        await check(pages, `final goal preset ${idx}`)
      }
      await visual(pages, `final goal presets ${viewport.name}`)
      // Outside the disclosure (on phones its panel covers the list heading).
      await both(pages, (page) => page.locator('#unitSearchInput').click())
      await check(pages, 'outside click closes')
      await expect(appPage.locator('.preset-disclosure')).not.toHaveAttribute('open')
      await both(pages, async (page) => {
        await page.locator('.preset-disclosure > summary').click()
        await page.keyboard.press('Escape')
      })
      await check(pages, 'Escape closes')
      await expect(appPage.locator('.preset-disclosure')).not.toHaveAttribute('open')
      await expectSameFocus(pages, 'Escape focuses the summary')
    })
  })

  test.describe('swipe', () => {
    test.use({ seed: SEEDS.selections })
    test('swipes between categories', async ({ legacyPage, appPage }) => {
      const pages = await open(legacyPage, appPage)
      const visibleCard = '#tabContent .cat-group.is-visible .unit-card'
      const activeTab = (page: Page) => page.locator('#unitboardTabs .tab-btn.active').getAttribute('id')
      let beforePagerEnd: string | null = null
      await both(pages, (page) => swipe(page, visibleCard, -120))
      await check(pages, 'swipe left on a card')
      await both(pages, (page) => swipe(page, '#tabContent', -120, 0, 2))
      await check(pages, 'two quick swipes on the panel (one counts)')
      await both(pages, (page) => swipe(page, '#tabContent', 120, 60))
      await check(pages, 'too steep')
      await both(pages, (page) => swipe(page, '#tabContent', 60))
      await check(pages, 'too short')
      await both(pages, (page) => swipe(page, visibleCard, 120))
      await check(pages, 'swipe right on a card')
      // Scrolled to the pager's end, a left swipe leaves the pager to change the tab.
      await both(pages, async (page) => {
        if (page === appPage) beforePagerEnd = await activeTab(page)
        await page.locator('#tabContent .cat-group.is-visible .unitboard-category-grid').evaluate((grid) => {
          grid.scrollLeft = grid.scrollWidth
        })
        await swipe(page, visibleCard, -120)
      })
      await check(pages, 'swipe left at the pager end')
      expect(await activeTab(appPage)).not.toBe(beforePagerEnd)
      await both(pages, (page) => swipe(page, '#tabContent', 120))
      await check(pages, 'swipe right on the panel')
      await both(pages, async (page) => {
        await page.locator('#tab-btn-6').click()
        await swipe(page, '#tabContent', -120)
      })
      await check(pages, 'no tab after the last')
      await both(pages, async (page) => {
        await page.locator('#tab-btn-favorites').click()
        await swipe(page, '#tabContent', 120)
      })
      await check(pages, 'ignored in favorites')
    })
  })

  test.describe('keyboard', () => {
    test.use({ seed: SEEDS.selections })
    test('tabs, cards and the stepper fix', async ({ legacyPage, appPage }) => {
      const pages = await open(legacyPage, appPage)
      await both(pages, (page) => page.locator('#tab-btn-0').focus())
      for (const key of ['ArrowRight', 'ArrowRight', 'ArrowLeft', 'End', 'ArrowRight', 'Home', 'ArrowLeft']) {
        await both(pages, (page) => page.keyboard.press(key))
        await check(pages, `tab key ${key}`)
        await expectSameFocus(pages, `tab key ${key}`)
      }
      await both(pages, (page) => page.locator('#tab-btn-0').click())
      for (const key of ['Enter', ' ']) {
        await both(pages, async (page) => {
          await page.locator(card('워필드장군')).focus()
          await page.keyboard.press(key)
        })
        await check(pages, `card key ${JSON.stringify(key)}`)
      }
      await both(pages, async (page) => {
        await page.locator(`${card('워필드장군')} .uc-fav-btn`).focus()
        await page.keyboard.press('Enter')
      })
      await check(pages, 'star key on a category card', FAVORITE_TOOLTIP)
      await expectSameFocus(pages, 'star key on a category card')
      // Deliberate fix: Enter on a card stepper steps once in the app; legacy ignored it.
      const qtyOf = async (page: Page) => (await page.locator(`${card('타이커스핀들레이')} .ss-val`).textContent())?.trim()
      await both(pages, async (page) => {
        await page.locator(stepper('타이커스핀들레이', 1)).focus()
        await page.keyboard.press('Enter')
        await settle(page)
      })
      expect(await qtyOf(legacyPage)).toBe('3')
      expect(await qtyOf(appPage)).toBe('4')
      await appPage.keyboard.press('Shift+Enter')
      await settle(appPage)
      expect(await qtyOf(appPage)).toBe('9')
    })
  })

  test.describe('english search', () => {
    test.use({ seed: withLanguage(SEEDS.selections!, 'en') })
    test('English keys, suggestions and toasts', async ({ legacyPage, appPage }) => {
      const pages = await open(legacyPage, appPage)
      const input = '#unitSearchInput'
      await both(pages, async (page) => {
        await page.locator(input).click()
        await page.locator(input).pressSequentially('nar')
      })
      await check(pages, 'typed nar')
      await both(pages, async (page) => {
        await page.keyboard.press('ArrowDown')
        await page.keyboard.press('Enter')
      })
      await check(pages, 'picked an English name')
      await both(pages, async (page) => {
        await page.locator(input).pressSequentially('*2/tyc')
        await page.keyboard.press('ArrowDown')
        await page.keyboard.press('Enter')
        await page.keyboard.press('Enter')
      })
      await check(pages, 'ran an English command')
      expect(await appPage.evaluate(() => localStorage.getItem('nexusSaveData'))).toContain('"나루드"')
      await both(pages, async (page) => {
        await page.locator(input).fill('no such unit')
        await page.locator(input).press('Enter')
      })
      await check(pages, 'English not found')
      await expectSameToasts(pages, 'English not found')
      await both(pages, (page) => page.locator('#btnResetSelection').click())
      await expectSameToasts(pages, 'English reset toast')
      await check(pages, 'English reset')
    })
  })
})

test.describe('known difference', () => {
  // 로리 스완 is a completed target in 테바; 전체 선택 selects it again.
  test.use({ seed: nexusStorage({ save: { completedTargets: { '로리 스완': 1 } } }) })
  test('a re-selected completed target', async ({ legacyPage, appPage }) => {
    const pages = await open(legacyPage, appPage)
    await both(pages, (page) => page.locator('#btnSelectAllTab').click())
    await Promise.all([settle(legacyPage), settle(appPage)])
    // The same save: sanitize removed the completed target from the selection on both pages.
    const [legacy, app] = await Promise.all([readStorage(legacyPage, { keys: KEYS }), readStorage(appPage, { keys: KEYS })])
    expect(app).toEqual(legacy)
    // Legacy's tab count and 전체 선택 해제 still count it (drawn before the sanitize); the app's
    // do not. Its card is not marked selected on either page.
    const count = (page: Page) => page.locator('#categoryCount-0').innerText().then(Number)
    expect(await count(legacyPage)).toBe((await count(appPage)) + 1)
    await expect(legacyPage.locator('#btnSelectAllTab')).toContainText('전체 선택 해제')
    await expect(appPage.locator('#btnSelectAllTab')).not.toContainText('전체 선택 해제')
    await expect(appPage.locator(card('로리스완'))).not.toHaveClass(/\bactive\b/)
    // The next update redraws legacy's board from the sanitized state: the pages agree again.
    await both(pages, (page) => page.locator(card('타이커스핀들레이')).click())
    await check(pages, 'after the next update')
  })
})
