/**
 * section#colRightPanel (체크리스트): the legacy checklist (index.html:701, nexus/checklist.js and
 * its parts of nexus/app.js) rendered as legacy leaves its DOM, so nexus/checklist.css applies.
 * NexusMain keeps it mounted in every main view, as legacy did; the view decides when it updates.
 */
import { useNavigate } from '@tanstack/react-router'
import { useCallback, useRef } from 'react'
import type { NexusView } from '~/domain/system'
import { useMessages } from '~/i18n/messages'
import { useNexusStore } from '~/state/nexus-store'
import { ChecklistBoard } from './ChecklistBoard'
import { ChecklistHeader } from './ChecklistHeader'
import { checklistMessages } from './messages'
import { requestChecklistUpdate } from './update-request'
import { usePanelSwipe } from './use-panel-swipe'
import { useTrackingDismiss } from './use-tracking-dismiss'

export function ChecklistPanel() {
  const navigate = useNavigate()
  // Legacy switchLayout: the views are routes here. A left swipe happens while the checklist is
  // shown, where legacy's switchLayout('checklist') still ran one update.
  const onSwipe = useCallback(
    (view: NexusView) => {
      if (view === 'checklist') requestChecklistUpdate()
      void navigate({ to: view === 'checklist' ? '/checklist' : '/' })
    },
    [navigate],
  )
  return <ChecklistRegion onSwipe={onSwipe} />
}

/** The panel without the router (tests): `onSwipe` receives the view a swipe switches to. */
export function ChecklistRegion({ onSwipe }: { onSwipe: (view: NexusView) => void }) {
  const t = useMessages(checklistMessages)
  const store = useNexusStore()
  const panel = useRef<HTMLElement>(null)
  usePanelSwipe(panel, onSwipe)
  useTrackingDismiss(store.ui)
  return (
    <section className="panel-right hud-panel" id="colRightPanel" aria-label={t('panelLabel')} ref={panel}>
      <ChecklistHeader />
      <ChecklistBoard />
    </section>
  )
}
