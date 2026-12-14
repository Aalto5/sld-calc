/**
 * The 필요 재료 board of the "나의 조합" aside: per-atom material totals of the selection and
 * the board's view model, in the core view and the full-materials (전체재료) view. A port of
 * nexus/app.js §07 (getCostboardAtomRawName … updateCostboard, :1175–1341), without the DOM.
 *
 * An "atom" is a material the board counts. Totals are keyed by raw atom names (the strings of
 * COSTBOARD_ATOMS and MATERIAL_ALL_ATOMS), so ARES stays 'ARES' although its unit id is 'ares':
 * a legacy quirk, kept on purpose.
 *
 * Inputs are the published selection maps: after the update's clamp and the save's sanitize
 * (domain/reconcile). Legacy draws between the two, so when the user re-selects a 완료 target
 * below its limit (card, stepper, command or preset) it draws that target as selected until the
 * next update, although the save drops it. Feeding the published maps shows the saved state
 * instead: a deliberate deviation. Quantities are positive integers in practice; entries ≤ 0 are
 * skipped like in legacy.
 */
import type { Catalog } from './catalog'
import {
  AUTO_COST_SLOT_SET,
  COSTBOARD_ATOMS,
  COSTBOARD_SLOTS,
  LEGACY_COMPLETION_ATOMS,
  VOID_RAY_ATOM,
  VOID_RAY_ID,
  clean,
  getCostboardAtomRawName,
  type UnitId,
} from './system'

/** Material counts keyed by raw atom name, in atom-list order. */
export type AtomCounts = Record<string, number>

/** Legacy `{ targetMap, completedMap, remainingMap }`. Every call returns fresh objects. */
export interface CostboardTotals {
  /** Materials the selection needs, or the explicit targetMap. */
  readonly targetMap: AtomCounts
  /** Materials covered by progress: the completed map flattened the same way as the targets. */
  readonly completedMap: AtomCounts
  /** max(0, target − completed) per atom. */
  readonly remainingMap: AtomCounts
}

/** The selection maps the board reads (legacy activeUnits and completedUnits). */
export interface MaterialsState {
  readonly active: ReadonlyMap<UnitId, number>
  /** Craft progress of targets, materials and atoms alike. */
  readonly completed: ReadonlyMap<UnitId, number>
}

export interface FlattenOptions {
  /** Raw atom names where flattening stops. Default, also when empty: COSTBOARD_ATOMS. */
  readonly atoms?: readonly string[]
  /**
   * Walk a unit's recipe before its cost, so totals stop at the highest listed atom (the
   * full-materials view). By default the hand-written cost is preferred.
   */
  readonly preferRecipeAtoms?: boolean
}

export interface CostboardTotalsOptions extends FlattenOptions {
  /** Units to build. Ignored when targetMap is given. Default: none. */
  readonly active?: ReadonlyMap<UnitId, number>
  /** Progress to credit, flattened like the targets. Default: none. */
  readonly completed?: ReadonlyMap<UnitId, number>
  /** Targets by raw atom name instead of flattening `active` (parseInt, floored at 0). */
  readonly targetMap?: Readonly<Record<string, number>>
}

/** A board slot (legacy slot definition). Every displayed slot holds exactly one atom. */
export interface CostboardSlotDef {
  readonly atoms: readonly string[]
}

function freezeSlots(slots: readonly CostboardSlotDef[]): readonly CostboardSlotDef[] {
  return Object.freeze(slots.map((slot) => Object.freeze({ atoms: Object.freeze([...slot.atoms]) })))
}

/**
 * Core-view slots: COSTBOARD_SLOTS with the [갓오타, 메시브] pair replaced by 공허포격기. The pair
 * stays in the totals but is never shown, so the legacy split-slot markup is unreachable.
 */
export const COSTBOARD_DISPLAY_SLOT_DEFS = freezeSlots(
  COSTBOARD_SLOTS.map((slot) =>
    slot.atoms.length === 2 && slot.atoms.every((atom) => ['갓오타', '메시브'].includes(atom)) ? { atoms: [VOID_RAY_ATOM] } : slot,
  ),
)

/** Atoms of the core-view slots, in display order. */
export const COSTBOARD_DISPLAY_ATOMS: readonly string[] = Object.freeze(COSTBOARD_DISPLAY_SLOT_DEFS.flatMap((slot) => slot.atoms))

/** Atoms of the full-materials view: the 21 core atoms, 공허포격기, then the 20 legacy completion atoms. */
export const MATERIAL_ALL_ATOMS: readonly string[] = Object.freeze([...COSTBOARD_ATOMS, VOID_RAY_ATOM, ...LEGACY_COMPLETION_ATOMS])

const EXPANDED_MATERIAL_BOTTOM_IDS: ReadonlySet<UnitId> = new Set(
  [VOID_RAY_ATOM, '땅거미지뢰', '자동포탑', '우르사돈수', '우르사돈암'].map(clean),
)

const EXPANDED_COSTBOARD_SLOT_DEFS = (() => {
  const regular: CostboardSlotDef[] = []
  const bottom: CostboardSlotDef[] = []
  for (const slot of COSTBOARD_DISPLAY_SLOT_DEFS) {
    const group = slot.atoms.some((atom) => EXPANDED_MATERIAL_BOTTOM_IDS.has(clean(atom))) ? bottom : regular
    group.push(slot)
  }
  return freezeSlots([...regular, ...LEGACY_COMPLETION_ATOMS.map((atom) => ({ atoms: [atom] })), ...bottom])
})()

const EXPANDED_DISPLAY_ATOMS: readonly string[] = Object.freeze(EXPANDED_COSTBOARD_SLOT_DEFS.flatMap((slot) => slot.atoms))

/**
 * Full-materials slots in display order (40): the 15 regular core slots, the 20 legacy completion
 * atoms, then 공허포격기, 땅거미지뢰, 자동포탑, 우르사돈수, 우르사돈암. A frozen constant.
 */
export function getExpandedCostboardSlots(): readonly CostboardSlotDef[] {
  return EXPANDED_COSTBOARD_SLOT_DEFS
}

/** [atom id, qty] pairs: one unit's cost in core atoms, in COSTBOARD_ATOMS order, qty > 0 only. */
export type ExpandedCoreRecipe = readonly (readonly [atomId: UnitId, qty: number])[]

type FlatEntries = readonly (readonly [atom: string, qty: number])[]

interface MaterialsCache {
  /** Legacy _costboardFlattenCache: `${atoms}::${prefer}::${uid}:${qty}` → frozen entries. */
  readonly flattened: Map<string, FlatEntries>
  readonly coreRecipes: Map<UnitId, ExpandedCoreRecipe>
}

// Same bound as legacy; entries are frozen so no caller can corrupt them.
const FLATTEN_CACHE_SIZE = 384
const caches = new WeakMap<Catalog, MaterialsCache>()

function cacheFor(catalog: Catalog): MaterialsCache {
  let cache = caches.get(catalog)
  if (!cache) {
    cache = { flattened: new Map(), coreRecipes: new Map() }
    caches.set(catalog, cache)
  }
  return cache
}

interface Flattener {
  readonly catalog: Catalog
  readonly atoms: readonly string[]
  readonly atomSet: ReadonlySet<string>
  readonly preferRecipeAtoms: boolean
  readonly cacheKeyPrefix: string
}

function createFlattener(catalog: Catalog, options: FlattenOptions): Flattener {
  const atoms = (options.atoms && options.atoms.length ? options.atoms : COSTBOARD_ATOMS).filter(Boolean)
  const preferRecipeAtoms = !!options.preferRecipeAtoms
  return {
    catalog,
    atoms,
    atomSet: new Set(atoms),
    preferRecipeAtoms,
    cacheKeyPrefix: `${atoms.join('\x1f')}::${preferRecipeAtoms ? 1 : 0}::`,
  }
}

/** Counts qty when the name resolves to a listed atom (legacy addCostboardAtom). */
function addAtom(f: Flattener, rawName: string, qty: number, totals: Map<string, number>): boolean {
  const name = getCostboardAtomRawName(clean(rawName))
  if (!f.atomSet.has(name)) return false
  totals.set(name, (totals.get(name) || 0) + qty)
  return true
}

// `path` holds the units on the current branch: it cuts cycles but lets a unit that appears in
// several branches count in each of them.
function walk(f: Flattener, uid: UnitId, qty: number, totals: Map<string, number>, path: Set<UnitId>): void {
  if (qty <= 0 || path.has(uid)) return
  path.add(uid)
  try {
    if (addAtom(f, getCostboardAtomRawName(uid), qty, totals)) return
    const unit = f.catalog.get(uid)
    if (!unit) return
    // Tools are needed once per parent, whatever the quantity.
    const viaRecipe = () => {
      for (const child of unit.parsedRecipe) {
        if (child.id) walk(f, child.id, f.catalog.isTool(uid, child.id) ? 1 : child.qty * qty, totals, path)
      }
    }
    const viaCost = () => {
      for (const part of unit.parsedCost) {
        if (!addAtom(f, getCostboardAtomRawName(part.key), part.qty * qty, totals)) walk(f, part.key, part.qty * qty, totals, path)
      }
      for (const toolId of f.catalog.getToolNeed(uid)) walk(f, toolId, 1, totals, path)
    }
    if (f.preferRecipeAtoms) {
      if (unit.parsedRecipe.length) viaRecipe()
      else viaCost()
    } else if (unit.parsedCost.length) viaCost()
    else viaRecipe()
  } finally {
    path.delete(uid)
  }
}

function flattenedEntries(f: Flattener, uid: UnitId, qty: number): FlatEntries {
  const cache = cacheFor(f.catalog).flattened
  const key = `${f.cacheKeyPrefix}${uid}:${qty}`
  let entries = cache.get(key)
  if (!entries) {
    const totals = new Map<string, number>()
    walk(f, uid, qty, totals, new Set())
    entries = Object.freeze([...totals].map((entry) => Object.freeze(entry)))
    cache.set(key, entries)
    if (cache.size > FLATTEN_CACHE_SIZE) cache.delete(cache.keys().next().value!)
  }
  return entries
}

/**
 * The atoms `qty` of a unit flattens to (legacy flattenUnitToAtoms, a closure of
 * calculateCostboardAtomTotals): atoms count directly; a unit with a cost adds its cost (atoms,
 * recursing into non-atom keys) plus each tool flattened at qty 1; a unit without one walks its
 * recipe (tools at 1, other children at child qty × qty). preferRecipeAtoms swaps the order.
 * Only touched atoms are present, in the order first touched.
 */
export function flattenUnitToAtoms(catalog: Catalog, uid: UnitId, qty: number, options: FlattenOptions = {}): AtomCounts {
  const out: AtomCounts = {}
  if (qty <= 0) return out
  for (const [atom, n] of flattenedEntries(createFlattener(catalog, options), uid, qty)) out[atom] = n
  return out
}

/**
 * Material totals over an atom list (legacy calculateCostboardAtomTotals): the target side
 * flattens `active` (or takes `targetMap`), the completed side flattens `completed`, and
 * remaining is their floored difference. All listed atoms are present, zeros included.
 */
export function calculateCostboardAtomTotals(catalog: Catalog, options: CostboardTotalsOptions = {}): CostboardTotals {
  const f = createFlattener(catalog, options)
  const targetMap: AtomCounts = {}
  const completedMap: AtomCounts = {}
  const remainingMap: AtomCounts = {}
  for (const atom of f.atoms) targetMap[atom] = completedMap[atom] = remainingMap[atom] = 0
  const addFlattened = (uid: UnitId, count: number, destination: AtomCounts) => {
    if (count <= 0) return
    for (const [atom, qty] of flattenedEntries(f, uid, count)) destination[atom] = (destination[atom] ?? 0) + qty
  }
  const explicitTargets = options.targetMap
  if (explicitTargets) {
    for (const atom of f.atoms) targetMap[atom] = Math.max(0, parseInt(String(explicitTargets[atom]), 10) || 0)
  } else options.active?.forEach((count, uid) => addFlattened(uid, count, targetMap))
  options.completed?.forEach((count, uid) => addFlattened(uid, count, completedMap))
  for (const atom of f.atoms) remainingMap[atom] = Math.max(0, (targetMap[atom] || 0) - (completedMap[atom] || 0))
  return { targetMap, completedMap, remainingMap }
}

/**
 * One unit's cost in core atoms (legacy getExpandedCoreRecipe): what the full-materials view
 * spends to assemble a higher atom out of completed core atoms. The id is clean()ed first.
 * Memoized per catalog; the result is frozen.
 */
export function getExpandedCoreRecipe(catalog: Catalog, rawId: string): ExpandedCoreRecipe {
  const id = clean(rawId)
  const cache = cacheFor(catalog).coreRecipes
  let recipe = cache.get(id)
  if (!recipe) {
    const { completedMap } = calculateCostboardAtomTotals(catalog, { completed: new Map([[id, 1]]) })
    recipe = Object.freeze(
      COSTBOARD_ATOMS.map((atom) => Object.freeze([clean(atom), Math.max(0, completedMap[atom] || 0)] as const)).filter(
        ([, qty]) => qty > 0,
      ),
    )
    cache.set(id, recipe)
  }
  return recipe
}

/**
 * Totals of the full-materials view (legacy calculateExpandedMaterialTotals), over
 * MATERIAL_ALL_ATOMS with recipes preferred, so targets stop at the highest atom.
 *
 * Completed core atoms then act as stock: for 공허포격기 and each legacy atom in order, the
 * unmet need is assembled from stock as far as it lasts (min over its core recipe of
 * ⌊stock / qty⌋) and debited. The core atoms' completed values become the leftover stock, which
 * replaces whatever the flattening credited to them (legacy quirk: core atoms credited through a
 * completed non-atom unit are dropped).
 */
export function calculateExpandedMaterialTotals(catalog: Catalog, state: MaterialsState): CostboardTotals {
  const totals = calculateCostboardAtomTotals(catalog, {
    active: state.active,
    completed: state.completed,
    atoms: MATERIAL_ALL_ATOMS,
    preferRecipeAtoms: true,
  })
  const { targetMap, completedMap, remainingMap } = totals
  const stock = new Map(COSTBOARD_ATOMS.map((atom) => [clean(atom), Math.max(0, state.completed.get(clean(atom)) || 0)]))
  for (const atom of [VOID_RAY_ATOM, ...LEGACY_COMPLETION_ATOMS]) {
    const needed = Math.max(0, (targetMap[atom] || 0) - (completedMap[atom] || 0))
    if (!needed) continue
    const recipe = getExpandedCoreRecipe(catalog, atom)
    const assembled = recipe.length ? Math.min(needed, ...recipe.map(([id, qty]) => Math.floor((stock.get(id) || 0) / qty))) : 0
    if (!assembled) continue
    completedMap[atom] = (completedMap[atom] || 0) + assembled
    for (const [id, qty] of recipe) stock.set(id, (stock.get(id) || 0) - qty * assembled)
  }
  for (const atom of COSTBOARD_ATOMS) completedMap[atom] = stock.get(clean(atom)) || 0
  for (const atom of MATERIAL_ALL_ATOMS) remainingMap[atom] = Math.max(0, (targetMap[atom] || 0) - (completedMap[atom] || 0))
  return totals
}

export interface MaterialsBoardInput extends MaterialsState {
  /** The full-materials view (legacy _buildMaterialsExpanded; not persisted). */
  readonly expanded: boolean
  /**
   * Crafts of 공허포격기 still needed: the requirement plan's reqMap value for '공허포격기'
   * (legacy calculateBoardRequirements().reqMap). Only the core view shows it.
   */
  readonly voidRayRequired: number
}

/**
 * One slot of the board. Legacy markup, which the CSS still targets:
 * `div.costboard-slot.{toneClass}[.active]#vslot-{id} > div.costboard-val{text} + div.costboard-name#name-{id}{label}`.
 *
 * Legacy has no "done" state: a fully completed material looks like an unneeded one (value 0).
 */
export interface MaterialSlotView {
  /** Raw atom name: the totals key ('ARES' keeps its case). */
  readonly atom: string
  /** clean(atom): the legacy DOM id suffix, and a stable React key. */
  readonly id: string
  /** Name under the value (Korean data text; legacy getCostboardDisplayName). */
  readonly label: string
  /** 'is-skill-slot' for an auto-cost atom (자동포탑), else 'is-magic-slot'. */
  readonly toneClass: 'is-skill-slot' | 'is-magic-slot'
  /** The 공허포격기 slot, whose empty text is '-' instead of ''. */
  readonly isVoidRay: boolean
  /** This atom's totals; null for the core-view 공허포격기 slot, which is not a core atom. */
  readonly target: number | null
  readonly completed: number | null
  readonly remaining: number | null
  /** The number shown: remaining, or in the core view for 공허포격기 the voidRayRequired input. */
  readonly value: number
  /** `.costboard-val` text: String(value) when value > 0, else '-' for 공허포격기, else ''. */
  readonly text: string
  /** text is '' and the CSS `:empty::after` rule draws '—' instead. */
  readonly empty: boolean
  /** Legacy `.active` highlight: value > 0. */
  readonly active: boolean
}

/**
 * The 필요 재료 board. Legacy markup: `div#costboardGrid.costboard-grid[.is-expanded]` holds the
 * slots; the toggle is `button#buildMaterialModeBtn[aria-pressed={expanded}] >
 * span.build-material-mode-label{toggleLabel}` inside the `<summary>`.
 */
export interface MaterialsBoardView {
  /** Full-materials view: the grid's `.is-expanded` and the toggle's aria-pressed. */
  readonly expanded: boolean
  /** Toggle label, naming the view it switches to: '전체재료 전환' (core) or '핵심재료 전환' (full). */
  readonly toggleLabel: string
  /** In display order: 20 slots in the core view, 40 in the full-materials view. */
  readonly slots: readonly MaterialSlotView[]
}

const getCostboardDisplayName = (atom: string) => (clean(atom) === VOID_RAY_ID ? '공허포격기' : atom)

const ownValue = (counts: AtomCounts, atom: string): number | null => (Object.hasOwn(counts, atom) ? (counts[atom] ?? 0) : null)

/**
 * The board as legacy updateCostboard shows it. The core view shows calculateCostboardAtomTotals'
 * remaining counts, except the 공허포격기 slot (voidRayRequired); the full view shows
 * calculateExpandedMaterialTotals' remaining counts in every slot.
 */
export function buildMaterialsBoard(catalog: Catalog, input: MaterialsBoardInput): MaterialsBoardView {
  const expanded = !!input.expanded
  const totals = expanded
    ? calculateExpandedMaterialTotals(catalog, input)
    : calculateCostboardAtomTotals(catalog, { active: input.active, completed: input.completed })
  const voidRemaining = expanded ? 0 : Math.max(0, input.voidRayRequired || 0)
  const slots = (expanded ? EXPANDED_DISPLAY_ATOMS : COSTBOARD_DISPLAY_ATOMS).map((atom): MaterialSlotView => {
    const id = clean(atom)
    const isVoidRay = id === VOID_RAY_ID
    const value = !expanded && isVoidRay ? voidRemaining : totals.remainingMap[atom] || 0
    const text = value > 0 ? String(value) : isVoidRay ? '-' : ''
    return {
      atom,
      id,
      label: getCostboardDisplayName(atom),
      toneClass: AUTO_COST_SLOT_SET.has(id) ? 'is-skill-slot' : 'is-magic-slot',
      isVoidRay,
      target: ownValue(totals.targetMap, atom),
      completed: ownValue(totals.completedMap, atom),
      remaining: ownValue(totals.remainingMap, atom),
      value,
      text,
      empty: text === '',
      active: value > 0,
    }
  })
  return { expanded, toggleLabel: expanded ? '핵심재료 전환' : '전체재료 전환', slots }
}
