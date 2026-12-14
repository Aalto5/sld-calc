/**
 * Differential tests of ./essence against nexus/app.js in the legacy VM harness, including the
 * chips exactly as the legacy render code writes them (renderCartEssenceSummary and
 * getUnitUnitboardEssenceText).
 */
import { afterEach, describe, expect, it } from 'vitest'
import { NEXUS_USER_CONFIG, UNIT_DATABASE } from 'virtual:nexus-legacy/data'
import { fromLegacy, loadLegacyNexus, type LegacyRuntime } from '../../tests/legacy/harness'
import { createCatalog, type Catalog, type UnitRow } from './catalog'
import { getCatalog } from './data'
import {
  buildCartEssenceSummary,
  buildUnitEssenceView,
  calcEssenceRecursiveFast,
  getCartEssenceTotals,
  getEssenceCount,
  getUnitEssenceParts,
  type CartEssenceSummaryView,
  type EssenceCounts,
  type UnitEssenceView,
} from './essence'
import { CART_TABS, clean, type CartTab, type UnitId } from './system'

type Entries = readonly (readonly [UnitId, number])[]

/** Seeded PRNG (mulberry32), so every run checks the same maps. */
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

/** Chips as text, the form both the legacy markup and the view models are compared in. */
interface DisplayedChips {
  label: string
  chips: { id: string; label: string; text: string }[]
}

// The whole legacy templates; any other markup fails the parse.
const SUMMARY_MARKUP = /^<div class="cart-essence-title"><span>([^<]*)<\/span><\/div><div class="cart-essence-chips">(.*)<\/div>$/
const SUMMARY_CHIP = /<span class="cart-essence-chip cart-essence-(\w+)"><span class="cart-essence-label">([^<]*)<\/span><span class="cart-essence-value">([^<]*)<\/span><\/span>/g
const UNIT_MARKUP = /^<div class="uc-essence-summary" aria-label="([^"]*)">(.*)<\/div>$/
const UNIT_CHIP = /<span class="uc-essence-chip uc-essence-(\w+)"><span>([^<]*)<\/span><span class="uc-essence-value">([^<]*)<\/span><\/span>/g

function parseChips(html: string, outer: RegExp, chip: RegExp): DisplayedChips {
  const match = outer.exec(html)
  if (!match) throw new Error(`legacy essence markup not understood: ${html}`)
  const [, label = '', body = ''] = match
  const chips = [...body.matchAll(chip)]
  if (chips.map(([whole]) => whole).join('') !== body) throw new Error(`legacy essence chips not understood: ${body}`)
  return { label, chips: chips.map(([, id = '', chipLabel = '', text = '']) => ({ id, label: chipLabel, text })) }
}

/** Typed handles on the legacy closure. */
class LegacyEssence {
  private readonly runtime: LegacyRuntime
  private readonly newMap: (entries: Entries) => Map<UnitId, number>
  private readonly summaryElement: { innerHTML?: string } = {}

  constructor(runtime: LegacyRuntime) {
    this.runtime = runtime
    this.newMap = this.eval('(entries) => new Map(entries)')
    runtime.context.document.getElementById = (id: string) => (id === 'cartEssenceSummary' ? this.summaryElement : null)
  }

  eval<T>(code: string): T {
    return this.runtime.nx.eval(code)
  }

  vmMap(entries: Entries): Map<UnitId, number> {
    return this.newMap(entries)
  }

  essenceCount(entries: Entries): EssenceCounts {
    return fromLegacy(this.eval<(map: Map<UnitId, number>) => EssenceCounts>('getEssenceCount')(this.vmMap(entries)))
  }

  unitParts(id: UnitId): [string, string, number][] {
    return fromLegacy(this.eval<(id: UnitId) => [string, string, number][]>('(id) => getUnitEssenceParts(unitMap.get(id))')(id))
  }

  cartTotals(entries: Entries): Record<string, number> {
    return fromLegacy(this.eval<(map: Map<UnitId, number>) => Record<string, number>>('getCartEssenceTotals')(this.vmMap(entries)))
  }

  recursive(uid: UnitId, counts: EssenceCounts, visited: Set<UnitId>) {
    this.eval<(uid: UnitId, counts: EssenceCounts, visited: Set<UnitId>) => void>('calcEssenceRecursiveFast')(uid, counts, visited)
  }

  /** Renders #cartEssenceSummary for a cart tab and its maps, then reads the markup back. */
  summary(input: { cartTab: CartTab; active: Entries; paused: Entries; completedTargets: Entries }): DisplayedChips {
    this.eval(`_cartTab = ${JSON.stringify(input.cartTab)}`)
    for (const [name, entries] of [
      ['activeUnits', input.active],
      ['pausedUnits', input.paused],
      ['completedTargets', input.completedTargets],
    ] as const) {
      const map = this.eval<Map<UnitId, number>>(name)
      map.clear()
      for (const [uid, qty] of entries) map.set(uid, qty)
    }
    this.eval('renderCartEssenceSummary()')
    return parseChips(this.summaryElement.innerHTML ?? '', SUMMARY_MARKUP, SUMMARY_CHIP)
  }

  /** getUnitUnitboardEssenceText for a unit, parsed; null when legacy renders nothing. */
  unitView(id: UnitId): DisplayedChips | null {
    const html = this.eval<(id: UnitId) => string>('(id) => getUnitUnitboardEssenceText(unitMap.get(id))')(id)
    return html ? parseChips(html, UNIT_MARKUP, UNIT_CHIP) : null
  }

  reset() {
    this.eval(`_cartTab = 'active'; activeUnits.clear(); pausedUnits.clear(); completedTargets.clear()`)
  }
}

const catalog = getCatalog()
const legacy = new LegacyEssence(loadLegacyNexus())

afterEach(() => legacy.reset())

const shownSummary = (view: CartEssenceSummaryView): DisplayedChips => ({
  label: view.title,
  chips: view.chips.map((chip) => ({ id: chip.id, label: chip.label, text: String(chip.value) })),
})

const shownUnit = (view: UnitEssenceView | null): DisplayedChips | null =>
  view && { label: view.ariaLabel, chips: view.chips.map((chip) => ({ id: chip.id, label: chip.label, text: String(chip.value) })) }

describe('hand-picked cases (research maps)', () => {
  it('나루드 is 11/8/9, 유물 1/1/1 (혼종 added to each), 말라쉬 has no 제루스 part', () => {
    expect(getUnitEssenceParts(catalog, '나루드')).toEqual([
      ['coral', '코랄', 11],
      ['aiur', '아이어', 8],
      ['zerus', '제루스', 9],
    ])
    expect(getUnitEssenceParts(catalog, '유물')).toEqual([
      ['coral', '코랄', 1],
      ['aiur', '아이어', 1],
      ['zerus', '제루스', 1],
    ])
    expect(getUnitEssenceParts(catalog, '말라쉬')).toEqual([
      ['coral', '코랄', 1],
      ['aiur', '아이어', 5],
    ])
    for (const id of ['나루드', '유물', '말라쉬']) expect(getUnitEssenceParts(catalog, id)).toEqual(legacy.unitParts(id))
  })

  it('multiplies by quantity without de-duplicating across units (말라쉬 ×2)', () => {
    const entries: Entries = [['말라쉬', 2]]
    expect(getCartEssenceTotals(catalog, new Map(entries))).toEqual({ coral: 2, aiur: 10, zerus: 0 })
    expect(getCartEssenceTotals(catalog, new Map(entries))).toEqual(legacy.cartTotals(entries))
    const both: Entries = [['말라쉬', 2], ['알라라크', 1]]
    expect(getCartEssenceTotals(catalog, new Map(both))).toEqual(legacy.cartTotals(both))
  })

  it('counts each distinct unit once in getEssenceCount, whatever the quantity', () => {
    const entries: Entries = [['말라쉬', 5], ['알라라크', 3]]
    expect(getEssenceCount(catalog, new Map(entries))).toEqual({ 코랄: 1, 아이어: 5, 제루스: 0, 혼종: 0 })
    expect(Object.entries(getEssenceCount(catalog, new Map(entries)))).toEqual(Object.entries(legacy.essenceCount(entries)))
  })

  it('skips the excluded 데하카의 오른팔 but still walks 데하카 고치', () => {
    expect(getUnitEssenceParts(catalog, '데하카의오른팔')).toEqual([])
    expect(buildUnitEssenceView(catalog, '데하카의오른팔')).toBeNull()
    for (const id of ['데하카의오른팔', '데하카고치', '데하카']) {
      expect(getUnitEssenceParts(catalog, id), id).toEqual(legacy.unitParts(id))
      expect(shownUnit(buildUnitEssenceView(catalog, id)), id).toEqual(legacy.unitView(id))
    }
  })
})

describe('every unit', () => {
  it('has the legacy essence parts, counts and card chips', () => {
    for (const unit of catalog.unitList) {
      expect(getUnitEssenceParts(catalog, unit.id), unit.id).toEqual(legacy.unitParts(unit.id))
      expect(shownUnit(buildUnitEssenceView(catalog, unit.id)), unit.id).toEqual(legacy.unitView(unit.id))
      for (const qty of [1, 7, 0, -1]) {
        const entries: Entries = [[unit.id, qty]]
        expect(Object.entries(getEssenceCount(catalog, new Map(entries))), `${unit.id}×${qty}`).toEqual(
          Object.entries(legacy.essenceCount(entries)),
        )
        expect(getCartEssenceTotals(catalog, new Map(entries)), `${unit.id}×${qty}`).toEqual(legacy.cartTotals(entries))
      }
    }
  })

  it('treats empty and unknown ids like legacy', () => {
    for (const id of ['', '없는유닛']) {
      expect(getUnitEssenceParts(catalog, id)).toEqual(legacy.unitParts(id))
      expect(getUnitEssenceParts(catalog, id)).toEqual([])
      expect(buildUnitEssenceView(catalog, id)).toBeNull()
    }
    const entries: Entries = [['', 1], ['없는유닛', 4]]
    expect(getEssenceCount(catalog, new Map(entries))).toEqual(legacy.essenceCount(entries))
    expect(getCartEssenceTotals(catalog, new Map(entries))).toEqual(legacy.cartTotals(entries))
  })
})

describe('calcEssenceRecursiveFast', () => {
  const cases: { root: UnitId; counts: EssenceCounts; visited: UnitId[] }[] = [
    { root: '나루드', counts: { 코랄: 0, 아이어: 0, 제루스: 0, 혼종: 0 }, visited: [] },
    { root: '불새케리건', counts: { 코랄: 0, 아이어: 0 }, visited: [] },
    { root: '초월체', counts: { 코랄: 5, 제루스: 2, 혼종: 1, 기타: 3 }, visited: [] },
    { root: '나루드', counts: { 코랄: 0, 아이어: 0, 제루스: 0, 혼종: 0 }, visited: ['사라케리건', '파멸자'] },
    { root: '말라쉬', counts: { 코랄: 0, 아이어: 0, 제루스: 0, 혼종: 0 }, visited: ['말라쉬'] },
    { root: '없는유닛', counts: { 코랄: 0 }, visited: [] },
  ]

  it('updates the counts and the visited set like legacy, in the same order', () => {
    for (const { root, counts, visited } of cases) {
      const portedCounts = { ...counts }
      const portedVisited = new Set(visited)
      calcEssenceRecursiveFast(catalog, root, portedCounts, portedVisited)
      const legacyCounts = { ...counts }
      const legacyVisited = new Set(visited)
      legacy.recursive(root, legacyCounts, legacyVisited)
      expect(Object.entries(portedCounts), root).toEqual(Object.entries(legacyCounts))
      expect([...portedVisited], root).toEqual([...legacyVisited])
    }
  })

  it('shares the visited set across calls, so a later root only adds units not seen yet', () => {
    const counts: EssenceCounts = { 코랄: 0, 아이어: 0, 제루스: 0, 혼종: 0 }
    const visited = new Set<UnitId>()
    calcEssenceRecursiveFast(catalog, '사라케리건', counts, visited)
    const afterFirst = { ...counts }
    calcEssenceRecursiveFast(catalog, '나루드', counts, visited)
    const legacyCounts: EssenceCounts = { 코랄: 0, 아이어: 0, 제루스: 0, 혼종: 0 }
    const legacyVisited = new Set<UnitId>()
    legacy.recursive('사라케리건', legacyCounts, legacyVisited)
    expect(afterFirst).toEqual(legacyCounts)
    legacy.recursive('나루드', legacyCounts, legacyVisited)
    expect(counts).toEqual(legacyCounts)
    const naruAlone = getEssenceCount(catalog, new Map([['나루드', 1]]))
    expect(counts).toEqual(naruAlone)
  })
})

function randomEntries(rand: () => number, ids: readonly UnitId[], max: number): [UnitId, number][] {
  const entries = new Map<UnitId, number>()
  const size = Math.floor(rand() * (max + 1))
  while (entries.size < size) {
    const roll = rand()
    entries.set(ids[Math.floor(rand() * ids.length)]!, roll < 0.08 ? -Math.floor(rand() * 3) : 1 + Math.floor(rand() * (roll < 0.8 ? 4 : 16)))
  }
  return [...entries]
}

const UNIT_IDS = [...catalog.unitList.map((unit) => unit.id), '없는유닛']

describe('random maps', () => {
  it('match getEssenceCount and getCartEssenceTotals on 500 maps', () => {
    const rand = mulberry32(0xe55e)
    for (let i = 0; i < 500; i++) {
      const entries = randomEntries(rand, UNIT_IDS, 10)
      const context = JSON.stringify(entries)
      expect(Object.entries(getEssenceCount(catalog, new Map(entries))), context).toEqual(Object.entries(legacy.essenceCount(entries)))
      expect(getCartEssenceTotals(catalog, new Map(entries)), context).toEqual(legacy.cartTotals(entries))
    }
  })

  it('render the cart summary like legacy for every cart tab', () => {
    const rand = mulberry32(0x7ab5)
    const empty = { active: [], paused: [], completedTargets: [] }
    for (const cartTab of CART_TABS) {
      expect(shownSummary(buildCartEssenceSummary(catalog, { cartTab, active: new Map(), paused: new Map(), completedTargets: new Map() }))).toEqual(
        legacy.summary({ cartTab, ...empty }),
      )
    }
    for (let i = 0; i < 300; i++) {
      const input = {
        cartTab: CART_TABS[i % CART_TABS.length]!,
        active: randomEntries(rand, UNIT_IDS, 8),
        paused: randomEntries(rand, UNIT_IDS, 5),
        completedTargets: randomEntries(rand, UNIT_IDS, 5),
      }
      const view = buildCartEssenceSummary(catalog, {
        cartTab: input.cartTab,
        active: new Map(input.active),
        paused: new Map(input.paused),
        completedTargets: new Map(input.completedTargets),
      })
      expect(shownSummary(view), JSON.stringify(input)).toEqual(legacy.summary(input))
    }
  })
})

describe('memoization', () => {
  it('returns the same frozen parts for a unit and fresh counts and totals', () => {
    const parts = getUnitEssenceParts(catalog, '나루드')
    expect(getUnitEssenceParts(catalog, '나루드')).toBe(parts)
    expect(Object.isFrozen(parts) && parts.every((part) => Object.isFrozen(part))).toBe(true)

    const counts = getEssenceCount(catalog, new Map([['나루드', 1]]))
    const countsBefore = { ...counts }
    counts.코랄 = 99
    expect(getEssenceCount(catalog, new Map([['나루드', 1]]))).toEqual(countsBefore)
    const totals = getCartEssenceTotals(catalog, new Map([['나루드', 1]]))
    totals.coral = 99
    expect(getCartEssenceTotals(catalog, new Map([['나루드', 1]]))).toEqual({ coral: 11, aiur: 8, zerus: 9 })
  })

  it('keeps one cache per catalog', () => {
    const other = createCatalog(
      UNIT_DATABASE.map((row): UnitRow => (row[0] === '말라쉬' ? [row[0], row[1], '저그', row[3], row[4]] : row)),
      NEXUS_USER_CONFIG,
    )
    expect(getUnitEssenceParts(catalog, '말라쉬')).toEqual([
      ['coral', '코랄', 1],
      ['aiur', '아이어', 5],
    ])
    expect(getUnitEssenceParts(other, '말라쉬')).toEqual([
      ['coral', '코랄', 1],
      ['aiur', '아이어', 4],
      ['zerus', '제루스', 1],
    ])
  })
})

// Synthetic units added to both the legacy unitMap and a ported catalog: cycles, a self
// reference, an unmapped category, an unknown grade and an extra 정수계산제외 entry.
const SYNTHETIC_ROWS: UnitRow[] = [
  ['순환 알파', '히든', '테바', '순환 베타[2]+전쟁광[1]', ''],
  ['순환 베타', '히든', '토바', '순환 알파[1]+알라라크[3]', ''],
  ['자기 참조', '고유히든', '혼종', '자기 참조[2]+나루드[1]', ''],
  ['미분류', '히든', '기타', '순환 알파[1]', ''],
  ['등급 미상', '전설', '저그', '불새 케리건[1]+미분류[1]', ''],
  ['제외 대상', '슈퍼히든', '중립', '순환 베타[1]+자기 참조[1]', ''],
]
const SYNTHETIC_EXCLUDED = ['제외 대상']

describe('synthetic recipes (cycles, exclusions, unmapped data)', () => {
  const synthetic: Catalog = createCatalog([...UNIT_DATABASE, ...SYNTHETIC_ROWS], {
    ...NEXUS_USER_CONFIG,
    정수계산제외: [...(NEXUS_USER_CONFIG.정수계산제외 ?? []), ...SYNTHETIC_EXCLUDED],
  })
  const syntheticLegacy = new LegacyEssence(loadLegacyNexus())
  syntheticLegacy.eval(`(() => {
    for (const [name, grade, category, recipe, cost] of ${JSON.stringify(SYNTHETIC_ROWS)}) {
      const id = clean(name)
      unitMap.set(id, { id, name, grade, category, recipe, cost })
    }
    for (const name of ${JSON.stringify(SYNTHETIC_EXCLUDED)}) CLEAN_EXCLUDE_ESSENCE_UNITS.add(clean(name))
    initializeCacheEngine()
  })()`)
  const ids = [...SYNTHETIC_ROWS.map((row) => clean(row[0])), '나루드', '불새케리건']

  it('match legacy per unit', () => {
    for (const id of ids) {
      expect(getUnitEssenceParts(synthetic, id), id).toEqual(syntheticLegacy.unitParts(id))
      expect(shownUnit(buildUnitEssenceView(synthetic, id)), id).toEqual(syntheticLegacy.unitView(id))
      const entries: Entries = [[id, 2]]
      expect(Object.entries(getEssenceCount(synthetic, new Map(entries))), id).toEqual(Object.entries(syntheticLegacy.essenceCount(entries)))
    }
  })

  it('match legacy on random maps over the synthetic units', () => {
    const rand = mulberry32(0x51a7)
    for (let i = 0; i < 100; i++) {
      const entries = randomEntries(rand, ids, 5)
      expect(Object.entries(getEssenceCount(synthetic, new Map(entries))), JSON.stringify(entries)).toEqual(
        Object.entries(syntheticLegacy.essenceCount(entries)),
      )
      expect(getCartEssenceTotals(synthetic, new Map(entries)), JSON.stringify(entries)).toEqual(syntheticLegacy.cartTotals(entries))
    }
  })
})
