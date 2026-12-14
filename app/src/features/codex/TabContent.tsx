/**
 * #tabContent: one div.cat-group panel per collection, rendered lazily as legacy did (see
 * ./panels), the pager pages, the favorites empty state, and the touch swipe that moves to
 * the previous / next category (legacy responsive.js bindSwipeEvents).
 */
import { useSelector } from '@tanstack/react-store'
import { memo, useEffect, useRef, useState, type RefObject } from 'react'
import { CATEGORY_TABS, FAVORITES_COLLECTION, type Unit } from '~/domain'
import { useMessages } from '~/i18n/messages'
import { useUnitboardItems } from '~/state/nexus-store'
import { cx, selectCodexTab, useCodexUi, viewKey, type CodexUi } from './codex-state'
import { codexMessages } from './messages'
import { INITIAL_PANELS, toPages, updatePanels, type PanelRecord, type PanelsState } from './panels'
import { UNITBOARD_MOBILE_PAGING_QUERY, UNITBOARD_TABLET_PAGING_QUERY, useMediaQuery } from './use-media-query'
import { UnitCard, type CardPrefix } from './UnitCard'

export function TabContent() {
  const ui = useCodexUi()
  const current = useSelector(ui.view, viewKey)
  const tabIdx = useSelector(ui.view, (view) => view.index)
  const favorites = useUnitboardItems(FAVORITES_COLLECTION)
  const mobilePaging = useMediaQuery(UNITBOARD_MOBILE_PAGING_QUERY)
  const tabletPaging = useMediaQuery(UNITBOARD_TABLET_PAGING_QUERY)
  const content = useRef<HTMLDivElement>(null)

  // Derived from the previous render (React's "adjust state while rendering" pattern), so a
  // panel is filled in the same commit that shows it.
  const [stored, setStored] = useState<PanelsState>(INITIAL_PANELS)
  const panels = updatePanels(stored, { current, tabIdx, favorites, mobilePaging, tabletPaging })
  if (panels !== stored) setStored(panels)

  useSwipe(content, ui)

  return (
    <div id="tabContent" className="panel-body panel-unitboard-body" ref={content}>
      <Panel panelKey={FAVORITES_COLLECTION} labelledBy="tab-btn-favorites" visible={current === FAVORITES_COLLECTION} record={panels.records.get(FAVORITES_COLLECTION)} />
      {CATEGORY_TABS.map((tab, index) => (
        <Panel
          key={tab.key}
          panelKey={tab.key}
          labelledBy={`tab-btn-${index}`}
          visible={current === tab.key}
          record={panels.records.get(tab.key)}
        />
      ))}
    </div>
  )
}

interface PanelProps {
  readonly panelKey: string
  readonly labelledBy: string
  readonly visible: boolean
  readonly record: PanelRecord | undefined
}

const Panel = memo(function Panel({ panelKey, labelledBy, visible, record }: PanelProps) {
  const favorites = panelKey === FAVORITES_COLLECTION
  return (
    <div
      id={`cat-group-${panelKey}`}
      className={cx('cat-group', visible && 'is-visible')}
      role="tabpanel"
      aria-labelledby={labelledBy}
      data-rendered={record?.rendered}
    >
      {record && record.pageSize > 0 &&
        (favorites ? (
          <FavoritesBody items={record.favorites ?? []} pageSize={record.pageSize} tabIdx={record.tabIdx} />
        ) : (
          <CategoryBody category={panelKey} pageSize={record.pageSize} />
        ))}
    </div>
  )
})

function CategoryBody({ category, pageSize }: { category: string; pageSize: number }) {
  const items = useUnitboardItems(category)
  const t = useMessages(codexMessages)
  return (
    <div className="unitboard-category-grid">
      {items.length ? <Pages items={items} pageSize={pageSize} prefix="" /> : <div className="unitboard-empty-msg">{t('categoryEmpty')}</div>}
    </div>
  )
}

function FavoritesBody({ items, pageSize, tabIdx }: { items: readonly Unit[]; pageSize: number; tabIdx: number }) {
  const ui = useCodexUi()
  const t = useMessages(codexMessages)
  if (!items.length) {
    return (
      <div className="collection-empty">
        <span aria-hidden="true">☆</span>
        <h3>{t('favoritesEmptyTitle')}</h3>
        <p>
          {t('favoritesEmptyLine1')}
          <br />
          {t('favoritesEmptyLine2')}
        </p>
        <button type="button" className="ctrl-btn" data-action="selectTab" data-tab-idx={tabIdx} onClick={() => selectCodexTab(ui, tabIdx)}>
          {t('favoritesEmptyBrowse')}
        </button>
      </div>
    )
  }
  return (
    <div className="unitboard-fav-grid">
      <Pages items={items} pageSize={pageSize} prefix="fav-" />
    </div>
  )
}

function Pages({ items, pageSize, prefix }: { items: readonly Unit[]; pageSize: number; prefix: CardPrefix }) {
  return (
    <>
      {toPages(items, pageSize).map((page, index) => (
        <div className="unitboard-page" key={index}>
          {page.map((unit) => (
            <UnitCard unit={unit} prefix={prefix} key={unit.id} />
          ))}
        </div>
      ))}
    </>
  )
}

// ── Swipe (legacy responsive.js 34–80) ─────────────────────────────────────────────────

const SWIPE_MIN_DX = 70
const SWIPE_MAX_DY = 50
const SWIPE_LOCK_MS = 300

interface PagerStart {
  readonly el: Element
  readonly type: 'favorite' | 'category'
  readonly scrollLeft: number
}

function getSwipePager(target: EventTarget | null): PagerStart | null {
  const element = target instanceof Element ? target : null
  const favorite = element?.closest('.unitboard-fav-grid')
  if (favorite) return { el: favorite, type: 'favorite', scrollLeft: favorite.scrollLeft }
  const category = element?.closest('.unitboard-category-grid')
  return category ? { el: category, type: 'category', scrollLeft: category.scrollLeft } : null
}

/** The pager the swipe started in can still scroll that way, so the swipe is its own. */
function canPagerMove(pager: PagerStart, dX: number): boolean {
  const max = Math.max(0, pager.el.scrollWidth - pager.el.clientWidth)
  if (max <= 2) return false
  const start = Math.max(0, Math.min(pager.scrollLeft, max))
  if (dX < 0) return start < max - 2
  if (dX > 0) return start > 2
  return false
}

/**
 * A horizontal swipe on #tabContent (|dx| > 70 px, |dy| < 50 px) selects the previous or
 * next category; ignored in favorites, in the favorites pager, or while the category pager
 * can still scroll that way; one swipe per 300 ms.
 */
function useSwipe(target: RefObject<HTMLDivElement | null>, ui: CodexUi): void {
  useEffect(() => {
    const area = target.current
    if (!area) return
    let startX = 0
    let startY = 0
    let pager: PagerStart | null = null
    let swiping = false
    let lock: ReturnType<typeof setTimeout> | null = null
    const onStart = (event: TouchEvent) => {
      const touch = event.changedTouches[0]
      if (!touch) return
      startX = touch.screenX
      startY = touch.screenY
      pager = getSwipePager(event.target)
    }
    const onEnd = (event: TouchEvent) => {
      const view = ui.view.get()
      const touch = event.changedTouches[0]
      if (swiping || view.collection || !touch) return
      const dX = touch.screenX - startX
      const dY = touch.screenY - startY
      if (Math.abs(dX) > SWIPE_MIN_DX && Math.abs(dY) < SWIPE_MAX_DY) {
        const started = pager
        pager = null
        if (started?.type === 'favorite') return
        if (started?.type === 'category' && canPagerMove(started, dX)) return
        swiping = true
        if (dX > 0 && view.index > 0) selectCodexTab(ui, view.index - 1)
        else if (dX < 0 && view.index < CATEGORY_TABS.length - 1) selectCodexTab(ui, view.index + 1)
        if (lock) clearTimeout(lock)
        lock = setTimeout(() => {
          swiping = false
        }, SWIPE_LOCK_MS)
      }
      pager = null
    }
    area.addEventListener('touchstart', onStart, { passive: true })
    area.addEventListener('touchend', onEnd, { passive: true })
    return () => {
      area.removeEventListener('touchstart', onStart)
      area.removeEventListener('touchend', onEnd)
      if (lock) clearTimeout(lock)
    }
  }, [target, ui])
}
