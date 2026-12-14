/**
 * Test helpers for the state layer: an in-memory StorageAdapter that records writes and can
 * play another window's writes (storage events), and a manual clock implementing Timers.
 */
import type { StorageChange } from './storage'
import type { StorageAdapter } from './nexus-store'
import type { TimerHandle, Timers } from './interaction'

export interface MemoryStorage extends StorageAdapter {
  readonly values: Map<string, string>
  /** Every write this window made, in order. */
  readonly writes: [key: string, value: string][]
  /** Make writes fail (quota, privacy mode). */
  failWrites: boolean
  /**
   * Another window wrote `value` (null removes the key; key null clears everything): updates
   * the values and fires the storage event to the subscribers, as the browser does.
   */
  external(key: string | null, value: string | null): void
}

export function createMemoryStorage(initial: Record<string, string | undefined> = {}): MemoryStorage {
  const values = new Map<string, string>()
  for (const [key, value] of Object.entries(initial)) if (value !== undefined) values.set(key, value)
  const listeners = new Set<{ keys: ReadonlySet<string>; listener: (change: StorageChange) => void }>()
  const storage: MemoryStorage = {
    values,
    writes: [],
    failWrites: false,
    read: (key) => values.get(key) ?? null,
    write(key, value) {
      if (storage.failWrites) return false
      values.set(key, value)
      storage.writes.push([key, value])
      return true
    },
    subscribe(keys, listener) {
      const entry = { keys: new Set(keys), listener }
      listeners.add(entry)
      return () => listeners.delete(entry)
    },
    external(key, value) {
      if (key === null) values.clear()
      else if (value === null) values.delete(key)
      else values.set(key, value)
      for (const entry of [...listeners]) if (key === null || entry.keys.has(key)) entry.listener({ key, newValue: value })
    },
  }
  return storage
}

/** A manual clock: timers run in due order (ties in scheduling order) when time advances. */
export interface ManualClock extends Timers {
  readonly now: number
  advance(ms: number): void
  pending(): number
}

export function createManualClock(): ManualClock {
  let now = 0
  let seq = 0
  let nextId = 1
  const timers = new Map<number, { due: number; seq: number; callback: () => void }>()
  const next = (limit: number) => {
    let best: [number, { due: number; seq: number; callback: () => void }] | null = null
    for (const entry of timers) {
      const [, timer] = entry
      if (timer.due > limit) continue
      if (!best || timer.due < best[1].due || (timer.due === best[1].due && timer.seq < best[1].seq)) best = entry
    }
    return best
  }
  return {
    get now() {
      return now
    },
    setTimeout(callback, ms): TimerHandle {
      const id = nextId++
      timers.set(id, { due: now + Math.max(0, ms), seq: seq++, callback })
      return id
    },
    clearTimeout(handle) {
      timers.delete(handle as number)
    },
    advance(ms) {
      const target = now + ms
      for (let found = next(target); found; found = next(target)) {
        timers.delete(found[0])
        now = found[1].due
        found[1].callback()
      }
      now = target
    },
    pending: () => timers.size,
  }
}
