// @vitest-environment happy-dom
/**
 * The interaction and preference hooks in React: real DOM events through React's root
 * listeners (the card-click swallow depends on their order), fake timers, and the app's
 * preferences singleton on happy-dom's localStorage.
 */
import { createStore } from '@tanstack/react-store'
import { act, fireEvent, render, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getCatalog } from '~/domain/data'
import type { LanguageState } from '~/i18n/language'
import { useCompleteUnit, useFontHold, useGroupComplete, useResetAll, useStepperHold } from './interaction'
import { NexusStoreProvider, createNexusStore, useUnitQty, type NexusStore } from './nexus-store'
import { FONT_SCALE_STEP, getPrefs, useFontScaleLabel, useRememberMainView } from './prefs'
import { STORAGE_KEYS } from './storage'
import { createMemoryStorage } from './test-support'
import { createUiStore } from './ui'

const KOREAN: LanguageState = { lang: 'ko', requested: 'ko', dictionary: null, status: 'ready' }

function setup(save?: object) {
  const store = createNexusStore({
    catalog: getCatalog(),
    storage: createMemoryStorage(save ? { [STORAGE_KEYS.saveData]: JSON.stringify(save) } : {}),
    ui: createUiStore({ nexusView: 'checklist' }),
    language: createStore(KOREAN),
    effects: { vibrate() {}, clearHighlight() {}, toast() {} },
  })
  const wrapper = ({ children }: { children: ReactNode }) => <NexusStoreProvider store={store}>{children}</NexusStoreProvider>
  return { store, wrapper }
}

const qty = (store: NexusStore, uid: string) => store.getSnapshot().active.get(uid) ?? 0

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('useStepperHold', () => {
  function Card({ uid }: { uid: string }) {
    const hold = useStepperHold()
    const value = useUnitQty(uid)
    const store = createNexusStoreRef.current!
    const press = { uid, delta: 1, cardUid: uid }
    return (
      <article data-testid="card" onClick={() => !hold.takeCardClick(uid) && store.actions.toggleUnit(uid)}>
        <span data-testid="value">{value}</span>
        <button data-testid="plus" onPointerDown={(e) => hold.pointerDown(e, press)} onClick={(e) => hold.click(e, press)}>
          +
        </button>
      </article>
    )
  }
  const createNexusStoreRef: { current: NexusStore | null } = { current: null }

  it('holds, stops on pointerup and swallows the card click that ends the press', () => {
    const { store, wrapper } = setup()
    createNexusStoreRef.current = store
    const view = render(<Card uid="땅굴파괴자" />, { wrapper })
    fireEvent.pointerDown(view.getByTestId('plus'))
    expect(qty(store, '땅굴파괴자')).toBe(1)
    act(() => void vi.advanceTimersByTime(400 + 75))
    expect(view.getByTestId('value').textContent).toBe('3')
    fireEvent.pointerUp(document)
    act(() => void vi.advanceTimersByTime(1000))
    expect(qty(store, '땅굴파괴자')).toBe(3)
    // The click that follows the press bubbles to the card: swallowed.
    fireEvent.click(view.getByTestId('plus'), { detail: 1 })
    expect(qty(store, '땅굴파괴자')).toBe(3)
    // The next click on the card toggles it.
    fireEvent.click(view.getByTestId('card'), { detail: 1 })
    expect(qty(store, '땅굴파괴자')).toBe(0)
    // A keyboard activation of the stepper steps once (+1 selects); this test card has no
    // ctrl-area guard, so the click then reaches the card and toggles it off again. Legacy
    // returned before dispatch for any click inside .unit-card .uc-ctrl-area (see README).
    fireEvent.click(view.getByTestId('plus'), { detail: 0 })
    expect(qty(store, '땅굴파괴자')).toBe(0)
    // Another pointerdown anywhere forgets the pressed card.
    fireEvent.pointerDown(view.getByTestId('plus'))
    fireEvent.pointerUp(document)
    fireEvent.pointerDown(document.body)
    fireEvent.click(view.getByTestId('card'), { detail: 1 })
    expect(qty(store, '땅굴파괴자')).toBe(0)
    view.unmount()
  })

  it('stops when the page is hidden and unbinds with the last user', () => {
    const { store, wrapper } = setup()
    const { result, unmount } = renderHook(() => useStepperHold(), { wrapper })
    result.current.pointerDown({ shiftKey: false }, { uid: '땅굴파괴자', delta: 1 })
    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    document.dispatchEvent(new Event('visibilitychange'))
    Object.defineProperty(document, 'hidden', { configurable: true, value: false })
    act(() => void vi.advanceTimersByTime(1000))
    expect(qty(store, '땅굴파괴자')).toBe(1)
    unmount()
    result.current.pointerDown({ shiftKey: false }, { uid: '땅굴파괴자', delta: 1 })
    fireEvent.pointerUp(document) // no longer bound
    act(() => void vi.advanceTimersByTime(400))
    expect(qty(store, '땅굴파괴자')).toBe(3)
    act(() => void vi.runOnlyPendingTimers())
    vi.clearAllTimers()
  })
})

describe('checklist hooks', () => {
  it('useCompleteUnit locks for 300 ms', () => {
    const { store, wrapper } = setup({ active: [['땅굴파괴자', 3]] })
    const { result } = renderHook(() => useCompleteUnit('땅굴파괴자'), { wrapper })
    let outcome: ReturnType<typeof result.current.complete> = null
    act(() => void (outcome = result.current.complete(1)))
    expect(outcome).toMatchObject({ processed: 1, commit: true })
    expect([result.current.locked, result.current.disabled]).toEqual([true, true])
    act(() => void (outcome = result.current.complete()))
    expect(outcome).toBeNull()
    act(() => void vi.advanceTimersByTime(300))
    expect([result.current.locked, result.current.disabled]).toEqual([false, false])
    act(() => void (outcome = result.current.complete()))
    expect(outcome).toMatchObject({ processed: 2 })
    expect(store.getSnapshot().completedTargets.get('땅굴파괴자')).toBe(3)
  })

  it('useGroupComplete confirms on the second click and 복구 drops the confirmation', () => {
    const { store, wrapper } = setup({ active: [['땅굴파괴자', 2]] })
    const levels = new Map([['땅굴파괴자', 5]])
    const { result } = renderHook(() => useGroupComplete(), { wrapper })
    act(() => void expect(result.current.complete(5, levels)).toBeNull())
    expect(result.current.pendingLevel).toBe(5)
    act(() => void result.current.restore(2, levels))
    expect(result.current.pendingLevel).toBeNull()
    act(() => void result.current.complete(5, levels))
    act(() => void vi.advanceTimersByTime(4000))
    expect(result.current.pendingLevel).toBeNull()
    act(() => void result.current.complete(5, levels))
    act(() => void expect(result.current.complete(5, levels)).toMatchObject({ count: 1 }))
    expect(result.current.pendingLevel).toBeNull()
    expect(store.getSnapshot().completedTargets.get('땅굴파괴자')).toBe(2)
  })

  it('useResetAll: pending 2 s, then the reset, then done 1.5 s', () => {
    const { store, wrapper } = setup({ active: [['땅굴파괴자', 2]] })
    const { result } = renderHook(() => useResetAll(), { wrapper })
    act(() => void result.current.click())
    expect(result.current.phase).toBe('pending')
    act(() => void vi.advanceTimersByTime(2000))
    expect([result.current.phase, store.getSnapshot().active.size]).toEqual(['done', 0])
    act(() => void result.current.click())
    expect(result.current.phase).toBe('done')
    act(() => void vi.advanceTimersByTime(1500))
    expect(result.current.phase).toBe('idle')
  })
})

describe('header hooks', () => {
  it('useFontHold and useFontScaleLabel', () => {
    getPrefs().setFontScale(1)
    const label = renderHook(() => useFontScaleLabel())
    const { result } = renderHook(() => useFontHold())
    const preventDefault = vi.fn()
    act(() => result.current.pointerDown({ preventDefault }, FONT_SCALE_STEP))
    expect(preventDefault).toHaveBeenCalled()
    expect(label.result.current).toBe('105%')
    act(() => void vi.advanceTimersByTime(600 + 300))
    expect(label.result.current).toBe('115%')
    fireEvent.pointerUp(document)
    act(() => void vi.advanceTimersByTime(3000))
    expect(localStorage.getItem(STORAGE_KEYS.fontScale)).toBe('1.1500000000000001')
    expect(document.documentElement.style.getPropertyValue('--fs-scale')).toBe('1.1500000000000001')
    act(() => result.current.click({ detail: 1 }, -FONT_SCALE_STEP))
    act(() => result.current.click({ detail: 0 }, -FONT_SCALE_STEP))
    expect(label.result.current).toBe('110%')
  })

  it('useRememberMainView writes on mount and on every view change', () => {
    const { rerender } = renderHook(({ view }) => useRememberMainView(view), { initialProps: { view: 'builder' as 'builder' | 'checklist' } })
    expect(localStorage.getItem(STORAGE_KEYS.lastMainView)).toBe('builder')
    rerender({ view: 'checklist' })
    expect(localStorage.getItem(STORAGE_KEYS.lastMainView)).toBe('unitboard')
    expect(getPrefs().readLastMainView()).toBe('unitboard')
  })
})
