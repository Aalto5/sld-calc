/**
 * #toastRoot (index.html §16, script#commonToast): a manual popover holding up to 4 toasts.
 *
 * Toast markup: div.toast.{type}[data-toast-key] > svg.toast-icon + div.toast-copy[role=status]
 * (strong heading, span text, optional button.toast-action) + button.toast-close.ui-x-button. `.show` is added one frame after
 * a toast appears; a dismissed toast loses it, gets data-dismissed="1" and leaves 220 ms later.
 *
 * Layering (legacy syncToastLayer): content outside an open modal dialog is inert and drawn
 * below it, so when a toast is shown while a modal <dialog> is open the root moves into the
 * top-most one, and it moves back when a dialog closes. The popover is shown while it holds
 * toasts and hidden when the last one leaves.
 */
import { useSelector } from '@tanstack/react-store'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useMessages } from '~/i18n/messages'
import { ToastIcon } from '~/ui/icons'
import { dismissToast, markToastShown, toastStore, type ToastAction, type ToastItem, type ToastType } from '~/ui/toast'
import { shellMessages, type ShellMessageKey } from './messages'

const TITLE_KEYS: Readonly<Record<ToastType, ShellMessageKey>> = { ok: 'toastOk', warn: 'toastWarn', err: 'toastErr' }
const GLYPHS = { ok: 'ok', warn: 'warn', err: 'err' } as const

function topModalDialog(): HTMLDialogElement | null {
  const dialogs = document.querySelectorAll<HTMLDialogElement>('dialog:modal')
  return dialogs.length ? dialogs[dialogs.length - 1]! : null
}

function Toast({ item }: { item: ToastItem }) {
  const t = useMessages(shellMessages)
  useEffect(() => {
    if (item.shown) return
    const frame = requestAnimationFrame(() => markToastShown(item.id))
    return () => cancelAnimationFrame(frame)
  }, [item.id, item.shown])
  const titleKey = TITLE_KEYS[item.type] ?? 'toastInfo'
  return (
    <div className={`toast ${item.type}${item.shown && !item.dismissed ? ' show' : ''}`} data-toast-key={item.key} data-dismissed={item.dismissed ? '1' : undefined}>
      <ToastIcon type={GLYPHS[item.type] ?? 'info'} />
      <div className="toast-copy" role="status">
        <strong>{item.title ?? t(titleKey)}</strong>
        <span>{item.message}</span>
        {item.action && <ToastActionButton action={item.action} fallback={t('toastAction')} />}
      </div>
      <button type="button" className="toast-close ui-x-button" aria-label={t('toastClose')} onClick={() => dismissToast(item.id)}>
        <svg className="ui-x-glyph" aria-hidden="true" focusable="false" viewBox="0 0 24 24">
          <use href="#uiCloseGlyph" />
        </svg>
      </button>
    </div>
  )
}

/** button.toast-action: runs the action on its first click only (legacy `{ once: true }`). */
function ToastActionButton({ action, fallback }: { action: ToastAction; fallback: string }) {
  const used = useRef(false)
  return (
    <button
      type="button"
      className="toast-action"
      onClick={() => {
        if (used.current) return
        used.current = true
        action.run()
      }}
    >
      {action.label || fallback}
    </button>
  )
}

function ToastRoot({ items }: { items: readonly ToastItem[] }) {
  const ref = useRef<HTMLDivElement>(null)
  // Show the popover while it holds toasts (after a move it is a fresh, closed element).
  useLayoutEffect(() => {
    const root = ref.current
    if (!root || typeof root.showPopover !== 'function') return
    const open = root.matches(':popover-open')
    if (items.length && !open) root.showPopover()
    else if (!items.length && open) root.hidePopover()
  })
  return (
    <div className="toast-root" id="toastRoot" popover="manual" ref={ref}>
      {items.map((item) => (
        <Toast key={item.id} item={item} />
      ))}
    </div>
  )
}

export function ToastHost() {
  const items = useSelector(toastStore, (state) => state.items)
  const revision = useSelector(toastStore, (state) => state.revision)
  const [layer, setLayer] = useState<HTMLDialogElement | null>(null)
  const sync = useCallback(() => setLayer(topModalDialog()), [])

  // Every showToast (duplicates included) re-raises the layer, as legacy did.
  useLayoutEffect(() => {
    if (revision) sync()
  }, [revision, sync])
  useEffect(() => {
    const onClose = (event: Event) => {
      if (event.target instanceof HTMLDialogElement) sync()
    }
    document.addEventListener('close', onClose, true)
    return () => document.removeEventListener('close', onClose, true)
  }, [sync])

  const root = <ToastRoot items={items} />
  return layer && layer.isConnected ? createPortal(root, layer) : root
}
