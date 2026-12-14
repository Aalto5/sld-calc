/**
 * Display language ('ko' | 'en'), persisted under `nexusLanguage` and synced across windows
 * (the legacy builder iframe and legacy pop-outs follow the same key through common/i18n.js).
 *
 * Korean is the source language. English needs the legacy dictionary (common/i18n-en.js,
 * ~120 KB), which is loaded on demand. If it fails to load the app stays in Korean for this
 * session but keeps the stored choice, as the legacy translator does.
 */
import { createStore, useSelector } from '@tanstack/react-store'
import { readStorage, STORAGE_KEYS, subscribeStorage, writeStorage } from '~/state/storage'

export type Language = 'ko' | 'en'

export interface LegacyDictionary {
  readonly text: Readonly<Record<string, string>>
  readonly patterns: ReadonlyArray<readonly [string, string]>
}

export interface LanguageState {
  /** Language currently displayed. */
  readonly lang: Language
  /** Language the user chose (may be 'en' while the dictionary is still loading or failed). */
  readonly requested: Language
  readonly dictionary: LegacyDictionary | null
  readonly status: 'ready' | 'loading' | 'error'
}

function storedLanguage(): Language {
  return readStorage(STORAGE_KEYS.language) === 'en' ? 'en' : 'ko'
}

export const languageStore = createStore<LanguageState>({ lang: 'ko', requested: 'ko', dictionary: null, status: 'ready' })

let dictionaryPromise: Promise<LegacyDictionary> | null = null

/** Loads the English dictionary once (a separate chunk). */
export function loadDictionary(): Promise<LegacyDictionary> {
  dictionaryPromise ??= import('virtual:nexus-legacy/i18n-en').then((module) => module.default)
  dictionaryPromise.catch(() => {
    dictionaryPromise = null
  })
  return dictionaryPromise
}

/** Switches the display language. `persist: false` applies a change made by another window. */
export async function setLanguage(next: Language, { persist = true }: { persist?: boolean } = {}): Promise<void> {
  if (persist) writeStorage(STORAGE_KEYS.language, next)
  if (next === 'ko') {
    languageStore.setState((prev) => ({ ...prev, lang: 'ko', requested: 'ko', status: 'ready' }))
    return
  }
  const current = languageStore.get()
  if (current.dictionary) {
    languageStore.setState((prev) => ({ ...prev, lang: 'en', requested: 'en', status: 'ready' }))
    return
  }
  languageStore.setState((prev) => ({ ...prev, requested: 'en', status: 'loading' }))
  try {
    const dictionary = await loadDictionary()
    if (languageStore.get().requested !== 'en') return
    languageStore.setState((prev) => ({ ...prev, lang: 'en', dictionary, status: 'ready' }))
  } catch {
    if (languageStore.get().requested !== 'en') return
    languageStore.setState((prev) => ({ ...prev, lang: 'ko', status: 'error' }))
  }
}

let started = false

/** Applies the stored language and follows changes from other windows. Call once on the client. */
export function startLanguageSync(): Promise<void> {
  if (started) return Promise.resolve()
  started = true
  subscribeStorage([STORAGE_KEYS.language], (change) => {
    void setLanguage(change.newValue === 'en' ? 'en' : 'ko', { persist: false })
  })
  return setLanguage(storedLanguage(), { persist: false })
}

export function useLanguage(): Language {
  return useSelector(languageStore, (state) => state.lang)
}

/** False while the English dictionary is loading after the user chose English. */
export function useLanguageReady(): boolean {
  return useSelector(languageStore, (state) => state.status !== 'loading')
}
