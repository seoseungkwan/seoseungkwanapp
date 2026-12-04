# 설계: 신환 따라가기 — 첫날 묶음 신환이 다시 묶음 하러 왔나

## 개요
- cohort-revisit(운영 c8aed424) 위에 고친다. Worker가 칸 셋을 더 세고, 보기 `injCohort`는 큰 표에서 '평균 재 묶음 간격'을 빼고 작은 표 `repeat`을 더하며, 그리기 `CohortSection`이 작은 표를 그린다.
- 저장: `stats_inj_weeks.page.cohort` 칸에 열쇠 셋이 더해질 뿐 — **SQL 없음**. 옛 저장본(칸 일곱·여덟)도 그대로 받는다.
- 다시 채우기: 한 번 채우기 열쇠를 `ssk-inj-cohort-fill-v3`로(cohort-revisit 3절 그대로, 글자만).
- `grpSpan`은 그대로 세고 저장한다(검사 관계 `firstGap ≤ grpSpan`에 쓴다). 화면에는 더 쓰지 않는다.

## 흐름
```
[셈] injWeekMore ─ 첫날 묶음 신환마다 첫날 뒤 묶음 날 r ─ firstRepeat += r, firstBack += r≥1, firstGap += (두 번째 묶음 날 − 첫날) ─▶ cohort 칸 열하나
[저장] validate(열쇠 모음 7 · 8 · 11, 한 cohort 안에서 같게) ─▶ stats_inj_weeks.page.cohort (SQL 없음)
[다시 채우기] cohortFillOf ─ ssk-inj-cohort-fill-v3:{사용자 id}
[보기] injCohort ─ 큰 표 칸 여덟 + repeat(작은 표 · 칸 없으면 missing 글) ─▶ CohortSection(큰 표 → 작은 표)
```

## 공유 약속 (작업들이 같이 쓰는 이름 — 글자 그대로)
자기 Files가 아닌 아래 파일은 그 작업 폴더에서 **글자 그대로 같은** 임시 뼈대로 고쳐 컴파일·시험해도 되지만 커밋하지 않는다.

### `src/types/injWeek.ts` (TASK-1)
```ts
/**
 * 신환 따라가기 칸(treat-cohort AC-2571.2 · cohort-revisit AC-2581.1 · cohort-repeat AC-2591.1). 모두 0 이상 정수. span = 내원 날이 둘 이상인 신환마다 (마지막 내원 날 − 첫날) 날수의 합,
 * grpSpan = 그 묶음 받은 날이 둘 이상인 신환마다 (마지막 묶음 날 − 처음 묶음 날) 날수의 합. firstBack·firstRepeat·firstGap = 첫날 묶음 신환만:
 * 첫날 뒤 묶음을 한 번 더 받은 사람 수 · 첫날 뒤 묶음 날 수 합 · (두 번째 묶음 날 − 첫날) 날수의 합. grpSpan은 cohort-revisit 전, 셋은 cohort-repeat 전 저장본에는 없다
 */
export type InjCohortCell = {
  fresh: number
  back: number
  visits: number
  grpVisits: number
  grpFresh: number
  grpFirst: number
  span: number
  grpSpan?: number
  firstBack?: number
  firstRepeat?: number
  firstGap?: number
}
```

### `src/components/stats/report/injCohort.ts` (TASK-4)
```ts
/** 작은 표 '첫날 묶음 받은 신환 — 다시 묶음 하러 왔나'(cohort-repeat AC-2594.3~2594.5). rows의 cells = 원장님 칸을 뺀 다섯 칸 */
export type InjCohortRepeat = { title: string; columns: string[]; rows: InjCohortRow[]; note: string; missing: string | null }
// InjCohortView에 더함: repeat: InjCohortRepeat | null   (cohort가 없는 장이면 null)
```

## 1. Worker 셈 (TASK-1, `lib/analytics/injWeekMore.ts`)
- 신환마다 도는 '첫날부터 `to`까지 내원 날' 고리에서, 첫날 묶음을 받았으면(`grpFirst`에 센 사람) 첫날 뒤 묶음 날을 세고(r) 그 가운데 처음 것(두 번째 묶음 날)을 적는다. r ≥ 1이면 `firstBack` +1, `firstGap` += `diffDays(첫날, 두 번째 묶음 날)`. `firstRepeat` += r. 첫날의 원장님 칸과 병원 전체 칸에 같이 더한다. 빈 칸도 세 칸이 0이다.
- 시험: 첫날 받고 두 번 더 받은 신환(r 2, 간격), 첫날 받고 다시 안 받은 신환(0), 첫날 안 받고 나중에 받은 신환(세 칸 안 더함), 다음 달 묶음 날, `to` 뒤 묶음 날(안 셈), 두 원장님. AC-2591.2 관계를 손 자료 여럿에 본다. AC-8401.10 열쇠 목록에 셋을 더한다.

## 2. 저장본 몸 검사 (TASK-2, `lib/payload/validate.ts`)
- `injCohortCellOf`: 열쇠 모음 = 일곱 · 일곱+`grpSpan` · 일곱+`grpSpan`+셋(셋만 있고 `grpSpan`이 없으면 null). 셋이 있으면 `isCount` · AC-2591.2 관계. 결과 칸에는 있던 열쇠만.
- `injCohortOf`: 줄 칸들과 `total`의 열쇠 모음이 모두 같아야 한다. 셋이 있으면 `total` 셋 = 줄 합.

## 3. 한 번 채우기 열쇠 (TASK-3, `components/autoUpload/cohortFill.ts`)
- `COHORT_FILL_KEY = 'ssk-inj-cohort-fill-v3'`. 시험 열쇠 글자 기대값과 'v2 칸이 1이어도 due 참' 시험.

## 4. 보기 (TASK-4, `components/stats/report/injCohort.ts`)
- 큰 표: `columns`에서 `평균 재 '${g}' 간격`, `cellsOf`에서 그 칸, `note`에서 그 마디를 뺀다(칸 여덟).
- `repeat`: `cohort === undefined`면 null. 칸에 `firstBack`이 없으면(줄 하나라도 — 검사가 같은 모음을 보장) `{ …, rows: [], missing: '이 표는 숫자가 아직 없어요. ' + MISSING_TEXT[who] }`. 있으면 줄 = 큰 표 `rowsOf`와 같은 이름·색·병원 전체, 칸 다섯(AC-2594.4).
- 시험: `injCohort.test.ts` 큰 표 기대값(칸 여덟)·표 아래 글을 고치고, 작은 표 제목·칸 이름·칸 글 예·0 규칙·missing(관리자·그 병원)·cohort 없는 장 null을 더한다.

## 5. 그리기 (TASK-5, `InjWeekPaper.tsx`)
- `CohortSection`: 큰 표 아래 글 뒤에 `repeat`이 있으면 `<div data-part="cohort-repeat" className="mt-3">` → h4(굵게, size 11.5) → 표(`data-part="cohort-repeat-table"`, 큰 표와 같은 머리 칸·줄 모양, `CohortRowView` 재사용) → 아래 글(`data-part="cohort-repeat-note"`, 옅게 size 9.5). `missing`이면 h4 뒤 옅은 한 줄(`data-part="cohort-repeat-missing"`).
- 장 나누기: `COHORT_COMBINE_MAX` 5 → 2(AC-2595.2). 시안 mock5에서 원장님 넷 함께 담기는 1120×1010(배율 0.693, 0.75 밑이라 한 쪽 넘침), 따로 두면 치료율 장 1120×434 · 신환 따라가기 장 1120×680(둘 다 0.929). 셋은 0.78로 겨우 들어 함께 볼 묶음 원장님 줄이 더해지면 넘칠 수 있어 둘까지만 함께 담는다. `injSheetCount`·쪽 번호·카드 종이 아래 글은 이 상수를 따르므로 코드는 상수만 바뀐다.
- 시험: `InjWeekPaper.split.test.tsx`(`injSheetCount` 원장님 넷 5 → 6, 다섯 6 → 7, 셋 5 → 6과 쪽 번호), `InjRatePaper.test.tsx`(함께 담기 시험을 원장님 둘로).
- 시험: `InjRatePaper.cohort.test.tsx`에 작은 표 구조·missing 줄·repeat null, 원장님 셋이면 따로 한 장을 더한다.

## 6. 카드 시험 (TASK-6, `InjWeekSection.test.tsx`)
- 큰 표 칸 여덟 기대값, 작은 표가 있고 '치료 묶음'을 바꾸면 두 표가 그 묶음 것, 종이 아래 글 장 수(원장님 다섯 6 → 7장 등)와 장 차례(원장님 셋·넷이면 rates 다음 cohort). 코드 변경 없음 → TDD exempt.

## 결정과 트레이드오프
- 1명 평균 = 다시 받은 사람 기준(부장님 "다시 오는지 → 그렇다면 몇 번"). 첫날 묶음 신환 전체 기준 평균은 칸 글로 두지 않는다(수 둘이 있어 나눌 수 있음).
- 다음 묶음까지 = 첫날 → 두 번째 묶음 날(부장님 처음 말 "블락하고 평균 며칠 뒤에 재 블락"). 그 뒤 간격(세 번째, 네 번째…)은 보지 않는다.
- 큰 표의 '평균 재 묶음 간격'은 나중에 시작한 사람이 섞여 작은 표의 '다음 묶음까지'와 숫자가 달라 헷갈리므로 뺀다(사용자 "ㅇㅇ").
- 따라가는 기간은 그대로 다음 달 말일 — 그 달 말에 온 신환은 다시 올 날이 짧다(큰 표와 같은 규칙).

## 위험 / 미해결 질문
- 오늘(12-04) 통계 탭 비트 불러오기로 저장한 달은 새 칸이 없어 작은 표가 '아직 없어요' 한 줄이다. 다음 날 첫 열기(v3 채우기)에 채워진다.
- 배포 직후 옛 사이트 탭은 새 열쇠를 모르는 열쇠로 보고 그 달 몸을 버린다(새로 고침 전까지). cohort-revisit와 같은 종류라 받아들인다.
