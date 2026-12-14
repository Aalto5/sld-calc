/**
 * The side-by-side harness of the player chip and feedback dialog tests: legacy common/player.js
 * and common/feedback.js with index.html's header and dialog markup in their own happy-dom
 * window, the port (PlayerChip and FeedbackDialog) rendered in the test's window. Both get the
 * same scripted Worker, storage, clock and random bytes; after each step the chip, popover and
 * dialog DOM, the requests (headers included), the stored identity and the toasts must be the
 * same.
 *
 * The test file mocks ~/ui/toast and ~/shell/use-main-view (vi.mock is per file) and passes the
 * recorded toasts and the view in `Shared`.
 */
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render } from '@testing-library/react'
import { expect, vi } from 'vitest'
import type { FeedbackView } from '~/api/feedback'
import { refreshAuthStatus, TEMP_HANDLE, TEMP_PLAYER } from '~/api/player'
import { apiRoutes, fakeFetch, loadLegacyCommon, localStorageRecord, plain, seededBytes, settle, startPortPlayer, type FakeAnswer, type LegacyCommon, type PortPlayer, type RecordedRequest, type Route } from '~/api/test-support'
import { STORAGE_KEYS } from '~/state/storage'
import { closeFeedbackDialog, feedbackDialogStore, openFeedbackDialog } from '../feedback/dialog-state'
import { FeedbackDialog } from '../feedback/FeedbackDialog'
import { PlayerChip } from './PlayerChip'

export const NOW = Date.UTC(2026, 11, 14, 3, 0, 0)
export const PROOF = 'f'.repeat(64)
export const H1 = '3-S2-1-12345678'
export const UP = { state: 'up', emergency: false, outageSince: 0, checkedAt: NOW }
export const EMERGENCY = { state: 'down', emergency: true, outageSince: NOW - 3_600_000, checkedAt: NOW }

/** What the test file's mocks read and record. */
export interface Shared {
  view: string
  toasts: [string, string, string | undefined][]
}

/** A stored identity; the owner token is the one seededBytes(7) generates on both sides. */
export function identity(handle = H1, player = 'Alpha', checkedAt = NOW - 60_000, token = '0123456789abcdef'.repeat(4)): Record<string, string> {
  const lookup = { handle, player, checkedAt, proof: PROOF, proofCheckedAt: checkedAt, nicknameHistory: handle === TEMP_HANDLE ? [] : [{ handle, player, checkedAt }] }
  return { [STORAGE_KEYS.hallOwner]: token, [STORAGE_KEYS.hallPlayer]: player, [STORAGE_KEYS.hallHandleLookup]: JSON.stringify(lookup) }
}

/** A Worker whose answers the test changes between steps (both sides read the same script). */
export interface Script {
  auth: Record<string, unknown>
  restriction: unknown
  ipRestriction?: unknown
  lookup: (body: { handle: string; emergencyCode?: string }) => FakeAnswer | Promise<FakeAnswer>
  feedback: () => FakeAnswer | Promise<FakeAnswer>
}

export function lookupOk(body: { handle: string; emergencyCode?: string }): FakeAnswer {
  if (typeof body.emergencyCode === 'string') return { body: { handle: TEMP_HANDLE, player: TEMP_PLAYER, checkedAt: NOW, proof: PROOF } }
  return { body: { handle: body.handle, player: 'Alpha', checkedAt: NOW, proof: PROOF } }
}

export function defaultScript(): Script {
  return { auth: UP, restriction: null, lookup: lookupOk, feedback: () => ({ body: { ok: true } }) }
}

function worker(script: Script): Route {
  return apiRoutes({
    '/auth-status': (request) => {
      const ip = script.ipRestriction === undefined ? {} : { ipRestriction: script.ipRestriction }
      return { body: request.method === 'GET' ? { ...script.auth, ...ip } : { ...script.auth, ...ip, restriction: script.restriction } }
    },
    '/handle-lookup': (request) => script.lookup(JSON.parse(request.body ?? '{}')),
    '/feedback': () => script.feedback(),
  })
}

/* ── The DOM both sides render, normalized ── */

interface Shape {
  tag: string
  attrs: Record<string, string>
  text: string[]
  props: Record<string, unknown>
  children: Shape[]
}

/**
 * Tag, attributes (no inline style: legacy's fit() measures, which happy-dom cannot), own text
 * nodes, and the live value/checked of fields. The `value` attribute is left out: legacy sets
 * the property; React also writes the attribute of the hidden field. So is `inert`, which
 * legacy's blocked page (not ported) sets on the rest of the page.
 */
function shape(el: Element): Shape {
  const attrs: Record<string, string> = {}
  for (const attr of Array.from(el.attributes).sort((a, b) => a.name.localeCompare(b.name))) {
    if (attr.name === 'style' || attr.name === 'value' || attr.name === 'inert') continue
    // Legacy's relative './asset/…' vs the app base: the same file.
    attrs[attr.name] = attr.name === 'src' ? attr.value.replace(/^.*?asset\//, 'asset/') : attr.value
  }
  const props: Record<string, unknown> = {}
  if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
    const field = el as HTMLInputElement
    props.value = field.value
    if (field.type === 'radio') props.checked = field.checked
  }
  const text = Array.from(el.childNodes)
    .filter((node) => node.nodeType === 3 && (node.nodeValue ?? '').trim())
    .map((node) => node.nodeValue ?? '')
  return { tag: el.tagName.toLowerCase(), attrs, text, props, children: Array.from(el.children).map(shape) }
}

const shapeOf = (doc: Document, id: string): Shape | null => {
  const el = doc.getElementById(id)
  return el ? shape(el) : null
}

/* ── One side each ── */

export interface Pair {
  readonly legacy: LegacyCommon
  readonly port: PortPlayer
  readonly legacyRequests: RecordedRequest[]
  readonly legacyDoc: Document
  readonly appDoc: Document
}

let pairs: Pair[] = []

export async function setupPair(shared: Shared, script: Script, storage: Record<string, string>, view: FeedbackView = 'unitboard'): Promise<Pair> {
  const legacyApi = fakeFetch(worker(script))
  const legacy = await loadLegacyCommon({ fetch: legacyApi.fetch, storage, feedbackView: view, randomBytes: seededBytes(7), appVersion: 'V5' })
  shared.view = view
  const port = await startPortPlayer(worker(script), storage, seededBytes(7))
  const pair = { legacy, port, legacyRequests: legacyApi.requests, legacyDoc: legacy.window.document as Document, appDoc: document }
  pairs.push(pair)
  await act(async () => {
    render(
      <QueryClientProvider client={port.client}>
        <header id="globalHeader">
          <div className="gh-right">
            <PlayerChip />
            <button type="button" id="btnGlobalFeedback" onClick={(event) => openFeedbackDialog(event.currentTarget)}>
              건의하기
            </button>
          </div>
        </header>
        <FeedbackDialog />
      </QueryClientProvider>,
    )
    await settle()
  })
  await legacy.settle()
  return pair
}

/** Unmounts, stops and closes every pair (afterEach). */
export async function closePairs(): Promise<void> {
  cleanup()
  closeFeedbackDialog()
  feedbackDialogStore.setState(() => ({ open: false, trigger: null }))
  for (const pair of pairs) {
    pair.port.stop()
    pair.port.client.clear()
    await pair.legacy.close()
  }
  pairs = []
  vi.useRealTimers()
  vi.unstubAllGlobals()
  localStorage.clear()
}

/** Runs the same DOM step on both sides and lets both settle. */
export async function step(pair: Pair, action: (doc: Document, win: Window & typeof globalThis) => void | Promise<void>): Promise<void> {
  await action(pair.legacyDoc, pair.legacy.window)
  await pair.legacy.settle()
  await act(async () => {
    await action(pair.appDoc, window)
    await settle()
  })
}

/** A forced auth-status check on both sides (legacy refreshAuthStatus(true)). */
export async function refreshBoth(pair: Pair): Promise<void> {
  await pair.legacy.player.refreshAuthStatus(true)
  await pair.legacy.settle()
  await act(async () => {
    await refreshAuthStatus(pair.port.client, true)
    await settle()
  })
}

/** Another window writes an identity (storage event) on both sides. */
export async function writeFromAnotherWindow(pair: Pair, storage: Record<string, string>): Promise<void> {
  const lookup = storage[STORAGE_KEYS.hallHandleLookup]
  for (const [key, value] of Object.entries(storage)) pair.legacy.window.localStorage.setItem(key, value)
  pair.legacy.dispatchStorage(STORAGE_KEYS.hallHandleLookup, lookup)
  await pair.legacy.settle()
  await act(async () => {
    for (const [key, value] of Object.entries(storage)) localStorage.setItem(key, value)
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEYS.hallHandleLookup, newValue: lookup, storageArea: localStorage }))
    await settle()
  })
}

/** The chip, its popover (once built), the dialog, requests, storage and toasts. */
export function expectSame(pair: Pair, shared: Shared, label: string): void {
  for (const id of ['btnGlobalPlayer', 'nexusPlayerPop', 'creatorInfoDialog']) {
    expect(shapeOf(pair.appDoc, id), `${label}: #${id} DOM`).toEqual(shapeOf(pair.legacyDoc, id))
  }
  expect(pair.port.api.requests, `${label}: requests`).toEqual(pair.legacyRequests)
  expect(localStorageRecord(), `${label}: storage`).toEqual(pair.legacy.storage())
  expect(shared.toasts, `${label}: toasts`).toEqual(plain(pair.legacy.toasts))
}

/** The focused element's id on each side ('' for none or one without an id). */
export function focused(pair: Pair): { legacy: string; port: string } {
  return { legacy: pair.legacyDoc.activeElement?.id ?? '', port: pair.appDoc.activeElement?.id ?? '' }
}

/* ── DOM actions (the same code drives legacy's window and the test's) ── */

export const $ = <T extends Element = HTMLElement>(doc: Document, selector: string): T => {
  const el = doc.querySelector<T>(selector)
  if (!el) throw new Error(`missing ${selector}`)
  return el
}

/** Types like a user: the prototype's value setter (past React's tracker), then a bubbling input event. */
export function typeInto(doc: Document, win: Window & typeof globalThis, selector: string, value: string): void {
  const field = $<HTMLInputElement>(doc, selector)
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')?.set?.call(field, value)
  field.dispatchEvent(new win.Event('input', { bubbles: true }))
}

export const click = (selector: string) => (doc: Document) => $(doc, selector).click()
/** The header's 건의하기 button. */
export const openDialog = click('#btnGlobalFeedback')
/** The header's player chip (opens or closes the popover). */
export const chip = click('#btnGlobalPlayer')
export const submit = (doc: Document, win: Window & typeof globalThis) => {
  $(doc, '#feedbackForm').dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }))
}
/** Esc in the dialog: the browser fires a cancelable `cancel`, then closes unless it was prevented. */
export const escapeDialog = (doc: Document, win: Window & typeof globalThis) => {
  const dialog = $<HTMLDialogElement>(doc, '#creatorInfoDialog')
  if (dialog.dispatchEvent(new win.Event('cancel', { cancelable: true }))) dialog.close()
}
/** Esc anywhere else: a keydown on the document (the popover listens there). */
export const escapeKey = (doc: Document, win: Window & typeof globalThis) => {
  doc.body.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
}
/** A pointer down on the page outside the chip and popover. */
export const pointerOutside = (doc: Document, win: Window & typeof globalThis) => {
  doc.body.dispatchEvent(new (win.PointerEvent ?? win.MouseEvent)('pointerdown', { bubbles: true, cancelable: true }))
}
export const fill = (subject: string, content: string) => (doc: Document, win: Window & typeof globalThis) => {
  typeInto(doc, win, '#feedbackForm [name="subject"]', subject)
  typeInto(doc, win, '#feedbackForm [name="content"]', content)
}
/** Types into the popover's handle field. */
export const handle = (value: string) => (doc: Document, win: Window & typeof globalThis) => typeInto(doc, win, '#nexusPlayerPop [data-player-handle]', value)
/** Enter in the popover's handle field (looks up when the button is enabled). */
export const enter = (doc: Document, win: Window & typeof globalThis) => {
  $(doc, '#nexusPlayerPop [data-player-handle]').dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
}

/** One answer for both sides, held until released. */
export function held(): { answer: () => Promise<FakeAnswer>; release: (answer: FakeAnswer) => void } {
  let release!: (answer: FakeAnswer) => void
  const promise = new Promise<FakeAnswer>((resolve) => (release = resolve))
  return { answer: () => promise, release }
}

/** Lets both sides settle after something outside a step (a released answer). */
export async function settleBoth(pair: Pair): Promise<void> {
  await pair.legacy.settle()
  await act(settle)
}
