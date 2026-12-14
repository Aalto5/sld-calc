import { useSyncExternalStore } from 'react'
import { CHECKLIST_MOBILE_PAGE_SIZE, CHECKLIST_MOBILE_PAGING_QUERY, CHECKLIST_PAGE_SIZE } from '~/domain/checklist'

let query: MediaQueryList | null = null

function mobilePaging(): MediaQueryList | null {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return null
  return (query ??= window.matchMedia(CHECKLIST_MOBILE_PAGING_QUERY))
}

function subscribe(onChange: () => void): () => void {
  const mql = mobilePaging()
  mql?.addEventListener('change', onChange)
  return () => mql?.removeEventListener('change', onChange)
}

const matches = () => !!mobilePaging()?.matches

/** Cards per checklist page: 2 while legacy CHECKLIST_MOBILE_PAGING matches, else 6 (follows its changes). */
export function useChecklistPageSize(): number {
  return useSyncExternalStore(subscribe, matches, () => false) ? CHECKLIST_MOBILE_PAGE_SIZE : CHECKLIST_PAGE_SIZE
}
