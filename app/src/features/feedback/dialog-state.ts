/**
 * Open state of the feedback dialog (legacy dialog#creatorInfoDialog), shared by the header
 * button that opens it (shell) and the dialog itself (feedback). The trigger element is kept so
 * focus can return to it on close, as legacy does.
 */
import { createStore, useSelector } from '@tanstack/react-store'

export interface FeedbackDialogState {
  open: boolean
  /** The element focused before opening; focus returns to it on close. */
  trigger: HTMLElement | null
}

export const feedbackDialogStore = createStore<FeedbackDialogState>({ open: false, trigger: null })

/** Opens the dialog (legacy data-action="openCreatorInfo"). */
export function openFeedbackDialog(trigger: HTMLElement | null = null): void {
  feedbackDialogStore.setState(() => ({ open: true, trigger }))
}

/** Closes the dialog (legacy data-action="closeCreatorInfo"). */
export function closeFeedbackDialog(): void {
  feedbackDialogStore.setState((state) => ({ ...state, open: false }))
}

export function useFeedbackDialogOpen(): boolean {
  return useSelector(feedbackDialogStore, (state) => state.open)
}
