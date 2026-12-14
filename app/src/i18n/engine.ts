/**
 * PLACEHOLDER — replaced by the i18n engine port (see the workflow brief).
 * A pure port of the text translation in common/i18n.js (no DOM): exact lookups, {0}
 * patterns, hierarchical splitting, number formatting, edge numbers, word lookup.
 */
import type { LegacyDictionary } from './language'

export type TextTranslator = (text: string) => string

export function createTranslator(dictionary: LegacyDictionary): TextTranslator {
  return (text) => dictionary.text[text.trim()] ?? text
}
