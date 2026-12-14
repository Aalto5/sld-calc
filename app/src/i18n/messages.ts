/**
 * Keyed UI messages. Each feature keeps its own catalog next to its components, with both
 * languages side by side, so a missing translation is a type error:
 *
 *   const messages = defineMessages({
 *     selectAll: { ko: '전체 선택', en: 'Select All' },
 *     count: { ko: '{n} UNITS', en: '{n} UNITS' },
 *   })
 *   const t = useMessages(messages)
 *   t('selectAll'); t('count', { n: 3 })
 *
 * Placeholders are `{name}`; a missing param leaves the placeholder text as is.
 * English text should match common/i18n-en.js wherever the legacy UI already has a
 * translation, so both apps read the same.
 */
import { languageStore, useLanguage, type Language } from './language'

export interface MessageEntry {
  readonly ko: string
  readonly en: string
}

export type MessageCatalog = Readonly<Record<string, MessageEntry>>

export type MessageParams = Readonly<Record<string, string | number>>

export type Translator<C extends MessageCatalog> = (key: keyof C & string, params?: MessageParams) => string

export function defineMessages<const C extends MessageCatalog>(catalog: C): C {
  return catalog
}

export function formatMessage(template: string, params?: MessageParams): string {
  if (!params) return template
  return template.replace(/\{(\w+)\}/g, (match, name: string) => (name in params ? String(params[name]) : match))
}

export function translate<C extends MessageCatalog>(catalog: C, lang: Language, key: keyof C & string, params?: MessageParams): string {
  const entry = catalog[key]
  if (!entry) return key
  return formatMessage(entry[lang], params)
}

/** Translator for the current display language (re-renders on language change). */
export function useMessages<C extends MessageCatalog>(catalog: C): Translator<C> {
  const lang = useLanguage()
  return (key, params) => translate(catalog, lang, key, params)
}

/** Translator for code outside React (toasts from actions, document.title, confirm()). */
export function getMessages<C extends MessageCatalog>(catalog: C): Translator<C> {
  return (key, params) => translate(catalog, languageStore.get().lang, key, params)
}
