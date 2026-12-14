/** Builds the NexusContext operations receive. */
import type { Catalog } from './catalog'
import { getPresetBook, type PresetBook } from './presets'
import type { NexusContext, TranslateText } from './state'
import type { NexusView } from './system'

export interface NexusContextOptions {
  /** Defaults to 'unitboard'. */
  readonly view?: NexusView
  /** Only while English is displayed. */
  readonly translate?: TranslateText
  /** Defaults to the catalog's memoized book. */
  readonly presets?: PresetBook
}

export function createNexusContext(cat: Catalog, options: NexusContextOptions = {}): NexusContext {
  return {
    cat,
    presets: options.presets ?? getPresetBook(cat),
    view: options.view ?? 'unitboard',
    ...(options.translate ? { translate: options.translate } : {}),
  }
}
