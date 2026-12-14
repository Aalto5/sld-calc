/**
 * Every English text of the inspector is what the legacy DOM translator made of the Korean
 * text node or attribute value (common/i18n.js with common/i18n-en.js).
 */
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { createTranslator } from '~/i18n/engine'
import { loadLegacyDictionary } from '../../../vite/nexus-legacy'
import { inspectorMessages } from './messages'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..')
const translate = createTranslator(loadLegacyDictionary(repoRoot))

describe('inspector messages', () => {
  it.each(Object.entries(inspectorMessages))('%s: en is the legacy translation of ko', (_key, entry) => {
    expect(entry.en).toBe(translate(entry.ko))
  })

  it('keeps the trailing space of the tab labels (a text node before the count)', () => {
    expect(inspectorMessages.tabActive.ko.endsWith(' ')).toBe(true)
    expect(inspectorMessages.tabPaused.en.endsWith(' ')).toBe(true)
  })
})
