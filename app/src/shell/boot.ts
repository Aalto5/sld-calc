/**
 * Boot state of the app window: a port of the legacy boot loader's nexus area (index.html §06,
 * nexusStartBoot / nexusMarkAppReady / nexusShowBootError).
 *
 * <html> carries `nexus-booting` from the first paint (routes/__root.tsx) and #nexusBootScreen
 * covers the page. AppRoot calls `complete(true)` once the panels are mounted; then, like
 * legacy settle(), the controller waits for the page load event, the fonts, the visible eager
 * images outside the builder and the stylesheets, plus two animation frames, before it removes
 * `nexus-booting`, hides the boot screen (aria-hidden) and sets the e2e contract
 * html[data-app-ready="1"].
 *
 * Errors carry the legacy codes. While booting, only the highest-priority one is kept
 * (E1002 > E1004 > E1003 > E1005 > E1001 > S1001); resource failures (E1002, E1004) are turned
 * into S1001 when the page itself cannot be fetched (legacy nexusDiagnoseServiceFailure). An
 * error shows "실행 오류 · CODE" / "연결 오류 · S1001" with the copy button and adds
 * `nexus-boot-error`.
 */
import { createStore, type Store } from '@tanstack/react-store'
import { ANDROID_APP } from '~/config'

export const BOOT_ERROR_CODES = ['E1001', 'E1002', 'E1003', 'E1004', 'E1005', 'S1001'] as const
export type BootErrorCode = (typeof BOOT_ERROR_CODES)[number]

/** Resource failures precede dependent initialization errors (index.html:175). */
export const BOOT_ERROR_PRIORITY: Readonly<Record<string, number>> = { E1002: 0, E1004: 1, E1003: 2, E1005: 3, E1001: 4, S1001: 5 }

export interface BootState {
  readonly phase: 'booting' | 'ready' | 'error'
  /** The error code shown, once phase is 'error'. */
  readonly code: string | null
}

/** The <html> element as the controller uses it. */
export interface BootRoot {
  readonly classList: { add(...tokens: string[]): void; remove(...tokens: string[]): void }
  readonly dataset: Record<string, string | undefined>
}

export interface BootControllerOptions {
  readonly root: BootRoot | null
  /** Legacy waitForResources: resolves when the page may be shown, rejects on a failed resource. */
  readonly waitForResources: () => Promise<void>
  /** Legacy nexusDiagnoseServiceFailure: calls back with S1001 when the page cannot be fetched. */
  readonly diagnose: (fallback: string, done: (code: string) => void) => void
  /** Legacy console.error('[NEXUS nexus CODE]', error). */
  readonly log?: (code: string, error: unknown) => void
}

export interface BootController {
  readonly store: Store<BootState>
  /** Legacy report(): records an error; shown once the boot settles. */
  report(code: string, error: unknown, resource?: boolean): void
  /**
   * The app finished starting (legacy nexusStartBoot finish()). `ready` false means it could
   * not start; without a reported error that is E1003.
   */
  complete(ready: boolean): void
  /** True before the boot screen was released or failed (legacy !state.ready && !state.failed). */
  isBooting(): boolean
}

/** Legacy codes N100x/B100x were renamed to E100x (index.html:230). */
export function normalizeBootCode(code: string): string {
  return code.replace(/^[NB](?=100[1-5]$)/, 'E')
}

export function createBootController(options: BootControllerOptions): BootController {
  const store = createStore<BootState>({ phase: 'booting', code: null })
  let loading = true
  let ready = false
  let failed = false
  let resolving = false
  let releasing = false
  let pending: { code: string; error: unknown; resource: boolean } | null = null

  const show = (code: string): void => {
    if (failed) return
    failed = true
    options.root?.classList.add('nexus-booting', 'nexus-boot-error')
    if (options.root) delete options.root.dataset.appReady
    store.setState(() => ({ phase: 'error', code }))
  }

  const settle = (): void => {
    if (loading || failed || resolving) return
    if (pending) {
      const { code, resource } = pending
      resolving = true
      if (resource) options.diagnose(code, show)
      else show(code)
      return
    }
    if (!ready || releasing) return
    releasing = true
    options.waitForResources().then(
      () => {
        if (pending || failed) return
        options.root?.classList.remove('nexus-booting', 'nexus-boot-error')
        if (options.root) options.root.dataset.appReady = '1'
        store.setState(() => ({ phase: 'ready', code: null }))
      },
      (error: unknown) => report('E1004', error, true),
    )
  }

  const report = (rawCode: string, error: unknown, resource = false): void => {
    if (failed) return
    const code = normalizeBootCode(rawCode)
    options.log?.(code, error)
    if (!pending || (BOOT_ERROR_PRIORITY[code] ?? 99) < (BOOT_ERROR_PRIORITY[pending.code] ?? 99)) pending = { code, error, resource }
    settle()
  }

  return {
    store,
    report,
    complete(started) {
      if (!loading) return
      if (started) ready = true
      else if (!pending) report('E1003', new Error('required initialization function did not complete'))
      loading = false
      settle()
    },
    isBooting: () => !failed && store.get().phase === 'booting',
  }
}

/* ── Browser parts ── */

function nextFrames(win: Window): Promise<void> {
  return new Promise((resolve) => win.requestAnimationFrame(() => win.requestAnimationFrame(() => resolve())))
}

function waitForImage(img: HTMLImageElement): Promise<void> {
  const fail = () => new Error(`required image failed: ${img.currentSrc || img.src}`)
  if (img.complete) {
    return Promise.resolve().then(() => {
      if (!img.naturalWidth) throw fail()
    })
  }
  return new Promise((resolve, reject) => {
    img.addEventListener('load', () => resolve(), { once: true })
    img.addEventListener('error', () => reject(fail()), { once: true })
  })
}

/**
 * Legacy waitForResources for the nexus area: page load, fonts, the eager images that are
 * shown (not in a [hidden] subtree, not in the builder pane), then two frames. The legacy
 * stylesheet check (4 boot styles) becomes: every enabled stylesheet link has loaded.
 */
export async function waitForPageResources(doc: Document = document, win: Window = window): Promise<void> {
  const pageReady = doc.readyState === 'complete' ? Promise.resolve() : new Promise<void>((resolve) => win.addEventListener('load', () => resolve(), { once: true }))
  const images = Array.from(doc.images).filter(
    (img) => img.src && img.loading !== 'lazy' && !img.closest('[hidden]') && !img.closest('#buildDirectPane'),
  )
  await Promise.all([pageReady, doc.fonts?.ready, Promise.all(images.map(waitForImage))])
  const failedStyles = Array.from(doc.querySelectorAll<HTMLLinkElement>('link[rel~="stylesheet"]')).filter((link) => !link.disabled && !link.sheet)
  if (failedStyles.length) throw new Error(failedStyles.map((link) => `${link.href} load failed`).join('\n'))
  await nextFrames(win)
}

let serviceProbe: Promise<boolean> | null = null

/** Legacy nexusDiagnoseServiceFailure (index.html:73–92): probes the page itself, 3.5 s. */
export function diagnoseServiceFailure(fallback: string, done: (code: string) => void): void {
  if (!/^https?:$/.test(window.location.protocol) || typeof fetch !== 'function' || ANDROID_APP) {
    done(fallback)
    return
  }
  if (!serviceProbe) {
    const url = new URL(window.location.href)
    url.searchParams.set('__nexus_service_check', String(Date.now()))
    const controller = typeof AbortController === 'function' ? new AbortController() : null
    const timeout = controller ? setTimeout(() => controller.abort(), 3500) : null
    serviceProbe = fetch(url.href, { cache: 'no-store', signal: controller?.signal })
      .then(
        (response) => !response.ok,
        () => true,
      )
      .finally(() => {
        if (timeout !== null) clearTimeout(timeout)
      })
  }
  serviceProbe.then(
    (unavailable) => done(unavailable ? 'S1001' : fallback),
    () => done('S1001'),
  )
}

let appBoot: BootController | null = null

/** The boot controller of this window. */
export function getBoot(): BootController {
  if (!appBoot) {
    const browser = typeof document !== 'undefined'
    appBoot = createBootController({
      root: browser ? document.documentElement : null,
      waitForResources: () => (browser ? waitForPageResources() : Promise.resolve()),
      diagnose: diagnoseServiceFailure,
      log: (code, error) => console.error(`[NEXUS nexus ${code}]`, error),
    })
    if (browser) watchBootErrors(appBoot)
  }
  return appBoot
}

/** The legacy capture listener (index.html:298–306): uncaught errors before the app is shown are E1001. */
function watchBootErrors(boot: BootController): void {
  window.addEventListener(
    'error',
    (event) => {
      if (event.error && boot.isBooting()) boot.report('E1001', event.error)
    },
    true,
  )
  // A code chunk that cannot be loaded is legacy's script load failure.
  window.addEventListener('vite:preloadError', (event) => {
    if (boot.isBooting()) boot.report('E1002', (event as Event & { payload?: unknown }).payload ?? event, true)
  })
}

/** Text of the boot screen's error line: legacy used 연결 오류 for S1001 only. */
export function bootErrorKind(code: string): 'connection' | 'run' {
  return code === 'S1001' ? 'connection' : 'run'
}
