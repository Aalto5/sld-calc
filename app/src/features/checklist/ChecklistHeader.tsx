/**
 * div#checklistMobileHeader: the 조합 추적 banner legacy updateBoardHeader prepends
 * (#checklistTrackingStatus), and #checklistGlobalActions (완료 숨기기, 전체 초기화). Both follow
 * the state live, as legacy updated them outside the checklist update.
 */
import { useSelector } from '@tanstack/react-store'
import { useDataText } from '~/i18n/data-text'
import { useMessages } from '~/i18n/messages'
import { useResetAll } from '~/state/interaction'
import { useHideCompleted, useNexusStore } from '~/state/nexus-store'
import { toggleTracking } from '~/state/ui'
import { Glyph } from '~/ui/icons'
import { checklistMessages } from './messages'

export function ChecklistHeader() {
  const t = useMessages(checklistMessages)
  const dataText = useDataText()
  const store = useNexusStore()
  const inView = useSelector(store.ui, (state) => state.nexusView === 'checklist')
  const tracked = useSelector(store.ui, (state) => state.tracking)
  const hideCompleted = useHideCompleted()
  const reset = useResetAll()
  const trackedName = tracked ? (store.catalog.get(tracked)?.name ?? tracked) : ''

  return (
    <div className="panel-header checklist-ph" id="checklistMobileHeader">
      <div id="checklistTrackingStatus" className="checklist-tracking-status" hidden={!inView || !tracked}>
        <div className="tracking-status-main" role="status" aria-live="polite" aria-atomic="true">
          <span className="tracking-status-label">{t('trackingLabel')}</span>
          <span id="checklistTrackingName" className="tracking-status-name">
            {dataText(trackedName)}
          </span>
        </div>
        <span className="tracking-status-hint">{t('trackingHint')}</span>
        <button
          type="button"
          className="tracking-status-close ui-x-button"
          data-action="toggleHighlight"
          aria-label={t('trackingClose')}
          title={t('trackingClose')}
          onClick={() => toggleTracking(null, store.ui)}
        >
          <Glyph id="uiCloseGlyph" className="ui-x-glyph" />
        </button>
      </div>
      <div className="checklist-ph-btns" id="checklistGlobalActions" hidden={!inView}>
        <button
          type="button"
          id="btnHideCompleted"
          className={hideCompleted ? 'ctrl-btn hide-completed-active' : 'ctrl-btn'}
          data-action="toggleHideCompleted"
          aria-pressed={hideCompleted}
          title={hideCompleted ? t('hideCompletedOnTitle') : t('hideCompletedOffTitle')}
          onClick={() => store.actions.toggleHideCompleted()}
        >
          <span id="btnHideCompletedLabel">{t('hideCompleted')}</span>
          <span className="action-state" id="btnHideCompletedState" aria-hidden="true">
            {hideCompleted ? 'ON' : 'OFF'}
          </span>
        </button>
        <button
          type="button"
          id="btnRestoreAll"
          className={`ctrl-btn reset-btn${reset.phase === 'pending' ? ' reset-btn-pending' : reset.phase === 'done' ? ' reset-btn-done' : ''}`}
          data-action="restoreAllCompleted"
          title={reset.phase === 'pending' ? t('resetAllPendingTitle') : reset.phase === 'done' ? t('resetAllDoneTitle') : t('resetAllTitle')}
          disabled={reset.phase === 'done'}
          onClick={() => reset.click()}
        >
          <span className="reset-action-state" id="btnRestoreAllState" aria-hidden="true">
            {reset.phase === 'pending' ? t('resetAllPendingState') : reset.phase === 'done' ? t('resetAllDoneState') : <Glyph id="dpsUiResetGlyph" />}
          </span>
          <span id="btnRestoreAllLabel" aria-live="polite">
            {reset.phase === 'pending' ? t('resetAllPending') : reset.phase === 'done' ? t('resetAllDone') : t('resetAll')}
          </span>
        </button>
      </div>
    </div>
  )
}
