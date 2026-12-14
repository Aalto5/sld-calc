/**
 * Hosts the legacy builder (index.html?nexusEmbed=builder) in a same-origin iframe inside the
 * legacy pane section#buildDirectPane, per the embed contract (bridge-protocol.ts). No builder
 * code runs here.
 *
 * - The pane is always in the page (hidden outside the builder view), like legacy's. The iframe
 *   is mounted once, on the first builder visit or at boot when nexusLastMainView is 'builder'
 *   (legacy ensureBuilder), and kept alive: leaving the view calls bridge.deactivate(),
 *   returning calls bridge.openIfUnloaded().
 * - While the builder boots the pane has dps-booting and shows the legacy #dpsBootScreen; a boot
 *   error shows its code there. html[data-builder-ready="1"] marks the ready builder (e2e
 *   contract), html[data-builder-error] a failed one.
 * - Font scale changes are pushed with bridge.setFontScale (legacy NEXUS_SET_BUILDER_FONT_SCALE);
 *   the language follows through nexusLanguage storage events inside the iframe.
 */
import { useEffect, useLayoutEffect, useRef } from 'react'
import { useMessages } from '~/i18n/messages'
import { BootCard } from '~/shell/BootScreen'
import { shellMessages } from '~/shell/messages'
import { getPrefs } from '~/state/prefs'
import { BUILDER_EMBED_URL, parseEmbedMessage } from './bridge-protocol'
import {
  applyEmbedMessage,
  getBuilderBridge,
  getBuilderFrame,
  mountBuilder,
  setBuilderFrame,
  syncFromBridge,
  useBuilderHost,
} from './host-state'

/** build/style.css's :root palette, which the legacy header and dialogs used once the builder had loaded. */
const BUILDER_ROOT_VARS = [
  ['--builder-control-slate', '#11151b'],
  ['--builder-control-bg', 'linear-gradient(180deg,var(--builder-control-slate),#0e1116)'],
] as const

/** traitPresetGlyph-gear from the legacy builder's symbols: the header preset button uses it. */
const PRESET_GEAR_SYMBOL =
  '<symbol id="traitPresetGlyph-gear" viewBox="0 0 24 24"><path d="M8.00 5.07L9.53 4.39L9.64 1.77L14.36 1.77L14.47 4.39L16.00 5.07L17.35 6.05L19.68 4.84L22.04 8.93L19.83 10.34L20.00 12.00L19.83 13.66L22.04 15.07L19.68 19.16L17.35 17.95L16.00 18.93L14.47 19.61L14.36 22.23L9.64 22.23L9.53 19.61L8.00 18.93L6.65 17.95L4.32 19.16L1.96 15.07L4.17 13.66L4.00 12.00L4.17 10.34L1.96 8.93L4.32 4.84L6.65 6.05Z"/><circle cx="12" cy="12" r="3.4"/></symbol>'

export function LegacyBuilderHost({ active }: { active: boolean }) {
  const t = useMessages(shellMessages)
  const mounted = useBuilderHost((state) => state.mounted)
  const status = useBuilderHost((state) => state.status)
  const errorCode = useBuilderHost((state) => state.errorCode)

  useLayoutEffect(() => {
    if (active) mountBuilder()
  }, [active])

  // Bridge messages: validated against this iframe and origin.
  useEffect(() => {
    if (!mounted) return
    const onMessage = (event: MessageEvent) => {
      const message = parseEmbedMessage(event, getBuilderFrame())
      if (message && applyEmbedMessage(message)) document.getElementById('btnGlobalPreset')?.focus({ preventScroll: true })
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [mounted])

  // Leaving and re-entering the view (legacy switchLayout / NEXUS_ACTIVATE_BUILDER).
  const shown = useRef(false)
  const deactivated = useRef(false)
  useEffect(() => {
    if (!mounted) return
    const bridge = getBuilderBridge()
    if (active) {
      if (deactivated.current && bridge) bridge.openIfUnloaded()
      deactivated.current = false
      shown.current = true
    } else if (shown.current && !deactivated.current && bridge) {
      bridge.deactivate()
      deactivated.current = true
    }
  }, [active, mounted])

  // Font scale: pushed at once, before the iframe sees the storage event.
  useEffect(() => {
    if (!mounted) return
    const subscription = getPrefs().store.subscribe((state) => {
      getBuilderBridge()?.setFontScale(state.fontScale)
    })
    return () => subscription.unsubscribe()
  }, [mounted])

  // Document state: builder palette variables once loaded, and the e2e ready / error markers.
  useEffect(() => {
    if (!mounted) return
    const style = document.documentElement.style
    for (const [name, value] of BUILDER_ROOT_VARS) style.setProperty(name, value)
  }, [mounted])
  useEffect(() => {
    const data = document.documentElement.dataset
    if (status === 'ready') data.builderReady = '1'
    else delete data.builderReady
    if (status === 'error' && errorCode) data.builderError = errorCode
    else delete data.builderError
  }, [status, errorCode])

  const booting = mounted && status !== 'ready'
  return (
    <section
      id="buildDirectPane"
      className={`builder-direct-pane${booting ? ' dps-booting' : ''}${status === 'error' ? ' dps-boot-error' : ''}`}
      aria-label={t('builderPane')}
      hidden={!active}
    >
      {mounted ? (
        <>
          <svg className="ui-x-defs" aria-hidden="true" xmlns="http://www.w3.org/2000/svg" dangerouslySetInnerHTML={{ __html: PRESET_GEAR_SYMBOL }} />
          <iframe ref={setBuilderFrame} src={BUILDER_EMBED_URL} title={t('builderPane')} onLoad={syncFromBridge} />
          <BootCard id="dpsBootScreen" code={status === 'error' ? errorCode : null} released={status === 'ready'} />
        </>
      ) : null}
    </section>
  )
}
