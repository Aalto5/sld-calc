// Static server that follows GitHub Pages' rules for a project site, for local previews
// and end-to-end tests of the production build:
//   - "<dir>/" serves <dir>/index.html; "<dir>" redirects to "<dir>/"
//   - "/x" serves x.html when there is no file or directory named x
//   - anything else gets <mount>404.html with status 404
//
//   node scripts/serve.mjs [--root dist/pages] [--mount /site/] [--port 4173]
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function argValue(name, fallback) {
  const index = process.argv.indexOf(name)
  return index >= 0 ? process.argv[index + 1] : fallback
}

const root = path.resolve(appDir, argValue('--root', 'dist/pages'))
const mount = argValue('--mount', '/site/')
const port = Number(argValue('--port', '4173'))

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
}

function resolveInside(relative) {
  const full = path.resolve(root, relative)
  return full === root || full.startsWith(root + path.sep) ? full : null
}

function isFile(file) {
  return Boolean(file) && fs.existsSync(file) && fs.statSync(file).isFile()
}

function send(res, status, file) {
  res.writeHead(status, {
    'Content-Type': MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
    'Cache-Control': 'no-cache',
  })
  fs.createReadStream(file).pipe(res)
}

const server = http.createServer((req, res) => {
  const pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://local').pathname)
  if (!pathname.startsWith(mount)) {
    res.writeHead(404, { 'Content-Type': 'text/plain' })
    return res.end('outside the site mount')
  }
  const relative = pathname.slice(mount.length)
  const direct = resolveInside(relative)
  if (direct && (relative === '' || relative.endsWith('/'))) {
    const index = path.join(direct, 'index.html')
    if (isFile(index)) return send(res, 200, index)
  } else if (direct && fs.existsSync(direct)) {
    if (fs.statSync(direct).isDirectory()) {
      res.writeHead(301, { Location: `${pathname}/` })
      return res.end()
    }
    return send(res, 200, direct)
  } else if (direct && !path.extname(relative)) {
    const html = resolveInside(`${relative}.html`)
    if (isFile(html)) return send(res, 200, html)
  }
  const notFound = path.join(root, '404.html')
  if (isFile(notFound)) return send(res, 404, notFound)
  res.writeHead(404, { 'Content-Type': 'text/plain' })
  res.end('not found')
})

server.listen(port, '127.0.0.1', () => {
  console.log(`[serve] ${root} at http://127.0.0.1:${port}${mount}`)
})
