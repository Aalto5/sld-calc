/**
 * State of the legacy builder host, shared by <LegacyBuilderHost/> (the iframe) and the header
 * (its preset button and the pop-out menu). Only bridge-protocol.ts talks to the iframe; this
 * module keeps the iframe element and what its messages said.
 */
import { createStore, useSelector } from '@tanstack/react-store'
import { readLastMainView } from '~/state/prefs'
import { getEmbedBridge, type EmbedMessage, type NexusEmbedBridge, type PresetButtonState } from './bridge-protocol'

export interface BuilderHostState {
  /** The iframe is in the page (from the first builder visit on). */
  readonly mounted: boolean
  readonly status: 'idle' | 'loading' | 'ready' | 'error'
  /** Legacy boot error code (E1001–E1005, S1001) once status is 'error'. */
  readonly errorCode: string | null
  /** What the legacy header preset button shows; null until the builder is ready. */
  readonly preset: PresetButtonState | null
}

export const INITIAL_BUILDER_HOST_STATE: BuilderHostState = { mounted: false, status: 'idle', errorCode: null, preset: null }

export const builderHostStore = createStore<BuilderHostState>(INITIAL_BUILDER_HOST_STATE)

let frame: HTMLIFrameElement | null = null

function patch(next: Partial<BuilderHostState>): void {
  builderHostStore.setState((prev) => ({ ...prev, ...next }))
}

/** The host registers (or clears) its iframe element. */
export function setBuilderFrame(element: HTMLIFrameElement | null): void {
  frame = element
}

export function getBuilderFrame(): HTMLIFrameElement | null {
  return frame
}

/** The bridge of the loaded iframe, or null. */
export function getBuilderBridge(): NexusEmbedBridge | null {
  return getEmbedBridge(frame)
}

/** Mounts the iframe (legacy ensureBuilder: once, on the first builder visit). */
export function mountBuilder(): void {
  if (!builderHostStore.get().mounted) patch({ mounted: true, status: 'loading' })
}

/**
 * Legacy setupInitialView loaded the builder at boot when nexusLastMainView was 'builder'.
 * Call while rendering the main window for the first time, before the view is remembered.
 */
export function mountBuilderIfRemembered(): void {
  if (readLastMainView() === 'builder') mountBuilder()
}

/** Applies a validated bridge message. Returns true when the host preset button must take focus. */
export function applyEmbedMessage(message: EmbedMessage): boolean {
  switch (message.type) {
    case 'ready':
      if (builderHostStore.get().status !== 'error') patch({ status: 'ready', preset: message.preset })
      return false
    case 'preset-status':
      patch({ preset: message.preset })
      return false
    case 'boot-error':
      patch({ status: 'error', errorCode: message.code })
      return false
    case 'focus-preset-button':
      return true
  }
}

/** The iframe document loaded: catch up on a ready or error state whose message was missed. */
export function syncFromBridge(): void {
  const bridge = getBuilderBridge()
  const { status } = builderHostStore.get()
  if (!bridge) {
    // The page in the frame has no bridge: the embed script did not load (legacy E1002).
    if (status === 'loading') patch({ status: 'error', errorCode: 'E1002' })
    return
  }
  const code = bridge.getBootError()
  if (code && status !== 'error') patch({ status: 'error', errorCode: code })
  else if (!code && status === 'loading' && bridge.isReady()) patch({ status: 'ready', preset: bridge.getPresetStatus() })
}

/** The header preset button (legacy data-action="toggleBuilderPreset"). Returns whether the manager is open. */
export function toggleBuilderPresetManager(): boolean {
  const bridge = getBuilderBridge()
  if (!bridge) return false
  const open = bridge.togglePresetManager()
  const { preset } = builderHostStore.get()
  if (preset && preset.expanded !== open) patch({ preset: { ...preset, expanded: open } })
  return open
}

/**
 * Legacy NEXUS_PREPARE_BUILDER_WINDOW?.(): saves the builder state synchronously so a pop-out
 * opened right after boots from it. Does nothing until the builder is ready.
 */
export function prepareBuilderWindow(): boolean {
  const bridge = getBuilderBridge()
  return !!bridge && bridge.isReady() && bridge.prepareWindow()
}

export function useBuilderHost<T>(selector: (state: BuilderHostState) => T): T {
  return useSelector(builderHostStore, selector)
}

/** The preset button state from the builder, or null before it is ready. */
export function useBuilderPreset(): PresetButtonState | null {
  return useSelector(builderHostStore, (state) => state.preset)
}
