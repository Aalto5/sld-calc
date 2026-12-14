import { createFileRoute } from '@tanstack/react-router'
import { MaterialsPopout } from '~/features/inspector/MaterialsPopout'

/** Pop-out window "넥서스 · 필요 재료" (legacy ?nexusStandalone=build): read-only, follows the main window. */
export const Route = createFileRoute('/popout/materials')({
  component: MaterialsPopout,
})
