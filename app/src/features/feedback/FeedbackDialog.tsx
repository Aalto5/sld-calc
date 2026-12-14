/**
 * dialog#creatorInfoDialog (건의하기): the creator card and the feedback form, ported from
 * index.html and common/feedback.js. The DOM is the legacy one, so common/feedback.css and
 * nexus/style.css style it unchanged.
 *
 * Behaviour, as legacy (V6):
 * - The header button opens it with openFeedbackDialog(trigger). Opening picks the category of
 *   the current view and shows the dialog modal. Subject and content are kept between openings
 *   and cleared only by a successful submission.
 * - The form has no player editor: the player is the one verified with the header's chip
 *   (~/features/player), sent from the hidden `player` field.
 * - Esc, a click on the backdrop and the close buttons close it, except while a submission is
 *   in flight. Focus returns to the element focused before opening (native <dialog>; the
 *   stored trigger as a fallback).
 * - Submit is enabled for a usable (server-confirmed, unrestricted) profile, a category and a
 *   non-blank subject and content. A restricted profile or IP disables the fields. While
 *   sending, every form control is disabled; the result is a toast, and success closes the
 *   dialog.
 */
import { useLayoutEffect, useRef, useState, type FormEvent, type MouseEvent, type SyntheticEvent } from 'react'
import { canSubmitFeedback, defaultFeedbackCategory, feedbackCounter, feedbackErrorText, useSubmitFeedback, type FeedbackCategory, type FeedbackView } from '~/api/feedback'
import { apiMessages } from '~/api/messages'
import { usePlayerStatus } from '~/api/player-hooks'
import { appUrl } from '~/config'
import { getMessages, useMessages } from '~/i18n/messages'
import { useMainView } from '~/shell/use-main-view'
import { Glyph } from '~/ui/icons'
import { showToast } from '~/ui/toast'
import { closeFeedbackDialog, feedbackDialogStore, openFeedbackDialog, useFeedbackDialogOpen } from './dialog-state'
import { feedbackMessages } from './messages'

interface FormState {
  /** The view the dialog was opened from (legacy form.dataset.view); null before the first opening. */
  readonly view: FeedbackView | null
  readonly category: FeedbackCategory | ''
  readonly subject: string
  readonly content: string
}

const INITIAL_FORM: FormState = { view: null, category: '', subject: '', content: '' }

/** Gives focus back after closing when nothing outside the dialog has it (the native return found no element). */
function returnFocus(dialog: HTMLDialogElement): void {
  const active = document.activeElement
  if (active && active !== document.body && !dialog.contains(active)) return
  const { trigger } = feedbackDialogStore.get()
  if (trigger?.isConnected) trigger.focus({ preventScroll: true })
}

export function FeedbackDialog() {
  const open = useFeedbackDialogOpen()
  const view = useMainView()
  const t = useMessages(feedbackMessages)
  const submit = useSubmitFeedback()
  const status = usePlayerStatus()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const subjectRef = useRef<HTMLInputElement>(null)
  const contentRef = useRef<HTMLTextAreaElement>(null)
  const viewRef = useRef(view)
  const sendingRef = useRef(false)
  const [form, setForm] = useState<FormState>(INITIAL_FORM)
  const [sending, setSending] = useState(false)

  useLayoutEffect(() => {
    viewRef.current = view
  })

  // The open state drives the native dialog (legacy openFeedback; the store's close request
  // is a close button click, ignored while sending).
  useLayoutEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) {
      const current = viewRef.current
      setForm((prev) => ({ ...prev, view: current, category: defaultFeedbackCategory(current) }))
      dialog.showModal()
    } else if (!open && dialog.open) {
      if (sendingRef.current) openFeedbackDialog(feedbackDialogStore.get().trigger)
      else dialog.close()
    }
  }, [open])

  const onClose = (event: SyntheticEvent<HTMLDialogElement>) => {
    const dialog = event.currentTarget
    if (feedbackDialogStore.get().open) closeFeedbackDialog()
    if (viewRef.current === 'builder') document.getElementById('btnGlobalPreset')?.focus({ preventScroll: true })
    else returnFocus(dialog)
  }

  const onCancel = (event: SyntheticEvent<HTMLDialogElement>) => {
    if (sendingRef.current) event.preventDefault()
  }

  const onClick = (event: MouseEvent<HTMLDialogElement>) => {
    const target = event.target as Element
    const closer = target === event.currentTarget || !!target.closest('[data-action="closeCreatorInfo"]')
    if (closer && !sendingRef.current) event.currentTarget.close()
  }

  const input = { category: form.category, subject: form.subject, content: form.content, view: form.view ?? view }
  const canSubmit = canSubmitFeedback(input, { usable: status.usable, sending })
  const fieldsDisabled = sending || !!status.restriction || !!status.ipBlock

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (sendingRef.current || !canSubmit) return
    sendingRef.current = true
    setSending(true)
    try {
      await submit.mutateAsync(input)
      if (subjectRef.current) subjectRef.current.value = ''
      if (contentRef.current) contentRef.current.value = ''
      setForm((prev) => ({ ...prev, subject: '', content: '' }))
      dialogRef.current?.close()
      const api = getMessages(apiMessages)
      showToast(api('feedbackSent'), 'ok', undefined, api('feedbackTitle'))
    } catch (error) {
      showToast(feedbackErrorText(error), 'err', undefined, getMessages(apiMessages)('feedbackTitle'))
    } finally {
      sendingRef.current = false
      setSending(false)
    }
  }

  const pick = (category: FeedbackCategory) => setForm((prev) => ({ ...prev, category }))

  return (
    <dialog
      id="creatorInfoDialog"
      className="gh-creator-dialog"
      aria-labelledby="feedbackTitle"
      aria-describedby="creatorInfoDescription"
      ref={dialogRef}
      onClick={onClick}
      onCancel={onCancel}
      onClose={onClose}
    >
      <header className="gh-feedback-head">
        <h2 id="feedbackTitle">
          <svg className="gh-feedback-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 4h16v12H9l-5 4zM8 8h8M8 12h5" />
          </svg>
          {t('title')}
        </h2>
        <button type="button" className="gh-creator-close ui-x-button" data-action="closeCreatorInfo" aria-label={t('closeLabel')}>
          <Glyph id="uiCloseGlyph" className="ui-x-glyph" />
        </button>
      </header>
      <div className="gh-creator-card">
        <aside className="gh-feedback-profile">
          <div className="gh-creator-profile">
            <img
              className="gh-creator-icon"
              data-nexus-asset="./asset/brand/vaeron.png"
              src={appUrl('asset/brand/vaeron.png')}
              loading="lazy"
              width="76"
              height="76"
              alt={t('creatorLogoAlt')}
              decoding="async"
            />
            <div className="gh-creator-identity">
              <span className="gh-creator-overline">{t('creatorOverline')}</span>
              <h2 id="creatorInfoTitle">VAERON</h2>
              <p id="creatorInfoDescription">{t('creatorDescription')}</p>
            </div>
          </div>
          <div className="gh-creator-details">
            <div>
              <span className="gh-creator-overline">{t('battleTagOverline')}</span>
              <strong>
                VAERON<span className="gh-creator-hash">#3787</span>
              </strong>
            </div>
            <a href="https://discord.gg/z7DwqvGeB5" target="_blank" rel="noopener noreferrer" className="gh-creator-discord">
              <svg className="gh-discord-mark" viewBox="0 0 72 72" aria-hidden="true">
                <rect width="72" height="72" rx="14" fill="#141d36" />
                <path d="M12 13h48v31H37L22 55V44H12z" fill="none" stroke="#899bff" strokeWidth="3" strokeLinejoin="round" />
                <circle cx="27" cy="25" r="6" fill="#aab7ff" />
                <circle cx="45" cy="25" r="6" fill="#bf9bff" />
                <path d="M17 40q0-12 10-12t10 12M35 40q0-12 10-12t10 12" fill="none" stroke="#9aacef" strokeWidth="3" />
              </svg>
              <span className="gh-discord-label">
                <strong>{t('discordJoin')}</strong>
              </span>
            </a>
          </div>
        </aside>
        <form className="gh-feedback-form" id="feedbackForm" data-view={form.view ?? undefined} data-sending={sending ? '1' : undefined} onSubmit={onSubmit}>
          <input type="hidden" name="player" value={status.usable && status.profile ? status.profile.player : ''} disabled={sending} />
          <fieldset disabled={sending}>
            <legend>{t('categoryLegend')}</legend>
            <div className="gh-feedback-categories">
              <label>
                <input type="radio" name="category" value="unit" required checked={form.category === 'unit'} disabled={fieldsDisabled} onChange={() => pick('unit')} />
                <span>
                  <strong>{t('categoryUnit')}</strong>
                  <small>{t('categoryUnitHint')}</small>
                </span>
              </label>
              <label>
                <input type="radio" name="category" value="builder" required checked={form.category === 'builder'} disabled={fieldsDisabled} onChange={() => pick('builder')} />
                <span>
                  <strong>{t('categoryBuilder')}</strong>
                  <small>{t('categoryBuilderHint')}</small>
                </span>
              </label>
            </div>
          </fieldset>
          <label className="gh-feedback-field">
            {t('subjectLabel')}
            {/* Uncontrolled, like legacy: the value lives in the DOM property only. */}
            <input
              name="subject"
              required
              maxLength={60}
              autoComplete="off"
              placeholder={t('subjectPlaceholder')}
              defaultValue=""
              disabled={fieldsDisabled}
              ref={subjectRef}
              onChange={(event) => {
                const subject = event.currentTarget.value
                setForm((prev) => ({ ...prev, subject }))
              }}
            />
            <small id="feedbackSubjectCount">{feedbackCounter('subject', form.subject)}</small>
          </label>
          <label className="gh-feedback-field">
            {t('contentLabel')}
            <textarea
              name="content"
              required
              maxLength={1000}
              rows={6}
              placeholder={t('contentPlaceholder')}
              defaultValue=""
              disabled={fieldsDisabled}
              ref={contentRef}
              onChange={(event) => {
                const content = event.currentTarget.value
                setForm((prev) => ({ ...prev, content }))
              }}
            />
            <small id="feedbackCount">{feedbackCounter('content', form.content)}</small>
          </label>
          <footer className="gh-feedback-actions">
            <button type="button" data-action="closeCreatorInfo" disabled={sending}>
              {t('formCancel')}
            </button>
            <button type="submit" disabled={!canSubmit}>
              <svg className="ui-command-glyph" viewBox="0 0 24 24" aria-hidden="true">
                <use href="#uiCheckGlyph" />
              </svg>
              <span>{t(sending ? 'sending' : 'send')}</span>
            </button>
          </footer>
        </form>
      </div>
    </dialog>
  )
}
