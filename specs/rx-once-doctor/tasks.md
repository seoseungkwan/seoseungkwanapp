# 작업 분할: 원장님별 1회 신환 환자 (rx-once-doctor)

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`, `- 차례:`.
> 승인되면 Files·Tests에 적힌 경로만 수정할 수 있다. SQL 없음 · 도우미·확장 변경 없음(도우미 판 그대로).
> 시험 이름에는 이 명세의 AC ID를 넣는다. 지금 시험의 기대값을 고칠 때는 이 명세가 바꾸는 모양만 고치고 그 시험 이름에 바꾼 AC ID를 더한다.
> 화면 작업(TASK-3)은 글자를 requirements.md '화면 글자' 그대로, 모양은 `docs/mockups/rx-once-doctor/index.html` 1판 그대로 쓴다(다른 곳은 design.md '시안과 다른 곳'). 끝나면 합성 자료 화면(ssk-screen-check)으로 PC 너비(1440·1024)만 찍어 시안과 견준다.

## 할 순서
- 먼저(코드 작업 아님): 명세 검토 → 승인(`/sdd approve rx-once-doctor` 또는 자동 승인).
- Phase 1 (병렬 3, 파일이 겹치지 않음): TASK-1 Worker 셈 ‖ TASK-2 저장 모양·검사·열쇠 ‖ TASK-3 화면 숫자·두 카드
- 마지막(코드 작업 아님): 셋을 합친 뒤 전체 시험·lint·build 한 번, 합성 자료 화면 찍기, 검토 한 번.

## 공유 약속 지키기
- 세 작업은 design.md '공유 약속'의 이름·형·함수 모양을 글자 그대로 따른다.
- 주인이 아닌 작업은 그 파일(`src/types/monthOnce.ts`·`src/types/payload.ts`·`src/components/stats/pickSet.ts`는 TASK-2, `src/types/analysis.ts`는 TASK-1)의 임시 뼈대를 '공유 약속'과 똑같이 자기 작업 폴더에 만들어 컴파일·시험해도 된다. 뼈대는 커밋하지 않는다(커밋 전 `git status`에 자기 Files만 남긴다). 합치면 주인 것이 들어간다.
  - TASK-3은 `pickKeyOf`가 필요하다(화면 시험의 날 줄 열쇠). 뼈대는 design.md 그대로 `groupKey([...codes, PICK_KEY_MARK])`.
- 합친 뒤 전체 시험을 한 번 돌린다(뼈대와 실제가 다르면 거기서 잡힌다).
- treat-week(갈래 feat-treat-week, 같은 날 진행)와 같은 파일(`validate.ts`·`StatsScreen.test.tsx`·`viewMode.test.tsx`·`AutoUpload.test.tsx`)은 새 함수·새 describe 묶음으로 두고 지금 함수·시험에는 한두 줄만 바꾼다(design.md '위험'). 이 기능은 `plan.ts`·`runUpload.ts`·`StatsScreen.tsx`를 고치지 않는다.

## 사용자 할 일
1. **SQL 없음.** 웹 배포는 사용자가 "배포해"라고 할 때만 한다.
2. **배포 뒤 기다리기**: 처방을 고른 의원은 비트 PC(원장·데스크)에서 그날 처음 웹앱을 열면 저절로 올리기가 지난 12달을 한 번 다시 센다(뒤에서 몇 분, 창을 닫으면 다음 날 처음 열기). 그 전에는 '1회 신환 환자' 카드 [고른 처방 합쳐서]의 지난 달이 '–'와 고르기 바뀜 글, 원장님 칸은 '–'와 원장님 몫 전 글로 보인다. 급하면 통계에서 보는 기간을 [비트에서 불러오기].
3. **다른 의원**: 그 의원 PC가 배포 뒤 웹앱을 열어야 관리자 화면에 원장님 숫자가 보인다. 처방을 고르지 않은 의원이 오늘 이 배포 전에 이미 다시 센 달은 [다른 처방 보기]의 원장님 나눔만 '원장님 몫 전'이다(design.md '위험' — 그 의원 PC [비트에서 불러오기]로 풀림).

## TASK-1: Worker 셈 — onceDoctorOf · aggregate · loadJob
- REQ: REQ-1401
- AC: AC-1401.1, AC-1401.2, AC-1401.3, AC-1401.4, AC-1401.5, AC-1401.6
- Files: src/types/analysis.ts, src/lib/analytics/onceDoctor.ts, src/lib/analytics/onceDoctor.test.ts, src/lib/analytics/aggregate.ts, src/lib/analytics/aggregate.test.ts, src/workers/stats/jobs.ts, src/workers/stats/jobs.test.ts
- Tests: src/lib/analytics/onceDoctor.test.ts, src/lib/analytics/aggregate.test.ts, src/workers/stats/jobs.test.ts
- TDD: required
  - onceDoctorOf: 한 줄 이름 · 두 줄(다른 시) 이른 시 · 시 모름은 뒤 · 같은 시 줄 차례 · 첫 줄 진료의 이름 없음(null·빈 글·표에 없음) → 다음 이름 줄 · 모두 없음·접수 줄 없음 → "진료의 미지정" · p<0 줄 무시 · 다른 날 줄과 섞이지 않음.
  - aggregate: doctorOf 없음 → 지금 결과와 깊게 같음(onceDoctors·doctors 열쇠 없음, picks 있어도). 있음 → 모든 처방 줄(고르지 않은 처방 포함, picks가 비어도) onceDoctors 원장님 둘·미지정 하나 나눔과 합 = 그 줄 newPatients·monthOnce, pickOnce.doctors 합 = pickOnce, 두 고른 처방 같은 날 신환 = 합쳐서 한 분 몫 1명·처방 줄 각각 1명, 신환 0 줄엔 칸 없음, 말일 경계(11-30 또 받음 = 안 셈, 12-01 = 셈), 같은 날 두 줄 하루, 재진 줄 없음, 이름 차례, 0 항목 없음, 주·달 칸 두 칸 없음, 결과에 환자 번호 없음.
  - loadJob: `aggregate`·`toDayPayloads`를 흉내(spy)로 보고 — monthOnce 있음 + extra 있음(v3 이상 답) → 넷째 인자 `{ picks, doctorOf }`(picks null이면 codes [] + doctorOf, doctorOf가 접수 줄 진료의 이름을 돌려줌), v2 답(extra 없음) → doctorOf 없음, monthOnce 없음 → 넷째 인자 없음. toStatsExtra를 앞으로 옮겨도 view·memory·bit(같은 환자 같은 번호)가 지금과 같음. 실제 aggregate로 날 줄 처방 줄 onceDoctors·pickOnce.doctors가 실린 모양 하나.
- 차례: Phase 1

## TASK-2: 저장 모양 — 날 줄 원장님 칸 · 검사 · 줄이기 · 열쇠 판 2
- REQ: REQ-1402, REQ-1403
- AC: AC-1402.1, AC-1402.2, AC-1402.3, AC-1402.4, AC-1403.1, AC-1403.2, AC-1403.3
- Files: src/types/monthOnce.ts, src/types/payload.ts, src/lib/payload/toDayPayloads.ts, src/lib/payload/toDayPayloads.test.ts, src/lib/payload/validate.ts, src/lib/payload/validate.test.ts, src/lib/storage/stats.ts, src/lib/storage/stats.test.ts, src/components/stats/pickSet.ts, src/components/stats/pickSet.test.ts, src/components/autoUpload/AutoUpload.test.tsx
- Tests: src/lib/payload/toDayPayloads.test.ts, src/lib/payload/validate.test.ts, src/lib/storage/stats.test.ts, src/components/stats/pickSet.test.ts, src/components/autoUpload/AutoUpload.test.tsx
- TDD: required
  - toDayPayloads: 칸 줄 onceDoctors·pickOnce.doctors 있음 → 옮김(새 배열, 같은 수) · 이름이 개인정보 모양·빈 글·101자 → "진료의 미지정"으로 바꾸고 원래 미지정과 합침 · 차례 · 칸에 없음 → 열쇠 없음 · monthOnce를 싣지 않는 줄(신환 0)엔 없음 · pickKey null → pickOnce 없음(지금, 처방 줄 onceDoctors는 있음) · 둘째 인자 없음 → 지금 그대로.
  - validate: 받기(두 칸 없음·처방 줄만·pickOnce만·둘 다·미지정 포함) · 거절 표(AC-1402.3 항목마다 한 줄, 처방 줄·pickOnce 두 자리 모두) · 돌려준 값에 모르는 열쇠 없음·넣은 값과 다른 객체.
  - stats: again 빼면 맞는 날 → 원장님 칸 남음 · again 빼도 넘고 원장님 칸 빼면 맞는 날 → 두 원장님 칸만 빠지고 처방 줄 monthOnce·pickOnce 수 남음 · 그래도 넘는 날 → monthOnce·원장님 칸 빠짐 · 그래도 넘으면 실패(지금). 줄인 줄이 다시 `validateDayPayload`를 지남.
  - pickSet: pickKeyOf 모양·판 1 열쇠와 다름·차례/대소문자/겹침 무관 · pickSetOf key = pickKeyOf(codes)(지금 'key = groupKey(codes)' 시험의 기대값을 바꾸고 이름에 AC-1403.2를 더함).
  - AutoUpload.test: 고른 처방을 싣는 시험(AC-4304.4)의 `PICKS.key`를 `pickKeyOf([...])`로 바꾸고 이름에 AC-1403.3을 더함(원장·데스크).
- 차례: Phase 1

## TASK-3: 화면 — onceDoctorsView · ① 원장님별 칸 · ② 원장님별 탭 카드 · 보는 중 [다른 처방 보기]
- REQ: REQ-1404, REQ-1405, REQ-1406, REQ-1407
- AC: AC-1404.1, AC-1404.2, AC-1404.3, AC-1404.4, AC-1404.5, AC-1404.6, AC-1404.7, AC-1405.1, AC-1405.2, AC-1405.3, AC-1405.4, AC-1405.5, AC-1406.1, AC-1406.2, AC-1406.3, AC-1406.4, AC-1406.5, AC-1406.6, AC-1406.7, AC-1407.1, AC-1407.2, AC-1407.3, AC-1407.4, AC-1407.5, AC-1407.6
- Files: src/components/stats/onceDoctorsView.ts, src/components/stats/onceDoctorsView.test.ts, src/components/stats/monthOnceView.ts, src/components/stats/sections/RxMonthOnceSection.tsx, src/components/stats/sections/RxMonthOnceSection.test.tsx, src/components/stats/sections/OnceDoctorsSection.tsx, src/components/stats/sections/OnceDoctorsSection.test.tsx, src/components/stats/sections/StatsSections.tsx, src/components/stats/viewMode.test.tsx, src/components/stats/StatsScreen.test.tsx, src/components/stats/sections/PeriodSummary.test.tsx
- Tests: src/components/stats/onceDoctorsView.test.ts, src/components/stats/sections/RxMonthOnceSection.test.tsx, src/components/stats/sections/OnceDoctorsSection.test.tsx, src/components/stats/viewMode.test.tsx, src/components/stats/StatsScreen.test.tsx, src/components/stats/sections/PeriodSummary.test.tsx
- TDD: required
  - onceDoctorsView: none · 합쳐서(원장님 셋 달마다 합) · 처방 하나(codeKey 같은 첫 줄의 onceDoctors만, 고르지 않은 처방도) · 신환 0인 날 무시 · missing(monthOnceTo 없음 · 그 줄 monthOnce 없음 → 그 달 전부 null / 지난 달 monthOnceTo < 말일 → 신환 셈·1회 null) · old(처방 하나: 그 줄 onceDoctors 없음 / 합쳐서: pickOnce 없음 · 다른 열쇠 · doctors 없음 → 그 달 전부 null) · 이번 달 집계 중 숫자 · 원장님 차례(order 먼저 · 나머지 신환 많은 차례 · 같으면 이름) · 신환 0 원장님 칸 없음 · 합계(null 번짐) · 비율 버림 · 같은 날 뒤 줄 · 범위 끝 오늘 뒤면 어제까지 · 달 칸 글이 monthOnceView와 같음. otherRxOptions: codeKey 묶음 합 · 이름 = 가장 늦은 날 줄 이름(빈 글이면 코드) · 고른 처방 뺌 · 신환 0 처방 없음 · 차례(신환 많은 · 같으면 code) · 기간 밖·오늘 이후 날 안 셈 · 같은 날 뒤 줄.
  - ① RxMonthOnceSection: 칸 있음(원장님 둘 이상, 글자 그대로·숫자·막대 너비 %) · 칸 없음(한 분+미지정 · 자료 없음 · 고른 처방 없음 · 읽는 중 · 읽기 실패) · 단추 바꾸면 원장님 줄·머리 줄 글 바뀜 · old 글 · '–' 칸 · 지금 시험의 날 줄 열쇠를 `pickKeyOf`로 바꿈(지금 기대값은 그대로, 이름에 AC-1403.2를 더함) · [다른 처방 보기](`useReadOnly` 흉내): 보는 중 아님 → 없음 · 보는 중 → 단추 다음 select·안내 글자 그대로·고름 차례·글 · 고르면 처방 하나 표·설명·머리 줄·단추 모두 aria-pressed 거짓 · 단추 누르면 select '' · '' 고르면 합쳐서 · 고른 처방 없음 → 상자 자리에 select, 고르면 표 · 목록 빔 → select 없음 · 기간 바뀌어 빠짐 → 풀림 · 읽는 중·실패 → select 없음 · 쓰기 함수 안 부름.
  - ② OnceDoctorsSection: 글 차례(설명 → 원장님 몫 줄 → 처방 안내 → 단추 → 표 → 아래 글 → 못 센 날 → 원장님 몫 전) · 설명 바뀜 · 머리 줄 원장님 차례 · 칸 네 모양(수 · 신환 0명 · 신환 – · 1회 –) · 집계 중 표·옅은 막대 · 합계 줄 세 모양 · 원장님 칸 없음 상자/글 · 상태 넷(① 카드와 같은 글) · 읽기: active 거짓으로 처음 그리면 안 읽음 → 참이 되면 한 번 → 거짓→참마다 한 번 → [다시 읽기] 한 번 · 늦은 앞 답 버림 · 내려간 뒤 답 무시 · 다시 읽는 동안 앞 고르기로 그림 · 보는 중 select(① 카드와 같은 규칙, 원장님 칸이 그 처방으로 바뀜).
  - StatsSections(StatsScreen.test·viewMode.test·PeriodSummary.test로): 원장님별 탭에 원장님별 카드 다음 새 카드(칸 셋일 때만) · 한 분/기다림/빈 자리/의사랑이면 없음 · 환자 탭 카드에 order가 원장님별 환자·매출 표 차례로 감 · 보는 중 ①·② 같은 카드·[다른 처방 보기]·쓰기 없음(AC-1405.5·AC-1406.7·AC-1407.6), 그 병원 자기 화면엔 select 없음(AC-1407.1) · 탭 카드 차례 시험(PANELS)·제목 수 시험·고른 처방 읽기 수 시험은 새 카드 때문에 바뀌는 곳만 고치고 이름에 AC-1406.1·AC-1406.6을 더함 · 날 줄 열쇠가 `groupKey(codes)`로 박힌 곳(StatsScreen.test `SET`·viewMode.test 1회 신환 날 줄)을 `pickKeyOf`로 바꾸고 이름에 AC-1403.2를 더함.
- 차례: Phase 1
