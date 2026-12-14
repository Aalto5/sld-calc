/// <reference types="vite/client" />

/** Version label shown in the header and sent with feedback (e.g. "V5"). */
declare const __APP_VERSION__: string
/** Unique id of this build; the update check reloads when the deployed id differs. */
declare const __BUILD_ID__: string
/** URL base of the legacy static site (e.g. "/site/"), with trailing slash. */
declare const __LEGACY_BASE__: string
/** True in the Android wrapper build (no update polling). */
declare const __ANDROID_APP__: boolean

declare module 'virtual:nexus-legacy/data' {
  /** Rows of nexus/data.js: [name, grade, category, recipe, cost]. */
  export const UNIT_DATABASE: ReadonlyArray<readonly [string, string, string, string, string]>
  /** window.NEXUS_USER_CONFIG from nexus/data.js. */
  export const NEXUS_USER_CONFIG: {
    readonly 도구유닛?: Readonly<Record<string, readonly string[]>>
    readonly 유닛정보?: Readonly<Record<string, readonly string[]>>
    readonly '검색·선택 설정'?: {
      readonly '1회선택'?: readonly string[]
      readonly 검색제외?: readonly string[]
      readonly 최대수량?: Readonly<Record<string, number>>
    }
    readonly 도감표시추가?: readonly string[]
    readonly 정수계산제외?: readonly string[]
    readonly 특수조건?: Readonly<Record<string, string>>
  }
}

declare module 'virtual:nexus-legacy/i18n-en' {
  /** window.NEXUS_I18N_EN from common/i18n-en.js. */
  const dictionary: {
    readonly text: Readonly<Record<string, string>>
    readonly patterns: ReadonlyArray<readonly [string, string]>
  }
  export default dictionary
}

declare module 'virtual:nexus-legacy/player-css' {
  /** GATE_CSS of common/player.js: the rules of the player chip, its popover and the entry gate. */
  const css: string
  export default css
}
