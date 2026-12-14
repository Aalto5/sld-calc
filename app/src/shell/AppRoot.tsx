/**
 * Client-only application root: starts the stores and cross-window sync, keeps the <html>
 * attributes in step, and releases the boot screen once the app is on screen.
 *
 * Boot order (state/README.md): the language first (the boot screen waits for the English
 * dictionary when English was chosen), then the nexus store, then the panels; the stored font
 * scale, the player sync and the update check start at once. Like legacy, a failure keeps the
 * boot screen with its code: the unit data (E1003/E1005) or an exception while rendering
 * (E1001). A later language switch never brings the boot screen back.
 */
import { useRouterState } from '@tanstack/react-router'
import { Component, useEffect, useMemo, useState, type ErrorInfo, type ReactNode } from 'react'
import { usePlayerSync } from '~/api/player-hooks'
import { useUpdateCheck } from '~/api/update'
import { startLanguageSync, useLanguageReady } from '~/i18n/language'
import { startPrefs } from '~/state/prefs'
import { getNexusStore } from '~/state/nexus-store'
import { getBoot } from './boot'
import { isLeavingApp } from './boot-redirect'
import { useDocumentSync } from './document'
import { ToastHost } from './ToastHost'

/**
 * The deploy update check. The dev server has no version.json, so there it could never find an
 * update and would only log a 404 on every poll.
 */
const useDeployUpdateCheck: () => void = import.meta.env.DEV
  ? () => {}
  : () => {
      useUpdateCheck()
    }

function errorCode(error: unknown): string {
  const code = typeof error === 'object' && error !== null && 'code' in error ? String((error as { code: unknown }).code) : ''
  return /^E100[1-5]$/.test(code) ? code : 'E1001'
}

/** An exception while rendering the app: legacy's init exception, E1001. */
class BootErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false }

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true }
  }

  override componentDidCatch(error: unknown, _info: ErrorInfo): void {
    const boot = getBoot()
    boot.report('E1001', error)
    boot.complete(false)
  }

  override render() {
    return this.state.failed ? null : this.props.children
  }
}

export function AppRoot({ children }: { children: ReactNode }) {
  const languageReady = useLanguageReady()
  const leaving = isLeavingApp()
  usePlayerSync()
  useDeployUpdateCheck()
  useDocumentSync()

  useEffect(() => {
    void startLanguageSync()
  }, [])
  useEffect(() => startPrefs(), [])

  // The store boots once the language is ready, before the panels render (English search keys).
  const startError = useMemo<unknown>(() => {
    if (!languageReady || leaving) return null
    try {
      getNexusStore()
      return null
    } catch (error) {
      return error ?? new Error('nexus store failed to start')
    }
  }, [languageReady, leaving])

  const [started, setStarted] = useState(false)
  if (languageReady && !leaving && !startError && !started) setStarted(true)
  // Route components are code-split: until the first load resolves, the outlet renders nothing
  // and the boot screen would lift over an empty page (and miss the header's required images).
  const routesResolved = useRouterState({ select: (state) => state.status === 'idle' && state.resolvedLocation !== undefined })

  useEffect(() => {
    if (!startError) return
    const boot = getBoot()
    boot.report(errorCode(startError), startError)
    boot.complete(false)
  }, [startError])
  // Runs after the panels' own effects: they are mounted.
  useEffect(() => {
    if (started && routesResolved) getBoot().complete(true)
  }, [started, routesResolved])

  return (
    <>
      <BootErrorBoundary>{started ? children : null}</BootErrorBoundary>
      <ToastHost />
    </>
  )
}
