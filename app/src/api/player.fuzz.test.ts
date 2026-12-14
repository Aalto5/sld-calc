// @vitest-environment happy-dom
/**
 * Seeded differential fuzz of the player identity layer. Random sequences of what can happen to
 * a window (the editor's 인증 button, ensureLookup before a write, auth refreshes, restriction
 * answers, the clock, the 60 s poll, visibility changes, other windows writing or clearing the
 * identity keys) run on the real common/player.js and on the port, each against its own copy of
 * the same scripted Worker. After every step the requests, the localStorage bytes, the derived
 * identity state and the number of change notifications must agree.
 *
 * The one mapped difference is documented: a failed connection shows '서버 연결 실패' where legacy
 * showed the browser's text. Coverage of every action, answer and outcome is asserted at the end,
 * so a generator change cannot make the fuzz vacuous.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { STORAGE_KEYS } from '~/state/storage'
import {
  applyRestrictionResponse,
  confirmedLookup,
  ensureLookup,
  localProfileUsable,
  playerProfile,
  playerStore,
  profileUsable,
  refreshAuthStatus,
  restrictionFor,
  savePlayerHandle,
  TEMP_HANDLE,
  TEMP_PLAYER,
} from './player'
import {
  fakeFetch,
  loadLegacyCommon,
  localStorageRecord,
  plain,
  seededBytes,
  settle,
  startPortPlayer,
  type FakeAnswer,
  type LegacyCommon,
  type PortPlayer,
  type RecordedRequest,
  type Route,
} from './test-support'

const OWNER = STORAGE_KEYS.hallOwner
const PLAYER = STORAGE_KEYS.hallPlayer
const LOOKUP = STORAGE_KEYS.hallHandleLookup
const NOW = Date.UTC(2026, 11, 14, 3, 0, 0)
const TOKEN = '0123456789abcdef'.repeat(4)
const HANDLES = ['3-S2-1-12345678', '3-S2-1-87654321', '3-S2-1-1234567'] as const
const NAMES = ['Alpha', 'Beta'] as const
const PROOFS = ['a', 'b', 'c'].map((c) => c.repeat(64))
const SEQUENCES = 48
const STEPS = 14

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const pick = <T,>(rand: () => number, items: readonly T[]): T => items[Math.floor(rand() * items.length)] as T

/* ── The scripted Worker: the n-th request of each kind gets the n-th planned answer ── */

const AUTH_KINDS = ['clear', 'ban', 'unconfirmed', 'emergency', 'emergency-after', 'down', 'invalid', 'error', 'network'] as const
const LOOKUP_KINDS = ['valid', 'renamed', 'old', 'future', 'wrong-handle', 'bad-proof', 'restricted', 'not-found', 'not-json', 'empty', 'network'] as const
type AuthKind = (typeof AUTH_KINDS)[number]
type LookupKind = (typeof LOOKUP_KINDS)[number]

interface Plan {
  readonly auth: readonly AuthKind[]
  readonly lookup: readonly LookupKind[]
  /** Per-answer parameters: a name, an age and a proof index. */
  readonly params: readonly { readonly name: number; readonly age: number; readonly proof: number; readonly permanent: boolean }[]
}

function makePlan(rand: () => number): Plan {
  // Healthy answers are more likely, so sequences get far enough to reach the later states.
  const auth = Array.from({ length: 64 }, () => (rand() < 0.45 ? 'clear' : pick(rand, AUTH_KINDS)))
  // Every third lookup succeeds; the others cycle through all answer kinds from a random start.
  const offset = Math.floor(rand() * LOOKUP_KINDS.length)
  const lookup = Array.from({ length: 64 }, (_, i) => (i % 3 === 0 ? 'valid' : LOOKUP_KINDS[(offset + i) % LOOKUP_KINDS.length]!))
  const params = Array.from({ length: 64 }, () => ({
    name: Math.floor(rand() * NAMES.length),
    age: Math.floor(rand() * 5_000),
    proof: Math.floor(rand() * PROOFS.length),
    permanent: rand() < 0.5,
  }))
  return { auth, lookup, params }
}

interface Coverage {
  actions: Record<string, number>
  auth: Record<string, number>
  lookup: Record<string, number>
  outcomes: Record<string, number>
  states: Record<string, number>
}

const count = (record: Record<string, number>, key: string) => {
  record[key] = (record[key] ?? 0) + 1
}

function worker(plan: Plan, coverage?: Coverage): Route {
  let authIndex = 0
  let lookupIndex = 0
  return (request: RecordedRequest): FakeAnswer => {
    const now = Date.now()
    const body = request.body ? (JSON.parse(request.body) as { handle?: string; emergencyCode?: string }) : null
    if (request.path === '/auth-status') {
      const index = authIndex++
      const kind = plan.auth[index % plan.auth.length] as AuthKind
      const p = plan.params[index % plan.params.length]!
      if (coverage) count(coverage.auth, kind)
      const up = { state: 'up', emergency: false, outageSince: 0, checkedAt: now }
      switch (kind) {
        case 'clear':
          return { body: { ...up, restriction: null } }
        case 'ban':
          return { body: { ...up, restriction: { handle: body?.handle, reason: p.permanent ? '' : '도배', endsAt: p.permanent ? null : now + 3_600_000 } } }
        case 'unconfirmed':
          return { body: up }
        case 'emergency':
          return { body: { state: 'down', emergency: true, outageSince: now - 3_600_000, checkedAt: now, restriction: null } }
        case 'emergency-after':
          // The outage began after any stored TEMP verification: TEMP is not usable.
          return { body: { state: 'down', emergency: true, outageSince: now + 1, checkedAt: now, restriction: null } }
        case 'down':
          return { body: { state: 'down', emergency: false, outageSince: now - 60_000, checkedAt: now, restriction: null } }
        case 'invalid':
          return { body: { ...up, state: 'sideways' } }
        case 'error':
          return { status: 500, body: { error: '점검 중' } }
        case 'network':
          return { fail: 'network' }
      }
    }
    if (request.path === '/handle-lookup') {
      const index = lookupIndex++
      const kind = plan.lookup[index % plan.lookup.length] as LookupKind
      const p = plan.params[(index * 7 + 3) % plan.params.length]!
      if (coverage) count(coverage.lookup, kind)
      const emergency = typeof body?.emergencyCode === 'string'
      const handle = emergency ? TEMP_HANDLE : (body?.handle ?? '')
      const player = handle === TEMP_HANDLE ? TEMP_PLAYER : NAMES[p.name]!
      const answer = { handle, player, checkedAt: now - p.age, proof: PROOFS[p.proof] }
      switch (kind) {
        case 'valid':
          return { body: answer }
        case 'renamed':
          return { body: { ...answer, player: handle === TEMP_HANDLE ? TEMP_PLAYER : NAMES[(p.name + 1) % NAMES.length] } }
        case 'old':
          // Older than earlier answers: a different name is refused as stale (409).
          return { body: { ...answer, player: handle === TEMP_HANDLE ? TEMP_PLAYER : NAMES[(p.name + 1) % NAMES.length], checkedAt: now - 600_000 - p.age } }
        case 'future':
          return { body: { ...answer, checkedAt: now + 60_000 } }
        case 'wrong-handle':
          return { body: { ...answer, handle: '3-S2-1-99999999' } }
        case 'bad-proof':
          return { body: { ...answer, proof: 'xyz' } }
        case 'restricted':
          return { status: 403, body: { error: '이용이 제한된 핸들입니다.', code: 'upload_restricted', restriction: { handle, reason: '욕설', endsAt: null } } }
        case 'not-found':
          return { status: 404, body: { error: '해당 핸들을 찾을 수 없습니다.' } }
        case 'not-json':
          return { status: 502, text: '<html>bad gateway</html>' }
        case 'empty':
          return { body: null }
        case 'network':
          return { fail: 'network' }
      }
    }
    return { status: 404, body: { error: 'not found' } }
  }
}

/* ── Identities another window (or the boot storage) can hold ── */

function stored(handle: string, player: string, checkedAt: number, proofCheckedAt = checkedAt): Record<string, string> {
  const lookup = { handle, player, checkedAt, proof: PROOFS[0], proofCheckedAt, nicknameHistory: handle === TEMP_HANDLE ? [] : [{ handle, player, checkedAt }] }
  return { [OWNER]: TOKEN, [PLAYER]: player, [LOOKUP]: JSON.stringify(lookup) }
}

const PRESETS: readonly ((now: number) => Record<string, string>)[] = [
  () => ({}),
  (now) => stored(HANDLES[0], 'Alpha', now - 60_000),
  (now) => stored(HANDLES[1], 'Beta', now - 10_000),
  // An old proof: ensureLookup has to look the handle up again.
  (now) => stored(HANDLES[0], 'Beta', now - 40 * 60_000),
  (now) => stored(TEMP_HANDLE, TEMP_PLAYER, now - 5_000),
  (now) => ({ ...stored(HANDLES[0], 'Alpha', now - 60_000), [OWNER]: 'not-a-token' }),
  () => ({ [OWNER]: TOKEN }),
  () => ({ [OWNER]: TOKEN, [LOOKUP]: '{"broken"' }),
]

/* ── Actions ── */

type Action =
  | { readonly type: 'save'; readonly input: string }
  | { readonly type: 'ensure' }
  | { readonly type: 'refresh'; readonly force: boolean }
  | { readonly type: 'restriction'; readonly body: unknown }
  | { readonly type: 'clock'; readonly ms: number }
  | { readonly type: 'poll' }
  | { readonly type: 'visibility'; readonly hidden: boolean }
  | { readonly type: 'remote'; readonly preset: number; readonly key: string }
  | { readonly type: 'remote-clear' }

// Handle digits (looked up unless an outage is on), and text that only an emergency key accepts.
const HANDLE_INPUTS = ['12345678', ' 3-S2-1-87654321 ', '3-s2-1-1234567', '87654321']
const OTHER_INPUTS = ['', '123', 'abc', 'secret key', ' 키 ']

function makeAction(rand: () => number): Action {
  const roll = rand()
  if (roll < 0.26) return { type: 'save', input: rand() < 0.7 ? pick(rand, HANDLE_INPUTS) : pick(rand, OTHER_INPUTS) }
  if (roll < 0.4) return { type: 'ensure' }
  if (roll < 0.5) return { type: 'refresh', force: rand() < 0.5 }
  if (roll < 0.57) {
    const handle = pick(rand, [HANDLES[0], HANDLES[1], undefined])
    const body = pick(rand, [
      { code: 'upload_restricted', restriction: { handle, reason: '도배', endsAt: null } },
      { code: 'upload_restricted', restriction: null },
      { code: 'other', restriction: { handle, reason: 'x' } },
      null,
    ])
    return { type: 'restriction', body }
  }
  if (roll < 0.68) return { type: 'clock', ms: pick(rand, [1_000, 30_000, 61_000, 125_000, 30 * 60_000]) }
  if (roll < 0.78) return { type: 'poll' }
  if (roll < 0.84) return { type: 'visibility', hidden: rand() < 0.5 }
  if (roll < 0.96) return { type: 'remote', preset: Math.floor(rand() * PRESETS.length), key: pick(rand, [OWNER, PLAYER, LOOKUP]) }
  return { type: 'remote-clear' }
}

type Outcome = { ok: unknown } | { error: string } | null

/** The documented difference: a failed connection has a Korean text instead of the browser's. */
function normalize(outcome: Outcome): Outcome {
  if (outcome && 'error' in outcome && outcome.error === 'Failed to fetch') return { error: '서버 연결 실패' }
  return outcome
}

async function outcomeOf(run: () => unknown): Promise<Outcome> {
  try {
    return { ok: plain(await run()) ?? null }
  } catch (error) {
    return { error: String((error as Error)?.message) }
  }
}

let hidden = false
const open: { legacy?: LegacyCommon; port?: PortPlayer } = {}

beforeEach(() => {
  hidden = false
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') })
})

afterEach(async () => {
  open.port?.stop()
  await open.legacy?.close()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  localStorage.clear()
  delete (document as { hidden?: boolean }).hidden
  delete (document as { visibilityState?: string }).visibilityState
})

it('agrees with player.js on random sequences of identity events', { timeout: 60_000 }, async () => {
  const coverage: Coverage = { actions: {}, auth: {}, lookup: {}, outcomes: {}, states: {} }
  for (let sequence = 0; sequence < SEQUENCES; sequence++) {
    const rand = mulberry32(0x5eed + sequence)
    const plan = makePlan(rand)
    const boot = PRESETS[Math.floor(rand() * PRESETS.length)]!(NOW)
    localStorage.clear()
    hidden = false
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
    vi.setSystemTime(NOW)

    const legacyApi = fakeFetch(worker(plan, coverage))
    const legacy = await loadLegacyCommon({ fetch: legacyApi.fetch, storage: boot, randomBytes: seededBytes(sequence + 1) })
    open.legacy = legacy
    const port = await startPortPlayer(worker(plan), boot, seededBytes(sequence + 1))
    open.port = port

    const trail: string[] = [`boot ${JSON.stringify(boot)}`]
    const compare = (step: string) => {
      const label = `sequence ${sequence}, ${step}\n${trail.join('\n')}`
      expect(port.api.requests, label).toEqual(legacyApi.requests)
      expect(localStorageRecord(), label).toEqual(legacy.storage())
      expect(
        {
          profile: playerProfile(),
          usable: profileUsable(),
          localUsable: localProfileUsable(),
          restriction: restrictionFor(),
          confirmed: confirmedLookup(),
          auth: playerStore.get().auth.status,
          changes: playerStore.get().revision,
        },
        label,
      ).toEqual({
        profile: plain(legacy.player.playerProfile()) ?? null,
        usable: legacy.player.profileUsable(),
        localUsable: legacy.player.localProfileUsable(),
        restriction: plain(legacy.player.restrictionFor()) ?? null,
        confirmed: plain(legacy.player.confirmedLookup()) ?? null,
        auth: plain(legacy.player.authStatus()) ?? null,
        changes: legacy.changes(),
      })
      const profile = playerProfile()
      if (profile?.handle === TEMP_HANDLE) count(coverage.states, localProfileUsable() ? 'temp usable' : 'temp unusable')
      if (restrictionFor()) count(coverage.states, 'restricted')
      if (profileUsable()) count(coverage.states, 'usable')
      if (playerStore.get().auth.status?.emergency) count(coverage.states, 'emergency')
      if (confirmedLookup()) count(coverage.states, 'confirmed proof')
    }
    compare('boot')

    for (let step = 0; step < STEPS; step++) {
      const action = makeAction(rand)
      trail.push(JSON.stringify(action))
      count(coverage.actions, action.type)
      let expected: Outcome = null
      let actual: Outcome = null
      switch (action.type) {
        case 'save':
          // After a successful lookup the editor refreshes (legacy refresh(), useSavePlayerHandle).
          expected = await outcomeOf(async () => {
            const result: unknown = await legacy.player.savePlayerHandle(action.input)
            await legacy.player.refreshAuthStatus()
            return result
          })
          actual = await outcomeOf(async () => {
            const result = await savePlayerHandle(port.client, action.input)
            await refreshAuthStatus(port.client)
            return result
          })
          break
        case 'ensure':
          expected = await outcomeOf(() => legacy.player.ensureLookup())
          actual = await outcomeOf(() => ensureLookup(port.client))
          break
        case 'refresh':
          expected = await outcomeOf(() => legacy.player.refreshAuthStatus(action.force))
          actual = await outcomeOf(() => refreshAuthStatus(port.client, action.force))
          break
        case 'restriction':
          legacy.player.restrictionResponse(action.body)
          applyRestrictionResponse(action.body)
          break
        case 'clock':
          vi.setSystemTime(Date.now() + action.ms)
          break
        case 'poll':
          // Both 60 s intervals fire once, with the clock 60 s later.
          vi.advanceTimersByTime(60_000)
          legacy.runIntervals()
          break
        case 'visibility':
          legacy.setHidden(action.hidden)
          hidden = action.hidden
          document.dispatchEvent(new Event('visibilitychange'))
          break
        case 'remote': {
          // Another window stores an identity; the event names one of the keys it wrote.
          const values = PRESETS[action.preset]!(Date.now())
          for (const target of [legacy.window.localStorage, localStorage]) {
            for (const key of [OWNER, PLAYER, LOOKUP]) {
              if (key in values) target.setItem(key, values[key])
              else target.removeItem(key)
            }
          }
          legacy.dispatchStorage(action.key, values[action.key] ?? null)
          window.dispatchEvent(new StorageEvent('storage', { key: action.key, newValue: values[action.key] ?? null, storageArea: localStorage }))
          break
        }
        case 'remote-clear':
          legacy.window.localStorage.clear()
          localStorage.clear()
          legacy.dispatchStorage(null)
          window.dispatchEvent(new StorageEvent('storage', { key: null, storageArea: localStorage }))
          break
      }
      // One event loop for both windows: this also lets legacy's follow-up work finish.
      await settle()
      if (expected || actual) {
        expect(actual, `sequence ${sequence}, step ${step} outcome\n${trail.join('\n')}`).toEqual(normalize(expected))
        count(coverage.outcomes, `${action.type} ${expected && 'error' in expected ? 'error' : 'ok'}`)
      }
      compare(`step ${step}`)
    }
    open.port.stop()
    open.port = undefined
    await legacy.close()
    open.legacy = undefined
    vi.useRealTimers()
  }

  // Every action, answer and outcome kind was exercised, and the interesting states were reached.
  for (const type of ['save', 'ensure', 'refresh', 'restriction', 'clock', 'poll', 'visibility', 'remote', 'remote-clear']) {
    expect(coverage.actions[type] ?? 0, `action ${type}`).toBeGreaterThanOrEqual(5)
  }
  for (const kind of AUTH_KINDS) expect(coverage.auth[kind] ?? 0, `auth answer ${kind}`).toBeGreaterThanOrEqual(3)
  for (const kind of LOOKUP_KINDS) expect(coverage.lookup[kind] ?? 0, `lookup answer ${kind}`).toBeGreaterThanOrEqual(3)
  for (const outcome of ['save ok', 'save error', 'ensure ok', 'ensure error', 'refresh ok']) {
    expect(coverage.outcomes[outcome] ?? 0, `outcome ${outcome}`).toBeGreaterThanOrEqual(3)
  }
  for (const state of ['temp usable', 'temp unusable', 'restricted', 'usable', 'emergency', 'confirmed proof']) {
    expect(coverage.states[state] ?? 0, `state ${state}`).toBeGreaterThanOrEqual(3)
  }
})
