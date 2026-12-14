# Client state

TanStack Store state of the app. The nexus state machine itself is in `~/domain` (read its
README first); this folder publishes it, persists it with legacy's exact strings, keeps windows
in sync and holds the UI timing rules.

| File | Contents |
|---|---|
| `nexus-store.ts` | The nexus store: published snapshot and favorites, typed actions, cross-window sync, memoized selectors, hooks |
| `prefs.ts` | Font scale (`nexusFontScaleV2`, `--fs-scale`) and last main view (`nexusLastMainView`) |
| `interaction.ts` | Hold-repeat, complete lock, group confirm, 전체 초기화 and font hold: controllers + hooks |
| `ui.ts` | Unpersisted UI state: `nexusView`, `tracking` (조합 추적), `materialsExpanded`, `presetTab`; `detectWindowMode` |
| `storage.ts` | Guarded localStorage and `subscribeStorage` |
| `test-support.ts` | `createMemoryStorage` (records writes, plays other windows' writes) and `createManualClock` |

## Rules for UI code

- Read through the hooks; change state only through the actions. Published Maps are read-only
  and keep their identity while unchanged, so selectors may return them directly.
- Actions run the whole store loop: reconcile, persist, haptic, clearing the tracking highlight,
  the toast (translated in English). Do not vibrate or toast again; act only on the returned
  duties (`clearInput`, `switchToUnitboard`, `count`, `processed`, …).
- Toast and label texts from the domain are Korean source text; translate at display time.
- Hooks use the store in `<NexusStoreProvider>`, else the app store (`getNexusStore()`).

## Shell (boot and windows)

```ts
import { getNexusStore } from '~/state/nexus-store'
import { startPrefs, readLastMainView, useRememberMainView } from '~/state/prefs'
import { setNexusView } from '~/state/ui'
```

- AppRoot: once the language is ready (the boot screen waits for it), call `getNexusStore()`
  before rendering the panels, so the boot (prune favorites, parse, reconcile, write
  `nexusSaveData` once) runs with the English search keys in place, and `startPrefs()` once
  (applies the stored font scale, follows other windows). Both are idempotent.
- The window mode comes from the URL (`detectWindowMode`: any `/popout/` path is
  `'readonly'`); `initNexusStore(mode)` forces one and throws if the store already exists in
  another mode.
- Main window layout: `useRememberMainView(view)` writes `nexusLastMainView` on mount and on
  every view change ('builder', otherwise 'unitboard'), as legacy `switchLayout` did. At boot,
  legacy restored the builder only when the stored value is exactly 'builder':
  `readLastMainView() === 'builder'` → navigate to `/builder`. Keep calling `setNexusView` for
  the nexus views (the builder keeps the last one).
- Builder host: legacy pushed the scale into the builder (`NEXUS_SET_BUILDER_FONT_SCALE`) before
  writing; subscribe to `getPrefs().store` and call `bridge.setFontScale(scale)`. The iframe also
  follows `nexusFontScaleV2` through its own storage listener.

## Codex (unit board, search, presets)

```ts
import {
  useNexusActions, useUnitboardItems, useUnitQty, useIsFavorite, useCategoryCounts,
  useFavoritesTab, useTabAllSelected, usePresetGroups, useNexusContext,
} from '~/state/nexus-store'
import { useStepperHold } from '~/state/interaction'
import { setPresetTab } from '~/state/ui'
import { FAVORITES_COLLECTION, getSearchSuggestions, applySuggestion } from '~/domain'
```

- Tabs: `useCategoryCounts()` (selected units per category; `#categoryCount-N`, aria label),
  `useFavoritesTab()` → `{ count, hasActive }`. The category/favorites tab itself is local UI.
- Cards: `useUnitboardItems(key)` (display order, key = category or `FAVORITES_COLLECTION`),
  `useUnitQty(uid)` (0 = not selected), `useIsFavorite(uid)`. Click / Enter / Space:
  `actions.toggleUnit(uid)`. Favorite: `actions.toggleFavorite(uid)` (writes at once, vibrates).
- 전체 선택: `useTabAllSelected(key)` picks the label, `actions.selectAllTab(key)`.
  선택 초기화: `actions.resetUnitboard()` (disabled while nothing is selected).
- Steppers: `const hold = useStepperHold()`; on the button `onPointerDown={(e) =>
  hold.pointerDown(e, { uid, delta, cardUid })}` and `onClick={(e) => hold.click(e, { uid,
  delta })}`; on the card `onClick={() => hold.takeCardClick(uid) || actions.toggleUnit(uid)}`.
  Legacy ignored every click inside `.unit-card .uc-ctrl-area` (keep the stepper area from
  toggling the card, e.g. stop propagation there). That guard also made keyboard Enter on a
  card stepper do nothing (a legacy bug); wiring `hold.click` there fixes it but is a deviation
  to document. The cart stepper's keyboard click works in legacy.
- Search: `getSearchSuggestions(ctx.cat, input, ctx.translate)` with `useNexusContext()`;
  `applySuggestion(input, displayedName)`. Run: `const r = actions.runCommand(value)`; clear the
  input when `r.clearInput`; navigate to the unit board when `r.switchToUnitboard` (already
  narrowed to legacy's condition: something matched and the nexus view is the checklist).
- Presets: `usePresetGroups()` → tabs `{ name, label, active, presets: [{ idx, label, combined,
  used }] }` (`used` = disabled); `setPresetTab(name)`. `actions.runPreset(idx)` returns the same
  `clearInput` / `switchToUnitboard` duties.

## Inspector aside (나의 조합, 필요 재료)

```ts
import {
  useNexusActions, useCartTab, useCartUnits, useCartQty, useCartEssenceSummary, useMaterialsBoard,
} from '~/state/nexus-store'
import { useStepperHold } from '~/state/interaction'
import { toggleMaterialsExpanded } from '~/state/ui'
```

- Cart: `useCartTab()`, `actions.switchCartTab(tab)` (published, saved with the next commit),
  `useCartUnits(tab?)` (display order), `useCartQty(uid)`; row buttons `pauseCartUnit`,
  `discardActiveCartUnit` / `discardPausedCartUnit` / `discardCompletedCartUnit`,
  `restorePausedUnit`, `restoreUnit`; bulk `pauseAllActiveUnits`, `restoreAllPausedUnits`,
  `restoreAllCompletedUnits`, `clearCartItems` (current tab). Cart steppers: `useStepperHold()`
  without `cardUid`.
- `useCartEssenceSummary()` (over the current cart tab), `useMaterialsBoard()` (core or full view
  by `ui.materialsExpanded`; `toggleMaterialsExpanded()` is the 전체재료/핵심재료 button).

## Checklist

```ts
import { useNexusSnapshot, useRequirements, useNexusContext, useNexusStore, useHideCompleted, useNexusActions } from '~/state/nexus-store'
import { useCompleteUnit, useGroupComplete, useResetAll } from '~/state/interaction'
import { useTracking, useIsTracking, toggleTracking, clearTracking } from '~/state/ui'
```

- Data: `useNexusSnapshot(selector, compare?)`, `useRequirements()` (memoized
  `calculateBoardRequirements`), `useNexusContext()` for domain queries
  (`getUnitCompletionState`, `getCompletedRecipeReadyQty`, `getGroupActionCounts`, …; the
  context carries the nexus view, which 도우미 depends on). `restoreLevels` come from the
  checklist model:

  ```ts
  const store = useNexusStore()
  const ctx = store.contextFor('checklist', useNexusContext().translate) // the model wants the checklist view
  const snapshot = useNexusSnapshot((s) => s)
  const calc = useRequirements()
  const tracked = useTracking()
  const model = useMemo(() => buildChecklistModel(ctx, snapshot, calc, { tracked, pageSize }), [ctx, snapshot, calc, tracked, pageSize])
  // group buttons: complete(level, model.restoreLevels) / restore(level, model.restoreLevels)
  ```
- `useCompleteUnit(uid)` → `{ locked, disabled, complete(amount?) }`: 완료 (no amount), +1, +10;
  300 ms per unit. `disabled` adds to the buttons' own rules (legacy re-enabled them at once when
  nothing was completed, while still ignoring clicks).
- `useGroupComplete()` → `{ pendingLevel, complete(level, restoreLevels), restore(level,
  restoreLevels) }`: the first 완료 click arms 4 s for (level, signature) and the button shows
  완료 확인 while `pendingLevel === level`; `complete` returns the `GroupResult` once confirmed.
  `restore` is 복구 and drops a pending confirmation.
- `useResetAll()` → `{ phase: 'idle' | 'pending' | 'done', click }` for 전체 초기화 (pending:
  label 초기화 대기 / state 취소; done: disabled 1.5 s).
- 완료 숨기기: `useHideCompleted()`, `actions.toggleHideCompleted()`.
- 조합 추적: `useTracking()` / `useIsTracking(uid)`; the badge and reason tags call
  `toggleTracking(uid)`, Escape and outside clicks `clearTracking()`. Operations clear it
  themselves. Like legacy `toggleHighlight`, a tracking change runs the update pipeline in the
  main window, so it also saves a pending cart tab.

## Header

```ts
import { useFontHold } from '~/state/interaction'
import { FONT_SCALE_STEP, useFontScaleLabel, useFontScale } from '~/state/prefs'
```

- `const font = useFontHold()`: `onPointerDown={(e) => font.pointerDown(e, ±FONT_SCALE_STEP)}`
  (one step, then after 600 ms every 300 ms until any pointerup/cancel, touchend/cancel, mouseup,
  contextmenu or the page hiding) and `onClick={(e) => font.click(e, ±FONT_SCALE_STEP)}` (a
  keyboard activation steps once). `useFontScaleLabel()` is the `#fontSizeLabel` text.

## Pop-out (/popout/materials)

The store starts read-only there (never writes any key) and re-parses `nexusSaveData` when the
main window writes it; preferences follow the font scale. Use the inspector hooks
(`useMaterialsBoard`, `useCartEssenceSummary`, `useCartUnits`); `toggleMaterialsExpanded` works
per window.

## Testing UI code

```tsx
const store = createNexusStore({ catalog: getCatalog(), storage: createMemoryStorage(), ui: createUiStore(), language: createStore(langState), effects: { … } })
render(<NexusStoreProvider store={store}><Panel /></NexusStoreProvider>)
storage.external('nexusSaveData', value) // another window wrote
```

`createManualClock()` drives the controllers (`createStepperHold`, `createCompleteLock`,
`createGroupConfirm`, `createResetAll`, `createFontHold` take `timers`); hooks use
`browserTimers`, which follow `vi.useFakeTimers()`.

## Deviations from legacy

- **Main windows adopt other windows' writes.** On a `nexusSaveData` or `nexusFavorites`
  storage event the main window re-parses (onto its state, then reconciles), publishes, records
  the value as last written and does not write back. Legacy main windows ignored these events,
  so a legacy tab and an app tab overwrote each other with stale state; now an app tab follows.
  Legacy tabs still do not follow app tabs. After a `clear()` elsewhere the state is kept and the
  next commit rewrites it (legacy would skip an unchanged payload).
- **Main windows follow `nexusFontScaleV2`** from other windows (legacy: only standalone windows
  and the builder), without writing back.
- **Read-only windows write nothing.** The legacy standalone window still wrote
  `nexusFavorites` when pruning at boot and `nexusFontScaleV2` at boot and on storage events.
- **Font scale boot write** only when the stored string is not canonical (legacy rewrote it
  every boot; writing an identical string is not observable).
- **One pipeline run per operation**, not per animation frame (see the domain README); an
  operation's own `clearHighlight` does not run it twice.
- **Published state is after sanitize** (see the domain README).
- **completeUnit errors propagate** after unlocking the buttons (legacy swallowed them).
- The `mousedown` mouse-after-touch guard of `startSmartChange` is dropped: legacy only bound
  `pointerdown`, so it was dead.
