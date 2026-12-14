/**
 * Fixed rules of the NEXUS domain, ported verbatim from nexus/app.js (SYSTEM_CONFIG and the
 * constants next to it). Nothing here depends on the unit data.
 */

export type UnitId = string

export const GRADE_ORDER = ['기초', '매직', '레어', '에픽', '유니크', '헬', '레전드', '히든', '고유히든', '슈퍼히든'] as const
export type Grade = (typeof GRADE_ORDER)[number]

const GRADE_INDEX = new Map<string, number>(GRADE_ORDER.map((grade, index) => [grade, index]))

/** Index in GRADE_ORDER; unknown grades rank below everything (-99), as in legacy. */
export function getGradeIndex(grade: string | undefined): number {
  return (grade !== undefined ? GRADE_INDEX.get(grade) : undefined) ?? -99
}

/** CSS custom property for each grade's color (nexus/style.css :root). */
export const GRADE_COLORS: Readonly<Record<string, string>> = {
  기초: 'var(--grade-basic)',
  매직: 'var(--grade-magic)',
  레어: 'var(--grade-rare)',
  에픽: 'var(--grade-epic)',
  유니크: 'var(--grade-unique)',
  헬: 'var(--grade-hell)',
  레전드: 'var(--grade-legend)',
  히든: 'var(--grade-hidden)',
  고유히든: 'var(--grade-unique-hidden)',
  슈퍼히든: 'var(--grade-super)',
  스킬사용: 'var(--grade-skill-use)',
}

export const CATEGORY_TABS = [
  { key: '테바', name: '테바' },
  { key: '테메', name: '테메' },
  { key: '토바', name: '토바' },
  { key: '토메', name: '토메' },
  { key: '저그', name: '저그' },
  { key: '중립', name: '중립' },
  { key: '혼종', name: '혼종' },
] as const
export type CategoryKey = (typeof CATEGORY_TABS)[number]['key']

/** Category → essence group. */
export const ESSENCE_MAPPING: Readonly<Record<string, string>> = {
  테바: '코랄',
  테메: '코랄',
  토바: '아이어',
  토메: '아이어',
  저그: '제루스',
  중립: '제루스',
  혼종: '혼종',
}

/** Extra sort weight by display name. */
export const SORTING_ORDER: Readonly<Record<string, number>> = { 아몬: 100, 나루드: 97 }

export const POLICY = {
  maxUnitCapacity: 16,
  oneTimeMinGrade: '슈퍼히든',
  hiddenGroupMinGrade: '히든',
  minGradeForChecklist: '레어',
  hideCompletedExcludeGroups: ['최종 목표'],
  minGradeForSearch: '레전드',
} as const

export interface GroupDef {
  readonly id: 'group-target' | 'group-special' | 'group-upper-hidden' | 'group-basic-hidden'
  readonly pid: 'grid-target' | 'grid-special' | 'grid-upper-hidden' | 'grid-basic-hidden'
  readonly title: string
  readonly resetLevel: 5 | 4 | 3 | 2
  readonly isCol: boolean
  readonly alwaysShow: boolean
  readonly alwaysOpen: boolean
  readonly resetLabel: string
}

export const GROUP_DEFS: readonly GroupDef[] = [
  { id: 'group-target', pid: 'grid-target', title: '최종 목표', resetLevel: 5, isCol: false, alwaysShow: false, alwaysOpen: true, resetLabel: '최종 복구' },
  { id: 'group-special', pid: 'grid-special', title: '직속 재료', resetLevel: 4, isCol: false, alwaysShow: false, alwaysOpen: true, resetLabel: '직속 복구' },
  { id: 'group-upper-hidden', pid: 'grid-upper-hidden', title: '히든 재료', resetLevel: 3, isCol: true, alwaysShow: false, alwaysOpen: false, resetLabel: '히든 복구' },
  { id: 'group-basic-hidden', pid: 'grid-basic-hidden', title: '기본 재료', resetLevel: 2, isCol: true, alwaysShow: false, alwaysOpen: false, resetLabel: '기본 복구' },
]

/** The 21 base materials of the cost board ("raw" names; all are already whitespace-free). */
export const COSTBOARD_ATOMS = [
  '전쟁광', '스파르타중대', '암흑광전사', '암흑파수기', '원시바퀴',
  '저격수', '코브라', '암흑고위기사', '암흑추적자', '변종가시지옥',
  '망치경호대', '공성파괴단', '암흑집정관', '암흑불멸자', '원시히드라',
  '땅거미지뢰', '자동포탑', '우르사돈암', '우르사돈수', '갓오타', '메시브',
] as const

/** Cost board slots; the [갓오타, 메시브] pair is replaced by 공허포격기 for display. */
export const COSTBOARD_SLOTS: readonly { readonly atoms: readonly string[] }[] = [
  { atoms: ['전쟁광'] }, { atoms: ['스파르타중대'] }, { atoms: ['암흑광전사'] }, { atoms: ['암흑파수기'] }, { atoms: ['원시바퀴'] },
  { atoms: ['저격수'] }, { atoms: ['코브라'] }, { atoms: ['암흑고위기사'] }, { atoms: ['암흑추적자'] }, { atoms: ['변종가시지옥'] },
  { atoms: ['망치경호대'] }, { atoms: ['공성파괴단'] }, { atoms: ['암흑집정관'] }, { atoms: ['암흑불멸자'] }, { atoms: ['원시히드라'] },
  { atoms: ['갓오타', '메시브'] }, { atoms: ['땅거미지뢰'] }, { atoms: ['자동포탑'] }, { atoms: ['우르사돈수'] }, { atoms: ['우르사돈암'] },
]

export const IGNORE_PARSE_RECIPES: readonly string[] = ['미발견', '없음', '']

/** Units whose recipe only carries conditions and is never parsed. */
export const CONDITION_ONLY_RECIPE_IDS: ReadonlySet<UnitId> = new Set(['데하카의오른팔'])

export const VOID_RAY_ATOM = '공허포격기'

/** Old-save compatibility list, also used by the full-materials view. Holds the raw name "ARES". */
export const LEGACY_COMPLETION_ATOMS = [
  '죽음의머리', '검은망치', '광전사석상', '교란기', '라바사우르스',
  '악령', 'ARES', '정화자사도', '선동자', '브루탈리스크',
  '짐레이너', '대천사', '제라툴', '거신', '케리건',
  '스투코프', '오딘', '혼종파멸자', '분노수호자', '혼종약탈자',
] as const

/** Saved ids that were renamed (after clean()). */
export const UNIT_ID_ALIASES: Readonly<Record<string, string>> = { 테사다르: '태사다르', 케이다란초석: '케이다린초석' }

/** Interaction timings and limits (legacy APP_INTERNAL). */
export const APP_INTERNAL = {
  maxLoopQueue: 1000,
  hapticDuration: 15,
  completeLockDelay: 300,
  accelInterval: 80,
  accelMinInterval: 20,
  accelDecreaseStep: 5,
  accelStepUnit: 6,
  accelShiftMultiplier: 5,
  holdStartDelay: 400,
  mouseAfterTouchDelay: 500,
  fontHoldStartDelay: 600,
  fontHoldRepeatDelay: 300,
  fontScaleMin: 0.8,
  fontScaleMax: 2.0,
  fontScaleStep: 0.05,
  restoreAllResetDelay: 1500,
  restoreAllPendingDelay: 2000,
} as const

/** Whitespace removed, lower-cased: the id of a unit or material name. */
export function clean(value: unknown): string {
  return value ? String(value).replace(/\s+/g, '').toLowerCase() : ''
}

/** clean() plus the rename aliases; used for saves, favorites and search input. */
export function normalizeSavedId(value: unknown): string {
  const normalized = typeof value === 'string' ? clean(value) : ''
  return UNIT_ID_ALIASES[normalized] ?? normalized
}

/** Auto-completed cost slots (갓오타, 메시브, 자동포탑) as ids. */
export const AUTO_COST_SLOT_IDS: readonly UnitId[] = ['갓오타', '메시브', '자동포탑'].map(clean)
export const AUTO_COST_SLOT_SET: ReadonlySet<UnitId> = new Set(AUTO_COST_SLOT_IDS)
/** Recipe requirements that always count as satisfied (도우미 too, but only in checklist view). */
export const AUTO_RECIPE_REQUIREMENT_SET: ReadonlySet<UnitId> = new Set(['갓오타', '메시브'].map(clean))
export const HELPER_ID: UnitId = clean('도우미')
export const VOID_RAY_ID: UnitId = clean(VOID_RAY_ATOM)
export const LEGACY_COMPLETION_ATOM_IDS: ReadonlySet<UnitId> = new Set(LEGACY_COMPLETION_ATOMS.map(clean))

/** Ids whose completion progress may be stored even when they are not units (legacy rule). */
export const COSTBOARD_COMPLETION_ID_SET: ReadonlySet<UnitId> = new Set([
  ...COSTBOARD_ATOMS.map(clean),
  ...AUTO_COST_SLOT_SET,
  ...LEGACY_COMPLETION_ATOM_IDS,
  HELPER_ID,
  VOID_RAY_ID,
])

/** clean(atom) → raw atom name, for the cost board atoms (legacy ATOM_HASH). */
export const ATOM_HASH: Readonly<Record<string, string>> = Object.fromEntries(COSTBOARD_ATOMS.map((atom) => [clean(atom), atom]))
const LEGACY_COMPLETION_RAW_MAP: Readonly<Record<string, string>> = Object.fromEntries(
  LEGACY_COMPLETION_ATOMS.map((atom) => [clean(atom), atom]),
)
const AUTO_COST_RAW_MAP: Readonly<Record<string, string>> = Object.fromEntries(
  ['갓오타', '메시브', '자동포탑'].map((id) => [clean(id), id]),
)

/** Raw atom name for a clean id (identity except "ares" → "ARES"); legacy getCostboardAtomRawName. */
export function getCostboardAtomRawName(id: UnitId): string {
  return ATOM_HASH[id] || LEGACY_COMPLETION_RAW_MAP[id] || AUTO_COST_RAW_MAP[id] || id
}

export type CartTab = 'active' | 'paused' | 'done'
export const CART_TABS: readonly CartTab[] = ['active', 'paused', 'done']
export function isValidCartTab(value: unknown): value is CartTab {
  return typeof value === 'string' && (CART_TABS as readonly string[]).includes(value)
}

/** The view a state change happens in; some legacy rules depend on it (도우미). */
export type NexusView = 'unitboard' | 'checklist'
