// @vitest-environment happy-dom
/**
 * Differential tests: the real common/player.js runs in its own happy-dom window (see
 * test-support.ts) next to the port, both against the same scripted Worker, and the requests,
 * the localStorage bytes, the results and the error texts must match.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { STORAGE_KEYS } from '~/state/storage'
import { isApiError } from './client'
import {
  applyRestrictionResponse,
  confirmedLookup,
  ensureLookup,
  localProfileUsable,
  nicknameHistory,
  normalizeHandleInput,
  ownerToken,
  parseStoredLookup,
  playerInputMode,
  playerProfile,
  playerStore,
  profileUsable,
  refreshAuthStatus,
  registerPlayerEditor,
  requestEnteredHandle,
  restrictionFor,
  restrictionMessage,
  savePlayerHandle,
  storedLookup,
  validLookup,
  validPlayerInput,
} from './player'
import {
  apiRoutes,
  fakeFetch,
  loadLegacyCommon,
  localStorageRecord,
  plain,
  seededBytes,
  settle,
  startPortPlayer,
  type FakeAnswer,
  type LegacyCommon,
  type Route,
} from './test-support'

const OWNER = STORAGE_KEYS.hallOwner
const PLAYER = STORAGE_KEYS.hallPlayer
const LOOKUP = STORAGE_KEYS.hallHandleLookup
const NOW = Date.UTC(2026, 11, 14, 3, 0, 0)
const TOKEN = '0123456789abcdef'.repeat(4)
const PROOF = 'f'.repeat(64)
const H1 = '3-S2-1-12345678'
const H2 = '3-S2-1-87654321'
const UP = { state: 'up', emergency: false, outageSince: 0, checkedAt: NOW }

const entry = (handle: string, player: string, checkedAt: number) => ({ handle, player, checkedAt })
const lookupAnswer = (handle: string, player: string, checkedAt: number, proof = PROOF): FakeAnswer => ({
  body: { handle, player, checkedAt, proof },
})

/** A stored, verified identity (what legacy storeLookup writes after a lookup). */
function identity(overrides: Record<string, unknown> = {}): Record<string, string> {
  const lookup = {
    handle: H1,
    player: 'Alpha',
    checkedAt: NOW - 60_000,
    proof: PROOF,
    proofCheckedAt: NOW - 60_000,
    nicknameHistory: [entry(H1, 'Alpha', NOW - 60_000)],
    ...overrides,
  }
  return { [OWNER]: TOKEN, [PLAYER]: String(lookup.player), [LOOKUP]: JSON.stringify(lookup) }
}

/** /auth-status and /handle-lookup from functions or answer queues (one queue per implementation). */
function worker(script: { auth?: FakeAnswer | ((body: any) => FakeAnswer); lookups?: FakeAnswer[]; lookup?: FakeAnswer }): () => Route {
  return () => {
    const queue = [...(script.lookups ?? [])]
    return apiRoutes({
      '/auth-status': (request) => {
        const auth = script.auth ?? { body: UP }
        return typeof auth === 'function' ? auth(request.body ? JSON.parse(request.body) : null) : auth
      },
      '/handle-lookup': () => queue.shift() ?? script.lookup ?? { status: 500, body: { error: 'no scripted answer' } },
    })
  }
}

/** Result or error of a call, comparable across the two implementations. */
async function outcome(run: () => Promise<unknown>): Promise<{ ok: unknown } | { error: string }> {
  try {
    return { ok: plain(await run()) }
  } catch (error) {
    return { error: String((error as Error)?.message) }
  }
}

const legacyWindows: LegacyCommon[] = []
const stops: (() => void)[] = []

async function legacyWith(route: Route, storage: Record<string, string> = {}) {
  const api = fakeFetch(route)
  const legacy = await loadLegacyCommon({ fetch: api.fetch, storage, randomBytes: seededBytes(7) })
  legacyWindows.push(legacy)
  return { legacy, api }
}

/** The port in this window, started like legacy at load (startPlayerSync). */
async function portWith(route: Route, storage: Record<string, string> = {}) {
  const { client, api, stop } = await startPortPlayer(route, storage)
  stops.push(stop)
  return { client, api }
}

beforeEach(() => {
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})

afterEach(async () => {
  for (const stop of stops.splice(0)) stop()
  for (const legacy of legacyWindows.splice(0)) await legacy.close()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('formats and validation, against player.js', () => {
  it('accepts and rejects the same lookups (validLookup)', async () => {
    const { legacy } = await legacyWith(worker({})())
    const samples: unknown[] = [
      null,
      undefined,
      0,
      'x',
      [],
      {},
      entry('3-S2-1-123456', 'A', 1),
      entry(H1, 'A', 1),
      entry('3-S2-1-12345', 'A', 1),
      entry('3-S2-1-123456789', 'A', 1),
      entry('3-s2-1-123456', 'A', 1),
      entry('12345678', 'A', 1),
      entry('3-S2-1-１２３４５６', 'A', 1),
      entry('TEMP', '임시 사용자', 1),
      entry('TEMP', 'A', 1),
      entry(H1, '', 1),
      entry(H1, 'x'.repeat(40), 1),
      entry(H1, 'x'.repeat(41), 1),
      entry(H1, ' A', 1),
      entry(H1, 'A\u0007', 1),
      entry(H1, 'A\u007f', 1),
      entry(H1, 'A‮B', 1),
      entry(H1, 'A⁨B', 1),
      entry(H1, '가나다', 1),
      entry(H1, 'A', 0),
      entry(H1, 'A', -5),
      entry(H1, 'A', 1.5),
      entry(H1, 'A', 2 ** 53),
      { handle: H1, player: 'A', checkedAt: '5' },
      { handle: 5, player: 'A', checkedAt: 1 },
      { handle: H1, player: 5, checkedAt: 1 },
    ]
    for (const sample of samples) {
      expect(validLookup(sample), JSON.stringify(sample)).toBe(legacy.player.validLookup(sample))
    }
  })

  it('builds the same nickname history', async () => {
    const { legacy } = await legacyWith(worker({})())
    const cases: unknown[][] = [
      [],
      [[entry(H1, 'A', 3), entry(H1, 'A', 5), entry(H1, 'B', 4)], entry(H1, 'B', 6)],
      [[entry(H1, 'A', 1), entry(H2, 'A', 2), entry(H1, 'B', 3), entry(H1, 'A', 4)]],
      [[entry('TEMP', '임시 사용자', 1)], entry(H1, 'A', 2), null, undefined, 'junk', [[entry(H1, 'C', 9)]]],
      [[entry(H1, 'A', 2), entry(H1, 'B', 2)], entry(H1, 'A', 2)],
      [[{ ...entry(H1, 'A', 1), proof: PROOF, extra: true }]],
    ]
    for (const sources of cases) {
      expect(nicknameHistory(...sources), JSON.stringify(sources)).toEqual(plain(legacy.player.nicknameHistory(...sources)))
    }
  })

  it('reads the stored lookup the same way (storedLookup)', async () => {
    const { legacy } = await legacyWith(worker({})())
    const raws = [
      null,
      '',
      'not json',
      'null',
      '5',
      '[]',
      JSON.stringify(entry(H1, 'A', 1)),
      JSON.stringify({ ...entry(H1, 'A', 10), proof: PROOF, proofCheckedAt: 10, nicknameHistory: [entry(H1, 'B', 5), entry(H2, 'C', 7), 'x'] }),
      JSON.stringify({ ...entry(H1, 'A', 10), nicknameHistory: 'nope', custom: [1, 2] }),
      JSON.stringify({ ...entry('TEMP', '임시 사용자', 10), proof: PROOF, proofCheckedAt: 10, nicknameHistory: [] }),
      JSON.stringify({ ...entry(H1, ' A', 10) }),
    ]
    for (const raw of raws) {
      if (raw === null) legacy.window.localStorage.removeItem(LOOKUP)
      else legacy.window.localStorage.setItem(LOOKUP, raw)
      expect(parseStoredLookup(raw), String(raw)).toEqual(plain(legacy.player.storedLookup()) ?? null)
    }
  })

  it('formats restriction messages like restrictionMessage', async () => {
    const { legacy } = await legacyWith(worker({})())
    const restrictions = [
      {},
      { reason: '' },
      { handle: H1, reason: '도배', endsAt: null },
      { handle: H1, reason: '', endsAt: Date.UTC(2027, 0, 2, 15, 4, 5) },
      { handle: H1, endsAt: Date.UTC(2026, 5, 1) },
    ]
    for (const restriction of restrictions) {
      expect(restrictionMessage(restriction)).toBe(legacy.player.restrictionMessage(restriction))
    }
    expect(restrictionMessage({ reason: '', endsAt: null }, 'en')).toBe('Restriction reason: Not provided\nExpires: Permanent')
  })

  it('validates typed input per auth mode like the editor (validInput, via requestEnteredHandle)', async () => {
    const modes = [
      UP,
      { ...UP, state: 'down' },
      { ...UP, state: 'down', emergency: true },
      // Legacy quirk: emergency on while up validates digits but sends an emergency key.
      { ...UP, emergency: true },
    ]
    const values = ['', '  ', '12345', '123456', '12345678', '123456789', '3-S2-1-1234567', '3-s2-1-1234567', ' 3-S2-1-12345678 ', 'abc', 'x'.repeat(128), 'x'.repeat(129), '１２３４５６']
    for (const auth of modes) {
      const route = worker({ auth: { body: auth }, lookup: { status: 500, body: { error: '점검 중' } } })
      const { legacy, api: legacyApi } = await legacyWith(route())
      const { client, api } = await portWith(route())
      for (const value of values) {
        const before = legacyApi.requests.length
        const expected = await outcome(() => legacy.player.requestEnteredHandle(value, TOKEN))
        await legacy.settle()
        const legacyLooked = legacyApi.requests.slice(before).some((request) => request.path === '/handle-lookup')
        expect(await outcome(() => requestEnteredHandle(client, value, TOKEN)), `${auth.state}/${auth.emergency} ${value}`).toEqual(expected)
        await settle()
        expect(validPlayerInput(value), value).toBe(legacyLooked)
      }
      // Same requests in the same order: lookups, and the forced auth refresh after each failure.
      expect(api.requests).toEqual(legacyApi.requests)
      expect(playerInputMode()).toBe(auth.emergency ? 'emergency' : auth.state === 'down' ? 'down' : 'handle')
      stops.splice(0).forEach((stop) => stop())
    }
  })

  it('normalizes the editor input like player.js:177', () => {
    expect(normalizeHandleInput(' 3-s2-1-12345678 ', null)).toBe('12345678')
    expect(normalizeHandleInput(' key ', { ...UP, state: 'down', emergency: true } as const)).toBe(' key ')
  })
})

describe('handle lookup and storage, byte for byte', () => {
  it('creates the owner token and writes the same three keys', async () => {
    const route = worker({ lookups: [lookupAnswer(H1, 'Alpha', NOW - 5_000)] })
    const { legacy, api: legacyApi } = await legacyWith(route())
    const { client, api } = await portWith(route())
    const expected = await outcome(() => legacy.player.savePlayerHandle(' 3-S2-1-12345678 '))
    expect(await outcome(() => savePlayerHandle(client, ' 3-S2-1-12345678 '))).toEqual(expected)
    expect(localStorageRecord()).toEqual(legacy.storage())
    expect(Object.keys(localStorageRecord()).sort()).toEqual([LOOKUP, OWNER, PLAYER].sort())
    expect(ownerToken()).toMatch(/^[a-f0-9]{64}$/)
    expect(api.requests).toEqual(legacyApi.requests)
    const lookupRequest = api.requests.find((request) => request.path === '/handle-lookup')
    expect(lookupRequest?.headers).toEqual({ accept: 'application/json', 'content-type': 'application/json', authorization: `Bearer ${ownerToken()}` })
    expect(lookupRequest?.body).toBe(JSON.stringify({ handle: H1 }))
  })

  it('keeps the nickname history and rejects stale answers in step with legacy', async () => {
    const route = worker({
      lookups: [
        lookupAnswer(H1, 'Alpha', NOW - 9_000),
        lookupAnswer(H1, 'Beta', NOW - 8_000),
        // Older than Beta with another name: stale (409).
        lookupAnswer(H1, 'Alpha', NOW - 8_500),
        lookupAnswer(H2, 'Gamma', NOW - 7_000),
        lookupAnswer(H1, 'Beta', NOW - 6_000, 'a'.repeat(64)),
        // Same name, older: accepted; checkedAt keeps the newer time, proofCheckedAt this one.
        lookupAnswer(H1, 'Beta', NOW - 6_500, 'b'.repeat(64)),
        lookupAnswer(H2, 'Delta', NOW - 1_000),
      ],
    })
    const { legacy } = await legacyWith(route())
    const { client } = await portWith(route())
    const inputs = ['12345678', '12345678', '3-S2-1-12345678', '87654321', ' 12345678 ', '12345678', '87654321']
    for (const input of inputs) {
      const expected = await outcome(() => legacy.player.savePlayerHandle(input))
      expect(await outcome(() => savePlayerHandle(client, input)), input).toEqual(expected)
      expect(localStorageRecord(), input).toEqual(legacy.storage())
      expect(playerProfile()).toEqual(plain(legacy.player.playerProfile()))
    }
    const stale = await outcome(() => legacy.player.savePlayerHandle('1'))
    expect(stale).toEqual({ error: '핸들 뒷자리 숫자 6~8개를 입력해 주세요.' })
  })

  it('gives the 409 status of a stale answer, like legacy', async () => {
    const route = worker({ lookups: [lookupAnswer(H1, 'Beta', NOW - 8_000), lookupAnswer(H1, 'Alpha', NOW - 9_000)] })
    const { client } = await portWith(route())
    await savePlayerHandle(client, '12345678')
    const error = await savePlayerHandle(client, '12345678').catch((caught: unknown) => caught)
    expect(isApiError(error) && [error.status, error.kind, error.messageKey]).toEqual([409, 'client', 'staleLookup'])
  })

  it('verifies with an emergency key during an outage (TEMP profile)', async () => {
    const outage = { state: 'down', emergency: true, outageSince: NOW - 600_000, checkedAt: NOW }
    const route = worker({ auth: { body: outage }, lookups: [lookupAnswer('TEMP', '임시 사용자', NOW - 1_000)] })
    const { legacy, api: legacyApi } = await legacyWith(route())
    const { client, api } = await portWith(route())
    const expected = await outcome(() => legacy.player.savePlayerHandle(' secret key '))
    expect(await outcome(() => savePlayerHandle(client, ' secret key '))).toEqual(expected)
    expect(localStorageRecord()).toEqual(legacy.storage())
    expect(api.requests.find((request) => request.path === '/handle-lookup')?.body).toBe(JSON.stringify({ handle: '', emergencyCode: 'secret key' }))
    expect(api.requests).toEqual(legacyApi.requests)
    // TEMP is usable for 120 s after the last auth answer, in both.
    for (const offset of [0, 119_000, 120_000]) {
      vi.setSystemTime(NOW + offset)
      expect(localProfileUsable(), String(offset)).toBe(legacy.player.localProfileUsable())
    }
  })

  it('refuses a malformed stored owner token without replacing it', async () => {
    const storage = { [OWNER]: 'not-a-token' }
    const route = worker({ lookups: [lookupAnswer(H1, 'Alpha', NOW)] })
    const { legacy } = await legacyWith(route(), storage)
    const { client } = await portWith(route(), storage)
    const expected = await outcome(() => legacy.player.savePlayerHandle('12345678'))
    expect(expected).toEqual({ error: '기록 소유권을 확인할 수 없습니다.' })
    expect(await outcome(() => savePlayerHandle(client, '12345678'))).toEqual(expected)
    expect(localStorageRecord()).toEqual(legacy.storage())
  })

  it('reports failed lookups with the same texts and refreshes the auth status after them', async () => {
    const answers: FakeAnswer[] = [
      { status: 500, body: { error: '서버 점검 중입니다.' } },
      { status: 502, text: '<html>bad gateway</html>' },
      { status: 200, body: null },
      lookupAnswer(H2, 'Alpha', NOW),
      { body: { handle: H1, player: 'Alpha', checkedAt: NOW, proof: 'xyz' } },
      { body: { handle: H1, player: ' Alpha', checkedAt: NOW, proof: PROOF } },
      { status: 403, body: { error: '이용이 제한된 핸들입니다.', code: 'upload_restricted', restriction: { handle: H1, reason: '도배', endsAt: null } } },
    ]
    const route = worker({ lookups: answers })
    const { legacy, api: legacyApi } = await legacyWith(route())
    const { client, api } = await portWith(route())
    for (const answer of answers) {
      const expected = await outcome(() => legacy.player.savePlayerHandle('12345678'))
      await legacy.settle()
      expect(await outcome(() => savePlayerHandle(client, '12345678')), JSON.stringify(answer)).toEqual(expected)
      await settle()
    }
    expect(api.requests).toEqual(legacyApi.requests)
    expect(localStorageRecord()).toEqual(legacy.storage())
  })

  it('maps a network failure to a Korean message instead of the browser text (deliberate)', async () => {
    const route = worker({ lookups: [{ fail: 'network' }] })
    const { legacy, api: legacyApi } = await legacyWith(route())
    const { client, api } = await portWith(route())
    expect(await outcome(() => legacy.player.savePlayerHandle('12345678'))).toEqual({ error: 'Failed to fetch' })
    const error = await savePlayerHandle(client, '12345678').catch((caught: unknown) => caught)
    expect(isApiError(error) && [error.kind, error.message, error.retryable]).toEqual(['network', '서버 연결 실패', true])
    await legacy.settle()
    await settle()
    expect(api.requests).toEqual(legacyApi.requests)
  })
})

describe('auth status and restrictions', () => {
  it('sends the same /auth-status requests at boot (GET without identity, POST with the proof)', async () => {
    const route = worker({})
    const anonymous = { legacy: await legacyWith(route()), port: await portWith(route()) }
    expect(anonymous.port.api.requests).toEqual(anonymous.legacy.api.requests)
    expect(anonymous.port.api.requests[0]).toMatchObject({ path: '/auth-status', method: 'GET', headers: {}, body: null, cache: 'no-store' })
    stops.splice(0).forEach((stop) => stop())
    localStorage.clear()

    const storage = identity()
    const verified = { legacy: await legacyWith(route(), storage), port: await portWith(route(), storage) }
    expect(verified.port.api.requests).toEqual(verified.legacy.api.requests)
    expect(verified.port.api.requests[0]).toMatchObject({
      method: 'POST',
      headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
      body: JSON.stringify({ handle: H1, player: 'Alpha', checkedAt: NOW - 60_000, proof: PROOF }),
    })
  })

  it('agrees on usability and restrictions for each auth answer', async () => {
    const restriction = { handle: H1, reason: '욕설', endsAt: NOW + 86_400_000 }
    const answers: FakeAnswer[] = [
      { body: { ...UP, restriction: null } },
      { body: { ...UP, restriction } },
      // No restriction field: the handle's status stays unconfirmed, so not usable (legacy quirk).
      { body: UP },
      { body: { ...UP, state: 'weird' } },
      { status: 500, body: { error: 'down' } },
      { fail: 'network' },
    ]
    for (const answer of answers) {
      const route = worker({ auth: answer })
      const storage = identity()
      const { legacy } = await legacyWith(route(), storage)
      await portWith(route(), storage)
      const label = JSON.stringify(answer)
      expect(profileUsable(), label).toBe(legacy.player.profileUsable())
      expect(localProfileUsable(), label).toBe(legacy.player.localProfileUsable())
      expect(restrictionFor(), label).toEqual(plain(legacy.player.restrictionFor()))
      expect(playerStore.get().auth.status, label).toEqual(plain(legacy.player.authStatus()))
      expect(confirmedLookup(), label).toEqual(plain(legacy.player.confirmedLookup()))
      stops.splice(0).forEach((stop) => stop())
      localStorage.clear()
    }
  })

  it('reuses an answer for 60 s, refreshes when forced, and shares a check in flight', async () => {
    const route = worker({})
    const storage = identity()
    const { legacy, api: legacyApi } = await legacyWith(route(), storage)
    const { client, api } = await portWith(route(), storage)
    const step = async (legacyCall: () => Promise<unknown>, portCall: () => Promise<unknown>) => {
      await Promise.all([legacyCall(), portCall()])
      expect(api.requests.length).toBe(legacyApi.requests.length)
    }
    await step(() => legacy.player.refreshAuthStatus(), () => refreshAuthStatus(client))
    expect(api.requests).toHaveLength(1)
    await step(() => legacy.player.refreshAuthStatus(true), () => refreshAuthStatus(client, true))
    expect(api.requests).toHaveLength(2)
    vi.setSystemTime(NOW + 59_000)
    await step(() => legacy.player.refreshAuthStatus(), () => refreshAuthStatus(client))
    vi.setSystemTime(NOW + 61_000)
    await step(() => legacy.player.refreshAuthStatus(), () => refreshAuthStatus(client))
    expect(api.requests).toHaveLength(3)
    await step(
      () => Promise.all([legacy.player.refreshAuthStatus(true), legacy.player.refreshAuthStatus(true)]),
      () => Promise.all([refreshAuthStatus(client, true), refreshAuthStatus(client, true)]),
    )
    expect(api.requests).toHaveLength(4)
    expect(api.requests).toEqual(legacyApi.requests)
  })

  it('records restrictions from error bodies (restrictionResponse), keyed by TEMP for a TEMP profile', async () => {
    const restricted = { error: '제한', code: 'upload_restricted', restriction: { handle: H1, reason: '도배', endsAt: null } }
    const bodies = [null, { code: 'other', restriction: restricted.restriction }, { code: 'upload_restricted', restriction: null }, restricted]
    const route = worker({ auth: { body: { ...UP, restriction: null } } })
    const { legacy } = await legacyWith(route(), identity())
    await portWith(route(), identity())
    for (const body of bodies) {
      legacy.player.restrictionResponse(body)
      applyRestrictionResponse(body)
      expect(restrictionFor()).toEqual(plain(legacy.player.restrictionFor()))
      expect(profileUsable()).toBe(legacy.player.profileUsable())
    }
    expect(restrictionFor()).toEqual(restricted.restriction)

    const temp = identity({ handle: 'TEMP', player: '임시 사용자', nicknameHistory: [] })
    const outage = worker({ auth: { body: { state: 'down', emergency: true, outageSince: 0, checkedAt: NOW } } })
    const tempLegacy = await legacyWith(outage(), temp)
    stops.splice(0).forEach((stop) => stop())
    localStorage.clear()
    await portWith(outage(), temp)
    tempLegacy.legacy.player.restrictionResponse({ code: 'upload_restricted', restriction: { reason: '임시 제한' } })
    applyRestrictionResponse({ code: 'upload_restricted', restriction: { reason: '임시 제한' } })
    expect(restrictionFor()).toEqual({ reason: '임시 제한' })
    expect(restrictionFor()).toEqual(plain(tempLegacy.legacy.player.restrictionFor()))
    // A storage event from another window forgets the TEMP restriction, in both.
    tempLegacy.legacy.dispatchStorage(PLAYER, '임시 사용자')
    window.dispatchEvent(new StorageEvent('storage', { key: PLAYER, newValue: '임시 사용자', storageArea: localStorage }))
    expect(restrictionFor()).toBeNull()
    expect(plain(tempLegacy.legacy.player.restrictionFor())).toBeNull()
  })

  it('notifies on the same occasions as nexus-player-change', async () => {
    let auth: Record<string, unknown> = { ...UP, restriction: null }
    const route = worker({ auth: () => ({ body: auth }), lookups: [lookupAnswer(H1, 'Alpha', NOW - 1_000)] })
    const { legacy } = await legacyWith(route())
    const { client } = await portWith(route())
    const revision = () => playerStore.get().revision
    const check = (label: string) => expect(revision(), label).toBe(legacy.changes())
    check('boot')
    await Promise.all([legacy.player.savePlayerHandle('12345678'), savePlayerHandle(client, '12345678')])
    check('saved')
    await Promise.all([legacy.player.refreshAuthStatus(true), refreshAuthStatus(client, true)])
    check('same answer')
    const body = { code: 'upload_restricted', restriction: { handle: H1, reason: '도배', endsAt: null } }
    legacy.player.restrictionResponse(body)
    applyRestrictionResponse(body)
    check('restricted')
    legacy.player.restrictionResponse(body)
    applyRestrictionResponse(body)
    check('same restriction')
    auth = { state: 'down', emergency: false, outageSince: NOW, checkedAt: NOW }
    await Promise.all([legacy.player.refreshAuthStatus(true), refreshAuthStatus(client, true)])
    check('outage')
    expect(revision()).toBeGreaterThanOrEqual(4)
  })
})

describe('ensureLookup (run before every write)', () => {
  const restrictionNull = worker({ auth: { body: { ...UP, restriction: null } }, lookups: [lookupAnswer(H1, 'Alpha', NOW - 500, 'c'.repeat(64))] })

  it('reuses a proof under 29 minutes old without a request', async () => {
    const storage = identity()
    const { legacy, api: legacyApi } = await legacyWith(restrictionNull(), storage)
    const { client, api } = await portWith(restrictionNull(), storage)
    const expected = await outcome(() => legacy.player.ensureLookup())
    expect(expected).toEqual({ ok: { handle: H1, player: 'Alpha', checkedAt: NOW - 60_000, proof: PROOF } })
    expect(await outcome(() => ensureLookup(client))).toEqual(expected)
    expect(api.requests).toEqual(legacyApi.requests)
    expect(api.requests.some((request) => request.path === '/handle-lookup')).toBe(false)
  })

  it('looks the handle up again once the proof is 29 minutes old', async () => {
    const storage = identity({ proofCheckedAt: NOW - 29 * 60_000 })
    const { legacy, api: legacyApi } = await legacyWith(restrictionNull(), storage)
    const { client, api } = await portWith(restrictionNull(), storage)
    const expected = await outcome(() => legacy.player.ensureLookup())
    expect(expected).toEqual({ ok: { handle: H1, player: 'Alpha', checkedAt: NOW - 500, proof: 'c'.repeat(64) } })
    expect(await outcome(() => ensureLookup(client))).toEqual(expected)
    expect(localStorageRecord()).toEqual(legacy.storage())
    expect(api.requests).toEqual(legacyApi.requests)
  })

  it('refuses missing, unconfirmed and restricted profiles with the legacy texts', async () => {
    const cases: [Record<string, string>, Route][] = [
      [{}, restrictionNull()],
      [identity(), worker({ auth: { body: UP } })()],
      [identity(), worker({ auth: { body: { ...UP, restriction: { handle: H1, reason: 'x', endsAt: null } } } })()],
    ]
    const expectedTexts = ['실제 플레이어 핸들을 등록해 주세요.', '플레이어 이용 상태를 확인해 주세요.', '현재 서비스 이용이 제한되었습니다.']
    for (const [index, [storage, route]] of cases.entries()) {
      const { legacy } = await legacyWith(route, storage)
      const { client } = await portWith(route, storage)
      const expected = await outcome(() => legacy.player.ensureLookup())
      expect(expected).toEqual({ error: expectedTexts[index] })
      expect(await outcome(() => ensureLookup(client))).toEqual(expected)
      stops.splice(0).forEach((stop) => stop())
      localStorage.clear()
    }
  })

  it('refreshes the auth status first for a TEMP profile', async () => {
    const temp = identity({ handle: 'TEMP', player: '임시 사용자', checkedAt: NOW - 1_000, proofCheckedAt: NOW - 1_000, nicknameHistory: [] })
    const route = worker({ auth: { body: { state: 'down', emergency: true, outageSince: NOW - 60_000, checkedAt: NOW, restriction: null } } })
    const { legacy, api: legacyApi } = await legacyWith(route(), temp)
    const { client, api } = await portWith(route(), temp)
    const expected = await outcome(() => legacy.player.ensureLookup())
    expect(expected).toEqual({ ok: { handle: 'TEMP', player: '임시 사용자', checkedAt: NOW - 1_000, proof: PROOF } })
    expect(await outcome(() => ensureLookup(client))).toEqual(expected)
    expect(api.requests).toEqual(legacyApi.requests)
    expect(api.requests.filter((request) => request.path === '/auth-status')).toHaveLength(2)
  })
})

describe('cross-window sync', () => {
  it('follows writes by another window, including clear(), and re-checks the auth status', async () => {
    const route = worker({ auth: { body: { ...UP, restriction: null } }, lookups: [lookupAnswer(H2, 'Remote', NOW - 2_000)] })
    // A legacy window writes; a second legacy window observes the same event as the port.
    const writer = (await legacyWith(route())).legacy
    const { legacy: observer, api: observerApi } = await legacyWith(route())
    const { api } = await portWith(route())
    await writer.player.savePlayerHandle('87654321')
    const before = { legacy: observer.changes(), port: playerStore.get().revision, legacyRequests: observerApi.requests.length, requests: api.requests.length }
    for (const [key, value] of Object.entries(writer.storage())) {
      observer.window.localStorage.setItem(key, value)
      localStorage.setItem(key, value)
    }
    observer.dispatchStorage(LOOKUP, writer.storage()[LOOKUP])
    window.dispatchEvent(new StorageEvent('storage', { key: LOOKUP, newValue: localStorage.getItem(LOOKUP), storageArea: localStorage }))
    await observer.settle()
    await settle()
    expect(playerProfile()).toEqual({ player: 'Remote', handle: H2 })
    expect(playerProfile()).toEqual(plain(observer.player.playerProfile()))
    expect(profileUsable()).toBe(observer.player.profileUsable())
    // Notified for the event, then again when the forced check confirmed the new handle.
    expect(playerStore.get().revision - before.port).toBe(observer.changes() - before.legacy)
    expect(api.requests.slice(before.requests)).toEqual(observerApi.requests.slice(before.legacyRequests))
    expect(api.requests.at(-1)).toMatchObject({ method: 'POST', path: '/auth-status' })

    observer.window.localStorage.clear()
    localStorage.clear()
    observer.dispatchStorage(null)
    window.dispatchEvent(new StorageEvent('storage', { key: null, storageArea: localStorage }))
    await observer.settle()
    await settle()
    expect(playerStore.get().profile).toBeNull()
    expect(storedLookup()).toBeNull()
    expect(plain(observer.player.playerProfile())).toBeNull()
    expect(api.requests.at(-1)).toMatchObject({ method: 'GET', path: '/auth-status' })
    expect(api.requests.slice(before.requests)).toEqual(observerApi.requests.slice(before.legacyRequests))
  })

  it('ignores other keys and other storage areas', async () => {
    const { api } = await portWith(worker({})(), identity())
    const before = { revision: playerStore.get().revision, requests: api.requests.length }
    window.dispatchEvent(new StorageEvent('storage', { key: 'nexusSaveData', newValue: '{}', storageArea: localStorage }))
    window.dispatchEvent(new StorageEvent('storage', { key: LOOKUP, newValue: null, storageArea: sessionStorage }))
    await settle()
    expect({ revision: playerStore.get().revision, requests: api.requests.length }).toEqual(before)
  })
})

describe('queries', () => {
  it('keys /auth-status by identity without the owner token', async () => {
    const { client } = await portWith(worker({})(), identity())
    await refreshAuthStatus(client, true)
    const keys = JSON.stringify(client.getQueryCache().getAll().map((query) => query.queryKey))
    expect(keys).toContain(H1)
    expect(keys).not.toContain(TOKEN)
  })

  it('polls every 60 s only while visible with a profile or an open editor (player.js:230)', async () => {
    vi.useRealTimers()
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
    vi.setSystemTime(NOW)
    const { api } = await portWith(worker({})())
    const count = () => api.requests.length
    const boot = count()
    vi.advanceTimersByTime(60_000)
    await settle()
    expect(count()).toBe(boot)
    const unregister = registerPlayerEditor()
    vi.advanceTimersByTime(60_000)
    await settle()
    expect(count()).toBe(boot + 1)
    unregister()
    unregister()
    expect(playerStore.get().editors).toBe(0)
    vi.advanceTimersByTime(60_000)
    await settle()
    expect(count()).toBe(boot + 1)
  })
})
