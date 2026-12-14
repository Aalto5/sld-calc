/**
 * Parity of section#colRightPanel (체크리스트): the legacy site at /site/ in its checklist view
 * against the app's /checklist route, on the same seeded storage.
 *
 * 1. Seeded states: boards built with the domain operations (hand-written scripts and seeded
 *    random walks, run through the store loop in Node), written to nexusSaveData; both pages
 *    reload and the region is compared as DOM and as pixels, at 3 viewports × ko/en.
 * 2. Flows: the same clicks, keys and touches on both pages, comparing the region's DOM and
 *    nexusSaveData after every step: +1/+10/완료 and the complete lock, group 완료 (two clicks,
 *    timeout, another level) and 복구, 완료 숨기기, 전체 초기화 (pending, cancel, done), 조합 추적
 *    (track button, usage tags, banner, Esc, outside click, an operation) with the collapse
 *    snapshot, group toggles, detail tabs, the paging media query, and the panel swipe.
 *
 * Legacy parks every unused card in #checklist-slot-pool (hidden); the app renders only the
 * cards on the board, so the pool's children are left out of the comparison.
 *
 *   E2E_PORT=3204 npx playwright test tests/e2e/parity-checklist.spec.ts
 *   CHECKLIST_PARITY_RANDOM=6 …   random states per run (default 4)
 */
import type { CDPSession, Page } from '@playwright/test'
import { createCatalog, type UnitRow, type UserConfig } from '~/domain/catalog'
import { buildChecklistModel, type ChecklistModel } from '~/domain/checklist'
import { createNexusContext } from '~/domain/context'
import { serializeSaveData } from '~/domain/persistence'
import { completeGroup, completeUnit, resetGroupCompleted } from '~/domain/progress'
import { runPreset } from '~/domain/presets'
import { reconcile } from '~/domain/reconcile'
import { calculateBoardRequirements } from '~/domain/requirements'
import { processCommand } from '~/domain/search'
import {
  discardActiveCartUnit,
  pauseCartUnit,
  resetUnitboard,
  restorePausedUnit,
  restoreUnit,
  setUnitQty,
  toggleHideCompleted,
  toggleUnitSelection,
} from '~/domain/selection'
import { cloneState, createEmptyState, type NexusState, type OpResult } from '~/domain/state'
import { loadLegacyData } from '../../vite/nexus-legacy'
import {
  VIEWPORTS,
  expect,
  expectRegionParity,
  expectVisualParity,
  forEachViewport,
  gotoApp,
  gotoLegacy,
  nexusStorage,
  readStorage,
  reloadAndWait,
  settle,
  test,
  type RegionParityOptions,
  type ViewportPreset,
} from './helpers'

// Names sort with the runtime's default locale (a documented quirk); the pages run in ko-KR.
const nativeLocaleCompare = String.prototype.localeCompare
String.prototype.localeCompare = function (this: string, that: string, locales?: Intl.LocalesArgument, options?: Intl.CollatorOptions) {
  return nativeLocaleCompare.call(this, that, locales ?? 'ko-KR', options)
}

const REPO_ROOT = decodeURIComponent(new URL('../../..', import.meta.url).pathname)
const data = loadLegacyData(REPO_ROOT)
const cat = createCatalog(data.UNIT_DATABASE as unknown as UnitRow[], data.NEXUS_USER_CONFIG as UserConfig)
const ctx = createNexusContext(cat, { view: 'checklist' })

const REGION = '#colRightPanel'
const SNAPSHOT: RegionParityOptions = { ignoreSelectors: ['#checklist-slot-pool > *'], maxReported: 30 }
// On touch layouts the page scrolls under the fixed #globalHeader (the shell's region): a shot of
// the panel taller than the viewport would include it.
const SHOT_STYLE = '#globalHeader { visibility: hidden !important; }'

// ── Seeded states (the store loop in Node) ─────────────────────────────────────────────────

/** Runs one-line steps ('cmd 말라쉬*2', 'done 알라라크 1', 'groupDone 3', …) through the store loop. */
class Script {
  state: NexusState = createEmptyState()

  model(): ChecklistModel {
    return buildChecklistModel(ctx, this.state, calculateBoardRequirements(cat, this.state.active, this.state.completed))
  }

  run(line: string): this {
    const [name = '', ...args] = line.split(' ')
    const num = (value: string | undefined) => (value === undefined ? undefined : Number(value))
    const levels = this.model().restoreLevels
    const op = (fn: (draft: NexusState) => OpResult) => {
      const draft = cloneState(this.state)
      if (fn(draft).commit) reconcile(ctx, draft)
      this.state = draft
    }
    switch (name) {
      case 'cmd': op((s) => processCommand(ctx, s, args.join(' '))); break
      case 'toggle': op((s) => toggleUnitSelection(ctx, s, args[0]!, num(args[1]))); break
      case 'qty': op((s) => setUnitQty(ctx, s, args[0]!, Number(args[1]))); break
      case 'preset': op((s) => runPreset(ctx, s, Number(args[0]))); break
      case 'done': op((s) => completeUnit(ctx, s, args[0]!, num(args[1]))); break
      case 'groupDone': op((s) => completeGroup(ctx, s, Number(args[0]), levels)); break
      case 'groupRestore': op((s) => resetGroupCompleted(ctx, s, Number(args[0]), levels)); break
      case 'pause': op((s) => pauseCartUnit(ctx, s, args[0]!)); break
      case 'restore': op((s) => restoreUnit(ctx, s, args[0]!)); break
      case 'restorePaused': op((s) => restorePausedUnit(ctx, s, args[0]!)); break
      case 'discard': op((s) => discardActiveCartUnit(ctx, s, args[0]!)); break
      case 'resetBoard': op((s) => resetUnitboard(ctx, s)); break
      case 'hide': op((s) => toggleHideCompleted(s)); break
      default: throw new Error(`unknown step ${line}`)
    }
    return this
  }

  save(): string {
    return serializeSaveData(this.state)
  }
}

const buildState = (lines: readonly string[]) => lines.reduce((script, line) => script.run(line), new Script()).save()

const STATE_SCRIPTS: Readonly<Record<string, readonly string[]>> = {
  'empty board': [],
  'one target ×3 with partial progress': ['qty 특공대레이너 3', 'done 워필드장군 1', 'done 이곤스텟먼 1'],
  'tools (말라쉬 → 드라켄레이저천공기)': ['cmd 말라쉬*2', 'done 드라켄레이저천공기 1', 'done 알라라크 1'],
  'merged targets and the 황제의증인 cap': ['cmd 황제의증인*2/자치령불곰/과학선', 'done 타우렌우주해병 1', 'done 자치령불곰 1'],
  'completed targets': ['cmd 로리스완/타이커스핀들레이', 'done 로리스완', 'cmd 비밀작전노바', 'groupDone 5', 'cmd 불새케리건'],
  '도우미, one-time units and ready badges': ['cmd 광부/젤나가암살기사/오벨리스크/구속실', 'done 타우렌화장실 1', 'done 피의사냥꾼', 'done 차원분광기 1'],
  'stacked recipe rows (데하카고치) and deep trees': ['cmd 데하카/아몬/나루드', 'done 퀸', 'groupDone 2'],
  'hide completed with done materials': ['preset 0', 'groupDone 2', 'groupDone 3', 'hide'],
  'large selection': ['preset 8', 'groupDone 2'],
  'over-completion after 선택 초기화': ['qty 타이커스핀들레이 4', 'done 로리스완 3', 'done 이곤스텟먼 2', 'resetBoard', 'qty 타이커스핀들레이 1'],
}

/** mulberry32. */
function createRandom(seed: number) {
  let s = seed >>> 0
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!
  return { next, pick, int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)) }
}

const SELECTABLE = cat.unitList.filter((unit) => cat.isSelectableUnitboardUnit(unit)).map((unit) => unit.id)

/** A seeded random walk of selections, completions, group operations and 완료 숨기기. */
function randomState(seed: number, steps: number): string {
  const random = createRandom(seed)
  const script = new Script()
  for (let i = 0; i < steps; i++) {
    const roll = random.next()
    if (roll < 0.3) script.run(`toggle ${random.pick(SELECTABLE)}`)
    else if (roll < 0.4) script.run(`cmd ${random.pick(SELECTABLE)}*${random.int(2, 4)}`)
    else if (roll < 0.45) script.run(`preset ${random.int(0, 8)}`)
    else if (roll < 0.75) {
      const open = [...script.model().slots.values()].filter((slot) => !slot.completed)
      if (open.length) script.run(`done ${random.pick(open).id}${random.next() < 0.5 ? ' 1' : ''}`)
    } else if (roll < 0.83) script.run(`groupDone ${random.int(2, 5)}`)
    else if (roll < 0.88) script.run(`groupRestore ${random.int(2, 4)}`)
    else if (roll < 0.93) script.run('hide')
    else if (script.state.active.size) script.run(`pause ${random.pick([...script.state.active.keys()])}`)
  }
  return script.save()
}

const RANDOM_STATES = Number(process.env.CHECKLIST_PARITY_RANDOM ?? 4)
const SEEDED_STATES: readonly (readonly [string, string])[] = [
  ...Object.entries(STATE_SCRIPTS).map(([name, lines]) => [name, buildState(lines)] as const),
  ...Array.from({ length: RANDOM_STATES }, (_, i) => [`random walk ${3000 + i}`, randomState(3000 + i, 14)] as const),
]

// ── Page helpers ───────────────────────────────────────────────────────────────────────────

interface Pages {
  readonly legacy: Page
  readonly app: Page
}

/** Legacy boots into the unit board; its header button switches to the checklist. */
async function openLegacyChecklist(page: Page) {
  await page.locator('#btnViewChecklist').click()
  await expect(page.locator('#mainLayout')).toHaveClass(/view-checklist/)
  await settle(page)
}

async function waitForAppBoard(page: Page) {
  await expect(page.locator('#checklistContent > #checklist-empty-msg')).toBeAttached()
  await settle(page)
}

async function open(pages: Pages) {
  await gotoLegacy(pages.legacy)
  await openLegacyChecklist(pages.legacy)
  await gotoApp(pages.app, '/checklist')
  await waitForAppBoard(pages.app)
}

/** Writes nexusSaveData on both pages and reloads them into the checklist. */
async function loadState(pages: Pages, save: string) {
  for (const page of [pages.legacy, pages.app]) await page.evaluate((value) => localStorage.setItem('nexusSaveData', value), save)
  await reloadAndWait(pages.legacy)
  await openLegacyChecklist(pages.legacy)
  await reloadAndWait(pages.app)
  await waitForAppBoard(pages.app)
}

const saveDataOf = (page: Page) => readStorage(page, { keys: ['nexusSaveData'] })

/** Region DOM and nexusSaveData of both pages, once both settled. */
async function check(pages: Pages, label: string) {
  await Promise.all([settle(pages.legacy), settle(pages.app)])
  await expectRegionParity(pages.legacy, pages.app, REGION, { ...SNAPSHOT, labels: [`legacy (${label})`, `app (${label})`] })
  expect(await saveDataOf(pages.app), `${label}: nexusSaveData`).toEqual(await saveDataOf(pages.legacy))
}

/** The same action on both pages, legacy first. */
async function both(pages: Pages, action: (page: Page) => Promise<unknown>) {
  await action(pages.legacy)
  await action(pages.app)
}

const click = (selector: string) => (page: Page) => page.locator(selector).first().click()
const wait = (ms: number) => (page: Page) => page.waitForTimeout(ms)

/** The uid of the first card matching `selector` on the legacy page (both show the same board). */
async function pickUid(page: Page, selector: string): Promise<string> {
  const uid = await page
    .locator(selector)
    .filter({ visible: true })
    .first()
    .evaluate((el) => el.closest('[data-uid]')?.getAttribute('data-uid') ?? '', undefined, { timeout: 10_000 })
  expect(uid, `a card matching ${selector}`).toBeTruthy()
  return uid
}

const card = (uid: string) => `[id="d-slot-wrap-${uid}"]`

/** Toast texts, oldest first. */
const toasts = (page: Page) => page.locator('#toastRoot .toast-copy span').allTextContents()

const sessions = new WeakMap<Page, CDPSession>()

/** A one-finger horizontal swipe through CDP (real TouchEvents with screen coordinates). */
async function swipe(page: Page, from: { x: number; y: number }, dx: number) {
  let session = sessions.get(page)
  if (!session) sessions.set(page, (session = await page.context().newCDPSession(page)))
  const steps = 6
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y }] })
  for (let i = 1; i <= steps; i++) {
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + (dx * i) / steps, y: from.y }] })
  }
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
}

async function centerOf(page: Page, selector: string) {
  const locator = page.locator(selector).first()
  await locator.scrollIntoViewIfNeeded()
  const box = await locator.boundingBox()
  expect(box, selector).toBeTruthy()
  return { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 }
}

// ── 1. Seeded states: DOM and pixels ───────────────────────────────────────────────────────

for (const lang of ['ko', 'en'] as const) {
  test.describe(`checklist states (${lang})`, () => {
    test.use({ seed: nexusStorage({ language: lang }) })
    test.describe.configure({ timeout: 600_000 })
    forEachViewport(test, (viewport) => {
      test('seeded boards render like legacy', async ({ legacyPage, appPage }) => {
        const pages = { legacy: legacyPage, app: appPage }
        await open(pages)
        for (const [name, save] of SEEDED_STATES) {
          await loadState(pages, save)
          await check(pages, name)
          await expectVisualParity(legacyPage, appPage, { selector: REGION, style: SHOT_STYLE, name: `${name} (${viewport.name} ${lang})` })
          if (viewport.name === 'desktop') {
            // Desktop scrolls inside #checklistContent: compare its end too.
            for (const page of [legacyPage, appPage]) await page.locator('#checklistContent').evaluate((el) => el.scrollTo(0, el.scrollHeight))
            await expectVisualParity(legacyPage, appPage, { selector: REGION, style: SHOT_STYLE, name: `${name} scrolled (${viewport.name} ${lang})` })
          }
        }
      })
    })
  })
}

// ── 2. Flows ───────────────────────────────────────────────────────────────────────────────

function flows(viewport: ViewportPreset) {
  test('+1 / +10 / 완료 and the complete lock', async ({ legacyPage, appPage }) => {
    const pages = { legacy: legacyPage, app: appPage }
    await open(pages)
    await loadState(pages, buildState(['qty 특공대레이너 12', 'cmd 말라쉬']))
    const uid = await pickUid(legacyPage, '#grid-special .checklist-slot.is-visible [data-batch="10"]:not([disabled])')
    await both(pages, click(`${card(uid)} [data-batch="10"]`))
    await check(pages, '+10')
    await both(pages, wait(350))
    await both(pages, click(`${card(uid)} [data-batch="1"]`))
    await check(pages, '+1')
    await both(pages, wait(350))
    // Two clicks inside 300 ms: the second is ignored (legacy: the lock, or a disabled button).
    await both(pages, (page) =>
      page.evaluate((selector) => {
        const button = document.querySelector<HTMLButtonElement>(selector)!
        button.click()
        button.click()
      }, `${card(uid)} [data-batch="1"]`),
    )
    await check(pages, 'double +1 inside the lock')
    await both(pages, wait(350))
    await both(pages, click(`${card(uid)} [data-action="completeUnit"]`))
    await check(pages, '완료 of a material')
    const target = await pickUid(legacyPage, '#grid-target .checklist-slot.is-visible:not(.is-completed)')
    await both(pages, click(`${card(target)} [data-action="completeUnit"]`))
    await check(pages, '완료 of a final goal')
  })

  test('group 완료 (two clicks, timeout, other level) and 복구', async ({ legacyPage, appPage }) => {
    const pages = { legacy: legacyPage, app: appPage }
    await open(pages)
    await loadState(pages, buildState(['cmd 불새케리건/말라쉬']))
    const button = (level: number, action = 'completeGroup') => `.grp-title-actions [data-action="${action}"][data-level="${level}"]`
    await both(pages, click(button(2)))
    await check(pages, '기본 완료 armed')
    await both(pages, click(button(2)))
    await check(pages, '기본 완료 confirmed')
    expect(await toasts(appPage), 'toasts').toEqual(await toasts(legacyPage))
    await both(pages, click(button(3)))
    await check(pages, '히든 완료 armed')
    await both(pages, click(button(4)))
    await check(pages, '직속 완료 armed: 히든 shows its bare description')
    await both(pages, wait(4300))
    await check(pages, '직속 완료 timed out')
    // Any update refreshes the titles (hide on, then off so the completed cards stay shown).
    await both(pages, click('#btnHideCompleted'))
    await check(pages, 'an update refreshes the titles')
    await both(pages, click('#btnHideCompleted'))
    await both(pages, click(button(3)))
    await both(pages, click(button(2, 'resetGroup')))
    await check(pages, '기본 복구 drops the 히든 confirmation')
    await both(pages, click(button(5)))
    await both(pages, click(button(5)))
    await check(pages, '최종 완료 confirmed')
    await both(pages, click(button(5, 'resetGroup')))
    await check(pages, '최종 복구')
    expect(await toasts(appPage), 'toasts').toEqual(await toasts(legacyPage))
  })

  test('완료 숨기기 and 전체 초기화', async ({ legacyPage, appPage }) => {
    const pages = { legacy: legacyPage, app: appPage }
    await open(pages)
    await loadState(pages, buildState(['preset 0', 'groupDone 2']))
    await both(pages, click('#btnHideCompleted'))
    await check(pages, 'hide on')
    const uid = await pickUid(legacyPage, '#grid-special .checklist-slot.is-visible:not(.is-completed)')
    await both(pages, click(`${card(uid)} [data-action="completeUnit"]`))
    await check(pages, 'a completed material hides')
    await both(pages, click('#btnHideCompleted'))
    await check(pages, 'hide off')
    await both(pages, click('#btnRestoreAll'))
    await check(pages, '전체 초기화 pending')
    await both(pages, click('#btnRestoreAll'))
    await check(pages, '전체 초기화 cancelled')
    await both(pages, click('#btnRestoreAll'))
    for (const page of [legacyPage, appPage]) await expect(page.locator('#btnRestoreAll')).toHaveClass(/reset-btn-done/, { timeout: 4000 })
    await check(pages, '전체 초기화 done')
    for (const page of [legacyPage, appPage]) await expect(page.locator('#btnRestoreAll')).not.toHaveClass(/reset-btn-done/, { timeout: 4000 })
    await check(pages, '전체 초기화 idle again')
  })

  test('조합 추적: buttons, usage tags, banner, Esc, outside click and operations', async ({ legacyPage, appPage }) => {
    const pages = { legacy: legacyPage, app: appPage }
    await open(pages)
    await loadState(pages, buildState(['cmd 말라쉬*2/불새케리건/광부', 'done 알라라크 1']))
    const goal = await pickUid(legacyPage, '#grid-target .checklist-slot.is-visible')
    await both(pages, click(`${card(goal)} .d-target-badge`))
    await check(pages, 'track a final goal')
    const tags = '.checklist-slot.is-visible .d-reason-wrap[aria-hidden="false"] .d-reason-tag'
    const parent = await legacyPage.locator(tags).filter({ visible: true }).first().getAttribute('data-uid')
    await both(pages, click(`${tags}[data-uid="${parent}"]`))
    await check(pages, 'a usage tag switches tracking')
    await both(pages, (page) => page.keyboard.press('Escape'))
    await check(pages, 'Esc ends tracking')
    const direct = await pickUid(legacyPage, '#grid-special .checklist-slot.is-visible')
    await both(pages, click(`${card(direct)} .d-target-badge`))
    await check(pages, 'track a direct material')
    await both(pages, click(`${card(direct)} .d-name-inline`))
    await check(pages, 'a click outside any action ends tracking')
    await both(pages, click(`${card(goal)} .d-target-badge`))
    await both(pages, click('#checklistTrackingStatus .tracking-status-close'))
    await check(pages, 'the banner close button ends tracking')
    await both(pages, click(`${card(goal)} .d-target-badge`))
    await both(pages, click(`${card(goal)} .d-target-badge`))
    await check(pages, 'the same track button ends tracking')
    await both(pages, click(`${card(goal)} .d-target-badge`))
    const inTree = await pickUid(legacyPage, '.checklist-slot.is-visible.highlighted-tree:not(.is-completed):not(.is-final-goal)')
    await both(pages, click(`${card(inTree)} [data-action="completeUnit"]`))
    await check(pages, 'an operation ends tracking')
  })

  test('collapse: group toggles and the tracking snapshot', async ({ legacyPage, appPage }) => {
    const pages = { legacy: legacyPage, app: appPage }
    await open(pages)
    await loadState(pages, buildState(['cmd 불새케리건/나루드']))
    const title = (id: string) => `#${id} > .checklist-group-title`
    await both(pages, click(title('group-upper-hidden')))
    await check(pages, 'open 히든 재료')
    await both(pages, click(`${title('group-basic-hidden')} .grp-title-main`))
    await check(pages, 'open 기본 재료')
    await both(pages, click(title('group-target')))
    await check(pages, 'collapse 최종 목표')
    await both(pages, click(title('group-basic-hidden')))
    await check(pages, 'collapse 기본 재료')
    const tags = '#grid-upper-hidden .checklist-slot.is-visible .d-reason-wrap[aria-hidden="false"] .d-reason-tag'
    const parent = await legacyPage.locator(tags).filter({ visible: true }).first().getAttribute('data-uid')
    await both(pages, click(`${tags}[data-uid="${parent}"]`))
    await check(pages, 'tracking opens every shown group')
    await both(pages, click(title('group-special')))
    await check(pages, 'collapse 직속 재료 while tracking')
    await both(pages, (page) => page.keyboard.press('Escape'))
    await check(pages, 'ending tracking restores the snapshot')
    await both(pages, click('#btnHideCompleted'))
    await check(pages, 'the next update re-opens 최종 목표')
    await both(pages, click('#btnHideCompleted'))
    await check(pages, 'hide off')
  })

  test('detail tabs keep their view across updates', async ({ legacyPage, appPage }) => {
    const pages = { legacy: legacyPage, app: appPage }
    await open(pages)
    await loadState(pages, buildState(['cmd 말라쉬*2/아몬']))
    const uid = await pickUid(legacyPage, '#grid-special .checklist-slot.is-visible:not(.is-completed)')
    await both(pages, click(`${card(uid)} .d-detail-tab[data-detail-view="recipe"]`))
    await check(pages, '조합법 tab')
    const other = await pickUid(legacyPage, `#grid-special .checklist-slot.is-visible:not(.is-completed):not(${card(uid)})`)
    await both(pages, click(`${card(other)} [data-action="completeUnit"]`))
    await check(pages, 'an update keeps the tab')
    await both(pages, click(`${card(uid)} [data-action="completeUnit"]`))
    await check(pages, 'completing the card keeps the tab')
    await both(pages, click(`${card(other)} .d-detail-tab[data-detail-view="recipe"]`))
    await both(pages, click(`${card(other)} .d-detail-tab[data-detail-view="usage"]`))
    await check(pages, '상위조합 tab again')
  })

  test('the paging media query re-renders the pages', async ({ legacyPage, appPage }) => {
    test.skip(viewport.isMobile, 'touch contexts keep their device size')
    const pages = { legacy: legacyPage, app: appPage }
    await open(pages)
    await loadState(pages, buildState(['preset 1']))
    await both(pages, click('#group-upper-hidden > .checklist-group-title'))
    await both(pages, (page) => page.setViewportSize({ width: 700, height: 900 }))
    await check(pages, 'phone width: pages of 2')
    await both(pages, (page) => page.setViewportSize({ width: 900, height: 500 }))
    await check(pages, 'short landscape: pages of 2')
    await both(pages, (page) => page.setViewportSize({ width: viewport.width, height: viewport.height }))
    await check(pages, 'back to pages of 6')
  })

  test('the panel swipe switches views', async ({ legacyPage, appPage }) => {
    test.skip(!viewport.hasTouch, 'touch only')
    const pages = { legacy: legacyPage, app: appPage }
    await open(pages)
    await loadState(pages, buildState(['cmd 불새케리건']))
    await both(pages, click('#group-target > .checklist-group-title'))
    await check(pages, '최종 목표 collapsed')
    // Started inside a card grid: that is the grid's own pager, no switch.
    await both(pages, async (page) => swipe(page, await centerOf(page, '#grid-special .checklist-slot.is-visible .d-name'), -160))
    await check(pages, 'a swipe inside a grid does nothing')
    // Left on a group title: legacy switchLayout('checklist') runs one more update.
    await both(pages, async (page) => swipe(page, await centerOf(page, '#group-target .grp-title-main'), -160))
    await check(pages, 'swipe left updates the checklist (최종 목표 re-opens)')
    await both(pages, async (page) => swipe(page, await centerOf(page, '#group-special .grp-title-main'), 160))
    await expect(legacyPage.locator('#mainLayout')).toHaveClass(/view-unitboard/)
    await expect(appPage).toHaveURL(/\/site\/next\/$/)
    await expect(appPage.locator('#mainLayout')).toHaveClass(/view-unitboard/)
    await check(pages, 'swipe right shows the unit board')
  })
}

for (const lang of ['ko', 'en'] as const) {
  test.describe(`checklist flows (${lang})`, () => {
    test.use({ seed: nexusStorage({ language: lang }) })
    test.describe.configure({ timeout: 120_000 })
    // English runs on the desktop only: its texts, the rules are the same at every size.
    forEachViewport(test, flows, lang === 'ko' ? undefined : [VIEWPORTS.desktop])
  })
}
