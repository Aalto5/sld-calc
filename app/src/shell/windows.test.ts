/**
 * The pop-out launcher keeps legacy's window names, sizes, reuse rules, builder save and
 * blocked-popup toasts (nexus/app.js:1821–1897).
 */
import { describe, expect, it, vi } from 'vitest'
import { appUrl, legacyUrl } from '~/config'
import { createWindowLauncher, isWindowView, windowFeatures, windowSpec } from './windows'

function fakeWindow() {
  return { closed: false, focus: vi.fn() } as unknown as Window & { closed: boolean; focus: ReturnType<typeof vi.fn> }
}

function setup(result: () => Window | null = fakeWindow) {
  const calls: string[] = []
  const deps = {
    open: vi.fn((url: string, name: string, features: string) => {
      calls.push(`open ${url} ${name} ${features}`)
      return result()
    }),
    resolve: (url: string) => `https://example.test${url}`,
    prepareBuilder: vi.fn(() => calls.push('prepare')),
    toast: vi.fn((key: string) => calls.push(`toast ${key}`)),
    nexusOpened: vi.fn(() => calls.push('nexusOpened')),
  }
  return { calls, deps, launcher: createWindowLauncher(deps) }
}

describe('windowSpec', () => {
  it('matches legacy names and sizes', () => {
    expect(windowSpec('nexus')).toEqual({ url: appUrl('popout/materials'), name: 'nexusBuildStandalone', width: 420, height: 540 })
    expect(windowSpec('board')).toEqual({ url: legacyUrl('?dpsWindow=board'), name: '_blank', width: 620, height: 690 })
    expect(windowSpec('utility')).toEqual({ url: legacyUrl('?dpsWindow=utility'), name: '_blank', width: 480, height: 690 })
    expect(windowSpec('both')).toEqual({ url: legacyUrl('?dpsWindow=both'), name: 'nexusBuilderBothStandalone', width: 820, height: 740 })
    expect(windowSpec('all')).toEqual({ url: legacyUrl('?nexusStandalone=all&dpsWindow=both'), name: 'nexusCombinedStandalone', width: 820, height: 740 })
    expect(windowFeatures(windowSpec('nexus'))).toBe('popup=yes,width=420,height=540,resizable=yes,scrollbars=yes')
  })

  it('recognises menu entries', () => {
    expect(isWindowView('board')).toBe(true)
    expect(isWindowView('build')).toBe(false)
    expect(isWindowView(undefined)).toBe(false)
  })
})

describe('createWindowLauncher', () => {
  it('saves the builder before opening a builder window, every time', () => {
    const { calls, launcher } = setup()
    launcher.open('board')
    launcher.open('board')
    expect(calls).toEqual([
      'prepare',
      `open https://example.test${legacyUrl('?dpsWindow=board')} _blank popup=yes,width=620,height=690,resizable=yes,scrollbars=yes`,
      'prepare',
      `open https://example.test${legacyUrl('?dpsWindow=board')} _blank popup=yes,width=620,height=690,resizable=yes,scrollbars=yes`,
    ])
  })

  it('focuses the open materials, both and combined windows instead of opening again', () => {
    const { deps, launcher } = setup()
    for (const view of ['nexus', 'both', 'all'] as const) {
      launcher.open(view)
      launcher.open(view)
    }
    expect(deps.open).toHaveBeenCalledTimes(3)
    expect(deps.nexusOpened).toHaveBeenCalledTimes(1)
    // The materials window is not a builder window.
    expect(deps.prepareBuilder).toHaveBeenCalledTimes(2)
  })

  it('opens a new window once the previous one was closed', () => {
    const opened: Array<Window & { closed: boolean }> = []
    const { deps, launcher } = setup(() => {
      const win = fakeWindow()
      opened.push(win)
      return win
    })
    launcher.open('both')
    opened[0]!.closed = true
    launcher.open('both')
    expect(deps.open).toHaveBeenCalledTimes(2)
  })

  it('shows the blocked-popup toast of each kind', () => {
    const { calls, launcher } = setup(() => null)
    launcher.open('nexus')
    launcher.open('all')
    launcher.open('utility')
    expect(calls.filter((call) => !call.startsWith('open'))).toEqual(['toast popupBlocked', 'prepare', 'toast popupBlockedCombined', 'prepare', 'toast popupBlockedBuilder'])
  })
})
