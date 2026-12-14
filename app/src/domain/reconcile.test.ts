import { describe, expect, it } from 'vitest'
import { loadLegacyNexus } from '../../tests/legacy/harness'
import { POOLS, contextFor, createRandom, legacyPayload, legacyRequirements, portRequirements, randomState, seedLegacy } from '../../tests/unit/nexus-support'
import { serializeSaveData } from './persistence'
import { reconcile } from './reconcile'

describe('reconcile parity with the legacy update pipeline (debouncedUpdateAllPanels)', () => {
  for (const view of ['unitboard', 'checklist'] as const) {
    it(`clamps, syncs preset usage and sanitizes like legacy in ${view} view, then saves the same string`, () => {
      const legacy = loadLegacyNexus({ view })
      const ctx = contextFor(view)
      const random = createRandom(view === 'checklist' ? 61 : 62)
      let changed = 0
      for (let i = 0; i < 300; i++) {
        const state = randomState(random, { junk: i % 2 === 0 })
        // Overlaps the sanitize step resolves (a re-selected completed target, a paused target).
        if (random.chance(0.3) && state.completedTargets.size) state.active.set(random.pick([...state.completedTargets.keys()]), 1)
        if (random.chance(0.3)) state.paused.set(random.pick([...state.active.keys(), random.pick(POOLS.selectable)]), 2)
        const before = serializeSaveData(state)
        seedLegacy(legacy, state)
        legacy.nx.debouncedUpdateAllPanels()
        legacy.flush()
        const calc = reconcile(ctx, state)
        expect(serializeSaveData(state), `#${i} ${before}`).toBe(legacyPayload(legacy))
        expect(serializeSaveData(state), `#${i} saved`).toBe(legacy.storage.get('nexusSaveData'))
        // The requirements returned are those of the reconciled state.
        expect(portRequirements(calc), `#${i}`).toEqual(legacyRequirements(legacy))
        if (serializeSaveData(state) !== before) changed++
      }
      expect(changed).toBeGreaterThan(100)
    })
  }
})
