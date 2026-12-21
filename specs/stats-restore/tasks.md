# 작업 분할: 통계 판에 옛 통계 화면 기능 되살리기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 작업 하나는 한 모듈·한 레이어만 다룬다.
> 웹만 고치고 DB · 도우미는 그대로다. 시험 자료는 모두 지어낸 값이다.
>
> **할 순서**: Phase 1 → Phase 2 → Phase 3 → Phase 4. Phase 1의 TASK는 **병렬**이다(같은 Phase 안에서 Files가 겹치지 않고 앞 Phase의 결과만 쓴다). Phase 2는 **한 일꾼이 TASK-6 → TASK-7 → TASK-8 차례로** 한다(`StatsScreen.tsx` · `board/days/context.tsx`가 겹쳐 나란히 하지 않는다).
>
> | Phase | TASK | 하는 일 |
> |---|---|---|
> | 1 나란히 | TASK-1 | ① 42 작년 칸 + ⑤ 42 묶음 그래프(rx 모델 · 모으기 · 표 · 타입 · 그래프 칸 규칙) |
> | | TASK-2 | ① 3 · 요약 위 4칸 · 한 달 보기 매출 작년 쪽 · 의원 비교 읽기 |
> | | TASK-3 | ⑥ 23 90일초진 예약률 · ⑨ 6 받은 치료별 · ⑩ 21 구·시/동 |
> | | TASK-4 | ⑥ 51 원장님 한 분 병원 · ⑧ 53a · 53c |
> | | TASK-5 | ⑪ 71 병원 휴진일 · ⑬ 월간 보고서 틀 · ⑨ 6 카드 크기 |
> | 2 차례 | TASK-6 | ③ 보고 문장 |
> | | TASK-7 | ② 43 나머지 + 날 줄 문맥 |
> | | TASK-8 | ⑦ 32 · 52 덧칸 |
> | 3 | TASK-9 | ④ 한 해 + 그래프 칸 |
> | 4 | TASK-10 | 맞춤(다른 시험 기대 글 · stats-board 명세 고침) |
>
> - **운영 SQL은 없다.** 서버 · DB · 도우미 · 확장은 바뀌지 않는다. 저장본 '해' 열쇠는 만들지 않는다
> - 새 카드는 없다(89장). 모델을 고친 카드는 의원 비교가 같은 카드를 내야 한다 — 그 TASK가 의원 비교 같은 카드 시험(AC-12506.1)이 지나는지 본다
> - 환자 자료 구역(`lib/parsers` · `lib/analytics` · `lib/payload` …)은 열지 않는다. 새 순수 함수는 `board/collect` · `board/grain.ts` · 모델 파일에
> - Phase 1에서 `src/types/statsBoard.ts`는 TASK-1만 연다. TASK-3 · TASK-4의 새 부품 자료 타입은 그 모델 파일에서 내보낸다
> - 시험 기록 도구(tdd-run)는 vitest 거르개로 돌아 `**` 글롭을 펼치지 않는다. Tests에는 파일을 하나씩 적는다
> - 검사(메인 세션): Phase마다 그 TASK 시험 · guardrails · lint · tsc. 의원 비교 · MediAi · 컨설팅까지 닿는 큰 고침이라 TASK-10 끝에 **전체 시험**

## Phase 1 — 나란히

## TASK-1: 42 작년 칸 + 42 묶음 그래프
- Step: Phase 1 · 나란히
- REQ: REQ-17701, REQ-17705
- AC: AC-17701.5, AC-17705.1, AC-17705.2, AC-17705.3, AC-17705.4, AC-17705.5
- Files: src/components/stats/board/models/rx.ts, src/components/stats/board/models/rx.test.ts, src/components/stats/board/collect/rx.ts, src/components/stats/board/collect/rx.test.ts, src/components/stats/board/viz/Table.tsx, src/components/stats/board/viz/Table.test.tsx, src/components/stats/board/viz/GroupTrend.tsx, src/components/stats/board/viz/GroupTrend.test.tsx, src/components/stats/board/grain.ts, src/components/stats/board/grain.test.ts, src/types/statsBoard.ts
- Tests: src/components/stats/board/models/rx.test.ts, src/components/stats/board/collect/rx.test.ts, src/components/stats/board/viz/Table.test.tsx, src/components/stats/board/viz/GroupTrend.test.tsx, src/components/stats/board/grain.test.ts
- TDD: required
- 할 일: design.md §1(42) · §2. `grain.ts`(graphGrain · grainBuckets) → collect/rx.ts `charts` → models/rx.ts groupTrend(작년 칸 · 표 그림 `charts`) → Table.tsx ▸/▾ · 아래 글 → GroupTrend.tsx. `BoardPeriod.grain?`과 `GroupChart` 타입을 더한다. 43(rxPicker)은 열지 않는다(TASK-7). 받는 HTML · 보고 미리 보기에는 그래프가 없음을 시험한다

## TASK-2: 3 · 요약 위 4칸 · 한 달 보기 매출 작년 쪽 · 의원 비교 읽기
- Step: Phase 1 · 나란히
- REQ: REQ-17701
- AC: AC-17701.1, AC-17701.2, AC-17701.3, AC-17701.4, AC-17701.6, AC-17701.7
- Files: src/components/stats/board/models/revenue.ts, src/components/stats/board/models/revenue.test.ts, src/components/stats/board/SummaryRow.tsx, src/components/stats/board/SummaryRow.test.tsx, src/components/stats/board/viewPick.ts, src/components/stats/board/viewPick.test.ts, src/components/stats/periodPick.ts, src/components/stats/periodPick.test.ts, src/components/stats/view.ts, src/components/stats/view.test.ts, src/components/stats/loadPlan.ts, src/components/stats/loadPlan.test.ts, src/components/admin/compare/stats/plan.ts, src/components/admin/compare/stats/plan.test.ts, src/components/admin/compare/stats/source.ts, src/components/admin/compare/stats/source.test.ts
- Tests: src/components/stats/board/models/revenue.test.ts, src/components/stats/board/SummaryRow.test.tsx, src/components/stats/board/viewPick.test.ts, src/components/stats/periodPick.test.ts, src/components/stats/view.test.ts, src/components/stats/loadPlan.test.ts, src/components/admin/compare/stats/plan.test.ts, src/components/admin/compare/stats/source.test.ts
- TDD: required
- 할 일: design.md §1. `StatsAgainst.year` → `againstRange`가 `lastYear`를 둠(`load` · 안내 글 그대로) → `spanPlan` 한 달에 `year: true`(비교할 달이 작년 같은 달이면 빼기) → 3 표 그림 · `rateDeltaText` → SummaryRow 둘째 줄 → 의원 비교 매출 탭 `sales_days` · 진료·처방 탭 `day_groups` 작년 읽기(42 작년 칸이 의원 비교에서도 차도록 — 42 모델은 TASK-1). `source.test.ts`에 3 · 42 같은 카드 시험을 더한다(42는 TASK-1이 합쳐진 뒤 Phase 끝 검사에서 함께 본다)

## TASK-3: 23 90일초진 예약률 · 6 받은 치료별 · 21 구·시/동
- Step: Phase 1 · 나란히
- REQ: REQ-17706, REQ-17709, REQ-17710
- AC: AC-17706.1, AC-17706.2, AC-17709.1, AC-17709.2, AC-17709.3, AC-17710.1, AC-17710.2, AC-17710.3
- Files: src/components/stats/board/collect/patients.ts, src/components/stats/board/collect/patients.test.ts, src/components/stats/board/models/patients.ts, src/components/stats/board/models/patients.test.ts, src/components/stats/board/custom/patients.tsx, src/components/stats/board/custom/patients.test.tsx
- Tests: src/components/stats/board/collect/patients.test.ts, src/components/stats/board/models/patients.test.ts, src/components/stats/board/custom/patients.test.tsx
- TDD: required
- 할 일: design.md §6(23) · §9 · §10. ClosedSums `d90` · `rsvD90` · `notClosed`, value `lines` · `perVisit`, mix `towns` · `compared` · 증감 보일지(`naturalPrev`). 부품 `c23:rsv` · 6 탭 그림 · MixPart 동네 [구·시]/[동]. 6 카드 크기(registry)는 TASK-5

## TASK-4: 51 원장님 한 분 병원 · 53a · 53c
- Step: Phase 1 · 나란히
- REQ: REQ-17706, REQ-17708
- AC: AC-17706.3, AC-17706.4, AC-17708.1, AC-17708.2, AC-17708.3, AC-17708.4, AC-17708.5
- Files: src/components/stats/board/collect/people.ts, src/components/stats/board/collect/people.test.ts, src/components/stats/board/models/people.ts, src/components/stats/board/models/people.test.ts, src/components/stats/board/custom/people.tsx, src/components/stats/board/custom/people.test.tsx, src/components/stats/board/StatsBoard.tsx, src/components/stats/board/StatsBoard.test.tsx
- Tests: src/components/stats/board/collect/people.test.ts, src/components/stats/board/models/people.test.ts, src/components/stats/board/custom/people.test.tsx, src/components/stats/board/StatsBoard.test.tsx
- TDD: required
- 할 일: design.md §6(51) · §8. sunapOf 한 분 병원 = `bit.sunap` 병원 전체, c51 `c51:block`, `ONE_DOCTOR_KEEP = ['c60', 'c51']`, 53a `c53a:fu` · 53c `c53c:split` 부품(fallback = 지금 표 · 그림). 옛 DoctorRxSection 글 · 셈(`averageText` · 함께 받은 치료 글)을 옮겨 쓴다. AC-10052.1을 시험하던 기대(카드 1장)는 이 TASK가 2장으로 고친다

## TASK-5: 71 병원 휴진일 · 월간 보고서 틀 · 6 카드 크기
- Step: Phase 1 · 나란히
- REQ: REQ-17711, REQ-17712, REQ-17709
- AC: AC-17711.1, AC-17711.2, AC-17711.3, AC-17712.1, AC-17709.4
- Files: src/components/stats/board/collect/index.ts, src/components/stats/board/collect/index.test.ts, src/components/stats/board/sources.ts, src/components/stats/board/sources.test.ts, src/components/stats/board/collect/ops.ts, src/components/stats/board/collect/ops.test.ts, src/components/stats/board/models/ops.ts, src/components/stats/board/models/ops.test.ts, src/components/stats/board/registry.ts, src/components/stats/board/registry.test.ts
- Tests: src/components/stats/board/collect/index.test.ts, src/components/stats/board/sources.test.ts, src/components/stats/board/collect/ops.test.ts, src/components/stats/board/models/ops.test.ts, src/components/stats/board/registry.test.ts
- TDD: required
- 할 일: design.md §11 · §9(크기). `BoardSources.clinic.closedDates?`(blankSources 포함) → sources.ts가 병원 정보로 채움 → collect/ops.ts `holidayEffect` closedDates · `holidayClosed` → c71 꼬리표 → registry c71 how 글 · c6 `M` · monthreport 열다섯 장. 의원 비교는 `source.ts:229`가 이미 읽는다(열지 않음 — 같은 카드인지는 sources.test.ts로 본다)

## Phase 2 — 한 일꾼이 차례로

## TASK-6: 보고 문장 + [복사]
- Step: Phase 2 · 차례 1
- REQ: REQ-17703
- AC: AC-17703.1, AC-17703.2, AC-17703.3, AC-17703.4
- Files: src/components/stats/StatsScreen.tsx, src/components/stats/reportPick.ts, src/components/stats/reportPick.test.ts, src/components/stats/reportWiring.test.tsx, src/components/stats/sections/ReportSection.tsx, src/components/stats/sections/ReportSection.test.tsx
- Tests: src/components/stats/reportPick.test.ts, src/components/stats/reportWiring.test.tsx, src/components/stats/sections/ReportSection.test.tsx
- TDD: required
- 할 일: design.md §4. `reportPick.ts`(topRx · pickReport) → StatsScreen `report` 상태(readParts 첫 조각 · 지난 기간 아님) · 저장본이면 `snap.report` → 보고 탭 ReportPane 아래 · InjWeekSection 위에 ReportSection. ReportSection은 고칠 것이 없으면 열지 않는다

## TASK-7: 43 나머지 + 날 줄 문맥
- Step: Phase 2 · 차례 2
- REQ: REQ-17702
- AC: AC-17702.1, AC-17702.2, AC-17702.3, AC-17702.4, AC-17702.5, AC-17702.6, AC-17702.7, AC-17702.8
- Files: src/components/stats/board/days/context.tsx, src/components/stats/board/days/context.test.tsx, src/components/stats/board/models/rx.ts, src/components/stats/board/models/rx.test.ts, src/components/stats/board/custom/rx.tsx, src/components/stats/board/custom/rx.test.tsx, src/components/stats/board/BoardCard.tsx, src/components/stats/board/BoardCard.test.tsx, src/components/admin/compare/stats/cells/rx.ts, src/components/admin/compare/stats/cells/rx.test.ts, src/components/stats/StatsScreen.tsx, src/components/stats/daysWiring.test.tsx
- Tests: src/components/stats/board/days/context.test.tsx, src/components/stats/board/models/rx.test.ts, src/components/stats/board/custom/rx.test.tsx, src/components/stats/board/BoardCard.test.tsx, src/components/admin/compare/stats/cells/rx.test.ts, src/components/stats/daysWiring.test.tsx
- TDD: required
- 할 일: design.md §0(문맥) · §3. 문맥 → rxPicker 머리 `신환율` · `재진율`(0건 줄 · 의원 비교 0건 줄 칸 수 맞춤) → RxPickCard 합계 줄 · 아래 글 → 문맥 있을 때 ▸ 그래프(RxPickDetail, `graphGrain`) · RxPickAgain · RxPickOnce · useRxCatalog 찾기 · [표 복사] → BoardCard […] `표 복사` 빼기 → StatsScreen Provider. MediAi `match.test.ts:113`(글 칸 `[0, 1]`)이 그대로인지 본다

## TASK-8: 32 · 52 고른 처방 1회 신환 덧칸
- Step: Phase 2 · 차례 3
- REQ: REQ-17707
- AC: AC-17707.1, AC-17707.2, AC-17707.3, AC-17707.4
- Files: src/components/stats/board/renderCard.tsx, src/components/stats/board/renderCard.test.tsx, src/components/stats/board/days/OnceAddon.tsx, src/components/stats/board/days/OnceAddon.test.tsx, src/components/stats/board/days/context.tsx
- Tests: src/components/stats/board/renderCard.test.tsx, src/components/stats/board/days/OnceAddon.test.tsx
- TDD: required
- 할 일: design.md §7. OnceAddon(32 달마다 · 52 원장님별, 옛 RxMonthOnceSection 훅 · 칩 · monthOnceView · onceDoctorsView) → CardSlot 덧칸 자리(문맥 · 처방 전체 · 모델 ok · stats 모드). 32 · 52 모델은 열지 않는다

## Phase 3

## TASK-9: 한 해 + 그래프 칸 일별·주별·월별
- Step: Phase 3
- REQ: REQ-17704
- AC: AC-17704.1, AC-17704.2, AC-17704.3, AC-17704.4, AC-17704.5, AC-17704.6, AC-17704.7
- Files: src/components/stats/board/viewPick.ts, src/components/stats/board/viewPick.test.ts, src/components/stats/board/periods.ts, src/components/stats/board/periods.test.ts, src/components/stats/board/PeriodLine.tsx, src/components/stats/board/PeriodLine.test.tsx, src/components/stats/board/SpanPicker.tsx, src/components/stats/board/SpanPicker.test.tsx, src/components/stats/periodPick.ts, src/components/stats/periodPick.test.ts, src/components/stats/loadPlan.ts, src/components/stats/loadPlan.test.ts, src/types/statsBoard.ts, src/components/stats/StatsScreen.tsx, src/components/stats/yearWiring.test.tsx
- Tests: src/components/stats/board/viewPick.test.ts, src/components/stats/board/periods.test.ts, src/components/stats/board/PeriodLine.test.tsx, src/components/stats/board/SpanPicker.test.tsx, src/components/stats/periodPick.test.ts, src/components/stats/loadPlan.test.ts, src/components/stats/yearWiring.test.tsx
- TDD: required
- 할 일: design.md §5. UNITS `한 해` · 해 값 · ◀▶ · spanPlan year(`span 'year'` 타입 더함) → 그래프 칸 `ViewPick.grain` → `customOf(a, grain)` · `period.grain` → compareText · loadHint 한 해 글 → PeriodLine · SpanPicker 줄 · 한 해 합계 안내 글. 새 읽기 훅은 만들지 않는다(`useStatsData` readSpans · `useStatsRevenue` readSpan이 그 해와 앞 해를 읽음 — yearWiring 시험으로 본다)

## Phase 4

## TASK-11: 합친 뒤 이음 — 그래프 그리기 · 의원 비교 그림 열쇠 · 작년 묶음 줄 · 한 달 보기 먼 비교
- Step: Phase 4
- REQ: REQ-17701, REQ-17705, REQ-17706, REQ-17709
- AC: AC-17701.6, AC-17701.7, AC-17705.1, AC-17706.1, AC-17709.1
- Files: src/components/stats/board/viz/Viz.tsx, src/components/stats/board/viz/Viz.test.tsx, src/components/admin/compare/stats/openViz.ts, src/components/admin/compare/stats/openViz.test.ts, src/components/admin/compare/stats/plan.ts, src/components/admin/compare/stats/plan.test.ts, src/components/stats/board/useBaseBoard.ts, src/components/stats/board/useBaseBoard.test.ts
- Tests: src/components/stats/board/viz/Viz.test.tsx, src/components/admin/compare/stats/openViz.test.ts, src/components/admin/compare/stats/plan.test.ts, src/components/stats/board/useBaseBoard.test.ts
- TDD: required
- 할 일: 1단계 일꾼들이 목록 밖이라 남긴 이음 넷. ① `viz/Viz.tsx`가 표 그림에 `charts` · `mode`를 넘겨 앱 화면에서 42 그래프가 열린다(AC-17705.1). ② 의원 비교 펼친 그림 열쇠(`openViz.ts` CHART_KEYS)에 `c23:rsv` · `c6:care`를 더해 의원 비교에서도 23 · 6이 통계 탭과 같은 그림이다(AC-17706.1 · AC-17709.1). ③ 의원 비교 진료·처방 탭이 작년 같은 날들 묶음 날 줄(`day_groups`)도 읽어 42 '작년 같은 달보다' 칸이 통계 탭과 같다(AC-17701.7). ④ `useBaseBoard.ts` tooFar가 작년 쪽 범위를 빼고 재서 한 달 보기마다 '2년 넘게 떨어져' 글이 나오지 않는다(AC-17701.6: 불러올 것은 그대로)

## TASK-12: 합친 뒤 이음 2 — 의원 비교 원장님 칸 · 그림 열쇠
- Step: Phase 4
- REQ: REQ-17706, REQ-17708
- AC: AC-17706.3, AC-17708.1, AC-17708.5
- Files: src/components/admin/compare/stats/openViz.ts, src/components/admin/compare/stats/openViz.test.ts, src/components/admin/compare/stats/cells/people.ts, src/components/admin/compare/stats/cells/people.test.ts
- Tests: src/components/admin/compare/stats/openViz.test.ts, src/components/admin/compare/stats/cells/people.test.ts
- TDD: required
- 할 일: TASK-4가 목록 밖이라 남긴 이음. ① 의원 비교 펼친 그림 열쇠(`openViz.ts`)에 `c51:block` · `c53a:fu` · `c53c:split`을 더해 의원 비교에서도 통계 탭과 같은 그림이다. ② `cells/people.ts` `blockOfOne`은 원장님 한 분 병원 51이 이제 병원 전체 숫자로 오므로(AC-17706.3) 그 모델 숫자를 그대로 쓴다. ③ `widestRx`는 53c 그림이 '나눠 보기' 부품이라 탭을 `model.alt`에서 읽는다

## TASK-13: 합친 뒤 이음 3 — 한 해 보기의 비교 짝 그림
- Step: Phase 4
- REQ: REQ-17704
- AC: AC-17704.4, AC-17704.7
- Files: src/components/stats/board/pairCard.ts, src/components/stats/board/pairCard.test.ts, src/components/stats/board/models/people.ts
- Tests: src/components/stats/board/pairCard.test.ts
- TDD: required
- 할 일: 한 해 보기(`span 'year'`)에서 카드 짝짓기가 날 칸(7일씩 · 요일)으로 두 해를 묶지 않는다 — 카드 제 그림(달 칸)을 그대로 두고 큰 숫자 ▲▼ 짝은 그대로다. `pairCard.ts` · `models/people.ts`(53c 탭 짝)가 `'year'`를 날 칸 묶기 없음(undefined)으로 넘긴다(타입 `pairViz.ts` Span은 그대로)

## TASK-14: 검토 뒤 고침 — 합계 증감 · 찾은 처방 건수 · 그래프 칸 · 저장본 기간 · 읽기 실패 · 윤년 · 오늘 마감 · 23 글
- Step: Phase 4
- REQ: REQ-17701, REQ-17702, REQ-17703, REQ-17704, REQ-17706
- AC: AC-17701.7, AC-17702.2, AC-17702.6, AC-17702.7, AC-17703.2, AC-17704.1, AC-17704.6, AC-17706.1
- Files: src/components/stats/board/models/rx.ts, src/components/stats/board/models/rx.test.ts, src/components/stats/board/custom/rx.tsx, src/components/stats/board/custom/rx.test.tsx, src/components/stats/board/collect/rx.ts, src/components/stats/board/collect/rx.test.ts, src/components/admin/compare/stats/cells/rx.ts, src/components/admin/compare/stats/cells/rx.test.ts, src/components/stats/board/pairCard.ts, src/components/stats/board/pairCard.test.ts, src/components/stats/board/pairViz.ts, src/components/stats/board/pairViz.test.ts, src/components/stats/StatsScreen.tsx, src/components/stats/daysWiring.test.tsx, src/components/stats/StatsScreen.report.test.tsx, src/components/stats/board/viewPick.ts, src/components/stats/board/viewPick.test.ts, src/components/stats/board/periods.ts, src/components/stats/board/periods.test.ts, src/components/stats/periodPick.ts, src/components/stats/periodPick.test.ts, src/components/stats/board/yearAgo.ts, src/components/stats/board/yearAgo.test.ts, src/components/stats/board/BoardCard.tsx, src/components/stats/board/BoardCard.test.tsx, src/components/stats/board/days/context.tsx, src/components/stats/board/days/context.test.tsx, src/components/admin/compare/stats/cells/patients.test.ts, src/components/mediai/stats/load.test.ts, src/components/stats/board/export/ReportView.test.tsx
- Tests: src/components/stats/board/models/rx.test.ts, src/components/stats/board/custom/rx.test.tsx, src/components/admin/compare/stats/cells/rx.test.ts, src/components/stats/board/pairViz.test.ts, src/components/stats/daysWiring.test.tsx, src/components/stats/board/viewPick.test.ts, src/components/stats/board/yearAgo.test.ts, src/components/stats/board/BoardCard.test.tsx
- TDD: required
- 할 일: 독립 검토 · 코덱스가 짚은 것 가운데 코드로 맞다고 확인한 것만 고친다(시험 먼저). ① 43 합계 줄의 증감이 비교 기간에만 있던 처방도 셈에 넣어 표 · 복사 글과 같은 방향이다(AC-17702.2 · AC-17702.7). ② 찾기로 고른 처방이 많은 차례 목록(위 200개) 밖이어도 실제 건수다 — 표 · 그래프 · 복사 · 의원 비교가 같다(AC-17702.6). ③ 한 달 보기에서 고른 그래프 칸(일별 · 주별)으로 이미 나눈 막대를 짝짓기가 다시 7일씩 묶지 않는다(AC-17704.6). ④ 저장본 기간(최근 12달 · 올해 누적은 지난달 말일까지)과 날 줄 문맥 · 보고 문장의 범위가 같다(AC-17702.2 · AC-17703.2). ⑤ 새 기간 읽기가 실패하거나 읽는 중이면 앞 기간 입력으로 보고 문장을 만들지 않는다(AC-17703.2). ⑥ 윤년 2월 작년 비교 범위를 화면 · 매출 · 의원 비교가 한 함수로 같게 정한다(AC-17701.7). ⑦ 오늘 진료 마감이면 한 해 보기의 해 고르기 · 비교 범위도 오늘까지다(AC-17704.1). ⑧ 23 큰 숫자 옆 `신환 예약률` 글이 보인다(AC-17706.1)

## TASK-10: 맞춤 — 다른 시험 기대 글 · stats-board 명세 고침
- Step: Phase 4
- REQ: REQ-17701, REQ-17702, REQ-17706, REQ-17709, REQ-17710, REQ-17711
- AC: AC-17701.7, AC-17702.8, AC-17706.4, AC-17709.3, AC-17710.3, AC-17711.3
- Files: src/components/admin/compare/stats/cells/*.test.ts, src/components/mediai/stats/*.test.ts, src/components/consulting/**/*.test.tsx, src/components/consulting/**/*.test.ts, src/components/stats/board/**/*.test.ts, src/components/stats/board/**/*.test.tsx, src/components/admin/compare/stats/*.test.ts, src/components/admin/compare/stats/*.test.tsx, src/components/stats/*.test.tsx, src/components/stats/*.test.ts, specs/stats-board/requirements.md
- Tests: src/components/mediai/stats/match.test.ts, src/components/mediai/stats/tell.test.ts, src/components/mediai/stats/answer.test.ts, src/components/mediai/stats/read.test.ts, src/components/consulting/BoardCards.test.tsx, src/components/consulting/useClinicBoard.test.tsx, src/components/admin/compare/stats/source.test.ts, src/components/stats/board/glossary.test.ts, src/components/stats/board/pack.test.ts
- TDD: exempt
- 할 일: Phase 1~3 TASK의 시험 밖에서 카드 글 · 머리 · 그림이 뜻대로 바뀌어 깨지는 시험(MediAi 통계 답 · 컨설팅 카드 · 보드 다른 시험 · 통계 화면 시험)의 **기대 글만** 고친다(뜻 · 셈은 그대로 — 바뀐 글이 이 명세 AC와 같은지 본다). `specs/stats-board/requirements.md` 결정 15 '71 휴일 앞뒤는 공휴일(holidays.ts)만 본다' → '공휴일과 병원 정보 휴진일(stats-restore AC-17711.1)', AC-10052.1 '원장님별 목표(c60)만' → 'c60 · c51(stats-restore AC-17706.4)' · '(1 · 1)' → '(2 · 1)', AC-10015.2에 51 예외 한 줄. 앱 코드는 열지 않는다
- TDD 예외 까닭: 새 동작을 만들지 않는다. 앞 TASK가 RED → GREEN으로 만든 동작에 맞춰 다른 시험의 기대 글과 옛 명세 글만 고치므로 먼저 실패하는 새 시험이 없다. 끝에 전체 시험으로 확인한다
