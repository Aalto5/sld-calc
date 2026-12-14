/**
 * The NEXUS runtime state (the Maps nexus/app.js keeps in its closure), the context every
 * operation receives, and the result shape operations return.
 *
 * Map insertion order is persisted (nexusSaveData stores `[...map]`), so every operation
 * replays the legacy order of Map calls: set() on an existing key keeps its position,
 * delete() then set() moves it to the end.
 */
import type { Catalog } from './catalog'
import type { PresetBook } from './presets'
import type { CartTab, NexusView, UnitId } from './system'

/** A draft the operations mutate in place (the store clones its snapshot first). */
export interface NexusState {
  /** 선택: selected targets → qty (legacy activeUnits). */
  readonly active: Map<UnitId, number>
  /** 보류: paused targets → qty (legacy pausedUnits). */
  readonly paused: Map<UnitId, number>
  /** Craft progress of targets and materials alike (legacy completedUnits). */
  readonly completed: Map<UnitId, number>
  /** 완료: finished targets → qty (legacy completedTargets). */
  readonly completedTargets: Map<UnitId, number>
  /** Progress kept by 선택 초기화 that the clamp may not cut (legacy _selectionResetRetainedCompleted). */
  readonly retained: Map<UnitId, number>
  /** Preset index → used. Derived (re-synced on every update) but persisted. */
  readonly presetUsed: Map<number, boolean>
  /** Cart tab shown in 나의 조합. */
  cartTab: CartTab
  /** 완료 숨기기 in the checklist. */
  hideCompleted: boolean
}

/** Read-only view of a published state; every NexusState is one. */
export interface NexusSnapshot {
  readonly active: ReadonlyMap<UnitId, number>
  readonly paused: ReadonlyMap<UnitId, number>
  readonly completed: ReadonlyMap<UnitId, number>
  readonly completedTargets: ReadonlyMap<UnitId, number>
  readonly retained: ReadonlyMap<UnitId, number>
  readonly presetUsed: ReadonlyMap<number, boolean>
  readonly cartTab: CartTab
  readonly hideCompleted: boolean
}

export function createEmptyState(): NexusState {
  return {
    active: new Map(),
    paused: new Map(),
    completed: new Map(),
    completedTargets: new Map(),
    retained: new Map(),
    presetUsed: new Map(),
    cartTab: 'active',
    hideCompleted: false,
  }
}

/** Copies every Map (keeping insertion order) so the copy can be mutated as a draft. */
export function cloneState(state: NexusSnapshot): NexusState {
  return {
    active: new Map(state.active),
    paused: new Map(state.paused),
    completed: new Map(state.completed),
    completedTargets: new Map(state.completedTargets),
    retained: new Map(state.retained),
    presetUsed: new Map(state.presetUsed),
    cartTab: state.cartTab,
    hideCompleted: state.hideCompleted,
  }
}

/** Translates display text (a unit name) into the current language; English search keys use it. */
export type TranslateText = (text: string) => string

/** Everything an operation needs besides the state. */
export interface NexusContext {
  readonly cat: Catalog
  readonly presets: PresetBook
  /**
   * The nexus view the change happens in (legacy _currentViewMode; the builder keeps the last
   * one). In 'checklist' 도우미 is skipped when recipes are consumed and counts as ready.
   */
  readonly view: NexusView
  /**
   * English display only: the translation of unit names (legacy nexusI18n.translate), which
   * adds the cleaned English name as a search key. Omit in Korean.
   */
  readonly translate?: TranslateText
}

export type ToastKind = 'ok' | 'warn' | 'err'

/** A toast legacy shows, with its Korean source text (translate at display time). */
export interface Toast {
  readonly message: string
  readonly type: ToastKind
}

/** What the store and UI must do after an operation. */
export interface OpResult {
  /**
   * Legacy scheduled its update pipeline: run reconcile() on the draft, publish, then persist.
   * Without it the draft is still published (only switchCartTab changes state that way) but
   * nothing is saved, as in legacy.
   */
  readonly commit: boolean
  /** Legacy went through commitNexusStateChange: vibrate (navigator.vibrate(15)). */
  readonly haptic: boolean
  /** Legacy also cleared the checklist tracking highlight (조합 추적). */
  readonly clearHighlight: boolean
  /** Toast to show, if any. */
  readonly toast: Toast | null
}

/** Nothing happened. */
export const NO_OP: OpResult = Object.freeze({ commit: false, haptic: false, clearHighlight: false, toast: null })

/** Legacy debouncedUpdateAllPanels() without commitNexusStateChange (no haptic). */
export const UPDATED: OpResult = Object.freeze({ commit: true, haptic: false, clearHighlight: false, toast: null })

/** Legacy commitNexusStateChange({ clearHighlight }). */
export function committed(options: { clearHighlight?: boolean; toast?: Toast | null } = {}): OpResult {
  return { commit: true, haptic: true, clearHighlight: options.clearHighlight ?? false, toast: options.toast ?? null }
}

/** parseInt(value, 10) exactly as legacy calls it (the argument goes through String()). */
export function toInt(value: unknown): number {
  return parseInt(String(value), 10)
}
