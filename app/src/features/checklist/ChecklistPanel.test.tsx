// @vitest-environment happy-dom
/**
 * The checklist panel renders legacy's markup from the store and wires the clicks, keys and
 * touches. DOM and pixel parity against the legacy site is in tests/e2e/parity-checklist.spec.ts;
 * these pin the structure and the wiring.
 */
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Toast } from '~/domain/state'
import type { NexusView } from '~/domain/system'
import { languageStore, type LanguageState } from '~/i18n/language'
import { NexusStoreProvider, createNexusStore } from '~/state/nexus-store'
import { createMemoryStorage } from '~/state/test-support'
import { createUiStore, setNexusView, type UiStore } from '~/state/ui'
import { ChecklistRegion } from './ChecklistPanel'
import { requestChecklistUpdate } from './update-request'
import { catalog } from './test-support'

const KOREAN: LanguageState = { lang: 'ko', requested: 'ko', dictionary: null, status: 'ready' }

function saveString(active: [string, number][], completed: [string, number][] = []): string {
  return JSON.stringify({
    active,
    paused: [],
    completed,
    selectionResetRetainedCompleted: [],
    completedTargets: [],
    cartTab: 'active',
    presetUsed: [],
    hideCompleted: false,
  })
}

function setup(active: [string, number][], view: NexusView = 'checklist') {
  const storage = createMemoryStorage({ nexusSaveData: saveString(active) })
  const ui: UiStore = createUiStore({ nexusView: view })
  const toasts: Toast[] = []
  const store = createNexusStore({
    catalog,
    storage,
    ui,
    language: languageStore,
    effects: { vibrate() {}, toast: (toast: Toast) => void toasts.push(toast) },
  })
  const swipes: NexusView[] = []
  const { container } = render(
    <NexusStoreProvider store={store}>
      <ChecklistRegion onSwipe={(next) => swipes.push(next)} />
    </NexusStoreProvider>,
  )
  const $ = (selector: string) => {
    const found = container.querySelector<HTMLElement>(selector)
    if (!found) throw new Error(`no ${selector}`)
    return found
  }
  const $$ = (selector: string) => [...container.querySelectorAll<HTMLElement>(selector)]
  const card = (uid: string) => $(`[id="d-slot-wrap-${uid}"]`)
  return { store, storage, ui, container, toasts, swipes, $, $$, card }
}

const text = (el: Element) => el.textContent ?? ''

beforeEach(() => {
  languageStore.setState(() => KOREAN)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('ChecklistRegion', () => {
  it('renders the panel shell and leaves the board empty until the checklist is shown', () => {
    const { $, ui } = setup([['말라쉬', 1]], 'unitboard')
    const panel = $('section#colRightPanel.panel-right.hud-panel')
    expect(panel.getAttribute('aria-label')).toBe('체크리스트')
    expect($('#checklistGlobalActions').hidden).toBe(true)
    expect($('#checklistTrackingStatus').hidden).toBe(true)
    expect($('#checklistContent').childElementCount).toBe(0)
    act(() => setNexusView('checklist', ui))
    expect($('#checklistGlobalActions').hidden).toBe(false)
    expect($('#checklistContent > #checklist-empty-msg').style.display).toBe('none')
    expect($('#checklistContent > #checklist-slot-pool').childElementCount).toBe(0)
    expect($('#checklistContent').dataset.excludeGridIds).toBe('["grid-target"]')
  })

  it('renders the groups and cards of the board', () => {
    const { $, $$, card } = setup([['말라쉬', 2]])
    expect($$('#checklistContent > .checklist-group').map((group) => group.id)).toEqual([
      'group-target',
      'group-special',
      'group-upper-hidden',
      'group-basic-hidden',
    ])
    const goal = card('말라쉬')
    expect(goal.className).toContain('is-final-goal')
    expect(goal.className).toContain('is-visible')
    expect(goal.closest('#grid-target')).not.toBeNull()
    expect(text($('#group-target .grp-title-main > span:nth-child(2)'))).toBe('최종 목표')
    expect(text($('#grp-count-grid-target'))).toBe('0 / 1')
    expect(text(goal.querySelector('.d-name-inline')!)).toBe('말라쉬')
    expect(goal.querySelector('.d-target-badge')?.getAttribute('aria-pressed')).toBe('false')
    expect(text(goal.querySelector('.req-text')!)).toBe('2')
  })

  it('shows the empty message for an empty board', () => {
    const { $ } = setup([])
    const empty = $('#checklist-empty-msg')
    expect(empty.style.display).toBe('block')
    expect(text(empty)).toContain('유닛도감에서 유닛을 선택하세요')
  })

  it('tracks from the track button and ends tracking with Esc, an outside click or the banner', () => {
    const { $, ui, card } = setup([['말라쉬', 1]])
    const track = () => card('말라쉬').querySelector<HTMLButtonElement>('.d-target-badge')!
    fireEvent.click(track())
    expect(ui.get().tracking).toBe('말라쉬')
    expect($('#checklistContent').className).toContain('highlight-mode')
    expect($('#checklistTrackingStatus').hidden).toBe(false)
    expect(text($('#checklistTrackingName'))).toBe('말라쉬')
    expect(track().getAttribute('aria-pressed')).toBe('true')
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(ui.get().tracking).toBeNull()
    expect($('#checklistTrackingStatus').hidden).toBe(true)

    fireEvent.click(track())
    // A click inside an action (a group title) keeps tracking; one anywhere else ends it.
    fireEvent.click($('#group-target .grp-title-main'))
    expect(ui.get().tracking).toBe('말라쉬')
    fireEvent.click(card('말라쉬').querySelector('.d-name-inline')!)
    expect(ui.get().tracking).toBeNull()

    fireEvent.click(track())
    fireEvent.click($('#checklistTrackingStatus .tracking-status-close'))
    expect(ui.get().tracking).toBeNull()
  })

  it('switches tracking from a usage tag', () => {
    const { ui, $$ } = setup([['말라쉬', 1]])
    const tag = $$('.d-reason-tag').find((el) => el.dataset.uid === '말라쉬')!
    fireEvent.click(tag)
    expect(ui.get().tracking).toBe('말라쉬')
  })

  it('toggles a group from its title, not from its buttons', () => {
    const { $ } = setup([['말라쉬', 1]])
    const grid = () => $('#grid-special')
    expect(grid().style.display).toBe('')
    fireEvent.click($('#group-special > .checklist-group-title'))
    expect(grid().style.display).toBe('none')
    expect($('#group-special').className).toBe('checklist-group collapsed')
    fireEvent.click($('#group-special [data-action="completeGroup"]'))
    expect(grid().style.display).toBe('none')
    fireEvent.click($('#group-special .grp-title-main'))
    expect(grid().style.display).toBe('')
  })

  it('confirms a group 완료 on the second click and toasts', () => {
    const { $, toasts, store } = setup([['말라쉬', 1]])
    const button = () => $('#group-basic-hidden [data-action="completeGroup"]')
    fireEvent.click(button())
    expect(button().className).toBe('btn-text-link group-complete-pending')
    expect(text(button())).toBe('완료 확인')
    fireEvent.click(button())
    expect(text(button())).toBe('기본 완료')
    expect(toasts).toHaveLength(1)
    expect(store.store.get().snapshot.completed.size).toBeGreaterThan(0)
  })

  it('switches the detail tab per card and keeps it across updates', () => {
    const { $$, card, ui } = setup([['말라쉬', 1]])
    const uid = $$('#grid-special .checklist-slot')[0]!.dataset.uid!
    fireEvent.click(card(uid).querySelector('.d-detail-tab[data-detail-view="recipe"]')!)
    expect(card(uid).dataset.detailView).toBe('recipe')
    expect(card(uid).querySelector('.d-recipe-wrap')?.getAttribute('aria-hidden')).toBe('false')
    expect(card(uid).querySelector('.d-reason-wrap')?.getAttribute('aria-hidden')).toBe('true')
    act(() => requestChecklistUpdate())
    act(() => setNexusView('unitboard', ui))
    act(() => setNexusView('checklist', ui))
    expect(card(uid).dataset.detailView).toBe('recipe')
  })

  it('completes from the craft row and ignores clicks inside the 300 ms lock', () => {
    vi.useFakeTimers()
    const { $$, card, store } = setup([['말라쉬', 2]])
    const uid = $$('[data-batch="1"]:not([disabled])')[0]!.dataset.uid!
    const done = () => store.store.get().snapshot.completed.get(uid) ?? 0
    fireEvent.click(card(uid).querySelector('[data-batch="1"]')!)
    expect(done()).toBe(1)
    fireEvent.click(card(uid).querySelector('[data-batch="1"]')!)
    expect(done()).toBe(1)
    act(() => vi.advanceTimersByTime(300))
    fireEvent.click(card(uid).querySelector('[data-action="completeUnit"]')!)
    expect(card(uid).querySelector('.complete-done-label')).not.toBeNull()
  })

  it('toggles 완료 숨기기 and arms 전체 초기화', () => {
    const { $, store } = setup([['말라쉬', 1]])
    fireEvent.click($('#btnHideCompleted'))
    expect(store.store.get().snapshot.hideCompleted).toBe(true)
    expect($('#btnHideCompleted').className).toBe('ctrl-btn hide-completed-active')
    expect(text($('#btnHideCompletedState'))).toBe('ON')
    fireEvent.click($('#btnRestoreAll'))
    expect($('#btnRestoreAll').className).toBe('ctrl-btn reset-btn reset-btn-pending')
    expect(text($('#btnRestoreAllState'))).toBe('취소')
    fireEvent.click($('#btnRestoreAll'))
    expect($('#btnRestoreAll').className).toBe('ctrl-btn reset-btn')
  })

  it('reports horizontal swipes on the panel, except inside a card grid', () => {
    const { $, swipes } = setup([['말라쉬', 1]])
    const swipe = (target: Element, dx: number, dy = 0) => {
      const touch = (x: number, y: number) => ({ changedTouches: [{ screenX: x, screenY: y }] })
      fireEvent.touchStart(target, touch(200, 300))
      fireEvent.touchEnd(target, touch(200 + dx, 300 + dy))
    }
    swipe($('#group-target .grp-title-main'), 120)
    swipe($('#group-target .grp-title-main'), -120)
    swipe($('#group-target .grp-title-main'), 60)
    swipe($('#group-target .grp-title-main'), 120, 60)
    swipe($('#grid-special'), -120)
    expect(swipes).toEqual(['unitboard', 'checklist'])
  })
})
