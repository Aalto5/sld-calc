/**
 * The state part of the legacy update pipeline: debouncedUpdateAllPanels() followed by
 * saveNexusState() in a main window. Run it on the draft after every operation whose result
 * has `commit`, then publish the draft and persist serializeSaveData(draft).
 */
import { clampCompletedUnits } from './progress'
import { syncPresetUsageState } from './presets'
import { calculateBoardRequirements, type BoardRequirements } from './requirements'
import { sanitizeRuntimeState } from './persistence'
import type { NexusContext, NexusState } from './state'

/**
 * Legacy order: requirements → clamp (recalculating if it changed anything; the retained
 * prune runs inside) → preset usage sync → sanitize (the save step). Returns the requirements
 * of the reconciled state.
 *
 * Legacy renders between the clamp and the save, so its board and cost board show the state
 * before sanitize until the next update. In practice that only differs for a re-selected
 * completed target (e.g. by a preset), which the sanitize drops: legacy keeps drawing its
 * materials, the save never contains it. The port returns the requirements of what it
 * publishes, which is what legacy computes at its next update.
 */
export function reconcile(ctx: NexusContext, draft: NexusState): BoardRequirements {
  const calc = calculateBoardRequirements(ctx.cat, draft.active, draft.completed)
  clampCompletedUnits(ctx, draft, calc)
  syncPresetUsageState(ctx, draft)
  sanitizeRuntimeState(ctx.cat, draft)
  return calculateBoardRequirements(ctx.cat, draft.active, draft.completed)
}
