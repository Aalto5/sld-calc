/**
 * UI texts of the "나의 조합" aside and the materials pop-out: one entry per legacy text node or
 * attribute value (index.html:676–699, nexus/app.js renderCartEssenceSummary, renderCartPanel,
 * setBuildMaterialMode and setupBuildStandaloneWindow). `ko` is the legacy text exactly, edge
 * whitespace included; `en` is what the legacy DOM translator made of it (pinned by
 * messages.test.ts against common/i18n-en.js).
 */
import { defineMessages } from '~/i18n/messages'

export const inspectorMessages = defineMessages({
  // aside.build-inspector[aria-label] and the h2.
  inspectorTitle: { ko: '나의 조합', en: 'My Combinations' },
  // section.build-overview[aria-label].
  overviewLabel: { ko: '정수와 필요 재료', en: 'Essence and Required Materials' },
  essenceTitle: { ko: '정수 합계', en: 'Essence Total' },
  // section#panelCostboard[aria-label] and the summary text.
  materialsTitle: { ko: '필요 재료', en: 'Required Materials' },
  // #buildMaterialModeBtn label: names the view it switches to.
  showAllMaterials: { ko: '전체재료 전환', en: 'Show All Materials' },
  showCoreMaterials: { ko: '핵심재료 전환', en: 'Switch to Core Materials' },
  // section#panelCart[aria-label] and the h3.
  cartTitle: { ko: '선택 유닛', en: 'Selected Units' },
  // #cartHeaderActions bulk buttons.
  pauseAll: { ko: '전체 보류', en: 'Hold All' },
  restoreAllPaused: { ko: '보류 복구', en: 'Restore Held' },
  restoreAllDone: { ko: '완료 복구', en: 'Restore Done' },
  clearAll: { ko: '전체 제거', en: 'Remove All' },
  // #cartTabBar: the text node before the count keeps its trailing space.
  tabActive: { ko: '선택 ', en: 'Selected ' },
  tabPaused: { ko: '보류 ', en: 'On Hold ' },
  tabDone: { ko: '완료 ', en: 'Done ' },
  // Row buttons: aria-label and title.
  pauseRow: { ko: '보류', en: 'On Hold' },
  restoreRow: { ko: '복구', en: 'Restore' },
  removeRow: { ko: '제거', en: 'Remove' },
  // Empty states: message, then the sub line.
  emptyActive: { ko: '선택된 유닛이 없습니다.', en: 'No units selected.' },
  emptyActiveHasPaused: {
    ko: '보류 탭에서 복구하면 다시 계산에 포함됩니다.',
    en: 'Restore them from the On Hold tab to include them in calculations again.',
  },
  emptyActiveSub: { ko: '목표 유닛을 선택하면 여기에 표시됩니다.', en: 'Selected goal units appear here.' },
  emptyPaused: { ko: '보류된 유닛이 없습니다.', en: 'No units on hold.' },
  emptyPausedSub: {
    ko: '선택 탭의 보류 버튼을 누르면 이곳으로 이동됩니다.',
    en: 'Units move here when you press On Hold in the Selected tab.',
  },
  emptyDone: { ko: '완료된 유닛이 없습니다.', en: 'No completed units.' },
  emptyDoneSub: { ko: '목표 완료 시 이곳으로 이동됩니다.', en: 'Goals move here when completed.' },
  // Pop-out: the close button (aria-label and title) and the tooltip it kept from the header
  // button legacy turned into it.
  closeWindow: { ko: '독립 창 닫기', en: 'Close Pop-out Window' },
  windowMenuTooltip: { ko: '독립창 선택', en: 'Pop-out Windows' },
  // Pop-out document.title.
  popoutTitle: { ko: '나의 조합 · 필요 재료 | 개복디 넥서스', en: 'My Combinations · Required Materials | Gaebokdi NEXUS' },
})
