/**
 * The host state mirrors what the embedded builder says: ready and preset messages, boot
 * errors (including a missed message or a page without the bridge), and the preset toggle.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { EMBED_BRIDGE_VERSION, EMBED_MESSAGE_SOURCE, type NexusEmbedBridge, type PresetButtonState } from './bridge-protocol'
import {
  applyEmbedMessage,
  builderHostStore,
  INITIAL_BUILDER_HOST_STATE,
  mountBuilder,
  prepareBuilderWindow,
  setBuilderFrame,
  syncFromBridge,
  toggleBuilderPresetManager,
} from './host-state'

const preset: PresetButtonState = { status: 'normal', title: '저장된 프리셋', warning: false, expanded: false }
const source = EMBED_MESSAGE_SOURCE

function fakeBridge(overrides: Partial<NexusEmbedBridge> = {}): NexusEmbedBridge {
  return {
    version: EMBED_BRIDGE_VERSION,
    isReady: () => true,
    getBootError: () => null,
    getPresetStatus: () => preset,
    togglePresetManager: () => true,
    openIfUnloaded: () => true,
    deactivate: () => true,
    prepareWindow: () => true,
    setFontScale: () => true,
    ...overrides,
  } as NexusEmbedBridge
}

function useFrame(bridge: NexusEmbedBridge | undefined): void {
  setBuilderFrame({ contentWindow: { NexusEmbedBridge: bridge } } as unknown as HTMLIFrameElement)
}

beforeEach(() => {
  builderHostStore.setState(() => INITIAL_BUILDER_HOST_STATE)
  setBuilderFrame(null)
})

describe('applyEmbedMessage', () => {
  it('records ready and preset changes, and asks for focus on request', () => {
    mountBuilder()
    expect(builderHostStore.get()).toMatchObject({ mounted: true, status: 'loading' })
    expect(applyEmbedMessage({ source, type: 'ready', version: 1, preset })).toBe(false)
    expect(builderHostStore.get()).toMatchObject({ status: 'ready', preset })
    applyEmbedMessage({ source, type: 'preset-status', preset: { ...preset, expanded: true } })
    expect(builderHostStore.get().preset?.expanded).toBe(true)
    expect(applyEmbedMessage({ source, type: 'focus-preset-button' })).toBe(true)
  })

  it('keeps a boot error over a later ready', () => {
    mountBuilder()
    applyEmbedMessage({ source, type: 'boot-error', code: 'E1003' })
    applyEmbedMessage({ source, type: 'ready', version: 1, preset })
    expect(builderHostStore.get()).toMatchObject({ status: 'error', errorCode: 'E1003' })
  })
})

describe('syncFromBridge', () => {
  it('reports E1002 when the loaded page has no bridge', () => {
    mountBuilder()
    useFrame(undefined)
    syncFromBridge()
    expect(builderHostStore.get()).toMatchObject({ status: 'error', errorCode: 'E1002' })
  })

  it('catches up on a missed ready or boot error', () => {
    mountBuilder()
    useFrame(fakeBridge())
    syncFromBridge()
    expect(builderHostStore.get()).toMatchObject({ status: 'ready', preset })

    builderHostStore.setState(() => ({ ...INITIAL_BUILDER_HOST_STATE, mounted: true, status: 'loading' }))
    useFrame(fakeBridge({ getBootError: () => 'E1005' }))
    syncFromBridge()
    expect(builderHostStore.get()).toMatchObject({ status: 'error', errorCode: 'E1005' })
  })

  it('waits for the ready message when the builder is still booting', () => {
    mountBuilder()
    useFrame(fakeBridge({ isReady: () => false }))
    syncFromBridge()
    expect(builderHostStore.get().status).toBe('loading')
  })
})

describe('bridge calls', () => {
  it('mirrors the manager state returned by the toggle', () => {
    applyEmbedMessage({ source, type: 'ready', version: 1, preset })
    useFrame(fakeBridge({ togglePresetManager: () => true }))
    expect(toggleBuilderPresetManager()).toBe(true)
    expect(builderHostStore.get().preset?.expanded).toBe(true)
  })

  it('prepares pop-out windows only once the builder is ready', () => {
    expect(prepareBuilderWindow()).toBe(false)
    const prepareWindow = vi.fn(() => true)
    useFrame(fakeBridge({ isReady: () => false, prepareWindow }))
    expect(prepareBuilderWindow()).toBe(false)
    useFrame(fakeBridge({ prepareWindow }))
    expect(prepareBuilderWindow()).toBe(true)
    expect(prepareWindow).toHaveBeenCalledTimes(1)
  })
})
