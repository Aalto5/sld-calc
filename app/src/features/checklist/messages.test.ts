/**
 * Every English text of the checklist is what the legacy DOM translator made of the Korean text
 * node or attribute value (common/i18n.js with common/i18n-en.js), and every Korean text comes
 * from the legacy sources.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { CHECKLIST_TEXT } from '~/domain/checklist'
import { getCatalog } from '~/domain/data'
import { GROUP_DEFS } from '~/domain/system'
import { createTranslator } from '~/i18n/engine'
import { formatMessage, type MessageParams } from '~/i18n/messages'
import { loadLegacyDictionary } from '../../../vite/nexus-legacy'
import { checklistMessages, type ChecklistMessageKey } from './messages'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..')
const translate = createTranslator(loadLegacyDictionary(repoRoot))
const legacySources = ['index.html', 'nexus/app.js', 'nexus/checklist.js', 'nexus/checklist.css'].map((file) =>
  fs.readFileSync(path.join(repoRoot, file), 'utf8'),
)

const entries = Object.entries(checklistMessages) as [ChecklistMessageKey, { ko: string; en: string }][]
const plain = entries.filter(([, { ko }]) => !/\{\w+\}/.test(ko))
const withParams = entries.filter(([, { ko }]) => /\{\w+\}/.test(ko))

/** Unit names stand in for {name}: the display text of a name is its own translation. */
const UNIT_NAMES = getCatalog().unitList.map((unit) => unit.name)
const NUMBERS = [0, 1, 2, 3, 7, 10, 12, 25, 99, 100, 128, 999]

function samples(ko: string): MessageParams[] {
  const names = [...ko.matchAll(/\{(\w+)\}/g)].map((match) => match[1]!)
  if (names.includes('name')) return UNIT_NAMES.map((name) => ({ name }))
  // Numbers only: every pair of sample values.
  return NUMBERS.flatMap((a) => NUMBERS.map((b) => Object.fromEntries(names.map((name, index) => [name, index ? b : a]))))
}

/** The en params: names as the UI shows them (useDataText), numbers as they are. */
function displayParams(params: MessageParams): MessageParams {
  return Object.fromEntries(Object.entries(params).map(([key, value]) => [key, key === 'name' ? translate(String(value)) : value]))
}

describe('checklist messages', () => {
  it.each(plain)('%s: en is the legacy translation of ko', (_key, entry) => {
    expect(entry.en).toBe(translate(entry.ko))
  })

  it.each(withParams)('%s: en with any params is the legacy translation of ko with them', (_key, entry) => {
    for (const params of samples(entry.ko)) {
      expect(formatMessage(entry.en, displayParams(params)), JSON.stringify(params)).toBe(translate(formatMessage(entry.ko, params)))
    }
  })

  it('takes every Korean text from the legacy sources', () => {
    for (const [key, { ko }] of entries) {
      // Legacy derives these from GROUP_DEFS resetLabel (checked below).
      if (key.startsWith('completeLabel')) continue
      // Placeholders and ' · ' joins are template parts: each literal piece must be in a source.
      const pieces = ko
        .split(/\{\w+\}/)
        .flatMap((piece) => piece.split(' · '))
        .map((piece) => piece.trim())
        .filter(Boolean)
      for (const piece of pieces) expect(legacySources.some((source) => source.includes(piece)), `${key}: "${piece}"`).toBe(true)
    }
  })

  it('matches the model texts', () => {
    const m = checklistMessages
    for (const key of [
      'empty',
      'track',
      'untrack',
      'materialReady',
      'usageTab',
      'recipeTab',
      'usageTagTitle',
      'conditionLabel',
      'qtyUnit',
      'complete',
      'completeDone',
      'toolBadge',
      'specialCondition',
      'noRecipe',
      'unknownGrade',
      'trackingLabel',
      'trackingHint',
      'hideCompleted',
    ] as const) {
      expect(m[key].ko, key).toBe(CHECKLIST_TEXT[key])
    }
    expect(m.completePendingLabel.ko).toBe(CHECKLIST_TEXT.groupCompletePendingLabel)
    expect(m.completePendingTitle.ko).toBe(CHECKLIST_TEXT.groupCompletePendingTitle)
    expect([m.groupTarget.ko, m.groupSpecial.ko, m.groupUpperHidden.ko, m.groupBasicHidden.ko]).toEqual(GROUP_DEFS.map((def) => def.title))
    expect([m.restoreLabel5.ko, m.restoreLabel4.ko, m.restoreLabel3.ko, m.restoreLabel2.ko]).toEqual(GROUP_DEFS.map((def) => def.resetLabel))
    // Legacy: resetLabel.replace(/복구$/, '완료').
    expect([m.completeLabel5.ko, m.completeLabel4.ko, m.completeLabel3.ko, m.completeLabel2.ko]).toEqual(
      GROUP_DEFS.map((def) => def.resetLabel.replace(/복구$/, '완료')),
    )
  })

  it('keeps one text per legacy text unit (no stray whitespace)', () => {
    for (const [key, { ko, en }] of entries) {
      expect(ko, key).toBe(ko.trim())
      expect(en, key).toBe(en.trim())
    }
  })
})
