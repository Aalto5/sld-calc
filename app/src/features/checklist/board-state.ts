/**
 * The checklist board as legacy keeps it between updates (nexus/checklist.js updateChecklist on
 * pre-built DOM), as a pure reducer the panel advances on every render:
 *
 * - An update (legacy updateChecklist after renderChecklist) runs exactly when legacy's would:
 *   while the checklist view is shown, once per change of the model's inputs, once on entering
 *   the view, and once per requestChecklistUpdate() (legacy switchLayout('checklist') while
 *   shown). Each update applies the collapse reducer once (domain/checklist.ts rules).
 * - Tracking changes go through trackChecklistCollapse (the snapshot legacy toggleHighlight
 *   takes), whether or not the view is shown.
 * - What legacy leaves in a card element between updates is kept per uid: the detail tab
 *   (data-detail-view), the recipe blocks of the last update that showed the card as a final
 *   goal / as another card (the other block keeps its old content, hidden by CSS), and the track
 *   button's pressed state from the last update that showed the button.
 * - A group 완료 whose confirmation ended without an update shows its bare description as title
 *   (legacy clearGroupCompleteConfirmation) until the next update.
 */
import {
  applyChecklistCollapse,
  createChecklistCollapse,
  toggleChecklistGroup,
  trackChecklistCollapse,
  type ChecklistCollapse,
  type ChecklistGroupId,
  type ChecklistModel,
  type ChecklistRecipe,
} from '~/domain/checklist'
import type { UnitId } from '~/domain/system'

export type DetailView = 'usage' | 'recipe'

/** What legacy keeps in one card element across updates, besides what each update rewrites. */
export interface CardMemory {
  /** data-detail-view, the tab the user picked (legacy switchChecklistDetail). */
  readonly detailView: DetailView
  /** div.d-goal-recipe-wrap content: the recipe of the last update that showed it as a final goal. */
  readonly goalRecipe: ChecklistRecipe | null
  /** div.d-recipe-wrap and span.d-recipe-meta content: the last update that showed it as another card. */
  readonly detailRecipe: ChecklistRecipe | null
  /** button.d-target-badge pressed (class, aria-pressed, label) as of the last update that showed it. */
  readonly trackPressed: boolean
}

export const DEFAULT_CARD_MEMORY: CardMemory = Object.freeze({ detailView: 'usage', goalRecipe: null, detailRecipe: null, trackPressed: false })

export interface ChecklistBoardState {
  /** The model of the last update, null until the checklist was first shown (legacy renders lazily). */
  readonly model: ChecklistModel | null
  /** Inputs of that model, compared by identity. */
  readonly deps: readonly unknown[] | null
  readonly inView: boolean
  readonly updateTick: number
  /** Number of updates so far. */
  readonly updates: number
  readonly tracked: UnitId | null
  readonly pendingLevel: number | null
  readonly collapse: ChecklistCollapse
  /** Levels whose 완료 title is the bare description (a confirmation ended since the last update). */
  readonly bareCompleteTitles: ReadonlySet<number>
  readonly cards: ReadonlyMap<UnitId, CardMemory>
  /** #checklist-empty-msg has its content: legacy writes it when empty and never clears it. */
  readonly emptyWritten: boolean
}

export interface BoardInputs {
  /** The checklist view is shown (legacy _currentViewMode === 'checklist'). */
  readonly inView: boolean
  /** The tracked uid (legacy _currentHighlight). */
  readonly tracked: UnitId | null
  /** Level whose 완료 shows the pending confirmation, or null. */
  readonly pendingLevel: number | null
  /** requestChecklistUpdate() counter. */
  readonly updateTick: number
  /** The model's inputs; any identity change is an update. */
  readonly deps: readonly unknown[]
  /** Builds the model for these inputs (only called for an update). */
  readonly build: () => ChecklistModel
}

const NO_LEVELS: ReadonlySet<number> = new Set()

export function createBoardState(): ChecklistBoardState {
  return {
    model: null,
    deps: null,
    inView: false,
    updateTick: 0,
    updates: 0,
    tracked: null,
    pendingLevel: null,
    collapse: createChecklistCollapse(),
    bareCompleteTitles: NO_LEVELS,
    cards: new Map(),
    emptyWritten: false,
  }
}

function sameDeps(a: readonly unknown[] | null, b: readonly unknown[]): boolean {
  return !!a && a.length === b.length && a.every((value, index) => Object.is(value, b[index]))
}

function rememberCards(cards: ReadonlyMap<UnitId, CardMemory>, model: ChecklistModel): ReadonlyMap<UnitId, CardMemory> {
  const next = new Map(cards)
  for (const slot of model.slots.values()) {
    const prev = next.get(slot.id) ?? DEFAULT_CARD_MEMORY
    next.set(slot.id, {
      detailView: prev.detailView,
      goalRecipe: slot.finalGoal ? slot.recipe : prev.goalRecipe,
      detailRecipe: slot.finalGoal ? prev.detailRecipe : slot.recipe,
      trackPressed: slot.track.shown ? slot.track.pressed : prev.trackPressed,
    })
  }
  return next
}

/** The board after this render's inputs: the same object when nothing changed. Pure. */
export function advanceBoard(state: ChecklistBoardState, inputs: BoardInputs): ChecklistBoardState {
  let next = state
  // Legacy toggleHighlight snapshots the collapse when tracking starts, before its update.
  if (inputs.tracked !== state.tracked) {
    next = { ...next, tracked: inputs.tracked, collapse: trackChecklistCollapse(next.collapse, state.tracked, inputs.tracked) }
  }
  // A confirmation that ended (timeout, other level, 복구, confirmed) leaves the bare description,
  // before the update a confirmed or restoring click causes.
  if (inputs.pendingLevel !== state.pendingLevel) {
    const bare = state.pendingLevel === null ? next.bareCompleteTitles : new Set([...next.bareCompleteTitles, state.pendingLevel])
    next = { ...next, pendingLevel: inputs.pendingLevel, bareCompleteTitles: bare }
  }
  const update =
    inputs.inView && (!state.inView || inputs.updateTick !== state.updateTick || !sameDeps(state.deps, inputs.deps))
  if (update) {
    const model = inputs.build()
    next = {
      ...next,
      model,
      deps: inputs.deps,
      updateTick: inputs.updateTick,
      updates: next.updates + 1,
      collapse: applyChecklistCollapse(next.collapse, model),
      bareCompleteTitles: NO_LEVELS,
      cards: rememberCards(next.cards, model),
      emptyWritten: next.emptyWritten || model.empty,
    }
  }
  if (inputs.inView !== state.inView) next = { ...next, inView: inputs.inView }
  return next
}

/** A group title click (legacy toggleGroup). */
export function toggleBoardGroup(state: ChecklistBoardState, id: ChecklistGroupId): ChecklistBoardState {
  return { ...state, collapse: toggleChecklistGroup(state.collapse, id) }
}

/** A detail tab click (legacy switchChecklistDetail; final goals keep their tab). */
export function selectDetailView(state: ChecklistBoardState, uid: UnitId, view: DetailView): ChecklistBoardState {
  if (state.model?.slots.get(uid)?.finalGoal) return state
  const prev = state.cards.get(uid) ?? DEFAULT_CARD_MEMORY
  if (prev.detailView === view) return state
  return { ...state, cards: new Map(state.cards).set(uid, { ...prev, detailView: view }) }
}
