/**
 * div.archive-list-heading (legacy updateTabsUI, toggleSelectAllTab, resetUnitboard): the
 * shown tab's title and card count, 전체 선택 / 전체 선택 해제 and 선택 초기화.
 */
import { useSelector } from '@tanstack/react-store'
import { useMemo } from 'react'
import { CATEGORY_TABS, FAVORITES_COLLECTION } from '~/domain'
import { useDataText } from '~/i18n/data-text'
import { useMessages } from '~/i18n/messages'
import { useNexusStore, useTabAllSelected, useUnitboardItems } from '~/state/nexus-store'
import { Glyph } from '~/ui/icons'
import { useCodexUi, useCodexView, viewKey } from './codex-state'
import { codexMessages } from './messages'

export function ArchiveHeading() {
  const store = useNexusStore()
  const ui = useCodexUi()
  const view = useCodexView()
  const t = useMessages(codexMessages)
  const dt = useDataText()
  const key = viewKey(view)
  const items = useUnitboardItems(key)
  const selectable = useMemo(() => items.some((unit) => store.catalog.isSelectableUnitboardUnit(unit)), [items, store.catalog])
  const allSelected = useTabAllSelected(key)
  const nothingSelected = useSelector(store.store, (state) => state.snapshot.active.size === 0)
  const title = key === FAVORITES_COLLECTION ? t('favorites') : dt(CATEGORY_TABS[view.index]!.name)
  return (
    <div className="archive-list-heading">
      <div>
        <h2 id="archiveCategoryTitle">{title}</h2>
        <span className="archive-count" id="archiveCount">
          {t('unitsCount', { n: items.length })}
        </span>
      </div>
      <div className="left-tab-actions">
        <button
          type="button"
          id="btnSelectAllTab"
          className="btn-tab-action"
          data-action="toggleSelectAllTab"
          disabled={!selectable}
          onClick={() => store.actions.selectAllTab(viewKey(ui.view.get()))}
        >
          {allSelected ? (
            <>
              <span className="btn-select-all-clear-label">{t('deselectAll')}</span>
              <span className="action-icon btn-select-all-clear-label" aria-hidden="true">
                −
              </span>
            </>
          ) : (
            <>
              <span>{t('selectAll')}</span>
              <span className="action-icon" aria-hidden="true">
                +
              </span>
            </>
          )}
        </button>
        <button
          type="button"
          id="btnResetSelection"
          className="btn-tab-action btn-reset-action"
          data-action="resetUnitboard"
          title={t('resetSelectionTitle')}
          disabled={nothingSelected}
          onClick={() => store.actions.resetUnitboard()}
        >
          <Glyph id="dpsUiResetGlyph" />
          <span>{t('resetSelection')}</span>
        </button>
      </div>
    </div>
  )
}
