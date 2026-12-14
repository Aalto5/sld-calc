/**
 * header#globalHeader (index.html §10) and #independentWindowMenu, with the behaviour legacy
 * wired in nexus/app.js, common/feedback.js, common/i18n.js and build/preset.js:
 *
 * - the view nav (switchLayout): router navigation; the shown view's button is .active with
 *   aria-current="page";
 * - the player chip (#btnGlobalPlayer, common/player.js): player verification, see
 *   ~/features/player/PlayerChip;
 * - 건의하기 (#btnGlobalFeedback): hidden in the builder view, opens the feedback dialog;
 * - 프리셋 (#btnGlobalPreset): only in the builder view, drawn from the builder's preset state,
 *   toggles the preset manager inside the builder iframe;
 * - the pop-out menu button and #independentWindowMenu (positioned from the button when opened);
 * - 글자 크기 (#fontSizePopup) with hold-to-repeat buttons;
 * - EN/KO (#btnLanguage), disabled while the dictionary loads;
 * - header[data-nexus-layout] (index.html headerControlLayout): mobile / rail / bar.
 *
 * Outside clicks close both popups; Escape closes the font popup and refocuses its trigger.
 */
import { useNavigate } from '@tanstack/react-router'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { APP_VERSION, appUrl } from '~/config'
import { requestChecklistUpdate } from '~/features/checklist/update-request'
import { openFeedbackDialog } from '~/features/feedback/dialog-state'
import { PlayerChip } from '~/features/player/PlayerChip'
import { prepareBuilderWindow, toggleBuilderPresetManager, useBuilderPreset } from '~/features/builder/host-state'
import { setLanguage, useLanguage } from '~/i18n/language'
import { getMessages, useMessages } from '~/i18n/messages'
import { useFontHold } from '~/state/interaction'
import { FONT_SCALE_STEP, useFontScaleLabel } from '~/state/prefs'
import type { MainView } from '~/state/ui'
import { showToast } from '~/ui/toast'
import {
  FeedbackIcon,
  FontDecreaseIcon,
  FontIncreaseIcon,
  FontSizeIcon,
  LanguageIcon,
  LaunchGlyph,
  MenuGlyph,
  NavBuilderIcon,
  NavChecklistIcon,
  NavUnitboardIcon,
  PresetIcon,
  WindowMenuIcon,
} from './header-icons'
import { closeFontPopup, markNexusWindowOpened, setWindowMenuOpen, toggleFontPopup, useHeaderState } from './header-state'
import { LANGUAGE_BUTTON, shellMessages, type ShellMessageKey } from './messages'
import { createWindowLauncher, type WindowView } from './windows'

/** Legacy syncHeaderControlLayout (index.html headerControlLayout script). */
export function headerLayoutMode(innerWidth: number, innerHeight: number, rect: { readonly width: number; readonly height: number }): 'mobile' | 'rail' | 'bar' {
  if (innerWidth < 768) return 'mobile'
  return rect.width < 400 && rect.height > innerHeight * 0.7 ? 'rail' : 'bar'
}

const windowLauncher = createWindowLauncher({
  open: (url, name, features) => window.open(url, name, features),
  resolve: (url) => new URL(url, window.location.href).href,
  prepareBuilder: () => {
    prepareBuilderWindow()
  },
  toast: (key) => showToast(getMessages(shellMessages)(key), 'warn'),
  nexusOpened: markNexusWindowOpened,
})

/* ── Nav ── */

interface NavSpec {
  readonly id: string
  readonly view: MainView
  readonly to: '/' | '/checklist' | '/builder'
  readonly label: ShellMessageKey
  readonly icon: ReactNode
}

const NAV: readonly NavSpec[] = [
  { id: 'btnViewUnitboard', view: 'unitboard', to: '/', label: 'navUnitboard', icon: <NavUnitboardIcon /> },
  { id: 'btnViewChecklist', view: 'checklist', to: '/checklist', label: 'navChecklist', icon: <NavChecklistIcon /> },
  { id: 'btnViewBuilder', view: 'builder', to: '/builder', label: 'navBuilder', icon: <NavBuilderIcon /> },
]

function MainNav({ view }: { view: MainView }) {
  const t = useMessages(shellMessages)
  const navigate = useNavigate()
  return (
    <nav className="gh-center" aria-label={t('mainNav')}>
      {NAV.map((item) => {
        const selected = item.view === view
        return (
          <button
            key={item.id}
            type="button"
            id={item.id}
            className={selected ? 'gh-nav-btn active' : 'gh-nav-btn'}
            data-action="switchMainView"
            data-view={item.view}
            aria-current={selected ? 'page' : undefined}
            onClick={() => {
              // Legacy switchLayout('checklist') also ran an update on the view already shown,
              // re-applying the group collapse overrides; navigating to the same route does not.
              if (selected && item.view === 'checklist') requestChecklistUpdate()
              void navigate({ to: item.to })
            }}
          >
            {item.icon}
            <span className="gh-nav-label">{t(item.label)}</span>
          </button>
        )
      })}
    </nav>
  )
}

/* ── Tools ── */

function FeedbackButton({ hidden }: { hidden: boolean }) {
  const t = useMessages(shellMessages)
  return (
    <button
      type="button"
      id="btnGlobalFeedback"
      className="gh-tool-btn gh-feedback-trigger"
      data-action="openCreatorInfo"
      aria-haspopup="dialog"
      aria-controls="creatorInfoDialog"
      hidden={hidden}
      onClick={(event) => openFeedbackDialog(event.currentTarget)}
    >
      <FeedbackIcon />
      <span>{t('feedback')}</span>
    </button>
  )
}

function PresetButton({ hidden }: { hidden: boolean }) {
  const t = useMessages(shellMessages)
  const preset = useBuilderPreset()
  // Until build/preset.js first drew it (status null), the button keeps its static markup.
  const drawn = !!preset && preset.status !== null
  return (
    <button
      type="button"
      id="btnGlobalPreset"
      className="gh-tool-btn gh-preset-trigger"
      data-action="toggleBuilderPreset"
      aria-label={drawn ? t('presetWithStatus', { title: preset.title }) : t('preset')}
      aria-controls="traitPresetManagerOverlay"
      aria-expanded={preset?.expanded ? 'true' : 'false'}
      data-status={drawn ? (preset.status ?? undefined) : undefined}
      title={drawn ? preset.title : undefined}
      hidden={hidden}
      onClick={() => toggleBuilderPresetManager()}
    >
      <PresetIcon />
      <span>{t('preset')}</span>
      <i aria-hidden="true">{preset?.warning ? '!' : ''}</i>
    </button>
  )
}

function WindowMenuButton() {
  const t = useMessages(shellMessages)
  const open = useHeaderState((state) => state.windowMenuOpen)
  const opened = useHeaderState((state) => state.nexusWindowOpened)
  return (
    <button
      type="button"
      id="btnBuildStandalone"
      className={opened ? 'gh-tool-btn is-active' : 'gh-tool-btn'}
      data-action="toggleIndependentWindowMenu"
      aria-label={t('windowMenu')}
      aria-haspopup="menu"
      aria-controls="independentWindowMenu"
      aria-expanded={open ? 'true' : 'false'}
      data-nexus-tooltip={t('windowMenu')}
      onClick={() => setWindowMenuOpen(!open)}
    >
      <WindowMenuIcon />
    </button>
  )
}

function FontSizeControl() {
  const t = useMessages(shellMessages)
  const open = useHeaderState((state) => state.fontPopupOpen)
  const label = useFontScaleLabel()
  const font = useFontHold()
  return (
    <div className="gh-fontsize-ctrl">
      <button
        type="button"
        className="gh-tool-btn gh-fontsize-trigger"
        data-action="toggleFontSizePopup"
        id="btnFontSizePopup"
        aria-label={t('fontSize')}
        aria-controls="fontSizePopup"
        aria-expanded={open ? 'true' : 'false'}
        data-nexus-tooltip={t('fontSize')}
        onClick={(event) => toggleFontPopup(event.currentTarget)}
      >
        <FontSizeIcon />
      </button>
      <div id="fontSizePopup" className="gh-fontsize-popup" role="group" aria-label={t('fontSize')} hidden={!open}>
        <div className="gh-popup-heading">
          <FontSizeIcon />
          <span>{t('fontSizeHeading')}</span>
        </div>
        <div className="gh-fontsize-controls">
          <button
            type="button"
            className="gh-icon-btn"
            data-action="decreaseFont"
            aria-label={t('fontDecrease')}
            onPointerDown={(event) => font.pointerDown(event, -FONT_SCALE_STEP)}
            onClick={(event) => font.click(event, -FONT_SCALE_STEP)}
          >
            <FontDecreaseIcon />
          </button>
          <div className="gh-fontsize-reading">
            <span className="gh-fontsize-val" id="fontSizeLabel" aria-live="polite">
              {label}
            </span>
            <span className="gh-fontsize-caption">{t('fontScaleCaption')}</span>
          </div>
          <button
            type="button"
            className="gh-icon-btn"
            data-action="increaseFont"
            aria-label={t('fontIncrease')}
            onPointerDown={(event) => font.pointerDown(event, FONT_SCALE_STEP)}
            onClick={(event) => font.click(event, FONT_SCALE_STEP)}
          >
            <FontIncreaseIcon />
          </button>
        </div>
      </div>
    </div>
  )
}

function LanguageButton() {
  const lang = useLanguage()
  const [busy, setBusy] = useState(false)
  const info = LANGUAGE_BUTTON[lang]
  const onClick = () => {
    setBusy(true)
    void setLanguage(lang === 'en' ? 'ko' : 'en').finally(() => setBusy(false))
  }
  return (
    <button
      type="button"
      id="btnLanguage"
      className="gh-tool-btn gh-lang-trigger"
      data-i18n-skip=""
      lang={info.lang}
      aria-label={info.label}
      data-nexus-tooltip={info.label}
      disabled={busy}
      onClick={onClick}
    >
      <LanguageIcon />
      <span className="gh-lang-code">{info.code}</span>
    </button>
  )
}

/* ── Popup dismissal and header layout ── */

function usePopupDismissal(): void {
  useEffect(() => {
    // After React's own handlers (registered first on the document), as legacy's single listener did.
    const onClick = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null
      if (!target?.closest('.gh-fontsize-ctrl')) closeFontPopup()
      if (!target?.closest('#independentWindowMenu,#btnBuildStandalone')) setWindowMenuOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeFontPopup(true)
    }
    // A click into the builder iframe never reaches this document; legacy's pane was in it.
    const onBlur = () => {
      if (document.activeElement instanceof HTMLIFrameElement) {
        closeFontPopup()
        setWindowMenuOpen(false)
      }
    }
    document.addEventListener('click', onClick)
    document.addEventListener('keydown', onKeyDown)
    window.addEventListener('blur', onBlur)
    return () => {
      document.removeEventListener('click', onClick)
      document.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('blur', onBlur)
    }
  }, [])
}

function useHeaderLayout(ref: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const header = ref.current
    if (!header) return
    const sync = () => {
      header.dataset.nexusLayout = headerLayoutMode(window.innerWidth, window.innerHeight, header.getBoundingClientRect())
    }
    sync()
    window.addEventListener('resize', sync, { passive: true })
    return () => window.removeEventListener('resize', sync)
  }, [ref])
}

export function Header({ view }: { view: MainView }) {
  const t = useMessages(shellMessages)
  const ref = useRef<HTMLElement>(null)
  useHeaderLayout(ref)
  usePopupDismissal()
  return (
    <header id="globalHeader" className="global-header" ref={ref}>
      <div className="gh-left">
        <div className="gh-logo-text" id="ghLogoText">
          <span className="gh-brand-mark" aria-hidden="true">
            <img data-nexus-asset="./asset/brand/favicon-64.png" src={appUrl('asset/brand/favicon-64.png')} alt="" width="30" height="30" decoding="async" />
          </span>
          <div className="gh-title-wrap">
            <div className="gh-title" id="ghTitleText">
              <span className="gh-title-mainline">{t('brandTitle')}</span>
              <span className="gh-title-subline">
                <span>by VAERON</span>
                <span id="nexusHeaderVersion">{` · ${APP_VERSION}`}</span>
              </span>
            </div>
          </div>
        </div>
      </div>
      <MainNav view={view} />
      <div className="gh-right">
        <PlayerChip />
        <FeedbackButton hidden={view === 'builder'} />
        <PresetButton hidden={view !== 'builder'} />
        <WindowMenuButton />
        <FontSizeControl />
        <LanguageButton />
      </div>
    </header>
  )
}

/* ── #independentWindowMenu ── */

const MENU_ITEMS: readonly (readonly [WindowView, ShellMessageKey])[] = [
  ['nexus', 'windowNexus'],
  ['board', 'windowBoard'],
  ['utility', 'windowUtility'],
  ['both', 'windowBoth'],
]

function MenuItem({ view, label }: { view: WindowView; label: string }) {
  return (
    <button
      type="button"
      role="menuitem"
      data-action="openIndependentWindow"
      data-window-view={view}
      onClick={(event) => {
        event.preventDefault()
        setWindowMenuOpen(false)
        windowLauncher.open(view)
      }}
    >
      <MenuGlyph view={view} />
      <span>{label}</span>
      <LaunchGlyph />
    </button>
  )
}

/** Legacy setIndependentMenuOpen: placed under the button, inside the window. */
function positionMenu(menu: HTMLElement): void {
  const button = document.getElementById('btnBuildStandalone')
  if (!button) return
  const rect = button.getBoundingClientRect()
  menu.style.right = `${Math.max(8, window.innerWidth - rect.right)}px`
  menu.style.top = `${Math.min(window.innerHeight - menu.offsetHeight - 8, rect.bottom + 6)}px`
}

export function WindowMenu() {
  const t = useMessages(shellMessages)
  const open = useHeaderState((state) => state.windowMenuOpen)
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (open && ref.current) positionMenu(ref.current)
  }, [open])
  return (
    <div id="independentWindowMenu" className="nexus-independent-menu" role="menu" aria-label={t('windowMenu')} hidden={!open} ref={ref}>
      <div className="gh-popup-heading" role="presentation">
        <span>{t('windowMenuHeading')}</span>
        <LaunchGlyph />
      </div>
      {MENU_ITEMS.map(([view, label]) => (
        <MenuItem key={view} view={view} label={t(label)} />
      ))}
      <div className="gh-menu-divider" role="separator" />
      <MenuItem view="all" label={t('windowAll')} />
    </div>
  )
}
