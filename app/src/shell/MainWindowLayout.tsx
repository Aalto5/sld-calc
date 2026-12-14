import { useEffect, useLayoutEffect, type ReactNode } from 'react'
import { FeedbackDialog } from '~/features/feedback/FeedbackDialog'
import { LegacyBuilderHost } from '~/features/builder/LegacyBuilderHost'
import { mountBuilderIfRemembered } from '~/features/builder/host-state'
import { languageStore } from '~/i18n/language'
import { getMessages } from '~/i18n/messages'
import { useRememberMainView } from '~/state/prefs'
import { setNexusView } from '~/state/ui'
import { Header, WindowMenu } from './Header'
import { shellMessages } from './messages'
import { NexusMain } from './NexusMain'
import { useMainView } from './use-main-view'

/**
 * Layout of the main window (routes under routes/_app), in legacy's body order: header, the
 * feedback dialog, the pop-out menu, main#mainLayout, #recipeTooltip, the builder pane.
 */
export function MainWindowLayout({ children }: { children: ReactNode }) {
  const view = useMainView()
  useRememberMainView(view)

  // Before the first nexusLastMainView write: legacy loaded the builder at boot when it was the
  // remembered view (layout effects run before useRememberMainView's effect).
  useLayoutEffect(() => {
    mountBuilderIfRemembered()
  }, [])
  useEffect(() => {
    if (view !== 'builder') setNexusView(view)
  }, [view])
  // NEXUS_ACTIVATE_BUILDER: the builder view's header palette and page layout.
  useLayoutEffect(() => {
    const root = document.documentElement
    root.classList.toggle('nexus-builder-active', view === 'builder')
  }, [view])
  useLayoutEffect(() => () => document.documentElement.classList.remove('nexus-builder-active'), [])
  useDocumentTitle()

  return (
    <>
      <Header view={view} />
      <FeedbackDialog />
      <WindowMenu />
      <NexusMain view={view} />
      {/* Legacy's #recipeTooltip is never shown (nothing adds .active); kept for the same page structure. */}
      <div id="recipeTooltip" className="recipe-tooltip" role="tooltip" aria-live="polite" />
      <LegacyBuilderHost active={view === 'builder'} />
      {children}
    </>
  )
}

/** The legacy translator also translated <title> (the main window's '개복디 넥서스 by VAERON'). */
function useDocumentTitle(): void {
  useEffect(() => {
    const apply = () => {
      document.title = getMessages(shellMessages)('documentTitle')
    }
    apply()
    const subscription = languageStore.subscribe(apply)
    return () => subscription.unsubscribe()
  }, [])
}
