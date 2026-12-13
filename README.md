<p align="center">
  <img src="./asset/brand/logo-horizontal-1600.png" alt="NEXUS 공식 로고" width="680">
</p>

<h1 align="center">NEXUS</h1>
<p align="center"><strong>개복디 넥서스 · 유닛도감 / 체크리스트 / 빌더 / 명예의 전당</strong></p>
<p align="center"><sub>by VAERON · 버전 V3</sub></p>
<p align="center"><a href="https://nxsweb.github.io/site/"><strong>웹사이트 바로가기</strong></a> · <a href="./RELEASE_NOTES.md">릴리즈노트</a></p>

---

## 프로젝트 소개

**NEXUS**는 개복디의 유닛 정보 탐색, 조합 진행 관리, 특성 투자 및 전투 수치 분석을 한곳에서 제공하는 통합 웹 도구입니다. 유닛도감·체크리스트·빌더를 하나의 화면에서 전환하고, PC·태블릿 빌더의 명예의 전당에서 계산 기록을 공개·조회할 수 있습니다. 일반 탐색·계산은 별도 로그인 없이 사용할 수 있으며, 프리셋 저장·적용·업데이트·백업·가져오기 및 기록 등록·건의 전송에는 플레이어 인증이 필요합니다.

| 구성 | 핵심 기능 |
| --- | --- |
| **넥서스** | 유닛도감, 검색·즐겨찾기, 나의 조합, 필요 재료, 체크리스트 |
| **빌더** | 전투 조건, 룬·버프, 승단 점수, 특성 투자, 최적화, DPS 분석, 쥬얼, 프리셋 |
| **명예의 전당** | 공개 기록, 그룹·상세 검색, 내 기록, 저장 프리셋 기반 등록·통계 비교 |
| **공통** | 독립창, 반응형 화면, 로컬 데이터 저장, 프리셋·소유권 백업 |

이미지를 클릭하면 원본 크기로 볼 수 있습니다. 기존 예시 이미지는 이전 버전 화면으로 현재 UI와 다를 수 있습니다. 명예의 전당 이미지는 예시 기록이며 실제 클리어 인증이 아닙니다.

## 넥서스

### 유닛도감 및 나의 조합

![넥서스 유닛도감 및 선택 유닛과 필요 재료가 표시된 전체 실행 화면](./asset/readme/nexus-overview.webp)

종족별(테바·테메·토바·토메·저그·중립·혼종) 유닛 목록에서 조합 조건, 정수 소모량 및 유닛 정보를 확인합니다. 목표 유닛을 선택하면 나의 조합과 필요 재료에 반영됩니다. 검색, 즐겨찾기, 유닛 정보 복사를 지원합니다.

<table>
  <tr><th>유닛 카드</th><th>나의 조합 · 필요 재료</th></tr>
  <tr>
    <td align="center" valign="top"><a href="./asset/readme/unit-encyclopedia.webp"><img src="./asset/readme/unit-encyclopedia.webp" width="100%" alt="비밀 작전 노바 유닛 카드와 조합 조건"></a></td>
    <td align="center" valign="top"><a href="./asset/readme/material-board.webp"><img src="./asset/readme/material-board.webp" width="100%" alt="선택 유닛의 정수 합계와 필요 재료"></a></td>
  </tr>
</table>

### 체크리스트

![선택 유닛과 재료 진행 상태를 관리하는 체크리스트 실행 화면](./asset/readme/checklist.webp)

목표 유닛의 조합 재료를 확인하고 진행 상태를 체크합니다. 선택·보류·완료 상태를 관리하여 조합 목표를 이어서 진행할 수 있습니다.

## 빌더

### 전체 실행 화면

![기본 설정, 특성 유틸 관리 및 분석 보드가 표시된 빌더 전체 실행 화면](./asset/readme/builder-overview.webp)

기본 설정, 특성 유틸 관리, 분석 보드를 통해 보유 재화와 전투 조건을 설정하고 투자 결과 및 DPS를 확인합니다. PC에서는 주요 영역을 함께 보고 좁은 화면에서는 탭으로 전환합니다.

### 기본 설정 · 룬과 버프

<table>
  <tr><th>기본 정보</th><th>룬과 버프</th></tr>
  <tr>
    <td align="center" valign="top"><a href="./asset/readme/basic-info.webp"><img src="./asset/readme/basic-info.webp" width="100%" alt="보유 재화 및 목표 전투 설정"></a></td>
    <td align="center" valign="top"><a href="./asset/readme/rune-buff.webp"><img src="./asset/readme/rune-buff.webp" width="100%" alt="룬 옵션, 인첸트, 에디셔널, 월별 룬과 선택 버프 설정"></a></td>
  </tr>
</table>

- SP·XP·BXP·RP 및 심연의혼 등 보유 재화와 사용량·잔여량을 확인합니다.
- 개인전·협동전, 난이도, 고행, 라운드, 도전의 탑·행성탐사 등 목표 조건을 설정합니다.
- 명예 모드는 개인전 Practice~The Final의 14개 난이도에서만 사용할 수 있습니다. Hall Of Fame·Abyss road·Deep Abyss·협동전·도전의 탑·행성탐사는 OFF로 고정됩니다. ON 전환 시 `B · 0 고행`으로 시작하며 `B · 0 고행`, `A · 10 고행`, `S · 17 고행`, `X · 19 고행`, `XD · 20 고행` 중 난이도에서 허용되는 단계만 선택합니다. OFF 상태는 기존 고행 범위를 사용합니다.
- 기본 정보와 분석 보드는 `개인전 (일반)` 또는 `개인전 (명예)`로 표시합니다. 명예 모드는 프리셋 저장·복원·백업에 포함됩니다. 명예 설정이 없거나 지원하지 않는 조건은 OFF로 처리됩니다.
- 룬 스텟, 인첸트 레벨, 월별 룬, 나눔 유저 및 강화 효과를 선택하고 유닛·꽃 버프를 반영합니다.

<details>
<summary><strong>에디셔널 설정 화면 보기</strong></summary>

![메인룬 연동 및 에디셔널 룬 설정 모달](./asset/readme/additional-rune.webp)

메인룬 연동값과 각 에디셔널 룬의 설정 및 계산 결과를 확인합니다. 모바일은 한 슬롯씩 10페이지, 태블릿은 두 슬롯씩 5페이지로 좌우 스와이프하거나 이동 버튼을 사용할 수 있습니다.

</details>

### 더제로 전당

<table>
  <tr><th>승단 설정</th><th>승단 정보</th></tr>
  <tr>
    <td align="center" valign="top"><a href="./asset/readme/the-zero.webp"><img src="./asset/readme/the-zero.webp" width="100%" alt="더제로 현재 및 목표 승단 점수"></a></td>
    <td align="center" valign="top"><a href="./asset/readme/rank-info.webp"><img src="./asset/readme/rank-info.webp" width="100%" alt="승단 혜택 및 고행과 도전의 탑 점수 기준"></a></td>
  </tr>
</table>

난이도별 일반·명예 고행 및 도전의 탑 현재값과 목표값을 설정합니다. 현재 점수, 목표 추가 점수, 목표 승단 결과를 확인하며 승단 정보 탭에서 혜택과 점수 기준을 조회할 수 있습니다.

### 특성 투자 및 최적화

<table>
  <tr><th>특성 유틸 목록</th><th>제한 최적화</th></tr>
  <tr>
    <td align="center" valign="top"><a href="./asset/readme/traits.webp"><img src="./asset/readme/traits.webp" width="100%" alt="루키부터 심연특성까지 투자량과 마스터 상태"></a></td>
    <td align="center" valign="top"><a href="./asset/readme/optimization.webp"><img src="./asset/readme/optimization.webp" width="100%" alt="투자 제한, 특성 최적화와 유틸 마스터"></a></td>
  </tr>
</table>

보유 재화 범위에서 구간별 특성 투자량과 마스터 상태를 관리합니다. 공격속도·크리 확률 등의 제한 조건을 설정하고, 루키부터 선택한 종료 구간까지 특성 최적화 및 유틸 마스터를 실행할 수 있습니다. **최적화 안내**에서 모드 비교 및 자동 투자 제외 조건을 확인합니다.

<details>
<summary><strong>개별 특성 투자 화면 보기</strong></summary>

<p align="center"><a href="./asset/readme/trait-investment.webp"><img src="./asset/readme/trait-investment.webp" alt="루키 구간의 개별 특성 투자 조작부" width="560"></a></p>

구간을 펼쳐 개별 투자량을 입력하거나 증감·최대값·마스터 조작부를 사용할 수 있습니다.

</details>

### 버스 기사 · 성소 스킬

<p align="center"><a href="./asset/readme/bus-sanctuary.webp"><img src="./asset/readme/bus-sanctuary.webp" alt="협동전 2인·3인 버스 기준 계산과 성소 스킬 피해량" width="560"></a></p>

협동전 2인·3인 버스 기사 단계별 수치와 성소 스킬 피해량을 계산합니다. 더블스페, 모드, 라운드를 설정하여 마법공격력과 데미지 감소율 및 스킬별 결과를 확인할 수 있습니다.

### 분석 보드 · 유닛 편성

<table>
  <tr><th>스펙 보드</th><th>유닛 보드</th></tr>
  <tr>
    <td align="center" valign="top"><a href="./asset/readme/spec-board.webp"><img src="./asset/readme/spec-board.webp" width="100%" alt="스펙 DPS와 표기·실기 스텟 비교"></a></td>
    <td align="center" valign="top"><a href="./asset/readme/unit-board.webp"><img src="./asset/readme/unit-board.webp" width="100%" alt="유닛 DPS, 클리어 기대값과 편성 슬롯"></a></td>
  </tr>
</table>

- 스펙 DPS, 표기·실기 스텟, 유닛 DPS, 클리어 기준·기대값·달성률을 확인합니다.
- **설정 정보** 탭에서 유닛 편성 및 성소 타이밍의 확정 정보표를 확인합니다.
- 유닛 편성 및 성소 타이밍에서 각각 최대 10개 슬롯을 관리합니다. 슬롯 본문을 눌러 상세 설정을 열고 **설정 완료**로 확정합니다. 취소하면 미확정 입력은 저장되지 않습니다.
- 유닛 상세 설정에서 종족별로 유닛을 검색합니다. 종족만 변경하면 기존 선택과 설정값은 유지됩니다. 행성탐사는 한국시간 기준 현재 월의 행성(코랄·아이어·제루스)이 자동 선택되며 해당 행성에서 사용 가능한 유닛만 표시합니다.
- 유닛 카드의 슬롯 확장 ON 버튼으로 추가 유닛 정보를 펼치거나 접습니다.

<details>
<summary><strong>성소 타이밍 화면 보기</strong></summary>

<p align="center"><a href="./asset/readme/sanctuary-timing.webp"><img src="./asset/readme/sanctuary-timing.webp" alt="성소 라운드 구간과 스킬별 사용 횟수" width="560"></a></p>

시작·종료 구간과 성소 스킬별 사용 횟수를 기록합니다. **사용 방법**에서 안내를 확인하며, 슬롯 카드의 X 버튼으로 개별 슬롯을 삭제합니다.

</details>

### 쥬얼 설정 · DPS표

<table>
  <tr><th>쥬얼 목록</th><th>쥬얼 상세 설정</th></tr>
  <tr>
    <td align="center" valign="top"><a href="./asset/readme/jewel-settings.webp"><img src="./asset/readme/jewel-settings.webp" width="100%" alt="쥬얼 설정 목록"></a></td>
    <td align="center" valign="top"><a href="./asset/readme/jewel-detail.webp"><img src="./asset/readme/jewel-detail.webp" width="100%" alt="쥬얼 전설·신화 능력과 최종 옵션"></a></td>
  </tr>
</table>

쥬얼 수치 및 신화 여부를 설정하고 최종 옵션을 확인합니다. 수치 입력에 따라 활성화·비활성화 목록이 분류되며, 미입력 상태에서는 신화 여부만 Y로 선택해도 비활성화 상태를 유지합니다.

분석 보드 헤더의 **DPS표**에서 개인전·협동전·층수 조건별 DPS 비교값을 확인합니다.

![DPS 비교표 실행 화면](./asset/readme/dps-table.webp)

### 프리셋 관리

<p align="center"><a href="./asset/readme/preset-manager.webp"><img src="./asset/readme/preset-manager.webp" alt="프리셋 저장·적용 및 관리 버튼" width="420"></a></p>

글로벌 헤더 우측의 **프리셋** 버튼으로 설정을 관리합니다. 저장·적용·되돌리기와 가져오기·업데이트·백업을 지원합니다. 공개 기록 등록은 명예의 전당에서 실행합니다.

| 기능 | 사용 방법 |
| --- | --- |
| 저장·적용 | 이름을 입력해 저장하고 목록에서 선택하여 적용 |
| 업데이트·되돌리기 | 변경사항을 저장된 설정에 반영하거나 이전 설정 복원 |
| 가져오기·백업 | 프리셋·공통 설정과 내 기록 소유권을 `.txt` 백업 파일로 보관·복원 |
| 초기화 | 관리창 하단 초기화 버튼에서 확인 후 실행 (내 기록 소유권은 유지) |
| 건의하기 | 관리창의 건의하기 버튼에서 실행 |

<details>
<summary><strong>프리셋 상태 표시 및 백업·최신화 안내</strong></summary>

<p align="center"><a href="./asset/readme/preset-backup.webp"><img src="./asset/readme/preset-backup.webp" alt="프리셋 최신화 검토 및 백업 파일 설정" width="600"></a></p>

- 관리창의 상태 표시로 프리셋 적용 여부, 변경사항 및 최신화 필요 여부를 확인합니다. 미적용 상태로 빌더에 진입하면 관리창이 자동으로 열립니다(독립창 제외).
- 정상 파일은 동일 인증·소유권·핸들을 서버에서 재검증한 후 즉시 가져오고 적용합니다. 구형 파일이나 공통 설정 충돌처럼 검토가 필요한 경우 최신화 검토 화면을 표시합니다.
- 검토 화면에서는 공통 설정과 프리셋별 설정의 기존값 및 변경값을 확인할 수 있습니다. 백업 파일 생성·기존 데이터 교체 안내 및 파일명을 확인한 후 실행합니다.
- 구형 백업은 최신화 검토를 거쳐 가져올 수 있습니다. 프리셋 관리 버전은 웹 버전과 별도로 유지됩니다.
- 전체 백업에 내 기록 소유권이 포함될 수 있습니다. 소유권 정보가 없는 구형 파일을 가져와도 현재 소유권은 유지되며, 다른 소유권을 가져올 때는 확인 후 교체합니다. 잘못된 소유권 데이터는 가져오지 않습니다.
- **소유권이 포함된 백업 파일은 타인에게 공유하거나 공개 저장소에 올리지 마세요.** 서버 인증 증명은 백업 대상이 아닙니다. 프리셋이 1개 이상 저장되어 있어야 백업할 수 있습니다.

</details>

## 독립창 및 반응형 지원

PC 상단의 독립창 메뉴에서 넥서스 필요 재료, 빌더 분석 보드, 특성 유틸 관리, 두 빌더 영역 또는 넥서스와 빌더 전체를 별도 실행할 수 있습니다. PC 공통 헤더의 글자 크기 조절과 태블릿·모바일 반응형 레이아웃도 지원합니다.

<table>
  <tr><th>독립창 · 특성 유틸 및 분석 보드</th><th>태블릿</th><th>모바일</th></tr>
  <tr>
    <td align="center" valign="top"><a href="./asset/readme/independent-window.webp"><img src="./asset/readme/independent-window.webp" width="100%" alt="빌더 특성 유틸 및 분석 보드 독립창 실행 화면"></a></td>
    <td align="center" valign="top"><a href="./asset/readme/tablet.webp"><img src="./asset/readme/tablet.webp" width="100%" alt="1024×768 태블릿 기본 설정 화면"></a></td>
    <td align="center" valign="top"><a href="./asset/readme/mobile.webp"><img src="./asset/readme/mobile.webp" width="100%" alt="390×844 모바일 기본 설정 화면"></a></td>
  </tr>
</table>

### 화면 복원 및 데이터 보관

| 종료 전 사용 화면 | 다음 접속 시 시작 화면 |
| --- | --- |
| 유닛도감 | 유닛도감 |
| 체크리스트 | 유닛도감 |
| 빌더 | 빌더 |

사용자 설정, 즐겨찾기, 프리셋 및 내 기록 소유권은 현재 브라우저의 `localStorage`에 보관됩니다. 다른 기기 또는 변경된 도메인으로 자동 동기화되지 않으며, 시크릿 모드 종료 또는 브라우저 데이터 삭제 시 저장 내용이 사라질 수 있습니다. 프리셋·공통 설정·내 기록 소유권은 전체 백업 기능으로 별도 보관할 수 있습니다. 넥서스의 즐겨찾기·체크리스트는 이 백업 대상이 아닙니다.

## 명예의 전당

PC·태블릿 빌더 상단의 **명예의 전당** 버튼에서 공개 기록을 탐색하고 저장 프리셋의 계산 결과를 등록합니다. GH와 CW는 동일한 Cloudflare Worker API와 D1을 사용하므로 공개 기록은 두 사이트에서 조회할 수 있습니다. 모바일(짧은 변 600px 이하)에서는 명예의 전당 버튼이 표시되지 않습니다.

### 전체 기록 · 그룹 및 상세 검색

![전체 기록과 등급별 기록 카드](./asset/readme/hall-overview.webp)

| 분류 | 검색 범위 |
| --- | --- |
| 전체 기록 | 모든 공개 기록 |
| 개인전 | 일반·명예 |
| 협동전 | 3인 기록 |
| 도전의 탑 | 층수 기록 |
| 행성탐사 | 코랄·아이어·제루스 |
| 내 기록 | 현재 브라우저에 저장된 소유권으로 등록한 기록 |

![게임 모드 및 전투 조건별 상세 검색](./asset/readme/hall-search.webp)

그룹 검색의 개인전 일반·협동전은 전체/일반/유물 전투 모드로 좁힐 수 있습니다. 플레이어명 검색을 지원하며, 우측 상세 검색에서 게임 모드·명예 모드·스피드 모드·전투 모드·난이도·고행 단계·라운드 또는 층수를 지정합니다. 라운드는 1~300, 도전의 탑은 1~90층, 행성탐사는 1~100층으로 자동 보정하며 빈 입력은 전체를 검색합니다. 클래식/이터널은 난이도로 자동 분류됩니다. 목록에서 카드의 모드·난이도·DPS·달성률·플레이어명을 확인합니다. 카드 상단 라벨은 일반·명예·협동 모드와 협동 인원을 표시합니다. 전투 기록 엠블렘은 등급과 라운드를 표시하며, 어비스·딥어비스는 전용 심연 엠블렘과 `ABYSS`·`D.ABYSS` 표기를 사용하며, 어비스는 고행이 적용된 경우 Ex 등급도 함께 표시합니다. 도전의 탑·행성탐사 엠블렘은 층수를 표시합니다. 카드 선택으로 상세 기록을 엽니다. 추가 기록이 있으면 더 보기로 조회합니다. 새로고침 버튼은 현재 검색·분류를 유지하며 첫 페이지를 다시 조회합니다.

### 상세 기록

![기록 카드와 클리어 수치·룬 정보·빌드 설정의 상세 조회](./asset/readme/hall-detail.webp)

클리어 기록을 기준으로 통합된 상세 패널에서 DPS, 클리어 기준·기대값·달성률, 룬·재화·효과·버프, 유닛 편성 및 성소 정보를 확인합니다. 상단의 기록 목록 또는 기록 통계 버튼으로 이전 화면에 복귀합니다.

### 기록 업로드

![플레이어명·저장 프리셋 선택 및 기록 미리보기](./asset/readme/hall-upload.webp)

1. 빌더에서 필요한 조건과 유닛 보드를 설정한 프리셋을 저장합니다.
2. 명예의 전당의 **기록 등록**에서 플레이어 인증을 확인하고 저장 프리셋을 선택합니다.
3. 독립 계산 결과를 미리 확인한 후 기록을 업로드합니다. 현재 빌더 입력값·계산 결과·저장 상태는 미리보기 때문에 변경되지 않습니다. 상단의 기록 목록 버튼으로 이전 조회 화면에 복귀할 수 있으며, 등록에 성공하면 검색 조건을 초기화하고 전체 기록 목록을 새로 조회합니다.

업로드하면 플레이어명과 기록이 공개됩니다. 업로드된 기록은 **프리셋 계산 기반이며 실제 클리어 인증이 아닙니다.** 협동전은 3인 프리셋만 등록할 수 있으며, 중복 기록 또는 계산할 수 없는 프리셋은 등록이 제한됩니다. 내 기록에서 삭제 요청 또는 취소를 할 수 있으며, 제작자가 Discord에서 승인 또는 반려합니다. 승인 전에는 공개 기록과 통계가 유지됩니다.

### 기록 통계

![기록 통계의 분포 그래프와 요약](./asset/readme/hall-stats.webp)

명예의 전당의 **기록 통계**에서 동일한 게임 조건의 공개 기록을 분석합니다. 저장된 프리셋을 선택하면 실제 계산 조건으로 자동 조회하고, 선택하지 않으면 조건과 분석 기준을 직접 설정한 뒤 통계 조회를 실행합니다. 프리셋 선택을 해제하면 현재 조건을 직접 수정할 수 있습니다.

| 분석 항목 | 설명 |
| --- | --- |
| 분석 기준 | 일반 전투: 스펙 DPS·달성률 / 유물 전투: 유물 DPS·달성률 |
| 통계 요약 | 표본 수, 최저·최고·평균·중앙값, 사분위수, 표준편차 |
| 분포 | 히스토그램과 계단형 누적 분포, 최대 96개 대표 포인트 |
| 추천 기록 | 선택한 지표의 최저 수치 TOP 3 및 분석 기록 24개 단위 탐색 |
| 프리셋 비교 | 현재 프리셋 수치를 분포와 비교하며 정확한 위치를 알 수 없으면 범위로 표시 |

그래프에 마우스를 올려 구간·기록 정보를 확인하고 구간 또는 기록을 선택하여 확대하거나 상세 기록을 조회합니다. 상세 기록에서 기록 통계로 돌아오면 분석 조건과 확대·스크롤 상태가 유지됩니다. 상단의 **기록 목록** 버튼으로 기존 기록 검색 조건과 목록을 복원합니다.

통계는 등록된 보고서의 표기 수치에 기반하며 달성률 100% 미만 기록도 포함합니다. 누락된 DPS는 0으로 취급하지 않습니다. 미등록 프리셋도 비교할 수 있으며 비교용 보고서나 프리셋명·수치를 서버에 등록하거나 전송하지 않습니다. 추천 기록은 실제 클리어 보장이나 인증을 의미하지 않습니다.

### 내 기록 · 소유권 보관

![현재 소유권으로 등록된 내 기록 조회](./asset/readme/hall-my-records.webp)

최초 등록 요청 시 생성한 브라우저 소유권 토큰으로 내 기록을 식별합니다. 플레이어명이나 기기가 같아도 소유권 토큰이 다르면 같은 내 기록으로 조회되지 않습니다. 공개 기록은 D1에 저장되지만 원본 토큰은 브라우저에 보관됩니다.

| 상황 | 사용 방법 |
| --- | --- |
| 기존 브라우저 | 기존 소유권으로 내 기록 조회 |
| 기기·브라우저 변경 또는 GH ↔ CW 이동 | 기존 사이트에서 프리셋 관리 → 백업, 새 사이트에서 가져오기 |
| 관리 버전 3 이하 백업 | 최신화 후 가져오기·백업 (소유권 없는 파일은 현재 소유권 유지) |
| 서로 다른 소유권이 존재 | 기존 소유권을 먼저 백업한 뒤 커스텀 확인 창에서 교체 여부 결정 |
| 브라우저 데이터 삭제 | 기존 소유권이 포함된 백업을 가져와 복원 |

전체 백업은 유효한 소유권 토큰과 플레이어명을 포함합니다. D1 기록 자체의 복사나 실시간 동기화가 아니라 기존 기록을 조회할 수 있는 소유권 복원입니다. 소유권 없는 과거 백업만으로는 잃어버린 토큰을 복구할 수 없습니다. 백업 파일을 안전하게 보관해야 하며 다른 소유권으로 교체해도 이전 공개 기록이 서버에서 삭제되지는 않습니다.

### 플레이어 인증 및 건의하기

Blizzard 공개 프로필로 핸들과 닉네임을 확인합니다. 이는 Battle.net 계정 실소유권 증명이 아니며, 기록 소유권은 기존 토큰으로 보호합니다. 장애 판정 시 제작자에게 비상키를 받아 임시 인증할 수 있으며 복구 후 재인증이 필요합니다. 건의하기는 인증 후 분류·제목·내용을 입력해 Discord로 전송합니다.

### 제작자 관리 콘솔

PC 빌더의 **프리셋 관리 → ADMIN**에서 관리자 인증 후 대시보드, 알림 센터, 운영 관리(기록 관리·삭제 관리·건의사항), 이용 제한, 시스템 점검을 이용할 수 있습니다. 태블릿·모바일의 프리셋 관리에서는 ADMIN 진입 버튼을 표시하지 않으며 관리 앱을 사용합니다. 태블릿에는 명예의 전당·건의하기, 모바일에는 건의하기를 표시합니다.

알림 센터는 조회·읽음 관리 전용이며, 분류 Select에서 전체 알림·유형별 알림·이용 제한·시스템 상태·삭제 요청 상태를 조회합니다. 운영 관리 및 이용 제한은 현재 내역과 처리 이력을 전환합니다. 서버 페이지네이션, 검색·분류·정렬, 인접 페이지 메모리 캐시를 지원합니다. 처리 이력의 개별·전체 삭제는 현재 운영 기록, 승인 대기 요청, 접수 건의 및 활성 제한을 변경하지 않습니다. 웹과 앱 및 Discord는 공통 관리자 API를 사용합니다.

웹 관리자 인증은 메모리에만 유지하며 새로고침, 콘솔 닫기, 페이지 이탈 및 10분 미사용 시 종료됩니다. 서버 토큰의 유효기간은 기존 24시간이며 웹 인증 종료가 서버 토큰의 즉시 폐기를 의미하지는 않습니다. 백그라운드 알림과 앱 자동 로그인·설정은 기존 앱에서 담당합니다.

## 기술 및 파일 구성

- **프런트엔드:** HTML, CSS, JavaScript
- **호스팅:** GitHub Pages에 배포 가능한 정적 사이트 (명예의 전당은 CW와 공용 Cloudflare Worker API 및 D1 사용)
- **통합 실행:** `index.html` 단일 진입점, 기능별 JS·CSS 관리
- **명예의 전당:** 저장 프리셋 독립 계산, 기록 카드·검색·등록·통계는 `build/hall.js`, 전용 스타일은 `build/hall.css` (프레임 및 페이지 재로딩 없이 계산)
- **저장 및 백업:** 브라우저 저장소, 프리셋 관리 V4, 소유권 검증·백업·복원; 공개 기록은 공용 D1에 저장
- **이미지:** 기존 공식 에셋 및 README 전용 실제 실행 스크린샷(WebP)

```text
/
├── index.html                  # 통합 진입점 · APP_VERSION
├── nexus/                      # 유닛도감·체크리스트
│   ├── app.js
│   ├── data.js
│   ├── checklist.js
│   ├── responsive.js
│   ├── style.css
│   └── checklist.css
├── build/                      # 빌더
│   ├── app.js
│   ├── calc.js
│   ├── data.js
│   ├── unit.js
│   ├── preset.js
│   ├── preset_io.js
│   ├── responsive.js
│   ├── style.css
│   ├── unit.css
│   ├── preset.css
│   ├── hall.js                 # 명예의 전당·통계·API
│   └── hall.css                # 명예의 전당 전용 스타일
├── common/                     # 공통 플레이어 인증·건의하기·관리 콘솔
│   ├── player.js
│   ├── feedback.js
│   ├── feedback.css
│   ├── admin.js
│   ├── admin.css
│   └── record-report.js       # 명예의 전당·관리자 기록 상세 공통 렌더러
├── asset/
│   ├── brand/                  # 공식 로고·아이콘·공유 이미지·매니페스트
│   ├── jw/                     # 쥬얼 이미지 25개
│   └── readme/                 # 기능별 실제 실행 스크린샷
├── googlec03dd31e5a5edd69.html
├── README.md
└── RELEASE_NOTES.md
```

Worker API와 D1은 정적 웹 원본과 별도로 관리합니다.

## 실행 및 GitHub Pages 배포

**로컬 실행:** 프로젝트 최상위 `index.html`을 실행합니다. 브라우저 환경에 따라 로컬 파일 접근과 독립창 기능에 차이가 있을 수 있습니다.

1. GitHub Desktop에서 저장소를 Clone하고 Fetch origin으로 변경 내용을 확인합니다. 필요하면 로컬 변경 사항을 확인한 뒤 Pull origin을 실행합니다.
2. ZIP을 해제하고 버전 폴더 내부 전체 원본을 클론 폴더의 동일한 상대 경로에 반영합니다. `.git/`과 필요한 기존 리소스는 보존하고 삭제·이동된 파일은 별도로 정리합니다. 개인 프리셋 백업은 배포하지 않습니다.
3. GitHub Desktop에서 변경 파일을 확인하고 버전명을 Summary에 입력한 뒤 Commit to main, Push origin을 실행합니다.
4. **Settings → Pages**에서 소스는 **Deploy from a branch**, 브랜치는 `main`, 폴더는 `/(root)`로 지정합니다. 기존 설정이 동일하면 변경하지 않습니다.
5. [배포 사이트](https://nxsweb.github.io/site/)에서 메인 화면, 독립창, 리소스 및 공유 이미지 로딩을 확인합니다.


## 버전 및 캐시

GitHub Pages판 웹의 릴리스는 **V3**이며 배포 ZIP과 압축 해제 폴더는 `GH-NEXUS-V3`으로 표기합니다. 두 웹의 화면과 리소스 캐시에 `V3`를 사용합니다. 프리셋 관리 버전은 4이며 독립적으로 관리합니다.

변경 사항은 [RELEASE_NOTES.md](./RELEASE_NOTES.md)에서 확인할 수 있습니다.

## 제작

<p align="center">
  <img src="./asset/brand/vaeron.png" alt="VAERON 공식 제작자 심볼" width="200">
</p>

**VAERON** · NEXUS / SLD PROJECT

<details>
<summary>공식 프로젝트 소개 이미지</summary>

![NEXUS by VAERON 공식 프로젝트 소개 이미지](./asset/brand/og-image.jpg)

<sub>NEXUS 공식 브랜드 에셋</sub>

</details>

---

<sub>© VAERON. NEXUS Project.</sub>
