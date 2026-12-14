/**
 * section.build-overview of the "나의 조합" aside: the heading, the 정수 합계 summary and the
 * 필요 재료 board. Shared by the aside and the materials pop-out, which puts its close button in
 * `controls`. The markup is legacy's (index.html:677–691, nexus/app.js renderCartEssenceSummary,
 * renderCostboardAtoms, updateCostboard and setBuildMaterialMode), so the legacy CSS applies.
 */
import { memo, useState, type ReactNode } from 'react'
import type { MaterialSlotView } from '~/domain/materials'
import { useDataText } from '~/i18n/data-text'
import { useMessages } from '~/i18n/messages'
import { useCartEssenceSummary, useMaterialsBoard, useNexusStore } from '~/state/nexus-store'
import { toggleMaterialsExpanded } from '~/state/ui'
import { inspectorMessages } from './messages'

export function BuildOverview({ controls }: { controls?: ReactNode }) {
  const t = useMessages(inspectorMessages)
  return (
    <section className="build-overview" aria-label={t('overviewLabel')}>
      <div className="inspector-heading">
        <div>
          <h2>{t('inspectorTitle')}</h2>
        </div>
        <div className="inspector-window-controls">{controls}</div>
      </div>
      <EssenceSummary />
      <MaterialsBoard />
    </section>
  )
}

/** #cartEssenceSummary: essence over the current cart tab (legacy renderCartEssenceSummary). */
function EssenceSummary() {
  const t = useMessages(inspectorMessages)
  const dt = useDataText()
  const summary = useCartEssenceSummary()
  return (
    <div id="cartEssenceSummary" className="cart-essence-summary" aria-live="polite">
      <div className="cart-essence-title">
        <span>{t('essenceTitle')}</span>
      </div>
      <div className="cart-essence-chips">
        {summary.chips.map((chip) => (
          <span key={chip.id} className={`cart-essence-chip cart-essence-${chip.id}`}>
            <span className="cart-essence-label">{dt(chip.label)}</span>
            <span className="cart-essence-value">{chip.value}</span>
          </span>
        ))}
      </div>
    </div>
  )
}

/** section#panelCostboard: the 필요 재료 disclosure, its 전체재료/핵심재료 toggle and the slots. */
function MaterialsBoard() {
  const t = useMessages(inspectorMessages)
  const store = useNexusStore()
  const board = useMaterialsBoard()
  // The disclosure is the browser's; mirror it so a re-render never reopens it.
  const [open, setOpen] = useState(true)
  return (
    <section className="panel-costboard" id="panelCostboard" aria-label={t('materialsTitle')}>
      <details className="build-materials" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
        <summary>
          <span>{t('materialsTitle')}</span>
          <span className="build-material-actions">
            <button
              type="button"
              id="buildMaterialModeBtn"
              className="build-material-mode-btn"
              data-action="toggleBuildMaterialMode"
              aria-pressed={board.expanded}
              onClick={(event) => {
                // The button sits in <summary>: keep the click from toggling the disclosure.
                event.preventDefault()
                toggleMaterialsExpanded(store.ui)
              }}
            >
              <span className="build-material-mode-label">{t(board.expanded ? 'showCoreMaterials' : 'showAllMaterials')}</span>
              <span className="build-material-mode-icon" aria-hidden="true">
                ▦
              </span>
            </button>
            <span className="disclosure-chevron" aria-hidden="true">
              ⌄
            </span>
          </span>
        </summary>
        <div className="panel-section costboard-section">
          <div id="costboardGrid" className={board.expanded ? 'costboard-grid is-expanded' : 'costboard-grid'}>
            {board.slots.map((slot) => (
              <MaterialSlot key={slot.id} slot={slot} />
            ))}
          </div>
        </div>
      </details>
    </section>
  )
}

// Legacy updateCostboard writes display:block on every shown name.
const NAME_STYLE = { display: 'block' } as const

const MaterialSlot = memo(function MaterialSlot({ slot }: { slot: MaterialSlotView }) {
  const dt = useDataText()
  return (
    <div className={`costboard-slot ${slot.toneClass}${slot.active ? ' active' : ''}`} id={`vslot-${slot.id}`}>
      {/* An empty value lets the CSS :empty rule draw '—'. */}
      <div className="costboard-val">{slot.text}</div>
      <div className="costboard-name" id={`name-${slot.id}`} style={NAME_STYLE}>
        {dt(slot.label)}
      </div>
    </div>
  )
}, sameSlot)

function sameSlot(a: { slot: MaterialSlotView }, b: { slot: MaterialSlotView }): boolean {
  return a.slot.id === b.slot.id && a.slot.text === b.slot.text && a.slot.active === b.slot.active && a.slot.label === b.slot.label
}
