/**
 * The toast queue keeps legacy showToast semantics (index.html script#commonToast): trimming,
 * dedupe by [type, heading, text], at most 4, per-type durations and the 220 ms exit.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearToasts, defaultToastDuration, dismissToast, markToastShown, MAX_TOASTS, showToast, TOAST_EXIT_MS, toastKey, toastStore } from './toast'

const items = () => toastStore.get().items

beforeEach(() => {
  vi.useFakeTimers()
  clearToasts()
})

afterEach(() => {
  clearToasts()
  vi.useRealTimers()
})

describe('showToast', () => {
  it('ignores blank messages and trims the text', () => {
    showToast('   ')
    showToast(null)
    expect(items()).toEqual([])
    showToast('  저장했습니다.  ')
    expect(items()).toHaveLength(1)
    expect(items()[0]).toMatchObject({ type: 'ok', title: null, message: '저장했습니다.', shown: false, dismissed: false })
  })

  it('keys toasts like legacy data-toast-key, with the Korean default heading', () => {
    expect(toastKey('warn', undefined, 'a')).toBe(JSON.stringify(['warn', '확인 필요', 'a']))
    expect(toastKey('ok', '제목', 'a')).toBe(JSON.stringify(['ok', '제목', 'a']))
    showToast('a', 'err')
    expect(items()[0]?.key).toBe(JSON.stringify(['err', '작업 실패', 'a']))
  })

  it('does not repeat a toast that is still shown, but bumps the revision', () => {
    showToast('a', 'warn')
    const revision = toastStore.get().revision
    showToast('a', 'warn')
    expect(items()).toHaveLength(1)
    expect(toastStore.get().revision).toBe(revision + 1)
    // Same text with another type or title is another toast.
    showToast('a', 'ok')
    showToast('a', 'warn', undefined, '제목')
    expect(items()).toHaveLength(3)
  })

  it('also dedupes a toast that is fading out', () => {
    showToast('a')
    const id = items()[0]!.id
    dismissToast(id)
    showToast('a')
    expect(items()).toHaveLength(1)
    vi.advanceTimersByTime(TOAST_EXIT_MS)
    expect(items()).toHaveLength(0)
  })

  it('keeps at most 4, dropping the oldest at once', () => {
    for (const text of ['1', '2', '3', '4', '5']) showToast(text)
    expect(items().map((item) => item.message)).toEqual(['2', '3', '4', '5'])
    expect(items()).toHaveLength(MAX_TOASTS)
    // The dropped toast's timer was cancelled: nothing breaks when it would have fired.
    vi.advanceTimersByTime(3000)
    expect(items().every((item) => item.dismissed)).toBe(true)
  })

  it('uses legacy durations: 3 s ok, 4 s warn, 5.6 s err or multi-line, or the given one', () => {
    expect(defaultToastDuration('ok', 'a')).toBe(3000)
    expect(defaultToastDuration('warn', 'a')).toBe(4000)
    expect(defaultToastDuration('err', 'a')).toBe(5600)
    expect(defaultToastDuration('ok', 'a\nb')).toBe(5600)
    showToast('a', 'ok', 1200)
    showToast('b', 'ok', -1)
    expect(items().map((item) => item.durationMs)).toEqual([1200, 3000])
  })

  it('fades out after its duration and is removed 220 ms later', () => {
    showToast('a', 'warn')
    const id = items()[0]!.id
    markToastShown(id)
    expect(items()[0]?.shown).toBe(true)
    vi.advanceTimersByTime(3999)
    expect(items()[0]?.dismissed).toBe(false)
    vi.advanceTimersByTime(1)
    expect(items()[0]?.dismissed).toBe(true)
    vi.advanceTimersByTime(TOAST_EXIT_MS - 1)
    expect(items()).toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(items()).toHaveLength(0)
  })

  it('closes on dismissToast before the timer, once', () => {
    showToast('a')
    const id = items()[0]!.id
    dismissToast(id)
    dismissToast(id)
    vi.advanceTimersByTime(TOAST_EXIT_MS)
    expect(items()).toHaveLength(0)
  })
})
