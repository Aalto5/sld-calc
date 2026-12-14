/**
 * Navigation to either app, waiting for its ready signal, and page error collection.
 *
 *   legacy   window.__nexusAppReady === true and no html.nexus-booting; when the builder is
 *            part of the window (builder view, ?dpsWindow=…, ?nexusEmbed=builder) also
 *            __dpsAppReady, __dpsResponsiveLayoutReady and no #buildDirectPane.dps-booting
 *   new app  html[data-app-ready="1"]
 *
 * Then both wait for document.fonts.ready and two animation frames.
 */
import { expect, type Frame, type Page } from '@playwright/test'

/** URL base of the legacy site and of the new app on the test server (preview layout). */
export const LEGACY_BASE = process.env.E2E_LEGACY_BASE ?? '/site/'
export const APP_BASE = process.env.E2E_APP_BASE ?? '/site/next/'

/** The new app's static routes (scripts/static-routes.mjs). */
export const APP_ROUTES = ['/', '/checklist', '/builder', '/popout/materials'] as const
export type AppRoute = (typeof APP_ROUTES)[number]

export type QueryInput = string | URLSearchParams | Readonly<Record<string, string | number | boolean | null | undefined>>

function queryString(query: QueryInput | undefined): string {
  if (query === undefined) return ''
  if (typeof query === 'string') return query.replace(/^\?/, '')
  if (query instanceof URLSearchParams) return query.toString()
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== null) params.set(key, String(value))
  return params.toString()
}

function withQuery(path: string, query: QueryInput | undefined): string {
  const qs = queryString(query)
  if (!qs) return path
  return `${path}${path.includes('?') ? '&' : '?'}${qs}`
}

/** '/site/' or '/site/?dpsWindow=board'. */
export function legacyUrl(query?: QueryInput): string {
  return withQuery(LEGACY_BASE, query)
}

/** '/' → '/site/next/', '/checklist' → '/site/next/checklist'. A query in `route` is kept. */
export function appUrl(route: string = '/', query?: QueryInput): string {
  return withQuery(APP_BASE + route.replace(/^\//, ''), query)
}

/* ── Errors ── */

export interface TrackErrorsOptions {
  /** Messages to ignore (substring or pattern). */
  ignore?: readonly (string | RegExp)[]
  /** Also record console warnings. Default false. */
  warnings?: boolean
  /** A shared list that also receives every entry (the fixtures collect a context's pages). */
  sink?: string[]
  /** Prefix for entries in `sink` (e.g. 'legacy'). */
  label?: string
}

interface ErrorTracker {
  log: string[]
  push(entry: string): void
}

const trackers = new WeakMap<Page, ErrorTracker>()

function matches(message: string, patterns: readonly (string | RegExp)[] | undefined): boolean {
  return !!patterns?.some((pattern) => (typeof pattern === 'string' ? message.includes(pattern) : pattern.test(message)))
}

/**
 * Starts collecting uncaught page errors, console.error messages (all frames), and crashes.
 * Idempotent: a second call returns the same array. Call before the first navigation.
 */
export function trackErrors(page: Page, options: TrackErrorsOptions = {}): string[] {
  const existing = trackers.get(page)
  if (existing) return existing.log
  const log: string[] = []
  const push = (entry: string) => {
    if (matches(entry, options.ignore)) return
    log.push(entry)
    options.sink?.push(options.label ? `[${options.label}] ${entry}` : entry)
  }
  trackers.set(page, { log, push })
  page.on('pageerror', (error) => push(`pageerror: ${error.stack ?? error.message}`))
  page.on('console', (message) => {
    const type = message.type()
    if (type !== 'error' && !(options.warnings && type === 'warning')) return
    const { url, lineNumber } = message.location()
    push(`console.${type}: ${message.text()}${url ? ` (${url}:${lineNumber})` : ''}`)
  })
  page.on('crash', () => push('crash: the page crashed'))
  return log
}

/** The errors collected for `page` so far (starts tracking if needed). */
export function pageErrors(page: Page): string[] {
  return trackErrors(page)
}

/** Records an error for `page` from test code (e.g. an unexpected network request). */
export function reportPageError(page: Page, message: string): void {
  trackErrors(page)
  // Same path as page events, so ignore rules and sinks apply.
  trackers.get(page)?.push(message)
}

export function expectNoPageErrors(page: Page, label = page.url()): void {
  expect(pageErrors(page), `page errors in ${label}`).toEqual([])
}

/* ── Ready signals ── */

export interface ReadyOptions {
  timeout?: number
  /** Wait for fonts and two animation frames after the ready signal. Default true. */
  settle?: boolean
}

export type LegacyReady = 'auto' | 'nexus' | 'builder' | 'both'

export interface LegacyReadyOptions extends ReadyOptions {
  /**
   * Which legacy engine must be ready. 'auto' (default) follows the window mode: nexus for the
   * main and nexus windows, builder for ?dpsWindow and ?nexusEmbed=builder, both for the
   * combined window and when the main window shows the builder.
   */
  ready?: LegacyReady
}

/** document.fonts.ready, then two animation frames. */
export async function settle(target: Page | Frame): Promise<void> {
  await target.evaluate(async () => {
    await document.fonts.ready
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
  })
}

interface LegacyState {
  ready: boolean
  error: string | null
  detail: string
}

export async function waitForLegacyReady(target: Page | Frame, options: LegacyReadyOptions = {}): Promise<void> {
  const timeout = options.timeout ?? 30_000
  let state: LegacyState | null = null
  try {
    const handle = await target.waitForFunction(
      (mode: LegacyReady): LegacyState | false => {
        const w = window as unknown as Record<string, unknown>
        const html = document.documentElement
        const pane = document.getElementById('buildDirectPane')
        const bootError = (w.NEXUS_LAST_BOOT_ERROR ?? w.DPS_LAST_BOOT_ERROR) as { code?: string; error?: unknown } | undefined
        if (w.__nexusBootError === true || w.__dpsBootError === true) {
          return { ready: false, error: `legacy boot error ${bootError?.code ?? '?'}: ${String(bootError?.error ?? '')}`, detail: html.className }
        }
        const windowMode = String(w.NEXUS_WINDOW_MODE ?? '')
        if (!windowMode) return false
        const embed = !!w.NEXUS_EMBED_MODE
        let needNexus: boolean
        let needBuilder: boolean
        if (mode === 'auto') {
          needNexus = windowMode !== 'builder' && !embed
          needBuilder = windowMode === 'builder' || windowMode === 'combined' || embed || html.classList.contains('nexus-builder-active')
        } else {
          needNexus = mode !== 'builder'
          needBuilder = mode !== 'nexus'
        }
        const nexusOk = !needNexus || (w.__nexusAppReady === true && !html.classList.contains('nexus-booting'))
        const builderOk = !needBuilder || (w.__dpsAppReady === true && w.__dpsResponsiveLayoutReady === true && !!pane && !pane.classList.contains('dps-booting'))
        return nexusOk && builderOk ? { ready: true, error: null, detail: '' } : false
      },
      options.ready ?? 'auto',
      { timeout, polling: 50 },
    )
    state = (await handle.jsonValue()) as LegacyState
    await handle.dispose()
  } catch (error) {
    throw new Error(`legacy site at ${target.url()} did not become ready within ${timeout} ms: ${(error as Error).message}`)
  }
  if (state?.error) throw new Error(state.error)
  if (options.settle ?? true) await settle(target)
}

export async function waitForAppReady(target: Page | Frame, options: ReadyOptions = {}): Promise<void> {
  const timeout = options.timeout ?? 30_000
  try {
    await target.waitForFunction(() => document.documentElement.dataset.appReady === '1', undefined, { timeout, polling: 50 })
  } catch (error) {
    throw new Error(`new app at ${target.url()} did not set html[data-app-ready="1"] within ${timeout} ms: ${(error as Error).message}`)
  }
  // On /builder (also after the boot redirect there) the hosted legacy builder must be ready too:
  // html[data-builder-ready="1"], or html[data-builder-error] with its boot error code.
  if (new URL(target.url()).pathname === `${APP_BASE}builder`) {
    let builderError: string | null = null
    try {
      const handle = await target.waitForFunction(
        () => {
          const data = document.documentElement.dataset
          return data.builderReady === '1' ? 'ready' : (data.builderError ?? false)
        },
        undefined,
        { timeout, polling: 50 },
      )
      const state = (await handle.jsonValue()) as string
      await handle.dispose()
      if (state !== 'ready') builderError = state
    } catch (error) {
      throw new Error(`new app at ${target.url()} did not set html[data-builder-ready="1"] within ${timeout} ms: ${(error as Error).message}`)
    }
    if (builderError) throw new Error(`hosted legacy builder boot error ${builderError}`)
  }
  if (options.settle ?? true) await settle(target)
}

/** Waits for whichever app the page shows, judged by its URL. */
export async function waitForReady(page: Page, options: LegacyReadyOptions = {}): Promise<void> {
  const pathname = new URL(page.url()).pathname
  if (pathname.startsWith(APP_BASE) || `${pathname}/` === APP_BASE) await waitForAppReady(page, options)
  else await waitForLegacyReady(page, options)
}

/* ── Legacy quirks ── */

/**
 * The legacy lang bug: nexus/app.js resets `<html lang="ko">` after common/i18n.js chose
 * English, so legacy's generic `sans-serif` texts (the player chip, 건의하기, EN/KO) use the
 * Korean system font while the app, with lang="en", uses the Latin one. Undo it to compare the
 * rest.
 */
export async function undoLegacyLangBug(legacyPage: Page): Promise<void> {
  await legacyPage.evaluate(() => {
    if (document.documentElement.classList.contains('nexus-lang-en')) document.documentElement.lang = 'en'
  })
}

/* ── Navigation ── */

/**
 * Opens the legacy site (main window unless the query picks another mode) and waits until it
 * is ready. Returns the page's error log (see trackErrors), which a test can assert empty.
 */
export async function gotoLegacy(page: Page, query?: QueryInput, options: LegacyReadyOptions = {}): Promise<string[]> {
  const errors = trackErrors(page)
  await page.goto(legacyUrl(query), { timeout: options.timeout })
  await waitForLegacyReady(page, options)
  return errors
}

/** Opens a route of the new app ('/', '/checklist', '/builder', '/popout/materials') and waits until it is ready. */
export async function gotoApp(page: Page, route: string = '/', query?: QueryInput, options: ReadyOptions = {}): Promise<string[]> {
  const errors = trackErrors(page)
  await page.goto(appUrl(route, query), { timeout: options.timeout })
  await waitForAppReady(page, options)
  return errors
}

/** Reloads either app and waits for its ready signal again. */
export async function reloadAndWait(page: Page, options: LegacyReadyOptions = {}): Promise<void> {
  trackErrors(page)
  await page.reload({ timeout: options.timeout })
  await waitForReady(page, options)
}
