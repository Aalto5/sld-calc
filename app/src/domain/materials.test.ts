/**
 * Differential tests of ./materials against nexus/app.js in the legacy VM harness: totals,
 * flattening, the full-materials assembly, and the board exactly as the legacy render code draws
 * it (renderCostboardAtoms, updateCostboard and setBuildMaterialMode on a small fake DOM). The
 * last block drives real user actions through the legacy update pipeline and checks the board
 * and the essence summary (./essence) it draws after each one.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { NEXUS_USER_CONFIG, UNIT_DATABASE } from 'virtual:nexus-legacy/data'
import { fromLegacy, loadLegacyNexus, type LegacyRuntime } from '../../tests/legacy/harness'
import { createCatalog, type Catalog, type UnitRow } from './catalog'
import { getCatalog } from './data'
import { buildCartEssenceSummary, type CartEssenceSummaryView } from './essence'
import {
  COSTBOARD_DISPLAY_ATOMS,
  COSTBOARD_DISPLAY_SLOT_DEFS,
  MATERIAL_ALL_ATOMS,
  buildMaterialsBoard,
  calculateCostboardAtomTotals,
  calculateExpandedMaterialTotals,
  flattenUnitToAtoms,
  getExpandedCoreRecipe,
  getExpandedCostboardSlots,
  type AtomCounts,
  type CostboardTotals,
  type MaterialsBoardView,
} from './materials'
import { CART_TABS, COSTBOARD_ATOMS, LEGACY_COMPLETION_ATOMS, VOID_RAY_ATOM, clean, isValidCartTab, type UnitId } from './system'

type Entries = readonly (readonly [UnitId, number])[]

interface SelectionState {
  readonly active: Entries
  readonly completed: Entries
}

const toMap = (entries: Entries) => new Map(entries)

/** Seeded PRNG (mulberry32), so every run checks the same states. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Just enough of an element for the legacy costboard code. */
class FakeElement {
  text = ''
  html = ''
  readonly classes = new Set<string>()
  readonly attributes = new Map<string, string>()
  readonly style: Record<string, string> = {}
  /** querySelector results by selector. */
  readonly parts = new Map<string, FakeElement>()
  onInnerHTML: ((html: string) => void) | null = null
  readonly classList = {
    add: (...names: string[]) => names.forEach((name) => this.classes.add(name)),
    remove: (...names: string[]) => names.forEach((name) => this.classes.delete(name)),
    toggle: (name: string, force?: boolean) => {
      const on = force ?? !this.classes.has(name)
      if (on) this.classes.add(name)
      else this.classes.delete(name)
      return on
    },
    contains: (name: string) => this.classes.has(name),
  }
  get textContent() {
    return this.text
  }
  set textContent(value: string) {
    this.text = String(value)
  }
  get innerText() {
    return this.text
  }
  set innerText(value: string) {
    this.text = String(value)
  }
  get innerHTML() {
    return this.html
  }
  set innerHTML(value: string) {
    this.html = String(value)
    this.onInnerHTML?.(this.html)
  }
  setAttribute(name: string, value: string) {
    this.attributes.set(name, String(value))
  }
  querySelector(selector: string) {
    return this.parts.get(selector) ?? null
  }
}

/** What the legacy DOM shows for the board. */
interface DisplayedBoard {
  expanded: boolean
  toggleLabel: string
  pressed: string | undefined
  slots: { id: string; toneClass: string; label: string; text: string; active: boolean }[]
}

/** What the legacy DOM shows in #cartEssenceSummary. */
interface DisplayedSummary {
  title: string
  chips: { id: string; label: string; text: string }[]
}

// The whole legacy slot template; any other markup fails the parse below.
const SLOT_MARKUP =
  /<div class="costboard-slot ([^"]*)" id="vslot-([^"]*)"><div class="costboard-val"><\/div><div class="costboard-name" id="name-([^"]*)">([^<]*)<\/div><\/div>/g
const unescapeHtml = (text: string) =>
  text.replace(/&(lt|gt|quot|amp);/g, (_, entity: string) => ({ lt: '<', gt: '>', quot: '"', amp: '&' })[entity] ?? '')

// The whole renderCartEssenceSummary template, as in essence.test.ts.
const SUMMARY_MARKUP = /^<div class="cart-essence-title"><span>([^<]*)<\/span><\/div><div class="cart-essence-chips">(.*)<\/div>$/
const SUMMARY_CHIP =
  /<span class="cart-essence-chip cart-essence-(\w+)"><span class="cart-essence-label">([^<]*)<\/span><span class="cart-essence-value">([^<]*)<\/span><\/span>/g

function parseSummary(html: string): DisplayedSummary {
  const match = SUMMARY_MARKUP.exec(html)
  if (!match) throw new Error(`legacy essence summary not understood: ${html}`)
  const [, title = '', body = ''] = match
  const chips = [...body.matchAll(SUMMARY_CHIP)]
  if (chips.map(([whole]) => whole).join('') !== body) throw new Error(`legacy essence chips not understood: ${body}`)
  return { title, chips: chips.map(([, id = '', label = '', text = '']) => ({ id, label, text })) }
}

/**
 * Fake DOM of the board (#costboardGrid, #buildMaterialModeBtn and the slots) and of
 * #cartEssenceSummary. Other ids still go to the harness's own document stub.
 */
class LegacyBoardDom {
  private readonly elements = new Map<string, FakeElement>()
  private readonly grid = new FakeElement()
  private readonly toggle = new FakeElement()
  private readonly toggleLabel = new FakeElement()
  private readonly summary = new FakeElement()
  private slots: { id: string; toneClass: string; label: string; element: FakeElement; value: FakeElement }[] = []

  constructor(runtime: LegacyRuntime) {
    this.toggle.parts.set('.build-material-mode-label', this.toggleLabel)
    this.grid.onInnerHTML = (html) => this.parseGrid(html)
    this.elements.set('costboardGrid', this.grid)
    this.elements.set('buildMaterialModeBtn', this.toggle)
    this.elements.set('cartEssenceSummary', this.summary)
    const document = runtime.context.document
    const fallback: (id: string) => unknown = document.getElementById
    document.getElementById = (id: string) => this.elements.get(id) ?? fallback.call(document, id)
  }

  private parseGrid(html: string) {
    for (const slot of this.slots) this.elements.delete(`vslot-${slot.id}`)
    this.slots = []
    let parsed = ''
    for (const [whole, toneClass = '', id = '', nameId = '', label = ''] of html.matchAll(SLOT_MARKUP)) {
      if (nameId !== id) throw new Error(`legacy slot ids differ: ${whole}`)
      const element = new FakeElement()
      const value = new FakeElement()
      element.classList.add('costboard-slot', ...toneClass.split(' '))
      element.parts.set('.costboard-val', value)
      element.parts.set('.costboard-name', new FakeElement())
      this.elements.set(`vslot-${id}`, element)
      this.slots.push({ id, toneClass, label: unescapeHtml(label), element, value })
      parsed += whole
    }
    if (parsed !== html) throw new Error(`legacy costboard markup not understood: ${html}`)
  }

  read(): DisplayedBoard {
    return {
      expanded: this.grid.classes.has('is-expanded'),
      toggleLabel: this.toggleLabel.text,
      pressed: this.toggle.attributes.get('aria-pressed'),
      slots: this.slots.map((slot) => ({
        id: slot.id,
        toneClass: slot.toneClass,
        label: slot.label,
        text: slot.value.text,
        active: slot.element.classes.has('active'),
      })),
    }
  }

  readSummary(): DisplayedSummary {
    return parseSummary(this.summary.html)
  }
}

interface LegacyTotalsOptions {
  activeSource: Map<UnitId, number>
  targetMap?: Readonly<Record<string, number>>
  preferRecipeAtoms?: boolean
}

/** Typed handles on the legacy closure. Module state is set per case and reset afterwards. */
class LegacyMaterials {
  private readonly runtime: LegacyRuntime
  private readonly newMap: (entries: Entries) => Map<UnitId, number>
  private readonly activeUnits: Map<UnitId, number>
  private readonly completedUnits: Map<UnitId, number>
  private readonly totalsFn: (completed: Map<UnitId, number>, atoms: readonly string[], options: LegacyTotalsOptions) => CostboardTotals
  private readonly dom: LegacyBoardDom

  constructor(runtime: LegacyRuntime) {
    this.runtime = runtime
    this.newMap = this.eval('(entries) => new Map(entries)')
    this.activeUnits = this.eval('activeUnits')
    this.completedUnits = this.eval('completedUnits')
    this.totalsFn = this.eval('calculateCostboardAtomTotals')
    this.dom = new LegacyBoardDom(runtime)
    this.eval('renderCostboardAtoms()')
    // One round trip so the toggle's label and aria-pressed come from the legacy code.
    this.setExpanded(true)
    this.setExpanded(false)
  }

  /** Evaluates code inside the legacy closure (any binding is in scope). */
  eval<T>(code: string): T {
    return this.runtime.nx.eval(code)
  }

  /** A Map of the VM realm: legacy checks `instanceof Map` on activeSource. */
  vmMap(entries: Entries): Map<UnitId, number> {
    return this.newMap(entries)
  }

  setState(state: SelectionState) {
    this.activeUnits.clear()
    this.completedUnits.clear()
    for (const [uid, qty] of state.active) this.activeUnits.set(uid, qty)
    for (const [uid, qty] of state.completed) this.completedUnits.set(uid, qty)
  }

  reset() {
    this.setState({ active: [], completed: [] })
    this.setExpanded(false)
  }

  private setExpanded(expanded: boolean) {
    if (this.eval<boolean>('_buildMaterialsExpanded') !== expanded) this.eval(`setBuildMaterialMode(${expanded})`)
  }

  totals(completed: Entries, atoms: readonly string[], options: { active: Entries; targetMap?: Record<string, number>; prefer?: boolean }) {
    return fromLegacy(
      this.totalsFn(this.vmMap(completed), atoms, {
        activeSource: this.vmMap(options.active),
        targetMap: options.targetMap,
        preferRecipeAtoms: options.prefer,
      }),
    )
  }

  /** What the core board reads: calculateCostboardAtomTotals() over the module state. */
  coreTotals(): CostboardTotals {
    return fromLegacy(this.eval('calculateCostboardAtomTotals()'))
  }

  expandedTotals(): CostboardTotals {
    return fromLegacy(this.eval('calculateExpandedMaterialTotals(activeUnits)'))
  }

  voidRayRequired(): number | undefined {
    return this.eval(`calculateBoardRequirements().reqMap.get(${JSON.stringify(VOID_RAY_ATOM)})`)
  }

  coreRecipe(rawId: string): [string, number][] {
    return fromLegacy(this.eval<(id: string) => [string, number][]>('getExpandedCoreRecipe')(rawId))
  }

  /** The entries legacy flattenUnitToAtoms produced, read back from its flatten cache. */
  flattenEntries(uid: UnitId, qty: number, atoms: readonly string[], prefer: boolean): [string, number][] | undefined {
    this.eval('_costboardTotalsCache.clear()')
    this.totalsFn(this.vmMap([[uid, qty]]), atoms, { activeSource: this.vmMap([]), preferRecipeAtoms: prefer })
    const list = (atoms.length ? atoms : COSTBOARD_ATOMS).filter(Boolean)
    const key = `${list.join('\x1f')}::${prefer ? 1 : 0}::${uid}:${qty}`
    const cache = this.eval<Map<string, [string, number][]>>('_costboardFlattenCache')
    return cache.has(key) ? fromLegacy(cache.get(key)) : undefined
  }

  /** Runs the legacy render for the current state and reads the fake DOM back. */
  board(expanded: boolean): DisplayedBoard {
    if (this.eval<boolean>('_buildMaterialsExpanded') !== expanded) this.setExpanded(expanded)
    else this.eval('updateCostboard()')
    return this.dom.read()
  }

  /** The board and essence summary as the legacy code last drew them; renders nothing. */
  displayed(): { board: DisplayedBoard; summary: DisplayedSummary } {
    return { board: this.dom.read(), summary: this.dom.readSummary() }
  }

  /** Wraps updateCostboard and renderCartEssenceSummary to record the state each draw reads. */
  recordDraws() {
    this.eval(`(() => {
      const entries = (map) => JSON.stringify([...map])
      const drawBoard = updateCostboard, drawSummary = renderCartEssenceSummary
      updateCostboard = function (totals, requirements) {
        window.__boardDraw = JSON.stringify({ expanded: _buildMaterialsExpanded, active: entries(activeUnits), completed: entries(completedUnits),
          voidRayRequired: (requirements || calculateBoardRequirements()).reqMap.get(VOID_RAY_ID) ?? 0 })
        return drawBoard.apply(this, arguments)
      }
      renderCartEssenceSummary = function () {
        window.__summaryDraw = JSON.stringify({ cartTab: _cartTab, active: entries(activeUnits), paused: entries(pausedUnits), completedTargets: entries(completedTargets) })
        return drawSummary.apply(this, arguments)
      }
    })()`)
  }

  /** The state the last recorded board draw read. */
  boardDraw(): { expanded: boolean; active: Entries; completed: Entries; voidRayRequired: number } {
    const draw = JSON.parse(this.eval<string>('window.__boardDraw'))
    return { ...draw, active: JSON.parse(draw.active), completed: JSON.parse(draw.completed) }
  }

  /** The state the last recorded essence summary draw read. */
  summaryDraw(): { cartTab: string; active: Entries; paused: Entries; completedTargets: Entries } {
    const draw = JSON.parse(this.eval<string>('window.__summaryDraw'))
    return { cartTab: draw.cartTab, active: JSON.parse(draw.active), paused: JSON.parse(draw.paused), completedTargets: JSON.parse(draw.completedTargets) }
  }

  /** Entries of a legacy map now. */
  entries(name: 'activeUnits' | 'completedUnits' | 'pausedUnits' | 'completedTargets'): Entries {
    return fromLegacy(this.eval<[UnitId, number][]>(`[...${name}]`))
  }
}

const catalog = getCatalog()
const legacy = new LegacyMaterials(loadLegacyNexus())

afterEach(() => legacy.reset())

const ordered = (totals: CostboardTotals) => ({
  target: Object.entries(totals.targetMap),
  completed: Object.entries(totals.completedMap),
  remaining: Object.entries(totals.remainingMap),
})

const nonZero = (counts: AtomCounts) => Object.fromEntries(Object.entries(counts).filter(([, qty]) => qty !== 0))

/** The core, the recipe-preferred full and the expanded totals of a state, ported vs legacy. */
function expectTotalsParity(state: SelectionState, cat: Catalog = catalog, lm: LegacyMaterials = legacy) {
  const context = JSON.stringify(state)
  const active = toMap(state.active)
  const completed = toMap(state.completed)
  lm.setState(state)
  expect(ordered(calculateCostboardAtomTotals(cat, { active, completed })), `core ${context}`).toEqual(ordered(lm.coreTotals()))
  expect(
    ordered(calculateCostboardAtomTotals(cat, { active, completed, atoms: MATERIAL_ALL_ATOMS, preferRecipeAtoms: true })),
    `full ${context}`,
  ).toEqual(ordered(lm.totals(state.completed, MATERIAL_ALL_ATOMS, { active: state.active, prefer: true })))
  expect(ordered(calculateExpandedMaterialTotals(cat, { active, completed })), `expanded ${context}`).toEqual(ordered(lm.expandedTotals()))
}

const displayOf = (view: MaterialsBoardView): DisplayedBoard => ({
  expanded: view.expanded,
  toggleLabel: view.toggleLabel,
  pressed: String(view.expanded),
  slots: view.slots.map(({ id, toneClass, label, text, active }) => ({ id, toneClass, label, text, active })),
})

/** The board view model vs what the legacy render shows, plus the numbers behind each slot. */
function expectBoardParity(state: SelectionState, expanded: boolean): MaterialsBoardView {
  const context = `${expanded ? 'full' : 'core'} ${JSON.stringify(state)}`
  legacy.setState(state)
  const voidRayRequired = legacy.voidRayRequired()
  const view = buildMaterialsBoard(catalog, {
    expanded,
    active: toMap(state.active),
    completed: toMap(state.completed),
    voidRayRequired: voidRayRequired ?? 0,
  })
  expect(displayOf(view), context).toEqual(legacy.board(expanded))

  const totals = expanded ? legacy.expandedTotals() : legacy.coreTotals()
  const atoms = (expanded ? getExpandedCostboardSlots() : COSTBOARD_DISPLAY_SLOT_DEFS).flatMap((slot) => slot.atoms)
  expect(view.slots.map((slot) => slot.atom), context).toEqual(atoms)
  for (const slot of view.slots) {
    if (!expanded && slot.isVoidRay) {
      expect([slot.target, slot.completed, slot.remaining, slot.value], context).toEqual([null, null, null, Math.max(0, voidRayRequired || 0)])
    } else {
      expect([slot.target, slot.completed, slot.remaining], `${context} ${slot.atom}`).toEqual([
        totals.targetMap[slot.atom],
        totals.completedMap[slot.atom],
        totals.remainingMap[slot.atom],
      ])
      expect(slot.value, `${context} ${slot.atom}`).toBe(totals.remainingMap[slot.atom] || 0)
    }
    expect(slot.isVoidRay).toBe(slot.atom === VOID_RAY_ATOM)
    expect(slot.empty).toBe(slot.text === '')
  }
  return view
}

function expectFullParity(state: SelectionState) {
  expectTotalsParity(state)
  expectBoardParity(state, false)
  expectBoardParity(state, true)
}

const slotText = (view: MaterialsBoardView) => Object.fromEntries(view.slots.filter((slot) => slot.text).map((slot) => [slot.atom, slot.text]))

describe('materials constants', () => {
  it('match the legacy slot definitions and atom lists', () => {
    expect(COSTBOARD_DISPLAY_SLOT_DEFS).toEqual(fromLegacy(legacy.eval('COSTBOARD_DISPLAY_SLOT_DEFS')))
    expect(COSTBOARD_DISPLAY_ATOMS).toEqual(fromLegacy(legacy.eval('COSTBOARD_DISPLAY_ATOMS')))
    expect(MATERIAL_ALL_ATOMS).toEqual(fromLegacy(legacy.eval('MATERIAL_ALL_ATOMS')))
    expect(getExpandedCostboardSlots()).toEqual(fromLegacy(legacy.eval('getExpandedCostboardSlots()')))
    expect(COSTBOARD_DISPLAY_SLOT_DEFS).toHaveLength(20)
    expect(getExpandedCostboardSlots()).toHaveLength(40)
    expect(COSTBOARD_DISPLAY_ATOMS).toContain(VOID_RAY_ATOM)
    expect(COSTBOARD_DISPLAY_ATOMS).not.toContain('갓오타')
    expect(COSTBOARD_DISPLAY_ATOMS).not.toContain('메시브')
  })

  it('are frozen', () => {
    for (const slots of [COSTBOARD_DISPLAY_SLOT_DEFS, getExpandedCostboardSlots()]) {
      expect(Object.isFrozen(slots)).toBe(true)
      for (const slot of slots) expect(Object.isFrozen(slot) && Object.isFrozen(slot.atoms)).toBe(true)
    }
    expect(Object.isFrozen(COSTBOARD_DISPLAY_ATOMS) && Object.isFrozen(MATERIAL_ALL_ATOMS)).toBe(true)
  })
})

describe('hand-picked cases (research maps)', () => {
  it('말라쉬 ×2 needs 알라라크 twice but its tool 드라켄 레이저 천공기 once', () => {
    const state: SelectionState = { active: [['말라쉬', 2]], completed: [] }
    expectFullParity(state)
    const { targetMap } = calculateCostboardAtomTotals(catalog, { active: toMap(state.active) })
    expect(nonZero(targetMap)).toEqual({ 전쟁광: 2, 암흑광전사: 18, 저격수: 2, 코브라: 2, 암흑고위기사: 26, 망치경호대: 4, 공성파괴단: 5, 암흑집정관: 12 })
  })

  it('특공대 레이너 in the full view assembles 악령 from stock and does not credit 짐 레이너', () => {
    const state: SelectionState = {
      active: [['특공대레이너', 1]],
      completed: [['짐레이너', 1], ['전쟁광', 3], ['저격수', 3], ['망치경호대', 6]],
    }
    expectFullParity(state)
    const totals = calculateExpandedMaterialTotals(catalog, { active: toMap(state.active), completed: toMap(state.completed) })
    expect(nonZero(totals.targetMap)).toEqual({ 악령: 4, 스투코프: 3, 혼종파멸자: 1 })
    expect(nonZero(totals.completedMap)).toEqual({ 전쟁광: 3, 망치경호대: 3, 악령: 3, 짐레이너: 1 })
    expect(nonZero(totals.remainingMap)).toEqual({ 악령: 1, 스투코프: 3, 혼종파멸자: 1 })
    const view = buildMaterialsBoard(catalog, { expanded: true, ...totalsInput(state), voidRayRequired: 0 })
    expect(slotText(view)).toEqual({ 악령: '1', 스투코프: '3', 혼종파멸자: '1', 공허포격기: '-' })
  })

  it('keys ARES by its raw name in the full view (드라켄 레이저 천공기)', () => {
    const state: SelectionState = { active: [['드라켄레이저천공기', 1]], completed: [] }
    expectFullParity(state)
    expect(nonZero(calculateCostboardAtomTotals(catalog, { active: toMap(state.active) }).targetMap)).toEqual({ 코브라: 2, 공성파괴단: 5 })
    const totals = calculateExpandedMaterialTotals(catalog, totalsInput(state))
    expect(nonZero(totals.targetMap)).toEqual({ 공성파괴단: 3, ARES: 2 })
    expect(totals.targetMap).not.toHaveProperty('ares')
    const slot = buildMaterialsBoard(catalog, { expanded: true, ...totalsInput(state), voidRayRequired: 0 }).slots.find((s) => s.atom === 'ARES')
    expect(slot).toMatchObject({ id: 'ares', label: 'ARES', text: '2', active: true })
  })

  it('나루드 needs exactly its hand-written cost in the core view', () => {
    const state: SelectionState = { active: [['나루드', 1]], completed: [] }
    expectFullParity(state)
    const naru = catalog.get('나루드')!
    const { targetMap } = calculateCostboardAtomTotals(catalog, { active: toMap(state.active) })
    expect(nonZero(targetMap)).toEqual(Object.fromEntries(naru.parsedCost.map((part) => [part.key, part.qty])))
  })

  it('유물 needs nothing on the board: its cost is 유물 조각, which is not an atom', () => {
    const state: SelectionState = { active: [['유물', 1]], completed: [] }
    expectFullParity(state)
    for (const expanded of [false, true]) {
      const view = buildMaterialsBoard(catalog, { expanded, ...totalsInput(state), voidRayRequired: 0 })
      expect(slotText(view)).toEqual({ 공허포격기: '-' })
      expect(view.slots.some((slot) => slot.active)).toBe(false)
    }
  })

  it('타이커스 핀들레이 fills the 자동포탑 skill slot', () => {
    const state: SelectionState = { active: [['타이커스핀들레이', 1]], completed: [] }
    expectFullParity(state)
    const slot = buildMaterialsBoard(catalog, { expanded: false, ...totalsInput(state), voidRayRequired: 0 }).slots.find((s) => s.atom === '자동포탑')
    expect(slot).toMatchObject({ toneClass: 'is-skill-slot', text: '5', active: true })
  })

  it('shows the plan value in the core 공허포격기 slot and assembles it from stock in the full view (히페리온)', () => {
    expectFullParity({ active: [['히페리온', 2]], completed: [] })
    const stocked: SelectionState = {
      active: [['히페리온', 1]],
      completed: [['스파르타중대', 1], ['암흑파수기', 1], ['코브라', 1], ['암흑추적자', 1], ['공성파괴단', 2], ['암흑불멸자', 2]],
    }
    expectFullParity(stocked)
    const full = calculateExpandedMaterialTotals(catalog, totalsInput(stocked))
    expect(nonZero(full.completedMap)).toEqual({ 공허포격기: 1 })
    expect(nonZero(full.remainingMap)).toEqual({ 오딘: 2 })
    const core = buildMaterialsBoard(catalog, { expanded: false, ...totalsInput(stocked), voidRayRequired: 1 })
    expect(core.slots.find((slot) => slot.isVoidRay)).toMatchObject({ value: 1, text: '1', active: true, target: null })
  })

  it('drops core atoms credited through a completed non-atom unit in the full view (legacy quirk)', () => {
    const state: SelectionState = { active: [['자치령불곰', 1]], completed: [['타우렌우주해병', 2]] }
    expectFullParity(state)
    const input = totalsInput(state)
    expect(nonZero(calculateCostboardAtomTotals(catalog, input).remainingMap)).toEqual({ 망치경호대: 3 })
    expect(nonZero(calculateExpandedMaterialTotals(catalog, input).remainingMap)).toEqual({ 전쟁광: 4, 망치경호대: 3 })
  })

  it('keeps 메시브 and 갓오타 in the totals without a slot (제우스 폭격기, 혼종 뫼비우스)', () => {
    for (const uid of ['제우스폭격기', '혼종뫼비우스']) {
      const state: SelectionState = { active: [[uid, 1]], completed: [] }
      expectFullParity(state)
      const view = buildMaterialsBoard(catalog, { expanded: false, ...totalsInput(state), voidRayRequired: 0 })
      expect(view.slots.some((slot) => slot.atom === '메시브' || slot.atom === '갓오타')).toBe(false)
    }
    expect(calculateCostboardAtomTotals(catalog, { active: new Map([['제우스폭격기', 1]]) }).targetMap.메시브).toBe(1)
    expect(calculateCostboardAtomTotals(catalog, { active: new Map([['혼종뫼비우스', 1]]) }).targetMap.갓오타).toBe(1)
  })

  it('walks the recipe of cost-less units and handles the 데하카 chain', () => {
    expectFullParity({ active: [['자이언트플라워', 3]], completed: [] })
    expect(nonZero(calculateCostboardAtomTotals(catalog, { active: new Map([['자이언트플라워', 3]]) }).targetMap)).toEqual({
      우르사돈암: 3,
      우르사돈수: 3,
    })
    expectFullParity({ active: [['데하카', 1], ['데하카고치', 1], ['데하카의오른팔', 1]], completed: [['데하카고치', 1]] })
    expect(nonZero(calculateCostboardAtomTotals(catalog, { active: new Map([['데하카의오른팔', 1]]) }).targetMap)).toEqual({})
  })

  it('floors remaining at zero when progress exceeds the need', () => {
    expectFullParity({ active: [['노바', 1]], completed: [['노바', 3], ['스투코프', 5], ['전쟁광', 40], ['혼종파멸자', 2]] })
    expectFullParity({ active: [], completed: [['나루드', 1], ['전쟁광', 4], ['ares', 2]] })
  })
})

function totalsInput(state: SelectionState) {
  return { active: toMap(state.active), completed: toMap(state.completed) }
}

describe('every unit alone', () => {
  const quantities = (uid: UnitId) => [...new Set([1, catalog.getUnitQtyLimit(uid)])]

  it('as a target, at qty 1 and at its max qty, in both views', () => {
    for (const unit of catalog.unitList) {
      for (const qty of quantities(unit.id)) expectFullParity({ active: [[unit.id, qty]], completed: [] })
    }
  })

  it('as progress only, and as a target fully completed', () => {
    for (const unit of catalog.unitList) {
      for (const qty of quantities(unit.id)) {
        expectFullParity({ active: [], completed: [[unit.id, qty]] })
        expectFullParity({ active: [[unit.id, qty]], completed: [[unit.id, qty]] })
      }
    }
  })
})

/** All units in a unit's recipe tree, the unit included. */
function recipeTree(cat: Catalog, uid: UnitId, seen = new Set<UnitId>()): Set<UnitId> {
  if (seen.has(uid)) return seen
  seen.add(uid)
  for (const child of cat.get(uid)?.parsedRecipe ?? []) recipeTree(cat, child.id, seen)
  return seen
}

const SELECTABLE = catalog.unitList.filter((unit) => catalog.isSelectableUnitboardUnit(unit))
const ATOM_IDS = MATERIAL_ALL_ATOMS.map(clean)

function randomState(rand: () => number): SelectionState {
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)]!
  const active = new Map<UnitId, number>()
  const targetCount = 1 + Math.floor(rand() * 8)
  while (active.size < targetCount) {
    const unit = pick(rand() < 0.75 ? SELECTABLE : catalog.unitList)
    const limit = catalog.getUnitQtyLimit(unit.id)
    active.set(unit.id, 1 + Math.floor(rand() * (rand() < 0.85 ? limit : 16)))
  }
  const tree = new Set<UnitId>()
  for (const uid of active.keys()) recipeTree(catalog, uid, tree)
  const candidates: [UnitId, number][] = [
    ...[...tree].map((uid) => [uid, 0.4] as [UnitId, number]),
    ...ATOM_IDS.map((uid) => [uid, 0.12] as [UnitId, number]),
    ...[0, 1, 2].map(() => [pick(catalog.unitList).id, 0.5] as [UnitId, number]),
    ['없는유닛', 0.05],
  ]
  const completed = new Map<UnitId, number>()
  for (const [uid, chance] of candidates) {
    if (rand() >= chance) continue
    const roll = rand()
    // Mostly small counts, some far over the need, a few non-positive ones that legacy skips.
    completed.set(uid, roll < 0.04 ? -Math.floor(rand() * 2) : roll < 0.75 ? 1 + Math.floor(rand() * 4) : 1 + Math.floor(rand() * 40))
  }
  return { active: [...active], completed: [...completed] }
}

describe('random states', () => {
  const rand = mulberry32(0x5eed1)
  const states = Array.from({ length: 500 }, () => randomState(rand))

  it('has 500 distinct states with 1–8 targets', () => {
    expect(new Set(states.map((state) => JSON.stringify(state))).size).toBe(500)
    expect(states.every((state) => state.active.length >= 1 && state.active.length <= 8)).toBe(true)
  })

  it('match legacy totals and the core board, updated in place', () => {
    for (const state of states) {
      expectTotalsParity(state)
      expectBoardParity(state, false)
    }
  })

  it('match the full-materials board, updated in place', () => {
    for (const state of states) expectBoardParity(state, true)
  })

  it('match legacy for explicit targetMaps and arbitrary atom lists', () => {
    const rand = mulberry32(0xa7025)
    const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)]!
    const atomPool = [...MATERIAL_ALL_ATOMS, '노바', '오딘', '유물조각', 'ares', '망치 경호대', '', '없는원자', '전쟁광']
    for (let i = 0; i < 300; i++) {
      const state = randomState(rand)
      const atoms = rand() < 0.1 ? [] : Array.from({ length: 1 + Math.floor(rand() * 12) }, () => pick(atomPool))
      if (rand() < 0.3) atoms.push(pick(catalog.unitList).id)
      const targetMap =
        rand() < 0.4
          ? Object.fromEntries(
              Array.from({ length: Math.floor(rand() * 6) }, () => [pick([...atoms, ...atomPool]), Math.floor(rand() * 30) - 5 + (rand() < 0.2 ? 0.5 : 0)]),
            )
          : undefined
      const prefer = rand() < 0.5
      const ported = calculateCostboardAtomTotals(catalog, {
        ...totalsInput(state),
        atoms,
        targetMap,
        preferRecipeAtoms: prefer,
      })
      const expected = legacy.totals(state.completed, atoms, { active: state.active, targetMap, prefer })
      expect(ordered(ported), JSON.stringify({ state, atoms, targetMap, prefer })).toEqual(ordered(expected))
    }
  })
})

describe('flattenUnitToAtoms', () => {
  const ATOM_LISTS = [COSTBOARD_ATOMS, MATERIAL_ALL_ATOMS, COSTBOARD_DISPLAY_ATOMS]

  it('produces the legacy entries, in the legacy order, for every unit, list, preference and quantity', () => {
    for (const unit of catalog.unitList) {
      for (const qty of new Set([1, 2, 5, catalog.getUnitQtyLimit(unit.id), 16])) {
        for (const atoms of ATOM_LISTS) {
          for (const prefer of [false, true]) {
            const expected = legacy.flattenEntries(unit.id, qty, atoms, prefer)
            expect(expected, `legacy cache entry ${unit.id}`).toBeDefined()
            expect(Object.entries(flattenUnitToAtoms(catalog, unit.id, qty, { atoms, preferRecipeAtoms: prefer })), `${unit.id}×${qty}`).toEqual(
              expected,
            )
          }
        }
      }
    }
  })

  it('returns nothing for non-positive quantities and unknown ids, like legacy', () => {
    for (const [uid, qty] of [['나루드', 0], ['나루드', -2], ['없는유닛', 3]] as const) {
      expect(flattenUnitToAtoms(catalog, uid, qty)).toEqual({})
      const totals = legacy.totals([[uid, qty]], COSTBOARD_ATOMS, { active: [] })
      expect(nonZero(totals.completedMap)).toEqual({})
    }
  })

  it('defaults to the core atoms when the list is empty', () => {
    expect(flattenUnitToAtoms(catalog, '말라쉬', 2, { atoms: [] })).toEqual(flattenUnitToAtoms(catalog, '말라쉬', 2))
    expect(Object.entries(flattenUnitToAtoms(catalog, '말라쉬', 2, { atoms: [] }))).toEqual(legacy.flattenEntries('말라쉬', 2, [], false))
  })
})

describe('getExpandedCoreRecipe', () => {
  it('matches legacy for every unit and for raw, spaced or unknown names', () => {
    const ids = [...catalog.unitList.map((unit) => unit.id), VOID_RAY_ATOM, ...LEGACY_COMPLETION_ATOMS, '공허 포격기', ' 짐 레이너 ', '없는유닛', '']
    for (const id of ids) expect(getExpandedCoreRecipe(catalog, id), id).toEqual(legacy.coreRecipe(id))
    expect(getExpandedCoreRecipe(catalog, 'ARES')).toEqual([['코브라', 1], ['공성파괴단', 1]])
  })

  it('is memoized and frozen', () => {
    const recipe = getExpandedCoreRecipe(catalog, '공허포격기')
    expect(getExpandedCoreRecipe(catalog, '공허 포격기')).toBe(recipe)
    expect(Object.isFrozen(recipe) && recipe.every((entry) => Object.isFrozen(entry))).toBe(true)
  })
})

describe('memoization', () => {
  it('returns fresh totals that callers may change without affecting later results', () => {
    const input = { active: new Map([['말라쉬', 2]]), completed: new Map([['알라라크', 1]]) }
    const first = calculateCostboardAtomTotals(catalog, input)
    const snapshot = ordered(first)
    first.targetMap.전쟁광 = 999
    first.completedMap.저격수 = -5
    delete first.remainingMap.코브라
    expect(ordered(calculateCostboardAtomTotals(catalog, input))).toEqual(snapshot)

    const flat = flattenUnitToAtoms(catalog, '말라쉬', 2)
    flat.전쟁광 = 999
    expect(flattenUnitToAtoms(catalog, '말라쉬', 2).전쟁광).toBe(2)

    const expanded = calculateExpandedMaterialTotals(catalog, input)
    const expandedSnapshot = ordered(expanded)
    expanded.completedMap.암흑광전사 = 999
    expect(ordered(calculateExpandedMaterialTotals(catalog, input))).toEqual(expandedSnapshot)
  })

  it('keeps one cache per catalog', () => {
    const other = createCatalog(
      UNIT_DATABASE.map((row): UnitRow => (row[0] === '말라쉬' ? [row[0], row[1], row[2], row[3], '전쟁광[7]'] : row)),
      NEXUS_USER_CONFIG,
    )
    expect(flattenUnitToAtoms(catalog, '말라쉬', 1).전쟁광).toBe(1)
    expect(flattenUnitToAtoms(other, '말라쉬', 1)).toEqual({ 전쟁광: 7, 코브라: 2, 공성파괴단: 5 })
  })
})

// Synthetic units added to both the legacy unitMap and a ported catalog: cycles, self references,
// costs that recurse into non-atom units, tools outside the recipe, and auto-cost substrings.
const SYNTHETIC_ROWS: UnitRow[] = [
  ['순환 알파', '히든', '테바', '순환 베타[2]+전쟁광[1]', ''],
  ['순환 베타', '히든', '토바', '순환 알파[1]+저격수[3]', ''],
  ['자기 참조', '히든', '혼종', '자기 참조[2]+전쟁광[1]', '자기 참조[3]+저격수[1]'],
  ['비용 재귀', '히든', '저그', '코브라[1]', '순환 알파[2]+코브라[1]+유물 조각[2]'],
  ['도구 부모', '히든', '중립', '나루드[1]+순환 알파[3]', '전쟁광[2]'],
  ['자동 강화', '히든', '테메', '', '자동 포탑 강화[2]+메시브[1]'],
  ['깊은 도구', '히든', '토메', '도구 부모[2]+ARES[3]+비용 재귀[1]', ''],
]
const SYNTHETIC_TOOLS = { '도구 부모': ['순환 알파', '말라쉬'] }

describe('synthetic recipes (cycles and tools)', () => {
  const synthetic = createCatalog([...UNIT_DATABASE, ...SYNTHETIC_ROWS], {
    ...NEXUS_USER_CONFIG,
    도구유닛: { ...NEXUS_USER_CONFIG.도구유닛, ...SYNTHETIC_TOOLS },
  })
  const runtime = loadLegacyNexus()
  runtime.nx.eval(`(() => {
    for (const [name, grade, category, recipe, cost] of ${JSON.stringify(SYNTHETIC_ROWS)}) {
      const id = clean(name)
      unitMap.set(id, { id, name, grade, category, recipe, cost })
    }
    for (const [parent, tools] of Object.entries(${JSON.stringify(SYNTHETIC_TOOLS)})) CLEAN_TOOLS_MAP[clean(parent)] = tools.map(clean)
    initializeCacheEngine()
  })()`)
  const syntheticLegacy = new LegacyMaterials(runtime)
  const ids = [...SYNTHETIC_ROWS.map((row) => clean(row[0])), '말라쉬', '나루드']

  it('parses the synthetic units like legacy', () => {
    for (const id of ids) {
      const unit = synthetic.get(id)!
      const legacyUnit = fromLegacy(syntheticLegacy.eval<Map<UnitId, any>>('unitMap').get(id))
      expect([unit.parsedRecipe, unit.parsedCost], id).toEqual([legacyUnit.parsedRecipe, legacyUnit.parsedCost])
    }
    expect(synthetic.getToolNeed('도구부모')).toEqual(['순환알파', '말라쉬'])
  })

  it('flattens like legacy', () => {
    for (const id of ids) {
      for (const qty of [1, 3]) {
        for (const atoms of [COSTBOARD_ATOMS, MATERIAL_ALL_ATOMS, ['전쟁광', '저격수', '순환베타', '나루드']]) {
          for (const prefer of [false, true]) {
            expect(Object.entries(flattenUnitToAtoms(synthetic, id, qty, { atoms, preferRecipeAtoms: prefer })), `${id}×${qty} ${prefer}`).toEqual(
              syntheticLegacy.flattenEntries(id, qty, atoms, prefer),
            )
          }
        }
      }
    }
  })

  it('computes the totals of both views like legacy', () => {
    const rand = mulberry32(0xc1c1e)
    for (let i = 0; i < 60; i++) {
      const active: [UnitId, number][] = ids.filter(() => rand() < 0.4).map((id) => [id, 1 + Math.floor(rand() * 4)])
      const completed: [UnitId, number][] = [...ids, ...ATOM_IDS].filter(() => rand() < 0.2).map((id) => [id, 1 + Math.floor(rand() * 9)])
      expectTotalsParity({ active, completed }, synthetic, syntheticLegacy)
    }
    syntheticLegacy.reset()
  })
})

// ARES costed in 유물 조각 only: no core atom, so its core recipe is empty and stock can never
// assemble it (the recipe.length guard of calculateExpandedMaterialTotals).
describe('a full-view atom whose cost has no core atom', () => {
  const COST = '유물 조각[2]'
  const relic = createCatalog(
    UNIT_DATABASE.map((row): UnitRow => (clean(row[0]) === 'ares' ? [row[0], row[1], row[2], row[3], COST] : row)),
    NEXUS_USER_CONFIG,
  )
  const relicLegacy = new LegacyMaterials(
    (() => {
      const runtime = loadLegacyNexus()
      runtime.nx.eval(`unitMap.get('ares').cost = ${JSON.stringify(COST)}; initializeCacheEngine()`)
      return runtime
    })(),
  )

  it('is never assembled from stock, like legacy', () => {
    expect(getExpandedCoreRecipe(relic, 'ARES')).toEqual([])
    expect(relicLegacy.coreRecipe('ARES')).toEqual([])
    const state: SelectionState = { active: [['드라켄레이저천공기', 2]], completed: [['코브라', 9], ['공성파괴단', 9], ['유물조각', 9]] }
    expectTotalsParity(state, relic, relicLegacy)
    expect(relicLegacy.expandedTotals().remainingMap.ARES).toBe(4)
    relicLegacy.reset()
  })
})

/** One user action as the legacy click switch receives it. */
interface AsideAction {
  readonly dataset: Record<string, string>
  /** MouseEvent.detail: 0 is a keyboard click, the only kind smartChange reacts to. */
  readonly detail: number
}

/** The legacy map each cart-row action reads its uid from. */
const CART_ROW_SOURCES = {
  pauseCartItem: 'activeUnits',
  removeActiveUnit: 'activeUnits',
  restorePausedUnit: 'pausedUnits',
  restoreUnit: 'completedTargets',
} as const

function randomAsideAction(rand: () => number, lm: LegacyMaterials): AsideAction {
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)]!
  const keysOf = (map: string) => lm.eval<UnitId[]>(`[...${map}.keys()]`)
  // Mostly an id from that map, sometimes any selectable unit (often a legacy no-op).
  const fromMap = (map: string) => {
    const ids = keysOf(map)
    return ids.length && rand() < 0.85 ? pick(ids) : pick(SELECTABLE).id
  }
  const click = (dataset: Record<string, string>, detail = 1): AsideAction => ({ dataset, detail })
  const roll = rand()
  if (roll < 0.2) return click({ action: 'toggleUnit', uid: rand() < 0.3 ? fromMap('activeUnits') : pick(SELECTABLE).id })
  if (roll < 0.27) return click({ action: 'smartChange', uid: fromMap('activeUnits'), delta: pick(['1', '-1']) }, 0)
  if (roll < 0.32) return click({ action: 'runPreset', presetIdx: String(Math.floor(rand() * 9)) })
  if (roll < 0.6) {
    const needed = [...lm.eval<UnitId[]>('[...calculateBoardRequirements().reqMap.keys()]'), ...keysOf('activeUnits')]
    const uid = needed.length && rand() < 0.85 ? pick(needed) : pick(ATOM_IDS)
    return rand() < 0.3 ? click({ action: 'completeUnit', uid }) : click({ action: 'addComplete', uid, batch: pick(['1', '2', '5', '10']) })
  }
  if (roll < 0.72) {
    const action = pick(Object.keys(CART_ROW_SOURCES) as (keyof typeof CART_ROW_SOURCES)[])
    return click({ action, uid: fromMap(CART_ROW_SOURCES[action]) })
  }
  if (roll < 0.84) return click({ action: 'switchCartTab', tab: pick(CART_TABS) })
  if (roll < 0.95) return click({ action: 'toggleBuildMaterialMode' })
  return click({ action: 'resetUnitboard' })
}

/**
 * What saveNexusState's sanitize leaves of drawn selection maps: 완료 targets leave 선택 and 보류,
 * and selected units leave 보류.
 */
function sanitizeDrawn(active: Entries, paused: Entries, done: ReadonlySet<UnitId>): { active: Entries; paused: Entries } {
  const selected = new Set(active.map(([uid]) => uid))
  return {
    active: active.filter(([uid]) => !done.has(uid)),
    paused: paused.filter(([uid]) => !selected.has(uid) && !done.has(uid)),
  }
}

const shownSummary = (view: CartEssenceSummaryView): DisplayedSummary => ({
  title: view.title,
  chips: view.chips.map(({ id, label, value }) => ({ id, label, text: String(value) })),
})

describe('the 나의 조합 aside through the legacy update pipeline', () => {
  // Real user actions on a fresh legacy app: the click switch, the rAF update with its clamp, and
  // the 300 ms complete lock on a fake clock. After each action the board and the essence summary
  // legacy drew must be the view models of the state that draw read. That is the published state,
  // except for a legacy quirk: the update draws before saveNexusState() sanitizes, so a 완료 target
  // that a preset re-selects is drawn as selected until the next update, although the save (and
  // the port's reconcile) drop it.
  it('matches the board and the essence summary after seeded action sequences', () => {
    const seen = { steps: 0, expanded: 0, activeSlots: 0, voidRay: 0, progress: 0, otherTabChips: 0 }
    let staleDraws = 0
    for (let sequence = 0; sequence < 20; sequence++) {
      const runtime = loadLegacyNexus({ timers: 'fake' })
      const lm = new LegacyMaterials(runtime)
      lm.recordDraws()
      lm.eval('debouncedUpdateAllPanels()')
      runtime.flush()
      const rand = mulberry32(0xa51de00 + sequence)
      const trail: string[] = []
      for (let step = 0; step < 40; step++) {
        const { dataset, detail } = randomAsideAction(rand, lm)
        trail.push(JSON.stringify(dataset))
        runtime.click(dataset, { detail })
        runtime.flush()
        runtime.advanceTime(5000)
        const context = `sequence ${sequence}: ${trail.join(' → ')}`

        const boardDraw = lm.boardDraw()
        const summaryDraw = lm.summaryDraw()
        const { cartTab } = summaryDraw
        if (!isValidCartTab(cartTab)) throw new Error(`legacy cart tab ${cartTab}`)
        const board = buildMaterialsBoard(catalog, { ...boardDraw, active: toMap(boardDraw.active), completed: toMap(boardDraw.completed) })
        const summary = buildCartEssenceSummary(catalog, {
          cartTab,
          active: toMap(summaryDraw.active),
          paused: toMap(summaryDraw.paused),
          completedTargets: toMap(summaryDraw.completedTargets),
        })
        const shown = lm.displayed()
        expect(displayOf(board), context).toEqual(shown.board)
        expect(shownSummary(summary), context).toEqual(shown.summary)

        // Whatever the draws show beyond the published state is that sanitize, nothing else.
        const published = {
          active: lm.entries('activeUnits'),
          paused: lm.entries('pausedUnits'),
          completed: lm.entries('completedUnits'),
          completedTargets: lm.entries('completedTargets'),
        }
        const done = new Set(published.completedTargets.map(([uid]) => uid))
        const boardSanitized = sanitizeDrawn(boardDraw.active, [], done)
        const summarySanitized = sanitizeDrawn(summaryDraw.active, summaryDraw.paused, done)
        expect([boardSanitized.active, boardDraw.completed], context).toEqual([published.active, published.completed])
        expect([cartTab, summarySanitized.active, summarySanitized.paused, summaryDraw.completedTargets], context).toEqual([
          lm.eval('_cartTab'),
          published.active,
          published.paused,
          published.completedTargets,
        ])
        const drawnMaps = [boardDraw.active, boardDraw.completed, summaryDraw.active, summaryDraw.paused]
        if (JSON.stringify(drawnMaps) !== JSON.stringify([published.active, published.completed, published.active, published.paused])) staleDraws++

        seen.steps++
        if (board.expanded) seen.expanded++
        if (board.slots.some((slot) => slot.active)) seen.activeSlots++
        if (!board.expanded && board.slots.some((slot) => slot.isVoidRay && slot.active)) seen.voidRay++
        if (boardDraw.completed.length) seen.progress++
        if (cartTab !== 'active' && summary.chips.some((chip) => chip.value > 0)) seen.otherTabChips++
      }
    }
    // The sequences must reach every kind of state the board and the summary can show, and the
    // quirk above (presets re-select 완료 targets in these sequences).
    expect(seen.steps).toBe(800)
    for (const [name, count] of Object.entries(seen)) expect(count, name).toBeGreaterThan(20)
    expect(staleDraws).toBeGreaterThan(0)
  })
})
