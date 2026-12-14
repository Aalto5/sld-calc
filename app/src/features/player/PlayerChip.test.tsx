// @vitest-environment happy-dom
/**
 * PlayerChip (the header chip and the player editor in its popover) against common/player.js
 * mountChip, renderChip, buildPlayerPop and bindProfileEditor, run side by side (./test-pair).
 * The cases cover what the browser parity spec (tests/e2e/parity-feedback.spec.ts) cannot set
 * up easily: lookups cancelled on reopening, restrictions and IP blocks, player changes from
 * other windows, the TEMP window lapsing and the outage modes.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TEMP_HANDLE, TEMP_PLAYER } from '~/api/player'
import { STORAGE_KEYS } from '~/state/storage'
import {
  chip,
  click,
  closePairs,
  defaultScript,
  EMERGENCY,
  enter,
  escapeKey,
  expectSame,
  focused,
  H1,
  handle,
  held,
  identity,
  lookupOk,
  NOW,
  pointerOutside,
  PROOF,
  refreshBoth,
  settleBoth,
  setupPair,
  step,
  writeFromAnotherWindow,
  type Pair,
  type Script,
} from './test-pair'

const shared = vi.hoisted(() => ({ view: 'unitboard' as string, toasts: [] as [string, string, string | undefined][] }))

vi.mock('~/shell/use-main-view', () => ({ useMainView: () => shared.view }))
vi.mock('~/ui/toast', () => ({
  showToast: (message: string, type = 'ok', _duration?: number, title?: string) => void shared.toasts.push([message, type, title]),
}))

let script: Script
const setup = (storage: Record<string, string>) => setupPair(shared, script, storage)
const same = (pair: Pair, label: string) => expectSame(pair, shared, label)
const legacyGate = (pair: Pair) => pair.legacyDoc.getElementById('nexusGate')?.dataset.mode ?? null
const lookUp = click('#nexusPlayerPop [data-player-lookup]')

beforeEach(() => {
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  shared.toasts.length = 0
  shared.view = 'unitboard'
  script = defaultScript()
})

afterEach(closePairs)

describe('PlayerChip, against common/player.js', () => {
  it('a new player: the chip, typing, a failed lookup, a lookup with Enter, then closing', async () => {
    const pair = await setup({})
    // No entry gate off nxsweb.github.io: the chip reads 플레이어 인증.
    expect(legacyGate(pair)).toBeNull()
    same(pair, 'mounted')
    await step(pair, chip)
    same(pair, 'open')

    // Spaces and the 3-S2-1- prefix are dropped while typing; 5 digits are not enough.
    await step(pair, handle(' 3-s2-1-12345'))
    same(pair, '5 digits')
    await step(pair, handle('3-S2-1-12345678'))
    same(pair, '8 digits')

    script.lookup = () => ({ status: 404, body: { error: '해당 핸들을 찾을 수 없습니다.' } })
    await step(pair, lookUp)
    same(pair, 'lookup failed')
    // Typing clears the error.
    await step(pair, handle('12345678'))
    same(pair, 'typing after an error')

    script.lookup = lookupOk
    await step(pair, enter)
    same(pair, 'looked up with Enter')
    expect(shared.toasts.at(-1)).toEqual(['플레이어 Alpha님 확인됨', 'ok', '플레이어 확인'])

    // Escape closes it and focuses the chip; a pointer down outside closes it too.
    await step(pair, escapeKey)
    same(pair, 'closed with Escape')
    expect(focused(pair)).toEqual({ legacy: 'btnGlobalPlayer', port: 'btnGlobalPlayer' })
    await step(pair, chip)
    same(pair, 'reopened')
    await step(pair, pointerOutside)
    same(pair, 'closed by a pointer down outside')
  })

  it('closing keeps a lookup in flight; reopening cancels it and starts over', async () => {
    script.lookup = () => ({ fail: 'hang' })
    const pair = await setup({})
    await step(pair, chip)
    await step(pair, handle('12345678'))
    await step(pair, lookUp)
    same(pair, 'looking up')
    await step(pair, chip)
    same(pair, 'closed while looking up')
    await step(pair, chip)
    same(pair, 'reopened')
    // The cancelled lookup stored nothing and refreshed no auth status.
    expect(pair.legacyRequests.map((request) => `${request.method} ${request.path}`)).toEqual(['GET /auth-status', 'POST /handle-lookup'])
  })

  it('a verified player: change, cancel, then a restriction hides the chip until it is lifted', async () => {
    const pair = await setup(identity())
    same(pair, 'mounted')
    await step(pair, chip)
    same(pair, 'verified')
    await step(pair, click('#nexusPlayerPop [data-player-edit]'))
    same(pair, 'editing')
    await step(pair, click('#nexusPlayerPop [data-player-cancel]'))
    same(pair, 'cancelled')
    await step(pair, click('#nexusPlayerPop [data-player-edit]'))

    script.restriction = { handle: H1, reason: '도배', endsAt: NOW + 86_400_000 }
    await refreshBoth(pair)
    same(pair, 'restricted while editing')
    expect(legacyGate(pair)).toBe('blocked')
    // The hidden chip does not open.
    await step(pair, chip)
    same(pair, 'clicked while restricted')

    script.restriction = null
    await refreshBoth(pair)
    same(pair, 'lifted')
    expect(legacyGate(pair)).toBeNull()
    await step(pair, chip)
    same(pair, 'reopened')
  })

  it('a restriction during a lookup closes the popover, and the lookup still finishes', async () => {
    const pair = await setup(identity())
    await step(pair, chip)
    await step(pair, click('#nexusPlayerPop [data-player-edit]'))
    const answer = held()
    script.lookup = answer.answer
    await step(pair, handle('87654321'))
    await step(pair, lookUp)
    same(pair, 'looking up')

    script.restriction = { handle: H1, reason: '도배', endsAt: null }
    await refreshBoth(pair)
    same(pair, 'restricted, still looking up')

    // The new handle is not restricted: the blocked page goes and the chip shows the new player.
    answer.release({ body: { handle: '3-S2-1-87654321', player: 'Gamma', checkedAt: NOW, proof: PROOF } })
    await settleBoth(pair)
    same(pair, 'looked up after the restriction')
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.hallHandleLookup) ?? '{}').handle).toBe('3-S2-1-87654321')
  })

  it('an IP block closes the popover and keeps it shut, the chip still shown', async () => {
    // Without a profile: legacy only announces an IP block from a GET check. In a POST answer the
    // handle's restriction result overwrites the "changed" flag (player.js refreshAuthStatus), so
    // legacy shows the block at the next change while the app, which renders from the store, shows
    // it at once.
    const pair = await setup({})
    await step(pair, chip)
    same(pair, 'open')
    script.ipRestriction = { reason: '도배', endsAt: null }
    await refreshBoth(pair)
    same(pair, 'IP blocked')
    expect(legacyGate(pair)).toBe('blocked')
    await step(pair, chip)
    same(pair, 'clicked while blocked')

    script.ipRestriction = null
    await refreshBoth(pair)
    same(pair, 'lifted')
    expect(legacyGate(pair)).toBeNull()
    await step(pair, chip)
    same(pair, 'reopened')
  })

  it('another window changes the identity while the popover is open', async () => {
    const pair = await setup({})
    await step(pair, chip)
    await step(pair, handle('1234'))
    script.lookup = () => ({ status: 404, body: { error: '해당 핸들을 찾을 수 없습니다.' } })
    await step(pair, handle('12345678'))
    await step(pair, lookUp)
    same(pair, 'error shown')

    // Another window verifies a handle: the chip shows the name, the editor the new profile.
    await writeFromAnotherWindow(pair, identity(H1, 'Beta', NOW - 1_000, '89abcdef01234567'.repeat(4)))
    same(pair, 'changed by another window')
  })

  it('TEMP verification: usable, then after the 120 s window the popover reopens in emergency mode', async () => {
    script.auth = EMERGENCY
    const pair = await setup(identity(TEMP_HANDLE, TEMP_PLAYER, NOW - 5_000))
    same(pair, 'mounted')
    await step(pair, chip)
    same(pair, 'temporary')
    await step(pair, escapeKey)

    vi.setSystemTime(NOW + 121_000)
    await step(pair, chip)
    same(pair, 're-verification after 120 s')
    await step(pair, handle('key-1'))
    await step(pair, lookUp)
    same(pair, 'emergency lookup')
    expect(shared.toasts.at(-1)).toEqual(['비상 임시 인증 완료', 'ok', '플레이어 확인'])
  })

  it('an outage switches the input mode and empties the field', async () => {
    const pair = await setup({})
    await step(pair, chip)
    await step(pair, handle('12345678'))
    script.auth = { ...EMERGENCY, emergency: false }
    script.lookup = () => ({ status: 503, body: { error: 'Blizzard API 인증 장애 상태입니다.' } })
    await step(pair, lookUp)
    same(pair, 'down after a failed lookup')
    script.auth = EMERGENCY
    await refreshBoth(pair)
    same(pair, 'emergency keys accepted')
  })
})
