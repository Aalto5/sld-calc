import { useEffect, type ReactNode } from 'react'
import { FeedbackDialog } from '~/features/feedback/FeedbackDialog'
import { LegacyBuilderHost } from '~/features/builder/LegacyBuilderHost'
import { setNexusView } from '~/state/ui'
import { Header } from './Header'
import { NexusMain } from './NexusMain'
import { useMainView } from './use-main-view'

/** Layout of the main window (routes under routes/_app). */
export function MainWindowLayout({ children }: { children: ReactNode }) {
  const view = useMainView()
  useEffect(() => {
    if (view !== 'builder') setNexusView(view)
  }, [view])
  return (
    <>
      <Header view={view} />
      <NexusMain view={view} />
      <LegacyBuilderHost active={view === 'builder'} />
      <FeedbackDialog />
      {children}
    </>
  )
}
