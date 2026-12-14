/**
 * #unitboardTabs (legacy renderTabs / updateTabsUI): the favorites collection tab and one tab
 * per category, with the selected-unit badges. Each tab selects only its own numbers, so a
 * selection change re-renders just the tabs whose badge changes.
 */
import { useSelector } from '@tanstack/react-store'
import { memo, type KeyboardEvent } from 'react'
import { CATEGORY_TABS, FAVORITES_COLLECTION } from '~/domain'
import { useDataText } from '~/i18n/data-text'
import { useMessages } from '~/i18n/messages'
import { useNexusStore } from '~/state/nexus-store'
import { Glyph } from '~/ui/icons'
import { cx, selectCodexTab, showFavorites, useCodexUi } from './codex-state'
import { codexMessages } from './messages'

const TAB_KEYS = ['ArrowLeft', 'ArrowRight', 'Home', 'End']

/** ←/→ (wrapping), Home and End click and focus the target tab, as legacy did (no roving tabindex). */
function onTabKeyDown(event: KeyboardEvent<HTMLElement>): void {
  if (!TAB_KEYS.includes(event.key)) return
  const target = event.target as HTMLElement
  if (!target.matches('#unitboardTabs [role="tab"]')) return
  event.preventDefault()
  const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]'))
  const index = tabs.indexOf(target)
  const next =
    event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length
  tabs[next]!.click()
  tabs[next]!.focus({ preventScroll: true })
}

export function UnitboardTabs() {
  const t = useMessages(codexMessages)
  return (
    <div id="unitboardTabs" className="unitboard-tabs" role="tablist" aria-label={t('tabsLabel')} onKeyDown={onTabKeyDown}>
      <FavoritesTab />
      {CATEGORY_TABS.map((tab, index) => (
        <CategoryTab key={tab.key} index={index} />
      ))}
    </div>
  )
}

const FavoritesTab = memo(function FavoritesTab() {
  const store = useNexusStore()
  const ui = useCodexUi()
  const t = useMessages(codexMessages)
  const selected = useSelector(ui.view, (view) => view.collection === FAVORITES_COLLECTION)
  const count = useSelector(store.store, (state) => store.select.favoritesTab(state.snapshot, state.favorites).count)
  const hasActive = useSelector(store.store, (state) => store.select.favoritesTab(state.snapshot, state.favorites).hasActive)
  return (
    <button
      type="button"
      id="tab-btn-favorites"
      role="tab"
      aria-controls="cat-group-favorites"
      aria-selected={selected ? 'true' : 'false'}
      className={cx('tab-btn', 'collection-tab', selected && 'active', hasActive && 'has-active')}
      data-action="showUnitCollection"
      data-collection="favorites"
      onClick={() => showFavorites(ui)}
    >
      <Glyph id="uiStarGlyph" />
      <span>{t('favorites')}</span>
      <span id="favoritesCount" className="collection-count">
        {String(count)}
      </span>
    </button>
  )
})

const CategoryTab = memo(function CategoryTab({ index }: { index: number }) {
  const store = useNexusStore()
  const ui = useCodexUi()
  const t = useMessages(codexMessages)
  const dt = useDataText()
  const tab = CATEGORY_TABS[index]!
  const selected = useSelector(ui.view, (view) => view.collection === null && view.index === index)
  const count = useSelector(store.store, (state) => store.select.categoryCounts(state.snapshot).get(tab.key) || 0)
  const name = dt(tab.name)
  return (
    <button
      type="button"
      id={`tab-btn-${index}`}
      role="tab"
      aria-controls={`cat-group-${tab.key}`}
      aria-selected={selected ? 'true' : 'false'}
      className={cx('tab-btn', selected && 'active')}
      data-action="selectTab"
      data-tab-idx={index}
      aria-label={count ? t('categoryTabSelected', { category: name, n: count }) : name}
      onClick={() => selectCodexTab(ui, index)}
    >
      <span>{name}</span>
      <span id={`categoryCount-${index}`} className="collection-count category-count" hidden={count === 0}>
        {String(count)}
      </span>
    </button>
  )
})
