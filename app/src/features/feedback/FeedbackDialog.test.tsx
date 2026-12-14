// @vitest-environment happy-dom
/**
 * FeedbackDialog against legacy common/feedback.js and common/player.js (bindProfileEditor),
 * run side by side: legacy with the index.html dialog markup in its own happy-dom window, the
 * port rendered in the test's window. Both get the same scripted Worker, storage, clock and
 * random bytes; after each step the dialog DOM, the requests (headers included), the stored
 * identity and the toasts must be the same.
 *
 * The cases cover what the browser parity spec (tests/e2e/parity-feedback.spec.ts) cannot set
 * up easily: lookups cancelled by closing, player changes while editing, the TEMP window
 * lapsing, the category per view, and closing attempts while sending.
 */
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FeedbackView } from '~/api/feedback'
import { refreshAuthStatus, TEMP_HANDLE, TEMP_PLAYER } from '~/api/player'
import { apiRoutes, fakeFetch, loadLegacyCommon, localStorageRecord, plain, seededBytes, settle, startPortPlayer, type FakeAnswer, type LegacyCommon, type PortPlayer, type RecordedRequest, type Route } from '~/api/test-support'
import { STORAGE_KEYS } from '~/state/storage'
import { closeFeedbackDialog, feedbackDialogStore, openFeedbackDialog } from './dialog-state'
import { FeedbackDialog } from './FeedbackDialog'

const shared = vi.hoisted(() => ({ view: 'unitboard' as string, toasts: [] as [string, string, string | undefined][] }))

vi.mock('~/shell/use-main-view', () => ({ useMainView: () => shared.view }))
vi.mock('~/ui/toast', () => ({
  showToast: (message: string, type = 'ok', _duration?: number, title?: string) => void shared.toasts.push([message, type, title]),
}))

const NOW = Date.UTC(2026, 11, 14, 3, 0, 0)
const PROOF = 'f'.repeat(64)
const H1 = '3-S2-1-12345678'
const UP = { state: 'up', emergency: false, outageSince: 0, checkedAt: NOW }
const EMERGENCY = { state: 'down', emergency: true, outageSince: NOW - 3_600_000, checkedAt: NOW }

/** A stored identity; the owner token is the one seededBytes(7) generates on both sides. */
function identity(handle = H1, player = 'Alpha', checkedAt = NOW - 60_000, token = '0123456789abcdef'.repeat(4)): Record<string, string> {
  const lookup = { handle, player, checkedAt, proof: PROOF, proofCheckedAt: checkedAt, nicknameHistory: handle === TEMP_HANDLE ? [] : [{ handle, player, checkedAt }] }
  return { [STORAGE_KEYS.hallOwner]: token, [STORAGE_KEYS.hallPlayer]: player, [STORAGE_KEYS.hallHandleLookup]: JSON.stringify(lookup) }
}

/** A Worker whose answers the test changes between steps (both sides read the same script). */
interface Script {
  auth: Record<string, unknown>
  restriction: unknown
  lookup: (body: { handle: string; emergencyCode?: string }) => FakeAnswer
  feedback: () => FakeAnswer | Promise<FakeAnswer>
}

function lookupOk(body: { handle: string; emergencyCode?: string }): FakeAnswer {
  if (typeof body.emergencyCode === 'string') return { body: { handle: TEMP_HANDLE, player: TEMP_PLAYER, checkedAt: NOW, proof: PROOF } }
  return { body: { handle: body.handle, player: 'Alpha', checkedAt: NOW, proof: PROOF } }
}

function worker(script: Script): Route {
  return apiRoutes({
    '/auth-status': (request) => ({ body: request.method === 'GET' ? script.auth : { ...script.auth, restriction: script.restriction } }),
    '/handle-lookup': (request) => script.lookup(JSON.parse(request.body ?? '{}')),
    '/feedback': () => script.feedback(),
  })
}

/* ── The DOM both sides render, normalized ── */

interface Shape {
  tag: string
  attrs: Record<string, string>
  text: string[]
  props: Record<string, unknown>
  children: Shape[]
}

/**
 * Tag, attributes (no inline style: legacy's fit() measures, which happy-dom cannot), own text
 * nodes, and the live value/checked of fields. The `value` attribute is left out: legacy sets
 * the property; React also writes the attribute of the hidden field.
 */
function shape(el: Element): Shape {
  const attrs: Record<string, string> = {}
  for (const attr of Array.from(el.attributes).sort((a, b) => a.name.localeCompare(b.name))) {
    if (attr.name === 'style' || attr.name === 'value') continue
    // Legacy's relative './asset/…' vs the app base: the same file.
    attrs[attr.name] = attr.name === 'src' ? attr.value.replace(/^.*?asset\//, 'asset/') : attr.value
  }
  const props: Record<string, unknown> = {}
  if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
    const field = el as HTMLInputElement
    props.value = field.value
    if (field.type === 'radio') props.checked = field.checked
  }
  const text = Array.from(el.childNodes)
    .filter((node) => node.nodeType === 3 && (node.nodeValue ?? '').trim())
    .map((node) => node.nodeValue ?? '')
  return { tag: el.tagName.toLowerCase(), attrs, text, props, children: Array.from(el.children).map(shape) }
}

/* ── One side each ── */

interface Pair {
  readonly legacy: LegacyCommon
  readonly port: PortPlayer
  readonly legacyRequests: RecordedRequest[]
  readonly legacyDoc: Document
  readonly appDoc: Document
}

let pairs: Pair[] = []
let script: Script

async function setup(storage: Record<string, string>, view: FeedbackView = 'unitboard'): Promise<Pair> {
  const legacyApi = fakeFetch(worker(script))
  const legacy = await loadLegacyCommon({ fetch: legacyApi.fetch, storage, feedbackView: view, randomBytes: seededBytes(7), appVersion: 'V5' })
  shared.view = view
  const port = await startPortPlayer(worker(script), storage, seededBytes(7))
  const pair = { legacy, port, legacyRequests: legacyApi.requests, legacyDoc: legacy.window.document as Document, appDoc: document }
  pairs.push(pair)
  await act(async () => {
    render(
      <QueryClientProvider client={port.client}>
        <button type="button" id="btnGlobalFeedback" onClick={(event) => openFeedbackDialog(event.currentTarget)}>
          건의하기
        </button>
        <FeedbackDialog />
      </QueryClientProvider>,
    )
    await settle()
  })
  await legacy.settle()
  return pair
}

/** Runs the same DOM step on both sides and lets both settle. */
async function step(pair: Pair, action: (doc: Document, win: Window & typeof globalThis) => void | Promise<void>): Promise<void> {
  await action(pair.legacyDoc, pair.legacy.window)
  await pair.legacy.settle()
  await act(async () => {
    await action(pair.appDoc, window)
    await settle()
  })
}

function expectSame(pair: Pair, label: string): void {
  const legacyDialog = pair.legacyDoc.getElementById('creatorInfoDialog')
  const appDialog = pair.appDoc.getElementById('creatorInfoDialog')
  if (!legacyDialog || !appDialog) throw new Error('dialog missing')
  expect(shape(appDialog), `${label}: dialog DOM`).toEqual(shape(legacyDialog))
  expect(pair.port.api.requests, `${label}: requests`).toEqual(pair.legacyRequests)
  expect(localStorageRecord(), `${label}: storage`).toEqual(pair.legacy.storage())
  expect(shared.toasts, `${label}: toasts`).toEqual(plain(pair.legacy.toasts))
}

/* ── DOM actions (the same code drives legacy's window and the test's) ── */

const $ = <T extends Element = HTMLElement>(doc: Document, selector: string): T => {
  const el = doc.querySelector<T>(selector)
  if (!el) throw new Error(`missing ${selector}`)
  return el
}

/** Types like a user: the prototype's value setter (past React's tracker), then a bubbling input event. */
function typeInto(doc: Document, win: Window & typeof globalThis, selector: string, value: string): void {
  const field = $<HTMLInputElement>(doc, selector)
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')?.set?.call(field, value)
  field.dispatchEvent(new win.Event('input', { bubbles: true }))
}

const open = (doc: Document) => $(doc, '#btnGlobalFeedback').click()
const click = (selector: string) => (doc: Document) => $(doc, selector).click()
const submit = (doc: Document, win: Window & typeof globalThis) => {
  $(doc, '#feedbackForm').dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }))
}
/** Esc: the browser fires a cancelable `cancel`, then closes unless it was prevented. */
const escape = (doc: Document, win: Window & typeof globalThis) => {
  const dialog = $<HTMLDialogElement>(doc, '#creatorInfoDialog')
  if (dialog.dispatchEvent(new win.Event('cancel', { cancelable: true }))) dialog.close()
}
const fill = (subject: string, content: string) => (doc: Document, win: Window & typeof globalThis) => {
  typeInto(doc, win, '#feedbackForm [name="subject"]', subject)
  typeInto(doc, win, '#feedbackForm [name="content"]', content)
}
const handle = (value: string) => (doc: Document, win: Window & typeof globalThis) => typeInto(doc, win, '[data-player-handle]', value)

beforeEach(() => {
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  shared.toasts.length = 0
  shared.view = 'unitboard'
  script = { auth: UP, restriction: null, lookup: lookupOk, feedback: () => ({ body: { ok: true } }) }
})

afterEach(async () => {
  cleanup()
  closeFeedbackDialog()
  feedbackDialogStore.setState(() => ({ open: false, trigger: null }))
  for (const pair of pairs) {
    pair.port.stop()
    pair.port.client.clear()
    await pair.legacy.close()
  }
  pairs = []
  vi.useRealTimers()
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('FeedbackDialog, against common/feedback.js', () => {
  it('a new player: typing, a failed lookup, a lookup, sending, success, then an error', async () => {
    const pair = await setup({})
    expectSame(pair, 'bound')
    await step(pair, open)
    expectSame(pair, 'open')

    // Spaces and the 3-S2-1- prefix are dropped while typing; 5 digits are not enough.
    await step(pair, handle(' 3-s2-1-12345'))
    expectSame(pair, '5 digits')
    await step(pair, handle('3-S2-1-12345678'))
    expectSame(pair, '8 digits')

    script.lookup = () => ({ status: 404, body: { error: '해당 핸들을 찾을 수 없습니다.' } })
    await step(pair, click('[data-player-lookup]'))
    expectSame(pair, 'lookup failed')
    // Typing clears the error.
    await step(pair, handle('12345678'))
    expectSame(pair, 'typing after an error')

    script.lookup = lookupOk
    await step(pair, (doc, win) => {
      $(doc, '[data-player-handle]').dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    })
    expectSame(pair, 'looked up with Enter')
    expect(shared.toasts.at(-1)).toEqual(['플레이어 Alpha님 확인됨', 'ok', '플레이어 확인'])

    await step(pair, fill('  제목  ', '  내용\n둘째 줄  '))
    expectSame(pair, 'filled')

    // One answer for both sides, held until released.
    let release!: (answer: FakeAnswer) => void
    const held = new Promise<FakeAnswer>((resolve) => (release = resolve))
    script.feedback = () => held
    await step(pair, submit)
    expectSame(pair, 'sending')
    // Neither Esc, the backdrop nor the close buttons close it now.
    await step(pair, escape)
    await step(pair, click('#creatorInfoDialog'))
    await step(pair, click('.gh-creator-close'))
    expectSame(pair, 'still sending')

    release({ body: { ok: true } })
    await pair.legacy.settle()
    await act(settle)
    expectSame(pair, 'sent')
    expect(shared.toasts.at(-1)).toEqual(['건의 사항이 제작자에게 전달되었습니다.', 'ok', '건의하기'])

    await step(pair, open)
    expectSame(pair, 'reopened')
    script.feedback = () => ({ status: 500, body: { error: '건의 저장 중 오류가 발생했습니다.' } })
    await step(pair, fill('제목', '내용'))
    await step(pair, submit)
    expectSame(pair, 'error')
    expect(shared.toasts.at(-1)).toEqual(['건의 저장 중 오류가 발생했습니다.', 'err', '건의하기'])
  })

  it('closing cancels a lookup in flight, and the editor starts over', async () => {
    script.lookup = () => ({ fail: 'hang' })
    const pair = await setup({})
    await step(pair, open)
    await step(pair, handle('12345678'))
    await step(pair, click('[data-player-lookup]'))
    expectSame(pair, 'looking up')
    await step(pair, escape)
    expectSame(pair, 'closed')
    await step(pair, open)
    expectSame(pair, 'reopened')
    // The cancelled lookup stored nothing and refreshed no auth status.
    expect(pair.legacyRequests.map((request) => `${request.method} ${request.path}`)).toEqual(['GET /auth-status', 'POST /handle-lookup'])
  })

  it('a verified player: change, cancel, and a restriction that arrives while editing', async () => {
    const pair = await setup(identity())
    await step(pair, open)
    expectSame(pair, 'verified')
    await step(pair, click('[data-player-edit]'))
    expectSame(pair, 'editing')
    await step(pair, click('[data-player-cancel]'))
    expectSame(pair, 'cancelled')
    await step(pair, click('[data-player-edit]'))

    script.restriction = { handle: H1, reason: '도배', endsAt: NOW + 86_400_000 }
    await pair.legacy.player.refreshAuthStatus(true)
    await pair.legacy.settle()
    await act(async () => {
      await refreshAuthStatus(pair.port.client, true)
      await settle()
    })
    expectSame(pair, 'restricted while editing')
    // The edit button is disabled and ignores clicks; the fields stay disabled.
    await step(pair, click('[data-player-edit]'))
    expectSame(pair, 'restricted')
  })

  it('a restriction that arrives during a lookup cancels it', async () => {
    const pair = await setup(identity())
    await step(pair, open)
    await step(pair, click('[data-player-edit]'))
    script.lookup = () => ({ fail: 'hang' })
    await step(pair, handle('87654321'))
    await step(pair, click('[data-player-lookup]'))
    expectSame(pair, 'looking up')

    script.restriction = { handle: H1, reason: '도배', endsAt: null }
    await pair.legacy.player.refreshAuthStatus(true)
    await pair.legacy.settle()
    await act(async () => {
      await refreshAuthStatus(pair.port.client, true)
      await settle()
    })
    expectSame(pair, 'restricted, lookup cancelled')
    // Nothing was stored for the cancelled lookup.
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.hallHandleLookup) ?? '{}').handle).toBe(H1)
  })

  it('another window changes the identity while the editor is open', async () => {
    const pair = await setup({})
    await step(pair, open)
    await step(pair, handle('1234'))
    script.lookup = () => ({ status: 404, body: { error: '해당 핸들을 찾을 수 없습니다.' } })
    await step(pair, handle('12345678'))
    await step(pair, click('[data-player-lookup]'))
    expectSame(pair, 'error shown')

    // Another window verifies a handle: the editor closes on the new profile.
    const other = identity(H1, 'Beta', NOW - 1_000, '89abcdef01234567'.repeat(4))
    for (const [key, value] of Object.entries(other)) pair.legacy.window.localStorage.setItem(key, value)
    pair.legacy.dispatchStorage(STORAGE_KEYS.hallHandleLookup, other[STORAGE_KEYS.hallHandleLookup])
    await pair.legacy.settle()
    await act(async () => {
      for (const [key, value] of Object.entries(other)) localStorage.setItem(key, value)
      window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEYS.hallHandleLookup, newValue: other[STORAGE_KEYS.hallHandleLookup], storageArea: localStorage }))
      await settle()
    })
    expectSame(pair, 'changed by another window')
  })

  it('TEMP verification: usable, then after the 120 s window the editor reopens in emergency mode', async () => {
    script.auth = EMERGENCY
    const pair = await setup(identity(TEMP_HANDLE, TEMP_PLAYER, NOW - 5_000))
    await step(pair, open)
    expectSame(pair, 'temporary')
    await step(pair, escape)

    vi.setSystemTime(NOW + 121_000)
    await step(pair, open)
    expectSame(pair, 're-verification after 120 s')
    await step(pair, handle('key-1'))
    await step(pair, click('[data-player-lookup]'))
    expectSame(pair, 'emergency lookup')
    expect(shared.toasts.at(-1)).toEqual(['비상 임시 인증 완료', 'ok', '플레이어 확인'])
  })

  it('an outage switches the input mode and empties the field', async () => {
    const pair = await setup({})
    await step(pair, open)
    await step(pair, handle('12345678'))
    script.auth = { ...EMERGENCY, emergency: false }
    script.lookup = () => ({ status: 503, body: { error: 'Blizzard API 인증 장애 상태입니다.' } })
    await step(pair, click('[data-player-lookup]'))
    expectSame(pair, 'down after a failed lookup')
    script.auth = EMERGENCY
    await pair.legacy.player.refreshAuthStatus(true)
    await pair.legacy.settle()
    await act(async () => {
      await refreshAuthStatus(pair.port.client, true)
      await settle()
    })
    expectSame(pair, 'emergency keys accepted')
  })

  it.each<FeedbackView>(['checklist', 'builder'])('opened from the %s view: category and view', async (view) => {
    const pair = await setup(identity(), view)
    await step(pair, open)
    expectSame(pair, view)
    await step(pair, click('.gh-feedback-categories input[value="unit"]'))
    await step(pair, fill('제목', '내용'))
    await step(pair, submit)
    expectSame(pair, `${view} sent`)
    expect(JSON.parse(pair.port.api.requests.at(-1)?.body ?? '{}')).toMatchObject({ category: 'unit', view })
  })
})
