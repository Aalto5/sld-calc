import { useEffect } from 'react'
import { clearTracking, type UiStore } from '~/state/ui'

/**
 * Legacy ends 조합 추적 from its document listeners (nexus/app.js:2336, 2457): Escape, and a click
 * anywhere that is not inside a [data-action] element. Both ignore the builder pane. Bound once
 * by the checklist panel, which stays mounted in every main view, as legacy's listeners did.
 */
export function useTrackingDismiss(ui: UiStore): void {
  useEffect(() => {
    if (typeof document === 'undefined') return
    const inBuilder = (target: EventTarget | null) => target instanceof Element && !!target.closest('#buildDirectPane')
    const onClick = (event: MouseEvent) => {
      const target = event.target
      if (!(target instanceof Element) || inBuilder(target) || target.closest('[data-action]')) return
      if (ui.get().tracking) clearTracking(ui)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || inBuilder(event.target)) return
      if (ui.get().tracking) clearTracking(ui)
    }
    document.addEventListener('click', onClick)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('click', onClick)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [ui])
}
