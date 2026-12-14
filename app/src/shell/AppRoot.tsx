/**
 * Client-only application root: starts the stores and cross-window sync, keeps the <html>
 * attributes in step, and shows the boot screen until the app can render.
 * PLACEHOLDER — completed by the shell agent.
 */
import { useEffect, type ReactNode } from 'react'
import { catalogError } from '~/domain/data'
import { startLanguageSync, useLanguageReady } from '~/i18n/language'
import { IconSprite } from '~/ui/icons'
import { BootScreen } from './BootScreen'
import { ToastHost } from './ToastHost'

export function AppRoot({ children }: { children: ReactNode }) {
  const languageReady = useLanguageReady()
  useEffect(() => {
    void startLanguageSync()
  }, [])
  // Contract with the e2e tests: <html data-app-ready="1"> once the app UI is on screen.
  useEffect(() => {
    const root = document.documentElement
    if (languageReady && !catalogError) root.dataset.appReady = '1'
    else delete root.dataset.appReady
  }, [languageReady])
  if (catalogError) {
    const code = 'code' in catalogError ? String(catalogError.code) : 'E1001'
    return <BootScreen code={code} />
  }
  return (
    <>
      <IconSprite />
      {languageReady ? children : <BootScreen />}
      <ToastHost />
    </>
  )
}
