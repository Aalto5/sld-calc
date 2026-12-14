/**
 * The board reducer: when an update (legacy updateChecklist) runs, what the collapse reducer
 * sees, and what each card keeps between updates.
 */
import { describe, expect, it } from 'vitest'
import type { ChecklistModel } from '~/domain/checklist'
import type { NexusState } from '~/domain/state'
import type { UnitId } from '~/domain/system'
import { advanceBoard, createBoardState, DEFAULT_CARD_MEMORY, selectDetailView, toggleBoardGroup, type BoardInputs, type ChecklistBoardState } from './board-state'
import { catalog, modelOf, runSteps } from './test-support'

/** A driver: inputs like the panel's render, counting model builds. */
function driver(initial: NexusState) {
  let state = initial
  let deps: unknown[] = [state, null]
  let board = createBoardState()
  let builds = 0
  const inputs: { -readonly [K in keyof BoardInputs]: BoardInputs[K] } = {
    inView: false,
    tracked: null,
    pendingLevel: null,
    updateTick: 0,
    deps,
    build: () => {
      builds++
      return modelOf(state, { tracked: inputs.tracked })
    },
  }
  const render = (changes: Partial<Omit<BoardInputs, 'deps' | 'build'>> = {}): ChecklistBoardState => {
    Object.assign(inputs, changes)
    if (deps[0] !== state || deps[1] !== inputs.tracked) deps = [state, inputs.tracked]
    inputs.deps = deps
    board = advanceBoard(board, inputs)
    return board
  }
  return {
    render,
    set(next: NexusState) {
      state = next
    },
    edit(update: (board: ChecklistBoardState) => ChecklistBoardState) {
      board = update(board)
    },
    get builds() {
      return builds
    },
    get board() {
      return board
    },
  }
}

const model = (board: ChecklistBoardState): ChecklistModel => {
  expect(board.model).not.toBeNull()
  return board.model!
}

describe('advanceBoard: when updates run', () => {
  it('renders nothing before the checklist is shown, then updates once on entering', () => {
    const d = driver(runSteps(['cmd 말라쉬']))
    const first = d.render()
    expect(first.model).toBeNull()
    expect(d.render()).toBe(first)
    expect(d.builds).toBe(0)
    d.render({ inView: true })
    expect(d.builds).toBe(1)
    expect(d.board.updates).toBe(1)
    const shown = d.board
    expect(d.render()).toBe(shown)
    expect(d.builds).toBe(1)
  })

  it('updates once per change of the inputs while shown, not while hidden', () => {
    const d = driver(runSteps(['cmd 말라쉬']))
    d.render({ inView: true })
    d.set(runSteps(['done 알라라크 1'], runSteps(['cmd 말라쉬'])))
    d.render()
    d.render()
    expect(d.builds).toBe(2)
    d.render({ inView: false })
    d.set(runSteps(['cmd 불새케리건']))
    d.render()
    d.set(runSteps(['cmd 아몬']))
    d.render()
    expect(d.builds).toBe(2)
    d.render({ inView: true })
    expect(d.builds).toBe(3)
    expect(model(d.board).slots.has('아몬')).toBe(true)
  })

  it('updates once per requestChecklistUpdate tick while shown; ticks while hidden fold into the entry update', () => {
    const d = driver(runSteps(['cmd 말라쉬']))
    d.render({ inView: true })
    d.render({ updateTick: 1 })
    d.render()
    expect(d.builds).toBe(2)
    d.render({ inView: false })
    d.render({ updateTick: 2 })
    d.render({ updateTick: 3 })
    expect(d.builds).toBe(2)
    d.render({ inView: true })
    d.render()
    expect(d.builds).toBe(3)
    expect(d.board.updateTick).toBe(3)
  })

  it('writes the empty message once and keeps it', () => {
    const d = driver(runSteps([]))
    d.render({ inView: true })
    expect(model(d.board).empty).toBe(true)
    expect(d.board.emptyWritten).toBe(true)
    d.set(runSteps(['cmd 말라쉬']))
    d.render()
    expect(model(d.board).empty).toBe(false)
    expect(d.board.emptyWritten).toBe(true)
  })

  it('never writes it for a board that was never empty', () => {
    const d = driver(runSteps(['cmd 말라쉬']))
    d.render({ inView: true })
    expect(d.board.emptyWritten).toBe(false)
  })
})

describe('advanceBoard: collapse', () => {
  it('keeps a user collapse until an update forces it, once per update', () => {
    const d = driver(runSteps(['cmd 불새케리건']))
    d.render({ inView: true })
    expect(d.board.collapse.groups['group-target'].gridHidden).toBe(false)
    d.edit((board) => toggleBoardGroup(board, 'group-target'))
    expect(d.render().collapse.groups['group-target']).toMatchObject({ collapsed: true, gridHidden: true })
    // 최종 목표 is always open with visible cards: the next update re-opens it.
    d.render({ updateTick: 1 })
    expect(d.board.collapse.groups['group-target']).toMatchObject({ collapsed: false, gridHidden: false })
  })

  it('opens every shown group while tracking and restores the snapshot after', () => {
    const d = driver(runSteps(['cmd 불새케리건/나루드']))
    d.render({ inView: true })
    d.edit((board) => toggleBoardGroup(board, 'group-upper-hidden'))
    d.edit((board) => toggleBoardGroup(board, 'group-special'))
    const before = d.render().collapse.groups
    expect(before['group-upper-hidden'].gridHidden).toBe(false)
    expect(before['group-special'].gridHidden).toBe(true)
    d.render({ tracked: '불새케리건' })
    expect(d.board.collapse.snapshot).not.toBeNull()
    for (const group of model(d.board).groups) if (group.shown) expect(d.board.collapse.groups[group.id].gridHidden, group.id).toBe(false)
    d.render({ tracked: null })
    expect(d.board.collapse.snapshot).toBeNull()
    expect(d.board.collapse.groups['group-upper-hidden'].gridHidden).toBe(false)
    expect(d.board.collapse.groups['group-basic-hidden'].gridHidden).toBe(before['group-basic-hidden'].gridHidden)
  })

  it('takes the snapshot when tracking starts outside the view, and restores it on the next update', () => {
    const d = driver(runSteps(['cmd 불새케리건']))
    d.render({ inView: true })
    d.render({ inView: false })
    d.render({ tracked: '불새케리건' })
    expect(d.board.collapse.snapshot).not.toBeNull()
    d.render({ tracked: null })
    expect(d.board.collapse.snapshot).not.toBeNull()
    d.render({ inView: true })
    expect(d.board.collapse.snapshot).toBeNull()
  })
})

describe('advanceBoard: group 완료 titles', () => {
  it('shows the bare description after a confirmation ends, until the next update', () => {
    const d = driver(runSteps(['cmd 불새케리건']))
    d.render({ inView: true })
    d.render({ pendingLevel: 3 })
    expect(d.board.bareCompleteTitles.size).toBe(0)
    d.render({ pendingLevel: 4 })
    expect([...d.board.bareCompleteTitles]).toEqual([3])
    d.render({ pendingLevel: null })
    expect([...d.board.bareCompleteTitles].sort()).toEqual([3, 4])
    d.render({ updateTick: 1 })
    expect(d.board.bareCompleteTitles.size).toBe(0)
  })

  it('clears them with the update a confirmed click causes', () => {
    const d = driver(runSteps(['cmd 불새케리건']))
    d.render({ inView: true })
    d.render({ pendingLevel: 2 })
    d.set(runSteps(['groupDone 2'], runSteps(['cmd 불새케리건'])))
    d.render({ pendingLevel: null })
    expect(d.board.bareCompleteTitles.size).toBe(0)
  })
})

/** A board where `material` is a card other than a final goal, and one where it is a final goal. */
function findMaterial(): { goal: string; material: UnitId } {
  const state = runSteps(['cmd 말라쉬'])
  const slot = [...modelOf(state).slots.values()].find((s) => !s.finalGoal && s.track.shown && catalog.get(s.id)?.recipe)
  expect(slot).toBeDefined()
  return { goal: '말라쉬', material: slot!.id }
}

describe('advanceBoard: what cards keep between updates', () => {
  it('keeps the recipe of the other role (goal block / 조합법 tab) from the last update that used it', () => {
    const { goal, material } = findMaterial()
    const d = driver(runSteps([`cmd ${goal}`]))
    d.render({ inView: true })
    const asMaterial = model(d.board).slots.get(material)!
    expect(d.board.cards.get(material)).toMatchObject({ goalRecipe: null, detailRecipe: asMaterial.recipe })
    d.set(runSteps([`cmd ${material}`]))
    d.render()
    const asGoal = model(d.board).slots.get(material)!
    expect(asGoal.finalGoal).toBe(true)
    expect(d.board.cards.get(material)).toMatchObject({ goalRecipe: asGoal.recipe, detailRecipe: asMaterial.recipe })
  })

  it('keeps the track button state from the last update that showed it', () => {
    const { goal, material } = findMaterial()
    const d = driver(runSteps([`cmd ${goal}`]))
    d.render({ inView: true, tracked: material })
    expect(d.board.cards.get(material)?.trackPressed).toBe(true)
    // A board where the card is not on the board at all: its element keeps the old state.
    d.set(runSteps(['cmd 아몬']))
    d.render({ tracked: null })
    if (!model(d.board).slots.has(material)) expect(d.board.cards.get(material)?.trackPressed).toBe(true)
    d.set(runSteps([`cmd ${goal}`]))
    d.render()
    expect(d.board.cards.get(material)?.trackPressed).toBe(false)
  })

  it('keeps the picked detail tab across updates; final goals ignore tab clicks', () => {
    const { goal, material } = findMaterial()
    const d = driver(runSteps([`cmd ${goal}`]))
    d.render({ inView: true })
    expect(d.board.cards.get(material)?.detailView).toBe('usage')
    d.edit((board) => selectDetailView(board, material, 'recipe'))
    const picked = d.board
    expect(picked.cards.get(material)?.detailView).toBe('recipe')
    d.edit((board) => selectDetailView(board, material, 'recipe'))
    expect(d.board).toBe(picked)
    d.set(runSteps(['done 알라라크 1'], runSteps([`cmd ${goal}`])))
    d.render()
    expect(d.board.cards.get(material)?.detailView).toBe('recipe')
    const before = d.board
    d.edit((board) => selectDetailView(board, goal, 'recipe'))
    expect(d.board).toBe(before)
    expect(d.board.cards.get(goal) ?? DEFAULT_CARD_MEMORY).toMatchObject({ detailView: 'usage' })
  })
})
