/**
 * UI texts of section#colRightPanel (체크리스트): one entry per legacy text node or attribute
 * value (index.html:701–706, nexus/checklist.js renderChecklist / updateChecklist /
 * completeGroup, nexus/app.js updateBoardHeader, updateEmptyMsg, updateHideCompletedBtn,
 * syncRestoreAllButtons, formatRecipe). `ko` is the legacy text exactly; `en` is what the legacy
 * DOM translator (common/i18n.js with common/i18n-en.js) made of it, pinned by messages.test.ts.
 * `{name}` params take the display text of a unit name (useDataText), numbers stay numbers.
 *
 * Several keys share a text on purpose: legacy wrote each of them as its own node or attribute.
 */
import { defineMessages } from '~/i18n/messages'

export const checklistMessages = defineMessages({
  // section#colRightPanel[aria-label].
  panelLabel: { ko: '체크리스트', en: 'Checklist' },

  // #checklistGlobalActions: 완료 숨기기 (label, then the title per state).
  hideCompleted: { ko: '완료 숨기기', en: 'Hide Completed' },
  hideCompletedOnTitle: { ko: '완료된 재료를 숨기고 있습니다 · 누르면 표시', en: 'Completed materials hidden · Click to show' },
  hideCompletedOffTitle: { ko: '완료된 재료를 표시하고 있습니다 · 누르면 숨김', en: 'Completed materials shown · Click to hide' },
  // #btnRestoreAll: label, state chip and title per phase (idle / pending / done).
  resetAll: { ko: '전체 초기화', en: 'Reset All' },
  resetAllTitle: {
    ko: '전체 선택·보류·완료 내역 초기화 · 2초 내 다시 누르면 취소',
    en: 'Reset all selected, on-hold, and done history · Press again within 2s to cancel',
  },
  resetAllPending: { ko: '초기화 대기', en: 'Reset Pending' },
  resetAllPendingState: { ko: '취소', en: 'Cancel' },
  resetAllPendingTitle: { ko: '2초 후 전체 초기화 · 지금 다시 누르면 취소', en: 'Resetting all in 2s · Press again now to cancel' },
  resetAllDone: { ko: '초기화됨 ✓', en: 'Reset ✓' },
  resetAllDoneState: { ko: '완료', en: 'Done' },
  resetAllDoneTitle: { ko: '전체 내역이 초기화되었습니다', en: 'All history has been reset.' },

  // #checklistTrackingStatus (legacy updateBoardHeader).
  trackingLabel: { ko: '추적 중', en: 'Tracking' },
  trackingHint: { ko: 'Esc 또는 빈 공간 클릭으로 추적 해제', en: 'Press Esc or click empty space to stop tracking' },
  // The close button's aria-label and title.
  trackingClose: { ko: '추적 해제', en: 'Stop Tracking' },

  // #checklist-empty-msg.
  empty: { ko: '유닛도감에서 유닛을 선택하세요', en: 'Select units in the Unit Codex' },

  // Group titles (GROUP_DEFS).
  groupTarget: { ko: '최종 목표', en: 'Final Goals' },
  groupSpecial: { ko: '직속 재료', en: 'Direct Materials' },
  groupUpperHidden: { ko: '히든 재료', en: 'Hidden Materials' },
  groupBasicHidden: { ko: '기본 재료', en: 'Basic Materials' },
  // span.group-complete-label and the restore button's span, per level.
  completeLabel5: { ko: '최종 완료', en: 'Complete Final' },
  completeLabel4: { ko: '직속 완료', en: 'Complete Direct' },
  completeLabel3: { ko: '히든 완료', en: 'Complete Hidden' },
  completeLabel2: { ko: '기본 완료', en: 'Complete Basic' },
  restoreLabel5: { ko: '최종 복구', en: 'Restore Final' },
  restoreLabel4: { ko: '직속 복구', en: 'Restore Direct' },
  restoreLabel3: { ko: '히든 복구', en: 'Restore Hidden' },
  restoreLabel2: { ko: '기본 복구', en: 'Restore Basic' },
  // The 완료 button between its two clicks.
  completePendingLabel: { ko: '완료 확인', en: 'Confirm Complete' },
  completePendingTitle: {
    ko: '한 번 더 누르면 해당 단계와 모든 하위 재료를 일괄 완료합니다 (4초 내)',
    en: 'Press again to complete this stage and all lower materials (within 4s)',
  },
  // 완료 titles: description · status. The bare description is shown after a confirmation ends
  // without an update (legacy clearGroupCompleteConfirmation).
  completeDescription5: {
    ko: '최종 목표와 직속·히든·기본 재료를 일괄 완료합니다. 확인을 위해 두 번 누릅니다.',
    en: 'Completes final goals and Direct·Hidden·Basic materials at once. Press twice to confirm.',
  },
  completeDescription4: {
    ko: '직속·히든·기본 재료를 일괄 완료합니다. 직속 재료를 겸하는 선택 목표도 포함됩니다. 확인을 위해 두 번 누릅니다.',
    en: 'Completes Direct·Hidden·Basic materials at once, including selected goals that double as Direct materials. Press twice to confirm.',
  },
  completeDescription3: {
    ko: '히든·기본 재료를 일괄 완료합니다. 최종·직속 재료는 유지합니다. 확인을 위해 두 번 누릅니다.',
    en: 'Completes Hidden·Basic materials at once. Final and Direct materials are kept. Press twice to confirm.',
  },
  completeDescription2: {
    ko: '기본 재료만 일괄 완료합니다. 상위 조합은 유지합니다. 확인을 위해 두 번 누릅니다.',
    en: 'Completes Basic materials only. Upper combinations are kept. Press twice to confirm.',
  },
  completeTitle5: {
    ko: '최종 목표와 직속·히든·기본 재료를 일괄 완료합니다. 확인을 위해 두 번 누릅니다. · 완료 대상 {n}종',
    en: 'Completes final goals and Direct·Hidden·Basic materials at once. Press twice to confirm. · {n} to complete',
  },
  completeTitle4: {
    ko: '직속·히든·기본 재료를 일괄 완료합니다. 직속 재료를 겸하는 선택 목표도 포함됩니다. 확인을 위해 두 번 누릅니다. · 완료 대상 {n}종',
    en: 'Completes Direct·Hidden·Basic materials at once, including selected goals that double as Direct materials. Press twice to confirm. · {n} to complete',
  },
  completeTitle3: {
    ko: '히든·기본 재료를 일괄 완료합니다. 최종·직속 재료는 유지합니다. 확인을 위해 두 번 누릅니다. · 완료 대상 {n}종',
    en: 'Completes Hidden·Basic materials at once. Final and Direct materials are kept. Press twice to confirm. · {n} to complete',
  },
  completeTitle2: {
    ko: '기본 재료만 일괄 완료합니다. 상위 조합은 유지합니다. 확인을 위해 두 번 누릅니다. · 완료 대상 {n}종',
    en: 'Completes Basic materials only. Upper combinations are kept. Press twice to confirm. · {n} to complete',
  },
  completeTitleNone5: {
    ko: '최종 목표와 직속·히든·기본 재료를 일괄 완료합니다. 확인을 위해 두 번 누릅니다. · 완료할 항목 없음',
    en: 'Completes final goals and Direct·Hidden·Basic materials at once. Press twice to confirm. · Nothing to complete',
  },
  completeTitleNone4: {
    ko: '직속·히든·기본 재료를 일괄 완료합니다. 직속 재료를 겸하는 선택 목표도 포함됩니다. 확인을 위해 두 번 누릅니다. · 완료할 항목 없음',
    en: 'Completes Direct·Hidden·Basic materials at once, including selected goals that double as Direct materials. Press twice to confirm. · Nothing to complete',
  },
  completeTitleNone3: {
    ko: '히든·기본 재료를 일괄 완료합니다. 최종·직속 재료는 유지합니다. 확인을 위해 두 번 누릅니다. · 완료할 항목 없음',
    en: 'Completes Hidden·Basic materials at once. Final and Direct materials are kept. Press twice to confirm. · Nothing to complete',
  },
  completeTitleNone2: {
    ko: '기본 재료만 일괄 완료합니다. 상위 조합은 유지합니다. 확인을 위해 두 번 누릅니다. · 완료할 항목 없음',
    en: 'Completes Basic materials only. Upper combinations are kept. Press twice to confirm. · Nothing to complete',
  },
  restoreTitle5: {
    ko: '완료된 목표를 선택 목록으로 돌리고, 모든 재료의 완료 상태를 초기화합니다. 보류 목록은 유지합니다. · 복구 대상 {n}종',
    en: 'Returns completed goals to the Selected list and resets completion for all materials. The On Hold list is kept. · {n} to restore',
  },
  restoreTitle4: {
    ko: '직속·히든·기본 재료의 완료 상태를 함께 복구합니다. 목표와 보류 목록은 유지합니다. · 복구 대상 {n}종',
    en: 'Reverts completion of Direct·Hidden·Basic materials. Goals and the On Hold list are kept. · {n} to restore',
  },
  restoreTitle3: {
    ko: '히든·기본 재료의 완료 상태를 함께 복구합니다. 목표와 보류 목록은 유지합니다. · 복구 대상 {n}종',
    en: 'Reverts completion of Hidden·Basic materials. Goals and the On Hold list are kept. · {n} to restore',
  },
  restoreTitle2: {
    ko: '기본 재료의 완료 상태만 복구합니다. 목표와 보류 목록은 유지합니다. · 복구 대상 {n}종',
    en: 'Reverts completion of Basic materials only. Goals and the On Hold list are kept. · {n} to restore',
  },
  restoreTitleNone5: {
    ko: '완료된 목표를 선택 목록으로 돌리고, 모든 재료의 완료 상태를 초기화합니다. 보류 목록은 유지합니다. · 복구할 항목 없음',
    en: 'Returns completed goals to the Selected list and resets completion for all materials. The On Hold list is kept. · Nothing to restore',
  },
  restoreTitleNone4: {
    ko: '직속·히든·기본 재료의 완료 상태를 함께 복구합니다. 목표와 보류 목록은 유지합니다. · 복구할 항목 없음',
    en: 'Reverts completion of Direct·Hidden·Basic materials. Goals and the On Hold list are kept. · Nothing to restore',
  },
  restoreTitleNone3: {
    ko: '히든·기본 재료의 완료 상태를 함께 복구합니다. 목표와 보류 목록은 유지합니다. · 복구할 항목 없음',
    en: 'Reverts completion of Hidden·Basic materials. Goals and the On Hold list are kept. · Nothing to restore',
  },
  restoreTitleNone2: {
    ko: '기본 재료의 완료 상태만 복구합니다. 목표와 보류 목록은 유지합니다. · 복구할 항목 없음',
    en: 'Reverts completion of Basic materials only. Goals and the On Hold list are kept. · Nothing to restore',
  },

  // Card: track button and ready badge.
  track: { ko: '조합 추적', en: 'Track Combination' },
  untrack: { ko: '추적 해제', en: 'Stop Tracking' },
  materialReady: { ko: '완료 준비됨', en: 'Ready to Complete' },
  // span.badge-special-cond (after the name, and in recipe rows).
  specialCondition: { ko: '특수조건', en: 'Special Condition' },
  // div.uc-essence-summary[aria-label].
  essenceLabel: { ko: '{name} 정수정보', en: '{name} Essence Info' },
  // div.d-detail-tabs[aria-label] and its two tabs.
  detailTabsLabel: { ko: '{name} 표시 정보', en: '{name} Detail View' },
  usageTab: { ko: '상위조합', en: 'Used In' },
  recipeTab: { ko: '조합법', en: 'Recipe' },
  // span.d-recipe-meta on the 조합법 tab.
  recipeMetaBase: { ko: '{multi}개 기준', en: 'For {multi}' },
  recipeMetaLimit: { ko: '{cap}개 제한', en: 'Limit {cap}' },
  recipeMetaBaseLimit: { ko: '{multi}개 기준 · 최대 {cap}개 제한', en: 'For {multi} · Max {cap}' },
  // Usage tags (button.d-reason-tag[title]) and the tool badge (usage tags and recipe rows).
  usageTagTitle: { ko: '상위조합 추적', en: 'Track Parent Combinations' },
  toolBadge: { ko: '[도구]', en: '[Tool]' },
  // span.recipe-label of the conditions block and of the final-goal recipe block.
  conditionLabel: { ko: '조합 조건', en: 'Recipe' },
  // The final-goal block's span.d-recipe-count.
  recipeCount: { ko: '{multi}개 기준', en: 'For {multi}' },
  // Grade badge of a recipe row whose part is not a unit; the empty recipe.
  unknownGrade: { ko: '재료', en: 'Material' },
  noRecipe: { ko: '정보 없음', en: 'No Info' },
  // Craft row.
  qtyUnit: { ko: '개', en: 'left' },
  batchOne: { ko: '1개', en: '1' },
  batchTen: { ko: '10개', en: '10' },
  complete: { ko: '완료', en: 'Done' },
  completeDone: { ko: '완료됨', en: 'Completed' },
})

export type ChecklistMessageKey = keyof typeof checklistMessages
