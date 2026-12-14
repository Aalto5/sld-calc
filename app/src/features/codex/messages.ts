/**
 * UI texts of section#panelLeft (유닛도감), one entry per legacy text node or attribute value
 * (index.html §11 and the nexus/app.js renderers). `en` is what the legacy DOM translator
 * (common/i18n.js with common/i18n-en.js) made of the Korean text; messages.test.ts checks
 * every entry against the real dictionary.
 *
 * Placeholders hold data that legacy wrote into the same node:
 * - `{name}`: the unit name, translated as data (useDataText); in `copied` the name as the
 *   card shows it (legacy read it back from the DOM);
 * - `{category}`: the category tab name, translated as data;
 * - `{n}`: a number.
 */
import { defineMessages } from '~/i18n/messages'

export const codexMessages = defineMessages({
  // section#panelLeft
  panelLabel: { ko: '유닛도감', en: 'Unit Codex' },

  // Search box
  searchPlaceholder: { ko: '유닛명 · 땅굴*8', en: 'Unit name · Nydus*8' },
  searchLabel: { ko: '유닛 검색', en: 'Search Units' },
  searchRunTitle: { ko: '검색 실행 (Enter)', en: 'Run Search (Enter)' },
  searchRun: { ko: '실행', en: 'Run' },
  suggestionsLabel: { ko: '유닛 이름 후보', en: 'Unit Name Suggestions' },

  // Tabs
  tabsLabel: { ko: '유닛 분류', en: 'Unit Categories' },
  favorites: { ko: '즐겨찾기', en: 'Favorites' },
  categoryTabSelected: { ko: '{category} · {n}종 선택됨', en: '{category} · {n} selected' },

  // Presets
  presets: { ko: '프리셋', en: 'Preset' },
  presetList: { ko: '프리셋 목록', en: 'Preset List' },
  presetPanelTitle: { ko: '프리셋 선택', en: 'Select Preset' },

  // List heading
  unitsCount: { ko: '{n} UNITS', en: '{n} UNITS' },
  selectAll: { ko: '전체 선택', en: 'Select All' },
  deselectAll: { ko: '전체 선택 해제', en: 'Deselect All' },
  resetSelection: { ko: '선택 초기화', en: 'Reset Selection' },
  resetSelectionTitle: {
    ko: '현재 선택만 해제합니다. 보류·완료 내역과 재료 진행도는 유지합니다.',
    en: 'Clears only the current selection. On-hold/done history and material progress are kept.',
  },

  // Panels
  favoritesEmptyTitle: { ko: '자주 쓰는 유닛을 모아두세요', en: 'Collect the units you use most' },
  favoritesEmptyLine1: { ko: '카드의 별을 누르면 여기에 모입니다.', en: 'Tap the star on a card to collect it here.' },
  favoritesEmptyLine2: { ko: '원래 도감의 위치와 선택 상태는 그대로 유지됩니다.', en: 'Its original Codex position and selection state stay unchanged.' },
  favoritesEmptyBrowse: { ko: '유닛도감 둘러보기', en: 'Browse Unit Codex' },
  categoryEmpty: { ko: '표시할 유닛이 없습니다.', en: 'No units to show.' },

  // Unit card
  cardGoal: { ko: '{name} · 목표 선택', en: '{name} · Select Goal' },
  cardSelected: { ko: '{name} · 선택됨', en: '{name} · Selected' },
  favoriteAdd: { ko: '{name} 즐겨찾기 추가', en: '{name}: Add Favorite' },
  favoriteRemove: { ko: '{name} 즐겨찾기 해제', en: '{name}: Remove Favorite' },
  favoriteAddTooltip: { ko: '즐겨찾기 추가', en: 'Add Favorite' },
  favoriteRemoveTooltip: { ko: '즐겨찾기 해제', en: 'Remove Favorite' },
  copyLabel: { ko: '{name} 정보 복사', en: 'Copy {name} Info' },
  copyTooltip: { ko: '유닛 정보 복사', en: 'Copy Unit Info' },
  restrictedBadge: { ko: '선택제한', en: 'Restricted' },
  essenceLabel: { ko: '{name} 정수정보', en: '{name} Essence Info' },
  recipeLabel: { ko: '조합 조건', en: 'Recipe' },
  recipeEmpty: { ko: '정보 없음', en: 'No Info' },
  toolBadge: { ko: '[도구]', en: '[Tool]' },
  specialCondition: { ko: '특수조건', en: 'Special Condition' },
  statusGoal: { ko: '목표 선택', en: 'Select Goal' },
  statusSelected: { ko: '선택됨', en: 'Selected' },
  statusRestricted: { ko: '선택 제한', en: 'Restricted' },
  stepperDecrease: { ko: '{name} 감소', en: 'Decrease {name}' },
  stepperIncrease: { ko: '{name} 추가', en: 'Add {name}' },
  limitOneTime: { ko: '최대 1개', en: 'Max 1' },
  limitRestricted: { ko: '직접 선택 제한', en: 'No Direct Selection' },

  // Toasts of 유닛 정보 복사 (legacy showToast; the shell adds the default title)
  copied: { ko: '{name} 정보 복사됨 ✓', en: '{name} info copied ✓' },
  copyFailed: {
    ko: '복사하지 못했습니다. 브라우저의 클립보드 권한을 확인해주세요.',
    en: "Couldn't copy. Check your browser's clipboard permission.",
  },
})

export type CodexMessageKey = keyof typeof codexMessages
