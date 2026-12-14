import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createRouter } from '@tanstack/react-router'
import { cleanUpdateParams } from './api/update'
import { applyBootRedirect } from './shell/boot-redirect'
import type { MainView } from './state/ui'
import { routeTree } from './routeTree.gen'

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: 1, refetchOnWindowFocus: false },
      mutations: { retry: 0 },
    },
  })
}

export function getRouter() {
  if (typeof window !== 'undefined') {
    // Before the router reads the address: drop the update check's params (legacy did this in
    // <head>), then send legacy window URLs and the remembered builder view where they belong.
    cleanUpdateParams()
    applyBootRedirect()
  }
  const queryClient = createQueryClient()
  return createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: false,
    defaultPreloadStaleTime: 0,
    Wrap: ({ children }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>,
  })
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
  interface StaticDataRouteOption {
    /** Main view selected by a route under routes/_app. */
    view?: MainView
  }
}
