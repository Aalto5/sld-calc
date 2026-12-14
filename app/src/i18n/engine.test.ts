/**
 * Differential tests: src/i18n/engine.ts against the legacy common/i18n.js, run in a VM
 * (tests/legacy/i18n-harness.ts). Every corpus must translate byte-identically; a traced
 * legacy instance proves the corpora reach every branch of the legacy pure path.
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import dictionary from 'virtual:nexus-legacy/i18n-en'
import { NEXUS_USER_CONFIG, UNIT_DATABASE } from 'virtual:nexus-legacy/data'
import { REPO_ROOT, fromLegacy, loadLegacyNexus } from '../../tests/legacy/harness'
import { loadLegacyI18n, traceLegacyI18n, type LegacyDictionaryInput } from '../../tests/legacy/i18n-harness'
import { CATEGORY_TABS, ESSENCE_MAPPING, GRADE_ORDER, POLICY, clean } from '~/domain/system'
import { createTranslator, type TextTranslator } from './engine'
import type { LegacyDictionary } from './language'
import uiStrings from './__fixtures__/legacy-ui-strings.json'

const legacy = loadLegacyI18n()
const translate = createTranslator(dictionary)

/** [input, port, legacy] for every input whose port output differs from legacy. */
function mismatches(inputs: Iterable<string>, port: TextTranslator, reference: (text: string) => string) {
  const out: [string, string, string][] = []
  for (const input of inputs) {
    const ported = port(input)
    const expected = reference(input)
    if (ported !== expected) out.push([input, ported, expected])
  }
  return out
}

function expectParity(inputs: readonly string[], port: TextTranslator = translate, reference: (text: string) => string = legacy.translate) {
  const diff = mismatches(inputs, port, reference)
  expect(diff.slice(0, 20), `${diff.length} of ${inputs.length} inputs differ`).toEqual([])
}

/** How many inputs the legacy engine actually changes (guards against a vacuous corpus). */
function changedCount(inputs: readonly string[]) {
  return inputs.filter((input) => legacy.translate(input) !== input).length
}

const unique = (items: Iterable<string>) => [...new Set(items)]
const fill = (source: string, value: (slot: number) => string) => source.replace(/\{(\d+)\}/g, (_, slot: string) => value(Number(slot)))

/* ── corpora ─────────────────────────────────────────────────────────────── */

const textKeys = Object.keys(dictionary.text)
const patternSources = dictionary.patterns.map(([source]) => source)

// Whitespace as it reaches the translator from markup, attributes and data.
const WHITESPACE_VARIANTS: ((text: string) => string)[] = [
  (s) => `  ${s}  `,
  (s) => `\n\t${s}\r\n`,
  (s) => `\u00a0${s}\u3000`,
  (s) => `\ufeff${s}\u2028`,
  (s) => s.replace(/ /g, '  '),
  (s) => s.replace(/ /g, '\n'),
  (s) => s.replace(/ /g, '\u00a0'),
  (s) => s.replace(/ /g, ' \t '),
]

// Slot values: numbers, Korean amounts, Korean and mixed text, values that start or end in
// Hangul (pattern boundary rules), nested patterns, joined text, empty and symbols.
const FILLERS = [
  '3', '12', '1,234', '-5', '+7', '0.5', '12.5%', '×2', '3만', '1.5억', '2조', '1,000만', '-3.5억',
  '유닛 보드', '전쟁광', '코랄', '최종 목표', '나루드', '고행', 'Alpha', 'SC2', 'SC2 핸들', 'A3 전쟁광', '전쟁광 3',
  '개인', '인전', '3종', '룬 3', '전쟁광 · 저격수', '', ' ', '✓', '🔥', '(괄호)', '"따옴표"', '가나 다라: 마바', 'ㅋ',
]

function patternInputs(sources: readonly string[]) {
  const out: string[] = []
  for (const source of sources) {
    for (const filler of FILLERS) out.push(fill(source, () => filler))
    for (const shift of [1, 5, 11, 17, 23]) out.push(fill(source, (slot) => FILLERS[(shift + slot * 7) % FILLERS.length]!))
    // Near misses: extra text around an instance, or a literal cut short.
    const instance = fill(source, () => '3')
    out.push(`${instance}요`, `ㅋ${instance}`, `${instance} 외`, instance.slice(0, -1), instance.slice(1), source)
  }
  return unique(out)
}

const slotCount = (source: string) => source.match(/\{\d+\}/g)?.length ?? 0

// Multi-slot instances where a slot value repeats the literal that follows the slot, so the
// slot could end at either copy: legacy's lazy slots end at the first one that fits.
function ambiguousInputs(sources: readonly string[]) {
  const out: string[] = []
  for (const source of sources) {
    const parts = source.split(/(\{\d+\})/)
    // Slots sit at odd indexes; the end anchor fixes where the last one ends.
    for (let k = 1; k < parts.length - 2; k += 2) {
      for (const [x, y] of [['3', '3'], ['A', 'B'], ['3', '유닛'], ['유닛', '3']]) {
        out.push(parts.map((part, i) => (i % 2 === 0 ? part : i === k ? `${x}${parts[k + 1]}${y}` : '7')).join(''))
      }
    }
  }
  return unique(out)
}

// Every separator between pieces that hold weaker separators, numbers, patterns or particles:
// the level that splits first decides which piece a pattern or dictionary entry gets to see.
const SEPARATORS = [' · ', '\n', '. ', '! ', '? ', ' | ', ' / ', ' → ', ' ⇄ ', ' - ', ', ', ',', ': ', ' ~ ', ' (', ') ', '「', '」 ', ' "', '" ']
const SEPARATED_PIECES = [
  '유닛 보드', '최종 목표', '3', '전쟁광', '불가, 3', '3 ~ 4, 5개 기록', '조합: 유닛 보드', '특수 조건: 3', '유닛 보드 · 최종 목표',
  '개인전 (3)', '[도구]', '- 고행: 3', '완료했습니다. 다시 시도하세요', '3개 기준', '1.5억', '전쟁광이',
]
const separatorInputs = () =>
  unique(SEPARATORS.flatMap((separator) => SEPARATED_PIECES.flatMap((a) => SEPARATED_PIECES.map((b) => `${a}${separator}${b}`))))

// Values nested 7 to 10 patterns deep, so the innermost one is translated just before, at or
// past the depth limit (past depth 8 only words are looked up). The leaves need a number cut
// off either end, a 만/억 rewrite, a split or a particle.
function deepInputs(sources: readonly string[]) {
  const single = sources.filter((source) => slotCount(source) === 1)
  const leaves = [
    ...sources.flatMap((source) => {
      const instance = fill(source, () => '3')
      return [`${instance} 7`, `+5 ${instance}`]
    }),
    '3만', '유닛 보드 · 최종 목표', '유닛, 최종 목표', '3개 기준', '전쟁광이', '뷁 유닛',
  ]
  const out: string[] = []
  leaves.forEach((leaf, index) => {
    for (const wrapper of ['- 모드 난이도: {0}', single[index % single.length]!]) {
      let text = leaf
      for (let depth = 1; depth <= 10; depth++) {
        text = fill(wrapper, () => text)
        if (depth >= 7) out.push(text)
      }
    }
  })
  return unique(out)
}

const nexus = loadLegacyNexus()
const nx = nexus.nx

// The group descriptions are private to createChecklist, so they are read from its source.
const checklistSource = fs.readFileSync(path.join(REPO_ROOT, 'nexus/checklist.js'), 'utf8')
const groupDescriptions = [...checklistSource.matchAll(/function getGroup(?:Restore|Complete)Description\(level\) \{([\s\S]*?)\n {4}\}/g)].flatMap(
  (match) => [...match[1]!.matchAll(/return '([^']+)'/g)].map((line) => line[1]!),
)

// Stacked condition rows (데하카고치 and condition-only recipes), nexus/app.js formatRecipe.
const stackedCondition = (text: string) =>
  text.trim().replace(/^100R↓저그업20$/, '100R 이하 저그업 20').replace(/↓(?=\S)/g, '↓ ').replace(/([가-힣])(?=\d)/g, '$1 ')

function dataStrings() {
  const out: string[] = []
  for (const [name, grade, category, recipe, cost] of UNIT_DATABASE) {
    out.push(name, grade, category, recipe, cost)
    for (const part of nx.splitRecipe(recipe) as string[]) {
      out.push(part)
      const m = nx.parseRecipePart(part) as RegExpMatchArray | null
      if (!m) continue
      out.push(m[1]!, m[1]!.trim(), `×${m[3] ?? 1}`)
      if (!m[2]) continue
      out.push(m[2], nx.formatConditionText(m[2]))
      for (const condition of m[2].split(',')) out.push(condition.trim(), stackedCondition(condition))
    }
    for (const piece of cost.replace(/\//g, '+').split('+')) out.push(piece, piece.trim())
  }
  const walk = (value: unknown): void => {
    if (typeof value === 'string') out.push(value)
    else if (Array.isArray(value)) value.forEach(walk)
    else if (value && typeof value === 'object') {
      for (const [key, inner] of Object.entries(value)) {
        out.push(key)
        walk(inner)
      }
    }
  }
  walk(NEXUS_USER_CONFIG)
  return unique(out)
}

function derivedLabels() {
  const out: string[] = []
  const presets = fromLegacy(nx.PRESETS) as { label: string; group: string; command: string }[]
  for (const preset of presets) out.push(preset.label, preset.group, preset.command, ...preset.command.split('/'))
  const groups = fromLegacy(nx.GROUP_DEFS) as { title: string; resetLabel: string }[]
  const completeLabels = [...groups.map((group) => group.resetLabel.replace(/복구$/, '완료')), '일괄 완료']
  const resetLabels = [...groups.map((group) => group.resetLabel), '완료 복구']
  out.push(...groups.map((group) => group.title), ...completeLabels, ...resetLabels)
  out.push(...GRADE_ORDER, ...CATEGORY_TABS.map((tab) => tab.name), ...Object.values(ESSENCE_MAPPING), POLICY.oneTimeMinGrade)
  out.push('정보 없음', '특수조건', '[도구]', '재료', '조합 조건', '유닛 정보 복사')

  const units = fromLegacy([...nx.unitMap.values()]) as { id: string; name: string; grade: string; recipe: string }[]
  // Toasts and titles of nexus/app.js and nexus/checklist.js, with real values.
  out.push(
    '선택제한 유닛입니다.',
    '유닛을 찾을 수 없습니다.',
    '복사하지 못했습니다. 브라우저의 클립보드 권한을 확인해주세요.',
    '독립 창이 차단되었습니다. 브라우저의 팝업 허용 설정을 확인해 주세요.',
    '통합 독립 창이 차단되었습니다. 브라우저의 팝업 허용 설정을 확인해 주세요.',
    '독립 창이 차단되었습니다. 브라우저의 팝업 허용 설정을 확인해 주세요. 메뉴에서 차단된 창을 다시 실행할 수 있습니다.',
  )
  for (const count of [0, 1, 3, 12, 33]) {
    out.push(`${count}종 선택 해제됨 · 보류·완료·재료 유지 ✓`, `복구 대상 ${count}종`, `완료 대상 ${count}종`)
    for (const label of completeLabels) out.push(`${label} · ${count}종 완료됨 ✓`)
    for (const label of resetLabels) out.push(`${label} · ${count}종 복구됨 ✓`)
    for (const tab of CATEGORY_TABS) out.push(`${tab.name} · ${count}종 선택됨`)
  }
  // Group button titles: description · count (nexus/checklist.js updateGroupButtons).
  for (const description of groupDescriptions) {
    out.push(description, `${description} · 복구 대상 3종`, `${description} · 복구할 항목 없음`)
    out.push(`${description} · 완료 대상 12종`, `${description} · 완료할 항목 없음`)
  }
  for (const unit of units) {
    out.push(`${unit.name} 정보 복사됨 ✓`, `${unit.name} 정보 복사`, `${unit.name} 즐겨찾기 추가`, `${unit.name} 즐겨찾기 해제`)
    out.push(`${unit.name} 정수정보`, `${unit.name} 조합에 자동 포함 · 직접 선택 불가`, `${unit.name} 표시 정보`)
    // Card copy text as the React card would build it from data (nexus/app.js getUnitCardCopyText).
    const recipe = (nx.splitRecipe(unit.recipe) as string[]).map((part) => {
      const m = nx.parseRecipePart(part) as RegExpMatchArray | null
      if (!m) return part
      const child = nx.unitMap.get(clean(m[1]))
      const conditions = m[2] ? `(${nx.formatConditionText(m[2])})` : ''
      return [`${child ? `[${child.grade}] ` : ''}${m[1]!.trim()}${conditions}`, `×${m[3] ?? 1}`].join(' ')
    })
    const notes = (fromLegacy(nx.eval(`CLEAN_UNIT_CONDITIONS.get(${JSON.stringify(unit.id)}) || []`)) as string[]).map((note) =>
      note.replace(/^([^:]+?)\s*:\s*/, '$1: '),
    )
    out.push(
      [`[${unit.grade}] ${unit.name}`, ...notes, ...(recipe.length ? [`조합: ${recipe.join(' + ')}`] : [])].join(' · ').replace(/⇄/g, '↔'),
    )
  }
  return unique(out)
}

// Hand-picked edge cases; each line names what it probes.
const EDGE_CASES = [
  // empty, whitespace only, no Hangul
  '', ' ', '\n', '\u00a0', '   \t\n  ', 'abc', '123', '✓', '🔥🔥', '{0}', '{}', 'Unit Board',
  // 만/억/조 amounts: commas, decimals, signs, spacing, glued Hangul, overflow
  '3만', '-3만', '+3만', '1,234,567만', '1,2,3만', '1,만', '3.14159억', '0.001조', '1.5.3만', '1 만', '1  만', '1만명',
  '1만 명', '만', '만약', '1만2천', '1억2천만', '3 억 5천만', '최대 3만 골드', '피해 1.5억 · 체력 2조', `${'9'.repeat(400)}만`,
  '-0만', '0만', '12만5천', '3만%', '3만.', '(3만)', '3만~5만', '3만/5만', '3억 원', '10조개',
  // a decimal point needs digits after it
  '3.만', '-1.억 유닛', '유닛 2.조', '1,000.만', '.5만', '3..만',
  // Korean number words (no digits)
  '삼만', '삼십만 원', '백만', '천만 다행', '일억', '만 개', '영',
  // mixed Korean and ASCII
  'SC2 핸들', 'XP와 EP', 'DPS 계산기', '레벨10', 'Lv11 전쟁광', '전쟁광A', 'A전쟁광B', '전쟁광(XD↑,200%↑)', 'X등급 유닛',
  '공격력 증가3 10', '10 공격력 증가', '3 전쟁광', '전쟁광 3', '1.5 최종 목표', '최종 목표 +5', '유닛 보드 12.5%', '3 × 유닛',
  // emoji and symbols
  '전쟁광 🔥', '✓ 완료', '👍🏻 좋아요', '⭐ 최종 목표 ⭐', '✓ 달성', '〈 이전', '♥유닛♥',
  // jamo and syllable boundaries
  'ㄱ', 'ㅋㅋㅋ', 'ㆎ', '힣', '가', '기', '기기', '기 기', 'ㄱㄴ 가나',
  // code points just outside the Hangul ranges, and whitespace that \s does or does not match
  '꯿', '힤유닛', '유닛㄰보드', '㆏유닛 보드', '가 유닛', '유닛ힰ', '유닛ㆎ보드',
  '\u0085유닛 보드\u0085', '​유닛 보드​', '유닛​보드', '᠎유닛 보드', '유닛 보드 ', '\u000b유닛\u000c보드 ',
  ' 유닛 보드 ',
  // particles after known words
  '유닛은', '유닛을', '유닛으로', '보드에서', '유닛 보드를', '전쟁광이', '전쟁광과 저격수', '나루드만', '이', '은',
  // separators of every level
  '유닛 보드 · 최종 목표', '유닛 보드\n최종 목표', '완료했습니다. 다시 시도하세요!', '완료? 네', '유닛 보드 | 최종 목표',
  '유닛 보드 / 최종 목표', '유닛 보드 → 최종 목표', '유닛 보드 ⇄ 최종 목표', '유닛 보드 - 최종 목표', '유닛 보드, 최종 목표',
  '유닛 보드: 최종 목표', '유닛 보드:최종 목표', '「유닛 보드」', '『최종 목표』', '"유닛 보드"', '“유닛 보드”', "'유닛'", '‘유닛’',
  '<유닛 보드>', '{유닛 보드}', '[유닛 보드]', '(유닛 보드)', '유닛~보드', '유닛·보드', '유닛|보드', '유닛/보드', '유닛→보드',
  // partial pattern matches
  '3종 ', '종', '3종 선택', '통합 종', '통합 3종 외', '통합 3종', '{0}종', '{a}종', '개인전', '개인전 (3)', '3개인', '3개',
  '개', '3개 기준 · 최대 5개 제한', '3개 기준 · 최대 개 제한', '프리셋 적용 완료:', '프리셋 적용 완료: ', '룬', '룬 ',
  // deep nesting (depth limit) and very long strings
  `${'룬 '.repeat(12)}3`,
  `${'프리셋 '.repeat(15)}1`,
  `프리셋 적용 완료: ${'프리셋 '.repeat(10)}3`,
  Array(200).fill('유닛 보드').join(' · '),
  '전쟁광'.repeat(500),
  `${'최종 목표 3만 '.repeat(300)}끝`,
  `a${' '.repeat(4000)}가`,
  `가${' \n\u00a0'.repeat(1000)}목표 `,
  `${' '.repeat(5000)}가${'\n'.repeat(5000)}`,
  Array(300).fill('유닛 보드, 최종 목표: 3만 (테스트) - 완료했습니다.').join(' '),
]

/** Deterministic PRNG (mulberry32): the same corpus on every run. */
function seededRandom(seed: number) {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Seeded random composition of dictionary text, words with particles, pattern instances,
// numbers, separators, whitespace, ASCII, emoji and jamo.
function fuzzStrings(count: number, seed: number) {
  const random = seededRandom(seed)
  const pick = <T,>(list: readonly T[]) => list[Math.floor(random() * list.length)]!
  const words = textKeys.filter((key) => /^[가-힣ㄱ-ㆎ ]+$/.test(key) && key.length <= 16)
  const particles = ['으로', '에서', '에게', '까지', '부터', '이나', '은', '는', '이', '가', '을', '를', '의', '에', '로', '와', '과', '도', '만']
  const numbers = ['3', '12', '1,234', '-5', '+7', '0.5', '12.5%', '×2', '3만', '1.5억', '2조', '10 만', '-3.5억', '1,000만']
  const separators = [' · ', '\n', '. ', '! ', '? ', ' | ', ' / ', ' → ', ' ⇄ ', ' - ', ', ', ': ', ':', '(', ')', '[', ']', '<', '>',
    '「', '」', '『', '』', '"', '“', '”', "'", '‘', '’', '~', '·', '|', '/', '→', '⇄', '{', '}']
  const spaces = [' ', '  ', '\t', '\u00a0', '\u3000', '\u2009']
  const others = ['SC2', 'XP', 'DPS', 'Lv', 'A', 'x', '%', '✓', '🔥', '👍🏻', 'ㅋㅋ', 'ㄱ', '힣', '똠']
  const out: string[] = []
  for (let i = 0; i < count; i++) {
    const length = 1 + Math.floor(random() * 6)
    let text = ''
    for (let j = 0; j < length; j++) {
      const roll = random()
      if (roll < 0.25) text += pick(textKeys)
      else if (roll < 0.35) text += pick(words) + pick(particles)
      else if (roll < 0.45) text += fill(pick(patternSources), () => (random() < 0.5 ? pick(numbers) : pick(words)))
      else if (roll < 0.55) text += pick(numbers)
      else if (roll < 0.75) text += pick(separators)
      else if (roll < 0.9) text += pick(spaces)
      else text += pick(others)
    }
    out.push(text)
  }
  return out
}

// Short strings drawn one character at a time: Hangul (also next to the ends of its ranges),
// jamo, digits and number signs, every separator character, whitespace that \s does and does
// not match, Latin, surrogates, '$', backslashes and slot tokens.
const CHARACTERS = [
  ...'가힣개인전종만억조기의은는이로으와과도룬층회번명유닛', '꯿', '힤', '㄰', '㆏', 'ᄀ', 'ㄱ', 'ㆎ', 'ㅋ', 'ㅏ',
  ...'0139.,%×+-', ' ', ' ', ' ', '\t', '\n', '\r', ' ', '　', '﻿', ' ', ' ', '\u0085', '​', '᠎', '\u000b',
  ...'·|/→⇄~:()[]<>{}「」『』"“”\'‘’!?', ...'aAzZxSC', '😀', '\ud800', '\udc00', '$', '\\', '{0}', '{1}', '$&', '$1',
]

function characterFuzz(count: number, seed: number) {
  const random = seededRandom(seed)
  const out: string[] = []
  for (let i = 0; i < count; i++) {
    let text = ''
    const length = 1 + Math.floor(random() * 14)
    for (let j = 0; j < length; j++) text += CHARACTERS[Math.floor(random() * CHARACTERS.length)]
    out.push(text)
  }
  return out
}

const corpora = {
  textKeys: unique(textKeys),
  textKeyVariants: unique(textKeys.flatMap((key) => WHITESPACE_VARIANTS.map((variant) => variant(key)))),
  patterns: patternInputs(patternSources),
  extracted: unique(uiStrings.strings),
  extractedInstances: patternInputs(uiStrings.strings.filter((s) => /\{\d+\}/.test(s))),
  data: dataStrings(),
  derived: derivedLabels(),
  edgeCases: EDGE_CASES,
  fuzz: fuzzStrings(6000, 20261214),
  characters: characterFuzz(5000, 7),
  ambiguous: ambiguousInputs(patternSources),
  separators: separatorInputs(),
  deep: deepInputs(patternSources),
}

/** Branch counts of a fresh traced legacy engine after translating `inputs`. */
function traceRun(inputs: readonly string[]) {
  const traced = loadLegacyI18n()
  const trace = traceLegacyI18n(traced)
  for (const input of inputs) traced.translate(input)
  return trace()
}

/* ── tests ───────────────────────────────────────────────────────────────── */

// The corpora hold about 70 000 strings; under a full parallel run the default 5 s per test
// is too tight for the ones that translate all of them twice.
describe('i18n engine parity with common/i18n.js', { timeout: 60_000 }, () => {
  it('runs against the live legacy engine and the same dictionary', () => {
    // The app gets the dictionary through the virtual module; legacy reads the file itself.
    expect(dictionary).toEqual(JSON.parse(JSON.stringify(legacy.context.NEXUS_I18N_EN)))
    expect(legacy.eval('text.size')).toBe(textKeys.length)
    expect(legacy.eval('patterns.length')).toBe(dictionary.patterns.length)
    expect(legacy.api.lang).toBe('en')
    expect(legacy.translate('유닛 보드')).toBe('Unit Board')
    expect(translate('유닛 보드')).toBe('Unit Board')
  })

  it('translates every dictionary key like legacy', () => {
    expect(corpora.textKeys.length).toBeGreaterThan(2000)
    expectParity(corpora.textKeys)
    expect(changedCount(corpora.textKeys)).toBe(corpora.textKeys.length)
  })

  it('keeps edge whitespace and collapses inner whitespace like legacy', () => {
    expect(corpora.textKeyVariants.length).toBeGreaterThan(textKeys.length * 4)
    expectParity(corpora.textKeyVariants)
    // Line breaks inside the text are whitespace too: legacy never splits on them, so they are lost.
    const multiLine = '유닛 보드\n최종 목표\n'
    expect(translate(multiLine)).toBe(legacy.translate(multiLine))
    expect(translate(multiLine)).toMatch(/^[^\n]+\n$/)
  })

  it('applies every {0} pattern like legacy, with many slot values and near misses', () => {
    expect(corpora.patterns.length).toBeGreaterThan(dictionary.patterns.length * 30)
    expectParity(corpora.patterns)
  })

  it('translates every string extracted from the legacy UI like legacy', () => {
    expect(corpora.extracted.length).toBe(2289)
    expectParity(corpora.extracted)
    expectParity(corpora.extractedInstances)
    expect(changedCount(corpora.extracted)).toBeGreaterThan(corpora.extracted.length * 0.95)
  })

  it('translates every data string of nexus/data.js like legacy', () => {
    expect(corpora.data.length).toBeGreaterThan(UNIT_DATABASE.length * 3)
    expectParity(corpora.data)
  })

  it('translates derived labels, toasts and card copy text like legacy', () => {
    // Final-goal preset labels ('코랄 10종' ... '통합 33종') come from the legacy PRESETS.
    expect(corpora.derived.filter((label) => /^(코랄|아이어|제루스|혼종|통합) \d+종$/.test(label))).toHaveLength(5)
    expect(corpora.derived).toContain('최종 목표')
    expect(groupDescriptions).toHaveLength(8)
    expectParity(corpora.derived)
  })

  it('handles synthetic edge cases like legacy', () => {
    expectParity(EDGE_CASES)
  })

  it('matches legacy on seeded random compositions', () => {
    expectParity(corpora.fuzz)
    expect(changedCount(corpora.fuzz)).toBeGreaterThan(corpora.fuzz.length * 0.6)
  })

  it('matches legacy on strings drawn character by character', () => {
    expectParity(corpora.characters)
    expect(changedCount(corpora.characters)).toBeGreaterThan(corpora.characters.length * 0.3)
  })

  it('ends each slot where legacy does when a literal repeats inside a slot value', () => {
    expectParity(corpora.ambiguous)
    // Every multi-slot pattern really matches its ambiguous instances (none falls through to splitting).
    const counts = traceRun(corpora.ambiguous)
    const multiSlot = patternSources.filter((source) => slotCount(source) > 1)
    expect(multiSlot.length).toBeGreaterThan(40)
    expect(multiSlot.filter((source) => !counts.patterns[source])).toEqual([])
  })

  it('splits joined text at the same separator level as legacy', () => {
    expectParity(corpora.separators)
    const counts = traceRun(corpora.separators)
    expect(counts.split.every((hits) => hits > 0), `split levels ${counts.split}`).toBe(true)
  })

  it('falls back to word lookup at the same recursion depth as legacy', () => {
    expectParity(corpora.deep)
    const counts = traceRun(corpora.deep)
    for (const branch of ['depthLimit', 'edgeNumber', 'numeric', 'particleHit'] as const) expect(counts[branch], branch).toBeGreaterThan(0)
  })

  it('reaches every branch of the legacy pure path with these corpora', () => {
    const traced = loadLegacyI18n()
    const trace = traceLegacyI18n(traced)
    const all = Object.values(corpora).flat()
    // The tracing wrappers change nothing.
    expect(mismatches(all, traced.translate, legacy.translate)).toEqual([])
    const counts = trace()
    expect(Object.entries(counts.patterns).filter(([, hits]) => hits === 0).map(([source]) => source)).toEqual([])
    expect(Object.keys(counts.patterns)).toHaveLength(dictionary.patterns.length)
    expect(counts.split.every((hits) => hits > 0), `split levels ${counts.split}`).toBe(true)
    for (const branch of ['exact', 'numeric', 'edgeNumber', 'words', 'depthLimit', 'wordHit', 'particleHit', 'phraseHit'] as const) {
      expect(counts[branch], branch).toBeGreaterThan(0)
    }
  })

  it('reports the same missing strings as nexusI18n.missing()', () => {
    const port = createTranslator(dictionary)
    const reference = loadLegacyI18n()
    const all = Object.values(corpora).flat()
    for (const text of all) {
      port(text)
      reference.translate(text)
    }
    const missing = port.missing()
    expect(missing.length).toBeGreaterThan(1000)
    expect(missing).toEqual([...reference.api.missing()])
  })

  it('passes non-strings through like legacy', () => {
    for (const value of [undefined, null, 42, true, { a: 1 }, ['유닛']]) {
      expect(translate(value as unknown as string)).toBe(legacy.translate(value as unknown as string))
    }
  })

  it('translates all extracted strings well under 100 ms once warm', () => {
    const port = createTranslator(dictionary)
    const strings = corpora.extracted
    for (const text of strings) port(text)
    const started = performance.now()
    for (const text of strings) port(text)
    const elapsed = performance.now() - started
    expect(elapsed).toBeLessThan(100)
  })

  it('splits edge whitespace in linear time (legacy regex is quadratic on inner runs)', () => {
    const port = createTranslator(dictionary)
    const inner = ' '.repeat(200_000)
    const started = performance.now()
    const out = port(`\t유닛 보드${inner}a${inner}최종 목표\n`)
    expect(performance.now() - started).toBeLessThan(100)
    // Inner whitespace collapses to one space, so legacy's answer for the short form is exact.
    expect(out).toBe(`\t${legacy.translate('유닛 보드 a 최종 목표')}\n`)
  })
})

/* ── synthetic dictionaries ──────────────────────────────────────────────── */

// Shapes the real dictionary does not have (yet): adjacent, repeated, swapped and unused
// slots, regex metacharacters, "$" in outputs, equal weights, jamo neighbours, empty
// translations, word length and span limits, a slot glued to Hangul that is followed by
// another slot, a word whose English starts with a digit, a stem ending in '으'.
const SYNTHETIC: LegacyDictionaryInput = {
  text: {
    가: 'A',
    나다: 'Nada',
    // '나다으로' is 나다 + 으로 ('으로' is tried before '로'), not 나다으 + 로.
    나다으: 'Nadaeu',
    // No space between Latin text and an English word that starts with a digit.
    둘: '2',
    '라 마': 'La Ma',
    '바 사 아 자': 'Four Words',
    '차 카 타 파 하': 'Five Words',
    가나다라마바사아자차카타파하가나: 'Sixteen',
    가나다라마바사아자차카타파하가나다: 'Seventeen',
    ㄱㄴ: 'Jamo',
    빈칸: '',
    숫자1: 'Number1',
    '문장입니다.': 'It is a sentence.',
    값: 'value',
    '값 값': 'double value',
  },
  patterns: [
    ['{0}{1}', '<{1}|{0}>'],
    ['{0} 대 {0}', '{0} vs {0}'],
    ['{1}와 {0}', '{0} & {1}'],
    ['{0} 미사용', 'unused {1} {0}'],
    ['({0}) 괄호', 'paren [{0}]'],
    ['[{0}]? 물음', 'q {0}'],
    ['{0} 달러', "$& $1 $' {0}"],
    ['{00} 영영', 'zero {00} {0}'],
    ['가{0}나', 'G{0}N'],
    ['{0}개', '{0} pcs'],
    ['{0}개{1}', '{0} pcs{1}'],
    ['{0} · {1} 묶음', '{0} / {1} bundle'],
    ['{0}ㅋ', '{0} lol'],
    ['ㅋ{0}', 'lol {0}'],
    ['값 {0}', 'value {0}'],
    ['가{0}, {1}', 'G{0} then {1}'],
    ['다{0}라{1}', 'D{0}R{1}'],
    ['{0} | 또는', 'or {0}'],
    ['{0} .*+?^${}()|[]\\ 메타', 'meta {0}'],
  ],
}

const SYNTHETIC_INPUTS = [
  '가', '나다', '라 마', '바 사 아 자', '차 카 타 파 하', '가나다라마바사아자차카타파하가나', '가나다라마바사아자차카타파하가나다',
  'ㄱㄴ', '빈칸', '숫자1', '문장입니다.', '문장입니다. 문장입니다.', '값', '값 값', '값 값 값', '값값', '값은', '값을 값',
  'A가B', 'A 가 B', '1가', '가1', '(가)', '빈칸A', 'A빈칸', '라 마 바 사 아 자', '라 마바',
  '3 대 3', '3 대 4', '나다와 가', '3 미사용', '(3) 괄호', '[3]? 물음', '[3] 물음', '3 달러', '3 영영',
  '가3나', '가나다나', '가 3 나', '3개', '3개3', '3개요', '개인전', '가 · 나다 묶음', '가 · 나다', '3ㅋ', '가ㅋ',
  '값 3', '값 값 3', '값 나다', 'x값', '3만', '3만 대 1억', '가나다', '나다가', '바 사 아 자 차',
  '나다으로', '나다로', '나다으', '나다으를', 'A둘', '둘A', '3둘', '둘', 'A 둘', 'ㅋ가', 'ㅋ3', 'ㅋ', '가3, 4, 5', '가3, 4', '가가, 4',
  '다3라3라3', '다33라33라33', '다3x라3x라3', '다3라3', '다가라3', '3 | 또는', '유닛 또는', '또는', '3 | 또는 | 또는', 'x[]\\ 메타', '3 .*+?^${}()|[]\\ 메타', '가 메타', ' 메타',
]

function syntheticFuzz(count: number) {
  const tokens = [
    ...Object.keys(SYNTHETIC.text!), '대', '와', '미사용', '괄호', '물음', '달러', '영영', '개', '묶음', 'ㅋ', '3', '1,5', '2만',
    ' ', ' · ', '. ', ', ', ': ', '(', ')', '[', ']', '?', '$', '{0}', 'A', 'ok', '은', '를',
  ]
  let state = 7
  const random = () => {
    state = (Math.imul(state, 1103515245) + 12345) | 0
    return ((state >>> 8) & 0xffff) / 0x10000
  }
  const out: string[] = []
  for (let i = 0; i < count; i++) {
    let text = ''
    const length = 1 + Math.floor(random() * 5)
    for (let j = 0; j < length; j++) text += tokens[Math.floor(random() * tokens.length)]
    out.push(text)
  }
  return out
}

describe('i18n engine parity on synthetic dictionaries', { timeout: 60_000 }, () => {
  it('matches legacy on dictionary shapes the real dictionary lacks', () => {
    const port = createTranslator(SYNTHETIC as LegacyDictionary)
    const reference = loadLegacyI18n({ dictionary: SYNTHETIC })
    expect(reference.translate('가')).toBe('A')
    const inputs = [...SYNTHETIC_INPUTS, ...syntheticFuzz(3000)]
    expectParity(inputs, port, reference.translate)
    expect(port.missing()).toEqual([...reference.api.missing()])
  })

  it('matches legacy with an empty dictionary, missing parts and a catch-all pattern', () => {
    const shapes: LegacyDictionaryInput[] = [
      { text: {}, patterns: [] },
      { text: SYNTHETIC.text! },
      { patterns: SYNTHETIC.patterns! },
      // Matches anything and recurses on the whole value until the depth limit.
      { text: SYNTHETIC.text!, patterns: [['{0}', 'all {0}']] },
    ]
    const inputs = [...SYNTHETIC_INPUTS, ...EDGE_CASES.slice(0, 120), ...syntheticFuzz(500)]
    for (const shape of shapes) {
      // A malformed legacy dictionary, on purpose: legacy tolerates missing text or patterns.
      const port = createTranslator(shape as LegacyDictionary)
      expectParity(inputs, port, loadLegacyI18n({ dictionary: shape }).translate)
    }
  })

  it('keeps one cache and one missing list per dictionary', () => {
    const first = createTranslator(SYNTHETIC as LegacyDictionary)
    const second = createTranslator({ text: { 가: 'Other' }, patterns: [] })
    expect(first('가')).toBe('A')
    expect(second('가')).toBe('Other')
    expect(first('나 가')).toBe(loadLegacyI18n({ dictionary: SYNTHETIC }).translate('나 가'))
    expect(second.missing()).toEqual([])
  })
})
