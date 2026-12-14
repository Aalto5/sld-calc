/**
 * Parity fixtures: `legacyPage` and `appPage`, each in its own browser context (the two apps
 * share localStorage keys, so they must not share storage), seeded from the same `seed`.
 *
 * Both contexts get the config's context options (locale ko-KR, timezone Asia/Seoul, viewport
 * from test.use), the same Date (see ClockMode), and a hermetic network (see NetworkMode).
 * Page errors and console errors of every page in either context are collected; the test fails
 * at teardown if there are any, unless allowPageErrors says otherwise.
 */
import { test as base, expect, type Browser, type BrowserContext, type Page, type Request, type Route, type TestInfo } from '@playwright/test'
import { reportPageError, trackErrors } from './ready'
import { seedStorage, type SeedMode, type StorageSeed } from './storage'

/* ── Clock ── */

/**
 * - `fixed` (default): Date.now() and new Date() always return clockTime; timers, animation
 *   frames and performance.now() keep running in real time (page.clock.setFixedTime).
 *   Code that measures elapsed time with Date sees 0 elapsed (legacy mouse-after-touch guard,
 *   admin idle timeout, the 60 s auth-status cache): use 'flowing' for those.
 * - `flowing`: Date starts at clockTime and advances in real time (page.clock.install); timers
 *   are Playwright's fakes but still fire on their own. clock.runFor/fastForward work.
 * - `real`: the system clock, untouched.
 */
export type ClockMode = 'fixed' | 'flowing' | 'real'

/** Mid-month noon in Korea: far from day and month boundaries (the builder picks the planet by KST month). */
export const DEFAULT_CLOCK_TIME = '2026-03-15T12:00:00+09:00'

export async function applyClock(context: BrowserContext, mode: ClockMode, time: number | string | Date = DEFAULT_CLOCK_TIME): Promise<void> {
  if (mode === 'fixed') await context.clock.setFixedTime(time)
  else if (mode === 'flowing') await context.clock.install({ time })
}

/* ── Network ── */

/**
 * - `stub` (default): nothing leaves 127.0.0.1. The Pretendard stylesheet on cdn.jsdelivr.net
 *   (loaded with the builder) is answered with empty CSS, so both apps fall back to the same
 *   system fonts; the Worker API is answered from `apiStubs`; any other external request is
 *   aborted and reported as a page error.
 * - `live`: no routing (real CDN and API; not deterministic).
 */
export type NetworkMode = 'stub' | 'live'

export const API_ORIGIN = 'https://nexus-hall-api.nexus-db.workers.dev'
export const API_PREFIX = '/api/hof'

export interface ApiReply {
  status?: number
  json?: unknown
  headers?: Readonly<Record<string, string>>
}

/** A reply, or a function of the request. */
export type ApiStub = ApiReply | ((request: Request) => ApiReply | Promise<ApiReply>)

/**
 * Worker API answers keyed by 'METHOD /path' below /api/hof (e.g. 'POST /handle-lookup').
 * Unlisted endpoints get 501 and a page error naming the request. Replies with status ≥ 400
 * also make Chrome log "Failed to load resource", which counts as a console error.
 */
export type ApiStubs = Readonly<Record<string, ApiStub>>

/** The Worker is up, no outage, no restriction (common/player.js and src/api/player.ts accept it). */
export function defaultApiStubs(now: number = Date.parse(DEFAULT_CLOCK_TIME)): ApiStubs {
  const status = { state: 'up', emergency: false, outageSince: 0, checkedAt: now }
  return {
    'GET /auth-status': { json: status },
    'POST /auth-status': { json: { ...status, restriction: null } },
  }
}

function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers().origin
  return {
    'access-control-allow-origin': origin ?? '*',
    'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'access-control-allow-headers': request.headers()['access-control-request-headers'] ?? 'authorization, content-type',
    'access-control-max-age': '600',
    vary: 'origin',
  }
}

function pageOf(request: Request): Page | null {
  try {
    return request.frame().page()
  } catch {
    return null
  }
}

export interface StubNetworkOptions {
  api?: ApiStubs
}

/** Routes external requests of `context` (see NetworkMode 'stub'). */
export async function stubNetwork(context: BrowserContext, options: StubNetworkOptions = {}): Promise<void> {
  const api = options.api ?? defaultApiStubs()
  // Routes are matched last-registered first: the catch-all goes first.
  await context.route(/^https?:\/\/(?!(127\.0\.0\.1|localhost)(:\d+)?\/)/, async (route: Route) => {
    const request = route.request()
    const page = pageOf(request)
    if (page) reportPageError(page, `unexpected external request: ${request.method()} ${request.url()}`)
    await route.abort('blockedbyclient')
  })
  await context.route(/^https:\/\/cdn\.jsdelivr\.net\//, (route) =>
    route.fulfill({ status: 200, contentType: /\.css(\?|$)/.test(route.request().url()) ? 'text/css' : 'application/octet-stream', headers: { 'access-control-allow-origin': '*' }, body: '' }),
  )
  await context.route(`${API_ORIGIN}/**`, async (route) => {
    const request = route.request()
    const cors = corsHeaders(request)
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    const pathname = new URL(request.url()).pathname
    const key = `${request.method()} ${pathname.startsWith(API_PREFIX) ? pathname.slice(API_PREFIX.length) || '/' : pathname}`
    const stub = api[key]
    if (!stub) {
      const page = pageOf(request)
      if (page) reportPageError(page, `unstubbed API request: ${key} (add it to apiStubs)`)
      return route.fulfill({ status: 501, headers: cors, contentType: 'application/json', body: JSON.stringify({ error: 'not stubbed', key }) })
    }
    const reply = typeof stub === 'function' ? await stub(request) : stub
    return route.fulfill({
      status: reply.status ?? 200,
      headers: { ...cors, ...reply.headers },
      contentType: 'application/json',
      body: reply.json === undefined ? '' : JSON.stringify(reply.json),
    })
  })
}

/* ── Context preparation ── */

export interface PrepareOptions {
  /** Prefix of this context's entries in the error list ('legacy', 'app'). */
  label?: string
  seed?: StorageSeed
  seedMode?: SeedMode
  clockMode?: ClockMode
  clockTime?: number | string | Date
  network?: NetworkMode
  /** Replaces the default API stubs. */
  apiStubs?: ApiStubs
  /** Error messages (substring or pattern) not to collect. */
  ignoreErrors?: readonly (string | RegExp)[]
}

const contextErrors = new WeakMap<BrowserContext, string[]>()

/** Errors of every page of a prepared context, in order. */
export function errorsOf(context: BrowserContext): string[] {
  return contextErrors.get(context) ?? []
}

/**
 * Applies clock, network, seed and error tracking to a fresh context (before any page loads).
 * The fixtures use it; it also works for a context a test creates itself.
 */
export async function prepareContext(context: BrowserContext, options: PrepareOptions = {}): Promise<string[]> {
  const errors: string[] = []
  contextErrors.set(context, errors)
  const track = (page: Page) => trackErrors(page, { sink: errors, label: options.label, ignore: options.ignoreErrors })
  context.on('page', track)
  for (const page of context.pages()) track(page)
  const clockMode = options.clockMode ?? 'fixed'
  const clockTime = options.clockTime ?? DEFAULT_CLOCK_TIME
  await applyClock(context, clockMode, clockTime)
  if ((options.network ?? 'stub') === 'stub') {
    const now = clockMode === 'real' ? Date.now() : new Date(clockTime).getTime()
    await stubNetwork(context, { api: options.apiStubs ?? defaultApiStubs(now) })
  }
  if (options.seed) await seedStorage(context, options.seed, { mode: options.seedMode ?? 'once' })
  return errors
}

/* ── Fixtures ── */

export interface ParityOptions {
  /** localStorage seeded into both contexts before their first page loads. Default: none (empty storage). */
  seed: StorageSeed | undefined
  seedMode: SeedMode
  clockMode: ClockMode
  clockTime: number | string | Date
  network: NetworkMode
  /** Worker API answers (replaces the defaults; spread defaultApiStubs() to extend them). */
  apiStubs: ApiStubs | undefined
  /**
   * false (default): any page error or console error in either context fails the test.
   * true: errors are only attached. A string, a RegExp or a list of them: matching messages are
   * ignored. Prefer one RegExp (join patterns with |): test.use reads a list whose second item is
   * an object, such as [/a/, /b/], as a Playwright [value, options] fixture pair and drops it.
   */
  allowPageErrors: boolean | string | RegExp | readonly (string | RegExp)[]
}

export interface ParityFixtures {
  legacyContext: BrowserContext
  appContext: BrowserContext
  /** A page in legacyContext, not navigated yet: use gotoLegacy. */
  legacyPage: Page
  /** A page in appContext, not navigated yet: use gotoApp. */
  appPage: Page
}

async function finishErrors(label: string, errors: readonly string[], allow: ParityOptions['allowPageErrors'], testInfo: TestInfo) {
  const patterns: readonly (string | RegExp)[] = typeof allow === 'boolean' ? [] : Array.isArray(allow) ? allow : [allow as string | RegExp]
  const relevant = errors.filter((e) => !patterns.some((p) => (typeof p === 'string' ? e.includes(p) : p.test(e))))
  if (!relevant.length) return
  await testInfo.attach(`${label} page errors.txt`, { body: relevant.join('\n\n'), contentType: 'text/plain' })
  if (allow === true) return
  // When the test body already failed, the attachment is enough; otherwise fail it here.
  if (testInfo.status !== 'passed') return
  throw new Error(`${relevant.length} page error(s) in the ${label} context (set allowPageErrors to opt out):\n${relevant.join('\n')}`)
}

function contextFixture(label: 'legacy' | 'app') {
  return async (
    { browser, seed, seedMode, clockMode, clockTime, network, apiStubs, allowPageErrors }: ParityOptions & { browser: Browser },
    use: (context: BrowserContext) => Promise<void>,
    testInfo: TestInfo,
  ) => {
    // browser.newContext() inside a test gets the config's `use` options (baseURL, locale,
    // timezoneId, viewport, isMobile, hasTouch, …) and is traced like the default context.
    const context = await browser.newContext()
    const errors = await prepareContext(context, { label, seed, seedMode, clockMode, clockTime, network, apiStubs })
    await use(context)
    await context.close()
    await finishErrors(label, errors, allowPageErrors, testInfo)
  }
}

export const test = base.extend<ParityOptions & ParityFixtures>({
  seed: [undefined, { option: true }],
  seedMode: ['once', { option: true }],
  clockMode: ['fixed', { option: true }],
  clockTime: [DEFAULT_CLOCK_TIME, { option: true }],
  network: ['stub', { option: true }],
  apiStubs: [undefined, { option: true }],
  allowPageErrors: [false, { option: true }],
  legacyContext: contextFixture('legacy'),
  appContext: contextFixture('app'),
  legacyPage: async ({ legacyContext }, use) => {
    await use(await legacyContext.newPage())
  },
  appPage: async ({ appContext }, use) => {
    await use(await appContext.newPage())
  },
})

export { expect }
