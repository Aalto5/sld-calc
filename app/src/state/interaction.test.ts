/**
 * The interaction controllers against legacy's real listeners and timers (tests/legacy/harness.ts
 * with fake timers): the same input timeline must give the same ticks, vibrations, stored
 * strings and phases at the same times.
 */
import { createStore } from '@tanstack/react-store'
import { describe, expect, it } from 'vitest'
import { loadLegacyNexus, type LegacyRuntime } from '../../tests/legacy/harness'
import { cat, setLegacyRestoreLevels } from '../../tests/unit/nexus-support'
import { completeGroupSignature } from '~/domain/progress'
import { smartChangeStep } from '~/domain/selection'
import type { LanguageState } from '~/i18n/language'
import {
  bindHoldStop,
  createCompleteLock,
  createFontHold,
  createGroupConfirm,
  createResetAll,
  createStepperHold,
  stepperTickDelay,
  type HoldDocument,
  type StepperHold,
} from './interaction'
import { createNexusStore, type NexusStore } from './nexus-store'
import { createPrefs, FONT_SCALE_STEP } from './prefs'
import { STORAGE_KEYS } from './storage'
import { createManualClock, createMemoryStorage, type ManualClock, type MemoryStorage } from './test-support'
import { createUiStore } from './ui'

const SAVE = STORAGE_KEYS.saveData
const KOREAN: LanguageState = { lang: 'ko', requested: 'ko', dictionary: null, status: 'ready' }

interface Side {
  legacy: LegacyRuntime
  legacyVibrations: () => number
  store: NexusStore
  storage: MemoryStorage
  clock: ManualClock
  vibrations: number
}

function setup(view: 'unitboard' | 'checklist' = 'unitboard', initial: Record<string, string> = {}): Side {
  const legacy = loadLegacyNexus({ storage: initial, view, timers: 'fake' })
  const context = legacy.context as { navigator: { vibrate?: () => boolean } }
  let legacyVibrations = 0
  context.navigator.vibrate = () => {
    legacyVibrations++
    return true
  }
  const storage = createMemoryStorage(initial)
  const side: Side = {
    legacy,
    legacyVibrations: () => legacyVibrations,
    storage,
    clock: createManualClock(),
    vibrations: 0,
    store: createNexusStore({
      catalog: cat,
      storage,
      ui: createUiStore({ nexusView: view }),
      language: createStore(KOREAN),
      effects: { vibrate: () => void side.vibrations++, clearHighlight() {}, toast() {} },
    }),
  }
  return side
}

function stepper(side: Side): StepperHold {
  return createStepperHold({
    timers: side.clock,
    vibrate: () => void side.vibrations++,
    tick: (press, tick) => side.store.actions.smartChange(press.uid, smartChangeStep(press.delta, tick, press.shift)),
  })
}

/** Advances both clocks by `ms` in steps of `resolution`, recording `sample()` after each step. */
function timeline(side: Side, ms: number, resolution: number, sample: () => unknown): { legacy: unknown[]; port: unknown[] } {
  const legacy: unknown[] = []
  const port: unknown[] = []
  for (let t = resolution; t <= ms; t += resolution) {
    side.legacy.advanceTime(resolution)
    side.clock.advance(resolution)
    const [l, p] = sample() as [unknown, unknown]
    legacy.push([t, l])
    port.push([t, p])
  }
  return { legacy, port }
}

describe('stepper hold-repeat', () => {
  it('ticks at 0, 400, then every 75, 70, … 20 ms', () => {
    const times: number[] = [0]
    for (let tick = 2, at = 0; tick <= 20; tick++) times.push((at += stepperTickDelay(tick)))
    expect(times.slice(0, 15)).toEqual([0, 400, 475, 545, 610, 670, 725, 775, 820, 860, 895, 925, 950, 970, 990])
  })

  for (const { delta, shift, from } of [
    { delta: 1, shift: false, from: 0 },
    { delta: 1, shift: true, from: 0 },
    { delta: -1, shift: false, from: 16 },
  ]) {
    it(`matches legacy's pointer hold (delta ${delta}${shift ? ', shift' : ''})`, () => {
      const uid = '땅굴파괴자'
      const initial: Record<string, string> = from ? { [SAVE]: JSON.stringify({ active: [[uid, from]] }) } : {}
      const side = setup('unitboard', initial)
      const hold = stepper(side)
      const target = side.legacy.element({ action: 'smartChange', uid, delta: String(delta) })
      side.legacy.dispatch('pointerdown', { type: 'pointerdown', target, shiftKey: shift, stopPropagation() {}, preventDefault() {} })
      side.legacy.flush()
      hold.press({ uid, delta, shift })
      const sample = () => [
        [side.legacy.nx.activeUnits.get(uid) ?? 0, side.legacyVibrations(), side.legacy.storage.get(SAVE)],
        [side.store.getSnapshot().active.get(uid) ?? 0, side.vibrations, side.storage.values.get(SAVE)],
      ]
      const [l0, p0] = sample() as [unknown, unknown]
      expect(p0).toEqual(l0)
      const held = timeline(side, 1200, 5, sample)
      expect(held.port).toEqual(held.legacy)
      // pointerup (any stop event) ends both holds.
      side.legacy.dispatch('pointerup', { type: 'pointerup' })
      hold.stop()
      const after = timeline(side, 500, 5, sample)
      expect(after.port).toEqual(after.legacy)
      expect(hold.isHolding()).toBe(false)
      expect(side.clock.pending()).toBe(0)
    })
  }

  it('a keyboard activation is one tick 1 with its haptic (click detail 0)', () => {
    const side = setup()
    const hold = stepper(side)
    for (const shift of [false, true, false]) {
      side.legacy.click({ action: 'smartChange', uid: '땅굴파괴자', delta: '1' }, { detail: 0, shiftKey: shift })
      side.legacy.flush()
      hold.tap({ uid: '땅굴파괴자', delta: 1, shift })
      expect([side.store.getSnapshot().active.get('땅굴파괴자'), side.vibrations]).toEqual([side.legacy.nx.activeUnits.get('땅굴파괴자'), side.legacyVibrations()])
      expect(side.storage.values.get(SAVE)).toBe(side.legacy.storage.get(SAVE))
    }
    // A pointer click (detail ≥ 1) does nothing: the pointerdown already stepped.
    side.legacy.click({ action: 'smartChange', uid: '땅굴파괴자', delta: '1' }, { detail: 1 })
    side.legacy.flush()
    expect(side.legacy.nx.activeUnits.get('땅굴파괴자')).toBe(7)
    expect(side.clock.pending()).toBe(0)
  })

  it('swallows the card click that follows a stepper press on the same card', () => {
    const side = setup()
    const hold = stepper(side)
    const uid = '땅굴파괴자'
    const card = { dataset: { uid } }
    const stepperOnCard = {
      dataset: { action: 'smartChange', uid, delta: '1' },
      closest: (selector: string) => (selector === '[data-action="smartChange"]' ? stepperOnCard : selector === '.unit-card' ? card : null),
    }
    const clickCard = () => {
      side.legacy.click({ action: 'toggleUnit', uid })
      side.legacy.flush()
      if (!hold.takeCardClick(uid)) side.store.actions.toggleUnit(uid)
      hold.clearCardClick()
    }
    side.legacy.dispatch('pointerdown', { type: 'pointerdown', target: stepperOnCard, shiftKey: false, stopPropagation() {}, preventDefault() {} })
    side.legacy.dispatch('pointerup', { type: 'pointerup' })
    side.legacy.flush()
    hold.pointerDown()
    hold.press({ uid, delta: 1, cardUid: uid })
    hold.stop()
    clickCard() // swallowed
    expect(side.legacy.nx.activeUnits.get(uid)).toBe(1)
    clickCard() // toggles
    expect(side.legacy.nx.activeUnits.get(uid)).toBeUndefined()
    expect(side.storage.values.get(SAVE)).toBe(side.legacy.storage.get(SAVE))
    // Any other pointerdown in between forgets the card; a stepper off cards never swallows.
    hold.press({ uid, delta: 1, cardUid: uid })
    hold.stop()
    hold.pointerDown()
    expect(hold.takeCardClick(uid)).toBe(false)
    hold.press({ uid, delta: 1 })
    hold.stop()
    expect(hold.takeCardClick(uid)).toBe(false)
  })

  it('stops on every legacy stop event and when the page is hidden', () => {
    const listeners = new Map<string, () => void>()
    const doc: HoldDocument & { hidden: boolean } = {
      hidden: false,
      addEventListener: (type, listener) => void listeners.set(type, listener),
      removeEventListener: (type) => void listeners.delete(type),
    }
    let stops = 0
    const unbind = bindHoldStop(doc, () => void stops++)
    expect([...listeners.keys()]).toEqual(['pointerup', 'pointercancel', 'touchend', 'touchcancel', 'mouseup', 'contextmenu', 'visibilitychange'])
    listeners.forEach((listener, type) => type !== 'visibilitychange' && listener())
    listeners.get('visibilitychange')!()
    doc.hidden = true
    listeners.get('visibilitychange')!()
    expect(stops).toBe(7)
    unbind()
    expect(listeners.size).toBe(0)
  })
})

describe('complete lock (300 ms)', () => {
  it('ignores clicks on a unit for 300 ms after each call, as legacy does', () => {
    const side = setup('checklist', { [SAVE]: JSON.stringify({ active: [['땅굴파괴자', 5], ['아몬', 1]] }) })
    const lock = createCompleteLock({ timers: side.clock })
    const at = (ms: number) => {
      side.legacy.advanceTime(ms)
      side.clock.advance(ms)
    }
    const click = (uid: string, amount?: number) => {
      if (amount === undefined) side.legacy.click({ action: 'completeUnit', uid })
      else side.legacy.click({ action: 'addComplete', uid, batch: String(amount) })
      side.legacy.flush()
      const processed = lock.run(uid, () => side.store.actions.completeUnit(uid, amount).processed)
      expect(side.storage.values.get(SAVE)).toBe(side.legacy.storage.get(SAVE))
      return processed
    }
    expect(click('땅굴파괴자', 1)).toBe(1)
    expect(lock.isDisabled('땅굴파괴자')).toBe(true)
    at(100)
    expect(click('땅굴파괴자', 1)).toBeNull()
    expect(click('아몬', 10)).toBe(0) // other units are not locked; +10 with fewer left does nothing
    expect([lock.isLocked('아몬'), lock.isDisabled('아몬')]).toEqual([true, false])
    at(199)
    expect(click('땅굴파괴자')).toBeNull()
    at(1)
    expect(lock.isLocked('땅굴파괴자')).toBe(false)
    expect(click('땅굴파괴자')).toBe(4)
    at(300)
    expect(click('아몬')).toBe(1)
    expect(side.clock.pending()).toBe(1)
    lock.dispose()
    expect(lock.isLocked('아몬')).toBe(false)
  })
})

describe('group complete confirmation (4 s)', () => {
  it('completes on the second click with the same level and signature only', () => {
    const levels: [string, number][] = [['땅굴파괴자', 5], ['아몬', 5]]
    const side = setup('checklist', { [SAVE]: JSON.stringify({ active: [['땅굴파괴자', 2], ['아몬', 1]] }) })
    setLegacyRestoreLevels(side.legacy, levels)
    const confirm = createGroupConfirm({ timers: side.clock })
    const at = (ms: number) => {
      side.legacy.advanceTime(ms)
      side.clock.advance(ms)
    }
    const click = (level: number) => {
      side.legacy.click({ action: 'completeGroup', level: String(level) })
      side.legacy.flush()
      const outcome = confirm.click(level, completeGroupSignature(side.store.getSnapshot()))
      if (outcome === 'confirmed') side.store.actions.completeGroup(level, new Map(levels))
      expect(side.storage.values.get(SAVE), `click ${level}`).toBe(side.legacy.storage.get(SAVE))
      return outcome
    }
    const toggle = (uid: string) => {
      side.legacy.click({ action: 'toggleUnit', uid })
      side.legacy.flush()
      side.store.actions.toggleUnit(uid)
    }
    expect(click(5)).toBe('armed')
    at(4000) // expired
    expect(confirm.pending()).toBeNull()
    expect(click(5)).toBe('armed')
    expect(click(4)).toBe('armed') // another level re-arms
    toggle('나루드')
    expect(click(4)).toBe('armed') // the state changed: re-armed
    at(3999)
    expect(confirm.pending()?.level).toBe(4)
    side.legacy.click({ action: 'resetGroup', level: '2' }) // 복구 drops the confirmation
    confirm.cancel()
    expect(click(4)).toBe('armed')
    expect(click(5)).toBe('armed')
    expect(click(5)).toBe('confirmed')
    expect([...side.store.getSnapshot().completedTargets.keys()].sort()).toEqual(['땅굴파괴자', '아몬'])
    expect(side.clock.pending()).toBe(0)
  })
})

describe('전체 초기화 (2 s pending, 1.5 s done)', () => {
  it('follows legacy restoreAllCompleted', () => {
    const side = setup('checklist', { [SAVE]: JSON.stringify({ active: [['땅굴파괴자', 2]], paused: [['아몬', 1]] }) })
    const reset = createResetAll({ timers: side.clock, run: () => side.store.actions.resetAll() })
    const legacyPhase = () => side.legacy.nx.eval("_restoreAllCooldown ? 'done' : _restoreAllPendingTimer ? 'pending' : 'idle'")
    const check = (label: string) => {
      expect(reset.phase(), label).toBe(legacyPhase())
      expect(side.storage.values.get(SAVE), label).toBe(side.legacy.storage.get(SAVE))
    }
    const click = () => {
      side.legacy.click({ action: 'restoreAllCompleted' })
      side.legacy.flush()
      reset.click()
    }
    const at = (ms: number) => {
      side.legacy.advanceTime(ms)
      side.clock.advance(ms)
    }
    click()
    check('armed')
    at(1000)
    click()
    check('cancelled')
    at(5000)
    check('nothing pending')
    click()
    at(1999)
    check('still pending')
    at(1)
    check('reset ran')
    expect(reset.phase()).toBe('done')
    click()
    check('ignored while done')
    at(1499)
    check('still done')
    at(1)
    check('idle again')
    side.store.actions.toggleUnit('아몬')
    side.legacy.click({ action: 'toggleUnit', uid: '아몬' })
    side.legacy.flush()
    click()
    at(2000)
    check('second reset')
    reset.dispose()
    expect(side.clock.pending()).toBe(0)
  })
})

describe('font hold (600 ms, then every 300 ms)', () => {
  for (const delta of [FONT_SCALE_STEP, -FONT_SCALE_STEP]) {
    it(`matches legacy startFontHold (${delta > 0 ? 'increase' : 'decrease'})`, () => {
      const side = setup()
      const storage = createMemoryStorage()
      const prefs = createPrefs({ storage, root: null })
      const clock = createManualClock()
      const hold = createFontHold({ timers: clock, step: prefs.stepFontScale })
      const action = delta > 0 ? 'increaseFont' : 'decreaseFont'
      side.legacy.dispatch('pointerdown', { type: 'pointerdown', target: side.legacy.element({ action }), preventDefault() {}, stopPropagation() {} })
      hold.press(delta)
      const legacyValues: unknown[] = [[0, side.legacy.storage.get(STORAGE_KEYS.fontScale)]]
      const portValues: unknown[] = [[0, storage.values.get(STORAGE_KEYS.fontScale)]]
      for (let t = 10; t <= 6000; t += 10) {
        side.legacy.advanceTime(10)
        clock.advance(10)
        legacyValues.push([t, side.legacy.storage.get(STORAGE_KEYS.fontScale)])
        portValues.push([t, storage.values.get(STORAGE_KEYS.fontScale)])
      }
      expect(portValues).toEqual(legacyValues)
      side.legacy.dispatch('contextmenu', { type: 'contextmenu' })
      hold.stop()
      expect(clock.pending()).toBe(0)
      // A keyboard activation steps once.
      side.legacy.click({ action, uid: '' }, { detail: 0 })
      hold.tap(delta)
      expect(storage.values.get(STORAGE_KEYS.fontScale)).toBe(side.legacy.storage.get(STORAGE_KEYS.fontScale))
    })
  }
})
