/** Build-time and deployment settings. See vite/build-env.ts for how they are set. */

/** Version label shown in the header and sent with feedback (legacy APP_VERSION). */
export const APP_VERSION: string = __APP_VERSION__
/** Unique id of this build, compared with version.json by the update check. */
export const BUILD_ID: string = __BUILD_ID__
/** URL base of the legacy static site, with trailing slash (e.g. "/site/"). */
export const LEGACY_BASE: string = __LEGACY_BASE__
/** URL base of this app, with trailing slash (e.g. "/site/next/"). */
export const APP_BASE: string = import.meta.env.BASE_URL
/** The Android wrapper build skips the update check. */
export const ANDROID_APP: boolean = __ANDROID_APP__

/** Cloudflare Worker + D1 API shared with the legacy site (common/player.js API_URL). */
export const API_URL = 'https://nexus-hall-api.nexus-db.workers.dev/api/hof'

/** URL inside the legacy site: legacyUrl('index.html?dpsWindow=board'). */
export function legacyUrl(pathAndQuery = ''): string {
  return LEGACY_BASE + pathAndQuery.replace(/^\.?\//, '')
}

/** URL of a file served with this app: appUrl('asset/brand/favicon-32.png'). */
export function appUrl(pathAndQuery = ''): string {
  return APP_BASE + pathAndQuery.replace(/^\.?\//, '')
}
