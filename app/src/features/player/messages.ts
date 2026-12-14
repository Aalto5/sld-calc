/**
 * UI texts of the header's player chip and its popover with the player editor (common/player.js
 * mountChip, renderChip, buildPlayerPop and bindProfileEditor), one entry per legacy text node or
 * attribute value. `ko` is the legacy text verbatim; `en` is what the legacy DOM translator
 * (common/i18n.js with common/i18n-en.js) makes of it, checked by messages.test.ts. API texts
 * (toasts, errors) are in apiMessages (~/api/messages).
 */
import { defineMessages } from '~/i18n/messages'

export const playerMessages = defineMessages({
  // Chip (#btnGlobalPlayer): its label when no name is shown, and its aria-label.
  chipTemporary: { ko: '임시 인증', en: 'Temporary verification' },
  chipReauth: { ko: '재인증 필요', en: 'Re-verification required' },
  chipNone: { ko: '플레이어 인증', en: 'Player Verification' },
  chipLabel: { ko: '플레이어 인증: {label}', en: 'Player verification: {label}' },

  // Popover (#nexusPlayerPop)
  popoverTitle: { ko: '플레이어 인증', en: 'Player Verification' },
  pillVerified: { ko: '인증됨', en: 'Verified' },
  pillTemporary: { ko: '임시 인증', en: 'Temporary verification' },
  pillReauth: { ko: '재인증 필요', en: 'Re-verification required' },
  pillNone: { ko: '미인증', en: 'Not verified' },
  ipNote: { ko: '서비스 보호와 부정 이용 방지를 위해 접속 IP를 수집합니다.', en: 'Your IP address is collected to protect the service and prevent abuse.' },

  // Player editor ([data-player-editor-root])
  // The edit button breaks its two words over two lines (white-space:pre-line); the legacy
  // translator collapses the line break.
  editChange: { ko: '인증\n변경', en: 'Change Verification' },
  editReauth: { ko: '재인증', en: 'Re-verify' },
  reauthRequired: { ko: '재인증 필요', en: 'Re-verification required' },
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
  // player.js bindProfileEditor, for a lookup error without a message.
  lookupFailed: { ko: '닉네임 조회에 실패했습니다.', en: 'Nickname lookup failed.' },
})

export type PlayerMessageKey = keyof typeof playerMessages
