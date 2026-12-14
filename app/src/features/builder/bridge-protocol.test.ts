// @vitest-environment happy-dom
// @vitest-environment-options {"settings":{"enableIframePageLoading":true}}
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { REPO_ROOT } from '../../../tests/legacy/harness'
import {
  BUILDER_EMBED_URL,
  EMBED_BRIDGE_VERSION,
  getEmbedBridge,
  parseEmbedMessage,
  type NexusEmbedBridge,
  type PresetButtonState,
} from './bridge-protocol'

const EMPTY: PresetButtonState = { status: 'empty', title: '저장된 프리셋이 없습니다.', warning: false, expanded: true }
const VALID: Record<string, Record<string, unknown>> = {
  ready: { source: 'nexus-embed', type: 'ready', version: 1, preset: EMPTY },
  'preset-status': { source: 'nexus-embed', type: 'preset-status', preset: { ...EMPTY, status: 'changed', title: '프리셋 업데이트 감지됨', expanded: false } },
  'boot-error': { source: 'nexus-embed', type: 'boot-error', code: 'S1001' },
  'focus-preset-button': { source: 'nexus-embed', type: 'focus-preset-button' },
}

let frame: HTMLIFrameElement
let otherFrame: HTMLIFrameElement

function mountFrame(): HTMLIFrameElement {
  const iframe = document.createElement('iframe')
  document.body.append(iframe)
  if (!iframe.contentWindow) throw new Error('happy-dom did not create a frame window')
  return iframe
}

function messageEvent(data: unknown, init: { origin?: string; source?: MessageEventSource | null } = {}): MessageEvent {
  return new MessageEvent('message', {
    data,
    origin: init.origin ?? window.location.origin,
    source: init.source === undefined ? frame.contentWindow : init.source,
  })
}

beforeEach(() => {
  document.body.replaceChildren()
  frame = mountFrame()
  otherFrame = mountFrame()
})

describe('BUILDER_EMBED_URL', () => {
  it('points at the legacy index with the embed flag', () => {
    expect(BUILDER_EMBED_URL).toBe('/site/?nexusEmbed=builder')
  })
})

describe('parseEmbedMessage', () => {
  it('accepts every message type from the iframe on the same origin, as a fresh copy', () => {
    for (const data of Object.values(VALID)) {
      const parsed = parseEmbedMessage(messageEvent(data), frame)
      expect(parsed).toEqual(data)
      expect(parsed).not.toBe(data)
    }
    const noisy = { ...VALID.ready, extra: 'x', preset: { ...EMPTY, junk: true } }
    expect(parseEmbedMessage(messageEvent(noisy), frame)).toEqual(VALID.ready)
  })

  it('rejects messages from foreign origins', () => {
    const foreign = ['https://nxsweb.github.io', 'http://localhost:3001', 'https://localhost:3000', 'null', '']
    expect(foreign).not.toContain(window.location.origin)
    for (const origin of foreign) {
      for (const data of Object.values(VALID)) expect(parseEmbedMessage(messageEvent(data, { origin }), frame)).toBeNull()
    }
  })

  it('rejects messages from any other source than the iframe window', () => {
    const sources: (MessageEventSource | null)[] = [window, otherFrame.contentWindow, null]
    for (const source of sources) {
      for (const data of Object.values(VALID)) expect(parseEmbedMessage(messageEvent(data, { source }), frame)).toBeNull()
    }
    // Without a frame window there is nothing to match, not even a null source.
    const detached = document.createElement('iframe')
    expect(detached.contentWindow).toBeNull()
    expect(parseEmbedMessage(messageEvent(VALID.ready, { source: null }), detached)).toBeNull()
    expect(parseEmbedMessage(messageEvent(VALID.ready), null)).toBeNull()
    expect(parseEmbedMessage(messageEvent(VALID.ready), undefined)).toBeNull()
  })

  it('rejects untagged and wrongly tagged data', () => {
    const untagged: unknown[] = [
      { type: 'ready', version: 1, preset: EMPTY },
      { ...VALID.ready, source: 'nexus' },
      { ...VALID.ready, source: 'NEXUS-EMBED' },
      { ...VALID.ready, source: undefined },
      JSON.stringify(VALID.ready),
      'ready',
      null,
      undefined,
      42,
      [VALID.ready],
    ]
    for (const data of untagged) expect(parseEmbedMessage(messageEvent(data), frame)).toBeNull()
  })

  it('rejects unknown types and malformed payloads', () => {
    const malformed: Record<string, unknown>[] = [
      { source: 'nexus-embed', type: 'boot' },
      { source: 'nexus-embed' },
      { ...VALID.ready, version: '1' },
      { ...VALID.ready, preset: undefined },
      { ...VALID.ready, preset: { ...EMPTY, status: 'unloaded' } },
      { ...VALID['preset-status'], preset: { ...EMPTY, title: 1 } },
      { ...VALID['preset-status'], preset: { status: 'normal', title: '', expanded: false } },
      { ...VALID['preset-status'], preset: { ...EMPTY, expanded: 'true' } },
      { ...VALID['boot-error'], code: 'oops' },
      { ...VALID['boot-error'], code: 1001 },
      { source: 'nexus-embed', type: 'boot-error' },
    ]
    for (const data of malformed) expect(parseEmbedMessage(messageEvent(data), frame), JSON.stringify(data)).toBeNull()
  })
})

describe('common/embed-bridge.js against the protocol', () => {
  const bridgeSource = fs.readFileSync(path.join(REPO_ROOT, 'common/embed-bridge.js'), 'utf8')
  const legacyIndex = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8')
  const legacyMarkup = (pattern: RegExp) => {
    const match = legacyIndex.match(pattern)
    if (!match) throw new Error(`legacy markup not found: ${pattern}`)
    return match[0]
  }
  // The real header markup the bridge reads and writes, plus the two builder elements it watches.
  const markup =
    legacyMarkup(/<nav class="gh-center"[\s\S]*?<\/nav>/) +
    legacyMarkup(/<button type="button" id="btnGlobalPreset"[\s\S]*?<\/button>/) +
    '<section id="buildDirectPane" class="builder-direct-pane"><div id="buildDirectBody"><div id="traitPresetManagerOverlay" hidden></div></div></section>'

  const scope = globalThis as unknown as Record<string, unknown>
  const LEGACY_GLOBALS = ['NEXUS_EMBED_MODE', 'NexusEmbedBridge', '__dpsAppReady', '__dpsBootError', 'DPS_LAST_BOOT_ERROR']
  const ownParent = scope.parent
  let posted: { data: unknown; targetOrigin: string }[] = []

  /** Runs the bridge script with a parent window that records postMessage calls. */
  function loadBridge(parent: 'same-origin' | 'foreign' | 'cross-origin' | 'none' = 'same-origin'): NexusEmbedBridge {
    // A fresh legacy DOM next to the test iframes (which must stay attached to keep their windows).
    document.getElementById('legacyDom')?.remove()
    const legacyDom = document.createElement('div')
    legacyDom.id = 'legacyDom'
    legacyDom.innerHTML = markup
    document.body.append(legacyDom)
    posted = []
    const record = (data: unknown, targetOrigin: string) => void posted.push({ data: structuredClone(data), targetOrigin })
    scope.parent =
      parent === 'none'
        ? window
        : {
            get location() {
              if (parent === 'cross-origin') throw new DOMException('Blocked a frame', 'SecurityError')
              return { origin: parent === 'foreign' ? 'https://evil.example' : window.location.origin }
            },
            postMessage: record,
          }
    scope.NEXUS_EMBED_MODE = 'builder'
    delete scope.NexusEmbedBridge
    ;(0, eval)(bridgeSource)
    return scope.NexusEmbedBridge as NexusEmbedBridge
  }

  const flush = () => new Promise((resolve) => setTimeout(resolve, 20))

  /** What build/preset.js renderTraitPresetUpdateStatus and the manager write onto the header button. */
  function renderPresetButton(state: { status: string; title: string; mark: string; expanded: boolean }) {
    const button = document.getElementById('btnGlobalPreset')!
    button.dataset.status = state.status
    button.setAttribute('aria-label', `프리셋 · ${state.title}`)
    button.title = state.title
    button.querySelector('i')!.textContent = state.mark
    button.setAttribute('aria-expanded', String(state.expanded))
  }

  /** The boot loader's classes and flags around a successful builder boot. */
  async function boot() {
    const pane = document.getElementById('buildDirectPane')!
    pane.classList.add('dps-booting')
    scope.__dpsAppReady = true
    renderPresetButton({ status: 'empty', title: EMPTY.title, mark: '', expanded: true })
    await flush()
    expect(posted).toEqual([])
    pane.classList.remove('dps-booting')
    await flush()
  }

  /** Feeds what the bridge posted through the host-side guard, as if it came from `frame`. */
  function received() {
    return posted.map(({ data, targetOrigin }) => parseEmbedMessage(messageEvent(data, { origin: targetOrigin }), frame))
  }

  beforeEach(() => {
    expect(document.readyState).not.toBe('loading')
  })

  afterEach(() => {
    scope.parent = ownParent
    for (const name of LEGACY_GLOBALS) delete scope[name]
  })

  it('exposes exactly the typed bridge API', () => {
    const api: Record<keyof NexusEmbedBridge, true> = {
      version: true,
      isReady: true,
      getBootError: true,
      getPresetStatus: true,
      togglePresetManager: true,
      openIfUnloaded: true,
      deactivate: true,
      prepareWindow: true,
      setFontScale: true,
    }
    const bridge = loadBridge()
    expect(Object.keys(bridge).sort()).toEqual(Object.keys(api).sort())
    expect(bridge.version).toBe(EMBED_BRIDGE_VERSION)
    expect(Object.isFrozen(bridge)).toBe(true)
  })

  it('posts ready and preset-status messages that the guard accepts', async () => {
    const bridge = loadBridge()
    expect(bridge.getPresetStatus()).toEqual({ status: null, title: '', warning: false, expanded: false })
    expect(bridge.isReady()).toBe(false)
    await boot()
    expect(bridge.isReady()).toBe(true)

    renderPresetButton({ status: 'migration', title: '프리셋 변환 필요', mark: '!', expanded: true })
    await flush()
    // Re-rendering the same state is not a change.
    renderPresetButton({ status: 'migration', title: '프리셋 변환 필요', mark: '!', expanded: true })
    await flush()
    document.getElementById('btnGlobalPreset')!.setAttribute('aria-expanded', 'false')
    await flush()

    expect(posted.map((entry) => entry.targetOrigin)).toEqual(Array(3).fill(window.location.origin))
    expect(received()).toEqual([
      { source: 'nexus-embed', type: 'ready', version: 1, preset: EMPTY },
      { source: 'nexus-embed', type: 'preset-status', preset: { status: 'migration', title: '프리셋 변환 필요', warning: true, expanded: true } },
      { source: 'nexus-embed', type: 'preset-status', preset: { status: 'migration', title: '프리셋 변환 필요', warning: true, expanded: false } },
    ])
    expect(bridge.getPresetStatus()).toEqual({ status: 'migration', title: '프리셋 변환 필요', warning: true, expanded: false })
  })

  it('posts the boot error code once and never ready after it', async () => {
    const bridge = loadBridge()
    const pane = document.getElementById('buildDirectPane')!
    pane.classList.add('dps-booting')
    // index.html show(): records the error, then marks the pane.
    scope.DPS_LAST_BOOT_ERROR = { code: 'E1004', error: new Error('build/style.css load failed'), time: Date.now() }
    scope.__dpsBootError = true
    pane.classList.add('dps-boot-error')
    await flush()
    scope.__dpsAppReady = true
    pane.classList.remove('dps-booting', 'dps-boot-error')
    await flush()
    expect(received()).toEqual([{ source: 'nexus-embed', type: 'boot-error', code: 'E1004' }])
    expect(bridge.getBootError()).toBe('E1004')
    expect(bridge.isReady()).toBe(false)
  })

  it('forwards the legacy focus return to the header preset button', async () => {
    loadBridge()
    // As after switching to 빌더: the preset button is shown, so legacy code may focus it.
    expect(document.getElementById('btnGlobalPreset')!.hidden).toBe(false)
    expect(document.getElementById('btnViewBuilder')!.getAttribute('aria-current')).toBe('page')
    document.getElementById('btnGlobalPreset')!.focus({ preventScroll: true })
    expect(received()).toEqual([{ source: 'nexus-embed', type: 'focus-preset-button' }])
  })

  it('posts nothing unless a same-origin parent frames it', async () => {
    for (const parent of ['none', 'foreign', 'cross-origin'] as const) {
      const bridge = loadBridge(parent)
      await boot()
      document.getElementById('btnGlobalPreset')!.focus()
      renderPresetButton({ status: 'normal', title: '프리셋 정상 상태', mark: '', expanded: false })
      await flush()
      expect(posted, parent).toEqual([])
      expect(bridge.isReady()).toBe(true)
      expect(bridge.getPresetStatus()).toEqual({ status: 'normal', title: '프리셋 정상 상태', warning: false, expanded: false })
    }
  })
})

describe('getEmbedBridge', () => {
  const withWindow = (contentWindow: unknown) => ({ contentWindow }) as unknown as HTMLIFrameElement

  it('returns the bridge of the frame window when the version matches', () => {
    const bridge = { version: EMBED_BRIDGE_VERSION } as NexusEmbedBridge
    expect(getEmbedBridge(withWindow({ NexusEmbedBridge: bridge }))).toBe(bridge)
  })

  it('returns null for a missing frame, a frame without bridge, another version or a cross-origin frame', () => {
    expect(getEmbedBridge(null)).toBeNull()
    expect(getEmbedBridge(undefined)).toBeNull()
    expect(getEmbedBridge(frame)).toBeNull()
    expect(getEmbedBridge(withWindow(null))).toBeNull()
    expect(getEmbedBridge(withWindow({ NexusEmbedBridge: { version: EMBED_BRIDGE_VERSION + 1 } }))).toBeNull()
    const crossOrigin = {
      get NexusEmbedBridge() {
        throw new DOMException('Blocked a frame', 'SecurityError')
      },
    }
    expect(getEmbedBridge(withWindow(crossOrigin))).toBeNull()
  })
})
