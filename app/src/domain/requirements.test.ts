import { describe, expect, it } from 'vitest'
import { fromLegacy, loadLegacyNexus } from '../../tests/legacy/harness'
import {
  POOLS,
  cat,
  createRandom,
  legacyRequirements,
  portRequirements,
  randomState,
  seedLegacy,
} from '../../tests/unit/nexus-support'
import { getPresetBook, getPresetCommandTargets } from './presets'
import { calculateBoardRequirements, getDependencies, getReasonGradeRank, getReasonTagClass } from './requirements'
import { createEmptyState, type NexusState } from './state'

const legacy = loadLegacyNexus()

function expectParity(state: NexusState, label: string) {
  seedLegacy(legacy, state)
  const port = portRequirements(calculateBoardRequirements(cat, state.active, state.completed))
  expect(port, label).toEqual(legacyRequirements(legacy))
}

describe('calculateBoardRequirements parity with nexus/app.js', () => {
  it('matches for every unit selected alone, at qty 1 and 3', () => {
    for (const uid of POOLS.all) {
      for (const qty of [1, 3]) {
        const state = createEmptyState()
        state.active.set(uid, qty)
        expectParity(state, `${uid}*${qty}`)
      }
    }
  })

  it('matches for every unit selected alone with half of its materials completed', () => {
    for (const uid of POOLS.all) {
      const state = createEmptyState()
      state.active.set(uid, 2)
      const { baseMap } = calculateBoardRequirements(cat, state.active, state.completed)
      ;[...baseMap].forEach(([id, need], index) => {
        if (index % 2) state.completed.set(id, Math.ceil(need / 2))
      })
      expectParity(state, uid)
    }
  })

  it('matches on random selections with random progress (merged targets, tools, one-time caps)', () => {
    const random = createRandom(42)
    for (let i = 0; i < 400; i++) expectParity(randomState(random, { junk: i % 4 === 0 }), `random #${i}`)
  })

  it('matches for the targets of every preset, fresh and half completed', () => {
    for (const preset of getPresetBook(cat).presets) {
      const state = createEmptyState()
      getPresetCommandTargets(cat, preset).forEach((qty, uid) => state.active.set(uid, qty))
      expectParity(state, preset.label)
      const { reqMap } = calculateBoardRequirements(cat, state.active, state.completed)
      ;[...reqMap].forEach(([id, need], index) => {
        if (index % 3 === 0) state.completed.set(id, need)
      })
      expectParity(state, `${preset.label} half done`)
    }
  })

  it('returns the cached result for equal inputs and recomputes when they change', () => {
    const active = new Map([['나루드', 1], ['아몬', 1]])
    const completed = new Map([['혼종파멸자', 1]])
    const first = calculateBoardRequirements(cat, active, completed)
    expect(calculateBoardRequirements(cat, new Map(active), new Map(completed))).toBe(first)
    // Completed order never matters; active order does (it is the Map order of the result).
    expect(calculateBoardRequirements(cat, active, new Map([...completed].reverse()))).toBe(first)
    const reordered = calculateBoardRequirements(cat, new Map([...active].reverse()), completed)
    expect(reordered).not.toBe(first)
    expect(new Map(reordered.reqMap)).toEqual(new Map(first.reqMap))
    expect(calculateBoardRequirements(cat, new Map([['나루드', 2]]), completed)).not.toBe(first)
  })
})

describe('getDependencies parity with nexus/app.js', () => {
  it('matches for every unit, auto-cost slot and unknown id', () => {
    for (const uid of [...POOLS.all, '갓오타', '메시브', '자동포탑', '없는유닛', '']) {
      const expected = fromLegacy([...legacy.nx.getDependencies(uid)])
      expect([...getDependencies(cat, uid)], uid).toEqual(expected)
    }
  })
})

describe('reason helpers parity with nexus/app.js', () => {
  it('ranks grades and picks tag classes like legacy', () => {
    for (const grade of ['슈퍼히든', '고유히든', '히든', '레전드', '헬', '유니크', '에픽', '레어', '매직', '기초', '', '없는등급']) {
      expect(getReasonGradeRank(grade), grade).toBe(legacy.nx.eval(`getReasonGradeRank(${JSON.stringify(grade)})`))
      expect(getReasonTagClass(grade), grade).toBe(legacy.nx.eval(`getReasonTagClassByGrade(${JSON.stringify(grade)})`))
    }
  })
})
