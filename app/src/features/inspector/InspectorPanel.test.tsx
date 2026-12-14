// @vitest-environment happy-dom
/**
 * The "나의 조합" aside and the materials pop-out render legacy's markup from the store and run
 * the store actions. Pixel and DOM parity against the legacy site is in
 * tests/e2e/parity-inspector.spec.ts; these pin the structure and the wiring.
 */
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createStore } from '@tanstack/react-store'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getCatalog } from '~/domain/data'
import { languageStore, type LanguageState } from '~/i18n/language'
import { NexusStoreProvider, createNexusStore, type NexusStore } from '~/state/nexus-store'
import { createMemoryStorage, type MemoryStorage } from '~/state/test-support'
import { createUiStore } from '~/state/ui'
import { loadLegacyDictionary } from '../../../vite/nexus-legacy'
import { InspectorPanel } from './InspectorPanel'
import { MaterialsPopout, STANDALONE_HTML_CLASS } from './MaterialsPopout'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..')
const KOREAN: LanguageState = { lang: 'ko', requested: 'ko', dictionary: null, status: 'ready' }

type Pairs = [string, number][]
interface Save {
  active?: Pairs
  paused?: Pairs
  completed?: Pairs
  completedTargets?: Pairs
  cartTab?: 'active' | 'paused' | 'done'
}

function saveString(save: Save): string {
  return JSON.stringify({
    active: save.active ?? [],
    paused: save.paused ?? [],
    completed: save.completed ?? [],
    selectionResetRetainedCompleted: [],
    completedTargets: save.completedTargets ?? [],
    cartTab: save.cartTab ?? 'active',
    presetUsed: [],
    hideCompleted: false,
  })
}

const CART: Save = {
  active: [
    ['특공대레이너', 2],
    ['아몬', 1],
    ['과학선', 3],
  ],
  paused: [
    ['원시케리건', 2],
    ['나루드', 1],
  ],
  completedTargets: [['구속실', 1]],
}

interface Setup {
  store: NexusStore
  storage: MemoryStorage
  container: HTMLElement
  $: (selector: string) => HTMLElement
  $$: (selector: string) => HTMLElement[]
}

function setup(save: Save | null, ui: 'aside' | 'popout' = 'aside', mode: 'main' | 'readonly' = ui === 'popout' ? 'readonly' : 'main'): Setup {
  const storage = createMemoryStorage(save ? { nexusSaveData: saveString(save) } : {})
  const store = createNexusStore({
    catalog: getCatalog(),
    mode,
    storage,
    ui: createUiStore(),
    language: languageStore,
    effects: { vibrate() {}, clearHighlight() {}, toast() {} },
  })
  storage.writes.length = 0
  const { container } = render(<NexusStoreProvider store={store}>{ui === 'aside' ? <InspectorPanel /> : <MaterialsPopout />}</NexusStoreProvider>)
  const $ = (selector: string) => {
    const found = container.querySelector<HTMLElement>(selector)
    if (!found) throw new Error(`no ${selector}`)
    return found
  }
  const $$ = (selector: string) => [...container.querySelectorAll<HTMLElement>(selector)]
  return { store, storage, container, $, $$ }
}

const text = (el: Element) => el.textContent ?? ''

beforeEach(() => {
  languageStore.setState(() => KOREAN)
})

afterEach(() => {
  cleanup()
  languageStore.setState(() => KOREAN)
})

describe('InspectorPanel: the build overview', () => {
  it('renders the legacy skeleton with an empty cart', () => {
    const { $, $$ } = setup(null)
    const aside = $('aside.build-inspector.hud-panel')
    expect(aside.getAttribute('aria-label')).toBe('나의 조합')
    expect($('section.build-overview').getAttribute('aria-label')).toBe('정수와 필요 재료')
    expect(text($('.inspector-heading > div > h2'))).toBe('나의 조합')
    expect($('.inspector-heading > .inspector-window-controls').childElementCount).toBe(0)
    const summary = $('#cartEssenceSummary.cart-essence-summary')
    expect(summary.getAttribute('aria-live')).toBe('polite')
    expect(text($('.cart-essence-title > span'))).toBe('정수 합계')
    expect($$('.cart-essence-chip').map((chip) => [chip.className, text(chip)])).toEqual([
      ['cart-essence-chip cart-essence-coral', '코랄0'],
      ['cart-essence-chip cart-essence-aiur', '아이어0'],
      ['cart-essence-chip cart-essence-zerus', '제루스0'],
    ])
    expect($('section#panelCostboard.panel-costboard').getAttribute('aria-label')).toBe('필요 재료')
    expect(($('details.build-materials') as HTMLDetailsElement).open).toBe(true)
    const toggle = $('summary > .build-material-actions > button#buildMaterialModeBtn.build-material-mode-btn')
    expect(toggle.dataset.action).toBe('toggleBuildMaterialMode')
    expect(toggle.getAttribute('aria-pressed')).toBe('false')
    expect(text($('.build-material-mode-label'))).toBe('전체재료 전환')
    expect($('.build-material-mode-icon').getAttribute('aria-hidden')).toBe('true')
    expect(text($('.disclosure-chevron'))).toBe('⌄')
    const grid = $('.panel-section.costboard-section > #costboardGrid')
    expect(grid.className).toBe('costboard-grid')
    expect(grid.children).toHaveLength(20)
  })

  it('draws the slots: empty values, 공허포격기 "-", tone classes and display:block names', () => {
    const { $, $$ } = setup(null)
    const first = $('#vslot-전쟁광')
    expect(first.className).toBe('costboard-slot is-magic-slot')
    expect($('#vslot-전쟁광 > .costboard-val').childNodes).toHaveLength(0)
    expect($('#vslot-전쟁광 > .costboard-name#name-전쟁광').style.display).toBe('block')
    expect(text($('#vslot-공허포격기 > .costboard-val'))).toBe('-')
    expect(text($('#name-공허포격기'))).toBe('공허포격기')
    expect($('#vslot-자동포탑').className).toBe('costboard-slot is-skill-slot')
    expect($$('#costboardGrid > .costboard-slot.active')).toHaveLength(0)
  })

  it('shows the essence of the current tab and the remaining materials', () => {
    const { $, $$ } = setup({ ...CART, completed: [['전쟁광', 1]] })
    expect($$('.cart-essence-value').map(text)).not.toEqual(['0', '0', '0'])
    const active = $$('#costboardGrid > .costboard-slot.active')
    expect(active.length).toBeGreaterThan(0)
    for (const slot of active) expect(Number(text(slot.querySelector('.costboard-val')!))).toBeGreaterThan(0)
  })

  it('switches to the full-materials view without toggling the disclosure', () => {
    const { $, store, storage } = setup(CART)
    const toggle = $('#buildMaterialModeBtn')
    const event = new MouseEvent('click', { bubbles: true, cancelable: true })
    act(() => {
      toggle.dispatchEvent(event)
    })
    expect(event.defaultPrevented).toBe(true)
    expect(store.ui.get().materialsExpanded).toBe(true)
    expect(toggle.getAttribute('aria-pressed')).toBe('true')
    expect(text($('.build-material-mode-label'))).toBe('핵심재료 전환')
    expect($('#costboardGrid').className).toBe('costboard-grid is-expanded')
    expect($('#costboardGrid').children).toHaveLength(40)
    expect($('#vslot-ares > #name-ares').textContent).toBe('ARES')
    fireEvent.click(toggle)
    expect($('#costboardGrid').children).toHaveLength(20)
    expect(storage.writes).toEqual([])
  })
})

describe('InspectorPanel: the cart', () => {
  it('lists the 선택 tab with steppers, one-time quantities and row actions', () => {
    const { $, $$ } = setup(CART)
    expect($('section#panelCart.panel-cart').getAttribute('aria-label')).toBe('선택 유닛')
    expect(text($('.cart-list-heading > h3'))).toBe('선택 유닛')
    const tabs = $$('#cartTabBar.cart-tab-bar > button.cart-tab-btn')
    expect(tabs.map((tab) => [tab.className, tab.dataset.action, tab.dataset.tab, tab.firstChild?.nodeValue, text(tab.querySelector('span')!)])).toEqual([
      ['cart-tab-btn active', 'switchCartTab', 'active', '선택 ', '3'],
      ['cart-tab-btn ', 'switchCartTab', 'paused', '보류 ', '2'],
      ['cart-tab-btn ', 'switchCartTab', 'done', '완료 ', '1'],
    ])
    expect($$('.cart-tab-cnt').map((span) => span.className)).toEqual(['cart-tab-cnt ', 'cart-tab-cnt paused', 'cart-tab-cnt done'])
    const bulk = $$('#cartHeaderActions > .cart-tab-action-row > button')
    expect(bulk.map((b) => [b.className, b.dataset.action, text(b), b.hasAttribute('disabled')])).toEqual([
      ['cart-tab-action-btn', 'pauseAllActiveUnits', '전체 보류', false],
      ['cart-tab-action-btn is-danger', 'clearCartItems', '전체 제거', false],
    ])
    expect(bulk[0]!.querySelector('use')!.getAttribute('href')).toBe('#uiPauseGlyph')
    // Display order: one-time first, then grade (히든 above 레전드).
    const rows = $$('#cartListArea.cart-list-area > .cart-item')
    expect(rows.map((row) => row.id)).toEqual(['ci-아몬', 'ci-과학선', 'ci-특공대레이너'])
    expect(rows.every((row) => row.className === 'cart-item')).toBe(true)
    expect(text($('#ci-아몬 .ci-onetime'))).toBe('×1')
    expect($('#ci-아몬').querySelector('.cart-item-stepper')).toBeNull()
    const stepper = $$('#ci-특공대레이너 > .cart-item-stepper > *')
    expect(stepper.map((el) => [el.tagName, el.dataset.action ?? el.className, el.dataset.delta ?? el.id, text(el)])).toEqual([
      ['BUTTON', 'smartChange', '-1', '-'],
      ['SPAN', 'ci-val', 'ci-val-특공대레이너', '2'],
      ['BUTTON', 'smartChange', '1', '+'],
    ])
    const grade = $('#ci-특공대레이너 > .cart-unit-info > .cart-item-grade > span.gtag')
    expect([grade.className, text(grade)]).toEqual(['gtag grade-레전드', '레전드'])
    const name = $('#ci-특공대레이너 .cart-item-name')
    expect([name.className, name.style.color, text(name)]).toEqual(['cart-item-name', 'var(--grade-legend)', '특공대 레이너'])
    const pause = $('#ci-특공대레이너 > button.cart-item-pause-btn')
    expect([pause.dataset.action, pause.dataset.uid, pause.getAttribute('aria-label'), pause.title]).toEqual(['pauseCartItem', '특공대레이너', '보류', '보류'])
    const del = $('#ci-특공대레이너 > button.cart-item-del')
    expect([del.dataset.action, del.dataset.uid, del.getAttribute('aria-label'), del.title]).toEqual(['removeActiveUnit', '특공대레이너', '제거', '제거'])
    expect([...$('#ci-특공대레이너').children].map((el) => el.className)).toEqual(['cart-unit-info', 'cart-item-stepper', 'cart-item-pause-btn', 'cart-item-del'])
  })

  it('lists the 보류 and 완료 tabs with their row ids, classes and restore buttons', () => {
    const paused = setup({ ...CART, cartTab: 'paused' })
    expect(paused.$$('#cartListArea > .cart-item').map((row) => [row.id, row.className])).toEqual([
      ['cip-나루드', 'cart-item cart-item-paused'],
      ['cip-원시케리건', 'cart-item cart-item-paused'],
    ])
    // A paused one-time unit shows no quantity at all; others show ×n.
    expect([...paused.$('#cip-나루드').children].map((el) => el.className)).toEqual(['cart-unit-info', 'cart-done-restore-hint', 'cart-item-del'])
    expect(text(paused.$('#cip-원시케리건 .ci-onetime'))).toBe('×2')
    const restore = paused.$('#cip-원시케리건 > .cart-done-restore-hint')
    expect([restore.dataset.action, restore.getAttribute('aria-label'), restore.title]).toEqual(['restorePausedUnit', '복구', '복구'])
    expect(paused.$('#cip-원시케리건 > .cart-item-del').dataset.action).toBe('removePausedUnit')
    expect(paused.$$('#cartHeaderActions button').map((b) => b.dataset.action)).toEqual(['restoreAllPausedUnits', 'clearCartItems'])
    expect(paused.$('#cartHeaderActions button use').getAttribute('href')).toBe('#dpsUiResetGlyph')
    cleanup()

    const done = setup({ ...CART, cartTab: 'done' })
    const row = done.$('#cid-구속실')
    expect(row.className).toBe('cart-item cart-item-done')
    expect(done.$('#cid-구속실 .cart-item-name').className).toBe('cart-item-name done-name')
    expect(text(done.$('#cid-구속실 .ci-onetime'))).toBe('×1')
    expect(done.$('#cid-구속실 > .cart-done-restore-hint').dataset.action).toBe('restoreUnit')
    expect(done.$('#cid-구속실 > .cart-item-del').dataset.action).toBe('removeCompletedUnit')
    expect(text(done.$('.build-material-mode-label'))).toBe('전체재료 전환')
  })

  it('shows the empty states, with the 보류 hint on an empty 선택 tab', () => {
    const empty = setup(null)
    expect(empty.$$('#cartHeaderActions button').every((b) => b.hasAttribute('disabled'))).toBe(true)
    const msg = empty.$('#cartListArea > .cart-empty-msg')
    expect([...msg.childNodes].map((n) => n.nodeName)).toEqual(['#text', 'BR', 'SPAN'])
    expect(msg.firstChild!.nodeValue).toBe('선택된 유닛이 없습니다.')
    expect(text(empty.$('.cart-empty-sub'))).toBe('목표 유닛을 선택하면 여기에 표시됩니다.')
    cleanup()

    const withPaused = setup({ paused: [['원시케리건', 1]] })
    expect(text(withPaused.$('.cart-empty-sub'))).toBe('보류 탭에서 복구하면 다시 계산에 포함됩니다.')
    fireEvent.click(withPaused.$('[data-tab="done"]'))
    expect(withPaused.$('.cart-empty-msg').firstChild!.nodeValue).toBe('완료된 유닛이 없습니다.')
    expect(text(withPaused.$('.cart-empty-sub'))).toBe('목표 완료 시 이곳으로 이동됩니다.')
    fireEvent.click(withPaused.$('[data-tab="paused"]'))
    expect(withPaused.$$('#cartListArea > .cart-item')).toHaveLength(1)
  })

  it('switches tabs without saving, then saves the tab with the next commit', () => {
    const { $, store, storage } = setup(CART)
    fireEvent.click($('[data-tab="paused"]'))
    expect(store.getSnapshot().cartTab).toBe('paused')
    expect($('[data-tab="paused"]').className).toBe('cart-tab-btn active')
    expect(storage.writes).toEqual([])
    fireEvent.click($('#cip-원시케리건 > .cart-done-restore-hint'))
    expect(store.getSnapshot().active.get('원시케리건')).toBe(2)
    expect(storage.writes).toHaveLength(1)
    expect(JSON.parse(storage.writes[0]![1]).cartTab).toBe('paused')
  })

  it('runs every row action', () => {
    const { $, store } = setup(CART)
    const snap = () => store.getSnapshot()
    fireEvent.click($('#ci-과학선 .cart-item-pause-btn'))
    expect(snap().paused.get('과학선')).toBe(3)
    fireEvent.click($('#ci-특공대레이너 .cart-item-del'))
    expect(snap().active.has('특공대레이너')).toBe(false)
    fireEvent.click($('[data-tab="paused"]'))
    fireEvent.click($('#cip-나루드 .cart-item-del'))
    expect(snap().paused.has('나루드')).toBe(false)
    fireEvent.click($('[data-tab="done"]'))
    fireEvent.click($('#cid-구속실 .cart-done-restore-hint'))
    expect(snap().completedTargets.size).toBe(0)
    expect(snap().active.get('구속실')).toBe(1)
  })

  it('removes a 완료 row', () => {
    const { $, store } = setup({ ...CART, cartTab: 'done' })
    fireEvent.click($('#cid-구속실 .cart-item-del'))
    expect(store.getSnapshot().completedTargets.size).toBe(0)
    expect(store.getSnapshot().active.has('구속실')).toBe(false)
  })

  it('runs the bulk actions of each tab', () => {
    const { $, store } = setup(CART)
    const snap = () => store.getSnapshot()
    fireEvent.click($('[data-action="pauseAllActiveUnits"]'))
    expect(snap().active.size).toBe(0)
    expect(snap().paused.size).toBe(5)
    fireEvent.click($('[data-tab="paused"]'))
    fireEvent.click($('[data-action="restoreAllPausedUnits"]'))
    expect(snap().paused.size).toBe(0)
    fireEvent.click($('[data-tab="done"]'))
    fireEvent.click($('[data-action="restoreAllCompletedUnits"]'))
    expect(snap().completedTargets.size).toBe(0)
    fireEvent.click($('[data-tab="active"]'))
    fireEvent.click($('[data-action="clearCartItems"]'))
    expect(snap().active.size).toBe(0)
    expect($('[data-action="clearCartItems"]').hasAttribute('disabled')).toBe(true)
  })

  it('steps once per pointer press and once per keyboard activation', () => {
    const { $, store } = setup(CART)
    const qty = () => store.getSnapshot().active.get('특공대레이너')
    const plus = () => $('#ci-특공대레이너 [data-delta="1"]')
    fireEvent.pointerDown(plus())
    fireEvent.pointerUp(document)
    // The click that ends a pointer press does not step again.
    fireEvent.click(plus(), { detail: 1 })
    expect(qty()).toBe(3)
    expect(text($('#ci-val-특공대레이너'))).toBe('3')
    fireEvent.click(plus(), { detail: 0 })
    expect(qty()).toBe(4)
    fireEvent.pointerDown($('#ci-특공대레이너 [data-delta="-1"]'))
    fireEvent.pointerUp(document)
    expect(qty()).toBe(3)
  })
})

describe('InspectorPanel in English', () => {
  it('renders the legacy translations', () => {
    languageStore.setState(() => ({ lang: 'en', requested: 'en', dictionary: loadLegacyDictionary(repoRoot), status: 'ready' }))
    const { $, $$ } = setup(CART)
    expect($('aside').getAttribute('aria-label')).toBe('My Combinations')
    expect(text($('h2'))).toBe('My Combinations')
    expect(text($('.cart-essence-title'))).toBe('Essence Total')
    expect($$('.cart-essence-label').map(text)).toEqual(['Korhal', 'Aiur', 'Zerus'])
    expect(text($('.build-material-mode-label'))).toBe('Show All Materials')
    expect(text($('#name-공허포격기'))).toBe('Void Ray')
    expect($$('.cart-tab-btn').map((tab) => tab.firstChild?.nodeValue)).toEqual(['Selected ', 'On Hold ', 'Done '])
    expect(text($('#ci-특공대레이너 .gtag'))).toBe('Legend')
    expect(text($('#ci-특공대레이너 .cart-item-name'))).not.toMatch(/[가-힣]/)
    expect($('#ci-특공대레이너 .cart-item-pause-btn').title).toBe('On Hold')
    expect($$('#cartHeaderActions span').map(text)).toEqual(['Hold All', 'Remove All'])
  })
})

describe('MaterialsPopout', () => {
  it('shows only the build overview, with the close button, in the standalone document', () => {
    const before = document.title
    const { $, container, store } = setup(CART, 'popout')
    expect(store.mode).toBe('readonly')
    expect(document.documentElement.classList.contains(STANDALONE_HTML_CLASS)).toBe(true)
    expect(document.title).toBe('나의 조합 · 필요 재료 | 개복디 넥서스')
    expect($('main#mainLayout').className).toBe('main-layout view-unitboard')
    expect($('main > aside.build-inspector.hud-panel').getAttribute('aria-label')).toBe('나의 조합')
    expect(container.querySelector('#panelCart')).toBeNull()
    const close = $('.inspector-window-controls > button#btnBuildStandalone')
    expect({
      class: close.className,
      action: close.dataset.action,
      label: close.getAttribute('aria-label'),
      title: close.title,
      popup: close.getAttribute('aria-haspopup'),
      controls: close.getAttribute('aria-controls'),
      expanded: close.getAttribute('aria-expanded'),
      tooltip: close.dataset.nexusTooltip,
      glyph: close.querySelector('svg.ui-x-glyph use')?.getAttribute('href'),
    }).toEqual({
      class: 'ui-x-button',
      action: 'closeBuildStandaloneWindow',
      label: '독립 창 닫기',
      title: '독립 창 닫기',
      popup: 'menu',
      controls: 'independentWindowMenu',
      expanded: 'false',
      tooltip: '독립창 선택',
      glyph: '#uiCloseGlyph',
    })
    cleanup()
    expect(document.documentElement.classList.contains(STANDALONE_HTML_CLASS)).toBe(false)
    expect(document.title).toBe(before)
  })

  it('translates its title in English', () => {
    languageStore.setState(() => ({ lang: 'en', requested: 'en', dictionary: loadLegacyDictionary(repoRoot), status: 'ready' }))
    const { $ } = setup(CART, 'popout')
    expect(document.title).toBe('My Combinations · Required Materials | Gaebokdi NEXUS')
    expect($('#btnBuildStandalone').getAttribute('aria-label')).toBe('Close Pop-out Window')
    expect($('#btnBuildStandalone').dataset.nexusTooltip).toBe('Pop-out Windows')
  })

  it('follows the main window and never writes', () => {
    const { $, $$, storage } = setup({ ...CART, cartTab: 'done' }, 'popout')
    const values = () => $$('.cart-essence-value').map(text)
    const doneTab = values()
    act(() => storage.external('nexusSaveData', saveString({ ...CART, cartTab: 'active' })))
    expect(values()).not.toEqual(doneTab)
    act(() => storage.external('nexusSaveData', saveString({})))
    expect(values()).toEqual(['0', '0', '0'])
    expect($$('#costboardGrid > .costboard-slot.active')).toHaveLength(0)
    fireEvent.click($('#buildMaterialModeBtn'))
    expect($('#costboardGrid').children).toHaveLength(40)
    expect(storage.writes).toEqual([])
  })
})
