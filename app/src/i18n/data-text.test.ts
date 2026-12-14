// @vitest-environment happy-dom
/**
 * Data text follows the display language like the legacy nexusI18n.translate (common/i18n.js
 * l.439): the engine in English, the identity in Korean, one translator per dictionary.
 */
import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import dictionary from 'virtual:nexus-legacy/i18n-en'
import { UNIT_DATABASE } from 'virtual:nexus-legacy/data'
import { loadLegacyI18n } from '../../tests/legacy/i18n-harness'
import { missingDataText, translateDataText, useDataText } from './data-text'
import { languageStore, type LanguageState } from './language'
import uiStrings from './__fixtures__/legacy-ui-strings.json'

// '뷁' is in no dictionary entry: those strings must show up as missing.
const strings = [...new Set([...uiStrings.strings, ...UNIT_DATABASE.flat(), '  유닛 보드 ', '3만', 'abc', '', '뷁', '뷁 유닛 보드'])]

const initial = languageStore.get()
afterEach(() => languageStore.setState(() => initial))

const english: LanguageState = { lang: 'en', requested: 'en', dictionary, status: 'ready' }
// Back in Korean after English: the dictionary stays loaded.
const koreanAfterEnglish: LanguageState = { ...english, lang: 'ko', requested: 'ko' }

function differences(translate: (text: string) => unknown) {
  return strings.filter((text) => translateDataText(text) !== translate(text))
}

describe('data text translation', () => {
  it('is the identity in Korean, like nexusI18n.translate', async () => {
    const legacyKorean = loadLegacyI18n({ lang: 'ko' })
    expect(legacyKorean.api.lang).toBe('ko')
    expect(differences(legacyKorean.api.translate)).toEqual([])
    expect(strings.filter((text) => translateDataText(text) !== text)).toEqual([])

    const legacySwitched = loadLegacyI18n({ lang: 'en' })
    await legacySwitched.ready
    await legacySwitched.api.setLanguage('ko')
    expect(legacySwitched.api.lang).toBe('ko')
    expect(legacySwitched.storage.get('nexusLanguage')).toBe('ko')
    for (const state of [koreanAfterEnglish, { ...english, dictionary: null }]) {
      languageStore.setState(() => state)
      expect(differences(legacySwitched.api.translate)).toEqual([])
    }
  })

  it('matches nexusI18n.translate and nexusI18n.missing() in English', () => {
    const legacyEnglish = loadLegacyI18n({ lang: 'en' })
    languageStore.setState(() => english)
    expect(translateDataText('유닛 보드')).toBe('Unit Board')
    expect(differences(legacyEnglish.api.translate)).toEqual([])
    legacyEnglish.api.translate('유닛 보드')
    expect(missingDataText()).toEqual([...legacyEnglish.api.missing()])
    expect(missingDataText()).toEqual(expect.arrayContaining(['뷁', '뷁 유닛 보드']))
  })

  it('re-renders on language change and keeps one translator per dictionary', () => {
    languageStore.setState(() => koreanAfterEnglish)
    const { result } = renderHook(() => useDataText())
    expect(result.current('유닛 보드')).toBe('유닛 보드')

    act(() => languageStore.setState(() => english))
    const first = result.current
    expect(first('유닛 보드')).toBe('Unit Board')

    act(() => languageStore.setState(() => koreanAfterEnglish))
    expect(result.current('유닛 보드')).toBe('유닛 보드')
    act(() => languageStore.setState(() => english))
    // Same dictionary, same compiled translator and cache.
    expect(result.current).toBe(first)

    act(() => languageStore.setState(() => ({ ...english, dictionary: { ...dictionary } })))
    expect(result.current).not.toBe(first)
    expect(result.current('유닛 보드')).toBe('Unit Board')
  })
})
