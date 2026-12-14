/**
 * The player editor inside the header's player popover: the markup common/player.js
 * buildPlayerPop writes and the states of its bindProfileEditor. What it shows comes from the
 * PlayerEditorModel snapshot, which changes at the moments legacy redraws.
 */
import { useEffect, useLayoutEffect, useRef, type KeyboardEvent } from 'react'
import { apiErrorText, isApiError } from '~/api/client'
import { useDataText } from '~/i18n/data-text'
import { useLanguage } from '~/i18n/language'
import { useMessages, type Translator } from '~/i18n/messages'
import { fitPlayerSummary } from './fit-summary'
import { playerMessages } from './messages'
import type { EditLabel, EditorSnapshot, EditorStatus, PlayerEditorModel, SuffixValue } from './player-editor'

export interface PlayerEditorProps {
  readonly model: PlayerEditorModel
  readonly snapshot: EditorSnapshot
}

type Messages = Translator<typeof playerMessages>

const EDIT_LABELS = { change: 'editChange', reauth: 'editReauth' } as const satisfies Record<EditLabel, string>

function suffixText(t: Messages, suffix: SuffixValue): string {
  switch (suffix.kind) {
    case 'handle':
      return suffix.handle
    case 'temporary':
      return t('authTemporary')
    case 'restored':
      return t('authRestored')
    case 'check':
      return t('authCheckRequired')
  }
}

function statusText(t: Messages, status: EditorStatus): string {
  if (status.kind === 'none') return ''
  if (status.kind === 'guidance') return t(status.key)
  const { error } = status
  // Legacy: error.message, or '닉네임 조회에 실패했습니다.' when there is none.
  if (isApiError(error) || (error instanceof Error && error.message)) return apiErrorText(error, 'lookupFailed')
  return t('lookupFailed')
}

export function PlayerEditor({ model, snapshot: s }: PlayerEditorProps) {
  const t = useMessages(playerMessages)
  const dataText = useDataText()
  const lang = useLanguage()
  const summaryRef = useRef<HTMLDivElement>(null)
  const editRef = useRef<HTMLButtonElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  // The field is uncontrolled, as legacy only sets the value property (never the attribute):
  // after each render it shows the model's value (normalized input, cleared on redraw).
  useLayoutEffect(() => {
    const input = inputRef.current
    if (input && input.value !== s.value) input.value = s.value
  })

  // Every `input` event, as legacy listens: React's onChange skips events that leave the value
  // as it was, and legacy also clears a lookup error then.
  useEffect(() => {
    const input = inputRef.current
    if (!input) return
    const onInput = () => model.input(input.value)
    input.addEventListener('input', onInput)
    return () => input.removeEventListener('input', onInput)
  }, [model])

  // Legacy focuses right after a redraw (edit and cancel clicks, a finished lookup).
  useLayoutEffect(() => {
    if (!s.focus) return
    if (s.focus.target === 'edit') {
      editRef.current?.focus()
      return
    }
    inputRef.current?.focus()
    if (s.focus.select) inputRef.current?.select()
  }, [s.focus])

  // Legacy layout(): fit the summary's texts on the next frame after each refresh. The
  // language is a dependency too, so English texts are fitted when the language changes.
  useEffect(() => {
    const summary = summaryRef.current
    if (!summary) return
    const frame = requestAnimationFrame(() => fitPlayerSummary(summary))
    return () => cancelAnimationFrame(frame)
  }, [s.layout, lang])

  // And again whenever the summary's width changes (it is 0 while the popover is closed).
  useEffect(() => {
    const summary = summaryRef.current
    if (!summary || typeof ResizeObserver === 'undefined') return
    let lastWidth: number | undefined = -1
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width
      if (width === lastWidth) return
      lastWidth = width
      fitPlayerSummary(summary)
    })
    observer.observe(summary)
    return () => observer.disconnect()
  }, [])

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
    event.preventDefault()
    model.enter()
  }

  const emergency = s.inputMode === 'emergency'
  const profile = s.profile
  const suffix = profile ? suffixText(t, profile.suffix) : ''
  const status = statusText(t, s.status)

  return (
    <section className="gh-feedback-identity" data-player-editor-root="">
      <div className="gh-feedback-lookup" data-player-summary="" hidden={s.editing} data-auth={s.auth} ref={summaryRef}>
        <div className="nx-auth-lines">
          <strong data-player-name="">
            {/* Keyed by the refresh, as legacy recreates these elements: no fitted size lingers. */}
            {profile && (
              <span key={s.layout} title={dataText(profile.player)}>
                {profile.reauth ? t('reauthRequired') : dataText(profile.player)}
              </span>
            )}
          </strong>
          <small data-player-suffix="">
            {profile && (
              <strong key={`value-${s.layout}`} title={suffix}>
                {suffix}
              </strong>
            )}
          </small>
          <small className="nx-auth-ip" data-player-ip="" hidden={!s.ip}>
            {s.ip && (
              <>
                <b>IP</b>
                {s.ip}
              </>
            )}
          </small>
        </div>
        <button type="button" data-player-edit="" disabled={s.editDisabled} ref={editRef} onClick={() => model.edit()}>
          {t(EDIT_LABELS[s.editLabel])}
        </button>
      </div>
      <div className="gh-feedback-lookup" data-player-editor="" hidden={!s.editing}>
        <div className="player-input-group">
          <input
            data-player-handle=""
            inputMode={emergency ? 'text' : 'numeric'}
            autoComplete="off"
            maxLength={emergency ? 128 : 15}
            aria-label={t(emergency ? 'emergencyLabel' : 'handleLabel')}
            placeholder={t(emergency ? 'emergencyPlaceholder' : s.inputMode === 'down' ? 'downPlaceholder' : 'handlePlaceholder')}
            type={emergency ? 'password' : 'text'}
            disabled={s.inputDisabled}
            ref={inputRef}
            onKeyDown={onKeyDown}
          />
          <button type="button" data-player-lookup="" aria-busy={s.busy ? 'true' : undefined} disabled={s.lookupDisabled} onClick={() => void model.lookup()}>
            {t(s.busy ? 'lookupBusy' : 'lookup')}
          </button>
        </div>
        <button type="button" data-player-cancel="" hidden={s.cancelHidden} onClick={() => model.cancel()}>
          {t('editorCancel')}
        </button>
      </div>
      <p data-player-status="" role="status" aria-live="polite" hidden={!status} data-error={s.status.kind === 'error' && status ? '' : undefined}>
        {status}
      </p>
    </section>
  )
}
