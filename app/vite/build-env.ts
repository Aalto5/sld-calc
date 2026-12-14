/**
 * Build-time settings shared by vite.config.ts and the build scripts.
 *
 *   NEXUS_APP_BASE     URL base of the new app            default /site/next/
 *   NEXUS_LEGACY_BASE  URL base of the legacy static site default /site/
 *   NEXUS_APP_VERSION  version label (header, feedback)   default: the legacy index.html's
 *                      window.APP_VERSION (vite.config.ts, scripts/build.mjs), else V5
 *   NEXUS_BUILD_ID     unique id of this build            default dev
 *   NEXUS_ANDROID_APP  "true" for the Android wrapper     default false
 *
 * The two supported Pages layouts are:
 *   preview  app at /site/next/, legacy at /site/          (default)
 *   cutover  app at /site/,      legacy at /site/legacy/
 */
export interface BuildEnv {
  appBase: string
  legacyBase: string
  appVersion: string
  buildId: string
  androidApp: boolean
}

export const LAYOUTS = {
  preview: { appBase: '/site/next/', legacyBase: '/site/' },
  cutover: { appBase: '/site/', legacyBase: '/site/legacy/' },
} as const

export type Layout = keyof typeof LAYOUTS

function normalizeBase(value: string): string {
  let out = value.trim() || '/'
  if (!out.startsWith('/')) out = `/${out}`
  if (!out.endsWith('/')) out += '/'
  return out
}

export function resolveBuildEnv(source: Record<string, string | undefined>): BuildEnv {
  return {
    appBase: normalizeBase(source.NEXUS_APP_BASE ?? LAYOUTS.preview.appBase),
    legacyBase: normalizeBase(source.NEXUS_LEGACY_BASE ?? LAYOUTS.preview.legacyBase),
    appVersion: (source.NEXUS_APP_VERSION ?? 'V5').trim() || 'V5',
    buildId: (source.NEXUS_BUILD_ID ?? 'dev').trim() || 'dev',
    androidApp: source.NEXUS_ANDROID_APP === 'true',
  }
}
