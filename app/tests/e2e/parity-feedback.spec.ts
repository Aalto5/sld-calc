/**
 * Parity of the feedback dialog (index.html dialog#creatorInfoDialog, common/feedback.js) and
 * the header's player chip with the player editor in its popover (common/player.js mountChip,
 * buildPlayerPop, bindProfileEditor): the legacy site and the app are driven step by step with
 * the same scripted Worker, and after each step the dialog's, chip's and popover's DOM and
 * pixels, the toasts, the nexus.hall.* storage and the API requests must be the same.
 * Since V6 the player verifies with the chip (#btnGlobalPlayer); the dialog, opened with
 * #btnGlobalFeedback, sends as that player.
 *
 * The tests run on 127.0.0.1, where legacy has no entry gate (only nxsweb.github.io has it), as
 * the app: without a player the chip reads 플레이어 인증.
 */
import type { Page, Request } from '@playwright/test'
import {
  API_ORIGIN,
  API_PREFIX,
  DEFAULT_CLOCK_TIME,
  expect,
  expectRegionParity,
  expectVisualParity,
  forEachViewport,
  gotoApp,
  gotoLegacy,
  readStorage,
  test,
  undoLegacyLangBug,
  type ApiReply,
  type ApiStubs,
  type SnapshotOptions,
  type StorageSeed,
} from './helpers'

const NOW = Date.parse(DEFAULT_CLOCK_TIME)
const TOKEN = '0123456789abcdef'.repeat(4)
const PROOF = 'f'.repeat(64)
const HANDLE = '3-S2-1-1234567'
const PLAYER = 'Tester'
// 40 characters, the longest name legacy stores.
const LONG_NAME = 'AVeryLongPlayerNameThatFillsTheSummary40'
const OWNER_KEY = 'nexus.hall.owner.v1'
const HALL_KEYS = [OWNER_KEY, 'nexus.hall.player', 'nexus.hall.handle-lookup.v1']

/* ── Scripted Worker (both contexts call the same stubs) ── */

interface Script {
  auth: { state: 'up' | 'down' | 'unknown'; emergency: boolean; outageSince: number }
  /** The restriction in POST /auth-status answers (null = none). */
  restriction: unknown
  lookup: (body: { handle: string; emergencyCode?: string }) => ApiReply | Promise<ApiReply>
  feedback: () => ApiReply | Promise<ApiReply>
}

const UP = { state: 'up', emergency: false, outageSince: 0 } as const

function lookupOk(body: { handle: string; emergencyCode?: string }): ApiReply {
  if (typeof body.emergencyCode === 'string') return { json: { handle: 'TEMP', player: '임시 사용자', checkedAt: NOW, proof: PROOF } }
  return { json: { handle: body.handle, player: PLAYER, checkedAt: NOW, proof: PROOF } }
}

const script: Script = { auth: { ...UP }, restriction: null, lookup: lookupOk, feedback: () => ({ json: { ok: true } }) }

function resetScript(): void {
  Object.assign(script, { auth: { ...UP }, restriction: null, lookup: lookupOk, feedback: () => ({ json: { ok: true } }) })
}

const stubs: ApiStubs = {
  'GET /auth-status': () => ({ json: { ...script.auth, checkedAt: NOW } }),
  'POST /auth-status': () => ({ json: { ...script.auth, checkedAt: NOW, restriction: script.restriction } }),
  'POST /handle-lookup': (request) => script.lookup(request.postDataJSON()),
  'POST /feedback': () => script.feedback(),
}

/** A reply both apps wait for until the test releases it (the sending state). */
function gate(): { reply: () => Promise<ApiReply>; release: (reply: ApiReply) => void } {
  let release!: (reply: ApiReply) => void
  const promise = new Promise<ApiReply>((resolve) => (release = resolve))
  return { reply: () => promise, release }
}

test.use({
  apiStubs: stubs,
  // Error replies (404, 500) make Chrome log "Failed to load resource" on both sides.
  allowPageErrors: [/Failed to load resource/],
})
test.beforeEach(() => resetScript())

/* ── Seeds ── */

function identity(handle: string, player: string, checkedAt = NOW - 60_000): StorageSeed {
  const history = handle === 'TEMP' ? [] : [{ handle, player, checkedAt }]
  return {
    [OWNER_KEY]: TOKEN,
    'nexus.hall.player': player,
    'nexus.hall.handle-lookup.v1': { handle, player, checkedAt, proof: PROOF, proofCheckedAt: checkedAt, nicknameHistory: history },
  }
}

/* ── Both sides ── */

interface ApiCall {
  method: string
  path: string
  body: unknown
}

interface Side {
  readonly label: 'legacy' | 'app'
  readonly page: Page
  readonly calls: ApiCall[]
}

function apiCall(request: Request): ApiCall | null {
  const url = new URL(request.url())
  if (url.origin !== API_ORIGIN || request.method() === 'OPTIONS') return null
  let body: unknown = request.postData()
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body)
    } catch {
      /* keep the text */
    }
  }
  // The feedback body's version is compared too: the app takes legacy's APP_VERSION at build time.
  return { method: request.method(), path: url.pathname.slice(API_PREFIX.length) + url.search, body }
}

function side(label: Side['label'], page: Page): Side {
  const calls: ApiCall[] = []
  page.on('request', (request) => {
    const call = apiCall(request)
    if (call) calls.push(call)
  })
  return { label, page, calls }
}

async function boot(legacyPage: Page, appPage: Page, lang: Lang): Promise<[Side, Side]> {
  const legacy = side('legacy', legacyPage)
  const app = side('app', appPage)
  await gotoLegacy(legacyPage)
  await gotoApp(appPage, '/')
  if (lang === 'en') {
    await legacyPage.waitForFunction(() => document.documentElement.classList.contains('nexus-lang-en'))
    await expect(legacyPage.locator('#feedbackTitle')).toHaveText('Feedback')
    await expect(appPage.locator('#feedbackTitle')).toHaveText('Feedback')
    // The chip's label is in the generic sans-serif, whose font follows lang.
    await undoLegacyLangBug(legacyPage)
  }
  return [legacy, app]
}

async function openDialog(s: Side): Promise<void> {
  await s.page.locator('#btnGlobalFeedback').click()
  await expect(s.page.locator(DIALOG)).toBeVisible()
  // Keep the pointer off the dialog, so no hover style depends on where the trigger was.
  await s.page.mouse.move(1, 1)
}

async function both(sides: readonly Side[], step: (s: Side) => Promise<void>): Promise<void> {
  for (const s of sides) await step(s)
}

/* ── Comparisons ── */

const DIALOG = '#creatorInfoDialog'
const CHIP = '#btnGlobalPlayer'
const POP = '#nexusPlayerPop'

const SNAPSHOT: SnapshotOptions = {
  // Legacy moves #toastRoot into the open modal; toasts are compared on their own.
  ignoreSelectors: ['#toastRoot'],
  includeAttributes: [
    'name', 'placeholder', 'alt', 'maxlength', 'inputmode', 'autocomplete', 'required', 'rows', 'width', 'height', 'loading', 'decoding',
    'target', 'rel', 'open', 'focusable', 'viewbox', 'fill', 'stroke', 'stroke-width', 'stroke-linejoin', 'stroke-linecap', 'd', 'cx', 'cy', 'r', 'rx',
  ],
  // The fields' values live in DOM properties (legacy never writes value attributes).
  includeProperties: ['value', 'checked'],
}

/** While shooting: no toasts (compared separately). */
const SHOT_STYLE = '#toastRoot { visibility: hidden !important; }'

interface ToastView {
  type: string
  title: string
  text: string
}

async function toasts(page: Page): Promise<ToastView[]> {
  return page.locator('#toastRoot > .toast:not([data-dismissed])').evaluateAll((items) =>
    items.map((item) => ({
      type: ['ok', 'warn', 'err'].filter((type) => item.classList.contains(type)).join(' '),
      title: item.querySelector('.toast-copy strong')?.textContent ?? '',
      text: item.querySelector('.toast-copy span')?.textContent ?? '',
    })),
  )
}

/** The three identity keys; the owner token is random per browser, so only its format counts. */
async function hallStorage(page: Page): Promise<Record<string, string>> {
  const values = await readStorage(page, { keys: HALL_KEYS })
  if (values[OWNER_KEY] !== undefined) values[OWNER_KEY] = /^[a-f0-9]{64}$/.test(values[OWNER_KEY]) ? '<64 hex>' : values[OWNER_KEY]
  return values
}

async function imagesLoaded(page: Page): Promise<void> {
  await page.waitForFunction((selector) => {
    const dialog = document.querySelector(selector) as HTMLDialogElement | null
    return !dialog?.open || [...dialog.querySelectorAll('img')].every((img) => img.complete && img.naturalWidth > 0)
  }, DIALOG)
}

async function expectSameState(legacy: Side, app: Side, name: string, options: { toasts?: ToastView[] } = {}): Promise<void> {
  await test.step(`state: ${name}`, async () => {
    // Requests: everything since load, in order (method, path, body).
    await expect.poll(() => app.calls, { message: `${name}: API requests`, timeout: 10_000 }).toEqual(legacy.calls)
    expect(await hallStorage(app.page), `${name}: nexus.hall.* storage`).toEqual(await hallStorage(legacy.page))
    await expectRegionParity(legacy.page, app.page, DIALOG, SNAPSHOT)
    await expectRegionParity(legacy.page, app.page, CHIP, SNAPSHOT)
    // The popover is built on the chip's first click and then stays.
    const built = await legacy.page.locator(POP).count()
    expect(await app.page.locator(POP).count(), `${name}: popover built`).toBe(built)
    if (built) await expectRegionParity(legacy.page, app.page, POP, SNAPSHOT)
    const legacyToasts = await toasts(legacy.page)
    // Earlier toasts may still be on screen: the step's own are the newest.
    if (options.toasts) expect(legacyToasts.slice(-options.toasts.length), `${name}: legacy toasts`).toEqual(options.toasts)
    await expect.poll(() => toasts(app.page), { message: `${name}: toasts` }).toEqual(legacyToasts)
    const open = await legacy.page.locator(DIALOG).isVisible()
    expect(await app.page.locator(DIALOG).isVisible(), `${name}: dialog open`).toBe(open)
    if (open) {
      await imagesLoaded(legacy.page)
      await imagesLoaded(app.page)
      await expectVisualParity(legacy.page, app.page, { selector: DIALOG, style: SHOT_STYLE, name: `${name} dialog` })
    }
    const popOpen = await legacy.page.locator(POP).isVisible()
    expect(await app.page.locator(POP).isVisible(), `${name}: popover open`).toBe(popOpen)
    if (popOpen) {
      // Legacy places the popover synchronously when it (re)draws: in English the chip's label is
      // still Korean then (renderChip writes it, the translator swaps it a microtask later), so
      // its arrow and position are off by the width difference until the next placement. A resize
      // makes legacy place it again from what it shows; the app's placement is compared as is.
      if (await legacy.page.evaluate(() => document.documentElement.classList.contains('nexus-lang-en'))) {
        await legacy.page.evaluate(() => window.dispatchEvent(new Event('resize')))
      }
      await expectVisualParity(legacy.page, app.page, { selector: POP, style: SHOT_STYLE, name: `${name} popover` })
    }
  })
}

/* ── Steps ── */

const editor = (page: Page) => page.locator(`${POP} [data-player-editor-root]`)

async function openPop(s: Side): Promise<void> {
  await s.page.locator(CHIP).click()
  await expect(s.page.locator(POP)).toBeVisible()
  await s.page.mouse.move(1, 1)
}

async function closePop(s: Side): Promise<void> {
  await s.page.keyboard.press('Escape')
  await expect(s.page.locator(POP)).toBeHidden()
}

async function lookUp(s: Side, value: string): Promise<void> {
  await editor(s.page).locator('[data-player-handle]').fill(value)
  await editor(s.page).locator('[data-player-lookup]').click()
}

async function fillForm(s: Side, subject: string, content: string): Promise<void> {
  await s.page.locator('#feedbackForm [name="subject"]').fill(subject)
  await s.page.locator('#feedbackForm [name="content"]').fill(content)
}

async function submit(s: Side): Promise<void> {
  await s.page.locator('#feedbackForm [type="submit"]').click()
}

async function idle(s: Side): Promise<void> {
  await expect(s.page.locator('#feedbackForm')).not.toHaveAttribute('data-sending', '1')
}

/* ── Tests ── */

type Lang = 'ko' | 'en'

const LANGS: readonly Lang[] = ['ko', 'en']

const T = {
  ko: {
    feedbackTitle: '건의하기',
    sent: '건의 사항이 제작자에게 전달되었습니다.',
    playerCheck: '플레이어 확인',
    verified: `플레이어 ${PLAYER}님 확인됨`,
    emergency: '비상 임시 인증 완료',
  },
  en: {
    feedbackTitle: 'Feedback',
    sent: 'Your feedback has been sent to the creator.',
    playerCheck: 'Player Verification',
    verified: `Player ${PLAYER} verified`,
    emergency: 'Emergency temporary verification complete',
  },
} as const

function flows(lang: Lang): void {
  const t = T[lang]
  const language = lang === 'en' ? { nexusLanguage: 'en' } : {}

  test.describe(`${lang}`, () => {
    test.describe('new player', () => {
      test.use({ seed: { ...language } })
      test('no player in the dialog; lookup failure and success with the chip; sending, success, error', async ({ legacyPage, appPage }) => {
        const [legacy, app] = await boot(legacyPage, appPage, lang)
        const sides = [legacy, app]

        await both(sides, openDialog)
        await expectSameState(legacy, app, 'dialog without a player')
        await both(sides, (s) => fillForm(s, '  유닛 조합 오류  ', '체크리스트에서\n조합이 틀립니다.'))
        await expectSameState(legacy, app, 'form filled without a player')
        await both(sides, async (s) => {
          await s.page.keyboard.press('Escape')
          await expect(s.page.locator(DIALOG)).toBeHidden()
          await openPop(s)
        })
        await expectSameState(legacy, app, 'popover without a player')

        script.lookup = () => ({ status: 404, json: { error: '플레이어를 찾을 수 없습니다.' } })
        await both(sides, async (s) => {
          await lookUp(s, '1234567')
          await expect(editor(s.page).locator('[data-player-status]')).toHaveAttribute('data-error', '')
        })
        await expectSameState(legacy, app, 'lookup failure')

        const lookingUp = gate()
        script.lookup = (body) => lookingUp.reply().then(() => lookupOk(body))
        await both(sides, async (s) => {
          await editor(s.page).locator('[data-player-lookup]').click()
          await expect(editor(s.page).locator('[data-player-lookup]')).toHaveAttribute('aria-busy', 'true')
        })
        await expectSameState(legacy, app, 'lookup in progress')

        lookingUp.release({})
        await both(sides, (s) => expect(editor(s.page).locator('[data-player-summary]')).toBeVisible())
        await expectSameState(legacy, app, 'lookup success', { toasts: [{ type: 'ok', title: t.playerCheck, text: t.verified }] })

        // The dialog kept what was typed, and now sends as the verified player.
        await both(sides, async (s) => {
          await closePop(s)
          await openDialog(s)
          await expect(s.page.locator('#feedbackForm [type="submit"]')).toBeEnabled()
        })
        await expectSameState(legacy, app, 'dialog with the verified player')

        const sending = gate()
        script.feedback = sending.reply
        await both(sides, async (s) => {
          await submit(s)
          await expect(s.page.locator('#feedbackForm')).toHaveAttribute('data-sending', '1')
        })
        await expectSameState(legacy, app, 'sending')

        sending.release({ json: { ok: true } })
        await both(sides, (s) => expect(s.page.locator(DIALOG)).toBeHidden())
        await expectSameState(legacy, app, 'success', { toasts: [{ type: 'ok', title: t.feedbackTitle, text: t.sent }] })

        await both(sides, openDialog)
        await expectSameState(legacy, app, 'reopened after success')

        script.feedback = () => ({ status: 500, json: { error: '건의 저장 중 오류가 발생했습니다.' } })
        await both(sides, async (s) => {
          const sent = s.calls.filter((call) => call.path === '/feedback').length
          await fillForm(s, '다시 보내기', '오류 응답')
          await submit(s)
          await expect.poll(() => s.calls.filter((call) => call.path === '/feedback').length).toBe(sent + 1)
          await idle(s)
        })
        await expectSameState(legacy, app, 'error')
        // What both sent (equal by now): the boot check, a failed lookup with the forced re-check,
        // the lookup, the new identity's check, and two submissions with the stored proof.
        expect(legacy.calls.map((call) => `${call.method} ${call.path}`)).toEqual([
          'GET /auth-status',
          'POST /handle-lookup',
          'GET /auth-status',
          'POST /handle-lookup',
          'POST /auth-status',
          'POST /feedback',
          'POST /feedback',
        ])
      })
    })

    test.describe('restricted player', () => {
      test.use({ seed: { ...language, ...identity(HANDLE, PLAYER) } })
      test('the chip is hidden; the app disables the dialog where legacy shows its blocked page', async ({ legacyPage, appPage }) => {
        script.restriction = { handle: HANDLE, reason: '도배', endsAt: NOW + 86_400_000 }
        const [legacy, app] = await boot(legacyPage, appPage, lang)
        // Hidden with an empty state on both (legacy's blocked page also makes it inert).
        await both([legacy, app], async (s) => {
          await expect(s.page.locator(CHIP)).toBeHidden()
          await expect(s.page.locator(CHIP)).toHaveAttribute('data-state', '')
        })
        // Legacy covers the page with its blocked page (#nexusGate), which the app does not port.
        await expect(legacy.page.locator('#nexusGate[data-mode="blocked"]')).toBeVisible()
        await expect(app.page.locator('#nexusGate')).toHaveCount(0)
        await openDialog(app)
        await expect(app.page.locator('#feedbackForm [name="subject"]')).toBeDisabled()
        await expect(app.page.locator('#feedbackForm [type="submit"]')).toBeDisabled()
      })
    })

    test.describe('verified player', () => {
      test.use({ seed: { ...language, ...identity(HANDLE, PLAYER) } })
      test('change verification and cancel', async ({ legacyPage, appPage }) => {
        const [legacy, app] = await boot(legacyPage, appPage, lang)
        const sides = [legacy, app]
        await both(sides, openPop)
        await expectSameState(legacy, app, 'verified')
        await both(sides, async (s) => {
          await editor(s.page).locator('[data-player-edit]').click()
          await expect(editor(s.page).locator('[data-player-editor]')).toBeVisible()
        })
        await expectSameState(legacy, app, 'editing a verified handle')
        await both(sides, async (s) => {
          await editor(s.page).locator('[data-player-cancel]').click()
          await expect(editor(s.page).locator('[data-player-summary]')).toBeVisible()
        })
        await expectSameState(legacy, app, 'edit cancelled')
      })
    })

    test.describe('long name, larger text', () => {
      test.use({ seed: { ...language, nexusFontScaleV2: '1.3', ...identity('3-S2-1-12345678', LONG_NAME) } })
      test('the summary fits the handle and the name', async ({ legacyPage, appPage }) => {
        const [legacy, app] = await boot(legacyPage, appPage, lang)
        await both([legacy, app], openPop)
        await expectSameState(legacy, app, 'long name')
        // Inline sizes written by fit(), which the DOM snapshot leaves out.
        const sizes = (page: Page) =>
          editor(page)
            .locator('[data-player-summary]')
            .evaluate((summary) =>
              [summary.querySelector('[data-player-suffix] strong'), summary.querySelector('[data-player-name] span')].map((el) => (el as HTMLElement | null)?.style.fontSize ?? null),
            )
        const fitted = await sizes(legacy.page)
        await expect.poll(() => sizes(app.page)).toEqual(fitted)
      })
    })

    test.describe('emergency verification', () => {
      test.use({ seed: { ...language, ...identity('TEMP', '임시 사용자') } })
      test('TEMP auth, emergency key editor, emergency lookup', async ({ legacyPage, appPage }) => {
        script.auth = { state: 'down', emergency: true, outageSince: NOW - 3_600_000 }
        const [legacy, app] = await boot(legacyPage, appPage, lang)
        const sides = [legacy, app]
        await both(sides, async (s) => {
          await openPop(s)
          await expect(editor(s.page).locator('[data-player-summary]')).toHaveAttribute('data-auth', 'temporary')
        })
        await expectSameState(legacy, app, 'TEMP auth')
        await both(sides, async (s) => {
          await editor(s.page).locator('[data-player-edit]').click()
          await expect(editor(s.page).locator('[data-player-handle]')).toHaveAttribute('type', 'password')
        })
        await expectSameState(legacy, app, 'emergency key editor')
        await both(sides, async (s) => {
          await lookUp(s, 'emergency-key-1')
          await expect(editor(s.page).locator('[data-player-summary]')).toBeVisible()
        })
        await expectSameState(legacy, app, 'emergency lookup', { toasts: [{ type: 'ok', title: t.playerCheck, text: t.emergency }] })
      })
    })

    test.describe('API recovered', () => {
      test.use({ seed: { ...language, ...identity('TEMP', '임시 사용자') } })
      test('TEMP profile needs re-verification', async ({ legacyPage, appPage }) => {
        const [legacy, app] = await boot(legacyPage, appPage, lang)
        await both([legacy, app], async (s) => {
          await openPop(s)
          await expect(editor(s.page).locator('[data-player-summary]')).toHaveAttribute('data-auth', 'reauth')
        })
        await expectSameState(legacy, app, 'reauth')
        // The dialog cannot send as a lapsed TEMP player.
        await both([legacy, app], async (s) => {
          await closePop(s)
          await openDialog(s)
        })
        await expectSameState(legacy, app, 'dialog with a lapsed TEMP player')
      })
    })

    test.describe('outage', () => {
      test.use({ seed: { ...language } })
      test('verification service down', async ({ legacyPage, appPage }) => {
        script.auth = { state: 'down', emergency: false, outageSince: NOW - 3_600_000 }
        const [legacy, app] = await boot(legacyPage, appPage, lang)
        await both([legacy, app], async (s) => {
          await openPop(s)
          await expect(editor(s.page).locator('[data-player-handle]')).toBeDisabled()
        })
        await expectSameState(legacy, app, 'outage')
      })
    })
  })
}

forEachViewport(test, () => {
  for (const lang of LANGS) flows(lang)

  test.describe('language change in another window', () => {
    test.use({ seed: {} })
    test('the open popover, then the open dialog, follow the language', async ({ legacyPage, appPage, legacyContext, appContext }) => {
      const [legacy, app] = await boot(legacyPage, appPage, 'ko')
      const setLanguage = async (lang: Lang) => {
        // A write from another window of the same origin reaches both as a storage event.
        for (const context of [legacyContext, appContext]) {
          const other = await context.newPage()
          await other.goto('/site/asset/brand/favicon-32.png')
          await other.evaluate((value) => localStorage.setItem('nexusLanguage', value), lang)
          await other.close()
        }
        await both([legacy, app], (s) => expect(s.page.locator('#feedbackTitle')).toHaveText(T[lang].feedbackTitle))
      }
      script.lookup = () => ({ status: 404, json: { error: '플레이어를 찾을 수 없습니다.' } })
      await both([legacy, app], async (s) => {
        await openPop(s)
        await lookUp(s, '1234567')
        await expect(editor(s.page).locator('[data-player-status]')).toHaveAttribute('data-error', '')
      })
      await expectSameState(legacy, app, 'popover, ko')
      for (const lang of ['en', 'ko'] as const) {
        await setLanguage(lang)
        await expectSameState(legacy, app, `popover, switched to ${lang}`)
      }
      await both([legacy, app], async (s) => {
        await closePop(s)
        await openDialog(s)
      })
      await setLanguage('en')
      await expectSameState(legacy, app, 'dialog, switched to en')
    })
  })

  test.describe('closing the popover', () => {
    test.use({ seed: identity(HANDLE, PLAYER) })
    test('Esc (focus back on the chip), a click outside, and the chip toggle', async ({ legacyPage, appPage }) => {
      const [legacy, app] = await boot(legacyPage, appPage, 'ko')
      const sides = [legacy, app]
      const focused = (s: Side) => s.page.evaluate(() => document.activeElement?.id ?? '')
      await both(sides, async (s) => {
        await openPop(s)
        await closePop(s)
        expect(await focused(s), `${s.label}: focus after Esc`).toBe('btnGlobalPlayer')
      })
      await expectSameState(legacy, app, 'closed with Esc')
      await both(sides, async (s) => {
        await openPop(s)
        await s.page.mouse.click(2, 300)
        await expect(s.page.locator(POP)).toBeHidden()
      })
      await expectSameState(legacy, app, 'closed by a click outside')
      await both(sides, async (s) => {
        await openPop(s)
        await s.page.locator(CHIP).click()
        await expect(s.page.locator(POP)).toBeHidden()
        await expect(s.page.locator(CHIP)).toHaveAttribute('aria-expanded', 'false')
      })
      await expectSameState(legacy, app, 'closed with the chip')
    })
  })

  test.describe('closing the dialog', () => {
    test.use({ seed: identity(HANDLE, PLAYER) })
    test('Esc, backdrop and close buttons; focus returns to the trigger; no closing while sending', async ({ legacyPage, appPage }) => {
      const [legacy, app] = await boot(legacyPage, appPage, 'ko')
      const sides = [legacy, app]
      const focused = (s: Side) => s.page.evaluate(() => document.activeElement?.id ?? '')

      // Esc
      await both(sides, async (s) => {
        await openDialog(s)
        await s.page.keyboard.press('Escape')
        await expect(s.page.locator(DIALOG)).toBeHidden()
        expect(await focused(s), `${s.label}: focus after Esc`).toBe('btnGlobalFeedback')
      })
      await expectSameState(legacy, app, 'closed with Esc')

      // Backdrop: a click on the dialog element itself, outside its content.
      await both(sides, async (s) => {
        await openDialog(s)
        await s.page.mouse.click(2, 2)
        await expect(s.page.locator(DIALOG)).toBeHidden()
        expect(await focused(s), `${s.label}: focus after a backdrop click`).toBe('btnGlobalFeedback')
      })

      // The head's close button and the footer's 취소.
      for (const closer of ['.gh-creator-close', '.gh-feedback-actions [data-action="closeCreatorInfo"]']) {
        await both(sides, async (s) => {
          await openDialog(s)
          await s.page.locator(`${DIALOG} ${closer}`).click()
          await expect(s.page.locator(DIALOG)).toBeHidden()
          expect(await focused(s), `${s.label}: focus after ${closer}`).toBe('btnGlobalFeedback')
        })
      }

      // Neither Esc nor the backdrop closes it while sending.
      const sending = gate()
      script.feedback = sending.reply
      await both(sides, async (s) => {
        await openDialog(s)
        await fillForm(s, '제목', '내용')
        await submit(s)
        await expect(s.page.locator('#feedbackForm')).toHaveAttribute('data-sending', '1')
        await s.page.keyboard.press('Escape')
        await s.page.mouse.click(2, 2)
        await s.page.locator(`${DIALOG} .gh-creator-close`).click()
        await expect(s.page.locator(DIALOG)).toBeVisible()
      })
      await expectSameState(legacy, app, 'sending ignores closing')
      sending.release({ json: { ok: true } })
      await both(sides, (s) => expect(s.page.locator(DIALOG)).toBeHidden())
      await expectSameState(legacy, app, 'sent')
    })
  })
})
