// @vitest-environment happy-dom
/**
 * The codex panel against the real store: structure, lazy panels, the wiring of clicks and
 * keys, and which components re-render on a selection change. DOM and pixel parity against
 * the legacy site is in tests/e2e/parity-codex.spec.ts.
 */
import { createStore } from '@tanstack/react-store'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CATEGORY_TABS } from '~/domain'
import { getCatalog } from '~/domain/data'
import type { Toast } from '~/domain/state'
import type { LanguageState } from '~/i18n/language'
import { NexusStoreProvider, createNexusStore } from '~/state/nexus-store'
import { STORAGE_KEYS } from '~/state/storage'
import { createMemoryStorage } from '~/state/test-support'
import { createUiStore } from '~/state/ui'
import { CodexPanel } from './CodexPanel'
import { createCodexUi } from './codex-state'

/**
 * A stand-in for the React DevTools hook, installed before react-dom loads: after each commit
 * it counts the function components that rendered (a fiber not in the previous commit's tree
 * that performed work, as DevTools' didFiberRender).
 */
const renders = vi.hoisted(() => {
  interface Fiber {
    readonly tag: number
    readonly type: unknown
    readonly flags: number
    readonly child: Fiber | null
    readonly sibling: Fiber | null
  }
  const PERFORMED_WORK = 1
  const counts = new Map<string, number>()
  let previous = new WeakSet<Fiber>()
  const nameOf = (fiber: Fiber): string | null => {
    // FunctionComponent, ForwardRef, MemoComponent, SimpleMemoComponent.
    if (![0, 11, 14, 15].includes(fiber.tag)) return null
    const type = fiber.type as { name?: string; render?: { name?: string }; type?: { name?: string } }
    return type.name || type.render?.name || type.type?.name || null
  }
  ;(globalThis as Record<string, unknown>).__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true,
    isDisabled: false,
    renderers: new Map(),
    inject: () => 1,
    checkDCE() {},
    onScheduleFiberRoot() {},
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {},
    onCommitFiberRoot(_renderer: number, root: { current: Fiber }) {
      const seen = new WeakSet<Fiber>()
      const stack: Fiber[] = [root.current]
      while (stack.length) {
        const fiber = stack.pop()!
        seen.add(fiber)
        const name = nameOf(fiber)
        if (name && !previous.has(fiber) && fiber.flags & PERFORMED_WORK) counts.set(name, (counts.get(name) ?? 0) + 1)
        if (fiber.sibling) stack.push(fiber.sibling)
        if (fiber.child) stack.push(fiber.child)
      }
      previous = seen
    },
  }
  return {
    reset: () => counts.clear(),
    /** Render counts since the last reset, by component name. */
    get: () => Object.fromEntries(counts) as Record<string, number>,
  }
})

const navigate = vi.hoisted(() => ({ calls: [] as unknown[] }))
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => (options: unknown) => void navigate.calls.push(options) }))

const KOREAN: LanguageState = { lang: 'ko', requested: 'ko', dictionary: null, status: 'ready' }

interface Seed {
  readonly active?: [string, number][]
  readonly favorites?: string[]
  readonly view?: 'unitboard' | 'checklist'
}

function setup({ active = [], favorites = [], view = 'unitboard' }: Seed = {}) {
  const save = { active, paused: [], completed: [], completedTargets: [], presetUsed: [], cartTab: 'active', hideCompleted: false }
  const storage = createMemoryStorage({
    [STORAGE_KEYS.saveData]: JSON.stringify(save),
    [STORAGE_KEYS.favorites]: JSON.stringify(favorites),
  })
  const toasts: Toast[] = []
  const store = createNexusStore({
    catalog: getCatalog(),
    storage,
    ui: createUiStore({ nexusView: view }),
    language: createStore(KOREAN),
    effects: { vibrate() {}, clearHighlight() {}, toast: (toast: Toast) => void toasts.push(toast) },
  })
  const ui = createCodexUi()
  const { container } = render(
    <NexusStoreProvider store={store}>
      <CodexPanel ui={ui} />
    </NexusStoreProvider>,
  )
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => {
    const found = container.querySelector<T>(selector)
    if (!found) throw new Error(`no ${selector}`)
    return found
  }
  const $$ = (selector: string) => [...container.querySelectorAll<HTMLElement>(selector)]
  const card = (uid: string, prefix = '') => $(`[id="card-${prefix}${uid}"]`)
  const stepper = (uid: string, delta: 1 | -1, prefix = '') => $<HTMLButtonElement>(`[id="stepper-${prefix}${uid}"] [data-delta="${delta}"]`)
  const qty = (uid: string) => store.getSnapshot().active.get(uid) ?? 0
  const input = () => $<HTMLInputElement>('#unitSearchInput')
  return { store, storage, ui, container, toasts, $, $$, card, stepper, qty, input }
}

beforeEach(() => {
  navigate.calls.length = 0
})
afterEach(() => {
  cleanup()
})

describe('structure', () => {
  it('renders the legacy skeleton with only the shown panel filled', () => {
    const { $, $$ } = setup({ active: [['타이커스핀들레이', 3]] })
    expect($('section#panelLeft').getAttribute('aria-label')).toBe('유닛도감')
    expect($$('#unitboardTabs [role="tab"]').map((tab) => tab.id)).toEqual([
      'tab-btn-favorites',
      ...CATEGORY_TABS.map((_, index) => `tab-btn-${index}`),
    ])
    expect($$('#tabContent > .cat-group').map((panel) => [panel.id, panel.getAttribute('data-rendered')])).toEqual([
      ['cat-group-favorites', null],
      ...CATEGORY_TABS.map((tab, index) => [`cat-group-${tab.key}`, index === 0 ? '1' : null]),
    ])
    expect($('#categoryCount-0').hidden).toBe(false)
    expect($('#categoryCount-1').hidden).toBe(true)
    expect($('#archiveCategoryTitle').textContent).toBe('테바')
    expect($('[id="val-unit-타이커스핀들레이"]').textContent).toBe('3')
  })

  it('fills a panel when its tab is first shown and keeps the old one', () => {
    const { $, card } = setup()
    fireEvent.click($('#tab-btn-4'))
    expect($('#cat-group-테바').getAttribute('data-rendered')).toBe('1')
    expect($('#cat-group-저그').className).toBe('cat-group is-visible')
    expect($('#tab-btn-4').getAttribute('aria-selected')).toBe('true')
    // Restricted and one-time cards: no stepper.
    expect(card('데하카고치').className).toBe('unit-card is-excluded')
    expect(card('데하카고치').querySelector('.uc-limit')?.textContent).toBe('직접 선택 제한')
    expect(card('불새케리건').querySelector('.uc-limit')?.textContent).toBe('최대 1개')
  })

  it('marks the favorites panel stale on a toggle and refills it when shown', () => {
    const { $, $$, card } = setup({ favorites: ['나루드'] })
    fireEvent.click(card('광부').querySelector('.uc-fav-btn')!)
    expect($('#cat-group-favorites').getAttribute('data-rendered')).toBe('')
    expect($('#favoritesCount').textContent).toBe('2')
    fireEvent.click($('#tab-btn-favorites'))
    expect($('#cat-group-favorites').getAttribute('data-rendered')).toBe('1')
    expect($$('#cat-group-favorites .unit-card').map((el) => el.id)).toEqual(['card-fav-나루드', 'card-fav-광부'])
  })
})

describe('cards', () => {
  it('toggles on a card click but not on its control area or star', () => {
    const { card, qty } = setup()
    fireEvent.click(card('타이커스핀들레이').querySelector('.uc-name-row')!)
    expect(qty('타이커스핀들레이')).toBe(1)
    expect(card('타이커스핀들레이').classList.contains('active')).toBe(true)
    expect(card('타이커스핀들레이').getAttribute('aria-label')).toBe('타이커스 핀들레이 · 선택됨')
    fireEvent.click(card('타이커스핀들레이').querySelector('.uc-selection-state')!)
    fireEvent.click(card('타이커스핀들레이').querySelector('.uc-fav-btn')!)
    expect(qty('타이커스핀들레이')).toBe(1)
  })

  it('steps on a stepper press and swallows the click that ends it', () => {
    const { card, stepper, qty } = setup({ active: [['타이커스핀들레이', 3]] })
    fireEvent.pointerDown(stepper('타이커스핀들레이', 1))
    fireEvent.pointerUp(document)
    // The release over the card body: the click goes to the card, and is swallowed.
    fireEvent.click(card('타이커스핀들레이').querySelector('.uc-name-row')!, { detail: 1 })
    expect(qty('타이커스핀들레이')).toBe(4)
    fireEvent.pointerDown(stepper('타이커스핀들레이', -1), { shiftKey: true })
    fireEvent.pointerUp(document)
    fireEvent.click(stepper('타이커스핀들레이', -1), { detail: 1 })
    expect(qty('타이커스핀들레이')).toBe(0)
    expect(stepper('타이커스핀들레이', 1).disabled).toBe(true)
  })

  it('steps once on a keyboard activation of the stepper (legacy ignored it)', () => {
    const { stepper, qty } = setup({ active: [['타이커스핀들레이', 3]] })
    fireEvent.click(stepper('타이커스핀들레이', 1), { detail: 0 })
    expect(qty('타이커스핀들레이')).toBe(4)
    fireEvent.click(stepper('타이커스핀들레이', 1), { detail: 0, shiftKey: true })
    expect(qty('타이커스핀들레이')).toBe(9)
  })

  it('toggles on Enter or Space on the focused card only', () => {
    const { card, qty } = setup()
    fireEvent.keyDown(card('워필드장군'), { key: 'Enter' })
    expect(qty('워필드장군')).toBe(1)
    fireEvent.keyDown(card('워필드장군'), { key: ' ' })
    expect(qty('워필드장군')).toBe(0)
    fireEvent.keyDown(card('워필드장군').querySelector('.uc-fav-btn')!, { key: 'Enter' })
    expect(qty('워필드장군')).toBe(0)
  })
})

describe('heading', () => {
  it('selects all, deselects all and resets with a toast', () => {
    const { $, toasts, store } = setup()
    expect($<HTMLButtonElement>('#btnResetSelection').disabled).toBe(true)
    fireEvent.click($('#btnSelectAllTab'))
    expect($('#btnSelectAllTab').textContent).toContain('전체 선택 해제')
    expect($('#categoryCount-0').hidden).toBe(false)
    fireEvent.click($('#btnSelectAllTab'))
    expect(store.getSnapshot().active.size).toBe(0)
    fireEvent.click($('#tab-btn-2'))
    fireEvent.click($('#btnSelectAllTab'))
    fireEvent.click($('#btnResetSelection'))
    expect(store.getSnapshot().active.size).toBe(0)
    expect(toasts.at(-1)?.message).toMatch(/^\d+종 선택 해제됨/)
  })
})

describe('search', () => {
  it('suggests, picks with Enter, then runs and clears the input', () => {
    const { $, $$, input, qty } = setup()
    fireEvent.change(input(), { target: { value: '노바' } })
    expect($('#unitSearchSuggestions').hidden).toBe(false)
    expect($$('#unitSearchSuggestions [role="option"]').map((el) => el.textContent)).toContain('비밀 작전 노바')
    fireEvent.keyDown(input(), { key: 'ArrowDown' })
    expect(input().getAttribute('aria-activedescendant')).toBe('unit-search-option-0')
    fireEvent.keyDown(input(), { key: 'Enter' })
    expect($('#unitSearchSuggestions').hidden).toBe(true)
    const picked = input().value
    expect(picked).not.toBe('노바')
    fireEvent.keyDown(input(), { key: 'Enter' })
    expect(input().value).toBe('')
    expect(qty(picked.replace(/\s/g, ''))).toBeGreaterThan(0)
    // Already on the unit board.
    expect(navigate.calls).toEqual([])
  })

  it('closes on Escape first, and keeps the options for the arrow keys', () => {
    const { $, input } = setup()
    fireEvent.change(input(), { target: { value: '불' } })
    fireEvent.keyDown(input(), { key: 'Escape' })
    expect($('#unitSearchSuggestions').hidden).toBe(true)
    fireEvent.keyDown(input(), { key: 'ArrowUp' })
    expect($('#unitSearchSuggestions').hidden).toBe(false)
    expect(input().getAttribute('aria-activedescendant')).not.toBeNull()
  })

  it('switches to the unit board from the checklist only when something matched', () => {
    const { $, input, toasts } = setup({ view: 'checklist' })
    fireEvent.change(input(), { target: { value: '광부*2' } })
    fireEvent.click($('#btnRunUnitSearch'))
    expect(input().value).toBe('')
    expect(navigate.calls).toEqual([{ to: '/' }])
    // Legacy empties the input for any non-blank command, matched or not.
    fireEvent.change(input(), { target: { value: '없는유닛' } })
    fireEvent.click($('#btnRunUnitSearch'))
    expect(input().value).toBe('')
    expect(toasts.at(-1)).toEqual({ message: '유닛을 찾을 수 없습니다.', type: 'warn' })
    expect(navigate.calls).toHaveLength(1)
    fireEvent.change(input(), { target: { value: '   ' } })
    fireEvent.click($('#btnRunUnitSearch'))
    expect(input().value).toBe('   ')
  })
})

describe('presets', () => {
  it('runs a preset, clears the input and marks it used', () => {
    const { $, $$, input, store } = setup({ view: 'checklist' })
    fireEvent.change(input(), { target: { value: '나루드' } })
    const preset = $<HTMLButtonElement>('[data-action="runPreset"][data-preset-idx="0"]')
    fireEvent.click(preset)
    expect(input().value).toBe('')
    expect(store.getSnapshot().active.size).toBeGreaterThan(0)
    expect(preset.disabled).toBe(true)
    expect(preset.classList.contains('gohaeng-used')).toBe(true)
    expect(navigate.calls).toEqual([{ to: '/' }])
    const tabs = $$('#presetInlineTabBar .preset-inline-tab-btn')
    fireEvent.click(tabs.at(-1)!)
    expect(tabs.at(-1)!.classList.contains('active')).toBe(true)
  })
})

describe('re-renders', () => {
  it('re-renders only the changed card on a quantity change', () => {
    const { store } = setup({ active: [['타이커스핀들레이', 3], ['광부', 1]], favorites: ['광부'] })
    renders.reset()
    act(() => void store.actions.smartChange('타이커스핀들레이', 1))
    expect(renders.get()).toEqual({ UnitCard: 1 })
  })

  it('re-renders the card and its tab count on a selection', () => {
    const { store } = setup({ active: [['광부', 1]] })
    renders.reset()
    act(() => void store.actions.toggleUnit('타이커스핀들레이'))
    expect(renders.get()).toEqual({ UnitCard: 1, CategoryTab: 1 })
  })

  it('re-renders both copies of a favorite card once the favorites panel is filled', () => {
    const { store, $ } = setup({ active: [['타이커스핀들레이', 1]], favorites: ['타이커스핀들레이'] })
    fireEvent.click($('#tab-btn-favorites'))
    fireEvent.click($('#tab-btn-0'))
    renders.reset()
    act(() => void store.actions.smartChange('타이커스핀들레이', 1))
    expect(renders.get()).toEqual({ UnitCard: 2 })
    renders.reset()
    // The last selection goes: the tabs' badges and the heading's 선택 초기화 follow (Glyph:
    // the icons inside the favorites tab and the heading).
    act(() => void store.actions.toggleUnit('타이커스핀들레이'))
    expect(renders.get()).toEqual({ UnitCard: 2, CategoryTab: 1, FavoritesTab: 1, ArchiveHeading: 1, Glyph: 2 })
  })
})
