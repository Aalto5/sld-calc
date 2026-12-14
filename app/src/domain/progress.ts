/**
 * Craft progress: the clamp, completing units (one, a batch, a whole group) and restoring
 * groups. Ports nexus/app.js §06 and §09 and the state part of nexus/checklist.js §06.
 *
 * Group operations take `restoreLevels` (legacy _unitRestoreLevels: id → 5 target, 4 direct
 * material, 3 hidden material, 2 basic material), which the checklist classification fills
 * while rendering; its Map order matters (it is the order of the completion sort's input).
 */
import { calculateBoardRequirements, getDependencies, type BoardRequirements } from './requirements'
import { deleteCompletedRecipe, setActiveUnitQty } from './mutations'
import { syncPresetUsageState } from './presets'
import { NO_OP, committed, toInt, type NexusContext, type NexusSnapshot, type NexusState, type OpResult } from './state'
import { AUTO_COST_SLOT_SET, AUTO_RECIPE_REQUIREMENT_SET, GROUP_DEFS, HELPER_ID, type UnitId } from './system'

/** Restore level per checklist group: 5 최종 목표, 4 직속 재료, 3 히든 재료, 2 기본 재료. */
export type RestoreLevels = ReadonlyMap<UnitId, number>

/** retained = min(retained, completed), deleting at 0 (legacy pruneSelectionResetRetainedCompleted). */
export function pruneRetained(state: NexusState): void {
  for (const [uid, qty] of state.retained) {
    const remaining = Math.min(Math.max(0, toInt(qty) || 0), Math.max(0, state.completed.get(uid) || 0))
    if (remaining > 0) state.retained.set(uid, remaining)
    else state.retained.delete(uid)
  }
}

/**
 * Caps completed progress at what the selection needs (legacy clampCompletedUnits, run on
 * every update). Prunes retained first. Unknown ids are deleted; a selected target keeps up
 * to max(base need ‖ qty ‖ 1, retained); anything else up to max(base need, retained) and is
 * deleted at 0, so progress on materials no target needs is lost unless retained. Returns
 * whether anything changed (legacy then recalculates).
 */
export function clampCompletedUnits(ctx: NexusContext, state: NexusState, calc: BoardRequirements): boolean {
  pruneRetained(state)
  const { baseMap } = calc
  let changed = false
  for (const [uid, rawQty] of [...state.completed]) {
    const compQty = toInt(rawQty)
    // Legacy also keeps cost-board atoms that are not units; every such atom is a unit.
    if (!Number.isFinite(compQty) || compQty <= 0 || !ctx.cat.has(uid)) {
      state.completed.delete(uid)
      changed = true
      continue
    }
    if (state.active.has(uid)) {
      const maxAllow = Math.max(baseMap.get(uid) || state.active.get(uid) || 1, state.retained.get(uid) || 0)
      if (compQty > maxAllow) {
        state.completed.set(uid, maxAllow)
        changed = true
      }
      continue
    }
    const maxAllow = Math.max(baseMap.get(uid) || 0, state.retained.get(uid) || 0)
    if (compQty > maxAllow) {
      if (maxAllow <= 0) state.completed.delete(uid)
      else state.completed.set(uid, maxAllow)
      changed = true
    }
  }
  return changed
}

export interface CompletionState {
  /** Crafts left to complete. */
  readonly remaining: number
  readonly isTarget: boolean
  /** A target that is not an ingredient of another target. */
  readonly isPureTarget: boolean
  /** A target that is also an ingredient of another selected target. */
  readonly isMergedSlot: boolean
}

/**
 * How many crafts of `uid` remain (legacy getUnitCompletionState): pure target qty −
 * completed; auto-cost slot autoCostReq; merged target base need − completed; else reqMap.
 */
export function getUnitCompletionState(ctx: NexusContext, state: NexusSnapshot, uid: UnitId, calc: BoardRequirements): CompletionState {
  const { reqMap, baseMap, autoCostReq } = calc
  const isTarget = state.active.has(uid)
  const isAutoCost = AUTO_COST_SLOT_SET.has(uid)
  let isMergedSlot = false
  if (isTarget && !isAutoCost) {
    state.active.forEach((_, activeId) => {
      if (activeId !== uid && ctx.cat.get(activeId)?.parsedRecipe.some((part) => part.id === uid)) isMergedSlot = true
    })
  }
  const isPureTarget = isTarget && !isMergedSlot && !isAutoCost
  const remaining = isPureTarget
    ? Math.max(0, (state.active.get(uid) || 1) - (state.completed.get(uid) || 0))
    : isAutoCost
      ? autoCostReq[uid] || 0
      : isTarget && isMergedSlot
        ? Math.max(0, (baseMap.get(uid) || 1) - (state.completed.get(uid) || 0))
        : reqMap.get(uid) || 0
  return { remaining, isTarget, isPureTarget, isMergedSlot }
}

/**
 * Completes crafts of `uid` (legacy applyCompletedUnit). `amount` undefined completes all that
 * remain; 10 does nothing when fewer than 10 remain; otherwise min(parseInt(amount), remaining).
 * Consumes the recipe progress, adds to completed and moves a finished target to completed
 * targets (a merged target keeps its material surplus in completed). Returns the crafts done.
 */
export function applyCompletedUnit(
  ctx: NexusContext,
  state: NexusState,
  uid: UnitId,
  amount: number | undefined,
  calc: BoardRequirements,
): number {
  const { remaining, isPureTarget, isTarget, isMergedSlot } = getUnitCompletionState(ctx, state, uid, calc)
  const requestedQty = amount === undefined ? remaining : toInt(amount)
  const processQty = requestedQty === 10 && remaining < 10 ? 0 : Math.min(requestedQty, remaining)
  if (!(processQty > 0)) return 0

  const prevCompleted = state.completed.get(uid) || 0
  deleteCompletedRecipe(ctx, state, uid, processQty)
  const newComp = Math.max(prevCompleted, state.completed.get(uid) || 0) + processQty
  state.completed.set(uid, newComp)

  if (isPureTarget && newComp >= (state.active.get(uid) || 1)) {
    state.completedTargets.set(uid, state.active.get(uid) || 1)
    state.active.delete(uid)
    state.completed.delete(uid)
  } else if (isTarget && isMergedSlot) {
    const totalQty = calc.baseMap.get(uid) || 1
    if (newComp >= totalQty) {
      const activeQty = state.active.get(uid) || 1
      const matQty = totalQty - activeQty
      state.completedTargets.set(uid, activeQty)
      state.active.delete(uid)
      if (matQty > 0) state.completed.set(uid, matQty)
      else state.completed.delete(uid)
    }
  }
  return processQty
}

export interface CompleteResult extends OpResult {
  /** Crafts completed (0: nothing happened, the UI re-enables its buttons). */
  readonly processed: number
}

/**
 * The checklist +1 / +10 / 완료 buttons (legacy completeUnit; 'addComplete' passes 1 or 10,
 * 'completeUnit' passes nothing). The 300 ms per-unit lock stays in the UI.
 */
export function completeUnit(ctx: NexusContext, state: NexusState, uid: UnitId, amount?: number): CompleteResult {
  const processed = applyCompletedUnit(ctx, state, uid, amount, calculateBoardRequirements(ctx.cat, state.active, state.completed))
  return processed > 0 ? { ...committed({ clearHighlight: true }), processed } : { ...NO_OP, processed }
}

/** Satisfied without progress: 갓오타 and 메시브, plus 도우미 in checklist view. */
export function isAutoRecipeRequirementSatisfied(ctx: NexusContext, id: UnitId): boolean {
  return AUTO_RECIPE_REQUIREMENT_SET.has(id) || (ctx.view === 'checklist' && id === HELPER_ID)
}

/**
 * Crafts of `uid` its completed ingredients already cover, up to `maxQty` (legacy
 * getCompletedRecipeReadyQty; ≥ 1 shows 완료 준비됨). 0 for units without a recipe.
 */
export function getCompletedRecipeReadyQty(ctx: NexusContext, state: NexusSnapshot, uid: UnitId, maxQty: number = 1): number {
  const unit = ctx.cat.get(uid)
  const limit = Math.max(0, toInt(maxQty) || 0)
  if (limit <= 0 || !unit?.parsedRecipe.length) return 0
  let readyQty = limit
  let hasRequirement = false
  unit.parsedRecipe.forEach((child) => {
    if (!child.id) return
    hasRequirement = true
    if (isAutoRecipeRequirementSatisfied(ctx, child.id)) return
    const perUnitNeed = Math.max(1, toInt(ctx.cat.isTool(uid, child.id) ? 1 : child.qty) || 1)
    const completedQty = Math.max(0, toInt(state.completed.get(child.id)) || 0)
    readyQty = Math.min(readyQty, Math.floor(completedQty / perUnitNeed))
  })
  return hasRequirement ? Math.max(0, readyQty) : 0
}

/**
 * Ids a group restore touches (legacy getGroupRestoreIds). Level ≥ 5: every completed target
 * and completed id. Below: completed ids that are not selected with a restore level in
 * (0, level], plus at level 4 completed targets that are direct ingredients of a selected unit.
 */
export function getGroupRestoreIds(ctx: NexusContext, state: NexusSnapshot, level: number, restoreLevels: RestoreLevels): Set<UnitId> {
  const ids = new Set<UnitId>()
  if (level >= 5) {
    for (const map of [state.completedTargets, state.completed]) {
      map.forEach((qty, uid) => {
        if (qty > 0) ids.add(uid)
      })
    }
    return ids
  }
  state.completed.forEach((qty, uid) => {
    const restoreLevel = restoreLevels.get(uid) || 0
    if (qty > 0 && !state.active.has(uid) && restoreLevel > 0 && restoreLevel <= level) ids.add(uid)
  })
  if (level >= 4) {
    const directIds = new Set<UnitId>()
    state.active.forEach((_, uid) =>
      ctx.cat.get(uid)?.parsedRecipe.forEach((child) => {
        if (child.id) directIds.add(child.id)
      }),
    )
    state.completedTargets.forEach((qty, uid) => {
      if (qty > 0 && directIds.has(uid)) ids.add(uid)
    })
  }
  return ids
}

/**
 * Restores the ids of a level below 5 (legacy resetCompletedMaterialsByLevel): a completed
 * target goes back to the selection (adding its qty), and completed and retained are deleted.
 */
export function resetCompletedMaterialsByLevel(ctx: NexusContext, state: NexusState, level: number, restoreLevels: RestoreLevels): void {
  getGroupRestoreIds(ctx, state, level, restoreLevels).forEach((uid) => {
    if (state.completedTargets.has(uid)) {
      const qty = state.completedTargets.get(uid) || 1
      state.completedTargets.delete(uid)
      setActiveUnitQty(ctx.cat, state, uid, (state.active.get(uid) || 0) + qty)
    }
    state.completed.delete(uid)
    state.retained.delete(uid)
  })
}

/**
 * Ids a group completion processes, in order (legacy getGroupCompletionIds): restore level
 * in (0, level], level descending, a unit before its dependencies, then checklist priority.
 */
export function getGroupCompletionIds(ctx: NexusContext, level: number, restoreLevels: RestoreLevels): UnitId[] {
  const { cat } = ctx
  return [...restoreLevels]
    .filter(([uid, groupLevel]) => groupLevel > 0 && groupLevel <= level && cat.has(uid))
    .map(([uid]) => uid)
    .sort((a, b) => {
      const diff = (restoreLevels.get(b) || 0) - (restoreLevels.get(a) || 0)
      if (diff) return diff
      if (getDependencies(cat, a).has(b)) return -1
      if (getDependencies(cat, b).has(a)) return 1
      return cat.compareByChecklistPriority(cat.get(a)!, cat.get(b)!)
    })
}

/** Label of a group's complete button: its restore label with 복구 → 완료 ('일괄 완료' if unknown). */
export function getGroupCompleteLabel(level: number): string {
  return GROUP_DEFS.find((group) => group.resetLevel === level)?.resetLabel.replace(/복구$/, '완료') || '일괄 완료'
}

/** Label of a group's restore button ('완료 복구' if unknown). */
export function getGroupRestoreLabel(level: number): string {
  return GROUP_DEFS.find((group) => group.resetLevel === level)?.resetLabel || '완료 복구'
}

/**
 * Signature legacy compares between the two clicks of 일괄 완료: the second click within 4 s
 * only completes when the level and this signature are unchanged.
 */
export function completeGroupSignature(state: NexusSnapshot): string {
  return JSON.stringify([[...state.active], [...state.completed], [...state.completedTargets]])
}

export interface GroupResult extends OpResult {
  /** Units completed or restored (the toast count); 0 when nothing happened. */
  readonly count: number
}

/**
 * The confirmed (second) click of a group's 완료 button (legacy completeGroup): completes
 * everything left of each id in getGroupCompletionIds, recalculating between units so
 * materials consumed by a parent end at need 0.
 */
export function completeGroup(ctx: NexusContext, state: NexusState, level: number, restoreLevels: RestoreLevels): GroupResult {
  let count = 0
  for (const uid of getGroupCompletionIds(ctx, level, restoreLevels)) {
    if (applyCompletedUnit(ctx, state, uid, undefined, calculateBoardRequirements(ctx.cat, state.active, state.completed)) > 0) count++
  }
  if (count === 0) return { ...NO_OP, count }
  const toast = { message: `${getGroupCompleteLabel(level)} · ${count}종 완료됨 ✓`, type: 'ok' as const }
  return { ...committed({ clearHighlight: true, toast }), count }
}

/**
 * A group's 복구 button (legacy resetGroupCompleted). Level ≥ 5 returns every completed
 * target to the selection and clears completed, retained and presetUsed (then re-syncs
 * usage); lower levels run resetCompletedMaterialsByLevel. The UI also drops a pending
 * group-complete confirmation.
 */
export function resetGroupCompleted(ctx: NexusContext, state: NexusState, level: number, restoreLevels: RestoreLevels): GroupResult {
  const ids = getGroupRestoreIds(ctx, state, level, restoreLevels)
  if (ids.size === 0) return { ...NO_OP, count: 0 }
  if (level >= 5) {
    const targetEntries = [...state.completedTargets]
    state.completedTargets.clear()
    targetEntries.forEach(([uid, qty]) => setActiveUnitQty(ctx.cat, state, uid, (state.active.get(uid) || 0) + qty))
    state.completed.clear()
    state.retained.clear()
    state.presetUsed.clear()
    syncPresetUsageState(ctx, state)
  } else {
    resetCompletedMaterialsByLevel(ctx, state, level, restoreLevels)
  }
  const toast = { message: `${getGroupRestoreLabel(level)} · ${ids.size}종 복구됨 ✓`, type: 'ok' as const }
  return { ...committed({ clearHighlight: true, toast }), count: ids.size }
}

/**
 * Counts behind a group's buttons (legacy updateGroupActionButtons): `complete` = ids with a
 * level in (0, level] that still have crafts left (0 disables 완료), `restore` =
 * getGroupRestoreIds size (0 disables 복구).
 */
export function getGroupActionCounts(
  ctx: NexusContext,
  state: NexusSnapshot,
  calc: BoardRequirements,
  level: number,
  restoreLevels: RestoreLevels,
): { complete: number; restore: number } {
  let complete = 0
  restoreLevels.forEach((groupLevel, uid) => {
    if (groupLevel > 0 && groupLevel <= level && ctx.cat.has(uid) && getUnitCompletionState(ctx, state, uid, calc).remaining > 0) complete++
  })
  return { complete, restore: getGroupRestoreIds(ctx, state, level, restoreLevels).size }
}
