import { createFileRoute, Outlet } from '@tanstack/react-router'
import { MainWindowLayout } from '~/shell/MainWindowLayout'

/** Main window: global header, the nexus panels and the legacy builder host. */
export const Route = createFileRoute('/_app')({
  component: () => (
    <MainWindowLayout>
      <Outlet />
    </MainWindowLayout>
  ),
})
