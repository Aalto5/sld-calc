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

export interface LegacyRuntime {
  nx: LegacyNexus
  /** Run queued animation frames until none remain (max 50 rounds). */
  flush(): void
  /** The fake localStorage. */
  storage: Map<string, string>
  /** Toasts shown so far: [message, type]. */
  toasts: [string, string][]
  /** The VM context (window). */
  context: vm.Context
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
]

const APP_TAIL = '    else startNexusApp();\n})();'

function makeStubs(storage: Map<string, string>, toasts: [string, string][], rafQueue: (() => void)[]) {
  const classList = { add() {}, remove() {}, toggle() {}, contains: () => false }
  const document = {
    readyState: 'complete',
    addEventListener() {},
    removeEventListener() {},
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: () => ({ style: {}, classList, setAttribute() {}, appendChild() {}, addEventListener() {} }),
    documentElement: { classList, style: { setProperty() {}, removeProperty() {} }, dataset: {}, lang: 'ko' },
    body: { classList },
    activeElement: null,
  }
  const context: Record<string, any> = {
    console,
    setTimeout,
    clearTimeout,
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

/**
 * Boots the legacy nexus app with the given localStorage contents.
 * `view` sets the legacy `_currentViewMode` before the first update.
 */
export function loadLegacyNexus(options: { storage?: Record<string, string>; view?: 'unitboard' | 'checklist' } = {}): LegacyRuntime {
  const storage = new Map<string, string>(Object.entries(options.storage ?? {}))
  const toasts: [string, string][] = []
  const rafQueue: (() => void)[] = []
  const context = vm.createContext(makeStubs(storage, toasts, rafQueue))

  const read = (file: string) => fs.readFileSync(path.join(REPO_ROOT, file), 'utf8')
  vm.runInContext(read('nexus/data.js'), context, { filename: 'nexus/data.js' })
  vm.runInContext(read('nexus/checklist.js'), context, { filename: 'nexus/checklist.js' })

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
  const nx = (context as any).__nx as LegacyNexus
  if (options.view) nx.eval(`_currentViewMode = ${JSON.stringify(options.view)}`)
  flush()
  return { nx, flush, storage, toasts, context }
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
