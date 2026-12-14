/**
 * User-facing texts of the API layer, as message keys. `ko` is the legacy text verbatim (the
 * source file is noted per group) and `en` is its entry in the legacy dictionary
 * (common/i18n-en.js), so both apps read the same in either language.
 *
 * Errors from this layer carry the key (`ApiError.messageKey`) and the Korean text
 * (`ApiError.message`); apiErrorText() in client.ts renders one in the display language.
 * Texts written by the server (`{ error }` bodies) have no key and are shown as sent.
 */
import { defineMessages } from '~/i18n/messages'

export const apiMessages = defineMessages({
  // Transport (client.ts). build/hall.js:63 shows this for failed fetches; legacy player and
  // feedback code showed the browser's own text ("Failed to fetch") instead.
  serverConnectionFailed: { ko: '서버 연결 실패', en: 'Server connection failed' },
  // New: legacy showed the browser's AbortSignal.timeout text ("signal timed out").
  serverTimeout: { ko: '서버 응답 시간이 초과되었습니다.', en: 'The server took too long to respond.' },
  // common/admin.js:219 fallback for an error without a message.
  serverResponseError: { ko: '서버 응답 오류', en: 'Server response error' },
  // New: a request the caller cancelled (never shown by legacy, which ignored aborted lookups).
  requestCancelled: { ko: '요청이 취소되었습니다.', en: 'The request was cancelled.' },

  // common/player.js
  lookupFailed: { ko: '닉네임 조회에 실패했습니다. 다시 시도해 주세요.', en: 'Nickname lookup failed. Try again.' },
  lookupInvalid: { ko: '핸들 조회 응답이 올바르지 않습니다.', en: 'Invalid handle lookup response.' },
  ownershipMissing: { ko: '기록 소유권을 확인할 수 없습니다.', en: 'Unable to verify record ownership.' },
  ownershipChanged: { ko: '기록 소유권이 변경되었습니다. 다시 조회해 주세요.', en: 'Record ownership has changed. Look it up again.' },
  staleLookup: { ko: '이전 조회 결과입니다. 잠시 후 다시 조회해 주세요.', en: 'This is an outdated lookup result. Try again shortly.' },
  restricted: { ko: '현재 서비스 이용이 제한되었습니다.', en: 'Your access to the service is currently restricted.' },
  checkPlayerStatus: { ko: '플레이어 이용 상태를 확인해 주세요.', en: "Check the player's account status." },
  registerHandle: { ko: '실제 플레이어 핸들을 등록해 주세요.', en: 'Register a real player handle.' },
  playerChanged: { ko: '플레이어 정보가 변경되었습니다. 다시 시도해 주세요.', en: 'Player info has changed. Try again.' },
  enterEmergencyKey: { ko: '비상 인증키를 입력해 주세요.', en: 'Enter the emergency verification key.' },
  authDown: { ko: 'Blizzard API 인증 장애 상태입니다.', en: 'Blizzard API verification is down.' },
  enterHandleDigits: { ko: '핸들 뒷자리 숫자 6~8개를 입력해 주세요.', en: 'Enter the last 6~8 digits of your handle.' },
  // player.js:219 (restoreOwnership); used here when localStorage refuses the lookup.
  saveFailed: { ko: '플레이어 인증 및 소유권을 저장하지 못했습니다.', en: 'Failed to save player verification and ownership.' },
  restrictionDetail: { ko: '제한 사유: {reason}\n만료: {endsAt}', en: 'Restriction reason: {reason}\nExpires: {endsAt}' },
  restrictionNoReason: { ko: '입력 없음', en: 'Not provided' },
  restrictionPermanent: { ko: '영구', en: 'Permanent' },
  // player.js:184, the editor's toast after a successful lookup.
  playerVerified: { ko: '플레이어 {player}님 확인됨', en: 'Player {player} verified' },
  emergencyVerified: { ko: '비상 임시 인증 완료', en: 'Emergency temporary verification complete' },
  playerCheckTitle: { ko: '플레이어 확인', en: 'Player Verification' },

  // common/feedback.js
  feedbackTitle: { ko: '건의하기', en: 'Feedback' },
  feedbackSent: { ko: '건의 사항이 제작자에게 전달되었습니다.', en: 'Your feedback has been sent to the creator.' },
  feedbackFailed: { ko: '건의 전송에 실패했습니다.', en: 'Failed to send feedback.' },
  feedbackSendFailed: { ko: '전송에 실패했습니다.', en: 'Failed to send.' },
  feedbackCheckPlayer: { ko: '플레이어 정보를 다시 확인해 주세요.', en: 'Check your player info again.' },
})

export type ApiMessageKey = keyof typeof apiMessages
