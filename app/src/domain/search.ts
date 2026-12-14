/**
 * Unit search, suggestions and the `/`-separated selection command (nexus/app.js §04:
 * unitSearchKeys, findUnitFlexible, setupSearchEngine's suggestion list, processCommand).
 */
import type { Catalog, Unit } from './catalog'
import { setActiveUnitQty } from './mutations'
import { NO_OP, toInt, UPDATED, type NexusContext, type NexusState, type OpResult, type Toast, type TranslateText } from './state'
import { POLICY, clean, normalizeSavedId, type UnitId } from './system'

const englishKeyCache = new WeakMap<TranslateText, Map<UnitId, readonly string[]>>()

/**
 * Search keys of a unit: its id, plus clean(translate(name)) in English when it differs
 * (legacy unitSearchKeys; `translate` is given only while English is displayed).
 */
export function unitSearchKeys(unit: Unit, translate?: TranslateText): readonly string[] {
  if (!translate) return [unit.id]
  let cache = englishKeyCache.get(translate)
  if (!cache) englishKeyCache.set(translate, (cache = new Map()))
  let keys = cache.get(unit.id)
  if (!keys) {
    const english = clean(translate(unit.name))
    keys = english && english !== unit.id ? [unit.id, english] : [unit.id]
    cache.set(unit.id, keys)
  }
  return keys
}

/** Smallest index of `query` in any search key, or -1 (legacy unitMatchIndex). */
export function unitMatchIndex(unit: Unit, query: string, translate?: TranslateText): number {
  return unitSearchKeys(unit, translate).reduce((best, key) => {
    const index = key.indexOf(query)
    return index >= 0 && (best < 0 || index < best) ? index : best
  }, -1)
}

/**
 * Resolves a typed name to a visible unit (legacy findUnitFlexible): an exact key wins at
 * once, otherwise the best partial match scores 100 − 10·index − (key − query length), first
 * unit in data order on ties. Restricted units can match; invisible ones (e.g. ARES) cannot.
 */
export function findUnitFlexible(cat: Catalog, rawName: unknown, translate?: TranslateText): Unit | null {
  const cleaned = normalizeSavedId(rawName)
  if (!cleaned) return null
  let best: Unit | null = null
  let bestScore = -1
  for (const unit of cat.unitList) {
    if (!cat.isUnitboardVisible(unit)) continue
    for (const key of unitSearchKeys(unit, translate)) {
      if (key === cleaned) return unit
      if (key.includes(cleaned)) {
        const score = 100 - key.indexOf(cleaned) * 10 - (key.length - cleaned.length)
        if (score > bestScore) {
          bestScore = score
          best = unit
        }
      }
    }
  }
  return best
}

const searchableCache = new WeakMap<Catalog, readonly Unit[]>()

/** Units the suggestion list can offer: visible and not restricted, in data order. */
export function getSearchableUnits(cat: Catalog): readonly Unit[] {
  let units = searchableCache.get(cat)
  if (!units) searchableCache.set(cat, (units = cat.unitList.filter((unit) => cat.isUnitboardVisible(unit) && !cat.isRestricted(unit.id))))
  return units
}

/** Maximum number of suggestions legacy lists. */
export const SUGGESTION_LIMIT = 8

/**
 * Suggestions for the search input (legacy renderSuggestions): the query is the text after
 * the last '/' and before '*'; matches sort by match index, then id length.
 */
export function getSearchSuggestions(cat: Catalog, inputValue: string, translate?: TranslateText, limit = SUGGESTION_LIMIT): Unit[] {
  const command = inputValue.slice(inputValue.lastIndexOf('/') + 1)
  const [unitName] = command.split('*', 1)
  const query = normalizeSavedId(unitName)
  if (!query) return []
  const matches = getSearchableUnits(cat).filter((unit) => unitMatchIndex(unit, query, translate) >= 0)
  matches.sort((a, b) => unitMatchIndex(a, query, translate) - unitMatchIndex(b, query, translate) || a.id.length - b.id.length)
  return matches.slice(0, limit)
}

/**
 * Input value after picking a suggestion (legacy selectSuggestion): replaces the last command
 * segment's name and keeps its '*qty'. Pass the name as displayed (English in English mode).
 */
export function applySuggestion(inputValue: string, name: string): string {
  const commandStart = inputValue.lastIndexOf('/') + 1
  const quantityStart = inputValue.indexOf('*', commandStart)
  const quantity = quantityStart < 0 ? '' : inputValue.slice(quantityStart)
  return inputValue.slice(0, commandStart) + name + quantity
}

export interface CommandResult extends OpResult {
  /** The input was blank: legacy did nothing at all (no clear, no toast). */
  readonly blank: boolean
  /** Parts that selected a unit (legacy successCount; counted even when the cap left the qty unchanged). */
  readonly matched: number
  /** Parts that resolved to a restricted unit (ignored). */
  readonly restricted: number
  /** Parts with a name that resolved to nothing. Empty names ('*3') are skipped and not counted. */
  readonly notFound: number
  /** active or paused actually changed. */
  readonly changed: boolean
  /** Legacy empties the search input for any non-blank command, success or not (presets too). */
  readonly clearInput: boolean
  /** Legacy switches to the unit board view when anything matched. */
  readonly switchToUnitboard: boolean
}

export const RESTRICTED_COMMAND_TOAST: Toast = { message: '선택제한 유닛입니다.', type: 'warn' }
export const NOT_FOUND_COMMAND_TOAST: Toast = { message: '유닛을 찾을 수 없습니다.', type: 'warn' }

/**
 * Runs a selection command such as `나루드*2/아몬` (legacy processCommand): each part adds its
 * qty (NaN or < 1 → 1, capped at 16, then the unit limit) to the selection. Partial failures
 * are silent; only a command where nothing matched shows a toast.
 */
export function processCommand(ctx: NexusContext, state: NexusState, value: string): CommandResult {
  if (!value.trim()) {
    return { ...NO_OP, blank: true, matched: 0, restricted: 0, notFound: 0, changed: false, clearInput: false, switchToUnitboard: false }
  }
  let matched = 0
  let restricted = 0
  let notFound = 0
  let changed = false
  value
    .split('/')
    .filter((part) => part.trim())
    .forEach((part) => {
      const pieces = part.split('*')
      const targetName = pieces[0]!.trim()
      if (!targetName) return
      const qtyRaw = toInt(pieces[1])
      const qty = Number.isNaN(qtyRaw) || qtyRaw < 1 ? 1 : Math.min(qtyRaw, POLICY.maxUnitCapacity)
      const match = findUnitFlexible(ctx.cat, targetName, ctx.translate)
      if (!match) {
        notFound++
        return
      }
      if (ctx.cat.isRestricted(match.id)) {
        restricted++
        return
      }
      const before = state.active.get(match.id)
      const wasPaused = state.paused.has(match.id)
      if (setActiveUnitQty(ctx.cat, state, match.id, qty, { add: true }) && (wasPaused || state.active.get(match.id) !== before)) {
        changed = true
      }
      matched++
    })
  const counts = { blank: false, matched, restricted, notFound, changed, clearInput: true }
  if (matched > 0) return { ...UPDATED, ...counts, switchToUnitboard: true }
  return { ...NO_OP, toast: restricted > 0 ? RESTRICTED_COMMAND_TOAST : NOT_FOUND_COMMAND_TOAST, ...counts, switchToUnitboard: false }
}
