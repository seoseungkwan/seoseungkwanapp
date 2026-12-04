# 설계: 신환 따라가기 — 재진 횟수 · 재진 중 묶음 · 재 묶음 간격

## 개요
- treat-cohort(운영 13162ff9) 위에 고친다. 칸 하나(`grpSpan`)를 더 세고, 보기 `injCohort`의 칸 글만 바꾼다. 그리기(`InjWeekPaper.tsx`의 `CohortSection`)는 칸 이름·칸 글을 차례대로 그리므로 **바꾸지 않는다**.
- 저장: 표 `stats_inj_weeks`의 몸(page) 안 `cohort` 칸에 열쇠 하나가 더해질 뿐이라 **SQL이 필요 없다**. 옛 저장본(칸 일곱)도 그대로 받는다.
- 다시 채우기: 한 번 채우기 표시 열쇠를 `ssk-inj-cohort-fill-v2`로 올려 그 병원 비트 PC가 최근 3달을 한 번 더 다시 저장한다(treat-cohort 5절 그대로, 열쇠 글자만). 채움 차례 트리거는 같은 튜플이면 새 줄로 바꾸므로 들어간다.
- 묶음은 카드의 '치료 묶음' 고르기(treat-week REQ-1907)가 정한다. 저절로 올리기는 처방 든 묶음 모두(`key` + `others`)를 저장하므로, 저장본에서도 어느 묶음을 골라도 그 묶음의 신환 따라가기가 나온다. 새 고르기 칸은 만들지 않는다.

## 흐름
```
[셈] injWeekMore ─ 신환마다 묶음 날 목록 ─ grpSpan += (묶음 날 ≥ 2 ? 마지막 − 처음 : 0) ─▶ cohort 칸 여덟
[저장] validate(칸 일곱 또는 여덟, 한 cohort 안에서 같게) ─▶ stats_inj_weeks.page.cohort (SQL 없음)
[다시 채우기] cohortFillOf ─ 열쇠 ssk-inj-cohort-fill-v2:{사용자 id} ─▶ 최근 3달 × 묶음 모두 한 번 다시 저장
[보기] 카드 '치료 묶음' 고르기 ─ 그 묶음 장 ─▶ injCohort(새 칸 아홉) ─▶ CohortSection(그대로)
```

## 공유 약속 (작업들이 같이 쓰는 이름 — 글자 그대로)
자기 Files가 아닌 아래 파일은 그 작업 폴더에서 **글자 그대로 같은** 임시 뼈대로 고쳐 컴파일·시험해도 되지만 커밋하지 않는다.

### `src/types/injWeek.ts` (TASK-1)
```ts
/**
 * 신환 따라가기 칸(treat-cohort AC-2571.2 · cohort-revisit AC-2581.1). 모두 0 이상 정수. span = 내원 날이 둘 이상인 신환마다 (마지막 내원 날 − 첫날) 날수의 합,
 * grpSpan = 그 묶음 받은 날이 둘 이상인 신환마다 (마지막 묶음 날 − 처음 묶음 날) 날수의 합. grpSpan은 cohort-revisit 전 저장본에는 없다
 */
export type InjCohortCell = { fresh: number; back: number; visits: number; grpVisits: number; grpFresh: number; grpFirst: number; span: number; grpSpan?: number }
```
다른 형은 그대로다. Worker는 늘 `grpSpan`을 넣는다.

## 1. Worker 셈 (TASK-1, `lib/analytics/injWeekMore.ts`)
- 신환마다 이미 도는 '첫날부터 `to`까지 내원 날' 고리에서 그 묶음 날(`seen.get(dayKey(p, d)).groups[0] === true`)의 처음·마지막 날을 함께 적고, 묶음 날이 둘 이상이면 `diffDays(처음, 마지막)`을 `grpSpan`에 더한다(날수는 `lib/analytics/dates.ts`, 새 날짜 계산 없음). 첫날의 원장님 칸과 병원 전체 칸에 같이 더한다.
- 빈 칸(신환 0)도 `grpSpan: 0`을 갖는다.
- 시험: treat-cohort 시험 자료(손으로 센 작은 자료)에 묶음 날 셋인 신환(간격 합), 묶음 날 하나인 신환(0), 첫날 아닌 날부터 묶음을 받은 신환, 다음 달 묶음 날, `to` 뒤 묶음 날(안 셈)을 더해 `grpSpan`을 정확히 본다. AC-2581.2 관계를 무작위가 아닌 손 자료 여럿에 대해 본다. AC-8401.10 열쇠 목록 시험에 `grpSpan`을 더한다.

## 2. 저장본 몸 검사 (TASK-2, `lib/payload/validate.ts`)
- `injCohortCellOf(value)`: 열쇠 = 일곱 정확 또는 일곱 + `grpSpan`(`exactly(value, CELL_KEYS, ['grpSpan'])` 꼴). `grpSpan`이 있으면 `isCount` · `grpVisits − grpFresh ≤ grpSpan ≤ span` · `grpSpan ≤ 61 × grpFresh`. 결과 칸에는 있었을 때만 열쇠를 둔다.
- `injCohortOf`: 줄 칸들과 `total`이 모두 `grpSpan`을 가지거나 모두 안 가져야 한다(섞이면 null). 있으면 `total.grpSpan` = 줄 합. 다른 검사는 그대로다.
- 시험: `validate.injCohort.test.ts`에 더한다 — 칸 일곱(옛 저장본) 받음·결과에 열쇠 없음, 칸 여덟 받음·그대로, 섞임 null, 관계 어김 각각 null, total 합 어김 null, 음수·소수·글자 null.

## 3. 한 번 채우기 열쇠 (TASK-3, `components/autoUpload/cohortFill.ts`)
- `COHORT_FILL_KEY = 'ssk-inj-cohort-fill-v2'`. 나머지 그대로. `cohortFill.test.ts`·`AutoUpload.test.tsx`의 열쇠 글자 기대값만 바꾸고, v1 칸이 '1'이어도 `due`가 참인 시험을 더한다.

## 4. 보기 (TASK-4, `components/stats/report/injCohort.ts`)
- `columns(g)` = `['원장님', '신환', \`첫날 '${g}'\`, '다시 온 신환', '재진 횟수', \`재진 중 '${g}'\`, '평균 재진 간격', \`평균 재 '${g}' 간격\`, \`'${g}' 전환율\`]`.
- `cellsOf(c)`: 여덟 칸 = `{fresh}명` · `people(grpFirst, fresh)` · `people(back, fresh)` · `{visits − fresh}번` · `times(grpVisits − grpFirst, visits − fresh)`(= `{n}번 ({율})`, 나눌 수 0이면 괄호 없이) · `mean(span, visits − fresh, '일')` · `c.grpSpan === undefined ? '–' : mean(c.grpSpan, grpVisits − grpFresh, '일')` · 전환율 칸(그대로). 율은 지금처럼 정수 곱 먼저 `injPct((part * 100) / whole)`.
- `sub`·`note`는 AC-2584.1·2584.4 글 그대로. `ZERO`에 `grpSpan: 0`. 줄·머리 띠·missing·partial은 그대로.
- 시험: `injCohort.test.ts`의 칸 이름·칸 글·작은 글·표 아래 글 기대값을 새 글로 바꾸고, AC-2584.2 예 칸, 0인 경우(AC-2584.3), 옛 칸(`grpSpan` 없음 → `–`)을 더한다.

## 5. 카드 시험 (TASK-5, `InjWeekSection.test.tsx`)
- 진짜 `injCohort`를 거치는 카드 시험의 칸 이름·줄 글 기대값을 새 칸으로 바꾼다(코드는 바꾸지 않음). AC-2584.5: 비트 불러옴 카드와 저장본 카드에서 '치료 묶음'을 다른 묶음으로 고르면 신환 따라가기 표 칸 이름의 `{g}`와 숫자가 그 묶음 장의 것으로 바뀌는지 본다(서버 쓰기 없음).
- 기존 동작을 확인하는 시험이라 RED가 생기지 않는다 → TDD exempt.

## 결정과 트레이드오프
- 평균 재 묶음 간격은 '묶음 받은 날 사이'를 모두 모은 평균(ΣgrpSpan ÷ Σ(묶음 날 − 1))이다. 사람마다 평균을 내 다시 평균하지 않는다(원장님 합 = 병원 합, 저장 칸 정수).
- 재진 중 '{g}' = `grpVisits − grpFirst`(첫날 받은 것은 뺌), 율의 분모 = 재진 횟수. 부장님 예 "재진 200번 / 재진 block 100건"과 같은 꼴.
- '1명 평균' 두 칸·'총 내원'은 뺐다(칸 아홉 유지 — A4 한 장에 그대로 든다, 시안 mock4 배율 0.921).
- 옛 저장본(칸 일곱)은 평균 재 '{g}' 간격만 `–`. 비트 PC가 v2 채우기를 마치면 채워진다.
- 진료실로 묶기는 하지 않는다(사용자 "그대로 원장님별로").

## 위험 / 미해결 질문
- 배포 직후 옛 사이트 탭: 옛 검사는 칸의 `grpSpan`을 모르는 열쇠로 보고 그 달 몸을 버린다(새로 고침 전까지 그 달이 안 보임). 옛 탭의 저절로 올리기가 `grpSpan` 없는 줄로 다시 덮을 수 있다(다음 날 다시 채워짐). treat-cohort와 같은 종류라 받아들인다.
- v2 채우기 첫 열기는 묶음 수 × 3달을 다시 센다(treat-cohort 배포 첫 열기와 같은 양).
- 통계 탭에서 지난 기간을 불러오면 다 끝난 달이 덜 센 숫자로 덮일 수 있다(treat-cohort 검토 참고, 트리거가 `cohort.to`를 보지 않음). 그대로 둔다.
