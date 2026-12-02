# 작업 분할: 통계 탭 나눠 보기 (stats-tabs)

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 시험 숫자·이름은 모두 지어낸 값(원장 A · 원장 B)이다. SQL·도우미·확장 변경 없음.
> 할 순서(일꾼 병렬): **Phase 1**(TASK-1 ~ 5, 서로 다른 새 파일 · 서로 import 없음) → **Phase 2**(TASK-6 ~ 11, Phase 1 부품을 쓰는 칸 파일, 서로 파일이 겹치지 않음) → **Phase 3**(TASK-12, 화면 잇기 하나) → 전체 검사·검토 한 번 → **Phase 4**(TASK-13, 화면 사진에서 찾은 글 두 줄).
> 같은 Phase 안 TASK끼리는 Files가 겹치지 않는다. Phase 3은 Phase 1의 `SourcePicker.tsx` 정리를 함께 한다(Phase 1·2는 그 파일을 건드리지 않는다). `<StatsSections>`를 바로 그리는 `PeriodSummary.test.tsx`(TASK-10) · `ReportSection.test.tsx`(TASK-11)는 Phase 3의 TASK-12도 고친다(다른 Phase라 겹치지 않음).

## Phase 1

## TASK-1: 탭·점·요약 갈 곳·원장님별 상태·상태 한 줄 규칙 (순수 모듈)
- REQ: REQ-9101, REQ-9103, REQ-9106, REQ-9107, REQ-9108
- AC: AC-9101.1, AC-9101.9, AC-9103.5, AC-9103.6, AC-9106.2, AC-9106.3, AC-9106.4, AC-9107.2, AC-9107.3, AC-9108.1, AC-9108.4
- Files: src/components/stats/tabs/statsTabs.ts, src/components/stats/tabs/statsTabs.test.ts
- Tests: src/components/stats/tabs/statsTabs.test.ts
- TDD: required — `STATS_TABS` 이름·차례 아홉·`bitDot` 넷(환자·처방·진료 운영·원장님별)·`CARD_IDS`(지금 TOC id + `stats-doctors`)·`goText`; `needsLoad`/`showDots`(null·none·waiting·ready·old-helper × loadable 참/거짓); `SUMMARY_JUMPS`와 `alertJump`(내원·신환 → 환자, warn → 예약, 묶음 이름 → 처방 '묶음별 추세'); `doctorsTab`(waiting · null/none/old-helper/접수 없음 note와 load · single · ready); `coverOf`(모두 · 일부 23/30 · 이 기간 없음 · 아직 없음 · 휴진일 덮임 · 끝 = 마지막 끝난 날, 12개월 날 수); `savedItem` 뒷글(출처 셋 · 시각 없음 · 방금 · 저장 못 함 · 확인 필요 · canLoad 참/거짓); `bitItem` 여섯 갈래 글(한 글자까지); `stampOf`(한국 시간)

## TASK-2: 탭 줄 부품 · 카드 제목 초점
- REQ: REQ-9101, REQ-9102, REQ-9108
- AC: AC-9101.1, AC-9101.2, AC-9101.3, AC-9101.5, AC-9101.6, AC-9102.4, AC-9108.2
- Files: src/components/stats/tabs/StatsTabBar.tsx, src/components/stats/tabs/StatsTabBar.test.tsx, src/components/stats/sections/parts.tsx, src/components/stats/sections/parts.test.tsx
- Tests: src/components/stats/tabs/StatsTabBar.test.tsx, src/components/stats/sections/parts.test.tsx
- TDD: required — nav·tablist 이름 `통계 나눠 보기`, tab/tabpanel 이음(`aria-controls`·`aria-labelledby`), 누르면 `onSelect`·aria-selected·tabindex·패널 `hidden`, ← → Home End(돌기)·다른 키 무시, 점 있는 탭의 `title`·숨은 글 `, 비트에서 불러오면 보이는 칸이 있어요`·오른쪽 풀이(점 없으면 없음), 붙는 클래스(`sticky top-25.5`·보는 중 `top-36.75`·`z-9`·`bg-st-canvas`), 내려간 채 고르면 `scrollTo`(위면 안 부름, jsdom에서 getBoundingClientRect·getComputedStyle 흉내), 주소·저장소 안 건드림. parts: `StatsCard` h2 `tabindex="-1"`·`focus:outline-none`, 지금 `TOC_SCROLL` 시험 그대로

## TASK-3: 상태 한 줄 부품
- REQ: REQ-9106
- AC: AC-9106.1, AC-9106.5
- Files: src/components/stats/tabs/StatusLine.tsx, src/components/stats/tabs/StatusLine.test.tsx
- Tests: src/components/stats/tabs/StatusLine.test.tsx
- TDD: required — 칸 둘/하나 그림(tone 셋의 그림 구분 · 굵은 이름 · 글 · 흐린 뒷글 순서), `flex-wrap`, 빈 items면 아무것도 없음, 파일 안내 줄(`파일 자료는 처방이 없는 접수와 같은 날 다시 접수한 건이 빠져 비트 PC 숫자보다 적을 수 있어요.`)은 줄 아래

## TASK-4: 비트 빈 자리 부품
- REQ: REQ-9104
- AC: AC-9104.1, AC-9104.2, AC-9104.4, AC-9104.5
- Files: src/components/stats/sections/BitEmpty.tsx, src/components/stats/sections/BitEmpty.test.tsx
- Tests: src/components/stats/sections/BitEmpty.test.tsx
- TDD: required — 점선 상자 모양 클래스(통계 회색 · 모서리 8 · 최소 높이 124px) · 모니터 그림 · 제목·설명, 문맥 없음(null)이면 단추 없음, `load={false}`면 단추 없음, 문맥 있으면 `이 기간 불러오기` → `onLoad` 한 번, busy면 `aria-disabled`·안 부름, loading이면 `불러오는 중`, `compact`면 단추가 글 아래(작은 상자)

## TASK-5: 기간 카드 · 불러오기 칸 · 기간 골라 보기 이름 끄기
- REQ: REQ-9105, REQ-9110
- AC: AC-9105.1, AC-9105.2, AC-9105.3, AC-9105.4, AC-9105.5, AC-9105.6, AC-9105.7, AC-9105.8, AC-9105.9, AC-9110.1
- Files: src/components/stats/PeriodCard.tsx, src/components/stats/PeriodCard.test.tsx, src/components/stats/LoadControls.tsx, src/components/stats/LoadControls.test.tsx, src/components/stats/PeriodPicker.tsx, src/components/stats/PeriodPicker.test.tsx
- Tests: src/components/stats/PeriodCard.test.tsx, src/components/stats/LoadControls.test.tsx, src/components/stats/PeriodPicker.test.tsx
- TDD: required — PeriodCard: section 이름 `보는 기간과 불러오기`, `보는 기간` 그룹 안 빠른 단추 넷(`기간`)·PeriodPicker(이름 글 없음), `빠르게 보기`·`기간 골라 보기` 글 없음, 기간 글·비교 글(지금 StatsScreen 시험의 예 그대로 옮김), load·hints 자리(없으면 없음), 카드 어디든 끌어다 놓기 → onFiles(없으면 안 받음). LoadControls: ready면 체크(처음 꺼짐)·[이 기간 불러오기] → `onLoad('view')`·[더 불러오기] 판(항목 셋 이름 + 그 span `loadHint` 글 · 파일 칸 · 매출 줄 · 개인정보 줄) → 항목 누르면 바로 `onLoad('1y'|'2y'|'all')`·판 닫힘, 다시 누름·밖 누름·Esc(초점 돌아옴)로 닫힘, 숨은 `input[type="file"]`은 판이 닫혀도 하나 있고(ready·ready 아님 모두) change → onFiles · [파일 고르기]는 그 input을 누름, 일 있으면 `aria-disabled`·`disabled`·`불러오는 중`; ready 아님 갈래 다섯(도우미 없음·업데이트 둘 새 글 `[이 기간 불러오기]` · 끊김/바쁨 · 확인 오류 · 확인 중 · 확장 없음)과 판은 파일·개인정보만; LoadHints 첫 줄 `loadHint(view)`·오늘 진료 끝 글 켬/끔; WorkingLine 글 셋. PeriodPicker: `caption={false}`면 `기간 골라 보기` 글·바깥 그룹 없음, 기본은 지금 시험 그대로(대시보드)

## Phase 2

## TASK-6: bitState 칸 · 원장님 칸 (환자 구성 · 시간대별 · 원장님별 환자·매출 · 원장님별 진료)
- REQ: REQ-9103, REQ-9104, REQ-9110
- AC: AC-9103.2, AC-9103.5, AC-9103.7, AC-9104.2, AC-9104.3, AC-9110.1
- Files: src/components/stats/sections/PatientMixSection.tsx, src/components/stats/sections/PatientMixSection.test.tsx, src/components/stats/sections/VisitHoursSection.test.tsx, src/components/stats/sections/DoctorsSection.tsx, src/components/stats/sections/DoctorsSection.test.tsx, src/components/stats/sections/DoctorRxSection.tsx, src/components/stats/sections/DoctorRxSection.test.tsx
- Tests: src/components/stats/sections/PatientMixSection.test.tsx, src/components/stats/sections/VisitHoursSection.test.tsx, src/components/stats/sections/DoctorsSection.test.tsx, src/components/stats/sections/DoctorRxSection.test.tsx
- TDD: required — `bitState` note 글·`load`(NOT_HERE·NOT_LOADED만 참), NOT_LOADED 설명 `[이 기간 불러오기]를 누르면 보여요.`, `BitNoteSection`이 `BitEmpty` 상자(문맥 주면 단추, 옛 도우미·자료 없음은 단추 없음) — 환자 구성·시간대별·원장님별·원장님별 진료 시험의 옛 글을 새 글로; DoctorsSection 제목 `원장님별 환자·매출`(복사 글·표 그대로), 한 분 글 그대로; DoctorRx `onEditGroups` 주면 [묶음 고치기] 단추가 그것을 부름(안 주면 지금 링크), 칸 아래 새 글, `one` 글 그대로

## TASK-7: 처방 카드 칸 (카드 안 탭 점·고르기 · 처방별 신환·재진 · 몇 번까지 받나 · 1회 글)
- REQ: REQ-9104, REQ-9107, REQ-9108, REQ-9110
- AC: AC-9104.2, AC-9104.3, AC-9107.2, AC-9108.3, AC-9110.1
- Files: src/components/stats/sections/RxSection.tsx, src/components/stats/sections/RxSection.test.tsx, src/components/stats/sections/RxSplitSection.tsx, src/components/stats/sections/RxSplitSection.test.tsx, src/components/stats/sections/DropoffSection.tsx, src/components/stats/sections/DropoffSection.test.tsx, src/components/stats/sections/RxPickOnce.tsx, src/components/stats/sections/RxPickOnce.test.tsx
- Tests: src/components/stats/sections/RxSection.test.tsx, src/components/stats/sections/RxSplitSection.test.tsx, src/components/stats/sections/DropoffSection.test.tsx, src/components/stats/sections/RxPickOnce.test.tsx
- TDD: required — RxSection: `dot` 탭에 점(aria-hidden)·숨은 글, `InnerPickContext` seq가 바뀌면 같은 이름 탭 고름(없는 이름·같은 seq는 그대로, 문맥 없으면 지금 그대로); RxSplit: `null` → NOT_HERE 상자·`none` → NOT_LOADED 상자(새 글); Dropoff: 저장 합계 없고 `null` → NOT_HERE 상자 · `none` → NOT_LOADED 상자 · 옛 도우미 → 옛 도우미 글 상자(단추 없음), 글은 파일 안 상수(`bitState`를 빌리지 않음), `비트에서 불러오면 볼 수 있어요` 없음, 저장 합계 있으면 지금 숫자; RxPickOnce MISSING 새 글; AC-6103.5 시험(`RxSection.test`)을 상자 글로

## TASK-8: 매출 카드 칸 (신환 1명당 · 옛 도우미 · 치료별 빈 글)
- REQ: REQ-9104, REQ-9110
- AC: AC-9104.2, AC-9104.3, AC-9110.1
- Files: src/components/stats/sections/PatientValueSection.tsx, src/components/stats/sections/PatientValueSection.test.tsx, src/components/stats/sections/RevenueSection.tsx, src/components/stats/sections/RevenueSection.test.tsx, src/components/stats/revenueView.ts, src/components/stats/revenueView.test.ts
- Tests: src/components/stats/sections/PatientValueSection.test.tsx, src/components/stats/sections/RevenueSection.test.tsx, src/components/stats/revenueView.test.ts
- TDD: required — PatientValue: `null` → NOT_HERE 상자 · `none` → NOT_LOADED 상자(단추는 문맥 있을 때, 글은 파일 안 상수), 옛 도우미·신환 없음은 지금 글; RevenueSection OLD_HELPER_REST·revenueView TREAT_NONE 새 글(`[이 기간 불러오기]`), RevenueSection 시험의 '불러오지 않은 기기' 줄을 상자 글로; 매출 카드 안 탭에 점 없음

## TASK-9: 예약·전환 칸 · 원장님별 예약·전환 표
- REQ: REQ-9102, REQ-9103, REQ-9104
- AC: AC-9102.3, AC-9103.3, AC-9103.4, AC-9104.3
- Files: src/components/stats/sections/SunapSection.tsx, src/components/stats/sections/SunapSection.test.tsx, src/components/sunap/DoctorTable.tsx, src/components/sunap/DoctorTable.test.tsx
- Tests: src/components/stats/sections/SunapSection.test.tsx, src/components/sunap/DoctorTable.test.tsx
- TDD: required — Block 전환 안 불러옴 → `BitEmpty compact`(글은 `bitState` note, 단추는 `bit`가 `null`·`none`일 때만 — note의 `load`를 기다리지 않음, 시험은 제목만 봄. 묶음 안 고름 글·저장 합계 숫자는 지금 그대로); 세 칸 아래 원장님 표 없음; `onDoctors` 주면(의사랑 아님) 안내 줄 `원장님마다 나눈 표는 원장님별 탭에 있어요.` + `원장님별 탭에서 보기` 단추 → onDoctors, 안 주거나 의사랑이면 없음; `SunapDoctors`: chosen+ready+sunapDoctors → 제목 `원장님별 예약·전환` 표·옆 글·풀이, `none` → 묶음 고름 글, reading/failed/undefined/null → 없음; DoctorTable `title` 기본 `원장님별`(수납일지 화면 시험 그대로)

## TASK-10: 요약 칸 (요약 링크 · 평소와 다른 것 늘 자리)
- REQ: REQ-9107, REQ-9109, REQ-9110
- AC: AC-9107.1, AC-9107.2, AC-9107.3, AC-9107.4, AC-9109.1, AC-9110.1
- Files: src/components/stats/sections/SummaryCell.tsx, src/components/stats/sections/SummaryCell.test.tsx, src/components/stats/sections/PeriodSummary.tsx, src/components/stats/sections/PeriodSummary.test.tsx, src/components/stats/sections/RevenueSummary.tsx, src/components/stats/sections/RevenueSummary.test.tsx, src/components/stats/sections/AlertsSection.tsx, src/components/stats/sections/AlertsSection.test.tsx
- Tests: src/components/stats/sections/SummaryCell.test.tsx, src/components/stats/sections/PeriodSummary.test.tsx, src/components/stats/sections/RevenueSummary.test.tsx, src/components/stats/sections/AlertsSection.test.tsx
- TDD: required — SummaryCell `go` 주면 칸 덮는 단추 이름 `{label} {value}{unit}, {text}`(값 없음 `–`)·`›`·올림/초점 글 클래스, 안 주면 지금 그대로; PeriodSummary 네 칸 → `onJump(SUMMARY_JUMPS.patients)`, HELPER_REST 새 글; RevenueSummary 총매출 → total · 건당 진료비 → perVisit; AlertsSection 읽는 중 제목만 · 실패 지금 그대로 · `null` → `이번 주는 아직 견줄 수 있는 날이 없어요.` + 풀이 · `[]` → `평소와 비슷해요` · 줄 단추 이름 `{alert.text}, {탭} 탭에서 보기`(기간 글 없음, 내원·신환·warn·묶음 이름 줄마다)·`alertJump`로 onJump(안 주면 지금 줄); 이번 달 목표(GoalSection)는 바뀌지 않음

## TASK-11: 보고 · 휴일 칸 (보고 문장 빈 자리 · 늘 자리)
- REQ: REQ-9104, REQ-9109
- AC: AC-9104.2, AC-9104.3, AC-9104.6, AC-9109.2, AC-9109.3
- Files: src/components/stats/sections/ReportSection.tsx, src/components/stats/sections/ReportSection.test.tsx, src/components/stats/sections/HolidaySection.tsx, src/components/stats/sections/HolidaySection.test.tsx
- Tests: src/components/stats/sections/ReportSection.test.tsx, src/components/stats/sections/HolidaySection.test.tsx
- TDD: required — 보고 문장 숫자 없음(네 고르기 · 미래 날) → `BitEmpty`(제목 `비트 PC에서 불러오면 보여요` · 금액 설명, 문맥 있으면 단추, 의사랑은 지금 `UisNote`); `pastView` 주면 같은 제목 · 설명 `지난 기간을 볼 때는 불러와도 보고 문장이 바뀌지 않아요. 최근 기간을 골라 불러오면 보여요.` · 문맥이 있어도 단추 없음(안 주면 금액 설명); 월간 보고서 달 없음 → `최근 12달에 저장된 달이 없어서 만들 보고서가 없어요.`(고르기·[인쇄] 없음), 읽는 중·실패 그대로, 몇 번까지 받나·1명당 매출은 안 불러오면 빠짐(지금 시험 그대로); Holiday 읽는 중 제목만 · `null`(12달 연 날 없음) → `최근 12달에 저장된 진료한 날이 없어서 견줄 수 없어요.` · 실패·표 그대로

## Phase 3

## TASK-12: 통계 화면 잇기 (탭 · 기간 카드 · 상태 한 줄 · 원장님별 카드 · 문맥)
- REQ: REQ-9101, REQ-9102, REQ-9103, REQ-9104, REQ-9105, REQ-9106, REQ-9107, REQ-9108, REQ-9109, REQ-9110, REQ-9111
- AC: AC-9101.1, AC-9101.2, AC-9101.4, AC-9101.6, AC-9101.7, AC-9101.8, AC-9101.9, AC-9102.1, AC-9102.2, AC-9102.3, AC-9103.1, AC-9103.4, AC-9103.5, AC-9103.6, AC-9103.7, AC-9103.8, AC-9104.2, AC-9104.3, AC-9104.4, AC-9104.5, AC-9105.3, AC-9105.6, AC-9105.8, AC-9105.10, AC-9106.1, AC-9106.4, AC-9106.5, AC-9107.2, AC-9108.1, AC-9108.3, AC-9108.4, AC-9109.1, AC-9109.4, AC-9110.1, AC-9110.2, AC-9111.1, AC-9111.2, AC-9111.3
- Files: src/components/stats/StatsScreen.tsx, src/components/stats/StatsScreen.test.tsx, src/components/stats/sections/StatsSections.tsx, src/components/stats/sections/PeriodSummary.test.tsx, src/components/stats/sections/ReportSection.test.tsx, src/components/stats/SourcePicker.tsx, src/components/stats/SourcePicker.test.tsx, src/components/stats/viewMode.test.tsx, src/components/stats/uisarang/UisStats.test.tsx, src/components/uisarang/placement.test.tsx, e2e/fu-rate-privacy.spec.ts, e2e/rx-picker-privacy.spec.ts, e2e/treatment-trend-privacy.spec.ts, src/lib/storage/stats.test.ts
- Tests: src/components/stats/StatsScreen.test.tsx, src/components/stats/sections/PeriodSummary.test.tsx, src/components/stats/sections/ReportSection.test.tsx, src/components/stats/SourcePicker.test.tsx, src/components/stats/viewMode.test.tsx, src/components/stats/uisarang/UisStats.test.tsx, src/components/uisarang/placement.test.tsx, e2e/fu-rate-privacy.spec.ts, e2e/rx-picker-privacy.spec.ts, e2e/treatment-trend-privacy.spec.ts, src/lib/storage/stats.test.ts
- TDD: required — 통계 화면 시험(가짜 Worker·연결): 처음 요약 탭, 탭 아홉·패널 내용(카드 → 탭 표), 탭 바꿔도 칸 상태 남음, 기간 바꿔도 탭 그대로, 읽는 중(저장 숫자 읽기 · 비트 답 기다림) 탭 줄 + 고른 탭의 기다리는 카드만(`StatsWaiting({ tab })`: 요약 넷 `평소와 다른 것`·`환자 요약`·`매출 요약`·`이번 달 목표`, 원장님별 옆 글, 보고 기본 호칭, 카드마다 `불러오는 중`, tabpanel 아님, 기다리는 중 탭을 바꾸면 그 탭 카드로, 읽기 실패로 칸이 없으면 탭 줄 없음), 보고 문장 상자 `pastView`(지난 기간 계획 + 불러올 수 있음 → (마) 글·단추 없음, 최근 기간 → 단추), 차례(기간 카드 → … → 상태 한 줄 → 첫 안내 → 탭 줄), [이 기간 불러오기]·판 항목·빈 자리 단추가 같은 `loadFromBit`(closeToday 같은 값, span view/1y/2y/all)·나눠 읽기·이어서·매출 읽기 그대로, 일 중 빈 자리 단추 막힘·`불러오는 중`, 상태 한 줄 두 칸(불러온 시각 · 이 기간 아님 · 확장 없음 등), 점 넷(불러오면 사라짐 · 기간 바꿔 `none`이면 다시), 요약 칸 → 탭 + 첫 카드 h2 초점·카드 안 탭(매출 추이·건당 진료비·묶음별 추세), 예약·전환 안내 → 원장님별, [묶음 고치기] → 처방 '묶음별 추세', 원장님별 카드 네 갈래(안 불러옴 상자 하나 · 기다림 · 한 분 한 줄 · 두 분 세 칸) + 의사랑 안내, 진료 운영 옆 글·원장님 칸 없음, 평소와 다른 것 늘 첫 카드, 첫 안내 새 글, `StatsToc`(`통계 바로가기` nav/띠)·[불러오기 설정]·`자료: …` 줄 없음. `<StatsSections>`를 바로 그리는 `PeriodSummary.test`·`ReportSection.test`: 새 props(`tab`·`onJump`·`loadable`)를 넘기고, 요약 밖 카드를 찾는 시험은 그 탭을 `tab`으로 준다(숨은 패널은 `getByRole`에 잡히지 않음), 뜻은 그대로. 보는 중(`viewMode.test`): 기간 카드는 있고 불러오기 칸·끌어다 놓기·점·빈 자리 단추·상태 줄 비트 칸 없음, 저장 합계 칸 숫자 그대로. 의사랑(`UisStats.test`·`placement.test`): 올리기 칸이 기간 카드 아래, 상태 줄 `의사랑 엑셀`, 원장님별 탭 안내, 진료 운영 두 칸. SourcePicker.tsx는 `SourcePicker` 부품·옛 안내를 지우고 `readFiles`·`fileCovered`·타입만 남김(SourcePicker.test는 그 함수 시험만 남김). E2E 셋(`fu-rate-privacy`·`rx-picker-privacy`·`treatment-trend-privacy`, `npm run e2e`로 따로 — `npm test`에 들지 않음, `.env.local`이 없으면 고친 곳만 보고): ① 저장 확인 `getByText(/저장 · 방금/)` → `getByText(/마지막 저장 .+ · 방금$/)`(상태 한 줄 `저장된 숫자` 뒷글, AC-9106.3) ② `처방 골라 보기` 탭을 누르기 전(다시 연 페이지 `again` 포함)과 `[묶음 고치기]`를 찾기 전에 위 탭 `처방`(`getByRole('tab', { name: '처방', exact: true })`, E2E에는 확장이 없어 점·숨은 글이 없음)을 누른다 ③ 파일 넣기 `page.locator('input[type="file"]').setInputFiles`는 그대로(판이 닫혀도 input이 DOM에 있음, design §5). 개인정보 검사·요청 기다리기는 그대로

## Phase 4

## TASK-13: 없어진 기간 고르기 이름을 가리키던 글 두 줄
- REQ: REQ-9110
- AC: AC-9110.3
- Files: src/components/stats/sections/DoctorRxSection.tsx, src/components/stats/sections/DoctorRxSection.test.tsx, src/components/stats/revenueView.ts, src/components/stats/revenueView.test.ts, src/components/stats/sections/RevenueSection.test.tsx
- Tests: src/components/stats/sections/DoctorRxSection.test.tsx, src/components/stats/revenueView.test.ts, src/components/stats/sections/RevenueSection.test.tsx
- TDD: required — 시험의 기대 글을 AC-9110.3 글로 먼저 바꿔 RED, 상수 두 개만 바꿔 GREEN. 다른 글자는 그대로
