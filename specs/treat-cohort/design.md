# 설계: 신환 따라가기 (그 달 신환 → 다음 달 말일까지)

## 개요
- 셈(Worker, 환자 자료 구역): `injWeekMore`가 이미 불러온 범위 전체로 만드는 환자·날(`seenDays`)과 환자마다 내원 날 목록을 그대로 써서 `cohort`(원장님마다 + 병원 전체)를 더 센다. `injWeekJob`은 `...injWeekMore(...)`를 장에 펼치므로 장(`InjWeekPage`)에 `cohort`가 저절로 실린다(`jobs.ts` 그대로).
- 저장: 표 `stats_inj_weeks`의 몸(page)에 선택 열쇠 `cohort`를 더한다. 표 칸 검사는 몸 객체·`v` 1·달과 끝 날·64KB만 보므로 **SQL이 필요 없다**. 몸 모양 검사는 지금처럼 `validate.ts` 한 곳이다.
- 다시 저장: 따라가는 기간이 다음 달 말일까지라 그 달 숫자는 다음 달이 끝날 때 굳는다. 할 달 규칙에 "바로 다음 달 표시가 모자라면 이 달도 다시"를 더한다(표시 끝 날만 보므로 원장·데스크 길 그대로, SQL 없음, 4절). 다음 달이 다 찬 첫 열기(1일)에 지난달이 마지막으로 다시 저장돼 굳는다. 채움 차례 트리거는 같은 튜플이면 새 줄로 바꾸므로 다시 저장이 들어간다. 이 기능 전에 이미 저장된 최근 3달은 한 번 다시 저장한다(브라우저 저장소 표시 하나, 5절).
- 종이: 새 순수 모듈 `injCohort.ts`가 보기를 만들고, treat-rate의 `InjRatePaper`가 신환 따라가기 절을 받아 원장님 다섯 이하면 같은 장 아래에, 여섯 이상이면 따로 한 장으로 그린다(시안 mock3 `RatesFollowPaper`·`FollowSection`과 같은 모양). 두 장 모두 아래 띠는 쪽 번호만.
- 바탕: 이 갈래는 feat-treat-rate(e84caa30, 명세만)에서 나왔다. treat-rate의 화면 코드(TASK-1 `injWeekText.ts` 도움 함수 넷, TASK-3 `injSheetCount`·`InjRatePaper`, TASK-4 카드)가 이 갈래에 합쳐진 뒤에 Phase 2·3을 한다. Phase 1(셈·검사·저장소·저절로 올리기)은 treat-rate와 파일이 겹치지 않아 먼저 한다.

## 흐름
```
[셈] Worker injWeekJob ─ injWeekMore(seen 전체 · 환자마다 내원 날) ─ { fates, fees, cohort } ─▶ 장(InjWeekPage.cohort)
[보기] 카드 ─ 장(비트 불러옴 ask · 저장본 savedAsk) ─▶ injCohort(장, ctx, who) ─▶ InjRatePaper(view, rate, cohort)
          원장님 ≤ 5: 한 장 '원장님별 치료율 · 신환 따라가기'  /  ≥ 6: 원장님별 치료율 장 + 신환 따라가기 장
[저장 ①] 통계 탭 비트 불러오기: 지금 그대로(저장 묶음 · 가장 새 13달) — 장에 cohort가 실려 같이 저장된다
[저장 ②] 저절로 올리기(그 병원 비트 PC, 그날 처음 열기 · 같은 날 이어 하기)
   AutoUpload ─ 세션 사용자 id → cohortFillOf(id) = { due, done } ─▶ runUpload(deps.injFill)
   runUpload.readAll ─ inj = { key, others, marks, all: injFill.due } ─▶ uploadPlan ─ all이면 세 달 × 열쇠 모두 할 달
   inj-week 할 일 ─ 지금처럼 묶음마다 묻기·저장 ─ 모두 끊김 없이 끝나면 injFill.done()
[표] stats_inj_weeks.page.cohort(선택) ─ SQL 없음 · 트리거 그대로(같은 끝 날·같은 채움이면 새 줄로 바뀜)
[저장본 읽기] readInjWeeks ─ savedOf(cohort 있으면 실음) ─ savedAsk ─ cohort 없는 장 = '아직 없어요' 상자
```
서버로 더 가는 것은 장마다 `cohort`(원장님 이름 · 칸 일곱 수 · 그 달 날짜 둘)뿐이다. 환자 번호·환자별 날짜는 Worker 밖으로 나가지 않는다.

## 공유 약속 (작업들이 같이 쓰는 이름 — 글자 그대로)
자기 Files가 아닌 아래 파일은 그 작업 폴더에서 **글자 그대로 같은** 임시 뼈대로 고쳐 컴파일·시험해도 되지만 커밋하지 않는다(커밋 전 `git status`에 자기 Files만 남긴다). 합치면 주인 작업의 것이 들어간다.

### `src/types/injWeek.ts` (TASK-1)
```ts
/** 신환 따라가기 칸(treat-cohort AC-2571.2). 모두 0 이상 정수. span = 내원 날이 둘 이상인 신환마다 (마지막 내원 날 − 첫날) 날수의 합 */
export type InjCohortCell = { fresh: number; back: number; visits: number; grpVisits: number; grpFresh: number; grpFirst: number; span: number }
/**
 * 신환 따라가기(treat-cohort REQ-2571). to = 불러온 범위 끝 날과 last 가운데 이른 날(그 달을 덜 불러왔으면 month.to), last = 다음 달 말일, to < last면 집계 중.
 * doctors = 신환이 한 명 이상인 원장님(이름)만, 장의 원장님 차례. total = 그 달 모든 신환(= doctors 칸의 합)
 */
export type InjCohort = { to: string; last: string; doctors: { name: string; cell: InjCohortCell }[]; total: InjCohortCell }
// cohort는 이 기능 전 저장본에는 없다
export type InjWeekPage = { month: InjWeekMonth; previous: InjWeekMonth | null; fates: InjFate[]; fees: InjFee[] | null; cohort?: InjCohort }
```
다른 형은 그대로다(`InjWeekSaveBody = InjWeekPage & { v: 1; group: string }`이라 몸에도 선택 열쇠로 들어간다. `InjWeekMark`는 바꾸지 않는다).

### `src/lib/analytics/injWeekMore.ts` (TASK-1)
```ts
export function injWeekMore(input: InjMoreInput): { fates: InjFate[]; fees: InjFee[] | null; cohort: InjCohort }
```
`InjMoreInput`은 그대로다.

### `src/lib/autoUpload/plan.ts` (TASK-4)
```ts
// PlanInput.inj의 모양만 바뀐다. all = 신환 따라가기 한 번 채우기(treat-cohort AC-2573.1): 참이면 세 달 × 열쇠 모두 할 달
inj?: { key: string; others?: readonly string[]; marks: readonly InjWeekMark[]; all?: boolean } | null
```

### `src/components/autoUpload/runUpload.ts` (TASK-5)
```ts
// RunDeps에 더함
/** 신환 따라가기 한 번 채우기(treat-cohort AC-2573.2). due = 아직 안 함, done = inj-week 할 일을 다 마친 뒤 한 번 부름. 없으면 due 거짓 */
injFill?: { due: boolean; done(): void }
```

### `src/components/autoUpload/cohortFill.ts` (TASK-5, 새 파일)
```ts
/** 브라우저 저장소 칸 열쇠 앞부분. 칸 = `${COHORT_FILL_KEY}:${사용자 id}`, 값 '1' */
export const COHORT_FILL_KEY = 'ssk-inj-cohort-fill-v1'
/** 그 사용자의 한 번 채우기 표시(AC-2573.3). storage 기본 = globalThis.localStorage. 읽기·쓰기 실패는 던지지 않는다 */
export function cohortFillOf(userId: string | null, storage?: Pick<Storage, 'getItem' | 'setItem'> | null): { due: boolean; done(): void }
```

### `src/components/stats/report/injCohort.ts` (TASK-6, 새 파일)
```ts
export type InjCohortTd = { text: string; sub?: string; bar?: number }   // sub = 전환율 칸 둘째 줄, bar = 막대 폭 0~1
export type InjCohortRow = { name: string; color: number; total: boolean; cells: InjCohortTd[] } // cells = 원장님 칸을 뺀 여덟 칸 차례
export type InjCohortView = {
  band: InjBand                  // 따로 한 장일 때의 머리 띠(AC-2574.1)
  title: '신환 따라가기'
  sub: string                    // AC-2574.2
  columns: string[]              // 칸 이름 아홉(AC-2574.2)
  rows: InjCohortRow[]           // 원장님 줄들 + 마지막 병원 전체(AC-2574.3). missing이면 []
  partial: string | null         // 집계 중 한 줄(AC-2574.5). missing이면 null
  note: string                   // 표 아래 글(AC-2574.5)
  missing: { title: string; text: string } | null  // cohort 없는 장(AC-2574.6)
}
export function injCohort(page: InjWeekPage, ctx: InjPaperContext, who: 'admin' | 'clinic'): InjCohortView
```
- treat-rate TASK-1이 내보내는 `injMonthRange`·`injBandRight`·`injPct`·`injColorOf`를 쓴다(treat-rate design.md 공유 약속 그대로).

### `src/components/stats/report/InjWeekPaper.tsx` (TASK-7)
```ts
/** 원장님(1장 원장님 표) 수가 이만큼 이하이면 신환 따라가기 절을 원장님별 치료율 장에 함께 담는다 */
export const COHORT_COMBINE_MAX = 5
/** 그 달 장 수: 나눔 아니면 3, 나눔이면 1 + ⌈rooms ÷ 4⌉ + 3, rooms > COHORT_COMBINE_MAX면 + 1 */
export function injSheetCount(view: Pick<InjPaperView, 'rooms'>): number
/** 원장님별 치료율 장(+ 신환 따라가기). 함께 담기면 article 하나, 아니면 둘(rates · cohort) */
export function InjRatePaper({ view, rate, cohort }: { view: InjPaperView; rate: InjRateView; cohort: InjCohortView }): JSX.Element
```
- treat-rate의 `InjRatePaper({ view, rate })`에 `cohort`를 **꼭 받는** 칸으로 더한다(카드는 늘 넘긴다 — 장 수와 그리기가 어긋나지 않게).

## 1. Worker 셈 (TASK-1, `lib/analytics/injWeekMore.ts`)
- 이미 있는 `seen`(불러온 범위 전체 seenDays)·`patientDays`(환자 → 내원 날 오름차순)·`month`(그 달 안 불러온 날의 환자·날)·`freshKeys`를 그대로 쓴다.
- 첫날: `month`의 (p, d) 가운데 `freshKeys`에 든 것으로 환자마다 가장 이른 d 하나(`Map<p, d>`). 원장님 이름 = `nameOf(seen.get(dayKey(p, d)).doc)`.
- 환자마다 첫날 d0: 그 환자 내원 날 가운데 `d0 ≤ d ≤ to`인 것(`to` = min(`range.to`, `last`), `last` = 다음 달 말일 — 다음 달은 `lib/analytics/dates.ts`의 달 계산으로 구하고 새 날짜 계산을 이 파일에 만들지 않는다. 그 달을 덜 불러왔으면 `range.to`가 그 달 안이라 `month.to`와 같다), k = 그 수, 그 묶음 날 = `seen.get(dayKey(p, d)).groups[0] === true`. 칸 더하기는 AC-2571.2. `span`의 날수는 `lib/analytics/dates.ts`의 `diffDays`로 센다(새 날짜 계산을 이 파일에 만들지 않는다).
- 원장님 줄: 이름 → 칸 `Map`, 줄 차례는 `fates`·`fees`와 같은 `inOrder`(order 차례 · 센 것이 있는 이름만). `total`은 모든 신환을 더한 칸(= 줄 합).
- `cohort = { to, last, doctors, total }`. 신환이 없으면 `doctors: []`, `total`은 모두 0.
- 시험: 손으로 센 작은 자료(두 원장님, 두 날 신환 표시 환자, 하루 두 접수, 그 묶음을 첫날/나중/안 받은 신환, 다시 안 온 신환, 덜 불러온 달, 다음 달 내원·다음 달 묶음 받음, 다음 달 일부만 불러옴, 다음 달 말일 뒤 내원은 안 셈, 12월 → 1월)로 칸 값을 정확히 본다. `injWeekMore.test.ts`의 AC-8401.10 열쇠 목록·날짜 없음 시험(답에는 원장님 이름·숫자만)은 `cohort` 열쇠들을 더하고, 날짜 모양은 `cohort.to`·`cohort.last`(날짜 둘) 말고는 없음을 보게 고친다. `jobs.test.ts`는 장 기대값(`directPage`는 `injWeekMore`를 펼치므로 그대로 맞음)에 AC-2571.6 시험을 더한다.

## 2. 저장본 몸 검사 (TASK-2, `lib/payload/validate.ts`)
- `validateInjWeekSave`: `exactly(value, INJ_SAVE_KEYS, ['cohort'])`. `o.cohort`가 있으면 `injCohortOf(o.cohort, month)`가 null이면 몸 전체 null, 아니면 결과에 `cohort`를 넣는다(없으면 결과에 열쇠 없음).
- 새 함수(파일 안): `injCohortCellOf(value)`(열쇠 일곱 정확 · `isCount` · AC-2571.5 관계, `span ≤ 61 × back`), `injCohortOf(value, month)`(열쇠 넷 정확 · `last` = 다음 달 말일 · `month.to ≤ to ≤ last` · `month.to < month.last`면 `to === month.to` · `listOf(doctors, MAX_DOCTORS, …)` · 줄 열쇠 `name`·`cell` · `namedIn(doctors, month)` · 줄 `fresh` ≤ 같은 이름 원장님 합 칸 `fresh` · `total` 칸마다 = 줄 합 · `total.fresh ≤ month.total.fresh`).
- 다른 검사·함수는 건드리지 않는다. 새 시험은 새 파일 `validate.injCohort.test.ts`.

## 3. 저장소 (TASK-3, `lib/storage/injWeeks.ts`)
- `savedOf`: 장에 `...(body.cohort === undefined ? {} : { cohort: body.cohort })`를 더한다. `sendable`·`saveInjWeeks`·`readInjWeekMarks`는 그대로다(보내는 몸은 이미 검사 결과 그대로라 `cohort`가 실린다).
- 시험: cohort 있는 줄을 보내면 upsert 몸에 그대로 있고, 읽으면 장에 있고, 없는 줄은 장에 열쇠가 없다. 틀린 cohort 줄은 보내지 않고 읽어도 뺀다.

## 4. 저절로 올리기 할 일 (TASK-4, `lib/autoUpload/plan.ts`)
- `injTask(inj, yesterday)`: 열쇠마다 `short(m)` = 지금 규칙(그 열쇠·달의 표시 없음 또는 끝 날 < min(그 달 말일, 어제)), `due = inj.all === true ? months : months.filter((m, i) => short(m) || (i + 1 < months.length && short(months[i + 1])))`. `short`는 표시만 본다(이어 번지지 않음). 놓는 자리·`read`·heavy 조건(그날 처음 열기 · 같은 날 이어 하기)은 그대로다.
- 시험: `all` 참이면 표시가 다 찼어도 열쇠마다 세 달, 열쇠 둘이면 jobs 둘. 지난달 표시가 다 찼어도 이번 달 표시가 모자라면 지난달도 할 달, 이번 달이 다 찼으면(같은 날 이어 하기) 지난달은 없음, 지난달이 모자라면 지지난달도 할 달(1일 열기), 열쇠마다 따로. 깨지는 지금 기대값은 이 규칙에 맞게 고친다. 그날 두 번째 열기(이어 하기 아님)면 `all` 참이어도 inj-week 없음.

## 5. 한 번 채우기 표시 (TASK-5, `runUpload.ts` · `AutoUpload.tsx` · 새 `cohortFill.ts`)
- `cohortFill.ts`: 모듈 메모리 `const doneInPage = new Set<string>()`. `cohortFillOf(userId, storage = globalThis.localStorage)`:
  - `userId === null` → `{ due: false, done() {} }`.
  - 열쇠 = `${COHORT_FILL_KEY}:${userId}`. `due = !doneInPage.has(userId) && 읽기 !== '1'`(읽기는 try/catch, 실패 = 없음).
  - `done()` = `doneInPage.add(userId)` 뒤 try/catch로 `setItem(열쇠, '1')`(실패는 버림).
  - 저장소가 막힌 브라우저는 쪽을 새로 연 날마다 한 번 다시 채운다(그날 처음 열기 run 안에서만 — 지금 하루 한 번 하는 일보다 많아지지 않는다. 같은 쪽의 이어 하기는 메모리로 막힌다).
- `AutoUpload.tsx` `startUpload`: `runUpload` 앞에서 `supabaseBrowser().auth.getSession()`(던짐·세션 없음 = null)의 `session.user.id`로 `injFill: cohortFillOf(userId)`를 넘긴다. 보는 중·확장 없음이면 지금처럼 그 앞에서 끝난다.
- `runUpload.ts`:
  - `readAll`: `inj = … ? { key, others, marks, all: deps.injFill?.due === true } : null`.
  - inj-week 실행: 묶음 for 문이 멈춤·5분 한도로 `break`하지 않고 끝났으면(던지지 않음) `if (deps.injFill?.due) deps.injFill.done()`. 다른 할 일·통째 저장 일은 그대로.
- 브라우저 저장소는 `components` 안이라 울타리 밖이다(`src/guardrails.test.ts`: components에서 localStorage는 된다). 값은 '1' 하나(환자 자료 없음).
- 시험: `cohortFill.test.ts`(새 — 칸 없음/있음, 읽기·쓰기 던짐, 메모리, 사용자 null), `runUpload.test.ts`(due 참 → 할 일 jobs가 세 달 다 · 다 마치면 done 한 번 · 5분 한도로 끊기면·저장 실패면 안 부름 · due 거짓이면 지금 그대로), `AutoUpload.test.tsx`(세션 사용자 id로 칸을 읽고 `injFill`을 넘김 — 깨지는 기대값만 고침).

## 6. 보기 (TASK-6, 새 `components/stats/report/injCohort.ts`)
- `M = monthNo`, `{N}` = 다음 달 숫자, `{last}` = 다음 달 말일의 날(`cohort`가 있으면 `cohort.last`, 없으면 다음 달을 `dates.ts`로 구함), `{g}` = `ctx.groupName`. 머리 띠 = `{ title: \`${YYYY}년 ${M}월 신환 따라가기\`, chips: [ctx.hospitalName, `${M월 1일 점 글} ~ ${다음 달 말일 점 글}` + (집계 중이면 ` (${m}월 ${d}일까지)`), \`원장님 ${page.month.doctors.length}명\`, \`치료 묶음: ${g}\`], right: injBandRight(ctx) }`.
- 줄: `page.month.doctors` 차례(같은 이름은 처음 한 번) → 칸 = `cohort.doctors.find(이름)?.cell ?? ZERO`(모두 0), 색 = `injColorOf(page.month, 이름)`. 마지막 `{ name: '병원 전체', color: 원장님 줄 수, total: true, cells: 칸(cohort.total) }`(그리는 쪽은 병원 전체 막대를 진한 회색으로).
- 칸 글(AC-2574.4): 수 `formatCount`, 평균 `(a / b).toFixed(1)`, 비율 `injPct(a × 100 / b)`. 전환율 칸 `{ text, sub: fresh > 0 ? \`첫날 ${grpFirst} · 나중 ${grpFresh − grpFirst}\` : undefined, bar: fresh > 0 ? grpFresh / fresh : undefined }`.
- `cohort`가 없으면 `missing`(AC-2574.6), `rows: []`, `partial: null`. note는 늘 같은 글.
- 시험: 칸 글 예(`84명` · `61명 (72.6%)` · `402번` · `4.8번` · `133번` · `1.6번` · `63명 (75.0%)` · `첫날 57 · 나중 6` · `9.3일`), 0명 줄, `visits = fresh`면 `–`, 집계 중 글, 묶음 이름이 든 글 전체, 관리자·그 병원 missing 글.

## 7. 그리기 (TASK-7, `InjWeekPaper.tsx`)
- `injSheetCount` = `weekSheets(view) + (split(view) ? 2 : 1) + 1 + (view.rooms.length > COHORT_COMBINE_MAX ? 1 : 0)`. 원장님별 치료율 장의 쪽 번호 = 함께 담기면 N, 아니면 N − 1.
- 새 안쪽 부품 `CohortSection({ cohort })`(시안 `FollowSection` 모양): `<section data-part="cohort" aria-label="신환 따라가기">` → `Head(title, sub)` → 집계 중이면 `<p data-part="cohort-partial" className="mt-1 text-st-muted" style={size(10)}>` → 표 또는 missing 상자 → 표 아래 글 `<p data-part="cohort-note" className="mt-2 text-st-muted" style={size(9.5)}>`(missing이면 없음).
  - 표(`data-part="cohort-table"`): `w-full border-collapse tabular-nums`, size 12, 머리 칸마다 `bg-accent-soft font-semibold`(원장님 비교 `SIDE_CELL` 정렬 — 첫 칸 왼쪽, 나머지 오른쪽), 몸 줄 `even:bg-st-canvas`, 원장님 칸 = `Dot` + 이름(굵게), 병원 전체 줄 = 굵게 · `bg-accent-soft` · 위 선. 전환율 칸 = 글 + 옆 막대(`ml-1.5 inline-block h-1.5 w-13.5 rounded-full bg-st-line`, 안 채움 = 원장님 줄 `pick(DOT, color)` · 병원 전체 `bg-st-ink-2`, 폭 `percent(bar)`) + 아래 작은 글(`block text-st-muted`, size 9.5).
  - missing 상자: `<div data-part="cohort-missing" className="mt-2 rounded-st-sm border border-line-strong px-4 py-3">` 안에 h4(굵게) + p.
- `InjRatePaper({ view, rate, cohort })`:
  - 함께 담기(`view.rooms.length <= COHORT_COMBINE_MAX`): article 하나 `data-sheet="rates"`, 머리 띠 = `{ ...rate.band, title: \`${rate.band.title} · 신환 따라가기\` }`(aria-label도 이 제목), 몸 `flex flex-col gap-5 px-6 pt-4 pb-3`(20px) 안에 원장님별 치료율 절 → `CohortSection`, `Foot`은 글 없이 쪽 번호 `${N} / ${N}`.
  - 아니면: 원장님별 치료율 article(treat-rate 그대로, 쪽 번호 `${N − 1} / ${N}`) 다음 `<article data-print-inj="" data-sheet="cohort" aria-label={cohort.band.title}>` = `Band(cohort.band)` + 몸 안 `CohortSection` + 쪽 번호만 `${N} / ${N}`.
- 시험: 새 `InjRatePaper.cohort.test.tsx`(절 구조·data-part·집계 중 줄·missing 상자·막대 색·함께 담기 다섯/따로 여섯의 article 수·제목·쪽 번호), `InjWeekPaper.split.test.tsx`의 `injSheetCount` 기대값(원장님 아홉 7 → 8, 나머지 그대로)과 쪽 번호, treat-rate의 `InjRatePaper.test.tsx`(`cohort`를 넘기도록, 다섯 이하 제목·한 장).

## 8. 카드 (TASK-8, `InjWeekSection.tsx`)
- 달마다 보기: `pages.map((page) => ({ month, page, view: injPaper(page, ctxOf(page)) }))`. 그리기 차례는 treat-rate 그대로(`InjWeekPaper` → `InjComparePaper` → `InjRatePaper`)이고 `InjRatePaper`에 `cohort={injCohort(page, ctxOf(page), saved?.who ?? 'clinic')}`를 더한다.
- `printCaption` 한 달 글만 `(주차별 현황 · 원장님 비교 · 원장님별 치료율 · 신환 따라가기)`로. 장 수 합은 그대로 `injSheetCount`.
- 인쇄 규칙(`PRINT_CSS`)·`fitPapers`는 그대로(새 장도 `[data-print-inj]` article이라 제 쪽·제 배율).
- 시험: `InjWeekSection.test.tsx` 종이 차례·종이 아래 글(비트 불러옴 · 저장본 cohort 있음 · 저장본 cohort 없음 관리자/그 병원 상자 · 원장님 여섯이면 장 하나 더). `StatsScreen.test.tsx`는 장 수 기대(시험 자료 원장님 다섯 이하면 그대로)가 깨질 때만 고친다.

## 결정과 트레이드오프
- 기간 = 다음 달 말일까지(사용자 2026-12-04 "11월 말까지로", 처음 "그 달 말일"에서 바꿈). 지난달 숫자가 다음 달 동안 자라므로 할 달 규칙에 "바로 다음 달 표시가 모자라면"을 더한다. 표시 끝 날(`loaded_to`)만 보므로 저장 표시·데스크 함수·트리거를 바꿀 것이 없다 — SQL 없음. 날마다 지난달을 묶음 수만큼 한 번 더 센다(달 하나 묶음 하나 수백 ms).
- 한 사람 한 번(가장 이른 신환 표시 날): 1장 `fresh`(환자·날)와 수가 다를 수 있다 — 표 아래 글에 '한 사람은 한 번'을 적는다. 원장님 = 첫날 원장님, 뒤 내원은 다른 원장님이 봐도 첫날 원장님 줄에 센다.
- 평균 F/U 주기는 모든 '다시 온 사이'를 한데 모은 평균(Σspan ÷ Σ(내원 − 1))이다. 사람마다 평균을 낸 뒤 다시 평균하지 않는다 — 저장 칸을 정수로 두고 원장님 합 = 병원 합이 되게.
- 줄은 그 달 원장님 줄 전부(신환 0인 원장님도 `0명` 줄). 꼬리표 `원장님 {n}명`도 그 달 원장님 줄 수라 1장과 같다. Worker의 `cohort.doctors`는 신환 있는 이름만(저장 몸이 작게).
- 함께 담기 기준 = 1장 원장님 표 수(원장님별 치료율 장의 줄은 다른 묶음 이름이 더해져 조금 많을 수 있다). 다섯이면 두 표 합해 열네 줄쯤이라 A4 가로 한 장에 든다(시안 mock3 넷 장 기준, 다섯은 `fitPapers` 배율로 맞춤).
- 옛 저장본 다시 채우기는 SQL 없이 브라우저 저장소 표시 하나로 한다. 데스크 길은 표를 바로 읽지 못하고(정의자 함수 `desk_inj_week_marks`는 달·묶음·끝 날만 줌) 원장 길만 `page->cohort`를 읽게 하면 길이 둘로 갈리므로, 두 길 모두 '이 브라우저에서 한 번 다 했나'만 본다. 병원 id는 브라우저에 바로 없어서 세션 사용자 id로 칸을 나눈다(한 계정 = 한 병원). 비트 PC가 여럿이면 PC마다 한 번씩 더 저장한다(같은 숫자라 해 없음).
- 한 번 채우기는 inj-week 할 일이 모든 묶음을 끝까지 마쳐야 표시한다. 5분 한도로 끊기면 다음 열기에 처음부터 다시 한다(묶음별 진행은 적지 않음 — 단순하게).

## 위험 / 미해결 질문
- 비트 PC가 다음 달 내내 꺼져 있다가 그 달이 세 달 밖으로 밀리면 그 달은 집계 중으로 남는다(통계 탭 비트 불러오기가 다시 저장하면 굳음).
- 이번 달 보고서의 신환 따라가기는 다음 달 말일까지 늘 집계 중이다(예: 11월 장은 12월 31일까지).
- 3달보다 옛 달의 옛 저장본은 저절로 올리기가 다시 채우지 않는다(통계 탭 비트 불러오기가 저장 묶음 13달을 저장할 때만 채워짐). 그 달 상자 글 '비트 PC에서 웹앱을 열면 … 저장돼요'는 옛 달에는 맞지 않는다 — 시안 때 글을 다시 볼 것.
- 배포 직후 옛 사이트를 열어 둔 탭: 옛 검사(`exactly`)는 `cohort` 열쇠를 모르는 열쇠로 보고 그 줄을 버린다(새로 고침 전까지 그 달이 안 보임). 옛 탭의 저절로 올리기가 같은 끝 날·같은 채움으로 `cohort` 없는 줄을 저장하면 트리거가 새 줄로 바꿔 그 달 숫자가 다시 빠진다(이번 달은 다음 날 다시 채워짐, 지난 달은 한 번 채우기가 이미 끝났으면 상자로 남음). 드물어 받아들인다.
- 한 번 채우기 첫 열기: 처방 든 묶음 수 × 3달을 다시 센다(treat-week 배포 첫 열기와 같은 양). 5분을 넘기면 다음 날 다시 처음부터라, 묶음이 아주 많은 의원은 늦게 끝날 수 있다.
- 원장님 다섯 장이 A4 한 장에 다 드는지 사진으로 본다(넘치면 `fitPapers`가 줄임 — 글이 작아지면 기준을 넷으로).
- 공유 파일: `InjWeekPaper.tsx`·`InjWeekSection.tsx`·`injWeekText.ts`는 treat-rate가 먼저 고친다. Phase 2·3은 treat-rate 합친 뒤에만 한다.
