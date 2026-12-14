/**
 * Player identity and verification: a port of common/player.js (window.NexusPlayer) for the
 * nexus side, i.e. the feedback dialog and its player editor. The builder-only parts (ownership
 * backup and restore, the Hall of Fame) stay in the legacy builder, which runs its own
 * player.js in the iframe and shares the same keys.
 *
 * The identity lives in localStorage under the legacy keys, byte-compatible with legacy windows
 * on the same origin:
 *   nexus.hall.owner.v1          64 lowercase hex chars, created on first use
 *   nexus.hall.player            the verified player name, plain text
 *   nexus.hall.handle-lookup.v1  JSON {handle, player, checkedAt, proof, proofCheckedAt, nicknameHistory}
 *
 * `playerStore` mirrors those keys for React and keeps what legacy keeps in memory per window:
 * the restrictions the server confirmed and the latest /auth-status answer. Like legacy, the
 * functions here re-read localStorage when called, so a write by another window counts even
 * before its storage event arrives.
 *
 * /auth-status requests go through TanStack Query (one entry per identity, shared while in
 * flight, 60 s fresh). Each answer is committed to the store, which usability checks read.
 */
import { queryOptions, type QueryClient } from '@tanstack/react-query'
import { createStore } from '@tanstack/react-store'
import { z } from 'zod'
import type { Language } from '~/i18n/language'
import { translate } from '~/i18n/messages'
import { readStorage, STORAGE_KEYS, subscribeStorage, writeStorage } from '~/state/storage'
import {
  API_TIMEOUTS,
  apiRequest,
  clientError,
  isApiError,
  normalizeRestriction,
  restrictionFromBody,
  throwIfAborted,
  type ApiRequestOptions,
  type Restriction,
} from './client'
import { apiKeys } from './keys'
import { apiMessages } from './messages'

export type { Restriction } from './client'

const OWNER_KEY = STORAGE_KEYS.hallOwner
const PLAYER_KEY = STORAGE_KEYS.hallPlayer
const LOOKUP_KEY = STORAGE_KEYS.hallHandleLookup

/** The ownership keys in legacy order (NexusPlayer.ownershipKeys). */
export const PLAYER_STORAGE_KEYS = [OWNER_KEY, PLAYER_KEY, LOOKUP_KEY] as const

export const HANDLE_PREFIX = '3-S2-1-'
/** The digits the user types after the prefix. */
export const HANDLE_SUFFIX = /^\d{6,8}$/
export const OWNER_TOKEN_PATTERN = /^[a-f0-9]{64}$/
/** Emergency (Blizzard API outage) verification gives this handle and player name. */
export const TEMP_HANDLE = 'TEMP'
export const TEMP_PLAYER = '임시 사용자'

export const PLAYER_TIMING = {
  /** A non-forced auth refresh reuses an answer this young (player.js:29). */
  authFreshMs: 60_000,
  /** Auth poll while a profile or a player editor exists and the page is visible (player.js:230). */
  authPollMs: 60_000,
  /** A TEMP profile stays usable this long after the last auth answer (player.js:44). */
  tempAuthWindowMs: 120_000,
  /** A lookup proof is reused for writes this long (player.js:123). */
  proofMaxAgeMs: 29 * 60 * 1000,
} as const

const AUTH_STATUS_PATH = '/auth-status'
const HANDLE_LOOKUP_PATH = '/handle-lookup'
// Escaped, not literal: the bidi controls are invisible in source.
const CONTROL_CHARS = /[\u0000-\u001f\u007f‪-‮⁦-⁩]/
const PREFIX_INPUT = /^3-S2-1-/i

/** One verified lookup, as nicknameHistory keeps it. */
export interface LookupEntry {
  readonly handle: string
  readonly player: string
  readonly checkedAt: number
}

/** nexus.hall.handle-lookup.v1 as legacy storedLookup() returns it: other stored fields are kept. */
export interface StoredLookup extends LookupEntry {
  readonly proof?: unknown
  readonly proofCheckedAt?: unknown
  readonly nicknameHistory: readonly LookupEntry[]
  readonly [field: string]: unknown
}

/** Legacy playerProfile(): `checkedAt` only for the TEMP handle. */
export interface PlayerProfile {
  readonly player: string
  readonly handle: string
  readonly checkedAt?: number
}

type ProfileLike = Pick<PlayerProfile, 'handle' | 'checkedAt'>

/** A fresh proof to send with a write (legacy confirmedLookup()). */
export interface ConfirmedLookup {
  readonly handle: string
  readonly player: string
  readonly checkedAt: number
  readonly proof: string
}

/** A validated POST /handle-lookup answer; other fields the server sends are kept. */
export interface HandleLookupResponse extends LookupEntry {
  readonly proof: string
  readonly [field: string]: unknown
}

/** storeLookup(): the answer plus the name last seen for that handle. */
export type SavedLookup = HandleLookupResponse & { readonly previousPlayer?: string }

/** A valid /auth-status answer. */
export interface AuthStatus {
  readonly state: 'up' | 'down' | 'unknown'
  /** Emergency keys are accepted (Blizzard API outage). */
  readonly emergency: boolean
  readonly outageSince: number
  readonly checkedAt: number
  /** POST answers: the handle's restriction (null = none). Applied to the store, not read here. */
  readonly restriction?: unknown
  /** The caller's IP as the server shows it (last part masked); shown in the player editor. */
  readonly ip?: unknown
  /** A block on the caller's IP (null = none). Applied to the store as `ipBlock`. */
  readonly ipRestriction?: unknown
}

/** Legacy authState / authFetchedAt. */
export interface AuthSnapshot {
  /** Latest answer; null after a failed or invalid one, and before the first. */
  readonly status: AuthStatus | null
  /** When that answer (or failure) arrived; 0 = never. */
  readonly fetchedAt: number
  /** Request sequence number: a slower, older request never overwrites a newer answer. */
  readonly seq: number
}

/** The player editor's input: handle digits, disabled (outage), or an emergency key. */
export type PlayerInputMode = 'handle' | 'down' | 'emergency'

export interface PlayerState {
  /** Raw values of the three keys, as last read. */
  readonly stored: { readonly owner: string | null; readonly player: string | null; readonly lookup: string | null }
  /** Legacy owner(): the token when it is 64 hex chars, else ''. */
  readonly ownerToken: string
  /** Legacy storedLookup(). */
  readonly lookup: StoredLookup | null
  /** Legacy playerProfile(): null without a valid owner token. */
  readonly profile: PlayerProfile | null
  /** What the server said about each handle's restriction (memory only; legacy `restrictions`). */
  readonly restrictions: ReadonlyMap<string, Restriction | null>
  /** A block on this connection's IP, from /auth-status or an `ip_restricted` error (legacy `ipBlock`). */
  readonly ipBlock: Restriction | null
  readonly auth: AuthSnapshot
  /** Player editors on screen (legacy polls while one is visible). */
  readonly editors: number
  /** Bumped wherever legacy dispatched `nexus-player-change`. */
  readonly revision: number
}

/* ── Validation and formats (pure, player.js:55-73) ── */

/** Legacy validLookup(): a handle (or TEMP), a clean 1–40 char name and a positive safe-integer time. */
export function validLookup(data: unknown): data is LookupEntry {
  if (!data) return false
  const value = data as Record<string, unknown>
  const { handle, player, checkedAt } = value
  return (
    typeof handle === 'string' &&
    ((handle.startsWith(HANDLE_PREFIX) && HANDLE_SUFFIX.test(handle.slice(HANDLE_PREFIX.length))) ||
      (handle === TEMP_HANDLE && player === TEMP_PLAYER)) &&
    typeof player === 'string' &&
    player.length > 0 &&
    player.length <= 40 &&
    player.trim() === player &&
    !CONTROL_CHARS.test(player) &&
    typeof checkedAt === 'number' &&
    Number.isSafeInteger(checkedAt) &&
    checkedAt > 0
  )
}

/**
 * Legacy nicknameHistory(): valid non-TEMP entries from all sources (arrays are flattened one
 * level), oldest first, keeping only name changes per handle.
 */
export function nicknameHistory(...sources: unknown[]): LookupEntry[] {
  const previous = new Map<string, string>()
  return sources
    .flat()
    .filter((entry): entry is LookupEntry => validLookup(entry) && entry.handle !== TEMP_HANDLE)
    .sort((a, b) => a.checkedAt - b.checkedAt)
    .filter((entry) => {
      if (previous.get(entry.handle) === entry.player) return false
      previous.set(entry.handle, entry.player)
      return true
    })
    .map(({ handle, player, checkedAt }) => ({ handle, player, checkedAt }))
}

/** Legacy storedLookup() on a raw value: null unless valid; the current entry joins the history. */
export function parseStoredLookup(raw: string | null): StoredLookup | null {
  try {
    // JSON.parse(null) is null, as in legacy.
    const data: unknown = JSON.parse(raw as string)
    if (!validLookup(data)) return null
    const history = (data as { nicknameHistory?: unknown }).nicknameHistory
    return { ...data, nicknameHistory: nicknameHistory(Array.isArray(history) ? history : [], data) }
  } catch {
    return null
  }
}

function profileOf(lookup: LookupEntry): PlayerProfile {
  return { player: lookup.player, handle: lookup.handle, ...(lookup.handle === TEMP_HANDLE ? { checkedAt: lookup.checkedAt } : {}) }
}

/* ── Store ── */

function readStored(): PlayerState['stored'] {
  return { owner: readStorage(OWNER_KEY), player: readStorage(PLAYER_KEY), lookup: readStorage(LOOKUP_KEY) }
}

function identityOf(stored: PlayerState['stored']): Pick<PlayerState, 'ownerToken' | 'lookup' | 'profile'> {
  const ownerToken = stored.owner !== null && OWNER_TOKEN_PATTERN.test(stored.owner) ? stored.owner : ''
  const lookup = parseStoredLookup(stored.lookup)
  return { ownerToken, lookup, profile: ownerToken && lookup ? profileOf(lookup) : null }
}

/** State of a fresh window: identity from localStorage, nothing confirmed by the server yet. */
export function createInitialPlayerState(): PlayerState {
  const stored = readStored()
  return { stored, ...identityOf(stored), restrictions: new Map(), ipBlock: null, auth: { status: null, fetchedAt: 0, seq: 0 }, editors: 0, revision: 0 }
}

export const playerStore = createStore<PlayerState>(createInitialPlayerState())

/** Re-reads the three keys; updates the store when one changed. Returns the current state. */
export function syncPlayerFromStorage(): PlayerState {
  const stored = readStored()
  const current = playerStore.get().stored
  if (stored.owner !== current.owner || stored.player !== current.player || stored.lookup !== current.lookup) {
    playerStore.setState((prev) => ({ ...prev, stored, ...identityOf(stored) }))
  }
  return playerStore.get()
}

function notifyPlayerChange(): void {
  playerStore.setState((prev) => ({ ...prev, revision: prev.revision + 1 }))
}

function randomToken(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * Legacy owner(create): the owner token, or '' when missing or malformed. With `create`, a
 * missing (not a malformed) token is generated and stored first. A token localStorage refuses
 * gives '' (legacy threw the storage error).
 */
export function ownerToken(create = false): string {
  if (create && !readStorage(OWNER_KEY) && !writeStorage(OWNER_KEY, randomToken())) return ''
  return syncPlayerFromStorage().ownerToken
}

/** Legacy storedLookup(). */
export function storedLookup(): StoredLookup | null {
  return syncPlayerFromStorage().lookup
}

/** Legacy playerProfile(). */
export function playerProfile(): PlayerProfile | null {
  return syncPlayerFromStorage().profile
}

/** Identity part of the query key: '' without a verified handle (legacy authKey, token fingerprinted). */
export function identityTag(token: string, handle: string | undefined): string {
  return handle ? `${fingerprint(token)}|${handle}` : ''
}

function currentIdentityTag(state: PlayerState): string {
  return identityTag(state.ownerToken, state.ownerToken ? state.lookup?.handle : undefined)
}

/** The identity tag of a state (for query keys). */
export function playerIdentityTag(state: PlayerState = syncPlayerFromStorage()): string {
  return currentIdentityTag(state)
}

/** FNV-1a, so query keys tell tokens apart without containing them. */
function fingerprint(text: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

/* ── Usability and restrictions (player.js:13-47) ── */

/** Legacy restrictionFor(). */
export function restrictionFor(
  profile: ProfileLike | null = playerProfile(),
  restrictions: ReadonlyMap<string, Restriction | null> = playerStore.get().restrictions,
): Restriction | null {
  return profile ? restrictions.get(profile.handle) || null : null
}

/**
 * Legacy localProfileUsable(): any verified profile, but a TEMP one only while emergency mode
 * is on, the last auth answer is under 120 s old and the outage began before the verification.
 */
export function localProfileUsable(
  profile: ProfileLike | null = playerProfile(),
  auth: AuthSnapshot = playerStore.get().auth,
  now = Date.now(),
): boolean {
  if (!profile) return false
  if (profile.handle !== TEMP_HANDLE) return true
  const status = auth.status
  return !!status?.emergency && now - auth.fetchedAt < PLAYER_TIMING.tempAuthWindowMs && profile.checkedAt !== undefined && profile.checkedAt >= status.outageSince
}

/** Legacy profileUsable(): locally usable, its restriction status confirmed by the server, and none. */
export function profileUsable(
  profile: ProfileLike | null = playerProfile(),
  state: Pick<PlayerState, 'auth' | 'restrictions'> = playerStore.get(),
  now = Date.now(),
): boolean {
  return localProfileUsable(profile, state.auth, now) && !!profile && state.restrictions.has(profile.handle) && !restrictionFor(profile, state.restrictions)
}

/** Legacy validInput(): 6–8 digits (prefix optional), or a 1–128 char key during an emergency outage. */
export function validPlayerInput(value: string, auth: AuthStatus | null = playerStore.get().auth.status): boolean {
  const text = value.trim()
  const suffix = text.replace(PREFIX_INPUT, '')
  return auth?.state === 'down' ? !!(auth.emergency && text.length > 0 && text.length <= 128) : HANDLE_SUFFIX.test(suffix)
}

/** The editor's input mode (legacy bindProfileEditor updateInputMode). */
export function playerInputMode(auth: AuthStatus | null = playerStore.get().auth.status): PlayerInputMode {
  return auth?.emergency ? 'emergency' : auth?.state === 'down' ? 'down' : 'handle'
}

/** What the editor keeps while typing (player.js:177): digits mode drops spaces and the prefix. */
export function normalizeHandleInput(value: string, auth: AuthStatus | null = playerStore.get().auth.status): string {
  return auth?.emergency ? value : value.trim().replace(PREFIX_INPUT, '')
}

/** Legacy restrictionMessage() (Korean, exact); `lang: 'en'` uses the legacy dictionary texts. */
export function restrictionMessage(restriction: Restriction, lang: Language = 'ko'): string {
  if (restriction.endsAt === undefined) return translate(apiMessages, lang, 'restricted')
  const reason = restriction.reason || translate(apiMessages, lang, 'restrictionNoReason')
  const endsAt =
    restriction.endsAt === null
      ? translate(apiMessages, lang, 'restrictionPermanent')
      : new Date(restriction.endsAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', hour12: false })
  return translate(apiMessages, lang, 'restrictionDetail', { reason: String(reason), endsAt })
}

/** Legacy ipRestriction(): the block on this connection's IP, or null. */
export function ipRestriction(): Restriction | null {
  return playerStore.get().ipBlock
}

/** Legacy applyIpBlock(): any object is the block, anything else clears it. True when it changed. */
function applyIpBlock(value: unknown): boolean {
  const next = value && typeof value === 'object' ? (value as Restriction) : null
  if (JSON.stringify(next) === JSON.stringify(playerStore.get().ipBlock)) return false
  playerStore.setState((prev) => ({ ...prev, ipBlock: next }))
  return true
}

function applyRestriction(handle: string, restriction: Restriction | null): boolean {
  const previous = playerStore.get().restrictions.get(handle)
  playerStore.setState((prev) => {
    const restrictions = new Map(prev.restrictions)
    restrictions.set(handle, restriction)
    return { ...prev, restrictions }
  })
  return previous === undefined || JSON.stringify(previous) !== JSON.stringify(restriction)
}

/**
 * Legacy restrictionResponse(): records the restriction of an `upload_restricted` error body
 * (or ApiError). The key is the restriction's handle, or TEMP for a TEMP profile. An
 * `ip_restricted` body sets the IP block instead.
 */
export function applyRestrictionResponse(source: unknown, handle: string | undefined = playerProfile()?.handle): void {
  const body = isApiError(source) ? source.body : source
  if (applyIpRestrictedBody(body)) return
  const restriction = restrictionFromBody(body)
  if (!restriction) return
  const key = handle === TEMP_HANDLE ? handle : restriction.handle
  if (key && applyRestriction(key, restriction)) notifyPlayerChange()
}

/** An `ip_restricted` body with its restriction: sets the IP block (notifying on a change). */
function applyIpRestrictedBody(body: unknown): boolean {
  const data = body as { code?: unknown; restriction?: unknown } | null
  if (data?.code !== 'ip_restricted' || !data.restriction) return false
  if (applyIpBlock(data.restriction)) notifyPlayerChange()
  return true
}

/* ── /auth-status (player.js:26-42) ── */

const authStatusSchema = z.object({
  state: z.enum(['up', 'down', 'unknown']),
  emergency: z.boolean(),
  // z.int() is Number.isSafeInteger, as legacy checks.
  outageSince: z.int(),
  checkedAt: z.int(),
  restriction: z.unknown().optional(),
  ip: z.unknown().optional(),
  ipRestriction: z.unknown().optional(),
})

let authRequests = 0
/** Identity tag of the latest /auth-status request (legacy authKey); null before the first. */
let lastAuthTag: string | null = null

/** One /auth-status request for the identity stored now; the answer goes to the store. */
async function fetchAuthStatus(): Promise<AuthStatus | null> {
  const seq = ++authRequests
  const token = ownerToken()
  const lookup = token ? storedLookup() : null
  const handle = lookup?.handle
  lastAuthTag = identityTag(token, handle)
  const previousRestriction = handle === undefined ? undefined : playerStore.get().restrictions.get(handle)
  let next: AuthStatus | null = null
  let restrictionChanged = false
  // Without a verified handle: a plain GET with no headers. With one: POST the stored proof.
  const request: ApiRequestOptions<AuthStatus> =
    lookup && handle
      ? {
          method: 'POST',
          token,
          body: { handle, player: lookup.player, checkedAt: lookup.proofCheckedAt, proof: lookup.proof },
          timeoutMs: API_TIMEOUTS.authStatus,
          schema: authStatusSchema,
        }
      : { timeoutMs: API_TIMEOUTS.authStatus, schema: authStatusSchema }
  try {
    next = await apiRequest(AUTH_STATUS_PATH, request)
    if (applyIpBlock(next.ipRestriction)) restrictionChanged = true
    // Only when the identity and its restriction did not change meanwhile (player.js:36). As in
    // legacy, this result replaces the IP block's change flag.
    if (
      handle &&
      Object.hasOwn(next, 'restriction') &&
      ownerToken() === token &&
      playerProfile()?.handle === handle &&
      playerStore.get().restrictions.get(handle) === previousRestriction
    ) {
      restrictionChanged = applyRestriction(handle, normalizeRestriction(next.restriction))
    }
  } catch {
    // Legacy: any failure (network, timeout, error status, malformed body) means no status.
  }
  commitAuth(seq, next, restrictionChanged)
  return next
}

function commitAuth(seq: number, next: AuthStatus | null, restrictionChanged: boolean): void {
  const now = Date.now()
  playerStore.setState((prev) => {
    if (seq < prev.auth.seq) return restrictionChanged ? { ...prev, revision: prev.revision + 1 } : prev
    const previous = prev.auth
    const key = (status: AuthStatus | null) => JSON.stringify(status && [status.state, status.emergency, status.outageSince, status.ip])
    // player.js:38: notify when the restriction or the outage state changed, or when a TEMP
    // profile's 120 s window may have lapsed since the previous answer.
    const changed =
      restrictionChanged ||
      key(previous.status) !== key(next) ||
      !!(next?.emergency && now - previous.fetchedAt >= PLAYER_TIMING.tempAuthWindowMs)
    return { ...prev, auth: { status: next, fetchedAt: now, seq }, revision: changed ? prev.revision + 1 : prev.revision }
  })
}

/**
 * Query options for the /auth-status of an identity. The query function reads the identity
 * itself and never uses the abort signal: as in legacy, a started check always finishes and
 * its answer is applied, even when the component that asked for it unmounts.
 *
 * An answer counts as fresh for 60 s only while the latest request was for this same identity
 * (legacy authKey, player.js:29): after a check for another identity, coming back to this one
 * checks again even when its own answer is younger than 60 s.
 */
export function authStatusQueryOptions(tag: string = playerIdentityTag()) {
  return queryOptions({
    queryKey: apiKeys.player.authStatus(tag),
    queryFn: () => fetchAuthStatus(),
    staleTime: () => (tag === lastAuthTag ? PLAYER_TIMING.authFreshMs : 0),
    retry: false,
    // Legacy tried even when the browser reported offline (and failed into a null status).
    networkMode: 'always',
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
}

/**
 * Legacy refreshAuthStatus(force): without `force`, an answer younger than 60 s is reused when
 * the latest request was for the same identity; a check already running for it is shared.
 * Resolves to the latest status; never throws.
 */
export async function refreshAuthStatus(client: QueryClient, force = false): Promise<AuthStatus | null> {
  try {
    const options = authStatusQueryOptions()
    await client.query(force ? { ...options, staleTime: 0 } : options)
  } catch {
    // Only a cancelled query gets here; the store keeps the previous answer.
  }
  return playerStore.get().auth.status
}

/* ── Handle lookup (player.js:74-135) ── */

function validLookupAnswer(value: unknown, handle: string, emergencyCode: string | undefined): value is HandleLookupResponse {
  if (!validLookup(value)) return false
  const { proof } = value as { proof?: unknown }
  return (
    (value.handle === handle || (typeof emergencyCode === 'string' && value.handle === TEMP_HANDLE)) &&
    typeof proof === 'string' &&
    OWNER_TOKEN_PATTERN.test(proof)
  )
}

/**
 * Legacy requestHandleLookup(): POST /handle-lookup for `handle` (or '' plus an emergency key),
 * creating the owner token if needed. On success the handle counts as not restricted. An
 * `upload_restricted` answer for the current profile forces an auth refresh, which brings the
 * restriction details.
 */
export async function requestHandleLookup(
  client: QueryClient,
  handle: string,
  token: string,
  signal?: AbortSignal,
  emergencyCode?: string,
): Promise<HandleLookupResponse> {
  const owner = token || ownerToken(true)
  if (!owner) throw clientError('ownershipMissing')
  let data: HandleLookupResponse
  try {
    data = await apiRequest(HANDLE_LOOKUP_PATH, {
      method: 'POST',
      token: owner,
      headers: { Accept: 'application/json' },
      body: { handle, ...(typeof emergencyCode === 'string' ? { emergencyCode } : {}) },
      timeoutMs: API_TIMEOUTS.handleLookup,
      signal,
      schema: z.custom<HandleLookupResponse>((value) => validLookupAnswer(value, handle, emergencyCode)),
      fallback: 'lookupFailed',
      invalid: 'lookupInvalid',
    })
  } catch (error) {
    if (isApiError(error)) applyIpRestrictedBody(error.body)
    if (isApiError(error) && error.code === 'upload_restricted' && handle === playerProfile()?.handle && ownerToken() === owner) {
      await refreshAuthStatus(client, true)
    }
    throw error
  }
  applyRestriction(data.handle, null)
  return data
}

/**
 * Legacy requestEnteredHandle(): validates what the user typed for the current mode, then looks
 * it up (an emergency key while emergency mode is on). A failure refreshes the auth status, so
 * the editor switches mode if the outage state changed, unless it was cancelled or the profile
 * is already known to be restricted.
 */
export async function requestEnteredHandle(client: QueryClient, value: string, token: string, signal?: AbortSignal): Promise<HandleLookupResponse> {
  const auth = playerStore.get().auth.status
  const text = value.trim()
  const suffix = text.replace(PREFIX_INPUT, '')
  if (!validPlayerInput(text, auth)) {
    throw clientError(auth?.emergency ? 'enterEmergencyKey' : auth?.state === 'down' ? 'authDown' : 'enterHandleDigits')
  }
  try {
    return await requestHandleLookup(client, auth?.emergency ? '' : HANDLE_PREFIX + suffix, token, signal, auth?.emergency ? text : undefined)
  } catch (error) {
    const status = isApiError(error) ? error.status : undefined
    if (!signal?.aborted && !(status === 403 && restrictionFor())) await refreshAuthStatus(client, true)
    throw error
  }
}

/**
 * Legacy storeLookup(): writes a lookup answer. A different name with an older time than the
 * one already seen for the handle is a stale answer (409). The stored checkedAt never goes
 * back; proofCheckedAt is the answer's own time; the history gains the new name.
 */
export function storeLookup(data: HandleLookupResponse): SavedLookup {
  const { handle, player, checkedAt } = data
  const current = storedLookup()
  const history = current?.nicknameHistory || []
  const latest = current?.handle === handle ? current : history.findLast((entry) => entry.handle === handle)
  if (latest && latest.player !== player && latest.checkedAt > checkedAt) throw clientError('staleLookup', { status: 409 })
  const observed = { handle, player, checkedAt }
  const value = JSON.stringify({
    ...observed,
    checkedAt: Math.max(checkedAt, latest?.checkedAt || 0),
    proof: data.proof,
    proofCheckedAt: checkedAt,
    nicknameHistory: nicknameHistory(history, current, observed),
  })
  // Legacy writes the lookup, then the name (setItem threw when storage was full).
  const written = writeStorage(LOOKUP_KEY, value) && writeStorage(PLAYER_KEY, player)
  syncPlayerFromStorage()
  if (!written) throw clientError('saveFailed')
  notifyPlayerChange()
  return { ...data, previousPlayer: latest?.player }
}

/**
 * Legacy savePlayerHandle(): the player editor's 인증 button. Creates the owner token if missing,
 * looks the input up and stores the answer, unless the token changed meanwhile.
 */
export async function savePlayerHandle(client: QueryClient, value: string, signal?: AbortSignal): Promise<SavedLookup> {
  const token = ownerToken(true)
  const data = await requestEnteredHandle(client, value, token, signal)
  throwIfAborted(signal)
  if (ownerToken() !== token) throw clientError('ownershipChanged')
  return storeLookup(data)
}

/**
 * Legacy confirmedLookup(): the stored proof when the profile is usable and the proof is a
 * 64-hex value under 29 minutes old (and not from the future); null otherwise.
 */
export function confirmedLookup(state: PlayerState = syncPlayerFromStorage(), now = Date.now()): ConfirmedLookup | null {
  const data = state.ownerToken ? state.lookup : null
  if (!data || !profileUsable(data, state, now)) return null
  const { proof, proofCheckedAt } = data
  if (
    typeof proof !== 'string' ||
    !OWNER_TOKEN_PATTERN.test(proof) ||
    typeof proofCheckedAt !== 'number' ||
    !Number.isSafeInteger(proofCheckedAt) ||
    now - proofCheckedAt >= PLAYER_TIMING.proofMaxAgeMs ||
    proofCheckedAt > now
  ) {
    return null
  }
  return { handle: data.handle, player: data.player, checkedAt: proofCheckedAt, proof }
}

/**
 * Legacy ensureLookup(): run before every write. Refreshes the auth status first for a TEMP
 * profile, refuses restricted or unusable profiles, reuses a fresh proof or looks the handle up
 * again. Can resolve to null, like legacy, when the new proof is not fresh by this clock.
 */
export async function ensureLookup(client: QueryClient, signal?: AbortSignal): Promise<ConfirmedLookup | null> {
  const profile = playerProfile()
  const token = ownerToken()
  if (profile?.handle === TEMP_HANDLE) await refreshAuthStatus(client, true)
  if (ipRestriction() || restrictionFor(profile)) throw clientError('restricted')
  if (!profileUsable(profile) || !token || !profile) throw clientError(profile ? 'checkPlayerStatus' : 'registerHandle')
  const confirmed = confirmedLookup()
  if (confirmed) return confirmed
  const data = await requestHandleLookup(client, profile.handle, token, signal)
  throwIfAborted(signal)
  if (ownerToken() !== token || playerProfile()?.handle !== profile.handle) throw clientError('playerChanged')
  storeLookup(data)
  return confirmedLookup()
}

/* ── Editors and cross-window sync (player.js:230-234) ── */

/** Counts a player editor as on screen until the returned function is called. */
export function registerPlayerEditor(): () => void {
  playerStore.setState((prev) => ({ ...prev, editors: prev.editors + 1 }))
  let registered = true
  return () => {
    if (!registered) return
    registered = false
    playerStore.setState((prev) => ({ ...prev, editors: Math.max(0, prev.editors - 1) }))
  }
}

function forgetTempRestriction(): void {
  if (!playerStore.get().restrictions.has(TEMP_HANDLE)) return
  playerStore.setState((prev) => {
    const restrictions = new Map(prev.restrictions)
    restrictions.delete(TEMP_HANDLE)
    return { ...prev, restrictions }
  })
}

/**
 * Starts what legacy player.js did at load: an auth check now, a forced one every 60 s while
 * the page is visible and a profile or an editor exists, one when the page becomes visible
 * with a profile, and one after another window changes or clears the identity keys (which
 * also forgets a TEMP restriction). Returns a stop function. Call once, from the shell.
 */
export function startPlayerSync(client: QueryClient): () => void {
  syncPlayerFromStorage()
  const poll = setInterval(() => {
    if (!document.hidden && (playerProfile() || playerStore.get().editors > 0)) void refreshAuthStatus(client, true)
  }, PLAYER_TIMING.authPollMs)
  const onVisibility = () => {
    if (!document.hidden && playerProfile()) void refreshAuthStatus(client, true)
  }
  document.addEventListener('visibilitychange', onVisibility)
  const unsubscribe = subscribeStorage(PLAYER_STORAGE_KEYS, () => {
    syncPlayerFromStorage()
    forgetTempRestriction()
    notifyPlayerChange()
    void refreshAuthStatus(client, true)
  })
  void refreshAuthStatus(client)
  return () => {
    clearInterval(poll)
    document.removeEventListener('visibilitychange', onVisibility)
    unsubscribe()
  }
}
