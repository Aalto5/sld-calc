/**
 * Boards for the checklist unit tests: one-line steps ('cmd 말라쉬*2', 'done 알라라크 1',
 * 'groupDone 3', …) run through the store loop (clone → op → reconcile), as the app does.
 */
import { buildChecklistModel, type ChecklistModel, type ChecklistOptions } from '~/domain/checklist'
import { createNexusContext } from '~/domain/context'
import { getCatalog } from '~/domain/data'
import { completeGroup, completeUnit, resetGroupCompleted } from '~/domain/progress'
import { runPreset } from '~/domain/presets'
import { reconcile } from '~/domain/reconcile'
import { calculateBoardRequirements } from '~/domain/requirements'
import { processCommand } from '~/domain/search'
import { pauseCartUnit, resetUnitboard, setUnitQty, toggleHideCompleted, toggleUnitSelection } from '~/domain/selection'
import { cloneState, createEmptyState, type NexusState, type OpResult } from '~/domain/state'

export const catalog = getCatalog()
export const checklistContext = createNexusContext(catalog, { view: 'checklist' })

export function modelOf(state: NexusState, options?: ChecklistOptions): ChecklistModel {
  return buildChecklistModel(checklistContext, state, calculateBoardRequirements(catalog, state.active, state.completed), options)
}

export function runSteps(lines: readonly string[], start: NexusState = createEmptyState()): NexusState {
  let state = start
  for (const line of lines) {
    const [name = '', ...args] = line.split(' ')
    const num = (value: string | undefined) => (value === undefined ? undefined : Number(value))
    const levels = modelOf(state).restoreLevels
    const op = (fn: (draft: NexusState) => OpResult) => {
      const draft = cloneState(state)
      if (fn(draft).commit) reconcile(checklistContext, draft)
      state = draft
    }
    const ctx = checklistContext
    switch (name) {
      case 'cmd': op((s) => processCommand(ctx, s, args.join(' '))); break
      case 'toggle': op((s) => toggleUnitSelection(ctx, s, args[0]!, num(args[1]))); break
      case 'qty': op((s) => setUnitQty(ctx, s, args[0]!, Number(args[1]))); break
      case 'preset': op((s) => runPreset(ctx, s, Number(args[0]))); break
      case 'done': op((s) => completeUnit(ctx, s, args[0]!, num(args[1]))); break
      case 'groupDone': op((s) => completeGroup(ctx, s, Number(args[0]), levels)); break
      case 'groupRestore': op((s) => resetGroupCompleted(ctx, s, Number(args[0]), levels)); break
      case 'pause': op((s) => pauseCartUnit(ctx, s, args[0]!)); break
      case 'resetBoard': op((s) => resetUnitboard(ctx, s)); break
      case 'hide': op((s) => toggleHideCompleted(s)); break
      default: throw new Error(`unknown step ${line}`)
    }
  }
  return state
}
