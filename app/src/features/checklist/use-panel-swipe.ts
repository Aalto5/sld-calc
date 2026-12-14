import { useEffect, useRef, type RefObject } from 'react'
import type { NexusView } from '~/domain/system'

/** Legacy responsive.js: |dx| over 80 px and |dy| under 50 px, not started inside a card grid. */
export const SWIPE_MIN_DX = 80
export const SWIPE_MAX_DY = 50

/**
 * The #colRightPanel swipe (nexus/responsive.js bindSwipeEvents): right → unit board,
 * left → checklist. Passive touch listeners on the panel, as legacy bound them; swipes that
 * start inside .checklist-grid belong to its horizontal pager.
 */
export function usePanelSwipe(ref: RefObject<HTMLElement | null>, onSwipe: (view: NexusView) => void): void {
  const latest = useRef(onSwipe)
  useEffect(() => {
    latest.current = onSwipe
  })
  useEffect(() => {
    const panel = ref.current
    if (!panel) return
    let x0 = 0
    let y0 = 0
    let inGrid = false
    const onStart = (event: TouchEvent) => {
      const touch = event.changedTouches[0]
      if (!touch) return
      x0 = touch.screenX
      y0 = touch.screenY
      inGrid = event.target instanceof Element && !!event.target.closest('.checklist-grid')
    }
    const onEnd = (event: TouchEvent) => {
      const touch = event.changedTouches[0]
      if (!touch) return
      const dx = touch.screenX - x0
      const dy = touch.screenY - y0
      const startedInGrid = inGrid
      inGrid = false
      if (Math.abs(dx) > SWIPE_MIN_DX && Math.abs(dy) < SWIPE_MAX_DY && !startedInGrid) latest.current(dx > 0 ? 'unitboard' : 'checklist')
    }
    panel.addEventListener('touchstart', onStart, { passive: true })
    panel.addEventListener('touchend', onEnd, { passive: true })
    return () => {
      panel.removeEventListener('touchstart', onStart)
      panel.removeEventListener('touchend', onEnd)
    }
  }, [ref])
}
