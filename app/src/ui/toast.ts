/**
 * Toasts, matching the legacy showToast(message, type, durationMs, title) (index.html §16):
 * at most 4 at once (oldest dropped), identical [type, title, text] toasts are not repeated,
 * and they stay 3 s (ok), 4 s (warn) or 5.6 s (err or multi-line) unless a duration is given.
 * <ToastHost/> (shell) renders them into #toastRoot and moves it into an open modal dialog.
 *
 * Messages should already be in the display language. When `title` is omitted the host
 * shows the default title for the type in the current language.
 */
import { createStore } from '@tanstack/react-store'

export type ToastType = 'ok' | 'warn' | 'err'

export interface ToastItem {
  readonly id: number
  readonly type: ToastType
  /** Explicit title, or null for the default title of the type. */
  readonly title: string | null
  readonly message: string
  readonly durationMs: number
  /** Dedup key: JSON [type, title ?? '', message]. */
  readonly key: string
}

export const MAX_TOASTS = 4
export const toastStore = createStore<readonly ToastItem[]>([])

let nextId = 1

export function defaultToastDuration(type: ToastType, message: string): number {
  return type === 'err' || message.includes('\n') ? 5600 : type === 'warn' ? 4000 : 3000
}

export function showToast(message: unknown, type: ToastType = 'ok', durationMs?: number, title?: string): void {
  const text = String(message ?? '').trim()
  if (!text) return
  const key = JSON.stringify([type, title ?? '', text])
  const current = toastStore.get()
  if (current.some((item) => item.key === key)) return
  const requested = Number(durationMs)
  const item: ToastItem = {
    id: nextId++,
    type,
    title: title ?? null,
    message: text,
    durationMs: Number.isFinite(requested) && requested > 0 ? requested : defaultToastDuration(type, text),
    key,
  }
  toastStore.setState((list) => [...list, item].slice(-MAX_TOASTS))
}

export function removeToast(id: number): void {
  toastStore.setState((list) => list.filter((item) => item.id !== id))
}
