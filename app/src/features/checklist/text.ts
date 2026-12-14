/**
 * Maps the checklist model's Korean texts to message keys: the model keeps legacy's strings,
 * the UI renders them through checklistMessages so English matches the legacy translator.
 * text.test.ts checks that each mapping formats to exactly the model's Korean text.
 */
import type { ChecklistGroupButton, ChecklistGroupId, ChecklistRecipeMeta } from '~/domain/checklist'
import type { MessageParams } from '~/i18n/messages'
import type { ChecklistMessageKey } from './messages'

export interface MessageRef {
  readonly key: ChecklistMessageKey
  readonly params?: MessageParams
}

const GROUP_TITLE_KEYS: Readonly<Record<ChecklistGroupId, ChecklistMessageKey>> = {
  'group-target': 'groupTarget',
  'group-special': 'groupSpecial',
  'group-upper-hidden': 'groupUpperHidden',
  'group-basic-hidden': 'groupBasicHidden',
}

type Level = 2 | 3 | 4 | 5

// GROUP_DEFS levels are 2–5; anything else would be a model bug, so clamp rather than throw.
const level = (value: number): Level => Math.min(5, Math.max(2, Math.round(value))) as Level

export function groupTitleKey(id: ChecklistGroupId): ChecklistMessageKey {
  return GROUP_TITLE_KEYS[id]
}

export function completeLabelKey(value: number): ChecklistMessageKey {
  return `completeLabel${level(value)}`
}

export function restoreLabelKey(value: number): ChecklistMessageKey {
  return `restoreLabel${level(value)}`
}

/** The 완료 title after an update: description · '완료 대상 {n}종' / '완료할 항목 없음'. */
export function completeTitle(value: number, button: ChecklistGroupButton): MessageRef {
  return button.count > 0 ? { key: `completeTitle${level(value)}`, params: { n: button.count } } : { key: `completeTitleNone${level(value)}` }
}

/** The 완료 title once a confirmation ended without an update: the bare description. */
export function completeDescriptionKey(value: number): ChecklistMessageKey {
  return `completeDescription${level(value)}`
}

export function restoreTitle(value: number, button: ChecklistGroupButton): MessageRef {
  return button.count > 0 ? { key: `restoreTitle${level(value)}`, params: { n: button.count } } : { key: `restoreTitleNone${level(value)}` }
}

/** span.d-recipe-meta of the 조합법 tab. */
export function recipeMeta(meta: ChecklistRecipeMeta): MessageRef {
  if (meta.kind === 'limit') return { key: 'recipeMetaLimit', params: { cap: meta.cap } }
  if (meta.kind === 'baseLimit') return { key: 'recipeMetaBaseLimit', params: { multi: meta.multi, cap: meta.cap } }
  return { key: 'recipeMetaBase', params: { multi: meta.multi } }
}
