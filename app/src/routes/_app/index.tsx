import { createFileRoute } from '@tanstack/react-router'

// The layout (routes/_app.tsx) renders every panel; this route only selects the view.
export const Route = createFileRoute('/_app/')({
  staticData: { view: 'unitboard' },
  component: () => null,
})
