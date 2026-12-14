/**
 * UI texts of the feedback dialog (index.html dialog#creatorInfoDialog), one entry per legacy
 * text node or attribute value. The player editor's texts moved with it to
 * ~/features/player/messages.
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
