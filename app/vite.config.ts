import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import { loadLegacyAppVersion, nexusLegacy } from './vite/nexus-legacy.ts'
import { resolveBuildEnv } from './vite/build-env.ts'

const appDir = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(appDir, '..')
// The version label follows the legacy site's (index.html window.APP_VERSION) unless set.
const env = resolveBuildEnv({ NEXUS_APP_VERSION: loadLegacyAppVersion(repoRoot), ...process.env })

export default defineConfig({
  base: env.appBase,
  // Separate caches let several dev servers run side by side (e.g. parallel e2e runs).
  cacheDir: process.env.NEXUS_VITE_CACHE_DIR ?? 'node_modules/.vite',
  server: {
    port: 3000,
    strictPort: true,
    // The legacy CSS and data files live outside the app package.
    fs: { allow: [repoRoot] },
  },
  preview: { port: 4173 },
  resolve: {
    tsconfigPaths: true,
    alias: { '@legacy': repoRoot },
  },
  define: {
    __APP_VERSION__: JSON.stringify(env.appVersion),
    __BUILD_ID__: JSON.stringify(env.buildId),
    __LEGACY_BASE__: JSON.stringify(env.legacyBase),
    __ANDROID_APP__: JSON.stringify(env.androidApp),
  },
  build: {
    target: ['es2022', 'chrome111', 'safari16', 'firefox115'],
    // The legacy CSS relies on :has(), color-mix(), subgrid and range media queries;
    // a modern CSS target keeps the minifier from rewriting them.
    cssTarget: ['chrome117', 'safari17', 'firefox121'],
  },
  plugins: [
    nexusLegacy({ legacyRoot: repoRoot, legacyBase: env.legacyBase, appBase: env.appBase }),
    tanstackStart({
      spa: { enabled: true },
    }),
    viteReact(),
  ],
})
