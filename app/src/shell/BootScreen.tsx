/**
 * The legacy boot screens (index.html §09 #nexusBootScreen, and #dpsBootScreen inside the
 * builder pane): "준비 중입니다." while booting; on an error the loading line is hidden, the line
 * reads "실행 오류 · CODE" (or "연결 오류 · S1001") and the copy button appears.
 *
 * The texts follow the requested language: the catalog needs no dictionary, so the boot screen
 * is English from the start like legacy's (whose dictionary loaded during parsing). The first
 * render is always Korean, matching the prerendered shell.
 */
import { useSelector } from '@tanstack/react-store'
import { useEffect, useRef, useState } from 'react'
import { languageStore } from '~/i18n/language'
import { translate, type MessageParams } from '~/i18n/messages'
import { bootErrorKind, getBoot } from './boot'
import { shellMessages, type ShellMessageKey } from './messages'

/** Legacy copyCode (index.html:178–195): the clipboard API, else a hidden textarea and execCommand. */
export function copyBootCode(code: string): Promise<boolean> {
  const fallback = (): boolean => {
    const area = document.createElement('textarea')
    area.value = code
    area.readOnly = true
    area.style.position = 'fixed'
    area.style.left = '-9999px'
    document.body.appendChild(area)
    area.select()
    try {
      return document.execCommand('copy')
    } catch {
      return false
    } finally {
      area.remove()
    }
  }
  try {
    return navigator.clipboard && window.isSecureContext ? navigator.clipboard.writeText(code).then(() => true, fallback) : Promise.resolve(fallback())
  } catch {
    return Promise.resolve(fallback())
  }
}

/** Boot texts in the language the user chose (shown before the dictionary has loaded). */
function useBootText(): (key: ShellMessageKey, params?: MessageParams) => string {
  const lang = useSelector(languageStore, (state) => state.requested)
  return (key, params) => translate(shellMessages, lang, key, params)
}

export interface BootCardProps {
  /** 'nexusBootScreen' or 'dpsBootScreen'. */
  readonly id: string
  /** The error code, when the boot failed. */
  readonly code: string | null
  /** The boot finished: legacy set aria-hidden="true" on the screen. */
  readonly released: boolean
}

export function BootCard({ id, code, released }: BootCardProps) {
  const t = useBootText()
  const [copy, setCopy] = useState<'idle' | 'busy' | 'copied' | 'failed'>('idle')
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => clearTimeout(timer.current ?? undefined), [])

  const onCopy = () => {
    if (!code) return
    setCopy('busy')
    void copyBootCode(code).then((ok) => {
      setCopy(ok ? 'copied' : 'failed')
      timer.current = setTimeout(() => setCopy('idle'), 1200)
    })
  }

  const label = copy === 'copied' ? t('bootCopied') : copy === 'failed' ? t('bootCopyFailed') : t('bootCopy')
  return (
    <div id={id} aria-live="polite" aria-hidden={released && !code ? 'true' : undefined} data-error={code ?? undefined}>
      <div className="boot-card">
        <div className="boot-title">{t('brandTitle')}</div>
        <div className="boot-line" aria-hidden="true" hidden={!!code} />
        <div className="boot-desc">
          {code ? t(bootErrorKind(code) === 'connection' ? 'bootConnectionError' : 'bootRunError', { code }) : t('bootPreparing')}
        </div>
        <button className="boot-action-btn" type="button" hidden={!code} disabled={copy !== 'idle'} onClick={onCopy}>
          <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24">
            <use href="#uiCopyGlyph" />
          </svg>
          <span>{label}</span>
        </button>
        <div className="boot-credit">by VAERON</div>
      </div>
    </div>
  )
}

/** #nexusBootScreen, following the window's boot state (rendered from the first paint). */
export function BootScreen() {
  const state = useSelector(getBoot().store, (s) => s)
  return <BootCard id="nexusBootScreen" code={state.code} released={state.phase === 'ready'} />
}
