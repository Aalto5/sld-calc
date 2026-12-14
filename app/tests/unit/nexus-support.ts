/**
 * Shared helpers for the differential tests of the nexus domain port: comparable snapshots of
 * the legacy and ported requirements, state transfer between the two sides, unit pools and a
 * seeded PRNG.
 */
import { fromLegacy, type LegacyRuntime } from '../legacy/harness'
import type { Catalog } from '~/domain/catalog'
import { createNexusContext } from '~/domain/context'
import { getCatalog } from '~/domain/data'
import { serializeSaveData } from '~/domain/persistence'
import { calculateBoardRequirements, type BoardRequirements, type Reason } from '~/domain/requirements'
import { createEmptyState, type NexusContext, type NexusSnapshot, type NexusState, type OpResult, type Toast, type TranslateText } from '~/domain/state'
import { CART_TABS, LEGACY_COMPLETION_ATOMS, type NexusView, type UnitId } from '~/domain/system'

export const cat = getCatalog()

export function contextFor(view: NexusView, translate?: TranslateText): NexusContext {
  return createNexusContext(cat, { view, ...(translate ? { translate } : {}) })
}

export interface RequirementsSnapshot {
  reqMap: [string, number][]
  baseMap: [string, number][]
  /** Inner entries are [key, reason fields without kind / HTML]. */
  reasonMap: [string, [string, Record<string, unknown>][]][]
  autoCostReq: Record<string, number>
}

/** Legacy reason fields the port drops: rendered HTML. */
const LEGACY_HTML_FIELDS = new Set(['text', 'reasonCenterHtml'])

/**
 * The legacy requirements as plain data. `fresh` clears the legacy cache first: its key is the
 * sorted selection, so a hit may carry Map orders of an earlier selection order.
 */
export function legacyRequirements(legacy: LegacyRuntime, { fresh = true } = {}): RequirementsSnapshot {
  const calc = legacy.nx.eval(fresh ? '(_boardRequirementsCache.clear(), calculateBoardRequirements())' : 'calculateBoardRequirements()')
  return legacyRequirementsOf(calc)
}

export function legacyRequirementsOf(calc: any): RequirementsSnapshot {
  return fromLegacy({
    reqMap: [...calc.reqMap],
    baseMap: [...calc.baseMap],
    reasonMap: [...calc.reasonMap].map(([id, reasons]: [string, Map<string, any>]) => [
      id,
      [...reasons].map(([key, info]) => [key, Object.fromEntries(Object.entries(info).filter(([field]) => !LEGACY_HTML_FIELDS.has(field)))]),
    ]),
    autoCostReq: { ...calc.autoCostReq },
  }) as RequirementsSnapshot
}

const KEY_PREFIX: Record<Reason['kind'], string> = { material: 'MAT_', tool: 'TOOL_', target: 'TARGET_' }

/** The port's requirements in the legacy shape; checks each reason's kind against its key. */
export function portRequirements(calc: BoardRequirements): RequirementsSnapshot {
  return {
    reqMap: [...calc.reqMap],
    baseMap: [...calc.baseMap],
    reasonMap: [...calc.reasonMap].map(([id, reasons]) => [
      id,
      [...reasons].map(([key, reason]) => {
        const { kind, ...fields } = reason
        if (!key.startsWith(KEY_PREFIX[kind])) throw new Error(`reason ${key} of ${id} has kind ${kind}`)
        if (kind !== 'target' && key !== `${KEY_PREFIX[kind]}${reason.parentUid}`) throw new Error(`reason ${key} has parent ${reason.parentUid}`)
        if (kind === 'target' && key !== `TARGET_${id}`) throw new Error(`target reason ${key} on ${id}`)
        return [key, fields as Record<string, unknown>]
      }),
    ]),
    autoCostReq: { ...calc.autoCostReq },
  }
}

/** Legacy in-memory state as the save payload string (no sanitize). */
export function legacyPayload(legacy: LegacyRuntime): string {
  return JSON.stringify(legacy.nx.getPersistedStatePayload())
}

/** Copies the legacy in-memory state into a port state (same Map orders). */
export function stateFromLegacy(legacy: LegacyRuntime): NexusState {
  const { nx } = legacy
  const state = createEmptyState()
  for (const [key, source] of [
    ['active', nx.activeUnits],
    ['paused', nx.pausedUnits],
    ['completed', nx.completedUnits],
    ['completedTargets', nx.completedTargets],
    ['retained', nx.retained],
  ] as const) {
    for (const [uid, qty] of fromLegacy([...source]) as [string, number][]) state[key].set(uid, qty)
  }
  for (const [idx, used] of fromLegacy([...nx.eval('_presetUsed')]) as [number, boolean][]) state.presetUsed.set(idx, used)
  state.cartTab = nx.eval('_cartTab')
  state.hideCompleted = nx.eval('_hideCompleted')
  return state
}

/** Overwrites the legacy in-memory state with `state` (same Map orders), bypassing sanitize. */
export function seedLegacy(legacy: LegacyRuntime, state: NexusSnapshot): void {
  ;(legacy.context as any).__seed = JSON.parse(
    JSON.stringify({
      active: [...state.active],
      paused: [...state.paused],
      completed: [...state.completed],
      completedTargets: [...state.completedTargets],
      retained: [...state.retained],
      presetUsed: [...state.presetUsed],
      cartTab: state.cartTab,
      hideCompleted: state.hideCompleted,
    }),
  )
  legacy.nx.eval(`(() => {
    const seed = window.__seed;
    const fill = (map, entries) => { map.clear(); entries.forEach(([k, v]) => map.set(k, v)); };
    fill(activeUnits, seed.active); fill(pausedUnits, seed.paused); fill(completedUnits, seed.completed);
    fill(completedTargets, seed.completedTargets); fill(_selectionResetRetainedCompleted, seed.retained);
    fill(_presetUsed, seed.presetUsed);
    _cartTab = seed.cartTab; _hideCompleted = seed.hideCompleted;
  })()`)
}

/** Sets legacy _unitRestoreLevels to the given entries, in order. */
export function setLegacyRestoreLevels(legacy: LegacyRuntime, levels: ReadonlyMap<UnitId, number> | [UnitId, number][]): void {
  ;(legacy.context as any).__levels = JSON.parse(JSON.stringify([...levels]))
  legacy.nx.eval('_unitRestoreLevels.clear(); window.__levels.forEach(([k, v]) => _unitRestoreLevels.set(k, v))')
}

export function samePayload(a: NexusSnapshot, legacy: LegacyRuntime): boolean {
  return serializeSaveData(a) === legacyPayload(legacy)
}

/** What an operation asked of the app, in the terms of the port's OpResult. */
export interface Effects {
  /** An update was requested (legacy debouncedUpdateAllPanels; port `commit`). */
  commit: boolean
  /** navigator.vibrate ran (legacy commitNexusStateChange; port `haptic`). */
  haptic: boolean
  /** toggleHighlight(null) ran (port `clearHighlight`). */
  clearHighlight: boolean
  toasts: Toast[]
}

const probedRuntimes = new WeakSet<LegacyRuntime>()

/** Counts vibrations and toggleHighlight(null) calls by wrapping the legacy bindings. */
function installProbes(legacy: LegacyRuntime): { vibrate: number; clearHighlight: number } {
  const context = legacy.context as any
  if (!probedRuntimes.has(legacy)) {
    probedRuntimes.add(legacy)
    context.__probe = { vibrate: 0, clearHighlight: 0 }
    context.navigator.vibrate = () => {
      context.__probe.vibrate++
      return true
    }
    legacy.nx.eval(`(() => {
      const original = toggleHighlight;
      toggleHighlight = function (uid, event) { if (!uid) window.__probe.clearHighlight++; return original(uid, event); };
    })()`)
  }
  return context.__probe
}

/**
 * Runs `run` against legacy (after flushing pending updates) and reports its effects; then
 * flushes, so the legacy update pipeline has run when this returns.
 */
export function observeLegacy(legacy: LegacyRuntime, run: () => void): Effects {
  const probe = installProbes(legacy)
  legacy.flush()
  probe.vibrate = 0
  probe.clearHighlight = 0
  const toastStart = legacy.toasts.length
  run()
  const effects: Effects = {
    commit: legacy.pendingFrames() > 0,
    haptic: probe.vibrate > 0,
    clearHighlight: probe.clearHighlight > 0,
    toasts: legacy.toasts.slice(toastStart).map(([message, type]) => ({ message, type: type as Toast['type'] })),
  }
  legacy.flush()
  return effects
}

export function portEffects(result: OpResult): Effects {
  return { commit: result.commit, haptic: result.haptic, clearHighlight: result.clearHighlight, toasts: result.toast ? [result.toast] : [] }
}

/** mulberry32: small, fast, deterministic. */
export function createRandom(seed: number) {
  let s = seed >>> 0
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1))
  const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!
  const chance = (p: number) => next() < p
  return { next, int, pick, chance }
}
export type Random = ReturnType<typeof createRandom>

const ids = (list: readonly { id: string }[]) => list.map((unit) => unit.id)

/** Unit pools that exercise every rule. */
export const POOLS = {
  all: ids(cat.unitList),
  selectable: ids(cat.unitList.filter((unit) => cat.isSelectableUnitboardUnit(unit))),
  oneTime: ids(cat.unitList.filter((unit) => cat.isOneTime(unit))),
  hidden: ids(cat.unitList.filter((unit) => ['히든', '고유히든', '슈퍼히든'].includes(unit.grade))),
  materials: ids(cat.unitList.filter((unit) => ['레어', '에픽', '유니크', '헬', '레전드'].includes(unit.grade))),
  special: ['데하카고치', '데하카의오른팔', '황제의증인', '말라쉬', '드라켄레이저천공기', '도우미', '노바', '특공대레이너', '스투코프', '짐레이너', '공허포격기', '갓오타', '메시브', '자동포탑', 'ares', '광부', '타이커스핀들레이', '땅굴파괴자', '나루드', '아몬'],
  adversarial: ['테사다르', '케이다란초석', '없는유닛', '', 'ARES', '나 루 드', '__proto__', 'constructor'],
}

/** A unit id biased towards ids already in the state. */
export function pickUid(random: Random, state: NexusSnapshot | null, extra: readonly UnitId[] = []): UnitId {
  const roll = random.next()
  if (state && roll < 0.45) {
    const inState = [...state.active.keys(), ...state.paused.keys(), ...state.completedTargets.keys(), ...state.completed.keys(), ...extra]
    if (inState.length) return random.pick(inState)
  }
  if (roll < 0.6) return random.pick(POOLS.special)
  if (roll < 0.75) return random.pick(POOLS.selectable)
  if (roll < 0.92) return random.pick(POOLS.all)
  return random.pick(POOLS.adversarial)
}

const QTY_VALUES: readonly unknown[] = [1, 1, 1, 2, 3, 5, 10, 16, 17, 0, -1, '3', '2.5', 2.5, null, true, [4], 'x', 1e9, '']

/** Raw names as older saves and hand edits carry them: spaces, upper case, renamed ids. */
const RAW_SAVED_NAMES: readonly unknown[] = [
  ...cat.unitList.filter((unit) => unit.name !== unit.id).map((unit) => unit.name),
  ...LEGACY_COMPLETION_ATOMS,
  ' 나 루 드 ', '테사다르', '케이다란 초석', 'ARES', 'Ares', '없는유닛', 5, null, '__proto__', 'constructor', 'toString',
]

/** A raw nexusSaveData value: absent, corrupt, or a JSON object with valid and junk entries. */
export function randomSaveData(random: Random): string | undefined {
  const roll = random.next()
  if (roll < 0.1) return undefined
  if (roll < 0.2) {
    return random.pick([
      'not json', '{', '[]', 'null', '5', '"text"', '{"active":"x"}', '{"active":[["나루드"]]}', '', 'true',
      '{"active":{"나루드":2}}', '{"active":[["나루드",2,"extra"]],"completed":{"아몬":1}}', '{"cartTab":"paused"}', '{"presetUsed":{"0":true}}',
    ])
  }
  const entries = (count: number, qty: () => unknown) =>
    Array.from({ length: count }, () => {
      if (random.chance(0.05)) return random.pick([null, 'x', [], ['나루드'], 7])
      const id: unknown = random.chance(0.15) ? random.pick(RAW_SAVED_NAMES) : random.pick(random.chance(0.5) ? POOLS.selectable : POOLS.all)
      return [id, qty()]
    })
  const selectionQty = () => (random.chance(0.8) ? random.int(1, 6) : random.pick(QTY_VALUES))
  const progressQty = () => (random.chance(0.8) ? random.int(1, 40) : random.pick(QTY_VALUES))
  const data: Record<string, unknown> = {}
  if (random.chance(0.95)) data.active = entries(random.int(0, 6), selectionQty)
  if (random.chance(0.9)) data.paused = entries(random.int(0, 3), selectionQty)
  if (random.chance(0.9)) data.completed = entries(random.int(0, 10), progressQty)
  if (random.chance(0.7)) data.selectionResetRetainedCompleted = entries(random.int(0, 4), progressQty)
  if (random.chance(0.9)) data.completedTargets = entries(random.int(0, 3), selectionQty)
  if (random.chance(0.9)) data.cartTab = random.pick(['active', 'paused', 'done', 'bogus', 3, null])
  if (random.chance(0.8)) {
    data.presetUsed = Array.from({ length: random.int(0, 4) }, () =>
      random.chance(0.1) ? random.pick([null, [1], 'x']) : [random.pick([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 12, -1, '4', 'x', 2.5]), random.pick([true, false, 1, 0, 'yes'])],
    )
  }
  if (random.chance(0.8)) data.hideCompleted = random.pick([true, false, 1, 0, 'yes', null])
  return JSON.stringify(data)
}

/**
 * A raw (unsanitized) state for seeding both sides: mostly valid ids with quantities around
 * their needs; `junk` adds unknown ids and out-of-range quantities.
 */
export function randomState(random: Random, { junk = false } = {}): NexusState {
  const state = createEmptyState()
  const someUnit = () => (random.chance(0.85) ? random.pick(random.chance(0.6) ? POOLS.selectable : POOLS.special) : random.pick(POOLS.all))
  const qty = (max: number) => (junk && random.chance(0.1) ? random.pick([0, -1, 2.5, 17, 99]) : random.int(1, max))
  for (let i = random.int(0, 5); i > 0; i--) state.active.set(someUnit(), qty(4))
  for (let i = random.int(0, 2); i > 0; i--) state.paused.set(someUnit(), qty(3))
  for (let i = random.int(0, 2); i > 0; i--) state.completedTargets.set(someUnit(), qty(2))
  const calc = calculateBoardRequirements(cat, state.active, new Map())
  const needed = [...calc.baseMap.keys(), ...calc.reqMap.keys(), ...state.active.keys()]
  for (let i = random.int(0, 12); i > 0; i--) {
    const uid = needed.length && random.chance(0.8) ? random.pick(needed) : random.pick(POOLS.all)
    state.completed.set(uid, junk && random.chance(0.1) ? random.pick([0, -2, 1.5]) : random.int(1, (calc.baseMap.get(uid) || 1) + 2))
  }
  for (const uid of state.completed.keys()) if (random.chance(0.15)) state.retained.set(uid, qty(5))
  if (junk) {
    for (const map of [state.active, state.paused, state.completed, state.completedTargets]) {
      if (random.chance(0.3)) map.set(random.pick(POOLS.adversarial), qty(3))
    }
  }
  for (let i = random.int(0, 3); i > 0; i--) state.presetUsed.set(random.int(0, 8), random.chance(0.8))
  state.cartTab = random.pick(CART_TABS)
  state.hideCompleted = random.chance(0.3)
  return state
}

const NAMES = cat.unitList.map((unit) => unit.name)

/** A search box command: names, aliases, fragments, English names and junk, with '*' quantities. */
export function randomCommand(random: Random, english: readonly string[] = []): string {
  const parts = Array.from({ length: random.int(1, 5) }, () => {
    const roll = random.next()
    let name: string
    if (roll < 0.35) name = random.pick(NAMES)
    else if (roll < 0.5) name = random.pick(POOLS.special)
    else if (roll < 0.6 && english.length) name = random.pick(english)
    else if (roll < 0.75) {
      const full = random.pick(NAMES)
      const start = random.int(0, Math.max(0, full.length - 2))
      name = full.slice(start, start + random.int(1, 3))
    } else name = random.pick(['', ' ', '없는유닛', '테사다르', 'ares', '고치', '노바', '케리건', 'nova', '*', 'x'])
    const qty = random.chance(0.5) ? '' : random.pick(['*3', '*0', '*-1', '*99', '*abc', '*', '*16', '*2*5', '* 2', '*1e3'])
    return `${random.chance(0.2) ? ' ' : ''}${name}${qty}`
  })
  return parts.join(random.pick(['/', '/', '/', '//', ' / ']))
}

/**
 * Restore levels like the checklist classification gives them (targets 5, direct ingredients
 * 4, hidden 3, basic 2), in a random order, with some ids left out and some noise levels.
 */
export function randomRestoreLevels(random: Random, catalog: Catalog, state: NexusSnapshot): [UnitId, number][] {
  const calc = calculateBoardRequirements(catalog, state.active, state.completed)
  const ids = new Set<UnitId>([...state.active.keys(), ...state.completedTargets.keys(), ...calc.baseMap.keys(), ...calc.reqMap.keys(), ...state.completed.keys()])
  for (let i = random.int(0, 3); i > 0; i--) ids.add(pickUid(random, null))
  const direct = new Set<UnitId>()
  state.active.forEach((_, uid) => catalog.get(uid)?.parsedRecipe.forEach((part) => direct.add(part.id)))
  const levels: [UnitId, number][] = []
  for (const id of random.chance(0.5) ? [...ids].reverse() : ids) {
    if (random.chance(0.15)) continue
    const unit = catalog.get(id)
    let level = state.active.has(id) || state.completedTargets.has(id) ? 5 : direct.has(id) ? 4 : unit && ['히든', '고유히든', '슈퍼히든'].includes(unit.grade) ? 3 : 2
    if (random.chance(0.1)) level = random.pick([0, 1, 2, 3, 4, 5, 6, -1])
    levels.push([id, level])
  }
  return levels
}

/** A raw nexusFavorites value. */
export function randomFavorites(random: Random): string | undefined {
  const roll = random.next()
  if (roll < 0.3) return undefined
  if (roll < 0.4) return random.pick(['not json', '{}', 'null', '"나루드"', '', '5'])
  const list = Array.from({ length: random.int(0, 6) }, () =>
    random.chance(0.15) ? random.pick(['테사다르', '없는유닛', 7, null, 'ares', '나 루 드']) : random.pick(POOLS.all),
  )
  return JSON.stringify(list)
}
