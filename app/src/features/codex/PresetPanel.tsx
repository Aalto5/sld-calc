/**
 * details.preset-disclosure (legacy renderPresetButtons / updatePresetBtns and the runPreset
 * action): the preset tabs and buttons. The disclosure closes on a click outside it and on
 * Escape, which also returns focus to its summary.
 */
import { useEffect, useRef } from 'react'
import { useDataText } from '~/i18n/data-text'
import { useMessages } from '~/i18n/messages'
import { useNexusStore, usePresetGroups } from '~/state/nexus-store'
import { setPresetTab } from '~/state/ui'
import { cx, setSearchValue, useCodexUi } from './codex-state'
import { codexMessages } from './messages'
import { useSwitchToUnitboard } from './SearchBox'

export function PresetPanel() {
  const store = useNexusStore()
  const ui = useCodexUi()
  const groups = usePresetGroups()
  const t = useMessages(codexMessages)
  const dt = useDataText()
  const switchToUnitboard = useSwitchToUnitboard()
  const disclosure = useRef<HTMLDetailsElement>(null)
  const shown = groups.find((group) => group.active)

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const element = disclosure.current
      if (element?.open && !element.contains(event.target as Node)) element.open = false
    }
    const onKeyDown = (event: KeyboardEvent) => {
      const element = disclosure.current
      if (event.key !== 'Escape' || !element?.open) return
      element.open = false
      element.querySelector('summary')?.focus({ preventScroll: true })
    }
    document.addEventListener('click', onClick)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('click', onClick)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [])

  const run = (idx: number) => {
    const result = store.actions.runPreset(idx)
    if (result.clearInput) setSearchValue(ui, '')
    if (result.switchToUnitboard) switchToUnitboard()
  }

  return (
    <details className="preset-disclosure" ref={disclosure}>
      <summary>
        <span>{t('presets')}</span>
      </summary>
      <div id="presetInlineWrap" className="preset-inline-wrap" role="group" aria-label={t('presetList')}>
        <div className="preset-panel-title" aria-hidden="true">
          {t('presetPanelTitle')}
        </div>
        <div id="presetInlineTabBar" className="preset-inline-tab-bar" style={{ display: groups.length > 1 ? 'flex' : 'none' }}>
          {groups.map((group) => (
            <button
              type="button"
              className={cx('preset-inline-tab-btn', group.active && 'active')}
              data-action="switchPresetTab"
              data-tab={group.name}
              aria-pressed={group.active ? 'true' : 'false'}
              key={group.name}
              onClick={() => setPresetTab(group.name, store.ui)}
            >
              {dt(group.label)}
            </button>
          ))}
        </div>
        <div id="presetInlineBtnList" className="preset-inline-btn-list">
          {shown?.presets.map((preset) => (
            <button
              type="button"
              className={cx('btn-gohaeng', preset.combined && 'preset-is-combined', preset.used && 'gohaeng-used')}
              data-action="runPreset"
              data-preset-idx={preset.idx}
              disabled={preset.used}
              key={preset.idx}
              onClick={() => run(preset.idx)}
            >
              <span>{dt(preset.label)}</span>
            </button>
          ))}
        </div>
      </div>
    </details>
  )
}
