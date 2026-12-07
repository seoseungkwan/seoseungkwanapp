# 작업 분할: 통계 탭 관점별 정리 + 체크 보고서 + HTML·PDF + 새 항목

> 형식: `## TASK-n: 제목` 아래에 `- Phase:`, `- REQ:`, `- AC:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 작업 하나는 한 모듈·한 레이어만 다룬다.
>
> **차례**: Phase 1(TASK-1~5, 일꾼 5명 함께) → Phase 2(TASK-6~18, 일꾼 13명 함께) → Phase 3(TASK-20·21·22, 일꾼 3명 함께) → 전체 검사·검토 한 번(ssk-finish-check) → Phase 4(TASK-23 검토 고침, 일꾼 1명) → 고친 것만 다시 검사.
> **같은 Phase 안 두 TASK는 같은 파일을 만지지 않는다.** 여럿이 쓰는 묶음 파일(index · 항목 목록 · 타입)은 TASK-1이 Phase 1에 만들고, 뒤 TASK는 자기 탭 파일(TASK-1이 만든 빈 자리)만 채운다. 묶음 파일 모양이 모자라면 고치지 말고 보고한다(명세 고침).
> 12 · 68(비트 칸 확인 두 항목)은 사용자 12-05 "DB보는건 그냥빼"로 뺐다. TASK-19는 없고 번호는 다시 매기지 않는다.
> 90 · 95는 사용자 12-05 카드 빼기로 뺐다(카드 95개). Phase 2가 만든 90(TASK-11) · 95(TASK-17) 코드는 TASK-22가 지운다. Phase 3 셋은 같은 때 돌므로 TASK-20 · 21 시험은 카드 수(95 · 탭별 수)를 박지 않고 `BOARD_ITEMS` · `BOARD_TABS`에서 읽는다.
> 탭 TASK가 출처 자료(급여 · 재고 단가 · 근무표 등)를 찾지 못하면 그 카드는 빈 자리로 두고 보고한다(지어내지 않음).
> **끝난 뒤(코드 작업 아님)**: SQL 붙이기(ssk-supabase-sql) → 도우미 0.18.0 판 만들기(사용자 "판 만들어", 아직 설치 안 함) → 웹 배포(사용자 "배포해") → 의원 PC에 0.18.0 설치. 옛 웹은 v7 답을 거절하므로 설치는 반드시 웹 배포 뒤다(design.md '배포 차례').

## TASK-1: 공용 타입 · 항목 목록 · 빈 자리 파일 · 묶음 파일
- Phase: 1
- REQ: REQ-10001, REQ-10007, REQ-10024
- AC: AC-10001.1, AC-10001.2, AC-10001.3, AC-10001.4, AC-10001.5, AC-10001.6, AC-10001.7, AC-10007.2, AC-10024.2
- Files: src/types/statsBoard.ts, src/components/stats/board/registry.ts, src/components/stats/board/registry.test.ts, src/components/stats/board/collect/*.ts, src/components/stats/board/models/*.ts, src/components/stats/board/custom/*.tsx, src/components/stats/board/report/print.ts, src/components/stats/board/export/download.ts, src/lib/analytics/board/*.ts, src/lib/payload/board/*.ts, src/guardrails.test.ts
- Tests: src/components/stats/board/registry.test.ts, src/components/stats/board/collect/index.test.ts, src/components/stats/board/models/index.test.ts, src/lib/analytics/board/index.test.ts, src/lib/payload/board/index.test.ts, src/guardrails.test.ts
- TDD: required — `registry.test.ts`는 `docs/mockups/stats-board/notes.md` 표를 읽어 줄마다 견준다([?] 글 셋(39 · 66 · 92)은 requirements.md 글). 타입은 design.md §1~§3 그대로. 빈 자리: `collect/<탭>.ts`(slice 타입 `{}` · `collect<탭>` → `{}`), `models/<탭>.ts`(`MODELS = {}`), `custom/<탭>.tsx`(`CUSTOM = {}`), `lib/analytics/board/<탭>.ts`(`XTotals` · `computeX = () => null`), `lib/payload/board/<탭>.ts`(null만 받음), `report/print.ts`(`printReport` 던짐 없이 아무것도 안 함), `export/download.ts`(`downloadHtml` 같음). `<탭>` 일곱 = summary · revenue · patients · retention · rx · people · ops. 묶음 파일 `index`는 이 TASK만 고친다. `computeBoard`는 탭 셈이 던지면 그 탭만 null. 모델이 없는 항목은 `{ kind: 'empty', note: { title: '', text: '준비 중' } }`(Phase 2 뒤 0개여야 함 — TASK-21이 시험). 울타리 시험에 `lib/analytics/board`·`lib/payload/board`가 들어가는지 확인한다

## TASK-2: SQL — 저장본 넓히기 · 새 표 넷 · 비슷한 병원 함수
- Phase: 1
- REQ: REQ-10008
- AC: AC-10008.1, AC-10008.2, AC-10008.3, AC-10008.4, AC-10008.5
- Files: supabase/migrations/20261206000000_stats_board.sql, supabase/statsBoard.rls.test.ts
- Tests: supabase/statsBoard.rls.test.ts
- TDD: required — PGlite로 앞 migration(stats_snapshots·admin_view·desk 포함)을 먼저 돌리고 이 파일을 두 번 돌린다. 원장 · 다른 병원 원장 · 데스크 · anon · 승인 전 · 관리자 보는 중 여섯 갈래로 표 넷과 board · ytd 줄, `stats_peer_medians`(4곳 0줄 · 5곳 가운데값 · 이름 칸 없음)를 시험한다. 파일 머리에 붙이는 법·관문(웹보다 먼저)을 지금 SQL 꼴로 적는다

## TASK-3: 지금 분석 고칠 것 3가지 (건/명 · 접수 원장님 매출 · 휴일 아는 월말 예상)
- Phase: 1
- REQ: REQ-10009
- AC: AC-10009.1, AC-10009.2, AC-10009.3
- Files: src/lib/analytics/alerts.ts, src/lib/analytics/alerts.test.ts, src/lib/analytics/goalPace.ts, src/lib/analytics/goalPace.test.ts, src/lib/analytics/doctorStats.ts, src/lib/analytics/doctorStats.test.ts, src/workers/stats/jobs.ts, src/workers/stats/jobs.test.ts, src/lib/payload/toMonthSections.ts, src/lib/payload/toMonthSections.test.ts, src/components/stats/sections/GoalSection.tsx, src/components/stats/sections/GoalSection.test.tsx, src/components/stats/sections/DoctorsSection.tsx, src/components/stats/sections/DoctorsSection.test.tsx, src/components/stats/report/reportData.ts, src/components/stats/report/reportData.test.ts, src/components/admin/compare/statsInput.test.ts, src/components/admin/compare/CompareStats.test.tsx
- Tests: src/lib/analytics/alerts.test.ts, src/lib/analytics/goalPace.test.ts, src/lib/analytics/doctorStats.test.ts, src/workers/stats/jobs.test.ts, src/lib/payload/toMonthSections.test.ts, src/components/stats/sections/GoalSection.test.tsx, src/components/stats/sections/DoctorsSection.test.tsx, src/components/stats/report/reportData.test.ts
- TDD: required — `DoctorInput`에 `pays: readonly { p: number; d: string; amount: number }[] | null`을 더해 pays가 있으면 접수 원장님(같은 날 여럿이면 가장 작은 코드) 매출, null이면 매출 칸 null + 안내. 저장본 bit 칸 `DoctorsView` 모양은 바꾸지 않는다(옛 저장본도 읽혀야 함)

## TASK-4: 내 병원 저장본 보기 (비트 PC가 아닌 곳)
- Phase: 1
- REQ: REQ-10006
- AC: AC-10006.1, AC-10006.2, AC-10006.3, AC-10006.4
- Files: src/components/stats/StatsScreen.tsx, src/components/stats/StatsScreen.test.tsx, supabase/statsSnapshots.rls.test.ts
- Tests: src/components/stats/StatsScreen.test.tsx, supabase/statsSnapshots.rls.test.ts
- TDD: required — 켜는 조건: (보는 중 또는 이 기기에서 불러올 수 없음) · 의사랑 아님 · 이 창 불러오기 0 · 병원 정보 읽음. 상태 줄은 켜졌으면 저장본 칸(`snapshotItems`)을 쓴다. RLS 시험은 지금 정책으로 원장 내 병원만 · 다른 병원 0줄을 못 박는다(SQL 바꾸지 않음)

## TASK-5: 도우미 0.18.0 · stats.rows 답 v7 (48 · 49 · 59 · 79)
- Phase: 1
- REQ: REQ-10018
- AC: AC-10018.1, AC-10018.2, AC-10018.4, AC-10018.5
- Files: helper/src/Precheck.Core/Stats/StatsSql.cs, helper/src/Precheck.Core/Stats/StatsRows.cs, helper/src/Precheck.Core/Stats/StatsPayload.cs, helper/Directory.Build.props, src/lib/bridge/versions.ts, src/lib/bridge/handshake.test.ts, src/lib/bridge/protocol.test.ts, src/workers/stats/helperData.ts, src/workers/stats/helperData.test.ts, helper/tests/build.test.ts, helper/tests/input-wiring.dotnet.test.ts, helper/tests/stats-rows.dotnet.test.ts, helper/tests/helper-stats-speed.dotnet.test.ts, helper/tests/Precheck.Core.Tests/Stats/StatsSql.test.cs, helper/tests/Precheck.Core.Tests/Stats/StatsRows.test.cs, helper/tests/Precheck.Core.Tests/Stats/StatsExtra.test.cs, helper/tests/Precheck.Core.Tests/Stats/StatsReport.test.cs, helper/tests/Precheck.Core.Tests/Calendar/CalendarTargets.test.cs, helper/tests/Precheck.Core.Tests/Revenue/RevenueCommands.test.cs, helper/tests/Precheck.Core.Tests/Sheet/SheetCommands.test.cs, helper/tests/Precheck.Core.Tests/Sunap/SunapTargets.test.cs, src/components/revisit/run/preview.test.ts
- Tests: helper/tests/stats-rows.dotnet.test.ts, helper/tests/build.test.ts, helper/tests/input-wiring.dotnet.test.ts, helper/tests/helper-stats-speed.dotnet.test.ts, src/lib/bridge/handshake.test.ts, src/lib/bridge/protocol.test.ts, src/workers/stats/helperData.test.ts
- TDD: required — 가짜 DB로 새 문장 셋(성별 · 상병 · 비급여)의 글자·IsAllowed·Sections 수, v7 열쇠 차례(doses 뒤 sexes · dx · nonPays, 그 밖 열쇠 없음), v6 열쇠 값 그대로. 대기 시각 칸(OcmStrDtm 등)은 읽지 않는다(73 뺌). 판 번호를 박은 시험은 0.18.0으로만 고친다. `helperData.ts`는 v6 · v7 둘 다 받고 `StatsRowsExtra`에 optional 세 칸(모양은 design.md §5) — Phase 2 탭 TASK가 이 타입을 쓴다

## TASK-6: 카드 틀 · 증감 한 모양 · 그림
- Phase: 2
- REQ: REQ-10004, REQ-10005, REQ-10002, REQ-10003
- AC: AC-10004.1, AC-10004.2, AC-10004.3, AC-10004.4, AC-10004.5, AC-10004.6, AC-10004.7, AC-10005.1, AC-10005.3, AC-10005.4, AC-10002.8, AC-10003.4
- Files: src/components/stats/board/BoardCard.tsx, src/components/stats/board/BoardCard.test.tsx, src/components/stats/board/Delta.tsx, src/components/stats/board/Delta.test.tsx, src/components/stats/board/format.ts, src/components/stats/board/format.test.ts, src/components/stats/board/viz/*.tsx, src/components/stats/board/viz/*.test.tsx, docs/UI_GUIDE.md
- Tests: src/components/stats/board/BoardCard.test.tsx, src/components/stats/board/Delta.test.tsx, src/components/stats/board/format.test.ts, src/components/stats/board/viz/Viz.test.tsx, src/components/stats/board/viz/Table.test.tsx
- TDD: required — 색은 `globals.css` 토큰만(`--st-*` 없으면 지금 토큰으로, UI_GUIDE에 카드 틀 한 절). `custom` 그림은 `custom/index.tsx`의 `CUSTOM[key]`를 그리고 없으면 fallback 표. 표 그림은 머리 줄 누르기 줄 세우기 · ▸ 펼치기 · 줄 누르기(`onRow`) · 10줄 + `모두 보기 ({n})`. 그림 클래스(`.gb · .gw · .gl · .gf · .cnt`)를 붙여 둔다(움직임 CSS는 TASK-20). 모든 Viz 종류를 지어낸 모델로 그려 NaN 없음을 시험한다

## TASK-7: 저장본 board 칸 · ytd 열쇠 · Worker 'board' 일 · 저절로 올리기
- Phase: 2
- REQ: REQ-10007, REQ-10024
- AC: AC-10007.1, AC-10007.2, AC-10007.3, AC-10007.4, AC-10007.5, AC-10024.1
- Files: src/types/snapshot.ts, src/types/stats.ts, src/lib/payload/validate.ts, src/lib/payload/validate.test.ts, src/lib/storage/snapshots.ts, src/lib/storage/snapshots.test.ts, src/lib/storage/deskUpload.ts, src/lib/storage/deskUpload.test.ts, src/components/stats/snapshot/forSave.ts, src/components/stats/snapshot/forSave.test.ts, src/components/stats/snapshot/compose.ts, src/components/stats/snapshot/compose.test.ts, src/components/stats/snapshot/spans.ts, src/components/stats/snapshot/spans.test.ts, src/components/stats/useSavedSnapshot.ts, src/components/stats/useSavedSnapshot.test.ts, src/components/autoUpload/runUpload.ts, src/components/autoUpload/runUpload.test.ts, src/components/autoUpload/runUpload.snapshot.test.ts, src/workers/stats/board.ts, src/workers/stats/board.test.ts, src/workers/stats/jobs.ts, src/workers/stats/jobs.test.ts, src/workers/stats.worker.ts, src/workers/statsClient.ts, src/workers/statsClient.test.ts, src/components/stats/useStatsWorker.ts, src/components/stats/useStatsWorker.test.ts
- Tests: src/lib/payload/validate.test.ts, src/lib/storage/snapshots.test.ts, src/lib/storage/deskUpload.test.ts, src/components/stats/snapshot/forSave.test.ts, src/components/stats/snapshot/compose.test.ts, src/components/stats/snapshot/spans.test.ts, src/components/stats/useSavedSnapshot.test.ts, src/components/autoUpload/runUpload.snapshot.test.ts, src/workers/stats/board.test.ts, src/workers/stats/jobs.test.ts, src/workers/statsClient.test.ts, src/components/stats/useStatsWorker.test.ts
- TDD: required — board 몸 검사는 TASK-1의 `validateBoardTotals`를 부른다(탭 검사는 탭 TASK가 채움). 저장본 읽기는 고른 열쇠 + all + 저장된 m 열쇠 12개를 한 번에 읽는다. 저절로 올리기 시험(runUpload.snapshot)에 board 줄과 ytd 열쇠(1월은 없음)를 더하고, 걸린 시간 시험이 있으면 1.3배 안을 확인한다. 예약은 지금 `src/lib/storage/calendar.ts` 읽기 함수를 import만 한다(그 파일은 고치지 않음)

## TASK-8: 탭 틀 · 차례 · 묶음 접기 · 기간 줄 · 처방 띠
- Phase: 2
- REQ: REQ-10002, REQ-10003, REQ-10005
- AC: AC-10002.1, AC-10002.2, AC-10002.3, AC-10002.4, AC-10002.5, AC-10002.6, AC-10002.7, AC-10003.1, AC-10003.2, AC-10003.3, AC-10005.2
- Files: src/components/stats/board/StatsBoard.tsx, src/components/stats/board/StatsBoard.test.tsx, src/components/stats/board/BoardToc.tsx, src/components/stats/board/BoardToc.test.tsx, src/components/stats/board/GroupBlock.tsx, src/components/stats/board/GroupBlock.test.tsx, src/components/stats/board/SummaryRow.tsx, src/components/stats/board/SummaryRow.test.tsx, src/components/stats/board/PeriodLine.tsx, src/components/stats/board/PeriodLine.test.tsx, src/components/stats/board/RxBanner.tsx, src/components/stats/board/RxBanner.test.tsx, src/components/stats/board/pack.ts, src/components/stats/board/pack.test.ts, src/components/stats/board/fold.ts, src/components/stats/board/fold.test.ts, src/components/stats/board/periods.ts, src/components/stats/board/periods.test.ts
- Tests: src/components/stats/board/StatsBoard.test.tsx, src/components/stats/board/BoardToc.test.tsx, src/components/stats/board/GroupBlock.test.tsx, src/components/stats/board/SummaryRow.test.tsx, src/components/stats/board/PeriodLine.test.tsx, src/components/stats/board/RxBanner.test.tsx, src/components/stats/board/pack.test.ts, src/components/stats/board/fold.test.ts, src/components/stats/board/periods.test.ts
- TDD: required — 카드는 `renderCard(item, ctx)` 받아 그린다(카드 틀은 TASK-6). `periods.ts`는 기간 목록 · 범위 · 비교 이름 · 조사(과/와) · `BoardPeriod` 만들기(오늘 고정 시험, 1월 ytd 없음). 접기 기억은 localStorage `stats-board-fold`(try/catch). 처방 띠 상태(고른 처방)는 StatsBoard가 가지고 `onRxPick`으로 받는다

## TASK-9: 보고 탭 (체크 목록 · 틀 · 미리 보기 · 틀 저장)
- Phase: 2
- REQ: REQ-10021
- AC: AC-10021.1, AC-10021.2, AC-10021.3, AC-10021.4, AC-10021.5, AC-10021.6
- Files: src/components/stats/board/report/ReportTab.tsx, src/components/stats/board/report/ReportTab.test.tsx, src/components/stats/board/report/Checklist.tsx, src/components/stats/board/report/Checklist.test.tsx, src/components/stats/board/report/Preview.tsx, src/components/stats/board/report/Preview.test.tsx, src/components/stats/board/report/templates.ts, src/components/stats/board/report/templates.test.ts, src/components/stats/board/report/fileName.ts, src/components/stats/board/report/fileName.test.ts, src/lib/storage/reportTemplates.ts, src/lib/storage/reportTemplates.test.ts
- Tests: src/components/stats/board/report/ReportTab.test.tsx, src/components/stats/board/report/Checklist.test.tsx, src/components/stats/board/report/Preview.test.tsx, src/components/stats/board/report/templates.test.ts, src/components/stats/board/report/fileName.test.ts, src/lib/storage/reportTemplates.test.ts
- TDD: required — 카드는 `renderCard(item, ctx, 'preview')`로 받는다. [PDF로 받기]는 `report/print.ts printReport({ fileName, count })`, [HTML로 받기]는 `export/download.ts downloadHtml({ fileName, template, period })`를 부른다(둘 다 지금은 빈 자리, 고치지 않음). 저장 실패 문구는 E-STATS-SAVE-FAILED. `fileName.ts`는 REQ-10022.1 · 시안과 다른 것 10의 이름 규칙(띄어쓰기 · 파일 이름에 못 쓰는 글자 `\/:*?"<>|` 뺌)

## TASK-10: PDF로 받기 (인쇄)
- Phase: 2
- REQ: REQ-10023
- AC: AC-10023.1, AC-10023.2
- Files: src/components/stats/board/report/print.ts, src/components/stats/board/report/print.test.ts, src/app/globals.css, src/app/boardPrint.test.ts
- Tests: src/components/stats/board/report/print.test.ts, src/app/boardPrint.test.ts
- TDD: required — `print.test.ts`는 jsdom에서 제목 바꿈 → `board-print` 클래스 → `window.print` 한 번 → 되돌림 · 알림 글을 시험한다. `boardPrint.test.ts`는 `globals.css` 글에서 `@page` A4 세로 · `.board-print` 아래 break 규칙 · 단추 숨김을 찾는다. 5쪽 안 확인은 TASK-21 E2E

## TASK-11: 요약 탭 8개 (+ 비슷한 병원 · 묶음 주 목표 · 월말 예상 표시)
- Phase: 2
- REQ: REQ-10010, REQ-10009, REQ-10004
- AC: AC-10010.1, AC-10010.2, AC-10010.3, AC-10010.5, AC-10010.6, AC-10009.4, AC-10004.7
- Files: src/lib/analytics/board/summary.ts, src/lib/analytics/board/summary.test.ts, src/lib/payload/board/summary.ts, src/lib/payload/board/summary.test.ts, src/components/stats/board/collect/summary.ts, src/components/stats/board/collect/summary.test.ts, src/components/stats/board/models/summary.ts, src/components/stats/board/models/summary.test.ts, src/components/stats/board/custom/summary.tsx, src/components/stats/board/custom/summary.test.tsx, src/components/stats/board/fixtures/summary.ts
- Tests: src/lib/analytics/board/summary.test.ts, src/lib/payload/board/summary.test.ts, src/components/stats/board/collect/summary.test.ts, src/components/stats/board/models/summary.test.ts, src/components/stats/board/custom/summary.test.tsx
- TDD: required — `SummaryTotals`에 `peer`(visits · newPatients · revenuePerVisit · revisit30 · onceRate · perDay, 칸 이름은 SQL 함수와 같음)와 `week`(이번 주 월~어제 묶음별 건수)를 둔다. 85 목표 적기는 지금 GoalSection 편집을 custom으로 다시 쓴다(지금 `storage/goals.ts` import만)

## TASK-12: 매출 탭 16개
- Phase: 2
- REQ: REQ-10011, REQ-10004
- AC: AC-10011.1, AC-10011.2, AC-10011.3, AC-10011.4, AC-10011.5, AC-10011.6, AC-10004.7
- Files: src/lib/analytics/board/revenue.ts, src/lib/analytics/board/revenue.test.ts, src/lib/payload/board/revenue.ts, src/lib/payload/board/revenue.test.ts, src/components/stats/board/collect/revenue.ts, src/components/stats/board/collect/revenue.test.ts, src/components/stats/board/models/revenue.ts, src/components/stats/board/models/revenue.test.ts, src/components/stats/board/custom/revenue.tsx, src/components/stats/board/custom/revenue.test.tsx, src/components/stats/board/fixtures/revenue.ts
- Tests: src/lib/analytics/board/revenue.test.ts, src/lib/payload/board/revenue.test.ts, src/components/stats/board/collect/revenue.test.ts, src/components/stats/board/models/revenue.test.ts, src/components/stats/board/custom/revenue.test.tsx
- TDD: required — 이미 있는 매출 칸은 `revenueView` · `revenue/TreatmentBars` 셈을 import해 쓴다. 7의 세 값 합 = 매출 차이(원 단위) 시험

## TASK-13: 환자 탭 15개 (79 성별 포함)
- Phase: 2
- REQ: REQ-10012, REQ-10004
- AC: AC-10012.1, AC-10012.2, AC-10012.3, AC-10012.4, AC-10012.5, AC-10004.7
- Files: src/lib/analytics/board/patients.ts, src/lib/analytics/board/patients.test.ts, src/lib/payload/board/patients.ts, src/lib/payload/board/patients.test.ts, src/components/stats/board/collect/patients.ts, src/components/stats/board/collect/patients.test.ts, src/components/stats/board/models/patients.ts, src/components/stats/board/models/patients.test.ts, src/components/stats/board/custom/patients.tsx, src/components/stats/board/custom/patients.test.tsx, src/components/stats/board/fixtures/patients.ts
- Tests: src/lib/analytics/board/patients.test.ts, src/lib/payload/board/patients.test.ts, src/components/stats/board/collect/patients.test.ts, src/components/stats/board/models/patients.test.ts, src/components/stats/board/custom/patients.test.tsx
- TDD: required — 환자층 묶음은 5명 넘는 것만 저장(지금 patientMix 규칙). 79는 `StatsRowsExtra.sexes`(TASK-5) — 없으면 빈 자리

## TASK-14: 재방문·이탈 탭 14개
- Phase: 2
- REQ: REQ-10013, REQ-10004
- AC: AC-10013.1, AC-10013.2, AC-10013.3, AC-10013.4, AC-10013.5, AC-10013.6, AC-10004.7
- Files: src/lib/analytics/board/retention.ts, src/lib/analytics/board/retention.test.ts, src/lib/payload/board/retention.ts, src/lib/payload/board/retention.test.ts, src/components/stats/board/collect/retention.ts, src/components/stats/board/collect/retention.test.ts, src/components/stats/board/models/retention.ts, src/components/stats/board/models/retention.test.ts, src/components/stats/board/custom/retention.tsx, src/components/stats/board/custom/retention.test.tsx, src/components/stats/board/fixtures/retention.ts
- Tests: src/lib/analytics/board/retention.test.ts, src/lib/payload/board/retention.test.ts, src/components/stats/board/collect/retention.test.ts, src/components/stats/board/models/retention.test.ts, src/components/stats/board/custom/retention.test.tsx
- TDD: required — 35 · 36 · 37은 그 달 합계를 저장하고 모델이 `months`로 12달을 잇는다. 39 · 40은 `BoardComputeInput.appts`를 쓴다. 30(같은 처방 재방문)의 처방별 값은 처방별 한눈에(TASK-15)와 같은 셈이어야 하므로 셈 함수를 이 파일에서 export하고 TASK-15는 그 값을 저장 slice에서 읽는다(서로 import하지 않음 — 같은 정의를 두 시험이 같은 시험 자료로 확인)

## TASK-15: 진료·처방 탭 9개 · 처방별 한눈에 · 상병 부위 (48 · 49)
- Phase: 2
- REQ: REQ-10014, REQ-10005, REQ-10004
- AC: AC-10014.1, AC-10014.2, AC-10014.3, AC-10014.4, AC-10014.5, AC-10005.2, AC-10004.7
- Files: src/lib/analytics/board/rx.ts, src/lib/analytics/board/rx.test.ts, src/lib/analytics/board/bodyParts.ts, src/lib/analytics/board/bodyParts.test.ts, src/lib/payload/board/rx.ts, src/lib/payload/board/rx.test.ts, src/components/stats/board/collect/rx.ts, src/components/stats/board/collect/rx.test.ts, src/components/stats/board/models/rx.ts, src/components/stats/board/models/rx.test.ts, src/components/stats/board/custom/rx.tsx, src/components/stats/board/custom/rx.test.tsx, src/components/stats/board/fixtures/rx.ts
- Tests: src/lib/analytics/board/rx.test.ts, src/lib/analytics/board/bodyParts.test.ts, src/lib/payload/board/rx.test.ts, src/components/stats/board/collect/rx.test.ts, src/components/stats/board/models/rx.test.ts, src/components/stats/board/custom/rx.test.tsx
- TDD: required — 처방별 한눈에는 표 그림(`clickRows`)이고 줄 누르기는 BoardCard `onRow` → StatsBoard `onRxPick`(TASK-6 · 8이 잇는 길, 이 TASK는 줄 열쇠 `group:<key>` · `code:<코드>`만 낸다). 43 처방 골라 보기는 지금 RxPickerSection 고르기를 custom으로(지금 `storage/rxPicks.ts` import만). 부위 표는 design.md §7 그대로

## TASK-16: 원장님·치료사 탭 22개 (59 포함)
- Phase: 2
- REQ: REQ-10015, REQ-10004
- AC: AC-10015.1, AC-10015.2, AC-10015.3, AC-10015.4, AC-10015.5, AC-10015.6, AC-10004.7
- Files: src/lib/analytics/board/people.ts, src/lib/analytics/board/people.test.ts, src/lib/payload/board/people.ts, src/lib/payload/board/people.test.ts, src/components/stats/board/collect/people.ts, src/components/stats/board/collect/people.test.ts, src/components/stats/board/models/people.ts, src/components/stats/board/models/people.test.ts, src/components/stats/board/custom/people.tsx, src/components/stats/board/custom/people.test.tsx, src/components/stats/board/fixtures/people.ts
- Tests: src/lib/analytics/board/people.test.ts, src/lib/payload/board/people.test.ts, src/components/stats/board/collect/people.test.ts, src/components/stats/board/models/people.test.ts, src/components/stats/board/custom/people.test.tsx
- TDD: required — 원장님 매출은 TASK-3의 고친 doctorStats 결과(저장본 bit `doctors`)를 쓴다. 53a~53d는 지금 doctorRx(저장본 rx 칸). 54 · 55는 지금 report/injRate · InjWeekPaper 셈을 import해 쓴다(그 파일은 고치지 않음). 원장님 줄 메모(DoctorLineEditor)는 custom으로 감싼다

## TASK-17: 운영·예약 탭 11개
- Phase: 2
- REQ: REQ-10016, REQ-10004
- AC: AC-10016.1, AC-10016.2, AC-10016.3, AC-10016.4, AC-10004.7
- Files: src/lib/analytics/board/ops.ts, src/lib/analytics/board/ops.test.ts, src/lib/payload/board/ops.ts, src/lib/payload/board/ops.test.ts, src/components/stats/board/collect/ops.ts, src/components/stats/board/collect/ops.test.ts, src/components/stats/board/models/ops.ts, src/components/stats/board/models/ops.test.ts, src/components/stats/board/custom/ops.tsx, src/components/stats/board/custom/ops.test.tsx, src/components/stats/board/fixtures/ops.ts
- Tests: src/lib/analytics/board/ops.test.ts, src/lib/payload/board/ops.test.ts, src/components/stats/board/collect/ops.test.ts, src/components/stats/board/models/ops.test.ts, src/components/stats/board/custom/ops.test.tsx
- TDD: required — 12달 그림(77)은 `months`를 읽는다. 진료시간·근무표가 없으면 75 · 76은 빈 자리. 대기 시간(73)은 뺐다(카드 · 셈 파일 없음)

## TASK-18: 통계 설정 칸 (광고비 · 원장님별 목표 · 묶음 주 목표) · 새 표 읽기·쓰기
- Phase: 2
- REQ: REQ-10020, REQ-10010
- AC: AC-10020.1, AC-10020.2, AC-10020.3, AC-10010.6
- Files: src/components/settings/StatsBoardSettings.tsx, src/components/settings/StatsBoardSettings.test.tsx, src/components/settings/SettingsPage.tsx, src/app/(app)/settings/page.test.tsx, src/lib/storage/boardTables.ts, src/lib/storage/boardTables.test.ts
- Tests: src/components/settings/StatsBoardSettings.test.tsx, src/lib/storage/boardTables.test.ts, src/app/(app)/settings/page.test.tsx
- TDD: required — `boardTables.ts`: 광고비 · 원장님 목표 · 묶음 주 목표 읽기/저장/지우기와 `readPeerMedians(key)`(rpc `stats_peer_medians`). 보내는 값은 정해 둔 칸뿐, 실패는 번호만 던짐(goals.ts 꼴). 원장님 · 묶음 목록은 화면이 넘긴다(통계 처방 묶음 · 저장본 원장님 이름)

## TASK-20: HTML로 받기 (보기 꾸러미 · 파일 만들기 · 움직임 · 거르기)
- Phase: 3
- REQ: REQ-10022, REQ-10024
- AC: AC-10022.1, AC-10022.2, AC-10022.3, AC-10022.4, AC-10022.5, AC-10022.6, AC-10022.7, AC-10024.1
- Files: scripts/build-board-viewer.mjs, scripts/build-board-viewer.test.ts, package.json, package-lock.json, .gitignore, src/components/stats/board/export/download.ts, src/components/stats/board/export/download.test.ts, src/components/stats/board/export/html.ts, src/components/stats/board/export/html.test.ts, src/components/stats/board/export/css.ts, src/components/stats/board/export/css.test.ts, src/components/stats/board/export/anim.ts, src/components/stats/board/export/anim.test.ts, src/components/stats/board/export/viewer.tsx, src/components/stats/board/export/viewer.test.tsx, src/components/stats/board/export/ReportView.tsx, src/components/stats/board/export/ReportView.test.tsx, src/components/stats/board/export/summaryLines.ts, src/components/stats/board/export/summaryLines.test.ts, e2e/stats-board-export.spec.ts
- Tests: scripts/build-board-viewer.test.ts, src/components/stats/board/export/download.test.ts, src/components/stats/board/export/html.test.ts, src/components/stats/board/export/css.test.ts, src/components/stats/board/export/anim.test.ts, src/components/stats/board/export/viewer.test.tsx, src/components/stats/board/export/ReportView.test.tsx, src/components/stats/board/export/summaryLines.test.ts, e2e/stats-board-export.spec.ts
- TDD: required — esbuild는 지금 깔린 0.28.2를 devDependencies에 고정. `public/board-viewer.js`는 .gitignore. 꾸러미 시험: supabase · `XMLHttpRequest` · `WebSocket` · `localStorage` 글자 없음, IIFE 하나. `e2e/stats-board-export.spec.ts`는 로그인 없이 시험 자료로 파일을 만들어 모든 요청을 막고 열어 요청 0 · 카드 그림 · 거르기 · 움직임 줄이기 · 인쇄 모양을 본다. `summaryLines.ts`는 핵심 요약 4줄. 5MB 넘으면 코드 나눔을 상위 30개로 줄이고 `코드가 많아 상위 30개만 담았어요` 알림(design.md 위험 7). 카드 수(`전체 보기 {n}` · `/ {n}`)는 `BOARD_ITEMS.length`로 쓴다(TASK-22가 같은 때 90 · 95를 지움). Supabase를 부르는 특수 부품은 꾸러미 CUSTOM에 넣지 않고 fallback 표(design.md §9)

## TASK-21: 화면 연결 · 옛 칸 정리 · ADR · E2E
- Phase: 3
- REQ: REQ-10025, REQ-10024, REQ-10023, REQ-10006, REQ-10003, REQ-10007, REQ-10009
- AC: AC-10025.1, AC-10025.2, AC-10025.3, AC-10025.4, AC-10024.1, AC-10023.2, AC-10006.2, AC-10003.3, AC-10007.4, AC-10009.1
- Files: src/components/stats/StatsScreen.tsx, src/components/stats/StatsScreen.test.tsx, src/components/stats/board/useBoardSources.ts, src/components/stats/board/useBoardSources.test.ts, src/components/stats/board/renderCard.tsx, src/components/stats/board/renderCard.test.tsx, src/components/stats/viewMode.test.tsx, src/components/stats/viewMode.calendar.test.tsx, src/components/stats/sections/**, src/components/stats/tabs/**, src/components/stats/StatsToc.tsx, src/components/stats/StatsToc.test.tsx, src/components/charts/DeltaText.tsx, src/components/charts/DeltaText.test.tsx, docs/ADR.md, docs/ARCHITECTURE.md, e2e/stats-board.spec.ts, e2e/stats-board-privacy.spec.ts, src/lib/snapshot/keys.ts, src/lib/snapshot/keys.test.ts, src/components/stats/snapshot/spans.ts, src/components/stats/snapshot/spans.test.ts, src/components/stats/periodPick.ts, src/components/stats/periodPick.test.ts, src/components/stats/board/periods.ts, src/components/stats/board/periods.test.ts, src/components/stats/snapshot/viewTexts.ts, src/components/stats/report/MonthlyReport.tsx, src/components/stats/report/MonthlyReport.test.tsx
- Tests: src/components/stats/StatsScreen.test.tsx, src/components/stats/board/useBoardSources.test.ts, src/components/stats/board/renderCard.test.tsx, src/components/stats/viewMode.test.tsx, src/components/stats/viewMode.calendar.test.tsx, src/components/stats/sections/AlertsSection.test.tsx, src/components/stats/sections/ReportSection.test.tsx, src/lib/snapshot/keys.test.ts, src/components/stats/snapshot/spans.test.ts, src/components/stats/periodPick.test.ts, src/components/stats/board/periods.test.ts, src/components/stats/report/MonthlyReport.test.tsx, e2e/stats-board.spec.ts, e2e/stats-board-privacy.spec.ts
- TDD: required — `useBoardSources`가 지금 훅들(useStatsData · useStatsRevenue · useStatsCalendar · useStatsGoals · useStatsSunap · useWideDays · useSavedSnapshot · useStatsRxGroups · useClinicProfile)과 `boardTables`를 모아 BoardSources를 만든다. `renderCard`가 BoardCard + MODELS를 잇는다. 모델 없는 항목('준비 중') 0개를 시험한다. 옛 칸 파일은 `git grep`으로 쓰는 곳이 0인 것만 지우고(지운 목록을 커밋 글에), 새 카드가 import하는 파일은 남긴다. ADR-065 · ADR-066을 design.md '결정' 글로 더한다. E2E: 통계 탭 여덟 탭 · 보고 미리 보기 · PDF 5쪽 안(page.pdf) · 요청에 금지 자료 없음(차트번호 · 이름 모양). 더 할 것: (a) TASK-3이 깬 옛 글 시험 9개(StatsScreen.test.tsx 4 · AlertsSection.test.tsx 2 · ReportSection.test.tsx 3)를 AC-10009.1 글(내원 '건')로 고친다. (b) 기간 '올해 누적' → 저장본 `ytd` 열쇠(AC-10007.4): `keys.ts` · `spans.ts keyOfChoice`(필요하면 `periodPick.ts` · `board/periods.ts`)가 ytd를 알게 하고 1월엔 없음을 시험한다. (c) 내 병원 저장본 글(AC-10006.2): `viewTexts.ts`가 관리자 보는 중 / 내 병원 글을 고르게 한다. (d) `MonthlyReport.tsx` 인쇄 규칙을 `body:not(.board-print)`일 때만 걸리게 하고 보고 PDF와 겹치지 않음을 시험한다. (e) 원장님 목표는 이름 열쇠 · 묶음 주 목표는 `groupKey`로 넘기고, 89는 작년 1/1~어제 매출을 읽어 넘긴다. (f) 카드 수 · 탭별 수는 `BOARD_ITEMS` · `BOARD_TABS`에서 읽는다(TASK-22가 같은 때 90 · 95를 지움)

## TASK-22: 합친 뒤 맞추기 (90 · 95 지움 · 원장님 열쇠 · 금지 열쇠 · 모으기 튼튼히 · Phase 2 결과 맞춤)
- Phase: 3
- REQ: REQ-10026, REQ-10001, REQ-10002, REQ-10004, REQ-10010, REQ-10012, REQ-10013, REQ-10015, REQ-10016, REQ-10021
- AC: AC-10026.1, AC-10026.2, AC-10026.3, AC-10026.4, AC-10026.5, AC-10001.1, AC-10001.2, AC-10001.3, AC-10001.5, AC-10001.6, AC-10001.7, AC-10002.1, AC-10002.7, AC-10004.3, AC-10010.1, AC-10012.3, AC-10013.1, AC-10015.1, AC-10016.1, AC-10021.2
- Files: src/types/statsBoard.ts, src/components/stats/board/registry.ts, src/components/stats/board/registry.test.ts, src/components/stats/board/pack.test.ts, src/components/stats/board/StatsBoard.test.tsx, src/components/stats/board/report/Checklist.tsx, src/components/stats/board/report/Checklist.test.tsx, src/components/stats/board/report/ReportTab.test.tsx, src/components/stats/board/report/templates.test.ts, src/components/stats/board/collect/index.ts, src/components/stats/board/collect/index.test.ts, src/components/stats/board/collect/summary.ts, src/components/stats/board/collect/summary.test.ts, src/components/stats/board/collect/revenue.ts, src/components/stats/board/collect/revenue.test.ts, src/components/stats/board/collect/patients.ts, src/components/stats/board/collect/patients.test.ts, src/components/stats/board/collect/retention.ts, src/components/stats/board/collect/retention.test.ts, src/components/stats/board/collect/rx.ts, src/components/stats/board/collect/rx.test.ts, src/components/stats/board/collect/people.ts, src/components/stats/board/collect/people.test.ts, src/components/stats/board/collect/ops.ts, src/components/stats/board/collect/ops.test.ts, src/components/stats/board/models/index.test.ts, src/components/stats/board/models/summary.ts, src/components/stats/board/models/summary.test.ts, src/components/stats/board/models/revenue.ts, src/components/stats/board/models/revenue.test.ts, src/components/stats/board/models/patients.ts, src/components/stats/board/models/patients.test.ts, src/components/stats/board/models/retention.ts, src/components/stats/board/models/retention.test.ts, src/components/stats/board/models/rx.ts, src/components/stats/board/models/rx.test.ts, src/components/stats/board/models/people.ts, src/components/stats/board/models/people.test.ts, src/components/stats/board/models/ops.ts, src/components/stats/board/models/ops.test.ts, src/components/stats/board/custom/summary.tsx, src/components/stats/board/custom/summary.test.tsx, src/components/stats/board/custom/revenue.tsx, src/components/stats/board/custom/revenue.test.tsx, src/components/stats/board/custom/patients.tsx, src/components/stats/board/custom/patients.test.tsx, src/components/stats/board/custom/retention.tsx, src/components/stats/board/custom/retention.test.tsx, src/components/stats/board/custom/rx.tsx, src/components/stats/board/custom/rx.test.tsx, src/components/stats/board/custom/people.tsx, src/components/stats/board/custom/people.test.tsx, src/components/stats/board/custom/ops.tsx, src/components/stats/board/custom/ops.test.tsx, src/components/stats/board/fixtures/summary.ts, src/components/stats/board/fixtures/revenue.ts, src/components/stats/board/fixtures/patients.ts, src/components/stats/board/fixtures/retention.ts, src/components/stats/board/fixtures/rx.ts, src/components/stats/board/fixtures/people.ts, src/components/stats/board/fixtures/ops.ts, src/lib/analytics/board/docKey.ts, src/lib/analytics/board/docKey.test.ts, src/lib/analytics/board/summary.ts, src/lib/analytics/board/summary.test.ts, src/lib/analytics/board/revenue.ts, src/lib/analytics/board/revenue.test.ts, src/lib/analytics/board/patients.ts, src/lib/analytics/board/patients.test.ts, src/lib/analytics/board/retention.ts, src/lib/analytics/board/retention.test.ts, src/lib/analytics/board/rx.ts, src/lib/analytics/board/rx.test.ts, src/lib/analytics/board/people.ts, src/lib/analytics/board/people.test.ts, src/lib/analytics/board/ops.ts, src/lib/analytics/board/ops.test.ts, src/lib/payload/board/summary.ts, src/lib/payload/board/summary.test.ts, src/lib/payload/board/revenue.ts, src/lib/payload/board/revenue.test.ts, src/lib/payload/board/patients.ts, src/lib/payload/board/patients.test.ts, src/lib/payload/board/retention.ts, src/lib/payload/board/retention.test.ts, src/lib/payload/board/rx.ts, src/lib/payload/board/rx.test.ts, src/lib/payload/board/people.ts, src/lib/payload/board/people.test.ts, src/lib/payload/board/ops.ts, src/lib/payload/board/ops.test.ts, src/workers/stats/jobs.test.ts
- Tests: src/components/stats/board/registry.test.ts, src/components/stats/board/pack.test.ts, src/components/stats/board/StatsBoard.test.tsx, src/components/stats/board/report/Checklist.test.tsx, src/components/stats/board/report/ReportTab.test.tsx, src/components/stats/board/report/templates.test.ts, src/components/stats/board/collect/index.test.ts, src/components/stats/board/collect/summary.test.ts, src/components/stats/board/collect/revenue.test.ts, src/components/stats/board/collect/patients.test.ts, src/components/stats/board/collect/retention.test.ts, src/components/stats/board/collect/rx.test.ts, src/components/stats/board/collect/people.test.ts, src/components/stats/board/collect/ops.test.ts, src/components/stats/board/models/index.test.ts, src/components/stats/board/models/summary.test.ts, src/components/stats/board/models/revenue.test.ts, src/components/stats/board/models/patients.test.ts, src/components/stats/board/models/retention.test.ts, src/components/stats/board/models/rx.test.ts, src/components/stats/board/models/people.test.ts, src/components/stats/board/models/ops.test.ts, src/components/stats/board/custom/summary.test.tsx, src/components/stats/board/custom/revenue.test.tsx, src/components/stats/board/custom/patients.test.tsx, src/components/stats/board/custom/retention.test.tsx, src/components/stats/board/custom/rx.test.tsx, src/components/stats/board/custom/people.test.tsx, src/components/stats/board/custom/ops.test.tsx, src/lib/analytics/board/docKey.test.ts, src/lib/analytics/board/summary.test.ts, src/lib/analytics/board/revenue.test.ts, src/lib/analytics/board/patients.test.ts, src/lib/analytics/board/retention.test.ts, src/lib/analytics/board/rx.test.ts, src/lib/analytics/board/people.test.ts, src/lib/analytics/board/ops.test.ts, src/lib/payload/board/summary.test.ts, src/lib/payload/board/revenue.test.ts, src/lib/payload/board/patients.test.ts, src/lib/payload/board/retention.test.ts, src/lib/payload/board/rx.test.ts, src/lib/payload/board/people.test.ts, src/lib/payload/board/ops.test.ts, src/workers/stats/jobs.test.ts
- TDD: required — design.md §11 그대로. (1) 90 · 95: registry 항목 · 주간 회의 틀(8개) · 운영·예약 위 4칸 둘째 `예약 안 옴률 ({month})` = c93 pick '안 옴률'(c93 모델에 stat4 alt 칸을 더함) · c90 · c95 모델과 이 둘만 쓰던 셈 · 검사 칸 · 시험 자료를 지우고, 97 · 9 · 12개를 박은 시험(registry · models/index · pack · StatsBoard · Checklist · ReportTab · templates)을 95 · 8 · 11로 고친다. (2) registry: 27 flags에 'l', [?] 글 6 · 22 · 53a · 55를 notes.md 글로. (3) 원장님 열쇠: `docKey.ts`(`docKey(code) = 'd:' + code`, 재방문·이탈 탭 export를 옮김)를 모든 탭 셈 · 검사 · 모델 · 특수 부품이 쓰고, 숫자만 5자리 넘는 원장님 코드(예 '123456')로 탭마다 byDoc 열쇠 · 저장본 검사 통과 · 모델 읽기를 시험한다. (4) 금지 열쇠: `jobs.test.ts:3654` 실패(`rows`)를 칸 이름 바꿈으로 고치고, 이어서 걸리는 `visits`만 AC-10026.2대로 board 답 검사에서 빼는 목록을 따로 둔다(`FORBIDDEN_KEYS` 자체는 고치지 않음). (5) 모으기: `collectAll`이 탭 collect를 감싸고 `collectPatients`가 `bit.mix` 없을 때 던지지 않는 시험 먼저(RED), 그다음 `fixtures/people.ts`를 채워 `models/people.test.ts` 24개를 되살린다. (6) 1회 신환 한 정의(AC-10026.5)는 summary · retention 같은 시험 자료로 두 값을 견준다. (7) AC-10026.4는 `collect/index.test.ts`에 모든 탭 시험 자료를 합친 BoardSources로 모든 항목 모델이 던지지 않고 NaN 없음을 두고, 끝에 board 시험 묶음(`src/components/stats/board` · `src/lib/analytics/board` · `src/lib/payload/board` · `src/workers/stats` · `src/guardrails.test.ts`)과 `npx tsc --noEmit`을 돌려 결과를 보고한다(guardrails는 돌리기만, 고치지 않음). 저장본 board 몸 모양이 바뀌므로 서명 판은 TASK-7 규칙(첫 열기 다시 저장)을 따른다. TASK-20 · 21과 같은 파일을 만지지 않는다

## TASK-23: 검토 고침 (배포 막힘 · HTML 받기 연결 · 비트 PC 저장본 돌아가기 · 시험 관문 · 72 이동 · 원장님 이름 · 기간 줄 불러오기 · 옛 칸 지우기)
- Phase: 4
- REQ: REQ-10027, REQ-10002, REQ-10003, REQ-10022, REQ-10025
- AC: AC-10027.1, AC-10027.2, AC-10027.3, AC-10027.4, AC-10027.5, AC-10027.6, AC-10027.7, AC-10027.8, AC-10027.9, AC-10027.10, AC-10002.3
- Files: .vercelignore, scripts/build-board-viewer.test.ts, src/components/stats/StatsScreen.tsx, src/components/stats/StatsScreen.test.tsx, src/components/stats/viewMode.test.tsx, src/components/stats/viewMode.calendar.test.tsx, src/components/stats/loadPlan.ts, src/components/stats/loadPlan.test.ts, src/components/stats/LoadControls.tsx, src/components/stats/LoadControls.test.tsx, src/components/stats/board/useBoardSources.ts, src/components/stats/board/useBoardSources.test.ts, src/components/stats/board/PeriodLine.tsx, src/components/stats/board/PeriodLine.test.tsx, src/components/stats/board/renderCard.tsx, src/components/stats/board/renderCard.test.tsx, src/components/stats/board/BoardCard.tsx, src/components/stats/board/BoardCard.test.tsx, src/components/stats/board/BoardToc.tsx, src/components/stats/board/BoardToc.test.tsx, src/components/stats/board/custom/index.tsx, src/components/stats/board/custom/summary.tsx, src/components/stats/board/custom/summary.test.tsx, src/components/stats/board/custom/revenue.tsx, src/components/stats/board/custom/revenue.test.tsx, src/components/stats/board/export/download.ts, src/components/stats/board/export/download.test.ts, src/components/stats/uisarang/UisStats.test.tsx, src/components/uisarang/placement.test.tsx, src/components/stats/StatsToc.tsx, src/components/stats/StatsToc.test.tsx, src/components/stats/sections/**, src/components/stats/tabs/**, src/components/stats/PeriodCard.tsx, src/components/stats/PeriodCard.test.tsx, src/components/stats/SourcePicker.tsx, src/components/stats/SourcePicker.test.tsx, src/components/admin/compare/CompareStats.test.tsx, src/components/autoUpload/runUpload.ts, src/components/autoUpload/runUpload.test.ts, helper/src/Precheck.Core/Stats/StatsRows.cs, src/components/settings/CashFloatSetting.test.tsx, src/components/settings/InstallFilesCard.test.tsx, src/components/settings/viewMode.test.tsx, src/components/settings/StatsBoardSettings.tsx, src/components/settings/StatsBoardSettings.test.tsx, src/vercel-config.test.ts, src/components/autoUpload/runUpload.snapshot.test.ts, src/components/stats/board/custom/retention.tsx, src/components/stats/board/GroupBlock.tsx, src/components/stats/board/RxBanner.tsx, src/components/stats/board/StatsBoard.tsx, src/components/stats/board/StatsBoard.test.tsx, src/components/stats/board/SummaryRow.tsx
- Tests: scripts/build-board-viewer.test.ts, src/components/stats/StatsScreen.test.tsx, src/components/stats/viewMode.test.tsx, src/components/stats/viewMode.calendar.test.tsx, src/components/stats/loadPlan.test.ts, src/components/stats/board/useBoardSources.test.ts, src/components/stats/board/PeriodLine.test.tsx, src/components/stats/board/renderCard.test.tsx, src/components/stats/board/BoardCard.test.tsx, src/components/stats/board/BoardToc.test.tsx, src/components/stats/board/custom/summary.test.tsx, src/components/stats/board/custom/revenue.test.tsx, src/components/stats/board/export/download.test.ts, src/components/stats/uisarang/UisStats.test.tsx, src/components/uisarang/placement.test.tsx, src/components/stats/sections/PeriodSummary.test.tsx, src/components/stats/sections/ReportSection.test.tsx, src/components/autoUpload/runUpload.test.ts, src/app/theme.test.ts, src/components/ui/classes.test.ts, src/components/settings/CashFloatSetting.test.tsx, src/components/settings/InstallFilesCard.test.tsx, src/components/settings/viewMode.test.tsx, src/vercel-config.test.ts, src/components/autoUpload/runUpload.snapshot.test.ts, src/components/stats/board/StatsBoard.test.tsx
- TDD: required — design.md §12 그대로. 끝난 TASK-20 · 21 · 22와 파일이 겹치는 것은 그 TASK가 끝나서다(Phase 4 혼자 돈다). (1) `.vercelignore` 시험은 `scripts/build-board-viewer.test.ts`에 더한다. (2) `setExportSource`는 StatsScreen 시험이 [HTML로 받기]로 받은 BoardSources 목록의 기간 열쇠(q30d · m01~m12 · ytd)와 내려갈 때 null을 본다. (3) 비트 PC 저장본 돌아가기는 `useBoardSources` 시험(Worker null → 저장본 합계)과 StatsScreen 시험(불러온 뒤에도 12달 줄 읽음)으로. (4) `theme.test.ts` · `classes.test.ts`는 돌리기만 하고 고치지 않는다(코드를 규칙에 맞춤). 의사랑 두 시험은 새 탭 틀 기준 글로 고치되 보는 것(엑셀 카드 자리 · 하는 일)은 같다. (5) 옛 칸 지우기 전 `git grep`으로 앱 코드 부름 0을 확인하고 지운 목록을 커밋 글에 적는다. `src/components/stats/tabs/**`는 StatsToc를 부르는 시험만 고친다. (6) `StatsRows.cs`는 주석만(SQL · 동작 그대로, dotnet 시험 돌릴 필요 없음 — 빌드만). (7) 끝에 board 시험 묶음 · StatsScreen을 그리는 시험(viewMode · viewMode.calendar · UisStats · placement) · theme · classes · `npx tsc --noEmit`을 돌려 결과를 보고한다.

## TASK-24: 보고 탭 다른 달 고르기
- Phase: 5
- REQ: REQ-10028
- AC: AC-10028.1, AC-10028.2, AC-10028.3, AC-10028.4
- Files: src/components/stats/board/report/templates.ts, src/components/stats/board/report/templates.test.ts, src/components/stats/board/report/ReportTab.tsx, src/components/stats/board/report/ReportTab.test.tsx, src/components/stats/StatsScreen.tsx, src/components/stats/StatsScreen.test.tsx, docs/mockups/stats-board/index.html, docs/mockups/stats-board/notes.md
- Tests: src/components/stats/board/report/templates.test.ts, src/components/stats/board/report/ReportTab.test.tsx, src/components/stats/StatsScreen.test.tsx
- TDD: required — design.md §13 그대로. 앞 TASK가 다 끝나 혼자 돈다. ReportTab 시험은 고르기 칸 옵션(새 달부터 10달 · 저장 안 됨 disabled) · 고르면 per = 'month' · 버튼 눌림 없음 · 기간 글 · 버튼을 누르면 `다른 달`로 돌아감, StatsScreen 시험은 고른 달의 미리 보기가 저장본 그 달 board로 그려지고 파일 이름이 그 달인지 본다.

## TASK-25: 그림 고침 둘 (매출 증감 원인 가로 막대 · 카드 안 나눠 보기 칸 줄 넘김)
- Phase: 5
- REQ: REQ-10029, REQ-10030
- AC: AC-10029.1, AC-10029.2, AC-10029.3, AC-10029.4, AC-10029.5, AC-10030.1, AC-10030.2, AC-10030.3
- Files: src/components/stats/board/viz/Charts.tsx, src/components/stats/board/viz/Viz.tsx, src/components/stats/board/viz/Viz.test.tsx, src/types/statsBoard.ts, src/components/stats/board/models/retention.ts, src/components/stats/board/models/retention.test.ts, docs/mockups/stats-board/tabs-wrap.html
- Tests: src/components/stats/board/viz/Viz.test.tsx, src/components/stats/board/models/retention.test.ts
- TDD: required — design.md §14 · §15 그대로. TASK-24와 파일이 겹치지 않아 함께 돈다. 시험은 네 줄 이름 · 막대 방향(x가 가운데 줄 왼쪽/오른쪽) · 길이 비례 · 숫자 글(만 원 · 원 · 0원 · 부호) · 합계 굵게 · S 글자 없음 · NaN/무한 0 · 단계 3개 미만 null · rect의 transform-origin을 본다.

## TASK-26: 마우스를 대면 숫자 · 뜻
- Phase: 7
- REQ: REQ-10031, REQ-10034
- AC: AC-10031.1, AC-10031.2, AC-10031.3, AC-10031.4, AC-10034.3
- Files: src/components/stats/board/glossary.ts, src/components/stats/board/glossary.test.ts, src/components/stats/board/viz/Charts.tsx, src/components/stats/board/viz/Blocks.tsx, src/components/stats/board/viz/Table.tsx, src/components/stats/board/viz/Viz.test.tsx, src/components/stats/board/viz/Table.test.tsx
- Tests: src/components/stats/board/glossary.test.ts, src/components/stats/board/viz/Viz.test.tsx, src/components/stats/board/viz/Table.test.tsx
- TDD: required — design.md §16 그대로, §19 표에서 근거가 `viz/Table.tsx`인 줄도 바꾼다. TASK-28(Viz.tsx · statsBoard.ts · Blocks.tsx)이 합쳐진 뒤 다른 Phase 7 TASK와 함께 돈다. 시험은 뜻 글 그대로 · termTip 뒤 괄호 빼기 · 그림마다 title 글 모양 · 선 그림 세로 칸 수 = x 수 · 표 머리 title · 환자 값 없음을 본다. SVG `<title>` 글이 다른 파일 시험(getByText)을 깨면 고치지 말고 보고한다(TASK-37이 고침).

## TASK-27: 원장님 탭 — 치료사 카드 빼기 · 쉬운 말 · 쉬운 그림
- Phase: 6
- REQ: REQ-10032, REQ-10034, REQ-10035
- AC: AC-10032.4, AC-10034.3, AC-10034.5, AC-10034.6, AC-10035.2
- Files: src/components/stats/board/models/people.ts, src/components/stats/board/models/people.test.ts, src/components/stats/board/models/index.ts, src/components/stats/board/models/index.test.ts, src/components/stats/board/custom/people.tsx, src/components/stats/board/custom/people.test.tsx, src/components/stats/board/collect/people.ts, src/components/stats/board/collect/people.test.ts, src/components/stats/board/collect/index.test.ts, src/components/stats/board/fixtures/people.ts
- Tests: src/components/stats/board/models/people.test.ts, src/components/stats/board/custom/people.test.tsx, src/components/stats/board/collect/people.test.ts
- TDD: required — design.md §17 · §19-C(models/people · custom/people 자리) · §20(57 · 53c · 54 · 55 · 52 · 53a). 61~67이 없다는 시험 이름에 AC-10015.6 · AC-10032.1을 넣는다. `sentences`가 필요 없는 카드만 맡는다(이 TASK는 TASK-28과 함께 돈다). registry.ts는 TASK-30이 고친다.

## TASK-28: 문장 그림 꼴 · 핵심 요약 글 · 비율 변화 글
- Phase: 6
- REQ: REQ-10035, REQ-10034
- AC: AC-10035.1, AC-10034.6, AC-10034.7, AC-10030.4
- Files: src/types/statsBoard.ts, src/components/stats/board/viz/Viz.tsx, src/components/stats/board/viz/Sentences.tsx, src/components/stats/board/viz/Sentences.test.tsx, src/components/stats/board/export/summaryLines.ts, src/components/stats/board/export/summaryLines.test.ts, src/components/stats/board/format.ts, src/components/stats/board/format.test.ts, src/components/stats/board/Delta.tsx, src/components/stats/board/Delta.test.tsx, src/components/stats/board/BoardCard.tsx, src/components/stats/board/BoardCard.test.tsx, src/components/stats/board/renderCard.tsx, src/components/stats/board/renderCard.test.tsx, src/components/stats/board/viz/Blocks.tsx
- Tests: src/components/stats/board/viz/Sentences.test.tsx, src/components/stats/board/export/summaryLines.test.ts, src/components/stats/board/format.test.ts, src/components/stats/board/Delta.test.tsx
- TDD: required — 내 폴더에서 먼저 한다(TASK-26 · 31~36이 이 꼴을 쓴다).

## TASK-29: 저절로 저장 이어 하기
- Phase: 6
- REQ: REQ-10036
- AC: AC-10036.1, AC-10036.2, AC-10036.3
- Files: src/components/autoUpload/runUpload.ts, src/components/autoUpload/runUpload.snapshot.test.ts, src/lib/autoUpload/plan.ts, src/lib/autoUpload/plan.test.ts, src/types/snapshot.ts, src/lib/storage/snapshots.ts, src/lib/storage/snapshots.test.ts
- Tests: src/components/autoUpload/runUpload.snapshot.test.ts, src/lib/autoUpload/plan.test.ts
- TDD: required — design.md §21. 비트 읽기 범위 · 서버로 가는 값은 늘지 않는다.

## TASK-30: 항목 목록 글 · 치료사 항목 빼기 · 원장님 위 칸
- Phase: 6
- REQ: REQ-10032, REQ-10034
- AC: AC-10032.1, AC-10032.2, AC-10032.3, AC-10034.1, AC-10034.2, AC-10034.3, AC-10034.4
- Files: src/components/stats/board/registry.ts, src/components/stats/board/registry.test.ts, src/components/stats/board/SummaryRow.tsx, src/components/stats/board/SummaryRow.test.tsx, src/components/stats/board/report/Checklist.tsx, src/components/stats/board/report/Checklist.test.tsx, src/components/stats/board/report/templates.test.ts
- Tests: src/components/stats/board/registry.test.ts, src/components/stats/board/SummaryRow.test.tsx, src/components/stats/board/report/Checklist.test.tsx
- TDD: required — design.md §17(registry · SummaryRow) · §19 표 가운데 근거가 registry.ts인 줄 모두(제목 · 도움말 · 묶음 · 위 칸 이름 · 탭 이름). 다른 파일 시험이 제목 글로 깨지면 고치지 말고 보고한다(TASK-37).

## TASK-31: 요약 탭 쉬운 말 · 그림
- Phase: 7
- REQ: REQ-10034, REQ-10035
- AC: AC-10034.1, AC-10034.5, AC-10034.6, AC-10035.2
- Files: src/components/stats/board/models/summary.ts, src/components/stats/board/models/summary.test.ts, src/components/stats/board/custom/summary.tsx, src/components/stats/board/custom/summary.test.tsx, src/components/stats/board/fixtures/summary.ts
- Tests: src/components/stats/board/models/summary.test.ts, src/components/stats/board/custom/summary.test.tsx
- TDD: required — §19-A(models/summary · custom/summary 자리) · §20(101 · 85 · 13 가운데 이 파일에 있는 것).

## TASK-32: 매출 탭 쉬운 말 · 그림 · 카드 7 문장
- Phase: 7
- REQ: REQ-10033, REQ-10034, REQ-10035
- AC: AC-10033.1, AC-10033.2, AC-10033.3, AC-10034.1, AC-10034.6, AC-10035.2
- Files: src/components/stats/board/models/revenue.ts, src/components/stats/board/models/revenue.test.ts, src/components/stats/board/custom/revenue.tsx, src/components/stats/board/custom/revenue.test.tsx, src/components/stats/board/fixtures/revenue.ts
- Tests: src/components/stats/board/models/revenue.test.ts, src/components/stats/board/custom/revenue.test.tsx
- TDD: required — §18 · §19-A(models/revenue · custom/revenue 자리) · §20(13 · 9 · 85 가운데 이 파일에 있는 것).

## TASK-33: 환자 탭 쉬운 말 · 그림
- Phase: 7
- REQ: REQ-10034, REQ-10035
- AC: AC-10034.2, AC-10034.6, AC-10035.2
- Files: src/components/stats/board/models/patients.ts, src/components/stats/board/models/patients.test.ts, src/components/stats/board/custom/patients.tsx, src/components/stats/board/custom/patients.test.tsx, src/components/stats/board/fixtures/patients.ts
- Tests: src/components/stats/board/models/patients.test.ts, src/components/stats/board/custom/patients.test.tsx
- TDD: required — §19-B(models/patients · custom/patients 자리) · §20(25 · 83 · 19 · 34 · 37 · 36 가운데 이 파일에 있는 것).

## TASK-34: 재방문 탭 쉬운 말 · 그림
- Phase: 7
- REQ: REQ-10034, REQ-10035
- AC: AC-10034.2, AC-10034.5, AC-10034.6, AC-10035.2, AC-10035.3
- Files: src/components/stats/board/models/retention.ts, src/components/stats/board/models/retention.test.ts, src/components/stats/board/custom/retention.tsx, src/components/stats/board/custom/retention.test.tsx, src/components/stats/board/fixtures/retention.ts
- Tests: src/components/stats/board/models/retention.test.ts, src/components/stats/board/custom/retention.test.tsx
- TDD: required — §19-B(models/retention · custom/retention 자리) · §20(36 · 37 · 31 · 34 · 41 · 39 가운데 이 파일에 있는 것). 31 머리 글에 `{k}번째 치료에`를 꼭 넣는다(AC-10034.7이 읽음).

## TASK-35: 진료·처방 탭 쉬운 말 · 그림
- Phase: 7
- REQ: REQ-10034, REQ-10035
- AC: AC-10034.3, AC-10034.5, AC-10034.6, AC-10035.2
- Files: src/components/stats/board/models/rx.ts, src/components/stats/board/models/rx.test.ts, src/components/stats/board/custom/rx.tsx, src/components/stats/board/custom/rx.test.tsx, src/components/stats/board/fixtures/rx.ts
- Tests: src/components/stats/board/models/rx.test.ts, src/components/stats/board/custom/rx.test.tsx
- TDD: required — §19-C(models/rx · custom/rx 자리) · §20(44 · 49 · 9 가운데 이 파일에 있는 것).

## TASK-36: 운영·예약 탭 쉬운 말 · 그림
- Phase: 7
- REQ: REQ-10034, REQ-10035
- AC: AC-10034.3, AC-10034.6, AC-10035.2
- Files: src/components/stats/board/models/ops.ts, src/components/stats/board/models/ops.test.ts, src/components/stats/board/custom/ops.tsx, src/components/stats/board/custom/ops.test.tsx, src/components/stats/board/fixtures/ops.ts
- Tests: src/components/stats/board/models/ops.test.ts, src/components/stats/board/custom/ops.test.tsx
- TDD: required — §19-C(models/ops · custom/ops 자리) · §20(70 · 77 · 85 가운데 이 파일에 있는 것).

## TASK-37: 합친 뒤 다른 파일 시험 · 화면 확인
- Phase: 8
- REQ: REQ-10034
- AC: AC-10034.1, AC-10034.2, AC-10034.3
- Files: src/components/stats/board/BoardCard.test.tsx, src/components/stats/board/StatsBoard.test.tsx, src/components/stats/board/export/ReportView.test.tsx, src/components/stats/board/export/ReportView.tsx, src/components/stats/board/report/ReportTab.test.tsx, src/components/stats/board/report/templates.test.ts, src/components/stats/StatsScreen.test.tsx, src/components/stats/viewMode.calendar.test.tsx, e2e/stats-board.spec.ts, e2e/stats-board-export.spec.ts, specs/stats-board/known-failures.md, src/components/stats/board/GroupBlock.test.tsx, src/components/stats/board/report/Preview.test.tsx, src/lib/autoUpload/plan.snapshot.test.ts
- Tests: src/components/stats/board/StatsBoard.test.tsx, src/components/stats/board/export/ReportView.test.tsx
- TDD: exempt — 앞 TASK들이 바꾼 글 · 카드 수를 다른 파일 시험에 맞추는 일이다(새 동작 없음). 바꾼 뒤 board 시험 전체 · tsc · lint · build를 돌린다.

## TASK-38: 카드 7 작은 글 조사
- Phase: 8
- REQ: REQ-10033
- AC: AC-10033.1
- Files: src/components/stats/board/models/revenue.ts, src/components/stats/board/models/revenue.test.ts
- Tests: src/components/stats/board/models/revenue.test.ts
- TDD: required — AC-10033.1 2줄 작은 글 끝 `{₩(B)}예요` → `{₩(B)}이에요` 한 곳만. TASK-37과 파일이 겹치지 않는다.

## TASK-39: 비율 변화 이번 값 · 카드 17 문장 · 카드 7 작은 글 0 마디
- Phase: 9
- REQ: REQ-10037
- AC: AC-10037.1, AC-10037.2, AC-10037.3
- Files: src/types/statsBoard.ts, src/components/stats/board/format.ts, src/components/stats/board/format.test.ts, src/components/stats/board/models/revenue.ts, src/components/stats/board/models/revenue.test.ts
- Tests: src/components/stats/board/format.test.ts, src/components/stats/board/models/revenue.test.ts
- TDD: required — design.md §23.

## TASK-40: 카드 37 빈 그림 · 카드 54 주 이름 · 카드 101 꼬리 글
- Phase: 9
- REQ: REQ-10037
- AC: AC-10037.4, AC-10037.5, AC-10037.6
- Files: src/components/stats/board/models/retention.ts, src/components/stats/board/models/retention.test.ts, src/components/stats/board/models/people.ts, src/components/stats/board/models/people.test.ts, src/components/stats/board/models/summary.ts, src/components/stats/board/models/summary.test.ts
- Tests: src/components/stats/board/models/retention.test.ts, src/components/stats/board/models/people.test.ts, src/components/stats/board/models/summary.test.ts
- TDD: required — design.md §23.

## TASK-41: 위 칸 읽기 이름 · 기간 글 · 선 그림 눈금
- Phase: 9
- REQ: REQ-10037
- AC: AC-10037.5, AC-10037.7, AC-10037.8
- Files: src/components/stats/board/SummaryRow.tsx, src/components/stats/board/SummaryRow.test.tsx, src/components/stats/board/PeriodLine.tsx, src/components/stats/board/PeriodLine.test.tsx, src/components/stats/board/export/ReportView.tsx, src/components/stats/board/export/ReportView.test.tsx, src/components/stats/board/report/Preview.tsx, src/components/stats/board/report/Preview.test.tsx, src/components/stats/board/report/ReportTab.tsx, src/components/stats/board/report/ReportTab.test.tsx, src/components/stats/board/viz/Charts.tsx, src/components/stats/board/viz/Viz.test.tsx
- Tests: src/components/stats/board/SummaryRow.test.tsx, src/components/stats/board/PeriodLine.test.tsx, src/components/stats/board/viz/Viz.test.tsx
- TDD: required — design.md §23. 내 폴더에서 한다.

## TASK-42: 카드 101 도움말
- Phase: 10
- REQ: REQ-10037
- AC: AC-10037.9
- Files: src/components/stats/board/registry.ts, src/components/stats/board/registry.test.ts
- Tests: src/components/stats/board/registry.test.ts
- TDD: required — 도움말 한 줄. 내 폴더에서 한다.

## TASK-43: 선 그림 끝 이름표 · 카드 54 머리 글
- Phase: 11
- REQ: REQ-10037
- AC: AC-10037.10, AC-10037.11
- Files: src/components/stats/board/viz/Charts.tsx, src/components/stats/board/viz/Viz.test.tsx, src/components/stats/board/models/people.ts, src/components/stats/board/models/people.test.ts
- Tests: src/components/stats/board/viz/Viz.test.tsx, src/components/stats/board/models/people.test.ts
- TDD: required — design.md §23. 내 폴더에서 한다.

## TASK-44: 화면에 밀린 run도 같은 날 이어 하기
- Phase: 12
- REQ: REQ-10038
- AC: AC-10038.1, AC-10038.2
- Files: src/components/autoUpload/AutoUpload.tsx, src/components/autoUpload/AutoUpload.test.tsx
- Tests: src/components/autoUpload/AutoUpload.test.tsx
- TDD: required — design.md §24. AC-2501.8 시험 하나의 기대가 바뀐다(거짓 → 참). 내 폴더에서 한다.

## TASK-45: 쉬는 화면은 통로를 비켜 줌
- Phase: 12
- REQ: REQ-10039
- AC: AC-10039.1, AC-10039.2, AC-10039.3, AC-10039.4, AC-10039.5, AC-10039.6, AC-10039.7, AC-10039.8
- Files: src/components/claim/bitLane.ts, src/components/claim/bitLane.test.ts, src/components/claim/useBridge.ts, src/components/claim/useBridge.test.ts, src/lib/bridge/workerSink.ts, src/lib/bridge/workerSink.test.ts, src/components/calendar/useCalendarWorker.ts, src/components/calendar/useCalendarWorker.test.ts
- Tests: src/components/claim/bitLane.test.ts, src/components/claim/useBridge.test.ts, src/lib/bridge/workerSink.test.ts, src/components/calendar/useCalendarWorker.test.ts
- TDD: required — design.md §24. 지금 useBridge · bitLane · workerSink · 예약 시험(차례 · 빌려주기 · 보는 중 · 60초)이 그대로 통과해야 한다.

## TASK-46: 저절로 올리기가 통로 바람을 쥠
- Phase: 13
- REQ: REQ-10039
- AC: AC-10039.9
- Files: src/components/autoUpload/AutoUpload.tsx, src/components/autoUpload/AutoUpload.test.tsx
- Tests: src/components/autoUpload/AutoUpload.test.tsx
- TDD: required — design.md §24. TASK-45(bitLane wantBackground)를 합친 뒤 내 폴더에서 한다.

## TASK-47: 마지막 검토 뒤 고침 — 예약 갱신 · 쉼 끝 · 숨은 탭 · 구글 시트 · 깸 줄
- Phase: 14
- REQ: REQ-10039
- AC: AC-10039.10, AC-10039.11, AC-10039.12, AC-10039.13, AC-10039.14
- Files: src/components/claim/useBridge.ts, src/components/claim/useBridge.test.ts, src/lib/bridge/workerSink.ts, src/lib/bridge/workerSink.test.ts, src/components/calendar/useCalendarWorker.ts, src/components/calendar/useCalendarWorker.test.ts, src/components/gsheet/auto/sheetAuto.ts, src/components/gsheet/auto/GoogleSheetAuto.tsx, src/components/gsheet/auto/GoogleSheetAuto.test.tsx
- Tests: src/components/claim/useBridge.test.ts, src/lib/bridge/workerSink.test.ts, src/components/calendar/useCalendarWorker.test.ts, src/components/gsheet/auto/GoogleSheetAuto.test.tsx
- TDD: required — design.md §24 TASK-47.

## TASK-48: 비트 PC 보고 탭 '다른 달'을 불러오기 전에도
- Phase: 15
- REQ: REQ-10040
- AC: AC-10040.1, AC-10040.2, AC-10040.3, AC-10040.4
- Files: src/components/stats/StatsScreen.tsx, src/components/stats/StatsScreen.test.tsx, src/components/stats/viewMode.test.tsx
- Tests: src/components/stats/StatsScreen.test.tsx, src/components/stats/viewMode.test.tsx
- TDD: required — design.md §25.

## TASK-49: 매출 질문 셋을 해시 잇기로 · 도우미 0.18.1
- Phase: 16
- REQ: REQ-10041, REQ-10042
- AC: AC-10041.1, AC-10041.2, AC-10041.3, AC-10041.4, AC-10041.5, AC-10042.1, AC-10042.2
- Files: helper/src/Precheck.Core/Stats/StatsSql.cs, helper/tests/Precheck.Core.Tests/Stats/MoneyHash.test.cs, helper/tests/Precheck.Core.Tests/Stats/StatsSql.test.cs, helper/tests/Precheck.Core.Tests/Stats/StatsExtra.test.cs, helper/tests/Precheck.Core.Tests/Stats/StatsReport.test.cs, helper/tests/Precheck.Core.Tests/Calendar/CalendarTargets.test.cs, helper/tests/Precheck.Core.Tests/Revenue/RevenueCommands.test.cs, helper/tests/Precheck.Core.Tests/Sheet/SheetCommands.test.cs, helper/tests/Precheck.Core.Tests/Sunap/SunapTargets.test.cs, helper/tests/Precheck.Core.Tests/HelperStatsSpeed/HelperStatsSpeedSql.test.cs, helper/tests/helper-stats-speed.dotnet.test.ts, helper/tests/stats-rows.dotnet.test.ts, helper/Directory.Build.props, src/lib/bridge/versions.ts, src/lib/bridge/handshake.test.ts, src/lib/bridge/protocol.test.ts, helper/tests/build.test.ts, helper/tests/input-wiring.dotnet.test.ts
- Tests: helper/tests/Precheck.Core.Tests/Stats/MoneyHash.test.cs, helper/tests/Precheck.Core.Tests/Stats/StatsSql.test.cs, helper/tests/Precheck.Core.Tests/Stats/StatsExtra.test.cs, helper/tests/Precheck.Core.Tests/HelperStatsSpeed/HelperStatsSpeedSql.test.cs, helper/tests/Precheck.Core.Tests/Revenue/RevenueDays.test.cs, src/lib/bridge/handshake.test.ts, src/lib/bridge/protocol.test.ts, helper/tests/build.test.ts
- TDD: required — design.md §26. 도우미 C# 시험은 `PATH="$HOME/.dotnet:$PATH"`로 net10, 끝에 net48 빌드. AC-10041.4의 매출 탭 어림 합 시험은 `MoneyHash.test.cs`에 둔다(`RevenueDays.test.cs`는 다시 돌리기만).

## TASK-50: 보고 탭 주차별 치료 현황 종이 되살리기
- Phase: 17
- REQ: REQ-10043
- AC: AC-10043.1, AC-10043.2, AC-10043.3, AC-10043.4
- Files: src/components/stats/StatsScreen.tsx, src/components/stats/injPaper.test.tsx
- Tests: src/components/stats/injPaper.test.tsx
- TDD: required — design.md §27. 새 시험 파일 하나(지금 StatsScreen 시험의 가짜 · 도움 함수를 본떠 만든다). `StatsScreen.test.tsx` · `viewMode.test.tsx`가 그대로 통과해야 한다.

## TASK-51: 원장님 체크 칸 — 상태 · 줄 · 카드 모델
- Phase: 17
- REQ: REQ-10044
- AC: AC-10044.1, AC-10044.2, AC-10044.3, AC-10044.4, AC-10044.5, AC-10044.9
- Files: src/types/statsBoard.ts, src/components/stats/board/doctorSkip.ts, src/components/stats/board/doctorSkip.test.ts, src/components/stats/board/DoctorCheckRow.tsx, src/components/stats/board/DoctorCheckRow.test.tsx, src/components/stats/board/StatsBoard.tsx, src/components/stats/board/StatsBoard.test.tsx, src/components/stats/board/renderCard.tsx, src/components/stats/board/renderCard.test.tsx, src/components/stats/board/SummaryRow.tsx, src/components/stats/board/SummaryRow.test.tsx, src/components/stats/board/models/*.ts, src/components/stats/board/models/skip.test.ts, src/components/stats/board/custom/*.tsx, src/components/stats/board/fixtures/*.ts
- Tests: src/components/stats/board/doctorSkip.test.ts, src/components/stats/board/DoctorCheckRow.test.tsx, src/components/stats/board/StatsBoard.test.tsx, src/components/stats/board/renderCard.test.tsx, src/components/stats/board/SummaryRow.test.tsx, src/components/stats/board/models/skip.test.ts
- TDD: required — design.md §28. 지금 모델 · custom · StatsBoard 시험이 그대로 통과해야 한다(skip 없음 = 지금과 같음).

## TASK-52: 원장님 체크 칸 — 화면 잇기 · 보고 · PDF · HTML · 주차별 종이
- Phase: 18
- REQ: REQ-10044
- AC: AC-10044.6, AC-10044.7, AC-10044.8, AC-10044.9
- Files: src/components/stats/StatsScreen.tsx, src/components/stats/docSkipWiring.test.tsx, src/components/stats/board/report/Preview.tsx, src/components/stats/board/report/Preview.test.tsx, src/components/stats/board/report/ReportTab.tsx, src/components/stats/board/report/ReportTab.test.tsx, src/components/stats/board/export/html.ts, src/components/stats/board/export/html.test.ts, src/components/stats/board/export/download.ts, src/components/stats/board/export/download.test.ts, src/components/stats/board/export/ReportView.tsx, src/components/stats/board/export/ReportView.test.tsx, src/components/stats/board/export/viewer.tsx, src/components/stats/board/export/viewer.test.tsx, src/components/stats/board/export/css.ts, src/components/stats/board/export/summaryLines.ts, src/components/stats/board/export/summaryLines.test.ts, src/components/stats/report/InjWeekSection.tsx, src/components/stats/report/InjWeekSection.test.tsx
- Tests: src/components/stats/docSkipWiring.test.tsx, src/components/stats/board/report/Preview.test.tsx, src/components/stats/board/export/html.test.ts, src/components/stats/board/export/ReportView.test.tsx, src/components/stats/board/export/viewer.test.tsx, src/components/stats/board/export/summaryLines.test.ts, src/components/stats/report/InjWeekSection.test.tsx
- TDD: required — design.md §28 화면 잇기. TASK-50 · TASK-51을 합친 뒤 한다.

## TASK-53: 진료·처방 탭 처방 묶음 카드
- Phase: 19
- REQ: REQ-10045
- AC: AC-10045.1, AC-10045.2, AC-10045.3, AC-10045.4, AC-10045.5
- Files: src/components/stats/board/GroupEditCard.tsx, src/components/stats/board/GroupEditCard.test.tsx, src/components/stats/StatsScreen.tsx, src/components/stats/groupEditWiring.test.tsx, e2e/treatment-trend-privacy.spec.ts
- Tests: src/components/stats/board/GroupEditCard.test.tsx, src/components/stats/groupEditWiring.test.tsx
- TDD: required — design.md §29. `TreatmentGroupEditor`는 고치지 않고 그대로 부른다. `StatsScreen.test.tsx` · `viewMode.test.tsx` · `injPaper.test.tsx` · `docSkipWiring.test.tsx`가 그대로 통과해야 한다. `e2e/treatment-trend-privacy.spec.ts`(묶음 저장 요청 칸 검사, AC-1213.4 · AC-3713.1/2)는 탭 이름 `진료·처방` · 고치기 제목 `처방 묶음 · 묶음 고치기`로만 고친다(실제 Supabase가 있어야 돌아 이 PC에서는 형식 검사 `npx tsc --noEmit -p .`만).

## TASK-54: 좁은 카드 가로 막대 두 줄
- Phase: 19
- REQ: REQ-10046
- AC: AC-10046.1, AC-10046.2
- Files: src/components/stats/board/viz/Blocks.tsx, src/components/stats/board/viz/HBars.test.tsx, src/components/stats/board/viz/Viz.test.tsx
- Tests: src/components/stats/board/viz/HBars.test.tsx
- TDD: required — design.md §30. 지금 `Viz.test.tsx`의 가로 막대 시험(막대 길이 · 값 글)이 그대로 통과해야 한다(class를 보는 시험이 있어 바뀌면 그 줄만 고친다). jsdom은 컨테이너 쿼리를 계산하지 않으므로, 합친 뒤 본 창이 ssk-screen-check 하네스로 원장님 탭 1024 · 1440 사진을 찍어 `scrollWidth ≤ innerWidth`와 작은 카드 막대 두 줄을 확인한다(AC-10046.2).

## TASK-55: 종이 안내 글 · 제목 초점 한 번 옮김 (검토 뒤 다듬기)
- Phase: 20
- REQ: REQ-10045
- AC: AC-10045.6, AC-10045.7
- Files: src/components/stats/report/InjWeekSection.tsx, src/components/stats/report/InjWeekSection.test.tsx, src/components/stats/board/GroupEditCard.tsx, src/components/stats/board/GroupEditCard.test.tsx, e2e/treatment-trend-privacy.spec.ts
- Tests: src/components/stats/report/InjWeekSection.test.tsx, src/components/stats/board/GroupEditCard.test.tsx
- TDD: required — design.md §29 '12-06 검토 뒤'. 글 둘의 시험 기대값을 바꾸고, 초점 시험에 `preventScroll`을 본다. e2e는 주석만(옛 '처방' 탭 설명 → 진료·처방 · 처방 묶음).

## TASK-56: 원장님별 총 투여량 이름 · 건수 · 한 번 평균
- Phase: 21
- REQ: REQ-10047
- AC: AC-10047.1, AC-10047.2, AC-10047.3
- Files: src/components/stats/board/models/people.ts, src/components/stats/board/models/people.test.ts, src/components/stats/board/custom/people.tsx, src/components/stats/board/custom/people.test.tsx, src/components/stats/board/registry.ts
- Tests: src/components/stats/board/models/people.test.ts, src/components/stats/board/custom/people.test.tsx
- TDD: required — design.md §31. 모델 칸 글(n > 0 · n = 0 · q null)과 머리 글 · 꼬리 글, registry 제목 · 도움말 글은 people.test.ts(지금 AC-10034.3 머리 글 시험의 기대값도 새 글로), 두 줄 그리기(dose만 · fresh 그대로 · ` · ` 없는 글 한 줄)는 custom/people.test.tsx. 표 방향(원장님 줄)과 머리 `원장님`도 people.test.ts(지금 AC-10034.3 표 머리 기대값도 새 글로). registry 제목 · 도움말은 `registry.test.ts`가 design.md §19 표로 보므로 그 시험은 고치지 않는다(§19 표를 고친 것이 RED).

## TASK-57: 원장님 색 12가지 — 토큰 · 그림 색 차례 · 주차별 종이 열 색
- Phase: 22
- REQ: REQ-10048
- AC: AC-10048.1, AC-10048.2, AC-10048.3
- Files: src/app/globals.css, src/app/theme.test.ts, src/components/ui/classes.test.ts, src/components/stats/board/viz/Charts.tsx, src/components/stats/board/viz/Series.test.tsx, src/components/stats/report/InjWeekPaper.tsx, src/components/stats/report/InjWeekPaper.test.tsx, src/components/stats/report/InjRatePaper.test.tsx, src/components/stats/report/InjRatePaper.cohort.test.tsx
- Tests: src/app/theme.test.ts, src/components/ui/classes.test.ts, src/components/stats/board/viz/Series.test.tsx, src/components/stats/report/InjWeekPaper.test.tsx, src/components/stats/report/InjRatePaper.test.tsx, src/components/stats/report/InjRatePaper.cohort.test.tsx
- TDD: required — design.md §32 '색'. `theme.test.ts`는 통계 화면 색 토큰 표 `ST_COLOR_TOKENS`에 `st-doc-1`~`st-doc-12`를 더하고 '통계 화면 st-* 19색' 시험 이름 글을 31색으로 하며(지금 토큰 값 시험은 그대로 지나야 함), AC-10048.1 끝 문장 시험을 더한다 — 지금 `tailwindCss([...])` · `utility(css, selector)` 도우미로 실제 Tailwind를 돌려 `.text-st-doc-12` · `.stroke-st-doc-10` · `.fill-st-doc-10` 규칙이 `color: var(--st-doc-12)` · `stroke: var(--st-doc-10)` · `fill: var(--st-doc-10)`을 담는지 본다. `classes.test.ts`는 `ST_COLORS`에 `st-doc-1`~`st-doc-12`를 더하고(text · bg · border), `ST_TOKEN_UTILITY`가 `fill-st-*` · `stroke-st-*`를 잡으므로 `STATS_SCREEN_CLASSES`에 `fill-st-doc-*` · `stroke-st-doc-*` 열둘씩만 더한다(다른 st-* 토큰의 fill · stroke는 그대로 막힘 — 시험 하나로 `fill-st-f90`이 여전히 잡힘을 본다). 그 뒤 AC-204.6 규칙 시험이 Charts.tsx · InjWeekPaper.tsx를 지나야 한다. `Series.test.tsx`(새 파일): `SERIES` 열두 칸이 `text-st-doc-{n}` · `bg-st-doc-{n}` 차례이고 모두 다르며 `seriesAt(12)`가 1번, 선 그림 셋째 줄 `g`가 `text-st-doc-3`. 종이 시험 세 파일은 `CAT` 목록 · `bg-cat-1` · `bg-cat-2` · `bg-cat-1/28` 원장님 색 기대값을 `st-doc-*` 열 색으로 바꾸고, 원장님 열 분 종이의 점 색이 열 가지 모두 다름을 더한다(`FATE_BG` · `text-cat-5` 기대값은 그대로). `sections/DoctorBars.tsx` `CAT_FILL`은 고치지 않는다(범위 밖).

## TASK-58: 표 두 줄 칸 · 칸 풍선 · 12줄 · 원장님 칸 색표 · 이름 안 끊는 막대 · 특수 부품 c55 · c60
- Phase: 22
- REQ: REQ-10049
- AC: AC-10049.1, AC-10049.2, AC-10049.3, AC-10049.4, AC-10049.5, AC-10049.6, AC-10049.7, AC-10049.8
- Files: src/types/statsBoard.ts, src/components/stats/board/viz/Table.tsx, src/components/stats/board/viz/Table.test.tsx, src/components/stats/board/viz/Blocks.tsx, src/components/stats/board/viz/HBars.test.tsx, src/components/stats/board/viz/Viz.test.tsx, src/components/stats/board/custom/people.tsx, src/components/stats/board/custom/people.test.tsx
- Tests: src/components/stats/board/viz/Table.test.tsx, src/components/stats/board/viz/HBars.test.tsx, src/components/stats/board/viz/Viz.test.tsx, src/components/stats/board/custom/people.test.tsx
- TDD: required — design.md §32 '타입' · '그리기'. 타입(`split` · `tips` · `keepNames` · `docRows` · `RatesData` · `GoalsData`)은 이 TASK만 고친다(Phase 23 모델 TASK가 씀). `Table.test.tsx`: AC-10002.8 시험 셋을 12줄 · `12줄만 보기`로 바꾸고(25줄 → 12줄 + `모두 보기 (25)`, 12줄이면 단추 없음, 13줄이면 단추), 두 줄 칸(숫자 칸 윗줄 font-semibold · 이름 칸 윗줄 보통 · 아랫줄 text-caption text-st-muted · ` · ` 없는 칸 한 줄 · split 없으면 그대로), 줄 세우기가 첫 숫자로 되는지, tips가 줄 세우기 뒤에도 그 칸을 따라가는지, `split: true` 표는 값 칸이 모두 `–` · `0.0%`인 줄도 남기고(mode 'report' fallback · [표로 보기] 모두) split 없는 표는 지금처럼 접는지를 본다(AC-10049.1). `Viz.test.tsx`: `docRows` 칸 색표(이름 칸 w-23 · truncate · title, 칸 `3.0` · `29.6%`, title `{줄} · {칸} · {글}` · `… · 없음`)와 `docRows` 없음은 지금 기대값 그대로, mode 'report'에서 custom이 split fallback 표를 두 줄로 그리는지. `HBars.test.tsx`: `keepNames` 줄 class(좁을 때 이름 nowrap · 값 ml-auto · 막대 전체 폭, 넓을 때 지금 세 칸)와 없음은 지금 그대로. `custom/people.test.tsx`: 열쇠 넷, LineTable이 `split`을 따름(fresh 표도 split이면 두 줄 · dose도 split 없으면 한 줄), tips title, `c55:rates`(머리 · 막대 폭 · 병원 전체 굵게 · bg-st-ink-2 · null 값 글만 · 모양이 아니면 fallback), `c60:goals`(머리 · 초록 · title · 모양이 아니면 fallback), 저장소를 부르지 않음. 지금 Viz · Table · HBars 시험은 기대값을 바꾼 줄 말고 그대로 지나야 한다. jsdom은 컨테이너 쿼리를 계산하지 않으므로 class로 본다.

## TASK-59: 원장님 한 분이면 원장님 탭 접기 · 다섯 분부터 위 칸 큰 세 분 + 그 밖
- Phase: 22
- REQ: REQ-10052
- AC: AC-10052.1, AC-10052.2, AC-10052.3, AC-10052.4
- Files: src/components/stats/board/StatsBoard.tsx, src/components/stats/board/StatsBoard.test.tsx, src/components/stats/board/SummaryRow.tsx, src/components/stats/board/SummaryRow.test.tsx
- Tests: src/components/stats/board/StatsBoard.test.tsx, src/components/stats/board/SummaryRow.test.tsx
- TDD: required — design.md §32 '화면'. 한 분 판단은 `data.slices.people?.single === true`로 읽는다(지금 `StatsBoard.test.tsx` 자료는 `slices: {}`라 한 분 아님으로 그대로 지나야 함). `StatsBoard.test.tsx`: `slices.people.single: true`를 얹은 자료면 원장님 탭 숫자 1 · 탭 머리 `카드 1개 · 묶음 1개` · 왼쪽 묶음 목록 `환자·매출` 하나(숫자 1) · 안내 카드 글 그대로 · 위 칸 group 없음 · 그린 카드는 c60 하나, 다른 탭 숫자 · 보고 탭은 그대로, single 거짓이면 체크로 한 분만 남겨도 카드 15장 · 위 칸 그대로(`boardItems`도 직접 시험). `SummaryRow.test.tsx`(cardModel 가짜 그대로): 지금 'AC-10032.2: … 원장님이 넷 이상이면 네 칸 모두 그린다' 시험(`withDoctors(5)` → `원장 A~D 매출`, 옛 동작)은 원장님 네 분 자료(`withDoctors(4)`)로 바꿔 지금 기대값을 두고, 다섯 분 시험을 새로 더해 `원장 A · B · C 매출` + `그 밖 2분 매출`을 본다(AC-10037.7의 `withDoctors(5)` → `원장님 위 4칸`은 칸이 넷이라 그대로 지남). 그리고 보이는 원장님 다섯 · 열 분 → 칸 넷(값 큰 세 분 · 같은 값은 병원 차례 · `그 밖 2분 매출` · `그 밖 7분 매출` 값 합 · 변화 합 · 비율), 나머지에 변화 null이 하나면 넷째 변화 없음, 매출 칸이 있는 원장님이 셋보다 적으면(예 둘) 그 둘이 값 차례로 앞 · 셋째 자리는 매출 칸 없는 원장님 병원 차례 `–` · 그 밖 k = 보이는 수 − 3, 카드 50에 stat4가 없으면 병원 차례 앞 세 분 + 그 밖 모두 `–`, `진료의 미지정`은 세지 않음, 체크로 빼서 네 분이 되면 지금 `{doc1}~{doc4}`, 칸 누르면 `c50`. 시험 자료의 원장님 이름은 시험 파일 안에서 지어낸다(`fixtures/people.ts`는 Phase 23 TASK-61 몫이라 고치지 않음). 지금 StatsBoard 시험과, 위에서 바꾸는 한 시험 말고의 SummaryRow 시험은 그대로 지나야 한다.

## TASK-60: 재방문·끊김 탭 — 신환 행방 표 · 원장님 한 분 · 예약 지킴 원장님별 탭
- Phase: 23
- REQ: REQ-10051
- AC: AC-10051.1, AC-10051.2, AC-10051.3
- Files: src/components/stats/board/models/retention.ts, src/components/stats/board/models/retention.test.ts
- Tests: src/components/stats/board/models/retention.test.ts
- TDD: required — design.md §32 '모델 — 재방문 탭'. TASK-58(`TableModel.split`)을 합친 뒤 내 폴더에서 한다. c34 표(머리 · 줄 차례 · 첫 칸 `{이름} · 신환 {n}명` · 맨 아래 `전체 · 신환 {n}명` · split · 체크로 뺀 분 없음), single이면 `원장님 한 분` 모델(의사랑이 이김 — 판단은 `data.slices.people?.single === true`, 시험 자료는 `retentionBoard`에 `slices.people.single: true`를 얹어 만든다; 지금 `retentionBoard`는 `slices: { retention }`뿐이라 people 조각이 없어 한 분 아님으로 보고 지금 시험이 그대로 지나야 함), c39 원장님 두 분 → 탭 둘 · 체크로 한 분만 남김(skip) → 탭 단추 없이 `치료별` 막대가 viz · 묶음 없음 + 원장님 한 분 → null. 지금 c34 문장 줄 시험은 새 표 기대값으로 바꾸고, `models/skip.test.ts`(TASK-61 몫)는 이 변화로 깨지지 않는다(SKIP_C는 원장님 둘이 남음).

## TASK-61: 원장님 탭 카드 모델 — 막대 · 원장님 줄 표 · 칸 색표 · 특수 부품 자료
- Phase: 23
- REQ: REQ-10050
- AC: AC-10050.1, AC-10050.2, AC-10050.3, AC-10050.4, AC-10050.5, AC-10050.6, AC-10050.7, AC-10050.8, AC-10050.9, AC-10050.10, AC-10050.11
- Files: src/components/stats/board/models/people.ts, src/components/stats/board/models/people.test.ts, src/components/stats/board/models/skip.ts, src/components/stats/board/models/skip.test.ts, src/components/stats/board/fixtures/people.ts
- Tests: src/components/stats/board/models/people.test.ts, src/components/stats/board/models/skip.test.ts
- TDD: required — design.md §32 '모델 — 원장님 탭'. TASK-58(타입 · `RatesData` · `GoalsData`)을 합친 뒤 내 폴더에서 한다. `doctorCard` 밖에서 한 분 판단을 새로 읽게 되면 `data.slices.people?.single === true`로 읽는다(`doctorCard` 안 `p.single`은 그대로). c52 tips 시험은 불러온 달 · 신환 0명 → `그 달 신환 없음`, 불러오지 않은 달 → 칸 `–` · tip null을 둘 다 본다. `people.test.ts`: c24 가로 막대(글 `{n}명 · {p}%` · keepNames · compare null), c52 · c53a · c53b 원장님 줄 표(머리 · 칸 글 · split · c52 tips), c53a 머리 글이 값 있는 원장님만, c53d split, c57 · c54 다섯 분 → heat(docRows · cols · 값) · 네 분 → 선, c55 custom 자료 · fallback · tips, c60 두 분 → `c60:goals`(목표 없음 · 숫자 모름 · 채움) · 한 분 → progress. 지금 AC-10034.3 c52 · c53b 칸 글 시험(`{n}% ({b}명 중 {a}명)` 정규식)과 c53a · c52 표 머리 `달` 기대값은 새 글로 바꾼다. `skip.test.ts`: c24 '체크 푼 원장님 조각' 시험을 '막대 글 p가 다 센 합으로 나눔 · 뺀 원장님 줄 없음 · max는 빼기 전 가장 큰 값'으로, '이미 max가 있는 비율 막대' 목록에서 c55를 빼고 c55 탭 그림이 `c55:rates`이고 `병원 전체` 줄 글이 skip과 상관없이 같음을 더하고, AC-10050.11의 다섯 분 문턱 시험(원장님 다섯 분 자료 · 한 분 뺌)을 더한다. 원장님 다섯 · 열 분 자료가 필요하면 `fixtures/people.ts`에 지어낸 이름 상수를 더한다. 합친 뒤 본 창이 ssk-screen-check 하네스로 원장님 탭 1 · 3 · 10분 × 1440 · 1024 사진을 찍어 가로 넘침 0 · 카드 밖 넘침 0을 확인한다(design.md §32 위험).

## TASK-62: 묶음 고르기 — 타입 · 브라우저 기억 · c55 · c54 도움말
- Phase: 24
- REQ: REQ-10053
- AC: AC-10053.4, AC-10053.12, AC-10053.16
- Files: src/types/statsBoard.ts, src/components/stats/board/groupPick.ts, src/components/stats/board/groupPick.test.ts, src/components/stats/board/registry.ts, src/components/stats/board/registry.test.ts
- Tests: src/components/stats/board/groupPick.test.ts, src/components/stats/board/registry.test.ts
- TDD: required — design.md §33 '타입' · '기억' · '도움말 글'. 타입(`GroupPicks` · `BoardCtx.picks` · `GroupPick` · `OnGroupPick` · tabs `pick`)은 이 TASK만 고친다(Phase 25 세 TASK가 씀). `groupPick.test.ts`(새 파일, `doctorSkip.test.ts`를 본뜸): 열쇠 이름 `ssk-stats-group-pick`, `cleanPicks`(객체 아님 · 배열 · null · 글자 → {}, 값이 배열 아닌 칸 버림, 글자 아닌 칸 버림), `readGroupPick`(없음 · 깨진 JSON · getItem이 던짐 → {}), `writeGroupPick`(setItem이 던져도 조용함), `nextPicks`(그 카드 = 저장된 이름 가운데 all에 없는 것 + chosen · all 밖의 기억 이름(이 기간 없음 묶음 이름 등)이 남음 · 다른 카드 칸 그대로 · 넘긴 객체를 바꾸지 않음), `useGroupPick`(처음 그림 {} → 그린 뒤 저장소 값, onPick이 상태와 저장소를 같이 바꿈, 저장소가 막혀도 상태는 바뀜), 저장소 밖 네트워크를 부르지 않음. `registry.test.ts`는 design.md §19-C c55 · c54 도움말 '바꿀 글'을 고친 것이 RED이므로 시험 파일은 고치지 않아도 된다(registry.ts의 두 `how`만 notes.md 글로 바꿔 GREEN). 지금 registry · 타입을 쓰는 시험이 그대로 지나야 한다(`npx tsc --noEmit -p .` 포함).

## TASK-63: 묶음 고르기 — c55 · c54 모델(고르기 목록 · 고른 묶음 · pick 자료)
- Phase: 25
- REQ: REQ-10053
- AC: AC-10053.1, AC-10053.2, AC-10053.3, AC-10053.4, AC-10053.17
- Files: src/components/stats/board/models/people.ts, src/components/stats/board/models/people.test.ts, src/components/stats/board/fixtures/people.ts
- Tests: src/components/stats/board/models/people.test.ts
- TDD: required — design.md §33 '모델'. TASK-62(타입)를 합친 뒤 내 폴더에서 한다. `people.test.ts`: 목록 차례(주사 → 도수 → 나머지 받은 차례, '주사' · '도수'가 다 든 묶음은 한 번, 같은 이름 둘이면 첫 묶음만) · none(이 기간 신환 + 재진 0)을 c55 · c54 탭 그림 `pick.items`로 본다. picks 없음 · 그 카드 칸 없음 · 겹침 없음(없는 이름 · none 이름만) → c55 앞 3 · c54 앞 2(지금 기대값 그대로), picks가 있으면 고른 묶음만 목록 차례로(고른 이름 차례와 다르게 넣어 봄) — c55 표 머리 · 탭 이름 · 머리 글(고른 첫 묶음) · `c55:rates` 칸, c54 표 머리 · 탭 이름 · 머리 글 · 다섯 분 칸 색표 · `집계 중` tags, 넷 이상 고르면 넷 모두. 고를 수 있는 묶음 0 → NO_GROUPS 그대로. skip과 picks를 같이 줘도 뺀 원장님 줄 없음. AC-10053.17: 원장님 탭 다른 13장 모델이 picks 있음 · 없음에서 같고(toEqual), `models/*.ts` 글 검사로 `picks`를 읽는 곳이 people.ts뿐임을 본다. 시험 자료에 none 묶음 · 두 낱말 묶음이 필요하면 시험 파일 안에서 `p.inj`를 얹거나 `fixtures/people.ts`에 새로 내보내는 상수(지어낸 묶음)로만 더한다 — 그 파일의 기본 자료(기본 groups · 묶음 줄)는 고치지 않는다(`collect/people.test.ts` · `export/ReportView.test.tsx` · `SummaryRow.test.tsx` 등 다른 시험도 씀). 지금 people · skip 시험(c55 · c54 기대값 포함)이 그대로 지나야 한다(`models/skip.test.ts`는 고치지 않음).

## TASK-64: 묶음 고르기 — 고르기 부품 · 탭 줄 · 카드 틀 손잡이
- Phase: 25
- REQ: REQ-10053
- AC: AC-10053.5, AC-10053.6, AC-10053.7, AC-10053.8, AC-10053.9, AC-10053.10
- Files: src/components/stats/board/viz/GroupPicker.tsx, src/components/stats/board/viz/GroupPicker.test.tsx, src/components/stats/board/viz/Viz.tsx, src/components/stats/board/viz/Viz.test.tsx, src/components/stats/board/BoardCard.tsx, src/components/stats/board/BoardCard.test.tsx
- Tests: src/components/stats/board/viz/GroupPicker.test.tsx, src/components/stats/board/viz/Viz.test.tsx, src/components/stats/board/BoardCard.test.tsx
- TDD: required — design.md §33 '고르기 부품'. TASK-62(타입)를 합친 뒤 내 폴더에서 한다. `GroupPicker.test.tsx`(새 파일): 단추 글 `묶음 고르기` · aria-expanded(거짓 → 참) · aria-haspopup · 화살표 그림(aria-hidden)이 닫힘에 돌지 않고 열리면 `rotate-180`(AC-10053.5), 단추 · 창 · 줄 class에 폰 전용 변형(`max-md:` · `md:`)이 없음(AC-10053.9), 열면 role group `보여 줄 묶음` · 머리 글 · items 차례 줄 · 체크 = chosen, none 줄(disabled · 체크 아님 · `이 기간 없음` · title `이 기간 이 묶음을 받은 분이 없어요`), 고른 것 하나면 그 줄 disabled · title `한 개는 남아야 해요`, 체크를 바꾸면 onPick(card, items 차례 새 이름, 고를 수 있는 이름 — none 줄 이름 빠짐) 한 번 · 창 열린 채, 막힌 상자는 onPick 없음, 밖 pointerdown · Esc(단추 초점)로 닫힘 · 창 안 누름은 열린 채, 맨 아래 `이 브라우저에 기억해요`(글만 · 그림(svg) 없음 · text-caption text-st-muted), 소스 검사(저장소 · 쿠키 · console · `fetch(` · `groupPick` import 없음). `Viz.test.tsx`: pick + onPick이면 탭 줄 끝에 단추(탭 하나여도 줄 + 단추), pick 없음 · onPick 없음이면 단추 없음(지금 탭 줄 그대로), 둘째 탭을 고른 뒤 체크를 바꾸면 첫 탭이 보임. `BoardCard.test.tsx`: 손으로 만든 `pick` 칸이 있는 tabs 모델(cardModel 아님 — Phase 25에 c55 · c54 모델은 아직 pick이 없음)로, mode stats에서 onPick을 주면 단추가 있고 누른 체크가 onPick에 닿음, onPick이 없거나(preview · report) 흐린 카드 · [표로 보기]면 단추 없음. 새 클래스는 `src/components/ui/classes.test.ts`(AC-204.6) · 지금 Viz · BoardCard 시험이 그대로 지나야 하고, `npx vitest run scripts/build-board-viewer.test.ts`(꾸러미 막은 글자)도 지나야 한다.

## TASK-65: 묶음 고르기 — 보고 미리 보기 · PDF · 받은 HTML
- Phase: 25
- REQ: REQ-10053
- AC: AC-10053.14, AC-10053.15
- Files: src/components/stats/board/report/ReportTab.tsx, src/components/stats/board/report/ReportTab.test.tsx, src/components/stats/board/report/Preview.tsx, src/components/stats/board/report/Preview.test.tsx, src/components/stats/board/export/html.ts, src/components/stats/board/export/html.test.ts, src/components/stats/board/export/download.ts, src/components/stats/board/export/download.test.ts, src/components/stats/board/export/viewer.tsx, src/components/stats/board/export/viewer.test.tsx, src/components/stats/board/export/ReportView.tsx, src/components/stats/board/export/ReportView.test.tsx
- Tests: src/components/stats/board/report/ReportTab.test.tsx, src/components/stats/board/report/Preview.test.tsx, src/components/stats/board/export/html.test.ts, src/components/stats/board/export/download.test.ts, src/components/stats/board/export/viewer.test.tsx, src/components/stats/board/export/ReportView.test.tsx
- TDD: required — design.md §33 '보고 · 받은 HTML'. TASK-62(타입 · `cleanPicks`)를 합친 뒤 내 폴더에서 한다. 원장님 체크 skip 시험(AC-10044.6 · AC-10044.7)을 본떠: `Preview.test.tsx` picks가 비면 ctx = PREVIEW_CTX 그대로 · 있으면 renderCard가 받은 ctx에 picks(skip과 함께), `ReportTab.test.tsx` picks prop이 미리 보기 ctx와 downloadHtml 인자에 닿음, `download.test.ts` 파일 자료 picks가 받은 값의 새 객체이되 그 의원에 없는 묶음 이름(파일에 담는 기간들의 `clinic.groups[].name`에 없음)은 파일에서 빠지고 남은 이름이 없는 카드 칸은 없으며(받은 차례 그대로), 안 주면 `{}`, `html.test.ts` buildHtml · unpackPayload가 picks를 그대로 둠, `viewer.test.tsx` picks 없음(옛 파일) · 배열 · 글자 · 칸 값이 배열 아님 · 글자 아닌 칸 → 거른 값, `ReportView.test.tsx` 카드 · 핵심 요약에 넘기는 ctx에 payload의 picks가 있고 빈 picks · 칸 없는 자료면 그 칸이 없음(예: `../models` `cardModel` · `summaryLines`를 엿봄 — 같은 Phase의 TASK-63 모델 없이 지나야 하므로 '탭 이름이 고른 묶음'은 보지 않음, 그것은 TASK-66 `groupPickWiring.test.tsx`), `묶음 고르기` 단추가 없음. 지금 보고 · 받기 시험과 `scripts/build-board-viewer.test.ts`(꾸러미에 `localStorage` 글자 없음 — `cleanPicks`만 가져옴)가 그대로 지나야 한다. 꾸러미 시험이 깨지면 고치지 말고 보고한다(design.md §33 위험).

## TASK-66: 묶음 고르기 — 통계 탭 · 통계 화면 잇기
- Phase: 26
- REQ: REQ-10053
- AC: AC-10053.10, AC-10053.11, AC-10053.13, AC-10053.15
- Files: src/components/stats/board/StatsBoard.tsx, src/components/stats/board/StatsBoard.test.tsx, src/components/stats/board/renderCard.tsx, src/components/stats/board/renderCard.test.tsx, src/components/stats/StatsScreen.tsx, src/components/stats/groupPickWiring.test.tsx
- Tests: src/components/stats/board/StatsBoard.test.tsx, src/components/stats/board/renderCard.test.tsx, src/components/stats/groupPickWiring.test.tsx
- TDD: required — design.md §33 '잇기'. Phase 25(TASK-63 · TASK-64 · TASK-65)를 모두 합친 뒤 본 폴더(갈래 feat-stats-board)에서 한다. `StatsBoard.test.tsx`: groupPick 없음 · 빈 picks면 renderCard가 받은 ctx에 picks 칸이 없음(지금 ctx 같음 시험 그대로), picks가 있으면 ctx.picks, hooks.onPick = 받은 onPick. `renderCard.test.tsx`: CardSlot이 처음 ctx를 쥐어도 새 picks로 그 자리에서 다시 그림(AC-10044.9 시험을 본뜸) · 카드 안 탭 줄의 `묶음 고르기` 창이 체크를 바꾼 뒤에도 열린 채(카드 열쇠 그대로), mode stats + hooks만 단추, preview는 단추 없음, `env({ readOnly: true, onReport: undefined })` · mode stats · hooks(onPick 있음)이면 `묶음 고르기` 단추가 있고 체크를 바꾸면 onPick이 불림(AC-10053.13 — 보는 중 카드에도 고르기). `groupPickWiring.test.tsx`(새 파일, `docSkipWiring.test.tsx`의 가짜 · 도움 함수를 본뜸): 저장소에 `ssk-stats-group-pick`이 있으면 그린 뒤 원장님 탭 c55 · c54 탭 이름이 고른 묶음, 체크를 바꾸면 저장소 값이 nextPicks 규칙으로 바뀌고(기억에 있던 이 기간 없음 묶음 이름은 남음) 보고 탭 미리 보기 카드도 같은 묶음, 저장소가 비면 지금 모양, 받은 HTML 보기(`ReportView`, payload.picks 있음)에서 c55 · c54 탭 이름이 고른 묶음이고 `묶음 고르기` 단추가 없음(TASK-65에서 옮김 — 모델과 함께여야 GREEN). `StatsScreen.test.tsx` · `viewMode.test.tsx` · `docSkipWiring.test.tsx` · `injPaper.test.tsx` · `groupEditWiring.test.tsx`가 그대로 지나야 한다. 합친 뒤 본 창이 ssk-screen-check 하네스로 원장님 탭(창 닫힘 · c54 창 엶 · 묶음 고른 뒤) 1440 · 1024 사진을 찍어 가로 넘침 0 · 카드 밖 넘침 0을 확인한다(design.md §33 위험).

## TASK-67: 보고 탭 체크 줄에 주차별 치료 현황 종이 원장님 더하기
- Phase: 27
- REQ: REQ-10054
- AC: AC-10054.1, AC-10054.2, AC-10054.3, AC-10054.4, AC-10054.5
- Files: src/components/stats/board/doctorSkip.ts, src/components/stats/board/doctorSkip.test.ts, src/components/stats/report/InjWeekSection.tsx, src/components/stats/report/InjWeekSection.test.tsx, src/components/stats/StatsScreen.tsx, src/components/stats/docSkipWiring.test.tsx
- Tests: src/components/stats/board/doctorSkip.test.ts, src/components/stats/report/InjWeekSection.test.tsx, src/components/stats/docSkipWiring.test.tsx
- TDD: required — design.md §34. `doctorSkip.test.ts`: `withPaperNames` 차례 · 겹침 · `진료의 미지정` · 빈 글 · 빈 paper(AC-10054.1). `InjWeekSection.test.tsx`: 저장본 종이에 원장님 셋 → `onDoctors`가 그 셋으로 부른 횟수가 한 번(같은 자료로 다시 그려도 더 없음 — 장이 없을 때의 빈 목록 부르기는 따로), 달을 바꿔 원장님이 바뀌면 새 목록, 내려가면 `[]`, `skip` prop이 있어도 부름, `onDoctors` 없으면 지금 시험 그대로(AC-10054.2). `docSkipWiring.test.tsx`(공용 자료 `skipBoard`는 원장님 셋 A · B · C, 고치지 않음 — 종이 자료는 시험 파일 안에서 지어냄): 기간 셋 + 종이에만 있는 원장님 하나 → 보고 탭 체크 줄에 넷(기간 차례 뒤에 종이 이름), 그 체크를 풀면 종이에서 그분이 빠지고 위 체크 줄 꼬리표 `{이름} 빼고 보기`(미리 보기 머리에는 없음), 원장님 탭을 누르자마자(첫 그림) 줄에 셋뿐이고(시험 도구가 누르기를 act로 감싸 효과 뒤 화면만 보므로, `vi.mock('./board/doctorSkip', importOriginal)`로 `useDocSkip`을 감싸 그릴 때마다 받은 names를 적어 두고 탭을 누른 뒤 적힌 모든 목록에 종이 이름이 없는지 본다) 기억에는 그 이름이 남음, 돌아오면 풀린 채(AC-10054.3 · AC-10054.4). 보고 탭에서 기간 셋을 모두 풀고 종이 원장님만 남기면 보고 칸(ReportTab · 미리 보기)이 받은 skip이 `[]`이고 종이 skip에는 셋이 그대로(AC-10054.5). 지금 시험 'AC-10044.8: 위 체크 줄이 없으면(원장님 이름 하나 이하) … 종이는 지금처럼 자기 원장님 체크 줄을 그린다'(기간 0명 + 종이 [원장 A, 원장 C])는 '위 줄에 둘 · 종이 자기 줄 없음'으로 바꾸고(AC-10054.3), '위 줄 없음 → 종이 자기 줄'은 종이 [원장 A, `진료의 미지정`] 자료로 옮겨 남긴다(시험을 지우거나 약하게 하지 않음).

## TASK-68: 주차별 치료 현황 1장 '맨 위 요약' 고르기(병원 전체 · 체크한 원장님만)
- Phase: 28
- REQ: REQ-10055
- AC: AC-10055.1, AC-10055.2, AC-10055.3, AC-10055.4
- Files: src/components/stats/report/injWeekText.ts, src/components/stats/report/injWeekText.test.ts, src/components/stats/report/InjWeekSection.tsx, src/components/stats/report/InjWeekSection.test.tsx
- Tests: src/components/stats/report/injWeekText.test.ts, src/components/stats/report/InjWeekSection.test.tsx
- TDD: required — design.md §35. `injWeekText.test.ts`: `hospitalKpis: true`로 빼고 보기(뺀 이름 하나 · 둘, 나머지 한 분 포함) · 한 분만 보기 · 덜 불러온 달 · 앞 달 없음에서 `kpis`가 skip · only 없는 같은 장의 `kpis`와 같음(AC-10055.1), `hospitalKpis` 없음 · false면 지금 기대 그대로(지금 시험은 고치지 않음), 요약 칸 밖(band · review · rooms · charts · compare)은 `hospitalKpis` 있고 없고가 같음(AC-10055.2). `InjWeekSection.test.tsx`: 뺀 이름이 없으면 `맨 위 요약` 무리 없음, 빼면 `인쇄할 달` 뒤에 무리 · 단추 둘 · 처음 `병원 전체` 눌림, 그때 요약 칸이 병원 이름(앞말 '병원 ') · 병원 합, `체크한 원장님만`을 누르면 지금 기대(남은 합 · 앞말 없음)로 바뀌고 표 · 총평은 그대로, 통계 화면처럼 `skip` prop을 줄 때도 같음, 원장님별 치료율 · 신환 따라가기 장 textContent는 두 고르기에서 같음(AC-10055.2), 저장본 종이(관리자 보기 drawSaved)에서도 칸이 보이고 같게 동작(AC-10055.3), 누르면 `localStorage['ssk-stats-inj-kpi']`가 `'picked'` · `'hospital'`, 저장소에 `'picked'`가 있으면 처음부터 `체크한 원장님만`, 이상한 값이면 `병원 전체`, `getItem`이 던지면 `병원 전체` · `setItem`이 던져도 화면은 고른 값으로 바뀜(AC-10055.4). 이 파일에 `beforeEach(() => localStorage.clear())`를 더하고, 그릴 때는 저장소에 쓰지 않음(지금 setItem 시험 그대로). 지금 시험 'AC-2742.3 · AC-2741.2: 한 분만 체크면…' · 'AC-2742.4: 둘 이상 체크하고 몇 분을 풀면…'의 `kpisOf(week)` 기대는 처음 값이 `병원 전체`라 병원 이름 · 병원 합(예: 6,000,000원 · 10,000,000원)으로 바꾸거나 그 시험 안에서 `체크한 원장님만`을 눌러 지금 기대를 지킨다(지우거나 약하게 하지 않음, 이름에 AC-10055.3 더함). 공용 fixtures는 고치지 않는다.

## TASK-69: 주차별 치료 현황 1장 맨 위 돈 세 칸 = 매출 탭
- Phase: 29
- REQ: REQ-10056
- AC: AC-10056.1, AC-10056.2, AC-10056.3, AC-10056.4, AC-10056.5
- Files: src/components/stats/report/injSales.ts, src/components/stats/report/injSales.test.ts, src/components/stats/report/injWeekText.ts, src/components/stats/report/injWeekText.test.ts, src/components/stats/report/InjWeekSection.tsx, src/components/stats/report/InjWeekSection.test.tsx, src/components/stats/StatsScreen.tsx, src/components/stats/docSkipWiring.test.tsx
- Tests: src/components/stats/report/injSales.test.ts, src/components/stats/report/injWeekText.test.ts, src/components/stats/report/InjWeekSection.test.tsx, src/components/stats/docSkipWiring.test.tsx
- TDD: required — design.md §36. `injSales.test.ts`(AC-10056.1): 한 달 모든 날 줄 → total · daily(버림) · perVisit이 매출 탭 함수(`sumPeriod` · `perVisit` · `Math.floor(total / workDays)`)와 같음, 쉬는 날(접수 0 · 금액 0) 포함 · 진료한 날만 나눗수, `total` 없고 `roughTotal`만 있는 날, 하루 빠짐 · 금액 모르는 날(null) → null, 진료한 날 0 → null, 건수 모르는 날이 있으면 perVisit이 그 날을 뺌, `injSalesSpan`(앞 달 있음 · 없음 · 여러 장 · 빈 목록). `injWeekText.test.ts`: 전체 보기 · `hospitalKpis` 빼고 보기 · 한 분 보기+`hospitalKpis`에서 `hospitalSales`가 돈 세 칸 값 · 대비 · 계산 글 끝 문장을 바꾸고 나머지(칸 이름 · 차례, 요약 칸 넷, band · review · rooms · charts · compare)는 없는 답과 같음, before null → 대비 '–', 덜 불러온 달 총 진료비 글 그대로(AC-10056.2), 체크한 원장님만으로 뺀 장 · 한 분 보기(hospitalKpis 없음) · `hospitalSales` 없음 → 지금과 같음(AC-10056.3). `InjWeekSection.test.tsx`(AC-10056.4): 가짜 `loadSales`가 받은 span, 답이 오면 1장 요약 칸 돈 셋 · 계산 글이 바뀜, 빼고 보기+병원 전체 · 체크한 원장님만(안 바뀜), 그 달 하루 빠짐 → 지금 그대로, 거부 · 던짐 · 배열 아님 → 지금 그대로, `salesRevision`이 바뀌면 다시 부름, `loadSales` 없음 → 부르지 않고 지금 그대로, 장 끝 날이 매출 줄 끝 날보다 하루 늦음(이번 달을 오늘까지 불러옴 · 매출은 어제까지) → 그 장은 지금 그대로 · 같은 답의 앞 달 장은 바뀜. `docSkipWiring.test.tsx`(AC-10056.5): 종이가 보이면 가짜 매출 저장소 `loadDays`가 종이 span으로 불리고 그 답이 1장 요약 칸에 쓰임. 지금 시험은 지우거나 약하게 하지 않는다. 공용 fixtures는 고치지 않는다.
