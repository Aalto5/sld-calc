// Every static route of the app, as router paths. GitHub Pages has no rewrite rules,
// so the build writes one copy of the SPA shell per route: "/" -> index.html,
// "/checklist" -> checklist.html (Pages serves /x from x.html without a redirect).
// tests/unit/static-routes.test.ts keeps this list in step with the route tree.
export const STATIC_ROUTES = ['/', '/checklist', '/builder', '/popout/materials']

/** "/" -> "index.html", "/popout/materials" -> "popout/materials.html" */
export function routeToHtmlFile(route) {
  if (route === '/') return 'index.html'
  return `${route.replace(/^\//, '')}.html`
}
