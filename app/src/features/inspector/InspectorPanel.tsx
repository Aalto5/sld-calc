/**
 * aside.build-inspector, "나의 조합" (index.html:676–699): essence and required materials
 * (BuildOverview), then the cart (CartPanel). The legacy CSS decides where it sits in each
 * layout; it stays mounted in both nexus views.
 *
 * Clicks here that miss every [data-action] element end 조합 추적, as anywhere else on the page:
 * the checklist's document listener does that (features/checklist/use-tracking-dismiss).
 */
import { useMessages } from '~/i18n/messages'
import { BuildOverview } from './BuildOverview'
import { CartPanel } from './CartPanel'
import { inspectorMessages } from './messages'

export function InspectorPanel() {
  const t = useMessages(inspectorMessages)
  return (
    <aside className="build-inspector hud-panel" aria-label={t('inspectorTitle')}>
      <BuildOverview />
      <CartPanel />
    </aside>
  )
}
