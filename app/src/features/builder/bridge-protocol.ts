/**
 * Protocol between the new app and the legacy builder embedded in a same-origin iframe.
 *
 * The iframe loads BUILDER_EMBED_URL (legacy index.html?nexusEmbed=builder): the builder boots
 * with main-window semantics, without the legacy nexus app and header. common/embed-bridge.js
 * then exposes `iframe.contentWindow.NexusEmbedBridge` for direct calls and posts EmbedMessage
 * objects to the parent window. Accept them only through parseEmbedMessage().
 */
import { legacyUrl } from '~/config'

/** Legacy page that boots only the builder, for the host iframe. */
export const BUILDER_EMBED_URL = legacyUrl('?nexusEmbed=builder')

/** Tag carried by every message from the bridge. */
export const EMBED_MESSAGE_SOURCE = 'nexus-embed'

/** Version of the bridge API (NexusEmbedBridge.version and the ready message). */
export const EMBED_BRIDGE_VERSION = 1

/** Values of the legacy header button's data-status, written by build/preset.js. */
export const PRESET_STATUSES = ['normal', 'changed', 'backup', 'empty', 'migration', 'error'] as const
export type PresetStatus = (typeof PRESET_STATUSES)[number]

/** Codes the legacy boot loader shows (index.html). */
export const BOOT_ERROR_CODES = ['E1001', 'E1002', 'E1003', 'E1004', 'E1005', 'S1001'] as const

/** What the legacy header preset button (#btnGlobalPreset) would show. */
export interface PresetButtonState {
  /** data-status; null until the builder first renders it. */
  readonly status: PresetStatus | null
  /** The button's title (status description), already translated when nexusLanguage is 'en'. */
  readonly title: string
  /** The '!' mark: the stored presets need conversion or cannot be read. */
  readonly warning: boolean
  /** The preset manager is open (the button's aria-expanded). */
  readonly expanded: boolean
}

interface Tagged {
  readonly source: typeof EMBED_MESSAGE_SOURCE
}

/** The builder booted and its boot screen is gone. */
export interface EmbedReadyMessage extends Tagged {
  readonly type: 'ready'
  readonly version: number
  readonly preset: PresetButtonState
}

/** The preset button state changed (posted only after ready). */
export interface EmbedPresetStatusMessage extends Tagged {
  readonly type: 'preset-status'
  readonly preset: PresetButtonState
}

/** The builder boot failed; the iframe shows the legacy error screen with this code. */
export interface EmbedBootErrorMessage extends Tagged {
  readonly type: 'boot-error'
  /** One of BOOT_ERROR_CODES. */
  readonly code: string
}

/** Legacy code returned focus to the header preset button: focus the host's preset button. */
export interface EmbedFocusPresetButtonMessage extends Tagged {
  readonly type: 'focus-preset-button'
}

export type EmbedMessage = EmbedReadyMessage | EmbedPresetStatusMessage | EmbedBootErrorMessage | EmbedFocusPresetButtonMessage

/** window.NexusEmbedBridge inside the iframe (common/embed-bridge.js). */
export interface NexusEmbedBridge {
  readonly version: number
  /** True once the ready message was due: booted, no boot error, boot screen gone. */
  isReady(): boolean
  /** The legacy boot error code, or null. */
  getBootError(): string | null
  getPresetStatus(): PresetButtonState
  /** The header preset button: opens or closes the preset manager. Returns whether it is open. */
  togglePresetManager(): boolean
  /**
   * Call when the user enters the builder view (legacy switchLayout('builder')): shows the builder
   * after deactivate() and then, as legacy re-entry does, opens the manager when no preset is
   * applied. While the builder is shown it changes nothing, so a closed manager stays closed.
   * Returns whether the manager is open.
   */
  openIfUnloaded(): boolean
  /** Call when the user leaves the builder view: closes the manager and the Hall, hides the builder. */
  deactivate(): void
  /**
   * Saves the builder state synchronously (legacy NEXUS_PREPARE_BUILDER_WINDOW). Call it in the
   * click handler right before window.open() so a legacy pop-out boots from the current state.
   */
  prepareWindow(): boolean
  /** Applies a font scale (clamped to 0.8–2) immediately. It does not write nexusFontScaleV2. */
  setFontScale(scale: number): boolean
}

type Fields = Record<string, unknown>

function isFields(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readPreset(value: unknown): PresetButtonState | null {
  if (!isFields(value)) return null
  const { status, title, warning, expanded } = value
  const knownStatus = status === null || PRESET_STATUSES.includes(status as PresetStatus)
  if (!knownStatus || typeof title !== 'string' || typeof warning !== 'boolean' || typeof expanded !== 'boolean') return null
  return { status: status as PresetStatus | null, title, warning, expanded }
}

function readMessage(data: Fields): EmbedMessage | null {
  const source = EMBED_MESSAGE_SOURCE
  switch (data.type) {
    case 'ready': {
      const preset = readPreset(data.preset)
      return preset && typeof data.version === 'number' ? { source, type: 'ready', version: data.version, preset } : null
    }
    case 'preset-status': {
      const preset = readPreset(data.preset)
      return preset ? { source, type: 'preset-status', preset } : null
    }
    case 'boot-error':
      return typeof data.code === 'string' && /^[A-Z]\d{4}$/.test(data.code) ? { source, type: 'boot-error', code: data.code } : null
    case 'focus-preset-button':
      return { source, type: 'focus-preset-button' }
    default:
      return null
  }
}

/**
 * Returns the bridge message carried by `event`, or null unless it comes from `iframe`'s window on
 * this page's own origin and carries the bridge tag. The result is a fresh, validated copy.
 */
export function parseEmbedMessage(event: MessageEvent, iframe: HTMLIFrameElement | null | undefined): EmbedMessage | null {
  const frame = iframe?.contentWindow
  if (!frame || event.source !== frame || event.origin !== window.location.origin) return null
  const data: unknown = event.data
  if (!isFields(data) || data.source !== EMBED_MESSAGE_SOURCE) return null
  return readMessage(data)
}

/** The bridge of a loaded embed iframe, or null (not loaded yet, other page, other bridge version). */
export function getEmbedBridge(iframe: HTMLIFrameElement | null | undefined): NexusEmbedBridge | null {
  try {
    const frame = iframe?.contentWindow as (Window & { NexusEmbedBridge?: NexusEmbedBridge }) | null | undefined
    const bridge = frame?.NexusEmbedBridge
    return bridge && bridge.version === EMBED_BRIDGE_VERSION ? bridge : null
  } catch {
    // A cross-origin document in the frame throws on access.
    return null
  }
}
