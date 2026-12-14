/**
 * The checklist as a pure model: everything legacy updateChecklist / processSlot /
 * renderChecklist (nexus/checklist.js §02–§05) and updateBoardPanel, updateEmptyMsg,
 * updateHideCompletedBtn and updateBoardHeader (nexus/app.js) write into the DOM, computed
 * from the published state. The UI renders it into the legacy markup (classes, ids, order)
 * and reuses the legacy CSS.
 *
 * Strings stay the legacy Korean texts. Wherever legacy wrote separate text nodes, the model
 * keeps the pieces separate (numbers as numbers), so the UI can translate data text
 * (useDataText) and UI labels (message catalogs) node by node.
 *
 * UI state that is not here: which detail tab a card shows (legacy data-detail-view, kept per
 * card across updates), the group collapse (see ChecklistCollapse below), the 300 ms complete
 * lock, the 4 s group-complete confirmation and the scroll position.
 */
import type { Catalog, Unit } from './catalog'
import { parseRecipePart, splitRecipe } from './catalog'
import { buildUnitEssenceView, type UnitEssenceView } from './essence'
import {
  getCompletedRecipeReadyQty,
  getGroupActionCounts,
  getGroupCompleteLabel,
  getGroupRestoreLabel,
} from './progress'
import { getDependencies, getReasonTagClass, type BoardRequirements, type Reason } from './requirements'
import type { NexusContext, NexusSnapshot } from './state'
import {
  AUTO_COST_SLOT_SET,
  CONDITION_ONLY_RECIPE_IDS,
  GRADE_COLORS,
  GROUP_DEFS,
  IGNORE_PARSE_RECIPES,
  POLICY,
  clean,
  getGradeIndex,
  type GroupDef,
  type UnitId,
} from './system'

export type ChecklistGroupId = GroupDef['id']
export type ChecklistGridId = GroupDef['pid']

/** Legacy CHECKLIST_MOBILE_PAGING: while it matches, pages hold 2 cards instead of 6. */
export const CHECKLIST_MOBILE_PAGING_QUERY =
  '(max-width:767px), (min-width:768px) and (max-width:950px) and (max-height:520px) and (orientation:landscape)'
export const CHECKLIST_PAGE_SIZE = 6
export const CHECKLIST_MOBILE_PAGE_SIZE = 2

/** Fixed legacy UI texts of the checklist (Korean source; translate through message catalogs). */
export const CHECKLIST_TEXT = {
  empty: '유닛도감에서 유닛을 선택하세요',
  track: '조합 추적',
  untrack: '추적 해제',
  materialReady: '완료 준비됨',
  usageTab: '상위조합',
  recipeTab: '조합법',
  /** Title of every usage tag. */
  usageTagTitle: '상위조합 추적',
  /** CSS content of an empty usage panel (checklist.css). */
  noUsage: '상위조합 없음',
  conditionLabel: '조합 조건',
  qtyUnit: '개',
  complete: '완료',
  completeDone: '완료됨',
  toolBadge: '[도구]',
  specialCondition: '특수조건',
  noRecipe: '정보 없음',
  /** The default (checklist rows) grade badge of a part whose unit is unknown. */
  unknownGrade: '재료',
  trackingLabel: '추적 중',
  trackingHint: 'Esc 또는 빈 공간 클릭으로 추적 해제',
  hideCompleted: '완료 숨기기',
  /** The group 완료 button between its two clicks (the UI keeps that 4 s state). */
  groupCompletePendingLabel: '완료 확인',
  groupCompletePendingTitle: '한 번 더 누르면 해당 단계와 모든 하위 재료를 일괄 완료합니다 (4초 내)',
} as const

// ── Recipe rows (legacy formatRecipe) ────────────────────────────────────────────────────

/** Legacy formatConditionText: comma-separated conditions joined with ' · '. */
export function formatConditionText(raw: string | null | undefined): string {
  return String(raw || '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .join(' · ')
}

export type RecipeCondition = { readonly kind: 'special' } | { readonly kind: 'text'; readonly text: string }

/** One `Name(cond)[qty]` part of a recipe. */
export interface RecipePartRow {
  readonly kind: 'part'
  /** clean(name). */
  readonly id: UnitId
  /** The name as written in the recipe (trimmed), the text legacy shows. */
  readonly name: string
  /** Grade of the unit, '' when the id is not a unit. */
  readonly grade: string
  /** 'tag-grade-<grade>' or 'tag-reason-default'. */
  readonly tagClass: string
  /** Inline `color` of the badge modes: the grade color, 'var(--text)' for unknown units. */
  readonly color: string
  /** A tool of the recipe's unit: badge [도구], qty 1 whatever `multi`. */
  readonly tool: boolean
  /** 특수조건 badge, the formatted condition, or none. */
  readonly cond: RecipeCondition | null
  /** Recipe qty × multi (1 for tools). */
  readonly qty: number
  /**
   * Non-null for the stacked row legacy draws for 데하카고치 and 데하카의오른팔 parts with a
   * condition (renderStackedRecipeRow, in every mode): the rewritten condition lines.
   */
  readonly stacked: readonly string[] | null
}

/** A part that does not parse: legacy inserts its raw text in div.recipe-token-muted. */
export interface RecipeMutedRow {
  readonly kind: 'muted'
  readonly text: string
}

export type RecipeRow = RecipePartRow | RecipeMutedRow

/**
 * What legacy formatRecipe(unit, multi, useChecklistRows) renders, for every mode:
 * - `empty`: div.recipe-empty-msg '정보 없음'.
 * - `rows`: div.recipe-vertical with one element per row, then, when special conditions were
 *   found, div.tsc-wrap > div.tsc-item{html} (raw config HTML; the 특수조건 config is absent
 *   today, so it is always empty).
 *
 * Part markup per mode (stacked rows ignore the mode):
 * - checklist rows: div.d-recipe-row.{tagClass} > span.d-reason-grade{grade || '재료'} +
 *   span.d-reason-main{name, span.tool-badge, cond badge} + span.d-reason-qty '×{qty}'.
 * - badges (unit cards, final-goal block): div.recipe-badge.{tagClass}[style=color:{color}] >
 *   [span.d-reason-grade{grade} only when grade] + span.recipe-badge-name{name} +
 *   [span.tool-badge] + span.badge-qty-wrap > [cond badge] + span.badge-qty '×{qty}'.
 * - stacked: div.recipe-badge.recipe-badge-stacked.{tagClass}[style=color:{color}] >
 *   span.recipe-badge-identity > [span.d-reason-grade{grade}] + span.recipe-badge-name{name};
 *   div.recipe-badge-main > div.recipe-badge-conditions > span.badge-cond{line}* +
 *   span.badge-qty '×{qty}'.
 * Cond badge: span.badge-special-cond '특수조건' or span.badge-cond{text}.
 */
export type RecipeRows =
  | { readonly kind: 'empty' }
  | {
      readonly kind: 'rows'
      readonly rows: readonly RecipeRow[]
      readonly specialConditions: readonly { readonly id: UnitId; readonly html: string }[]
    }

const EMPTY_RECIPE: RecipeRows = Object.freeze({ kind: 'empty' })

/** Condition lines of a stacked row (legacy rewrites a few spellings for line breaking). */
function stackedConditionLines(raw: string): string[] {
  return raw
    .split(',')
    .map((text) =>
      text
        .trim()
        .replace(/^100R↓저그업20$/, '100R 이하 저그업 20')
        .replace(/↓(?=\S)/g, '↓ ')
        .replace(/([가-힣])(?=\d)/g, '$1 '),
    )
    .map((text) => text.trim())
    .filter(Boolean)
}

/**
 * The recipe of `unit` for `multi` crafts as rows (legacy formatRecipe; the mode only changes
 * markup, see RecipeRows). Parses `unit.recipe` itself, as legacy does, so condition-only
 * recipes (데하카의오른팔) still show their part.
 */
export function buildRecipeRows(cat: Catalog, unit: Unit, multi: number = 1): RecipeRows {
  if (!unit.recipe || IGNORE_PARSE_RECIPES.includes(unit.recipe)) return EMPTY_RECIPE
  const specialIds: UnitId[] = []
  const stackedUnit = unit.id === '데하카고치' || CONDITION_ONLY_RECIPE_IDS.has(unit.id)
  const rows = splitRecipe(unit.recipe).map((part): RecipeRow => {
    const m = parseRecipePart(part)
    if (!m) return { kind: 'muted', text: part }
    const rawName = m[1] ?? ''
    const name = rawName.trim()
    const id = clean(name)
    const child = cat.get(id)
    const special = !!cat.specialConditions[id]
    if (special && !specialIds.includes(id)) specialIds.push(id)
    const cond: RecipeCondition | null = special ? { kind: 'special' } : m[2] ? { kind: 'text', text: formatConditionText(m[2]) } : null
    const tool = cat.isTool(unit.id, id)
    const grade = child?.grade || ''
    return {
      kind: 'part',
      id,
      name,
      grade,
      tagClass: getReasonTagClass(grade),
      // Legacy interpolates SYSTEM_CONFIG.grades.colors[grade]; every unit grade has a color.
      color: child ? (GRADE_COLORS[child.grade] ?? '') : 'var(--text)',
      tool,
      cond,
      qty: tool ? 1 : (m[3] ? parseInt(m[3], 10) : 1) * multi,
      stacked: stackedUnit && m[2] && !special ? stackedConditionLines(m[2]) : null,
    }
  })
  return {
    kind: 'rows',
    rows,
    specialConditions: specialIds.map((id) => ({ id, html: cat.specialConditions[id] ?? '' })),
  }
}

// ── Card notes ───────────────────────────────────────────────────────────────────────────

/**
 * A note line of a unit card or checklist slot (legacy getUnitCardNotesHtml:
 * div.uc-notes > div.uc-note > span{text}, after the name line).
 */
export type UnitCardNote =
  | {
      /** Restricted units: '{parents} 조합에 자동 포함 · 직접 선택 불가'. */
      readonly kind: 'autoIncluded'
      /** Names of the units whose recipe lists it, in data order (empty: '상위 유닛'). */
      readonly parentNames: readonly string[]
      readonly text: string
    }
  | { readonly kind: 'info'; readonly text: string }

const notesCaches = new WeakMap<Catalog, Map<UnitId, readonly UnitCardNote[]>>()

/** The notes of a unit card (legacy getUnitCardNotesHtml): restricted note, then 유닛정보. Memoized. */
export function getUnitCardNotes(cat: Catalog, id: UnitId): readonly UnitCardNote[] {
  let cache = notesCaches.get(cat)
  if (!cache) notesCaches.set(cat, (cache = new Map()))
  const hit = cache.get(id)
  if (hit) return hit
  const notes: UnitCardNote[] = []
  if (cat.isRestricted(id)) {
    const parentNames = cat.unitList.filter((parent) => parent.parsedRecipe.some((part) => part.id === id)).map((parent) => parent.name)
    const label = parentNames.length ? parentNames.join('·') : '상위 유닛'
    notes.push({ kind: 'autoIncluded', parentNames, text: `${label} 조합에 자동 포함 · 직접 선택 불가` })
  }
  for (const text of cat.unitNotes.get(id) ?? []) notes.push({ kind: 'info', text })
  const frozen = Object.freeze(notes)
  cache.set(id, frozen)
  return frozen
}

// ── Model types ──────────────────────────────────────────────────────────────────────────

export interface ChecklistOptions {
  /** The tracked uid (legacy _currentHighlight), or null. */
  readonly tracked?: UnitId | null
  /** CHECKLIST_PAGE_SIZE, or CHECKLIST_MOBILE_PAGE_SIZE while CHECKLIST_MOBILE_PAGING_QUERY matches. */
  readonly pageSize?: number
}

/**
 * One entry of the 상위조합 tab: button.d-reason-tag.{tagClass}.is-split-reason
 * [title='상위조합 추적'][data-action=toggleHighlight][data-uid={parentUid}] >
 * span.d-reason-grade{grade} + span.d-reason-main{parentName[ + ' ' + span.tool-badge]} +
 * span.d-reason-qty '×{qty}' + span.d-reason-arrow '↗'.
 */
export interface ChecklistUsageEntry {
  /** Reason key: 'MAT_<parent>' or 'TOOL_<parent>'. */
  readonly key: string
  readonly parentUid: UnitId
  /** Parent unit name (the uid when unknown). */
  readonly parentName: string
  /** Parent grade ('' when unknown), its rank (sort key) and tag class. */
  readonly grade: string
  readonly gradeRank: number
  readonly tagClass: string
  readonly tool: boolean
  /** 1: the parent is a selected target; 2: deeper. */
  readonly depth: 1 | 2
  /** Parent need × qty per craft (1 for tools), less the card's own progress, smallest first. */
  readonly qty: number
}

/** div.d-condition-row > span.d-cond-text{text} + span.d-cond-qty '×{qty}'. */
export interface ChecklistConditionRow {
  /** formatConditionText of the recipe condition. */
  readonly text: string
  /** Σ usage quantities with that condition. */
  readonly qty: number
}

/**
 * The 조합법 tab meta (span.d-detail-meta.d-recipe-meta, shown by CSS on the recipe tab):
 * 'base' '{multi}개 기준'; one-time or capped units 'limit' '{cap}개 제한' when multi equals
 * the cap, else 'baseLimit' '{multi}개 기준 · 최대 {cap}개 제한'.
 */
export interface ChecklistRecipeMeta {
  readonly kind: 'base' | 'limit' | 'baseLimit'
  readonly multi: number
  readonly cap: number
  readonly text: string
}

export interface ChecklistRecipe {
  /** Crafts the recipe is shown for: 1 for one-time units, else max(1, selected ? base need ‖ qty : need). */
  readonly multi: number
  /** Non-goal cards: the 조합법 tab meta. */
  readonly meta: ChecklistRecipeMeta
  /** Final goals: span.d-recipe-count '{multi}개 기준' in the block's 조합 조건 label. */
  readonly countText: string
  /**
   * Rows for `multi`. Non-goal cards render them in checklist-row mode inside
   * div.d-recipe-wrap > div.d-recipe-content; final goals in badge mode inside
   * div.d-goal-recipe-wrap > div.uc-recipe-area after span.recipe-label('조합 조건' +
   * span.d-recipe-count).
   */
  readonly rows: RecipeRows
}

/** The 조합 추적 button (button.d-target-badge). */
export interface ChecklistTrackButton {
  /** Only target and direct-material cards (legacy sets `hidden` otherwise). */
  readonly shown: boolean
  /** This card is the tracked unit: .is-tracking, aria-pressed=true, label '추적 해제'. */
  readonly pressed: boolean
  readonly label: string
}

/**
 * div#craft-wrap-{id}.craft-wrap: div.craft-wrap-left > span.req-text{needed} +
 * span.req-label '개'; div.craft-wrap-right > [the two batch buttons] + button.btn-complete
 * '완료' (glyph #uiCheckGlyph), or span.complete-done-label '완료됨' once done.
 */
export interface ChecklistCraft {
  /** Crafts left (0 when done). */
  readonly needed: number
  readonly done: boolean
  /**
   * button.pc-btn[data-action=addComplete][data-batch=1|10] '+1개' / '+10개' (span.batch-plus
   * '+'); null on final goals and done cards. +1 is disabled at need 1, +10 below 10.
   */
  readonly batch: { readonly oneDisabled: boolean; readonly tenDisabled: boolean } | null
}

export type ChecklistSlotKind = 'target' | 'mergedTarget' | 'completedTarget' | 'material'

/** One card (div.checklist-slot#d-slot-wrap-{id}[data-uid]). */
export interface ChecklistSlot {
  readonly id: UnitId
  readonly name: string
  readonly grade: string
  /** span.badge-special-cond '특수조건' after the name (특수조건 config; never today). */
  readonly specialCondition: boolean
  /**
   * target: selected and not an ingredient of another selected unit; mergedTarget: selected
   * and an ingredient of another; completedTarget: in 완료; material: anything else.
   */
  readonly kind: ChecklistSlotKind
  readonly grid: ChecklistGridId
  /** Restore level: 5 target, 4 direct, 3 hidden, 2 basic. */
  readonly level: number
  /** Hidden-grade sort level (3 at depth ≤ 2, 2 deeper, 1 for other grades). */
  readonly nativeLevel: number
  /** Crafts left; 0 gives .is-completed, otherwise .has-target. */
  readonly needed: number
  /** .is-completed (needed 0); .has-target is its negation. */
  readonly completed: boolean
  /** .is-final-goal (target grid): tabs hidden, the goal recipe block and essence shown. */
  readonly finalGoal: boolean
  /** .is-direct-material (직속 재료 grid). */
  readonly directMaterial: boolean
  /** .is-material-ready and span.d-material-ready '✦ 완료 준비됨' shown. */
  readonly materialReady: boolean
  /** Inline display:none and no .is-visible (outside the tracked tree, or a hidden completed card). */
  readonly hidden: boolean
  /** .highlighted-tree: tracking is on and the card is in the tracked unit's tree. */
  readonly highlighted: boolean
  readonly track: ChecklistTrackButton
  /** div#d-reason-{id}.d-reason-wrap content, in display order (empty: CSS shows '상위조합 없음'). */
  readonly usage: readonly ChecklistUsageEntry[]
  /**
   * div#d-cond-{id}.d-cond-inline: display flex with span.recipe-label '조합 조건' then the
   * rows, or display none when empty. Rows keep their first-seen order.
   */
  readonly conditions: readonly ChecklistConditionRow[]
  readonly recipe: ChecklistRecipe
  /** div.uc-notes after the name line (every card). */
  readonly notes: readonly UnitCardNote[]
  /**
   * Final goals only: the essence chips (div.uc-essence-summary). Legacy renders them on every
   * card and hides them with CSS outside the final-goal grid.
   */
  readonly essence: UnitEssenceView | null
  readonly craft: ChecklistCraft
}

/** A group header button (button.btn-text-link[data-action=completeGroup|resetGroup][data-level]). */
export interface ChecklistGroupButton {
  /** getGroupActionCounts: units left to complete / ids to restore. */
  readonly count: number
  readonly disabled: boolean
  /** span.group-complete-label '최종 완료' / the restore span '최종 복구'. */
  readonly label: string
  /** Level description (the title's first part). */
  readonly description: string
  /** '완료 대상 {n}종' / '완료할 항목 없음', '복구 대상 {n}종' / '복구할 항목 없음'. */
  readonly status: string
  /** `${description} · ${status}`. While the 완료 confirmation is pending legacy keeps its pending title. */
  readonly title: string
}

/** How an update forces a group's collapse (legacy updateChecklistGroupVisibility). */
export type GroupCollapseOverride = 'open' | 'collapsed' | null

export interface ChecklistGroup {
  readonly id: ChecklistGroupId
  readonly pid: ChecklistGridId
  readonly title: string
  readonly level: number
  readonly alwaysOpen: boolean
  /** div.checklist-group display block (else none): it has visible cards. */
  readonly shown: boolean
  /** Visible (non-hidden) cards exist. */
  readonly hasVisible: boolean
  /**
   * 'open' while tracking or for alwaysOpen groups with visible cards; 'collapsed' for an
   * empty group outside tracking; null leaves the user's collapse. Apply it with
   * applyChecklistCollapse, once per update.
   */
  readonly collapseOverride: GroupCollapseOverride
  /**
   * span#grp-count-{pid}.grp-count-badge '{done} / {total}' ('' when total is 0): over every
   * card of the 최종 목표 grid when not tracking, otherwise over visible cards only.
   */
  readonly count: { readonly done: number; readonly total: number; readonly text: string }
  readonly complete: ChecklistGroupButton
  readonly restore: ChecklistGroupButton
  /** Cards in display order. */
  readonly slots: readonly ChecklistSlot[]
  /** div.checklist-page children of the grid, `pageSize` cards each. */
  readonly pages: readonly (readonly ChecklistSlot[])[]
  /**
   * While tracking, hidden cards are kept out of the pages: legacy places them (display none)
   * as direct grid children before the pages. Outside tracking hidden cards stay in their pages.
   */
  readonly unpaged: readonly ChecklistSlot[]
}

export interface ChecklistModel {
  /** Legacy _unitRestoreLevels (insertion order = processing order); feed it to the group ops. */
  readonly restoreLevels: ReadonlyMap<UnitId, number>
  /**
   * Legacy _unitNativeLevels for this update (only sorts the 히든 재료 grid). Legacy never
   * clears that map, but only entries set in the same update are read.
   */
  readonly nativeLevels: ReadonlyMap<UnitId, number>
  readonly tracked: UnitId | null
  /** #checklistContent.highlight-mode. */
  readonly highlightMode: boolean
  /** #checklist-empty-msg shown (no selection and no completed target): CHECKLIST_TEXT.empty. */
  readonly empty: boolean
  /** #checklistTrackingStatus shown with #checklistTrackingName = name (the uid if unknown). */
  readonly trackingBanner: { readonly uid: UnitId; readonly name: string } | null
  /** #btnHideCompleted: aria-pressed and .hide-completed-active, state 'ON'/'OFF', title. */
  readonly hideCompleted: { readonly active: boolean; readonly state: 'ON' | 'OFF'; readonly title: string }
  /** The four groups in GROUP_DEFS order. */
  readonly groups: readonly ChecklistGroup[]
  /** Every card on the board by id. */
  readonly slots: ReadonlyMap<UnitId, ChecklistSlot>
}

// ── Model ────────────────────────────────────────────────────────────────────────────────

const RESTORE_LEVEL_BY_GRID: Readonly<Record<ChecklistGridId, number>> = {
  'grid-basic-hidden': 2,
  'grid-upper-hidden': 3,
  'grid-special': 4,
  'grid-target': 5,
}
const BASIC_CHECKLIST_GRADES: ReadonlySet<string> = new Set(['레어', '에픽', '유니크', '헬', '레전드'])
const HIDDEN_GROUP_MIN_GRADE_INDEX = getGradeIndex(POLICY.hiddenGroupMinGrade || '히든')
const EXCLUDED_GRID_IDS: ReadonlySet<ChecklistGridId> = new Set(
  POLICY.hideCompletedExcludeGroups.flatMap((title) => GROUP_DEFS.filter((group) => group.title === title).map((group) => group.pid)),
)
const MAX_DEPTH = 30

const slotIdCaches = new WeakMap<Catalog, ReadonlySet<UnitId>>()

/** Units that have a card: grade ≥ 레어, auto-cost slots excluded (legacy renderChecklist pool). */
export function getChecklistSlotIds(cat: Catalog): ReadonlySet<UnitId> {
  let ids = slotIdCaches.get(cat)
  if (!ids) {
    const minGradeIndex = getGradeIndex(POLICY.minGradeForChecklist)
    ids = new Set(cat.unitList.filter((unit) => getGradeIndex(unit.grade) >= minGradeIndex && !AUTO_COST_SLOT_SET.has(unit.id)).map((unit) => unit.id))
    slotIdCaches.set(cat, ids)
  }
  return ids
}

/** Legacy getChecklistDepths: BFS levels over recipe, tool and auto-cost links from the non-merged targets. */
function getChecklistDepths(cat: Catalog, active: ReadonlyMap<UnitId, number>, mergedSlots: ReadonlySet<UnitId>): Map<UnitId, number> {
  const depths = new Map<UnitId, number>()
  let queue: UnitId[] = []
  active.forEach((_, uid) => {
    if (!mergedSlots.has(uid)) {
      depths.set(uid, 0)
      queue.push(uid)
    }
  })
  if (queue.length === 0) {
    active.forEach((_, uid) => {
      depths.set(uid, 0)
      queue.push(uid)
    })
  }
  const reach = (id: UnitId, depth: number, next: UnitId[]) => {
    if (id && !depths.has(id)) {
      depths.set(id, depth)
      next.push(id)
    }
  }
  for (let depth = 1; queue.length > 0 && depth <= MAX_DEPTH; depth++) {
    const next: UnitId[] = []
    for (const uid of queue) {
      const unit = cat.get(uid)
      if (!unit) continue
      unit.parsedRecipe.forEach((part) => reach(part.id, depth, next))
      cat.getToolNeed(uid).forEach((toolId) => reach(toolId, depth, next))
      unit.parsedCost.forEach((part) => {
        if (AUTO_COST_SLOT_SET.has(part.key)) reach(part.key, depth, next)
      })
    }
    queue = next
  }
  return depths
}

interface ReasonDisplayEntry {
  readonly key: string
  readonly reason: Reason
  readonly index: number
  readonly qty: number
}
type ParentDisplayEntry = ReasonDisplayEntry & { readonly reason: Exclude<Reason, { kind: 'target' }> }

/**
 * Legacy getChecklistReasonDisplayEntries: each entry's quantity is the parent's need × qty
 * per craft (1 for tools); the card's own progress is subtracted from the smallest entries
 * first; entries that reach 0 are dropped (depth-0 TARGET entries are kept at 0).
 */
function getReasonDisplayEntries(
  reasons: ReadonlyMap<string, Reason>,
  reqMap: ReadonlyMap<UnitId, number>,
  completedQty: number,
): ReasonDisplayEntry[] {
  const entries = [...reasons].map(([key, reason], index) => {
    let baseQty = 0
    if (reason.kind !== 'target' && reason.reqQty) {
      const parentNeed = reason.parentUid ? Math.max(0, reqMap.get(reason.parentUid) || 0) : 0
      if (parentNeed > 0) baseQty = key.startsWith('TOOL_') ? 1 : (reason.reqQty || 1) * parentNeed
    }
    return { key, reason, index, baseQty, qty: reason.depth === 0 ? 0 : baseQty }
  })
  let remaining = Math.max(0, completedQty || 0)
  entries
    .filter((entry) => entry.baseQty > 0)
    .sort((a, b) => a.baseQty - b.baseQty || a.index - b.index)
    .forEach((entry) => {
      if (remaining <= 0) return
      const consumed = Math.min(entry.qty, remaining)
      entry.qty -= consumed
      remaining -= consumed
    })
  return entries.filter((entry) => entry.reason.depth === 0 || entry.qty > 0)
}

function getRecipeModel(ctx: NexusContext, state: NexusSnapshot, calc: BoardRequirements, unit: Unit): ChecklistRecipe {
  const { cat } = ctx
  const id = unit.id
  const requested = state.active.has(id) ? calc.baseMap.get(id) || state.active.get(id) || 0 : calc.reqMap.get(id) || 0
  const oneTime = cat.isOneTime(unit)
  const multi = oneTime ? 1 : Math.max(requested, 1)
  const cap = cat.getUnitQtyLimit(id)
  const limited = oneTime || !!cat.qtyCaps[id]
  const meta: ChecklistRecipeMeta = !limited
    ? { kind: 'base', multi, cap, text: `${multi}개 기준` }
    : multi === cap
      ? { kind: 'limit', multi, cap, text: `${cap}개 제한` }
      : { kind: 'baseLimit', multi, cap, text: `${multi}개 기준 · 최대 ${cap}개 제한` }
  return { multi, meta, countText: `${multi}개 기준`, rows: getRecipeRows(cat, unit, multi) }
}

const recipeRowsCaches = new WeakMap<Catalog, Map<string, RecipeRows>>()

/** buildRecipeRows memoized per catalog unit and multi, so unchanged cards keep their rows object. */
function getRecipeRows(cat: Catalog, unit: Unit, multi: number): RecipeRows {
  if (cat.get(unit.id) !== unit) return buildRecipeRows(cat, unit, multi)
  let cache = recipeRowsCaches.get(cat)
  if (!cache) recipeRowsCaches.set(cat, (cache = new Map()))
  const key = `${unit.id}\u0000${multi}`
  let rows = cache.get(key)
  if (!rows) cache.set(key, (rows = buildRecipeRows(cat, unit, multi)))
  return rows
}

function groupCompleteDescription(level: number): string {
  if (level >= 5) return '최종 목표와 직속·히든·기본 재료를 일괄 완료합니다. 확인을 위해 두 번 누릅니다.'
  if (level >= 4) return '직속·히든·기본 재료를 일괄 완료합니다. 직속 재료를 겸하는 선택 목표도 포함됩니다. 확인을 위해 두 번 누릅니다.'
  if (level >= 3) return '히든·기본 재료를 일괄 완료합니다. 최종·직속 재료는 유지합니다. 확인을 위해 두 번 누릅니다.'
  return '기본 재료만 일괄 완료합니다. 상위 조합은 유지합니다. 확인을 위해 두 번 누릅니다.'
}

function groupRestoreDescription(level: number): string {
  if (level >= 5) return '완료된 목표를 선택 목록으로 돌리고, 모든 재료의 완료 상태를 초기화합니다. 보류 목록은 유지합니다.'
  if (level >= 4) return '직속·히든·기본 재료의 완료 상태를 함께 복구합니다. 목표와 보류 목록은 유지합니다.'
  if (level >= 3) return '히든·기본 재료의 완료 상태를 함께 복구합니다. 목표와 보류 목록은 유지합니다.'
  return '기본 재료의 완료 상태만 복구합니다. 목표와 보류 목록은 유지합니다.'
}

function groupButton(label: string, description: string, count: number, status: string): ChecklistGroupButton {
  return { count, disabled: count === 0, label, description, status, title: `${description} · ${status}` }
}

/**
 * The checklist for a published state (legacy updateChecklist after renderChecklist, plus the
 * header, empty message and hide-completed button). `ctx.view` must be 'checklist' (도우미
 * counts as ready there); `calc` is the requirements of `state`.
 */
export function buildChecklistModel(
  ctx: NexusContext,
  state: NexusSnapshot,
  calc: BoardRequirements,
  options: ChecklistOptions = {},
): ChecklistModel {
  const { cat } = ctx
  const { reqMap, baseMap, reasonMap } = calc
  const tracked = options.tracked || null
  const pageSize = Math.max(1, options.pageSize ?? CHECKLIST_PAGE_SIZE)
  const trackedDeps = tracked ? getDependencies(cat, tracked) : null
  const slotIds = getChecklistSlotIds(cat)

  const mergedSlots = new Set<UnitId>()
  state.active.forEach((_, uid) =>
    cat.get(uid)?.parsedRecipe.forEach((part) => {
      if (part.id && state.active.has(part.id)) mergedSlots.add(part.id)
    }),
  )
  const directMaterials = new Set<UnitId>()
  state.active.forEach((_, uid) => {
    if (mergedSlots.has(uid)) return
    cat.get(uid)?.parsedRecipe.forEach((part) => {
      if (part.id && !state.active.has(part.id)) directMaterials.add(part.id)
    })
  })
  const depths = getChecklistDepths(cat, state.active, mergedSlots)

  const restoreLevels = new Map<UnitId, number>()
  const nativeLevels = new Map<UnitId, number>()
  const slotsByGrid = new Map<ChecklistGridId, ChecklistSlot[]>(GROUP_DEFS.map((group) => [group.pid, []]))
  const slots = new Map<UnitId, ChecklistSlot>()

  const processSlot = (unit: Unit) => {
    const id = unit.id
    // Legacy processes ids by the card they have; a sanitized state never lists an id twice.
    if (!slotIds.has(id) || slots.has(id)) return
    const isTarget = state.active.has(id)
    const isCompletedTarget = !isTarget && state.completedTargets.has(id)
    const isMergedSlot = isTarget && mergedSlots.has(id)

    let needed = reqMap.get(id) || 0
    if (isMergedSlot) needed = Math.max(0, (baseMap.get(id) || 0) - (state.completed.get(id) || 0))
    else if (isTarget) needed = Math.max(0, (state.active.get(id) || 1) - (state.completed.get(id) || 0))
    if (isCompletedTarget) needed = 0
    const baseNeeded = isTarget
      ? isMergedSlot
        ? baseMap.get(id) || 0
        : state.active.get(id) || 1
      : isCompletedTarget
        ? state.completedTargets.get(id) || 1
        : baseMap.get(id) || 0
    if (!baseNeeded && !isTarget && !isCompletedTarget) return

    const isHiddenGrade = getGradeIndex(unit.grade) >= HIDDEN_GROUP_MIN_GRADE_INDEX
    const depth = depths.get(id) ?? 99
    const nativeLevel = isHiddenGrade ? (depth <= 2 ? 3 : 2) : 1
    nativeLevels.set(id, nativeLevel)

    const reasons = reasonMap.get(id)
    let grid: ChecklistGridId | null = null
    if (isCompletedTarget) grid = 'grid-target'
    else if (isMergedSlot) grid = 'grid-special'
    else if (isTarget) grid = 'grid-target'
    else if (directMaterials.has(id)) grid = 'grid-special'
    else if (reasons && [...reasons.values()].some((reason) => reason.depth === 1)) grid = 'grid-special'
    if (!grid) {
      if (isHiddenGrade) grid = 'grid-upper-hidden'
      else if (BASIC_CHECKLIST_GRADES.has(unit.grade)) grid = 'grid-basic-hidden'
      else return
    }

    const inTrackedTree = (parentUid: UnitId) => parentUid === tracked || !!trackedDeps?.has(parentUid)
    const displayEntries = reasons ? getReasonDisplayEntries(reasons, reqMap, state.completed.get(id) || 0) : []

    // 상위조합: only while crafts remain, never for pure targets, filtered to the tracked tree.
    let usage: ChecklistUsageEntry[] = []
    if (reasons && reasons.size > 0 && needed > 0 && !(isTarget && !isMergedSlot)) {
      usage = displayEntries
        .filter((entry): entry is ParentDisplayEntry => entry.reason.kind !== 'target' && (!tracked || inTrackedTree(entry.reason.parentUid)))
        .sort((a, b) => a.reason.depth - b.reason.depth || a.reason.reasonGradeRank - b.reason.reasonGradeRank || a.index - b.index)
        .map(({ key, reason, qty }) => ({
          key,
          parentUid: reason.parentUid,
          parentName: cat.get(reason.parentUid)?.name || reason.parentUid || '',
          grade: reason.reasonGrade || '',
          gradeRank: reason.reasonGradeRank,
          tagClass: reason.tagClass,
          tool: reason.kind === 'tool',
          depth: reason.depth,
          qty,
        }))
    }

    // 조합 조건: summed per formatted condition, whatever the remaining need.
    const conditionQty = new Map<string, number>()
    for (const entry of displayEntries) {
      const { reason } = entry
      if (reason.kind === 'target' || !reason.cond || entry.qty <= 0) continue
      if (tracked && !inTrackedTree(reason.parentUid)) continue
      const text = formatConditionText(reason.cond)
      if (text) conditionQty.set(text, (conditionQty.get(text) || 0) + entry.qty)
    }

    const completed = needed === 0
    const finalGoal = grid === 'grid-target'
    const directMaterial = grid === 'grid-special'
    const canTrack = finalGoal || directMaterial
    const pressed = canTrack && tracked === id
    const outsideTracking = !!tracked && !trackedDeps?.has(id)
    const hidden = outsideTracking || (state.hideCompleted && completed && !EXCLUDED_GRID_IDS.has(grid))
    const level = RESTORE_LEVEL_BY_GRID[grid]
    restoreLevels.set(id, level)

    const slot: ChecklistSlot = {
      id,
      name: unit.name,
      grade: unit.grade,
      specialCondition: !!cat.specialConditions[id],
      kind: isCompletedTarget ? 'completedTarget' : isMergedSlot ? 'mergedTarget' : isTarget ? 'target' : 'material',
      grid,
      level,
      nativeLevel,
      needed,
      completed,
      finalGoal,
      directMaterial,
      materialReady: !completed && getCompletedRecipeReadyQty(ctx, state, id, needed) >= 1,
      hidden,
      highlighted: !!tracked && !!trackedDeps?.has(id),
      track: { shown: canTrack, pressed, label: pressed ? CHECKLIST_TEXT.untrack : CHECKLIST_TEXT.track },
      usage,
      conditions: [...conditionQty].map(([text, qty]) => ({ text, qty })),
      recipe: getRecipeModel(ctx, state, calc, unit),
      notes: getUnitCardNotes(cat, id),
      essence: finalGoal ? buildUnitEssenceView(cat, id) : null,
      craft: {
        needed,
        done: completed,
        batch: completed || finalGoal ? null : { oneDisabled: needed === 1, tenDisabled: needed < 10 },
      },
    }
    slots.set(id, slot)
    slotsByGrid.get(grid)!.push(slot)
  }

  const unitsOf = (ids: Iterable<UnitId>) => Array.from(ids, (uid) => cat.get(uid)).filter((unit): unit is Unit => !!unit)
  unitsOf(state.active.keys()).sort(cat.compareByChecklistPriority).forEach(processSlot)
  unitsOf(state.completedTargets.keys()).sort(cat.compareByGradeName).forEach(processSlot)
  const materialIds = new Set([...baseMap.keys(), ...reqMap.keys()])
  unitsOf([...materialIds].filter((uid) => !AUTO_COST_SLOT_SET.has(uid) && !state.active.has(uid) && !state.completedTargets.has(uid)))
    .sort(cat.compareByChecklistPriority)
    .forEach(processSlot)

  const groups = GROUP_DEFS.map((def): ChecklistGroup => {
    const gridSlots = slotsByGrid.get(def.pid)!
    const units = new Map(gridSlots.map((slot) => [slot, cat.get(slot.id)!]))
    gridSlots.sort((a, b) => {
      if (def.pid === 'grid-upper-hidden') {
        const levelDiff = (nativeLevels.get(b.id) || 1) - (nativeLevels.get(a.id) || 1)
        if (levelDiff !== 0) return levelDiff
      }
      return cat.compareByChecklistPriority(units.get(a)!, units.get(b)!)
    })
    const visible = gridSlots.filter((slot) => !slot.hidden)
    const paged = tracked ? visible : gridSlots
    const pages: ChecklistSlot[][] = []
    for (let i = 0; i < paged.length; i += pageSize) pages.push(paged.slice(i, i + pageSize))

    const hasVisible = visible.length > 0
    const shown = tracked ? hasVisible : hasVisible || def.alwaysShow
    const collapseOverride: GroupCollapseOverride =
      hasVisible && (tracked || def.alwaysOpen) ? 'open' : !tracked && !hasVisible && !def.alwaysShow ? 'collapsed' : null
    const countBase = !tracked && EXCLUDED_GRID_IDS.has(def.pid) ? gridSlots : visible
    const total = countBase.length
    const done = countBase.filter((slot) => slot.completed).length

    const counts = getGroupActionCounts(ctx, state, calc, def.resetLevel, restoreLevels)
    return {
      id: def.id,
      pid: def.pid,
      title: def.title,
      level: def.resetLevel,
      alwaysOpen: def.alwaysOpen,
      shown,
      hasVisible,
      collapseOverride,
      count: { done, total, text: total > 0 ? `${done} / ${total}` : '' },
      complete: groupButton(
        getGroupCompleteLabel(def.resetLevel),
        groupCompleteDescription(def.resetLevel),
        counts.complete,
        counts.complete > 0 ? `완료 대상 ${counts.complete}종` : '완료할 항목 없음',
      ),
      restore: groupButton(
        getGroupRestoreLabel(def.resetLevel),
        groupRestoreDescription(def.resetLevel),
        counts.restore,
        counts.restore > 0 ? `복구 대상 ${counts.restore}종` : '복구할 항목 없음',
      ),
      slots: gridSlots,
      pages,
      unpaged: tracked ? gridSlots.filter((slot) => slot.hidden) : [],
    }
  })

  return {
    restoreLevels,
    nativeLevels,
    tracked,
    highlightMode: !!tracked,
    empty: state.active.size === 0 && state.completedTargets.size === 0,
    trackingBanner: tracked ? { uid: tracked, name: cat.get(tracked)?.name || tracked } : null,
    hideCompleted: {
      active: state.hideCompleted,
      state: state.hideCompleted ? 'ON' : 'OFF',
      title: state.hideCompleted ? '완료된 재료를 숨기고 있습니다 · 누르면 표시' : '완료된 재료를 표시하고 있습니다 · 누르면 숨김',
    },
    groups,
    slots,
  }
}

// ── Group collapse (UI state) ────────────────────────────────────────────────────────────

/**
 * The collapse DOM legacy keeps per group between updates. It is UI state: the user's
 * toggles live here, and each update's collapseOverride is written into it (so it sticks:
 * an emptied 히든/기본 group stays collapsed after it fills again).
 */
export interface GroupCollapse {
  /** `.collapsed` (no CSS rule; only the toggle reads it). */
  readonly collapsed: boolean
  /** The grid's inline display is none (cards not shown). */
  readonly gridHidden: boolean
  /** The chevron (span.grp-toggle-icon) is rotated −90°. */
  readonly iconRotated: boolean
}

export interface ChecklistCollapse {
  readonly groups: Readonly<Record<ChecklistGroupId, GroupCollapse>>
  /**
   * Taken when tracking starts (legacy _highlightGroupState) and restored by the first update
   * without tracking, after that update's overrides.
   */
  readonly snapshot: Readonly<Record<ChecklistGroupId, { readonly collapsed: boolean; readonly gridHidden: boolean }>> | null
}

const OPEN: GroupCollapse = Object.freeze({ collapsed: false, gridHidden: false, iconRotated: false })
const COLLAPSED: GroupCollapse = Object.freeze({ collapsed: true, gridHidden: true, iconRotated: true })

const mapGroups = <T>(fn: (def: GroupDef) => T) => Object.fromEntries(GROUP_DEFS.map((def) => [def.id, fn(def)])) as Record<ChecklistGroupId, T>

/** As legacy renders the board: 히든/기본 grids hidden with the icon turned, but without .collapsed. */
export function createChecklistCollapse(): ChecklistCollapse {
  return { groups: mapGroups((def) => ({ collapsed: false, gridHidden: def.isCol, iconRotated: def.isCol })), snapshot: null }
}

/** A click on a group title (legacy toggleGroup): opens when collapsed or hidden, else collapses. */
export function toggleChecklistGroup(state: ChecklistCollapse, id: ChecklistGroupId): ChecklistCollapse {
  const current = state.groups[id]
  const next = current.collapsed || current.gridHidden ? OPEN : COLLAPSED
  return { ...state, groups: { ...state.groups, [id]: next } }
}

/**
 * Call when the tracked uid changes (legacy toggleHighlight): starting from no tracking takes
 * the snapshot; switching units or stopping keeps it.
 */
export function trackChecklistCollapse(state: ChecklistCollapse, previous: UnitId | null, next: UnitId | null): ChecklistCollapse {
  if (!next || previous) return state
  return { ...state, snapshot: mapGroups((def) => ({ collapsed: state.groups[def.id].collapsed, gridHidden: state.groups[def.id].gridHidden })) }
}

/**
 * Applies one update (legacy updateChecklistGroupVisibility then restoreChecklistGroupState).
 * Call it exactly once per legacy updateChecklist run, i.e. once per new model (state,
 * tracking, hide-completed or page-size change), not per React render: right after tracking
 * stops, the first update restores the snapshot and the next one re-applies the overrides.
 */
export function applyChecklistCollapse(state: ChecklistCollapse, model: ChecklistModel): ChecklistCollapse {
  const groups = { ...state.groups }
  for (const group of model.groups) {
    if (group.collapseOverride === 'open') groups[group.id] = OPEN
    else if (group.collapseOverride === 'collapsed') groups[group.id] = COLLAPSED
  }
  if (model.tracked || !state.snapshot) return { groups, snapshot: state.snapshot }
  for (const def of GROUP_DEFS) {
    const saved = state.snapshot[def.id]
    groups[def.id] = { collapsed: saved.collapsed, gridHidden: saved.gridHidden, iconRotated: saved.collapsed }
  }
  return { groups, snapshot: null }
}
