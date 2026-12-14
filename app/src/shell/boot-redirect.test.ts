import { describe, expect, it } from 'vitest'
import { legacyWindowMode, resolveBootRedirect, type BootRedirectOptions } from './boot-redirect'

const options: BootRedirectOptions = { appBase: '/site/next/', legacyBase: '/site/', lastMainView: 'unitboard' }
const resolve = (href: string, lastMainView: BootRedirectOptions['lastMainView'] = 'unitboard') =>
  resolveBootRedirect(new URL(href, 'https://example.test'), { ...options, lastMainView })

describe('legacyWindowMode', () => {
  it('follows legacy priority: all, build, then dpsWindow', () => {
    expect(legacyWindowMode(new URLSearchParams('nexusStandalone=all&dpsWindow=board'))).toBe('combined')
    expect(legacyWindowMode(new URLSearchParams('nexusStandalone=build&dpsWindow=board'))).toBe('nexus')
    expect(legacyWindowMode(new URLSearchParams('dpsWindow=utility'))).toBe('builder')
    expect(legacyWindowMode(new URLSearchParams('dpsWindow=other'))).toBeNull()
    expect(legacyWindowMode(new URLSearchParams(''))).toBeNull()
  })
})

describe('resolveBootRedirect', () => {
  it('sends legacy-only windows to the legacy page with the same query', () => {
    expect(resolve('/site/next/checklist?dpsWindow=board#x')).toEqual({ kind: 'legacy', href: '/site/?dpsWindow=board#x' })
    expect(resolve('/site/next/?nexusStandalone=all')).toEqual({ kind: 'legacy', href: '/site/?nexusStandalone=all' })
  })

  it('maps ?nexusStandalone=build to the materials pop-out, keeping other parameters', () => {
    expect(resolve('/site/next/?nexusStandalone=build')).toEqual({ kind: 'app', path: '/site/next/popout/materials' })
    expect(resolve('/site/next/?nexusStandalone=build&lang=en')).toEqual({ kind: 'app', path: '/site/next/popout/materials?lang=en' })
  })

  it('opens the builder on the app root when it was the last main view', () => {
    expect(resolve('/site/next/', 'builder')).toEqual({ kind: 'app', path: '/site/next/builder' })
    expect(resolve('/site/next', 'builder')).toEqual({ kind: 'app', path: '/site/next/builder' })
    expect(resolve('/site/next/?a=1', 'builder')).toEqual({ kind: 'app', path: '/site/next/builder?a=1' })
    // Only the root: an explicit view stays.
    expect(resolve('/site/next/checklist', 'builder')).toBeNull()
    expect(resolve('/site/next/', 'unitboard')).toBeNull()
  })
})
