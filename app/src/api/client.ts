/**
 * Typed fetch wrapper for the Worker API at API_URL. Legacy code called fetch directly in four
 * places (common/player.js:35 and :78, common/feedback.js:49, build/hall.js:46); this keeps
 * their behaviour in one function: JSON in and out, a timeout per request, Bearer auth with the
 * owner token, and one error type for everything that can go wrong.
 *
 * The owner token only goes into the Authorization header. Errors carry the endpoint path, the
 * status and the server's error body, never the request, so they are safe to log or show.
 */
import type { z } from 'zod'
import { API_URL } from '~/config'
import { translateDataText } from '~/i18n/data-text'
import { getMessages, translate, type MessageParams } from '~/i18n/messages'
import { apiMessages, type ApiMessageKey } from './messages'

/** Legacy per-endpoint timeouts, in ms (AbortSignal.timeout values in the legacy code). */
export const API_TIMEOUTS = {
  /** common/player.js:35 */
  authStatus: 5_000,
  /** common/player.js:75 */
  handleLookup: 9_000,
  /** common/feedback.js:49 */
  feedback: 15_000,
} as const

/**
 * - `http`: the server answered with an error (non-2xx, or `ok` missing where required)
 * - `invalid-response`: a 2xx answer whose body is not usable (not JSON, empty, wrong shape)
 * - `network`: no answer (offline, DNS, CORS)
 * - `timeout`: no answer within the request's timeout
 * - `aborted`: the caller cancelled the request
 * - `client`: a local check failed before or after the request (input, ownership, restriction)
 */
export type ApiErrorKind = 'http' | 'invalid-response' | 'network' | 'timeout' | 'aborted' | 'client'

/** A restriction (ban) as the Worker sends it. `endsAt`: ms, null = permanent, absent = unknown. */
export interface Restriction {
  readonly handle?: string
  readonly reason?: string
  readonly endsAt?: number | null
  readonly [field: string]: unknown
}

export interface ApiErrorInit {
  readonly kind: ApiErrorKind
  /** Text to show; defaults to the Korean text of `messageKey`. */
  readonly message?: string
  readonly messageKey?: ApiMessageKey | null
  readonly params?: MessageParams
  readonly status?: number
  readonly code?: string | null
  readonly restriction?: Restriction | null
  readonly path?: string
  readonly body?: unknown
  readonly retryable?: boolean
  readonly cause?: unknown
}

export class ApiError extends Error {
  override readonly name = 'ApiError'
  readonly kind: ApiErrorKind
  /** HTTP status; 0 when no answer arrived. A client error may carry the legacy status (409). */
  readonly status: number
  /** The Worker's `code` (`upload_restricted`, `creator_auth_required`, ...), if any. */
  readonly code: string | null
  /** Trying again later may succeed (network, timeout, 408, 429, 5xx). Nothing retries by itself. */
  readonly retryable: boolean
  /** Set when the body is `{ code: 'upload_restricted', restriction }` (legacy restrictionResponse). */
  readonly restriction: Restriction | null
  /** Catalog key of `message`; null when the text came from the server. */
  readonly messageKey: ApiMessageKey | null
  readonly params: MessageParams | undefined
  /** Endpoint path relative to API_URL ('' for local errors). */
  readonly path: string
  /** Parsed response body, when there was one. */
  readonly body: unknown

  constructor(init: ApiErrorInit) {
    const messageKey = init.messageKey ?? null
    super(init.message ?? (messageKey ? translate(apiMessages, 'ko', messageKey, init.params) : ''), { cause: init.cause })
    this.kind = init.kind
    this.status = init.status ?? 0
    this.code = init.code ?? null
    this.retryable = init.retryable ?? defaultRetryable(init.kind, this.status)
    this.restriction = init.restriction ?? null
    this.messageKey = messageKey
    this.params = init.params
    this.path = init.path ?? ''
    this.body = init.body ?? null
  }
}

function defaultRetryable(kind: ApiErrorKind, status: number): boolean {
  if (kind === 'network' || kind === 'timeout') return true
  return kind === 'http' && (status === 408 || status === 429 || status >= 500)
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError
}

/** A local failure with a legacy message (kind `client`). */
export function clientError(messageKey: ApiMessageKey, extra: Omit<ApiErrorInit, 'kind' | 'messageKey'> = {}): ApiError {
  return new ApiError({ ...extra, kind: 'client', messageKey })
}

/** Turns an aborted signal into an `aborted` ApiError (legacy signal.throwIfAborted()). */
export function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new ApiError({ kind: 'aborted', messageKey: 'requestCancelled', cause: signal.reason })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/**
 * Legacy keeps whatever the server sent as the restriction; anything truthy counts as
 * restricted. Non-objects become {} so the fields can be read (the message is then the generic
 * one, as legacy's `restriction.endsAt === undefined` branch gives).
 */
export function normalizeRestriction(value: unknown): Restriction | null {
  if (!value) return null
  return isRecord(value) ? (value as Restriction) : {}
}

/** The restriction of an `upload_restricted` error body (common/player.js:22), or null. */
export function restrictionFromBody(body: unknown): Restriction | null {
  if (!isRecord(body) || body.code !== 'upload_restricted' || !body.restriction) return null
  return normalizeRestriction(body.restriction)
}

export interface ApiRequestOptions<T> {
  /** Defaults to POST with a body, GET without. */
  readonly method?: 'GET' | 'POST'
  /** Sent as JSON. */
  readonly body?: unknown
  /** Owner token, sent as `Authorization: Bearer <token>`. */
  readonly token?: string
  /** Extra headers (legacy sends `Accept` only to /handle-lookup). */
  readonly headers?: Readonly<Record<string, string>>
  /** Aborts after this many ms with a `timeout` error. */
  readonly timeoutMs?: number
  /** Cancels the request (an `aborted` error); combined with the timeout. */
  readonly signal?: AbortSignal
  /** Fetch cache mode; 'no-store' unless given, null = browser default (the feedback POST). */
  readonly cache?: RequestCache | null
  /** Validates a successful body; a mismatch is an `invalid-response` error. */
  readonly schema?: z.ZodType<T>
  /** Success also needs a truthy `ok` in the body (common/feedback.js:50). */
  readonly requireOk?: boolean
  /** Message when the server gives none (legacy fallback per call site). */
  readonly fallback?: ApiMessageKey
  /** Message when a successful body fails `schema`; defaults to `fallback`. */
  readonly invalid?: ApiMessageKey
  /** Messages that replace the server's for some statuses (feedback: 422). */
  readonly statusMessages?: Readonly<Partial<Record<number, ApiMessageKey>>>
}

/**
 * Calls `API_URL + path` and returns the JSON body. Throws ApiError on any failure: an error
 * status, an unusable body, a network failure, the timeout or the caller's abort.
 */
export async function apiRequest<T = unknown>(path: string, options: ApiRequestOptions<T> = {}): Promise<T> {
  const { token, timeoutMs, signal, schema, requireOk = false, fallback = 'serverResponseError' } = options
  const headers: Record<string, string> = { ...options.headers }
  if (token !== undefined) headers.Authorization = `Bearer ${token}`
  if (options.body !== undefined) headers['Content-Type'] = 'application/json'
  const init: RequestInit = { method: options.method ?? (options.body === undefined ? 'GET' : 'POST'), headers }
  if (options.body !== undefined) init.body = JSON.stringify(options.body)
  const cache = options.cache === undefined ? 'no-store' : options.cache
  if (cache) init.cache = cache

  // One controller for both the caller's signal and the timeout, so the two can be told apart.
  const controller = new AbortController()
  init.signal = controller.signal
  let timedOut = false
  const onAbort = () => controller.abort(signal?.reason)
  if (signal?.aborted) onAbort()
  else signal?.addEventListener('abort', onAbort, { once: true })
  const timer =
    timeoutMs === undefined
      ? undefined
      : setTimeout(() => {
          if (controller.signal.aborted) return
          timedOut = true
          controller.abort(new DOMException('signal timed out', 'TimeoutError'))
        }, timeoutMs)
  const transportError = (cause: unknown) =>
    timedOut
      ? new ApiError({ kind: 'timeout', messageKey: 'serverTimeout', path, cause })
      : signal?.aborted
        ? new ApiError({ kind: 'aborted', messageKey: 'requestCancelled', path, cause })
        : new ApiError({ kind: 'network', messageKey: 'serverConnectionFailed', path, cause })

  try {
    if (controller.signal.aborted) throw transportError(controller.signal.reason)
    let response: Response
    try {
      response = await fetch(API_URL + path, init)
    } catch (cause) {
      throw transportError(cause)
    }
    // Legacy: `await res.json().catch(() => null)`; a body cut off by the abort is still an abort.
    let data: unknown = null
    try {
      data = await response.json()
    } catch (cause) {
      if (controller.signal.aborted) throw transportError(cause)
    }
    if (!response.ok || !data || (requireOk && !(data as { ok?: unknown }).ok)) {
      throw responseError(path, response, data, options, fallback)
    }
    if (!schema) return data as T
    const parsed = schema.safeParse(data)
    if (!parsed.success) {
      throw new ApiError({ kind: 'invalid-response', status: response.status, messageKey: options.invalid ?? fallback, path, body: data, cause: parsed.error })
    }
    return parsed.data
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}

/** Legacy order: a status override, then the server's `error` text, then the call site's fallback. */
function responseError(path: string, response: Response, data: unknown, options: ApiRequestOptions<unknown>, fallback: ApiMessageKey): ApiError {
  const body = isRecord(data) ? data : null
  const statusKey = response.ok ? undefined : options.statusMessages?.[response.status]
  const serverMessage = body?.error ? String(body.error) : null
  const shared = {
    status: response.status,
    code: typeof body?.code === 'string' ? body.code : null,
    restriction: restrictionFromBody(data),
    path,
    body: data,
  }
  // A 2xx without a usable body is unusable rather than an error report.
  const kind: ApiErrorKind = response.ok && !(options.requireOk && body) ? 'invalid-response' : 'http'
  if (statusKey) return new ApiError({ ...shared, kind, messageKey: statusKey })
  if (serverMessage) return new ApiError({ ...shared, kind, message: serverMessage })
  // Legacy checked `!data` before validating, so an empty 2xx body gets the fallback too.
  return new ApiError({ ...shared, kind, messageKey: fallback })
}

/**
 * Text of an error in the display language: catalog texts are translated, server texts go
 * through the legacy dictionary (legacy translated them only when the exact text was there).
 */
export function apiErrorText(error: unknown, fallback: ApiMessageKey = 'serverResponseError'): string {
  const t = getMessages(apiMessages)
  if (error instanceof ApiError && error.messageKey) return t(error.messageKey, error.params)
  const message = error instanceof Error ? error.message : ''
  return message ? translateDataText(message) : t(fallback)
}
