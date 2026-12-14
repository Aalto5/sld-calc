/**
 * Bridges the new app to the legacy static site that still lives at the repo root.
 *
 * - Virtual modules expose the hand-maintained legacy data files as ES modules, so
 *   `nexus/data.js` and `common/i18n-en.js` stay the single source of truth while
 *   both apps coexist:
 *     virtual:nexus-legacy/data     -> { UNIT_DATABASE, NEXUS_USER_CONFIG }
 *     virtual:nexus-legacy/i18n-en  -> default { text, patterns }
 *     virtual:nexus-legacy/player-css -> default: the GATE_CSS of common/player.js (player chip,
 *                                      its popover and the entry gate), as a string
 * - In dev, the legacy site is served at `legacyBase` (e.g. /site/) next to the app
 *   at `appBase` (e.g. /site/next/), so the builder iframe and parity tests work.
 * - The brand assets are served (dev) and copied (build) under `<appBase>asset/brand/`.
 */
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import type { Connect, Plugin } from 'vite'

export interface NexusLegacyOptions {
  /** Directory holding the legacy site (index.html, nexus/, build/, common/, asset/). */
  legacyRoot: string
  /** URL path of the legacy site, with leading and trailing slash. */
  legacyBase: string
  /** URL base of the new app, with leading and trailing slash. */
  appBase: string
}

const DATA_ID = 'virtual:nexus-legacy/data'
const I18N_ID = 'virtual:nexus-legacy/i18n-en'
const PLAYER_CSS_ID = 'virtual:nexus-legacy/player-css'

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
}

/** Evaluates a legacy classic script in an isolated context and returns selected globals. */
export function evaluateLegacyScript(file: string, exportExpr: string): unknown {
  const source = fs.readFileSync(file, 'utf8')
  const sandbox: Record<string, unknown> = {}
  sandbox.window = sandbox
  sandbox.globalThis = sandbox
  vm.createContext(sandbox)
  vm.runInContext(`${source}\n;globalThis.__nexusExport = (${exportExpr});`, sandbox, { filename: file })
  // Round-trip through JSON so the result carries no references into the sandbox realm.
  return JSON.parse(JSON.stringify(sandbox.__nexusExport))
}

export function loadLegacyData(legacyRoot: string) {
  return evaluateLegacyScript(
    path.join(legacyRoot, 'nexus/data.js'),
    '{ UNIT_DATABASE: UNIT_DATABASE, NEXUS_USER_CONFIG: window.NEXUS_USER_CONFIG }',
  ) as { UNIT_DATABASE: string[][]; NEXUS_USER_CONFIG: Record<string, unknown> }
}

export function loadLegacyDictionary(legacyRoot: string) {
  return evaluateLegacyScript(path.join(legacyRoot, 'common/i18n-en.js'), 'window.NEXUS_I18N_EN') as {
    text: Record<string, string>
    patterns: [string, string][]
  }
}

/**
 * The stylesheet common/player.js injects as style#nexusGateStyle (its `GATE_CSS` template),
 * read from the source so the new app draws the player chip with the same rules.
 */
export function loadLegacyPlayerCss(legacyRoot: string): string {
  const source = fs.readFileSync(path.join(legacyRoot, 'common/player.js'), 'utf8')
  const match = /const GATE_CSS=`([^`]*)`;/.exec(source)
  if (!match || match[1]!.includes('${')) throw new Error('common/player.js: GATE_CSS not found as a plain template literal')
  return match[1]!
}

/** `window.APP_VERSION` of the legacy index.html (e.g. GH-V6): the default version label of the app. */
export function loadLegacyAppVersion(legacyRoot: string): string {
  const html = fs.readFileSync(path.join(legacyRoot, 'index.html'), 'utf8')
  const match = /window\.APP_VERSION\s*=\s*["']([^"']+)["']/.exec(html)
  if (!match) throw new Error('index.html: window.APP_VERSION not found')
  return match[1]!
}

function withSlashes(base: string): string {
  let out = base.startsWith('/') ? base : `/${base}`
  if (!out.endsWith('/')) out += '/'
  return out
}

/** Resolves `relative` inside `root`, refusing traversal, dot-files and the app package itself. */
function safeLegacyPath(root: string, relative: string): string | null {
  let decoded: string
  try {
    decoded = decodeURIComponent(relative)
  } catch {
    return null
  }
  const segments = decoded.split('/').filter(Boolean)
  if (segments.some((s) => s.startsWith('.') || s === '..')) return null
  if (segments[0] === 'app' || segments[0] === 'node_modules') return null
  const full = path.resolve(root, ...segments)
  if (full !== root && !full.startsWith(root + path.sep)) return null
  return full
}

function sendFile(res: Parameters<Connect.NextHandleFunction>[1], file: string) {
  const type = MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream'
  res.statusCode = 200
  res.setHeader('Content-Type', type)
  res.setHeader('Cache-Control', 'no-cache')
  fs.createReadStream(file).pipe(res)
}

function copyDir(from: string, to: string) {
  fs.mkdirSync(to, { recursive: true })
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue
    const src = path.join(from, entry.name)
    const dst = path.join(to, entry.name)
    if (entry.isDirectory()) copyDir(src, dst)
    else fs.copyFileSync(src, dst)
  }
}

export function nexusLegacy(options: NexusLegacyOptions): Plugin {
  const legacyRoot = path.resolve(options.legacyRoot)
  const legacyBase = withSlashes(options.legacyBase)
  const appBase = withSlashes(options.appBase)
  const dataFile = path.join(legacyRoot, 'nexus/data.js')
  const dictFile = path.join(legacyRoot, 'common/i18n-en.js')
  const playerFile = path.join(legacyRoot, 'common/player.js')
  const brandDir = path.join(legacyRoot, 'asset/brand')

  return {
    name: 'nexus-legacy',

    resolveId(id) {
      if (id === DATA_ID || id === I18N_ID || id === PLAYER_CSS_ID) return `\0${id}`
      return null
    },

    load(id) {
      if (id === `\0${DATA_ID}`) {
        this.addWatchFile(dataFile)
        const data = loadLegacyData(legacyRoot)
        return [
          `export const UNIT_DATABASE = ${JSON.stringify(data.UNIT_DATABASE)};`,
          `export const NEXUS_USER_CONFIG = ${JSON.stringify(data.NEXUS_USER_CONFIG)};`,
        ].join('\n')
      }
      if (id === `\0${I18N_ID}`) {
        this.addWatchFile(dictFile)
        return `export default ${JSON.stringify(loadLegacyDictionary(legacyRoot))};`
      }
      if (id === `\0${PLAYER_CSS_ID}`) {
        this.addWatchFile(playerFile)
        return `export default ${JSON.stringify(loadLegacyPlayerCss(legacyRoot))};`
      }
      return null
    },

    configureServer(server) {
      // Registered before Vite's own middlewares, so paths outside the app base reach us first.
      server.middlewares.use((req, res, next) => {
        const url = req.url ?? '/'
        const pathname = url.split(/[?#]/)[0] ?? '/'

        if (pathname.startsWith(`${appBase}asset/brand/`)) {
          const file = safeLegacyPath(brandDir, pathname.slice(`${appBase}asset/brand/`.length))
          if (file && fs.existsSync(file) && fs.statSync(file).isFile()) return sendFile(res, file)
          return next()
        }

        if (pathname.startsWith(appBase) || !pathname.startsWith(legacyBase)) return next()

        let relative = pathname.slice(legacyBase.length)
        if (relative === '' || relative.endsWith('/')) relative += 'index.html'
        const file = safeLegacyPath(legacyRoot, relative)
        if (!file || !fs.existsSync(file)) {
          res.statusCode = 404
          res.setHeader('Content-Type', 'text/plain; charset=utf-8')
          return res.end(`Not found in legacy site: ${pathname}`)
        }
        if (fs.statSync(file).isDirectory()) {
          res.statusCode = 301
          res.setHeader('Location', `${pathname}/`)
          return res.end()
        }
        return sendFile(res, file)
      })
    },

    writeBundle(outputOptions) {
      if (this.environment?.name !== 'client') return
      const outDir = outputOptions.dir ?? this.environment.config.build.outDir
      copyDir(brandDir, path.join(outDir, 'asset/brand'))
    },
  }
}
