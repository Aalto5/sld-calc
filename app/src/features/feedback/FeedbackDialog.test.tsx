// @vitest-environment happy-dom
/**
 * FeedbackDialog against legacy common/feedback.js and common/player.js, run side by side
 * (~/features/player/test-pair): legacy with index.html's header and dialog markup in its own
 * happy-dom window, the port rendered in the test's window, with the same Worker, storage, clock
 * and random bytes. After each step the dialog, chip and popover DOM, the requests, the stored
 * identity and the toasts must be the same.
 *
 * Since V6 the dialog has no player editor: it sends as the player verified with the header
 * chip (a hidden `player` field) and follows player changes while open. The cases cover what the
 * browser parity spec (tests/e2e/parity-feedback.spec.ts) cannot set up easily: verifying
 * between openings, changes from other windows, restrictions and IP blocks while open, the TEMP
 * window lapsing, the category per view, and closing attempts while sending.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FeedbackView } from '~/api/feedback'
import { TEMP_HANDLE, TEMP_PLAYER } from '~/api/player'
import {
  chip,
  click,
  closePairs,
  defaultScript,
  EMERGENCY,
  escapeDialog,
  escapeKey,
  expectSame,
  fill,
  H1,
  handle,
  held,
  identity,
  NOW,
  openDialog,
  refreshBoth,
  settleBoth,
  setupPair,
  step,
  submit,
  UP,
  writeFromAnotherWindow,
  type Pair,
  type Script,
} from '~/features/player/test-pair'

const shared = vi.hoisted(() => ({ view: 'unitboard' as string, toasts: [] as [string, string, string | undefined][] }))

vi.mock('~/shell/use-main-view', () => ({ useMainView: () => shared.view }))
vi.mock('~/ui/toast', () => ({
  showToast: (message: string, type = 'ok', _duration?: number, title?: string) => void shared.toasts.push([message, type, title]),
}))

let script: Script
const setup = (storage: Record<string, string>, view?: FeedbackView) => setupPair(shared, script, storage, view)
const same = (pair: Pair, label: string) => expectSame(pair, shared, label)
const sendDisabled = (doc: Document) => doc.querySelector<HTMLButtonElement>('#feedbackForm [type="submit"]')?.disabled

beforeEach(() => {
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  shared.toasts.length = 0
  shared.view = 'unitboard'
  script = defaultScript()
})

afterEach(closePairs)

describe('FeedbackDialog, against common/feedback.js', () => {
  it('a new player cannot send until verified with the chip; sending, success, then an error', async () => {
    const pair = await setup({})
    same(pair, 'bound')
    await step(pair, openDialog)
    same(pair, 'open')
    await step(pair, fill('  제목  ', '  내용\n둘째 줄  '))
    same(pair, 'filled, not verified')
    expect(sendDisabled(pair.appDoc)).toBe(true)

    // Verified with the chip between openings; the dialog keeps what was typed.
    await step(pair, escapeDialog)
    await step(pair, chip)
    await step(pair, handle('12345678'))
    await step(pair, click('#nexusPlayerPop [data-player-lookup]'))
    await step(pair, escapeKey)
    await step(pair, openDialog)
    same(pair, 'verified')
    expect(sendDisabled(pair.appDoc)).toBe(false)

    const answer = held()
    script.feedback = answer.answer
    await step(pair, submit)
    same(pair, 'sending')
    // Neither Esc, the backdrop nor the close buttons close it now.
    await step(pair, escapeDialog)
    await step(pair, click('#creatorInfoDialog'))
    await step(pair, click('.gh-creator-close'))
    same(pair, 'still sending')

    answer.release({ body: { ok: true } })
    await settleBoth(pair)
    same(pair, 'sent')
    expect(shared.toasts.at(-1)).toEqual(['건의 사항이 제작자에게 전달되었습니다.', 'ok', '건의하기'])

    await step(pair, openDialog)
    same(pair, 'reopened')
    script.feedback = () => ({ status: 500, body: { error: '건의 저장 중 오류가 발생했습니다.' } })
    await step(pair, fill('제목', '내용'))
    await step(pair, submit)
    same(pair, 'error')
    expect(shared.toasts.at(-1)).toEqual(['건의 저장 중 오류가 발생했습니다.', 'err', '건의하기'])
  })

  it('another window verifies a player while the dialog is open', async () => {
    const pair = await setup({})
    await step(pair, openDialog)
    await step(pair, fill('제목', '내용'))
    same(pair, 'not verified')
    await writeFromAnotherWindow(pair, identity(H1, 'Beta', NOW - 1_000, '89abcdef01234567'.repeat(4)))
    same(pair, 'verified in another window')
    expect(sendDisabled(pair.appDoc)).toBe(false)
  })

  it('a restriction, then an IP block, disable the fields while the dialog is open', async () => {
    const pair = await setup(identity())
    await step(pair, openDialog)
    await step(pair, fill('제목', '내용'))
    same(pair, 'ready')

    script.restriction = { handle: H1, reason: '도배', endsAt: NOW + 86_400_000 }
    await refreshBoth(pair)
    same(pair, 'restricted')
    script.restriction = null
    await refreshBoth(pair)
    same(pair, 'lifted')

    // Legacy announces it with another change, here the page's IP (see the IP block case in
    // PlayerChip.test.tsx); the handle itself is not restricted.
    script.auth = { ...UP, ip: '203.0.113.7' }
    script.ipRestriction = { reason: '도배', endsAt: null }
    await refreshBoth(pair)
    same(pair, 'IP blocked')
    // The fields are disabled; the send button is not, as legacy's profileUsable() ignores IP
    // blocks (its blocked page covers the dialog, and the Worker answers ip_restricted).
    expect(pair.appDoc.querySelector<HTMLInputElement>('#feedbackForm [name="subject"]')?.disabled).toBe(true)
    expect(sendDisabled(pair.appDoc)).toBe(false)
  })

  it('a TEMP verification that lapses: reopening after 120 s disables sending', async () => {
    script.auth = EMERGENCY
    const pair = await setup(identity(TEMP_HANDLE, TEMP_PLAYER, NOW - 5_000))
    await step(pair, openDialog)
    await step(pair, fill('제목', '내용'))
    same(pair, 'temporary')
    expect(sendDisabled(pair.appDoc)).toBe(false)
    await step(pair, escapeDialog)

    vi.setSystemTime(NOW + 121_000)
    await step(pair, openDialog)
    same(pair, 'lapsed')
    expect(sendDisabled(pair.appDoc)).toBe(true)
  })

  it.each<FeedbackView>(['checklist', 'builder'])('opened from the %s view: category and view', async (view) => {
    const pair = await setup(identity(), view)
    await step(pair, openDialog)
    same(pair, view)
    await step(pair, click('.gh-feedback-categories input[value="unit"]'))
    await step(pair, fill('제목', '내용'))
    await step(pair, submit)
    same(pair, `${view} sent`)
    expect(JSON.parse(pair.port.api.requests.at(-1)?.body ?? '{}')).toMatchObject({ category: 'unit', view })
  })
})
