/**
 * section#panelCart of the "나의 조합" aside: the 선택 유닛 heading with the bulk actions of the
 * current tab, the 선택/보류/완료 tab bar and the rows. Legacy markup of renderCartPanel
 * (nexus/app.js:2045–2075), which the legacy CSS styles.
 *
 * Legacy wrote these with innerHTML, so a click re-rendered the whole list; the rows here are
 * keyed by their legacy id instead, which only differs in where focus stays after a click.
 */
import { memo } from 'react'
import type { Unit } from '~/domain/catalog'
import { getCartMap } from '~/domain/selection'
import { CART_TABS, GRADE_COLORS, type CartTab } from '~/domain/system'
import { useDataText } from '~/i18n/data-text'
import { useMessages } from '~/i18n/messages'
import { useStepperHold } from '~/state/interaction'
import { useCartTab, useCartUnits, useNexusActions, useNexusSnapshot, useNexusStore, type NexusActions } from '~/state/nexus-store'
import { Glyph } from '~/ui/icons'
import { inspectorMessages } from './messages'

type InspectorMessage = keyof typeof inspectorMessages

/** Legacy getCartTabDefinitions. */
const TAB_DEFS: Readonly<Record<CartTab, { label: InspectorMessage; countClass: string }>> = {
  active: { label: 'tabActive', countClass: '' },
  paused: { label: 'tabPaused', countClass: 'paused' },
  done: { label: 'tabDone', countClass: 'done' },
}

/** Per tab: the bulk action and its label, the empty state, and the row id and class suffixes (legacy `meta`). */
const TAB_META: Readonly<
  Record<
    CartTab,
    {
      bulkAction: 'pauseAllActiveUnits' | 'restoreAllPausedUnits' | 'restoreAllCompletedUnits'
      bulkLabel: InspectorMessage
      empty: InspectorMessage
      emptySub: InspectorMessage
      idPrefix: string
      rowClass: string
    }
  >
> = {
  active: { bulkAction: 'pauseAllActiveUnits', bulkLabel: 'pauseAll', empty: 'emptyActive', emptySub: 'emptyActiveSub', idPrefix: 'ci', rowClass: '' },
  paused: {
    bulkAction: 'restoreAllPausedUnits',
    bulkLabel: 'restoreAllPaused',
    empty: 'emptyPaused',
    emptySub: 'emptyPausedSub',
    idPrefix: 'cip',
    rowClass: ' cart-item-paused',
  },
  done: {
    bulkAction: 'restoreAllCompletedUnits',
    bulkLabel: 'restoreAllDone',
    empty: 'emptyDone',
    emptySub: 'emptyDoneSub',
    idPrefix: 'cid',
    rowClass: ' cart-item-done',
  },
}

export function CartPanel() {
  const t = useMessages(inspectorMessages)
  const actions = useNexusActions()
  const tab = useCartTab()
  const source = useNexusSnapshot((snapshot) => getCartMap(snapshot, snapshot.cartTab))
  const units = useCartUnits()
  const meta = TAB_META[tab]
  const empty = source.size === 0
  return (
    <section className="panel-cart" id="panelCart" aria-label={t('cartTitle')}>
      <div className="cart-list-heading">
        <h3>{t('cartTitle')}</h3>
        <div id="cartHeaderActions">
          <div className="cart-tab-action-row">
            <button type="button" className="cart-tab-action-btn" data-action={meta.bulkAction} disabled={empty} onClick={() => actions[meta.bulkAction]()}>
              <Glyph id={tab === 'active' ? 'uiPauseGlyph' : 'dpsUiResetGlyph'} />
              <span>{t(meta.bulkLabel)}</span>
            </button>
            <button type="button" className="cart-tab-action-btn is-danger" data-action="clearCartItems" disabled={empty} onClick={() => actions.clearCartItems()}>
              <Glyph id="uiTrashGlyph" />
              <span>{t('clearAll')}</span>
            </button>
          </div>
        </div>
      </div>
      <div className="panel-section cart-section" id="cartSection">
        <CartTabBar current={tab} />
        <div id="cartListArea" className="cart-list-area">
          {units.length ? (
            units.map((unit) => (
              <CartRow key={`${meta.idPrefix}-${unit.id}`} unit={unit} tab={tab} qty={source.get(unit.id) || 1} actions={actions} />
            ))
          ) : (
            <CartEmpty tab={tab} />
          )}
        </div>
      </div>
    </section>
  )
}

function CartTabBar({ current }: { current: CartTab }) {
  const t = useMessages(inspectorMessages)
  const actions = useNexusActions()
  const active = useNexusSnapshot((snapshot) => snapshot.active.size)
  const paused = useNexusSnapshot((snapshot) => snapshot.paused.size)
  const done = useNexusSnapshot((snapshot) => snapshot.completedTargets.size)
  const counts: Record<CartTab, number> = { active, paused, done }
  return (
    <div id="cartTabBar" className="cart-tab-bar">
      {CART_TABS.map((key) => (
        <button
          key={key}
          type="button"
          className={`cart-tab-btn ${current === key ? 'active' : ''}`}
          data-action="switchCartTab"
          data-tab={key}
          onClick={() => actions.switchCartTab(key)}
        >
          {t(TAB_DEFS[key].label)}
          <span className={`cart-tab-cnt ${TAB_DEFS[key].countClass}`}>{counts[key]}</span>
        </button>
      ))}
    </div>
  )
}

function CartEmpty({ tab }: { tab: CartTab }) {
  const t = useMessages(inspectorMessages)
  // The 선택 tab hints at 보류 while something is paused.
  const hasPaused = useNexusSnapshot((snapshot) => snapshot.paused.size > 0)
  const meta = TAB_META[tab]
  const sub = tab === 'active' && hasPaused ? 'emptyActiveHasPaused' : meta.emptySub
  return (
    <div className="cart-empty-msg">
      {t(meta.empty)}
      <br />
      <span className="cart-empty-sub">{t(sub)}</span>
    </div>
  )
}

interface CartRowProps {
  unit: Unit
  tab: CartTab
  qty: number
  actions: NexusActions
}

const CartRow = memo(function CartRow({ unit, tab, qty, actions }: CartRowProps) {
  const t = useMessages(inspectorMessages)
  const dt = useDataText()
  const oneTime = useNexusStore().catalog.isOneTime(unit)
  const active = tab === 'active'
  const paused = tab === 'paused'
  const meta = TAB_META[tab]
  const color = GRADE_COLORS[unit.grade]
  const remove = active ? 'removeActiveUnit' : paused ? 'removePausedUnit' : 'removeCompletedUnit'
  return (
    <div className={`cart-item${meta.rowClass}`} id={`${meta.idPrefix}-${unit.id}`}>
      <div className="cart-unit-info">
        <span className="cart-item-grade">
          <span className={`gtag grade-${unit.grade}`}>{dt(unit.grade)}</span>
        </span>
        <span className={`cart-item-name${!active && !paused ? ' done-name' : ''}`} style={color ? { color } : undefined}>
          {dt(unit.name)}
        </span>
      </div>
      {active && !oneTime ? <CartStepper uid={unit.id} qty={qty} /> : paused && oneTime ? null : <span className="ci-onetime">{`×${qty}`}</span>}
      {active ? (
        <button
          type="button"
          className="cart-item-pause-btn"
          data-action="pauseCartItem"
          data-uid={unit.id}
          aria-label={t('pauseRow')}
          title={t('pauseRow')}
          onClick={() => actions.pauseCartUnit(unit.id)}
        >
          <Glyph id="uiPauseGlyph" />
        </button>
      ) : (
        <button
          type="button"
          className="cart-done-restore-hint"
          data-action={paused ? 'restorePausedUnit' : 'restoreUnit'}
          data-uid={unit.id}
          aria-label={t('restoreRow')}
          title={t('restoreRow')}
          onClick={() => (paused ? actions.restorePausedUnit(unit.id) : actions.restoreUnit(unit.id))}
        >
          <Glyph id="dpsUiResetGlyph" />
        </button>
      )}
      <button
        type="button"
        className="cart-item-del"
        data-action={remove}
        data-uid={unit.id}
        aria-label={t('removeRow')}
        title={t('removeRow')}
        onClick={() =>
          active ? actions.discardActiveCartUnit(unit.id) : paused ? actions.discardPausedCartUnit(unit.id) : actions.discardCompletedCartUnit(unit.id)
        }
      >
        <Glyph id="uiTrashGlyph" />
      </button>
    </div>
  )
})

/** The 선택 row stepper: hold to repeat (pointer), one step per keyboard activation. */
function CartStepper({ uid, qty }: { uid: string; qty: number }) {
  const hold = useStepperHold()
  return (
    <div className="cart-item-stepper">
      <button
        type="button"
        data-action="smartChange"
        data-uid={uid}
        data-delta="-1"
        onPointerDown={(event) => hold.pointerDown(event, { uid, delta: -1 })}
        onClick={(event) => hold.click(event, { uid, delta: -1 })}
      >
        -
      </button>
      <span className="ci-val" id={`ci-val-${uid}`}>
        {qty}
      </span>
      <button
        type="button"
        data-action="smartChange"
        data-uid={uid}
        data-delta="1"
        onPointerDown={(event) => hold.pointerDown(event, { uid, delta: 1 })}
        onClick={(event) => hold.click(event, { uid, delta: 1 })}
      >
        +
      </button>
    </div>
  )
}
