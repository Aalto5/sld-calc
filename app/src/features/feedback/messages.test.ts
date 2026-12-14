/**
 * Every English text of the feedback catalog must be what the legacy DOM translator shows for
 * its Korean source: createTranslator (the port of common/i18n.js) with the real dictionary
 * (common/i18n-en.js), applied per text node or attribute value as legacy does.
 */
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { createTranslator } from '~/i18n/engine'
import { loadLegacyDictionary } from '../../../vite/nexus-legacy'
import { feedbackMessages, UNTRANSLATED_IN_LEGACY, type FeedbackMessageKey } from './messages'

const translate = createTranslator(loadLegacyDictionary(path.resolve(import.meta.dirname, '../../../..')))
const keys = Object.keys(feedbackMessages) as FeedbackMessageKey[]

describe('feedbackMessages', () => {
  it.each(keys.filter((key) => !UNTRANSLATED_IN_LEGACY[key]))('%s: en is the legacy translation of ko', (key) => {
    const { ko, en } = feedbackMessages[key]
    expect(en).toBe(translate(ko))
  })

  it.each(keys.filter((key) => UNTRANSLATED_IN_LEGACY[key]))('%s: stays Korean, as legacy skips it', (key) => {
    const { ko, en } = feedbackMessages[key]
    expect(en).toBe(ko)
    // The dictionary would translate it: the Korean comes from the skip rule, not a gap.
    expect(translate(ko)).not.toBe(ko)
  })

  it('has no English text with Hangul left, except the skipped ones', () => {
    const hangul = /[가-힣]/
    expect(keys.filter((key) => !UNTRANSLATED_IN_LEGACY[key] && hangul.test(feedbackMessages[key].en))).toEqual([])
  })
})
