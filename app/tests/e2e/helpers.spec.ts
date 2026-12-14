/**
 * Self-tests of the shared parity helpers in ./helpers (storage, ready, dom, visual, fixtures).
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Page } from '@playwright/test'
import {
  APP_ROUTES,
  DEFAULT_CLOCK_TIME,
  NEXUS_KEYS,
  compareScreenshots,
  diffSnapshots,
  errorsOf,
  expect,
  expectRegionParity,
  expectVisualParity,
  gotoApp,
  gotoLegacy,
  nexusStorage,
  readSaveData,
  readStorage,
  reloadAndWait,
  saveData,
  saveDataString,
  seedStorage,
  snapshotRegion,
  stripAssetHash,
  test,
  trackErrors,
  unitId,
  waitForLegacyReady,
  type DomNode,
} from './helpers'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const LEGACY_STYLES = ['nexus/style.css', 'common/feedback.css', 'common/admin.css', 'nexus/checklist.css']
const UNIT = '특공대 레이너'

/** Serves `body` at `url` (same origin as the apps) for this page only, then opens it. */
async function openFake(page: Page, url: string, body: string) {
  await page.route(url, (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body }))
  await page.goto(url)
}

const pageHtml = (body: string, head = '') => `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8">${head}</head><body>${body}</body></html>`

/* ── storage ── */

test.describe('storage', () => {
  const seed = nexusStorage({ save: { active: [[UNIT, 1]] }, favorites: ['노바'], fontScale: 1.2 })
  test.use({ seed })

  test('builders write the legacy formats', () => {
    expect(unitId(UNIT)).toBe('특공대레이너')
    expect(unitId('Ares X')).toBe('aresx')
    expect(saveDataString({ active: { [UNIT]: 2 }, completed: ['노바'], cartTab: 'paused', presetUsed: [1] })).toBe(
      `{"active":[["특공대레이너",2]],"paused":[],"completed":[["노바",1]],"selectionResetRetainedCompleted":[],"completedTargets":[],"cartTab":"paused","presetUsed":[[1,true]],"hideCompleted":false}`,
    )
    // A hand-written payload with another key order is re-emitted in legacy order.
    const { hideCompleted, cartTab, ...rest } = saveData({ hideCompleted: true })
    const shuffled = { hideCompleted, cartTab, ...rest }
    expect(Object.keys(shuffled)[0]).toBe('hideCompleted')
    expect(saveDataString(shuffled)).toBe(saveDataString({ hideCompleted: true }))
    expect(seed).toEqual({
      [NEXUS_KEYS.saveData]: saveDataString({ active: [[UNIT, 1]] }),
      [NEXUS_KEYS.favorites]: '["노바"]',
      [NEXUS_KEYS.fontScale]: '1.2',
    })
  })

  test('the seed is in place before page scripts run, in both apps', async ({ legacyContext, legacyPage, appContext, appPage }) => {
    for (const context of [legacyContext, appContext]) {
      await context.addInitScript(() => {
        ;(window as unknown as { __seenAtStart: string | null }).__seenAtStart = localStorage.getItem('nexusFontScaleV2')
      })
    }
    await gotoLegacy(legacyPage)
    await gotoApp(appPage, '/')
    for (const page of [legacyPage, appPage]) {
      expect(await page.evaluate(() => (window as unknown as { __seenAtStart: string | null }).__seenAtStart)).toBe('1.2')
    }
    // Legacy applied the seeded font scale and kept the seeded selection.
    expect(await legacyPage.evaluate(() => document.documentElement.style.getPropertyValue('--fs-scale'))).toBe('1.2')
    expect((await readSaveData(legacyPage))?.active).toEqual([[unitId(UNIT), 1]])
    expect((await readStorage(appPage))[NEXUS_KEYS.favorites]).toBe('["노바"]')
  })

  test('a reload keeps what the app wrote (mode once)', async ({ legacyPage }) => {
    await gotoLegacy(legacyPage)
    await legacyPage.evaluate(() => localStorage.setItem('nexusFontScaleV2', '1.5'))
    await reloadAndWait(legacyPage)
    expect((await readStorage(legacyPage))[NEXUS_KEYS.fontScale]).toBe('1.5')
    expect(await legacyPage.evaluate(() => document.documentElement.style.getPropertyValue('--fs-scale'))).toBe('1.5')
    // A second page of the same context (like a pop-out) does not reseed either.
    const second = await legacyPage.context().newPage()
    await gotoLegacy(second)
    expect((await readStorage(second))[NEXUS_KEYS.fontScale]).toBe('1.5')
  })

  test.describe('mode every-load', () => {
    test.use({ seedMode: 'every-load' })

    test('a reload reseeds; iframes and pop-ups do not', async ({ legacyPage }) => {
      await gotoLegacy(legacyPage)
      await legacyPage.evaluate(() => localStorage.setItem('nexusFontScaleV2', '1.5'))
      await reloadAndWait(legacyPage)
      expect((await readStorage(legacyPage))[NEXUS_KEYS.fontScale]).toBe('1.2')

      await legacyPage.evaluate(() => localStorage.setItem('nexusFontScaleV2', '1.7'))
      await legacyPage.context().route('**/site/__seed-frame.html', (route) => route.fulfill({ contentType: 'text/html', body: pageHtml('frame') }))
      await legacyPage.evaluate(async () => {
        const frame = document.createElement('iframe')
        frame.src = '/site/__seed-frame.html'
        const loaded = new Promise((resolve) => frame.addEventListener('load', resolve, { once: true }))
        document.body.append(frame)
        await loaded
      })
      const popupPromise = legacyPage.waitForEvent('popup')
      await legacyPage.evaluate(() => window.open('/site/__seed-frame.html', '_blank'))
      const popup = await popupPromise
      await popup.waitForLoadState()
      expect((await readStorage(legacyPage))[NEXUS_KEYS.fontScale]).toBe('1.7')
    })
  })

  test('seedStorage on any context, with rearm', async ({ context, page }) => {
    const handle = await seedStorage(context, { probe: { a: 1 }, gone: null }, { mode: 'once' })
    await openFake(page, '/site/__seed.html', pageHtml('seed'))
    expect(await readStorage(page)).toEqual({ probe: '{"a":1}' })
    await page.evaluate(() => {
      localStorage.setItem('probe', 'changed')
      localStorage.setItem('gone', 'x')
    })
    await page.reload()
    expect(await readStorage(page)).toEqual({ gone: 'x', probe: 'changed' })
    await handle.rearm()
    await page.reload()
    expect(await readStorage(page)).toEqual({ probe: '{"a":1}' })
  })
})

/* ── ready ── */

test.describe('ready', () => {
  test('gotoLegacy waits for the nexus engine (main window)', async ({ legacyPage }) => {
    const errors = await gotoLegacy(legacyPage)
    const state = await legacyPage.evaluate(() => ({
      ready: (window as unknown as { __nexusAppReady?: boolean }).__nexusAppReady,
      booting: document.documentElement.classList.contains('nexus-booting'),
      cards: document.querySelectorAll('#tabContent .unit-card').length,
    }))
    expect(state).toEqual({ ready: true, booting: false, cards: expect.any(Number) })
    expect(state.cards).toBeGreaterThan(0)
    expect(await legacyPage.locator('#tabContent .unit-card').first().isVisible()).toBe(true)
    expect(errors).toEqual([])
  })

  test.describe('builder', () => {
    test.use({ seed: nexusStorage({ lastMainView: 'builder' }) })

    test('gotoLegacy also waits for the builder when the main window reopens it', async ({ legacyPage }) => {
      await gotoLegacy(legacyPage)
      const state = await legacyPage.evaluate(() => {
        const w = window as unknown as Record<string, unknown>
        return {
          active: document.documentElement.classList.contains('nexus-builder-active'),
          dps: w.__dpsAppReady === true && w.__dpsResponsiveLayoutReady === true,
          booting: !!document.querySelector('#buildDirectPane.dps-booting'),
        }
      })
      expect(state).toEqual({ active: true, dps: true, booting: false })
    })
  })

  test('gotoLegacy waits for the builder in a builder window', async ({ legacyPage }) => {
    await gotoLegacy(legacyPage, { dpsWindow: 'board' })
    expect(await legacyPage.evaluate(() => (window as unknown as Record<string, unknown>).__dpsAppReady)).toBe(true)
    expect(await legacyPage.evaluate(() => document.querySelector('#buildDirectPane')?.classList.contains('dps-booting'))).toBe(false)
  })

  test('gotoApp waits for data-app-ready on every route', async ({ appPage }) => {
    for (const route of APP_ROUTES) {
      const errors = await gotoApp(appPage, route)
      expect(await appPage.evaluate(() => document.documentElement.dataset.appReady), route).toBe('1')
      expect(errors, route).toEqual([])
    }
  })

  test('a page that never becomes ready fails with a clear message', async ({ page }) => {
    await openFake(page, '/site/__never-ready.html', pageHtml('<p>never</p>'))
    await expect(waitForLegacyReady(page, { timeout: 500 })).rejects.toThrow(/legacy site at .*__never-ready\.html did not become ready within 500 ms/)
  })

  test('errors are collected from pages and frames', async ({ page }) => {
    const errors = trackErrors(page)
    await openFake(page, '/site/__errors.html', pageHtml('<p>errors</p>'))
    await page.evaluate(() => {
      console.error('logged error')
      setTimeout(() => {
        throw new Error('thrown later')
      })
      const frame = document.createElement('iframe')
      frame.srcdoc = '<script>console.error("frame error")</script>'
      document.body.append(frame)
    })
    await expect.poll(() => errors.length).toBe(3)
    expect(errors.join('\n')).toMatch(/console\.error: logged error/)
    expect(errors.join('\n')).toMatch(/pageerror: Error: thrown later/)
    expect(errors.join('\n')).toMatch(/console\.error: frame error/)
  })
})

/* ── dom ── */

/** Reverses class order, adds comments and whitespace between tags. */
function reformat(html: string): string {
  return html
    .replace(/ class="([^"]*)"/g, (_, classes: string) => ` class="  ${classes.trim().split(/\s+/).reverse().join('   ')} "`)
    .replace(/></g, '>\n    <!-- reformatted -->\n  <')
}

test.describe('dom', () => {
  test('the live legacy header and re-renders of its markup snapshot the same', async ({ legacyPage, page }) => {
    await gotoLegacy(legacyPage)
    const live = await snapshotRegion(legacyPage, '#globalHeader')
    const { html, htmlAttrs, playerStyle } = await legacyPage.evaluate(() => ({
      html: document.getElementById('globalHeader')!.outerHTML,
      htmlAttrs: [...document.documentElement.attributes].map((a) => [a.name, a.value] as [string, string]),
      // The player chip's rules, which common/player.js injects at runtime.
      playerStyle: document.getElementById('nexusGateStyle')?.outerHTML ?? '',
    }))
    expect(playerStyle).not.toBe('')
    const head = LEGACY_STYLES.map((file) => `<link rel="stylesheet" href="/site/${file}">`).join('') + playerStyle
    await openFake(page, '/site/__dom-live.html', pageHtml(reformat(html), head))
    await page.evaluate((attrs) => {
      for (const [name, value] of attrs) document.documentElement.setAttribute(name, value)
    }, htmlAttrs)
    const rerendered = await snapshotRegion(page, '#globalHeader')
    expect(diffSnapshots(live, rerendered)).toEqual([])
    expect(rerendered).toEqual(live)
    // Sanity: the snapshot holds what the legacy CSS depends on.
    expect(live.tag).toBe('header')
    expect(live.classes).toEqual(['global-header'])
    expect(JSON.stringify(live)).toContain('"aria-current":"page"')
    expect(JSON.stringify(live)).toContain('"visible":false')
  })

  const MARKUP = `
    <main id="mainLayout" class="main-layout view-unitboard">
      <section id="panelLeft" class="panel panel-left">
        <h2 class="title">유닛도감<span class="heading-dot">.</span></h2>
        <div class="card grade-레전드" data-unit="a" role="button" title="A">Alpha <b>1</b></div>
        <div class="card" data-unit="b" aria-pressed="false">Beta</div>
        <div class="card is-selected" data-unit="c" aria-pressed="true">Gamma</div>
        <div class="card" data-unit="d" hidden>Delta</div>
        <img src="./asset/brand/favicon-64.png?v=V4" alt="">
        <a href="#panelLeft">top</a>
        <button type="button" disabled="disabled" style="color: red">Go</button>
      </section>
      <ul class="list"><li class="item">one</li><li class="item">two</li><li class="item">three</li></ul>
      <div id="wrap"><p class="deep">deep <span>text</span></p></div>
    </main>`

  /** Builds MARKUP with the DOM API: attributes and classes set in reverse order, wrappers and comments added. */
  async function renderWithDom(page: Page, markup: string) {
    await page.evaluate((source) => {
      const template = document.createElement('template')
      template.innerHTML = source
      const build = (node: Node): Node | null => {
        if (node.nodeType === Node.TEXT_NODE) return document.createTextNode(`  ${node.nodeValue}  `)
        if (node.nodeType !== Node.ELEMENT_NODE) return null
        const from = node as Element
        const el = document.createElement(from.tagName.toLowerCase())
        for (const attr of [...from.attributes].reverse()) {
          if (attr.name === 'class') [...from.classList].reverse().forEach((c) => el.classList.add(c))
          else el.setAttribute(attr.name, attr.value)
        }
        for (const child of from.childNodes) {
          const built = build(child)
          if (!built) continue
          if (built instanceof HTMLElement && built.classList.contains('card')) {
            const wrapper = document.createElement('div')
            wrapper.dataset.wrapper = ''
            wrapper.append(document.createComment('react'), built)
            el.append(wrapper)
          } else {
            el.append(document.createComment('slot'), built)
          }
        }
        return el
      }
      document.body.replaceChildren(...[...template.content.childNodes].map(build).filter((n): n is Node => !!n))
    }, markup)
  }

  test('markup and DOM-API renders of the same tree snapshot the same', async ({ page }) => {
    await openFake(page, '/site/__dom-a.html', pageHtml(MARKUP))
    const fromMarkup = await snapshotRegion(page, '#mainLayout')
    await openFake(page, '/site/next/__dom-b.html', pageHtml(''))
    await renderWithDom(page, MARKUP.replace('favicon-64.png?v=V4', 'favicon-64.png'))
    const fromDom = await snapshotRegion(page, '#mainLayout', { unwrapSelectors: ['[data-wrapper]'] })
    expect(diffSnapshots(fromMarkup, fromDom)).toEqual([])
    expect(fromDom).toEqual(fromMarkup)
    const section = fromMarkup.children[0]!
    expect(section.children.find((c) => c.tag === 'img')?.attrs).toEqual({ src: 'asset/brand/favicon-64.png' })
    expect(section.children.find((c) => c.tag === 'a')?.attrs).toEqual({ href: '#panelLeft' })
    expect(section.children.find((c) => c.tag === 'button')?.attrs).toEqual({ disabled: '', type: 'button' })
    expect(section.children[1]).toMatchObject({ classes: ['card', 'grade-레전드'], text: 'Alpha', attrs: { 'data-unit': 'a', role: 'button', title: 'A' } })
    expect(section.children[4]).toMatchObject({ visible: false, attrs: { hidden: '' } })
    // The JSON survives a round trip unchanged.
    expect(JSON.parse(JSON.stringify(fromMarkup))).toEqual(fromMarkup)
  })

  test('options: ignore, opaque, maxDepth, styles, properties, text', async ({ page }) => {
    await openFake(page, '/site/__dom-options.html', pageHtml(`${MARKUP}<input id="field" value="x">`))
    await page.locator('#field').fill('typed')
    const snap = await snapshotRegion(page, '#mainLayout', {
      ignoreSelectors: ['ul.list'],
      ignoreClasses: [/^grade-/, 'is-selected'],
      ignoreAttributes: ['title', /^aria-/],
      opaqueSelectors: ['#wrap'],
      includeStyles: ['display'],
      text: (text, { path }) => (path.endsWith('b') ? text.replace(/\d/g, '#') : text),
    })
    expect(snap.children.map((c) => c.id ?? c.tag)).toEqual(['panelLeft', 'wrap'])
    const cards = snap.children[0]!.children.filter((c) => c.classes?.includes('card'))
    expect(cards.map((c) => c.classes)).toEqual([['card'], ['card'], ['card'], ['card']])
    expect(cards[0]!.attrs).toEqual({ 'data-unit': 'a', role: 'button' })
    expect(cards[0]!.children[0]).toMatchObject({ tag: 'b', text: '#' })
    expect(cards[3]!.styles).toEqual({ display: 'none' })
    expect(snap.children[1]).toMatchObject({ id: 'wrap', truncated: 1, children: [] })
    const shallow = await snapshotRegion(page, '#mainLayout', { maxDepth: 1 })
    expect(shallow.children[0]).toMatchObject({ id: 'panelLeft', truncated: 8, children: [] })
    const input = await snapshotRegion(page, '#field', { includeProperties: ['value'] })
    expect(input.props).toEqual({ value: 'typed' })
    // URL rewriting for production builds.
    expect(stripAssetHash('assets/logo-Ab3dE_9z.png?x=1')).toBe('assets/logo.png?x=1')
    expect(stripAssetHash('asset/brand/favicon-64.png')).toBe('asset/brand/favicon-64.png')
    const hashed = await snapshotRegion(page, 'img', { url: stripAssetHash })
    expect(hashed.attrs).toEqual({ src: 'asset/brand/favicon-64.png' })
  })

  test('diffSnapshots reports class, text, missing child and visibility with paths', async ({ page }) => {
    await openFake(page, '/site/__dom-diff.html', pageHtml(MARKUP))
    const before = await snapshotRegion(page, '#mainLayout')
    await page.evaluate(() => {
      document.querySelector('[data-unit="b"]')!.classList.add('is-active')
      document.querySelector('[data-unit="c"]')!.textContent = 'Gamma!'
      document.querySelectorAll('ul.list > li')[1]!.remove()
      ;(document.getElementById('wrap') as HTMLElement).style.display = 'none'
    })
    const after = await snapshotRegion(page, '#mainLayout')
    const diffs = diffSnapshots(before, after, { labels: ['legacy', 'app'] })
    expect(diffs.map((d) => d.message)).toEqual([
      'main#mainLayout > section#panelLeft > div.card[0] class: +is-active',
      'main#mainLayout > section#panelLeft > div.card.is-selected text: "Gamma" → "Gamma!"',
      'main#mainLayout > ul.list > li.item[1] missing in app: li.item "two"',
      // Reported on #wrap only, not again on its descendants.
      'main#mainLayout > div#wrap visible: true → false',
    ])
    expect(diffs.map((d) => d.kind)).toEqual(['class', 'text', 'missing', 'visible'])
    expect(diffSnapshots(after, before, { labels: ['legacy', 'app'] }).find((d) => d.kind === 'extra')?.message).toBe(
      'main#mainLayout > ul.list > li.item[1] extra in app (not in legacy): li.item "two"',
    )
    // An unchanged tree has no differences.
    expect(diffSnapshots(before, JSON.parse(JSON.stringify(before)) as DomNode)).toEqual([])
  })

  test('expectRegionParity passes for equal regions and explains a difference', async ({ legacyPage, appPage }) => {
    await openFake(legacyPage, '/site/__parity.html', pageHtml(MARKUP))
    await openFake(appPage, '/site/next/__parity.html', pageHtml(MARKUP.replace('Beta', 'Beta ').replace('class="card"', 'class=" card "')))
    expect(await expectRegionParity(legacyPage, appPage, '#mainLayout')).toEqual([])
    await appPage.evaluate(() => document.querySelector('[data-unit="b"]')!.setAttribute('aria-pressed', 'true'))
    const error = await expectRegionParity(legacyPage, appPage, '#mainLayout').then(
      () => null,
      (e: Error) => e,
    )
    expect(error?.message).toContain('Region #mainLayout differs between legacy and app (1 difference)')
    expect(error?.message).toContain('main#mainLayout > section#panelLeft > div.card[0] [aria-pressed]: "false" → "true"')
    await expect(snapshotRegion(legacyPage, '#nope', { timeout: 200 })).rejects.toThrow(/#nope is not in/)
  })
})

/* ── visual ── */

const CANVAS = `<style>html,body{margin:0;background:#fff}#box{position:absolute;left:0;top:0;width:400px;height:300px;background:#fff}</style><div id="box"></div>`

async function shoot(page: Page, extra = '', size = { width: 400, height: 300 }) {
  await page.setContent(pageHtml(`${CANVAS}${extra}`))
  return page.screenshot({ clip: { x: 0, y: 0, ...size }, animations: 'disabled', scale: 'css' })
}

test.describe('visual', () => {
  test('compareScreenshots: identical, a known region, ignore rects, size mismatch', async ({ page }) => {
    const plain = await shoot(page)
    const same = await shoot(page)
    const identical = await compareScreenshots(page, plain, same)
    expect(identical).toMatchObject({ width: 400, height: 300, mismatchedPixels: 0, ratio: 0, comparedPixels: 120_000, sizeMismatch: false, pass: true })
    expect(identical.diffPng.subarray(1, 4).toString()).toBe('PNG')

    const marked = await shoot(page, '<div style="position:absolute;left:40px;top:30px;width:100px;height:50px;background:#f00"></div>')
    const changed = await compareScreenshots(page, plain, marked, { attach: 'never' })
    expect(changed.mismatchedPixels).toBe(5000)
    expect(changed.ratio).toBeCloseTo(5000 / 120_000, 10)
    expect(changed.pass).toBe(false)
    expect((await compareScreenshots(page, plain, marked, { maxDiffRatio: 0.05 })).pass).toBe(true)

    const masked = await compareScreenshots(page, plain, marked, { ignoreRects: [{ x: 40, y: 30, width: 100, height: 50 }] })
    expect(masked).toMatchObject({ mismatchedPixels: 0, comparedPixels: 115_000, pass: true })

    // Light grey on white stays under the default tolerance (0.1 × 255).
    const faint = await shoot(page, '<div style="position:absolute;left:0;top:0;width:10px;height:10px;background:#eee"></div>')
    expect((await compareScreenshots(page, plain, faint)).mismatchedPixels).toBe(0)
    expect((await compareScreenshots(page, plain, faint, { threshold: 0, attach: 'never' })).mismatchedPixels).toBe(100)

    const short = await shoot(page, '', { width: 400, height: 200 })
    const sized = await compareScreenshots(page, plain, short, { attach: 'never' })
    expect(sized).toMatchObject({ width: 400, height: 200, sizeMismatch: true, mismatchedPixels: 0, pass: false })
    expect(sized.sizeA).toEqual({ width: 400, height: 300 })
    expect((await compareScreenshots(page, plain, short, { allowSizeMismatch: true })).pass).toBe(true)
  })

  test('expectVisualParity compares the same region in two pages', async ({ legacyPage, appPage }) => {
    const body = `${CANVAS}<p id="t" style="position:absolute;left:10px;top:10px;margin:0;font:16px sans-serif">텍스트 <input value="caret" style="outline:none"></p>`
    await openFake(legacyPage, '/site/__visual.html', pageHtml(body))
    await openFake(appPage, '/site/next/__visual.html', pageHtml(body))
    await appPage.locator('input').focus()
    const result = await expectVisualParity(legacyPage, appPage, { selector: '#box' })
    expect(result).toMatchObject({ mismatchedPixels: 0, width: 400, height: 300 })
    await appPage.evaluate(() => {
      document.getElementById('t')!.style.left = '30px'
    })
    await expect(expectVisualParity(legacyPage, appPage, { clip: { x: 0, y: 0, width: 200, height: 100 } })).rejects.toThrow(/pixels differ/)
  })
})

/* ── fixtures ── */

test.describe('fixtures', () => {
  test.use({ seed: { nexusFontScaleV2: '1.1' } })

  test('legacy and app contexts have separate storage, both seeded', async ({ legacyPage, appPage, page }) => {
    await gotoLegacy(legacyPage)
    await gotoApp(appPage, '/')
    await legacyPage.evaluate(() => localStorage.setItem('isolationProbe', 'legacy'))
    await appPage.evaluate(() => localStorage.setItem('isolationProbe', 'app'))
    expect((await readStorage(legacyPage)).isolationProbe).toBe('legacy')
    expect((await readStorage(appPage)).isolationProbe).toBe('app')
    expect((await readStorage(legacyPage)).nexusFontScaleV2).toBe('1.1')
    expect((await readStorage(appPage)).nexusFontScaleV2).toBe('1.1')
    // (Filtered: the apps may write their own keys at boot.)
    expect(await readStorage(appPage, { keys: ['nexusFontScaleV2', 'isolationProbe'], omit: ['isolationProbe'] })).toEqual({ nexusFontScaleV2: '1.1' })
    expect(await readStorage(appPage, { keys: ['isolationProbe'] })).toEqual({ isolationProbe: 'app' })
    // The built-in page has its own, unseeded context.
    await openFake(page, '/site/__plain.html', pageHtml('plain'))
    expect(await readStorage(page)).toEqual({})
  })

  test('same locale, time zone and fixed Date in both contexts', async ({ legacyPage, appPage }) => {
    await gotoLegacy(legacyPage)
    await gotoApp(appPage, '/')
    for (const page of [legacyPage, appPage]) {
      const env = await page.evaluate(async () => {
        const first = Date.now()
        await new Promise((resolve) => setTimeout(resolve, 30))
        return { now: Date.now(), first, zone: Intl.DateTimeFormat().resolvedOptions().timeZone, language: navigator.language }
      })
      expect(env).toEqual({ now: Date.parse(DEFAULT_CLOCK_TIME), first: Date.parse(DEFAULT_CLOCK_TIME), zone: 'Asia/Seoul', language: 'ko-KR' })
    }
  })

  test('the Worker API is stubbed (legacy asks /auth-status at boot)', async ({ legacyPage, legacyContext }) => {
    const request = legacyPage.waitForRequest(/\/api\/hof\/auth-status/)
    await gotoLegacy(legacyPage)
    const response = await (await request).response()
    expect(response?.status()).toBe(200)
    expect(await response?.json()).toMatchObject({ state: 'up', emergency: false })
    expect(errorsOf(legacyContext)).toEqual([])
  })

  test.describe('allowPageErrors', () => {
    test.use({ allowPageErrors: true })

    test('errors of every page in the context are collected', async ({ appPage, appContext }) => {
      await gotoApp(appPage, '/')
      await appPage.evaluate(() => console.error('expected app error'))
      const popup = await appContext.newPage()
      await openFake(popup, '/site/__popup.html', pageHtml('<script>console.error("popup error")</script>'))
      await expect.poll(() => errorsOf(appContext).length).toBe(2)
      expect(errorsOf(appContext)[0]).toMatch(/^\[app\] console\.error: expected app error/)
      expect(errorsOf(appContext)[1]).toMatch(/^\[app\] console\.error: popup error/)
    })

    test('an unexpected external request is blocked and reported', async ({ appPage, appContext }) => {
      await gotoApp(appPage, '/')
      await appPage.evaluate(() => fetch('https://example.com/x').catch(() => undefined))
      await expect.poll(() => errorsOf(appContext).join('\n')).toContain('unexpected external request: GET https://example.com/x')
    })
  })

  test('an error fails the test at teardown (marked test.fail: ✘ in the list is the expected result)', async ({ appPage }) => {
    test.fail()
    await gotoApp(appPage, '/')
    await appPage.evaluate(() => console.error('this fails the test'))
    await expect.poll(() => trackErrors(appPage).length).toBe(1)
  })
})
