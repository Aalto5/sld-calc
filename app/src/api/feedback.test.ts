// @vitest-environment happy-dom
/**
 * Differential tests: the real common/feedback.js (with player.js and the dialog markup of
 * index.html) runs in its own happy-dom window and is driven like a user would; the port's
 * submitFeedback runs here against the same scripted Worker. Requests, stored bytes and the
 * toast texts must match.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { APP_VERSION } from '~/config'
import { translate } from '~/i18n/messages'
import { STORAGE_KEYS } from '~/state/storage'
import { isApiError } from './client'
import {
  buildFeedbackPayload,
  canSubmitFeedback,
  defaultFeedbackCategory,
  FEEDBACK_LIMITS,
  feedbackCounter,
  feedbackErrorMessage,
  feedbackIssues,
  submitFeedback,
  type FeedbackCategory,
  type FeedbackInput,
  type FeedbackView,
} from './feedback'
import { apiMessages } from './messages'
import { playerStore, profileUsable, restrictionFor } from './player'
import {
  apiRoutes,
  fakeFetch,
  loadLegacyCommon,
  localStorageRecord,
  plain,
  startPortPlayer,
  type FakeAnswer,
  type LegacyCommon,
  type PortPlayer,
  type Route,
} from './test-support'

const NOW = Date.UTC(2026, 11, 14, 3, 0, 0)
const TOKEN = '0123456789abcdef'.repeat(4)
const PROOF = 'f'.repeat(64)
const NEW_PROOF = 'e'.repeat(64)
const H1 = '3-S2-1-12345678'
/** A POST /auth-status answer that confirms the handle is not restricted (profileUsable). */
const AUTH_CLEAR = { state: 'up', emergency: false, outageSince: 0, checkedAt: NOW, restriction: null }
const RESTRICTION = { handle: H1, reason: '도배', endsAt: NOW + 3_600_000 }
const ko = (key: keyof typeof apiMessages) => translate(apiMessages, 'ko', key)

/** A verified identity whose proof is `proofAge` ms old. */
function identity(proofAge = 60_000): Record<string, string> {
  const checkedAt = NOW - proofAge
  const lookup = { handle: H1, player: 'Alpha', checkedAt, proof: PROOF, proofCheckedAt: checkedAt, nicknameHistory: [{ handle: H1, player: 'Alpha', checkedAt }] }
  return { [STORAGE_KEYS.hallOwner]: TOKEN, [STORAGE_KEYS.hallPlayer]: 'Alpha', [STORAGE_KEYS.hallHandleLookup]: JSON.stringify(lookup) }
}

interface Script {
  readonly feedback?: FakeAnswer
  readonly lookup?: FakeAnswer
  readonly auth?: FakeAnswer
}

/** The Worker: /auth-status, /handle-lookup and /feedback answers. */
function worker(script: Script): Route {
  return apiRoutes({
    '/auth-status': () => script.auth ?? { body: AUTH_CLEAR },
    '/handle-lookup': () => script.lookup ?? { status: 500, body: { error: 'no scripted answer' } },
    '/feedback': () => script.feedback ?? { body: { ok: true } },
  })
}

interface LegacyDialog {
  readonly legacy: LegacyCommon
  readonly requests: ReturnType<typeof fakeFetch>['requests']
  open(): void
  fill(input: Partial<FeedbackInput>): void
  submitDisabled(): boolean
  counters(): [string, string]
  category(): string
  submit(): Promise<void>
}

const legacyWindows: LegacyCommon[] = []
const ports: PortPlayer[] = []

async function legacyDialog(script: Script, storage: Record<string, string>, view: FeedbackView = 'unitboard'): Promise<LegacyDialog> {
  const api = fakeFetch(worker(script))
  // The same version label as the port, so the bodies can be compared byte for byte.
  const legacy = await loadLegacyCommon({ fetch: api.fetch, storage, feedbackView: view, appVersion: APP_VERSION })
  legacyWindows.push(legacy)
  const doc = legacy.window.document
  const form = doc.getElementById('feedbackForm')
  return {
    legacy,
    requests: api.requests,
    // From the builder view the global button is hidden; the builder panel has its own.
    open: () => doc.getElementById(view === 'builder' ? 'traitPresetFeedbackOpen' : 'btnGlobalFeedback').click(),
    fill: (input) => {
      if (input.category !== undefined) for (const radio of form.querySelectorAll('[name=category]')) radio.checked = radio.value === input.category
      if (input.subject !== undefined) form.elements.subject.value = input.subject
      if (input.content !== undefined) form.elements.content.value = input.content
      form.dispatchEvent(new legacy.window.Event('input', { bubbles: true }))
    },
    submitDisabled: () => form.querySelector('[type="submit"]').disabled,
    counters: () => [doc.getElementById('feedbackSubjectCount').textContent, doc.getElementById('feedbackCount').textContent],
    category: () => form.elements.category.value,
    submit: async () => {
      form.dispatchEvent(new legacy.window.Event('submit', { cancelable: true }))
      await legacy.settle()
    },
  }
}

async function port(script: Script, storage: Record<string, string>): Promise<PortPlayer> {
  const started = await startPortPlayer(worker(script), storage)
  ports.push(started)
  return started
}

const INPUT: FeedbackInput = { category: 'unit', subject: '  도감 정렬  ', content: '\n정렬 기준을\n추가해 주세요. ', view: 'unitboard' }

/** Sends INPUT through both implementations; returns their requests, toasts/texts and storage. */
async function sendBoth(script: Script, storage: Record<string, string>, input: FeedbackInput = INPUT) {
  const legacy = await legacyDialog(script, storage, input.view)
  legacy.open()
  legacy.fill(input)
  expect(legacy.submitDisabled(), 'legacy submit button').toBe(false)
  await legacy.submit()
  const legacyToast = legacy.legacy.toasts.at(-1)

  localStorage.clear()
  const ported = await port(script, storage)
  let portToast: [string, string, string]
  try {
    await submitFeedback(ported.client, input)
    portToast = [ko('feedbackSent'), 'ok', ko('feedbackTitle')]
  } catch (error) {
    portToast = [feedbackErrorMessage(error), 'err', ko('feedbackTitle')]
  }
  return {
    legacy: { requests: legacy.requests, toast: legacyToast, storage: legacy.legacy.storage(), player: legacy.legacy.player },
    port: { requests: ported.api.requests, toast: portToast, storage: localStorageRecord() },
  }
}

beforeEach(() => {
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})

afterEach(async () => {
  for (const started of ports.splice(0)) started.stop()
  for (const legacy of legacyWindows.splice(0)) await legacy.close()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('the request, against feedback.js', () => {
  it('sends the same POST /feedback (body bytes, headers, no cache mode) and the same success toast', async () => {
    const { legacy, port } = await sendBoth({}, identity())
    const sent = port.requests.find((request) => request.path === '/feedback')
    expect(sent?.body).toBe(
      JSON.stringify({
        player: 'Alpha',
        category: 'unit',
        subject: '도감 정렬',
        content: '정렬 기준을\n추가해 주세요.',
        view: 'unitboard',
        version: APP_VERSION,
        handleLookup: { handle: H1, checkedAt: NOW - 60_000, proof: PROOF },
      }),
    )
    expect(port.requests).toEqual(legacy.requests)
    expect(port.toast).toEqual(legacy.toast)
  })

  it('builds the body in legacy key order for each view and category', async () => {
    for (const [view, category] of [
      ['checklist', 'builder'],
      ['builder', 'builder'],
      ['unitboard', 'unit'],
    ] as [FeedbackView, FeedbackCategory][]) {
      const { legacy, port } = await sendBoth({}, identity(), { ...INPUT, view, category })
      const body = (requests: typeof port.requests) => requests.find((request) => request.path === '/feedback')?.body
      expect(body(port.requests), view).toBe(body(legacy.requests))
      for (const started of ports.splice(0)) started.stop()
    }
  })

  it('looks the handle up again when the proof is 29 minutes old, and sends the new proof', async () => {
    const lookup = { body: { handle: H1, player: 'Alpha2', checkedAt: NOW - 1_000, proof: NEW_PROOF } }
    const { legacy, port } = await sendBoth({ lookup }, identity(29 * 60_000))
    expect(port.requests.map((request) => request.path)).toEqual(['/auth-status', '/handle-lookup', '/feedback'])
    expect(port.requests).toEqual(legacy.requests)
    expect(port.storage).toEqual(legacy.storage)
    expect(port.toast).toEqual(legacy.toast)
  })

  it('sends APP_VERSION unless given another version label', () => {
    const verified = { handle: H1, player: 'Alpha', checkedAt: 5, proof: PROOF }
    expect(buildFeedbackPayload(INPUT, verified).version).toBe(APP_VERSION)
    expect(buildFeedbackPayload(INPUT, verified, 'V4').version).toBe('V4')
  })
})

describe('error texts, against feedback.js', () => {
  const cases: [string, Script][] = [
    ['422 (stale player info)', { feedback: { status: 422, body: { error: '서버 문구' } } }],
    ['server error text', { feedback: { status: 500, body: { error: '서버 점검 중입니다.' } } }],
    ['429 text', { feedback: { status: 429, body: { error: '잠시 후 다시 시도해 주세요.' } } }],
    ['ok: false without text', { feedback: { body: { ok: false } } }],
    ['ok: false with text', { feedback: { body: { ok: false, error: '건의가 거부되었습니다.' } } }],
    ['2xx without ok', { feedback: { body: { received: true } } }],
    ['lookup failure while renewing the proof', { lookup: { status: 503, body: { error: 'Blizzard API 응답 없음' } } }],
    ['invalid lookup answer while renewing the proof', { lookup: { body: { handle: '3-S2-1-99999999', player: 'X', checkedAt: NOW, proof: NEW_PROOF } } }],
  ]

  it.each(cases)('%s', async (label, script) => {
    const storage = identity(label.includes('renewing') ? 30 * 60_000 : 60_000)
    const { legacy, port } = await sendBoth(script, storage)
    expect(legacy.toast?.[1]).toBe('err')
    expect(port.toast).toEqual(legacy.toast)
    expect(port.requests).toEqual(legacy.requests)
  })

  it('records an upload_restricted answer on the player, like restrictionResponse', async () => {
    const script = { feedback: { status: 403, body: { error: '업로드가 제한되었습니다.', code: 'upload_restricted', restriction: RESTRICTION } } }
    const { legacy, port } = await sendBoth(script, identity())
    expect(port.toast).toEqual(legacy.toast)
    expect(restrictionFor()).toEqual(plain(legacy.player.restrictionFor()))
    expect(restrictionFor()).toEqual(RESTRICTION)
    expect(profileUsable()).toBe(false)
    expect(legacy.player.profileUsable()).toBe(false)
  })

  it('refreshes the auth status when the proof renewal is refused as restricted', async () => {
    let restricted = false
    const script: Script = {
      lookup: { status: 403, body: { error: '제한됨', code: 'upload_restricted', restriction: RESTRICTION } },
    }
    // After the refusal both re-check /auth-status (forced), which now reports the restriction.
    const route = (base: Route): Route => (request) => {
      if (request.path === '/handle-lookup') restricted = true
      if (request.path === '/auth-status' && restricted) return { body: { ...AUTH_CLEAR, restriction: RESTRICTION } }
      return base(request)
    }
    const legacyApi = fakeFetch(route(worker(script)))
    const legacy = await loadLegacyCommon({ fetch: legacyApi.fetch, storage: identity(30 * 60_000), feedbackView: 'unitboard', appVersion: APP_VERSION })
    legacyWindows.push(legacy)
    const form = legacy.window.document.getElementById('feedbackForm')
    legacy.window.document.getElementById('btnGlobalFeedback').click()
    form.querySelector('[name=category][value=unit]').checked = true
    form.elements.subject.value = INPUT.subject
    form.elements.content.value = INPUT.content
    form.dispatchEvent(new legacy.window.Event('input', { bubbles: true }))
    form.dispatchEvent(new legacy.window.Event('submit', { cancelable: true }))
    await legacy.settle()

    restricted = false
    localStorage.clear()
    const ported = await startPortPlayer(route(worker(script)), identity(30 * 60_000))
    ports.push(ported)
    const error = await submitFeedback(ported.client, INPUT).catch((caught: unknown) => caught)
    expect(isApiError(error) && error.status).toBe(403)
    expect(ported.api.requests).toEqual(legacyApi.requests)
    expect(ported.api.requests.map((request) => request.path)).toEqual(['/auth-status', '/handle-lookup', '/auth-status'])
    expect([feedbackErrorMessage(error), 'err', ko('feedbackTitle')]).toEqual(legacy.toasts.at(-1))
    expect(restrictionFor()).toEqual(plain(legacy.player.restrictionFor()))
  })

  it('refuses without a request when the profile is not confirmed usable', async () => {
    // No `restriction` field: the restriction status is unconfirmed (legacy keeps the button disabled).
    const script = { auth: { body: { state: 'up', emergency: false, outageSince: 0, checkedAt: NOW } } }
    const legacy = await legacyDialog(script, identity())
    legacy.open()
    legacy.fill(INPUT)
    expect(legacy.submitDisabled()).toBe(true)
    const ported = await port(script, identity())
    const error = await submitFeedback(ported.client, INPUT).catch((caught: unknown) => caught)
    // legacy ensureLookup's text for this state
    expect(feedbackErrorMessage(error)).toBe(await legacy.legacy.player.ensureLookup().catch((caught: Error) => caught.message))
    expect(ported.api.requests.map((request) => request.path)).toEqual(['/auth-status'])
  })
})

describe('deliberate differences', () => {
  it('shows a Korean text for a failed connection (legacy showed the browser text)', async () => {
    const { legacy, port } = await sendBoth({ feedback: { fail: 'network' } }, identity())
    expect(legacy.toast?.[0]).toBe('Failed to fetch')
    expect(port.toast).toEqual([ko('serverConnectionFailed'), 'err', ko('feedbackTitle')])
    expect(port.requests).toEqual(legacy.requests)
  })

  it('shows the fallback for a non-JSON answer (legacy showed the JSON parser error)', async () => {
    const { legacy, port } = await sendBoth({ feedback: { status: 502, text: '<html>Bad gateway</html>' } }, identity())
    expect(legacy.toast?.[0]).not.toBe(ko('feedbackSendFailed'))
    expect(port.toast).toEqual([ko('feedbackSendFailed'), 'err', ko('feedbackTitle')])
  })
})

describe('form rules, against the dialog', () => {
  it('enables the submit button in the same cases, with the same counters', async () => {
    const legacy = await legacyDialog({}, identity())
    await port({}, identity())
    legacy.open()
    const usable = profileUsable()
    expect(usable).toBe(true)
    const samples: Partial<FeedbackInput>[] = [
      { category: 'unit', subject: '제목', content: '내용' },
      { subject: '' },
      { subject: '   ' },
      { subject: '제목', content: '\n\t ' },
      { content: '내용' },
      { category: '' },
      { category: 'builder' },
      { subject: '😀'.repeat(30), content: 'x'.repeat(FEEDBACK_LIMITS.content) },
      { subject: 'x'.repeat(FEEDBACK_LIMITS.subject) },
    ]
    let input: FeedbackInput = { category: 'unit', subject: '', content: '', view: 'unitboard' }
    for (const sample of samples) {
      input = { ...input, ...sample }
      legacy.fill(sample)
      const gate = { usable, editing: false, sending: false }
      expect(!canSubmitFeedback(input, gate), JSON.stringify(sample)).toBe(legacy.submitDisabled())
      expect([feedbackCounter('subject', input.subject), feedbackCounter('content', input.content)]).toEqual(legacy.counters())
    }
    expect(canSubmitFeedback(input, { usable: false, editing: false, sending: false })).toBe(false)
    expect(canSubmitFeedback(input, { usable: true, editing: true, sending: false })).toBe(false)
    expect(canSubmitFeedback(input, { usable: true, editing: false, sending: true })).toBe(false)
  })

  it('preselects the category of the view the dialog is opened from', async () => {
    for (const view of ['unitboard', 'checklist', 'builder'] as FeedbackView[]) {
      const legacy = await legacyDialog({}, identity(), view)
      legacy.open()
      expect(defaultFeedbackCategory(view), view).toBe(legacy.category())
    }
  })

  it('uses the maxlength limits of the legacy fields', async () => {
    const legacy = await legacyDialog({}, identity())
    const form = legacy.legacy.window.document.getElementById('feedbackForm')
    expect(FEEDBACK_LIMITS).toEqual({ subject: form.elements.subject.maxLength, content: form.elements.content.maxLength })
    // maxlength stopped longer input at the field; the port has no field, so it checks.
    expect(feedbackIssues({ ...INPUT, subject: 'x'.repeat(61), content: 'y'.repeat(1001) })).toEqual(['subjectLength', 'contentLength'])
    expect(feedbackIssues({ category: '', subject: ' ', content: '', view: 'checklist' })).toEqual(['category', 'subject', 'content'])
  })

  it('does not send invalid input', async () => {
    const ported = await port({}, identity())
    const error = await submitFeedback(ported.client, { ...INPUT, subject: ' ' }).catch((caught: unknown) => caught)
    expect(isApiError(error) && [error.kind, error.code, error.message]).toEqual(['client', 'invalid_feedback', ko('feedbackFailed')])
    expect(ported.api.requests.map((request) => request.path)).toEqual(['/auth-status'])
    expect(playerStore.get().profile?.handle).toBe(H1)
  })
})
