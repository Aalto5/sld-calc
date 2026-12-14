/**
 * Which #tabContent panels hold cards, as legacy's lazy rendering left them (nexus/app.js
 * initAllTabContents, ensureUnitboardCategory, toggleFavorite):
 *
 * - a panel is rendered the first time it is shown (`data-rendered="1"`) and keeps its cards
 *   when hidden; panels never shown stay empty, without the attribute;
 * - a favorite toggle marks the favorites panel stale (`data-rendered=""`, even when it was
 *   never rendered); a stale panel keeps its old cards until it is shown again;
 * - a change of either paging media query marks every rendered panel stale.
 *
 * Category cards never change, so only their page size is recorded; the favorites panel also
 * records its cards and the category index of its empty state's button.
 */
import type { Unit } from '~/domain'
import { FAVORITES_COLLECTION } from '~/domain'

export const PAGE_SIZE = 6
export const MOBILE_PAGE_SIZE = 2

export interface PanelRecord {
  /** Legacy data-rendered. */
  readonly rendered: '1' | ''
  /** Cards per div.unitboard-page; 0 for a stale panel that was never rendered. */
  readonly pageSize: number
  /** Favorites panel: its cards, null when it was never rendered. */
  readonly favorites: readonly Unit[] | null
  /** Favorites panel: legacy _activeTabIdx at render time (the empty state's button). */
  readonly tabIdx: number
}

export interface PanelInputs {
  /** The shown panel: a category key or FAVORITES_COLLECTION. */
  readonly current: string
  /** The category index (legacy _activeTabIdx). */
  readonly tabIdx: number
  /** The visible favorites in display order; a new array whenever favorites change. */
  readonly favorites: readonly Unit[]
  readonly mobilePaging: boolean
  readonly tabletPaging: boolean
}

export interface PanelsState {
  readonly records: ReadonlyMap<string, PanelRecord>
  readonly inputs: PanelInputs | null
}

export const INITIAL_PANELS: PanelsState = { records: new Map(), inputs: null }

/** Legacy page sizes: categories 2 on phones else 6; favorites 2, or 6 on touch tablets. */
export function panelPageSize(key: string, inputs: PanelInputs): number {
  if (inputs.mobilePaging) return MOBILE_PAGE_SIZE
  if (key === FAVORITES_COLLECTION) return inputs.tabletPaging ? PAGE_SIZE : MOBILE_PAGE_SIZE
  return PAGE_SIZE
}

function sameInputs(a: PanelInputs, b: PanelInputs): boolean {
  return (
    a.current === b.current &&
    a.tabIdx === b.tabIdx &&
    a.favorites === b.favorites &&
    a.mobilePaging === b.mobilePaging &&
    a.tabletPaging === b.tabletPaging
  )
}

/** The records after the inputs changed; the same object when nothing changed. */
export function updatePanels(state: PanelsState, inputs: PanelInputs): PanelsState {
  if (state.inputs && sameInputs(state.inputs, inputs)) return state
  const prev = state.inputs
  const records = new Map(state.records)
  const stale = (record: PanelRecord): PanelRecord => (record.rendered === '' ? record : { ...record, rendered: '' })

  // Legacy refreshUnitboardPages: every panel with data-rendered becomes stale.
  if (prev && (prev.mobilePaging !== inputs.mobilePaging || prev.tabletPaging !== inputs.tabletPaging)) {
    for (const [key, record] of records) records.set(key, stale(record))
  }
  // Legacy toggleFavorite: the favorites panel becomes stale, rendered or not.
  if (prev && prev.favorites !== inputs.favorites) {
    const record = records.get(FAVORITES_COLLECTION)
    records.set(FAVORITES_COLLECTION, record ? stale(record) : { rendered: '', pageSize: 0, favorites: null, tabIdx: inputs.tabIdx })
  }
  // Legacy ensureUnitboardCategory for the shown panel.
  const current = records.get(inputs.current)
  if (!current || current.rendered !== '1') {
    const favorites = inputs.current === FAVORITES_COLLECTION
    records.set(inputs.current, {
      rendered: '1',
      pageSize: panelPageSize(inputs.current, inputs),
      favorites: favorites ? inputs.favorites : null,
      tabIdx: inputs.tabIdx,
    })
  }
  return { records, inputs }
}

/** Splits cards into legacy pages (buildPagerPages). */
export function toPages<T>(items: readonly T[], pageSize: number): T[][] {
  const pages: T[][] = []
  for (let i = 0; i < items.length; i += pageSize) pages.push(items.slice(i, i + pageSize))
  return pages
}
