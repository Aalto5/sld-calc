// @vitest-environment happy-dom
/**
 * The deploy update check against the legacy one (the inline script of index.html, run in its
 * own happy-dom window on the same fake clock). Legacy fetched its own page and read
 * `window.APP_VERSION`; the port reads `buildId` from version.json. Each test serves the same
 * "deployed build" to both and compares when they check and how they reload.
 */
import { act, renderHook } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BUILD_ID } from '~/config'
import { apiKeys } from './keys'
import { fakeFetch, loadLegacyUpdateCheck, type FakeAnswer, type LegacyUpdateCheck } from './test-support'

/** The page as loaded: a route, a query, the legacy check param and a hash. */
const PAGE = '/site/next/checklist?tab=units&__nexus_check=123#top'
const CLEAN_PAGE = '/site/next/checklist?tab=units#top'

/** A deployed build id, or a failure every check gets. */
type Deployment = string | FakeAnswer

/** A fresh update.ts (its boot URL is read again) with the Query instance it uses. */
async function loadUpdate() {
  vi.resetModules()
  const [update, query] = await Promise.all([import('./update'), import('@tanstack/react-query')])
  return { ...update, QueryClient: query.QueryClient, QueryClientProvider: query.QueryClientProvider }
}

/** What each side is served: legacy its page with window.APP_VERSION, the port version.json. */
function servers(deployment: () => Deployment) {
  const legacy = fakeFetch(() => {
    const current = deployment()
    return typeof current === 'string' ? { text: `<!doctype html><script>window.APP_VERSION = "${current}";</script>` } : current
  })
  const port = fakeFetch(() => {
    const current = deployment()
    return typeof current === 'string' ? { body: { buildId: current, version: 'V5', layout: 'app' } } : current
  })
  return { legacy, port }
}

const cleanups: (() => void | Promise<void>)[] = []

function startLegacy(fetch: ReturnType<typeof fakeFetch>['fetch'], options: { historyState?: unknown; blockSessionStorage?: boolean } = {}): LegacyUpdateCheck {
  const legacy = loadLegacyUpdateCheck({ url: location.href, fetch, appVersion: BUILD_ID, ...options })
  cleanups.push(legacy.close)
  return legacy
}

/** The port in this window: startUpdateCheck with fetch scripted and location.replace recorded. */
async function startPort(fetch: ReturnType<typeof fakeFetch>['fetch']) {
  const update = await loadUpdate()
  vi.stubGlobal('fetch', fetch)
  const replaced: string[] = []
  vi.spyOn(window.location, 'replace').mockImplementation((url: string | URL) => void replaced.push(String(url)))
  const client = new update.QueryClient()
  cleanups.push(update.startUpdateCheck(client), () => client.clear())
  return { update, client, replaced }
}

let hidden = false
function setHidden(next: boolean, legacy?: LegacyUpdateCheck) {
  hidden = next
  document.dispatchEvent(new Event('visibilitychange'))
  legacy?.setHidden(next)
}
function focus(legacy?: LegacyUpdateCheck) {
  window.dispatchEvent(new Event('focus'))
  legacy?.window.dispatchEvent(new legacy.window.Event('focus'))
}

/** Lets fetches and Query's zero-delay notifications finish (fake clock, 1 ms steps). */
async function flush() {
  for (let step = 0; step < 5; step++) await vi.advanceTimersByTimeAsync(1)
}

beforeEach(() => {
  history.replaceState(null, '', PAGE)
  sessionStorage.clear()
  hidden = false
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') })
})

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
  // Before sessionStorage.clear(): one test blocks sessionStorage.
  vi.restoreAllMocks()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  delete (document as { hidden?: boolean }).hidden
  delete (document as { visibilityState?: string }).visibilityState
  sessionStorage.clear()
})

describe('when it checks, against index.html', () => {
  it('checks 1.2 s after start, every 180 s from start (hidden or not), on focus and on becoming visible', async () => {
    vi.useFakeTimers()
    const start = Date.now()
    const until = (ms: number) => vi.advanceTimersByTimeAsync(ms - (Date.now() - start))
    let deployment: Deployment = BUILD_ID
    const served = servers(() => deployment)
    const legacy = startLegacy(served.legacy.fetch)
    await startPort(served.port.fetch)
    const counts = () => ({ legacy: served.legacy.requests.length, port: served.port.requests.length })

    await until(1_199)
    expect(counts()).toEqual({ legacy: 0, port: 0 })
    await until(1_200)
    await flush()
    expect(counts()).toEqual({ legacy: 1, port: 1 })
    focus(legacy)
    await flush()
    expect(counts()).toEqual({ legacy: 2, port: 2 })
    setHidden(true, legacy)
    await flush()
    expect(counts()).toEqual({ legacy: 2, port: 2 })
    setHidden(false, legacy)
    await flush()
    expect(counts()).toEqual({ legacy: 3, port: 3 })
    await until(179_999)
    expect(counts()).toEqual({ legacy: 3, port: 3 })
    await until(180_000)
    await flush()
    expect(counts()).toEqual({ legacy: 4, port: 4 })
    setHidden(true, legacy)
    await until(360_000)
    await flush()
    expect(counts()).toEqual({ legacy: 5, port: 5 })

    // A check that does not answer is shared: focus and the poll start no other.
    deployment = { fail: 'hang' }
    setHidden(false, legacy)
    await flush()
    expect(counts()).toEqual({ legacy: 6, port: 6 })
    focus(legacy)
    focus(legacy)
    await until(540_000)
    await flush()
    expect(counts()).toEqual({ legacy: 6, port: 6 })
    expect(served.port.requests.map(({ url, method, cache }) => ({ url, method, cache }))).toEqual(
      Array(6).fill({ url: '/version.json', method: 'GET', cache: 'no-store' }),
    )
  })

  it('removes fresh and __nexus_check at boot, as nexusCleanUpdateParams did', async () => {
    history.replaceState(null, '', '/site/next/checklist?fresh=b2&tab=units&__nexus_check=9#top')
    const served = servers(() => BUILD_ID)
    const legacy = startLegacy(served.legacy.fetch)
    await startPort(served.port.fetch)
    expect(location.pathname + location.search + location.hash).toBe(CLEAN_PAGE)
    expect(location.href).toBe(legacy.window.location.href)
  })
})

describe('reloading, against index.html', () => {
  it('reloads once per tab and build, to the current URL plus fresh=<build>', async () => {
    vi.useFakeTimers()
    let deployment: Deployment = 'b2'
    const served = servers(() => deployment)
    const legacy = startLegacy(served.legacy.fetch)
    const port = await startPort(served.port.fetch)
    const sessions = () => ({ legacy: { ...legacy.window.sessionStorage }, port: { ...sessionStorage } })

    await vi.advanceTimersByTimeAsync(1_200)
    await flush()
    expect(port.replaced).toEqual([`${location.origin}/site/next/checklist?tab=units&fresh=b2#top`])
    expect(port.replaced).toEqual(legacy.replaced)
    expect(sessions().port).toEqual({ 'nexus-auto-refresh:b2': '1' })
    expect(sessions().port).toEqual(sessions().legacy)

    // Still the same new build on the next checks: no second reload.
    focus(legacy)
    await flush()
    await vi.advanceTimersByTimeAsync(180_000)
    await flush()
    expect(port.replaced).toHaveLength(1)
    expect(port.replaced).toEqual(legacy.replaced)

    // Another build (also an older one: legacy compared with !==) reloads again; the same one never.
    for (const next of ['b3', 'a1', BUILD_ID]) {
      deployment = next
      focus(legacy)
      await flush()
    }
    expect(port.replaced.map((url) => new URL(url).searchParams.get('fresh'))).toEqual(['b2', 'b3', 'a1'])
    expect(port.replaced).toEqual(legacy.replaced)
    expect(sessions().port).toEqual(sessions().legacy)
  })

  it('does not reload after the reload (same tab, the guard is set)', async () => {
    vi.useFakeTimers()
    history.replaceState(null, '', '/site/next/?fresh=b2')
    sessionStorage.setItem('nexus-auto-refresh:b2', '1')
    const served = servers(() => 'b2')
    const legacy = startLegacy(served.legacy.fetch)
    legacy.window.sessionStorage.setItem('nexus-auto-refresh:b2', '1')
    const port = await startPort(served.port.fetch)
    await vi.advanceTimersByTimeAsync(1_200)
    await flush()
    expect(served.port.requests).toHaveLength(1)
    expect(port.replaced).toEqual([])
    expect(legacy.replaced).toEqual([])
  })

  it.each<[string, FakeAnswer]>([
    ['404', { status: 404, text: 'Not found' }],
    ['an HTML page instead (dev server)', { text: '<!doctype html><title>NEXUS</title>' }],
    ['a failed connection', { fail: 'network' }],
    ['a server error', { status: 500, text: '' }],
  ])('does nothing on %s', async (_label, answer) => {
    vi.useFakeTimers()
    const served = servers(() => answer)
    const legacy = startLegacy(served.legacy.fetch)
    const port = await startPort(served.port.fetch)
    await vi.advanceTimersByTimeAsync(1_200)
    await flush()
    focus(legacy)
    await flush()
    expect(served.port.requests).toHaveLength(2)
    expect(served.legacy.requests).toHaveLength(2)
    expect(port.replaced).toEqual([])
    expect(legacy.replaced).toEqual([])
  })
})

describe('deliberate differences', () => {
  it('keeps history.state when cleaning the URL (legacy set it to null; the router keeps its key there)', async () => {
    const state = { __TSR_key: 'k1', __TSR_index: 2, key: 'k1' }
    history.replaceState(state, '', '/site/next/?fresh=b2#x')
    const legacy = startLegacy(servers(() => BUILD_ID).legacy.fetch, { historyState: state })
    const update = await loadUpdate()
    update.cleanUpdateParams()
    expect(location.pathname + location.search + location.hash).toBe('/site/next/#x')
    expect(history.state).toEqual(state)
    expect(legacy.window.location.href).toBe(location.href)
    expect(legacy.window.history.state).toBeNull()
  })

  it('without sessionStorage, takes the boot URL’s fresh param as the guard (legacy reloaded again and again)', async () => {
    vi.useFakeTimers()
    history.replaceState(null, '', '/site/next/?fresh=b2')
    vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(() => {
      throw new DOMException('The operation is insecure.', 'SecurityError')
    })
    let deployment: Deployment = 'b2'
    const served = servers(() => deployment)
    const legacy = startLegacy(served.legacy.fetch, { blockSessionStorage: true })
    const port = await startPort(served.port.fetch)
    await vi.advanceTimersByTimeAsync(1_200)
    await flush()
    expect(legacy.replaced.map((url) => new URL(url).searchParams.get('fresh'))).toEqual(['b2'])
    expect(port.replaced).toEqual([])
    // A newer build than the one this page was reloaded for still reloads.
    deployment = 'b3'
    focus(legacy)
    await flush()
    expect(port.replaced.map((url) => new URL(url).searchParams.get('fresh'))).toEqual(['b3'])
  })

  it('checks at once when a lazy chunk fails to load (vite:preloadError), without cancelling the event', async () => {
    vi.useFakeTimers()
    const served = servers(() => 'b2')
    const port = await startPort(served.port.fetch)
    await vi.advanceTimersByTimeAsync(100)
    const event = new Event('vite:preloadError', { cancelable: true })
    window.dispatchEvent(event)
    await flush()
    expect(event.defaultPrevented).toBe(false)
    expect(served.port.requests).toHaveLength(1)
    expect(port.replaced.map((url) => new URL(url).searchParams.get('fresh'))).toEqual(['b2'])
  })
})

describe('version.json', () => {
  it('reads buildId and ignores what it does not know; anything else is no answer', async () => {
    const update = await loadUpdate()
    const cases: [FakeAnswer, unknown][] = [
      [{ body: { buildId: 'b2', version: 'V5', layout: 'app', appBase: '/site/next/', legacyBase: '/site/', extra: 1 } }, { buildId: 'b2', version: 'V5', layout: 'app', appBase: '/site/next/', legacyBase: '/site/' }],
      [{ body: { buildId: 'b2', version: 5 } }, { buildId: 'b2' }],
      [{ body: { buildId: '' } }, null],
      [{ body: { version: 'V5' } }, null],
      [{ body: null }, null],
      [{ text: '<!doctype html>' }, null],
      [{ status: 404, body: { buildId: 'b2' } }, null],
      [{ fail: 'network' }, null],
    ]
    for (const [answer, expected] of cases) {
      const served = fakeFetch(() => answer)
      vi.stubGlobal('fetch', served.fetch)
      expect(await update.fetchDeployedVersion(), JSON.stringify(answer)).toEqual(expected)
      expect(served.requests.map(({ url, cache }) => ({ url, cache }))).toEqual([{ url: '/version.json', cache: 'no-store' }])
    }
    expect(update.versionUrl()).toBe('/version.json')
  })

  it('is allowed except in the Android build, on file: pages and without fetch (legacy conditions)', async () => {
    const { updateCheckAllowed, applyDeployedVersion } = await loadUpdate()
    expect(updateCheckAllowed({ android: false, protocol: 'https:', hasFetch: true })).toBe(true)
    expect(updateCheckAllowed({ android: true, protocol: 'https:', hasFetch: true })).toBe(false)
    expect(updateCheckAllowed({ android: false, protocol: 'file:', hasFetch: true })).toBe(false)
    expect(updateCheckAllowed({ android: false, protocol: 'http:', hasFetch: false })).toBe(false)
    const replace = vi.spyOn(window.location, 'replace').mockImplementation(() => {})
    expect([applyDeployedVersion(null), applyDeployedVersion(undefined), applyDeployedVersion({ buildId: BUILD_ID })]).toEqual([false, false, false])
    expect(replace).not.toHaveBeenCalled()
  })
})

describe('useUpdateCheck', () => {
  it('runs the check while mounted and reports a newer build', async () => {
    vi.useFakeTimers()
    const served = servers(() => 'b2')
    const update = await loadUpdate()
    vi.stubGlobal('fetch', served.port.fetch)
    const replaced: string[] = []
    vi.spyOn(window.location, 'replace').mockImplementation((url: string | URL) => void replaced.push(String(url)))
    const client = new update.QueryClient()
    cleanups.push(() => client.clear())
    const wrapper = ({ children }: { children: ReactNode }) => createElement(update.QueryClientProvider, { client }, children)
    const { result, unmount } = renderHook(() => update.useUpdateCheck(), { wrapper })
    expect(location.search).toBe('?tab=units')
    expect(result.current).toEqual({ deployed: null, updateAvailable: false })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_200)
      await flush()
    })
    expect(result.current).toEqual({ deployed: { buildId: 'b2', version: 'V5', layout: 'app' }, updateAvailable: true })
    expect(client.getQueryData(apiKeys.update.version())).toEqual(result.current.deployed)
    expect(replaced).toHaveLength(1)
    unmount()
    await vi.advanceTimersByTimeAsync(400_000)
    focus()
    await flush()
    expect(served.port.requests).toHaveLength(1)
  })
})
