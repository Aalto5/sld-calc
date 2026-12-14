/**
 * The boot controller follows legacy nexusStartBoot: errors wait for the boot to settle, the
 * highest-priority code wins, resource failures are diagnosed, and success waits for resources.
 */
import { describe, expect, it, vi } from 'vitest'
import { createBootController, normalizeBootCode, type BootRoot } from './boot'

function fakeRoot(): BootRoot & { classes: Set<string> } {
  const classes = new Set(['nexus-booting'])
  return {
    classes,
    classList: {
      add: (...tokens) => tokens.forEach((token) => classes.add(token)),
      remove: (...tokens) => tokens.forEach((token) => classes.delete(token)),
    },
    dataset: {},
  }
}

function setup(resources: () => Promise<void> = () => Promise.resolve()) {
  const root = fakeRoot()
  const diagnose = vi.fn((fallback: string, done: (code: string) => void) => done(fallback))
  const log = vi.fn()
  const boot = createBootController({ root, waitForResources: resources, diagnose, log })
  return { root, diagnose, log, boot }
}

describe('createBootController', () => {
  it('releases the page once started and the resources are in', async () => {
    let finish = () => {}
    const { root, boot } = setup(() => new Promise<void>((resolve) => (finish = resolve)))
    boot.complete(true)
    expect(boot.isBooting()).toBe(true)
    expect(root.dataset.appReady).toBeUndefined()
    finish()
    await Promise.resolve()
    expect(boot.store.get()).toEqual({ phase: 'ready', code: null })
    expect(root.classes.has('nexus-booting')).toBe(false)
    expect(root.dataset.appReady).toBe('1')
    expect(boot.isBooting()).toBe(false)
  })

  it('keeps errors until the boot settles, then shows the highest-priority one', () => {
    const { root, boot, log } = setup()
    boot.report('E1001', new Error('render'))
    boot.report('E1003', new Error('init'))
    boot.report('S1001', new Error('later, lower'))
    expect(boot.store.get().phase).toBe('booting')
    boot.complete(false)
    expect(boot.store.get()).toEqual({ phase: 'error', code: 'E1003' })
    expect(root.classes.has('nexus-boot-error')).toBe(true)
    expect(root.dataset.appReady).toBeUndefined()
    expect(log).toHaveBeenCalledTimes(3)
    // Nothing changes the shown error.
    boot.report('E1002', new Error('too late'))
    expect(boot.store.get().code).toBe('E1003')
  })

  it('reports E1003 when the app could not start without an error', () => {
    const { boot } = setup()
    boot.complete(false)
    expect(boot.store.get()).toEqual({ phase: 'error', code: 'E1003' })
  })

  it('turns a failed resource wait into E1004 after the diagnosis', async () => {
    const { boot, diagnose } = setup(() => Promise.reject(new Error('required image failed')))
    boot.complete(true)
    await Promise.resolve()
    await Promise.resolve()
    expect(diagnose).toHaveBeenCalledWith('E1004', expect.any(Function))
    expect(boot.store.get()).toEqual({ phase: 'error', code: 'E1004' })
  })

  it('shows the code the diagnosis picks (S1001 when the page cannot be fetched)', () => {
    const root = fakeRoot()
    const boot = createBootController({ root, waitForResources: () => Promise.resolve(), diagnose: (_fallback, done) => done('S1001') })
    boot.report('E1002', new Error('chunk'), true)
    boot.complete(true)
    expect(boot.store.get()).toEqual({ phase: 'error', code: 'S1001' })
  })

  it('an error reported while waiting for resources wins over the release', async () => {
    let finish = () => {}
    const { boot } = setup(() => new Promise<void>((resolve) => (finish = resolve)))
    boot.complete(true)
    boot.report('E1001', new Error('late render error'))
    finish()
    await Promise.resolve()
    expect(boot.store.get().phase).not.toBe('ready')
  })
})

describe('normalizeBootCode', () => {
  it('renames legacy N/B codes', () => {
    expect(normalizeBootCode('N1003')).toBe('E1003')
    expect(normalizeBootCode('B1005')).toBe('E1005')
    expect(normalizeBootCode('S1001')).toBe('S1001')
    expect(normalizeBootCode('N1009')).toBe('N1009')
  })
})
