/**
 * The NEXUS client store: the published nexus state (legacy closure Maps) and favorites, the
 * typed actions that run the domain operations, cross-window sync and memoized derived data.
 * It implements the store loop of domain/README.md:
 *
 *   boot      favorites (rewritten when pruned) → parseSaveData → reconcile → write once
 *   action    clone → op → reconcile if commit → publish → write if commit and changed
 *             → vibrate (haptic) → clear the tracking highlight → toast
 *
 * Windows: 'main' persists; 'readonly' (/popout/materials, legacy standalone 'nexus') never
 * writes and re-parses nexusSaveData when another window writes it.
 *
 * Deliberate additions to legacy (see README.md):
 * - A main window also adopts nexusSaveData and nexusFavorites written by another window
 *   (legacy main windows ignored them), without writing back, so a legacy tab and an app tab
 *   do not overwrite each other with stale state.
 * - Published Maps are structurally shared: a Map whose entries did not change keeps its
 *   identity, so selectors memoized by identity stay cheap and hooks do not re-render.
 */
import { createStore, useSelector, type Store } from '@tanstack/react-store'
import { createContext, createElement, useContext, type ReactNode } from 'react'
import type { Catalog, Unit } from '~/domain/catalog'
import { createNexusContext } from '~/domain/context'
import { getCatalog } from '~/domain/data'
import { buildCartEssenceSummary, type CartEssenceSummaryView } from '~/domain/essence'
import { buildMaterialsBoard, type MaterialsBoardView } from '~/domain/materials'
import { parseFavorites, parseSaveData, serializeFavorites, serializeSaveData, toggleFavorite } from '~/domain/persistence'
import { DEFAULT_PRESET_GROUP, getPresetBook, runPreset, type Preset, type PresetResult } from '~/domain/presets'
import {
  completeGroup,
  completeUnit,
  resetGroupCompleted,
  type CompleteResult,
  type GroupResult,
  type RestoreLevels,
} from '~/domain/progress'
import { reconcile } from '~/domain/reconcile'
import { calculateBoardRequirements, type BoardRequirements } from '~/domain/requirements'
import { processCommand, type CommandResult } from '~/domain/search'
import {
  FAVORITES_COLLECTION,
  clearCartItems,
  discardActiveCartUnit,
  discardCompletedCartUnit,
  discardPausedCartUnit,
  getCartMap,
  getCartUnits,
  getSelectAllItems,
  getUnitboardDisplayItems,
  pauseAllActiveUnits,
  pauseCartUnit,
  resetAll,
  resetUnitboard,
  restoreAllCompletedUnits,
  restoreAllPausedUnits,
  restorePausedUnit,
  restoreUnit,
  setUnitQty,
  smartChange,
  switchCartTab,
  toggleHideCompleted,
  toggleSelectAllTab,
  toggleUnitSelection,
} from '~/domain/selection'
import {
  UPDATED,
  cloneState,
  createEmptyState,
  type NexusContext,
  type NexusSnapshot,
  type NexusState,
  type OpResult,
  type Toast,
  type TranslateText,
} from '~/domain/state'
import { APP_INTERNAL, VOID_RAY_ID, type CartTab, type NexusView, type UnitId } from '~/domain/system'
import { getDictionaryTranslator } from '~/i18n/data-text'
import { languageStore, type LanguageState } from '~/i18n/language'
import { showToast } from '~/ui/toast'
import { STORAGE_KEYS, readStorage, subscribeStorage, writeStorage, type StorageChange } from './storage'
import { clearTracking, detectWindowMode, uiStore, type UiState, type UiStore, type WindowMode } from './ui'

// ---------------------------------------------------------------------------------------------
// Dependencies

/** localStorage as the store sees it; tests pass an in-memory one (see ./test-support). */
export interface StorageAdapter {
  read(key: string): string | null
  /** False when the write failed (quota, privacy mode). */
  write(key: string, value: string): boolean
  /** Changes made by other windows; key null = storage cleared. Returns the unsubscribe. */
  subscribe(keys: readonly string[], listener: (change: StorageChange) => void): () => void
}

export const browserStorage: StorageAdapter = { read: readStorage, write: writeStorage, subscribe: subscribeStorage }

/** What the UI does after an operation, per its OpResult. */
export interface NexusEffects {
  /** Legacy triggerHaptic: navigator.vibrate?.(15). */
  vibrate(): void
  /** Legacy toggleHighlight(null). */
  clearHighlight(): void
  /** The op's toast; `translate` is set while English is displayed (legacy i18n rewrote the toast text). */
  toast(toast: Toast, translate: TranslateText | undefined): void
}

/** Something with get() and subscribe(), like a TanStack store. */
export type Source<T> = Pick<Store<T>, 'get' | 'subscribe'>

export interface NexusStoreOptions {
  readonly catalog: Catalog
  /** Default 'main'. */
  readonly mode?: WindowMode
  /** Default: window.localStorage (guarded). */
  readonly storage?: StorageAdapter
  /** nexusView, tracking, materialsExpanded, presetTab. Default: the app's uiStore. */
  readonly ui?: UiStore
  /** The display language, for English search keys and toasts. Default: the app's languageStore. */
  readonly language?: Source<LanguageState>
  readonly effects?: Partial<NexusEffects>
}

// ---------------------------------------------------------------------------------------------
// State

export interface NexusStoreState {
  /** The published nexus state: reconciled after every commit. Never mutate its Maps. */
  readonly snapshot: NexusSnapshot
  /** 즐겨찾기 (legacy _favorites). */
  readonly favorites: ReadonlySet<UnitId>
}

/** runCommand's result. `switchToUnitboard` is legacy's condition: matched and the nexus view is not the unit board. */
export type CommandOutcome = CommandResult

/** runPreset's result, with the command's input and view duties lifted to the top. */
export interface PresetOutcome extends PresetResult {
  /** Empty the search input (any preset that ran, as legacy processCommand does). */
  readonly clearInput: boolean
  /** Switch to the unit board (something matched while the nexus view was the checklist). */
  readonly switchToUnitboard: boolean
}

/** One typed function per domain operation. Each returns the op result the UI acts on. */
export interface NexusActions {
  /** Card click / Enter / Space (legacy toggleUnitSelection(uid, 1)). */
  toggleUnit(uid: UnitId): OpResult
  /** Absolute qty (legacy setUnitQty). */
  setQty(uid: UnitId, value: number | string): OpResult
  /** One stepper tick of `step` = smartChangeStep(delta, tick, shift); the hold controller calls it. */
  smartChange(uid: UnitId, step: number): OpResult
  /** 전체 선택 / 전체 선택 해제 for a category key or FAVORITES_COLLECTION (uses the current favorites). */
  selectAllTab(key: string): OpResult
  /** 선택 초기화. */
  resetUnitboard(): OpResult & { readonly count: number }
  /** 전체 초기화, after the UI's 2 s pending (interaction.ts createResetAll). */
  resetAll(): OpResult
  pauseCartUnit(uid: UnitId): OpResult
  discardActiveCartUnit(uid: UnitId): OpResult
  discardPausedCartUnit(uid: UnitId): OpResult
  discardCompletedCartUnit(uid: UnitId): OpResult
  restoreUnit(uid: UnitId): OpResult
  restorePausedUnit(uid: UnitId): OpResult
  pauseAllActiveUnits(): OpResult
  restoreAllPausedUnits(): OpResult
  restoreAllCompletedUnits(): OpResult
  /** 전체 제거 on the current cart tab. */
  clearCartItems(): OpResult
  /** Published but not saved: legacy saves the tab with the next committed change. */
  switchCartTab(tab: CartTab | string): OpResult
  toggleHideCompleted(): OpResult
  /** +1 / +10 (amount) or 완료 (no amount); the UI keeps the 300 ms lock (interaction.ts). */
  completeUnit(uid: UnitId, amount?: number): CompleteResult
  /** The confirmed second click of a group's 완료 (interaction.ts createGroupConfirm). */
  completeGroup(level: number, restoreLevels: RestoreLevels): GroupResult
  /** A group's 복구; the UI also drops a pending group confirmation. */
  resetGroupCompleted(level: number, restoreLevels: RestoreLevels): GroupResult
  /** The search box command. */
  runCommand(value: string): CommandOutcome
  runPreset(idx: number): PresetOutcome
  /** Returns whether the unit is now a favorite, or null for an unknown id. Writes at once. */
  toggleFavorite(uid: UnitId): boolean | null
}

// ---------------------------------------------------------------------------------------------
// Derived data

export interface PresetButtonView {
  /** Index in the preset book: the persisted preset id and runPreset's argument. */
  readonly idx: number
  /** Korean label (translate at display). */
  readonly label: string
  /** The '통합 N종' preset (legacy class preset-is-combined). */
  readonly combined: boolean
  /** Already in the cart: the button is disabled (legacy .gohaeng-used). */
  readonly used: boolean
}

export interface PresetGroupView {
  /** Group name (DEFAULT_PRESET_GROUP or FINAL_GOAL_PRESET_GROUP). */
  readonly name: string
  /** Tab text: the name without ' 프리셋'. */
  readonly label: string
  /** The shown tab (ui presetTab, falling back to the first group as legacy does). */
  readonly active: boolean
  readonly presets: readonly PresetButtonView[]
}

export interface FavoritesTabView {
  /** Visible favorites (legacy #favoritesCount). */
  readonly count: number
  /** One of them is selected (legacy .has-active on the tab). */
  readonly hasActive: boolean
}

/** Memoized derived data. Same inputs (by identity) give the same object. */
export interface NexusSelectors {
  /** calculateBoardRequirements of the published state. Never mutate. */
  requirements(snapshot: NexusSnapshot): BoardRequirements
  /** The 필요 재료 board: core view, or full-materials view when `expanded`. */
  materialsBoard(snapshot: NexusSnapshot, expanded: boolean): MaterialsBoardView
  /** Units of a cart tab in display order (default: the current tab). */
  cartUnits(snapshot: NexusSnapshot, tab?: CartTab): readonly Unit[]
  /** 정수 합계 over the current cart tab. */
  cartEssence(snapshot: NexusSnapshot): CartEssenceSummaryView
  /** Preset tabs and buttons; `presetTab` is ui presetTab. */
  presetGroups(snapshot: NexusSnapshot, presetTab: string): readonly PresetGroupView[]
  /** Cards of a category key or FAVORITES_COLLECTION, in display order. */
  unitboardItems(key: string, favorites: ReadonlySet<UnitId>): readonly Unit[]
  /** Selected units per category (legacy #categoryCount-N; only categories with ≥ 1). */
  categoryCounts(snapshot: NexusSnapshot): ReadonlyMap<string, number>
  /** Every selectable unit of the tab is selected: the button reads 전체 선택 해제. */
  tabAllSelected(snapshot: NexusSnapshot, key: string, favorites: ReadonlySet<UnitId>): boolean
  favoritesTab(snapshot: NexusSnapshot, favorites: ReadonlySet<UnitId>): FavoritesTabView
}

export interface NexusStore {
  readonly mode: WindowMode
  readonly catalog: Catalog
  /** The published state; subscribe with useSelector or the hooks below. */
  readonly store: Source<NexusStoreState>
  readonly ui: UiStore
  readonly language: Source<LanguageState>
  readonly actions: NexusActions
  readonly select: NexusSelectors
  getSnapshot(): NexusSnapshot
  getFavorites(): ReadonlySet<UnitId>
  /** The context of the current nexus view and language (stable identity per pair). */
  getContext(): NexusContext
  contextFor(view: NexusView, translate: TranslateText | undefined): NexusContext
  /** Runs the update pipeline without an operation (legacy debouncedUpdateAllPanels()). */
  refresh(): void
  /** The last nexusSaveData this window wrote or adopted (null: write on the next commit). */
  lastWritten(): string | null
  /** Stops listening to storage and UI changes. */
  dispose(): void
}

// ---------------------------------------------------------------------------------------------
// Helpers

/**
 * The unit-name translation of the display language: undefined in Korean (legacy unitSearchKeys).
 * The translator is shared with data-text (one per dictionary), so search keys memoized by
 * function identity survive store re-creation.
 */
export function translatorFor(state: LanguageState): TranslateText | undefined {
  if (state.lang !== 'en' || !state.dictionary) return undefined
  return getDictionaryTranslator(state.dictionary)
}

function sameMap<K, V>(a: ReadonlyMap<K, V>, b: ReadonlyMap<K, V>): boolean {
  if (a === b) return true
  if (a.size !== b.size) return false
  // Order matters: it is persisted.
  const left = a.entries()
  for (const [key, value] of b) {
    const next = left.next().value as [K, V]
    if (!Object.is(next[0], key) || !Object.is(next[1], value)) return false
  }
  return true
}

function sameSet<T>(a: ReadonlySet<T>, b: ReadonlySet<T>): boolean {
  if (a === b) return true
  if (a.size !== b.size) return false
  for (const value of b) if (!a.has(value)) return false
  return true
}

/** Keeps the previous Map (or the whole snapshot) when nothing in it changed. */
function share(prev: NexusSnapshot, next: NexusSnapshot): NexusSnapshot {
  const shared: NexusSnapshot = {
    active: sameMap(prev.active, next.active) ? prev.active : next.active,
    paused: sameMap(prev.paused, next.paused) ? prev.paused : next.paused,
    completed: sameMap(prev.completed, next.completed) ? prev.completed : next.completed,
    completedTargets: sameMap(prev.completedTargets, next.completedTargets) ? prev.completedTargets : next.completedTargets,
    retained: sameMap(prev.retained, next.retained) ? prev.retained : next.retained,
    presetUsed: sameMap(prev.presetUsed, next.presetUsed) ? prev.presetUsed : next.presetUsed,
    cartTab: next.cartTab,
    hideCompleted: next.hideCompleted,
  }
  const unchanged = (Object.keys(shared) as (keyof NexusSnapshot)[]).every((key) => shared[key] === prev[key])
  return unchanged ? prev : Object.freeze(shared)
}

function weakMemo<K extends object, V>(compute: (key: K) => V): (key: K) => V {
  const cache = new WeakMap<K, V>()
  return (key) => {
    if (cache.has(key)) return cache.get(key)!
    const value = compute(key)
    cache.set(key, value)
    return value
  }
}

function weakMemo2<K1 extends object, K2 extends object, V>(compute: (a: K1, b: K2) => V): (a: K1, b: K2) => V {
  const cache = new WeakMap<K1, WeakMap<K2, V>>()
  return (a, b) => {
    let inner = cache.get(a)
    if (!inner) cache.set(a, (inner = new WeakMap()))
    if (inner.has(b)) return inner.get(b)!
    const value = compute(a, b)
    inner.set(b, value)
    return value
  }
}

function defaultVibrate(): void {
  try {
    globalThis.navigator?.vibrate?.(APP_INTERNAL.hapticDuration)
  } catch {
    /* unsupported */
  }
}

const presetTabLabel = (group: string) => group.replace(/ 프리셋$/, '')

// ---------------------------------------------------------------------------------------------
// The store

export function createNexusStore(options: NexusStoreOptions): NexusStore {
  const { catalog } = options
  const mode: WindowMode = options.mode ?? 'main'
  const persists = mode === 'main'
  const storage = options.storage ?? browserStorage
  const ui = options.ui ?? uiStore
  const language = options.language ?? languageStore
  const effects: NexusEffects = {
    vibrate: defaultVibrate,
    clearHighlight: () => clearTracking(ui),
    toast: (toast, translate) => showToast(translate ? translate(toast.message) : toast.message, toast.type),
    ...options.effects,
  }

  // Context: one per (view, translate) so domain memos keyed by function identity hold.
  const contexts = new Map<NexusView, Map<TranslateText | undefined, NexusContext>>()
  const contextFor = (view: NexusView, translate: TranslateText | undefined): NexusContext => {
    let byLanguage = contexts.get(view)
    if (!byLanguage) contexts.set(view, (byLanguage = new Map()))
    let ctx = byLanguage.get(translate)
    if (!ctx) byLanguage.set(translate, (ctx = createNexusContext(catalog, { view, ...(translate ? { translate } : {}) })))
    return ctx
  }
  const getContext = () => contextFor(ui.get().nexusView, translatorFor(language.get()))

  // Boot (legacy startNexusApp: pruneFavorites, then loadNexusState, then the first update).
  let lastWritten: string | null = null
  const bootFavorites = parseFavorites(catalog, storage.read(STORAGE_KEYS.favorites))
  if (persists && bootFavorites.changed) storage.write(STORAGE_KEYS.favorites, serializeFavorites(bootFavorites.favorites))
  const bootCtx = getContext()
  const bootState = parseSaveData(bootCtx, storage.read(STORAGE_KEYS.saveData))
  reconcile(bootCtx, bootState)
  const state = createStore<NexusStoreState>({ snapshot: Object.freeze(bootState), favorites: bootFavorites.favorites })
  if (persists) {
    // Legacy starts with lastSavedPayload = '', so the first update always writes.
    const payload = serializeSaveData(bootState)
    if (storage.write(STORAGE_KEYS.saveData, payload)) lastWritten = payload
  }

  const publish = (next: NexusSnapshot, favorites: ReadonlySet<UnitId> = state.get().favorites): void => {
    const prev = state.get()
    const snapshot = share(prev.snapshot, next)
    const favs = sameSet(prev.favorites, favorites) ? prev.favorites : favorites
    if (snapshot !== prev.snapshot || favs !== prev.favorites) state.setState(() => ({ snapshot, favorites: favs }))
  }

  // Legacy saveNexusState: only in a main window, only when the string changed.
  const persist = (): void => {
    if (!persists) return
    const payload = serializeSaveData(state.get().snapshot)
    if (payload === lastWritten) return
    if (storage.write(STORAGE_KEYS.saveData, payload)) lastWritten = payload
  }

  let applying = 0
  const apply = <R extends OpResult>(op: (ctx: NexusContext, draft: NexusState) => R): R => {
    applying++
    try {
      const ctx = getContext()
      const draft = cloneState(state.get().snapshot)
      const result = op(ctx, draft)
      if (result.commit) reconcile(ctx, draft)
      publish(draft)
      if (result.commit) persist()
      if (result.haptic) effects.vibrate()
      if (result.clearHighlight) effects.clearHighlight()
      if (result.toast) effects.toast(result.toast, ctx.translate)
      return result
    } finally {
      applying--
    }
  }

  const refresh = (): void => {
    apply(() => UPDATED)
  }

  // Another window wrote: adopt it (re-parse onto the current state, reconcile) and remember it
  // as written, so the same string is not echoed back.
  const unsubscribeStorage = storage.subscribe([STORAGE_KEYS.saveData, STORAGE_KEYS.favorites], (change) => {
    if (change.key === null) {
      // storage.clear() elsewhere: keep the state; a main window rewrites it on its next commit.
      if (persists) lastWritten = null
      return
    }
    if (change.key === STORAGE_KEYS.saveData) {
      const ctx = getContext()
      const next = parseSaveData(ctx, change.newValue, state.get().snapshot)
      reconcile(ctx, next)
      publish(next)
      if (persists) lastWritten = change.newValue
    } else if (change.key === STORAGE_KEYS.favorites) {
      publish(state.get().snapshot, parseFavorites(catalog, change.newValue).favorites)
    }
  })

  // Legacy toggleHighlight runs the update pipeline, which also saves a pending cart tab. An
  // operation's own clearHighlight lands in the same frame as its update: one pipeline run.
  let tracking = ui.get().tracking
  const uiSubscription = persists
    ? ui.subscribe((next: UiState) => {
        if (next.tracking === tracking) return
        tracking = next.tracking
        if (!applying) refresh()
      })
    : null

  const withViewDuties = <R extends CommandResult>(ctx: NexusContext, result: R): R => ({
    ...result,
    switchToUnitboard: result.switchToUnitboard && ctx.view !== 'unitboard',
  })

  const actions: NexusActions = {
    toggleUnit: (uid) => apply((ctx, s) => toggleUnitSelection(ctx, s, uid, 1)),
    setQty: (uid, value) => apply((ctx, s) => setUnitQty(ctx, s, uid, value)),
    smartChange: (uid, step) => apply((ctx, s) => smartChange(ctx, s, uid, step)),
    selectAllTab: (key) => apply((ctx, s) => toggleSelectAllTab(ctx, s, key, state.get().favorites)),
    resetUnitboard: () => apply(resetUnitboard),
    resetAll: () => apply(resetAll),
    pauseCartUnit: (uid) => apply((ctx, s) => pauseCartUnit(ctx, s, uid)),
    discardActiveCartUnit: (uid) => apply((ctx, s) => discardActiveCartUnit(ctx, s, uid)),
    discardPausedCartUnit: (uid) => apply((ctx, s) => discardPausedCartUnit(ctx, s, uid)),
    discardCompletedCartUnit: (uid) => apply((ctx, s) => discardCompletedCartUnit(ctx, s, uid)),
    restoreUnit: (uid) => apply((ctx, s) => restoreUnit(ctx, s, uid)),
    restorePausedUnit: (uid) => apply((ctx, s) => restorePausedUnit(ctx, s, uid)),
    pauseAllActiveUnits: () => apply(pauseAllActiveUnits),
    restoreAllPausedUnits: () => apply(restoreAllPausedUnits),
    restoreAllCompletedUnits: () => apply(restoreAllCompletedUnits),
    clearCartItems: () => apply(clearCartItems),
    switchCartTab: (tab) => apply((_ctx, s) => switchCartTab(s, tab)),
    toggleHideCompleted: () => apply((_ctx, s) => toggleHideCompleted(s)),
    completeUnit: (uid, amount) => apply((ctx, s) => completeUnit(ctx, s, uid, amount)),
    completeGroup: (level, restoreLevels) => apply((ctx, s) => completeGroup(ctx, s, level, restoreLevels)),
    resetGroupCompleted: (level, restoreLevels) => apply((ctx, s) => resetGroupCompleted(ctx, s, level, restoreLevels)),
    runCommand: (value) => apply((ctx, s) => withViewDuties(ctx, processCommand(ctx, s, value))),
    runPreset: (idx) =>
      apply((ctx, s): PresetOutcome => {
        const result = runPreset(ctx, s, idx)
        const command = result.command ? withViewDuties(ctx, result.command) : null
        return { ...result, command, clearInput: command?.clearInput ?? false, switchToUnitboard: command?.switchToUnitboard ?? false }
      }),
    toggleFavorite: (uid) => {
      const next = toggleFavorite(catalog, state.get().favorites, uid)
      if (!next) return null
      publish(state.get().snapshot, next)
      // Legacy saveFavorites: written at once on every toggle, outside the update pipeline.
      if (persists) storage.write(STORAGE_KEYS.favorites, serializeFavorites(next))
      effects.vibrate()
      return next.has(uid)
    },
  }

  const requirements = weakMemo2((active: ReadonlyMap<UnitId, number>, completed: ReadonlyMap<UnitId, number>) =>
    calculateBoardRequirements(catalog, active, completed),
  )
  const boards = [false, true].map((expanded) =>
    weakMemo2((active: ReadonlyMap<UnitId, number>, completed: ReadonlyMap<UnitId, number>) =>
      buildMaterialsBoard(catalog, {
        active,
        completed,
        expanded,
        voidRayRequired: requirements(active, completed).reqMap.get(VOID_RAY_ID) || 0,
      }),
    ),
  )
  // getCartUnits and the essence summary only read the tab's map: key them by that Map.
  const cartUnitsOf = weakMemo((map: ReadonlyMap<UnitId, number>) => getCartUnits(catalog, { ...createEmptyState(), active: map }, 'active'))
  const essenceOf = weakMemo((map: ReadonlyMap<UnitId, number>) =>
    buildCartEssenceSummary(catalog, { cartTab: 'active', active: map, paused: map, completedTargets: map }),
  )
  const presetCache = new WeakMap<ReadonlyMap<number, boolean>, Map<string, readonly PresetGroupView[]>>()
  const categoryItems = new Map<string, readonly Unit[]>()
  const favoriteItems = weakMemo((favorites: ReadonlySet<UnitId>) => getUnitboardDisplayItems(catalog, FAVORITES_COLLECTION, favorites))
  const selectAllCategory = new Map<string, readonly Unit[]>()
  const selectAllFavorites = weakMemo((favorites: ReadonlySet<UnitId>) => getSelectAllItems(catalog, FAVORITES_COLLECTION, favorites))
  const categoryCounts = weakMemo((active: ReadonlyMap<UnitId, number>) => {
    const counts = new Map<string, number>()
    active.forEach((qty, uid) => {
      const category = catalog.get(uid)?.category
      if (category && qty > 0) counts.set(category, (counts.get(category) || 0) + 1)
    })
    return counts as ReadonlyMap<string, number>
  })
  const favoritesTab = weakMemo2((active: ReadonlyMap<UnitId, number>, favorites: ReadonlySet<UnitId>): FavoritesTabView => {
    const items = favoriteItems(favorites)
    return { count: items.length, hasActive: items.some((unit) => active.has(unit.id)) }
  })
  const unitboardItems = (key: string, favorites: ReadonlySet<UnitId>): readonly Unit[] => {
    if (key === FAVORITES_COLLECTION) return favoriteItems(favorites)
    let items = categoryItems.get(key)
    if (!items) categoryItems.set(key, (items = getUnitboardDisplayItems(catalog, key)))
    return items
  }
  const selectAllItems = (key: string, favorites: ReadonlySet<UnitId>): readonly Unit[] => {
    if (key === FAVORITES_COLLECTION) return selectAllFavorites(favorites)
    let items = selectAllCategory.get(key)
    if (!items) selectAllCategory.set(key, (items = getSelectAllItems(catalog, key)))
    return items
  }

  const select: NexusSelectors = {
    requirements: (snapshot) => requirements(snapshot.active, snapshot.completed),
    materialsBoard: (snapshot, expanded) => boards[expanded ? 1 : 0]!(snapshot.active, snapshot.completed),
    cartUnits: (snapshot, tab = snapshot.cartTab) => cartUnitsOf(getCartMap(snapshot, tab)),
    cartEssence: (snapshot) => essenceOf(getCartMap(snapshot)),
    presetGroups: (snapshot, presetTab) => {
      let byTab = presetCache.get(snapshot.presetUsed)
      if (!byTab) presetCache.set(snapshot.presetUsed, (byTab = new Map()))
      let groups = byTab.get(presetTab)
      if (!groups) {
        const book = getPresetBook(catalog)
        const names = [...new Set(book.presets.map((preset) => preset.group || DEFAULT_PRESET_GROUP))]
        const shown = names.includes(presetTab) ? presetTab : names[0]
        const button = (preset: Preset, idx: number): PresetButtonView => ({
          idx,
          label: preset.label,
          combined: !!preset.combined,
          used: !!snapshot.presetUsed.get(idx),
        })
        groups = names.map((name) => ({
          name,
          label: presetTabLabel(name),
          active: name === shown,
          presets: book.presets.flatMap((preset, idx) => ((preset.group || DEFAULT_PRESET_GROUP) === name ? [button(preset, idx)] : [])),
        }))
        byTab.set(presetTab, groups)
      }
      return groups
    },
    unitboardItems,
    categoryCounts: (snapshot) => categoryCounts(snapshot.active),
    tabAllSelected: (snapshot, key, favorites) => {
      const items = selectAllItems(key, favorites)
      return items.length > 0 && items.every((unit) => snapshot.active.has(unit.id))
    },
    favoritesTab: (snapshot, favorites) => favoritesTab(snapshot.active, favorites),
  }

  return {
    mode,
    catalog,
    store: state,
    ui,
    language,
    actions,
    select,
    getSnapshot: () => state.get().snapshot,
    getFavorites: () => state.get().favorites,
    getContext,
    contextFor,
    refresh,
    lastWritten: () => lastWritten,
    dispose: () => {
      unsubscribeStorage()
      uiSubscription?.unsubscribe()
    },
  }
}

// ---------------------------------------------------------------------------------------------
// The app's store

let appStore: NexusStore | null = null

/**
 * The app's store, created on first use in the mode of this window (detectWindowMode: a
 * /popout/ path is read-only). Create it after the language is ready (AppRoot's boot screen
 * waits for that), so English search keys are right from the first preset sync.
 */
export function getNexusStore(): NexusStore {
  return (appStore ??= createNexusStore({ catalog: getCatalog(), mode: detectWindowMode() }))
}

/** Creates the app's store in an explicit mode. Call before anything else uses it. */
export function initNexusStore(mode: WindowMode): NexusStore {
  if (appStore && appStore.mode !== mode) throw new Error(`nexus store already started in ${appStore.mode} mode`)
  return (appStore ??= createNexusStore({ catalog: getCatalog(), mode }))
}

function bound<K extends keyof NexusActions>(key: K): NexusActions[K] {
  return ((...args: unknown[]) => (getNexusStore().actions[key] as (...a: unknown[]) => unknown)(...args)) as NexusActions[K]
}

/** The app store's actions, for event handlers outside React or without the hook. */
export const nexusActions: NexusActions = {
  toggleUnit: bound('toggleUnit'),
  setQty: bound('setQty'),
  smartChange: bound('smartChange'),
  selectAllTab: bound('selectAllTab'),
  resetUnitboard: bound('resetUnitboard'),
  resetAll: bound('resetAll'),
  pauseCartUnit: bound('pauseCartUnit'),
  discardActiveCartUnit: bound('discardActiveCartUnit'),
  discardPausedCartUnit: bound('discardPausedCartUnit'),
  discardCompletedCartUnit: bound('discardCompletedCartUnit'),
  restoreUnit: bound('restoreUnit'),
  restorePausedUnit: bound('restorePausedUnit'),
  pauseAllActiveUnits: bound('pauseAllActiveUnits'),
  restoreAllPausedUnits: bound('restoreAllPausedUnits'),
  restoreAllCompletedUnits: bound('restoreAllCompletedUnits'),
  clearCartItems: bound('clearCartItems'),
  switchCartTab: bound('switchCartTab'),
  toggleHideCompleted: bound('toggleHideCompleted'),
  completeUnit: bound('completeUnit'),
  completeGroup: bound('completeGroup'),
  resetGroupCompleted: bound('resetGroupCompleted'),
  runCommand: bound('runCommand'),
  runPreset: bound('runPreset'),
  toggleFavorite: bound('toggleFavorite'),
}

// ---------------------------------------------------------------------------------------------
// React

const NexusStoreContext = createContext<NexusStore | null>(null)

/** Supplies a store to the hooks below (tests, stories); without it they use the app's store. */
export function NexusStoreProvider({ store, children }: { store: NexusStore; children?: ReactNode }) {
  return createElement(NexusStoreContext.Provider, { value: store }, children)
}

export function useNexusStore(): NexusStore {
  return useContext(NexusStoreContext) ?? getNexusStore()
}

/** Actions of the store in context (stable object). */
export function useNexusActions(): NexusActions {
  return useNexusStore().actions
}

/**
 * Selects from the published snapshot; re-renders only when the selection changes (`===`
 * unless `compare` is given). Return primitives or memoized objects.
 */
export function useNexusSnapshot<T>(selector: (snapshot: NexusSnapshot) => T, compare?: (a: T, b: T) => boolean): T {
  const store = useNexusStore()
  return useSelector(store.store, (state) => selector(state.snapshot), compare ? { compare } : undefined)
}

export function useFavorites(): ReadonlySet<UnitId> {
  return useSelector(useNexusStore().store, (state) => state.favorites)
}

export function useIsFavorite(uid: UnitId): boolean {
  return useSelector(useNexusStore().store, (state) => state.favorites.has(uid))
}

/** Selected qty of a unit, 0 when not selected (card stepper value, card .active). */
export function useUnitQty(uid: UnitId): number {
  return useNexusSnapshot((snapshot) => snapshot.active.get(uid) || 0)
}

export function useCartTab(): CartTab {
  return useNexusSnapshot((snapshot) => snapshot.cartTab)
}

export function useHideCompleted(): boolean {
  return useNexusSnapshot((snapshot) => snapshot.hideCompleted)
}

/** The context of the current nexus view and language, for domain queries in the UI. */
export function useNexusContext(): NexusContext {
  const store = useNexusStore()
  const view = useSelector(store.ui, (state) => state.nexusView)
  const translate = useSelector(store.language, translatorFor)
  return store.contextFor(view, translate)
}

export function useRequirements(): BoardRequirements {
  const store = useNexusStore()
  return useSelector(store.store, (state) => store.select.requirements(state.snapshot))
}

/** The 필요 재료 board in the mode of ui materialsExpanded (toggleMaterialsExpanded switches it). */
export function useMaterialsBoard(): MaterialsBoardView {
  const store = useNexusStore()
  const expanded = useSelector(store.ui, (state) => state.materialsExpanded)
  return useSelector(store.store, (state) => store.select.materialsBoard(state.snapshot, expanded))
}

/** Units of a cart tab (default: the current one) in display order. */
export function useCartUnits(tab?: CartTab): readonly Unit[] {
  const store = useNexusStore()
  return useSelector(store.store, (state) => store.select.cartUnits(state.snapshot, tab))
}

/** Qty of a unit on a cart tab (the cart row stepper value). */
export function useCartQty(uid: UnitId, tab?: CartTab): number {
  return useNexusSnapshot((snapshot) => getCartMap(snapshot, tab ?? snapshot.cartTab).get(uid) || 0)
}

export function useCartEssenceSummary(): CartEssenceSummaryView {
  const store = useNexusStore()
  return useSelector(store.store, (state) => store.select.cartEssence(state.snapshot))
}

export function usePresetGroups(): readonly PresetGroupView[] {
  const store = useNexusStore()
  const tab = useSelector(store.ui, (state) => state.presetTab)
  return useSelector(store.store, (state) => store.select.presetGroups(state.snapshot, tab))
}

/** Cards of a category key or FAVORITES_COLLECTION in display order. */
export function useUnitboardItems(key: string): readonly Unit[] {
  const store = useNexusStore()
  return useSelector(store.store, (state) => store.select.unitboardItems(key, state.favorites))
}

export function useCategoryCounts(): ReadonlyMap<string, number> {
  const store = useNexusStore()
  return useSelector(store.store, (state) => store.select.categoryCounts(state.snapshot))
}

export function useTabAllSelected(key: string): boolean {
  const store = useNexusStore()
  return useSelector(store.store, (state) => store.select.tabAllSelected(state.snapshot, key, state.favorites))
}

export function useFavoritesTab(): FavoritesTabView {
  const store = useNexusStore()
  return useSelector(store.store, (state) => store.select.favoritesTab(state.snapshot, state.favorites))
}
