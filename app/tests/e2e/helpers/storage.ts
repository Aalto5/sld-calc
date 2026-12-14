/**
 * localStorage seeding, snapshots and the legacy storage formats.
 *
 * Both apps read the same keys on the same origin, so a parity test seeds the same values into
 * two browser contexts and compares what each app shows. Seeding goes through an init script
 * that runs before any page script; a cookie guard makes it run once per context, so a reload
 * keeps what the app wrote unless the test asks for a reseed.
 */
import type { BrowserContext, Page } from '@playwright/test'

/** Keys shared by the legacy site and the new app (src/state/storage.ts mirrors them). */
export const NEXUS_KEYS = {
  /** Selection and progress (legacy JSON, see SaveData). */
  saveData: 'nexusSaveData',
  /** Favorite unit ids: JSON array, sorted. */
  favorites: 'nexusFavorites',
  /** Font scale 0.8–2.0 as a float string ("1.2"). */
  fontScale: 'nexusFontScaleV2',
  /** 'unitboard' | 'builder' (the checklist is saved as unitboard). */
  lastMainView: 'nexusLastMainView',
  /** 'ko' | 'en'. */
  language: 'nexusLanguage',
} as const

/**
 * A value to seed: strings are stored as they are, numbers and booleans with String(),
 * arrays and objects as JSON, and null removes the key. undefined entries are skipped.
 */
export type StorageValue = string | number | boolean | null | readonly unknown[] | { readonly [key: string]: unknown }
export type StorageSeed = Readonly<Record<string, StorageValue | undefined>>

/** The seed as [key, stored string | null to remove] pairs, in insertion order. */
export function encodeSeed(seed: StorageSeed): [string, string | null][] {
  const entries: [string, string | null][] = []
  for (const [key, value] of Object.entries(seed)) {
    if (value === undefined) continue
    if (value === null) entries.push([key, null])
    else if (typeof value === 'string') entries.push([key, value])
    else if (typeof value === 'number' || typeof value === 'boolean') entries.push([key, String(value)])
    else entries.push([key, JSON.stringify(value)])
  }
  return entries
}

/**
 * - `once`: the first document of the context gets the seed; later loads, reloads and pop-ups
 *   keep whatever the apps wrote (default). `rearm()` makes the next load seed again.
 * - `every-load`: every top-level document load in the context reseeds (reload included).
 *   Iframes and pop-ups never reseed, so they cannot overwrite the main window's writes.
 */
export type SeedMode = 'once' | 'every-load'

export interface SeedOptions {
  mode?: SeedMode
  /** Clear localStorage before writing the seed. Default false (only the listed keys change). */
  clear?: boolean
  /** Only seed documents of this origin (e.g. 'http://127.0.0.1:3107'). Default: any http(s) origin. */
  origin?: string
}

export interface SeedHandle {
  /** Name of the guard cookie (mode 'once'). */
  readonly cookie: string
  /** Makes the next document load seed again (mode 'once'). */
  rearm(): Promise<void>
}

let seedCounter = 0

/** Seeds localStorage in every page of `context` before the first navigation. Call before page.goto. */
export async function seedStorage(context: BrowserContext, seed: StorageSeed, options: SeedOptions = {}): Promise<SeedHandle> {
  const cookie = `__e2e_seed_${process.pid}_${Date.now().toString(36)}_${seedCounter++}`
  const args = { entries: encodeSeed(seed), mode: options.mode ?? 'once', clear: options.clear ?? false, origin: options.origin ?? '', cookie }
  await context.addInitScript((arg: typeof args) => {
    try {
      if (location.protocol !== 'http:' && location.protocol !== 'https:') return
      if (arg.origin && location.origin !== arg.origin) return
      if (arg.mode === 'once') {
        if (document.cookie.split('; ').includes(`${arg.cookie}=1`)) return
        document.cookie = `${arg.cookie}=1; path=/; SameSite=Lax`
      } else if (window !== window.top || window.opener) {
        return
      }
      if (arg.clear) localStorage.clear()
      for (const [key, value] of arg.entries) {
        if (value === null) localStorage.removeItem(key)
        else localStorage.setItem(key, value)
      }
    } catch (error) {
      console.warn('[e2e seed] failed', error)
    }
  }, args)
  return {
    cookie,
    rearm: () => context.clearCookies({ name: cookie }),
  }
}

/**
 * Keys whose values are random per browser, so they never match between the two contexts:
 * the builder's client id (crypto.randomUUID) and the Hall of Fame owner token.
 */
export const RANDOM_STORAGE_KEYS = ['gbd_dps_calculator:client_id', 'nexus.hall.owner.v1'] as const

export interface ReadStorageOptions {
  /** Only these keys. */
  keys?: readonly string[]
  /** Leave these keys out (e.g. RANDOM_STORAGE_KEYS). */
  omit?: readonly string[]
  area?: 'local' | 'session'
}

/** Snapshot of localStorage (or sessionStorage) of the page's origin, keys sorted. */
export async function readStorage(page: Page, options: ReadStorageOptions = {}): Promise<Record<string, string>> {
  const entries = await page.evaluate(({ keys, omit, area }) => {
    const storage = area === 'session' ? sessionStorage : localStorage
    const out: [string, string][] = []
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i)
      if (key === null || (keys && !keys.includes(key)) || omit.includes(key)) continue
      out.push([key, storage.getItem(key) ?? ''])
    }
    return out
  }, { keys: options.keys ? [...options.keys] : null, omit: [...(options.omit ?? [])], area: options.area ?? 'local' })
  entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return Object.fromEntries(entries)
}

/** One localStorage value parsed as JSON; null when missing or not JSON. */
export async function readStorageJson<T = unknown>(page: Page, key: string): Promise<T | null> {
  const raw = await page.evaluate((k) => localStorage.getItem(k), key)
  if (raw === null) return null
  try {
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

/** The page's nexusSaveData, parsed (no normalization); null when missing or malformed. */
export function readSaveData(page: Page): Promise<SaveData | null> {
  return readStorageJson<SaveData>(page, NEXUS_KEYS.saveData)
}

/** Clears localStorage (and sessionStorage unless `session: false`) of the page's origin. */
export async function clearStorage(page: Page, options: { session?: boolean } = {}): Promise<void> {
  await page.evaluate((session) => {
    localStorage.clear()
    if (session) sessionStorage.clear()
  }, options.session ?? true)
}

/**
 * Waits until localStorage[key] satisfies `expected`: a string to equal, a predicate on the
 * raw value (null when missing), or omitted for "present".
 */
export async function waitForStorage(
  page: Page,
  key: string,
  expected?: string | ((raw: string | null) => boolean),
  options: { timeout?: number } = {},
): Promise<string | null> {
  const timeout = options.timeout ?? 10_000
  const deadline = Date.now() + timeout
  for (;;) {
    const raw = await page.evaluate((k) => localStorage.getItem(k), key)
    const ok = expected === undefined ? raw !== null : typeof expected === 'string' ? raw === expected : expected(raw)
    if (ok) return raw
    if (Date.now() > deadline) throw new Error(`localStorage["${key}"] did not reach the expected value within ${timeout} ms (last: ${JSON.stringify(raw)})`)
    await page.waitForTimeout(50)
  }
}

/* ── Legacy formats ── */

export type CartTab = 'active' | 'paused' | 'done'
/** [unit id, qty]. See unitId(). */
export type UnitQty = [unitId: string, qty: number]

/**
 * The stored id of a unit: its nexus/data.js name without whitespace, lowercased
 * ('특공대 레이너' → '특공대레이너'; legacy clean(), src/domain/system.ts). The builders below
 * apply it, so tests can pass display names. To seed a non-canonical id on purpose (alias and
 * migration quirks), write the JSON string yourself.
 */
export function unitId(name: string): string {
  return name.replace(/\s+/g, '').toLowerCase()
}

/**
 * nexusSaveData as legacy writes it (nexus/app.js getPersistedStatePayload; src/domain/persistence.ts
 * serializeSaveData). Key order is part of the format: the string must be byte-identical.
 */
export interface SaveData {
  active: UnitQty[]
  paused: UnitQty[]
  completed: UnitQty[]
  selectionResetRetainedCompleted: UnitQty[]
  completedTargets: UnitQty[]
  cartTab: CartTab
  /** [index into the preset book, used]. */
  presetUsed: [index: number, used: boolean][]
  hideCompleted: boolean
}

/** Units as pairs, a { id: qty } record, or a list of ids (qty 1 each). Order is kept: it is persisted. */
export type UnitQtyInput = Iterable<readonly [string, number]> | Readonly<Record<string, number>> | readonly string[]

export interface SaveDataInput {
  /** 선택 tab (selected targets). */
  active?: UnitQtyInput
  /** 보류 tab (paused targets). */
  paused?: UnitQtyInput
  /** Checklist progress: completed units and their qty. */
  completed?: UnitQtyInput
  /** selectionResetRetainedCompleted: progress kept after 선택 초기화. */
  retained?: UnitQtyInput
  /** 완료 tab (completed targets). */
  completedTargets?: UnitQtyInput
  cartTab?: CartTab
  presetUsed?: Iterable<readonly [number, boolean]> | readonly number[]
  hideCompleted?: boolean
}

function toPairs(input: UnitQtyInput | undefined): UnitQty[] {
  if (!input) return []
  let pairs: (readonly [string, number])[]
  if (Array.isArray(input) && input.every((item) => typeof item === 'string')) pairs = (input as readonly string[]).map((id) => [id, 1] as const)
  else if (Symbol.iterator in Object(input)) pairs = [...(input as Iterable<readonly [string, number]>)]
  else pairs = Object.entries(input as Readonly<Record<string, number>>)
  return pairs.map(([id, qty]) => [unitId(id), qty])
}

/** A nexusSaveData payload with every key, in legacy key order. Unit names become ids (unitId). */
export function saveData(input: SaveDataInput = {}): SaveData {
  const presetUsed: [number, boolean][] = [...(input.presetUsed ?? [])].map((entry) =>
    typeof entry === 'number' ? [entry, true] : [entry[0], entry[1]],
  )
  return {
    active: toPairs(input.active),
    paused: toPairs(input.paused),
    completed: toPairs(input.completed),
    selectionResetRetainedCompleted: toPairs(input.retained),
    completedTargets: toPairs(input.completedTargets),
    cartTab: input.cartTab ?? 'active',
    presetUsed,
    hideCompleted: input.hideCompleted ?? false,
  }
}

/** The nexusSaveData string, byte-identical to what legacy writes for the same state. */
export function saveDataString(input: SaveDataInput | SaveData = {}): string {
  const data = 'selectionResetRetainedCompleted' in input ? input : saveData(input)
  // Re-emitted field by field so a hand-written SaveData still gets the legacy key order.
  return JSON.stringify({
    active: data.active,
    paused: data.paused,
    completed: data.completed,
    selectionResetRetainedCompleted: data.selectionResetRetainedCompleted,
    completedTargets: data.completedTargets,
    cartTab: data.cartTab,
    presetUsed: data.presetUsed,
    hideCompleted: data.hideCompleted,
  } satisfies SaveData)
}

/** The nexusFavorites string: ids (unitId) sorted by code unit, as legacy saveFavorites writes them. */
export function favoritesString(names: Iterable<string>): string {
  return JSON.stringify([...new Set([...names].map(unitId))].sort())
}

export interface NexusStorageInput {
  save?: SaveDataInput | SaveData
  favorites?: Iterable<string>
  fontScale?: number
  lastMainView?: 'unitboard' | 'builder'
  language?: 'ko' | 'en'
  /** Any other keys, stored as given (see StorageValue). */
  extra?: StorageSeed
}

/** A StorageSeed with the nexus keys in their legacy formats. Keys left out are not touched. */
export function nexusStorage(input: NexusStorageInput): StorageSeed {
  const seed: Record<string, StorageValue> = {}
  if (input.save) seed[NEXUS_KEYS.saveData] = saveDataString(input.save)
  if (input.favorites) seed[NEXUS_KEYS.favorites] = favoritesString(input.favorites)
  if (input.fontScale !== undefined) seed[NEXUS_KEYS.fontScale] = String(input.fontScale)
  if (input.lastMainView) seed[NEXUS_KEYS.lastMainView] = input.lastMainView
  if (input.language) seed[NEXUS_KEYS.language] = input.language
  for (const [key, value] of Object.entries(input.extra ?? {})) if (value !== undefined) seed[key] = value
  return seed
}
