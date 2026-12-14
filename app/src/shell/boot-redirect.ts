/**
 * Where a URL that reaches the app at boot must go before the router reads it.
 *
 * - Legacy window modes (index.html §04 NEXUS_WINDOW_MODE) arriving at the app:
 *   `?nexusStandalone=build` is the app's /popout/materials; `?nexusStandalone=all` (combined)
 *   and `?dpsWindow=board|utility|both` (builder windows) stay legacy pages, so they go to the
 *   legacy site with the same query. The priority is legacy's: all, then build, then dpsWindow.
 * - Legacy setupInitialView (nexus/app.js): `?view=unitboard|checklist|builder` (the install
 *   shortcuts of asset/brand/site.webmanifest) opens that view and is removed from the address.
 *   Otherwise a main window opened on the unit board shows the builder when `nexusLastMainView`
 *   is exactly 'builder'.
 *
 * Both rewrite the address with history replace, as the boot is not a navigation the user made.
 */
import { APP_BASE, LEGACY_BASE } from '~/config'
import { parseLastMainView, type LastMainView } from '~/state/prefs'
import { readStorage, STORAGE_KEYS } from '~/state/storage'

export type BootRedirect = { readonly kind: 'app'; readonly path: string } | { readonly kind: 'legacy'; readonly href: string }

export interface BootRedirectOptions {
  /** With trailing slash, e.g. '/site/next/'. */
  readonly appBase: string
  /** With trailing slash, e.g. '/site/'. */
  readonly legacyBase: string
  readonly lastMainView: LastMainView
}

const BUILDER_WINDOW_VIEWS = ['board', 'utility', 'both']

/** The app path (after the base) of each `?view=` value. */
const VIEW_PATHS: Readonly<Record<string, string>> = { unitboard: '', checklist: 'checklist', builder: 'builder' }

/** One of the main window's routes: /, /checklist or /builder. */
function isMainPath(pathname: string, appBase: string): boolean {
  return isAppRoot(pathname, appBase) || Object.values(VIEW_PATHS).some((view) => view && (pathname === `${appBase}${view}` || pathname === `${appBase}${view}.html`))
}

/** The legacy window mode a query selects (index.html:47–51), or null for the main window. */
export function legacyWindowMode(params: URLSearchParams): 'combined' | 'nexus' | 'builder' | null {
  const standalone = params.get('nexusStandalone')
  if (standalone === 'all') return 'combined'
  if (standalone === 'build') return 'nexus'
  return BUILDER_WINDOW_VIEWS.includes(params.get('dpsWindow') ?? '') ? 'builder' : null
}

function isAppRoot(pathname: string, appBase: string): boolean {
  return pathname === appBase || pathname === appBase.replace(/\/$/, '') || pathname === `${appBase}index.html`
}

/** The redirect for `url` at boot, or null to stay. Pure. */
export function resolveBootRedirect(url: URL, options: BootRedirectOptions): BootRedirect | null {
  const mode = legacyWindowMode(url.searchParams)
  if (mode === 'combined' || mode === 'builder') return { kind: 'legacy', href: `${options.legacyBase}${url.search}${url.hash}` }
  if (mode === 'nexus') {
    const params = new URLSearchParams(url.search)
    params.delete('nexusStandalone')
    params.delete('dpsWindow')
    const query = params.toString()
    return { kind: 'app', path: `${options.appBase}popout/materials${query ? `?${query}` : ''}${url.hash}` }
  }
  const requested = url.searchParams.get('view')
  if (mode === null && requested !== null && Object.hasOwn(VIEW_PATHS, requested) && isMainPath(url.pathname, options.appBase)) {
    const params = new URLSearchParams(url.search)
    params.delete('view')
    const query = params.toString()
    return { kind: 'app', path: `${options.appBase}${VIEW_PATHS[requested]}${query ? `?${query}` : ''}${url.hash}` }
  }
  if (isAppRoot(url.pathname, options.appBase) && options.lastMainView === 'builder') {
    return { kind: 'app', path: `${options.appBase}builder${url.search}${url.hash}` }
  }
  return null
}

let leaving = false

/** True once the page is being replaced by a legacy page: the app must not boot any further. */
export function isLeavingApp(): boolean {
  return leaving
}

/**
 * Applies the boot redirect to the current window. Call once on the client, before the router
 * is created (it then reads the rewritten address).
 */
export function applyBootRedirect(): BootRedirect | null {
  if (typeof window === 'undefined') return null
  const target = resolveBootRedirect(new URL(window.location.href), {
    appBase: APP_BASE,
    legacyBase: LEGACY_BASE,
    lastMainView: parseLastMainView(readStorage(STORAGE_KEYS.lastMainView)),
  })
  if (!target) return null
  if (target.kind === 'legacy') {
    leaving = true
    window.location.replace(target.href)
  } else {
    // Keep the history state: the router keeps its entry key there.
    window.history.replaceState(window.history.state, '', target.path)
  }
  return target
}
