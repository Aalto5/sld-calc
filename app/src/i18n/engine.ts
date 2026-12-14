/**
 * Korean → English text translation with the legacy dictionary (common/i18n-en.js): an exact
 * port of the pure string path of common/i18n.js (`translate` and everything it calls, l.41-80
 * and l.99-233). Same precedence, same regular expressions, same output for every input,
 * proven by differential tests against the legacy code (engine.test.ts).
 *
 * Order for one string: edge whitespace is kept aside and inner whitespace collapsed, then
 *   1. no Hangul → unchanged
 *   2. exact dictionary entry
 *   3. past recursion depth 8: word lookup only (step 7)
 *   4. 만/억/조 amounts → compact English numbers ("3만" → "30K"), then translate again
 *   5. the first {0} pattern that matches, longest literal text first; slot values are
 *      translated recursively
 *   6. split on the strongest separator present (" · ", sentence ends, " | " " / " " → "
 *      " ⇄ " " - ", commas and colons, brackets and quotes) and translate each piece; or
 *      strip a number glued to either end ("공격력 증가3 10")
 *   7. otherwise replace known words, longest run of up to 4 space-separated words first,
 *      also with a trailing particle (은/는/이/가/...) dropped
 * Inner whitespace, line breaks included, collapses to one space before any of this, so
 * multi-line text is translated as one line and its line breaks do not survive (legacy's
 * newline splitter never fires). Callers that need line breaks translate each line.
 * Results are cached per collapsed string (cleared past 20 000 entries), as in legacy.
 * The one difference is speed: edge whitespace is found by a linear scan, where the legacy
 * regex backtracks quadratically over long inner whitespace runs. The result is the same.
 *
 * Not ported, because it depends on the DOM rather than on the string: which nodes get
 * translated (script/style/textarea, [translate="no"], [data-i18n-skip], contenteditable,
 * the attribute list, `label` only on OPTION/OPTGROUP/TRACK), the MutationObserver, and
 * `sourceText(element)`, which reads per-text-node records of earlier translations. Those
 * rules only decide whether a string is translated, never how; React code renders from the
 * Korean source and leaves out of translation what legacy marks as skipped. Legacy translated
 * each text node and attribute value on its own (and alert/confirm/prompt messages whole),
 * so a phrase split by markup, such as `<b>3</b>종`, was translated piece by piece there.
 */
import type { LegacyDictionary } from './language'

export type TextTranslator = (text: string) => string

/** A translator bound to one dictionary. */
export interface DictionaryTranslator extends TextTranslator {
  /**
   * Strings (whitespace-collapsed) that came out unchanged or still contain Hangul, sorted:
   * the legacy `nexusI18n.missing()` diagnostic for finding dictionary gaps.
   */
  missing(): string[]
}

interface CompiledPattern {
  readonly re: RegExp
  readonly out: string
  /** Slot number of each capture group, in source order. */
  readonly order: readonly number[]
  /** Longest Hangul run of the literal text: a cheap pre-filter before the regex. */
  readonly anchor: string
  /** Literal length: longer (more specific) patterns are tried first. */
  readonly weight: number
  /** The source contains " · ". */
  readonly joined: boolean
}

const HANGUL = /[가-힣ㄱ-ㆎ]/
const WORD_KEY = /^[가-힣ㄱ-ㆎ ]+$/
const PARTICLES = ['으로', '에서', '에게', '까지', '부터', '이나', '은', '는', '이', '가', '을', '를', '의', '에', '로', '와', '과', '도', '만']
// Korean large-number units (만·억·조) become compact English numbers.
const KOREAN_NUMBER = /(-?\d[\d,]*(?:\.\d+)?)\s?(조|억|만)(?![가-힣])/g
const NUMBER_UNITS: Readonly<Record<string, number>> = { 만: 1e4, 억: 1e8, 조: 1e12 }
const EDGE_NUMBER = /^(.*\S)(\s+[\d.,%×+\-]+)$|^([\d.,%×+\-]+\s+)(\S.*)$/
// One UTF-16 unit at a time, exactly the \s class of the legacy regexes.
const SPACE = /\s/
const MAX_DEPTH = 8
const CACHE_LIMIT = 20000

// A slot glued to Hangul text (e.g. "{0}개") must start or end on a non-Hangul character,
// so "{0}개" does not match the middle of a word such as "개인전".
const SLOT_BETWEEN_HANGUL = '([^\\uAC00-\\uD7A3](?:.*?[^\\uAC00-\\uD7A3])?)'
const SLOT_BEFORE_HANGUL = '(.*?[^\\uAC00-\\uD7A3])'
const SLOT_AFTER_HANGUL = '([^\\uAC00-\\uD7A3].*?)'
const SLOT_FREE = '(.+?)'

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function compilePattern(pair: readonly [string, string]): CompiledPattern {
  const order: number[] = []
  let literal = ''
  let anchor = ''
  const parts = pair[0].split(/(\{\d+\})/)
  const source = parts
    .map((part, index) => {
      const slot = part.match(/^\{(\d+)\}$/)
      if (slot) {
        order.push(Number(slot[1]))
        const before = /[가-힣]$/.test(parts[index - 1] || '')
        const after = /^[가-힣]/.test(parts[index + 1] || '')
        if (before && after) return SLOT_BETWEEN_HANGUL
        if (after) return SLOT_BEFORE_HANGUL
        if (before) return SLOT_AFTER_HANGUL
        return SLOT_FREE
      }
      literal += part
      for (const piece of part.split(/[^가-힣ㄱ-ㆎ]+/)) if (piece.length > anchor.length) anchor = piece
      return escapeRegExp(part)
    })
    .join('')
  return { re: new RegExp('^' + source + '$'), out: pair[1], order, anchor, weight: literal.length, joined: pair[0].indexOf(' · ') !== -1 }
}

// Sentence boundaries: the period stays with its sentence to match dictionary entries
// that end in "…합니다.".
function splitSentences(value: string): string[] {
  const parts: string[] = []
  const boundary = /[.!?](\s+)/g
  let last = 0
  let match: RegExpExecArray | null
  while ((match = boundary.exec(value))) {
    const end = match.index + 1
    const space = match[1]!
    parts.push(value.slice(last, end), space)
    last = end + space.length
  }
  if (!parts.length) return [value]
  parts.push(value.slice(last))
  return parts
}

// Strongest separator first; separators land on odd indexes and are kept as they are.
// The "\n" alternative is legacy's and never matches: translate() collapses newlines first.
const SPLITTERS: readonly (RegExp | ((value: string) => string[]))[] = [
  /( · |\n)/,
  splitSentences,
  /( \| | \/ | → | ⇄ | - )/,
  /(,\s*|:\s+)/,
  /(\s*[·|/→⇄~:()\[\]<>{}「」『』"“”'‘’]+\s*)/,
]

let compactFormat: Intl.NumberFormat | null = null

function formatKoreanNumbers(value: string): string {
  return value.replace(KOREAN_NUMBER, (match, number: string, unit: string) => {
    const amount = parseFloat(number.replace(/,/g, '')) * NUMBER_UNITS[unit]!
    if (!Number.isFinite(amount)) return match
    compactFormat ??= new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 })
    return compactFormat.format(amount)
  })
}

/** Builds the translator for one dictionary (legacy useDictionary + translate). */
export function createTranslator(dictionary: LegacyDictionary): DictionaryTranslator {
  const entries: Readonly<Record<string, string>> = dictionary.text || {}
  const text = new Map<string, string>()
  // Short Hangul-only terms (≤ 4 words, ≤ 16 chars) for the word-by-word fallback.
  const words = new Map<string, string>()
  let maxWordSpan = 1
  for (const key of Object.keys(entries)) {
    const value = entries[key]!
    text.set(key, value)
    const span = key.split(' ').length
    if (span <= 4 && key.length <= 16 && WORD_KEY.test(key)) {
      words.set(key, value)
      if (span > maxWordSpan) maxWordSpan = span
    }
  }
  // Array sort is stable: equal weights keep dictionary order.
  const patterns = (dictionary.patterns || []).map(compilePattern).sort((a, b) => b.weight - a.weight)
  const cache = new Map<string, string>()
  const misses = new Set<string>()

  function matchPattern(value: string, depth: number): string | null {
    // Text joined with " · " only matches patterns that contain the same separator as a
    // whole; anything else is split into pieces instead.
    const joined = value.indexOf(' · ') !== -1
    for (const pattern of patterns) {
      if (joined && !pattern.joined) continue
      if (pattern.anchor && value.indexOf(pattern.anchor) === -1) continue
      const match = pattern.re.exec(value)
      if (!match) continue
      return pattern.out.replace(/\{(\d+)\}/g, (token, index: string) => {
        const position = pattern.order.indexOf(Number(index))
        return position === -1 ? token : translateCore(match[position + 1]!, depth + 1)
      })
    }
    return null
  }

  function translatePieces(value: string, depth: number): string {
    for (const splitter of SPLITTERS) {
      const parts = typeof splitter === 'function' ? splitter(value) : value.split(splitter)
      if (parts.length < 2) continue
      return parts.map((part, index) => (index % 2 === 1 || !HANGUL.test(part) ? part : translateCore(part, depth + 1))).join('')
    }
    // Numbers at either end ("공격력 증가3 10") are kept and only the wording is translated.
    const edge = EDGE_NUMBER.exec(value)
    if (edge) {
      return edge[1] !== undefined ? translateCore(edge[1], depth + 1) + edge[2] : edge[3] + translateCore(edge[4]!, depth + 1)
    }
    return translateWords(value)
  }

  function lookupWord(word: string): string | undefined {
    let hit = words.get(word)
    if (hit !== undefined) return hit
    for (const particle of PARTICLES) {
      if (word.length > particle.length + 1 && word.slice(-particle.length) === particle) {
        hit = words.get(word.slice(0, -particle.length))
        if (hit !== undefined) return hit
      }
    }
    return undefined
  }

  function translateWords(value: string): string {
    // Odd indexes hold Hangul runs, even indexes what lies between them.
    const tokens = value.split(/([가-힣ㄱ-ㆎ]+)/)
    let out = ''
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i]!
      if (i % 2 === 0) {
        out += token
        continue
      }
      let replaced = false
      // Several words joined by single spaces are matched longest first.
      for (let span = maxWordSpan; span >= 1 && !replaced; span--) {
        const end = i + (span - 1) * 2
        if (end >= tokens.length) continue
        let ok = true
        for (let k = i + 1; k < end; k += 2) {
          if (tokens[k] !== ' ') {
            ok = false
            break
          }
        }
        if (!ok) continue
        const phrase = tokens.slice(i, end + 1).join('')
        let hit = span === 1 ? lookupWord(phrase) : words.get(phrase)
        if (hit === undefined) continue
        // An English word glued to Latin text or digits gets a separating space.
        const before = out.slice(-1)
        const after = (tokens[end + 1] || '').charAt(0)
        if (hit && /[A-Za-z0-9%)]/.test(before) && /^[A-Za-z]/.test(hit)) hit = ' ' + hit
        if (hit && /[A-Za-z0-9(]/.test(after) && /[A-Za-z]$/.test(hit)) hit += ' '
        out += hit
        i = end
        replaced = true
      }
      if (!replaced) out += token
    }
    return out
  }

  function translateCore(value: string, depth: number): string {
    if (!HANGUL.test(value)) return value
    const hit = text.get(value)
    if (hit !== undefined) return hit
    if (depth > MAX_DEPTH) return translateWords(value)
    const numeric = formatKoreanNumbers(value)
    if (numeric !== value) return translateCore(numeric, depth + 1)
    const matched = matchPattern(value, depth)
    if (matched !== null) return matched
    return translatePieces(value, depth)
  }

  function translate(value: string): string {
    // Non-strings pass through, as in legacy (data from legacy code is not always a string).
    if (typeof value !== 'string' || !HANGUL.test(value)) return value
    // Same split as legacy /^(\s*)([\s\S]*?)(\s*)$/ (maximal leading and trailing whitespace;
    // the value has Hangul, so both scans stop inside it), but linear: the regex backtracks
    // quadratically over long inner whitespace runs.
    let start = 0
    let end = value.length
    while (SPACE.test(value.charAt(start))) start++
    while (SPACE.test(value.charAt(end - 1))) end--
    const core = value.slice(start, end).replace(/\s+/g, ' ')
    let out = cache.get(core)
    if (out === undefined) {
      out = translateCore(core, 0)
      if (cache.size > CACHE_LIMIT) cache.clear()
      cache.set(core, out)
      if (out === core || HANGUL.test(out)) misses.add(core)
    }
    return value.slice(0, start) + out + value.slice(end)
  }

  return Object.assign(translate, { missing: () => [...misses].sort() })
}
