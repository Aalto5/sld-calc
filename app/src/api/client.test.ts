import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { API_URL } from '~/config'
import { languageStore } from '~/i18n/language'
import { ApiError, apiErrorText, apiRequest, isApiError, normalizeRestriction, restrictionFromBody } from './client'
import { fakeFetch, type FakeAnswer } from './test-support'

const TOKEN = '0123456789abcdef'.repeat(4)

function serve(answer: FakeAnswer | ((call: number) => FakeAnswer)) {
  let call = 0
  const api = fakeFetch(() => (typeof answer === 'function' ? answer(call++) : answer))
  vi.stubGlobal('fetch', api.fetch)
  return api
}

async function failure(promise: Promise<unknown>): Promise<ApiError> {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  )
  if (!isApiError(error)) throw new Error(`expected an ApiError, got ${String(error)}`)
  return error
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  languageStore.setState((prev) => ({ ...prev, lang: 'ko' }))
})

describe('requests', () => {
  it('sends JSON with the Bearer token and reads JSON back', async () => {
    const api = serve({ body: { ok: true, value: 3 } })
    const data = await apiRequest<{ value: number }>('/thing', { body: { a: 1, b: undefined }, token: TOKEN })
    expect(data).toEqual({ ok: true, value: 3 })
    expect(api.requests).toEqual([
      {
        url: `${API_URL}/thing`,
        path: '/thing',
        method: 'POST',
        headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
        body: '{"a":1}',
        cache: 'no-store',
      },
    ])
  })

  it('sends a bare GET without headers, and can leave the cache mode to the browser', async () => {
    const api = serve({ body: { ok: true } })
    await apiRequest('/auth-status')
    await apiRequest('/feedback', { method: 'POST', body: {}, cache: null })
    expect(api.requests.map(({ method, headers, cache }) => ({ method, headers, cache }))).toEqual([
      { method: 'GET', headers: {}, cache: 'no-store' },
      { method: 'POST', headers: { 'content-type': 'application/json' }, cache: null },
    ])
  })

  it('validates a successful body with a schema', async () => {
    serve({ body: { state: 'up', extra: 1 } })
    await expect(apiRequest('/s', { schema: z.object({ state: z.literal('up') }) })).resolves.toEqual({ state: 'up' })
    serve({ body: { state: 'sideways' } })
    const error = await failure(apiRequest('/s', { schema: z.object({ state: z.literal('up') }), fallback: 'lookupFailed', invalid: 'lookupInvalid' }))
    expect([error.kind, error.status, error.messageKey, error.message, error.retryable]).toEqual([
      'invalid-response',
      200,
      'lookupInvalid',
      '핸들 조회 응답이 올바르지 않습니다.',
      false,
    ])
  })
})

describe('timeouts and cancellation', () => {
  it('times out after timeoutMs and says so', async () => {
    vi.useFakeTimers()
    const api = serve({ fail: 'hang' })
    const pending = failure(apiRequest('/slow', { timeoutMs: 5_000 }))
    await vi.advanceTimersByTimeAsync(4_999)
    expect(api.requests).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    const error = await pending
    expect([error.kind, error.status, error.messageKey, error.retryable, error.path]).toEqual(['timeout', 0, 'serverTimeout', true, '/slow'])
    expect(error.message).toBe('서버 응답 시간이 초과되었습니다.')
  })

  it('tells a caller abort apart from the timeout', async () => {
    vi.useFakeTimers()
    serve({ fail: 'hang' })
    const controller = new AbortController()
    const pending = failure(apiRequest('/slow', { timeoutMs: 5_000, signal: controller.signal }))
    await vi.advanceTimersByTimeAsync(1_000)
    controller.abort()
    const error = await pending
    expect([error.kind, error.retryable, error.messageKey]).toEqual(['aborted', false, 'requestCancelled'])
    // The timer is gone with the request.
    expect(vi.getTimerCount()).toBe(0)
  })

  it('does not send a request whose signal is already aborted', async () => {
    const api = serve({ body: { ok: true } })
    const error = await failure(apiRequest('/x', { signal: AbortSignal.abort() }))
    expect(error.kind).toBe('aborted')
    expect(api.requests).toHaveLength(0)
  })

  it('reports a failed fetch as a network error (retryable)', async () => {
    serve({ fail: 'network' })
    const error = await failure(apiRequest('/x', { timeoutMs: 1_000 }))
    expect([error.kind, error.status, error.retryable, error.message]).toEqual(['network', 0, true, '서버 연결 실패'])
    expect(error.cause).toBeInstanceOf(TypeError)
  })
})

describe('error normalization', () => {
  it('keeps the server text, code and status, and marks what may succeed later', async () => {
    const cases: [FakeAnswer, Partial<ApiError>][] = [
      [{ status: 500, body: { error: '서버 점검 중', code: 'maintenance' } }, { kind: 'http', status: 500, code: 'maintenance', message: '서버 점검 중', messageKey: null, retryable: true }],
      [{ status: 429, body: { error: '잠시 후 다시 시도해 주세요.' } }, { status: 429, retryable: true }],
      [{ status: 404, body: { error: '없음' } }, { status: 404, retryable: false, code: null }],
      [{ status: 503, text: '<html>' }, { status: 503, message: '닉네임 조회에 실패했습니다. 다시 시도해 주세요.', messageKey: 'lookupFailed', body: null }],
      // Legacy `!data`: an empty 2xx body gets the call site's fallback.
      [{ status: 200, body: null }, { kind: 'invalid-response', status: 200, messageKey: 'lookupFailed' }],
      [{ status: 200, text: 'not json' }, { kind: 'invalid-response', messageKey: 'lookupFailed' }],
      [{ status: 400, body: { error: 7 } }, { message: '7', messageKey: null }],
    ]
    for (const [answer, expected] of cases) {
      serve(answer)
      const error = await failure(apiRequest('/x', { fallback: 'lookupFailed' }))
      expect(error, JSON.stringify(answer)).toMatchObject(expected)
      expect(error).toBeInstanceOf(Error)
      expect(error.name).toBe('ApiError')
    }
  })

  it('applies status messages first, and requireOk like the feedback POST', async () => {
    serve({ status: 422, body: { error: '서버 문구' } })
    expect((await failure(apiRequest('/f', { statusMessages: { 422: 'feedbackCheckPlayer' } }))).message).toBe('플레이어 정보를 다시 확인해 주세요.')
    serve({ body: { ok: false, error: '거부됨' } })
    expect(await failure(apiRequest('/f', { requireOk: true, fallback: 'feedbackSendFailed' }))).toMatchObject({ kind: 'http', status: 200, message: '거부됨' })
    serve({ body: { received: true } })
    expect(await failure(apiRequest('/f', { requireOk: true, fallback: 'feedbackSendFailed' }))).toMatchObject({ message: '전송에 실패했습니다.' })
    serve({ body: { ok: true } })
    await expect(apiRequest('/f', { requireOk: true })).resolves.toEqual({ ok: true })
  })

  it('detects restrictions the way player.js restrictionResponse does', async () => {
    const restriction = { handle: '3-S2-1-12345678', reason: '도배', endsAt: null }
    serve({ status: 403, body: { error: '제한', code: 'upload_restricted', restriction } })
    expect((await failure(apiRequest('/x'))).restriction).toEqual(restriction)
    serve({ status: 403, body: { error: '제한', code: 'forbidden', restriction } })
    expect((await failure(apiRequest('/x'))).restriction).toBeNull()
    expect(restrictionFromBody({ code: 'upload_restricted', restriction: null })).toBeNull()
    expect(restrictionFromBody({ code: 'upload_restricted', restriction: true })).toEqual({})
    expect(restrictionFromBody(null)).toBeNull()
    expect(normalizeRestriction(0)).toBeNull()
  })

  it('never puts the owner token in an error', async () => {
    const answers: FakeAnswer[] = [
      { status: 500, body: { error: 'x' } },
      { status: 200, text: '' },
      { fail: 'network' },
      { body: { ok: false } },
    ]
    for (const answer of answers) {
      serve(answer)
      const error = await failure(apiRequest('/x', { token: TOKEN, body: { token: 'not-it' }, requireOk: true, timeoutMs: 1_000 }))
      const dump = JSON.stringify({ ...error, message: error.message, stack: error.stack, cause: String(error.cause) })
      expect(dump).not.toContain(TOKEN)
      expect(String(error)).not.toContain(TOKEN)
    }
  })
})

describe('apiErrorText', () => {
  it('renders catalog texts in the display language and keeps server texts', async () => {
    const keyed = new ApiError({ kind: 'client', messageKey: 'playerVerified', params: { player: 'Alpha' } })
    expect(keyed.message).toBe('플레이어 Alpha님 확인됨')
    expect(apiErrorText(keyed)).toBe('플레이어 Alpha님 확인됨')
    const server = new ApiError({ kind: 'http', status: 500, message: '서버가 보낸 문구' })
    expect(apiErrorText(server)).toBe('서버가 보낸 문구')
    expect(apiErrorText(new Error(''), 'feedbackFailed')).toBe('건의 전송에 실패했습니다.')
    expect(apiErrorText('nope')).toBe('서버 응답 오류')
    languageStore.setState((prev) => ({ ...prev, lang: 'en' }))
    expect(apiErrorText(keyed)).toBe('Player Alpha verified')
    expect(apiErrorText(new Error(''), 'feedbackFailed')).toBe('Failed to send feedback.')
  })
})
