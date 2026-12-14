// Assembles the GitHub Pages artifact from the legacy site (repo root) and the app build.
//
//   node scripts/assemble-pages.mjs [--out dist/pages] [--mount /site/]
//
// The layout and the mount (default: the one the build used) are read from
// dist/client/version.json, written by scripts/build.mjs:
//   preview  legacy at <mount>, app at <mount>next/
//   cutover  app at <mount>, legacy at <mount>legacy/
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = path.resolve(appDir, '..')
const clientDir = path.join(appDir, 'dist/client')

function argValue(name, fallback) {
  const index = process.argv.indexOf(name)
  return index >= 0 ? process.argv[index + 1] : fallback
}

// Files the legacy site needs at runtime. README.md, RELEASE_NOTES.md and asset/readme are
// documentation only, and app/ is source, so none of them are published. sw.js is the service
// worker legacy index.html registers next to itself (page navigations skip the HTTP cache).
const LEGACY_ENTRIES = ['index.html', 'sw.js', 'nexus', 'build', 'common', 'asset/brand', 'asset/jw']
const ROOT_ONLY = ['googlec03dd31e5a5edd69.html']

const outDir = path.resolve(appDir, argValue('--out', 'dist/pages'))
const versionFile = path.join(clientDir, 'version.json')
if (!fs.existsSync(versionFile)) {
  console.error('[pages] dist/client/version.json is missing; run `pnpm build` first.')
  process.exit(1)
}
const info = JSON.parse(fs.readFileSync(versionFile, 'utf8'))
const mount = argValue('--mount', info.mount ?? '/site/')

function underMount(base, label) {
  if (!base.startsWith(mount)) {
    console.error(`[pages] ${label} base ${base} is not under the mount ${mount}`)
    process.exit(1)
  }
  return base.slice(mount.length)
}

const appSubdir = underMount(info.appBase, 'app')
const legacySubdir = underMount(info.legacyBase, 'legacy')
if (appSubdir === legacySubdir) {
  console.error('[pages] the app and the legacy site cannot share a directory')
  process.exit(1)
}

function copy(from, to) {
  const stat = fs.statSync(from)
  if (stat.isDirectory()) {
    fs.mkdirSync(to, { recursive: true })
    for (const entry of fs.readdirSync(from)) {
      if (entry === '.DS_Store') continue
      copy(path.join(from, entry), path.join(to, entry))
    }
  } else {
    fs.mkdirSync(path.dirname(to), { recursive: true })
    fs.copyFileSync(from, to)
  }
}

fs.rmSync(outDir, { recursive: true, force: true })
fs.mkdirSync(outDir, { recursive: true })

for (const entry of LEGACY_ENTRIES) copy(path.join(repoRoot, entry), path.join(outDir, legacySubdir, entry))
for (const entry of ROOT_ONLY) copy(path.join(repoRoot, entry), path.join(outDir, entry))
copy(clientDir, path.join(outDir, appSubdir))

// Pages serves <mount>404.html for every missing path. In the cutover layout that is the app
// shell; in the preview layout the legacy site owns the root, so a small static page is used.
if (appSubdir !== '') {
  fs.rmSync(path.join(outDir, appSubdir, '404.html'), { force: true })
  const appUrl = info.appBase
  fs.writeFileSync(
    path.join(outDir, '404.html'),
    `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>404 · 개복디 넥서스</title>` +
      `<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#000;color:#f0f1f5;font-family:system-ui,sans-serif}a{color:#efd3a4}</style></head>` +
      `<body><main><h1>404</h1><p><a href="${mount}">개복디 넥서스</a> · <a href="${appUrl}">NEXUS (new)</a></p></main></body></html>\n`,
  )
}
fs.writeFileSync(path.join(outDir, '.nojekyll'), '')
console.log(`[pages] ${info.layout} layout assembled in ${path.relative(appDir, outDir)} (app: ${info.appBase}, legacy: ${info.legacyBase})`)
