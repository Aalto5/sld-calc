/**
 * The materials pop-out window (/popout/materials): the port of the legacy standalone window
 * `?nexusStandalone=build` (nexus/app.js setupBuildStandaloneWindow, :1899–1923). It shows only
 * .build-overview (essence and required materials) inside the legacy #mainLayout and aside, so
 * the legacy `html.nexus-standalone-build` rules (nexus/style.css:253–258) lay it out; the
 * header's window button turns into the close button.
 *
 * The store runs read-only on /popout/ paths: it never writes and re-parses nexusSaveData when
 * another window writes it (legacy reloaded its state). The 전체재료 toggle is per window.
 */
import { useEffect, useLayoutEffect } from 'react'
import { useMessages } from '~/i18n/messages'
import { BuildOverview } from './BuildOverview'
import { inspectorMessages } from './messages'

/** Legacy NEXUS_WINDOW_MODE 'nexus' class on <html>. */
export const STANDALONE_HTML_CLASS = 'nexus-standalone-build'

export function MaterialsPopout() {
  const t = useMessages(inspectorMessages)
  useStandaloneDocument(t('popoutTitle'))
  return (
    <main id="mainLayout" className="main-layout view-unitboard">
      <aside className="build-inspector hud-panel" aria-label={t('inspectorTitle')}>
        <BuildOverview controls={<CloseButton />} />
      </aside>
    </main>
  )
}

/** Legacy #btnBuildStandalone after setupBuildStandaloneWindow rewired it (it kept its menu attributes). */
function CloseButton() {
  const t = useMessages(inspectorMessages)
  return (
    <button
      type="button"
      id="btnBuildStandalone"
      className="ui-x-button"
      data-action="closeBuildStandaloneWindow"
      aria-label={t('closeWindow')}
      aria-haspopup="menu"
      aria-controls="independentWindowMenu"
      aria-expanded="false"
      data-nexus-tooltip={t('windowMenuTooltip')}
      title={t('closeWindow')}
      onClick={() => window.close()}
    >
      <svg className="ui-x-glyph" aria-hidden="true" focusable="false" viewBox="0 0 24 24">
        <use href="#uiCloseGlyph" />
      </svg>
    </button>
  )
}

/** The standalone <html> class (before paint) and the window title, both undone on unmount. */
function useStandaloneDocument(title: string): void {
  useLayoutEffect(() => {
    const root = document.documentElement
    root.classList.add(STANDALONE_HTML_CLASS)
    return () => root.classList.remove(STANDALONE_HTML_CLASS)
  }, [])
  useEffect(() => {
    const previous = document.title
    document.title = title
    return () => {
      document.title = previous
    }
  }, [title])
}
