/**
 * Legacy embed mode (index.html?nexusEmbed=builder + common/embed-bridge.js) and the legacy
 * window modes it must leave untouched.
 *
 * The expected facts for the existing modes, and the main window's builder entry-point sequence,
 * were recorded from the legacy files before embed mode was added. The embed tests use a
 * same-origin host page served through page.route, standing in for the new app's builder route.
 */
import { expect, test, type Browser, type BrowserContext, type Frame, type Page } from '@playwright/test'
import type { NexusEmbedBridge, PresetButtonState } from '~/features/builder/bridge-protocol'

const VIEWPORT = { width: 1600, height: 1000 }
test.use({ viewport: VIEWPORT })

const ORIGIN = `http://127.0.0.1:${process.env.E2E_PORT ?? 3100}`
const EMBED_URL = '/site/?nexusEmbed=builder'
const HOST_URL = '/site/__embed-host.html'

const SELECTORS = [
  '#globalHeader',
  '#mainLayout',
  '#nexusBootScreen',
  '#buildDirectPane',
  '#dpsBootScreen',
  '.col-left',
  '.col-mid',
  '.col-right',
  '.panel-left',
  '.build-overview',
  '.panel-right',
  '#btnGlobalPreset',
  '#btnGlobalFeedback',
  '#traitPresetManagerOverlay',
  '#hofOpen',
  '#adminOpen',
  '#traitPresetFeedbackOpen',
  '#independentWindowMenu',
]

const site = (files: string[]) => files.map((file) => `/site/${file}`)
const I18N = site(['common/i18n.js'])
const NEXUS_BOOT = site(['common/player.js', 'common/feedback.js', 'common/record-report.js', 'common/admin.js', 'nexus/data.js', 'nexus/checklist.js', 'nexus/responsive.js', 'nexus/app.js'])
const BUILDER_FILES = ['build/data.js', 'build/calc.js', 'build/app.js', 'build/unit.js', 'build/preset_io.js', 'build/preset.js', 'build/responsive.js', 'build/hall.js']
const builderBoot = (admin: boolean) => site(['common/player.js', 'common/feedback.js', 'common/record-report.js', ...(admin ? ['common/admin.js'] : []), ...BUILDER_FILES])
const NEXUS_STYLES = site(['nexus/style.css', 'common/feedback.css', 'common/admin.css', 'nexus/checklist.css'])
const BUILDER_STYLES = [
  'https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard.min.css',
  ...site(['build/style.css', 'build/preset.css', 'build/unit.css', 'build/hall.css']),
]
const BUILDER_WRITES = ['gbd_dps_calculator:client_id', 'gbd_dps_calculator:trait_preset_status']

interface ModeFacts {
  windowMode: string
  standaloneView: string
  title: string
  html: string
  builderLayout: string
  visible: string[]
  hofIn: string | null
  adminIn: string | null
  scripts: string[]
  styles: string[]
  storageWrites: string[]
  nexusReady: boolean
  builderReady: boolean
}

const standaloneBuilder = (view: string, visible: string[], adminIn = 'right-workspace-head'): ModeFacts => ({
  windowMode: 'builder',
  standaloneView: view,
  title: '개복디 빌더 · 독립창',
  html: 'nexus-builder-active nexus-builder-standalone',
  builderLayout: 'is-pc-landscape',
  visible,
  hofIn: 'right-workspace-head',
  adminIn,
  scripts: [...I18N, ...builderBoot(true)],
  styles: [...NEXUS_STYLES, ...BUILDER_STYLES],
  storageWrites: BUILDER_WRITES,
  nexusReady: false,
  builderReady: true,
})

/** Recorded from the unmodified legacy files (1600×1000, fresh storage). */
const BASELINE = {
  main: {
    windowMode: 'main',
    standaloneView: '',
    title: '개복디 넥서스 by VAERON',
    html: '',
    builderLayout: '',
    visible: ['#globalHeader', '#mainLayout', '.panel-left', '.build-overview', '#btnGlobalFeedback'],
    hofIn: 'trait-preset-community',
    adminIn: 'trait-preset-community',
    scripts: [...I18N, ...NEXUS_BOOT],
    styles: NEXUS_STYLES,
    storageWrites: ['nexusLastMainView', 'nexusSaveData'],
    nexusReady: true,
    builderReady: false,
  },
  'main → 빌더': {
    windowMode: 'main',
    standaloneView: '',
    title: '개복디 넥서스 by VAERON',
    html: 'nexus-builder-active',
    builderLayout: 'is-pc-landscape',
    visible: [
      '#globalHeader',
      '#buildDirectPane',
      '.col-left',
      '.col-mid',
      '.col-right',
      '#btnGlobalPreset',
      '#traitPresetManagerOverlay',
      '#hofOpen',
      '#adminOpen',
      '#traitPresetFeedbackOpen',
    ],
    hofIn: 'trait-preset-community',
    adminIn: 'trait-preset-community',
    scripts: [...I18N, ...NEXUS_BOOT, ...builderBoot(false)],
    styles: [...NEXUS_STYLES, ...BUILDER_STYLES],
    storageWrites: [...BUILDER_WRITES, 'nexusLastMainView', 'nexusSaveData'],
    nexusReady: true,
    builderReady: true,
  },
  'dpsWindow=both': standaloneBuilder('both', ['#buildDirectPane', '.col-mid', '.col-right', '#hofOpen', '#adminOpen']),
  'dpsWindow=board': standaloneBuilder('board', ['#buildDirectPane', '.col-right', '#hofOpen', '#adminOpen']),
  'dpsWindow=utility': standaloneBuilder('utility', ['#buildDirectPane', '.col-mid', '#adminOpen'], 'optimizer-head integrated-build-heading'),
  'nexusStandalone=build': {
    windowMode: 'nexus',
    standaloneView: '',
    title: '나의 조합 · 필요 재료 | 개복디 넥서스',
    html: 'nexus-standalone-build',
    builderLayout: '',
    visible: ['#mainLayout', '.build-overview'],
    hofIn: 'trait-preset-community',
    adminIn: 'trait-preset-community',
    scripts: [...I18N, ...NEXUS_BOOT],
    styles: NEXUS_STYLES,
    storageWrites: [],
    nexusReady: true,
    builderReady: false,
  },
  'nexusStandalone=all&dpsWindow=both': {
    windowMode: 'combined',
    standaloneView: 'both',
    title: '넥서스 + 빌더 통합 | 개복디 넥서스',
    html: 'nexus-combined-standalone',
    builderLayout: 'is-pc-landscape',
    visible: ['#mainLayout', '#buildDirectPane', '.col-mid', '.col-right', '.build-overview', '#hofOpen', '#adminOpen'],
    hofIn: 'right-workspace-head',
    adminIn: 'right-workspace-head',
    scripts: [...I18N, ...NEXUS_BOOT, ...builderBoot(false)],
    styles: [...NEXUS_STYLES, ...BUILDER_STYLES],
    storageWrites: BUILDER_WRITES,
    nexusReady: true,
    builderReady: true,
  },
} satisfies Record<string, ModeFacts>

/** The main window's builder minus the legacy header and its preset button, which embed mode hides. */
const EMBED_VISIBLE = BASELINE['main → 빌더'].visible.filter((selector) => selector !== '#globalHeader' && selector !== '#btnGlobalPreset')

/* ── Helpers (kept in this file on purpose) ── */

/** Hermetic network, plus storage-write and error tracking in every frame and window. */
async function prepareContext(context: BrowserContext) {
  await context.route(/^https:\/\/cdn\.jsdelivr\.net\//, (route) =>
    route.fulfill({ status: 200, contentType: 'text/css', headers: { 'access-control-allow-origin': '*' }, body: '' }),
  )
  await context.route(/^https:\/\/nexus-hall-api\.nexus-db\.workers\.dev\//, (route) => route.abort())
  await context.addInitScript(() => {
    const w = window as unknown as { __storageWrites: string[]; __errors: string[] }
    w.__storageWrites = []
    w.__errors = []
    const setItem = Storage.prototype.setItem
    Storage.prototype.setItem = function (this: Storage, key: string, value: string) {
      if (this === window.localStorage) w.__storageWrites.push(String(key))
      return setItem.call(this, key, value)
    }
    window.addEventListener('error', (event) => {
      if (event instanceof ErrorEvent) w.__errors.push(String(event.error?.stack ?? event.message))
    })
    window.addEventListener('unhandledrejection', (event) => w.__errors.push(`unhandledrejection: ${String(event.reason)}`))
  })
}

/** Uncaught errors and legacy boot-error logs ("[NEXUS …]") of a page and its frames. */
function trackErrors(page: Page) {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error' && message.text().startsWith('[NEXUS')) errors.push(message.text())
  })
  return errors
}

/** Runs in the page or frame: what the user sees and what the boot did. */
function collectFacts(selectors: string[]) {
  const w = window as unknown as Record<string, any>
  const local = (url: string) => {
    const parsed = new URL(url, location.href)
    return parsed.origin === location.origin ? parsed.pathname : parsed.origin + parsed.pathname
  }
  return {
    windowMode: w.NEXUS_WINDOW_MODE as string,
    standaloneView: (w.DPS_STANDALONE_VIEW ?? null) as string | null,
    title: document.title,
    html: [...document.documentElement.classList].filter((name) => name !== 'nexus-tab-focus').sort().join(' '),
    builderLayout: [...(document.getElementById('buildDirectBody')?.classList ?? [])].filter((name) => name.startsWith('is-')).sort().join(' '),
    visible: selectors.filter((selector) => document.querySelector(selector)?.checkVisibility({ visibilityProperty: true })),
    hofIn: document.getElementById('hofOpen')?.parentElement?.className ?? null,
    adminIn: document.getElementById('adminOpen')?.parentElement?.className ?? null,
    scripts: [...document.scripts].filter((script) => script.src).map((script) => local(script.src)),
    styles: [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].map((link) => local(link.href)),
    storageWrites: [...new Set<string>(w.__storageWrites)].sort(),
    nexusReady: w.__nexusAppReady === true,
    builderReady: w.__dpsAppReady === true,
    bootErrors: [w.NEXUS_LAST_BOOT_ERROR?.code ?? null, w.DPS_LAST_BOOT_ERROR?.code ?? null],
    embedMode: (w.NEXUS_EMBED_MODE ?? null) as string | null,
    embedBridge: typeof w.NexusEmbedBridge,
    errors: w.__errors as string[],
  }
}

type Facts = Awaited<ReturnType<typeof collectFacts>>

const factsOf = (target: Page | Frame) => target.evaluate(collectFacts, SELECTORS)

function modeFacts(facts: Facts): ModeFacts {
  const { bootErrors: _b, embedMode: _m, embedBridge: _e, errors: _r, ...rest } = facts
  return { ...rest, standaloneView: rest.standaloneView ?? '' }
}

function expectCleanLegacy(facts: Facts) {
  expect(facts.bootErrors).toEqual([null, null])
  expect(facts.embedMode).toBeNull()
  expect(facts.embedBridge).toBe('undefined')
  expect(facts.errors).toEqual([])
}

/** Legacy boot flags (index.html, build/responsive.js). */
type BootFlags = { __nexusAppReady?: boolean; __dpsAppReady?: boolean; __dpsResponsiveLayoutReady?: boolean }

async function waitForNexus(target: Page | Frame) {
  await target.waitForFunction(() => (window as BootFlags).__nexusAppReady === true && !document.documentElement.classList.contains('nexus-booting'))
}

async function waitForBuilder(target: Page | Frame) {
  await target.waitForFunction(() => {
    const w = window as BootFlags
    return w.__dpsAppReady === true && w.__dpsResponsiveLayoutReady === true && !document.getElementById('buildDirectPane')!.classList.contains('dps-booting')
  })
}

/** A legacy main window in its own browser context, switched to 빌더 after the nexus boot. */
async function openMainBuilder(browser: Browser, seed: Record<string, string> = {}) {
  const context = await browser.newContext({ baseURL: ORIGIN, viewport: VIEWPORT, locale: 'ko-KR', timezoneId: 'Asia/Seoul' })
  await prepareContext(context)
  const page = await context.newPage()
  const errors = trackErrors(page)
  await openHost(page)
  await seedStorage(page, seed)
  await page.goto('/site/')
  await waitForNexus(page)
  await page.locator('#btnViewBuilder').click()
  await waitForBuilder(page)
  return { context, page, errors }
}

/** Runs in the page or frame: document-level state the builder's styles depend on. */
function rootFacts() {
  const root = document.documentElement
  return {
    html: [...root.classList].filter((name) => name !== 'nexus-tab-focus').sort(),
    lang: root.lang,
    fsScale: root.style.getPropertyValue('--fs-scale'),
    appScale: document.getElementById('buildDirectPane')!.style.getPropertyValue('--app-font-scale'),
    toastScale: document.getElementById('toastRoot')!.style.getPropertyValue('--app-font-scale'),
  }
}

/** The update check (index.html) requests the page with ?__nexus_check= 1.2 s after load. */
function watchUpdateChecks(page: Page) {
  const urls: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('__nexus_check=')) urls.push(request.url())
  })
  return urls
}

/** Runs in the page or frame: the overlays the builder's entry points open, and the header preset button. */
function entryState() {
  const byId = (id: string) => document.getElementById(id)!
  const form = byId('feedbackForm') as HTMLFormElement
  const preset = byId('btnGlobalPreset')
  return {
    manager: !byId('traitPresetManagerOverlay').hidden,
    presetExpanded: preset.getAttribute('aria-expanded'),
    hof: !byId('hofOverlay').hidden,
    feedback: (byId('creatorInfoDialog') as HTMLDialogElement).open,
    feedbackView: form.dataset.view ?? null,
    feedbackCategory: (form.elements.namedItem('category') as RadioNodeList).value,
    admin: (byId('adminDialog') as HTMLDialogElement).open,
    active: document.activeElement?.id || document.activeElement?.tagName || null,
    presetStatus: preset.dataset.status ?? null,
    presetTitle: preset.title,
    presetMark: preset.querySelector('i')!.textContent,
  }
}

type EntryState = ReturnType<typeof entryState>

const withoutFocus = ({ active: _, ...rest }: EntryState) => rest

const activeIn = (target: Page | Frame) => target.evaluate(() => document.activeElement?.id || document.activeElement?.tagName || null)

/** The focused element of the host page and of the embed iframe. */
const focusIn = async (page: Page, frame: Frame) => ({ host: await activeIn(page), frame: await activeIn(frame) })

/* Host page: what the new app's builder route does, without React. */
const HOST_HTML = `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><title>embed host</title>
<style>html,body{margin:0;height:100%}body{display:flex;flex-direction:column}#hostBar{flex:none;height:40px}#builder{flex:1 1 0;min-height:0;width:100%;border:0;display:block}#builder.is-hidden{display:none}</style>
</head><body>
<div id="hostBar"><button id="hostPreset" type="button">preset</button><button id="hostPopout" type="button">pop-out</button></div>
<script>
  window.__messages = []
  const bridge = () => document.getElementById('builder').contentWindow.NexusEmbedBridge
  window.mountBuilder = (src, hidden) => {
    const frame = document.createElement('iframe')
    frame.id = 'builder'
    frame.title = 'builder'
    if (hidden) frame.classList.add('is-hidden')
    window.addEventListener('message', (event) => {
      window.__messages.push({ data: event.data, origin: event.origin, fromFrame: event.source === frame.contentWindow })
      if (event.source === frame.contentWindow && event.data?.type === 'focus-preset-button') document.getElementById('hostPreset').focus()
    })
    frame.src = src
    document.body.append(frame)
  }
  // The host header's preset button.
  document.getElementById('hostPreset').addEventListener('click', () => { window.__toggled = bridge().togglePresetManager() })
  // A pop-out from the host header: save the builder state, then open in the same click.
  document.getElementById('hostPopout').addEventListener('click', () => {
    window.__prepared = bridge().prepareWindow()
    window.open('/site/?dpsWindow=both', 'nexusBuilderBothStandalone', 'popup=yes,width=820,height=740,resizable=yes,scrollbars=yes')
  })
</script>
</body></html>`

interface HostMessage {
  data: { source?: string; type?: string; preset?: PresetButtonState; code?: string; version?: number }
  origin: string
  fromFrame: boolean
}

type BridgeWindow = Window & { NexusEmbedBridge: NexusEmbedBridge }

/** Globals of the host page above. */
type HostWindow = Window & { __messages: HostMessage[]; __toggled?: boolean; __prepared?: boolean; mountBuilder(src: string, hidden?: boolean): void }

interface EmbedOptions {
  seed?: Record<string, string>
  waitReady?: boolean
  /** Fixed iframe size in CSS pixels instead of the host layout. */
  size?: readonly [number, number]
  /** Mount the iframe with display:none. */
  hidden?: boolean
}

/** Serves the host page and opens it (an empty same-origin page until mountBuilder runs). */
async function openHost(page: Page) {
  await page.route(`**${HOST_URL}`, (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: HOST_HTML }))
  await page.goto(HOST_URL)
}

async function seedStorage(page: Page, entries: Record<string, string>) {
  await page.evaluate((pairs) => {
    for (const [key, value] of Object.entries(pairs)) localStorage.setItem(key, value)
  }, entries)
}

/** Opens the host page, seeds storage, mounts the embed iframe and waits for the bridge's ready message. */
async function openEmbed(page: Page, options: EmbedOptions = {}): Promise<Frame> {
  await openHost(page)
  if (options.seed) await seedStorage(page, options.seed)
  if (options.size) await page.addStyleTag({ content: `#builder{flex:none;width:${options.size[0]}px;height:${options.size[1]}px}` })
  await page.evaluate(([src, hidden]) => (window as unknown as HostWindow).mountBuilder(src, hidden), [EMBED_URL, options.hidden === true] as const)
  const frame = await (await page.locator('#builder').elementHandle())!.contentFrame()
  if (!frame) throw new Error('embed iframe has no frame')
  if (options.waitReady !== false) await waitForMessages(page, 'ready', 1)
  return frame
}

const hostMessages = (page: Page) => page.evaluate(() => (window as unknown as HostWindow).__messages)

async function waitForMessages(page: Page, type: string, count: number): Promise<HostMessage[]> {
  await page.waitForFunction(([kind, n]) => (window as unknown as HostWindow).__messages.filter((m) => m.data?.type === kind).length >= n, [type, count] as const)
  return (await hostMessages(page)).filter((message) => message.data.type === type)
}

const countMessages = async (page: Page, type: string) => (await hostMessages(page)).filter((message) => message.data.type === type).length

const lastPresetStatus = async (page: Page) => (await hostMessages(page)).filter((message) => message.data.type === 'preset-status').at(-1)?.data.preset

/** Calls the bridge from the host page, as the host component will (iframe.contentWindow.NexusEmbedBridge). */
function callBridge<K extends keyof NexusEmbedBridge>(
  page: Page,
  method: K,
  ...args: NexusEmbedBridge[K] extends (...a: infer A) => unknown ? A : never
): Promise<NexusEmbedBridge[K] extends (...a: never[]) => infer R ? R : never> {
  return page.evaluate(
    ([name, list]) => {
      const bridge = ((document.getElementById('builder') as HTMLIFrameElement).contentWindow as BridgeWindow).NexusEmbedBridge
      return (bridge[name] as (...a: unknown[]) => unknown)(...list)
    },
    [method, args] as [K, unknown[]],
  ) as never
}

/** The state of the legacy header preset button (#btnGlobalPreset), read from a window or the iframe. */
const legacyPresetButton = (target: Page | Frame) =>
  target.evaluate((): PresetButtonState => {
    const button = document.getElementById('btnGlobalPreset')!
    return {
      status: (button.dataset.status ?? null) as PresetButtonState['status'],
      title: button.title,
      warning: button.querySelector('i')!.textContent === '!',
      expanded: button.getAttribute('aria-expanded') === 'true',
    }
  })

/** Runs in the page or frame: every element under `selector` with its box (relative to the root) and key styles. */
function boxSnapshot(selector: string) {
  const root = document.querySelector(selector)!
  const origin = root.getBoundingClientRect()
  return [root, ...root.querySelectorAll('*')].map((element) => {
    const box = element.getBoundingClientRect()
    const style = getComputedStyle(element)
    // Empty boxes (SVG defs, hidden nodes) sit at the viewport origin, which is not the same point in both windows.
    const empty = box.width === 0 && box.height === 0
    return [
      element.tagName + (element.id ? `#${element.id}` : ''),
      empty ? '' : `${Math.round(box.x - origin.x)},${Math.round(box.y - origin.y)}`,
      `${Math.round(box.width)}x${Math.round(box.height)}`,
      element.checkVisibility({ visibilityProperty: true }) ? 'shown' : 'hidden',
      style.display,
      style.fontSize,
      style.fontFamily,
      style.fontWeight,
      style.color,
      style.backgroundColor,
    ].join(' | ')
  })
}

/** The box snapshot once it no longer changes (late renders such as the preset status run on timers). */
async function settledSnapshot(target: Page | Frame, selector: string): Promise<string[]> {
  let previous = await target.evaluate(boxSnapshot, selector)
  for (let attempt = 0; attempt < 20; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 250))
    const next = await target.evaluate(boxSnapshot, selector)
    if (next.join('\n') === previous.join('\n')) return next
    previous = next
  }
  throw new Error(`${selector} kept changing`)
}

/** The entries that differ between two snapshots, by position. */
function snapshotDiff(expected: string[], actual: string[]): string[] {
  const out: string[] = []
  for (let index = 0; index < Math.max(expected.length, actual.length); index++) {
    if (expected[index] !== actual[index]) out.push(`#${index}: ${expected[index] ?? '(none)'} ≠ ${actual[index] ?? '(none)'}`)
  }
  return out
}

/** A verified player in storage (common/player.js), so the legacy preset commands are enabled. */
const PLAYER_SEED = {
  'nexus.hall.owner.v1': 'a'.repeat(64),
  'nexus.hall.player': 'Embedder',
  'nexus.hall.handle-lookup.v1': JSON.stringify({ handle: '3-S2-1-1234567', player: 'Embedder', checkedAt: 1_765_000_000_000 }),
}

const EMPTY_STATUS: PresetButtonState = { status: 'empty', title: '저장된 프리셋이 없습니다.', warning: false, expanded: true }

/** Main window right after switching to 빌더 (recorded): the manager opens because no preset is applied. */
const ENTRY_BOOT: EntryState = {
  manager: true,
  presetExpanded: 'true',
  hof: false,
  feedback: false,
  feedbackView: null,
  feedbackCategory: '',
  admin: false,
  active: 'btnViewBuilder',
  presetStatus: 'empty',
  presetTitle: '저장된 프리셋이 없습니다.',
  presetMark: '',
}

interface EntryStep {
  step: string
  /** The user's action in the legacy main window. */
  main: (page: Page) => Promise<unknown>
  /** The same action in embed mode: inside the iframe, or the host calling the bridge. */
  embed: (page: Page, frame: Frame) => Promise<unknown>
  /** What changed, as recorded in the main window. */
  state: Partial<EntryState>
}

const escape = (page: Page) => page.keyboard.press('Escape')
const OPEN_MANAGER: EntryStep = {
  step: 'open the preset manager',
  main: (page) => page.locator('#btnGlobalPreset').click(),
  embed: (page) => page.locator('#hostPreset').click(),
  state: { manager: true, presetExpanded: 'true', active: 'DIV' },
}

/**
 * The builder's entry points in the main window, in the recorded order. The last two steps were
 * added later; the main-window test below checks them against the legacy main window.
 */
const ENTRY_STEPS: EntryStep[] = [
  {
    step: 'open the Hall of Fame from the manager',
    main: (page) => page.locator('#hofOpen').click(),
    embed: (_, frame) => frame.locator('#hofOpen').click(),
    state: { manager: false, presetExpanded: 'false', hof: true, active: 'hofDialog' },
  },
  { step: 'close the Hall of Fame', main: escape, embed: escape, state: { hof: false, active: 'btnGlobalPreset' } },
  OPEN_MANAGER,
  {
    step: 'open feedback from the manager',
    main: (page) => page.locator('#traitPresetFeedbackOpen').click(),
    embed: (_, frame) => frame.locator('#traitPresetFeedbackOpen').click(),
    state: { manager: false, presetExpanded: 'false', feedback: true, feedbackView: 'builder', feedbackCategory: 'builder', active: 'BUTTON' },
  },
  // Recorded right after the key press as 'BUTTON'; the dialog's close event then returns focus to the preset button.
  { step: 'close feedback', main: escape, embed: escape, state: { feedback: false, active: 'btnGlobalPreset' } },
  {
    step: 'open ADMIN from the manager',
    main: async (page) => {
      await page.locator('#btnGlobalPreset').click()
      await page.locator('#adminOpen').click()
    },
    embed: async (page, frame) => {
      await page.locator('#hostPreset').click()
      await frame.locator('#adminOpen').click()
    },
    state: { admin: true, active: 'nxAdminPassword' },
  },
  { step: 'close ADMIN', main: escape, embed: escape, state: { admin: false, active: 'BODY' } },
  OPEN_MANAGER,
  { step: 'close the manager', main: escape, embed: escape, state: { manager: false, presetExpanded: 'false', active: 'btnGlobalPreset' } },
  {
    step: 'leave the builder view',
    main: (page) => page.locator('#btnViewUnitboard').click(),
    embed: (page) => callBridge(page, 'deactivate'),
    state: { active: 'btnViewUnitboard' },
  },
  {
    step: 'enter the builder view again',
    main: (page) => page.locator('#btnViewBuilder').click(),
    embed: (page) => callBridge(page, 'openIfUnloaded'),
    state: { manager: true, presetExpanded: 'true', active: 'DIV' },
  },
  {
    step: 'close the manager with the preset button',
    main: (page) => page.locator('#btnGlobalPreset').click(),
    embed: (page) => page.locator('#hostPreset').click(),
    state: { manager: false, presetExpanded: 'false', active: 'btnGlobalPreset' },
  },
  // switchLayout('builder') opens the manager only when the builder pane was hidden.
  {
    step: 'select the builder view while it is shown',
    main: (page) => page.locator('#btnViewBuilder').click(),
    embed: (page) => callBridge(page, 'openIfUnloaded'),
    state: { active: 'btnViewBuilder' },
  },
]

/** Main-window focus targets in the legacy header, which embed mode leaves to the host. */
const HEADER_FOCUS = ['btnGlobalPreset', 'btnViewUnitboard', 'btnViewBuilder']

test.beforeEach(async ({ context }) => {
  await prepareContext(context)
})

/* ── Existing legacy modes: unchanged ── */

test.describe('existing legacy modes', () => {
  test('main window boots the nexus app, then the builder on 빌더', async ({ page }) => {
    const errors = trackErrors(page)
    const updateChecks = watchUpdateChecks(page)
    await page.goto('/site/')
    await waitForNexus(page)
    await expect.poll(() => updateChecks.length).toBeGreaterThan(0)
    let facts = await factsOf(page)
    expect(modeFacts(facts)).toEqual(BASELINE.main)
    expectCleanLegacy(facts)

    await page.locator('#btnViewBuilder').click()
    await waitForBuilder(page)
    facts = await factsOf(page)
    expect(modeFacts(facts)).toEqual(BASELINE['main → 빌더'])
    expectCleanLegacy(facts)
    expect(errors).toEqual([])
  })

  test('main window: the builder entry points behave as recorded', async ({ page }) => {
    const errors = trackErrors(page)
    await page.goto('/site/')
    await waitForNexus(page)
    await page.locator('#btnViewBuilder').click()
    await waitForBuilder(page)
    let expected = ENTRY_BOOT
    await expect.poll(() => page.evaluate(entryState)).toEqual(expected)
    for (const { step, main, state } of ENTRY_STEPS) {
      await main(page)
      expected = { ...expected, ...state }
      await expect.poll(() => page.evaluate(entryState), { message: step }).toEqual(expected)
    }
    expect(errors).toEqual([])
  })

  const MODES: [url: string, baseline: keyof typeof BASELINE, areas: ('nexus' | 'builder')[]][] = [
    ['/site/?dpsWindow=both', 'dpsWindow=both', ['builder']],
    ['/site/?dpsWindow=board', 'dpsWindow=board', ['builder']],
    ['/site/?dpsWindow=utility', 'dpsWindow=utility', ['builder']],
    ['/site/?nexusStandalone=build', 'nexusStandalone=build', ['nexus']],
    ['/site/?nexusStandalone=all&dpsWindow=both', 'nexusStandalone=all&dpsWindow=both', ['nexus', 'builder']],
    // Pop-out URLs derived from the embed iframe's location keep the flag: the pop-out mode wins.
    ['/site/?nexusEmbed=builder&dpsWindow=both', 'dpsWindow=both', ['builder']],
    ['/site/?nexusEmbed=builder&nexusStandalone=all&dpsWindow=both', 'nexusStandalone=all&dpsWindow=both', ['nexus', 'builder']],
    ['/site/?nexusEmbed=builder&nexusStandalone=build', 'nexusStandalone=build', ['nexus']],
  ]
  for (const [url, baseline, areas] of MODES) {
    test(`${url} boots as before`, async ({ page }) => {
      const errors = trackErrors(page)
      const updateChecks = watchUpdateChecks(page)
      await page.goto(url)
      if (areas.includes('nexus')) await waitForNexus(page)
      if (areas.includes('builder')) await waitForBuilder(page)
      await expect.poll(() => updateChecks.length).toBeGreaterThan(0)
      const facts = await factsOf(page)
      expect(modeFacts(facts)).toEqual(BASELINE[baseline])
      expectCleanLegacy(facts)
      expect(errors).toEqual([])
    })
  }
})

/* ── Embed mode ── */

test.describe('embed mode (?nexusEmbed=builder in a same-origin iframe)', () => {
  test('boots only the builder, with main-window semantics, and reports ready', async ({ page }) => {
    const errors = trackErrors(page)
    const updateChecks = watchUpdateChecks(page)
    const frame = await openEmbed(page)
    const mountedAt = Date.now()

    expect(await hostMessages(page)).toEqual([
      { data: { source: 'nexus-embed', type: 'ready', version: 1, preset: EMPTY_STATUS }, origin: ORIGIN, fromFrame: true },
    ])

    const facts = await factsOf(frame)
    const mainBuilder = BASELINE['main → 빌더']
    expect(modeFacts(facts)).toEqual({
      ...mainBuilder,
      html: 'nexus-builder-active nexus-embed-builder',
      // Main-window builder minus the legacy header and its preset button.
      visible: EMBED_VISIBLE,
      // No nexus scripts; the builder list gains admin.js, as in the standalone builder.
      scripts: ['/site/common/embed-bridge.js', ...I18N, ...builderBoot(true)],
      storageWrites: BUILDER_WRITES,
      nexusReady: false,
    })
    expect(facts.embedMode).toBe('builder')
    expect(facts.embedBridge).toBe('object')
    expect(facts.bootErrors).toEqual([null, null])
    expect(facts.errors).toEqual([])

    // The builder fills the iframe; nothing of the nexus layout shows.
    const layout = await frame.evaluate(() => {
      const pane = document.getElementById('buildDirectPane')!.getBoundingClientRect()
      const shown = [...document.body.children].filter((element) => {
        const box = element.getBoundingClientRect()
        // The idle nexus recipe tooltip is transparent, as in every legacy mode.
        return element.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && box.width > 0 && box.height > 0
      })
      return { pane: [pane.x, pane.y, pane.width, pane.height], viewport: [0, 0, innerWidth, innerHeight], shown: shown.map((element) => element.id) }
    })
    expect(layout.pane).toEqual(layout.viewport)
    expect(layout.viewport).toEqual([0, 0, 1600, 960])
    expect(layout.shown).toEqual(['buildDirectPane'])

    // The nexus app never ran: none of its keys were written by anyone.
    expect(
      await page.evaluate(() => ['nexusSaveData', 'nexusFavorites', 'nexusLastMainView'].map((key) => localStorage.getItem(key))),
    ).toEqual([null, null, null])

    // No update polling or auto-reload: not on the timer, not on focus, not when called.
    await frame.evaluate(() => {
      window.dispatchEvent(new Event('focus'))
      document.dispatchEvent(new Event('visibilitychange'))
      ;(window as unknown as { nexusCheckIndexUpdate(): void }).nexusCheckIndexUpdate()
    })
    await page.waitForTimeout(Math.max(0, mountedAt + 2500 - Date.now()))
    expect(updateChecks).toEqual([])
    expect(await callBridge(page, 'isReady')).toBe(true)
    expect(await callBridge(page, 'getBootError')).toBeNull()
    expect(errors).toEqual([])
  })

  test('the host preset button toggles the manager; preset-status follows the legacy button', async ({ page }) => {
    const errors = trackErrors(page)
    const frame = await openEmbed(page, { seed: PLAYER_SEED })
    const overlay = frame.locator('#traitPresetManagerOverlay')
    const toggled = () => page.evaluate(() => (window as unknown as HostWindow).__toggled)
    await expect(overlay).toBeVisible()

    await page.locator('#hostPreset').click()
    expect(await toggled()).toBe(false)
    await expect(overlay).toBeHidden()
    await expect.poll(() => lastPresetStatus(page)).toEqual({ ...EMPTY_STATUS, expanded: false })
    // Legacy returns focus to the header button when the toggle closes the manager.
    await expect.poll(() => countMessages(page, 'focus-preset-button')).toBe(1)

    // Opening moves keyboard focus into the manager inside the iframe, so Escape closes it.
    await page.locator('#hostPreset').click()
    expect(await toggled()).toBe(true)
    await expect(overlay).toBeVisible()
    await expect.poll(() => lastPresetStatus(page)).toEqual(EMPTY_STATUS)
    await page.keyboard.press('Escape')
    await expect(overlay).toBeHidden()
    await expect.poll(() => countMessages(page, 'focus-preset-button')).toBe(2)
    await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe('hostPreset')

    // Save a preset through the legacy manager: the status leaves 'empty'.
    expect(await callBridge(page, 'togglePresetManager')).toBe(true)
    await frame.locator('#traitPresetName').fill('Embed preset')
    await frame.locator('[data-action="saveTraitPreset"]').click()
    await expect.poll(async () => (await legacyPresetButton(frame)).status).not.toBe('empty')
    const saved = await legacyPresetButton(frame)
    await expect.poll(() => lastPresetStatus(page)).toEqual(saved)

    // Close the manager, then edit a value: legacy detects the change.
    await frame.locator('#traitPresetName').press('Escape')
    await expect(overlay).toBeHidden()
    await frame.locator('#round').fill('57')
    await expect.poll(async () => (await legacyPresetButton(frame)).status).toBe('changed')
    const changed = await legacyPresetButton(frame)
    expect(changed.title).toMatch(/^프리셋 업데이트 감지됨 · /)
    await expect.poll(() => lastPresetStatus(page)).toEqual(changed)
    expect(await callBridge(page, 'getPresetStatus')).toEqual(changed)

    // Every message came from the iframe on this origin, tagged; no second ready, no boot error.
    const all = await hostMessages(page)
    expect(all.every((message) => message.fromFrame && message.origin === ORIGIN && message.data.source === 'nexus-embed')).toBe(true)
    expect(all.filter((message) => message.data.type === 'ready')).toHaveLength(1)
    expect(all.filter((message) => message.data.type === 'boot-error')).toHaveLength(0)
    expect((await factsOf(frame)).errors).toEqual([])
    expect(errors).toEqual([])
  })

  test('Hall of Fame, feedback and ADMIN behave as in the main window', async ({ page }) => {
    const errors = trackErrors(page)
    const frame = await openEmbed(page)
    // Focus stays inside the iframe; where the main window focuses its header preset button, the
    // bridge asks the host to focus its own.
    const embedState = async () => {
      const { active: _, ...rest } = await frame.evaluate(entryState)
      return rest
    }
    const focusRequests = () => countMessages(page, 'focus-preset-button')
    const focusOf = () => focusIn(page, frame)

    let expected = ENTRY_BOOT
    let focused = 0
    await expect.poll(embedState).toEqual(withoutFocus(expected))
    for (const { step, embed, state } of ENTRY_STEPS) {
      await embed(page, frame)
      expected = { ...expected, ...state }
      if (state.active === 'btnGlobalPreset') focused++
      await expect.poll(embedState, { message: step }).toEqual(withoutFocus(expected))
      await expect.poll(focusRequests, { message: step }).toBe(focused)
      // Focus on a builder element is the same element inside the iframe, which then holds the
      // host's focus; focus on the header preset button is the host's own button.
      if (expected.active === 'btnGlobalPreset') await expect.poll(async () => (await focusOf()).host, { message: step }).toBe('hostPreset')
      else if (!HEADER_FOCUS.includes(String(expected.active))) await expect.poll(focusOf, { message: step }).toEqual({ host: 'builder', frame: expected.active })
    }

    // Leaving the builder view also closes the Hall of Fame, without a focus request.
    expect(await callBridge(page, 'togglePresetManager')).toBe(true)
    await frame.locator('#hofOpen').click()
    await expect.poll(embedState).toEqual(withoutFocus({ ...expected, manager: false, presetExpanded: 'false', hof: true }))
    await callBridge(page, 'deactivate')
    expect(await embedState()).toEqual(withoutFocus({ ...expected, manager: false, presetExpanded: 'false' }))
    expect(await frame.evaluate(() => [document.getElementById('buildDirectPane')!.hidden, document.documentElement.classList.contains('nexus-builder-active')])).toEqual([true, false])
    expect(await callBridge(page, 'openIfUnloaded')).toBe(true)
    expect(await frame.evaluate(() => [document.getElementById('buildDirectPane')!.hidden, document.documentElement.classList.contains('nexus-builder-active')])).toEqual([false, true])
    await page.waitForTimeout(200)
    expect(await focusRequests()).toBe(focused)
    expect((await factsOf(frame)).errors).toEqual([])
    expect(errors).toEqual([])
  })

  test('the host can hide the iframe between visits without breaking the layout', async ({ page }) => {
    const errors = trackErrors(page)
    const frame = await openEmbed(page)
    await callBridge(page, 'deactivate')
    await page.evaluate(() => document.getElementById('builder')!.classList.add('is-hidden'))
    await page.waitForTimeout(300)
    await page.evaluate(() => document.getElementById('builder')!.classList.remove('is-hidden'))
    expect(await callBridge(page, 'openIfUnloaded')).toBe(true)
    await expect.poll(async () => (await factsOf(frame)).builderLayout).toBe('is-pc-landscape')
    expect(await frame.locator('.mobile-page').count()).toBe(0)
    await expect(frame.locator('.col-left')).toBeVisible()
    await expect(frame.locator('#hofOpen')).toBeVisible()
    expect(errors).toEqual([])
  })

  test('font scale and language follow the host', async ({ page }) => {
    const errors = trackErrors(page)
    const frame = await openEmbed(page)
    const scales = () =>
      frame.evaluate(() => [
        document.getElementById('buildDirectPane')!.style.getPropertyValue('--app-font-scale'),
        document.documentElement.style.getPropertyValue('--fs-scale'),
      ])

    // A change made by the host window arrives as a storage event.
    await page.evaluate(() => localStorage.setItem('nexusFontScaleV2', '1.5'))
    await expect.poll(scales).toEqual(['1.50', '1.5'])

    // setFontScale applies synchronously (same task), clamped like the legacy host.
    const applied = await page.evaluate(() => {
      const frameWindow = (document.getElementById('builder') as HTMLIFrameElement).contentWindow as BridgeWindow
      const read = () => [
        frameWindow.document.getElementById('buildDirectPane')!.style.getPropertyValue('--app-font-scale'),
        frameWindow.document.documentElement.style.getPropertyValue('--fs-scale'),
      ]
      const bridge = frameWindow.NexusEmbedBridge
      return [
        [bridge.setFontScale(1.25), ...read()],
        [bridge.setFontScale(9), ...read()],
        [bridge.setFontScale(0.1), ...read()],
        [bridge.setFontScale(Number.NaN), ...read()],
        [bridge.setFontScale('1.1' as unknown as number), ...read()],
      ]
    })
    expect(applied).toEqual([
      [true, '1.25', '1.25'],
      [true, '2.00', '2'],
      [true, '0.80', '0.8'],
      [false, '0.80', '0.8'],
      [false, '0.80', '0.8'],
    ])

    const heading = frame.locator('.basic-goal-brand-copy strong')
    await expect(heading).toHaveText('기본 설정')
    await page.evaluate(() => localStorage.setItem('nexusLanguage', 'en'))
    await expect(heading).toHaveText('Basic Settings')
    expect(await frame.evaluate(() => [document.documentElement.lang, document.documentElement.classList.contains('nexus-lang-en')])).toEqual(['en', true])
    // The preset button's title is translated like the rest of the legacy UI.
    await expect.poll(() => lastPresetStatus(page)).toEqual({ ...EMPTY_STATUS, title: 'No saved presets.' })

    await page.evaluate(() => localStorage.setItem('nexusLanguage', 'ko'))
    await expect(heading).toHaveText('기본 설정')
    await expect.poll(() => lastPresetStatus(page)).toEqual(EMPTY_STATUS)

    // The iframe follows these keys but never writes them.
    const writes = (await factsOf(frame)).storageWrites
    expect(writes).not.toContain('nexusFontScaleV2')
    expect(writes).not.toContain('nexusLanguage')
    expect(errors).toEqual([])
  })

  test('prepareWindow saves synchronously and pop-outs boot from the saved state', async ({ page, context }) => {
    const errors = trackErrors(page)
    const frame = await openEmbed(page)
    expect(await callBridge(page, 'togglePresetManager')).toBe(false)

    const saved = await frame.evaluate(() => {
      const round = () => JSON.parse(localStorage.getItem('gbd_dps_calculator:personal_state') ?? 'null')?.values?.round ?? null
      const input = document.getElementById('round') as HTMLInputElement
      input.value = '57'
      input.dispatchEvent(new Event('input', { bubbles: true }))
      const before = round()
      const prepared = (window as unknown as BridgeWindow).NexusEmbedBridge.prepareWindow()
      return { before, prepared, after: round() }
    })
    expect(saved).toEqual({ before: null, prepared: true, after: '57' })

    // From the host header: prepareWindow() and window.open() in one click handler.
    const hostPopup = page.waitForEvent('popup')
    await frame.locator('#round').fill('58')
    await page.locator('#hostPopout').click()
    const both = await hostPopup
    expect(await page.evaluate(() => (window as unknown as HostWindow).__prepared)).toBe(true)
    await waitForBuilder(both)
    expect(await both.locator('#round').inputValue()).toBe('58')
    expect(modeFacts(await factsOf(both))).toMatchObject({ windowMode: 'builder', standaloneView: 'both' })

    // From inside the builder: a URL derived from the iframe location still opens the pop-out mode.
    const framePopup = context.waitForEvent('page')
    await frame.evaluate(() => {
      const url = new URL(location.href)
      url.searchParams.set('dpsWindow', 'utility')
      window.open(url.href, '_blank', 'popup=yes,width=480,height=690')
    })
    const utility = await framePopup
    await waitForBuilder(utility)
    const facts = await factsOf(utility)
    // The embedded builder already created the client id, so the pop-out does not write it again.
    expect(modeFacts(facts)).toEqual({ ...BASELINE['dpsWindow=utility'], storageWrites: ['gbd_dps_calculator:trait_preset_status'] })
    expectCleanLegacy(facts)
    expect(await utility.locator('#round').inputValue()).toBe('58')
    expect(errors).toEqual([])
  })

  test('a failed builder boot posts boot-error with the legacy code', async ({ page }) => {
    await page.route('**/site/build/hall.css*', (route) => route.fulfill({ status: 404, body: 'missing' }))
    const frame = await openEmbed(page, { waitReady: false })
    const [failure] = await waitForMessages(page, 'boot-error', 1)
    expect(failure).toEqual({ data: { source: 'nexus-embed', type: 'boot-error', code: 'E1004' }, origin: ORIGIN, fromFrame: true })
    await expect(frame.locator('#dpsBootScreen')).toHaveAttribute('data-error', 'E1004')
    expect(await callBridge(page, 'isReady')).toBe(false)
    expect(await callBridge(page, 'getBootError')).toBe('E1004')
    expect(await callBridge(page, 'togglePresetManager')).toBe(false)
    expect(await callBridge(page, 'prepareWindow')).toBe(false)
    expect((await hostMessages(page)).map((message) => message.data.type)).toEqual(['boot-error'])
  })

  test('opened at top level, the embed URL shows the bare builder and stays silent', async ({ page }) => {
    const errors = trackErrors(page)
    const updateChecks = watchUpdateChecks(page)
    await page.addInitScript(() => {
      const w = window as unknown as { __posted: unknown[] }
      w.__posted = []
      const post = window.postMessage.bind(window)
      window.postMessage = ((message: unknown, options?: unknown) => {
        w.__posted.push(message)
        return post(message, options as WindowPostMessageOptions)
      }) as typeof window.postMessage
    })
    await page.goto(EMBED_URL)
    await waitForBuilder(page)
    await page.waitForFunction(() => ((window as unknown as BridgeWindow).NexusEmbedBridge?.isReady() ?? false) === true)
    const facts = await factsOf(page)
    expect(modeFacts(facts)).toMatchObject({ windowMode: 'main', html: 'nexus-builder-active nexus-embed-builder', visible: EMBED_VISIBLE, nexusReady: false, builderReady: true })
    expect(facts.errors).toEqual([])
    // Closing the manager returns focus to the legacy preset button, which has no host to forward to.
    expect(await page.evaluate(() => (window as unknown as BridgeWindow).NexusEmbedBridge.togglePresetManager())).toBe(false)
    await expect(page.locator('#traitPresetManagerOverlay')).toBeHidden()
    await page.waitForTimeout(1500)
    expect(await page.evaluate(() => (window as unknown as { __posted: unknown[] }).__posted)).toEqual([])
    expect(updateChecks).toEqual([])
    expect(errors).toEqual([])
  })

  const PARITY: [name: string, seed: Record<string, string>][] = [
    ['Korean, no stored font scale', {}],
    ['English, font scale 1.3', { nexusLanguage: 'en', nexusFontScaleV2: '1.3' }],
  ]
  for (const [name, seed] of PARITY) {
    test(`renders the builder exactly as the main window does (${name})`, async ({ page, browser }) => {
      const errors = trackErrors(page)
      const main = await openMainBuilder(browser, seed)
      const paneSize = await main.page.evaluate(() => {
        const box = document.getElementById('buildDirectPane')!.getBoundingClientRect()
        return [box.width, box.height] as const
      })
      const mainPane = await settledSnapshot(main.page, '#buildDirectPane')
      const mainButton = await legacyPresetButton(main.page)
      const mainRoot = await main.page.evaluate(rootFacts)
      await main.page.locator('#traitPresetFeedbackOpen').click()
      const mainDialog = await settledSnapshot(main.page, '#creatorInfoDialog')
      expect(main.errors).toEqual([])
      await main.context.close()

      // The same storage, in an iframe of the main window's pane size.
      const frame = await openEmbed(page, { seed, size: paneSize })
      const ready = (await waitForMessages(page, 'ready', 1))[0]!
      // The host draws its preset button from what the legacy header button showed.
      expect(ready.data.preset).toEqual(mainButton)
      const embedPane = await settledSnapshot(frame, '#buildDirectPane')
      expect(mainPane.length).toBeGreaterThan(1000)
      expect(snapshotDiff(mainPane, embedPane).slice(0, 10)).toEqual([])

      // Deliberate difference: the legacy nexus boot resets <html lang> to 'ko' even in English;
      // embed mode does not run it, so lang follows the language shown.
      const english = seed.nexusLanguage === 'en'
      expect(mainRoot.lang).toBe('ko')
      expect(await frame.evaluate(rootFacts)).toEqual({ ...mainRoot, html: [...mainRoot.html, 'nexus-embed-builder'].sort(), lang: english ? 'en' : 'ko' })
      expect(mainRoot.fsScale).toBe(english ? '1.3' : '')

      // Dialogs live outside the pane and size against the viewport: compare at the main window's size.
      await page.addStyleTag({ content: `#hostBar{display:none}#builder{width:${VIEWPORT.width}px;height:${VIEWPORT.height}px}` })
      await frame.locator('#traitPresetFeedbackOpen').click()
      const embedDialog = await settledSnapshot(frame, '#creatorInfoDialog')
      expect(mainDialog.length).toBeGreaterThan(50)
      expect(snapshotDiff(mainDialog, embedDialog).slice(0, 10)).toEqual([])
      expect((await factsOf(frame)).errors).toEqual([])
      expect(errors).toEqual([])
    })
  }

  test('boots with an applied preset like the main window', async ({ page }) => {
    const errors = trackErrors(page)
    // Main window: save a preset in the manager, then load the page again.
    await openHost(page)
    await seedStorage(page, PLAYER_SEED)
    await page.goto('/site/')
    await waitForNexus(page)
    await page.locator('#btnViewBuilder').click()
    await waitForBuilder(page)
    await page.locator('#traitPresetName').fill('Applied')
    await page.locator('[data-action="saveTraitPreset"]').click()
    await expect.poll(async () => (await legacyPresetButton(page)).status).not.toBe('empty')
    await page.reload()
    // nexusLastMainView is 'builder' now, so the builder boots with the nexus app.
    await waitForNexus(page)
    await waitForBuilder(page)
    const mainBoot = await page.evaluate(entryState)
    expect(mainBoot.manager).toBe(false)
    await page.locator('#btnViewUnitboard').click()
    await page.locator('#btnViewBuilder').click()
    const mainReentry = await page.evaluate(entryState)

    const frame = await openEmbed(page)
    const ready = (await waitForMessages(page, 'ready', 1))[0]!
    expect(ready.data.preset).toEqual(await legacyPresetButton(frame))
    expect(ready.data.preset).toMatchObject({ status: mainBoot.presetStatus, title: mainBoot.presetTitle, expanded: false })
    expect(withoutFocus(await frame.evaluate(entryState))).toEqual(withoutFocus(mainBoot))
    await callBridge(page, 'deactivate')
    expect(await callBridge(page, 'openIfUnloaded')).toBe(false)
    expect(withoutFocus(await frame.evaluate(entryState))).toEqual(withoutFocus(mainReentry))
    expect(errors).toEqual([])
  })

  test('leaving the builder view while it boots behaves as in the main window', async ({ page, context }) => {
    const errors = trackErrors(page)
    // Slow the last builder script, so the builder is still booting when the user leaves.
    await context.route(/\/site\/build\/hall\.js/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1000))
      await route.continue()
    })
    await page.goto('/site/')
    await waitForNexus(page)
    await page.locator('#btnViewBuilder').click()
    await page.locator('#btnViewUnitboard').click()
    expect(await page.evaluate(() => (window as BootFlags).__dpsAppReady === true)).toBe(false)
    await waitForBuilder(page)
    const mainAway = await page.evaluate(entryState)
    await page.locator('#btnViewBuilder').click()
    const mainBack = await page.evaluate(entryState)
    expect([mainAway.manager, mainBack.manager, mainBack.active]).toEqual([false, true, 'DIV'])

    // Embed: the host leaves right after the iframe's DOMContentLoaded, long before the builder is ready.
    type EarlyWindow = Partial<BridgeWindow> & { __early?: unknown }
    await context.addInitScript(() => {
      if (!location.search.includes('nexusEmbed=builder')) return
      const w = window as unknown as EarlyWindow
      const leave = () => {
        const bridge = w.NexusEmbedBridge
        if (!bridge) return void setTimeout(leave)
        w.__early = { ready: bridge.isReady(), toggled: bridge.togglePresetManager(), prepared: bridge.prepareWindow(), preset: bridge.getPresetStatus() }
        bridge.deactivate()
      }
      document.addEventListener('DOMContentLoaded', () => setTimeout(leave))
    })
    const frame = await openEmbed(page, { waitReady: false })
    await expect
      .poll(() => frame.evaluate(() => (window as unknown as EarlyWindow).__early ?? null))
      .toEqual({ ready: false, toggled: false, prepared: false, preset: { status: null, title: '', warning: false, expanded: false } })
    const ready = (await waitForMessages(page, 'ready', 1))[0]!
    expect(ready.data.preset).toEqual({ ...EMPTY_STATUS, expanded: false })
    expect(withoutFocus(await frame.evaluate(entryState))).toEqual(withoutFocus(mainAway))
    expect(await callBridge(page, 'openIfUnloaded')).toBe(true)
    expect(withoutFocus(await frame.evaluate(entryState))).toEqual(withoutFocus(mainBack))
    await expect.poll(() => focusIn(page, frame)).toEqual({ host: 'builder', frame: 'DIV' })
    expect(errors).toEqual([])
  })

  test('an iframe mounted hidden lays the builder out like a legacy window resized from mobile size', async ({ page, browser }) => {
    const errors = trackErrors(page)
    const frame = await openEmbed(page, { hidden: true, size: [1600, 952], waitReady: false })
    // Booting in a display:none iframe measures a 0×0 viewport: the legacy mobile layout.
    await frame.waitForFunction(() => (window as BootFlags).__dpsAppReady === true && (window as BootFlags).__dpsResponsiveLayoutReady === true, undefined, { polling: 100 })
    expect(await frame.evaluate(() => document.getElementById('buildDirectBody')!.classList.contains('is-mobile'))).toBe(true)
    await page.evaluate(() => document.getElementById('builder')!.classList.remove('is-hidden'))
    await waitForMessages(page, 'ready', 1)
    await expect.poll(async () => (await factsOf(frame)).builderLayout).toBe('is-pc-landscape')
    expect(modeFacts(await factsOf(frame)).visible).toEqual(EMBED_VISIBLE)
    const shown = await settledSnapshot(frame, '#buildDirectPane')

    // A legacy main window that laid the builder out at a phone size, then was resized to this pane size.
    // Any resize or input also swaps the native selects for the legacy custom select buttons there.
    const main = await openMainBuilder(browser)
    await main.page.setViewportSize({ width: 390, height: 844 })
    await expect.poll(() => main.page.evaluate(() => document.getElementById('buildDirectBody')!.classList.contains('is-mobile'))).toBe(true)
    await main.page.setViewportSize(VIEWPORT)
    await expect.poll(async () => (await factsOf(main.page)).builderLayout).toBe('is-pc-landscape')
    const mainPane = await settledSnapshot(main.page, '#buildDirectPane')
    expect(await main.page.locator('.app-select-trigger').count()).toBeGreaterThan(100)
    await main.context.close()
    expect(snapshotDiff(mainPane, shown).slice(0, 10)).toEqual([])
    expect((await factsOf(frame)).errors).toEqual([])
    expect(errors).toEqual([])
  })
})
