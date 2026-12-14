/**
 * The player editor of the header's player popover: a port of common/player.js
 * bindProfileEditor (player.js:147-197), the DOM side of the identity that ~/api/player keeps.
 *
 * Legacy recomputes the editor's DOM only at given moments (refresh, sync, typing, a lookup's
 * start and end), reading the player state live at each of them. This model keeps that timing:
 * each method mirrors the legacy function of the same name, updates a draft of what legacy
 * writes into the DOM, then publishes it as an immutable snapshot for React to render.
 * Rendering never derives these fields from the live state, so the summary, the input mode and
 * the status line change exactly when legacy changes them.
 */
import type { AuthStatus, PlayerInputMode, PlayerProfile, SavedLookup } from '~/api/player'
import {
  HANDLE_PREFIX,
  localProfileUsable,
  normalizeHandleInput,
  playerInputMode,
  playerProfile,
  playerStore,
  profileUsable,
  restrictionFor,
  TEMP_HANDLE,
  validPlayerInput,
} from '~/api/player'

/** Legacy summary `data-auth`. */
export type EditorAuth = 'temporary' | 'reauth' | 'normal'

/** The edit button: 인증\n변경 or 재인증 (disabled, not relabelled, for a restricted profile). */
export type EditLabel = 'change' | 'reauth'

/** The summary's second line: the handle, or the state of a TEMP (emergency) verification. */
export type SuffixValue = { readonly kind: 'handle'; readonly handle: string } | { readonly kind: 'temporary' | 'restored' | 'check' }

export interface SummaryProfile {
  /** The verified name (also the name's title). */
  readonly player: string
  /** A TEMP profile that is no longer usable: the name reads 재인증 필요. */
  readonly reauth: boolean
  readonly suffix: SuffixValue
}

export type GuidanceKey = 'guidanceEmergency' | 'guidanceDown' | 'guidanceReverify'

/** The status line (`[data-player-status]`): hidden, a guidance line, or a lookup error. */
export type EditorStatus =
  | { readonly kind: 'none' }
  | { readonly kind: 'guidance'; readonly key: GuidanceKey }
  | { readonly kind: 'error'; readonly error: unknown }

export interface EditorFocus {
  readonly target: 'edit' | 'input'
  /** Select the input's text after focusing it (legacy edit click). */
  readonly select: boolean
  /** Changes on every request, so the same target can be focused twice. */
  readonly seq: number
}

export interface EditorSnapshot {
  /** The editor row is shown instead of the summary. */
  readonly editing: boolean
  readonly auth: EditorAuth
  readonly editLabel: EditLabel
  readonly editDisabled: boolean
  /** null: no profile (the summary's name and suffix are empty). */
  readonly profile: SummaryProfile | null
  /** The IP line (`[data-player-ip]`): the IP the last auth answer showed, or null (hidden). */
  readonly ip: string | null
  readonly cancelHidden: boolean
  readonly inputMode: PlayerInputMode
  readonly value: string
  /** A lookup is in flight (인증 중…, aria-busy). */
  readonly busy: boolean
  readonly inputDisabled: boolean
  readonly lookupDisabled: boolean
  readonly status: EditorStatus
  /** Focus to move after this snapshot renders, or null. */
  readonly focus: EditorFocus | null
  /** Bumped by every refresh(): the summary's texts are new elements and get fitted again. */
  readonly layout: number
}

export interface PlayerEditorDeps {
  /** Legacy savePlayerHandle(value, signal) (useSavePlayerHandle().mutateAsync). */
  readonly save: (value: string, signal: AbortSignal) => Promise<SavedLookup>
  /** Legacy `void refreshAuthStatus()` at the end of refresh(): a non-forced check. */
  readonly refreshAuth: () => void
  /** A lookup succeeded and the editor closed (legacy shows the 플레이어 확인 toast). */
  readonly verified: (result: SavedLookup) => void
}

type Draft = { -readonly [K in keyof EditorSnapshot]: EditorSnapshot[K] }

function authStatus(): AuthStatus | null {
  return playerStore.get().auth.status
}

/** Legacy profileKey(): what identifies the profile the summary shows. */
export function profileKey(profile: PlayerProfile | null): string {
  return profile ? `${profile.handle}|${profile.player}|${profile.checkedAt || 0}` : ''
}

export class PlayerEditorModel {
  private readonly deps: PlayerEditorDeps
  private readonly listeners = new Set<() => void>()
  /** The lookup in flight (legacy `request`). */
  private request: AbortController | null = null
  private editingFlag = false
  private shownKey = ''
  /** Legacy `inputMode`: '' until the first lookupState(). */
  private mode: PlayerInputMode | '' = ''
  private focusSeq = 0
  private readonly draft: Draft
  private snapshot: EditorSnapshot

  constructor(deps: PlayerEditorDeps) {
    this.deps = deps
    this.draft = {
      editing: false,
      auth: 'normal',
      editLabel: 'change',
      editDisabled: false,
      profile: null,
      ip: null,
      cancelHidden: true,
      inputMode: 'handle',
      value: '',
      busy: false,
      inputDisabled: false,
      lookupDisabled: true,
      status: { kind: 'none' },
      focus: null,
      layout: 0,
    }
    // Nothing is read here: the component binds the model in an effect (bind()), so no store
    // is updated while React renders.
    this.snapshot = { ...this.draft }
  }

  /** Legacy bindProfileEditor() ends with a refresh(). */
  bind(): void {
    this.refresh()
  }

  /* ── Store protocol (useSyncExternalStore) ── */

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  readonly getSnapshot = (): EditorSnapshot => this.snapshot

  /** Legacy `editing` getter: the feedback form keeps submit disabled while the editor is open. */
  get editing(): boolean {
    return this.editingFlag
  }

  private commit(): void {
    this.snapshot = { ...this.draft }
    for (const listener of this.listeners) listener()
  }

  private requestFocus(target: EditorFocus['target'], select = false): void {
    this.draft.focus = { target, select, seq: ++this.focusSeq }
  }

  /* ── Legacy internals ── */

  private updateInputMode(): void {
    const mode = playerInputMode(authStatus())
    // A new input mode (digits, outage, emergency key) empties the field.
    if (this.mode && this.mode !== mode) this.draft.value = ''
    this.mode = mode
    this.draft.inputMode = mode
  }

  /** Legacy message(text, error): `error` is the lookup error to show, null for guidance only. */
  private message(error: unknown = null): void {
    const profile = playerProfile()
    // A restricted profile never shows a status line.
    if (restrictionFor(profile)) error = null
    const auth = authStatus()
    const guidance: GuidanceKey | null = auth?.emergency
      ? 'guidanceEmergency'
      : auth?.state === 'down'
        ? 'guidanceDown'
        : profile?.handle === TEMP_HANDLE && !profileUsable(profile)
          ? 'guidanceReverify'
          : null
    this.draft.status = error !== null ? { kind: 'error', error } : this.editingFlag && guidance ? { kind: 'guidance', key: guidance } : { kind: 'none' }
  }

  private lookupState(busy = false): void {
    this.updateInputMode()
    this.draft.busy = busy
    this.draft.inputDisabled = busy || this.mode === 'down'
    this.draft.lookupDisabled = busy || !validPlayerInput(this.draft.value)
  }

  /* ── Legacy API ── */

  /**
   * Legacy refresh(change): cancels a lookup in flight and redraws from the current profile.
   * `change` opens the editor on a profile (the 인증 변경 button).
   */
  refresh(change = false): void {
    this.redraw(change)
    this.commit()
    this.deps.refreshAuth()
  }

  private redraw(change: boolean): void {
    this.request?.abort()
    this.request = null
    const profile = playerProfile()
    const temporary = profile?.handle === TEMP_HANDLE
    const usable = localProfileUsable(profile)
    const restriction = restrictionFor(profile)
    const auth = authStatus()
    this.editingFlag = !restriction && (change || !profile || (temporary && !usable))
    this.shownKey = profileKey(profile)
    const d = this.draft
    d.editing = this.editingFlag
    d.auth = temporary ? (usable ? 'temporary' : 'reauth') : 'normal'
    d.editLabel = temporary && !usable ? 'reauth' : 'change'
    d.editDisabled = !!restriction
    d.profile = profile
      ? {
          player: profile.player,
          reauth: temporary && !usable,
          suffix: temporary ? { kind: usable ? 'temporary' : auth?.state === 'up' ? 'restored' : 'check' } : { kind: 'handle', handle: profile.handle },
        }
      : null
    // Legacy appends the value as text, so anything truthy shows.
    d.ip = auth?.ip ? String(auth.ip) : null
    d.cancelHidden = !profile || (temporary && !usable)
    // The popover's editor has no prefill (bindProfileEditor's default returns '').
    d.value = !auth?.emergency && change && profile && !temporary ? profile.handle.slice(HANDLE_PREFIX.length) : ''
    this.lookupState()
    this.message()
    d.layout += 1
  }

  /** Legacy sync(): after a player change (nexus-player-change) or a finished submission. */
  sync(): void {
    const profile = playerProfile()
    if (restrictionFor(profile)) return this.refresh()
    if (this.request) return
    if (this.editingFlag && this.shownKey === profileKey(profile)) {
      this.lookupState()
      this.message()
      this.commit()
      return
    }
    this.refresh()
  }

  /** The input's `input` event: digits mode drops spaces and the 3-S2-1- prefix. */
  input(value: string): void {
    this.draft.value = normalizeHandleInput(value, authStatus())
    this.draft.lookupDisabled = !!this.request || !validPlayerInput(this.draft.value)
    this.message()
    this.commit()
  }

  /** Enter in the input (not while composing): runs the lookup when the button is enabled. */
  enter(): void {
    if (!this.snapshot.lookupDisabled) void this.lookup()
  }

  /** The 인증 변경 / 재인증 button. */
  edit(): void {
    if (restrictionFor(playerProfile())) return
    this.redraw(true)
    this.requestFocus('input', true)
    this.commit()
    this.deps.refreshAuth()
  }

  /** The editor's 취소 button. */
  cancel(): void {
    this.redraw(false)
    this.requestFocus('edit')
    this.commit()
    this.deps.refreshAuth()
  }

  /** The 인증 button: looks the input up and stores the verified profile. */
  async lookup(): Promise<void> {
    if (this.request || !validPlayerInput(this.draft.value)) return
    const pending = new AbortController()
    this.request = pending
    this.message()
    this.lookupState(true)
    this.commit()
    try {
      // Read after lookupState(true), which empties the field if the input mode changed.
      const result = await this.deps.save(this.draft.value, pending.signal)
      if (this.request !== pending) return
      this.request = null
      this.redraw(false)
      this.requestFocus('edit')
      this.commit()
      this.deps.refreshAuth()
      this.deps.verified(result)
    } catch (error) {
      if (this.request === pending) {
        this.message(error)
        this.commit()
      }
    } finally {
      if (this.request === pending) {
        this.request = null
        const mode = this.mode
        this.lookupState()
        // The failed lookup refreshed the auth status; a new input mode gets its guidance.
        if (mode !== this.mode) this.message()
        this.commit()
      }
    }
  }

  /** Cancels a lookup in flight (legacy dispose(); the dialog unmounts). */
  dispose(): void {
    this.request?.abort()
    this.request = null
  }
}
