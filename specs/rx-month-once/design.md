# 설계: 1회 신환 환자 (rx-month-once)

## 개요
- 환자별 판단(그 처방을 그 달 안에 또 받았나)은 비트 자료를 가진 Worker(환자 자료 구역)에서만 한다. 서버에는 날 줄(`stats_days.payload`)에 숫자만 더한다.
  - 처방 줄마다 `monthOnce`(그날 그 처방 신환 가운데 그 달 말일까지 그 처방을 또 안 받은 수) — 신환이 있는 줄에만.
  - 날 줄에 `pickOnce: { key, newPatients, once }`(고른 처방 합쳐서, 한 사람 한 번)와 `monthOnceTo`(셈 끝 날).
- 화면은 저장된 날 줄을 달마다 더한다(REQ-4306). 지난 달은 `monthOnceTo` = 말일인 날만 굳은 숫자, 이번 달은 '집계 중'.
- 지난 달을 굳히는 길은 둘이다. ① 통계 화면에서 그 기간을 불러오면 셈 끝 날이 말일까지 간다. ② 저절로 올리기가 (라) 규칙으로 최근 12달 가운데 굳지 않은 달을 지금 새 조각으로 다시 저장한다(REQ-4304).
- `schemaVersion`은 그대로(선택 칸, first90 `once`·`again`·`sunap`과 같은 방식). ADR은 새로 쓰지 않는다: 데스크가 고른 처방을 읽는 것은 ADR-049(데스크 올리기)의 묶음 읽기와 같은 종류다.

## 흐름
```
[통계 화면 불러오기]  readRxPicks() ─pickSetOf→ PickSet|null ┐
[저절로 올리기]       readRxPicks() ─pickSetOf→ PickSet|null ┤
                                                             ▼
requestLoad(..., monthOnce: { picks })  ──postMessage──▶  Worker loadJob
                                                             │ aggregate(rows, groups, patientDays, { picks: codes })
                                                             │   → 일 칸 rx[].monthOnce · pickOnce{newPatients,once}
                                                             │ toDayPayloads(result, { lastDone, pickKey })
                                                             ▼   → DayPayload.monthOnceTo · pickOnce{key,…} · rx[].monthOnce
                            saveStats(validateDayPayload · fitDay) ──▶ stats_days
[환자 탭 카드]  input.days(저장된 날 줄) + useRxPicks() ─monthOnceView→ 달 줄 · 합계 · 안내
```

## 공유 약속 (Phase 1 작업이 같이 쓰는 이름 — 글자 그대로)
아래 파일의 주인 작업만 그 파일을 고친다. 다른 작업은 아래와 **글자 그대로 같은** 임시 뼈대를 자기 작업 폴더에 만들어 컴파일·시험해도 되지만 커밋하지 않는다(커밋 전 `git status`에 자기 Files만 남긴다). 합치면 주인 작업 것이 들어간다.

### `src/types/monthOnce.ts` (새 파일, TASK-2)
```ts
/** 고른 처방 묶음(처방 탭 › 처방 골라 보기). key = groupKey(codes), codes = codeKey(대문자)·겹침 뺌·글자 차례 */
export type PickSet = { key: string; codes: string[] }
/** Worker 불러오기에 싣는 '그 달 1회 신환' 셈 요청. picks null = 고른 처방이 없거나 못 읽음(pickOnce를 만들지 않음) */
export type MonthOnceAsk = { picks: PickSet | null }
/** 날 저장 줄의 고른 처방 합친 숫자(spec rx-month-once AC-4302.1) */
export type PickOnce = { key: string; newPatients: number; once: number }
```

### `src/types/payload.ts` 더함 (TASK-2) — `DayPayload`
```ts
// rx 줄 형에 더함: monthOnce = 그날 그 처방 신환 중 그 달 말일까지(셈 끝 날까지) 그 처방을 또 안 받은 수. newPatients > 0인 줄에만
rx: Array<{ code: string; name: string; type: string; patients: number; newPatients: number; returning: number; once?: number; monthOnce?: number }>
// 날 줄에 더함
monthOnceTo?: string // 'YYYY-MM-DD'. 셈 끝 날 = earlier(lastDone, 그 달 말일). 그날 − 1일 ~ 그 달 말일
pickOnce?: PickOnce
```

### `src/types/analysis.ts` 더함 (TASK-1)
```ts
// RxStats에 더함 (일 칸 · aggregate 넷째 인자가 있을 때만)
monthOnce?: number
// BucketStats에 더함 (일 칸 · picks가 하나 이상일 때만)
pickOnce?: { newPatients: number; once: number }
```

### `src/types/stats.ts` 더함 (TASK-1) — `StatsLoadRequest`
```ts
monthOnce?: MonthOnceAsk // 있으면 날 줄에 monthOnce·monthOnceTo(·pickOnce)를 싣는다(rx-month-once REQ-4301). 없으면 열쇠가 없다
```

### 함수 모양
```ts
// src/lib/analytics/aggregate.ts (TASK-1)
export function aggregate(
  rows: ConsumptionRow[],
  groups?: readonly RxGroupDef[],
  patientDays?: readonly PatientDay[],
  monthOnce?: { picks: readonly string[] },
): Aggregates

// src/workers/stats/jobs.ts (TASK-1) — opts에 monthOnce?: MonthOnceAsk 더함
export function loadJob(
  text: string,
  opts: { from: string; to: string; today: string; closeToday: boolean; groups?: readonly RxGroupDef[]; sunap?: StatsSunapGroups; monthOnce?: MonthOnceAsk },
): { view: StatsLoaded; memory: StatsMemory; bit: BitMemory }

// src/workers/statsClient.ts (TASK-1) — req에 monthOnce?: MonthOnceAsk 더함(나머지 그대로)
export function requestLoad(worker: WorkerLike, req: { …지금 칸…; monthOnce?: MonthOnceAsk }, opts?: { timeoutMs?: number }): Promise<StatsLoaded>

// src/lib/payload/toDayPayloads.ts (TASK-2)
export function toDayPayloads(result: AnalysisResult, monthOnce?: { lastDone: string; pickKey: string | null }): DayPayload[] | null

// src/components/stats/pickSet.ts (새 파일, TASK-2, React 없음)
export function pickSetOf(picks: readonly { code: string }[]): PickSet | null

// src/components/stats/useStatsWorker.ts (TASK-5) — load 인자에 더함
picks?: Promise<PickSet | null> // 주면 requestLoad에 monthOnce: { picks: await picks }. 안 주면 monthOnce 없음

// src/components/stats/monthOnceView.ts (새 파일, TASK-3, React 없음)
export type MonthOnceChoice = { kind: 'all'; set: PickSet } | { kind: 'rx'; code: string }
export type MonthOnceRow = {
  month: string // 'YYYY-MM'
  label: string // '9월' · '9월 4일~' · '12월 ~2일' · '12월 4일~20일' · (두 해) '2025년 12월'
  counting: boolean // 이번 달(오늘이 든 달)
  newPatients: number | null // null = 합쳐서 보기에서 그 달에 못 센 날·고르기 바뀐 날이 있음(처방 하나 보기는 늘 수)
  once: number | null // null = 그 달에 못 센 날(또는 고르기 바뀐 날)이 있음
  rate: number | null // ⌊once × 1000 ÷ newPatients⌋ ÷ 10. 신환 0·null 또는 once null이면 null. 화면 글은 rate.toFixed(1)
}
export type MonthOnceTotal = Pick<MonthOnceRow, 'newPatients' | 'once' | 'rate'>
export type MonthOnceView =
  | { kind: 'none' }
  | { kind: 'ready'; rows: MonthOnceRow[]; total: MonthOnceTotal; missing: boolean; setChanged: boolean }
export function monthOnceView(days: readonly DayPayload[], choice: MonthOnceChoice, range: DateRange, today: string): MonthOnceView

// src/components/stats/sections/RxMonthOnceSection.tsx (새 파일, TASK-3)
export function RxMonthOnceSection({ input, active }: { input: StatsInput; active: boolean }): JSX.Element
// 같은 파일 안(내보내지 않음): 카드 전용 고르기 읽기. readRxPicks()를 직접 부른다(useRxPicks.reread는 실패 때만 다시 읽어 쓰지 않음)
// function useMonthOncePicks(active: boolean): { picks: readonly RxPick[] | null /* 마지막으로 읽은 고르기, 아직 없음 = null */; state: 'reading' | 'ready' | 'failed'; retry(): void }

// src/lib/storage/autoUpload.ts (TASK-4) — StatsMarks 날 표시에 더함
export type StatsMarks = {
  days: { day: string; partial: boolean; hasSunap: boolean; onceTo?: string | null; pickKey?: string | null }[] // undefined = 모름(데스크 SQL 전)
  months: { month: string; partial: boolean; dropoffAsOf: string | null }[]
}

// src/lib/autoUpload/plan.ts (TASK-4)
export const MONTH_ONCE_MONTHS = 12 // (라)가 보는 끝난 달 수(이번 달 − 12 ~ − 1)
// PlanInput에 더함
pickKey?: string | null // 지금 고른 처방 열쇠. null = 고른 처방 없음, undefined = 못 읽음(고르기 조건은 보지 않음)
export function monthOnceTodo(input: PlanInput, fill: DateRange): Set<string> // (라)의 할 달('YYYY-MM'). 그날 두 번째 열기면 빈 Set

// src/components/autoUpload/runUpload.ts (TASK-4) — UploadGroups에 더함
export type UploadGroups = { rx: readonly RxGroupDef[]; sunap: StatsSunapGroups | null; inj: InjGroup | null; picks?: PickSet | null } // picks undefined = 못 읽음
```

## 1. Worker 셈 (TASK-1)
- `aggregate` 넷째 인자가 있을 때만 센다(파일 길 `analyzeFiles`·대시보드 `readBitDays`는 지금 결과 그대로 — 지금 시험 기대값이 바뀌지 않는다).
- 날 번호: 일 칸 `BucketAcc.at`(DAY_ZERO부터 며칠째)을 쓴다. 그 달 말일 번호 = `at + (그 달 날 수 − 그날 일)`. 날짜 계산은 `lib/analytics/dates.ts`만 쓴다.
- `monthOnce`: 이미 있는 `rxDays`(처방 번호 → 환자 → 그 처방을 받은 서로 다른 날의 일 칸, `again` 고리에서 `at` 차례로 정렬됨)를 다시 돈다. 환자 p의 날 목록에서 각 날 b에 대해 `b.rx.get(rx)?.visit.get(p) === NEW`이고 바로 다음 날이 없거나 그 `at` > b의 말일 번호면 b의 `monthOnce` 칸(`Map<rx, number>`, 일 칸만)에 1. 정렬은 `again` 고리가 이미 했으므로 순서를 기대는 경우 그 고리 뒤에 둔다(아니면 직접 정렬).
- `pickOnce`: 고른 코드를 대문자로 맞춘 집합 S. 처방 번호마다 `rxCodes.texts[id].toUpperCase() ∈ S`인지 한 번만 본다. 환자마다 고른 처방을 받은 서로 다른 날(일 칸, `at` 차례, 겹침 없음)을 모은다. 일 칸 b에서 고른 처방 줄 중 하나라도 표시가 NEW인 환자 집합 = 그날 신환(newPatients), 그중 그 환자의 고른 처방 날 목록에서 b 다음 날이 없거나 b의 말일 번호 뒤인 환자 = once. 모든 일 칸에 `{ newPatients, once }`(없으면 0·0)를 둔다.
- `toStats(..., isDay)`: 일 칸이고 넷째 인자가 있으면 처방 줄마다 `monthOnce: bucket.monthOnce.get(id) ?? 0`, picks가 있으면 `pickOnce`. 환자 번호는 여기서 버린다.
- `loadJob`: 지금 `lastDone` 계산을 `toDayPayloads` 앞으로 옮겨 같이 쓴다. `opts.monthOnce`가 있으면 `aggregate(consumption, groups, patientDays, { picks: monthOnce.picks?.codes ?? [] })`, `toDayPayloads(result, { lastDone, pickKey: monthOnce.picks?.key ?? null })`. `fillGroupCounts`는 `{ ...day, groups }`라 새 칸이 그대로 남는다.
- `createStatsHost().load`: 메시지의 `monthOnce`를 꺼내 loadJob에 넘긴다(있을 때만).
- `requestLoad`: `monthOnce`가 있으면 `{ picks: picks === null ? null : { key: picks.key, codes: [...picks.codes] } }`를 새로 만든다.

## 2. 저장 모양 · 검사 · 저장 (TASK-2)
- `toDayPayloads` 둘째 인자가 있으면 `toPayload`에서 날 줄마다:
  - `monthOnceTo = earlier(lastDone, monthRange(monthOf(day)).to)`. `monthOnceTo < addDays(day, -1)`이면(정상 흐름에는 없음) 세 칸 모두 두지 않는다.
  - `rxPayload`: `newPatients > 0`이고 칸에 `monthOnce`가 있으면 `line.monthOnce`. 0인 줄에는 두지 않는다(날 줄 65,536바이트 한도를 아끼려고 — 하루 처방 줄 대부분이 재진 줄이다).
  - `pickKey !== null`이고 칸에 `pickOnce`가 있으면 `pickOnce: { key: pickKey, newPatients, once }`.
- `validateDayPayload`: `exactly(value, DAY_KEYS, ['again', 'sunap', 'monthOnceTo', 'pickOnce'])`, 처방 줄은 `rxOf(value, false, ['once', 'monthOnce'])`. 새 검사 함수는 따로 둔다(`dayMonthOnceOf`·`pickOnceOf` — stats-snapshot과 같은 함수를 고치지 않게). 열쇠 모양은 validate.ts 안 새 정규식 `PICK_KEY = /^t[0-9a-f]{16}$/`(treatmentView `GROUP_KEY`와 같은 글. 지금 `GROUP_ID`는 더 넓어 쓰지 않는다 — 환자 자료 구역 밖 components 파일을 import하지 않으려고 글을 옮겨 둔다)를 쓴다.
- `lib/storage/stats.ts` `fitDay`: `again`을 뺀 뒤에도 넘으면 `withoutMonthOnce`(처방 줄 `monthOnce`만 뺀 새 줄). `monthOnceTo`·`pickOnce`는 남겨 저절로 올리기 (라)가 같은 달을 매일 다시 읽지 않게 한다.
- `partSave`(loadPlan.ts): 코드는 바꾸지 않는다. `withoutOnce`는 `once`만 지우고 새 칸은 `{ ...line }`로 남는다. 시험만 더한다(AC-4302.4).
  - 까닭: `once`는 '읽기 끝날까지 또 받았나'라 읽기 끝에 따라 값이 바뀌지만, `monthOnce`는 (그날, 말일]만 보고 그 끝을 `monthOnceTo`에 적는다. 오늘보다 앞에서 끝나는 조각의 read 끝은 save 끝 달 말일 이후라(cutSaves·pastPlan) 그 안 날은 모두 굳은 값이다.
- `pickSetOf`: `codeList`와 같은 규칙(codeKey·겹침 뺌·글자 차례)으로 codes, key = `groupKey(codes)`(빼는 처방·조건 없음). 빈 목록이면 null.

## 3. 화면 숫자 · 카드 (TASK-3)
### monthOnceView
- 범위: `{ from: range.from, to: range.to > today ? addDays(today, -1) : range.to }`(onceView와 같다). 범위 안 날 줄이 없으면 `none`. 같은 날 줄이 둘이면 뒤의 것.
- 달 줄: 범위 첫 달 ~ 끝 달. counting = 달 === monthOf(today). 말일 = `monthRange(month).to`.
- 날마다(처방 하나 `rx`): line = codeKey가 같은 첫 처방 줄. 없거나 newPatients 0이면 넘어감. 신환 += newPatients. `line.monthOnce`가 없거나, counting이 아니고 `day.monthOnceTo !== 말일`이면 그 달 unknown(missing). 아니면 1회 += monthOnce.
- 날마다(합쳐서 `all`): 고른 코드 집합의 줄 가운데 newPatients > 0인 줄이 없으면 넘어감. `monthOnceTo` 없음 → missing. `pickOnce?.key !== set.key` → setChanged. 아니면 신환 += pickOnce.newPatients, 그리고 counting이 아니고 monthOnceTo !== 말일이면 missing, 아니면 1회 += pickOnce.once. missing·setChanged인 날이 하나라도 있는 달은 신환·1회 모두 null이다(합친 신환은 한 사람 한 번이라 모르는 날을 처방 줄 합으로 대신하면 같은 사람을 두 번 셀 수 있다 — 2026-12-04 검토, 사용자 잠든 동안 정한 기본값).
- 달 1회: unknown이면 null(합쳐서면 신환도 null). 비율·합계는 AC-4306.4. 화면 비율 글 = `rate.toFixed(1)`(rate는 이미 버린 값, RxPickOnce.tsx `rateText`와 같음). `missing`·`setChanged`는 그런 날이 하나라도 있었는지(줄 단위가 아니라 보기 전체).
- 달 칸 글: 첫 달이고 범위 첫날 ≠ 1일이면 시작 `{d}일`, 끝 달이고 범위 끝날 ≠ 말일이면 끝 `{d}일`. 둘 다 → `{M}월 {a}일~{b}일`, 시작만 → `{M}월 {a}일~`, 끝만 → `{M}월 ~{b}일`. 범위 첫해 ≠ 끝해면 첫 줄과 1월 줄은 `{YYYY}년 ` 앞붙임.

### RxMonthOnceSection
- `StatsCard title="1회 신환 환자"`(desc 없음 — 설명은 고른 것에 따라 바뀌어 본문 첫 줄 `<p>`로 둔다). 본문은 시안 `#block` 그대로: 설명 `p.desc` → 처방 안내 `p.desc` → 단추 줄 `.picks`(높이 32, 누른 것 accent 테두리·accent-soft 바탕·accent-strong 글·600) → 표 `.grid`(칸 150px · 96px · 나머지, 간격 20, 줄 사이 선) → 합계 `.total`(600, st-ink) → 아래 글 `.note` → 못 센 날 글 → 고르기 바뀜 글. 시안 `.anno`(시안 설명)는 만들지 않는다.
- 막대: 트랙 높이 14·모서리 3·바탕 `#F1F3F6`에 해당하는 토큰(지금 막대 트랙과 같은 토큰), 채움 `bg-accent`, 이번 달 채움 `bg-st-h2` + 1px accent 안쪽 테두리. 값 칸 너비 116·오른쪽 맞춤, "{a}명"은 `font-semibold text-ink`. 색·토큰은 RxPickOnce·bar-scale 막대와 같은 이름을 쓴다(새 색 없음).
- 고른 처방: 카드는 `useRxPicks()`를 쓰지 않는다(`reread()`는 state가 'read-failed'일 때만 다시 읽는다 — useRxPicks.ts `reread`). 같은 파일 안 `useMonthOncePicks(active)`가 `readRxPicks()`를 직접 부른다: 처음 그릴 때 한 번, `active`가 거짓→참으로 바뀔 때마다 한 번(탭 칸은 숨겨도 남아 있으므로 — StatsTabPanel `hidden`), [다시 읽기]를 누를 때 한 번. 상태는 마지막으로 읽은 고르기(picks, 처음엔 null) · reading · failed뿐이다. 읽기 번호를 하나씩 올려 마지막 읽기의 답만 쓰고, 내려간 뒤에는 상태를 바꾸지 않는다. picks가 있으면 다시 읽는 동안·다시 읽기 실패 때도 그것으로 그린다(실패는 표 아래 오류 상자 없이 다음 열기에 다시 읽음). picks가 null이면 reading → 읽는 중 글, failed → 오류 상자(RxPickerSection과 같은 `ErrorWithAction` 모양을 이 파일 안에 둔다 — 그 파일의 함수는 내보내지 않으므로). StatsSections는 `active={tab === 'patients'}`를 준다.
- 고른 것 상태: `useState<string | null>(null)`(null = 합쳐서, 글자 = 처방 codeKey). 그 codeKey가 지금 고르기에 없으면 합쳐서로 본다.
- 상태 차례: ① `uis`면(StatsSections에서) UisNote만. ② `monthOnceView`가 `none` → 합쳐서 설명 + `.empty` 자료 없음 상자. ③ 고르기를 아직 한 번도 못 읽음(picks null) → 합쳐서 설명 + 읽는 중 글 또는 오류 상자. ④ 고른 처방 0개 → 합쳐서 설명 + `.empty` 고른 처방 없음 상자. ⑤ 표.
  - ②의 none 판단은 고르기와 상관없이 날 줄만 본다(choice는 아무거나 — `{ kind: 'rx', code: '' }`로 불러도 none 판단은 같다).
- StatsSections: 환자 탭 `Panel`에서 환자 `StatsCard` 바로 뒤에 `uis ? <StatsCard title="1회 신환 환자"><UisNote>{UIS_WHY.block}</UisNote></StatsCard> : <RxMonthOnceSection input={input} active={tab === 'patients'} />`. 관리자 보는 중도 같은 줄(쓰기 단추가 없어 WriteOnly 필요 없음).

## 4. 통계 화면 불러오기 (TASK-5)
- StatsScreen `readParts` 시작에서 `groups.forLoad()` 옆에 `picksForLoad()` 하나: `Promise.race([readRxPicks().then(pickSetOf), 5초 뒤 null]).catch(() => null)` — 거절하지 않는다. 모든 조각의 `load({ …, picks })`에 같은 프라미스를 준다.
- `useStatsWorker.load`: `picks`가 있으면 `const set = await picks`(비트 요청 뒤에 기다림 — 비트 요청은 이것을 기다리지 않는다) → `requestLoad(..., monthOnce: { picks: set })`.
- 보는 중(readOnly)은 불러오기가 없으니 바뀌는 것이 없다.

## 5. 저절로 올리기 (TASK-4)
- 표시(TASK-4): 원장 `readStatsMarks` select에 `onceTo:payload->>monthOnceTo, pickKey:payload->pickOnce->>key`를 더하고 `toDayMark`가 `onceTo`·`pickKey`(글자면 그 값, 아니면 null)를 채운다. 데스크 `readDeskStatsMarks`의 줄 변환은 `month_once_to`·`pick_key` 열쇠가 **있을 때만** 같은 규칙(`'month_once_to' in row`), 없으면 두 칸을 두지 않는다. 기존 `toDayMark` 모양은 두고 새 함수(`withOnceMark`)를 따로 둔다.
- 계획(TASK-4): `monthOnceTodo(input, fill)`은 그날 처음 열 때만 본다(`firstToday` = throughDay가 null이거나 어제보다 앞 — uploadPlan의 주사치료 현황 관문과 같은 식). 두 번째 열기면 빈 Set. 그 밖에는 달 M ∈ [이번 달 − 12, 이번 달 − 1] ∩ 채울 기간, 말일 ≤ 어제. M의 날 표시를 모아 하나라도 `onceTo === undefined`면 건너뜀. 아니면 `onceTo === null || onceTo < 말일` 이거나 (`typeof input.pickKey === 'string'` && `mark.pickKey !== input.pickKey`)인 표시가 있으면 M을 넣는다. `todoMonths`는 `|| onceDue.has(month)` 한 마디만 더한다(나머지 규칙·차례·새 조각/옛 조각 규칙 그대로).
- 실행(TASK-4): `runUpload`의 두 `requestLoad`에 `monthOnce: { picks: groups.picks ?? null }`, `planWith`에 `pickKey: groups === null || groups.picks === undefined ? undefined : (groups.picks?.key ?? null)`. `AutoUpload.readGroups`는 `readRxPicks().then(pickSetOf).then((picks) => ({ ok: true, picks }), () => ({ ok: false }))`를 같이 읽어 `{ ...groups, picks }`(실패면 picks 열쇠 없음).
- 비용: 기능을 올린 뒤 첫 그날 처음 열기는 최근 12달이 모두 할 달이라 새 조각이 약 13달(≈400일, 읽기 −31일 포함)을 한 번에 읽는다 — 지금 새 조각 한도(24달) 안이다. 5분 한도(`RUN_MS`)는 일과 일 사이에서만 본다(runUpload 일 고리 맨 앞): 이 조각은 시작하면 5분을 넘어도 끝까지 읽는다. 창을 닫거나 통계 화면이 비트 차례를 가져가 끊기면 저장된 것이 없어 다음 그날 처음 열기에 처음부터 다시 읽는다(이어 하지 않음). 그 뒤로는 보통 지난 달 하나도 할 달이 되지 않는다(달 말일은 다음 달 실행만 덮으므로 (가)가 이미 그 달 전체를 다시 저장한다). (라)가 일을 만드는 것은 짧은 기간 불러오기가 말일만 덮은 경우와 고르기를 바꾼 뒤뿐이고, 고르기를 바꿀 때마다 다음 그날 처음 열기에 약 13달 읽기가 한 번 생긴다.

## 6. 데스크 SQL (TASK-6)
- `supabase/migrations/20261204020000_rx_month_once_desk.sql`:
  - `drop policy if exists "데스크 고른 처방 읽기" on public.stats_rx_picks; create policy … for select to authenticated using (hospital_id = (select public.my_desk_hospital_id()));`
  - `drop function if exists public.desk_stats_day_marks(date, date);` 뒤 같은 몸에 칸 둘을 더해 다시 만든다(`returns table (day date, partial boolean, has_sunap boolean, month_once_to text, pick_key text)`, `select d.day, d.partial, d.payload ? 'sunap', d.payload ->> 'monthOnceTo', d.payload -> 'pickOnce' ->> 'key'`). `revoke all … from public, anon, authenticated; grant execute … to authenticated;`(20261124020000_desk_upload.sql과 같은 글).
  - 칸을 text로 두는 까닭: 저장 값 모양이 틀려도 함수가 깨지지 않게(날짜 검사는 화면 쪽 `isYmd`).
- 시험 `supabase/rxMonthOnceDesk.rls.test.ts`: PGlite에 지금 모든 migration 사슬 + 이 파일(두 번). autoUploadInjGroup.rls.test.ts·deskUpload.rls.test.ts 방식.
- 차례: 사용자가 이 SQL을 Supabase SQL Editor에 붙여 넣은 **뒤** 웹을 올린다. 거꾸로여도 깨지지는 않는다. SQL 전 데스크는: 표시 RPC 줄에 새 칸이 없어 `onceTo`가 undefined → (라)를 건너뛴다(AC-4304.1·.2). 고른 처방 표는 RLS가 0줄을 줘 `readRxPicks()`가 실패 없이 []를 돌려주고 `pickSetOf`가 null → `picks`·`pickKey`가 null(undefined 아님)이라 날 줄에 `pickOnce`가 안 실리고 고르기 조건도 보지 않는다. SQL 뒤에는 데스크도 고르기를 읽어 pickKey가 글자가 되므로, 그동안 `pickKey: null`로 저장된 최근 12달 표시 때문에 다음 그날 처음 열기에 약 13달 다시 읽기가 한 번 생긴다(그 뒤 굳음).

## 시안과 다른 곳
- 비율은 시안 스크립트의 `toFixed(1)`(반올림) 대신 소수 첫째 자리 아래 버린 값을 `toFixed(1)`로 쓴다(first90 onceView·RxPickOnce와 같은 규칙). 시안 숫자는 합성이다.
- [고른 처방 합쳐서]에서 못 센 날·고르기 바뀐 날이 있는 달은 신환 칸도 "–"이고 합계는 "합계 · 신환 – · 1회 신환 환자 –"다. 시안 4판 setchanged·missing 상태는 신환 수(58명)를 보였지만, 합친 신환은 한 사람 한 번이라 그 날의 수를 알 수 없다(2026-12-04 명세 검토, 사용자가 잠든 동안 정한 기본값 — 사용자에게 알림). 처방 하나 보기는 시안처럼 신환 수가 보인다.
- 기간이 두 해에 걸칠 때 첫 줄·1월 줄 앞 "{YYYY}년 "은 시안에 없다(시안 기간은 한 해 안). 한 해 안이면 시안과 같다.
- 첫 달·끝 달이 둘 다 일부인 경우("{M}월 {a}일~{b}일")는 시안에 없다.
- 읽는 중·읽기 실패·의사랑 안내는 시안에 없어 지금 앱 글·모양을 그대로 쓴다.
- 시안 `.anno`(노란 시안 설명 줄)는 만들지 않는다.

## 결정과 트레이드오프
- **처방별 숫자는 모든 처방 줄(신환 있는 줄)**: 고르기와 상관없어 고르기를 바꿔도 처방 하나 보기는 바로 맞다. 합쳐서만 고르기 열쇠에 묶인다(시안 메모 "합쳐 본 숫자는 처방 고르기 묶음 기준").
- **셈 끝 날을 저장**: `once`처럼 조각마다 빼는 규칙 대신 값이 어디까지 셌는지를 적어, 화면이 굳은 값인지 스스로 가린다. 나눠 읽기·지난 기간 계획 어디서 저장해도 같은 규칙이다.
- **lastDone 기준**: 오늘(끝나지 않음)까지 읽은 줄은 셈 끝 날이 어제라 말일인 오늘(예: 11-30 낮)에 불러와도 11월이 굳은 것으로 잘못 보이지 않는다.
- **카드가 고르기를 직접 읽음**: 고르기 훅을 StatsSections로 올리면 RxPickerSection과 그 시험을 크게 고쳐야 하고, 훅의 `reread`는 실패 때만 다시 읽는다. 카드 안 작은 읽기(한 줄 select)를 탭이 다시 열릴 때마다 하면 처방 탭에서 바꾼 고르기가 바로 보인다.
- **(라) 12달**: 통계 화면에서 가장 긴 빠른 기간(12개월)만큼. 더 옛 달은 그 기간을 직접 불러오면 굳는다.

## 위험 / 미해결 질문
- **stats-snapshot과 같은 파일**(폴더 seoseungkwanapp-injweek, 갈래 feat-stats-snapshot, 명세 0a6efe32): 두 명세 Files가 겹치는 곳은 `src/lib/autoUpload/plan.ts`·`src/components/autoUpload/runUpload.ts`·`src/components/autoUpload/AutoUpload.tsx`·`AutoUpload.test.tsx`·`src/lib/payload/validate.ts`·`src/components/stats/StatsScreen.tsx`·`src/components/stats/viewMode.test.tsx`다. stats-snapshot은 validate.ts 끝에 새 묶음을, plan.ts·runUpload.ts에 새 일 종류와 새 시험 파일을 더하고 StatsSections.tsx·aggregate.ts는 고치지 않는다. 그래서 이 기능은 validate.ts 새 함수(`dayMonthOnceOf`·`pickOnceOf`)를 파일 끝이 아니라 `validateDayPayload` 바로 위에 두고, plan.ts는 `monthOnceTodo`를 `todoMonths` 바로 뒤에 두며 `UploadTask` 종류는 늘리지 않는다. 지금 함수에는 한두 줄만 더해 충돌을 작게 하고, 나중에 합치는 쪽이 다시 맞춘다.
- **데스크 SQL이 필요**: 의원 비트 PC가 데스크 계정으로 저절로 올리기를 돌리면 SQL 없이는 합쳐서 숫자가 그 의원에서 늘 '–'다. 사용자가 SQL 한 번 붙여 넣기가 늘었다(미해결: 사용자에게 알림).
- **첫 실행 비용**: 기능 올린 뒤 첫 그날 처음 열기가 최근 13달가량을 한 번 다시 읽는다(비트 PC, 뒤에서, 5분을 넘을 수 있음 — 끊기면 다음 날 처음부터). **고르기를 바꿀 때마다** 다음 그날 처음 열기에 약 13달 비트 읽기가 한 번 생긴다. 데스크 SQL을 넣은 뒤에도 한 번 생긴다.
- **남은 옛 날 줄**: 저장된 날인데 다시 읽은 자료에 그날 줄이 없으면(비트에서 그날 접수를 모두 지움) 그 날 표시가 굳지 않아 (라)가 그 달을 12달이 지날 때까지 매일 다시 읽을 수 있다. (라)가 그날 처음 열기에만 돌므로 하루 한 번까지이고, 매우 드물며 12달 뒤 끝난다.
- **고르기 읽기 실패한 불러오기**: 그 불러오기가 저장한 날은 `pickOnce`가 없어 합쳐서 숫자가 '고르기 바뀜' 글과 함께 '–'다(다시 불러오면 풀림). 저절로 올리기는 (라)가 다음 실행에 다시 저장한다.
- **1회 신환 정의의 '신환'**: 비트 신환 표시 그대로다. 같은 환자가 두 날 신환 표시면 두 날 다 센다(지금 처방 줄 신환과 같은 규칙).

## 시험 계획
- 순수: plan (라) 두 번째 열기에는 없음 · aggregate(합성 줄, 말일 경계·다음 달·다른 처방·같은 날 두 줄·두 고른 처방·대소문자), toDayPayloads, validate(받기·거절 표), fitDay, partSave 그대로, pickSetOf, monthOnceView(상태 none·rx·all·zero·missing·setchanged·counting·두 해·일부 달), plan (라)(모름 건너뜀·12달 경계·이번 달 제외·고르기 열쇠).
- 화면: RxMonthOnceSection(시안 상태 8개의 글자·aria-pressed·막대 너비·집계 중 표, 다시 읽기, 의사랑), viewMode(보는 중 같은 카드), StatsScreen(불러오기 메시지 monthOnce·읽기 실패 null·readRxPicks 부르는 수).
- Worker·통로: jobs(loadJob 날 줄 칸·monthOnce 없으면 그대로·host.load 전달), statsClient(메시지 모양).
- 저절로 올리기: storage 표시(원장 select 글·데스크 칸 있음/없음), runUpload(requestLoad 인자·pickKey), AutoUpload(readGroups picks 실패 격리).
- SQL: rxMonthOnceDesk.rls.test.ts(데스크 읽기·넣기 못 함·다른 병원 0줄·함수 칸·권한·두 번).
- 끝나면 합성 자료 화면(ssk-screen-check)으로 PC 너비 1440·1024를 찍어 시안과 견준다(폰 너비는 찍지 않음).
