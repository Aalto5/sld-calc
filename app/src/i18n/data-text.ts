/**
 * Translation of data text: unit names, grades, categories, recipe conditions, card notes and
 * other strings that come from nexus/data.js or legacy wording rather than from a message
 * catalog. In English it uses the legacy dictionary (common/i18n-en.js) through the engine in
 * ./engine.ts, a port of the pure part of common/i18n.js; in Korean it returns the text as is.
 */
import { useSelector } from '@tanstack/react-store'
import { createTranslator, type TextTranslator } from './engine'
import { languageStore, type LanguageState } from './language'

const identity: TextTranslator = (text) => text

const translators = new WeakMap<object, TextTranslator>()

function translatorFor(state: LanguageState): TextTranslator {
  if (state.lang !== 'en' || !state.dictionary) return identity
  let translator = translators.get(state.dictionary)
  if (!translator) {
    translator = createTranslator(state.dictionary)
    translators.set(state.dictionary, translator)
  }
  return translator
}

/** Data-text translator for the current display language. */
export function useDataText(): TextTranslator {
  return useSelector(languageStore, translatorFor)
}

/** Same, for code outside React. */
export function translateDataText(text: string): string {
  return translatorFor(languageStore.get())(text)
}
