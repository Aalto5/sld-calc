/**
 * Every codex message's English text is what the legacy DOM translator (common/i18n.js with
 * the real common/i18n-en.js) makes of the Korean text legacy wrote into that node, for every
 * value its placeholders take: each unit, each category, the counts.
 */
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { CATEGORY_TABS } from '~/domain'
import { getCatalog } from '~/domain/data'
import { createTranslator } from '~/i18n/engine'
import { formatMessage, type MessageParams } from '~/i18n/messages'
import { loadLegacyDictionary } from '../../../vite/nexus-legacy'
import { codexMessages, type CodexMessageKey } from './messages'

const translate = createTranslator(loadLegacyDictionary(path.resolve(import.meta.dirname, '../../../..')))
const catalog = getCatalog()
// Every unit, not only those on the board, so a unit moving onto the board stays covered.
const unitNames = catalog.unitList.map((unit) => unit.name)
const counts = Array.from({ length: 40 }, (_, i) => i + 1)

/** Korean params as legacy wrote them, and the params of the English entry. */
interface Sample {
  readonly ko: MessageParams
  readonly en: MessageParams
}

const unitSamples: Sample[] = unitNames.map((name) => ({ ko: { name }, en: { name: translate(name) } }))

/** Samples per placeholder set; entries without placeholders use a single empty sample. */
function samplesFor(key: CodexMessageKey): readonly Sample[] {
  const { ko } = codexMessages[key]
  if (key === 'copied') {
    // Legacy read the name back from the card, already in English, then translated the toast.
    return unitNames.map((name) => ({ ko: { name: translate(name) }, en: { name: translate(name) } }))
  }
  if (ko.includes('{category}')) {
    return CATEGORY_TABS.flatMap((tab) => counts.map((n) => ({ ko: { category: tab.name, n }, en: { category: translate(tab.name), n } })))
  }
  if (ko.includes('{name}')) return unitSamples
  if (ko.includes('{n}')) return [0, ...counts, 151].map((n) => ({ ko: { n }, en: { n } }))
  expect(ko, `${key} has an unknown placeholder`).not.toMatch(/\{\w+\}/)
  return [{ ko: {}, en: {} }]
}

describe('codexMessages', () => {
  const keys = Object.keys(codexMessages) as CodexMessageKey[]

  it.each(keys)('%s: en is the legacy translation of ko', (key) => {
    const entry = codexMessages[key]
    for (const sample of samplesFor(key)) {
      expect(formatMessage(entry.en, sample.en), JSON.stringify(sample.ko)).toBe(translate(formatMessage(entry.ko, sample.ko)))
    }
  })

  it('samples every board unit', () => {
    const board = catalog.unitList.filter((unit) => catalog.isUnitboardVisible(unit))
    expect(board.length).toBeGreaterThan(90)
    expect(unitNames).toEqual(expect.arrayContaining(board.map((unit) => unit.name)))
  })
})
