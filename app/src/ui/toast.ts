/**
 * Toasts, matching the legacy showToast(message, type, durationMs, title, action) (index.html §16,
 * script#commonToast):
 *
 * - empty or blank messages are ignored; the text is trimmed;
 * - a toast with the same [type, heading, text] as one still in #toastRoot (even while it
 *   fades out) is not repeated; the call only re-raises the layer;
 * - at most 4 at once: the oldest is removed at once, without the exit animation;
 * - it stays 3 s (ok), 4 s (warn) or 5.6 s (err or multi-line) unless a positive duration is
 *   given, then fades out (`dismissed`, 220 ms) and is removed; the close button does the same;
 * - an action adds button.toast-action (label, default 확인) under the text; a click runs it
 *   once. Upstream V5 wired the close listener to the first button, which is then the action
 *   button, so the close button did nothing; this fork's index.html binds it to .toast-close,
 *   as here.
 *
 * <ToastHost/> (shell) renders the list into #toastRoot, adds `.show` one frame after a toast
 * appears and moves the root into the top-most open modal dialog.
 *
 * Messages should already be in the display language. When `title` is omitted the host shows
 * the default title of the type in the current language; the dedup key keeps legacy's Korean
 * default heading, as the legacy data-toast-key did.
 */
import { createStore } from '@tanstack/react-store'

export type ToastType = 'ok' | 'warn' | 'err'

export interface ToastAction {
  /** Button text, already in the display language (legacy default: 확인). */
  readonly label?: string
  readonly run: () => void
}

export interface ToastItem {
  readonly id: number
  readonly type: ToastType
  /** Explicit title, or null for the default title of the type. */
  readonly title: string | null
  readonly message: string
  readonly action: ToastAction | null
  readonly durationMs: number
  /** Legacy data-toast-key: JSON [type, heading, message]. */
  readonly key: string
  /** The `.show` class was added (one frame after insertion). */
  readonly shown: boolean
  /** Fading out (legacy data-dismissed="1", `.show` removed). */
  readonly dismissed: boolean
}

export interface ToastState {
  readonly items: readonly ToastItem[]
  /** Bumped on every showToast call, duplicates included: the host re-raises its layer then. */
  readonly revision: number
}

export const MAX_TOASTS = 4
/** The exit transition before a dismissed toast is removed. */
export const TOAST_EXIT_MS = 220

/** Legacy default headings (the dedup key uses these Korean source texts). */
export const DEFAULT_TOAST_HEADINGS: Readonly<Record<ToastType, string>> = { ok: '작업 완료', warn: '확인 필요', err: '작업 실패' }

export const toastStore = createStore<ToastState>({ items: [], revision: 0 })

let nextId = 1
const timers = new Map<number, ReturnType<typeof setTimeout>>()

export function defaultToastDuration(type: ToastType, message: string): number {
  return type === 'err' || message.includes('\n') ? 5600 : type === 'warn' ? 4000 : 3000
}

export function toastKey(type: ToastType, title: string | null | undefined, message: string): string {
  return JSON.stringify([type, title || DEFAULT_TOAST_HEADINGS[type] || '안내', message])
}

function setTimer(id: number, ms: number, run: () => void): void {
  clearTimeout(timers.get(id))
  timers.set(id, setTimeout(run, ms))
}

function clearTimer(id: number): void {
  clearTimeout(timers.get(id))
  timers.delete(id)
}

export function showToast(message: unknown, type: ToastType = 'ok', durationMs?: number, title?: string, action?: ToastAction): void {
  const text = String(message ?? '').trim()
  if (!text) return
  const key = toastKey(type, title, text)
  const { items } = toastStore.get()
  if (items.some((item) => item.key === key)) {
    toastStore.setState((state) => ({ ...state, revision: state.revision + 1 }))
    return
  }
  const requested = Number(durationMs)
  const item: ToastItem = {
    id: nextId++,
    type,
    title: title || null,
    message: text,
    action: action && typeof action.run === 'function' ? action : null,
    durationMs: Number.isFinite(requested) && requested > 0 ? requested : defaultToastDuration(type, text),
    key,
    shown: false,
    dismissed: false,
  }
  // Legacy removed the oldest children until fewer than 4 were left, cancelling their timers.
  const kept = items.slice(Math.max(0, items.length - (MAX_TOASTS - 1)))
  for (const dropped of items.slice(0, items.length - kept.length)) clearTimer(dropped.id)
  toastStore.setState((state) => ({ items: [...kept, item], revision: state.revision + 1 }))
  setTimer(item.id, item.durationMs, () => dismissToast(item.id))
}

/** Marks a toast as shown (the host calls this one frame after rendering it). */
export function markToastShown(id: number): void {
  if (!toastStore.get().items.some((item) => item.id === id && !item.shown)) return
  toastStore.setState((state) => ({ ...state, items: state.items.map((item) => (item.id === id ? { ...item, shown: true } : item)) }))
}

/** Legacy dismiss(): fade out, then remove after TOAST_EXIT_MS. Repeated calls do nothing. */
export function dismissToast(id: number): void {
  const item = toastStore.get().items.find((entry) => entry.id === id)
  if (!item || item.dismissed) return
  toastStore.setState((state) => ({ ...state, items: state.items.map((entry) => (entry.id === id ? { ...entry, dismissed: true } : entry)) }))
  setTimer(id, TOAST_EXIT_MS, () => removeToast(id))
}

/** Removes a toast at once (no exit animation). */
export function removeToast(id: number): void {
  clearTimer(id)
  if (!toastStore.get().items.some((item) => item.id === id)) return
  toastStore.setState((state) => ({ ...state, items: state.items.filter((item) => item.id !== id) }))
}

/** Removes every toast and cancels their timers (tests). */
export function clearToasts(): void {
  for (const id of timers.keys()) clearTimer(id)
  toastStore.setState((state) => ({ items: [], revision: state.revision + 1 }))
}
