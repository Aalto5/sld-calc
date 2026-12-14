/**
 * The message mappings render exactly the model's Korean texts (which checklist-model.spec.ts
 * pins against the legacy DOM), over boards that reach every level, count and recipe meta kind.
 */
import { describe, expect, it } from 'vitest'
import { CHECKLIST_TEXT, type ChecklistModel } from '~/domain/checklist'
import { translate } from '~/i18n/messages'
import { checklistMessages, type ChecklistMessageKey } from './messages'
import { modelOf, runSteps } from './test-support'
import { completeDescriptionKey, completeLabelKey, completeTitle, groupTitleKey, recipeMeta, restoreLabelKey, restoreTitle, type MessageRef } from './text'

const ko = (ref: MessageRef | ChecklistMessageKey) =>
  typeof ref === 'string' ? translate(checklistMessages, 'ko', ref) : translate(checklistMessages, 'ko', ref.key, ref.params)

const BOARDS: Readonly<Record<string, readonly string[]>> = {
  empty: [],
  'one target': ['qty 특공대레이너 3', 'done 워필드장군 1'],
  tools: ['cmd 말라쉬*2', 'done 드라켄레이저천공기 1'],
  'the 황제의증인 cap': ['cmd 황제의증인*2/자치령불곰/과학선', 'done 타우렌우주해병 1'],
  'completed groups': ['cmd 불새케리건/말라쉬', 'groupDone 2', 'groupDone 3'],
  'everything done': ['cmd 로리스완', 'groupDone 5'],
  'one-time units': ['cmd 광부/젤나가암살기사/오벨리스크/구속실', 'done 피의사냥꾼'],
  'a large selection': ['preset 8', 'groupDone 2'],
  'over-completion': ['qty 타이커스핀들레이 4', 'done 로리스완 3', 'resetBoard', 'qty 타이커스핀들레이 1'],
}

const models: [string, ChecklistModel][] = Object.entries(BOARDS).flatMap(([name, lines]) => {
  const state = runSteps(lines)
  const model = modelOf(state)
  const first = [...model.slots.keys()][0]
  return first ? [[name, model], [`${name}, tracking`, modelOf(state, { tracked: first })]] : [[name, model]]
})

describe('checklist text mappings', () => {
  it.each(models)('%s: group titles, labels and button titles', (_name, model) => {
    for (const group of model.groups) {
      expect(ko(groupTitleKey(group.id))).toBe(group.title)
      expect(ko(completeLabelKey(group.level))).toBe(group.complete.label)
      expect(ko(restoreLabelKey(group.level))).toBe(group.restore.label)
      expect(ko(completeDescriptionKey(group.level))).toBe(group.complete.description)
      expect(ko(completeTitle(group.level, group.complete))).toBe(group.complete.title)
      expect(ko(restoreTitle(group.level, group.restore))).toBe(group.restore.title)
    }
  })

  it.each(models)('%s: cards', (_name, model) => {
    for (const slot of model.slots.values()) {
      expect(ko(recipeMeta(slot.recipe.meta))).toBe(slot.recipe.meta.text)
      expect(ko({ key: 'recipeCount', params: { multi: slot.recipe.multi } })).toBe(slot.recipe.countText)
      expect(ko(slot.track.pressed ? 'untrack' : 'track')).toBe(slot.track.label)
      if (slot.essence) expect(ko({ key: 'essenceLabel', params: { name: slot.name } })).toBe(slot.essence.ariaLabel)
    }
    expect(ko(model.hideCompleted.active ? 'hideCompletedOnTitle' : 'hideCompletedOffTitle')).toBe(model.hideCompleted.title)
  })

  it('covers every level, both counts and every recipe meta kind', () => {
    const groups = models.flatMap(([, model]) => model.groups)
    for (const level of [2, 3, 4, 5]) {
      const at = groups.filter((group) => group.level === level)
      expect(at.some((group) => group.complete.count > 0), `${level} complete > 0`).toBe(true)
      expect(at.some((group) => group.complete.count === 0), `${level} complete 0`).toBe(true)
      expect(at.some((group) => group.restore.count > 0), `${level} restore > 0`).toBe(true)
      expect(at.some((group) => group.restore.count === 0), `${level} restore 0`).toBe(true)
    }
    const kinds = new Set(models.flatMap(([, model]) => [...model.slots.values()].map((slot) => slot.recipe.meta.kind)))
    expect([...kinds].sort()).toEqual(['base', 'baseLimit', 'limit'])
  })

  it('maps the tracking banner and the empty board to the model texts', () => {
    expect(ko('empty')).toBe(CHECKLIST_TEXT.empty)
    expect(ko('trackingLabel')).toBe(CHECKLIST_TEXT.trackingLabel)
  })
})
