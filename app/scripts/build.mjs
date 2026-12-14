// Production build: `vite build` (TanStack Start SPA mode), then turn dist/client into a
// static site GitHub Pages can serve under the app base.
//
//   node scripts/build.mjs [--layout preview|cutover] [--mount /site/]
//
// The mount is the URL path Pages serves the repository at: /<repo>/ for a project site, / for
// a user site or a custom domain. The layout places the app and the legacy site under it, and
// picks NEXUS_APP_BASE / NEXUS_LEGACY_BASE unless they are set explicitly.
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { STATIC_ROUTES, routeToHtmlFile } from './static-routes.mjs'

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const clientDir = path.join(appDir, 'dist/client')

function argValue(name) {
  const index = process.argv.indexOf(name)
  return index >= 0 ? process.argv[index + 1] : undefined
}

function normalizeMount(value) {
  const trimmed = value.trim().replace(/^\/+|\/+$/g, '')
  return trimmed ? `/${trimmed}/` : '/'
}

const mount = normalizeMount(argValue('--mount') ?? process.env.NEXUS_PAGES_MOUNT ?? '/site/')
const LAYOUTS = {
  preview: { appBase: `${mount}next/`, legacyBase: mount },
  cutover: { appBase: mount, legacyBase: `${mount}legacy/` },
}

/** window.APP_VERSION of the legacy index.html (e.g. GH-V6): the app's version label by default. */
function legacyAppVersion() {
  const html = fs.readFileSync(path.join(appDir, '..', 'index.html'), 'utf8')
  const match = /window\.APP_VERSION\s*=\s*["']([^"']+)["']/.exec(html)
  if (!match) throw new Error('index.html: window.APP_VERSION not found')
  return match[1]
}

function gitShortSha() {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: appDir, encoding: 'utf8' }).trim()
  } catch {
    return 'nogit'
  }
}

const layoutName = argValue('--layout') ?? process.env.NEXUS_LAYOUT ?? 'preview'
const layout = LAYOUTS[layoutName]
if (!layout) {
  console.error(`Unknown layout "${layoutName}". Use one of: ${Object.keys(LAYOUTS).join(', ')}`)
  process.exit(1)
}

const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '')
const env = {
  ...process.env,
  NEXUS_APP_BASE: process.env.NEXUS_APP_BASE ?? layout.appBase,
  NEXUS_LEGACY_BASE: process.env.NEXUS_LEGACY_BASE ?? layout.legacyBase,
  NEXUS_APP_VERSION: process.env.NEXUS_APP_VERSION ?? legacyAppVersion(),
  NEXUS_BUILD_ID: process.env.NEXUS_BUILD_ID ?? `${stamp}-${gitShortSha()}`,
}

console.log(`[nexus] building layout=${layoutName} mount=${mount} app=${env.NEXUS_APP_BASE} legacy=${env.NEXUS_LEGACY_BASE} build=${env.NEXUS_BUILD_ID}`)
fs.rmSync(path.join(appDir, 'dist'), { recursive: true, force: true })
const viteBin = path.join(appDir, 'node_modules/.bin/vite')
const result = spawnSync(viteBin, ['build'], { cwd: appDir, env, stdio: 'inherit' })
if (result.status !== 0) process.exit(result.status ?? 1)

const shellFile = path.join(clientDir, '_shell.html')
if (!fs.existsSync(shellFile)) {
  console.error('[nexus] SPA shell missing: expected dist/client/_shell.html')
  process.exit(1)
}
const shell = fs.readFileSync(shellFile, 'utf8')
for (const route of [...STATIC_ROUTES, '/404']) {
  const file = path.join(clientDir, route === '/404' ? '404.html' : routeToHtmlFile(route))
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, shell)
}
fs.rmSync(shellFile)

const versionInfo = {
  version: env.NEXUS_APP_VERSION,
  buildId: env.NEXUS_BUILD_ID,
  layout: layoutName,
  mount,
  appBase: env.NEXUS_APP_BASE,
  legacyBase: env.NEXUS_LEGACY_BASE,
}
fs.writeFileSync(path.join(clientDir, 'version.json'), `${JSON.stringify(versionInfo, null, 2)}\n`)
fs.writeFileSync(path.join(clientDir, '.nojekyll'), '')
console.log(`[nexus] static site ready in dist/client (${STATIC_ROUTES.length} routes + 404.html, version.json)`)
