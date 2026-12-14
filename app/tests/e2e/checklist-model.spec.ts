/**
 * Differential test of the checklist model (src/domain/checklist.ts) against the real legacy
 * checklist DOM, approach (a): Playwright drives the legacy page at /site/ and, in the same
 * test, the model is computed in Node and mapped to the same normalized form.
 *
 * - A test-only hook (page.addInitScript) wraps window.NEXUS_CHECKLIST so the legacy
 *   checklist context (ctx: getters onto the app.js closure, nothing modified) is kept as
 *   window.__nexusChecklistCtx. Through it the test reads _unitRestoreLevels and
 *   _unitNativeLevels and writes a seeded state into the live Maps, then runs the real update
 *   pipeline with ctx.commitNexusStateChange(). Before each seed the 8-entry requirements cache
 *   (keyed by the sorted maps) is flushed with throwaway keys, since a hit could carry the Map
 *   orders of an earlier selection order (a documented deviation of the port).
 * - Seeds are built by domain operations (selection, commands, presets, completeUnit, group
 *   complete/restore with the model's own restoreLevels, pause/restore, 선택 초기화,
 *   hide-completed) run through the store loop (clone → op → reconcile), as the app will.
 * - Tracking and group toggles go through the real document click listener (a synthetic
 *   [data-action=toggleHighlight] button, the group title). The model side tracks the same
 *   uid and runs the collapse reducer (applyChecklistCollapse etc.) once per legacy update.
 * - Every step compares the whole board: groups (display, collapse, count badge, button
 *   disabled/title/label), the grid layout (pages and unpaged cards), every card (classes,
 *   hidden, ready, track button, usage tags, conditions, recipe tab or goal block rows,
 *   notes, essence, craft row), the empty message, the tracking banner, the hide-completed
 *   button, _unitRestoreLevels (entries in order) and _unitNativeLevels (values).
 * - It runs on a desktop viewport (pages of 6) and a 390 px phone viewport (pages of 2), plus
 *   a boot test that seeds nexusSaveData in localStorage, and the group-complete confirmation.
 *
 *   E2E_PORT=3102 npx playwright test tests/e2e/checklist-model.spec.ts
 */
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { createCatalog, type UnitRow, type UserConfig } from '~/domain/catalog'
import {
  CHECKLIST_MOBILE_PAGE_SIZE,
  CHECKLIST_PAGE_SIZE,
  CHECKLIST_TEXT,
  applyChecklistCollapse,
  buildChecklistModel,
  createChecklistCollapse,
  toggleChecklistGroup,
  trackChecklistCollapse,
  type ChecklistCollapse,
  type ChecklistGroupId,
  type ChecklistModel,
  type ChecklistSlot,
  type RecipeRow,
  type RecipeRows,
} from '~/domain/checklist'
import { createNexusContext } from '~/domain/context'
import { parseSaveData, serializeSaveData } from '~/domain/persistence'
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
import { cloneState, createEmptyState, type NexusSnapshot, type NexusState, type OpResult } from '~/domain/state'
import { GROUP_DEFS, type UnitId } from '~/domain/system'
import { loadLegacyData } from '../../vite/nexus-legacy'

// Legacy and the port sort names with the runtime's default locale (a documented quirk: 'ARES'
// sorts after Hangul under ko, before it under en). The page runs with locale ko-KR, so the
// model computed in this Node worker must use the same default.
const nativeLocaleCompare = String.prototype.localeCompare
String.prototype.localeCompare = function (this: string, that: string, locales?: Intl.LocalesArgument, options?: Intl.CollatorOptions) {
  return nativeLocaleCompare.call(this, that, locales ?? 'ko-KR', options)
}

const REPO_ROOT = decodeURIComponent(new URL('../../..', import.meta.url).pathname)
const data = loadLegacyData(REPO_ROOT)
const cat = createCatalog(data.UNIT_DATABASE as unknown as UnitRow[], data.NEXUS_USER_CONFIG as UserConfig)
const ctx = createNexusContext(cat, { view: 'checklist' })

const DESKTOP = { width: 1600, height: 1000 }
const PHONE = { width: 390, height: 844 }

// ── Normalized board ────────────────────────────────────────────────────────────────────

interface NormRow {
  cls: string
  color: string
  grade: string | null
  name: string
  tool: boolean
  conds: string[]
  qty: string | null
}
interface NormRecipe {
  empty: string | null
  rows: NormRow[]
  tsc: string[]
}
interface NormCard {
  uid: string
  name: string
  grade: string
  classes: string
  hidden: boolean
  ready: boolean
  track: { pressed: string; tracking: boolean; label: string } | null
  usage: { cls: string; uid: string; title: string; grade: string; main: string; tool: boolean; qty: string; arrow: string }[]
  cond: { label: string; rows: [string, string][] } | null
  recipe: ({ meta: string } & NormRecipe) | null
  goal: ({ label: string; count: string } & NormRecipe) | null
  notes: string[]
  essence: { aria: string; chips: [string, string, string][] } | null
  craft: { req: string; label: string; buttons: { action: string; batch: string | null; disabled: boolean; text: string }[]; done: string | null }
}
interface NormButton {
  disabled: boolean
  title: string
  label: string
}
interface NormGroup {
  id: string
  shown: boolean
  collapsed: boolean
  gridHidden: boolean
  iconRotated: boolean
  count: string
  complete: NormButton & { pending: boolean }
  restore: NormButton
  layout: (string | string[])[]
  cards: NormCard[]
}
interface NormBoard {
  highlightMode: boolean
  empty: string | null
  banner: { hidden: boolean; name: string }
  hide: { pressed: string; state: string; title: string; active: boolean; label: string }
  restoreLevels: [string, number][]
  nativeLevels: [string, number | null][]
  groups: NormGroup[]
}
interface LegacyResult {
  board: NormBoard
  /** Classified cards left in the pool or visible there (must be none). */
  poolVisible: string[]
  state: { active: [string, number][]; completed: [string, number][]; completedTargets: [string, number][]; retained: [string, number][] }
  tracked: string | null
}

const CARD_CLASSES = ['has-target', 'is-completed', 'is-final-goal', 'is-direct-material', 'is-material-ready', 'is-visible', 'highlighted-tree']

function normRow(row: RecipeRow, mode: 'rows' | 'badges'): NormRow {
  if (row.kind === 'muted') return { cls: 'recipe-token-muted', color: '', grade: null, name: row.text, tool: false, conds: [], qty: null }
  if (row.stacked) {
    return {
      cls: `recipe-badge recipe-badge-stacked ${row.tagClass}`,
      color: row.color,
      grade: row.grade || null,
      name: row.name,
      tool: false,
      conds: row.stacked.map((line) => `badge-cond:${line}`),
      qty: `×${row.qty}`,
    }
  }
  const conds = row.cond ? [row.cond.kind === 'special' ? `badge-special-cond:${CHECKLIST_TEXT.specialCondition}` : `badge-cond:${row.cond.text}`] : []
  if (mode === 'rows') {
    return { cls: `d-recipe-row ${row.tagClass}`, color: '', grade: row.grade || CHECKLIST_TEXT.unknownGrade, name: row.name, tool: row.tool, conds, qty: `×${row.qty}` }
  }
  return { cls: `recipe-badge ${row.tagClass}`, color: row.color, grade: row.grade || null, name: row.name, tool: row.tool, conds, qty: `×${row.qty}` }
}

function normRecipe(rows: RecipeRows, mode: 'rows' | 'badges'): NormRecipe {
  if (rows.kind === 'empty') return { empty: CHECKLIST_TEXT.noRecipe, rows: [], tsc: [] }
  return { empty: null, rows: rows.rows.map((row) => normRow(row, mode)), tsc: rows.specialConditions.map((item) => item.html) }
}

function normCard(slot: ChecklistSlot): NormCard {
  const classes = [
    !slot.completed && 'has-target',
    slot.completed && 'is-completed',
    slot.finalGoal && 'is-final-goal',
    slot.directMaterial && 'is-direct-material',
    slot.materialReady && 'is-material-ready',
    !slot.hidden && 'is-visible',
    slot.highlighted && 'highlighted-tree',
  ].filter(Boolean)
  const { craft } = slot
  return {
    uid: slot.id,
    name: slot.name + (slot.specialCondition ? CHECKLIST_TEXT.specialCondition : ''),
    grade: slot.grade,
    classes: classes.join(' '),
    hidden: slot.hidden,
    ready: slot.materialReady,
    track: slot.track.shown ? { pressed: String(slot.track.pressed), tracking: slot.track.pressed, label: slot.track.label } : null,
    usage: slot.usage.map((entry) => ({
      cls: `d-reason-tag ${entry.tagClass} is-split-reason`,
      uid: entry.parentUid,
      title: CHECKLIST_TEXT.usageTagTitle,
      grade: entry.grade,
      main: entry.tool ? `${entry.parentName} ${CHECKLIST_TEXT.toolBadge}` : entry.parentName,
      tool: entry.tool,
      qty: `×${entry.qty}`,
      arrow: '↗',
    })),
    cond: slot.conditions.length ? { label: CHECKLIST_TEXT.conditionLabel, rows: slot.conditions.map((row) => [row.text, `×${row.qty}`]) } : null,
    recipe: slot.finalGoal ? null : { meta: slot.recipe.meta.text, ...normRecipe(slot.recipe.rows, 'rows') },
    goal: slot.finalGoal ? { label: CHECKLIST_TEXT.conditionLabel, count: slot.recipe.countText, ...normRecipe(slot.recipe.rows, 'badges') } : null,
    notes: slot.notes.map((note) => note.text),
    essence: slot.essence
      ? { aria: slot.essence.ariaLabel, chips: slot.essence.chips.map((chip) => [`uc-essence-chip uc-essence-${chip.id}`, chip.label, String(chip.value)]) }
      : null,
    craft: {
      req: String(craft.needed),
      label: CHECKLIST_TEXT.qtyUnit,
      buttons: [
        ...(craft.batch
          ? [
              { action: 'addComplete', batch: '1', disabled: craft.batch.oneDisabled, text: '+1개' },
              { action: 'addComplete', batch: '10', disabled: craft.batch.tenDisabled, text: '+10개' },
            ]
          : []),
        ...(craft.done ? [] : [{ action: 'completeUnit', batch: null, disabled: false, text: CHECKLIST_TEXT.complete }]),
      ],
      done: craft.done ? CHECKLIST_TEXT.completeDone : null,
    },
  }
}

function normalizeModel(model: ChecklistModel, collapse: ChecklistCollapse): NormBoard {
  return {
    highlightMode: model.highlightMode,
    empty: model.empty ? CHECKLIST_TEXT.empty : null,
    banner: { hidden: !model.trackingBanner, name: model.trackingBanner?.name ?? '' },
    hide: {
      pressed: String(model.hideCompleted.active),
      state: model.hideCompleted.state,
      title: model.hideCompleted.title,
      active: model.hideCompleted.active,
      label: CHECKLIST_TEXT.hideCompleted,
    },
    restoreLevels: [...model.restoreLevels],
    nativeLevels: [...model.nativeLevels],
    groups: model.groups.map((group) => ({
      id: group.id,
      shown: group.shown,
      ...collapse.groups[group.id],
      count: group.count.text,
      complete: { disabled: group.complete.disabled, title: group.complete.title, label: group.complete.label, pending: false },
      restore: { disabled: group.restore.disabled, title: group.restore.title, label: group.restore.label },
      layout: [...group.unpaged.map((slot) => slot.id), ...group.pages.map((page) => page.map((slot) => slot.id))],
      cards: [...group.unpaged, ...group.pages.flat()].map(normCard),
    })),
  }
}

// ── Legacy side (runs in the page) ──────────────────────────────────────────────────────

type LegacyAction =
  | {
      kind: 'state'
      active: [string, number][]
      completed: [string, number][]
      completedTargets: [string, number][]
      retained: [string, number][]
      hideCompleted: boolean
      clearHighlight: boolean
    }
  | { kind: 'track'; uid: string | null }
  | { kind: 'toggleGroup'; id: string }
  | { kind: 'none' }

/** Captures the legacy checklist context the checklist factory receives (test-only hook). */
function installHook() {
  let factory: unknown
  Object.defineProperty(window, 'NEXUS_CHECKLIST', {
    configurable: true,
    get: () => factory,
    set: (fn: (moduleCtx: unknown) => unknown) => {
      factory = (moduleCtx: unknown) => {
        ;(window as any).__nexusChecklistCtx = moduleCtx
        return fn(moduleCtx)
      }
    },
  })
}

/** Applies one action in the legacy page, waits for its update and extracts the board. */
async function legacyStep({ action, nativeIds, groupIds }: { action: LegacyAction; nativeIds: string[]; groupIds: string[] }): Promise<LegacyResult> {
  const lctx = (window as any).__nexusChecklistCtx
  const fill = (map: Map<string, number>, entries: [string, number][]) => {
    map.clear()
    for (const [key, value] of entries) map.set(key, value)
  }
  if (action.kind === 'state') {
    // Flush the requirements cache (8 entries, insertion order, keyed by the sorted maps).
    const w = window as any
    for (let i = 0; i < 8; i++) {
      w.__evictSeq = (w.__evictSeq || 0) + 1
      lctx.activeUnits.clear()
      lctx.completedUnits.clear()
      lctx.completedUnits.set('__evict', w.__evictSeq)
      lctx.calculateBoardRequirements()
    }
    fill(lctx.activeUnits, action.active)
    fill(lctx.completedUnits, action.completed)
    fill(lctx.completedTargets, action.completedTargets)
    fill(lctx._selectionResetRetainedCompleted, action.retained)
    if (lctx._hideCompleted !== action.hideCompleted) (document.getElementById('btnHideCompleted') as HTMLElement).click()
    lctx.commitNexusStateChange({ clearHighlight: action.clearHighlight })
  } else if (action.kind === 'track') {
    const button = document.createElement('button')
    button.type = 'button'
    button.dataset.action = 'toggleHighlight'
    if (action.uid) button.dataset.uid = action.uid
    document.body.appendChild(button)
    button.click()
    button.remove()
  } else if (action.kind === 'toggleGroup') {
    ;(document.querySelector(`#${action.id} > .checklist-group-title`) as HTMLElement).click()
  }
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))

  const text = (el: Element | null | undefined) => (el ? (el.textContent ?? '') : null)
  const recipeOf = (root: Element | null) => {
    const empty = root?.querySelector('.recipe-empty-msg')
    if (!root || empty) return { empty: text(empty), rows: [], tsc: [] }
    const rows = Array.from(root.querySelector('.recipe-vertical')?.children ?? []).map((row) => {
      const el = row as HTMLElement
      const main = el.querySelector('.d-reason-main')
      return {
        cls: el.className,
        color: el.style.color || '',
        grade: text(el.querySelector('.d-reason-grade')),
        name: el.classList.contains('recipe-token-muted')
          ? (el.textContent ?? '')
          : (text(el.querySelector('.recipe-badge-name')) ?? main?.firstChild?.nodeValue ?? ''),
        tool: !!el.querySelector('.tool-badge'),
        conds: Array.from(el.querySelectorAll('.badge-cond, .badge-special-cond')).map((cond) => `${cond.className}:${cond.textContent}`),
        qty: text(el.querySelector('.badge-qty, .d-reason-qty')),
      }
    })
    return { empty: null, rows, tsc: Array.from(root.querySelectorAll('.tsc-item')).map((item) => item.innerHTML) }
  }
  const card = (el: HTMLElement) => {
    const uid = el.dataset.uid ?? ''
    const finalGoal = el.classList.contains('is-final-goal')
    const badge = el.querySelector('.d-target-badge') as HTMLButtonElement
    const cond = el.querySelector(`#d-cond-${CSS.escape(uid)}`) as HTMLElement
    const craft = el.querySelector(`#craft-wrap-${CSS.escape(uid)}`) as HTMLElement
    const essence = el.querySelector('.uc-essence-summary')
    const goalLabel = el.querySelector('.d-goal-recipe-wrap .recipe-label')
    return {
      uid,
      name: text(el.querySelector('.d-name-inline')) ?? '',
      grade: text(el.querySelector('.gtag')) ?? '',
      classes: ['has-target', 'is-completed', 'is-final-goal', 'is-direct-material', 'is-material-ready', 'is-visible', 'highlighted-tree']
        .filter((name) => el.classList.contains(name))
        .join(' '),
      hidden: el.style.display === 'none',
      ready: !(el.querySelector('.d-material-ready') as HTMLElement).hidden,
      track: badge.hidden ? null : { pressed: badge.getAttribute('aria-pressed') ?? '', tracking: badge.classList.contains('is-tracking'), label: badge.textContent ?? '' },
      usage: Array.from(el.querySelectorAll(`#d-reason-${CSS.escape(uid)} > .d-reason-tag`)).map((tag) => {
        const t = tag as HTMLElement
        return {
          cls: t.className,
          uid: t.dataset.uid ?? '',
          title: t.title,
          grade: text(t.querySelector('.d-reason-grade')) ?? '',
          main: text(t.querySelector('.d-reason-main')) ?? '',
          tool: !!t.querySelector('.tool-badge'),
          qty: text(t.querySelector('.d-reason-qty')) ?? '',
          arrow: text(t.querySelector('.d-reason-arrow')) ?? '',
        }
      }),
      cond:
        cond.style.display === 'none'
          ? null
          : {
              label: text(cond.querySelector('.recipe-label')) ?? '',
              rows: Array.from(cond.querySelectorAll('.d-condition-row')).map((row) => [text(row.querySelector('.d-cond-text')) ?? '', text(row.querySelector('.d-cond-qty')) ?? '']),
            },
      recipe: finalGoal ? null : { meta: text(el.querySelector('.d-recipe-meta')) ?? '', ...recipeOf(el.querySelector('.d-recipe-wrap .d-recipe-content')) },
      goal: finalGoal
        ? { label: goalLabel?.firstChild?.nodeValue ?? '', count: text(el.querySelector('.d-goal-recipe-wrap .d-recipe-count')) ?? '', ...recipeOf(el.querySelector('.d-goal-recipe-wrap .uc-recipe-area')) }
        : null,
      notes: Array.from(el.querySelectorAll('.uc-note')).map((note) => note.textContent ?? ''),
      essence:
        finalGoal && essence
          ? {
              aria: essence.getAttribute('aria-label') ?? '',
              chips: Array.from(essence.querySelectorAll('.uc-essence-chip')).map((chip) => [chip.className, text(chip.firstElementChild) ?? '', text(chip.querySelector('.uc-essence-value')) ?? '']),
            }
          : null,
      craft: {
        req: text(craft.querySelector('.req-text')) ?? '',
        label: text(craft.querySelector('.req-label')) ?? '',
        buttons: Array.from(craft.querySelectorAll('button')).map((button) => ({
          action: button.dataset.action ?? '',
          batch: button.dataset.batch ?? null,
          disabled: button.disabled,
          text: button.textContent ?? '',
        })),
        done: text(craft.querySelector('.complete-done-label')),
      },
    }
  }

  const board = document.getElementById('checklistContent') as HTMLElement
  const msg = document.getElementById('checklist-empty-msg') as HTMLElement
  const status = document.getElementById('checklistTrackingStatus') as HTMLElement
  const hide = document.getElementById('btnHideCompleted') as HTMLElement
  const groups = groupIds.map((id) => {
    const grp = document.getElementById(id) as HTMLElement
    const grid = grp.querySelector('.checklist-grid') as HTMLElement
    const icon = grp.querySelector('.grp-toggle-icon') as HTMLElement
    const complete = grp.querySelector('[data-action="completeGroup"]') as HTMLButtonElement
    const restore = grp.querySelector('[data-action="resetGroup"]') as HTMLButtonElement
    return {
      id,
      shown: grp.style.display !== 'none',
      collapsed: grp.classList.contains('collapsed'),
      gridHidden: grid.style.display === 'none',
      iconRotated: icon.style.transform === 'rotate(-90deg)',
      count: text(document.getElementById(`grp-count-${grid.id}`)) ?? '',
      complete: { disabled: complete.disabled, title: complete.title, label: text(complete.querySelector('.group-complete-label')) ?? '', pending: complete.classList.contains('group-complete-pending') },
      restore: { disabled: restore.disabled, title: restore.title, label: text(restore.querySelector('span')) ?? '' },
      layout: Array.from(grid.children).map((child) =>
        child.classList.contains('checklist-page') ? Array.from(child.children).map((slot) => (slot as HTMLElement).dataset.uid ?? '') : ((child as HTMLElement).dataset.uid ?? ''),
      ),
      cards: Array.from(grid.querySelectorAll('.checklist-slot')).map((el) => card(el as HTMLElement)),
    }
  })
  const pool = document.getElementById('checklist-slot-pool') as HTMLElement
  return {
    board: {
      highlightMode: board.classList.contains('highlight-mode'),
      empty: msg.style.display === 'block' ? (msg.textContent ?? '') : null,
      banner: { hidden: status.hidden, name: text(document.getElementById('checklistTrackingName')) ?? '' },
      hide: {
        pressed: hide.getAttribute('aria-pressed') ?? '',
        state: text(document.getElementById('btnHideCompletedState')) ?? '',
        title: hide.title,
        active: hide.classList.contains('hide-completed-active'),
        label: text(document.getElementById('btnHideCompletedLabel')) ?? '',
      },
      restoreLevels: [...lctx._unitRestoreLevels],
      nativeLevels: nativeIds.map((id) => [id, lctx._unitNativeLevels.get(id) ?? null]),
      groups,
    },
    poolVisible: Array.from(pool.querySelectorAll('.checklist-slot')).filter((el) => (el as HTMLElement).style.display !== 'none' || el.classList.contains('is-visible')).map((el) => (el as HTMLElement).dataset.uid ?? ''),
    state: {
      active: [...lctx.activeUnits],
      completed: [...lctx.completedUnits],
      completedTargets: [...lctx.completedTargets],
      retained: [...lctx._selectionResetRetainedCompleted],
    },
    tracked: lctx._currentHighlight,
  } as LegacyResult
}

// ── Runner: the store loop, tracking and collapse on the model side ─────────────────────

type Op =
  | { op: 'cmd'; text: string }
  | { op: 'toggle'; uid: UnitId; qty?: number }
  | { op: 'qty'; uid: UnitId; qty: number }
  | { op: 'preset'; idx: number }
  | { op: 'done'; uid: UnitId; amount?: number }
  | { op: 'groupDone'; level: number }
  | { op: 'groupRestore'; level: number }
  | { op: 'pause'; uid: UnitId }
  | { op: 'restore'; uid: UnitId }
  | { op: 'restorePaused'; uid: UnitId }
  | { op: 'discard'; uid: UnitId }
  | { op: 'resetBoard' }
  | { op: 'hide' }
  | { op: 'track'; pick: string }
  | { op: 'toggleGroup'; id: ChecklistGroupId }
  | { op: 'refresh' }

/** Parses 'done 알라라크 1' style steps; uids are cleaned unit names. */
function parseOp(line: string): Op {
  const [name = '', ...args] = line.split(' ')
  const arg = args.join(' ')
  const num = (value: string | undefined) => (value === undefined ? undefined : Number(value))
  switch (name) {
    case 'cmd': return { op: 'cmd', text: arg }
    case 'toggle': return { op: 'toggle', uid: args[0]!, qty: num(args[1]) }
    case 'qty': return { op: 'qty', uid: args[0]!, qty: Number(args[1]) }
    case 'preset': return { op: 'preset', idx: Number(args[0]) }
    case 'done': return { op: 'done', uid: args[0]!, amount: num(args[1]) }
    case 'groupDone': return { op: 'groupDone', level: Number(args[0]) }
    case 'groupRestore': return { op: 'groupRestore', level: Number(args[0]) }
    case 'pause': return { op: 'pause', uid: args[0]! }
    case 'restore': return { op: 'restore', uid: args[0]! }
    case 'restorePaused': return { op: 'restorePaused', uid: args[0]! }
    case 'discard': return { op: 'discard', uid: args[0]! }
    case 'resetBoard': return { op: 'resetBoard' }
    case 'hide': return { op: 'hide' }
    case 'track': return { op: 'track', pick: arg }
    case 'toggleGroup': return { op: 'toggleGroup', id: arg as ChecklistGroupId }
    case 'refresh': return { op: 'refresh' }
    default: throw new Error(`unknown step ${line}`)
  }
}

interface Coverage {
  states: Set<string>
  steps: number
  tracked: number
  hideOn: number
  pageSizes: Set<number>
  groupStates: Set<string>
  kinds: Set<string>
  grids: Set<string>
  ready: number
  tools: number
  merged: number
  partial: number
  over: number
}

function newCoverage(): Coverage {
  return { states: new Set(), steps: 0, tracked: 0, hideOn: 0, pageSizes: new Set(), groupStates: new Set(), kinds: new Set(), grids: new Set(), ready: 0, tools: 0, merged: 0, partial: 0, over: 0 }
}

const ORIGIN = `http://127.0.0.1:${process.env.E2E_PORT ?? 3100}`

class Runner {
  state: NexusState = createEmptyState()
  tracked: UnitId | null = null
  collapse: ChecklistCollapse = createChecklistCollapse()

  private constructor(
    readonly context: BrowserContext,
    readonly page: Page,
    readonly pageSize: number,
    readonly coverage: Coverage,
  ) {}

  /**
   * A fresh browser context (own localStorage) on the legacy page with the hook, optionally
   * booted from a seeded nexusSaveData, switched to the checklist view and compared once.
   */
  static async open(browser: Browser, viewport: { width: number; height: number }, pageSize: number, coverage: Coverage, saveData?: string) {
    const context = await browser.newContext({ baseURL: ORIGIN, viewport, locale: 'ko-KR', timezoneId: 'Asia/Seoul' })
    await context.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (route) => route.abort())
    await context.addInitScript(installHook)
    if (saveData !== undefined) await context.addInitScript((value) => localStorage.setItem('nexusSaveData', value), saveData)
    const page = await context.newPage()
    const runner = new Runner(context, page, pageSize, coverage)
    if (saveData !== undefined) {
      runner.state = parseSaveData(ctx, saveData)
      reconcile(ctx, runner.state)
    }
    await page.goto('/site/')
    await page.waitForFunction(() => (window as any).__nexusAppReady === true)
    await page.evaluate(() => (document.getElementById('btnViewChecklist') as HTMLElement).click())
    await runner.compare('boot', { kind: 'none' })
    return runner
  }

  close() {
    return this.context.close()
  }

  model(): ChecklistModel {
    return buildChecklistModel(ctx, this.state, calculateBoardRequirements(cat, this.state.active, this.state.completed), {
      tracked: this.tracked,
      pageSize: this.pageSize,
    })
  }

  private run(fn: (draft: NexusState) => OpResult): OpResult {
    const draft = cloneState(this.state)
    const result = fn(draft)
    if (result.commit) reconcile(ctx, draft)
    this.state = draft
    return result
  }

  private pickTrack(pick: string): UnitId | null {
    const model = this.model()
    const groupSlots = (pid: string) => model.groups.find((group) => group.pid === pid)?.slots ?? []
    switch (pick) {
      case '@none': return null
      case '@same': return this.tracked
      case '@target': return groupSlots('grid-target')[0]?.id ?? null
      case '@special': return groupSlots('grid-special')[0]?.id ?? null
      case '@deep': return (groupSlots('grid-basic-hidden')[0] ?? groupSlots('grid-upper-hidden')[0])?.id ?? null
      case '@reason': {
        for (const slot of model.slots.values()) {
          const deep = slot.usage.find((entry) => entry.depth === 2)
          if (deep) return deep.parentUid
        }
        return [...model.slots.values()].find((slot) => slot.usage.length)?.usage[0]?.parentUid ?? null
      }
      default: return pick
    }
  }

  async step(label: string, op: Op) {
    let action: LegacyAction
    switch (op.op) {
      case 'track': {
        const uid = this.pickTrack(op.pick)
        const previous = this.tracked
        this.tracked = !uid || uid === previous ? null : uid
        this.collapse = trackChecklistCollapse(this.collapse, previous, this.tracked)
        action = { kind: 'track', uid }
        break
      }
      case 'toggleGroup':
        this.collapse = toggleChecklistGroup(this.collapse, op.id)
        await this.compare(label, { kind: 'toggleGroup', id: op.id }, false)
        return
      default: {
        const levels = this.model().restoreLevels
        const result = this.run((draft) => {
          switch (op.op) {
            case 'cmd': return processCommand(ctx, draft, op.text)
            case 'toggle': return toggleUnitSelection(ctx, draft, op.uid, op.qty)
            case 'qty': return setUnitQty(ctx, draft, op.uid, op.qty)
            case 'preset': return runPreset(ctx, draft, op.idx)
            case 'done': return completeUnit(ctx, draft, op.uid, op.amount)
            case 'groupDone': return completeGroup(ctx, draft, op.level, levels)
            case 'groupRestore': return resetGroupCompleted(ctx, draft, op.level, levels)
            case 'pause': return pauseCartUnit(ctx, draft, op.uid)
            case 'restore': return restoreUnit(ctx, draft, op.uid)
            case 'restorePaused': return restorePausedUnit(ctx, draft, op.uid)
            case 'discard': return discardActiveCartUnit(ctx, draft, op.uid)
            case 'resetBoard': return resetUnitboard(ctx, draft)
            case 'hide': return toggleHideCompleted(draft)
            case 'refresh': return { commit: false, haptic: false, clearHighlight: false, toast: null }
          }
        })
        if (result.clearHighlight && this.tracked) {
          this.collapse = trackChecklistCollapse(this.collapse, this.tracked, null)
          this.tracked = null
        }
        action = {
          kind: 'state',
          active: [...this.state.active],
          completed: [...this.state.completed],
          completedTargets: [...this.state.completedTargets],
          retained: [...this.state.retained],
          hideCompleted: this.state.hideCompleted,
          clearHighlight: result.clearHighlight,
        }
      }
    }
    await this.compare(label, action)
  }

  /** Runs the action in legacy and compares the board with the model (an update ran unless `update` is false). */
  async compare(label: string, action: LegacyAction, update = true) {
    const model = this.model()
    if (update) this.collapse = applyChecklistCollapse(this.collapse, model)
    const legacy = await this.page.evaluate(legacyStep, {
      action,
      nativeIds: [...model.nativeLevels.keys()],
      groupIds: GROUP_DEFS.map((def) => def.id),
    })
    const where = `${label} [page ${this.pageSize}]`
    expect(legacy.tracked ?? null, `${where}: tracked`).toBe(this.tracked)
    expect(legacy.state, `${where}: legacy state after its update`).toEqual({
      active: [...this.state.active],
      completed: [...this.state.completed],
      completedTargets: [...this.state.completedTargets],
      retained: [...this.state.retained],
    })
    expect(legacy.poolVisible, `${where}: visible cards outside the grids`).toEqual([])
    const expected = normalizeModel(model, this.collapse)
    const { groups: legacyGroups, ...legacyRest } = legacy.board
    const { groups: expectedGroups, ...expectedRest } = expected
    expect(legacyRest, `${where}: board`).toEqual(expectedRest)
    legacyGroups.forEach((group, index) => {
      const want = expectedGroups[index]!
      const { cards, ...meta } = group
      const { cards: wantCards, ...wantMeta } = want
      expect(meta, `${where}: group ${group.id}`).toEqual(wantMeta)
      cards.forEach((card, cardIndex) => expect(card, `${where}: ${group.id} card ${card.uid}`).toEqual(wantCards[cardIndex]))
      expect(cards.length, `${where}: ${group.id} card count`).toBe(wantCards.length)
    })
    this.record(model)
  }

  private record(model: ChecklistModel) {
    const c = this.coverage
    c.steps++
    c.states.add(`${serializeSaveData(this.state)}|${this.tracked}`)
    if (model.tracked) c.tracked++
    if (model.hideCompleted.active) c.hideOn++
    c.pageSizes.add(this.pageSize)
    for (const group of model.groups) {
      c.groupStates.add(`${group.level}:complete:${group.complete.disabled ? 'off' : 'on'}`)
      c.groupStates.add(`${group.level}:restore:${group.restore.disabled ? 'off' : 'on'}`)
      if (group.slots.length) c.grids.add(group.pid)
    }
    for (const slot of model.slots.values()) {
      c.kinds.add(slot.kind)
      if (slot.materialReady) c.ready++
      if (slot.usage.some((entry) => entry.tool)) c.tools++
      if (slot.kind === 'mergedTarget') c.merged++
      const progress = this.state.completed.get(slot.id) || 0
      if (progress > 0 && slot.needed > 0) c.partial++
      if (slot.kind === 'material' && progress > (calculateBoardRequirements(cat, this.state.active, new Map()).baseMap.get(slot.id) || 0)) c.over++
    }
  }
}

// ── Scenarios ────────────────────────────────────────────────────────────────────────────

/** Hand-written walks over the rules (each starts from the empty board). */
const SCENARIOS: Record<string, string[]> = {
  'tools (말라쉬 → 드라켄레이저천공기)': [
    'cmd 말라쉬*2',
    'track @target',
    'track 드라켄레이저천공기',
    'track @deep',
    'track @none',
    'done 드라켄레이저천공기 1',
    'done 알라라크 1',
    'done 알라라크',
    'done 말라쉬 1',
    'hide',
    'done 말라쉬',
    'groupRestore 4',
    'groupRestore 5',
    'hide',
  ],
  'single target walk (특공대레이너 ×3)': [
    'qty 특공대레이너 3',
    'done 워필드장군 1',
    'done 워필드장군 10',
    'groupDone 2',
    'groupDone 3',
    'track @special',
    'done 워필드장군',
    'track @target',
    'track @same',
    'groupDone 5',
    'groupRestore 2',
    'groupRestore 5',
    'done 특공대레이너 1',
    'groupRestore 5',
  ],
  'presets and group completion': [
    'preset 0',
    'track @reason',
    'track @deep',
    'groupDone 2',
    'track @none',
    'hide',
    'groupDone 3',
    'groupDone 4',
    'hide',
    'groupRestore 3',
    'groupRestore 2',
    'preset 2',
    'groupDone 5',
    'groupRestore 4',
    'groupRestore 5',
  ],
  'merged targets and the 황제의증인 cap': [
    'cmd 황제의증인*2/자치령불곰/과학선',
    'track 자치령불곰',
    'done 타우렌우주해병 1',
    'done 자치령불곰 1',
    'track @special',
    'done 자치령불곰',
    'done 과학선 1',
    'qty 황제의증인 1',
    'groupDone 4',
    'groupRestore 4',
    'cmd 로리스완/타이커스핀들레이',
    'done 로리스완',
    'groupDone 5',
    'restore 타이커스핀들레이',
    'groupRestore 5',
  ],
  '도우미, one-time units and ready badges': [
    'cmd 광부/젤나가암살기사/오벨리스크/구속실',
    'done 타우렌화장실 1',
    'done 피의사냥꾼',
    'done 차원분광기 1',
    'track @target',
    'done 이곤스텟먼',
    'groupDone 3',
    'hide',
    'groupDone 5',
    'groupRestore 3',
    'cmd 데하카/아몬/나루드',
    'track @reason',
    'done 퀸',
    'groupDone 2',
    'hide',
  ],
  'partial, over-completion, pause and reset': [
    'qty 타이커스핀들레이 4',
    'done 로리스완 3',
    'done 이곤스텟먼 2',
    'done 자치령불곰 1',
    'resetBoard',
    'qty 타이커스핀들레이 1',
    'hide',
    'cmd 비밀작전노바',
    'pause 비밀작전노바',
    'restorePaused 비밀작전노바',
    'done 특공대레이너',
    'discard 타이커스핀들레이',
    'track @special',
    'toggleGroup group-target',
    'toggleGroup group-upper-hidden',
    'track @none',
    'groupRestore 5',
  ],
  'collapse: user toggles, emptied groups, tracking snapshot': [
    'cmd 불새케리건',
    'toggleGroup group-basic-hidden',
    'toggleGroup group-target',
    'refresh',
    'toggleGroup group-upper-hidden',
    'track @deep',
    'toggleGroup group-special',
    'track @target',
    'track @none',
    'refresh',
    'groupDone 2',
    'hide',
    'refresh',
    'hide',
    'groupRestore 2',
    'toggleGroup group-special',
    'track @special',
    'cmd 아몬',
    'track @none',
    'toggleGroup group-basic-hidden',
    'groupDone 5',
  ],
  'large selection': [
    'preset 8',
    'track @reason',
    'track @none',
    'groupDone 2',
    'hide',
    'groupDone 3',
    'hide',
    'cmd 땅굴파괴자*8/초월체/유물',
    'groupRestore 5',
  ],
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
  const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!
  return { next, pick, int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)) }
}

const SELECTABLE = cat.unitList.filter((unit) => cat.isSelectableUnitboardUnit(unit)).map((unit) => unit.id)
const SPECIAL = ['말라쉬', '광부', '황제의증인', '데하카', '타이커스핀들레이', '비밀작전노바', '자치령불곰', '과학선', '나루드', '아몬', '유물', '땅굴파괴자']

/** A random op, biased towards what the current board offers. */
function randomOp(random: ReturnType<typeof createRandom>, runner: Runner): Op {
  const model = runner.model()
  const open = [...model.slots.values()].filter((slot) => !slot.completed)
  const roll = random.next()
  if (roll < 0.18) return { op: 'toggle', uid: random.pick(random.next() < 0.3 ? SPECIAL : SELECTABLE), qty: random.next() < 0.5 ? 1 : undefined }
  if (roll < 0.25 && runner.state.active.size) return { op: 'qty', uid: random.pick([...runner.state.active.keys()]), qty: random.int(1, 6) }
  if (roll < 0.3) {
    const names = Array.from({ length: random.int(1, 3) }, () => `${random.pick(SELECTABLE)}${random.next() < 0.4 ? `*${random.int(2, 4)}` : ''}`)
    return { op: 'cmd', text: names.join('/') }
  }
  if (roll < 0.33) return { op: 'preset', idx: random.int(0, 8) }
  if (roll < 0.58 && open.length) {
    const slot = random.pick(open)
    return { op: 'done', uid: slot.id, amount: random.pick([undefined, 1, 1, 10, 3]) }
  }
  if (roll < 0.64) return { op: 'groupDone', level: random.int(2, 5) }
  if (roll < 0.69) return { op: 'groupRestore', level: random.int(2, 5) }
  if (roll < 0.72 && runner.state.active.size) return { op: 'pause', uid: random.pick([...runner.state.active.keys()]) }
  if (roll < 0.75 && runner.state.completedTargets.size) return { op: 'restore', uid: random.pick([...runner.state.completedTargets.keys()]) }
  if (roll < 0.77) return { op: 'resetBoard' }
  if (roll < 0.82) return { op: 'hide' }
  if (roll < 0.94) {
    const slots = [...model.slots.values()]
    const pick = random.next() < 0.6 && slots.length ? random.pick(slots).id : random.pick(['@target', '@special', '@deep', '@reason', '@none', '@same'])
    return { op: 'track', pick }
  }
  return { op: 'toggleGroup', id: random.pick(GROUP_DEFS).id }
}

const RANDOM_SEQUENCES = Number(process.env.CHECKLIST_SEQUENCES ?? 8)
const RANDOM_STEPS = Number(process.env.CHECKLIST_STEPS ?? 16)

function describeOp(op: Op): string {
  return Object.values(op).join(' ')
}

for (const [name, viewport, pageSize] of [
  ['desktop', DESKTOP, CHECKLIST_PAGE_SIZE],
  ['phone', PHONE, CHECKLIST_MOBILE_PAGE_SIZE],
] as const) {
  test.describe(`checklist model vs legacy DOM (${name}, pages of ${pageSize})`, () => {
    test.use({ viewport })
    test.describe.configure({ timeout: 300_000 })

    test('hand-written scenarios', async ({ browser }) => {
      const coverage = newCoverage()
      for (const [scenario, lines] of Object.entries(SCENARIOS)) {
        const runner = await Runner.open(browser, viewport, pageSize, coverage)
        for (const [index, line] of lines.entries()) await runner.step(`${scenario} #${index} ${line}`, parseOp(line))
        await runner.close()
      }
      report(`${name} scenarios`, coverage)
      expect(coverage.kinds).toEqual(new Set(['target', 'mergedTarget', 'completedTarget', 'material']))
      expect(coverage.grids.size).toBe(4)
      expect(coverage.groupStates.size).toBe(16)
      expect(coverage.tools).toBeGreaterThan(0)
      expect(coverage.ready).toBeGreaterThan(0)
      expect(coverage.over).toBeGreaterThan(0)
    })

    test('random sequences', async ({ browser }) => {
      const coverage = newCoverage()
      for (let sequence = 0; sequence < RANDOM_SEQUENCES; sequence++) {
        const random = createRandom(1000 + sequence)
        const runner = await Runner.open(browser, viewport, pageSize, coverage)
        for (let index = 0; index < RANDOM_STEPS; index++) {
          const op = randomOp(random, runner)
          await runner.step(`seed ${1000 + sequence} #${index} ${describeOp(op)}`, op)
        }
        await runner.close()
      }
      report(`${name} random`, coverage)
      expect(coverage.states.size).toBeGreaterThan(80)
    })
  })
}

test.describe('boot from nexusSaveData', () => {
  test('seeded localStorage renders like the model of the loaded state', async ({ browser }) => {
    const saves = [
      { active: [['나루드', 1], ['아몬', 1]], completed: [['공허분쇄자', 2], ['탈란다르', 1], ['원시케리건', 1]], hideCompleted: true },
      { active: [['말라쉬', 2], ['알라라크', 1]], completed: [['드라켄레이저천공기', 1], ['알라라크', 3]], completedTargets: [['광부', 1]] },
      { active: [['황제의증인', 5]], completed: [['자치령불곰', 9], ['과학선', 1]], selectionResetRetainedCompleted: [['자치령불곰', 9]] },
      { completedTargets: [['비밀작전노바', 1], ['땅굴파괴자', 8]], hideCompleted: true },
      { active: [['테사다르', 2], ['케이다란초석', 1], ['없는유닛', 1]], completed: [['ARES', 1]] },
    ]
    for (const save of saves) {
      const runner = await Runner.open(browser, DESKTOP, CHECKLIST_PAGE_SIZE, newCoverage(), JSON.stringify(save))
      await runner.step('boot then track', { op: 'track', pick: '@special' })
      await runner.close()
    }
  })

  test('the group 완료 confirmation keeps its pending label and title', async ({ browser }) => {
    const runner = await Runner.open(browser, DESKTOP, CHECKLIST_PAGE_SIZE, newCoverage())
    const { page } = runner
    await runner.step('select', parseOp('cmd 불새케리건'))
    const button = page.locator('#group-basic-hidden [data-action="completeGroup"]')
    await button.click()
    const group = runner.model().groups.find((item) => item.level === 2)!
    await expect(button).toHaveClass(/group-complete-pending/)
    await expect(button.locator('.group-complete-label')).toHaveText(CHECKLIST_TEXT.groupCompletePendingLabel)
    await expect(button).toHaveAttribute('title', CHECKLIST_TEXT.groupCompletePendingTitle)
    // The 4 s timeout restores the label and the bare description (no count) until the next update.
    await expect(button.locator('.group-complete-label')).toHaveText(group.complete.label, { timeout: 6000 })
    await expect(button).toHaveAttribute('title', group.complete.description)
    await runner.step('refresh', { op: 'refresh' })
    await runner.close()
  })
})

function report(label: string, c: Coverage) {
  console.log(
    `${label}: ${c.steps} steps, ${c.states.size} distinct states, tracked ${c.tracked}, hide on ${c.hideOn}, ` +
      `kinds ${[...c.kinds].join('/')}, group button states ${c.groupStates.size}/16, ready ${c.ready}, tool tags ${c.tools}, ` +
      `merged ${c.merged}, partial ${c.partial}, over-completed ${c.over}`,
  )
}
