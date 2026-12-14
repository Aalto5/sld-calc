/**
 * Every English text of the player catalog must be what the legacy DOM translator shows for its
 * Korean source: createTranslator (the port of common/i18n.js) with the real dictionary
 * (common/i18n-en.js), applied per text node or attribute value as legacy does.
 */
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { createTranslator } from '~/i18n/engine'
import { loadLegacyDictionary } from '../../../vite/nexus-legacy'
import { playerMessages, type PlayerMessageKey } from './messages'

const translate = createTranslator(loadLegacyDictionary(path.resolve(import.meta.dirname, '../../../..')))
const keys = Object.keys(playerMessages) as PlayerMessageKey[]

describe('playerMessages', () => {
  it.each(keys)('%s: en is the legacy translation of ko', (key) => {
    const { ko, en } = playerMessages[key]
    expect(en).toBe(translate(ko))
  })

  it('translates the chip aria-label with a player name in it, as legacy does', () => {
    expect(translate('플레이어 인증: Alpha')).toBe('Player verification: Alpha')
  })

  it('has no English text with Hangul left', () => {
    expect(keys.filter((key) => /[가-힣]/.test(playerMessages[key].en))).toEqual([])
  })
})
