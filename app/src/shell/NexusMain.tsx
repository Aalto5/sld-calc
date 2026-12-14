import { CodexPanel } from '~/features/codex/CodexPanel'
import { ChecklistPanel } from '~/features/checklist/ChecklistPanel'
import { InspectorPanel } from '~/features/inspector/InspectorPanel'
import { useNexusView, type MainView } from '~/state/ui'

/**
 * main#mainLayout (index.html §11). Like legacy, the codex, the inspector ("나의 조합") and
 * the checklist stay mounted; the `view-unitboard` / `view-checklist` class decides which
 * panel the legacy CSS shows, and the builder view hides the whole element.
 */
export function NexusMain({ view }: { view: MainView }) {
  const nexusView = useNexusView()
  return (
    <main id="mainLayout" className={`main-layout view-${nexusView}`} hidden={view === 'builder'}>
      <CodexPanel />
      <InspectorPanel />
      <ChecklistPanel />
    </main>
  )
}
