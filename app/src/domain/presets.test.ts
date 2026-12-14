import { describe, expect, it } from 'vitest'
import { fromLegacy, loadLegacyNexus, type LegacyRuntime } from '../../tests/legacy/harness'
import { POOLS, cat, contextFor, createRandom, legacyPayload, randomState, seedLegacy, type Random } from '../../tests/unit/nexus-support'
import { serializeSaveData } from './persistence'
import {
  applyFinalGoalPresetTopLevelFilter,
  filterTopLevelFinalGoalTargets,
  getCartPresetUnitQty,
  getPresetBook,
  getPresetCommandTargets,
  getPresetGroups,
  isFinalGoalPreset,
  isPresetActiveInCart,
  isTargetCoveredByHigherTarget,
  syncPresetUsageState,
  type Preset,
} from './presets'
import { getDependencies } from './requirements'
import { cloneState, createEmptyState, type NexusState, type TranslateText } from './state'

const legacy = loadLegacyNexus()
const english = loadLegacyNexus({ language: 'en' })
const book = getPresetBook(cat)
const ctx = contextFor('unitboard')

/** A Map built inside the legacy realm (legacy checks `instanceof Map`). */
function legacyMap(runtime: LegacyRuntime, entries: [string, number][]): Map<string, number> {
  ;(runtime.context as any).__entries = entries
  return runtime.nx.eval('new Map(window.__entries)')
}

/** A state holding (parts of) a preset's targets in the cart, plus some noise. */
function stateAroundPreset(random: Random, preset: Preset): NexusState {
  const state = random.chance(0.3) ? randomState(random) : createEmptyState()
  getPresetCommandTargets(cat, preset).forEach((qty, uid) => {
    const roll = random.next()
    if (roll < 0.45) state.active.set(uid, qty)
    else if (roll < 0.6) state.paused.set(uid, qty)
    else if (roll < 0.75) state.completedTargets.set(uid, qty)
    else if (roll < 0.85) state.active.set(uid, Math.max(1, qty - 1))
  })
  return state
}

describe('preset book parity with initializeFinalGoalPresets', () => {
  it('has the same presets, in the same order, and the same final-goal ids', () => {
    expect(book.presets).toEqual(fromLegacy(legacy.nx.PRESETS))
    expect([...book.finalGoalPresetIds]).toEqual(fromLegacy([...legacy.nx.finalGoalPresetIds]))
    expect(book.presets.map((preset) => preset.label)).toEqual(['불나아', '불나비', '불아비', '땅굴*8', '코랄 10종', '아이어 10종', '제루스 9종', '혼종 7종', '통합 33종'])
    book.presets.forEach((preset, idx) => expect(isFinalGoalPreset(preset), preset.label).toBe(legacy.nx.isFinalGoalPreset(legacy.nx.PRESETS[idx])))
  })

  it('lists the preset tabs like renderPresetButtons', () => {
    const tabBar = legacy.stubElement('presetInlineTabBar')
    legacy.stubElement('presetInlineBtnList')
    legacy.stubElement('presetInlineWrap')
    legacy.nx.eval('renderPresetButtons()')
    const tabs = [...String(tabBar.innerHTML).matchAll(/data-tab="([^"]*)"/g)].map((match) => match[1])
    expect(getPresetGroups(book)).toEqual(tabs)
  })

  it.each([
    ['Korean', legacy, undefined],
    ['English', english, (text: string) => english.i18n!.translate(text)],
  ] as [string, LegacyRuntime, TranslateText | undefined][])('resolves preset command targets like getPresetCommandTargets in %s', (_language, runtime, translate) => {
    const extra: Preset[] = [
      { label: 'junk', group: '일반 프리셋', command: '나루드*3/없는유닛/데하카고치/땅굴파괴자*99/ 아몬 *2/땅굴파괴자*9' },
      { label: 'empty', group: '일반 프리셋', command: '' },
      { label: 'aliases', group: '최종목표 프리셋', command: '테사다르/노바*2/케리건*0/*5//ares' },
    ]
    for (const preset of [...book.presets, ...extra]) {
      expect([...getPresetCommandTargets(cat, preset, translate)], preset.label).toEqual(fromLegacy([...runtime.nx.getPresetCommandTargets(preset)]))
    }
  })
})

describe('preset usage parity', () => {
  it('isPresetActiveInCart and syncPresetUsageState match on carts around each preset', () => {
    const random = createRandom(41)
    let active = 0
    for (let i = 0; i < 300; i++) {
      const state = stateAroundPreset(random, random.pick(book.presets))
      seedLegacy(legacy, state)
      book.presets.forEach((preset, idx) => {
        const used = isPresetActiveInCart(ctx, state, preset)
        expect(used, `#${i} ${preset.label}`).toBe(legacy.nx.isPresetActiveInCart(legacy.nx.PRESETS[idx]))
        if (used) active++
      })
      const draft = cloneState(state)
      expect(syncPresetUsageState(ctx, draft), `#${i}`).toBe(legacy.nx.syncPresetUsageState())
      expect(serializeSaveData(draft), `#${i}`).toBe(legacyPayload(legacy))
    }
    expect(active).toBeGreaterThan(100)
  })

  it('counts cart quantities like getCartPresetUnitQty', () => {
    const random = createRandom(42)
    for (let i = 0; i < 100; i++) {
      const state = randomState(random, { junk: true })
      seedLegacy(legacy, state)
      for (const uid of new Set([...state.active.keys(), ...state.paused.keys(), ...state.completedTargets.keys(), random.pick(POOLS.all)])) {
        expect(getCartPresetUnitQty(state, uid), uid).toBe(legacy.nx.eval(`getCartPresetUnitQty(${JSON.stringify(uid)})`))
      }
    }
  })
})

describe('final-goal top-level filter parity', () => {
  const finalIds = [...book.finalGoalPresetIds]

  it('isTargetCoveredByHigherTarget matches', () => {
    const random = createRandom(43)
    for (let i = 0; i < 300; i++) {
      const targets = Array.from({ length: random.int(0, 8) }, () => random.pick(random.chance(0.8) ? finalIds : POOLS.all))
      const uid = random.chance(0.7) && targets.length ? random.pick(targets) : random.pick(POOLS.all)
      expect(isTargetCoveredByHigherTarget(cat, uid, targets), `${uid} in ${targets}`).toBe(legacy.nx.isTargetCoveredByHigherTarget(uid, targets))
    }
  })

  it('filterTopLevelFinalGoalTargets and applyFinalGoalPresetTopLevelFilter match', () => {
    // Final goals that are ingredients of another final goal (of another essence group).
    const covered = finalIds.flatMap((higher) => [...getDependencies(cat, higher)].filter((uid) => uid !== higher && book.finalGoalPresetIds.has(uid)).map((uid) => [higher, uid]))
    expect(covered.length).toBeGreaterThan(0)
    const random = createRandom(44)
    let filtered = 0
    for (let i = 0; i < 300; i++) {
      const entries: [string, number][] = Array.from({ length: random.int(0, 10) }, () => [random.pick(random.chance(0.8) ? finalIds : POOLS.all), random.int(1, 3)])
      if (random.chance(0.5)) random.pick(covered).forEach((uid) => entries.splice(random.int(0, entries.length), 0, [uid, 1]))
      const map = new Map(entries)
      const lmap = legacyMap(legacy, [...map])
      const changed = filterTopLevelFinalGoalTargets(ctx, map)
      expect(changed, `#${i}`).toBe(legacy.nx.filterTopLevelFinalGoalTargets(lmap))
      expect([...map], `#${i}`).toEqual(fromLegacy([...lmap]))
      if (changed) filtered++

      const state = randomState(random)
      entries.forEach(([uid, qty]) => (random.chance(0.6) ? state.active : state.paused).set(uid, qty))
      seedLegacy(legacy, state)
      expect(applyFinalGoalPresetTopLevelFilter(ctx, state), `#${i}`).toBe(legacy.nx.applyFinalGoalPresetTopLevelFilter())
      expect(serializeSaveData(state), `#${i}`).toBe(legacyPayload(legacy))
    }
    expect(filtered).toBeGreaterThan(50)
  })
})
