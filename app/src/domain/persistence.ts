/**
 * The persisted formats shared with the legacy site: `nexusSaveData` (loadNexusState,
 * sanitizeRuntimeState, getPersistedStatePayload) and `nexusFavorites` (pruneFavorites,
 * saveFavorites). Strings in, strings out; storage access is the store's job.
 */
import type { Catalog } from './catalog'
import { pruneRetained } from './progress'
import { cloneState, createEmptyState, toInt, type NexusContext, type NexusSnapshot, type NexusState } from './state'
import { isValidCartTab, normalizeSavedId, type UnitId } from './system'

interface EntryOptions {
  /** completed and retained keep their raw qty instead of the unit limit. */
  readonly keepCompletedQty?: boolean
}

/**
 * Writes one saved entry (legacy writeRuntimeStateEntry): the id goes through the rename
 * aliases, qty must parse to an int > 0, unknown ids are dropped; selections are clamped to
 * the unit limit. Restricted units are not filtered. Legacy also accepts cost-board atoms
 * that are not units for completed/retained; every such atom is a unit.
 */
function writeRuntimeStateEntry(cat: Catalog, map: Map<UnitId, number>, rawUid: unknown, rawQty: unknown, options: EntryOptions): boolean {
  const uid = normalizeSavedId(rawUid)
  const qty = toInt(rawQty)
  if (!Number.isFinite(qty) || qty <= 0) return false
  if (!cat.has(uid)) return false
  if (options.keepCompletedQty) map.set(uid, qty)
  else {
    const normalized = cat.normalizeUnitQty(uid, qty)
    if (normalized > 0) map.set(uid, normalized)
  }
  return true
}

const COMPLETED_OPTIONS: EntryOptions = { keepCompletedQty: true }
const SELECTION_OPTIONS: EntryOptions = {}

/**
 * Normalizes every map in place (legacy sanitizeRuntimeState, run by every save): entries are
 * rewritten in order through writeRuntimeStateEntry, retained is pruned, paused loses selected
 * ids, active and paused lose completed targets, and an invalid cart tab becomes 'active'.
 */
export function sanitizeRuntimeState(cat: Catalog, state: NexusState): void {
  const normalizeMap = (map: Map<UnitId, number>, options: EntryOptions) => {
    for (const [rawUid, rawQty] of [...map]) {
      map.delete(rawUid)
      writeRuntimeStateEntry(cat, map, rawUid, rawQty, options)
    }
  }
  normalizeMap(state.active, SELECTION_OPTIONS)
  normalizeMap(state.paused, SELECTION_OPTIONS)
  normalizeMap(state.completedTargets, SELECTION_OPTIONS)
  normalizeMap(state.completed, COMPLETED_OPTIONS)
  pruneRetained(state)
  state.active.forEach((_, uid) => state.paused.delete(uid))
  state.completedTargets.forEach((_, uid) => {
    state.active.delete(uid)
    state.paused.delete(uid)
  })
  if (!isValidCartTab(state.cartTab)) state.cartTab = 'active'
}

function hydrateSavedUnitMap(cat: Catalog, entries: unknown, map: Map<UnitId, number>, options: EntryOptions): void {
  if (!Array.isArray(entries)) return
  entries.forEach((entry: unknown) => {
    if (!Array.isArray(entry) || entry.length < 2) return
    writeRuntimeStateEntry(cat, map, entry[0], entry[1], options)
  })
}

/**
 * Reads `nexusSaveData` (legacy loadNexusState). `previous` is the state legacy keeps when it
 * returns early (missing value, or JSON that is not an object) and whose cartTab and
 * hideCompleted survive a parse error; it defaults to the empty boot state. Aliases merge,
 * quantities are clamped (completed and retained keep theirs until the first clamp), invalid
 * entries are dropped, presetUsed keeps only indices of the book, and anything that throws
 * (non-JSON input) clears the six maps.
 */
export function parseSaveData(ctx: NexusContext, raw: string | null | undefined, previous: NexusSnapshot = createEmptyState()): NexusState {
  const state = cloneState(previous)
  try {
    if (!raw) return state
    const data: unknown = JSON.parse(raw)
    if (!data || typeof data !== 'object') return state
    const saved = data as Record<string, unknown>

    for (const map of [state.active, state.paused, state.completed, state.retained, state.completedTargets]) map.clear()
    state.presetUsed.clear()

    hydrateSavedUnitMap(ctx.cat, saved.active, state.active, SELECTION_OPTIONS)
    hydrateSavedUnitMap(ctx.cat, saved.paused, state.paused, SELECTION_OPTIONS)
    hydrateSavedUnitMap(ctx.cat, saved.completed, state.completed, COMPLETED_OPTIONS)
    hydrateSavedUnitMap(ctx.cat, saved.selectionResetRetainedCompleted, state.retained, COMPLETED_OPTIONS)
    hydrateSavedUnitMap(ctx.cat, saved.completedTargets, state.completedTargets, SELECTION_OPTIONS)
    state.cartTab = isValidCartTab(saved.cartTab) ? saved.cartTab : 'active'
    if (Array.isArray(saved.presetUsed)) {
      saved.presetUsed.forEach((entry: unknown) => {
        if (!Array.isArray(entry) || entry.length < 2) return
        const idx = toInt(entry[0])
        if (Number.isInteger(idx) && ctx.presets.presets[idx]) state.presetUsed.set(idx, !!entry[1])
      })
    }
    state.hideCompleted = !!saved.hideCompleted
    sanitizeRuntimeState(ctx.cat, state)
  } catch {
    for (const map of [state.active, state.paused, state.completed, state.retained, state.completedTargets]) map.clear()
    state.presetUsed.clear()
  }
  return state
}

/**
 * The `nexusSaveData` string (legacy JSON.stringify(getPersistedStatePayload())). Serialize a
 * reconciled state: legacy sanitizes right before it saves, which reconcile() already did.
 */
export function serializeSaveData(state: NexusSnapshot): string {
  return JSON.stringify({
    active: [...state.active],
    paused: [...state.paused],
    completed: [...state.completed],
    selectionResetRetainedCompleted: [...state.retained],
    completedTargets: [...state.completedTargets],
    cartTab: state.cartTab,
    presetUsed: [...state.presetUsed],
    hideCompleted: state.hideCompleted,
  })
}

export interface ParsedFavorites {
  readonly favorites: Set<UnitId>
  /** Legacy rewrote the key at boot (an alias was merged or an id dropped). */
  readonly changed: boolean
}

/**
 * Reads `nexusFavorites` (legacy _favorites init + pruneFavorites): a JSON array of ids;
 * anything else is empty. Aliases are renamed, ids that are not units (or not strings) are
 * dropped, invisible units such as ares are kept. When `changed`, write serializeFavorites().
 */
export function parseFavorites(cat: Catalog, raw: string | null | undefined): ParsedFavorites {
  let saved: unknown
  try {
    saved = JSON.parse(raw || '[]')
  } catch {
    saved = []
  }
  const favorites = new Set<unknown>(Array.isArray(saved) ? saved : [])
  let changed = false
  for (const rawId of [...favorites]) {
    const id = normalizeSavedId(rawId)
    if (id !== rawId || !cat.has(id)) {
      favorites.delete(rawId)
      if (cat.has(id)) favorites.add(id)
      changed = true
    }
  }
  return { favorites: favorites as Set<UnitId>, changed }
}

/** The `nexusFavorites` string: ids sorted by code unit (legacy saveFavorites). */
export function serializeFavorites(favorites: ReadonlySet<UnitId>): string {
  return JSON.stringify([...favorites].sort())
}

/**
 * Toggles a favorite (legacy toggleFavorite; the store writes serializeFavorites at once, no
 * update pipeline). Returns the new set, or null for an unknown id.
 */
export function toggleFavorite(cat: Catalog, favorites: ReadonlySet<UnitId>, uid: UnitId): Set<UnitId> | null {
  if (!cat.has(uid)) return null
  const next = new Set(favorites)
  if (next.has(uid)) next.delete(uid)
  else next.add(uid)
  return next
}
