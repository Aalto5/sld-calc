/**
 * Selection and cart operations: the unit board (card toggle, stepper, select all, reset),
 * the 나의 조합 cart (pause, restore, remove, clear, tabs) and the full reset. Ports
 * nexus/app.js §06, §10 and §11.
 */
import type { Catalog, Unit } from './catalog'
import { releaseCompletedTarget, removeActiveUnitState, setActiveUnitQty, setPositiveMapValue } from './mutations'
import { syncPresetUsageState } from './presets'
import { NO_OP, UPDATED, committed, type NexusContext, type NexusSnapshot, type NexusState, type OpResult } from './state'
import { APP_INTERNAL, isValidCartTab, type CartTab, type UnitId } from './system'

/** The favorites collection of the unit board (legacy _unitboardCollection). */
export const FAVORITES_COLLECTION = 'favorites'

const NO_FAVORITES: ReadonlySet<UnitId> = new Set()

/**
 * Visible units of a unit board tab in legacy's raw order (data order): a category key, or
 * FAVORITES_COLLECTION for the visible favorites (legacy getUnitboardVisibleItems).
 */
export function getUnitboardItems(cat: Catalog, key: string, favorites: ReadonlySet<UnitId> = NO_FAVORITES): Unit[] {
  if (key === FAVORITES_COLLECTION) return cat.unitList.filter((unit) => favorites.has(unit.id) && cat.isUnitboardVisible(unit))
  return cat.unitList.filter((unit) => unit.category === key && cat.isUnitboardVisible(unit))
}

/**
 * Units of a tab in display order: compareForUnitboard, and in 저그 데하카의오른팔 moved
 * right before 데하카고치 (legacy ensureUnitboardCategory / buildUnitboardCollection).
 */
export function getUnitboardDisplayItems(cat: Catalog, key: string, favorites: ReadonlySet<UnitId> = NO_FAVORITES): Unit[] {
  const items = getUnitboardItems(cat, key, favorites).sort(cat.compareForUnitboard)
  if (key === '저그') {
    const arm = items.findIndex((unit) => unit.id === '데하카의오른팔')
    if (arm >= 0 && items.some((unit) => unit.id === '데하카고치')) {
      const [unit] = items.splice(arm, 1)
      items.splice(
        items.findIndex((item) => item.id === '데하카고치'),
        0,
        unit!,
      )
    }
  }
  return items
}

/** Selectable units of a tab in the order 전체 선택 processes them (favorites sorted, categories raw). */
export function getSelectAllItems(cat: Catalog, key: string, favorites: ReadonlySet<UnitId> = NO_FAVORITES): Unit[] {
  const visible = getUnitboardItems(cat, key, favorites)
  if (key === FAVORITES_COLLECTION) visible.sort(cat.compareForUnitboard)
  return visible.filter((unit) => cat.isSelectableUnitboardUnit(unit))
}

/** 전체 선택 해제 is shown when every selectable unit of the tab is selected. */
export function isTabAllSelected(cat: Catalog, state: NexusSnapshot, key: string, favorites: ReadonlySet<UnitId> = NO_FAVORITES): boolean {
  const items = getSelectAllItems(cat, key, favorites)
  return items.length > 0 && items.every((unit) => state.active.has(unit.id))
}

/**
 * Card click or Enter/Space on a card (legacy toggleUnitSelection; cards pass forceQty 1, so a
 * paused qty is dropped): deselects a selected unit, else selects forceQty ‖ paused qty ‖ 1.
 */
export function toggleUnitSelection(ctx: NexusContext, state: NexusState, uid: UnitId, forceQty?: number): OpResult {
  const { cat } = ctx
  if (!cat.has(uid) || cat.isRestricted(uid)) return NO_OP
  if (state.active.has(uid)) state.active.delete(uid)
  else setActiveUnitQty(cat, state, uid, forceQty || state.paused.get(uid) || 1)
  return UPDATED
}

/**
 * Absolute qty from a stepper (legacy setUnitQty): not for restricted or one-time units;
 * `value` ≤ 0 deselects, else selects that qty (parseInt; capped by the limit).
 */
export function setUnitQty(ctx: NexusContext, state: NexusState, uid: UnitId, value: number | string): OpResult {
  const { cat } = ctx
  if (!cat.has(uid) || cat.isRestricted(uid) || cat.isOneTime(cat.get(uid))) return NO_OP
  if (Number(value) <= 0) return state.active.delete(uid) ? UPDATED : NO_OP
  return setActiveUnitQty(cat, state, uid, value) ? UPDATED : NO_OP
}

/**
 * Step of one stepper tick (legacy startSmartChange): `delta` (±1) × 5 with Shift, else
 * × (⌊tick / 6⌋ + 1), where `tick` counts the ticks of the current press from 1. A keyboard
 * press is a single tick 1. The hold timing itself (400 ms, then 80 ms shrinking by 5 ms to
 * 20 ms) stays in the UI.
 */
export function smartChangeStep(delta: number, tick: number, shiftKey = false): number {
  return delta * (shiftKey ? APP_INTERNAL.accelShiftMultiplier : Math.floor(tick / APP_INTERNAL.accelStepUnit) + 1)
}

/** One stepper tick of `step` (legacy runSmartStep): + from 0 selects, otherwise sets current + step. */
export function smartChange(ctx: NexusContext, state: NexusState, uid: UnitId, step: number): OpResult {
  const current = state.active.get(uid) || 0
  if (current === 0 && step > 0) return toggleUnitSelection(ctx, state, uid, step)
  return setUnitQty(ctx, state, uid, current + step)
}

/**
 * 전체 선택 / 전체 선택 해제 for a unit board tab (legacy toggleSelectAllTab): when every
 * selectable unit is selected they are all deselected, else the missing ones are selected
 * with their paused qty or 1. `key` is a category key or FAVORITES_COLLECTION.
 */
export function toggleSelectAllTab(ctx: NexusContext, state: NexusState, key: string, favorites: ReadonlySet<UnitId> = NO_FAVORITES): OpResult {
  const items = getSelectAllItems(ctx.cat, key, favorites)
  if (!items.length) return NO_OP
  if (items.every((unit) => state.active.has(unit.id))) items.forEach((unit) => state.active.delete(unit.id))
  else
    items.forEach((unit) => {
      if (!state.active.has(unit.id)) setActiveUnitQty(ctx.cat, state, unit.id, state.paused.get(unit.id) || 1)
    })
  return committed()
}

/**
 * 선택 초기화 (legacy resetUnitboard): clears the selection but keeps paused, completed
 * targets and progress, which is retained so the clamp keeps it. `count` units were deselected.
 */
export function resetUnitboard(_ctx: NexusContext, state: NexusState): OpResult & { readonly count: number } {
  if (state.active.size === 0) return { ...NO_OP, count: 0 }
  const count = state.active.size
  state.completed.forEach((qty, uid) => {
    if (qty > 0) state.retained.set(uid, qty)
  })
  state.active.clear()
  const toast = { message: `${count}종 선택 해제됨 · 보류·완료·재료 유지 ✓`, type: 'ok' as const }
  return { ...committed({ clearHighlight: true, toast }), count }
}

/**
 * 전체 초기화 once its 2 s pending ends (legacy restoreAllCompleted timer body): clears
 * active, paused, completed, completed targets, retained and presetUsed. The pending and
 * cancel click (2 s) and the done state (1.5 s) stay in the UI.
 */
export function resetAll(ctx: NexusContext, state: NexusState): OpResult {
  state.active.clear()
  state.paused.clear()
  state.completed.clear()
  state.completedTargets.clear()
  state.retained.clear()
  state.presetUsed.clear()
  syncPresetUsageState(ctx, state)
  return committed({ clearHighlight: true })
}

/** Cart row 보류 (legacy pauseCartUnit): moves a selected unit to paused. */
export function pauseCartUnit(ctx: NexusContext, state: NexusState, uid: UnitId): OpResult {
  if (!state.active.has(uid) || !ctx.cat.has(uid)) return NO_OP
  const qty = state.active.get(uid) || 1
  state.active.delete(uid)
  setPositiveMapValue(ctx.cat, state.paused, uid, qty)
  return committed()
}

/** 전체 보류 (legacy pauseAllActiveUnits). */
export function pauseAllActiveUnits(ctx: NexusContext, state: NexusState): OpResult {
  if (state.active.size === 0) return NO_OP
  const entries = [...state.active].filter(([uid]) => ctx.cat.has(uid))
  state.active.clear()
  entries.forEach(([uid, qty]) => setPositiveMapValue(ctx.cat, state.paused, uid, qty))
  return committed({ clearHighlight: true })
}

/** Cart row 제거 on the 선택 tab (legacy discardActiveCartUnit): also consumes its recipe progress. */
export function discardActiveCartUnit(ctx: NexusContext, state: NexusState, uid: UnitId): OpResult {
  // The legacy click switch ignores an empty uid before calling (also below).
  if (!uid || !state.active.has(uid)) return NO_OP
  removeActiveUnitState(ctx, state, uid)
  return committed()
}

/** Cart row 제거 on the 보류 tab (legacy discardPausedCartUnit). */
export function discardPausedCartUnit(_ctx: NexusContext, state: NexusState, uid: UnitId): OpResult {
  if (!uid || !state.paused.has(uid)) return NO_OP
  state.paused.delete(uid)
  return committed()
}

/** Cart row 제거 on the 완료 tab (legacy discardCompletedCartUnit → releaseCompletedTarget). */
export function discardCompletedCartUnit(ctx: NexusContext, state: NexusState, uid: UnitId): OpResult {
  return releaseCompletedTarget(ctx, state, uid) ? committed() : NO_OP
}

/** 전체 제거 for the current cart tab (legacy clearCartItems). */
export function clearCartItems(ctx: NexusContext, state: NexusState): OpResult {
  if (state.cartTab === 'active') {
    const entries = [...state.active]
    if (entries.length === 0) return NO_OP
    entries.forEach(([uid, qty]) => removeActiveUnitState(ctx, state, uid, qty))
  } else if (state.cartTab === 'paused') {
    if (state.paused.size === 0) return NO_OP
    state.paused.clear()
  } else {
    const ids = [...state.completedTargets.keys()]
    if (ids.length === 0) return NO_OP
    let changed = false
    ids.forEach((uid) => {
      if (releaseCompletedTarget(ctx, state, uid)) changed = true
    })
    if (!changed) return NO_OP
  }
  return committed({ clearHighlight: true })
}

/**
 * Cart row 복구 on the 보류 tab (legacy restorePausedUnit). Commits even when the unit can no
 * longer be selected (e.g. a restricted unit from an old save): the entry is then lost.
 */
export function restorePausedUnit(ctx: NexusContext, state: NexusState, uid: UnitId): OpResult {
  if (!state.paused.has(uid) || !ctx.cat.has(uid)) return NO_OP
  const qty = state.paused.get(uid) || 1
  state.paused.delete(uid)
  setActiveUnitQty(ctx.cat, state, uid, qty)
  return committed()
}

/** 보류 복구 (legacy restoreAllPausedUnits); entries that cannot be selected are lost. */
export function restoreAllPausedUnits(ctx: NexusContext, state: NexusState): OpResult {
  if (state.paused.size === 0) return NO_OP
  const entries = [...state.paused].filter(([uid]) => ctx.cat.has(uid))
  state.paused.clear()
  entries.forEach(([uid, qty]) => setActiveUnitQty(ctx.cat, state, uid, qty))
  return committed()
}

/**
 * Cart row 복구 on the 완료 tab (legacy restoreUnit): selects the target again with its qty,
 * after consuming its recipe progress once more and deleting its own progress.
 */
export function restoreUnit(ctx: NexusContext, state: NexusState, uid: UnitId): OpResult {
  return releaseCompletedTarget(ctx, state, uid, { restoreToActive: true }) ? committed() : NO_OP
}

/** 완료 복구 (legacy restoreAllCompletedUnits). */
export function restoreAllCompletedUnits(ctx: NexusContext, state: NexusState): OpResult {
  if (state.completedTargets.size === 0) return NO_OP
  let changed = false
  ;[...state.completedTargets.keys()].forEach((uid) => {
    if (releaseCompletedTarget(ctx, state, uid, { restoreToActive: true })) changed = true
  })
  return changed ? committed() : NO_OP
}

/**
 * Cart tab switch (legacy 'switchCartTab'; invalid tabs fall back to 'active'). Legacy only
 * re-renders the cart: the tab is saved with the next committed change, so this never commits.
 */
export function switchCartTab(state: NexusState, tab: unknown): OpResult {
  state.cartTab = isValidCartTab(tab) ? tab : 'active'
  return NO_OP
}

/** 완료 숨기기 (legacy 'toggleHideCompleted'). */
export function toggleHideCompleted(state: NexusState): OpResult {
  state.hideCompleted = !state.hideCompleted
  return UPDATED
}

/** The map a cart tab lists (legacy getCurrentCartUnitMap). */
export function getCartMap(state: NexusSnapshot, tab: CartTab = state.cartTab): ReadonlyMap<UnitId, number> {
  if (tab === 'paused') return state.paused
  if (tab === 'done') return state.completedTargets
  return state.active
}

/** Units of a cart tab in display order (legacy getUnitsFromMap: compareForDisplay). */
export function getCartUnits(cat: Catalog, state: NexusSnapshot, tab: CartTab = state.cartTab): Unit[] {
  return [...getCartMap(state, tab).keys()]
    .map((uid) => cat.get(uid))
    .filter((unit): unit is Unit => !!unit)
    .sort(cat.compareForDisplay)
}
