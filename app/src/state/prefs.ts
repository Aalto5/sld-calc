/**
 * Display preferences shared with the legacy site (same origin, same keys, same strings):
 *
 * - Font scale, `nexusFontScaleV2` (legacy setFontScale / loadFontScale, nexus/app.js
 *   2291–2303): 0.8–2.0, default 1, stepped by ±0.05 *without rounding*, so the stored string
 *   carries the float drift legacy writes ('1.1500000000000001'). Applied as --fs-scale on
 *   <html>. The legacy builder follows the key through its own storage listener.
 * - Last main view, `nexusLastMainView` (legacy setupInitialView / switchLayout, app.js
 *   2169–2191): 'builder' or 'unitboard' (the checklist is saved as 'unitboard').
 *
 * Read-only windows (the pop-out) never write either key.
 */
import { createStore, useSelector, type Store } from '@tanstack/react-store'
import { useEffect } from 'react'
import { APP_INTERNAL } from '~/domain/system'
import type { StorageAdapter } from './nexus-store'
import { STORAGE_KEYS, readStorage, subscribeStorage, writeStorage } from './storage'
import { detectWindowMode, type MainView, type WindowMode } from './ui'

/** Legacy `let _fontScale = 1.0` (app.js:243): the scale before anything is stored. */
export const FONT_SCALE_DEFAULT = 1
export const FONT_SCALE_MIN = APP_INTERNAL.fontScaleMin
export const FONT_SCALE_MAX = APP_INTERNAL.fontScaleMax
/** One press or repeat of the header's 글씨 크기 buttons. */
export const FONT_SCALE_STEP = APP_INTERNAL.fontScaleStep

/** Legacy setFontScale's clamp (app.js:2292–2293); null for a value it ignores (not finite). */
export function clampFontScale(scale: number): number | null {
  if (!Number.isFinite(scale)) return null
  return Math.max(FONT_SCALE_MIN, Math.min(FONT_SCALE_MAX, scale))
}

/** The stored and --fs-scale string: String(_fontScale) (app.js:2295, 2298). */
export function formatFontScale(scale: number): string {
  return String(scale)
}

/** A stored value as legacy loadFontScale reads it (app.js:2302): empty → none, else parseFloat, clamped. */
export function parseFontScale(raw: string | null | undefined): number | null {
  if (!raw) return null
  return clampFontScale(parseFloat(raw))
}

/** The #fontSizeLabel text (app.js:2297). */
export function fontScaleLabel(scale: number): string {
  return `${Math.round(scale * 100)}%`
}

/** The values nexusLastMainView holds. */
export type LastMainView = 'unitboard' | 'builder'

/** Legacy setupInitialView (app.js:2176–2178): only the exact string 'builder' restores the builder. */
export function parseLastMainView(raw: string | null | undefined): LastMainView {
  return raw === 'builder' ? 'builder' : 'unitboard'
}

/** What switchLayout writes for a view (app.js:2187–2191): unknown views and the checklist are 'unitboard'. */
export function lastMainViewOf(view: MainView | string): LastMainView {
  return view === 'builder' ? 'builder' : 'unitboard'
}

export interface PrefsState {
  /** Legacy _fontScale. */
  readonly fontScale: number
}

/** The element whose style gets --fs-scale. */
export interface StyleTarget {
  readonly style: { setProperty(name: string, value: string): void }
}

export interface PrefsOptions {
  /** Default 'main'. */
  readonly mode?: WindowMode
  readonly storage?: StorageAdapter
  /** Default document.documentElement; null applies nothing (tests). */
  readonly root?: StyleTarget | null
}

export interface Prefs {
  readonly mode: WindowMode
  readonly store: Store<PrefsState>
  /**
   * Legacy setFontScale: ignores non-finite values, clamps, applies --fs-scale and writes
   * String(scale) (main window only).
   */
  setFontScale(scale: number): void
  /** setFontScale(current + delta): one step of the header's font buttons (delta ±FONT_SCALE_STEP). */
  stepFontScale(delta: number): void
  /**
   * Boot: legacy loadFontScale (apply the stored scale; a main window rewrites it when the
   * stored string is not the canonical one), then follow nexusFontScaleV2 written by other
   * windows (the builder iframe, legacy tabs) without writing back. Returns the stop function.
   */
  start(): () => void
  /** The view to restore at boot (legacy setupInitialView). */
  readLastMainView(): LastMainView
  /**
   * Legacy switchLayout's write: call on boot with the view shown and on every main view
   * change (main window only; a read-only window ignores it).
   */
  rememberMainView(view: MainView): void
}

const browserStorage: StorageAdapter = { read: readStorage, write: writeStorage, subscribe: subscribeStorage }

function documentRoot(): StyleTarget | null {
  return typeof document === 'undefined' ? null : document.documentElement
}

export function createPrefs(options: PrefsOptions = {}): Prefs {
  const mode = options.mode ?? 'main'
  const persists = mode === 'main'
  const storage = options.storage ?? browserStorage
  const root = options.root === undefined ? documentRoot() : options.root
  const store = createStore<PrefsState>({ fontScale: FONT_SCALE_DEFAULT })

  const show = (scale: number): void => {
    if (store.get().fontScale !== scale) store.setState(() => ({ fontScale: scale }))
    root?.style.setProperty('--fs-scale', formatFontScale(scale))
  }

  const setFontScale = (scale: number): void => {
    const next = clampFontScale(scale)
    if (next === null) return
    show(next)
    if (persists) storage.write(STORAGE_KEYS.fontScale, formatFontScale(next))
  }

  let stop: (() => void) | null = null
  const start = (): (() => void) => {
    if (stop) return stop
    const raw = storage.read(STORAGE_KEYS.fontScale)
    const saved = parseFontScale(raw)
    if (saved !== null) {
      show(saved)
      // Legacy rewrites on every boot; only a non-canonical string actually changes.
      if (persists && formatFontScale(saved) !== raw) storage.write(STORAGE_KEYS.fontScale, formatFontScale(saved))
    }
    const unsubscribe = storage.subscribe([STORAGE_KEYS.fontScale], (change) => {
      if (change.key !== STORAGE_KEYS.fontScale) return
      const scale = parseFontScale(change.newValue)
      if (scale !== null) show(scale)
    })
    stop = () => {
      unsubscribe()
      stop = null
    }
    return stop
  }

  return {
    mode,
    store,
    setFontScale,
    stepFontScale: (delta) => setFontScale(store.get().fontScale + delta),
    start,
    readLastMainView: () => parseLastMainView(storage.read(STORAGE_KEYS.lastMainView)),
    rememberMainView: (view) => {
      if (persists) storage.write(STORAGE_KEYS.lastMainView, lastMainViewOf(view))
    },
  }
}

let appPrefs: Prefs | null = null

/** The app's preferences, in the mode of this window. */
export function getPrefs(): Prefs {
  return (appPrefs ??= createPrefs({ mode: detectWindowMode() }))
}

/** Applies the stored font scale and follows other windows. Call once on the client (AppRoot). */
export function startPrefs(): () => void {
  return getPrefs().start()
}

export function setFontScale(scale: number): void {
  getPrefs().setFontScale(scale)
}

/** The font-step function of the header's hold-repeat buttons (see interaction.ts useFontHold). */
export function stepFontScale(delta: number): void {
  getPrefs().stepFontScale(delta)
}

export function readLastMainView(): LastMainView {
  return getPrefs().readLastMainView()
}

export function rememberMainView(view: MainView): void {
  getPrefs().rememberMainView(view)
}

export function useFontScale(): number {
  return useSelector(getPrefs().store, (state) => state.fontScale)
}

/** '100%' … the header's font size reading. */
export function useFontScaleLabel(): string {
  return useSelector(getPrefs().store, (state) => fontScaleLabel(state.fontScale))
}

/** Writes nexusLastMainView whenever the shown main view changes, including the first render. */
export function useRememberMainView(view: MainView): void {
  useEffect(() => {
    rememberMainView(view)
  }, [view])
}
