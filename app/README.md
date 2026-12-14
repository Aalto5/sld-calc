# NEXUS app

The TanStack rewrite of the 개복디 넥서스 web app. It replaces the legacy nexus side (unit codex,
나의 조합, checklist, header, feedback) with a React app, and hosts the legacy DPS builder
unchanged in a same-origin iframe. The legacy site at the repository root keeps working as
before and is deployed alongside the app.

## Commands

Run from `app/` with Node ≥ 22 and pnpm 11.

| Command | What it does |
|---|---|
| `pnpm install` | install dependencies |
| `pnpm dev` | dev server on :3000: app at `/site/next/`, legacy site at `/site/` (same origin) |
| `pnpm typecheck` | `tsc --noEmit` (TypeScript 7) |
| `pnpm test` | Vitest: unit, component and differential tests (~15 s) |
| `pnpm test:e2e` | Playwright: smoke, parity and embed specs (installed Chrome) |
| `pnpm build` | production build, preview layout (`dist/client`) |
| `pnpm build:cutover` | production build, cutover layout |
| `pnpm pages` | assemble the GitHub Pages artifact: legacy site + app (`dist/pages`) |
| `pnpm preview` | serve `dist/pages` like GitHub Pages on :4173 |

Useful variables:

- `E2E_PORT=3100`: the port Playwright starts its server on. Each port gets its own Vite cache
  and output folder, so runs can go side by side.
- `E2E_TARGET=prod`: run the e2e specs against build + assemble + the Pages emulator instead of
  the dev server.
- `FUZZ_SEQUENCES`, `FUZZ_ACTIONS`, `FUZZ_SEED`: size of the domain fuzz
  (`tests/unit/nexus-fuzz.test.ts`). The default is 40 sequences × 30 actions per view; the
  port has passed 300 × 60.

## Layouts and deployment

GitHub Pages serves the repository at `https://nxsweb.github.io/site/`. It has no rewrites, so
the build writes one copy of the SPA shell per route (`index.html`, `checklist.html`,
`builder.html`, `popout/materials.html`) plus `404.html`.

The paths below use the mount `/site/`. A fork or a renamed repository is served at a different
path: `node scripts/build.mjs --mount /<repo>/` (or `NEXUS_PAGES_MOUNT`) changes it, and the
deploy workflow passes the path from the repository's Pages settings, so it works unchanged on
any fork. `assemble-pages.mjs` reads the mount from `dist/client/version.json`; for
`serve.mjs`, pass the same `--mount`.

| Layout | App | Legacy site |
|---|---|---|
| `preview` (default) | `/site/next/` | `/site/` (unchanged URLs) |
| `cutover` | `/site/` | `/site/legacy/` |

Deploy with the manual workflow `.github/workflows/deploy-pages.yml` (Actions → *Deploy to
GitHub Pages* → choose the layout). It type-checks, tests, builds, assembles and deploys.
Before the first run, switch *Settings → Pages → Source* to **GitHub Actions**; until then the
site keeps being served from the `main` branch.

Suggested rollout:

1. Deploy `preview`, then use the app at `/site/next/` on real devices. The Worker API answers
   only `https://nxsweb.github.io`, so player checks, feedback, the Hall of Fame and preset
   saving work there and nowhere else: not on localhost, and not on a fork's Pages site.
2. Deploy `cutover`. The app shell writes `window.APP_VERSION` (legacy's, read from
   `index.html` at build time) and `window.APP_BUILD` (the build id) as literals, like legacy's
   `index.html`. Open legacy tabs poll their page for those two values, so they see the app as a
   new build and reload into it (at startup) or offer a 새로고침 notice (later).
   Legacy query parameters are redirected: `?nexusStandalone=build` goes to
   `/popout/materials`, and `?dpsWindow=…` and `?nexusStandalone=all` go to the legacy page.
3. Roll back by deploying `preview` again, or by switching Pages back to the `main` branch.

## Compatibility contract with the legacy site

The two apps share an origin and therefore localStorage. The app reads and writes the same keys
with byte-identical formats, so users keep their state and can move between the two:

- nexus state: `nexusSaveData` (the legacy JSON shape and Map order), `nexusFavorites` (a sorted
  id array);
- preferences: `nexusFontScaleV2`, `nexusLastMainView`, `nexusLanguage`;
- player identity: `nexus.hall.owner.v1`, `nexus.hall.player`, `nexus.hall.handle-lookup.v1`;
- builder: `gbd_dps_calculator:*`, only ever touched by the legacy builder in the iframe.

Main windows adopt `nexusSaveData` and `nexusFavorites` written by other windows, for example a
legacy tab, instead of overwriting them later. Pop-out windows are read-only.

The builder runs as `index.html?nexusEmbed=builder` (legacy `index.html` plus
`common/embed-bridge.js`). That is the builder with its main-window behaviour (preset manager,
Basic Settings, Hall of Fame, ADMIN) but without the legacy nexus app, header or update
polling. The host talks to it through `window.NexusEmbedBridge` and `postMessage`. The protocol
types are in `src/features/builder/bridge-protocol.ts`. Every legacy change for this is gated
on that flag, and `tests/e2e/legacy-embed.spec.ts` checks that the existing legacy modes
behave as before.

Other changes this fork makes to the legacy files:

- `common/player.js`: the entry gate only runs on the origins in `GATE_ORIGINS`
  (`https://nxsweb.github.io`), or where `window.NEXUS_ENTRY_GATE` is `true`. Elsewhere the
  header chip offers verification (state `none`, 플레이어 인증 / 미인증).
- `index.html`: a toast's close button closes it, also when the toast has an action button.
- `common/i18n.js`, `common/i18n-en.js`: the English toggle and its dictionary.

## Architecture

```
src/
  routes/       file routes: /, /checklist, /builder (pathless _app layout), /popout/materials
  shell/        AppRoot (boot, stores, update check), header, boot screen, toasts, document attrs
  features/     codex (unit board), inspector (나의 조합 + pop-out), checklist, feedback,
                player (header chip and its verification popover), builder (iframe host
                and bridge)
  domain/       pure TypeScript port of the nexus logic: catalog, state, operations,
                requirements, materials, essence, presets, search, persistence, checklist model
  state/        TanStack Store: nexus store loop, prefs, UI state, interaction timing
  api/          Worker client, player identity, feedback, deploy update check (TanStack Query)
  i18n/         message catalogs (UI) and the exact port of the legacy translator (data text)
vite/           build env and the legacy plugin (virtual modules, dev serving of the legacy site)
scripts/        build, Pages assembly, Pages emulator
tests/          legacy VM harnesses, unit tests, e2e helpers and specs
```

- **Rendering.** TanStack Start runs in SPA mode. The prerendered shell holds only the static
  `<head>` and a boot screen; all UI renders on the client (`ClientOnly`), because the state
  lives in localStorage.
- **Styling.** The legacy stylesheets are reused unchanged as global CSS (`nexus/style.css`,
  `common/feedback.css`, `nexus/checklist.css`, then `src/styles/app.css`). Every component
  reproduces the legacy runtime DOM: same ids, classes, `data-*` and `aria-*` attributes,
  texts.
- **Logic.** `src/domain` holds pure functions over a state draft. The store
  (`src/state/nexus-store.ts`) runs the legacy update pipeline after each operation: clone,
  operate, reconcile, publish, persist if changed. See `src/domain/README.md` and
  `src/state/README.md`.
- **i18n.** UI strings live in per-feature `messages.ts` catalogs. Tests check that each
  English entry equals what the legacy DOM translator produces. Data strings (unit names,
  conditions, notes) go through `useDataText`, a port of `common/i18n.js`'s translator proven
  byte-identical on the dictionary and on 2,289 UI strings. The dictionary
  (`common/i18n-en.js`) is lazy-loaded.

### TanStack libraries

| Library | Decision | Why |
|---|---|---|
| Start | used, SPA mode | static output for GitHub Pages; file routes, code splitting, head management |
| Router | used | the three main views and the pop-out are routes; the basepath comes from Vite `base` |
| Query | used | Worker API (auth status, handle lookup, feedback) and the `version.json` update check |
| Store | used | nexus state, prefs and UI state with fine-grained selectors; already a Router dependency |
| DB | deferred | its localStorage collections use their own envelope, which would break the keys shared with legacy; the nexus domain is a graph computation, not relational; still a release candidate. Revisit for the Hall of Fame and admin (query collections) |
| Table | deferred | no tables on the nexus side; useful when the builder, Hall of Fame or admin are ported |
| Redact | omitted | an experimental alternative React runtime |
| Highlight | omitted | a code syntax highlighter; nothing to highlight here |

## Testing

- **Differential unit tests.** `tests/legacy/harness.ts` runs the legacy `nexus/*.js` in a
  Node VM, with fake timers; `tests/legacy/i18n-harness.ts` does the same for the translator.
  The port's results are compared with legacy's for the same inputs. This covers stored
  strings, Map orders, toasts, requirements, materials, essence and translations, plus a
  seeded fuzz over random action sequences in both views.
- **Model vs legacy DOM.** `tests/e2e/checklist-model.spec.ts` compares the checklist model
  with the live legacy page over hundreds of states.
- **Parity e2e.** `tests/e2e/parity-*.spec.ts` open the legacy page and the app side by side
  with the same seeded storage, at desktop, tablet and mobile sizes, in Korean and English. They
  compare the region DOM, the pixels and localStorage after each interaction step. See
  `tests/e2e/helpers/README.md`.

## Known differences from legacy

Each one is deliberate and documented in the module that makes it:

- The new app shows the state after the save-time cleanup. Legacy drew one frame-batch early:
  for example, a re-selected completed target stayed visible until the next update.
- Main windows follow storage changes made by other windows, and pop-outs never write.
- Network errors show Korean texts instead of browser error strings.
- No entry gate and no blocked page. Legacy (V6) shows its entry gate only on
  `https://nxsweb.github.io`, the one origin the Worker API serves; elsewhere it behaves as the
  app does, and the header chip reads 플레이어 인증. Its blocked page for a restricted handle or
  IP is not ported: the app hides the chip (restricted handle) or keeps its popover shut (IP
  block), and disables the feedback fields.
- An IP block that arrives in a verified player's auth check shows at once. Legacy shows it with
  the next change, because its handle-restriction result overwrites the "changed" flag.
- A keyboard press on a card stepper steps once; legacy ignored it.

## Not ported yet

The DPS builder, Hall of Fame and admin console still run as legacy code inside the builder
iframe. Porting them is the next milestone: the builder's calculator as a pure package with a
Web Worker, then its UI. TanStack Table and DB may help there.
