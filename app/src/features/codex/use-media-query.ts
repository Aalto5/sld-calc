import { useSyncExternalStore } from 'react'

/** Legacy UNITBOARD_MOBILE_PAGING: pages of 2 cards (phones, short landscape phones). */
export const UNITBOARD_MOBILE_PAGING_QUERY =
  '(max-width:767px), (min-width:768px) and (max-width:950px) and (max-height:520px) and (orientation:landscape)'

/** Legacy UNITBOARD_TABLET_PAGING: touch tablets, whose pager shows 2×3 pages. */
export const UNITBOARD_TABLET_PAGING_QUERY =
  '(hover:none) and (pointer:coarse) and (min-width:768px) and (max-width:1366px) and (min-height:600px)'

function matcher(query: string): MediaQueryList | null {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(query) : null
}

/** Whether a media query matches, following its changes. False where matchMedia is missing. */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const list = matcher(query)
      list?.addEventListener('change', onChange)
      return () => list?.removeEventListener('change', onChange)
    },
    () => matcher(query)?.matches ?? false,
    () => false,
  )
}
