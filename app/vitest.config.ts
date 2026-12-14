import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import viteReact from '@vitejs/plugin-react'
import { nexusLegacy } from './vite/nexus-legacy.ts'

const appDir = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(appDir, '..')

// Unit and component tests. TanStack Start's plugin is left out on purpose: tests import
// modules directly and only need the legacy virtual modules and the JSX transform.
export default defineConfig({
  resolve: {
    tsconfigPaths: true,
    alias: { '@legacy': repoRoot },
  },
  define: {
    __APP_VERSION__: JSON.stringify('V5'),
    __BUILD_ID__: JSON.stringify('test'),
    __LEGACY_BASE__: JSON.stringify('/site/'),
    __ANDROID_APP__: 'false',
  },
  plugins: [nexusLegacy({ legacyRoot: repoRoot, legacyBase: '/site/', appBase: '/site/next/' }), viteReact()],
  test: {
    include: ['src/**/*.test.{ts,tsx}', 'tests/unit/**/*.test.{ts,tsx}'],
    environment: 'node',
    restoreMocks: true,
    // The differential tests boot the legacy code in VMs many times; under CPU load from
    // parallel runs they can pass Vitest's 5 s default without being stuck.
    testTimeout: 30_000,
  },
})
