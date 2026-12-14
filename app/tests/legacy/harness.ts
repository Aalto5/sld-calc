/**
 * Runs the legacy nexus code (repo root nexus/data.js, checklist.js, app.js) in a Node VM
 * with minimal DOM stubs, for differential tests of the TypeScript port.
 *
 * The legacy app is one IIFE, so the harness patches its tail (in memory only) to expose
 * a curated set of internals as `nx`, plus `nx.eval(code)`, a direct eval inside the IIFE
 * that can read or call any closure binding:
 *
 *   const legacy = loadLegacyNexus({ storage: { nexusSaveData: JSON.stringify(...) } })
 *   legacy.nx.setActiveUnitQty('나루드', 1); legacy.flush()
 *   legacy.storage.get('nexusSaveData')
 *   legacy.nx.eval('[...activeUnits]')
 *
 * `flush()` runs queued requestAnimationFrame callbacks (the legacy update pipeline:
 * requirements → clamp → render stubs → preset sync → save).
 *
 * Beyond direct calls, the document-level listeners of app.js are captured, so the real
 * click switch can be driven: `legacy.click({ action: 'runPreset', presetIdx: '4' })`.
 * With `timers: 'fake'`, setTimeout runs on a manual clock (`advanceTime`, `runNextTimer`),
 * which drives the 300 ms complete lock, the 4 s group-complete confirm, the 2 s reset-all
 * pending and the stepper hold-to-repeat deterministically.
 */
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'

export const REPO_ROOT = path.resolve(import.meta.dirname, '../../..')

/** Internals exposed from the legacy closure. Types are loose on purpose: this is legacy JS. */
export interface LegacyNexus {
  unitMap: Map<string, any>
  activeUnits: Map<string, number>
  pausedUnits: Map<string, number>
  completedUnits: Map<string, number>
  completedTargets: Map<string, number>
  retained: Map<string, number>
  PRESETS: any[]
  finalGoalPresetIds: Set<string>
  SYSTEM_CONFIG: any
  [name: string]: any
  /** Direct eval inside the legacy IIFE: any closure binding is in scope. */
  eval(code: string): any
}

/** Internals of nexus/checklist.js (its factory closure), captured when app.js boots it. */
export interface LegacyChecklist {
  completeGroup(level: number): void
  completeUnit(uid: string, amount?: number): void
  resetGroupCompleted(level: number): void
  getUnitCompletionState(uid: string, calc: any): any
  applyCompletedUnit(uid: string, amount: number | undefined, calc: any): number
  getGroupCompletionIds(level: number): string[]
  getChecklistDepths(merged: Set<string>): Map<string, number>
  [name: string]: any
}

/** A fake DOM element carrying `data-*` attributes, enough for the legacy event handlers. */
export interface FakeActionElement {
  dataset: Record<string, string>
  closest(selector: string): FakeActionElement | null
  querySelector(selector: string): null
}

export interface ClickOptions {
  /** MouseEvent.detail: 0 for keyboard activation (the stepper only reacts to that), 1 for a mouse click. */
  detail?: number
  shiftKey?: boolean
}

/** Stub of the search box wiring (#unitSearchInput, #unitSearchSuggestions, #btnRunUnitSearch). */
export interface LegacySearchUi {
  readonly input: { value: string; attrs: Map<string, string> }
  readonly list: { hidden: boolean; children: { id: string; textContent: string; attrs: Map<string, string> }[] }
  /** Sets the input value and fires its `input` listeners (renders suggestions). */
  type(value: string): void
  /** Fires a keydown on the input (ArrowDown, ArrowUp, Enter, Escape). */
  key(key: string): void
  /** Clicks the 실행 button (runs processCommand on the input value). */
  run(): void
  /** Suggestion texts currently listed. */
  options(): string[]
}

export interface LegacyRuntime {
  nx: LegacyNexus
  /** checklist.js internals (getUnitCompletionState, applyCompletedUnit, getGroupCompletionIds, ...). */
  checklist: LegacyChecklist
  /** Run queued animation frames until none remain (max 50 rounds). */
  flush(): void
  /** Animation frames queued and not yet run (an update was requested). */
  pendingFrames(): number
  /** The fake localStorage. */
  storage: Map<string, string>
  /** Toasts shown so far: [message, type]. */
  toasts: [string, string][]
  /** The VM context (window). */
  context: vm.Context
  /** Fires the captured document listeners of `type` with `event`. */
  dispatch(type: string, event: Record<string, unknown>): void
  /** Clicks a fake element with these data-* attributes through the legacy click switch. */
  click(dataset: Record<string, string>, options?: ClickOptions): void
  /** Builds the fake element used by click() (for pointerdown and custom events). */
  element(dataset: Record<string, string>): FakeActionElement
  /** Fake timers only: moves the clock forward, running due timers in order (each followed by flush()). */
  advanceTime(ms: number): void
  /** Fake timers only: runs the earliest pending timer (then flush()); false when none is pending. */
  runNextTimer(): boolean
  /** Fake timers only: number of pending timers. */
  pendingTimers(): number
  /** window.nexusI18n when `language` was given. */
  i18n: { lang: string; translate(value: string): string } | null
  /** Search box stubs when `searchUi` was set. */
  search: LegacySearchUi | null
  /** Registers an element stub returned by getElementById(id) (e.g. to capture innerHTML). */
  stubElement(id: string): Record<string, any>
  /** Makes document.querySelectorAll(selector) return `elements` (e.g. the group action buttons). */
  stubQueryAll(selector: string, elements: unknown[]): void
}

export interface LegacyOptions {
  storage?: Record<string, string>
  /** Sets the legacy `_currentViewMode` before the first update. */
  view?: 'unitboard' | 'checklist'
  /** 'real' (default) passes Node's timers through; 'fake' runs them on a manual clock. */
  timers?: 'real' | 'fake'
  /** Loads common/i18n.js (and the English dictionary for 'en') before the nexus scripts. */
  language?: 'ko' | 'en'
  /** Stubs the search box elements so setupSearchEngine wires its listeners. */
  searchUi?: boolean
}

const EXPORTS = [
  'unitMap', 'activeUnits', 'pausedUnits', 'completedUnits', 'completedTargets',
  'PRESETS', 'finalGoalPresetIds', 'APP_INTERNAL', 'SYSTEM_CONFIG', 'COSTBOARD_COMPLETION_ID_SET',
  'COSTBOARD_DISPLAY_ATOMS', 'COSTBOARD_DISPLAY_SLOT_DEFS', 'MATERIAL_ALL_ATOMS', 'GROUP_DEFS',
  'calculateBoardRequirements', 'calculateCostboardAtomTotals', 'calculateExpandedMaterialTotals',
  'getExpandedCoreRecipe', 'getExpandedCostboardSlots', 'getEssenceCount', 'getUnitEssenceParts', 'getCartEssenceTotals',
  'calcEssenceRecursiveFast', 'findUnitFlexible', 'processCommand', 'setActiveUnitQty', 'getDependencies',
  'clampCompletedUnits', 'sanitizeRuntimeState', 'pruneSelectionResetRetainedCompleted', 'isOneTime', 'getUnitQtyLimit',
  'normalizeUnitQty', 'isUnitboardVisibleUnit', 'isSelectableUnitboardUnit', 'isRestrictedUnit', 'splitRecipe', 'parseRecipePart',
  'getPersistedStatePayload', 'loadNexusState', 'saveNexusState', 'getPresetCommandTargets', 'isPresetActiveInCart',
  'filterTopLevelFinalGoalTargets', 'applyFinalGoalPresetTopLevelFilter', 'syncPresetUsageState',
  'getCompletedRecipeReadyQty', 'getUnitCompletionState', 'applyCompletedUnit', 'deleteCompletedRecipe',
  'completeUnit', 'completeGroup', 'resetGroupCompleted', 'getGroupRestoreIds', 'resetCompletedMaterialsByLevel',
  'pauseCartUnit', 'pauseAllActiveUnits', 'restorePausedUnit', 'restoreAllPausedUnits', 'discardActiveCartUnit',
  'discardPausedCartUnit', 'discardCompletedCartUnit', 'clearCartItems', 'restoreUnit', 'restoreAllCompletedUnits',
  'resetUnitboard', 'toggleUnitSelection', 'setUnitQty', 'toggleSelectAllTab', 'removeActiveUnitState', 'releaseCompletedTarget',
  'runPreset', 'debouncedUpdateAllPanels', 'getUnitboardSort', 'compareUnitForDisplay', 'compareUnitByChecklistPriority',
  'compareUnitByGradeName', 'getChecklistDepths', 'formatConditionText', 'normalizeSavedId', 'clean',
  'unitSearchKeys', 'unitMatchIndex', 'pruneFavorites', 'toggleFavorite', 'restoreAllCompleted', 'getUnitboardVisibleItems',
  'initializeFinalGoalPresets', 'isFinalGoalPreset', 'isTargetCoveredByHigherTarget', 'writeRuntimeStateEntry',
]

const APP_TAIL = '    else startNexusApp();\n})();'
const CHECKLIST_RETURN = '    return { completeGroup, completeUnit, renderChecklist, resetGroupCompleted, switchChecklistDetail, updateChecklist };'
const CHECKLIST_INTERNALS = [
  'getUnitCompletionState', 'applyCompletedUnit', 'getGroupCompletionIds', 'getChecklistDepths',
  'getChecklistReasonDisplayEntries', 'getChecklistRecipeQuantity', 'updateGroupActionButtons',
]

interface FakeTimer {
  id: number
  due: number
  seq: number
  fn: (...args: unknown[]) => void
  args: unknown[]
}

class FakeClock {
  now = 0
  private seq = 0
  private nextId = 1
  readonly timers = new Map<number, FakeTimer>()

  setTimeout = (fn: (...args: unknown[]) => void, ms?: number, ...args: unknown[]): number => {
    const id = this.nextId++
    this.timers.set(id, { id, due: this.now + Math.max(0, Number(ms) || 0), seq: this.seq++, fn, args })
    return id
  }

  clearTimeout = (id: unknown): void => {
    this.timers.delete(Number(id))
  }

  /** Earliest timer due at or before `limit` (ties in scheduling order). */
  next(limit = Infinity): FakeTimer | null {
    let best: FakeTimer | null = null
    for (const timer of this.timers.values()) {
      if (timer.due > limit) continue
      if (!best || timer.due < best.due || (timer.due === best.due && timer.seq < best.seq)) best = timer
    }
    return best
  }

  run(timer: FakeTimer): void {
    this.timers.delete(timer.id)
    this.now = Math.max(this.now, timer.due)
    timer.fn(...timer.args)
  }
}

function makeClassList() {
  return { add() {}, remove() {}, toggle() {}, contains: () => false }
}

/** Element stub used by createElement and the search box stubs. */
function makeElement(extra: Record<string, unknown> = {}) {
  const attrs = new Map<string, string>()
  const listeners = new Map<string, ((event: unknown) => void)[]>()
  const element: Record<string, any> = {
    id: '',
    textContent: '',
    hidden: false,
    style: {},
    dataset: {},
    attrs,
    listeners,
    classList: makeClassList(),
    children: [] as unknown[],
    setAttribute(name: string, value: unknown) {
      attrs.set(name, String(value))
    },
    getAttribute(name: string) {
      return attrs.has(name) ? attrs.get(name)! : null
    },
    removeAttribute(name: string) {
      attrs.delete(name)
    },
    addEventListener(type: string, fn: (event: unknown) => void) {
      listeners.set(type, [...(listeners.get(type) ?? []), fn])
    },
    removeEventListener() {},
    appendChild() {},
    replaceChildren(...nodes: unknown[]) {
      element.children = nodes
    },
    closest(selector: string) {
      return selector === '[role="option"]' && attrs.get('role') === 'option' ? element : null
    },
    querySelector: () => null,
    querySelectorAll: () => [],
    blur() {},
    focus() {},
    ...extra,
  }
  return element
}

function makeStubs(
  storage: Map<string, string>,
  toasts: [string, string][],
  rafQueue: (() => void)[],
  documentListeners: Map<string, ((event: unknown) => void)[]>,
  clock: FakeClock | null,
  elements: Map<string, unknown>,
  queryAll: Map<string, unknown[]>,
) {
  const groupButtons = new Map<string, unknown>()
  const document = {
    readyState: 'complete',
    addEventListener(type: string, fn: (event: unknown) => void) {
      documentListeners.set(type, [...(documentListeners.get(type) ?? []), fn])
    },
    removeEventListener() {},
    getElementById: (id: string) => elements.get(id) ?? null,
    // completeGroup() bails out without its button; a stub keeps the real two-click flow reachable.
    querySelector(selector: string) {
      const group = /\[data-action="completeGroup"\]\[data-level="([^"]*)"\]/.exec(selector)
      if (!group) return null
      const level = group[1]!
      if (!groupButtons.has(level)) groupButtons.set(level, makeElement({ disabled: false, title: '' }))
      return groupButtons.get(level)
    },
    querySelectorAll: (selector: string) => queryAll.get(selector) ?? [],
    createElement: () => makeElement(),
    createTreeWalker: () => ({ nextNode: () => null }),
    documentElement: { classList: makeClassList(), style: { setProperty() {}, removeProperty() {} }, dataset: {}, lang: 'ko' },
    head: { appendChild() {} },
    body: { classList: makeClassList(), appendChild() {} },
    activeElement: null,
  }
  const context: Record<string, any> = {
    console,
    setTimeout: clock ? clock.setTimeout : setTimeout,
    clearTimeout: clock ? clock.clearTimeout : clearTimeout,
    setInterval,
    clearInterval,
    URL,
    URLSearchParams,
    document,
    navigator: {},
    location: { href: 'http://localhost/site/', search: '', pathname: '/site/' },
    history: { replaceState() {} },
    localStorage: {
      getItem: (k: string) => (storage.has(k) ? storage.get(k)! : null),
      setItem: (k: string, v: unknown) => void storage.set(k, String(v)),
      removeItem: (k: string) => void storage.delete(k),
    },
    requestAnimationFrame: (cb: () => void) => rafQueue.push(cb),
    cancelAnimationFrame() {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {
      return true
    },
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
    CustomEvent: class {
      type: string
      constructor(type: string) {
        this.type = type
      }
    },
    Event: class {
      type: string
      constructor(type: string) {
        this.type = type
      }
    },
    NodeFilter: { SHOW_ELEMENT: 1, SHOW_TEXT: 4, FILTER_ACCEPT: 1, FILTER_REJECT: 2 },
    NexusFeedback: { sync() {} },
    showToast: (message: string, type = 'ok') => void toasts.push([message, type]),
    NEXUS_RESPONSIVE: () => ({ bindSwipeEvents() {}, updatePivotColumns() {} }),
    NEXUS_WINDOW_MODE: 'main',
    nexusMarkAppReady() {},
    nexusShowBootError(code: string, error: unknown) {
      throw new Error(`legacy boot error ${code}: ${String(error)}`)
    },
  }
  context.window = context
  context.globalThis = context
  return context
}

function makeSearchUi(elements: Map<string, unknown>): LegacySearchUi {
  const input = makeElement({ value: '' })
  const list = makeElement({ hidden: true })
  const button = makeElement()
  elements.set('unitSearchInput', input)
  elements.set('unitSearchSuggestions', list)
  elements.set('btnRunUnitSearch', button)
  const fire = (target: Record<string, any>, type: string, event: Record<string, unknown>) => {
    for (const fn of (target.listeners as Map<string, ((event: unknown) => void)[]>).get(type) ?? []) fn(event)
  }
  const keyEvent = (key: string) => ({
    key,
    isComposing: false,
    keyCode: 0,
    preventDefault() {},
    stopPropagation() {},
  })
  return {
    input: input as LegacySearchUi['input'],
    list: list as LegacySearchUi['list'],
    type(value) {
      input.value = value
      fire(input, 'input', { target: input })
    },
    key(key) {
      fire(input, 'keydown', keyEvent(key))
    },
    run() {
      fire(button, 'click', { target: button })
    },
    options() {
      return list.hidden ? [] : (list.children as { textContent: string }[]).map((option) => option.textContent)
    },
  }
}

/**
 * Boots the legacy nexus app with the given localStorage contents.
 * `view` sets the legacy `_currentViewMode` before the first update.
 */
export function loadLegacyNexus(options: LegacyOptions = {}): LegacyRuntime {
  const storage = new Map<string, string>(Object.entries(options.storage ?? {}))
  if (options.language) storage.set('nexusLanguage', options.language)
  const toasts: [string, string][] = []
  const rafQueue: (() => void)[] = []
  const documentListeners = new Map<string, ((event: unknown) => void)[]>()
  const clock = options.timers === 'fake' ? new FakeClock() : null
  const elements = new Map<string, unknown>()
  const queryAll = new Map<string, unknown[]>()
  const search = options.searchUi ? makeSearchUi(elements) : null
  const context = vm.createContext(makeStubs(storage, toasts, rafQueue, documentListeners, clock, elements, queryAll))

  const read = (file: string) => fs.readFileSync(path.join(REPO_ROOT, file), 'utf8')
  if (options.language) {
    if (options.language === 'en') vm.runInContext(read('common/i18n-en.js'), context, { filename: 'common/i18n-en.js' })
    vm.runInContext(read('common/i18n.js'), context, { filename: 'common/i18n.js' })
  }
  vm.runInContext(read('nexus/data.js'), context, { filename: 'nexus/data.js' })

  let checklist = read('nexus/checklist.js')
  if (!checklist.includes(CHECKLIST_RETURN)) throw new Error('legacy harness: nexus/checklist.js return changed; update CHECKLIST_RETURN')
  checklist = checklist.replace(
    CHECKLIST_RETURN,
    `    window.__nxChecklist = { completeGroup, completeUnit, renderChecklist, resetGroupCompleted, switchChecklistDetail, updateChecklist, ${CHECKLIST_INTERNALS.join(', ')} };
${CHECKLIST_RETURN}`,
  )
  vm.runInContext(checklist, context, { filename: 'nexus/checklist.js' })

  let app = read('nexus/app.js')
  if (!app.includes(APP_TAIL)) throw new Error('legacy harness: nexus/app.js tail changed; update APP_TAIL')
  const exportBody = EXPORTS.map((name) => `${name}: typeof ${name} === 'undefined' ? undefined : ${name}`).join(',\n      ')
  app = app.replace(
    APP_TAIL,
    `    else startNexusApp();
    window.__nx = {
      ${exportBody},
      retained: _selectionResetRetainedCompleted,
      eval: (code) => eval(code),
    };
})();`,
  )
  vm.runInContext(app, context, { filename: 'nexus/app.js' })

  const flush = () => {
    for (let round = 0; round < 50 && rafQueue.length; round++) {
      const batch = rafQueue.splice(0)
      for (const cb of batch) cb()
    }
  }
  const dispatch = (type: string, event: Record<string, unknown>) => {
    for (const fn of documentListeners.get(type) ?? []) fn(event)
  }
  const element = (dataset: Record<string, string>): FakeActionElement => {
    const el: FakeActionElement = {
      dataset,
      closest(selector) {
        if (selector === '[data-action]' || selector === `[data-action="${dataset.action}"]`) return el
        if (selector === '.unit-card[data-action="toggleUnit"]' && dataset.action === 'toggleUnit') return el
        return null
      },
      querySelector: () => null,
    }
    return el
  }
  const click = (dataset: Record<string, string>, { detail = 1, shiftKey = false }: ClickOptions = {}) => {
    dispatch('click', {
      type: 'click',
      target: element(dataset),
      detail,
      shiftKey,
      cancelable: true,
      preventDefault() {},
      stopPropagation() {},
    })
  }
  const requireClock = (): FakeClock => {
    if (!clock) throw new Error('legacy harness: fake timers are off (pass timers: "fake")')
    return clock
  }
  const runNextTimer = () => {
    const fake = requireClock()
    const timer = fake.next()
    if (!timer) return false
    fake.run(timer)
    flush()
    return true
  }
  const advanceTime = (ms: number) => {
    const fake = requireClock()
    const target = fake.now + ms
    for (let timer = fake.next(target); timer; timer = fake.next(target)) {
      fake.run(timer)
      flush()
    }
    fake.now = target
  }

  const nx = (context as any).__nx as LegacyNexus
  if (options.view) nx.eval(`_currentViewMode = ${JSON.stringify(options.view)}`)
  flush()
  return {
    nx,
    checklist: (context as any).__nxChecklist as LegacyChecklist,
    flush,
    pendingFrames: () => rafQueue.length,
    storage,
    toasts,
    context,
    dispatch,
    click,
    element,
    advanceTime,
    runNextTimer,
    pendingTimers: () => requireClock().timers.size,
    i18n: options.language ? ((context as any).nexusI18n ?? null) : null,
    search,
    stubElement(id) {
      const element = makeElement()
      elements.set(id, element)
      return element
    },
    stubQueryAll(selector, list) {
      queryAll.set(selector, list)
    },
  }
}

/** Plain-object view of a legacy Map (VM realm) for deep equality checks. */
export function legacyMapEntries<V>(map: Map<string, V>): [string, V][] {
  return JSON.parse(JSON.stringify([...map.entries()]))
}

/** Deep-clones a value out of the VM realm so toEqual compares structure, not realms. */
export function fromLegacy<T>(value: T): T {
  return JSON.parse(
    JSON.stringify(value, (_key, v) => {
      if (v instanceof Map || (v && typeof v === 'object' && v.constructor?.name === 'Map')) return { __map: [...v.entries()] }
      if (v instanceof Set || (v && typeof v === 'object' && v.constructor?.name === 'Set')) return { __set: [...v.values()] }
      return v
    }),
  )
}
