/**
 * Board requirements: what every selected target needs, as a port of nexus/app.js
 * calculateBoardRequirements() and getDependencies(). Pure functions of the catalog and the
 * active/completed maps, memoized per catalog. Results are shared between callers, so they
 * are typed read-only and must never be mutated.
 */
import type { Catalog } from './catalog'
import { APP_INTERNAL, AUTO_COST_SLOT_IDS, AUTO_COST_SLOT_SET, GRADE_ORDER, GROUP_DEFS, type UnitId } from './system'

/** Reverse grade order used to rank reasons (rank 0 = 슈퍼히든; unknown grades rank 10). */
export const REASON_GRADE_ORDER = ['슈퍼히든', '고유히든', '히든', '레전드', '헬', '유니크', '에픽', '레어', '매직', '기초'] as const
export const DEFAULT_REASON_TAG_CLASS = 'tag-reason-default'
/** Title of the target group, shown for TARGET_ reasons (legacy text '최종 목표'). */
export const TARGET_REASON_TEXT = GROUP_DEFS.find((group) => group.pid === 'grid-target')?.title ?? ''

const REASON_GRADE_RANK = new Map<string, number>(REASON_GRADE_ORDER.map((grade, index) => [grade, index]))

export function getReasonGradeRank(grade: string): number {
  return REASON_GRADE_RANK.get(grade) ?? REASON_GRADE_ORDER.length
}

/** 'tag-grade-<grade>' for known grades, else 'tag-reason-default'. */
export function getReasonTagClass(grade: string): string {
  return (GRADE_ORDER as readonly string[]).includes(grade) ? `tag-grade-${grade}` : DEFAULT_REASON_TAG_CLASS
}

/** The id is needed by `parentUid`'s recipe (reason key 'MAT_<parent>'). */
export interface MaterialReason {
  readonly kind: 'material'
  readonly parentUid: UnitId
  /** Raw condition text of the recipe part (format with formatConditionText for display). */
  readonly cond: string
  /** 1 when the parent is a selected target, else 2. */
  readonly depth: 1 | 2
  /** Quantity per parent craft. */
  readonly reqQty: number
  /** Parent grade ('' if unknown), its rank and tag class: the UI styles the tag with them. */
  readonly reasonGrade: string
  readonly reasonGradeRank: number
  readonly tagClass: string
}

/** The id is a tool of `parentUid`: needed once per parent (reason key 'TOOL_<parent>'). */
export interface ToolReason {
  readonly kind: 'tool'
  readonly parentUid: UnitId
  readonly cond: ''
  readonly depth: 1 | 2
  readonly reqQty: 1
  readonly reasonGrade: string
  readonly reasonGradeRank: number
  readonly tagClass: string
}

/** The id itself is a selected target (reason key 'TARGET_<id>', text TARGET_REASON_TEXT). */
export interface TargetReason {
  readonly kind: 'target'
  readonly cond: ''
  readonly depth: 0
}

export type Reason = MaterialReason | ToolReason | TargetReason

export interface BoardRequirements {
  /**
   * Crafts still needed per id: max(0, deficit − completed). Zero entries are kept (an id
   * whose need is fully covered stays in the map with 0).
   */
  readonly reqMap: ReadonlyMap<UnitId, number>
  /** Gross need per id ignoring completion (entries > 0). Depends on `active` only. */
  readonly baseMap: ReadonlyMap<UnitId, number>
  /**
   * Why each needed id is needed, keyed like legacy: 'MAT_<parent>', 'TOOL_<parent>', then
   * 'TARGET_<id>' when the id is itself selected. Outer and inner insertion orders are legacy's.
   */
  readonly reasonMap: ReadonlyMap<UnitId, ReadonlyMap<string, Reason>>
  /**
   * Remaining need of the auto-cost slots (갓오타, 메시브, 자동포탑): Σ qty × deficit over every
   * needed unit's own cost, minus completed. Nested costs are counted at every level (legacy).
   */
  readonly autoCostReq: Readonly<Record<UnitId, number>>
}

const isNode = (cat: Catalog, id: UnitId) => cat.has(id) || AUTO_COST_SLOT_SET.has(id)

function computeRequirements(
  cat: Catalog,
  active: ReadonlyMap<UnitId, number>,
  completed: ReadonlyMap<UnitId, number>,
): BoardRequirements {
  const isOneTime = (id: UnitId) => cat.isOneTime(cat.get(id))

  // Targets that are also an ingredient of a selected unit ("merged"): their completion does
  // not reduce what their children need.
  const mergedActive = new Set<UnitId>()
  active.forEach((_, uid) =>
    cat.get(uid)?.parsedRecipe.forEach((part) => {
      if (part.id && active.has(part.id)) mergedActive.add(part.id)
    }),
  )

  const baseDeficits = new Map<UnitId, number>()
  const deficits = new Map<UnitId, number>()
  const processedBase = new Map<UnitId, number>()
  const processedDeficit = new Map<UnitId, number>()
  const queue: UnitId[] = []
  const inQueue = new Set<UnitId>()
  const enqueue = (uid: UnitId) => {
    if (uid && !inQueue.has(uid)) {
      queue.push(uid)
      inQueue.add(uid)
    }
  }
  const addNeed = (map: Map<UnitId, number>, uid: UnitId, qty: number) => {
    if (!uid || qty <= 0) return
    const prev = map.get(uid) || 0
    let next = prev + qty
    if (isOneTime(uid)) next = Math.min(next, 1)
    if (next > prev) {
      map.set(uid, next)
      enqueue(uid)
    }
  }

  // Every target is seeded before anything propagates.
  active.forEach((qty, uid) => {
    const amount = isOneTime(uid) ? 1 : qty
    if (amount > 0) {
      baseDeficits.set(uid, amount)
      deficits.set(uid, amount)
      enqueue(uid)
    }
  })

  for (let head = 0, loopCount = 0; head < queue.length && ++loopCount <= APP_INTERNAL.maxLoopQueue; head++) {
    const uid = queue[head]!
    inQueue.delete(uid)
    if (!isNode(cat, uid)) continue
    const unit = cat.get(uid)
    const tools = cat.getToolNeed(uid)

    const baseNeed = baseDeficits.get(uid) || 0
    const prevBase = processedBase.get(uid) || 0
    const baseDelta = baseNeed - prevBase
    if (baseDelta > 0) {
      processedBase.set(uid, baseNeed)
      // A tool is needed once per parent, not per craft.
      if (prevBase <= 0) tools.forEach((toolId) => addNeed(baseDeficits, toolId, 1))
      unit?.parsedRecipe.forEach((child) => {
        if (child.id && !cat.isTool(uid, child.id) && isNode(cat, child.id)) addNeed(baseDeficits, child.id, baseDelta * child.qty)
      })
    }

    const rawDeficit = deficits.get(uid) || 0
    const effectiveDeficit = rawDeficit - Math.min(mergedActive.has(uid) ? 0 : completed.get(uid) || 0, rawDeficit)
    const prevDeficit = processedDeficit.get(uid) || 0
    const deficitDelta = effectiveDeficit - prevDeficit
    if (deficitDelta > 0) {
      processedDeficit.set(uid, effectiveDeficit)
      if (prevDeficit <= 0) tools.forEach((toolId) => addNeed(deficits, toolId, 1))
      unit?.parsedRecipe.forEach((child) => {
        if (child.id && !cat.isTool(uid, child.id) && isNode(cat, child.id)) addNeed(deficits, child.id, deficitDelta * child.qty)
      })
    }
  }

  const baseMap = new Map<UnitId, number>()
  const reqMap = new Map<UnitId, number>()
  baseDeficits.forEach((value, id) => {
    if (value > 0) baseMap.set(id, value)
  })
  deficits.forEach((value, id) => {
    if (value > 0) reqMap.set(id, Math.max(0, value - (completed.get(id) || 0)))
  })

  const autoCostReq: Record<UnitId, number> = {}
  for (const id of AUTO_COST_SLOT_IDS) autoCostReq[id] = 0
  deficits.forEach((needed, uid) =>
    cat.get(uid)?.parsedAutoCosts.forEach((part) => {
      autoCostReq[part.key] = (autoCostReq[part.key] ?? 0) + part.qty * needed
    }),
  )
  for (const id of AUTO_COST_SLOT_IDS) autoCostReq[id] = Math.max(0, (autoCostReq[id] ?? 0) - (completed.get(id) || 0))

  // Reasons follow baseDeficits order; a child first seen here (never needed) is appended.
  const rootTracking = new Map<UnitId, Map<string, Reason>>()
  baseDeficits.forEach((_, uid) => rootTracking.set(uid, new Map()))
  const track = (childId: UnitId, key: string, reason: Reason) => {
    const roots = rootTracking.get(childId) ?? new Map<string, Reason>()
    roots.set(key, reason)
    rootTracking.set(childId, roots)
  }
  baseDeficits.forEach((needed, uid) => {
    if (needed <= 0) return
    const unit = cat.get(uid)
    if (!unit) return
    const depth: 1 | 2 = active.has(uid) ? 1 : 2
    const reasonGrade = unit.grade || ''
    const meta = { parentUid: uid, depth, reasonGrade, reasonGradeRank: getReasonGradeRank(reasonGrade), tagClass: getReasonTagClass(reasonGrade) }
    cat.getToolNeed(uid).forEach((toolId) => track(toolId, `TOOL_${uid}`, { kind: 'tool', cond: '', reqQty: 1, ...meta }))
    unit.parsedRecipe.forEach((child) => {
      if (!child.id || cat.isTool(uid, child.id) || !isNode(cat, child.id)) return
      track(child.id, `MAT_${uid}`, { kind: 'material', cond: child.cond, reqQty: child.qty, ...meta })
    })
  })
  const reasonMap = new Map<UnitId, ReadonlyMap<string, Reason>>()
  rootTracking.forEach((roots, id) => {
    const reasons = new Map(roots)
    if (active.has(id)) reasons.set(`TARGET_${id}`, { kind: 'target', cond: '', depth: 0 })
    reasonMap.set(id, reasons)
  })

  return { reqMap, baseMap, reasonMap, autoCostReq }
}

const REQUIREMENTS_CACHE_SIZE = 32
const requirementsCache = new WeakMap<Catalog, Map<string, BoardRequirements>>()

/**
 * Cache key. Legacy keys its 8-entry cache by the sorted entries, so a hit can return Map
 * orders computed for an earlier, differently ordered selection. Here the active part keeps
 * insertion order (results never depend on call history); completed order does not matter.
 */
function requirementsKey(active: ReadonlyMap<UnitId, number>, completed: ReadonlyMap<UnitId, number>): string {
  const activePart = [...active].map(([uid, qty]) => `${uid}:${qty}`).join('|')
  const completedPart = [...completed]
    .map(([uid, qty]) => `${uid}:${qty}`)
    .sort()
    .join('|')
  return `${activePart}::${completedPart}`
}

/** Requirements of the selected targets given the completed progress (legacy calculateBoardRequirements). */
export function calculateBoardRequirements(
  cat: Catalog,
  active: ReadonlyMap<UnitId, number>,
  completed: ReadonlyMap<UnitId, number>,
): BoardRequirements {
  let cache = requirementsCache.get(cat)
  if (!cache) requirementsCache.set(cat, (cache = new Map()))
  const key = requirementsKey(active, completed)
  const hit = cache.get(key)
  if (hit) return hit
  const result = computeRequirements(cat, active, completed)
  cache.set(key, result)
  while (cache.size > REQUIREMENTS_CACHE_SIZE) cache.delete(cache.keys().next().value!)
  return result
}

const dependencyCache = new WeakMap<Catalog, Map<UnitId, ReadonlySet<UnitId>>>()

/**
 * The id itself, every recipe descendant (tools included) and the auto-cost slots in its own
 * cost (legacy getDependencies; memoized; a cycle yields just the id).
 */
export function getDependencies(cat: Catalog, uid: UnitId): ReadonlySet<UnitId> {
  let cache = dependencyCache.get(cat)
  if (!cache) dependencyCache.set(cat, (cache = new Map()))
  return collectDependencies(cat, cache, new Set(), uid)
}

function collectDependencies(
  cat: Catalog,
  cache: Map<UnitId, ReadonlySet<UnitId>>,
  visiting: Set<UnitId>,
  uid: UnitId,
): ReadonlySet<UnitId> {
  const cached = cache.get(uid)
  if (cached) return cached
  if (visiting.has(uid)) return new Set([uid])
  visiting.add(uid)
  const deps = new Set<UnitId>([uid])
  try {
    const unit = cat.get(uid)
    if (unit) {
      unit.parsedRecipe.forEach((child) => {
        if (child.id) collectDependencies(cat, cache, visiting, child.id).forEach((dep) => deps.add(dep))
      })
      unit.parsedCost.forEach((part) => {
        if (AUTO_COST_SLOT_SET.has(part.key)) deps.add(part.key)
      })
    }
    cache.set(uid, deps)
  } finally {
    visiting.delete(uid)
  }
  return deps
}
