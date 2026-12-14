import { describe, expect, it } from 'vitest'
import { fromLegacy, loadLegacyNexus } from '../../tests/legacy/harness'
import { createCatalog, parseRecipePart, splitRecipe } from './catalog'
import { getCatalog } from './data'
import { normalizeSavedId } from './system'
import { NEXUS_USER_CONFIG, UNIT_DATABASE } from 'virtual:nexus-legacy/data'

const legacy = loadLegacyNexus()
const nx = legacy.nx
const catalog = getCatalog()

describe('catalog parity with nexus/app.js', () => {
  it('has the same units, in the same order, with the same parsed fields', () => {
    const legacyUnits = fromLegacy([...nx.unitMap.values()]).map((u: any) => ({
      id: u.id,
      name: u.name,
      grade: u.grade,
      category: u.category,
      recipe: u.recipe,
      cost: u.cost,
      parsedRecipe: u.parsedRecipe,
      parsedCost: u.parsedCost,
      totalCostScore: u.totalCostScore,
      parsedAutoCosts: u.parsedAutoCosts,
    }))
    const ported = catalog.unitList.map(({ index: _index, ...u }) => u)
    expect(ported).toEqual(legacyUnits)
    expect(catalog.unitList.map((u) => u.index)).toEqual(catalog.unitList.map((_, i) => i))
  })

  it('agrees on every predicate for every unit', () => {
    for (const unit of catalog.unitList) {
      const legacyUnit = nx.unitMap.get(unit.id)
      expect(catalog.isOneTime(unit), `isOneTime ${unit.id}`).toBe(!!nx.isOneTime(legacyUnit))
      expect(catalog.getUnitQtyLimit(unit.id), `limit ${unit.id}`).toBe(nx.getUnitQtyLimit(unit.id))
      expect(catalog.isUnitboardVisible(unit), `visible ${unit.id}`).toBe(!!nx.isUnitboardVisibleUnit(legacyUnit))
      expect(catalog.isSelectableUnitboardUnit(unit), `selectable ${unit.id}`).toBe(!!nx.isSelectableUnitboardUnit(legacyUnit))
      expect(catalog.isRestricted(unit.id), `restricted ${unit.id}`).toBe(!!nx.isRestrictedUnit(unit.id))
      for (const qty of [-1, 0, 1, 2, 3, 16, 17, '5', 'x', 2.7]) {
        expect(catalog.normalizeUnitQty(unit.id, qty), `normalize ${unit.id} ${qty}`).toBe(nx.normalizeUnitQty(unit.id, qty))
      }
    }
    expect(catalog.getUnitQtyLimit('없는유닛')).toBe(nx.getUnitQtyLimit('없는유닛'))
  })

  it('sorts like the legacy comparators', () => {
    const ids = (list: { id: string }[]) => list.map((u) => u.id)
    const legacyList = [...nx.unitMap.values()]
    expect(ids([...catalog.unitList].sort(catalog.compareForDisplay))).toEqual(ids([...legacyList].sort(nx.compareUnitForDisplay)))
    expect(ids([...catalog.unitList].sort(catalog.compareByChecklistPriority))).toEqual(
      ids([...legacyList].sort(nx.compareUnitByChecklistPriority)),
    )
    expect(ids([...catalog.unitList].sort(catalog.compareByGradeName))).toEqual(ids([...legacyList].sort(nx.compareUnitByGradeName)))
    expect(ids([...catalog.unitList].sort(catalog.compareForUnitboard))).toEqual(ids([...legacyList].sort(nx.getUnitboardSort)))
    for (const start of [0, 37, 90]) {
      // Rotated inputs: the one-time tie quirk makes the result depend on input order, as in legacy.
      const rotated = <T,>(list: T[]) => [...list.slice(start), ...list.slice(0, start)]
      expect(ids(rotated([...catalog.unitList]).sort(catalog.compareForUnitboard))).toEqual(
        ids(rotated([...legacyList]).sort(nx.getUnitboardSort)),
      )
    }
  })

  it('splits and parses recipe text like legacy, including malformed input', () => {
    const samples = [
      'a(b+c)[1]+d[2]',
      'a(b+c[1]+d[2]',
      'a)+b',
      '',
      '+',
      '사라 케리건(XD↑,200%↑,Lv11,100킬↓)[1]+혼종 베히모스(XD↑,200%↑,Lv11,100킬↓)[1]',
      'x[1](y)',
      'a(b)c[1]',
      ...UNIT_DATABASE.map((row) => row[3]),
    ]
    for (const sample of samples) {
      expect(splitRecipe(sample), sample).toEqual(fromLegacy(nx.splitRecipe(sample)))
      for (const part of splitRecipe(sample)) {
        expect(fromLegacy(parseRecipePart(part) && [...parseRecipePart(part)!]), part).toEqual(
          fromLegacy(nx.parseRecipePart(part) && [...nx.parseRecipePart(part)]),
        )
      }
    }
  })

  it('exposes the user configuration like the legacy constants', () => {
    expect([...catalog.restrictedIds]).toEqual(fromLegacy([...nx.eval('CLEAN_RESTRICTED_IDS')]))
    expect([...catalog.oneTimeIds]).toEqual(fromLegacy([...nx.eval('CLEAN_ONE_TIME_UNITS')]))
    expect(catalog.tools).toEqual(fromLegacy(nx.eval('CLEAN_TOOLS_MAP')))
    expect(catalog.qtyCaps).toEqual(fromLegacy(nx.eval('CLEAN_UNIT_QTY_CAPS')))
    expect([...catalog.unitNotes]).toEqual(fromLegacy([...nx.eval('CLEAN_UNIT_CONDITIONS')]))
    expect([...catalog.visibleExceptionIds]).toEqual(fromLegacy([...nx.eval('CLEAN_UNITBOARD_VISIBLE_EXCEPTION_IDS')]))
    expect([...catalog.essenceExcludeIds]).toEqual(fromLegacy([...nx.eval('CLEAN_EXCLUDE_ESSENCE_UNITS')]))
    expect(catalog.specialConditions).toEqual(fromLegacy(nx.eval('CLEAN_SPECIAL_CONDITIONS')))
  })

  it('normalizes saved ids with the legacy aliases', () => {
    for (const raw of ['테사다르', '케이다란 초석', ' 나 루 드 ', 'ARES', 42, null, '']) {
      expect(normalizeSavedId(raw)).toBe(nx.normalizeSavedId(raw))
    }
  })

  it('rejects duplicate unit names with E1005 and missing data with E1003', () => {
    const rows = [UNIT_DATABASE[0]!, UNIT_DATABASE[0]!]
    expect(() => createCatalog(rows, NEXUS_USER_CONFIG)).toThrowError(expect.objectContaining({ code: 'E1005' }))
    expect(() => createCatalog(undefined)).toThrowError(expect.objectContaining({ code: 'E1003' }))
  })
})
