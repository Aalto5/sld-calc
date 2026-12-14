/**
 * div#checklistContent: legacy renderChecklist + updateChecklist + updateEmptyMsg, driven by
 * the board reducer (./board-state.ts). Before the checklist view is first shown it stays empty,
 * as legacy rendered the board lazily.
 */
import { useSelector } from '@tanstack/react-store'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { buildChecklistModel, type ChecklistGroupId } from '~/domain/checklist'
import { GROUP_DEFS, POLICY, type UnitId } from '~/domain/system'
import { useMessages } from '~/i18n/messages'
import { useGroupComplete } from '~/state/interaction'
import { useNexusStore, useRequirements } from '~/state/nexus-store'
import { toggleTracking } from '~/state/ui'
import { advanceBoard, createBoardState, selectDetailView, toggleBoardGroup, type ChecklistBoardState, type DetailView } from './board-state'
import { ChecklistGroupView } from './ChecklistGroupView'
import { checklistMessages } from './messages'
import { checklistUpdateStore } from './update-request'
import { useChecklistPageSize } from './use-page-size'

/** #checklistContent[data-exclude-grid-ids] (legacy policy.hideCompletedExcludeGroups as grid ids). */
const EXCLUDE_GRID_IDS = JSON.stringify(
  POLICY.hideCompletedExcludeGroups.map((title) => GROUP_DEFS.find((group) => group.title === title)?.pid).filter(Boolean),
)

/** The board state, advanced on every render (an update runs only when legacy's would). */
export function useChecklistBoard(pendingLevel: number | null) {
  const store = useNexusStore()
  const inView = useSelector(store.ui, (state) => state.nexusView === 'checklist')
  const tracked = useSelector(store.ui, (state) => state.tracking)
  const snapshot = useSelector(store.store, (state) => state.snapshot)
  const calc = useRequirements()
  const pageSize = useChecklistPageSize()
  const updateTick = useSelector(checklistUpdateStore, (tick) => tick)
  // The model does not depend on the language: a context without translate keeps it stable.
  const ctx = store.contextFor('checklist', undefined)
  const [state, setState] = useState(createBoardState)
  const next = advanceBoard(state, {
    inView,
    tracked,
    pendingLevel,
    updateTick,
    // Every field legacy commits run the pipeline for; a cart tab switch alone does not.
    deps: [
      ctx,
      snapshot.active,
      snapshot.paused,
      snapshot.completed,
      snapshot.completedTargets,
      snapshot.retained,
      snapshot.presetUsed,
      snapshot.hideCompleted,
      calc,
      tracked,
      pageSize,
    ],
    build: () => buildChecklistModel(ctx, snapshot, calc, { tracked, pageSize }),
  })
  // Derived state (React's "information from previous renders" pattern): pure, so a repeated
  // render computes the same state.
  if (next !== state) setState(next)
  return [next, setState] as const
}

export function ChecklistBoard() {
  const t = useMessages(checklistMessages)
  const store = useNexusStore()
  const { pendingLevel, complete, restore } = useGroupComplete()
  const [board, setBoard] = useChecklistBoard(pendingLevel)
  const { model } = board
  const contentRef = useRef<HTMLDivElement>(null)
  const scrollTop = useRef(0)

  const restoreLevels = model?.restoreLevels
  const onComplete = useCallback((level: number) => restoreLevels && complete(level, restoreLevels), [complete, restoreLevels])
  const onRestore = useCallback((level: number) => restoreLevels && restore(level, restoreLevels), [restore, restoreLevels])
  const onToggle = useCallback((id: ChecklistGroupId) => setBoard((state) => toggleBoardGroup(state, id)), [setBoard])
  const onDetail = useCallback((uid: UnitId, view: DetailView) => setBoard((state) => selectDetailView(state, uid, view)), [setBoard])
  const onTrack = useCallback((uid: UnitId) => toggleTracking(uid, store.ui), [store])

  // Legacy updateChecklist restores the board's scrollTop after rewriting it (desktop scrolls
  // #checklistContent). A hidden board loses its offset, so leaving the view forgets it.
  useEffect(() => {
    const content = contentRef.current
    if (!content) return
    const onScroll = () => {
      scrollTop.current = content.scrollTop
    }
    content.addEventListener('scroll', onScroll, { passive: true })
    return () => content.removeEventListener('scroll', onScroll)
  }, [])
  useEffect(() => {
    if (!board.inView) scrollTop.current = 0
  }, [board.inView])
  useLayoutEffect(() => {
    const content = contentRef.current
    if (content && content.scrollTop !== scrollTop.current) content.scrollTop = scrollTop.current
  }, [board.updates])

  return (
    <div
      id="checklistContent"
      className={model?.highlightMode ? 'panel-body highlight-mode' : 'panel-body'}
      data-exclude-grid-ids={model ? EXCLUDE_GRID_IDS : undefined}
      ref={contentRef}
    >
      {model && (
        <>
          <div id="checklist-empty-msg" className="empty-msg" style={{ display: model.empty ? 'block' : 'none' }}>
            {board.emptyWritten && (
              <div className="empty-msg-enhanced">
                <div className="empty-main">{t('empty')}</div>
              </div>
            )}
          </div>
          {/* Legacy parks unused cards here; React renders only the cards on the board. */}
          <div id="checklist-slot-pool" className="checklist-slot-pool" />
          {model.groups.map((group) => (
            <ChecklistGroupView
              key={group.id}
              group={group}
              collapse={board.collapse.groups[group.id]}
              pending={pendingLevel === group.level}
              bareTitle={board.bareCompleteTitles.has(group.level)}
              cards={board.cards}
              onToggle={onToggle}
              onComplete={onComplete}
              onRestore={onRestore}
              onTrack={onTrack}
              onDetail={onDetail}
            />
          ))}
        </>
      )}
    </div>
  )
}

export type { ChecklistBoardState }
