/**
 * section#panelLeft, the unit codex (유닛도감): search, category tabs and favorites, presets,
 * the list heading and the unit cards. Ports index.html §11 and the codex parts of
 * nexus/app.js (§04 search and presets, §10 unit board) and nexus/responsive.js (swipe),
 * reproducing legacy's runtime DOM so the legacy CSS applies unchanged.
 *
 * Decision on the card stepper keyboard bug: legacy ignored every click inside
 * .unit-card .uc-ctrl-area, so Enter or Space on a focused card stepper did nothing. Here
 * the stepper's keyboard click steps once (Shift ×5), like the cart stepper always did.
 * Pointer presses, the hold-repeat and the swallowed card click are unchanged.
 */
import { useState } from 'react'
import { useMessages } from '~/i18n/messages'
import { ArchiveHeading } from './ArchiveHeading'
import { CodexUiProvider, createCodexUi, type CodexUi } from './codex-state'
import { codexMessages } from './messages'
import { PresetPanel } from './PresetPanel'
import { SearchBox } from './SearchBox'
import { TabContent } from './TabContent'
import { UnitboardTabs } from './UnitboardTabs'

export function CodexPanel({ ui: given }: { ui?: CodexUi } = {}) {
  const [ui] = useState(() => given ?? createCodexUi())
  const t = useMessages(codexMessages)
  return (
    <CodexUiProvider ui={ui}>
      <section className="panel-left hud-panel" id="panelLeft" aria-label={t('panelLabel')}>
        <div className="archive-toolbar">
          <SearchBox />
          <div className="left-tabs-wrap">
            <UnitboardTabs />
          </div>
          <PresetPanel />
        </div>
        <ArchiveHeading />
        <div className="panel-unitboard-inner">
          <TabContent />
        </div>
      </section>
    </CodexUiProvider>
  )
}
