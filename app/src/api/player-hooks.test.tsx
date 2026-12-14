// @vitest-environment happy-dom
/**
 * The hooks against the legacy player editor (bindProfileEditor in the header chip's popover, run
 * in its own happy-dom window): the same requests, stored bytes and editor state, and React
 * re-renders on the store's changes.
 */
import { QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { translate } from '~/i18n/messages'
import { STORAGE_KEYS } from '~/state/storage'
import { isApiError } from './client'
import { useSubmitFeedback } from './feedback'
import { apiKeys } from './keys'
import { apiMessages } from './messages'
import { identityTag, playerStore, TEMP_HANDLE, TEMP_PLAYER } from './player'
import { usePlayerEditor, usePlayerStatus, useSavePlayerHandle, type PlayerStatus } from './player-hooks'
import {
  apiRoutes,
  fakeFetch,
  loadLegacyCommon,
  localStorageRecord,
  seededBytes,
  settle,
  startPortPlayer,
  type FakeAnswer,
  type LegacyCommon,
  type PortPlayer,
  type Route,
} from './test-support'

const NOW = Date.UTC(2026, 11, 14, 3, 0, 0)
const TOKEN = '0123456789abcdef'.repeat(4)
const PROOF = 'f'.repeat(64)
const H1 = '3-S2-1-12345678'
const UP = { state: 'up', emergency: false, outageSince: 0, checkedAt: NOW }
const RESTRICTION = { handle: H1, reason: '도배', endsAt: null }

function identity(handle = H1, player = 'Alpha', checkedAt = NOW - 60_000): Record<string, string> {
  const lookup = { handle, player, checkedAt, proof: PROOF, proofCheckedAt: checkedAt, nicknameHistory: handle === TEMP_HANDLE ? [] : [{ handle, player, checkedAt }] }
  return { [STORAGE_KEYS.hallOwner]: TOKEN, [STORAGE_KEYS.hallPlayer]: player, [STORAGE_KEYS.hallHandleLookup]: JSON.stringify(lookup) }
}

/** GET /auth-status gets `UP`; POST gets `auth` (with the restriction status). */
function worker(script: { auth?: FakeAnswer; lookup?: FakeAnswer; feedback?: FakeAnswer }): Route {
  return apiRoutes({
    '/auth-status': (request) => (request.method === 'GET' ? { body: UP } : (script.auth ?? { body: { ...UP, restriction: null } })),
    '/handle-lookup': () => script.lookup ?? { status: 500, body: { error: 'no scripted answer' } },
    '/feedback': () => script.feedback ?? { body: { ok: true } },
  })
}

const legacyWindows: LegacyCommon[] = []
const ports: PortPlayer[] = []

/**
 * Legacy with the header chip (#btnGlobalPlayer), whose popover (#nexusPlayerPop, built on the
 * first open) holds the player editor, bindProfileEditor.
 */
async function legacyEditor(route: Route, storage: Record<string, string>) {
  const api = fakeFetch(route)
  const legacy = await loadLegacyCommon({ fetch: api.fetch, storage, header: true, randomBytes: seededBytes(7) })
  legacyWindows.push(legacy)
  const doc = legacy.window.document
  const chip = doc.getElementById('btnGlobalPlayer')
  const pop = () => doc.getElementById('nexusPlayerPop')
  const isOpen = (): boolean => !!pop() && !pop().hidden
  const root = () => pop().querySelector('[data-player-editor-root]')
  const input = () => root().querySelector('[data-player-handle]')
  return {
    legacy,
    requests: api.requests,
    isOpen,
    /** Opens the popover, which refreshes the editor. A hidden chip (restricted) does nothing. */
    open: () => {
      if (!isOpen()) chip.click()
    },
    close: () => {
      if (isOpen()) chip.click()
    },
    /** The summary's data-auth, as the last refresh() set it. */
    authLabel: (): string => root().querySelector('[data-player-summary]').dataset.auth,
    inputMode: (): string => (input().type === 'password' ? 'emergency' : input().placeholder === '인증 서비스 장애' ? 'down' : 'handle'),
    async lookUp(value: string) {
      this.open()
      input().value = value
      input().dispatchEvent(new legacy.window.Event('input'))
      root().querySelector('[data-player-lookup]').click()
      await legacy.settle()
    },
  }
}

async function portWith(route: Route, storage: Record<string, string>) {
  const started = await startPortPlayer(route, storage)
  ports.push(started)
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={started.client}>{children}</QueryClientProvider>
  return { ...started, wrapper }
}

beforeEach(() => {
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})

afterEach(async () => {
  for (const started of ports.splice(0)) {
    started.stop()
    started.client.clear()
  }
  for (const legacy of legacyWindows.splice(0)) await legacy.close()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('useSavePlayerHandle, against the popover editor’s 인증 button', () => {
  it('sends the same requests, stores the same bytes and then fetches the new identity’s auth status', async () => {
    const lookup = { body: { handle: H1, player: 'Alpha', checkedAt: NOW - 1_000, proof: PROOF } }
    const editor = await legacyEditor(worker({ lookup }), {})
    await editor.lookUp('3-S2-1-12345678')
    expect(editor.requests.map((request) => `${request.method} ${request.path}`)).toEqual(['GET /auth-status', 'POST /handle-lookup', 'POST /auth-status'])

    const port = await portWith(worker({ lookup }), {})
    const { result } = renderHook(() => ({ save: useSavePlayerHandle(), status: usePlayerStatus() }), { wrapper: port.wrapper })
    expect(result.current.status.profile).toBeNull()
    let saved: Awaited<ReturnType<typeof result.current.save.mutateAsync>> | undefined
    await act(async () => {
      saved = await result.current.save.mutateAsync({ value: '3-S2-1-12345678' })
      await settle()
    })
    expect(port.api.requests).toEqual(editor.requests)
    expect(localStorageRecord()).toEqual(editor.legacy.storage())
    // The success toast legacy showed, from the message catalog.
    expect([translate(apiMessages, 'ko', 'playerVerified', { player: saved?.player ?? '' }), 'ok', translate(apiMessages, 'ko', 'playerCheckTitle')]).toEqual(
      editor.legacy.toasts.at(-1),
    )
    // The answer is cached under the new identity, and the status re-rendered as usable.
    const token = localStorage.getItem(STORAGE_KEYS.hallOwner) ?? ''
    expect(port.client.getQueryState(apiKeys.player.authStatus(identityTag(token, H1)))?.status).toBe('success')
    expect(result.current.status).toMatchObject({ profile: { player: 'Alpha', handle: H1 }, usable: true, authLabel: 'normal' })
  })

  it('rejects with the legacy editor message and leaves the store unchanged', async () => {
    const lookup = { status: 404, body: { error: '해당 핸들을 찾을 수 없습니다.' } }
    const editor = await legacyEditor(worker({ lookup }), {})
    await editor.lookUp('12345678')
    const legacyMessage = editor.legacy.window.document.querySelector('[data-player-status]').textContent

    const port = await portWith(worker({ lookup }), {})
    const { result } = renderHook(() => useSavePlayerHandle(), { wrapper: port.wrapper })
    const revision = playerStore.get().revision
    let error: unknown
    await act(async () => {
      error = await result.current.mutateAsync({ value: '12345678' }).catch((caught: unknown) => caught)
      await settle()
    })
    expect(isApiError(error) && error.message).toBe(legacyMessage)
    expect(port.api.requests).toEqual(editor.requests)
    expect(playerStore.get().profile).toBeNull()
    expect(playerStore.get().revision).toBe(revision)
  })
})

describe('usePlayerStatus, against the editor summary', () => {
  const temp = identity(TEMP_HANDLE, TEMP_PLAYER, NOW - 5_000)
  const emergency = { body: { state: 'down', emergency: true, outageSince: NOW - 3_600_000, checkedAt: NOW, restriction: null } }
  const cases: [string, Record<string, string>, FakeAnswer, number][] = [
    ['verified handle', identity(), { body: { ...UP, restriction: null } }, 0],
    ['restricted handle', identity(), { body: { ...UP, restriction: RESTRICTION } }, 0],
    ['emergency (TEMP) verification', temp, emergency, 0],
    ['TEMP after 120 s without an answer', temp, emergency, 121_000],
    ['outage without emergency keys', identity(), { body: { state: 'down', emergency: false, outageSince: NOW - 1_000, checkedAt: NOW, restriction: null } }, 0],
  ]

  it.each(cases)('%s', async (_label, storage, auth, later) => {
    const editor = await legacyEditor(worker({ auth }), storage)
    const port = await portWith(worker({ auth }), storage)
    vi.setSystemTime(NOW + later)
    editor.open()
    const { result } = renderHook(() => usePlayerStatus(), { wrapper: port.wrapper })
    const status: PlayerStatus = result.current
    expect(status.usable).toBe(editor.legacy.player.profileUsable())
    expect(status.localUsable).toBe(editor.legacy.player.localProfileUsable())
    if (status.restriction) {
      // V6 hides the chip and shows its blocked page instead, so there is no editor to compare.
      expect(editor.isOpen()).toBe(false)
      expect(editor.legacy.window.document.getElementById('nexusGate')?.dataset.mode).toBe('blocked')
      return
    }
    expect([status.authLabel, status.inputMode]).toEqual([editor.authLabel(), editor.inputMode()])
  })

  it('re-renders when another window writes or clears the identity', async () => {
    const port = await portWith(worker({}), {})
    const { result } = renderHook(() => usePlayerStatus(), { wrapper: port.wrapper })
    expect(result.current.profile).toBeNull()
    await act(async () => {
      for (const [key, value] of Object.entries(identity())) localStorage.setItem(key, value)
      window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEYS.hallHandleLookup, newValue: '', storageArea: localStorage }))
      await settle()
    })
    expect(result.current).toMatchObject({ profile: { handle: H1, player: 'Alpha' }, usable: true })
    await act(async () => {
      localStorage.clear()
      window.dispatchEvent(new StorageEvent('storage', { key: null, storageArea: localStorage }))
      await settle()
    })
    expect(result.current.profile).toBeNull()
    expect(result.current.usable).toBe(false)
  })
})

describe('usePlayerEditor', () => {
  it('counts the editor while active and, like refresh(), re-checks an auth status older than 60 s', async () => {
    const editor = await legacyEditor(worker({}), identity())
    const port = await portWith(worker({}), identity())
    const count = () => ({ legacy: editor.requests.length, port: port.api.requests.length })
    expect(count()).toEqual({ legacy: 1, port: 1 })

    vi.setSystemTime(NOW + 30_000)
    editor.open()
    const first = renderHook(({ active }) => usePlayerEditor(active), { wrapper: port.wrapper, initialProps: { active: true } })
    await act(settle)
    await editor.legacy.settle()
    expect(playerStore.get().editors).toBe(1)
    expect(count()).toEqual({ legacy: 1, port: 1 })
    first.rerender({ active: false })
    expect(playerStore.get().editors).toBe(0)
    first.unmount()
    editor.close()

    vi.setSystemTime(NOW + 61_000)
    editor.open()
    const second = renderHook(() => usePlayerEditor(true), { wrapper: port.wrapper })
    await act(settle)
    await editor.legacy.settle()
    expect(count()).toEqual({ legacy: 2, port: 2 })
    expect(port.api.requests.at(-1)).toEqual(editor.requests.at(-1))
    expect(second.result.current.usable).toBe(true)
    second.unmount()
    expect(playerStore.get().editors).toBe(0)
  })
})

describe('useSubmitFeedback', () => {
  it('records an upload_restricted answer, and the status re-renders as restricted', async () => {
    const feedback = { status: 403, body: { error: '업로드가 제한되었습니다.', code: 'upload_restricted', restriction: RESTRICTION } }
    const port = await portWith(worker({ feedback }), identity())
    const { result } = renderHook(() => ({ submit: useSubmitFeedback(), status: usePlayerStatus() }), { wrapper: port.wrapper })
    expect(result.current.status.usable).toBe(true)
    await act(async () => {
      await result.current.submit.mutateAsync({ category: 'unit', subject: '제목', content: '내용', view: 'checklist' }).catch(() => {})
      // Query batches observer notifications on a zero-delay timer.
      await settle()
    })
    expect(result.current.submit.error?.message).toBe('업로드가 제한되었습니다.')
    expect(result.current.status).toMatchObject({ restriction: RESTRICTION, usable: false, authLabel: 'normal' })
  })
})
