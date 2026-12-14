/**
 * localStorage access shared with the legacy site (same origin, same keys, same formats).
 * Every read and write is guarded: storage can be full, disabled or blocked.
 */

export const STORAGE_KEYS = {
  /** Nexus selection and progress: JSON, see domain/persistence. */
  saveData: 'nexusSaveData',
  /** Favorite unit ids: sorted JSON array. */
  favorites: 'nexusFavorites',
  /** Font scale 0.8–2.0 as a float string; shared with the builder. */
  fontScale: 'nexusFontScaleV2',
  /** 'unitboard' | 'builder' (checklist is saved as unitboard). */
  lastMainView: 'nexusLastMainView',
  /** 'ko' | 'en'. */
  language: 'nexusLanguage',
  /** Hall of Fame owner token (64 hex chars). */
  hallOwner: 'nexus.hall.owner.v1',
  /** Verified player name. */
  hallPlayer: 'nexus.hall.player',
  /** Handle lookup JSON: {handle, player, checkedAt, proof, proofCheckedAt, nicknameHistory}. */
  hallHandleLookup: 'nexus.hall.handle-lookup.v1',
} as const

export type StorageKey = (typeof STORAGE_KEYS)[keyof typeof STORAGE_KEYS]

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    return null
  }
}

export function readStorage(key: string): string | null {
  try {
    return storage()?.getItem(key) ?? null
  } catch {
    return null
  }
}

/** Returns false when the write failed (quota, privacy mode). */
export function writeStorage(key: string, value: string): boolean {
  try {
    const target = storage()
    if (!target) return false
    target.setItem(key, value)
    return true
  } catch {
    return false
  }
}

export function removeStorage(key: string): void {
  try {
    storage()?.removeItem(key)
  } catch {
    /* ignore */
  }
}

/** Parses a JSON value; returns `fallback` when missing or malformed. */
export function readJson<T>(key: string, fallback: T): T {
  const raw = readStorage(key)
  if (raw === null) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

export interface StorageChange {
  /** null when another window cleared the whole storage. */
  key: string | null
  newValue: string | null
}

/**
 * Listens for changes made by other windows (the `storage` event never fires in the window
 * that wrote). `keys` = null listens to everything, including clear().
 */
export function subscribeStorage(keys: string | readonly string[] | null, listener: (change: StorageChange) => void): () => void {
  if (typeof window === 'undefined') return () => {}
  const wanted = keys === null ? null : new Set(typeof keys === 'string' ? [keys] : keys)
  const handler = (event: StorageEvent) => {
    if (event.storageArea && event.storageArea !== storage()) return
    if (wanted && event.key !== null && !wanted.has(event.key)) return
    listener({ key: event.key, newValue: event.newValue })
  }
  window.addEventListener('storage', handler)
  return () => window.removeEventListener('storage', handler)
}
