/**
 * The pop-out windows of #independentWindowMenu (nexus/app.js:1821–1897), with legacy's window
 * names, sizes, reuse rules and blocked-popup toasts:
 *
 * | view    | opens                                         | name                         | size    |
 * |---------|-----------------------------------------------|------------------------------|---------|
 * | nexus   | the app's /popout/materials                   | nexusBuildStandalone         | 420×540 |
 * | board   | legacy ?dpsWindow=board                       | _blank                       | 620×690 |
 * | utility | legacy ?dpsWindow=utility                     | _blank                       | 480×690 |
 * | both    | legacy ?dpsWindow=both                        | nexusBuilderBothStandalone   | 820×740 |
 * | all     | legacy ?nexusStandalone=all&dpsWindow=both    | nexusCombinedStandalone      | 820×740 |
 *
 * nexus, both and all focus their open window instead of opening another. Builder windows boot
 * from the builder's saved state, so the builder saves first (prepareBuilder, synchronously in
 * the same click, legacy NEXUS_PREPARE_BUILDER_WINDOW).
 */
import { appUrl, legacyUrl } from '~/config'
import type { ShellMessageKey } from './messages'

export const WINDOW_VIEWS = ['nexus', 'board', 'utility', 'both', 'all'] as const
export type WindowView = (typeof WINDOW_VIEWS)[number]

export interface WindowSpec {
  /** Path and query, resolved against the page URL. */
  readonly url: string
  readonly name: string
  readonly width: number
  readonly height: number
}

export function windowSpec(view: WindowView): WindowSpec {
  switch (view) {
    case 'nexus':
      return { url: appUrl('popout/materials'), name: 'nexusBuildStandalone', width: 420, height: 540 }
    case 'all':
      return { url: legacyUrl('?nexusStandalone=all&dpsWindow=both'), name: 'nexusCombinedStandalone', width: 820, height: 740 }
    case 'both':
      return { url: legacyUrl('?dpsWindow=both'), name: 'nexusBuilderBothStandalone', width: 820, height: 740 }
    case 'utility':
      return { url: legacyUrl('?dpsWindow=utility'), name: '_blank', width: 480, height: 690 }
    case 'board':
      return { url: legacyUrl('?dpsWindow=board'), name: '_blank', width: 620, height: 690 }
  }
}

export function windowFeatures(spec: WindowSpec): string {
  return `popup=yes,width=${spec.width},height=${spec.height},resizable=yes,scrollbars=yes`
}

export interface WindowLauncherDeps {
  open(url: string, name: string, features: string): Window | null
  /** Absolute URL for window.open (legacy passed URL.href). */
  resolve(url: string): string
  prepareBuilder(): void
  toast(key: ShellMessageKey): void
  /** The materials window opened (legacy updateBuildWindowButton: #btnBuildStandalone.is-active). */
  nexusOpened(): void
}

export interface WindowLauncher {
  open(view: WindowView): void
}

export function createWindowLauncher(deps: WindowLauncherDeps): WindowLauncher {
  let nexusWindow: Window | null = null
  let bothWindow: Window | null = null
  let combinedWindow: Window | null = null
  const openSpec = (view: WindowView) => {
    const spec = windowSpec(view)
    return deps.open(deps.resolve(spec.url), spec.name, windowFeatures(spec))
  }

  return {
    open(view) {
      if (view === 'nexus') {
        if (nexusWindow && !nexusWindow.closed) {
          nexusWindow.focus()
          return
        }
        nexusWindow = openSpec(view)
        if (!nexusWindow) {
          deps.toast('popupBlocked')
          return
        }
        deps.nexusOpened()
        nexusWindow.focus()
        return
      }
      if (view === 'all') {
        if (combinedWindow && !combinedWindow.closed) {
          combinedWindow.focus()
          return
        }
        deps.prepareBuilder()
        const win = openSpec(view)
        if (!win) {
          deps.toast('popupBlockedCombined')
          return
        }
        combinedWindow = win
        win.focus()
        return
      }
      if (view === 'both' && bothWindow && !bothWindow.closed) {
        bothWindow.focus()
        return
      }
      deps.prepareBuilder()
      const win = openSpec(view)
      if (!win) {
        deps.toast('popupBlockedBuilder')
        return
      }
      if (view === 'both') bothWindow = win
      win.focus()
    },
  }
}

export function isWindowView(value: string | undefined): value is WindowView {
  return (WINDOW_VIEWS as readonly string[]).includes(value ?? '')
}
