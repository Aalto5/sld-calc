# NEXUS domain

Pure TypeScript ports of the legacy nexus state machine (`nexus/app.js`, the state part of
`nexus/checklist.js`). No React, TanStack, DOM or localStorage: functions over a state draft,
plus memo caches keyed by the `Catalog` (WeakMaps). Everything is re-exported by `index.ts`
(except `data.ts`, `materials.ts` and `essence.ts`, which have their own owners and imports).

Parity is the contract: the same inputs give the same Map orders, the same saved strings and
the same toasts as legacy, quirks included. The differential tests run the real legacy code
(`tests/legacy/harness.ts`).

## Modules

| File | Contents | Legacy |
|---|---|---|
| `system.ts` | constants, ids, `clean`, `normalizeSavedId`, cart tabs, `NexusView` | app.js §01–03 |
| `catalog.ts` | units, parsed recipes, predicates, limits, comparators | app.js §03 |
| `state.ts` | `NexusState`, `NexusSnapshot`, `NexusContext`, `OpResult`, `Toast` | closure state |
| `context.ts` | `createNexusContext(cat, { view, translate, presets })` | – |
| `requirements.ts` | `calculateBoardRequirements`, `getDependencies`, reasons | app.js §07 |
| `mutations.ts` | low-level map writes shared by the operations | app.js §03, §06 |
| `progress.ts` | clamp, completion, group complete/restore, group ids and counts | app.js §06, §09; checklist.js §06 |
| `selection.ts` | unit board, stepper, select all, cart, resets, unit lists | app.js §10, §11 |
| `search.ts` | search keys, `findUnitFlexible`, suggestions, `processCommand` | app.js §04 |
| `presets.ts` | preset book, targets, usage sync, `runPreset` | app.js §04 |
| `persistence.ts` | `nexusSaveData` and `nexusFavorites` parse/serialize, sanitize | app.js §03 |
| `reconcile.ts` | the state part of the update pipeline | `debouncedUpdateAllPanels` + `saveNexusState` |
| `checklist.ts` | the checklist board as a model, recipe rows, card notes, group collapse | checklist.js §02–§05; app.js `formatRecipe`, `getUnitCardNotesHtml`, `updateBoardPanel` |

## State and context

`NexusState` holds the legacy closure Maps. Their insertion order is persisted, so every
operation replays legacy's order of `set`/`delete` calls.

| Field | Legacy | Meaning |
|---|---|---|
| `active` | `activeUnits` | 선택: selected targets → qty |
| `paused` | `pausedUnits` | 보류 |
| `completed` | `completedUnits` | craft progress of targets and materials |
| `completedTargets` | `completedTargets` | 완료: finished targets → qty |
| `retained` | `_selectionResetRetainedCompleted` | progress kept by 선택 초기화 |
| `presetUsed` | `_presetUsed` | preset index → used (derived, persisted) |
| `cartTab` | `_cartTab` | `'active' \| 'paused' \| 'done'` |
| `hideCompleted` | `_hideCompleted` | 완료 숨기기 |

`createEmptyState()`, `cloneState(snapshot)` (copies every Map). Publish states as
`NexusSnapshot` (read-only view); mutate only a clone.

`NexusContext` = `{ cat, presets, view, translate? }`, built by `createNexusContext(cat, options)`:

- `view`: the nexus view the change happens in (`'unitboard' | 'checklist'`, legacy
  `_currentViewMode`; while the builder is shown, pass the last nexus view). Only 도우미 depends
  on it: in `'checklist'` it is skipped when a recipe is consumed and counts as ready.
- `translate`: only while English is displayed, the unit-name translation (legacy
  `nexusI18n.translate`); it adds English search keys. Pass one stable function per language
  (search keys and preset targets are memoized by function identity).
- `presets`: defaults to `getPresetBook(cat)`.

## The store loop

```ts
// Boot (main window)
const fav = parseFavorites(cat, localStorage.getItem('nexusFavorites'))
if (fav.changed) write('nexusFavorites', serializeFavorites(fav.favorites))
const state = parseSaveData(ctx, localStorage.getItem('nexusSaveData'))
reconcile(ctx, state)
write('nexusSaveData', serializeSaveData(state))   // legacy always writes once at boot

// Every operation
const draft = cloneState(current)
const result = op(ctx, draft, ...args)
if (result.commit) reconcile(ctx, draft)            // clamp → preset sync → sanitize
publish(draft)                                       // also when !commit (switchCartTab)
if (result.commit) writeIfChanged('nexusSaveData', serializeSaveData(draft))
if (result.haptic) navigator.vibrate?.(15)
if (result.clearHighlight) clearTrackingHighlight()
if (result.toast) showToast(result.toast.message, result.toast.type)
```

- Persist only after a commit: legacy saves inside its update pipeline, so a cart tab switch
  (`switchCartTab`, no commit) is saved with the next committed change.
- Write `nexusSaveData` only when the string differs from the last one written (legacy
  `lastSavedPayload`).
- Standalone windows (legacy `NEXUS_WINDOW_MODE` `'nexus' | 'combined'`) never write
  `nexusSaveData`. On a `storage` event for it they run
  `parseSaveData(ctx, event.newValue, current)` then `reconcile` (`previous` is kept when the
  value is missing or not an object, as legacy does).
- `reconcile` returns the requirements of the reconciled state (`BoardRequirements`).
- Legacy batches the changes of one animation frame into one pipeline run; reconciling after
  each committed operation only differs when two user operations land in the same frame.

`OpResult` = `{ commit, haptic, clearHighlight, toast }`; `NO_OP`, `UPDATED` (commit, no
haptic: legacy `debouncedUpdateAllPanels()`), `committed({ clearHighlight, toast })` (legacy
`commitNexusStateChange`). Toast messages are the legacy Korean texts; type `'ok' | 'warn'`.

## Operations

All take `(ctx, draft, ...)` unless noted and return an `OpResult` (plus the listed extras).

| Function | Legacy | Result / UI duties |
|---|---|---|
| `toggleUnitSelection(ctx, s, uid, forceQty?)` | `toggleUnitSelection`; card click passes 1 | `UPDATED` or `NO_OP` (unknown, restricted) |
| `setUnitQty(ctx, s, uid, value)` | `setUnitQty` | `UPDATED`/`NO_OP`; not for one-time/restricted |
| `smartChangeStep(delta, tick, shift)` / `smartChange(ctx, s, uid, step)` | `startSmartChange` / `runSmartStep` (`smartChange` action) | one tick; the UI vibrates on press and on every repeat (see timing) |
| `toggleSelectAllTab(ctx, s, key, favorites)` | `toggleSelectAllTab` | `committed()`; `key` = category or `FAVORITES_COLLECTION` |
| `resetUnitboard(ctx, s)` | `resetUnitboard` | toast `N종 선택 해제됨 · 보류·완료·재료 유지 ✓`; `count` |
| `resetAll(ctx, s)` | `restoreAllCompleted` timer body | after the UI's 2 s confirm |
| `pauseCartUnit`, `discardActiveCartUnit`, `discardPausedCartUnit`, `discardCompletedCartUnit`, `restoreUnit`, `restorePausedUnit` (`ctx, s, uid`) | `pauseCartItem`, `removeActiveUnit`, `removePausedUnit`, `removeCompletedUnit`, `restoreUnit`, `restorePausedUnit` | `committed()` or `NO_OP` |
| `pauseAllActiveUnits`, `restoreAllPausedUnits`, `restoreAllCompletedUnits`, `clearCartItems` (`ctx, s`) | same names | `clearCartItems` acts on `s.cartTab` |
| `switchCartTab(s, tab)` | `switchCartTab` (`setCartTab`) | `NO_OP`, but `s.cartTab` changed: publish, do not persist |
| `toggleHideCompleted(s)` | `toggleHideCompleted` | `UPDATED` |
| `completeUnit(ctx, s, uid, amount?)` | checklist `completeUnit`; `completeUnit` (all) and `addComplete` (1/10) | `processed`; the UI keeps the 300 ms lock |
| `applyCompletedUnit(ctx, s, uid, amount, calc)` | checklist `applyCompletedUnit` | crafts done (no OpResult) |
| `completeGroup(ctx, s, level, restoreLevels)` | checklist `completeGroup`, confirmed click | toast `<label> · N종 완료됨 ✓`; `count` |
| `resetGroupCompleted(ctx, s, level, restoreLevels)` | checklist `resetGroupCompleted` (`resetGroup`) | toast `<label> · N종 복구됨 ✓`; the UI drops a pending group confirm |
| `processCommand(ctx, s, value)` | `processCommand` (search box) | `CommandResult`, see below |
| `runPreset(ctx, s, idx)` | `runPreset` action | `PresetResult` `{ ran, command, filtered }` |
| `toggleFavorite(cat, favorites, uid)` | `toggleFavorite` | new Set or `null`; write `serializeFavorites` now, vibrate; no pipeline |

Lower level (also exported): `setActiveUnitQty`, `setPositiveMapValue`,
`subtractCompletedUnitQty`, `deleteCompletedRecipe`, `removeActiveUnitState`,
`releaseCompletedTarget`, `clampCompletedUnits`, `pruneRetained`,
`resetCompletedMaterialsByLevel`, `syncPresetUsageState`, `applyFinalGoalPresetTopLevelFilter`,
`filterTopLevelFinalGoalTargets`, `sanitizeRuntimeState`.

### Group operations and restore levels

`restoreLevels: ReadonlyMap<UnitId, number>` is legacy `_unitRestoreLevels`: 5 최종 목표,
4 직속 재료, 3 히든 재료, 2 기본 재료, as the checklist classification assigns them while
rendering (its Map order matters). Legacy only refreshes it in the checklist view; the caller
supplies it. Helpers: `getGroupRestoreIds`, `getGroupCompletionIds`,
`getGroupActionCounts(ctx, s, calc, level, levels)` (`complete` = 0 disables 완료, `restore`
= 0 disables 복구), `getGroupCompleteLabel`, `getGroupRestoreLabel`, `completeGroupSignature`.

### Commands and presets

`processCommand` returns `{ blank, matched, restricted, notFound, changed, clearInput,
switchToUnitboard, ...OpResult }`:

- blank input: nothing at all (`blank`).
- anything matched: `UPDATED`; clear the search input; when `ctx.view` is not
  `'unitboard'`, switch to the unit board (legacy tests `_currentViewMode`, which keeps the
  last nexus view while the builder is shown). Partial failures are silent.
- nothing matched: clear the input; toast `선택제한 유닛입니다.` (a restricted match) or
  `유닛을 찾을 수 없습니다.` (`warn`).

`runPreset` runs the preset's command the same way (input clearing and view switch included),
applies the final-goal top-level filter, marks the preset used and re-syncs usage. `ran` is
false for an unknown index or a used preset (its button is disabled).

Search box: `getSearchSuggestions(cat, input, translate)` (≤ 8, for the text after the last
`/` and before `*`), `applySuggestion(input, displayedName)` for the picked option (legacy
used the option's text, i.e. the English name while English is displayed),
`findUnitFlexible`, `unitSearchKeys`, `unitMatchIndex`, `getSearchableUnits`.

## Queries

- `calculateBoardRequirements(cat, active, completed)` → `{ reqMap, baseMap, reasonMap,
  autoCostReq }`, memoized (32 entries per catalog; never mutate the result). Reasons are
  structured (`material` `MAT_<parent>`, `tool` `TOOL_<parent>`, `target` `TARGET_<id>`,
  with `depth`, `cond`, `reqQty`, grade rank and tag class) instead of legacy HTML.
- `getDependencies(cat, uid)`, `getUnitCompletionState`, `getCompletedRecipeReadyQty`
  (≥ 1 shows 완료 준비됨), `isAutoRecipeRequirementSatisfied`.
- Unit board: `getUnitboardItems` (raw order), `getUnitboardDisplayItems` (card order),
  `getSelectAllItems`, `isTabAllSelected`. Cart: `getCartMap`, `getCartUnits`.
- Presets: `getPresetBook`, `getPresetGroups`, `isFinalGoalPreset`,
  `getPresetCommandTargets`, `isPresetActiveInCart`, `getCartPresetUnitQty`,
  `isTargetCoveredByHigherTarget`.

## Checklist model

`buildChecklistModel(ctx, snapshot, calc, { tracked, pageSize })` computes everything legacy
`updateChecklist` (with `renderChecklist`, `updateEmptyMsg`, `updateHideCompletedBtn` and the
tracking banner) writes into `#checklistContent`. `ctx.view` must be `'checklist'`; `calc` is the
snapshot's requirements (what `reconcile` returns); `tracked` is legacy `_currentHighlight`;
`pageSize` is `CHECKLIST_PAGE_SIZE` (6), or `CHECKLIST_MOBILE_PAGE_SIZE` (2) while
`CHECKLIST_MOBILE_PAGING_QUERY` matches (legacy re-renders on its change). Texts are the legacy
Korean; numbers stay numbers and separate text nodes stay separate pieces.

- `restoreLevels` (legacy `_unitRestoreLevels`, its insertion order) is what `completeGroup`,
  `resetGroupCompleted` and `getGroupActionCounts` take; `nativeLevels` sorts 히든 재료.
- `groups` (GROUP_DEFS order): `shown`, `collapseOverride`, `count` (`'{done} / {total}'`),
  `complete` / `restore` buttons (count, disabled, label, description, status, title), `slots`
  in display order, `pages`, and `unpaged` (hidden cards kept out of the pages while tracking).
- each slot: grid, level, kind, `needed`, the class flags (`completed`/has-target, `finalGoal`,
  `directMaterial`, `materialReady`, `highlighted`), `hidden`, the track button, `usage`
  entries, `conditions`, `recipe` (`multi`, the tab `meta`, the goal block `countText`, rows),
  `notes`, `essence` (final goals) and the `craft` row.
- board: `empty`, `trackingBanner`, `hideCompleted`, `highlightMode`.

`buildRecipeRows(cat, unit, multi)` is legacy `formatRecipe` as data for every mode (checklist
rows, unit-card badges, stacked rows of 데하카고치/데하카의오른팔); the markup per mode is in the
`RecipeRows` doc comment. `getUnitCardNotes(cat, id)` is `getUnitCardNotesHtml` (unit cards use
both too). `formatConditionText` is the legacy join with `' · '`. `CHECKLIST_TEXT` holds the
fixed UI texts.

UI state stays in the UI: each card's detail tab (legacy `data-detail-view`, kept across
updates), the 300 ms complete lock, the 4 s group-complete confirmation (pending label and
title in `CHECKLIST_TEXT`; while pending legacy keeps the pending title, and when the timer
expires it shows the bare `description` until the next update), the scroll position, and the
group collapse. Collapse is a reducer over `ChecklistCollapse` (`.collapsed`, grid hidden, icon
turned, per group): `createChecklistCollapse()`, `toggleChecklistGroup` on a title click,
`trackChecklistCollapse(prev, next)` when the tracked uid changes (snapshot on the first
track), and `applyChecklistCollapse(state, model)` exactly once per legacy update (new model),
which writes the overrides into the state (they stick) and restores the snapshot on the first
update without tracking.

## Timing that stays in the UI

- Stepper: pointerdown runs tick 1 at once, tick 2 after 400 ms, then every 75 ms, 70 ms, …
  down to 20 ms (start 80 ms, −5 ms per tick); every tick vibrates. Pass the tick number to
  `smartChangeStep` (Shift: ×5). Stop on pointerup/pointercancel/touchend/touchcancel/mouseup/
  contextmenu and when the page is hidden. A keyboard activation (click with `detail === 0`)
  is one tick 1. The card click that follows a stepper press on the same card is swallowed.
- `completeUnit`: a 300 ms per-unit lock (its buttons disabled) after every call.
- `completeGroup`: the first click arms a 4 s confirmation for (level,
  `completeGroupSignature(state)`); only a second click with the same level and signature
  calls `completeGroup`, any other re-arms.
- 전체 초기화: the first click arms 2 s (a second click cancels); then `resetAll`; then 1.5 s
  during which clicks are ignored.

## Persistence

`parseSaveData(ctx, raw, previous?)`, `serializeSaveData(state)` (byte-identical key order:
active, paused, completed, selectionResetRetainedCompleted, completedTargets, cartTab,
presetUsed, hideCompleted), `sanitizeRuntimeState(cat, state)`, `parseFavorites(cat, raw)` →
`{ favorites, changed }`, `serializeFavorites(set)` (sorted), `toggleFavorite`.

Load rules: ids go through `normalizeSavedId` (aliases 테사다르 → 태사다르, 케이다란초석 →
케이다린초석); qty must `parseInt` to > 0; selections are capped by the unit limit, completed
and retained keep their qty until the clamp; unknown ids are dropped, restricted ones are not;
`presetUsed` keeps indices of the book; non-JSON input clears the six maps.

## Legacy quirks kept (each pinned by `tests/unit/nexus-quirks.test.ts`)

- Completing a merged target (one that is also an ingredient of another target) does not
  reduce its children's need.
- Tools (말라쉬 → 드라켄레이저천공기) are needed once per parent but consumed per craft.
- `autoCostReq` counts nested auto costs at every level (타이커스핀들레이: 자동포탑 10 vs 5).
- `reqMap` keeps zero entries.
- Restricted units in a save survive loading (and can no longer be toggled).
- Restoring a restricted unit from 보류 deletes it.
- Pausing a target drops its unretained material progress (clamp).
- Partial command failures are silent; only a fully failed command toasts.
- `노바` resolves to 비밀작전노바, `케리건` to 원시케리건, `ares` to nothing (invisible).
- `+10` does nothing when fewer than 10 remain.
- Names sort with the runtime's default locale (final-goal presets use `'ko'`).
- The unit id `ares` vs the raw cost-board name `ARES`.
- A re-selected completed target is dropped by the sanitize at save.
- Restoring a completed target consumes its recipe progress again.
- A card click selects qty 1, dropping a paused qty.
- The search input is cleared after any non-blank command, also on failure and by presets.
- A cart tab switch is saved with the next commit.
- 도우미 is skipped and counts as ready only in the checklist view.
- `resetGroupCompleted(5)` clears `presetUsed`, which the sync then re-marks.
- 선택 초기화 retains progress so the clamp keeps it.

## Deliberate deviations

- Requirements memo: legacy caches 8 results by the sorted selection, so a reordered
  selection got Map orders of an earlier one; the port keys by active insertion order
  (32 entries), giving what a fresh legacy calculation gives.
- `reconcile` returns (and the store publishes) the state after sanitize. Legacy renders
  before its save step, so after re-selecting a completed target (e.g. a preset that lists it)
  its board and cost board keep showing that target's materials until the next update, while
  the save never contains it. Views built from the published state show the sanitized state.
- Dead code dropped: 특수조건, `preventStack`/`hidden` presets, `autoCostReason` and
  `baseAutoCostReq`, the cost-board atom branches for ids that are not units (every
  completion atom is a unit; pinned by a test).
- DOM-coupled steps are left to the UI: timers and locks above, view switch and input
  clearing for commands, the tracking highlight, haptics, the checklist classification
  that produces `restoreLevels`.
- An empty uid on the cart's remove buttons is ignored inside the operation (legacy's click
  switch checked it).
- Checklist model: an id listed both as selected and completed target is classified once
  (legacy processed its card twice; a sanitized state never has one). Recipe parts of an
  unknown grade get color `''` where legacy wrote `color:undefined` (no such grade in the data).

## Tests

- `tests/e2e/checklist-model.spec.ts` (Playwright, `E2E_PORT=3102 npx playwright test
  tests/e2e/checklist-model.spec.ts`): the checklist model against the real legacy DOM at
  `/site/`, desktop (pages of 6) and phone (pages of 2). A test-only init script keeps the
  context legacy passes to the checklist factory; seeds are written into its Maps and the real
  update pipeline runs; tracking and group toggles go through the real click listener. Every
  step compares the whole board, `_unitRestoreLevels` and the collapse reducer. Size via
  `CHECKLIST_SEQUENCES` / `CHECKLIST_STEPS`.

- Per module (`*.test.ts` next to the code) and `tests/unit/nexus-ops.test.ts`: every
  operation on seeded states against its legacy entry point, state and effects (update
  requested, vibration, highlight cleared, toasts).
- `tests/unit/nexus-fuzz.test.ts`: seeded random action sequences in both views, compared
  after every action (stored strings, in-memory payload, requirements, toasts). Size via
  `FUZZ_SEQUENCES` (per view, default 40), `FUZZ_ACTIONS` (default 30), `FUZZ_SEED`;
  `FUZZ_REPORT=<file>` appends per-action statistics. A mismatch reports the seed, the boot
  values and the action prefix.
- The harness runs legacy timers on a fake clock (`timers: 'fake'`: `advanceTime`,
  `runNextTimer`), so the 300 ms lock, the 4 s confirm, the 2 s reset and the stepper hold run
  deterministically through the real click and pointer listeners.
