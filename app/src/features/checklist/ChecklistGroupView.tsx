/**
 * One checklist group (legacy getGrp in renderChecklist, kept up to date by
 * updateChecklistGroupVisibility, updateGroupActionButtons and the completeGroup confirmation).
 */
import { memo, type MouseEvent } from 'react'
import type { ChecklistGroup, ChecklistGroupId, GroupCollapse } from '~/domain/checklist'
import type { UnitId } from '~/domain/system'
import { useMessages } from '~/i18n/messages'
import { Glyph } from '~/ui/icons'
import { DEFAULT_CARD_MEMORY, type CardMemory, type DetailView } from './board-state'
import { ChecklistCard } from './ChecklistCard'
import { checklistMessages } from './messages'
import { completeDescriptionKey, completeLabelKey, completeTitle, groupTitleKey, restoreLabelKey, restoreTitle } from './text'

export interface ChecklistGroupViewProps {
  readonly group: ChecklistGroup
  readonly collapse: GroupCollapse
  /** Its 완료 shows the pending confirmation. */
  readonly pending: boolean
  /** Its 완료 title is the bare description (a confirmation ended since the last update). */
  readonly bareTitle: boolean
  readonly cards: ReadonlyMap<UnitId, CardMemory>
  readonly onToggle: (id: ChecklistGroupId) => void
  readonly onComplete: (level: number) => void
  readonly onRestore: (level: number) => void
  readonly onTrack: (uid: UnitId) => void
  readonly onDetail: (uid: UnitId, view: DetailView) => void
}

/** Legacy dispatched on closest('[data-action]'): a click on a header button is not a title click. */
function ownAction(event: MouseEvent<HTMLElement>): boolean {
  return event.target instanceof Element && event.target.closest('[data-action]') === event.currentTarget
}

export const ChecklistGroupView = memo(function ChecklistGroupView(props: ChecklistGroupViewProps) {
  const { group, collapse, pending, bareTitle, cards, onToggle, onComplete, onRestore, onTrack, onDetail } = props
  const t = useMessages(checklistMessages)
  const { level } = group
  const title = completeTitle(level, group.complete)
  const restore = restoreTitle(level, group.restore)
  const card = (slot: ChecklistGroup['slots'][number]) => (
    <ChecklistCard key={slot.id} slot={slot} memory={cards.get(slot.id) ?? DEFAULT_CARD_MEMORY} onTrack={onTrack} onDetail={onDetail} />
  )
  return (
    <div
      className={collapse.collapsed ? 'checklist-group collapsed' : 'checklist-group'}
      id={group.id}
      style={{ display: group.shown ? 'block' : 'none' }}
      data-always-open={group.alwaysOpen ? 'true' : undefined}
    >
      <div className="checklist-group-title" data-action="toggleGroup" data-grid-id={group.pid} onClick={(event) => ownAction(event) && onToggle(group.id)}>
        <div className="grp-title-main">
          <span className="grp-toggle-icon" style={{ transform: collapse.iconRotated ? 'rotate(-90deg)' : 'rotate(0deg)' }}>
            <Glyph id="uiChevronGlyph" />
          </span>
          <span>{t(groupTitleKey(group.id))}</span>
          <span className="grp-count-badge" id={`grp-count-${group.pid}`}>
            {group.count.text}
          </span>
        </div>
        <div className="grp-title-actions" id={`${group.id}-actions`}>
          <button
            type="button"
            className={pending ? 'btn-text-link group-complete-pending' : 'btn-text-link'}
            data-action="completeGroup"
            data-level={level}
            title={pending ? t('completePendingTitle') : bareTitle ? t(completeDescriptionKey(level)) : t(title.key, title.params)}
            disabled={group.complete.disabled}
            onClick={() => onComplete(level)}
          >
            <Glyph id="uiCheckGlyph" />
            <span className="group-complete-label">{pending ? t('completePendingLabel') : t(completeLabelKey(level))}</span>
          </button>
          <button
            type="button"
            className="btn-text-link"
            data-action="resetGroup"
            data-level={level}
            title={t(restore.key, restore.params)}
            disabled={group.restore.disabled}
            onClick={() => onRestore(level)}
          >
            <Glyph id="dpsUiResetGlyph" />
            <span>{t(restoreLabelKey(level))}</span>
          </button>
        </div>
      </div>
      <div className="checklist-grid" id={group.pid} style={collapse.gridHidden ? { display: 'none' } : undefined}>
        {group.unpaged.map(card)}
        {group.pages.map((page, index) => (
          <div key={index} className="checklist-page">
            {page.map(card)}
          </div>
        ))}
      </div>
    </div>
  )
})
