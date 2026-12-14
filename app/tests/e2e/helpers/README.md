# E2E parity helpers

Shared helpers for tests that compare the legacy site (`/site/`) and the new app (`/site/next/`)
on the same seeded storage. Import everything from `./helpers`. The self-tests are in
`tests/e2e/helpers.spec.ts`.

| File | What it gives you |
|---|---|
| `fixtures.ts` | `test` with `legacyPage` / `appPage` (one browser context each), options `seed`, `clockMode`, `network`, `apiStubs`, `allowPageErrors` |
| `ready.ts` | `gotoLegacy`, `gotoApp`, `reloadAndWait`, ready waits, error collection (`trackErrors`, `pageErrors`) |
| `storage.ts` | `seedStorage`, `readStorage`, `clearStorage`, `waitForStorage`, builders for the legacy formats (`nexusStorage`, `saveData`, `unitId`) |
| `dom.ts` | `snapshotRegion`, `diffSnapshots`, `expectRegionParity` |
| `visual.ts` | `takeShot`, `compareScreenshots`, `expectVisualParity` |
| `viewports.ts` | `VIEWPORTS` (desktop 1440×900, tablet 820×1180, mobile 390×844), `forEachViewport` |

## Writing a parity test

1. Seed the storage both apps read, with `test.use({ seed })`.
2. Declare the test once per viewport with `forEachViewport(test, …)`.
3. Open the same screen in both apps with `gotoLegacy` and `gotoApp`. Each waits for its ready signal, fonts and two animation frames.
4. Drive both pages the same way, then compare DOM regions (`expectRegionParity`) and pixels (`expectVisualParity`).
5. Page errors and console errors in either context fail the test at teardown.

```ts
// tests/e2e/parity-codex.spec.ts
import { expect, expectRegionParity, expectVisualParity, forEachViewport, gotoApp, gotoLegacy, nexusStorage, test } from './helpers'

test.use({
  seed: nexusStorage({
    save: { active: { '특공대 레이너': 1, 노바: 2 }, completed: { 전쟁광: 2 } },
    favorites: ['노바'],
    fontScale: 1.1,
  }),
})

forEachViewport(test, (viewport) => {
  test('unit codex', async ({ legacyPage, appPage }) => {
    await gotoLegacy(legacyPage)
    await gotoApp(appPage, '/')

    await expectRegionParity(legacyPage, appPage, '#globalHeader', {
      // Leave out a subtree that is meant to differ.
      ignoreSelectors: ['#nexusHeaderVersion'],
    })
    await expectRegionParity(legacyPage, appPage, '#mainLayout', { opaqueSelectors: ['svg'] })

    // The same interaction on both sides, then compare again.
    for (const page of [legacyPage, appPage]) await page.locator('#tabContent .unit-card').first().click()
    await expectRegionParity(legacyPage, appPage, '#tabContent')
    await expectVisualParity(legacyPage, appPage, { selector: '#mainLayout', maxDiffRatio: 0.002 })

    if (viewport.name === 'mobile') {
      // Tests can branch on the viewport (viewport.isMobile, viewport.hasTouch).
      await expect(appPage.locator('#tabContent')).toBeVisible()
    }
  })
})
```

Run it on your own port. Each port gets its own Vite cache and output folder:

```sh
E2E_PORT=3101 npx playwright test tests/e2e/parity-codex.spec.ts
E2E_PORT=3101 npx playwright test tests/e2e/parity-codex.spec.ts -g '@mobile'
E2E_TARGET=prod E2E_PORT=3111 npx playwright test …   # build + assemble + Pages emulator (slow)
```

When a parity assertion fails, the message lists the differences. Both snapshots (JSON), the full
difference list, the two screenshots and the diff image are attached to the test (see
`test-results/<port>/…` and the trace).

## Fixtures (`fixtures.ts`)

`legacyPage` and `appPage` live in two separate browser contexts. The apps share localStorage keys
on one origin, so a shared context would let them overwrite each other. Both contexts:

- get the config's options: `baseURL`, locale `ko-KR`, timezone `Asia/Seoul`, and the viewport,
  `isMobile` and `hasTouch` from `test.use`;
- are seeded from the same `seed` object;
- see the same `Date`;
- use a stubbed network;
- collect errors from every page they hold, pop-ups included.

The pages start blank. Navigate them with `gotoLegacy` and `gotoApp`.

| Option | Default | Meaning |
|---|---|---|
| `seed` | none | `StorageSeed` written before the first page loads (see Storage) |
| `seedMode` | `'once'` | `'once'`: reloads and pop-ups keep what the apps wrote. `'every-load'`: every top-level load reseeds. |
| `clockMode` | `'fixed'` | `'fixed'`: `Date` always returns `clockTime` while timers, rAF and `performance.now()` keep running (`clock.setFixedTime`). `'flowing'`: `Date` starts at `clockTime` and runs (`clock.install`; use `context.clock.runFor`/`fastForward`). `'real'`: untouched. |
| `clockTime` | `2026-03-15T12:00:00+09:00` | Mid-month noon KST. The builder picks the planet by KST month. |
| `network` | `'stub'` | `'stub'`: see below. `'live'`: real CDN and API (not deterministic). |
| `apiStubs` | `defaultApiStubs()` | Worker API replies keyed by `'METHOD /path'` under `/api/hof`. Passing this replaces the defaults, so spread `...defaultApiStubs()` to extend them. |
| `allowPageErrors` | `false` | `true` only attaches errors. A string, a regex or a list of them ignores matching messages. Use one regex (`/a\|b/`) rather than `[/a/, /b/]`: Playwright reads a two-item list whose second item is an object as a `[value, options]` fixture pair and silently drops it. |

Network stub:

- The Pretendard stylesheet (cdn.jsdelivr.net, loaded with the builder) gets empty CSS, so both
  apps use the same system fonts.
- `GET` and `POST /auth-status` answer "up, no outage, no restriction".
- Any other API endpoint gets 501, and the page records `unstubbed API request: POST /handle-lookup (add it to apiStubs)`.
- Any other external request is aborted and recorded as an error.

Replies with status ≥ 400 also make Chrome log "Failed to load resource". Allow that with
`allowPageErrors: [/Failed to load resource/]` when a test needs an error reply.

```ts
test.use({
  apiStubs: {
    ...defaultApiStubs(),
    'POST /handle-lookup': { json: { handle: '3-S2-1-1234567', player: 'Tester', checkedAt: 1, proof: '…', proofCheckedAt: 1 } },
    'POST /feedback': (request) => ({ status: 200, json: { ok: true, echo: request.postDataJSON() } }),
  },
})
```

`legacyContext` and `appContext` are fixtures too, for opening extra pages such as a second
window. `errorsOf(context)` lists what has been collected so far. To give a context you created
yourself the same treatment, call `prepareContext(context, options)`.

## Ready and errors (`ready.ts`)

- `gotoLegacy(page, query?, { ready, timeout, settle })` opens `/site/` plus the query. It waits
  for `__nexusAppReady === true` and no `html.nexus-booting`. When the builder is part of the
  window, it also waits for `__dpsAppReady`, `__dpsResponsiveLayoutReady` and no `#buildDirectPane.dps-booting`. That covers:
  - the main window showing the builder (for example with `lastMainView: 'builder'`);
  - `?dpsWindow=board|utility|both` and `?nexusStandalone=all`;
  - `?nexusEmbed=builder`.

  A legacy boot error (E1001 and so on) fails immediately with its code.
- `gotoApp(page, route = '/', query?)` opens `/site/next/<route>` and waits for `html[data-app-ready="1"]`.
- Both return the page's error log, a live `string[]` you can assert empty. It holds uncaught
  errors, `console.error` from every frame, and crashes. Outside the fixtures, call `trackErrors(page)` before navigating.
- `reloadAndWait(page)` and `waitForReady(page)` detect the app from the URL. `settle(page)` waits for fonts and two frames.
- `query` can be a string (`'dpsWindow=board'`), a record or a `URLSearchParams`.

## Storage (`storage.ts`)

- `seedStorage(context, seed, { mode, clear, origin })` registers an init script that writes the
  seed before any page script runs. In mode `'once'`, a cookie guard limits it to the first
  document of the context. The returned `rearm()` makes the next load seed again. The fixtures call this for you.
- Seed values:
  - strings are stored as is;
  - numbers and booleans go through `String()`;
  - objects and arrays are stored as JSON;
  - `null` removes the key.
- `nexusStorage({ save, favorites, fontScale, lastMainView, language, extra })` builds a seed in the legacy formats:
  - `save` becomes `nexusSaveData` with the exact legacy key order (`saveData()` / `saveDataString()`);
  - `favorites` is sorted.

  Unit names go through `unitId()` (`'특공대 레이너'` → `'특공대레이너'`), the form legacy stores. To seed a deliberately odd value, write the string yourself.
- `readStorage(page, { keys, omit })` returns a sorted snapshot. `readSaveData`, `readStorageJson`,
  `clearStorage` and `waitForStorage(page, key, expected)` cover the rest.
  `RANDOM_STORAGE_KEYS` lists keys that never match between contexts: the builder client id and the Hall owner token. Pass it as `omit` when comparing storage.

## DOM snapshots (`dom.ts`)

`snapshotRegion(pageOrFrame, selector, options)` returns a JSON tree of the first match:

```json
{ "tag": "button", "id": "btnViewUnitboard", "classes": ["active", "gh-nav-btn"],
  "attrs": { "aria-current": "page", "data-action": "switchMainView", "data-view": "unitboard", "type": "button" },
  "text": "유닛도감", "visible": true, "children": [ … ] }
```

- **Attributes recorded:** `data-*`, `aria-*`, `role`, `type`, `disabled`, `hidden`, `title`, `href`, `src`.
- **Boolean attributes** normalize to `''`.
- **URLs** become paths relative to the app or legacy base (`asset/brand/favicon-64.png`), without
  the legacy `?v=` parameter. Fragments and other origins are kept.
- **Classes** are sorted. **Text** is the element's own text nodes, whitespace collapsed.
- **`visible`** is `checkVisibility` with CSS visibility (display:none on the element or an ancestor,
  `visibility`, `content-visibility`). `inert` is recorded when the element is inside an `[inert]` subtree.
- **Dropped:** comments, whitespace-only text, `script`, `style`, `template` and `noscript`. Formatting, class order
  and comments therefore never cause a difference.

| Option | Use |
|---|---|
| `ignoreSelectors` | Leave elements (and subtrees) out: dynamic widgets, `#nexusHeaderVersion` |
| `unwrapSelectors` | Replace extra wrapper elements the React tree needs with their children |
| `opaqueSelectors` | Record without children, e.g. `['svg']` when icons are a sprite on one side and inline on the other |
| `ignoreAttributes`, `ignoreClasses` | Names or regexes |
| `includeAttributes` | More attributes (`alt`, `tabindex`, `placeholder`, …) |
| `includeStyles` | Computed styles to compare, e.g. `['display', 'grid-template-columns']` |
| `includeProperties` | Live properties such as `value` and `checked`. Attributes don't show them: React keeps `value` in sync as an attribute, legacy only sets the property. |
| `maxDepth`, `pruneHidden` | Limit the tree |
| `text(text, { path, node })` | Rewrite text, e.g. mask numbers |
| `url(value, attribute)` | Rewrite URLs, e.g. `stripAssetHash` for hashed assets in the production build |

`diffSnapshots(a, b, { labels })` returns differences such as
`main#mainLayout > section#panelLeft > div.card[2] class: -is-active +is-selected`.

- Path segments are `tag#id`, or `tag.class1.class2` using the first two sorted classes.
- `[n]` is a 0-based index among siblings with the same label, shown only when the label repeats.
- Children are aligned, so one missing child is reported once (`missing in app` or `extra in app`) instead of shifting every later sibling.
- A visibility change is reported only on the highest element that changed.

`expectRegionParity(legacy, app, selector, options)` combines the two. It also takes `appSelector`,
`soft` and `maxReported`.

## Screenshots (`visual.ts`)

- `takeShot(page, { selector | clip | fullPage, mask, style })`:
  - waits for fonts and two frames;
  - finishes or cancels animations and hides the caret;
  - hides scrollbars and shoots in CSS pixels.

  `mask` paints the same colour over the matching elements on both sides.
- `compareScreenshots(page, pngA, pngB, { threshold, maxDiffRatio, ignoreRects, allowSizeMismatch })`
  decodes both PNGs on canvases in a scratch page. A pixel differs when any channel differs by more
  than `threshold × 255` (default 0.1). The result is `{ width, height, mismatchedPixels, comparedPixels, ratio, diffPng, sizeMismatch, pass }`.
  - Different sizes are compared on their overlap and fail unless `allowSizeMismatch` is set.
  - On failure, both inputs and the diff (mismatches red, ignored areas blue) are attached.
- `expectVisualParity(legacy, app, options)` shoots both pages and asserts `ratio <= maxDiffRatio` (default 0).

Compare legacy and app on the same machine in the same run, never against stored images. Korean
text uses system fonts (Apple SD Gothic Neo on macOS, Noto Sans KR or another font elsewhere), so
the pixels depend on the machine.

## Viewports (`viewports.ts`)

`forEachViewport(test, body, presets = ALL_VIEWPORTS)` declares `body` inside one describe block
per viewport, titled `@desktop 1440×900`, `@tablet 820×1180` or `@mobile 390×844`, so `-g @mobile` selects one.

- Tablet and mobile emulate touch devices: `isMobile` and `hasTouch` are set, so `(hover:none)` and `(pointer:coarse)` match.
- For a mouse-driven narrow window, use `withViewport(VIEWPORTS.tablet, { isMobile: false, hasTouch: false })`.
- `viewportUse(preset)` gives the `test.use` options. `isMobileViewport(preset)` is true for phone sizes.

## Things that differ or move: mask them

- **Version label:** legacy shows `by VAERON · V4`, the app shows `V5` (`#nexusHeaderVersion`).
- **Random storage values:** see `RANDOM_STORAGE_KEYS`.
- **Fixed clock side effects:**
  - with `clockMode: 'fixed'`, code that measures elapsed time with `Date` sees no time pass. That
    affects the legacy mouse-after-touch guard (nexus/app.js:2239), the admin idle timeout and the
    60-second auth-status cache.
  - use `'flowing'` when a test depends on these.
  - Timers, toasts and hold-to-repeat are unaffected.
- **Hover and focus:** the last pointer position keeps its hover style. Tab adds `html.nexus-tab-focus` in
  legacy. Move or click the same way on both sides before shooting.
- **Scrolling:** desktop scrolls inside `#tabContent`, `#checklistContent` and `.build-inspector`, while tablet and mobile
  scroll the document. Scroll both pages the same way before comparing.
- **Builder iframe:** the app's builder view will host the legacy builder in an iframe. Snapshot it
  with `appPage.frameLocator(…)` or a `Frame`. `snapshotRegion` accepts a frame, and `appSelector` can
  point into it.
- **Production build:** assets imported through Vite get hashed names. Pass `url: stripAssetHash`.

Measured with these defaults (`helpers.spec.ts`, and a probe that loads the same screen in two
contexts): the legacy codex, checklist and builder views and the app's routes render pixel-identical
across contexts at all three viewports, with threshold 0.
