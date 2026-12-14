/**
 * The UI timing rules of domain/README.md 'Timing that stays in the UI', as framework-agnostic
 * controllers with injectable timers, plus React hooks bound to the app's stores:
 *
 * - stepper hold-repeat (legacy startSmartChange / stopSmartChange, nexus/app.js 2235–2265)
 * - the 300 ms per-unit complete lock (checklist.js completeUnit, 587–606)
 * - the group 완료 two-click 4 s confirmation (checklist.js completeGroup, 626–661)
 * - 전체 초기화: 2 s pending with cancel, then 1.5 s done (app.js restoreAllCompleted, 1123–1145)
 * - the font buttons' hold-repeat (app.js startFontHold, 2274–2289)
 */
import { useEffect, useMemo, useSyncExternalStore } from 'react'
import type { CompleteResult, GroupResult, RestoreLevels } from '~/domain/progress'
import { completeGroupSignature } from '~/domain/progress'
import { smartChangeStep } from '~/domain/selection'
import { APP_INTERNAL, type UnitId } from '~/domain/system'
import { useNexusStore, type NexusStore } from './nexus-store'
import { getPrefs } from './prefs'

// ---------------------------------------------------------------------------------------------
// Timers and events

export type TimerHandle = unknown

/** setTimeout / clearTimeout; tests pass a fake clock. */
export interface Timers {
  setTimeout(callback: () => void, ms: number): TimerHandle
  clearTimeout(handle: TimerHandle): void
}

// Looked up at call time, so vi.useFakeTimers() also drives the default.
export const browserTimers: Timers = {
  setTimeout: (callback, ms) => globalThis.setTimeout(callback, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
}

/** Events that end a stepper or font hold anywhere on the page (app.js:2319). */
export const HOLD_STOP_EVENTS = ['pointerup', 'pointercancel', 'touchend', 'touchcancel', 'mouseup', 'contextmenu'] as const

/** The document as the controllers need it. */
export interface HoldDocument {
  readonly hidden: boolean
  addEventListener(type: string, listener: () => void, options?: boolean): void
  removeEventListener(type: string, listener: () => void, options?: boolean): void
}

/** Stops `hold` on the stop events and when the page is hidden (app.js:2319–2326). Returns the unbind. */
export function bindHoldStop(doc: HoldDocument, stop: () => void): () => void {
  const onVisibility = () => {
    if (doc.hidden) stop()
  }
  HOLD_STOP_EVENTS.forEach((type) => doc.addEventListener(type, stop))
  doc.addEventListener('visibilitychange', onVisibility)
  return () => {
    HOLD_STOP_EVENTS.forEach((type) => doc.removeEventListener(type, stop))
    doc.removeEventListener('visibilitychange', onVisibility)
  }
}

type Listener = () => void

function createEmitter() {
  const listeners = new Set<Listener>()
  return {
    emit: () => listeners.forEach((listener) => listener()),
    subscribe: (listener: Listener): (() => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

// ---------------------------------------------------------------------------------------------
// Stepper hold-repeat

/**
 * Delay before tick `tick` of a hold: 400 ms before tick 2, then 75, 70, … down to 20 ms
 * (legacy accelInterval 80 shrinking by 5 after every repeat, floor 20).
 */
export function stepperTickDelay(tick: number): number {
  if (tick <= 2) return APP_INTERNAL.holdStartDelay
  return Math.max(APP_INTERNAL.accelMinInterval, APP_INTERNAL.accelInterval - APP_INTERNAL.accelDecreaseStep * (tick - 2))
}

export interface StepperPress {
  readonly uid: UnitId
  /** +1 or −1 (legacy data-delta). */
  readonly delta: number
  /** Shift held when pressing: ×5 per tick. */
  readonly shift?: boolean
  /** The unit card the stepper sits on, if any: that card's next click is swallowed. */
  readonly cardUid?: UnitId | null
}

export interface StepperHoldOptions {
  /** Runs tick `tick` (from 1) of a press; the app runs smartChange(uid, smartChangeStep(delta, tick, shift)). */
  readonly tick: (press: StepperPress, tick: number) => void
  readonly timers?: Timers
  /** Legacy triggerHaptic, before every tick. */
  readonly vibrate?: () => void
}

export interface StepperHold {
  /** pointerdown on a stepper button: vibrate and tick 1 now, then repeat until stop(). */
  press(press: StepperPress): void
  /** A keyboard activation (click with detail 0): vibrate and one tick 1. */
  tap(press: StepperPress): void
  stop(): void
  isHolding(): boolean
  /** Any pointerdown on the page, before the stepper's own handler: forgets the card to swallow. */
  pointerDown(): void
  /** A unit card's click: true (and forgotten) when it follows a stepper press on that card. */
  takeCardClick(cardUid: UnitId): boolean
  /** Any click on the page, after the card's handler: forgets the card to swallow. */
  clearCardClick(): void
}

function defaultVibrate(): void {
  try {
    globalThis.navigator?.vibrate?.(APP_INTERNAL.hapticDuration)
  } catch {
    /* unsupported */
  }
}

export function createStepperHold(options: StepperHoldOptions): StepperHold {
  const timers = options.timers ?? browserTimers
  const vibrate = options.vibrate ?? defaultVibrate
  let timer: TimerHandle | null = null
  let count = 0
  let pointerCard: UnitId | null = null

  const stop = () => {
    if (timer !== null) timers.clearTimeout(timer)
    timer = null
    count = 0
  }
  const start = (press: StepperPress, repeat: boolean) => {
    stop()
    vibrate()
    options.tick(press, ++count)
    if (!repeat) {
      count = 0
      return
    }
    const schedule = () => {
      timer = timers.setTimeout(() => {
        vibrate()
        options.tick(press, ++count)
        schedule()
      }, stepperTickDelay(count + 1))
    }
    schedule()
  }

  return {
    press(press) {
      pointerCard = press.cardUid ?? null
      start(press, true)
    },
    tap: (press) => start(press, false),
    stop,
    isHolding: () => timer !== null,
    pointerDown() {
      pointerCard = null
    },
    takeCardClick(cardUid) {
      const swallow = pointerCard !== null && pointerCard === cardUid
      pointerCard = null
      return swallow
    },
    clearCardClick() {
      pointerCard = null
    },
  }
}

/** Binds a stepper hold to the page: stop events, and the card-click bookkeeping around React's handlers. */
export function bindStepperDocument(hold: StepperHold, doc: HoldDocument): () => void {
  const unbindStop = bindHoldStop(doc, hold.stop)
  // Capture runs before React's root listener (the stepper sets the card after this reset);
  // bubble runs after it (the card has read its flag by then).
  const onPointerDown = () => hold.pointerDown()
  const onClick = () => hold.clearCardClick()
  doc.addEventListener('pointerdown', onPointerDown, true)
  doc.addEventListener('click', onClick, false)
  return () => {
    unbindStop()
    doc.removeEventListener('pointerdown', onPointerDown, true)
    doc.removeEventListener('click', onClick, false)
  }
}

// ---------------------------------------------------------------------------------------------
// Complete lock

export interface CompleteLockOptions {
  readonly timers?: Timers
  /** Default 300 ms (legacy completeLockDelay). */
  readonly delayMs?: number
}

export interface CompleteLock {
  /**
   * Runs `complete` (returning the crafts processed) unless `uid` is locked, then locks it for
   * the delay either way. Returns the crafts processed, or null when the click was ignored.
   */
  run(uid: UnitId, complete: () => number): number | null
  /** Clicks on this unit's 완료/+1/+10 are ignored. */
  isLocked(uid: UnitId): boolean
  /** Its buttons are disabled: locked after a call that completed something (legacy re-enabled them at once otherwise). */
  isDisabled(uid: UnitId): boolean
  subscribe(listener: Listener): () => void
  dispose(): void
}

export function createCompleteLock(options: CompleteLockOptions = {}): CompleteLock {
  const timers = options.timers ?? browserTimers
  const delayMs = options.delayMs ?? APP_INTERNAL.completeLockDelay
  const locks = new Map<UnitId, { disabled: boolean; timer: TimerHandle }>()
  const emitter = createEmitter()

  return {
    run(uid, complete) {
      if (locks.has(uid)) return null
      const lock = {
        disabled: true,
        timer: timers.setTimeout(() => {
          locks.delete(uid)
          emitter.emit()
        }, delayMs),
      }
      locks.set(uid, lock)
      let processed = 0
      try {
        processed = complete()
      } finally {
        lock.disabled = processed > 0
        emitter.emit()
      }
      return processed
    },
    isLocked: (uid) => locks.has(uid),
    isDisabled: (uid) => locks.get(uid)?.disabled ?? false,
    subscribe: emitter.subscribe,
    dispose() {
      locks.forEach((lock) => timers.clearTimeout(lock.timer))
      locks.clear()
    },
  }
}

// ---------------------------------------------------------------------------------------------
// Group complete confirmation

export interface GroupConfirmOptions {
  readonly timers?: Timers
  /** Default 4000 ms. */
  readonly delayMs?: number
}

export interface PendingGroupComplete {
  readonly level: number
  readonly signature: string
}

export interface GroupConfirm {
  /**
   * A click on a group's 완료 with the current completeGroupSignature: 'confirmed' when a
   * confirmation for the same level and signature is pending (the caller then runs
   * completeGroup), otherwise 'armed' (a new 4 s confirmation replaces any other).
   */
  click(level: number, signature: string): 'armed' | 'confirmed'
  /** Drops the pending confirmation (legacy clearGroupCompleteConfirmation; 복구 does it first). */
  cancel(): void
  pending(): PendingGroupComplete | null
  subscribe(listener: Listener): () => void
  dispose(): void
}

export function createGroupConfirm(options: GroupConfirmOptions = {}): GroupConfirm {
  const timers = options.timers ?? browserTimers
  const delayMs = options.delayMs ?? 4000
  let pending: (PendingGroupComplete & { timer: TimerHandle }) | null = null
  const emitter = createEmitter()

  const cancel = () => {
    if (!pending) return
    timers.clearTimeout(pending.timer)
    pending = null
    emitter.emit()
  }

  return {
    click(level, signature) {
      if (pending && pending.level === level && pending.signature === signature) {
        cancel()
        return 'confirmed'
      }
      cancel()
      pending = { level, signature, timer: timers.setTimeout(cancel, delayMs) }
      emitter.emit()
      return 'armed'
    },
    cancel,
    pending: () => (pending ? { level: pending.level, signature: pending.signature } : null),
    subscribe: emitter.subscribe,
    dispose: cancel,
  }
}

// ---------------------------------------------------------------------------------------------
// 전체 초기화

export type ResetAllPhase = 'idle' | 'pending' | 'done'

export interface ResetAllOptions {
  /** The reset itself; the app runs nexusActions.resetAll(). */
  readonly run: () => void
  readonly timers?: Timers
  /** Default 2000 ms (legacy restoreAllPendingDelay). */
  readonly pendingMs?: number
  /** Default 1500 ms (legacy restoreAllResetDelay). */
  readonly doneMs?: number
}

export interface ResetAll {
  /** The button: idle → pending; pending → idle (cancel); ignored while done. Returns the new phase. */
  click(): ResetAllPhase
  /** idle; pending (label 초기화 대기, state 취소); done (label from labelDone, state 완료, disabled). */
  phase(): ResetAllPhase
  subscribe(listener: Listener): () => void
  dispose(): void
}

export function createResetAll(options: ResetAllOptions): ResetAll {
  const timers = options.timers ?? browserTimers
  const pendingMs = options.pendingMs ?? APP_INTERNAL.restoreAllPendingDelay
  const doneMs = options.doneMs ?? APP_INTERNAL.restoreAllResetDelay
  let phase: ResetAllPhase = 'idle'
  let timer: TimerHandle | null = null
  const emitter = createEmitter()
  const set = (next: ResetAllPhase) => {
    phase = next
    emitter.emit()
  }

  return {
    click() {
      if (phase === 'done') return phase
      if (phase === 'pending') {
        timers.clearTimeout(timer)
        timer = null
        set('idle')
        return phase
      }
      timer = timers.setTimeout(() => {
        timer = null
        options.run()
        set('done')
        timer = timers.setTimeout(() => {
          timer = null
          set('idle')
        }, doneMs)
      }, pendingMs)
      set('pending')
      return phase
    },
    phase: () => phase,
    subscribe: emitter.subscribe,
    dispose() {
      if (timer !== null) timers.clearTimeout(timer)
      timer = null
      phase = 'idle'
    },
  }
}

// ---------------------------------------------------------------------------------------------
// Font hold

export interface FontHoldOptions {
  /** One step of `delta`; the app runs prefs stepFontScale. */
  readonly step: (delta: number) => void
  readonly timers?: Timers
}

export interface FontHold {
  /** pointerdown: one step now, then after 600 ms one every 300 ms until stop(). */
  press(delta: number): void
  /** A keyboard activation (click with detail 0): one step. */
  tap(delta: number): void
  stop(): void
  isHolding(): boolean
}

export function createFontHold(options: FontHoldOptions): FontHold {
  const timers = options.timers ?? browserTimers
  let timer: TimerHandle | null = null
  const stop = () => {
    if (timer !== null) timers.clearTimeout(timer)
    timer = null
  }
  return {
    press(delta) {
      stop()
      options.step(delta)
      const loop = () => {
        options.step(delta)
        timer = timers.setTimeout(loop, APP_INTERNAL.fontHoldRepeatDelay)
      }
      timer = timers.setTimeout(loop, APP_INTERNAL.fontHoldStartDelay)
    },
    tap: (delta) => options.step(delta),
    stop,
    isHolding: () => timer !== null,
  }
}

// ---------------------------------------------------------------------------------------------
// React

interface AppControllers {
  readonly stepper: StepperHold
  readonly completeLock: CompleteLock
  readonly groupConfirm: GroupConfirm
  readonly resetAll: ResetAll
}

// One set per store, shared by every component (legacy kept them in its closure).
const controllers = new WeakMap<NexusStore, AppControllers>()

/** The controllers bound to a store's actions (the hooks use the store in context). */
export function getControllers(store: NexusStore): AppControllers {
  let found = controllers.get(store)
  if (!found) {
    found = {
      stepper: createStepperHold({
        tick: (press, tick) => store.actions.smartChange(press.uid, smartChangeStep(press.delta, tick, press.shift)),
      }),
      completeLock: createCompleteLock(),
      groupConfirm: createGroupConfirm(),
      resetAll: createResetAll({ run: () => store.actions.resetAll() }),
    }
    controllers.set(store, found)
  }
  return found
}

// Document bindings are shared by every component using the same controller.
const documentBindings = new Map<object, { count: number; unbind: () => void }>()

/** Binds `bind(document)` while any component using `key` is mounted. `bind` must depend on `key` only. */
function useDocumentBinding(key: object, bind: (doc: HoldDocument) => () => void): void {
  useEffect(() => {
    if (typeof document === 'undefined') return
    const entry = documentBindings.get(key) ?? { count: 0, unbind: bind(document) }
    entry.count++
    documentBindings.set(key, entry)
    return () => {
      if (--entry.count > 0) return
      entry.unbind()
      documentBindings.delete(key)
    }
    // bind is a function of key, so key alone decides re-binding.
  }, [key])
}

export interface StepperHandlers {
  /** The stepper button's onPointerDown: starts the hold. */
  pointerDown(event: { readonly shiftKey: boolean }, press: Omit<StepperPress, 'shift'>): void
  /** The stepper button's onClick: a keyboard activation (detail 0) steps once; pointer clicks did it on pointerdown. */
  click(event: { readonly detail: number; readonly shiftKey: boolean }, press: Omit<StepperPress, 'shift'>): void
  /** The unit card's onClick: true when the click ends a stepper press on this card and must be ignored. */
  takeCardClick(uid: UnitId): boolean
}

/** Stepper buttons of unit cards and cart rows (the hold runs nexusActions.smartChange). */
export function useStepperHold(): StepperHandlers {
  const hold = getControllers(useNexusStore()).stepper
  useDocumentBinding(hold, (doc) => bindStepperDocument(hold, doc))
  return useMemo(
    () => ({
      pointerDown: (event, press) => hold.press({ ...press, shift: event.shiftKey }),
      click: (event, press) => {
        if (event.detail === 0) hold.tap({ ...press, shift: event.shiftKey })
      },
      takeCardClick: (uid) => hold.takeCardClick(uid),
    }),
    [hold],
  )
}

export interface CompleteUnitControl {
  /** Clicks are ignored (300 ms after the last one). */
  readonly locked: boolean
  /** Disable the unit's 완료/+1/+10 buttons (besides their own rules). */
  readonly disabled: boolean
  /** 완료 (no amount) or +1/+10; null when ignored by the lock. */
  complete(amount?: number): CompleteResult | null
}

/** A checklist unit's 완료, +1 and +10 buttons. */
export function useCompleteUnit(uid: UnitId): CompleteUnitControl {
  const store = useNexusStore()
  const lock = getControllers(store).completeLock
  const locked = useSyncExternalStore(lock.subscribe, () => lock.isLocked(uid))
  const disabled = useSyncExternalStore(lock.subscribe, () => lock.isDisabled(uid))
  const complete = useMemo(
    () =>
      (amount?: number): CompleteResult | null => {
        const ran: { result: CompleteResult | null } = { result: null }
        lock.run(uid, () => (ran.result = store.actions.completeUnit(uid, amount)).processed)
        return ran.result
      },
    [lock, store, uid],
  )
  return { locked, disabled, complete }
}

export interface GroupCompleteControl {
  /** Level whose 완료 button shows 완료 확인 (group-complete-pending), or null. */
  readonly pendingLevel: number | null
  /** A group's 완료: the GroupResult when this click confirmed, null when it armed the confirmation. */
  complete(level: number, restoreLevels: RestoreLevels): GroupResult | null
  /** A group's 복구 (drops a pending confirmation first, as legacy does). */
  restore(level: number, restoreLevels: RestoreLevels): GroupResult
}

/** The checklist group header buttons. */
export function useGroupComplete(): GroupCompleteControl {
  const store = useNexusStore()
  const confirm = getControllers(store).groupConfirm
  const pendingLevel = useSyncExternalStore(confirm.subscribe, () => confirm.pending()?.level ?? null)
  const handlers = useMemo(
    () => ({
      complete: (level: number, restoreLevels: RestoreLevels) =>
        confirm.click(level, completeGroupSignature(store.getSnapshot())) === 'confirmed'
          ? store.actions.completeGroup(level, restoreLevels)
          : null,
      restore: (level: number, restoreLevels: RestoreLevels) => {
        confirm.cancel()
        return store.actions.resetGroupCompleted(level, restoreLevels)
      },
    }),
    [confirm, store],
  )
  return { pendingLevel, ...handlers }
}

/** The 전체 초기화 button. */
export function useResetAll(): { readonly phase: ResetAllPhase; click(): ResetAllPhase } {
  const control = getControllers(useNexusStore()).resetAll
  const phase = useSyncExternalStore(control.subscribe, control.phase)
  return useMemo(() => ({ phase, click: control.click }), [phase, control])
}

let appFontHold: FontHold | null = null

/** The app's font hold (steps prefs.stepFontScale). */
export function getFontHold(): FontHold {
  return (appFontHold ??= createFontHold({ step: (delta) => getPrefs().stepFontScale(delta) }))
}

export interface FontHoldHandlers {
  /** onPointerDown of 글씨 크게 (delta +FONT_SCALE_STEP) / 작게 (−FONT_SCALE_STEP). */
  pointerDown(event: { preventDefault(): void }, delta: number): void
  /** onClick: a keyboard activation (detail 0) steps once. */
  click(event: { readonly detail: number }, delta: number): void
}

/** The header's font size buttons. */
export function useFontHold(): FontHoldHandlers {
  const hold = getFontHold()
  useDocumentBinding(hold, bindFontDocument)
  return useMemo(
    () => ({
      pointerDown: (event, delta) => {
        event.preventDefault()
        hold.press(delta)
      },
      click: (event, delta) => {
        if (event.detail === 0) hold.tap(delta)
      },
    }),
    [hold],
  )
}

function bindFontDocument(doc: HoldDocument): () => void {
  return bindHoldStop(doc, getFontHold().stop)
}
