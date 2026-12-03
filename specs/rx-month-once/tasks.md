# 작업 분할: 1회 신환 환자 (rx-month-once)

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`, `- 차례:`.
> 승인되면 Files·Tests에 적힌 경로만 수정할 수 있다. SQL 하나(TASK-6, 사용자가 붙여 넣음) · 도우미·확장 변경 없음(도우미 판 그대로).
> 시험 이름에는 이 명세의 AC ID를 넣는다. 지금 시험의 기대값을 고칠 때는 이 명세가 바꾸는 모양만 고치고 그 시험 이름에 바꾼 AC ID를 더한다.
> 화면 작업(TASK-3)은 글자를 requirements.md '화면 글자' 그대로, 모양은 `docs/mockups/rx-month-once/index.html` 4판 그대로 쓴다. 끝나면 합성 자료 화면(ssk-screen-check)으로 PC 너비(1440·1024)만 찍어 시안과 견준다.

## 할 순서
- 먼저(코드 작업 아님): 명세 검토 → 승인(`/sdd approve rx-month-once` 또는 자동 승인).
- Phase 1 (병렬 5, 파일이 겹치지 않음): TASK-1 Worker 셈 ‖ TASK-2 저장 모양·검사 ‖ TASK-3 화면 숫자·카드 ‖ TASK-4 저절로 올리기 ‖ TASK-6 데스크 SQL
- Phase 2 (Phase 1을 모두 합친 뒤): TASK-5 통계 화면 불러오기에 고른 처방 싣기
  - 까닭: TASK-3의 카드가 고른 처방을 한 번 더 읽고 환자 탭에 카드가 하나 늘어 `StatsScreen.test.tsx`의 읽기 횟수 시험과 탭 카드 차례 시험(PANELS)이 바뀌고, TASK-5도 같은 파일을 고친다. 그 파일은 TASK-5만 고친다.
  - Phase 1을 합친 뒤 TASK-5가 끝날 때까지 `StatsScreen.test.tsx`는 빨강이 맞다(읽기 횟수·PANELS). 다른 시험 파일은 Phase 1 뒤에도 초록이어야 한다.
- 마지막(코드 작업 아님): 전체 시험·lint·build 한 번, 합성 자료 화면 찍기, 검토 한 번.

## 공유 약속 지키기
- Phase 1 작업은 design.md '공유 약속'의 이름·형·함수 모양을 글자 그대로 따른다.
- 주인이 아닌 작업은 그 파일(`src/types/monthOnce.ts`·`src/types/payload.ts`·`src/lib/payload/toDayPayloads.ts`·`src/components/stats/pickSet.ts`는 TASK-2, `src/types/analysis.ts`·`src/types/stats.ts`·`src/workers/statsClient.ts`는 TASK-1, `src/lib/storage/autoUpload.ts`는 TASK-4)의 임시 뼈대를 '공유 약속'과 똑같이 자기 작업 폴더에 만들어 컴파일·시험해도 된다. 뼈대는 커밋하지 않는다(커밋 전 `git status`에 자기 Files만 남긴다). 합치면 주인 것이 들어간다.
- 합친 뒤 전체 시험을 한 번 돌린다(뼈대와 실제가 다르면 거기서 잡힌다).
- stats-snapshot(갈래 feat-stats-snapshot)과 같은 파일(`plan.ts`·`runUpload.ts`·`AutoUpload.tsx`·`validate.ts` 등)은 새 함수로 두고 지금 함수에는 한두 줄만 더한다(design.md '위험').

## 사용자 할 일 (차례가 중요)
1. **SQL 붙여넣기**: TASK-6이 합쳐진 뒤, 웹을 올리기 전에 한다. Claude가 `supabase/migrations/20261204020000_rx_month_once_desk.sql`을 건넨다. 사용자는 Supabase → SQL Editor에 통째로 붙여 Run한다.
2. **웹 배포**: 사용자가 "배포해"라고 할 때만 한다.
3. **기다리기**: 배포 뒤 비트 PC에서 그날 처음 웹앱을 열면 저절로 올리기가 최근 12달을 한 번 다시 센다(뒤에서, 몇 분 — 5분을 넘을 수 있고 창을 닫으면 다음 날 처음부터). 그 전에는 지난 달이 '–'와 못 센 날 글로 보인다. 급하면 통계에서 보는 기간을 [비트에서 불러오기].
4. **알아 둘 것**: 처방 탭 › 처방 골라 보기에서 고르기를 바꿀 때마다 다음 날 처음 열기에 약 13달치 비트 읽기가 한 번 더 생긴다(뒤에서). 데스크 SQL을 넣은 뒤 첫 열기도 한 번 그렇다.

## TASK-1: Worker 셈 — aggregate · loadJob · requestLoad
- REQ: REQ-4301
- AC: AC-4301.1, AC-4301.2, AC-4301.3, AC-4301.4, AC-4301.5
- Files: src/types/analysis.ts, src/types/stats.ts, src/lib/analytics/aggregate.ts, src/lib/analytics/aggregate.test.ts, src/workers/stats/jobs.ts, src/workers/stats/jobs.test.ts, src/workers/statsClient.ts, src/workers/statsClient.test.ts
- Tests: src/lib/analytics/aggregate.test.ts, src/workers/stats/jobs.test.ts, src/workers/statsClient.test.ts
- TDD: required
  - aggregate: 넷째 인자 없음 → 지금 결과와 깊게 같음(monthOnce·pickOnce 열쇠 없음). 있음 → 말일 경계(11-30 또 받음 = 안 셈, 12-01 = 셈), 다른 처방만 다시 옴 = 셈, 같은 날 두 줄 = 하루, 재진 줄은 셈에 없음, 주·달 칸에 monthOnce 없음. picks: 두 고른 처방 같은 날 신환 = 1명, 대소문자 다른 코드, 그날 없음 = 0·0, 빈 picks = 열쇠 없음.
  - loadJob: `toDayPayloads`를 흉내(spy)로 바꿔 부른 인자를 본다 — monthOnce 있음 → 둘째 인자 `{ lastDone, pickKey }`(closeToday 참·거짓, to < 오늘, picks null → pickKey null), aggregate에 picks codes. 없음 → 둘째 인자 없이 부름(지금 그대로). TASK-2 결과 모양은 여기서 단정하지 않는다. host.load가 메시지의 monthOnce를 넘김.
  - requestLoad: 메시지 모양(picks null·있음, 다른 열쇠 안 감, 없으면 열쇠 없음). 답에 환자 번호가 없음(AC-4301.5).
- 차례: Phase 1

## TASK-2: 저장 모양 — 날 줄 칸 · 검사 · 한도 · 조각 · pickSetOf
- REQ: REQ-4302
- AC: AC-4302.1, AC-4302.2, AC-4302.3, AC-4302.4, AC-4302.5
- Files: src/types/monthOnce.ts, src/types/payload.ts, src/lib/payload/toDayPayloads.ts, src/lib/payload/toDayPayloads.test.ts, src/lib/payload/validate.ts, src/lib/payload/validate.test.ts, src/lib/storage/stats.ts, src/lib/storage/stats.test.ts, src/components/stats/loadPlan.test.ts, src/components/stats/pickSet.ts, src/components/stats/pickSet.test.ts
- Tests: src/lib/payload/toDayPayloads.test.ts, src/lib/payload/validate.test.ts, src/lib/storage/stats.test.ts, src/components/stats/loadPlan.test.ts, src/components/stats/pickSet.test.ts
- TDD: required
  - toDayPayloads: 둘째 인자 없음 = 지금 그대로. 있음 → monthOnceTo = earlier(lastDone, 말일)(달 중간·말일·다음 달 lastDone), 신환 0 줄은 monthOnce 열쇠 없음, pickKey null이면 pickOnce 없음.
  - validate: 받기(세 칸 없음·있음·monthOnceTo = 그날 − 1일) · 거절 표(날짜 모양·범위 밖·monthOnce > newPatients·< once·소수·음수·monthOnceTo 없이 monthOnce/pickOnce·pickOnce 열쇠 더/덜·key 모양·once > newPatients·pickOnce.newPatients > 처방 줄 newPatients 합) · 돌려준 값에 모르는 열쇠 없음.
  - stats: again 빼도 넘는 날 → 처방 줄 monthOnce만 빠지고 monthOnceTo·pickOnce 남음 · `again`이 없고 monthOnce 때문에만 64KB를 넘는 날 → monthOnce만 빠져 저장됨 · 그래도 넘으면 실패(지금 그대로).
  - loadPlan: partSave가 unsure 조각에서도 세 칸을 그대로 둠(once만 빠짐).
  - pickSetOf: 빈 목록 null · 차례·대소문자·겹침이 달라도 같은 key·codes.
- 차례: Phase 1

## TASK-3: 화면 — monthOnceView · '1회 신환 환자' 카드 · 환자 탭 자리
- REQ: REQ-4306, REQ-4307
- AC: AC-4306.1, AC-4306.2, AC-4306.3, AC-4306.4, AC-4307.1, AC-4307.2, AC-4307.3, AC-4307.4, AC-4307.5, AC-4307.6
- Files: src/components/stats/monthOnceView.ts, src/components/stats/monthOnceView.test.ts, src/components/stats/sections/RxMonthOnceSection.tsx, src/components/stats/sections/RxMonthOnceSection.test.tsx, src/components/stats/sections/StatsSections.tsx, src/components/stats/viewMode.test.tsx
- Tests: src/components/stats/monthOnceView.test.ts, src/components/stats/sections/RxMonthOnceSection.test.tsx, src/components/stats/viewMode.test.tsx
- TDD: required
  - monthOnceView: 시안 상태 ready(합쳐서)·rx·zero·missing(날 칸 없음 · 지난 달 monthOnceTo < 말일)·setchanged(다른 key · pickOnce 없음)·none, 합쳐서 missing/setchanged 달은 신환도 null·합계 신환 null, 처방 하나 missing 달은 신환 수 그대로, 이번 달 counting(monthOnceTo < 말일이어도 숫자), 비율 버림, 합계 '–', 달 칸 글(일부 시작·끝·둘 다·두 해·1월), 같은 날 두 줄은 뒤의 것, 범위 끝이 오늘 뒤면 어제까지.
  - 카드: '화면 글자' 따옴표 글 그대로(설명 바뀜·머리 줄 바뀜·합계 세 모양·{p} 버림 뒤 toFixed(1)), 단추 차례·aria-pressed·처음 합쳐서·빠진 처방 → 합쳐서, 막대 너비 %·집계 중 표·옅은 색 이름, 신환 0명 행, 합쳐서 신환 "–" 행, 자료 없음·고른 처방 없음·읽는 중·읽기 실패([다시 읽기]가 readRxPicks를 다시 부름), 처음 그릴 때 readRxPicks 한 번, active 거짓→참이면 readRxPicks를 다시 부르고 그동안 앞 고르기로 보임, active 참→거짓·참 그대로는 안 읽음, 늦은 앞 답은 버림, 내려간 뒤 답은 무시(AC-4307.5).
  - viewMode: 보는 중·아닌 때(원장) 환자 카드 바로 아래 같은 카드, 보는 중 쓰기 없음, 의사랑이면 UisNote만(AC-4307.1·AC-4307.6).
  - `StatsScreen.test.tsx`는 고치지 않는다(TASK-5). 그 파일의 고른 처방 읽기 횟수·PANELS 시험이 이 작업 뒤 빨강이 되는 것은 TASK-5가 맞춘다.
- 차례: Phase 1

## TASK-4: 저절로 올리기 — 표시 두 칸 · (라) 규칙 · 고른 처방 싣기
- REQ: REQ-4304
- AC: AC-4304.1, AC-4304.2, AC-4304.3, AC-4304.4, AC-4304.5
- Files: src/lib/storage/autoUpload.ts, src/lib/storage/autoUpload.test.ts, src/lib/storage/deskUpload.ts, src/lib/storage/deskUpload.test.ts, src/lib/autoUpload/plan.ts, src/lib/autoUpload/plan.test.ts, src/components/autoUpload/runUpload.ts, src/components/autoUpload/runUpload.test.ts, src/components/autoUpload/AutoUpload.tsx, src/components/autoUpload/AutoUpload.test.tsx
- Tests: src/lib/storage/autoUpload.test.ts, src/lib/storage/deskUpload.test.ts, src/lib/autoUpload/plan.test.ts, src/components/autoUpload/runUpload.test.ts, src/components/autoUpload/AutoUpload.test.tsx
- TDD: required
  - 표시: 원장 select 글에 두 칸 · 값 있음/없음/모양 틀림 → 글자/null. 데스크 RPC 줄에 열쇠 있음 → 같은 규칙, 없음 → onceTo·pickKey 열쇠 없음.
  - plan: (라)는 그날 두 번째 열기(throughDay = 어제)에는 없음(같은 표시로 첫 열기에는 있음) · (라) 지난 달 onceTo null·말일 앞 → 새 조각이 그 달 1일부터 · 모두 말일이면 할 일 없음 · undefined 하나라도 → 그 달 안 봄 · 이번 달은 안 봄 · 13달 전 달은 안 봄 · 채울 기간 밖 안 봄 · pickKey 글자와 다른 표시 → 할 달 · pickKey undefined → 고르기 조건 안 봄 · 일 종류·차례 그대로(AC-4304.5).
  - runUpload: 두 requestLoad 인자에 monthOnce(picks 있음·null·undefined → null), planWith의 pickKey 세 경우.
  - AutoUpload: readGroups가 고른 처방을 함께 읽음, 그 읽기만 실패 → picks 없음·다른 묶음 그대로(원장·데스크).
- 차례: Phase 1

## TASK-5: 통계 화면 불러오기에 고른 처방 싣기
- REQ: REQ-4303
- AC: AC-4303.1, AC-4303.2, AC-4307.1
- Files: src/components/stats/StatsScreen.tsx, src/components/stats/StatsScreen.test.tsx, src/components/stats/useStatsWorker.ts, src/components/stats/useStatsWorker.test.ts, src/components/stats/sections/PeriodSummary.test.tsx, src/components/stats/sections/StatsSections.tsx
- Tests: src/components/stats/StatsScreen.test.tsx, src/components/stats/useStatsWorker.test.ts, src/components/stats/sections/PeriodSummary.test.tsx
- TDD: required
  - useStatsWorker.load: picks 있음 → requestLoad에 monthOnce, 없음 → 없음, 비트 요청은 picks를 기다리지 않음.
  - StatsScreen: 탭 카드 차례 시험 PANELS의 환자 탭을 `['환자', '1회 신환 환자']`로 고치고 그 시험 이름에 AC-4307.1을 더한다(TASK-3 카드가 들어온 결과). [비트에서 불러오기] 한 번에 readRxPicks 한 번 더(카드 읽기와 따로) · 나눠 읽기 모든 조각이 같은 picks · 읽기 실패·5초 넘음 → picks null로 불러오기는 그대로 진행. 지금 고른 처방 읽기 횟수 시험(`toHaveBeenCalledTimes`)은 카드(TASK-3)와 이 작업의 읽기를 더한 수로 고치고 이름에 AC-4303.1을 더한다.
  - (합친 뒤 더함) `PeriodSummary.test.tsx` 카드 제목 수 시험(601줄 근처)을 6으로 고치고 이름에 AC-4307.1을 더한다(TASK-3 카드가 들어온 결과). 환자 탭 기다리는 카드(`StatsSections.tsx` waitingCards 'patients')에 '1회 신환 환자' 카드를 더해 다 그려진 탭 카드 차례와 맞춘다(AC-9101.8과 같은 규칙).
- 차례: Phase 2 (Phase 1을 모두 합친 뒤)

## TASK-6: 데스크 SQL — 고른 처방 읽기 정책 · 날 표시 두 칸
- REQ: REQ-4305
- AC: AC-4305.1, AC-4305.2, AC-4305.3
- Files: supabase/migrations/20261204020000_rx_month_once_desk.sql, supabase/rxMonthOnceDesk.rls.test.ts
- Tests: supabase/rxMonthOnceDesk.rls.test.ts
- TDD: required
  - PGlite에 그 앞 모든 migration(파일 이름 차례) + 이 파일. 데스크 자기 병원 고른 처방 읽기 · 다른 병원 0줄 · 넣기·지우기 못 함 · 원장 그대로 · 보는 중 그대로. 함수 칸 다섯·값(칸 있음/없음)·42501·22023·권한. 두 번 붙여 넣기.
- 차례: Phase 1
