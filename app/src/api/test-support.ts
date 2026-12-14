/**
 * Test helpers for the API layer (imported by *.test.ts only).
 *
 * - fakeFetch(route): a scripted Worker. Records every request in one normalized shape, so the
 *   port's requests and legacy's can be compared field by field.
 * - loadLegacyCommon(): runs the real legacy common/player.js (and, on request, common/feedback.js
 *   with the dialog markup cut from index.html) in an isolated happy-dom Window that shares
 *   the host's Date (so vi.setSystemTime drives both), with fetch, crypto and the 60 s
 *   interval under the test's control.
 * - startPortPlayer(): the port in the test's own window, started the way legacy starts at load.
 * - loadLegacyUpdateCheck(): the legacy deploy update check (inline script of index.html) in its
 *   own happy-dom Window, on the test's (fake) timers, with location.replace recorded.
 */
import fs from 'node:fs'
import path from 'node:path'
import { QueryClient } from '@tanstack/react-query'
import { Window } from 'happy-dom'
import { vi } from 'vitest'
import { API_URL } from '~/config'
import { createInitialPlayerState, playerStore, startPlayerSync } from './player'

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..')

export interface RecordedRequest {
  readonly url: string
  /** URL relative to API_URL ('' for other URLs). */
  readonly path: string
  readonly method: string
  /** Lower-cased header names. */
  readonly headers: Readonly<Record<string, string>>
  readonly body: string | null
  readonly cache: string | null
}

export interface FakeAnswer {
  readonly status?: number
  /** JSON body (default null). */
  readonly body?: unknown
  /** Raw body text instead of JSON. */
  readonly text?: string
  /** 'network' rejects like a failed fetch; 'hang' never answers (until the signal aborts). */
  readonly fail?: 'network' | 'hang'
}

export type Route = (request: RecordedRequest) => FakeAnswer | Promise<FakeAnswer>

export interface FakeFetch {
  readonly fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
  readonly requests: RecordedRequest[]
}

function headerRecord(headers: HeadersInit | undefined): Record<string, string> {
  const out: Record<string, string> = {}
  new Headers(headers).forEach((value, name) => {
    out[name.toLowerCase()] = value
  })
  return out
}

export function fakeFetch(route: Route): FakeFetch {
  const requests: RecordedRequest[] = []
  const fetch = async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const url = String(input instanceof Request ? input.url : input)
    const request: RecordedRequest = {
      url,
      path: url.startsWith(API_URL) ? url.slice(API_URL.length) : '',
      method: (init.method ?? 'GET').toUpperCase(),
      headers: headerRecord(init.headers),
      body: typeof init.body === 'string' ? init.body : null,
      cache: init.cache ?? null,
    }
    requests.push(request)
    if (init.signal?.aborted) throw init.signal.reason
    const answer = await route(request)
    if (answer.fail === 'network') throw new TypeError('Failed to fetch')
    if (answer.fail === 'hang') {
      return new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true })
      })
    }
    const text = answer.text ?? JSON.stringify(answer.body ?? null)
    return new Response(text, { status: answer.status ?? 200, headers: { 'Content-Type': 'application/json' } })
  }
  return { fetch, requests }
}

/** Routes by API path; unknown paths answer 404. */
export function apiRoutes(routes: Readonly<Record<string, Route>>): Route {
  return (request) => routes[request.path]?.(request) ?? { status: 404, body: { error: 'not found' } }
}

/** Deterministic bytes for crypto.getRandomValues. */
export function seededBytes(seed: number): (length: number) => Uint8Array {
  let state = seed >>> 0
  return (length) => {
    const bytes = new Uint8Array(length)
    for (let i = 0; i < length; i++) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0
      bytes[i] = state >>> 24
    }
    return bytes
  }
}

export interface LegacyCommonOptions {
  readonly fetch: FakeFetch['fetch']
  readonly storage?: Readonly<Record<string, string>>
  readonly randomBytes?: (length: number) => Uint8Array
  /** Also load common/feedback.js with the feedback dialog, opened from this view. Implies `header`. */
  readonly feedbackView?: 'unitboard' | 'checklist' | 'builder'
  /** Give the page index.html's `#globalHeader .gh-right`, where player.js mounts its chip (#btnGlobalPlayer). */
  readonly header?: boolean
  readonly appVersion?: string
}

export interface LegacyCommon {
  /** The happy-dom window the legacy scripts run in. */
  readonly window: any
  /** window.NexusPlayer */
  readonly player: any
  /** Toasts shown through window.showToast: [message, type, title]. */
  readonly toasts: [string, string, string | undefined][]
  /** Number of `nexus-player-change` events so far. */
  changes(): number
  /** The window's localStorage as a plain object. */
  storage(): Record<string, string>
  /** Runs the callbacks legacy passed to setInterval (the 60 s auth poll). */
  runIntervals(): void
  /** A storage event as another window's write (null key = clear()). */
  dispatchStorage(key: string | null, newValue?: string | null): void
  setHidden(hidden: boolean): void
  /** Lets pending promises and timers of the legacy code run. */
  settle(): Promise<void>
  close(): Promise<void>
}

/** happy-dom's RadioNodeList has no `value` setter, which common/feedback.js:24 uses. */
function patchRadioNodeList(win: any): void {
  const proto = win.RadioNodeList?.prototype
  const descriptor = proto && Object.getOwnPropertyDescriptor(proto, 'value')
  if (!descriptor || descriptor.set) return
  Object.defineProperty(proto, 'value', {
    configurable: true,
    get: descriptor.get,
    set(this: Iterable<{ value: string; checked: boolean }>, value: string) {
      for (const input of this) {
        if (input.value === value) {
          input.checked = true
          return
        }
      }
    },
  })
}

function feedbackMarkup(view: string): string {
  const html = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8')
  const start = html.indexOf('<dialog id="creatorInfoDialog"')
  const end = html.indexOf('</dialog>', start)
  if (start < 0 || end < 0) throw new Error('test-support: #creatorInfoDialog not found in index.html')
  const nav = `<nav><button type="button" class="gh-nav-btn" aria-current="page" data-view="${view}"></button></nav>`
  // The builder panel's own entry (index.html #traitPresetFeedbackOpen), the way in from the builder view.
  const presetTrigger = '<button type="button" id="traitPresetFeedbackOpen" hidden>건의하기</button>'
  return `${headerMarkup('<button type="button" id="btnGlobalFeedback">건의하기</button>')}${nav}${presetTrigger}${html.slice(start, end + '</dialog>'.length)}`
}

/** index.html's header, as far as player.js needs it: the chip goes before #btnGlobalFeedback in `.gh-right`. */
function headerMarkup(right = ''): string {
  return `<header id="globalHeader"><div class="gh-right">${right}</div></header>`
}

/** Lets pending promises and zero-delay timers run (a few rounds, for chained awaits). */
export async function settle(): Promise<void> {
  for (let round = 0; round < 6; round++) await new Promise((resolve) => setTimeout(resolve, 0))
}

export async function loadLegacyCommon(options: LegacyCommonOptions): Promise<LegacyCommon> {
  // A label only: nothing is served or fetched there (fetch is the test's; images are not loaded).
  const win: any = new Window({
    url: 'https://nexus.test/site/',
    settings: { enableJavaScriptEvaluation: true, suppressInsecureJavaScriptEnvironmentWarning: true },
  })
  for (const [key, value] of Object.entries(options.storage ?? {})) win.localStorage.setItem(key, value)
  // Host globals: the test's clock and abort signals (AbortSignal.any/timeout) drive legacy too.
  win.Date = Date
  win.AbortSignal = AbortSignal
  win.AbortController = AbortController
  win.fetch = options.fetch
  const randomBytes = options.randomBytes ?? seededBytes(1)
  Object.defineProperty(win, 'crypto', {
    configurable: true,
    value: {
      getRandomValues: <T extends ArrayBufferView>(array: T): T => {
        new Uint8Array(array.buffer, array.byteOffset, array.byteLength).set(randomBytes(array.byteLength))
        return array
      },
    },
  })
  const intervals: (() => void)[] = []
  win.setInterval = (callback: () => void) => intervals.push(callback)
  const toasts: [string, string, string | undefined][] = []
  win.showToast = (message: string, type = 'ok', _duration?: number, title?: string) => void toasts.push([message, type, title])
  win.APP_VERSION = options.appVersion ?? 'V4'
  let changes = 0
  win.addEventListener('nexus-player-change', () => changes++)
  let hidden = false
  Object.defineProperty(win.document, 'hidden', { configurable: true, get: () => hidden })
  Object.defineProperty(win.document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') })

  if (options.feedbackView) {
    patchRadioNodeList(win)
    win.document.body.innerHTML = feedbackMarkup(options.feedbackView)
  } else if (options.header) {
    win.document.body.innerHTML = headerMarkup()
  }
  const run = (file: string) => win.eval(fs.readFileSync(path.join(REPO_ROOT, file), 'utf8'))
  run('common/player.js')
  if (options.feedbackView) run('common/feedback.js')

  await settle()
  return {
    window: win,
    player: win.NexusPlayer,
    toasts,
    changes: () => changes,
    storage: () => {
      const out: Record<string, string> = {}
      for (let i = 0; i < win.localStorage.length; i++) {
        const key = win.localStorage.key(i)
        if (key !== null) out[key] = win.localStorage.getItem(key)
      }
      return out
    },
    runIntervals: () => {
      for (const callback of intervals) callback()
    },
    dispatchStorage: (key, newValue = null) => {
      win.dispatchEvent(new win.StorageEvent('storage', { key, newValue, storageArea: win.localStorage }))
    },
    setHidden: (next) => {
      hidden = next
      win.document.dispatchEvent(new win.Event('visibilitychange'))
    },
    settle,
    close: async () => {
      await win.happyDOM.abort()
      win.close()
    },
  }
}

/** Plain JSON copy of a value from the legacy window (other realm) for deep equality. */
export function plain<T>(value: T): T {
  return value === undefined ? value : JSON.parse(JSON.stringify(value))
}

/** The window's localStorage (the port's side) as a plain object. */
export function localStorageRecord(): Record<string, string> {
  const out: Record<string, string> = {}
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)
    if (key !== null) out[key] = localStorage.getItem(key) ?? ''
  }
  return out
}

export interface PortPlayer {
  readonly client: QueryClient
  readonly api: FakeFetch
  /** Stops startPlayerSync. */
  readonly stop: () => void
}

/**
 * The port in the test's window, started like legacy at load: `storage` written to
 * localStorage, the store re-read from it, fetch and crypto.getRandomValues scripted, a new
 * QueryClient and startPlayerSync (whose boot /auth-status check has settled on return).
 */
export async function startPortPlayer(
  route: Route,
  storage: Readonly<Record<string, string>> = {},
  randomBytes: (length: number) => Uint8Array = seededBytes(7),
): Promise<PortPlayer> {
  for (const [key, value] of Object.entries(storage)) localStorage.setItem(key, value)
  playerStore.setState(() => createInitialPlayerState())
  const api = fakeFetch(route)
  vi.stubGlobal('fetch', api.fetch)
  vi.spyOn(crypto, 'getRandomValues').mockImplementation(((array: Uint8Array) => {
    array.set(randomBytes(array.length))
    return array
  }) as typeof crypto.getRandomValues)
  const client = new QueryClient()
  const stop = startPlayerSync(client)
  await settle()
  return { client, api, stop }
}

export interface LegacyUpdateCheck {
  readonly window: any
  /** URLs passed to location.replace (the reloads). */
  readonly replaced: string[]
  /** showToast calls (the update notices), in order. */
  readonly toasts: LegacyToastCall[]
  setHidden(hidden: boolean): void
  close(): Promise<void>
}

export interface LegacyToastCall {
  readonly message: string
  readonly type: string
  readonly durationMs: number
  readonly title: string
  readonly action: { readonly label: string; readonly run: () => void } | null
}

export interface LegacyUpdateCheckOptions {
  /** The page URL (the reload goes to this URL plus `fresh`). */
  readonly url: string
  /** history.state of the page when the script runs. */
  readonly historyState?: unknown
  readonly fetch: FakeFetch['fetch']
  /** window.APP_VERSION and window.APP_BUILD of the page: the current build is `${appVersion}-${appBuild}`. */
  readonly appVersion: string
  readonly appBuild: string
  /** Make sessionStorage throw, as when storage access is blocked. */
  readonly blockSessionStorage?: boolean
}

/** The update check part of index.html's first inline script (nexusCleanUpdateParams to the end of the script). */
function legacyUpdateScript(): string {
  const html = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8')
  const start = html.indexOf('window.nexusCleanUpdateParams = function(){')
  const interval = html.indexOf('setInterval(window.nexusCheckIndexUpdate, 180000);', start)
  const end = html.indexOf('</script>', interval)
  if (start < 0 || interval < 0 || end < 0) throw new Error('test-support: the update check script was not found in index.html')
  return html.slice(start, end)
}

/**
 * Runs the legacy update check in a happy-dom Window: the URL cleanup at load, then the checks
 * at +1.2 s, every 180 s, on focus and on visibilitychange. Its timers are the test's, so
 * vi.useFakeTimers() drives it; nothing is fetched except through `fetch`.
 */
export function loadLegacyUpdateCheck(options: LegacyUpdateCheckOptions): LegacyUpdateCheck {
  const win: any = new Window({
    url: options.url,
    settings: { enableJavaScriptEvaluation: true, suppressInsecureJavaScriptEnvironmentWarning: true },
  })
  if (options.historyState !== undefined) win.history.replaceState(options.historyState, '', options.url)
  win.Date = Date
  win.fetch = options.fetch
  // Looked up on each call, so the fake timers installed by the test are used.
  win.setTimeout = (callback: () => void, delay?: number) => setTimeout(callback, delay)
  win.clearTimeout = (id: ReturnType<typeof setTimeout>) => clearTimeout(id)
  win.setInterval = (callback: () => void, delay?: number) => setInterval(callback, delay)
  win.clearInterval = (id: ReturnType<typeof setInterval>) => clearInterval(id)
  win.APP_VERSION = options.appVersion
  win.APP_BUILD = options.appBuild
  const toasts: LegacyToastCall[] = []
  win.showToast = (message: string, type: string, durationMs: number, title: string, action?: LegacyToastCall['action']) =>
    void toasts.push({ message, type, durationMs, title, action: action ?? null })
  if (options.blockSessionStorage) {
    Object.defineProperty(win, 'sessionStorage', {
      configurable: true,
      get: () => {
        throw new win.DOMException('The operation is insecure.', 'SecurityError')
      },
    })
  }
  const replaced: string[] = []
  Object.defineProperty(win.location, 'replace', { configurable: true, value: (url: string | URL) => void replaced.push(String(url)) })
  let hidden = false
  Object.defineProperty(win.document, 'hidden', { configurable: true, get: () => hidden })
  Object.defineProperty(win.document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') })
  win.eval(legacyUpdateScript())
  return {
    window: win,
    replaced,
    toasts,
    setHidden: (next) => {
      hidden = next
      win.document.dispatchEvent(new win.Event('visibilitychange'))
    },
    close: async () => {
      await win.happyDOM.abort()
      win.close()
    },
  }
}
