/**
 * UI strings of the shell: header, pop-out menu, boot screens, toasts and the builder host.
 * Each entry is one legacy text node or attribute value (index.html, nexus/app.js); its `en`
 * is what the legacy DOM translator (common/i18n.js + common/i18n-en.js) makes of the Korean
 * text, which messages.test.ts checks against the real dictionary.
 */
import { defineMessages } from '~/i18n/messages'

export const shellMessages = defineMessages({
  /* document */
  documentTitle: { ko: '개복디 넥서스 by VAERON', en: 'Gaebokdi NEXUS by VAERON' },
  brandTitle: { ko: '개복디 넥서스', en: 'Gaebokdi NEXUS' },

  /* header nav (index.html §10) */
  mainNav: { ko: '주요 화면', en: 'Main Views' },
  navUnitboard: { ko: '유닛도감', en: 'Unit Codex' },
  navChecklist: { ko: '체크리스트', en: 'Checklist' },
  navBuilder: { ko: '빌더', en: 'Builder' },

  /* header tools */
  feedback: { ko: '건의하기', en: 'Feedback' },
  preset: { ko: '프리셋', en: 'Preset' },
  /** #btnGlobalPreset aria-label once the builder described its state (build/preset.js:2056). */
  presetWithStatus: { ko: '프리셋 · {title}', en: 'Preset · {title}' },
  windowMenu: { ko: '독립창 선택', en: 'Pop-out Windows' },
  fontSize: { ko: '글자 크기 조절', en: 'Adjust Font Size' },
  fontSizeHeading: { ko: '글자 크기', en: 'Font Size' },
  fontDecrease: { ko: '글씨 축소', en: 'Decrease Font Size' },
  fontIncrease: { ko: '글씨 확대', en: 'Increase Font Size' },
  fontScaleCaption: { ko: '화면 배율', en: 'Display Scale' },

  /* #independentWindowMenu */
  windowMenuHeading: { ko: '독립창 실행', en: 'Open Pop-out Window' },
  windowNexus: { ko: '넥서스 · 필요 재료', en: 'NEXUS · Required Materials' },
  windowBoard: { ko: '빌더 · 분석 보드', en: 'Builder · Analysis Board' },
  windowUtility: { ko: '빌더 · 특성 유틸 관리', en: 'Builder · Trait Utility Manager' },
  windowBoth: { ko: '빌더 · 분석 보드 + 특성 유틸 관리', en: 'Builder · Analysis Board + Trait Utility Manager' },
  windowAll: { ko: '넥서스 + 빌더 전체 실행', en: 'Open All: NEXUS + Builder' },
  popupBlocked: {
    ko: '독립 창이 차단되었습니다. 브라우저의 팝업 허용 설정을 확인해 주세요.',
    en: "The pop-out window was blocked. Check your browser's pop-up settings.",
  },
  popupBlockedCombined: {
    ko: '통합 독립 창이 차단되었습니다. 브라우저의 팝업 허용 설정을 확인해 주세요.',
    en: "The combined pop-out window was blocked. Check your browser's pop-up settings.",
  },
  popupBlockedBuilder: {
    ko: '독립 창이 차단되었습니다. 브라우저의 팝업 허용 설정을 확인해 주세요. 메뉴에서 차단된 창을 다시 실행할 수 있습니다.',
    en: "The pop-out window was blocked. Check your browser's pop-up settings. You can reopen the blocked window from the menu.",
  },

  /* boot screens (index.html §06, §09) */
  bootPreparing: { ko: '준비 중입니다.', en: 'Getting ready.' },
  bootRunError: { ko: '실행 오류 · {code}', en: 'Runtime Error · {code}' },
  bootConnectionError: { ko: '연결 오류 · {code}', en: 'Connection Error · {code}' },
  bootCopy: { ko: '오류 코드 복사', en: 'Copy Error Code' },
  bootCopied: { ko: '복사 완료', en: 'Copied' },
  bootCopyFailed: { ko: '복사 실패', en: 'Copy Failed' },

  /* toasts (script#commonToast) */
  toastOk: { ko: '작업 완료', en: 'Completed' },
  toastWarn: { ko: '확인 필요', en: 'Check Required' },
  toastErr: { ko: '작업 실패', en: 'Failed' },
  toastInfo: { ko: '안내', en: 'Notice' },
  toastClose: { ko: '알림 닫기', en: 'Close Notification' },
  // Default label of a toast's action button (index.html showToast).
  toastAction: { ko: '확인', en: 'Confirm' },
  // The update notice (index.html nexusCheckIndexUpdate): a new build found while in use.
  updateTitle: { ko: '새 버전 {version}', en: 'New Version {version}' },
  updateMessage: { ko: '새로고침하면 바로 적용되며, 다음에 열 때도 자동 적용됩니다.', en: 'Refresh to apply it now. It also applies automatically the next time you open the site.' },
  updateAction: { ko: '새로고침', en: 'Refresh' },

  /* builder host (#buildDirectPane) */
  builderPane: { ko: '개복디 빌더', en: 'Gaebokdi Builder' },
})

export type ShellMessageKey = keyof typeof shellMessages

/**
 * #btnLanguage is outside the translator (data-i18n-skip): it always names the other language
 * (common/i18n.js syncDocumentLanguage).
 */
export const LANGUAGE_BUTTON = {
  ko: { label: 'View in English', code: 'EN', lang: 'en' },
  en: { label: '한국어로 보기', code: 'KO', lang: 'ko' },
} as const

/** Sample values for the placeholders, used by the catalog test. */
export const SHELL_MESSAGE_SAMPLES: Readonly<Partial<Record<ShellMessageKey, Readonly<Record<string, string>>>>> = {
  presetWithStatus: { title: 'Applied' },
  bootRunError: { code: 'E1003' },
  bootConnectionError: { code: 'S1001' },
  updateTitle: { version: 'GH-V7' },
}
