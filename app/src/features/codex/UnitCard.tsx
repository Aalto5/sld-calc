/**
 * A unit card of the codex (legacy buildCard, starBtnHtml, copyUnitButtonHtml,
 * buildCardControl, formatRecipe in badge mode, and the patching of updateTabContentUI).
 *
 * Memoized on (unit, prefix): a card re-renders only for its own selection, through
 * useUnitQty; the static head and recipe re-render only on a language change, and the star
 * only for its own favorite state.
 */
import { memo, useMemo, type KeyboardEvent, type MouseEvent } from 'react'
import { FAVORITES_COLLECTION, buildRecipeRows, getUnitCardNotes, type RecipePartRow, type RecipeRow, type Unit } from '~/domain'
import { buildUnitEssenceView } from '~/domain/essence'
import { translateDataText, useDataText } from '~/i18n/data-text'
import { getMessages, useMessages } from '~/i18n/messages'
import { useStepperHold } from '~/state/interaction'
import { useIsFavorite, useNexusStore, useUnitQty } from '~/state/nexus-store'
import { Glyph } from '~/ui/icons'
import { showToast } from '~/ui/toast'
import { cx, useCodexUi } from './codex-state'
import { copyText, getUnitCardCopyText } from './copy-card'
import { codexMessages } from './messages'

/** '' on category panels, 'fav-' on the favorites panel (legacy id prefix). */
export type CardPrefix = '' | 'fav-'

export interface UnitCardProps {
  readonly unit: Unit
  readonly prefix: CardPrefix
}

// Legacy updateTabContentUI wrote style.display='flex' on every patched card.
const CARD_STYLE = { display: 'flex' } as const

export const UnitCard = memo(function UnitCard({ unit, prefix }: UnitCardProps) {
  const store = useNexusStore()
  const qty = useUnitQty(unit.id)
  const hold = useStepperHold()
  const t = useMessages(codexMessages)
  const dt = useDataText()
  const active = qty > 0
  const restricted = store.catalog.isRestricted(unit.id)
  const name = dt(unit.name)

  // Legacy's document click dispatch: the click ending a stepper press on this card is
  // swallowed, clicks inside .uc-ctrl-area are ignored, and the card acts only when no inner
  // [data-action] element (star, copy) took the click.
  const onClick = (event: MouseEvent<HTMLElement>) => {
    if (hold.takeCardClick(unit.id)) return
    const target = event.target as Element
    if (target.closest('.uc-ctrl-area')) return
    if (target.closest('[data-action]') !== event.currentTarget) return
    store.actions.toggleUnit(unit.id)
  }
  // Enter / Space on the focused card itself (legacy keydown listener).
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if ((event.key === 'Enter' || event.key === ' ') && event.target === event.currentTarget) {
      event.preventDefault()
      store.actions.toggleUnit(unit.id)
    }
  }

  return (
    <article
      id={`card-${prefix}${unit.id}`}
      className={cx('unit-card', restricted && 'is-excluded', active && 'active')}
      data-grade={unit.grade}
      data-action="toggleUnit"
      data-uid={unit.id}
      tabIndex={0}
      role="group"
      aria-label={t(active ? 'cardSelected' : 'cardGoal', { name })}
      style={CARD_STYLE}
      onClick={onClick}
      onKeyDown={onKeyDown}
    >
      <div className="uc-card-inner">
        <CardHead unit={unit} prefix={prefix} />
        <RecipeArea unit={unit} />
        <div className="uc-ctrl-area">
          <span className="uc-selection-state">
            <span className="selection-check" aria-hidden="true">
              ✓
            </span>
            <span className="selection-status-label">{t(restricted ? 'statusRestricted' : active ? 'statusSelected' : 'statusGoal')}</span>
          </span>
          {!restricted && !store.catalog.isOneTime(unit) ? (
            <div className="smart-stepper" id={`stepper-${prefix}${unit.id}`}>
              <button
                type="button"
                data-action="smartChange"
                data-uid={unit.id}
                data-delta="-1"
                aria-label={t('stepperDecrease', { name })}
                disabled={!active}
                onPointerDown={(event) => hold.pointerDown(event, { uid: unit.id, delta: -1, cardUid: unit.id })}
                onClick={(event) => hold.click(event, { uid: unit.id, delta: -1 })}
              >
                −
              </button>
              <div className="ss-val" id={`val-unit-${prefix}${unit.id}`} aria-live="polite">
                {active ? String(qty) : '-'}
              </div>
              <button
                type="button"
                data-action="smartChange"
                data-uid={unit.id}
                data-delta="1"
                aria-label={t('stepperIncrease', { name })}
                disabled={!active}
                onPointerDown={(event) => hold.pointerDown(event, { uid: unit.id, delta: 1, cardUid: unit.id })}
                onClick={(event) => hold.click(event, { uid: unit.id, delta: 1 })}
              >
                +
              </button>
            </div>
          ) : (
            <span className="uc-limit">{t(restricted ? 'limitRestricted' : 'limitOneTime')}</span>
          )}
        </div>
      </div>
    </article>
  )
})

const CardHead = memo(function CardHead({ unit, prefix }: UnitCardProps) {
  const store = useNexusStore()
  const t = useMessages(codexMessages)
  const dt = useDataText()
  const name = dt(unit.name)
  const notes = getUnitCardNotes(store.catalog, unit.id)
  const essence = useMemo(() => buildUnitEssenceView(store.catalog, unit.id), [store.catalog, unit.id])
  return (
    <div className="uc-head">
      <div className="uc-card-actions">
        <FavoriteButton unit={unit} prefix={prefix} />
        <button
          type="button"
          className="uc-copy-btn"
          data-action="copyUnitCard"
          data-uid={unit.id}
          aria-label={t('copyLabel', { name })}
          data-nexus-tooltip={t('copyTooltip')}
          onClick={(event) => {
            event.preventDefault()
            void copyUnitCard(event.currentTarget)
          }}
        >
          <Glyph id="uiCopyGlyph" />
        </button>
      </div>
      <div className="uc-meta-row">
        <span className={`gtag grade-${unit.grade}`}>{dt(unit.grade)}</span>
        {store.catalog.isRestricted(unit.id) && (
          <span className="badge-excluded">
            <svg className="badge-excluded-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <rect x="5" y="11" width="14" height="10" rx="2" />
              <path d="M8 11V7a4 4 0 0 1 8 0v4" />
            </svg>
            {t('restrictedBadge')}
          </span>
        )}
      </div>
      <h3 className="uc-name-row">{name}</h3>
      {notes.length > 0 && (
        <div className="uc-notes">
          {notes.map((note, index) => (
            <div className="uc-note" key={index}>
              <span>{dt(note.text)}</span>
            </div>
          ))}
        </div>
      )}
      {essence && (
        <div>
          <div className="uc-essence-summary" aria-label={t('essenceLabel', { name })}>
            {essence.chips.map((chip) => (
              <span className={`uc-essence-chip uc-essence-${chip.id}`} key={chip.id}>
                <span>{dt(chip.label)}</span>
                <span className="uc-essence-value">{String(chip.value)}</span>
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  )
})

const FavoriteButton = memo(function FavoriteButton({ unit, prefix }: UnitCardProps) {
  const store = useNexusStore()
  const ui = useCodexUi()
  const favorite = useIsFavorite(unit.id)
  const t = useMessages(codexMessages)
  const name = useDataText()(unit.name)
  return (
    <button
      type="button"
      className={cx('uc-fav-btn', favorite && 'is-fav')}
      data-action="toggleFavorite"
      data-uid={unit.id}
      aria-pressed={favorite ? 'true' : 'false'}
      aria-label={t(favorite ? 'favoriteRemove' : 'favoriteAdd', { name })}
      // Deviation: legacy left the tooltip of category cards as rendered (a stale "추가" after
      // starring); it follows the state here.
      data-nexus-tooltip={t(favorite ? 'favoriteRemoveTooltip' : 'favoriteAddTooltip')}
      onClick={(event) => {
        store.actions.toggleFavorite(unit.id)
        // The card may leave the favorites panel: keep keyboard focus on its tab (legacy).
        if (prefix === 'fav-' && ui.view.get().collection === FAVORITES_COLLECTION && event.detail === 0) {
          document.getElementById('tab-btn-favorites')?.focus({ preventScroll: true })
        }
      }}
    >
      <Glyph id="uiStarGlyph" />
    </button>
  )
})

const RecipeArea = memo(function RecipeArea({ unit }: { unit: Unit }) {
  const store = useNexusStore()
  const t = useMessages(codexMessages)
  const recipe = useMemo(() => buildRecipeRows(store.catalog, unit), [store.catalog, unit])
  return (
    <div className="uc-recipe-area">
      <span className="recipe-label">{t('recipeLabel')}</span>
      {recipe.kind === 'empty' ? (
        <div className="recipe-empty-msg">{t('recipeEmpty')}</div>
      ) : (
        <>
          <div className="recipe-vertical">
            {recipe.rows.map((row, index) => (
              <RecipeBadge row={row} key={index} />
            ))}
          </div>
          {recipe.specialConditions.length > 0 && (
            <div className="tsc-wrap">
              {recipe.specialConditions.map((item) => (
                // Raw HTML from the 특수조건 config, as legacy inserted it (absent today).
                <div className="tsc-item" key={item.id} dangerouslySetInnerHTML={{ __html: item.html }} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
})

function RecipeBadge({ row }: { row: RecipeRow }) {
  const t = useMessages(codexMessages)
  const dt = useDataText()
  // Legacy inserted an unparsable part as raw text.
  if (row.kind === 'muted') return <div className="recipe-token-muted">{row.text}</div>
  const style = row.color ? { color: row.color } : undefined
  const grade = row.grade ? <span className="d-reason-grade">{dt(row.grade)}</span> : null
  if (row.stacked) {
    return (
      <div className={cx('recipe-badge', 'recipe-badge-stacked', row.tagClass)} style={style}>
        <span className="recipe-badge-identity">
          {grade}
          <span className="recipe-badge-name">{dt(row.name)}</span>
        </span>
        <div className="recipe-badge-main">
          <div className="recipe-badge-conditions">
            {row.stacked.map((line, index) => (
              <span className="badge-cond" key={index}>
                {dt(line)}
              </span>
            ))}
          </div>
          <span className="badge-qty">{`×${row.qty}`}</span>
        </div>
      </div>
    )
  }
  return (
    <div className={cx('recipe-badge', row.tagClass)} style={style}>
      {grade}
      <span className="recipe-badge-name">{dt(row.name)}</span>
      {row.tool && <span className="tool-badge">{t('toolBadge')}</span>}
      <span className="badge-qty-wrap">
        <ConditionBadge row={row} />
        <span className="badge-qty">{`×${row.qty}`}</span>
      </span>
    </div>
  )
}

function ConditionBadge({ row }: { row: RecipePartRow }) {
  const t = useMessages(codexMessages)
  const dt = useDataText()
  if (!row.cond) return null
  if (row.cond.kind === 'special') return <span className="badge-special-cond">{t('specialCondition')}</span>
  return <span className="badge-cond">{dt(row.cond.text)}</span>
}

/** Legacy copyUnitCard: copies the card's text and toasts the result. */
async function copyUnitCard(trigger: Element): Promise<void> {
  const card = trigger.closest('.unit-card')
  if (!card) return
  const t = getMessages(codexMessages)
  const text = translateDataText(getUnitCardCopyText(card))
  const name = card.querySelector('.uc-name-row')?.textContent || '유닛'
  const copied = await copyText(text)
  if (copied) showToast(t('copied', { name }), 'ok')
  else showToast(t('copyFailed'), 'err')
}
