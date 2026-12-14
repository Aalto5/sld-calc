/**
 * Essence (정수): the units of grade 히든 or higher in a recipe tree, counted by essence group.
 * A port of nexus/app.js calcEssenceRecursiveFast and getEssenceCount (:858–877),
 * getUnitEssenceParts (:1508), getCartEssenceTotals (:2020) and the chips the legacy UI builds
 * from them: unit cards and checklist slots (:1522) and the "나의 조합" summary (:2033). No DOM.
 */
import type { Catalog } from './catalog'
import { ESSENCE_MAPPING, POLICY, getGradeIndex, type CartTab, type UnitId } from './system'

/** Counts by essence group: 코랄, 아이어, 제루스, 혼종 (the ESSENCE_MAPPING values). */
export type EssenceCounts = Record<string, number>

const HIDDEN_GRADE_INDEX = getGradeIndex(POLICY.hiddenGroupMinGrade)
const HYBRID_GROUP = '혼종'

/**
 * Adds the essence of `uid` and of everything in its recipe tree (tools included) to `counts`.
 * `visited` is shared across the whole computation, so each distinct unit counts once however
 * often or in whatever quantity it appears. A unit counts when its grade is ≥ 히든, it is not in
 * 정수계산제외, and its category maps to a group already present in `counts`. Mutates both
 * accumulators, like legacy.
 */
export function calcEssenceRecursiveFast(catalog: Catalog, uid: UnitId, counts: EssenceCounts, visited: Set<UnitId>): void {
  if (visited.has(uid)) return
  visited.add(uid)
  const unit = catalog.get(uid)
  if (!unit) return
  if (!catalog.essenceExcludeIds.has(uid) && getGradeIndex(unit.grade) >= HIDDEN_GRADE_INDEX) {
    const group = ESSENCE_MAPPING[unit.category]
    const current = group ? counts[group] : undefined
    if (group && current !== undefined) counts[group] = current + 1
  }
  for (const part of unit.parsedRecipe) {
    if (part.id) calcEssenceRecursiveFast(catalog, part.id, counts, visited)
  }
}

/**
 * Essence of a set of units (legacy getEssenceCount): every group starts at 0 and one visited
 * set spans all entries, so quantities are ignored. Entries with qty ≤ 0 are skipped.
 */
export function getEssenceCount(catalog: Catalog, source: ReadonlyMap<UnitId, number>): EssenceCounts {
  const counts: EssenceCounts = {}
  for (const group of Object.values(ESSENCE_MAPPING)) counts[group] = 0
  const visited = new Set<UnitId>()
  source.forEach((qty, uid) => {
    if (uid && qty > 0) calcEssenceRecursiveFast(catalog, uid, counts, visited)
  })
  return counts
}

export type EssencePartId = 'coral' | 'aiur' | 'zerus'

/** Legacy `[partId, label, value]`, e.g. ['coral', '코랄', 11]. */
export type EssencePart = readonly [id: EssencePartId, label: string, value: number]

const ESSENCE_PARTS = [
  ['coral', '코랄'],
  ['aiur', '아이어'],
  ['zerus', '제루스'],
] as const satisfies readonly (readonly [EssencePartId, string])[]

const EMPTY_PARTS: readonly EssencePart[] = Object.freeze([])
const partsCaches = new WeakMap<Catalog, Map<UnitId, readonly EssencePart[]>>()

/**
 * Essence of one unit at qty 1 as shown on its card: the 혼종 count is added to each of
 * 코랄, 아이어 and 제루스, and parts with value 0 are dropped. Memoized per catalog; frozen.
 */
export function getUnitEssenceParts(catalog: Catalog, id: UnitId): readonly EssencePart[] {
  if (!id) return EMPTY_PARTS
  let cache = partsCaches.get(catalog)
  if (!cache) {
    cache = new Map()
    partsCaches.set(catalog, cache)
  }
  let parts = cache.get(id)
  if (!parts) {
    const counts = getEssenceCount(catalog, new Map([[id, 1]]))
    const hybrid = Math.max(0, counts[HYBRID_GROUP] || 0)
    parts = Object.freeze(
      ESSENCE_PARTS.map(([partId, label]) => Object.freeze([partId, label, Math.max(0, (counts[label] || 0) + hybrid)] as const)).filter(
        ([, , value]) => value > 0,
      ),
    )
    cache.set(id, parts)
  }
  return parts
}

export type EssenceTotals = Record<EssencePartId, number>

/**
 * Σ over the units of `source` of their card essence × qty (legacy getCartEssenceTotals). No
 * de-duplication across units; unknown ids are skipped; qty is parseInt'd and at least 1, so an
 * entry of 0 still counts once (legacy quirk).
 */
export function getCartEssenceTotals(catalog: Catalog, source: ReadonlyMap<UnitId, number>): EssenceTotals {
  const totals: EssenceTotals = { coral: 0, aiur: 0, zerus: 0 }
  source.forEach((rawQty, uid) => {
    if (!catalog.has(uid)) return
    const qty = Math.max(1, parseInt(String(rawQty), 10) || 1)
    for (const [partId, , value] of getUnitEssenceParts(catalog, uid)) totals[partId] += value * qty
  })
  return totals
}

/** One essence chip. */
export interface EssenceChip {
  /** Legacy class suffix: `cart-essence-{id}` in the summary, `uc-essence-{id}` on cards. */
  readonly id: EssencePartId
  /** Essence name (Korean data text). */
  readonly label: string
  readonly value: number
}

/** The selection maps the summary picks from. */
export interface CartEssenceInput {
  readonly cartTab: CartTab
  readonly active: ReadonlyMap<UnitId, number>
  readonly paused: ReadonlyMap<UnitId, number>
  readonly completedTargets: ReadonlyMap<UnitId, number>
}

/**
 * The essence summary of the "나의 조합" aside. Legacy markup:
 * `div#cartEssenceSummary > div.cart-essence-title > span{title}` + `div.cart-essence-chips >
 * span.cart-essence-chip.cart-essence-{id} > span.cart-essence-label{label} + span.cart-essence-value{value}`.
 */
export interface CartEssenceSummaryView {
  /** '정수 합계'. */
  readonly title: string
  /** Always 코랄, 아이어, 제루스 in that order, zeros included. */
  readonly chips: readonly EssenceChip[]
}

/**
 * The summary over the current cart tab's map (legacy getCurrentCartUnitMap: 'paused' → paused,
 * 'done' → completedTargets, otherwise active), not over the whole selection. Pass the published
 * maps; see the note on drawing before the save's sanitize in ./materials.
 */
export function buildCartEssenceSummary(catalog: Catalog, input: CartEssenceInput): CartEssenceSummaryView {
  const source = input.cartTab === 'paused' ? input.paused : input.cartTab === 'done' ? input.completedTargets : input.active
  const totals = getCartEssenceTotals(catalog, source)
  return { title: '정수 합계', chips: ESSENCE_PARTS.map(([id, label]) => ({ id, label, value: totals[id] })) }
}

/**
 * A unit's essence chips on its unit card and checklist slot. Legacy markup:
 * `div.uc-essence-summary[aria-label={ariaLabel}] > span.uc-essence-chip.uc-essence-{id} >
 * span{label} + span.uc-essence-value{value}` (wrapped in a plain `div` on unit cards).
 */
export interface UnitEssenceView {
  /** '{unit name} 정수정보'. */
  readonly ariaLabel: string
  /** getUnitEssenceParts as chips; never empty. */
  readonly chips: readonly EssenceChip[]
}

/** null when the unit has no essence: legacy then renders no chip row at all. */
export function buildUnitEssenceView(catalog: Catalog, id: UnitId): UnitEssenceView | null {
  const parts = getUnitEssenceParts(catalog, id)
  if (!parts.length) return null
  const name = catalog.get(id)?.name ?? id
  return { ariaLabel: `${name} 정수정보`, chips: parts.map(([partId, label, value]) => ({ id: partId, label, value })) }
}
