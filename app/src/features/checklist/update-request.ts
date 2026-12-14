/**
 * Extra checklist updates. Legacy switchLayout('checklist') ran an update even when the
 * checklist was already shown (a left swipe on #colRightPanel, the 체크리스트 header button), and
 * an update re-applies the group collapse overrides. Navigating to the route the app is already
 * on changes nothing, so callers that mirror such a switch also call requestChecklistUpdate().
 */
import { createStore } from '@tanstack/react-store'

export const checklistUpdateStore = createStore(0)

export function requestChecklistUpdate(): void {
  checklistUpdateStore.setState((tick) => tick + 1)
}
