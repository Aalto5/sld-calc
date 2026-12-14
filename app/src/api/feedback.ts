/**
 * Feedback submission (common/feedback.js): the legacy payload, limits, gating and messages.
 * The dialog (dialog#creatorInfoDialog) is a UI component; this is what it calls.
 *
 * Messages are keys of apiMessages ('feedbackTitle', 'feedbackSent', ...): render them with
 * getMessages(apiMessages) / useMessages(apiMessages), and errors with feedbackErrorText().
 */
import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { APP_VERSION } from '~/config'
import { translate } from '~/i18n/messages'
import { API_TIMEOUTS, apiErrorText, apiRequest, clientError } from './client'
import { apiKeys } from './keys'
import { apiMessages } from './messages'
import { applyRestrictionResponse, ensureLookup, ownerToken, type ConfirmedLookup } from './player'

/** index.html maxlength of the subject and content fields. */
export const FEEDBACK_LIMITS = { subject: 60, content: 1000 } as const

export type FeedbackCategory = 'unit' | 'builder'
/** The view the dialog was opened from (legacy form.dataset.view). */
export type FeedbackView = 'unitboard' | 'checklist' | 'builder'

export interface FeedbackInput {
  /** '' until one is picked (the radio group). */
  readonly category: FeedbackCategory | ''
  /** As typed; sent trimmed. */
  readonly subject: string
  readonly content: string
  readonly view: FeedbackView
}

/** The POST /feedback body. */
export interface FeedbackPayload {
  readonly player: string
  readonly category: FeedbackCategory
  readonly subject: string
  readonly content: string
  readonly view: FeedbackView
  readonly version: string
  readonly handleLookup: { readonly handle: string; readonly checkedAt: number; readonly proof: string }
}

export type FeedbackIssue = 'category' | 'subject' | 'content' | 'subjectLength' | 'contentLength'

const FEEDBACK_PATH = '/feedback'

/** The category preselected when the dialog opens (common/feedback.js:24). */
export function defaultFeedbackCategory(view: FeedbackView): FeedbackCategory {
  return view === 'builder' ? 'builder' : 'unit'
}

/** Counter text under a field: "12 / 60" (common/feedback.js:28-29). */
export function feedbackCounter(field: 'subject' | 'content', value: string): string {
  return `${value.length} / ${FEEDBACK_LIMITS[field]}`
}

/**
 * What keeps the form from being sent: no category, a blank subject or content, or a field over
 * its limit (legacy enforced the limits with maxlength, which counts UTF-16 units like .length).
 */
export function feedbackIssues(input: FeedbackInput): FeedbackIssue[] {
  const issues: FeedbackIssue[] = []
  if (input.category !== 'unit' && input.category !== 'builder') issues.push('category')
  if (!input.subject.trim()) issues.push('subject')
  if (input.subject.length > FEEDBACK_LIMITS.subject) issues.push('subjectLength')
  if (!input.content.trim()) issues.push('content')
  if (input.content.length > FEEDBACK_LIMITS.content) issues.push('contentLength')
  return issues
}

export interface FeedbackGate {
  /** Legacy profileUsable() (PlayerStatus.usable). */
  readonly usable: boolean
  /** A submission is in flight. */
  readonly sending: boolean
}

/**
 * Whether the submit button is enabled (common/feedback.js refreshFeedback). Since V6 the dialog
 * has no player editor: the player is the one verified with the header's chip.
 */
export function canSubmitFeedback(input: FeedbackInput, gate: FeedbackGate): boolean {
  return !gate.sending && gate.usable && feedbackIssues(input).length === 0
}

/**
 * The legacy body, key for key and in the same order: the form fields in document order
 * (player, category, subject, content), then view and version, then the proof
 * (common/feedback.js:41-47). The player name is the verified one.
 */
export function buildFeedbackPayload(input: FeedbackInput, verified: ConfirmedLookup, version: string = APP_VERSION): FeedbackPayload {
  return {
    player: verified.player,
    category: input.category as FeedbackCategory,
    subject: input.subject.trim(),
    content: input.content.trim(),
    view: input.view,
    version,
    handleLookup: { handle: verified.handle, checkedAt: verified.checkedAt, proof: verified.proof },
  }
}

/**
 * Sends feedback like legacy sendFeedback(): ensures a fresh proof (which may look the handle
 * up again), then POSTs with the owner token and a 15 s timeout. The answer must carry `ok`.
 * An `upload_restricted` answer is recorded on the player; a 422 means the player info is stale.
 * Throws ApiError with the legacy message.
 */
export async function submitFeedback(client: QueryClient, input: FeedbackInput, signal?: AbortSignal): Promise<void> {
  // Legacy could not get here: the submit button stays disabled.
  if (feedbackIssues(input).length) throw clientError('feedbackFailed', { code: 'invalid_feedback' })
  const verified = await ensureLookup(client, signal)
  // Legacy destructured null here and showed the TypeError's text.
  if (!verified) throw clientError('feedbackFailed')
  try {
    await apiRequest(FEEDBACK_PATH, {
      method: 'POST',
      token: ownerToken(),
      body: buildFeedbackPayload(input, verified),
      timeoutMs: API_TIMEOUTS.feedback,
      signal,
      // The legacy feedback fetch was the one call without cache: 'no-store'.
      cache: null,
      requireOk: true,
      fallback: 'feedbackSendFailed',
      statusMessages: { 422: 'feedbackCheckPlayer' },
    })
  } catch (error) {
    applyRestrictionResponse(error)
    throw error
  }
}

/** The legacy error toast text, in Korean: the error's message, else '건의 전송에 실패했습니다.' */
export function feedbackErrorMessage(error: unknown): string {
  return (error instanceof Error && error.message) || translate(apiMessages, 'ko', 'feedbackFailed')
}

/** The error toast text in the display language (toast title: apiMessages.feedbackTitle). */
export function feedbackErrorText(error: unknown): string {
  return apiErrorText(error, 'feedbackFailed')
}

/**
 * Feedback as a mutation. On success the dialog clears subject and content, closes and shows
 * 'feedbackSent'; on error it shows feedbackErrorText(error) as an 'err' toast titled
 * 'feedbackTitle'. No retry, and it runs even when the browser reports offline (legacy tried).
 */
export function useSubmitFeedback() {
  const client = useQueryClient()
  return useMutation<void, Error, FeedbackInput>({
    mutationKey: apiKeys.feedback.submit(),
    mutationFn: (input) => submitFeedback(client, input),
    networkMode: 'always',
    retry: 0,
  })
}
