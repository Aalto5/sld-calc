/**
 * UI texts of the feedback dialog (index.html dialog#creatorInfoDialog) and its player editor
 * (common/player.js bindProfileEditor), one entry per legacy text node or attribute value.
 * `ko` is the legacy text verbatim; `en` is what the legacy DOM translator (common/i18n.js with
 * common/i18n-en.js) makes of it, checked by messages.test.ts. API texts (toasts, errors) are
 * in apiMessages (~/api/messages).
 */
import { defineMessages } from '~/i18n/messages'

export const feedbackMessages = defineMessages({
  // Head (index.html §creatorInfoDialog)
  title: { ko: '건의하기', en: 'Feedback' },
  closeLabel: { ko: '건의하기 닫기', en: 'Close Feedback' },

  // Creator card
  creatorLogoAlt: { ko: 'VAERON 로고', en: 'VAERON Logo' },
  creatorOverline: { ko: '제작자', en: 'Creator' },
  creatorDescription: { ko: 'NEXUS 제작 및 관리', en: 'Builds and maintains NEXUS' },
  battleTagOverline: { ko: 'BattleTag', en: 'BattleTag' },
  discordJoin: { ko: 'Discord 참여하기', en: 'Join Discord' },

  // Player editor (#feedbackPlayerEditor)
  playerInfo: { ko: '플레이어 정보', en: 'Player Info' },
  // The edit button breaks its two words over two lines (white-space:pre-line); the legacy
  // translator collapses the line break.
  editChange: { ko: '인증\n변경', en: 'Change Verification' },
  editRestricted: { ko: '이용\n제한', en: 'Restrictions' },
  editReauth: { ko: '재인증', en: 'Re-verify' },
  reauthRequired: { ko: '재인증 필요', en: 'Re-verification required' },
  suffixAuthStatus: { ko: '인증 상태', en: 'Verification Status' },
  suffixHandle: { ko: '고유번호', en: 'ID Number' },
  authTemporary: { ko: '임시 인증', en: 'Temporary verification' },
  authRestored: { ko: 'API 복구', en: 'API restored' },
  authCheckRequired: { ko: '확인 필요', en: 'Check Required' },
  handleLabel: { ko: '핸들 고유번호 뒷자리', en: 'Last digits of handle ID number' },
  emergencyLabel: { ko: '비상 인증키', en: 'Emergency Verification Key' },
  handlePlaceholder: { ko: '핸들 뒷자리를 입력하세요.', en: 'Enter the last digits of your handle.' },
  downPlaceholder: { ko: '인증 서비스 장애', en: 'Verification service outage' },
  emergencyPlaceholder: { ko: '비상 인증키 입력', en: 'Enter emergency verification key' },
  lookup: { ko: '인증', en: 'Verify' },
  lookupBusy: { ko: '인증 중…', en: 'Verifying…' },
  editorCancel: { ko: '취소', en: 'Cancel' },
  guidanceEmergency: {
    ko: 'Blizzard API 장애 · 제작자에게 비상 인증키를 받아 입력해 주세요.',
    en: 'Blizzard API outage · Get an emergency verification key from the creator and enter it.',
  },
  guidanceDown: { ko: 'Blizzard API 장애 · 제작자 안내를 확인해 주세요.', en: "Blizzard API outage · Check the creator's notice." },
  guidanceReverify: { ko: '핸들을 다시 인증해 주세요.', en: 'Verify your handle again.' },
  // player.js:182, for a lookup error without a message.
  lookupFailed: { ko: '닉네임 조회에 실패했습니다.', en: 'Nickname lookup failed.' },

  // Form (#feedbackForm)
  categoryLegend: { ko: '건의 분류', en: 'Feedback Category' },
  categoryUnit: { ko: '유닛조합 관련', en: 'Unit Combinations' },
  categoryUnitHint: { ko: '도감 · 체크리스트', en: 'Codex · Checklist' },
  categoryBuilder: { ko: '빌더 관련', en: 'Builder' },
  categoryBuilderHint: { ko: '계산 · 프리셋', en: 'Calculation · Presets' },
  subjectLabel: { ko: '제목', en: 'Subject' },
  subjectPlaceholder: { ko: '건의 제목 입력', en: 'Enter a subject' },
  contentLabel: { ko: '내용', en: 'Content' },
  // Stays Korean in English: the legacy translator skips <textarea> elements, attributes included.
  contentPlaceholder: { ko: '개선 사항이나 오류 내용을 입력해 주세요.', en: '개선 사항이나 오류 내용을 입력해 주세요.' },
  formCancel: { ko: '취소', en: 'Cancel' },
  send: { ko: '건의 전송', en: 'Send Feedback' },
  sending: { ko: '전송 중…', en: 'Sending…' },
})

export type FeedbackMessageKey = keyof typeof feedbackMessages

/** Entries the legacy DOM translator never translates, with the reason (see messages.test.ts). */
export const UNTRANSLATED_IN_LEGACY: Readonly<Partial<Record<FeedbackMessageKey, string>>> = {
  contentPlaceholder: 'placeholder of a <textarea>, which common/i18n.js skips',
}
