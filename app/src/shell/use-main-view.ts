import { useMatches } from '@tanstack/react-router'
import type { MainView } from '~/state/ui'

/** The main view selected by the deepest route that declares `staticData.view`. */
export function useMainView(): MainView {
  return useMatches({
    select: (matches) => matches.findLast((match) => match.staticData.view)?.staticData.view ?? 'unitboard',
  })
}
