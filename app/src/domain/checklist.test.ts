/**
 * Unit tests of ./checklist. The board itself is compared with the real legacy DOM by
 * tests/e2e/checklist-model.spec.ts (Playwright); here the pure string builders it reuses
 * (formatRecipe, getUnitCardNotesHtml, formatConditionText) are compared byte for byte with
 * legacy in the VM harness, and the collapse reducer and model invariants are pinned.
 */
import { describe, expect, it } from 'vitest'
import { NEXUS_USER_CONFIG, UNIT_DATABASE } from 'virtual:nexus-legacy/data'
import { loadLegacyNexus } from '../../tests/legacy/harness'
import { cat, contextFor, createRandom, randomState } from '../../tests/unit/nexus-support'
import { createCatalog, splitRecipe, type Catalog, type Unit, type UnitRow } from './catalog'
import {
  CHECKLIST_MOBILE_PAGE_SIZE,
  CHECKLIST_TEXT,
  applyChecklistCollapse,
  buildChecklistModel,
  buildRecipeRows,
  createChecklistCollapse,
  formatConditionText,
  getChecklistSlotIds,
  getUnitCardNotes,
  toggleChecklistGroup,
  trackChecklistCollapse,
  type ChecklistModel,
  type RecipeRows,
  type UnitCardNote,
} from './checklist'
import { completeGroup, completeUnit, getGroupActionCounts } from './progress'
import { reconcile } from './reconcile'
import { calculateBoardRequirements } from './requirements'
import { cloneState, createEmptyState, type NexusSnapshot, type NexusState } from './state'
import { GROUP_DEFS } from './system'

const legacy = loadLegacyNexus({ view: 'checklist' })
const ctx = contextFor('checklist')

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }
const esc = (value: string) => value.replace(/[&<>"]/g, (ch) => ESCAPES[ch]!)

/** The legacy markup of formatRecipe(unit, multi, mode === 'rows'), built from the model. */
function recipeHtml(rows: RecipeRows, mode: 'rows' | 'badges'): string {
  if (rows.kind === 'empty') return `<div class="recipe-empty-msg">${CHECKLIST_TEXT.noRecipe}</div>`
  const parts = rows.rows
    .map((row) => {
      if (row.kind === 'muted') return `<div class="recipe-token-muted">${row.text}</div>`
      if (row.stacked) {
        const style = row.color ? ` style="color:${row.color};"` : ''
        const lines = row.stacked.map((line) => `<span class="badge-cond">${esc(line)}</span>`).join('')
        const grade = row.grade ? `<span class="d-reason-grade">${esc(row.grade)}</span>` : ''
        return `<div class="recipe-badge recipe-badge-stacked ${row.tagClass}"${style}><span class="recipe-badge-identity">${grade}<span class="recipe-badge-name">${esc(row.name)}</span></span><div class="recipe-badge-main"><div class="recipe-badge-conditions">${lines}</div><span class="badge-qty">×${row.qty}</span></div></div>`
      }
      const cond = !row.cond
        ? ''
        : row.cond.kind === 'special'
          ? `<span class="badge-special-cond">${CHECKLIST_TEXT.specialCondition}</span>`
          : `<span class="badge-cond">${esc(row.cond.text)}</span>`
      const tool = row.tool ? `<span class="tool-badge">${CHECKLIST_TEXT.toolBadge}</span>` : ''
      const grade = `<span class="d-reason-grade">${esc(row.grade || CHECKLIST_TEXT.unknownGrade)}</span>`
      if (mode === 'rows') {
        return `<div class="d-recipe-row ${row.tagClass}">${grade}<span class="d-reason-main">${esc(row.name)}${tool}${cond}</span><span class="d-reason-qty">×${row.qty}</span></div>`
      }
      return `<div class="recipe-badge ${row.tagClass}" style="color:${row.color};">${row.grade ? grade : ''}<span class="recipe-badge-name">${esc(row.name)}</span>${tool}<span class="badge-qty-wrap">${cond}<span class="badge-qty">×${row.qty}</span></span></div>`
    })
    .join('')
  const special = rows.specialConditions.length
    ? `<div class="tsc-wrap">${rows.specialConditions.map((item) => `<div class="tsc-item">${item.html}</div>`).join('')}</div>`
    : ''
  return `<div class="recipe-vertical">${parts}</div>${special}`
}

function notesHtml(notes: readonly UnitCardNote[]): string {
  return notes.length ? `<div class="uc-notes">${notes.map((note) => `<div class="uc-note"><span>${esc(note.text)}</span></div>`).join('')}</div>` : ''
}

;(legacy.context as any).__item = null
const legacyFormatRecipe = (unit: Unit, multi: number, rows: boolean): string => {
  ;(legacy.context as any).__item = JSON.parse(JSON.stringify(unit))
  return legacy.nx.eval(`formatRecipe(window.__item, ${multi}, ${rows})`)
}

describe('formatRecipe rows parity', () => {
  it('every unit, both modes, several quantities', () => {
    let rows = 0
    for (const unit of cat.unitList) {
      for (const multi of [1, 3, 16]) {
        const model = buildRecipeRows(cat, unit, multi)
        expect(recipeHtml(model, 'rows'), `${unit.id} ×${multi} rows`).toBe(legacyFormatRecipe(unit, multi, true))
        expect(recipeHtml(model, 'badges'), `${unit.id} ×${multi} badges`).toBe(legacyFormatRecipe(unit, multi, false))
        if (model.kind === 'rows') rows += model.rows.length
      }
    }
    expect(rows).toBeGreaterThan(500)
  })

  it('edge recipes: unknown parts, unparsed tokens, tools, stacked conditions, escaping', () => {
    const recipes: [string, string][] = [
      ['과학선', '유물 조각[5]+알 수 없는 것(조건 A, 조건 B ,)[3]'],
      ['과학선', '(깨진+조합'],
      ['과학선', '전쟁광(x<y&"z")[2]+[3]+자치령 불곰()[2]'],
      ['과학선', '없음'],
      ['과학선', ''],
      ['말라쉬', '알라라크[2]+드라켄 레이저 천공기(알라라크죽이기)[4]'],
      ['데하카고치', '데하카의 오른팔(100R↓저그업20, 역전복권10회,,인생복권3회)[2]+이곤 스텟먼[1]+퀸'],
      ['데하카의오른팔', '데하카의 오른팔(↓A,가1)[1]'],
    ]
    for (const [id, recipe] of recipes) {
      const unit = { ...cat.get(id)!, recipe }
      for (const multi of [1, 2]) {
        const model = buildRecipeRows(cat, unit, multi)
        expect(recipeHtml(model, 'rows'), `${id} ${recipe}`).toBe(legacyFormatRecipe(unit, multi, true))
        expect(recipeHtml(model, 'badges'), `${id} ${recipe}`).toBe(legacyFormatRecipe(unit, multi, false))
      }
    }
    expect(buildRecipeRows(cat, { ...cat.get('과학선')!, recipe: '(깨진+조합' }, 1)).toMatchObject({ kind: 'rows' })
  })

  it('특수조건 badges and the tsc block (config absent today, so seeded on both sides)', () => {
    const html = '<b>특수</b> 조건'
    const special = createCatalog(UNIT_DATABASE as unknown as UnitRow[], { ...NEXUS_USER_CONFIG, 특수조건: { '자치령 불곰': html, 과학선: html } })
    legacy.nx.eval(`CLEAN_SPECIAL_CONDITIONS['자치령불곰'] = ${JSON.stringify(html)}; CLEAN_SPECIAL_CONDITIONS['과학선'] = ${JSON.stringify(html)}`)
    try {
      for (const id of ['황제의증인', '로리스완', '고르곤전투순양함', '폭격기']) {
        const unit = special.get(id)!
        const model = buildRecipeRows(special, unit, 2)
        expect(recipeHtml(model, 'rows'), id).toBe(legacyFormatRecipe(unit, 2, true))
        expect(recipeHtml(model, 'badges'), id).toBe(legacyFormatRecipe(unit, 2, false))
      }
      expect(buildRecipeRows(special, special.get('황제의증인')!, 1)).toMatchObject({ specialConditions: [{ id: '자치령불곰', html }, { id: '과학선', html }] })
    } finally {
      legacy.nx.eval(`delete CLEAN_SPECIAL_CONDITIONS['자치령불곰']; delete CLEAN_SPECIAL_CONDITIONS['과학선']`)
    }
  })
})

describe('card notes and conditions parity', () => {
  it('getUnitCardNotes matches getUnitCardNotesHtml for every unit', () => {
    let restricted = 0
    for (const unit of cat.unitList) {
      const notes = getUnitCardNotes(cat, unit.id)
      expect(notesHtml(notes), unit.id).toBe(legacy.nx.eval(`getUnitCardNotesHtml(unitMap.get(${JSON.stringify(unit.id)}))`))
      if (notes.some((note) => note.kind === 'autoIncluded')) restricted++
    }
    expect(restricted).toBe(cat.restrictedIds.size)
    expect(getUnitCardNotes(cat, '데하카고치')[0]).toMatchObject({ kind: 'autoIncluded', parentNames: ['데하카'] })
  })

  it('formatConditionText matches legacy on every recipe condition', () => {
    const conditions = cat.unitList.flatMap((unit) => unit.parsedRecipe.map((part) => part.cond))
    for (const raw of [...conditions, '', ' , ,', 'a,,b , c', 'SXD,300%↑,300킬↑~999킬↓']) {
      expect(formatConditionText(raw), raw).toBe(legacy.nx.eval(`formatConditionText(${JSON.stringify(raw)})`))
    }
  })
})

/** The store loop of the app: clone, run, reconcile. */
function apply(state: NexusSnapshot, run: (draft: NexusState) => { commit: boolean }): NexusState {
  const draft = cloneState(state)
  if (run(draft).commit) reconcile(ctx, draft)
  return draft
}

function modelOf(state: NexusSnapshot, tracked: string | null = null, pageSize?: number): ChecklistModel {
  return buildChecklistModel(ctx, state, calculateBoardRequirements(cat, state.active, state.completed), { tracked, ...(pageSize ? { pageSize } : {}) })
}

function selected(entries: [string, number][]): NexusState {
  const state = createEmptyState()
  for (const [uid, qty] of entries) state.active.set(uid, qty)
  reconcile(ctx, state)
  return state
}

describe('checklist model', () => {
  it('empty board: message, no banner, every group hidden and collapsed', () => {
    const model = modelOf(createEmptyState())
    expect(model.empty).toBe(true)
    expect(model.trackingBanner).toBeNull()
    expect(model.restoreLevels.size).toBe(0)
    expect(model.groups.map((group) => [group.shown, group.collapseOverride, group.count.text])).toEqual(GROUP_DEFS.map(() => [false, 'collapsed', '']))
    expect(model.groups.map((group) => [group.complete.title, group.restore.disabled])).toEqual(
      GROUP_DEFS.map((def) => [expect.stringMatching(/ · 완료할 항목 없음$/), true]),
    )
    expect(model.hideCompleted).toEqual({ active: false, state: 'OFF', title: '완료된 재료를 표시하고 있습니다 · 누르면 숨김' })
  })

  it('말라쉬 ×2: grids, the tool reason, recipe meta, craft buttons', () => {
    const model = modelOf(selected([['말라쉬', 2]]))
    const target = model.slots.get('말라쉬')!
    expect(target).toMatchObject({ kind: 'target', grid: 'grid-target', level: 5, needed: 2, finalGoal: true, usage: [], craft: { needed: 2, batch: null } })
    expect(target.recipe).toMatchObject({ multi: 2, countText: '2개 기준', meta: { kind: 'base', text: '2개 기준' } })
    expect(target.essence?.chips.length).toBeGreaterThan(0)
    const tool = model.slots.get('드라켄레이저천공기')!
    expect(tool).toMatchObject({ grid: 'grid-special', needed: 1, track: { shown: true, pressed: false, label: '조합 추적' } })
    expect(tool.usage).toEqual([expect.objectContaining({ key: 'TOOL_말라쉬', parentName: '말라쉬', tool: true, depth: 1, qty: 1 })])
    expect(tool.craft.batch).toEqual({ oneDisabled: true, tenDisabled: true })
    expect([...model.restoreLevels.values()][0]).toBe(5)
    expect(model.groups[0]!.count.text).toBe('0 / 1')
  })

  it('one-time and capped recipe meta', () => {
    const model = modelOf(selected([['황제의증인', 2], ['광부', 1], ['데하카', 1]]))
    expect(model.slots.get('황제의증인')!.recipe.meta).toEqual({ kind: 'limit', multi: 2, cap: 2, text: '2개 제한' })
    expect(model.slots.get('광부')!.recipe.meta).toEqual({ kind: 'limit', multi: 1, cap: 1, text: '1개 제한' })
    const single = modelOf(selected([['황제의증인', 1]]))
    expect(single.slots.get('황제의증인')!.recipe.meta).toEqual({ kind: 'baseLimit', multi: 1, cap: 2, text: '1개 기준 · 최대 2개 제한' })
  })

  it('usage quantities subtract the card own progress from the smallest entry first', () => {
    // 자치령불곰: 황제의증인 needs ×1 (shown first: higher grade), 로리스완 ×2.
    let state = selected([['로리스완', 1], ['황제의증인', 1]])
    const before = modelOf(state).slots.get('자치령불곰')!
    expect(before.usage.map((entry) => [entry.parentUid, entry.qty])).toEqual([
      ['황제의증인', 1],
      ['로리스완', 2],
    ])
    expect(before.conditions).toEqual([{ text: '100킬↑', qty: 1 }])
    state = apply(state, (draft) => completeUnit(ctx, draft, '자치령불곰', 1))
    const after = modelOf(state).slots.get('자치령불곰')!
    expect(after.usage.map((entry) => [entry.parentUid, entry.qty])).toEqual([['로리스완', 2]])
    expect(after.conditions).toEqual([])
    expect(after.needed).toBe(2)
  })

  it('도우미 counts as ready only through the checklist context', () => {
    let state = selected([['광부', 1]])
    state = apply(state, (draft) => completeUnit(ctx, draft, '타우렌화장실'))
    expect(modelOf(state).slots.get('광부')!.materialReady).toBe(true)
    const unitboard = buildChecklistModel(contextFor('unitboard'), state, calculateBoardRequirements(cat, state.active, state.completed))
    expect(unitboard.slots.get('광부')!.materialReady).toBe(false)
  })

  it('tracking: hidden cards leave the pages, counts follow visible cards, the banner names the unit', () => {
    const state = selected([['불새케리건', 1], ['나루드', 1]])
    const model = modelOf(state, '원시케리건', CHECKLIST_MOBILE_PAGE_SIZE)
    expect(model.highlightMode).toBe(true)
    expect(model.trackingBanner).toEqual({ uid: '원시케리건', name: '원시 케리건' })
    for (const group of model.groups) {
      expect(group.pages.flat()).toEqual(group.slots.filter((slot) => !slot.hidden))
      expect(group.unpaged).toEqual(group.slots.filter((slot) => slot.hidden))
      expect(group.pages.every((page) => page.length <= CHECKLIST_MOBILE_PAGE_SIZE)).toBe(true)
      expect(group.count.total).toBe(group.pages.flat().length)
      expect(group.shown).toBe(group.hasVisible)
      if (group.hasVisible) expect(group.collapseOverride).toBe('open')
    }
    expect(model.slots.get('원시케리건')!.track).toEqual({ shown: true, pressed: true, label: '추적 해제' })
    expect(model.slots.get('나루드')!.hidden).toBe(true)
  })

  it('restoreLevels drive the group operations (complete basic, then restore)', () => {
    let state = selected([['비밀작전노바', 1]])
    const model = modelOf(state)
    const counts = getGroupActionCounts(ctx, state, calculateBoardRequirements(cat, state.active, state.completed), 2, model.restoreLevels)
    expect(model.groups[3]!.complete.count).toBe(counts.complete)
    expect(counts.complete).toBeGreaterThan(0)
    state = apply(state, (draft) => completeGroup(ctx, draft, 2, model.restoreLevels))
    const after = modelOf(state)
    expect(after.groups[3]!.complete).toMatchObject({ disabled: true, status: '완료할 항목 없음' })
    const restore = getGroupActionCounts(ctx, state, calculateBoardRequirements(cat, state.active, state.completed), 2, after.restoreLevels).restore
    expect(restore).toBeGreaterThan(0)
    expect(after.groups[3]!.restore).toMatchObject({ disabled: false, count: restore, status: `복구 대상 ${restore}종` })
    expect(after.groups[3]!.slots.every((slot) => slot.completed && slot.craft.batch === null)).toBe(true)
    const hidden = modelOf({ ...state, hideCompleted: true })
    expect(hidden.groups[3]!).toMatchObject({ shown: false, collapseOverride: 'collapsed', count: { text: '' } })
  })

  it('invariants on random reconciled states', () => {
    const random = createRandom(7)
    const slotIds = getChecklistSlotIds(cat)
    for (let i = 0; i < 150; i++) {
      const state = randomState(random)
      reconcile(ctx, state)
      const tracked = random.next() < 0.3 ? random.pick([...state.active.keys(), '원시케리건', '없는유닛']) ?? null : null
      const model = modelOf(state, tracked, random.next() < 0.5 ? 6 : 2)
      const grouped = model.groups.flatMap((group) => group.slots)
      expect(new Set(grouped.map((slot) => slot.id)).size, `#${i}`).toBe(grouped.length)
      expect([...model.restoreLevels.keys()].sort(), `#${i}`).toEqual([...model.slots.keys()].sort())
      expect([...model.restoreLevels.keys()].every((id) => slotIds.has(id) && model.nativeLevels.has(id)), `#${i}`).toBe(true)
      for (const group of model.groups) {
        expect(group.slots.every((slot) => slot.grid === group.pid && slot.level === group.level), `#${i}`).toBe(true)
        expect([...group.unpaged, ...group.pages.flat()].length, `#${i}`).toBe(group.slots.length)
        expect(group.complete.disabled, `#${i}`).toBe(group.complete.count === 0)
      }
      for (const slot of model.slots.values()) {
        expect(slot.completed, `#${i} ${slot.id}`).toBe(slot.needed === 0)
        if (slot.completed) expect(slot.materialReady).toBe(false)
        if (slot.kind === 'target') expect(slot.usage).toEqual([])
      }
    }
  })
})

describe('group collapse (UI state)', () => {
  const byId = (model: ChecklistModel) => Object.fromEntries(model.groups.map((group) => [group.id, group]))

  it('starts like the legacy render and toggles like toggleGroup', () => {
    let state = createChecklistCollapse()
    expect(state.groups['group-target']).toEqual({ collapsed: false, gridHidden: false, iconRotated: false })
    // Legacy renders 히든/기본 with the grid hidden and the icon turned, but no .collapsed.
    expect(state.groups['group-upper-hidden']).toEqual({ collapsed: false, gridHidden: true, iconRotated: true })
    state = toggleChecklistGroup(state, 'group-upper-hidden')
    expect(state.groups['group-upper-hidden']).toEqual({ collapsed: false, gridHidden: false, iconRotated: false })
    state = toggleChecklistGroup(state, 'group-upper-hidden')
    expect(state.groups['group-upper-hidden']).toEqual({ collapsed: true, gridHidden: true, iconRotated: true })
  })

  it('alwaysOpen groups reopen; emptied groups stay collapsed once filled again', () => {
    const state = selected([['불새케리건', 1]])
    const model = modelOf(state)
    let collapse = toggleChecklistGroup(createChecklistCollapse(), 'group-target')
    collapse = toggleChecklistGroup(collapse, 'group-basic-hidden')
    collapse = applyChecklistCollapse(collapse, model)
    expect(byId(model)['group-target']!.collapseOverride).toBe('open')
    expect(collapse.groups['group-target']).toEqual({ collapsed: false, gridHidden: false, iconRotated: false })
    expect(collapse.groups['group-basic-hidden']).toEqual({ collapsed: false, gridHidden: false, iconRotated: false })
    collapse = applyChecklistCollapse(collapse, modelOf(createEmptyState()))
    collapse = applyChecklistCollapse(collapse, model)
    expect(collapse.groups['group-basic-hidden']).toEqual({ collapsed: true, gridHidden: true, iconRotated: true })
  })

  it('tracking snapshot: taken on the first track, restored by the first untracked update', () => {
    const state = selected([['불새케리건', 1]])
    let collapse = applyChecklistCollapse(createChecklistCollapse(), modelOf(state))
    collapse = trackChecklistCollapse(collapse, null, '원시케리건')
    expect(collapse.snapshot?.['group-upper-hidden']).toEqual({ collapsed: false, gridHidden: true })
    collapse = applyChecklistCollapse(collapse, modelOf(state, '원시케리건'))
    expect(collapse.groups['group-upper-hidden']).toEqual({ collapsed: false, gridHidden: false, iconRotated: false })
    // Switching units keeps the first snapshot.
    const kept = collapse.snapshot
    collapse = trackChecklistCollapse(collapse, '원시케리건', '토라스크')
    expect(collapse.snapshot).toBe(kept)
    collapse = trackChecklistCollapse(collapse, '토라스크', null)
    collapse = applyChecklistCollapse(collapse, modelOf(state))
    expect(collapse.snapshot).toBeNull()
    // Legacy quirk: the icon follows .collapsed, so a grid hidden at render shows an open icon.
    expect(collapse.groups['group-upper-hidden']).toEqual({ collapsed: false, gridHidden: true, iconRotated: false })
  })
})

describe('legacy data assumptions', () => {
  it('no recipe part of the data fails to parse (muted rows only come from malformed data)', () => {
    const catalog: Catalog = cat
    const muted = catalog.unitList.flatMap((unit) => {
      const rows = buildRecipeRows(catalog, unit)
      return rows.kind === 'rows' ? rows.rows.filter((row) => row.kind === 'muted').map(() => unit.id) : []
    })
    expect(muted).toEqual([])
    expect(catalog.unitList.every((unit) => !unit.recipe || splitRecipe(unit.recipe).length > 0)).toBe(true)
  })
})
