# 작업 분할: 통계 카드 '환자가 머문 시간' (c102)

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 같은 Phase의 TASK는 파일이 겹치지 않아 일꾼 여럿이 나란히 한다. 앞 Phase를 합친 뒤 다음 Phase를 시작한다.
> 도우미 시험은 이 PC(윈도)에서 `dotnet test`(vitest 감싸개 `helper/tests/*.dotnet.test.ts`)로 돌린다.
> 도우미 판(`helper/Directory.Build.props`)·웹 `LATEST_HELPER`는 어느 TASK도 올리지 않는다 — 판 낼 때("판 만들어") 0.20.0으로 함께 올린다.
> helper-direct 갈래가 가진 파일(`src/lib/bridge/protocol.ts`·`client.ts`·`handshake.ts`, `LoadControls.tsx`, `CommandTable.cs`, `commands.json`, `csp.ts`, `middleware.ts`)은 고치지 않는다.

# Phase 1

## TASK-1: 도우미 — stats.rows 답 v8에 머문 시간 줄
- REQ: REQ-10901, REQ-10908 (AC-10908.1의 도우미 쪽)
- Files: helper/src/Precheck.Core/Stats/StatsSql.cs, helper/src/Precheck.Core/Stats/StatsRows.cs, helper/src/Precheck.Core/Stats/StatsPayload.cs, helper/tests/Precheck.Core.Tests/Stats/**, helper/tests/stats-rows.dotnet.test.ts, helper/tests/helper-stats-speed.dotnet.test.ts
- Tests: helper/tests/stats-rows.dotnet.test.ts, helper/tests/helper-stats-speed.dotnet.test.ts
- TDD: required
- 메모: 구현 전 `ssk-bit-db-probe`로 `OrcUpdDtm` 칸 모양과 2년 기간 시간을 한 번 본다(design.md '위험'). 지금 `v == 7` 못박기는 8로 바꾸되 v7 열쇠 값·차례가 그대로임을 함께 본다.

## TASK-2: 웹 자료 길 — v8 받기 · 머문 시간 셈 · 합계 검사 · 묻기에 코드 싣기
- REQ: REQ-10902, REQ-10903, REQ-10906 (AC-10906.1·.2), REQ-10908 (AC-10908.2·.3)
- Files: src/workers/stats/helperData.ts, src/workers/stats/helperData.test.ts, src/lib/analytics/board/stays.ts, src/lib/analytics/board/stays.test.ts, src/lib/analytics/board/ops.ts, src/lib/analytics/board/ops.test.ts, src/lib/analytics/board/input.ts, src/lib/analytics/board/patients.ts, src/lib/payload/board/stays.ts, src/lib/payload/board/stays.test.ts, src/lib/payload/board/ops.ts, src/lib/payload/board/ops.test.ts, src/types/stats.ts, src/workers/stats/board.ts, src/workers/stats/board.test.ts, src/workers/stats/jobs.ts, src/workers/statsClient.ts, src/workers/statsClient.test.ts, src/components/stats/useStatsWorker.ts, src/components/stats/useStatsWorker.test.ts, src/lib/bridge/versions.ts
- Tests: src/workers/stats/helperData.test.ts, src/lib/analytics/board/stays.test.ts, src/lib/analytics/board/ops.test.ts, src/lib/payload/board/stays.test.ts, src/lib/payload/board/ops.test.ts, src/workers/stats/board.test.ts, src/workers/statsClient.test.ts, src/components/stats/useStatsWorker.test.ts, src/guardrails.test.ts
- TDD: required
- 메모: `patients.ts`는 카드 19의 신환·90일초진 판정을 꺼내 함께 쓰는 줄만 고친다(카드 19 숫자는 그대로). `versions.ts`는 `STAY_HELPER = '0.20.0'` 한 덩어리만 더한다.

## TASK-3: 고른 코드 병원 설정 — 표 · RLS · 저장 모듈 · 오류 글
- REQ: REQ-10904, REQ-10908 (AC-10908.3의 코드 줄)
- Files: supabase/migrations/20261210100000_stats_stay_codes.sql, supabase/statsStayCodes.rls.test.ts, src/lib/storage/stayCodes.ts, src/lib/storage/stayCodes.test.ts, src/lib/payload/validate.ts, src/lib/payload/validate.test.ts, src/lib/errors.ts, src/lib/errors.test.ts, src/types/errors.ts, src/types/db.ts
- Tests: supabase/statsStayCodes.rls.test.ts, src/lib/storage/stayCodes.test.ts, src/lib/payload/validate.test.ts, src/lib/errors.test.ts
- TDD: required
- 메모: 배포 전 사용자가 SQL Editor에 붙여 넣는다(ssk-supabase-sql). RLS·권한·정책 글은 `stats_doctor_lines`(+ stats_snapshots.sql의 데스크 읽기 정책) 그대로 본뜬다.

# Phase 2

## TASK-4: 카드 c102 화면 — 목록 · 모델 · 코드 띠 · 화면 잇기 · 보고
- REQ: REQ-10905, REQ-10906 (AC-10906.5), REQ-10907
- Files: src/components/stats/board/registry.ts, src/components/stats/board/registry.test.ts, src/components/stats/board/collect/ops.ts, src/components/stats/board/collect/ops.test.ts, src/components/stats/board/models/ops.ts, src/components/stats/board/models/ops.test.ts, src/components/stats/board/custom/ops.tsx, src/components/stats/board/custom/ops.test.tsx, src/components/stats/board/custom/stay.tsx, src/components/stats/board/custom/stay.test.tsx, src/components/stats/board/custom/index.tsx, src/components/stats/board/BoardCard.tsx, src/components/stats/board/BoardCard.test.tsx, src/components/stats/board/stay/**, src/components/stats/board/fixtures/ops.ts, src/components/stats/StatsScreen.tsx, src/components/stats/StatsScreen.test.tsx, src/components/stats/board/StatsBoard.test.tsx, src/components/stats/board/report/Checklist.test.tsx, src/components/stats/board/report/templates.test.ts, src/components/stats/board/report/ReportTab.test.tsx, docs/mockups/stats-board/notes.md, src/components/stats/board/renderCard.test.tsx
- Tests: src/components/stats/board/registry.test.ts, src/components/stats/board/collect/ops.test.ts, src/components/stats/board/models/ops.test.ts, src/components/stats/board/custom/stay.test.tsx, src/components/stats/board/custom/ops.test.tsx, src/components/stats/board/stay/useStayCodes.test.ts, src/components/stats/board/BoardCard.test.tsx, src/components/stats/StatsScreen.test.tsx, src/components/stats/board/StatsBoard.test.tsx, src/components/stats/board/report/Checklist.test.tsx, src/components/stats/board/report/templates.test.ts, src/components/stats/board/report/ReportTab.test.tsx
- TDD: required
- 메모: 화면 글은 시안 글 그대로(requirements.md 따옴표). PC 화면만. 사진 확인은 ssk-screen-check(로그인 없이, 지어낸 자료).

## TASK-5: 저절로 올리기 — 고른 코드로 센 합계 저장 · 서명
- REQ: REQ-10906 (AC-10906.3·.4)
- Files: src/components/autoUpload/runUpload.ts, src/components/autoUpload/runUpload.test.ts, src/components/autoUpload/runUpload.snapshot.test.ts, src/components/autoUpload/AutoUpload.tsx, src/components/autoUpload/AutoUpload.test.tsx, src/components/autoUpload/AutoUpload.snapshot.test.tsx, src/components/stats/snapshot/forSave.ts, src/components/stats/snapshot/forSave.test.ts
- Tests: src/components/stats/snapshot/forSave.test.ts, src/components/autoUpload/runUpload.test.ts, src/components/autoUpload/runUpload.snapshot.test.ts, src/components/autoUpload/AutoUpload.snapshot.test.tsx
- TDD: required
- 메모: `AutoUpload.tsx`는 helper-direct TASK-7도 고친다 — 합칠 때 두 고침을 모두 남긴다.

## TASK-6: 결정 기록
- REQ: REQ-10901, REQ-10904, REQ-10906, REQ-10908
- Files: docs/ADR.md
- TDD: exempt
- 메모: ADR-073 '환자가 머문 시간 — 도우미 v8 내원별 머문 분은 Worker에만 · 병원이 고른 처방 코드는 서버 표 · 합계 숫자만 저장본에'(맥락 · 결정 · 이유 · 대안 · 트레이드오프, ADR-070 꼴). 합칠 때 번호가 겹치면 다음 빈 번호로 바꾸고 명세의 번호도 함께 바꾼다. CLAUDE.md 예외 줄은 더하지 않는다(새 환자 정보 서버 저장 없음).
