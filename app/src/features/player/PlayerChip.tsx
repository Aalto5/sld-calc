/**
 * The header's player chip (#btnGlobalPlayer) and its popover (#nexusPlayerPop) with the player
 * editor: the port of common/player.js mountChip, renderChip and buildPlayerPop (V6). Player
 * verification happens only here; the feedback dialog and the builder use the verified player.
 *
 * Behaviour, as legacy:
 * - The chip sits before 건의하기 in .gh-right. Its dot and label show the state: the player's
 *   name (ok), 임시 인증 (a usable TEMP verification), 재인증 필요 (a TEMP one that lapsed). A
 *   restricted profile hides it.
 * - Without a profile legacy shows its entry gate instead, and that gate only runs where the
 *   Worker API accepts the page's origin. The new app has no gate, as legacy on other origins:
 *   the chip then reads 플레이어 인증 (state `none`) and opens the editor to verify.
 * - A restricted handle or an IP block shows legacy's blocked page on every origin. The new app
 *   does not port that page; as legacy behind it, the popover closes and does not open, and the
 *   editor is not synced to the change.
 * - A click toggles the popover, which is built on first opening and stays in the DOM. Opening
 *   redraws the editor; it is placed under the chip, inside the window, with its arrow under
 *   the chip. A pointer down outside the popover and the chip, or Escape (focus returns to the
 *   chip), closes it. A player change syncs the editor while it is open.
 *
 * The rules come from player.js itself (virtual:nexus-legacy/player-css), injected once as
 * style#nexusGateStyle like legacy's gateStyle().
 */
import { useQueryClient } from '@tanstack/react-query'
import playerCss from 'virtual:nexus-legacy/player-css'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { apiMessages } from '~/api/messages'
import { playerStore, refreshAuthStatus, TEMP_HANDLE, type SavedLookup } from '~/api/player'
import { derivePlayerStatus, usePlayerEditor, usePlayerStatus, useSavePlayerHandle, type PlayerStatus } from '~/api/player-hooks'
import { translateDataText, useDataText } from '~/i18n/data-text'
import { getMessages, useMessages } from '~/i18n/messages'
import { showToast } from '~/ui/toast'
import { playerMessages } from './messages'
import { PlayerEditor } from './PlayerEditor'
import { PlayerEditorModel } from './player-editor'

/** Legacy chipState(): '' hides the chip. */
export type ChipState = '' | 'ok' | 'temp' | 'reauth' | 'none'

/** Legacy chipState() with the entry gate off: `none` without a profile, hidden when restricted. */
export function chipState(status: Pick<PlayerStatus, 'profile' | 'restriction' | 'localUsable'>): ChipState {
  const { profile } = status
  if (!profile) return 'none'
  if (status.restriction) return ''
  if (profile.handle !== TEMP_HANDLE) return 'ok'
  return status.localUsable ? 'temp' : 'reauth'
}

/** Legacy shows its blocked page (gateMode() 'blocked'), which closes the popover and keeps it shut. */
function isBlocked(status: Pick<PlayerStatus, 'restriction' | 'ipBlock'>): boolean {
  return !!status.restriction || !!status.ipBlock
}

const STYLE_ID = 'nexusGateStyle'

/** Legacy gateStyle(): the player.js stylesheet, once per document. */
function injectPlayerStyle(): void {
  if (document.getElementById(STYLE_ID)) return
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = playerCss
  document.head.append(style)
}

/** The toast after a successful lookup (bindProfileEditor's lookup click). */
function toastVerified(result: SavedLookup): void {
  const api = getMessages(apiMessages)
  const nested = result.handleLookup as { handle?: unknown } | undefined
  const temporary = result.handle === TEMP_HANDLE || nested?.handle === TEMP_HANDLE
  // Legacy's DOM translator also translated the name inside the toast text.
  const text = temporary ? api('emergencyVerified') : api('playerVerified', { player: translateDataText(result.player) })
  showToast(text, 'ok', undefined, api('playerCheckTitle'))
}

/** Legacy placePlayerPop(): under the chip, at least 10 px inside the window, arrow under the chip. */
function placePopover(popover: HTMLElement, chip: HTMLElement): void {
  if (popover.hidden) return
  const r = chip.getBoundingClientRect()
  const width = popover.offsetWidth
  const right = Math.max(10, Math.min(innerWidth - r.right, innerWidth - width - 10))
  popover.style.top = `${Math.round(r.bottom + 10)}px`
  popover.style.right = `${Math.round(right)}px`
  popover.style.setProperty('--nx-arrow', `${Math.round(Math.max(12, Math.min(width - 22, innerWidth - right - r.right + r.width / 2 - 5)))}px`)
}

function ChipGlyphs({ label }: { label: string }) {
  return (
    <>
      <svg className="nx-chip-person" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
        <circle cx="12" cy="8" r="3.6" />
        <path d="M5 20c1.2-3.6 4-5.4 7-5.4s5.8 1.8 7 5.4" />
      </svg>
      <span className="nx-chip-dot" />
      <span className="nx-chip-name">{label}</span>
      <svg className="nx-chip-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <path d="M6 9l6 6 6-6" />
      </svg>
    </>
  )
}

export function PlayerChip() {
  const t = useMessages(playerMessages)
  const dataText = useDataText()
  const status = usePlayerStatus()
  const state = chipState(status)
  const chipRef = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  // Legacy builds the popover on the first opening and keeps it.
  const [built, setBuilt] = useState(false)
  const close = useCallback(() => setOpen(false), [])

  useLayoutEffect(injectPlayerStyle, [])

  // A hidden chip closes its popover (legacy renderChip), as does the blocked page (renderGate).
  const closed = !state || isBlocked(status)
  useEffect(() => {
    if (closed) setOpen(false)
  }, [closed])

  const profile = status.profile
  const label = state === 'temp' ? t('chipTemporary') : state === 'reauth' ? t('chipReauth') : state === 'none' ? t('chipNone') : profile ? dataText(profile.player) : ''
  const title = state === 'ok' && profile ? `${dataText(profile.player)} · ${profile.handle}` : label

  const toggle = () => {
    if (open) {
      setOpen(false)
      return
    }
    if (closed) return
    setBuilt(true)
    setOpen(true)
  }

  return (
    <>
      <button
        type="button"
        className="gh-tool-btn nx-player-chip"
        id="btnGlobalPlayer"
        hidden={!state}
        data-state={state}
        aria-haspopup="dialog"
        aria-expanded={open ? 'true' : 'false'}
        aria-label={t('chipLabel', { label })}
        title={title}
        ref={chipRef}
        onClick={toggle}
      >
        <ChipGlyphs label={label} />
      </button>
      {built && createPortal(<PlayerPopover open={open} state={state} chipRef={chipRef} onClose={close} />, document.body)}
    </>
  )
}

interface PlayerPopoverProps {
  readonly open: boolean
  readonly state: ChipState
  readonly chipRef: RefObject<HTMLButtonElement | null>
  readonly onClose: () => void
}

function PlayerPopover({ open, state, chipRef, onClose }: PlayerPopoverProps) {
  const t = useMessages(playerMessages)
  const client = useQueryClient()
  const saveHandle = useSavePlayerHandle()
  const saveRef = useRef(saveHandle.mutateAsync)
  const popoverRef = useRef<HTMLDivElement>(null)
  const openRef = useRef(open)
  const [model] = useState(
    () =>
      new PlayerEditorModel({
        save: (value, signal) => saveRef.current({ value, signal }),
        refreshAuth: () => void refreshAuthStatus(client),
        verified: toastVerified,
      }),
  )
  const editor = useSyncExternalStore(model.subscribe, model.getSnapshot)
  // While open it counts as an editor on screen (the 60 s auth poll) and keeps the status fresh.
  usePlayerEditor(open)

  useLayoutEffect(() => {
    saveRef.current = saveHandle.mutateAsync
    openRef.current = open
  })

  // Bound when built (legacy bindProfileEditor in buildPlayerPop); synced on player changes
  // while open, unless the change closes it (legacy renders the gate and chip first).
  useEffect(() => {
    model.bind()
    let revision = playerStore.get().revision
    const subscription = playerStore.subscribe((next) => {
      if (next.revision === revision) return
      revision = next.revision
      const status = derivePlayerStatus(next)
      if (openRef.current && chipState(status) && !isBlocked(status)) model.sync()
    })
    return () => {
      subscription.unsubscribe()
      model.dispose()
    }
  }, [model])

  // Opening redraws the editor (legacy openPlayerPop: refresh(), then place).
  const wasOpen = useRef(false)
  useLayoutEffect(() => {
    if (open && !wasOpen.current) model.refresh()
    wasOpen.current = open
  }, [open, model])

  // Placed after every redraw while open (legacy onChange = placePlayerPop) and on resize.
  useLayoutEffect(() => {
    const popover = popoverRef.current
    const chip = chipRef.current
    if (open && popover && chip) placePopover(popover, chip)
  })
  useEffect(() => {
    if (!open) return
    const onResize = () => {
      if (popoverRef.current && chipRef.current) placePopover(popoverRef.current, chipRef.current)
    }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node
      if (popoverRef.current?.contains(target) || chipRef.current?.contains(target)) return
      onClose()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      onClose()
      chipRef.current?.focus()
    }
    window.addEventListener('resize', onResize)
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('resize', onResize)
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open, onClose, chipRef])

  const pill = state === 'temp' ? t('pillTemporary') : state === 'reauth' ? t('pillReauth') : state === 'none' ? t('pillNone') : t('pillVerified')

  return (
    <div className="nx-player-pop" id="nexusPlayerPop" role="dialog" aria-label={t('popoverTitle')} hidden={!open} ref={popoverRef}>
      <div className="nx-player-pop-head">
        <b>{t('popoverTitle')}</b>
        <span className="nx-player-pop-pill" data-state={state}>
          {pill}
        </span>
      </div>
      <PlayerEditor model={model} snapshot={editor} />
      <p className="nx-player-pop-note">{t('ipNote')}</p>
    </div>
  )
}
