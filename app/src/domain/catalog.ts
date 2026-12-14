/**
 * The unit catalog: units parsed from nexus/data.js plus the user configuration, and the
 * predicates every other domain module uses. A port of nexus/app.js §01–03 (no DOM).
 */
import {
  AUTO_COST_SLOT_IDS,
  AUTO_COST_SLOT_SET,
  ATOM_HASH,
  CATEGORY_TABS,
  CONDITION_ONLY_RECIPE_IDS,
  GRADE_ORDER,
  IGNORE_PARSE_RECIPES,
  POLICY,
  SORTING_ORDER,
  clean,
  getGradeIndex,
  type UnitId,
} from './system'

export type UnitRow = readonly [name: string, grade: string, category: string, recipe: string, cost: string]

export interface UserConfig {
  readonly 도구유닛?: Readonly<Record<string, readonly string[]>>
  readonly 유닛정보?: Readonly<Record<string, readonly string[]>>
  readonly '검색·선택 설정'?: {
    readonly '1회선택'?: readonly string[]
    readonly 검색제외?: readonly string[]
    readonly 최대수량?: Readonly<Record<string, number | string>>
  }
  readonly 도감표시추가?: readonly string[]
  readonly 정수계산제외?: readonly string[]
  readonly 특수조건?: Readonly<Record<string, string>>
}

export interface RecipePart {
  /** clean() of the child name. */
  readonly id: UnitId
  readonly qty: number
  /** Raw condition text inside the parentheses, '' when absent. */
  readonly cond: string
}

export interface CostPart {
  /** Atom id (auto-cost ids are matched by substring, as in legacy). */
  readonly key: string
  readonly qty: number
}

export interface Unit {
  readonly id: UnitId
  readonly name: string
  readonly grade: string
  readonly category: string
  readonly recipe: string
  readonly cost: string
  /** Position in nexus/data.js among real (non-reserve) units; drives tie-breaks. */
  readonly index: number
  readonly parsedRecipe: readonly RecipePart[]
  readonly parsedCost: readonly CostPart[]
  /** Σ qty over parsedCost. */
  readonly totalCostScore: number
  /** parsedCost restricted to the auto-cost slots (갓오타, 메시브, 자동포탑). */
  readonly parsedAutoCosts: readonly CostPart[]
}

export class CatalogError extends Error {
  readonly code: 'E1003' | 'E1005'
  readonly details: unknown
  constructor(code: 'E1003' | 'E1005', message: string, details?: unknown) {
    super(message)
    this.name = 'CatalogError'
    this.code = code
    this.details = details
  }
}

export interface Catalog {
  /** Units by id, in data.js order. */
  readonly units: ReadonlyMap<UnitId, Unit>
  /** Units in data.js order. */
  readonly unitList: readonly Unit[]
  /** parent id → tool ids (needed once per parent). */
  readonly tools: Readonly<Record<UnitId, readonly UnitId[]>>
  readonly restrictedIds: ReadonlySet<UnitId>
  readonly oneTimeIds: ReadonlySet<UnitId>
  readonly visibleExceptionIds: ReadonlySet<UnitId>
  readonly essenceExcludeIds: ReadonlySet<UnitId>
  readonly qtyCaps: Readonly<Record<UnitId, number>>
  /** Raw HTML snippets from the 특수조건 config (absent today, so empty). */
  readonly specialConditions: Readonly<Record<UnitId, string>>
  /** Card notes from 유닛정보 (non-empty strings only). */
  readonly unitNotes: ReadonlyMap<UnitId, readonly string[]>

  get(id: UnitId): Unit | undefined
  has(id: UnitId): boolean
  isRestricted(id: UnitId): boolean
  isOneTime(unit: Unit | undefined): boolean
  /** 0 for unknown ids, then the 최대수량 cap, then 1 for one-time units, else 16. */
  getUnitQtyLimit(id: UnitId): number
  /** parseInt(qty); ≤0 or NaN gives 0; otherwise min(qty, limit). */
  normalizeUnitQty(id: UnitId, qty: unknown): number
  isTool(parent: UnitId, child: UnitId): boolean
  getToolNeed(parent: UnitId): readonly UnitId[]
  /** Grade ≥ 레전드, or listed in 도감표시추가. */
  isUnitboardVisible(unit: Unit | undefined): boolean
  /** Visible and not restricted. */
  isSelectableUnitboardUnit(unit: Unit | undefined): boolean
  /** Cart order: one-time first, grade desc, sorting order desc, cost desc, name. */
  compareForDisplay(a: Unit, b: Unit): number
  /** Checklist order: grade desc, sorting order desc, name. */
  compareByChecklistPriority(a: Unit, b: Unit): number
  compareByGradeName(a: Unit, b: Unit): number
  /**
   * Unit board order: grade desc, sorting order desc, one-time first, cost desc, name (legacy
   * getUnitboardSort; two one-time units compare as -1 both ways, kept for identical sorting).
   */
  compareForUnitboard(a: Unit, b: Unit): number
}

const RESERVE_NAME = /^(?:예비슬롯|에비슬롯)(?:_|$)/

export function isReserveUnitName(name: string): boolean {
  return RESERVE_NAME.test(clean(name))
}

/** Splits a recipe on "+" outside brackets (legacy splitRecipe, including its fallback). */
export function splitRecipe(recipe: string): string[] {
  const parts: string[] = []
  let current = ''
  let depth = 0
  for (const char of recipe) {
    if (char === '(' || char === '[') depth++
    else if (char === ')' || char === ']') depth = Math.max(0, depth - 1)
    if (char === '+' && depth === 0) {
      if (current.trim()) parts.push(current.trim())
      current = ''
    } else current += char
  }
  if (current.trim()) parts.push(current.trim())
  if (depth > 0 && parts.length === 1 && recipe.includes('+')) {
    return recipe
      .split('+')
      .map((s) => s.trim())
      .filter(Boolean)
  }
  return parts
}

/** Matches `Name(cond)[qty]`; groups: 1 name, 2 cond, 3 qty. */
export function parseRecipePart(part: string): RegExpMatchArray | null {
  // Kept byte-identical to the legacy pattern (nexus/app.js parseRecipePart).
  return part.match(/^([^\(\[]+)(?:\(([^)]+)\))?(?:\[(\d+)\])?$/)
}

function userConfigMap<T>(map: Readonly<Record<string, T>> | undefined): Record<string, T> {
  return Object.fromEntries(Object.entries(map ?? {}).map(([name, value]) => [clean(name), value]))
}

function userConfigIds(names: readonly string[] | undefined): Set<UnitId> {
  return new Set((Array.isArray(names) ? names : []).map(clean))
}

function parseCost(cost: string): CostPart[] {
  const parts: CostPart[] = []
  if (!cost || IGNORE_PARSE_RECIPES.includes(cost)) return parts
  for (const piece of cost.replace(/\//g, '+').split('+')) {
    const m = piece.match(/(.+?)\[(\d+)\]/)
    const cName = clean(m ? (m[1] ?? '').trim() : piece.trim())
    const qty = m ? parseInt(m[2] ?? '', 10) : 1
    const autoKey = AUTO_COST_SLOT_IDS.find((k) => k === cName || cName.includes(k))
    const key = autoKey ?? (ATOM_HASH[cName] || cName)
    parts.push({ key, qty })
  }
  return parts
}

function parseRecipe(id: UnitId, recipe: string): RecipePart[] {
  const parts: RecipePart[] = []
  if (!recipe || IGNORE_PARSE_RECIPES.includes(recipe) || CONDITION_ONLY_RECIPE_IDS.has(id)) return parts
  for (const piece of splitRecipe(recipe)) {
    const m = parseRecipePart(piece)
    if (m) parts.push({ id: clean(m[1]), qty: m[3] ? parseInt(m[3], 10) : 1, cond: m[2] || '' })
  }
  return parts
}

/** Builds the catalog. Throws CatalogError E1003 (no data) or E1005 (duplicate unit names). */
export function createCatalog(rows: readonly UnitRow[] | undefined, config: UserConfig = {}): Catalog {
  if (!Array.isArray(rows)) throw new CatalogError('E1003', 'UNIT_DATABASE load failed')

  const positions = new Map<UnitId, { name: string; positions: number[] }>()
  rows.forEach((row, index) => {
    if (isReserveUnitName(row[0])) return
    const id = clean(row[0])
    const entry: { name: string; positions: number[] } = positions.get(id) ?? { name: row[0], positions: [] }
    entry.positions.push(index + 1)
    positions.set(id, entry)
  })
  const duplicates = [...positions.values()].filter((entry) => entry.positions.length > 1)
  if (duplicates.length) throw new CatalogError('E1005', 'nexus/data.js에 중복된 유닛명이 있습니다.', duplicates)

  const units = new Map<UnitId, Unit>()
  for (const row of rows) {
    if (isReserveUnitName(row[0])) continue
    const id = clean(row[0])
    const parsedCost = parseCost(row[4])
    units.set(id, {
      id,
      name: row[0],
      grade: row[1] || GRADE_ORDER[0],
      category: row[2] || CATEGORY_TABS[0].key,
      recipe: row[3],
      cost: row[4],
      index: units.size,
      parsedRecipe: parseRecipe(id, row[3]),
      parsedCost,
      totalCostScore: parsedCost.reduce((sum, part) => sum + (part.qty || 0), 0),
      parsedAutoCosts: parsedCost.filter((part) => AUTO_COST_SLOT_SET.has(part.key)),
    })
  }

  const selection = config['검색·선택 설정'] ?? {}
  const tools: Record<UnitId, UnitId[]> = Object.fromEntries(
    Object.entries(userConfigMap(config.도구유닛))
      .filter(([, list]) => Array.isArray(list))
      .map(([id, list]) => [id, list.map(clean)]),
  )
  const restrictedIds = userConfigIds(selection.검색제외)
  const oneTimeIds = userConfigIds(selection['1회선택'])
  const visibleExceptionIds = userConfigIds(config.도감표시추가)
  const essenceExcludeIds = userConfigIds(config.정수계산제외)
  const qtyCaps: Record<UnitId, number> = Object.fromEntries(
    Object.entries(userConfigMap(selection.최대수량))
      .map(([id, cap]) => [id, parseInt(String(cap), 10)] as const)
      .filter(([, cap]) => Number.isFinite(cap) && cap > 0),
  )
  const specialConditions = userConfigMap(config.특수조건)
  const unitNotes = new Map<UnitId, readonly string[]>(
    Object.entries(userConfigMap(config.유닛정보))
      .filter(([id, notes]) => id && Array.isArray(notes))
      .map(([id, notes]) => [id, notes.filter((note) => typeof note === 'string' && note.trim())] as const)
      .filter(([, notes]) => notes.length > 0),
  )

  const oneTimeMinGradeIndex = GRADE_ORDER.indexOf(POLICY.oneTimeMinGrade)
  const unitboardMinGradeIndex = getGradeIndex(POLICY.minGradeForSearch)
  const sortOrder = (unit: Unit) => SORTING_ORDER[unit.name] || 0

  const catalog: Catalog = {
    units,
    unitList: [...units.values()],
    tools,
    restrictedIds,
    oneTimeIds,
    visibleExceptionIds,
    essenceExcludeIds,
    qtyCaps,
    specialConditions,
    unitNotes,
    get: (id) => units.get(id),
    has: (id) => units.has(id),
    isRestricted: (id) => restrictedIds.has(id),
    isOneTime: (unit) => !!unit && (oneTimeIds.has(unit.id) || getGradeIndex(unit.grade) >= oneTimeMinGradeIndex),
    getUnitQtyLimit(id) {
      const unit = units.get(id)
      if (!unit) return 0
      const cap = qtyCaps[clean(id)] || 0
      if (cap > 0) return cap
      return catalog.isOneTime(unit) ? 1 : POLICY.maxUnitCapacity
    },
    normalizeUnitQty(id, qty) {
      const n = parseInt(String(qty), 10)
      if (!Number.isFinite(n) || n <= 0) return 0
      const limit = catalog.getUnitQtyLimit(id)
      return limit > 0 ? Math.min(n, limit) : 0
    },
    isTool: (parent, child) => !!tools[parent]?.includes(child),
    getToolNeed: (parent) => tools[parent] ?? [],
    isUnitboardVisible: (unit) =>
      !!unit && (getGradeIndex(unit.grade) >= unitboardMinGradeIndex || visibleExceptionIds.has(clean(unit.id))),
    isSelectableUnitboardUnit: (unit) => catalog.isUnitboardVisible(unit) && !!unit && !restrictedIds.has(unit.id),
    compareForDisplay: (a, b) =>
      (catalog.isOneTime(b) ? 1 : 0) - (catalog.isOneTime(a) ? 1 : 0) ||
      getGradeIndex(b.grade) - getGradeIndex(a.grade) ||
      sortOrder(b) - sortOrder(a) ||
      (b.totalCostScore || 0) - (a.totalCostScore || 0) ||
      (a.name || '').localeCompare(b.name || ''),
    compareByChecklistPriority: (a, b) =>
      getGradeIndex(b.grade) - getGradeIndex(a.grade) || sortOrder(b) - sortOrder(a) || a.name.localeCompare(b.name),
    compareByGradeName: (a, b) => getGradeIndex(b.grade) - getGradeIndex(a.grade) || a.name.localeCompare(b.name),
    compareForUnitboard: (a, b) =>
      getGradeIndex(b.grade) - getGradeIndex(a.grade) ||
      sortOrder(b) - sortOrder(a) ||
      (catalog.isOneTime(a) ? -1 : catalog.isOneTime(b) ? 1 : 0) ||
      (b.totalCostScore || 0) - (a.totalCostScore || 0) ||
      a.name.localeCompare(b.name),
  }
  return catalog
}
