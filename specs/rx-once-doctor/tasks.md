# 작업 분할: 원장님별 1회 신환 환자 (rx-once-doctor)

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`, `- 차례:`.
> 승인되면 Files·Tests에 적힌 경로만 수정할 수 있다. SQL 없음 · 도우미·확장 변경 없음(도우미 판 그대로).
> 시험 이름에는 이 명세의 AC ID를 넣는다. 지금 시험의 기대값을 고칠 때는 이 명세가 바꾸는 모양만 고치고 그 시험 이름에 바꾼 AC ID를 더한다.
> 화면 작업(TASK-3)은 글자를 requirements.md '화면 글자' 그대로, 모양은 `docs/mockups/rx-once-doctor/index.html` 1판 그대로 쓴다(다른 곳은 design.md '시안과 다른 곳'). 끝나면 합성 자료 화면(ssk-screen-check)으로 PC 너비(1440·1024)만 찍어 시안과 견준다.

## 할 순서
- 먼저(코드 작업 아님): 명세 검토 → 승인(`/sdd approve rx-once-doctor` 또는 자동 승인).
- Phase 1 (병렬 4, 파일이 겹치지 않음): TASK-1 Worker 셈 ‖ TASK-2 저장 모양·검사·열쇠 ‖ TASK-3 화면 숫자·두 카드 ‖ TASK-4 보는 중 처방 골라 보기
- Phase 2 (Phase 1을 모두 합친 뒤, 기능 폴더에서): TASK-5 보는 중 통계 화면 시험
- Phase 3 (두 기능을 합친 갈래 feat-stats-1204에서, 화면 확인 고침): TASK-6 ④ 안내 줄 글자색 ‖ TASK-7 ② 카드 간격 단계(전체 시험 고침)
- 마지막(코드 작업 아님): 다 합친 뒤 전체 시험·lint·build 한 번, 합성 자료 화면 찍기, 검토 한 번.

## 공유 약속 지키기
- Phase 1 네 작업은 design.md '공유 약속'의 이름·형·함수 모양을 글자 그대로 따른다.
- 주인이 아닌 작업은 그 파일(`src/types/monthOnce.ts`·`src/types/payload.ts`·`src/components/stats/pickSet.ts`는 TASK-2, `src/types/analysis.ts`는 TASK-1)의 임시 뼈대를 '공유 약속'과 똑같이 자기 작업 폴더에 만들어 컴파일·시험해도 된다. 뼈대는 커밋하지 않는다(커밋 전 `git status`에 자기 Files만 남긴다). 합치면 주인 것이 들어간다.
  - TASK-3은 `pickKeyOf`가 필요하다(화면 시험의 날 줄 열쇠). 뼈대는 design.md 그대로 `groupKey([...codes, PICK_KEY_MARK])`.
- 합친 뒤 전체 시험을 한 번 돌린다(뼈대와 실제가 다르면 거기서 잡힌다).
- treat-week(갈래 feat-treat-week, 같은 날 진행)와 같은 파일(`validate.ts`·`StatsScreen.test.tsx`·`viewMode.test.tsx`·`AutoUpload.test.tsx`)은 새 함수·새 describe 묶음으로 두고 지금 함수·시험에는 한두 줄만 바꾼다(design.md '위험'). 이 기능은 `plan.ts`·`runUpload.ts`·`StatsScreen.tsx`를 고치지 않는다.

## 사용자 할 일
1. **SQL 없음.** 웹 배포는 사용자가 "배포해"라고 할 때만 한다.
2. **배포 뒤 기다리기**: 처방을 고른 의원은 비트 PC(원장·데스크)에서 그날 처음 웹앱을 열면 저절로 올리기가 지난 12달을 한 번 다시 센다(뒤에서 몇 분, 창을 닫으면 다음 날 처음 열기). 그 전에는 '1회 신환 환자' 카드 [고른 처방 합쳐서]의 지난 달이 '–'와 고르기 바뀜 글, 원장님 칸은 '–'와 원장님 몫 전 글로 보인다. 급하면 통계에서 보는 기간을 [비트에서 불러오기].
3. **다른 의원**: 그 의원 PC가 배포 뒤 웹앱을 열어야 관리자 화면에 원장님 숫자가 보인다. 처방을 고르지 않은 의원이 오늘 이 배포 전에 이미 다시 센 달은 [다른 처방 보기]의 원장님 나눔만 '원장님 몫 전'이다(design.md '위험' — 그 의원 PC [비트에서 불러오기]로 풀림).

## TASK-1: Worker 셈 — onceDoctorOf · aggregate · loadJob
- REQ: REQ-2301
- AC: AC-2301.1, AC-2301.2, AC-2301.3, AC-2301.4, AC-2301.5, AC-2301.6
- Files: src/types/analysis.ts, src/lib/analytics/onceDoctor.ts, src/lib/analytics/onceDoctor.test.ts, src/lib/analytics/aggregate.ts, src/lib/analytics/aggregate.test.ts, src/workers/stats/jobs.ts, src/workers/stats/jobs.test.ts
- Tests: src/lib/analytics/onceDoctor.test.ts, src/lib/analytics/aggregate.test.ts, src/workers/stats/jobs.test.ts
- TDD: required
  - onceDoctorOf: 한 줄 이름 · 두 줄(다른 시) 이른 시 · 시 모름은 뒤 · 같은 시 줄 차례 · 첫 줄 진료의 이름 없음(null·빈 글·표에 없음) → 다음 이름 줄 · 모두 없음·접수 줄 없음 → "진료의 미지정" · p<0 줄 무시 · 다른 날 줄과 섞이지 않음.
  - aggregate: doctorOf 없음 → 지금 결과와 깊게 같음(onceDoctors·doctors 열쇠 없음, picks 있어도). 있음 → 모든 처방 줄(고르지 않은 처방 포함, picks가 비어도) onceDoctors 원장님 둘·미지정 하나 나눔과 합 = 그 줄 newPatients·monthOnce, pickOnce.doctors 합 = pickOnce, 두 고른 처방 같은 날 신환 = 합쳐서 한 분 몫 1명·처방 줄 각각 1명, 신환 0 줄엔 칸 없음, 말일 경계(11-30 또 받음 = 안 셈, 12-01 = 셈), 같은 날 두 줄 하루, 재진 줄 없음, 이름 차례, 0 항목 없음, 주·달 칸 두 칸 없음, 결과에 환자 번호 없음.
  - loadJob: `aggregate`·`toDayPayloads`를 흉내(spy)로 보고 — monthOnce 있음 + extra 있음(v3 이상 답) → 넷째 인자 `{ picks, doctorOf }`(picks null이면 codes [] + doctorOf, doctorOf가 접수 줄 진료의 이름을 돌려줌), v2 답(extra 없음) → doctorOf 없음, monthOnce 없음 → 넷째 인자 없음. toStatsExtra를 앞으로 옮겨도 view·memory·bit(같은 환자 같은 번호)가 지금과 같음. 실제 aggregate로 날 줄 처방 줄 onceDoctors·pickOnce.doctors가 실린 모양 하나.
- 차례: Phase 1

## TASK-2: 저장 모양 — 날 줄 원장님 칸 · 검사 · 줄이기 · 열쇠 판 2
- REQ: REQ-2302, REQ-2303
- AC: AC-2302.1, AC-2302.2, AC-2302.3, AC-2302.4, AC-2303.1, AC-2303.2, AC-2303.3
- Files: src/types/monthOnce.ts, src/types/payload.ts, src/lib/payload/toDayPayloads.ts, src/lib/payload/toDayPayloads.test.ts, src/lib/payload/validate.ts, src/lib/payload/validate.test.ts, src/lib/storage/stats.ts, src/lib/storage/stats.test.ts, src/components/stats/pickSet.ts, src/components/stats/pickSet.test.ts, src/components/autoUpload/AutoUpload.test.tsx
- Tests: src/lib/payload/toDayPayloads.test.ts, src/lib/payload/validate.test.ts, src/lib/storage/stats.test.ts, src/components/stats/pickSet.test.ts, src/components/autoUpload/AutoUpload.test.tsx
- TDD: required
  - toDayPayloads: 칸 줄 onceDoctors·pickOnce.doctors 있음 → 옮김(새 배열, 같은 수) · 이름이 개인정보 모양·빈 글·101자 → "진료의 미지정"으로 바꾸고 원래 미지정과 합침 · 차례 · 칸에 없음 → 열쇠 없음 · monthOnce를 싣지 않는 줄(신환 0)엔 없음 · pickKey null → pickOnce 없음(지금, 처방 줄 onceDoctors는 있음) · 둘째 인자 없음 → 지금 그대로.
  - validate: 받기(두 칸 없음·처방 줄만·pickOnce만·둘 다·미지정 포함) · 거절 표(AC-2302.3 항목마다 한 줄, 처방 줄·pickOnce 두 자리 모두) · 돌려준 값에 모르는 열쇠 없음·넣은 값과 다른 객체.
  - stats: 처방 줄 onceDoctors만 빼면 맞는 날 → onceDoctors만 빠지고 again·pickOnce.doctors 남음 · 그래도 넘고 again 빼면 맞는 날 → again도 빠지고 처방 줄 monthOnce·pickOnce.doctors 남음 · 그래도 넘는 날 → 처방 줄 monthOnce·pickOnce.doctors 빠지고 pickOnce 열쇠·두 수·monthOnceTo 남음 · 그래도 넘으면 실패(지금). 줄인 줄이 다시 `validateDayPayload`를 지남.
  - pickSet: pickKeyOf 모양·판 1 열쇠와 다름·차례/대소문자/겹침 무관 · pickSetOf key = pickKeyOf(codes)(지금 'key = groupKey(codes)' 시험의 기대값을 바꾸고 이름에 AC-2303.2를 더함).
  - AutoUpload.test: 고른 처방을 싣는 시험(AC-4304.4)의 `PICKS.key`를 `pickKeyOf([...])`로 바꾸고 이름에 AC-2303.3을 더함(원장·데스크).
- 차례: Phase 1

## TASK-3: 화면 — onceDoctorsView · ① 원장님별 칸 · ② 원장님별 탭 카드 · 보는 중 [다른 처방 보기]
- REQ: REQ-2304, REQ-2305, REQ-2306, REQ-2307
- AC: AC-2304.1, AC-2304.2, AC-2304.3, AC-2304.4, AC-2304.5, AC-2304.6, AC-2304.7, AC-2305.1, AC-2305.2, AC-2305.3, AC-2305.4, AC-2305.5, AC-2306.1, AC-2306.2, AC-2306.3, AC-2306.4, AC-2306.5, AC-2306.6, AC-2306.7, AC-2307.1, AC-2307.2, AC-2307.3, AC-2307.4, AC-2307.5, AC-2307.6
- Files: src/components/stats/onceDoctorsView.ts, src/components/stats/onceDoctorsView.test.ts, src/components/stats/monthOnceView.ts, src/components/stats/sections/RxMonthOnceSection.tsx, src/components/stats/sections/RxMonthOnceSection.test.tsx, src/components/stats/sections/OnceDoctorsSection.tsx, src/components/stats/sections/OnceDoctorsSection.test.tsx, src/components/stats/sections/StatsSections.tsx, src/components/stats/viewMode.test.tsx, src/components/stats/StatsScreen.test.tsx, src/components/stats/sections/PeriodSummary.test.tsx
- Tests: src/components/stats/onceDoctorsView.test.ts, src/components/stats/sections/RxMonthOnceSection.test.tsx, src/components/stats/sections/OnceDoctorsSection.test.tsx, src/components/stats/viewMode.test.tsx, src/components/stats/StatsScreen.test.tsx, src/components/stats/sections/PeriodSummary.test.tsx
- TDD: required
  - onceDoctorsView: none · 합쳐서(원장님 셋 달마다 합) · 처방 하나(codeKey 같은 첫 줄의 onceDoctors만, 고르지 않은 처방도) · 신환 0인 날 무시 · missing(monthOnceTo 없음 · 그 줄 monthOnce 없음 → 그 달 전부 null / 지난 달 monthOnceTo < 말일 → 신환 셈·1회 null) · old(처방 하나: 그 줄 onceDoctors 없음 / 합쳐서: pickOnce 없음 · 다른 열쇠 · doctors 없음 → 그 달 전부 null) · 이번 달 집계 중 숫자 · 원장님 차례(order 먼저 · 나머지 신환 많은 차례 · 같으면 이름) · 신환 0 원장님 칸 없음 · 합계(null 번짐) · 비율 버림 · 같은 날 뒤 줄 · 범위 끝 오늘 뒤면 어제까지 · 달 칸 글이 monthOnceView와 같음. otherRxOptions: codeKey 묶음 합 · 이름 = 가장 늦은 날 줄 이름(빈 글이면 코드) · 고른 처방 뺌 · 신환 0 처방 없음 · 차례(신환 많은 · 같으면 code) · 기간 밖·오늘 이후 날 안 셈 · 같은 날 뒤 줄.
  - ① RxMonthOnceSection: 칸 있음(원장님 둘 이상, 글자 그대로·숫자·막대 너비 %) · 칸 없음(한 분+미지정 · 자료 없음 · 고른 처방 없음 · 읽는 중 · 읽기 실패) · 단추 바꾸면 원장님 줄·머리 줄 글 바뀜 · old 글 · '–' 칸 · 지금 시험의 날 줄 열쇠를 `pickKeyOf`로 바꿈(지금 기대값은 그대로, 이름에 AC-2303.2를 더함) · [다른 처방 보기](`useReadOnly` 흉내): 보는 중 아님 → 없음 · 보는 중 → 단추 다음 select·안내 글자 그대로·고름 차례·글 · 고르면 처방 하나 표·설명·머리 줄·단추 모두 aria-pressed 거짓 · 단추 누르면 select '' · '' 고르면 합쳐서 · 고른 처방 없음 → 상자 자리에 select, 고르면 표 · 목록 빔 → select 없음 · 기간 바뀌어 빠짐 → 풀림 · 읽는 중·실패 → select 없음 · 쓰기 함수 안 부름.
  - ② OnceDoctorsSection: 글 차례(설명 → 원장님 몫 줄 → 처방 안내 → 단추 → 표 → 아래 글 → 못 센 날 → 원장님 몫 전) · 설명 바뀜 · 머리 줄 원장님 차례 · 칸 네 모양(수 · 신환 0명 · 신환 – · 1회 –) · 집계 중 표·옅은 막대 · 합계 줄 세 모양 · 원장님 칸 없음 상자/글 · 상태 넷(① 카드와 같은 글) · 읽기: active 거짓으로 처음 그리면 안 읽음 → 참이 되면 한 번 → 거짓→참마다 한 번 → [다시 읽기] 한 번 · 늦은 앞 답 버림 · 내려간 뒤 답 무시 · 다시 읽는 동안 앞 고르기로 그림 · 보는 중 select(① 카드와 같은 규칙, 원장님 칸이 그 처방으로 바뀜).
  - StatsSections(StatsScreen.test·viewMode.test·PeriodSummary.test로): 원장님별 탭에 원장님별 카드 다음 새 카드(칸 셋일 때만) · 한 분/기다림/빈 자리/의사랑이면 없음 · 환자 탭 카드에 order가 원장님별 환자·매출 표 차례로 감 · 보는 중 ①·② 같은 카드·[다른 처방 보기]·쓰기 없음(AC-2305.5·AC-2306.7·AC-2307.6), 그 병원 자기 화면엔 select 없음(AC-2307.1) · 탭 카드 차례 시험(PANELS)·제목 수 시험·고른 처방 읽기 수 시험은 새 카드 때문에 바뀌는 곳만 고치고 이름에 AC-2306.1·AC-2306.6을 더함 · 날 줄 열쇠가 `groupKey(codes)`로 박힌 곳(StatsScreen.test `SET`·viewMode.test 1회 신환 날 줄)을 `pickKeyOf`로 바꾸고 이름에 AC-2303.2를 더함.
- 차례: Phase 1

## TASK-4: 보는 중 처방 골라 보기 — 관리자가 넣고 빼 보기 (저장 안 함)
- REQ: REQ-2308
- AC: AC-2308.1, AC-2308.2, AC-2308.3, AC-2308.4, AC-2308.5
- Files: src/components/stats/sections/RxPickerSection.tsx, src/components/stats/sections/RxPickerSection.test.tsx
- Tests: src/components/stats/sections/RxPickerSection.test.tsx
- TDD: required
  - design.md 4절 그대로. 글자는 requirements.md '화면 글자' ④ 그대로. `useReadOnly`(`@/components/shell/viewing`)를 vi.mock으로 참·거짓 바꿔 본다. 쓰기 함수 셋(`addRxPick`·`removeRxPick`·`clearRxPicks`)은 이 시험 파일이 이미 흉내 낸다 — 보는 중엔 불리지 않음을 본다. AC-2308.5는 이 칸이 다른 카드에 아무것도 넘기지 않음(props·저장소 쓰기 없음)으로 본다.
- 차례: Phase 1

## TASK-5: 합친 뒤 — 보는 중 통계 화면 시험 (처방 골라 보기)
- REQ: REQ-2308
- AC: AC-2308.2, AC-2308.3, AC-2308.5
- Files: src/components/stats/viewMode.test.tsx
- Tests: src/components/stats/viewMode.test.tsx
- TDD: exempt
  - 이유: 합친 기능 폴더에서 시험만 고친다. 구현(TASK-4)이 이미 들어 있어 RED 단계가 없다.
  - 'AC-8008.1: 처방 카드 묶음별 추세에 [묶음 고치기]가 없고, 처방 골라 보기는 고른 처방 표만 있고 넣기·빼기·비우기가 없다' 시험을 둘로 나눈다: [묶음 고치기] 없음(AC-8008.1 그대로)과 처방 골라 보기(AC-2308.2·2308.3·2308.5 — 글 칸·④ 안내 줄이 있고, 칩 [빼기]를 눌러도 WRITES를 부르지 않으며, '1회 신환 환자' 카드의 고른 처방 단추는 그대로).
- 차례: Phase 2

## TASK-6: 화면 확인 고침 — ④ 안내 줄을 ③과 같은 옅은 글자로
- REQ: REQ-2308
- AC: AC-2308.2
- Files: src/components/stats/sections/RxPickerSection.tsx, src/components/stats/sections/RxPickerSection.test.tsx
- Tests: src/components/stats/sections/RxPickerSection.test.tsx
- TDD: required
- 비고: design.md 4절 고친 줄 그대로. 지금 시험의 `toContain('text-ink-2')`를 `text-st-muted`로 바꿔 RED를 본 뒤 클래스를 고친다(글자는 그대로).
- 차례: Phase 3

## TASK-7: 전체 시험 고침 — ② 카드 표 위 간격을 간격 단계 안으로
- REQ: REQ-2306, REQ-2307
- AC: AC-2306.1, AC-2307.2
- Files: src/components/stats/sections/OnceDoctorsSection.tsx, src/components/stats/sections/RxMonthOnceSection.tsx
- Tests: src/components/ui/classes.test.ts
- TDD: required
- 비고: 합친 갈래 전체 시험에서 `classes.test.ts` 'AC-204.6·AC-405.3·AC-4412.4·AC-4416.2: 검사 목록 파일의 클래스 글자가 규칙을 지킨다'가 `OnceDoctorsSection.tsx`의 `mt-2.5`(간격 단계 밖)로 실패한다(지금 RED). 표 감싸개를 `mt-3`으로 바꾼다. 같은 시험이 다음으로 `RxMonthOnceSection.tsx` `OTHER_BOX`의 `mt-2.5`에 걸리므로 그것도 `mt-3`으로 바꾼다(검토 확인 — 바뀐 파일 전체에서 간격 단계 밖 값은 이 둘뿐). 글자·차례 그대로. 시험 파일은 고치지 않는다.
- 차례: Phase 3

