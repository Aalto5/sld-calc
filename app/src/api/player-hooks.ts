/**
 * React hooks over player.ts. The shell starts the sync once (usePlayerSync or
 * startPlayerSync); the header's player chip and its editor run the handle lookup through
 * these, and the feedback dialog reads the status.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSelector } from '@tanstack/react-store'
import { useEffect } from 'react'
import type { Restriction } from './client'
import { apiKeys } from './keys'
import {
  authStatusQueryOptions,
  identityTag,
  localProfileUsable,
  playerInputMode,
  playerStore,
  profileUsable,
  refreshAuthStatus,
  registerPlayerEditor,
  restrictionFor,
  savePlayerHandle,
  startPlayerSync,
  TEMP_HANDLE,
  type AuthStatus,
  type PlayerInputMode,
  type PlayerProfile,
  type PlayerState,
  type SavedLookup,
} from './player'

export interface PlayerStatus {
  readonly profile: PlayerProfile | null
  /** Verified with an emergency key (handle TEMP). */
  readonly temporary: boolean
  /** Legacy localProfileUsable(): enough for the builder's preset gate. */
  readonly localUsable: boolean
  /** Legacy profileUsable(): server-confirmed and not restricted; required to send feedback. */
  readonly usable: boolean
  readonly restriction: Restriction | null
  /** A block on this connection's IP (legacy ipRestriction()). */
  readonly ipBlock: Restriction | null
  /** Latest /auth-status answer (null: none yet, or the last check failed). */
  readonly auth: AuthStatus | null
  readonly inputMode: PlayerInputMode
  /** Legacy summary `data-auth`: temporary | reauth | normal. */
  readonly authLabel: 'temporary' | 'reauth' | 'normal'
  /** Changes wherever legacy dispatched `nexus-player-change` (an effect dependency for "player changed"). */
  readonly revision: number
}

/** The status of a player state at time `now`. */
export function derivePlayerStatus(state: PlayerState, now = Date.now()): PlayerStatus {
  const { profile, auth } = state
  const temporary = profile?.handle === TEMP_HANDLE
  const restriction = restrictionFor(profile, state.restrictions)
  const localUsable = localProfileUsable(profile, auth, now)
  return {
    profile,
    temporary,
    localUsable,
    usable: profileUsable(profile, state, now),
    restriction,
    ipBlock: state.ipBlock,
    auth: auth.status,
    inputMode: playerInputMode(auth.status),
    authLabel: temporary ? (localUsable ? 'temporary' : 'reauth') : 'normal',
    revision: state.revision,
  }
}

/** A slice of the player state. */
export function usePlayerState<T>(selector: (state: PlayerState) => T, compare?: (a: T, b: T) => boolean): T {
  return useSelector(playerStore, selector, compare ? { compare } : undefined)
}

/**
 * The player status, derived on every render: a TEMP profile's usability depends on the clock,
 * and legacy re-checked it on every call (e.g. on each keystroke in the feedback form).
 */
export function usePlayerStatus(): PlayerStatus {
  return derivePlayerStatus(useSelector(playerStore, (state) => state))
}

export interface AuthStatusView {
  readonly status: AuthStatus | null
  readonly fetchedAt: number
  readonly isFetching: boolean
}

/**
 * Keeps the current identity's /auth-status fresh while mounted and enabled: it is fetched when
 * missing or older than 60 s, and again whenever the identity changes (legacy editor refresh()).
 * The answer itself is the store's, so it survives identity changes until the next one arrives.
 */
export function useAuthStatus({ enabled = true }: { enabled?: boolean } = {}): AuthStatusView {
  const tag = useSelector(playerStore, (state) => identityTag(state.ownerToken, state.ownerToken ? state.lookup?.handle : undefined))
  const query = useQuery({ ...authStatusQueryOptions(tag), enabled })
  const auth = useSelector(playerStore, (state) => state.auth)
  return { status: auth.status, fetchedAt: auth.fetchedAt, isFetching: query.isFetching }
}

/**
 * For a player editor component: while `active` (on screen), it counts for the 60 s auth poll
 * and keeps the auth status fresh. Returns the player status.
 */
export function usePlayerEditor(active: boolean): PlayerStatus {
  useEffect(() => (active ? registerPlayerEditor() : undefined), [active])
  useAuthStatus({ enabled: active })
  return usePlayerStatus()
}

export interface SaveHandleVariables {
  /** What the user typed: handle digits (prefix optional) or, in emergency mode, the key. */
  readonly value: string
  /** Cancels the lookup (legacy: closing the editor or changing the profile aborts it). */
  readonly signal?: AbortSignal
}

/**
 * The editor's 인증 button (legacy savePlayerHandle). On success the store holds the new lookup
 * and the new identity's auth status is fetched (legacy refresh() after a lookup). Errors are
 * ApiError; show them with apiErrorText() (fallback key 'lookupFailed').
 */
export function useSavePlayerHandle() {
  const client = useQueryClient()
  return useMutation<SavedLookup, Error, SaveHandleVariables>({
    mutationKey: apiKeys.player.saveHandle(),
    mutationFn: ({ value, signal }) => savePlayerHandle(client, value, signal),
    networkMode: 'always',
    onSuccess: () => {
      void refreshAuthStatus(client)
    },
  })
}

/** Starts the player sync for the app's QueryClient (see startPlayerSync). For the shell. */
export function usePlayerSync(): void {
  const client = useQueryClient()
  useEffect(() => startPlayerSync(client), [client])
}
