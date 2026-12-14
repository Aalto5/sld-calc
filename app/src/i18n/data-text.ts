/**
 * Translation of data text: unit names, grades, categories, recipe conditions, card notes and
 * other strings that come from nexus/data.js or legacy wording rather than from a message
 * catalog. In English it uses the legacy dictionary (common/i18n-en.js) through the engine in
 * ./engine.ts, a port of the pure part of common/i18n.js; in Korean it returns the text as is.
 */
import { useSelector } from '@tanstack/react-store'
import { createTranslator, type DictionaryTranslator, type TextTranslator } from './engine'
import { languageStore, type LanguageState, type LegacyDictionary } from './language'

const identity: TextTranslator = (text) => text

// One translator (compiled patterns and result cache) per dictionary object, kept across
// language switches.
const translators = new WeakMap<object, DictionaryTranslator>()

/** The shared translator of a dictionary (also used by the nexus store for search keys). */
export function getDictionaryTranslator(dictionary: LegacyDictionary): DictionaryTranslator {
  let translator = translators.get(dictionary)
  if (!translator) {
    translator = createTranslator(dictionary)
    translators.set(dictionary, translator)
  }
  return translator
}

function translatorFor(state: LanguageState): TextTranslator {
  if (state.lang !== 'en' || !state.dictionary) return identity
  return getDictionaryTranslator(state.dictionary)
}

/** Data-text translator for the current display language. */
export function useDataText(): TextTranslator {
  return useSelector(languageStore, translatorFor)
}

/** Same, for code outside React. */
export function translateDataText(text: string): string {
  return translatorFor(languageStore.get())(text)
}

/**
 * Data strings translated so far that came out unchanged or partly Korean, sorted: the
 * legacy `nexusI18n.missing()` check for dictionary gaps (see common/i18n-en.js).
 */
export function missingDataText(): string[] {
  const { dictionary } = languageStore.get()
  return (dictionary && translators.get(dictionary)?.missing()) || []
}
