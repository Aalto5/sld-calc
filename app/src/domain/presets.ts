/**
 * Selection presets (nexus/app.js §04): the four fixed presets, the generated final-goal
 * presets (initializeFinalGoalPresets), their "used" state and runPreset.
 */
import type { Catalog } from './catalog'
import { getDependencies } from './requirements'
import { findUnitFlexible, processCommand, type CommandResult } from './search'
import { NO_OP, toInt, type NexusContext, type NexusSnapshot, type NexusState, type OpResult, type TranslateText } from './state'
import { ESSENCE_MAPPING, type UnitId } from './system'

export const DEFAULT_PRESET_GROUP = '일반 프리셋'
export const FINAL_GOAL_PRESET_GROUP = '최종목표 프리셋'

export interface Preset {
  readonly label: string
  /** Tab the preset is listed under (DEFAULT_PRESET_GROUP or FINAL_GOAL_PRESET_GROUP). */
  readonly group: string
  /** A selection command, run through processCommand. */
  readonly command: string
  /** The combined '통합 N종' preset (styled differently). */
  readonly combined?: boolean
}

export interface PresetBook {
  /** Fixed presets, then 코랄, 아이어, 제루스, 혼종 and 통합; the index is the persisted preset id. */
  readonly presets: readonly Preset[]
  /** Every unit listed by a per-essence final-goal preset. */
  readonly finalGoalPresetIds: ReadonlySet<UnitId>
}

export const FIXED_PRESETS: readonly Preset[] = [
  { label: '불나아', group: DEFAULT_PRESET_GROUP, command: '불새케리건/나루드/아몬' },
  { label: '불나비', group: DEFAULT_PRESET_GROUP, command: '불새케리건/나루드/비밀작전노바' },
  { label: '불아비', group: DEFAULT_PRESET_GROUP, command: '불새케리건/아몬/비밀작전노바' },
  { label: '땅굴*8', group: DEFAULT_PRESET_GROUP, command: '땅굴파괴자*8' },
]

const FINAL_GOAL_GRADE_RANK: Readonly<Record<string, number>> = { 슈퍼히든: 0, 고유히든: 1, 히든: 2 }
const FINAL_GOAL_ESSENCES = ['코랄', '아이어', '제루스', '혼종'] as const

/**
 * Builds the preset book (legacy initializeFinalGoalPresets): hidden-or-higher units, sorted
 * by grade then Korean name, that are not an ingredient within their own essence group, one
 * preset per group; '통합' holds those not used as an ingredient anywhere.
 */
export function createPresetBook(cat: Catalog): PresetBook {
  const usedAsIngredient = new Set<UnitId>()
  const usedByGroup = new Map<string, Set<UnitId>>()
  for (const unit of cat.unitList) {
    const group = ESSENCE_MAPPING[unit.category]
    if (group && !usedByGroup.has(group)) usedByGroup.set(group, new Set())
    for (const part of unit.parsedRecipe) {
      usedAsIngredient.add(part.id)
      if (group) usedByGroup.get(group)!.add(part.id)
    }
  }
  const candidates = cat.unitList
    .filter((unit) => Object.hasOwn(FINAL_GOAL_GRADE_RANK, unit.grade))
    .sort((a, b) => FINAL_GOAL_GRADE_RANK[a.grade]! - FINAL_GOAL_GRADE_RANK[b.grade]! || a.name.localeCompare(b.name, 'ko'))

  const finalGoalPresetIds = new Set<UnitId>()
  // Own copies: the memo caches below are keyed by preset object, hence per book.
  const presets: Preset[] = FIXED_PRESETS.map((preset) => ({ ...preset }))
  for (const name of FINAL_GOAL_ESSENCES) {
    const units = candidates.filter((unit) => ESSENCE_MAPPING[unit.category] === name && !usedByGroup.get(name)?.has(unit.id))
    units.forEach((unit) => finalGoalPresetIds.add(unit.id))
    presets.push({ label: `${name} ${units.length}종`, group: FINAL_GOAL_PRESET_GROUP, command: units.map((unit) => unit.name).join('/') })
  }
  const combined = candidates.filter((unit) => !usedAsIngredient.has(unit.id))
  presets.push({
    label: `통합 ${combined.length}종`,
    group: FINAL_GOAL_PRESET_GROUP,
    command: combined.map((unit) => unit.name).join('/'),
    combined: true,
  })
  return { presets, finalGoalPresetIds }
}

const presetBookCache = new WeakMap<Catalog, PresetBook>()

/** The preset book of a catalog, built once. */
export function getPresetBook(cat: Catalog): PresetBook {
  let book = presetBookCache.get(cat)
  if (!book) presetBookCache.set(cat, (book = createPresetBook(cat)))
  return book
}

/** Preset tabs in first-appearance order. */
export function getPresetGroups(book: PresetBook): string[] {
  return [...new Set(book.presets.map((preset) => preset.group || DEFAULT_PRESET_GROUP))]
}

export function isFinalGoalPreset(preset: Preset | undefined): boolean {
  return preset?.group === FINAL_GOAL_PRESET_GROUP
}

// Korean display needs no translation; a stand-in key for the per-language memo.
const KOREAN: TranslateText = (text) => text
const targetsCache = new WeakMap<Catalog, WeakMap<Preset, WeakMap<TranslateText, ReadonlyMap<UnitId, number>>>>()

/**
 * Units and quantities a preset's command selects (legacy getPresetCommandTargets): parsed
 * like processCommand but normalized to each unit's limit and summed; restricted and unknown
 * names are skipped. Memoized per catalog, preset and language.
 */
export function getPresetCommandTargets(cat: Catalog, preset: Preset, translate?: TranslateText): ReadonlyMap<UnitId, number> {
  let byPreset = targetsCache.get(cat)
  if (!byPreset) targetsCache.set(cat, (byPreset = new WeakMap()))
  let byLanguage = byPreset.get(preset)
  if (!byLanguage) byPreset.set(preset, (byLanguage = new WeakMap()))
  const languageKey = translate ?? KOREAN
  const cached = byLanguage.get(languageKey)
  if (cached) return cached

  const targets = new Map<UnitId, number>()
  if (preset.command) {
    String(preset.command)
      .split('/')
      .filter((part) => part.trim())
      .forEach((part) => {
        const pieces = part.split('*')
        const targetName = pieces[0]!.trim()
        if (!targetName) return
        const match = findUnitFlexible(cat, targetName, translate)
        if (!match || cat.isRestricted(match.id)) return
        const qtyRaw = toInt(pieces[1])
        const qty = cat.normalizeUnitQty(match.id, Number.isFinite(qtyRaw) && qtyRaw > 0 ? qtyRaw : 1)
        if (qty <= 0) return
        targets.set(match.id, cat.normalizeUnitQty(match.id, (targets.get(match.id) || 0) + qty))
      })
  }
  byLanguage.set(languageKey, targets)
  return targets
}

/** True when another id of `targets` depends on `uid` (legacy isTargetCoveredByHigherTarget). */
export function isTargetCoveredByHigherTarget(cat: Catalog, uid: UnitId, targets: Iterable<UnitId>): boolean {
  for (const higherUid of targets) {
    if (higherUid !== uid && getDependencies(cat, higherUid).has(uid)) return true
  }
  return false
}

/**
 * Removes from `map` every final-goal preset id that another final-goal id in the map depends
 * on (legacy filterTopLevelFinalGoalTargets). Returns whether anything was removed.
 */
export function filterTopLevelFinalGoalTargets(ctx: NexusContext, map: Map<UnitId, number>): boolean {
  if (map.size === 0) return false
  const targets = [...map.keys()].filter((uid) => ctx.presets.finalGoalPresetIds.has(uid) && ctx.cat.has(uid))
  const removeIds = targets.filter((uid) => isTargetCoveredByHigherTarget(ctx.cat, uid, targets))
  removeIds.forEach((uid) => map.delete(uid))
  return removeIds.length > 0
}

/** Runs the top-level filter on active, then paused (legacy applyFinalGoalPresetTopLevelFilter). */
export function applyFinalGoalPresetTopLevelFilter(ctx: NexusContext, state: NexusState): boolean {
  const activeChanged = filterTopLevelFinalGoalTargets(ctx, state.active)
  const pausedChanged = filterTopLevelFinalGoalTargets(ctx, state.paused)
  return activeChanged || pausedChanged
}

/** active + paused + completed-target qty of a unit (legacy getCartPresetUnitQty). */
export function getCartPresetUnitQty(state: NexusSnapshot, uid: UnitId): number {
  return (
    Math.max(0, state.active.get(uid) || 0) + Math.max(0, state.paused.get(uid) || 0) + Math.max(0, state.completedTargets.get(uid) || 0)
  )
}

/**
 * The cart already holds the preset (legacy isPresetActiveInCart): every target has enough
 * qty across active, paused and completed targets; for final-goal presets a target also counts
 * when another unit in the cart depends on it.
 */
export function isPresetActiveInCart(ctx: NexusContext, state: NexusSnapshot, preset: Preset): boolean {
  const targets = getPresetCommandTargets(ctx.cat, preset, ctx.translate)
  if (targets.size === 0) return false
  const cartTargetIds = new Set(
    [...state.active.keys(), ...state.paused.keys(), ...state.completedTargets.keys()].filter((uid) => ctx.cat.has(uid)),
  )
  for (const [uid, qty] of targets) {
    if (getCartPresetUnitQty(state, uid) >= qty) continue
    if (!isFinalGoalPreset(preset) || !isTargetCoveredByHigherTarget(ctx.cat, uid, cartTargetIds)) return false
  }
  return true
}

/**
 * Recomputes presetUsed from the cart (legacy syncPresetUsageState): sets used presets to
 * true (appending new indices) and deletes the others. Returns whether anything changed.
 */
export function syncPresetUsageState(ctx: NexusContext, state: NexusState): boolean {
  let changed = false
  ctx.presets.presets.forEach((preset, idx) => {
    if (isPresetActiveInCart(ctx, state, preset)) {
      if (!state.presetUsed.get(idx)) {
        state.presetUsed.set(idx, true)
        changed = true
      }
    } else if (state.presetUsed.delete(idx)) {
      changed = true
    }
  })
  return changed
}

export interface PresetResult extends OpResult {
  /** False when the index is unknown or the preset is already used (its button is disabled). */
  readonly ran: boolean
  /** The command run, for its input clearing, view switch and toast; null when not run. */
  readonly command: CommandResult | null
  /** A final-goal preset removed ids covered by other final-goal ids. */
  readonly filtered: boolean
}

/**
 * Runs a preset (the legacy 'runPreset' data-action): processCommand on its command, the
 * final-goal top-level filter for final-goal presets, then marks it used and re-syncs usage.
 */
export function runPreset(ctx: NexusContext, state: NexusState, idx: number): PresetResult {
  const preset = ctx.presets.presets[idx]
  if (!preset || state.presetUsed.get(idx)) return { ...NO_OP, ran: false, command: null, filtered: false }
  const command = processCommand(ctx, state, preset.command)
  const filtered = isFinalGoalPreset(preset) && applyFinalGoalPresetTopLevelFilter(ctx, state)
  state.presetUsed.set(idx, true)
  syncPresetUsageState(ctx, state)
  return {
    commit: command.commit || filtered,
    haptic: false,
    clearHighlight: false,
    toast: command.toast,
    ran: true,
    command,
    filtered,
  }
}
