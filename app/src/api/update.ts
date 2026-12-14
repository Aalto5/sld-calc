/**
 * Deploy update check. Legacy (index.html:93-140) polled its own page and scraped
 * `window.APP_VERSION`; the new app polls its version.json (written by scripts/build.mjs) and
 * compares `buildId` with BUILD_ID. When they differ the tab reloads once per buildId: the
 * sessionStorage guard uses the legacy key format `nexus-auto-refresh:<id>`, and the reload goes
 * to the current URL plus `fresh=<buildId>`, which misses any cached HTML. At boot the param is
 * removed again.
 *
 * Polling (legacy timing): first check 1.2 s after start, every 180 s from start (also in
 * background tabs, as legacy's setInterval), and on window focus and when the page becomes
 * visible. A check already running is shared. Off in the Android build and for file: pages.
 * In dev there is no version.json, so every check finds nothing and nothing happens.
 *
 * A lazy chunk that fails to load (Vite's `vite:preloadError`, typically the old build's files
 * gone after a deploy) triggers an immediate check with the same reload-once rule. The event
 * is not cancelled: when no newer build is found the import fails as it would without us.
 */
import { QueryObserver, queryOptions, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { z } from 'zod'
import { ANDROID_APP, appUrl, BUILD_ID } from '~/config'
import { apiKeys } from './keys'

export const UPDATE_CHECK = {
  /** First check after start (legacy setTimeout 1200). */
  delayMs: 1_200,
  /** Poll interval (legacy setInterval 180000). */
  intervalMs: 180_000,
} as const

/** sessionStorage key prefix of the reload-once guard (legacy index.html:121). */
export const UPDATE_RELOAD_KEY_PREFIX = 'nexus-auto-refresh:'

/** Removed from the URL at boot: the reload's cache-buster, and the param legacy checks used. */
export const UPDATE_URL_PARAMS = ['fresh', '__nexus_check'] as const

/** version.json as scripts/build.mjs writes it; only `buildId` is required. */
export interface DeployedVersion {
  readonly buildId: string
  readonly version?: string
  readonly layout?: string
  readonly appBase?: string
  readonly legacyBase?: string
}

const optionalText = z.string().optional().catch(undefined)
const versionSchema = z.object({
  buildId: z.string().min(1),
  version: optionalText,
  layout: optionalText,
  appBase: optionalText,
  legacyBase: optionalText,
})

/** APP_BASE + 'version.json'. */
export function versionUrl(): string {
  return appUrl('version.json')
}

/** The deployed version, or null when it cannot be read (dev server, offline, bad file). */
export async function fetchDeployedVersion(): Promise<DeployedVersion | null> {
  try {
    const response = await fetch(versionUrl(), { cache: 'no-store' })
    if (!response.ok) return null
    const parsed = versionSchema.safeParse(await response.json())
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

export function versionQueryOptions() {
  return queryOptions({
    queryKey: apiKeys.update.version(),
    queryFn: fetchDeployedVersion,
    staleTime: 0,
    retry: false,
    networkMode: 'always',
    // Focus and visibility are handled by startUpdateCheck, as legacy did (window focus too).
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
}

/** Legacy conditions: not the Android wrapper, not a file: page, fetch available. */
export function updateCheckAllowed(env: { android: boolean; protocol: string; hasFetch: boolean }): boolean {
  return !env.android && env.protocol !== 'file:' && env.hasFetch
}

export function updateCheckEnabled(): boolean {
  return (
    typeof window !== 'undefined' &&
    updateCheckAllowed({ android: ANDROID_APP, protocol: window.location.protocol, hasFetch: typeof fetch === 'function' })
  )
}

/** `fresh` as the page was loaded, captured before cleanUpdateParams() removes it. */
let bootFresh: string | null | undefined

function bootFreshParam(): string | null {
  if (bootFresh === undefined) {
    try {
      bootFresh = new URL(window.location.href).searchParams.get('fresh')
    } catch {
      bootFresh = null
    }
  }
  return bootFresh
}

/**
 * Removes `fresh` and `__nexus_check` from the address bar (legacy nexusCleanUpdateParams). The
 * history state is kept: TanStack Router stores its entry key there, and it notices the
 * replaceState. Safe to call more than once; call it early in the shell.
 */
export function cleanUpdateParams(): void {
  if (typeof window === 'undefined') return
  bootFreshParam()
  try {
    const url = new URL(window.location.href)
    let changed = false
    for (const name of UPDATE_URL_PARAMS) {
      if (!url.searchParams.has(name)) continue
      url.searchParams.delete(name)
      changed = true
    }
    if (changed) window.history.replaceState(window.history.state, document.title || '', url.pathname + url.search + url.hash)
  } catch {
    /* no history API: keep the URL */
  }
}

/**
 * Reloads to the current URL with `fresh=<buildId>`, once per tab and buildId. Returns false
 * when this tab already reloaded for that build. Without sessionStorage (legacy reloaded anyway)
 * the boot URL is the guard, so a page that is still stale after the reload does not loop.
 */
export function reloadOnce(buildId: string): boolean {
  const key = UPDATE_RELOAD_KEY_PREFIX + buildId
  try {
    if (window.sessionStorage.getItem(key) === '1') return false
    window.sessionStorage.setItem(key, '1')
  } catch {
    if (bootFreshParam() === buildId) return false
  }
  const next = new URL(window.location.href)
  next.searchParams.set('fresh', buildId)
  next.searchParams.delete('__nexus_check')
  window.location.replace(next.href)
  return true
}

/** Reloads (once) when `deployed` is another build. Returns true when it reloads. */
export function applyDeployedVersion(deployed: DeployedVersion | null | undefined): boolean {
  if (!deployed || deployed.buildId === BUILD_ID) return false
  return reloadOnce(deployed.buildId)
}

/**
 * Starts the update check with the app's QueryClient (and cleans the URL). Returns a stop
 * function. Use either this (from the shell's start code) or useUpdateCheck(), not both.
 */
export function startUpdateCheck(client: QueryClient): () => void {
  cleanUpdateParams()
  if (!updateCheckEnabled()) return () => {}
  // Never fetches by itself (enabled: false); every answer, whoever fetched it, comes through it.
  const observer = new QueryObserver(client, { ...versionQueryOptions(), enabled: false })
  const unsubscribe = observer.subscribe((result) => {
    applyDeployedVersion(result.data)
  })
  // Joins a check in flight instead of restarting it (legacy nexusUpdateCheckPending).
  const check = () => {
    void observer.refetch({ cancelRefetch: false })
  }
  const onVisibility = () => {
    if (!document.hidden) check()
  }
  // Plain timers, as legacy: the interval counts from start (not from the first check) and
  // keeps running in background tabs.
  const first = setTimeout(check, UPDATE_CHECK.delayMs)
  const poll = setInterval(check, UPDATE_CHECK.intervalMs)
  window.addEventListener('focus', check)
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('vite:preloadError', check)
  return () => {
    clearTimeout(first)
    clearInterval(poll)
    unsubscribe()
    window.removeEventListener('focus', check)
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('vite:preloadError', check)
  }
}

export interface UpdateCheckState {
  /** Latest version.json, or null before the first answer or when there is none (dev). */
  readonly deployed: DeployedVersion | null
  /** A different build is deployed (the reload may have been used up for this tab). */
  readonly updateAvailable: boolean
}

/** startUpdateCheck() for the lifetime of the calling component, plus what it found. */
export function useUpdateCheck(): UpdateCheckState {
  const client = useQueryClient()
  useEffect(() => startUpdateCheck(client), [client])
  // Observes the cache only; the polling is startUpdateCheck's.
  const { data } = useQuery({ ...versionQueryOptions(), enabled: false })
  const deployed = data ?? null
  return { deployed, updateAvailable: !!deployed && deployed.buildId !== BUILD_ID }
}
