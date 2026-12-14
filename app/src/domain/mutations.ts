/**
 * Low-level state mutations shared by the cart, completion, command and group operations
 * (nexus/app.js §03 and §06). They change the draft only; the caller decides whether legacy
 * would commit.
 */
import type { Catalog } from './catalog'
import { toInt, type NexusContext, type NexusState } from './state'
import { HELPER_ID, type UnitId } from './system'

/** Sets `normalizeUnitQty(uid, qty)` when it is > 0 (legacy setPositiveMapValue). */
export function setPositiveMapValue(cat: Catalog, map: Map<UnitId, number>, uid: UnitId, qty: unknown): void {
  const normalized = cat.normalizeUnitQty(uid, qty)
  if (normalized > 0) map.set(uid, normalized)
}

/**
 * Selects `uid` (legacy setActiveUnitQty). `qty` is parsed with parseInt and 0/NaN become 1;
 * with `add` it is added to the current selection. The result is capped by the unit limit
 * minus its completed-target qty. Returns false (no change) for unknown or restricted ids or a
 * zero result; otherwise sets active and removes the id from paused.
 */
export function setActiveUnitQty(cat: Catalog, state: NexusState, uid: UnitId, qty: unknown, { add = false } = {}): boolean {
  if (!cat.has(uid) || cat.isRestricted(uid)) return false
  const limit = cat.getUnitQtyLimit(uid)
  const completedTargetQty = Math.max(0, toInt(state.completedTargets.get(uid)) || 0)
  const requestedQty = toInt(qty) || 1
  const maxActiveQty = Math.max(0, limit - completedTargetQty)
  const baseQty = add ? state.active.get(uid) || 0 : 0
  const nextQty = Math.min(cat.normalizeUnitQty(uid, baseQty + requestedQty), maxActiveQty)
  if (nextQty <= 0) return false
  state.active.set(uid, nextQty)
  state.paused.delete(uid)
  return true
}

/** completed[uid] −= qty, deleting at 0 (legacy subtractCompletedUnitQty). */
export function subtractCompletedUnitQty(state: NexusState, uid: UnitId, qty: unknown): void {
  const amount = Math.max(0, toInt(qty) || 0)
  if (amount <= 0) return
  const current = Math.max(0, toInt(state.completed.get(uid)) || 0)
  const next = Math.max(0, current - amount)
  if (next > 0) state.completed.set(uid, next)
  else state.completed.delete(uid)
}

/**
 * Consumes the completed progress of `uid`'s recipe for `multiplier` crafts (legacy
 * deleteCompletedRecipe): each child loses qty × multiplier, a tool 1 × multiplier (tools are
 * consumed per craft although they are needed once). In checklist view 도우미 is skipped.
 */
export function deleteCompletedRecipe(ctx: NexusContext, state: NexusState, uid: UnitId, multiplier: unknown): void {
  const unit = ctx.cat.get(uid)
  if (!unit) return
  const amount = Math.max(0, toInt(multiplier) || 0)
  if (amount <= 0) return
  unit.parsedRecipe.forEach((child) => {
    if (!child.id || (ctx.view === 'checklist' && child.id === HELPER_ID)) return
    const perUnitNeed = ctx.cat.isTool(uid, child.id) ? 1 : child.qty
    subtractCompletedUnitQty(state, child.id, perUnitNeed * amount)
  })
}

/**
 * Drops a selected target (legacy removeActiveUnitState): deletes it from active, consumes
 * its recipe progress for `qty` crafts, then deletes its own progress.
 */
export function removeActiveUnitState(ctx: NexusContext, state: NexusState, uid: UnitId, qty: number = state.active.get(uid) || 1): void {
  state.active.delete(uid)
  deleteCompletedRecipe(ctx, state, uid, qty || 1)
  state.completed.delete(uid)
}

/**
 * Removes a completed target (legacy releaseCompletedTarget): consumes its recipe progress
 * again, deletes its own progress and, with `restoreToActive`, selects it again with its qty.
 * Returns false when it is not a completed target of a known unit.
 */
export function releaseCompletedTarget(ctx: NexusContext, state: NexusState, uid: UnitId, { restoreToActive = false } = {}): boolean {
  if (!state.completedTargets.has(uid) || !ctx.cat.has(uid)) return false
  const qty = state.completedTargets.get(uid) || 1
  state.completedTargets.delete(uid)
  deleteCompletedRecipe(ctx, state, uid, qty)
  state.completed.delete(uid)
  if (restoreToActive) setActiveUnitQty(ctx.cat, state, uid, qty)
  return true
}
