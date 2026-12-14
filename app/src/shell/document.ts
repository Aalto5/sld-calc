/**
 * <html> attributes and window-level behaviour legacy set outside its panels:
 *
 * - `lang` and `html.nexus-lang-en` follow the displayed language (common/i18n.js
 *   syncDocumentLanguage); a change also fires a synthetic `resize`, as legacy notify() did,
 *   so size-dependent layouts recompute;
 * - `html[data-pivot-columns]` (nexus/responsive.js updatePivotColumns) on high-resolution
 *   portrait desktops, refreshed on focus and on viewport changes;
 * - viewport changes close the font size popup (responsive.js handleViewportChange);
 * - `html.nexus-tab-focus` while the keyboard drives focus (index.html:38–43).
 */
import { useEffect } from 'react'
import { languageStore, type Language } from '~/i18n/language'
import { closeFontPopup } from './header-state'

export interface ScreenInfo {
  readonly width: number
  readonly height: number
}

/** Legacy updatePivotColumns (responsive.js:4–13): '4' / '3' for 4K / 1440p portrait desktops, else ''. */
export function pivotColumns(screen: ScreenInfo, pixelRatio: number, finePointer: boolean): '' | '3' | '4' {
  const portraitDesktop = screen.width < screen.height && finePointer
  const pixelWidth = screen.width * (pixelRatio || 1)
  const pixelHeight = screen.height * (pixelRatio || 1)
  if (portraitDesktop && pixelWidth >= 2159 && pixelHeight >= 3839) return '4'
  if (portraitDesktop && pixelWidth >= 1439 && pixelHeight >= 2559) return '3'
  return ''
}

export function updatePivotColumns(): void {
  const fine = window.matchMedia('(hover:hover) and (pointer:fine)').matches
  document.documentElement.dataset.pivotColumns = pivotColumns(window.screen, window.devicePixelRatio, fine)
}

/** The desktop layout query legacy duplicated in JS (responsive.js:15). */
export const DESKTOP_QUERY = '(min-width:1025px) and (min-aspect-ratio:11/10) and (hover:hover) and (pointer:fine)'

/**
 * Legacy handleViewportChange: once per frame, and only when the viewport really changed (a
 * synthetic resize with the same sizes does nothing). Returns the stop function.
 */
export function watchViewport(onChange: () => void): () => void {
  const desktop = window.matchMedia(DESKTOP_QUERY)
  let frame: number | null = null
  let key = ''
  const handle = () => {
    if (frame !== null) return
    frame = requestAnimationFrame(() => {
      frame = null
      const next = `${window.innerWidth}:${window.innerHeight}:${desktop.matches}:${window.screen.width}:${window.screen.height}:${window.devicePixelRatio}`
      if (next === key) return
      key = next
      onChange()
    })
  }
  window.addEventListener('orientationchange', handle)
  window.addEventListener('resize', handle)
  window.addEventListener('focus', updatePivotColumns)
  desktop.addEventListener('change', handle)
  return () => {
    if (frame !== null) cancelAnimationFrame(frame)
    window.removeEventListener('orientationchange', handle)
    window.removeEventListener('resize', handle)
    window.removeEventListener('focus', updatePivotColumns)
    desktop.removeEventListener('change', handle)
  }
}

/** Applies a displayed language to <html>. */
export function applyDocumentLanguage(root: HTMLElement, lang: Language): void {
  root.lang = lang
  root.classList.toggle('nexus-lang-en', lang === 'en')
}

/** Keeps <html> lang and class in step with the displayed language. Returns the stop function. */
export function syncDocumentLanguage(): () => void {
  const root = document.documentElement
  let current = languageStore.get().lang
  applyDocumentLanguage(root, current)
  const subscription = languageStore.subscribe(() => {
    const next = languageStore.get().lang
    if (next === current) return
    current = next
    applyDocumentLanguage(root, next)
    window.dispatchEvent(new Event('resize'))
  })
  return () => subscription.unsubscribe()
}

/** html.nexus-tab-focus: added by Tab, removed by any pointer press (both in the capture phase). */
export function watchTabFocus(): () => void {
  const root = document.documentElement
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Tab') root.classList.add('nexus-tab-focus')
  }
  const onPointer = () => root.classList.remove('nexus-tab-focus')
  document.addEventListener('keydown', onKey, true)
  document.addEventListener('pointerdown', onPointer, true)
  return () => {
    document.removeEventListener('keydown', onKey, true)
    document.removeEventListener('pointerdown', onPointer, true)
  }
}

/** All of the above for the lifetime of the calling component (AppRoot). */
export function useDocumentSync(): void {
  useEffect(() => {
    updatePivotColumns()
    const stops = [
      syncDocumentLanguage(),
      watchTabFocus(),
      watchViewport(() => {
        updatePivotColumns()
        closeFontPopup()
      }),
    ]
    return () => stops.forEach((stop) => stop())
  }, [])
}
