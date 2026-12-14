/**
 * Preferences against the legacy functions themselves (tests/legacy/harness.ts): setFontScale
 * and loadFontScale (nexus/app.js 2291–2303) for nexusFontScaleV2 and --fs-scale, switchLayout
 * and setupInitialView (2169–2191) for nexusLastMainView.
 */
import { describe, expect, it } from 'vitest'
import { loadLegacyNexus, type LegacyRuntime } from '../../tests/legacy/harness'
import {
  FONT_SCALE_DEFAULT,
  FONT_SCALE_STEP,
  clampFontScale,
  createPrefs,
  fontScaleLabel,
  lastMainViewOf,
  parseFontScale,
  parseLastMainView,
  type StyleTarget,
} from './prefs'
import { STORAGE_KEYS } from './storage'
import { createMemoryStorage } from './test-support'
import type { MainView } from './ui'

const FONT = STORAGE_KEYS.fontScale
const VIEW = STORAGE_KEYS.lastMainView

/** Legacy with --fs-scale writes and the #fontSizeLabel text recorded. */
function legacyWithProbes(storage: Record<string, string> = {}) {
  const legacy = loadLegacyNexus({ storage })
  const applied: string[] = []
  const documentElement = (legacy.context as { document: { documentElement: { style: StyleTarget['style'] } } }).document.documentElement
  documentElement.style.setProperty = (name, value) => void applied.push(`${name}=${String(value)}`)
  const label = legacy.stubElement('fontSizeLabel')
  return { legacy, applied, label: () => label.innerText as string | undefined }
}

function portWithProbes(storage = createMemoryStorage(), mode: 'main' | 'readonly' = 'main') {
  const applied: string[] = []
  const prefs = createPrefs({ storage, mode, root: { style: { setProperty: (name, value) => void applied.push(`${name}=${value}`) } } })
  return { prefs, storage, applied }
}

describe('font scale', () => {
  it('steps, clamps and stores exactly like legacy setFontScale, float drift included', () => {
    const { legacy, applied: legacyApplied, label } = legacyWithProbes()
    const { prefs, storage, applied } = portWithProbes()
    expect(prefs.store.get().fontScale).toBe(legacy.nx.eval('_fontScale'))
    const steps = [...Array(25).fill(FONT_SCALE_STEP), ...Array(30).fill(-FONT_SCALE_STEP), ...Array(7).fill(FONT_SCALE_STEP)] as number[]
    for (const [i, delta] of steps.entries()) {
      legacy.nx.eval(`setFontScale(_fontScale + ${delta})`)
      prefs.stepFontScale(delta)
      expect(storage.values.get(FONT), `step ${i}`).toBe(legacy.storage.get(FONT))
      expect(prefs.store.get().fontScale).toBe(legacy.nx.eval('_fontScale'))
      expect(fontScaleLabel(prefs.store.get().fontScale)).toBe(label())
    }
    expect(applied).toEqual(legacyApplied)
    expect(storage.values.get(FONT)).toBe('1.1500000000000004')
    expect(new Set(storage.writes.map(([, value]) => value)).has('2')).toBe(true)
  })

  it('ignores what legacy ignores and clamps what it clamps', () => {
    for (const value of [Number.NaN, Infinity, -Infinity, 0, -1, 0.79, 0.8, 1, 1.234, 2, 2.0000001, 99]) {
      const { legacy, applied: legacyApplied } = legacyWithProbes()
      const { prefs, storage, applied } = portWithProbes()
      legacy.nx.eval(`setFontScale(${value})`)
      prefs.setFontScale(value)
      expect(storage.values.get(FONT) ?? null, String(value)).toBe(legacy.storage.get(FONT) ?? null)
      expect(applied, String(value)).toEqual(legacyApplied)
      expect(clampFontScale(value)).toBe(Number.isFinite(value) ? legacy.nx.eval('_fontScale') : null)
    }
  })

  it('boots like legacy loadFontScale (parseFloat, clamp, rewrite)', () => {
    const raws = ['1.2abc', '3', '0.1', 'abc', '', '1', '1.0', '1.1500000000000001', ' 1.3', 'Infinity', '-1', '0.8', '2', '1e0', '0x2', '.95']
    for (const raw of raws) {
      const { legacy, applied: legacyApplied } = legacyWithProbes({ [FONT]: raw })
      // Run the boot function again with the probes installed.
      legacy.nx.eval('loadFontScale()')
      const { prefs, storage, applied } = portWithProbes(createMemoryStorage({ [FONT]: raw }))
      prefs.start()
      expect(storage.values.get(FONT), JSON.stringify(raw)).toBe(legacy.storage.get(FONT))
      expect(prefs.store.get().fontScale, JSON.stringify(raw)).toBe(legacy.nx.eval('_fontScale'))
      expect(applied, JSON.stringify(raw)).toEqual(legacyApplied)
      // Only a non-canonical string is rewritten (legacy rewrites it too; the same string is a no-op).
      expect(storage.writes.length > 0, JSON.stringify(raw)).toBe(parseFontScale(raw) !== null && String(parseFontScale(raw)) !== raw)
    }
    const { prefs, applied } = portWithProbes()
    prefs.start()
    expect([prefs.store.get().fontScale, applied]).toEqual([FONT_SCALE_DEFAULT, []])
  })

  it('follows other windows without writing back; a read-only window never writes', () => {
    const { prefs, storage, applied } = portWithProbes(createMemoryStorage({ [FONT]: '1.5' }))
    const stop = prefs.start()
    expect(prefs.start()).toBe(stop)
    const writes = storage.writes.length
    storage.external(FONT, '1.7000000000000002')
    expect(prefs.store.get().fontScale).toBe(1.7000000000000002)
    expect(applied.at(-1)).toBe('--fs-scale=1.7000000000000002')
    storage.external(FONT, null) // removed elsewhere: keep (legacy loadFontScale ignores empty)
    storage.external(FONT, 'junk')
    expect(prefs.store.get().fontScale).toBe(1.7000000000000002)
    storage.external(FONT, '9')
    expect(prefs.store.get().fontScale).toBe(2)
    expect(storage.writes.length).toBe(writes)
    stop()
    storage.external(FONT, '1')
    expect(prefs.store.get().fontScale).toBe(2)

    const popout = portWithProbes(createMemoryStorage({ [FONT]: '1.2abc' }), 'readonly')
    popout.prefs.start()
    popout.prefs.stepFontScale(FONT_SCALE_STEP)
    popout.prefs.rememberMainView('builder')
    expect(popout.prefs.store.get().fontScale).toBe(1.25)
    expect(popout.storage.writes).toEqual([])
  })
})

describe('last main view', () => {
  function legacyLayout(storage: Record<string, string> = {}): LegacyRuntime {
    const legacy = loadLegacyNexus({ storage })
    // switchLayout returns early without #mainLayout.
    legacy.stubElement('mainLayout')
    return legacy
  }

  it('writes what legacy switchLayout writes', () => {
    const legacy = legacyLayout()
    const { prefs, storage } = portWithProbes()
    for (const view of ['builder', 'checklist', 'unitboard', 'builder', 'builder', 'bogus'] as MainView[]) {
      legacy.nx.eval(`switchLayout(${JSON.stringify(view)})`)
      prefs.rememberMainView(view)
      expect(storage.values.get(VIEW), view).toBe(legacy.storage.get(VIEW))
      expect(lastMainViewOf(view)).toBe(legacy.storage.get(VIEW))
    }
  })

  it('restores what legacy setupInitialView restores', () => {
    for (const raw of ['builder', 'unitboard', 'checklist', 'Builder', '', 'junk', undefined]) {
      const legacy = legacyLayout(raw === undefined ? {} : { [VIEW]: raw })
      legacy.nx.eval('setupInitialView()') // writes the view it restored
      const { prefs } = portWithProbes(createMemoryStorage({ [VIEW]: raw }))
      expect(prefs.readLastMainView(), String(raw)).toBe(legacy.storage.get(VIEW))
      expect(parseLastMainView(raw)).toBe(legacy.storage.get(VIEW))
    }
  })
})
