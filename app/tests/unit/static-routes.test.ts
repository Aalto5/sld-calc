import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
// @ts-expect-error -- plain .mjs build helper without type declarations
import { STATIC_ROUTES, routeToHtmlFile } from '../../scripts/static-routes.mjs'

describe('static routes', () => {
  it('lists every route of the generated route tree (one HTML copy per route on Pages)', () => {
    const tree = fs.readFileSync(path.resolve(import.meta.dirname, '../../src/routeTree.gen.ts'), 'utf8')
    const match = tree.match(/fullPaths:\s*([^\n]+)/)
    expect(match, 'routeTree.gen.ts has no fullPaths union').toBeTruthy()
    const routes = [...match![1]!.matchAll(/'([^']+)'/g)].map((m) => m[1]).sort()
    expect([...STATIC_ROUTES].sort()).toEqual(routes)
  })

  it('maps routes to the files GitHub Pages serves without redirects', () => {
    expect(routeToHtmlFile('/')).toBe('index.html')
    expect(routeToHtmlFile('/checklist')).toBe('checklist.html')
    expect(routeToHtmlFile('/popout/materials')).toBe('popout/materials.html')
  })
})
