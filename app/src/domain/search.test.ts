import { describe, expect, it } from 'vitest'
import { fromLegacy, loadLegacyNexus, type LegacyRuntime } from '../../tests/legacy/harness'
import { POOLS, cat, contextFor, createRandom, legacyPayload, observeLegacy, randomCommand, randomState, seedLegacy } from '../../tests/unit/nexus-support'
import { serializeSaveData } from './persistence'
import { reconcile } from './reconcile'
import { applySuggestion, findUnitFlexible, getSearchSuggestions, processCommand, unitSearchKeys } from './search'
import { cloneState, type TranslateText } from './state'

const korean = loadLegacyNexus({ searchUi: true, timers: 'fake' })
const english = loadLegacyNexus({ searchUi: true, timers: 'fake', language: 'en' })
const translateOf = (legacy: LegacyRuntime): TranslateText | undefined => (legacy.i18n ? (text) => legacy.i18n!.translate(text) : undefined)

const random = createRandom(31)
const names = cat.unitList.map((unit) => unit.name)
const englishNames = names.map((name) => english.i18n!.translate(name))
const fragments = (list: readonly string[]) =>
  list.flatMap((name) => {
    const start = random.int(0, Math.max(0, name.length - 2))
    return [name.slice(0, 1), name.slice(0, 2), name.slice(start, start + random.int(1, 4)), name.toUpperCase(), ` ${name.split('').join(' ')} `]
  })
const QUERIES = [
  ...names,
  ...POOLS.all,
  ...fragments(names),
  ...englishNames,
  ...fragments(englishNames),
  ...POOLS.adversarial,
  '노바', '케리건', '테사다르', '고치', 'ares', 'ARES', 'nova', 'kerrigan', '  ', 'toString', 'hasOwnProperty',
]

describe.each([
  ['Korean', korean],
  ['English', english],
])('search parity in %s', (_language, legacy) => {
  const translate = translateOf(legacy)

  it('builds the same search keys for every unit', () => {
    for (const unit of cat.unitList) {
      expect(unitSearchKeys(unit, translate), unit.id).toEqual(fromLegacy(legacy.nx.unitSearchKeys(legacy.nx.unitMap.get(unit.id))))
    }
  })

  it('resolves names, fragments, aliases and junk like findUnitFlexible', () => {
    for (const query of QUERIES) {
      expect(findUnitFlexible(cat, query, translate)?.id ?? null, query).toBe(legacy.nx.findUnitFlexible(query)?.id ?? null)
    }
  })

  it('suggests the same units as the search box, for the last command segment', () => {
    const inputs = [...QUERIES.slice(0, 400), ...QUERIES.slice(0, 200).map((query) => `나루드*2/${query}*3`), '아몬/', '/', '*', '나루드*', 'a/b/c']
    for (const input of inputs) {
      legacy.search!.type(input)
      expect(getSearchSuggestions(cat, input, translate).map((unit) => unit.name), input).toEqual(legacy.search!.options())
    }
  })

  it('fills the input like picking a suggestion with the keyboard', () => {
    for (const input of ['나', '불새', '아몬*2/나', '나루드*3/케리*5', 'a/b*7', 'ker', '노바*x']) {
      const suggestions = getSearchSuggestions(cat, input, translate)
      for (let pick = 1; pick <= suggestions.length; pick++) {
        legacy.search!.type(input)
        for (let step = 0; step < pick; step++) legacy.search!.key('ArrowDown')
        legacy.search!.key('Enter')
        expect(applySuggestion(input, suggestions[pick - 1]!.name), `${input} #${pick}`).toBe(legacy.search!.input.value)
      }
    }
  })

  it('runs commands like the 실행 button: state, toast, cleared input and the result counts', () => {
    const ctx = contextFor('unitboard', translate)
    const commandRandom = createRandom(_language === 'English' ? 33 : 32)
    const pool = _language === 'English' ? englishNames.filter((name) => /[A-Za-z]/.test(name)) : []
    let matchedRuns = 0
    for (let i = 0; i < 250; i++) {
      const state = randomState(commandRandom)
      const command = i % 25 === 0 ? commandRandom.pick(['', '   ', '/', '*3', ' / ']) : randomCommand(commandRandom, pool)
      seedLegacy(legacy, state)
      const before = legacyPayload(legacy)
      let afterCommand = before
      legacy.search!.type(command)
      const effects = observeLegacy(legacy, () => {
        legacy.search!.run()
        afterCommand = legacyPayload(legacy)
      })
      const draft = cloneState(state)
      const result = processCommand(ctx, draft, command)
      expect(serializeSaveData(draft), `${command}: before the update`).toBe(afterCommand)
      if (result.commit) reconcile(ctx, draft)
      expect(serializeSaveData(draft), command).toBe(legacyPayload(legacy))
      expect({ commit: result.commit, toasts: result.toast ? [result.toast] : [] }, command).toEqual({ commit: effects.commit, toasts: effects.toasts })
      expect(result.clearInput, command).toBe(legacy.search!.input.value === '' && command !== '')
      expect(result.changed, command).toBe(afterCommand !== before)
      expect(result.blank, command).toBe(!command.trim())
      expect(result.matched > 0, command).toBe(result.switchToUnitboard)
      if (result.matched === 0 && !result.blank) expect(result.toast?.message, command).toBe(result.restricted > 0 ? '선택제한 유닛입니다.' : '유닛을 찾을 수 없습니다.')
      if (result.matched > 0) matchedRuns++
      legacy.advanceTime(5000)
    }
    expect(matchedRuns).toBeGreaterThan(100)
  })
})
