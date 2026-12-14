import { describe, expect, it } from 'vitest'
import { fromLegacy, loadLegacyNexus } from '../../tests/legacy/harness'
import {
  POOLS,
  cat,
  contextFor,
  createRandom,
  legacyPayload,
  randomFavorites,
  randomSaveData,
  randomState,
  seedLegacy,
} from '../../tests/unit/nexus-support'
import { parseFavorites, parseSaveData, sanitizeRuntimeState, serializeFavorites, serializeSaveData, toggleFavorite } from './persistence'
import { reconcile } from './reconcile'
import { cloneState, createEmptyState } from './state'

const ctx = contextFor('unitboard')

/** Hand-written saves for the rules the random ones may miss. */
const EDGE_SAVES = [
  undefined, '', 'null', 'true', '5', '"text"', '[]', '{}', 'not json', '{', '{"active":"x"}',
  '{"active":[["테사다르",2],["태사다르",1]],"completed":[["케이다란 초석",3]]}',
  '{"active":[["나루드",5],["땅굴파괴자",99],["데하카고치",1],["없는유닛",1],["__proto__",1],["constructor",2]]}',
  '{"active":[["나루드",1]],"paused":[["나루드",1],["아몬",2]],"completedTargets":[["아몬",1],["땅굴파괴자",20]]}',
  '{"completed":[["아몬",40],["광부",0],["ARES",3],["ares",2],["Ares",1]],"selectionResetRetainedCompleted":[["아몬",50],["광부",2]]}',
  '{"cartTab":"done","hideCompleted":"yes","presetUsed":[[0,1],["2",true],[8,"x"],[9,true],[-1,true],[2.5,true],["x",true],[1]]}',
  '{"cartTab":"bogus","presetUsed":{"0":true},"hideCompleted":0}',
  '{"active":[["땅굴파괴자","3"],["원시케리건","2.9"],["특공대레이너",[4]],["짐레이너",true],["스투코프",null]]}',
]

describe('nexusSaveData parity with loadNexusState', () => {
  it('parses random, corrupt and legacy-format saves like loadNexusState, keeping `previous` on early returns', () => {
    const legacy = loadLegacyNexus()
    const random = createRandom(51)
    const raws = [...EDGE_SAVES, ...Array.from({ length: 600 }, () => randomSaveData(random))]
    for (const [i, raw] of raws.entries()) {
      const previous = i % 2 ? randomState(random) : createEmptyState()
      seedLegacy(legacy, previous)
      if (raw === undefined) legacy.storage.delete('nexusSaveData')
      else legacy.storage.set('nexusSaveData', raw)
      legacy.nx.loadNexusState()
      expect(serializeSaveData(parseSaveData(ctx, raw, previous)), String(raw)).toBe(legacyPayload(legacy))
    }
  })

  it('boots like legacy: parse, reconcile, then the first save is written', () => {
    const random = createRandom(52)
    for (const view of ['unitboard', 'checklist'] as const) {
      const viewCtx = contextFor(view)
      for (let i = 0; i < 70; i++) {
        const raw = i < EDGE_SAVES.length ? EDGE_SAVES[i] : randomSaveData(random)
        const legacy = loadLegacyNexus({ view, storage: raw === undefined ? {} : { nexusSaveData: raw } })
        const state = parseSaveData(viewCtx, raw)
        reconcile(viewCtx, state)
        expect(serializeSaveData(state), `${view} ${raw}`).toBe(legacy.storage.get('nexusSaveData'))
      }
    }
  })

  it('serializes byte-identically to getPersistedStatePayload', () => {
    const legacy = loadLegacyNexus()
    const random = createRandom(53)
    for (let i = 0; i < 200; i++) {
      const state = randomState(random, { junk: i % 2 === 0 })
      seedLegacy(legacy, state)
      expect(serializeSaveData(state)).toBe(legacyPayload(legacy))
    }
  })

  it('sanitizeRuntimeState matches on random raw states', () => {
    const legacy = loadLegacyNexus()
    const random = createRandom(54)
    for (let i = 0; i < 300; i++) {
      const state = randomState(random, { junk: true })
      // Overlaps between the maps, which sanitize resolves.
      if (random.chance(0.5)) state.paused.set(random.pick([...state.active.keys(), '나루드']), 2)
      if (random.chance(0.5)) state.active.set(random.pick([...state.completedTargets.keys(), '아몬']), 1)
      if (random.chance(0.2)) state.cartTab = random.pick(['bogus', '']) as never
      seedLegacy(legacy, state)
      legacy.nx.sanitizeRuntimeState()
      const draft = cloneState(state)
      sanitizeRuntimeState(cat, draft)
      expect(serializeSaveData(draft), `#${i}`).toBe(legacyPayload(legacy))
    }
  })
})

describe('nexusFavorites parity', () => {
  const EDGE_FAVORITES = [undefined, '', 'null', '{}', '"나루드"', 'not json', '[]', '["나루드","아몬"]', '["테사다르","태사다르"]', '["나 루 드",7,null,"없는유닛","ares","ARES"]', '["__proto__","constructor","toString"]']

  it('reads favorites like the legacy init + pruneFavorites, and rewrites the key only when legacy does', () => {
    const random = createRandom(55)
    const raws = [...EDGE_FAVORITES, ...Array.from({ length: 120 }, () => randomFavorites(random))]
    for (const raw of raws) {
      const legacy = loadLegacyNexus({ storage: raw === undefined ? {} : { nexusFavorites: raw } })
      const { favorites, changed } = parseFavorites(cat, raw)
      expect([...favorites], String(raw)).toEqual(fromLegacy([...legacy.nx.eval('_favorites')]))
      expect(changed ? serializeFavorites(favorites) : raw, String(raw)).toBe(legacy.storage.get('nexusFavorites'))
    }
  })

  it('toggles and serializes like toggleFavorite + saveFavorites', () => {
    const legacy = loadLegacyNexus()
    const random = createRandom(56)
    let favorites = parseFavorites(cat, undefined).favorites
    for (let i = 0; i < 300; i++) {
      const uid = random.chance(0.3) && favorites.size ? random.pick([...favorites]) : random.pick(random.chance(0.9) ? POOLS.all : POOLS.adversarial)
      const before = legacy.storage.get('nexusFavorites')
      legacy.click({ action: 'toggleFavorite', uid })
      const next = toggleFavorite(cat, favorites, uid)
      if (next) favorites = next
      expect(next ? serializeFavorites(next) : before, uid).toBe(legacy.storage.get('nexusFavorites'))
      expect([...favorites].sort(), uid).toEqual(fromLegacy([...legacy.nx.eval('_favorites')]).sort())
    }
  })
})
