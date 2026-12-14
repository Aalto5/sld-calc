/**
 * One checklist card: the legacy markup of renderChecklistSlot (nexus/checklist.js:46) as
 * updateChecklist leaves it, from the model's slot plus what the element keeps between updates
 * (CardMemory).
 */
import { memo, useMemo } from 'react'
import type { ChecklistSlot } from '~/domain/checklist'
import { buildUnitEssenceView } from '~/domain/essence'
import type { UnitId } from '~/domain/system'
import { useDataText } from '~/i18n/data-text'
import { useMessages } from '~/i18n/messages'
import { useCompleteUnit } from '~/state/interaction'
import { useNexusStore } from '~/state/nexus-store'
import { Glyph } from '~/ui/icons'
import type { CardMemory, DetailView } from './board-state'
import { checklistMessages } from './messages'
import { RecipeRowsView } from './RecipeRowsView'
import { recipeMeta } from './text'

export interface ChecklistCardProps {
  readonly slot: ChecklistSlot
  readonly memory: CardMemory
  /** The track button and the usage tags (legacy toggleHighlight with the element's uid). */
  readonly onTrack: (uid: UnitId) => void
  readonly onDetail: (uid: UnitId, view: DetailView) => void
}

function cardClass(slot: ChecklistSlot): string {
  let name = 'checklist-slot'
  name += slot.completed ? ' is-completed' : ' has-target'
  if (slot.finalGoal) name += ' is-final-goal'
  if (slot.directMaterial) name += ' is-direct-material'
  if (slot.materialReady) name += ' is-material-ready'
  if (!slot.hidden) name += ' is-visible'
  if (slot.highlighted) name += ' highlighted-tree'
  return name
}

export const ChecklistCard = memo(function ChecklistCard({ slot, memory, onTrack, onDetail }: ChecklistCardProps) {
  const t = useMessages(checklistMessages)
  const dataText = useDataText()
  const { catalog } = useNexusStore()
  const completion = useCompleteUnit(slot.id)
  const { id, craft } = slot
  // Legacy renders the essence row on every card; CSS shows it on final goals only.
  const essence = useMemo(() => buildUnitEssenceView(catalog, id), [catalog, id])
  const name = dataText(slot.name)
  const view = memory.detailView
  const pressed = memory.trackPressed
  const meta = memory.detailRecipe ? recipeMeta(memory.detailRecipe.meta) : null

  return (
    <div className={cardClass(slot)} id={`d-slot-wrap-${id}`} data-uid={id} data-detail-view={view} style={slot.hidden ? { display: 'none' } : undefined}>
      <div className="d-slot-main">
        <div className="d-name">
          <div className="d-grade-row">
            <div className="d-grade-left">
              <span className={`gtag grade-${slot.grade}`}>{dataText(slot.grade)}</span>
            </div>
            <div className="d-grade-actions">
              <button
                type="button"
                className={pressed ? 'd-target-badge is-tracking' : 'd-target-badge'}
                data-action="toggleHighlight"
                data-uid={id}
                aria-pressed={pressed}
                hidden={!slot.track.shown}
                onClick={() => onTrack(id)}
              >
                {pressed ? t('untrack') : t('track')}
              </button>
              <span className="d-material-ready" hidden={!slot.materialReady}>
                <span className="d-material-ready-star" aria-hidden="true">
                  ✦
                </span>
                {t('materialReady')}
              </span>
            </div>
          </div>
          <div className="d-name-line">
            <span className="d-name-inline">
              {name}
              {slot.specialCondition && <span className="badge-special-cond recipe-cond-offset">{t('specialCondition')}</span>}
            </span>
          </div>
          {slot.notes.length > 0 && (
            <div className="uc-notes">
              {slot.notes.map((note, index) => (
                <div key={index} className="uc-note">
                  <span>{dataText(note.text)}</span>
                </div>
              ))}
            </div>
          )}
          {essence && (
            <div className="uc-essence-summary" aria-label={t('essenceLabel', { name })}>
              {essence.chips.map((chip) => (
                <span key={chip.id} className={`uc-essence-chip uc-essence-${chip.id}`}>
                  <span>{dataText(chip.label)}</span>
                  <span className="uc-essence-value">{chip.value}</span>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
      <div id={`d-cond-${id}`} className="d-cond-inline" style={{ display: slot.conditions.length ? 'flex' : 'none' }}>
        {slot.conditions.length > 0 && <span className="recipe-label">{t('conditionLabel')}</span>}
        {slot.conditions.map((row) => (
          <div key={row.text} className="d-condition-row">
            <span className="d-cond-text">{dataText(row.text)}</span>
            <span className="d-cond-qty">{`×${row.qty}`}</span>
          </div>
        ))}
      </div>
      <div className="d-detail-wrap">
        <div className="d-detail-toolbar">
          <div className="d-detail-tabs" role="group" aria-label={t('detailTabsLabel', { name })}>
            <DetailTab uid={id} view="usage" active={view === 'usage'} controls={`d-reason-${id}`} onDetail={onDetail}>
              {t('usageTab')}
            </DetailTab>
            <DetailTab uid={id} view="recipe" active={view === 'recipe'} controls={`d-recipe-${id}`} onDetail={onDetail}>
              {t('recipeTab')}
            </DetailTab>
          </div>
          <span className="d-detail-meta d-recipe-meta">{meta ? t(meta.key, meta.params) : ''}</span>
        </div>
        <div className="d-detail-panels">
          <div className="d-reason-wrap" id={`d-reason-${id}`} aria-hidden={view !== 'usage'} inert={view !== 'usage'}>
            {slot.usage.map((entry) => (
              <button
                key={entry.key}
                type="button"
                className={`d-reason-tag ${entry.tagClass} is-split-reason`}
                title={t('usageTagTitle')}
                data-action="toggleHighlight"
                data-uid={entry.parentUid}
                onClick={() => onTrack(entry.parentUid)}
              >
                <span className="d-reason-grade">{dataText(entry.grade)}</span>
                <span className="d-reason-main">
                  {/* Legacy: `${name} <span class="tool-badge">` — one text node with its space. */}
                  {entry.tool ? `${dataText(entry.parentName)} ` : dataText(entry.parentName)}
                  {entry.tool && <span className="tool-badge">{t('toolBadge')}</span>}
                </span>
                <span className="d-reason-qty">{`×${entry.qty}`}</span>
                <span className="d-reason-arrow" aria-hidden="true">
                  ↗
                </span>
              </button>
            ))}
          </div>
          <div className="d-recipe-wrap" id={`d-recipe-${id}`} aria-hidden={view !== 'recipe'} inert={view !== 'recipe'}>
            {memory.detailRecipe && (
              <div className="d-recipe-content">
                <RecipeRowsView rows={memory.detailRecipe.rows} mode="rows" />
              </div>
            )}
          </div>
        </div>
      </div>
      <div className="d-goal-recipe-wrap" id={`d-goal-recipe-${id}`}>
        {memory.goalRecipe && (
          <div className="uc-recipe-area">
            <span className="recipe-label">
              {t('conditionLabel')}
              <span className="d-recipe-count">{t('recipeCount', { multi: memory.goalRecipe.multi })}</span>
            </span>
            <RecipeRowsView rows={memory.goalRecipe.rows} mode="badges" />
          </div>
        )}
      </div>
      <div id={`craft-wrap-${id}`} className="craft-wrap">
        <div className="craft-wrap-left">
          <span className="req-text">{craft.needed}</span>
          <span className="req-label">{t('qtyUnit')}</span>
        </div>
        <div className="craft-wrap-right">
          {craft.done ? (
            <span className="complete-done-label">{t('completeDone')}</span>
          ) : (
            <>
              {craft.batch && (
                <>
                  <button
                    type="button"
                    className="pc-btn"
                    data-action="addComplete"
                    data-uid={id}
                    data-batch="1"
                    disabled={craft.batch.oneDisabled}
                    onClick={() => completion.complete(1)}
                  >
                    <span className="batch-plus" aria-hidden="true">
                      +
                    </span>
                    {t('batchOne')}
                  </button>
                  <button
                    type="button"
                    className="pc-btn"
                    data-action="addComplete"
                    data-uid={id}
                    data-batch="10"
                    disabled={craft.batch.tenDisabled}
                    onClick={() => completion.complete(10)}
                  >
                    <span className="batch-plus" aria-hidden="true">
                      +
                    </span>
                    {t('batchTen')}
                  </button>
                </>
              )}
              <button type="button" className="btn-complete" data-action="completeUnit" data-uid={id} onClick={() => completion.complete()}>
                <Glyph id="uiCheckGlyph" />
                {t('complete')}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
})

function DetailTab({
  uid,
  view,
  active,
  controls,
  onDetail,
  children,
}: {
  uid: UnitId
  view: DetailView
  active: boolean
  controls: string
  onDetail: (uid: UnitId, view: DetailView) => void
  children: string
}) {
  return (
    <button
      type="button"
      className={active ? 'd-detail-tab is-active' : 'd-detail-tab'}
      data-action="switchChecklistDetail"
      data-uid={uid}
      data-detail-view={view}
      aria-pressed={active}
      aria-controls={controls}
      onClick={() => onDetail(uid, view)}
    >
      {children}
    </button>
  )
}
