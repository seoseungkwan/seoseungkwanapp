# 설계: 원장님별 1회 신환 환자 (rx-once-doctor)

## 개요
- 지금 '1회 신환 환자'(rx-month-once)는 Worker `aggregate`가 날마다 처방 줄 `monthOnce`와 고른 처방 합쳐서 `pickOnce`를 세어 날 줄(stats_days.payload)에 저장하고, 화면 `monthOnceView`가 달마다 더한다.
- 이 기능은 같은 셈 고리 안에서 **신환을 신환인 그날의 접수 진료의 몫**으로 나눠 원장님 이름별 숫자를 더 저장한다.
  - 처방 줄 `onceDoctors`: `monthOnce`가 있는(신환 1명 이상) **모든** 처방 줄. 관리자 [다른 처방 보기](REQ-2307)가 그 의원이 고르지 않은 처방도 원장님별로 나눠 보려면 모든 줄에 있어야 한다.
  - `pickOnce.doctors`: 고른 처방 합쳐서.
- 화면은 새 순수 함수 `onceDoctorsView`가 달 × 원장님 칸으로 더하고, ① 환자 탭 카드 안 '원장님별' 칸(기간 합계)과 ② 원장님별 탭 새 카드(달 × 원장님 표)가 같은 결과를 그린다. 보는 중에만 두 카드에 [다른 처방 보기] select를 더한다(쓰는 것 없음).
- 옛 날 줄(원장님 몫 없음)은 **고른 처방 열쇠에 판 표시를 더해** 열쇠를 바꾸는 것으로 다시 센다. 데스크 RPC(`desk_stats_day_marks`)가 이미 `pick_key`를 돌려주므로 SQL이 없다.
- 새 ADR은 두지 않는다(결정은 이 문서 '결정과 트레이드오프'. treat-week는 ADR-064, ADR-062·063은 다른 갈래(sunap-share 등)가 씀).

## 흐름
1. 저절로 올리기(원장·데스크)·통계 [비트에서 불러오기]가 `pickSetOf(고른 처방)`(판 2 열쇠)을 `monthOnce.picks`로 Worker에 싣는다(지금 길 그대로, 열쇠 값만 바뀜).
2. `loadJob`: `extra = toStatsExtra(data, ids)`를 `aggregate` 앞으로 옮기고, `monthOnce`가 있고 `extra`가 있으면 `doctorOf = onceDoctorOf(extra.visits, extra.doctors)`를 만들어 `aggregate(consumption, groups, patientDays, { picks: codes, doctorOf })`.
3. `aggregate`: 그 달 1회 신환 고리(처방 줄)에서 모든 처방의 신환 그날 `doctorOf(환자, 그날)` 몫에 신환·1회를 더하고, 고른 처방 합쳐서 고리에서도 같은 몫에 더한다. 일 칸 처방 줄 `onceDoctors`·`pickOnce.doctors`로 낸다(환자 번호는 여기서 버린다).
4. `toDayPayloads`가 두 칸을 옮긴다(이름 검사·합침). 저장(`stats.ts` `fitDay`)은 64KB를 넘으면 처방 줄 `onceDoctors` → `again` → 처방 줄 `monthOnce`·`pickOnce.doctors` 차례로 뺀다(지금 있는 `again`보다 새 칸을 먼저 버린다 — 검토 고침).
5. 서버: stats_days.payload 검사는 `jsonb_typeof(payload) = 'object'`·크기(64KB)뿐이라 새 선택 칸은 SQL이 필요 없다. 읽을 때 `validateDayPayload`가 새 규칙으로 검사한다(원장·데스크·관리자 보는 중·AI 경로 같은 함수).
6. 화면: StatsSections가 저장된 날 줄(`input.days`)·원장님 차례(비트 칸 원장님별 환자·매출 표 줄 차례, 없으면 [])를 ①·② 카드에 준다. 두 카드가 각자 고른 처방을 읽어 `pickSetOf` → `onceDoctorsView`. 보는 중이면 `otherRxOptions`로 select 목록을 만든다.

## 공유 약속 (Phase 1 작업이 같이 쓰는 이름 — 글자 그대로)
아래 파일의 주인 작업만 그 파일을 고친다. 다른 작업은 아래와 **글자 그대로 같은** 임시 뼈대를 자기 작업 폴더에 만들어 컴파일·시험해도 되지만 커밋하지 않는다(커밋 전 `git status`에 자기 Files만 남긴다). 합치면 주인 작업 것이 들어간다.

### `src/types/monthOnce.ts` 더함 (TASK-2)
```ts
/** 원장님 몫 한 분(spec rx-once-doctor AC-2301.2·AC-2301.3). name = 원장님 이름 또는 '진료의 미지정'. newPatients ≥ 1 */
export type OnceDoctor = { name: string; newPatients: number; once: number }
/** 날 저장 줄의 고른 처방 합친 숫자(spec rx-month-once AC-4302.1) + 원장님 몫(rx-once-doctor AC-2302.1, 없으면 원장님 몫을 세기 전 줄) */
export type PickOnce = { key: string; newPatients: number; once: number; doctors?: OnceDoctor[] }
```
(`PickSet`·`MonthOnceAsk`는 그대로. `PickSet` 주석의 key 설명은 "key = pickKeyOf(codes)"로 고친다.)

### `src/types/payload.ts` 더함 (TASK-2) — `DayPayload` rx 줄
```ts
// rx 줄 형에 더함: onceDoctors = 그 줄 신환·monthOnce의 원장님 몫(monthOnce가 있는 줄에만, spec rx-once-doctor AC-2302.1)
onceDoctors?: OnceDoctor[]
```

### `src/types/analysis.ts` 더함 (TASK-1)
```ts
// RxStats에 더함 (일 칸 · aggregate 넷째 인자에 doctorOf가 있고 그 처방 신환이 1명 이상일 때만)
onceDoctors?: OnceDoctor[]
// BucketStats.pickOnce에 더함 (일 칸 · picks가 하나 이상이고 doctorOf가 있을 때만)
pickOnce?: { newPatients: number; once: number; doctors?: OnceDoctor[] }
```
(`import type { OnceDoctor } from './monthOnce'`)

### `src/components/stats/pickSet.ts` 더함 (TASK-2)
```ts
/** 판 표시(spec rx-once-doctor AC-2303.1). 처방 코드에 없는 글자 '#'로 시작한다 */
export const PICK_KEY_MARK = '#BY-DOCTOR'
/** 고른 처방 열쇠 판 2 = groupKey([...codes, PICK_KEY_MARK]) */
export function pickKeyOf(codes: readonly string[]): string
// pickSetOf는 key만 pickKeyOf(codes)로 바뀐다
```

### 함수 모양
```ts
// src/lib/analytics/onceDoctor.ts (새 파일, TASK-1) — 환자 자료 구역
export function onceDoctorOf(
  visits: readonly Pick<VisitLine, 'p' | 'd' | 'h' | 'doc'>[],
  doctors: ReadonlyMap<string, string | null>,
): (patient: number, day: string) => string

// src/lib/analytics/aggregate.ts (TASK-1) — 넷째 인자만 넓힘
export function aggregate(
  rows: ConsumptionRow[],
  groups?: readonly RxGroupDef[],
  patientDays?: readonly PatientDay[],
  monthOnce?: { picks: readonly string[]; doctorOf?: (patient: number, day: string) => string },
): Aggregates

// src/components/stats/onceDoctorsView.ts (새 파일, TASK-3) — React 없음. choice는 monthOnceView의 MonthOnceChoice 그대로
export type OnceDoctorCell = { newPatients: number | null; once: number | null; rate: number | null }
export type OnceDoctorsRow = { month: string; label: string; counting: boolean; cells: OnceDoctorCell[] } // cells = doctors 차례
export type OnceDoctorsView =
  | { kind: 'none' }
  | { kind: 'ready'; doctors: string[]; rows: OnceDoctorsRow[]; total: OnceDoctorCell[]; missing: boolean; old: boolean }
export function onceDoctorsView(
  days: readonly DayPayload[],
  choice: MonthOnceChoice,
  range: DateRange,
  today: string,
  order: readonly string[],
): OnceDoctorsView
export type OtherRxOption = { code: string; name: string; newPatients: number }
export function otherRxOptions(days: readonly DayPayload[], range: DateRange, today: string, picked: readonly string[]): OtherRxOption[]
```

## 1. Worker 셈 (TASK-1)
- `onceDoctorOf`: `p < 0` 줄을 빼고 (환자, 날)마다 접수 줄을 모아 `h` 오름(null은 뒤)·같으면 넣은 차례로 본다. 이름 = `doctors.get(doc)`이 빈 글이 아닌 글자일 때. 이름이 있는 첫 줄의 이름, 없으면 `NO_DOCTOR`. 표는 한 번 만들고(Map) 함수는 찾기만 한다. 환자 번호는 함수 밖으로 나가지 않는다.
- `aggregate`: `BucketAcc`에 두 모음을 더한다(일 칸만) — `onceDoctors: Map<number(처방 번호), Map<string(이름), { newPatients: number; once: number }>>`, `pickDoctors: Map<string, { newPatients: number; once: number }>`.
  - 그 달 1회 신환 고리(지금 `rxDays`, 모든 처방): `day.rx.get(rx)?.visit.get(patient) === NEW`인 날 `doctorOf(patient, day.key)` 몫 `newPatients++`, `lastInMonth`이면 `once++`. 처방 줄 `newPatients`(countPatients)와 같은 표시를 보므로 줄마다 합 = 그 줄 `newPatients`·`monthOnce`.
  - 고른 처방 합쳐서 고리(지금 `pickDays`): `day.visit.get(patient) === NEW`인 날 그 몫 `newPatients++`, `lastInMonth`이면 `once++`. 지금 `pickOnce` 셈과 같은 자리라 합이 같다.
  - `doctorOf`가 없으면 두 더함을 하지 않는다(AC-2301.1).
  - `toStats`: `DayExtras`에 `doctors: boolean`을 더해 일 칸 처방 줄에 `onceDoctors`(그 줄 모음이 있을 때), `pickOnce`에 `doctors`를 싣는다. 이름 글자 차례, `newPatients` 0 항목 없음(모음에 넣을 때 늘 1 이상).
- `loadJob`: `toStatsExtra`를 `toPatientDays` 바로 뒤로 옮긴다(같은 `ids` — 차트 → 번호 표라 같은 환자는 같은 번호. 진료 줄·접수 줄 번호는 앞의 두 줄이 이미 정해 바뀌지 않는다). `monthOnce`가 있고 `extra !== null`이면 `doctorOf`를 싣는다. `bit.extra`·`view.sections` 등은 그 같은 `extra`를 쓴다(두 번 만들지 않는다).
- 도우미 답 v2(`extra` 없음)는 원장님 몫이 없다 — 화면은 그 날을 '원장님 몫 전'으로 본다.

## 2. 저장 모양 · 검사 · 저장 · 열쇠 (TASK-2)
- `toDayPayloads` `withMonthOnce`: 처방 줄에 `monthOnce`를 붙일 때 칸 줄에 `onceDoctors`가 있으면 함께 붙이고, `pick`을 만들 때 `bucket.pickOnce.doctors`가 있으면 `doctors`를 붙인다. 이름이 `isText(name, true)`(validate.ts)를 지나지 못하면 `NO_DOCTOR`(doctorStats.ts)로 바꾸고 같은 이름 항목을 합친다. 이름 글자 차례.
- `validate.ts`: 새 함수 `onceDoctorsOf(value, newPatients, once)`(목록 검사 + 합 맞춤, 새 배열·새 객체로 돌려줌)를 두고, 지금 `rxMonthOnceOf`·`pickOnceOf`에는 그 부름 몇 줄만 더한다(`exactly`의 선택 열쇠에 `onceDoctors`·`doctors`). `onceDoctors`는 `monthOnce`가 있어야 받는다. `MAX_DOCTORS`(100)·`isText`·`isCount`·`exactly`·`listOf`를 그대로 쓴다. treat-week가 같은 파일의 inj page 부분을 고치므로 새 함수는 '그 달 1회 신환' 묶음 바로 아래에 둔다.
- `stats.ts` `fitDay`: 넘으면 먼저 `withoutOnceDoctors`(처방 줄 `onceDoctors`만 뺀 새 줄, `pickOnce.doctors`·`again`은 남김) → 그래도 넘으면 `again` 뺌(지금) → 그래도 넘으면 `withoutMonthOnce`(지금 — 처방 줄 `monthOnce`와 함께 `pickOnce.doctors`도 뺀다. `onceDoctors`는 이미 빠졌고, 검사가 `monthOnce` 없는 줄의 `onceDoctors`를 거절하므로 이 안에서도 남아 있으면 뺀다). fu-rate 어림으로 큰 날은 이미 ~51KB + again ~18KB라, 새 칸 때문에 지금 보이던 같은 처방 재방문이 사라지지 않게 이 차례로 정했다.
- `pickSet.ts`: `pickKeyOf(codes) = groupKey([...codes, PICK_KEY_MARK])`. `groupKey`의 codeList가 codeKey(대문자)·겹침 뺌·글자 차례로 맞추므로 '#BY-DOCTOR'는 늘 한 줄로 들어가고, 코드에 '#'이 없는 한 판 1 열쇠와 겹치지 않는다. `validate.ts` `PICK_KEY` 모양은 그대로 맞다. `runUpload.ts`에 같은 이름의 지역 함수(141줄 근처)가 있지만 runUpload.ts는 이 함수를 불러오지 않으므로(키는 `pickSetOf`를 거쳐 옴) 그대로 둔다.
- (라)는 고치지 않는다: `monthOnceTodo`가 `mark.pickKey !== input.pickKey`인 끝난 달을 할 달로 본다. 원장 표시는 `payload->pickOnce->>key`, 데스크 표시는 RPC `pick_key` — 둘 다 지금 있다.

### 날 줄 크기 어림 (stats_days 한 줄 한도 64KB = 65,536바이트)
- 항목 하나 `{"name":"김원장","newPatients":3,"once":1}` ≈ 52바이트(한글 이름 3자 = 9바이트, jsonb가 넣는 빈칸 포함), 처방 줄마다 열쇠 `"onceDoctors":[]` ≈ 16바이트.
- 항목 수 = Σ(신환이 있는 처방 줄 × 그 줄 원장님 수) ≤ min(그날 (신환, 처방) 짝 수, 신환 있는 처방 줄 수 × 원장님 수). 원장님 몫은 신환이 있는 줄에만 붙는다(재진만 있는 줄은 늘지 않는다).
- 보통 날(신환 10~30명, 신환 있는 처방 줄 30~80개, 줄마다 원장님 1~2분): 약 40~160항목 → 약 2~9KB 더함. `pickOnce.doctors`는 원장님 수만큼(< 0.5KB).
- 큰 날(신환 있는 처방 줄 200개 × 원장님 3분 = 600항목): 약 31KB 더함. 지금 줄(처방 줄 이름·숫자·묶음·again)과 합쳐 64KB를 넘으면 `fitDay`가 처방 줄 원장님 칸을 먼저 빼고(그날만 처방 하나 보기의 원장님 몫 전), 같은 처방 재방문·합쳐서 원장님 칸·1회 신환 숫자는 남는다.
- 실제 비트 날 크기 재기(진료 뒤)는 stats-snapshot에서 남은 일과 함께 본다.

## 3. 화면 (TASK-3)
### onceDoctorsView · otherRxOptions
- 보는 기간(끝이 오늘 뒤면 어제까지)의 날 줄, 같은 날은 뒤의 줄. 없으면 none.
- 그날 볼 신환이 있는지: 합쳐서 = 처방 줄 가운데 `set.codes`(codeKey)에 든 줄의 `newPatients > 0`이 하나라도, 처방 하나 = codeKey가 `code`와 같은 첫 처방 줄의 `newPatients > 0`(monthOnceView와 같은 판단). 없으면 그날은 보지 않는다.
- 볼 날의 종류(AC-2304.3): `monthOnceTo` 없음·(처방 하나) 그 줄 `monthOnce` 없음 → 그 달 모름 + missing · (처방 하나) 그 줄 `onceDoctors` 없음 / (합쳐서) `pickOnce?.key !== set.key`·`pickOnce.doctors` 없음 → 그 달 모름 + old · 아니면 원장님 몫을 센 날. 지난 달이고 `monthOnceTo !== 그 달 말일`이면 그 달 1회 모름 + missing(신환은 더함).
- 달 칸·합계·비율·원장님 차례는 requirements AC-2304.4~2306.6. 달 칸 글은 monthOnceView의 `labelOf`, 비율은 `rateOf`(TASK-3이 monthOnceView.ts에서 내보내기만 더한다 — 동작은 그대로).
- `otherRxOptions`(AC-2304.7): 같은 날 줄 고르기·기간 규칙, codeKey로 묶음, 이름은 가장 늦은 날 줄 이름(빈 글이면 코드), 고른 처방 codeKey 뺌, 신환 많은 차례·같으면 code.
### 고르기 상태 (두 카드 같은 규칙, 카드마다 따로)
- `chosen: string | null`(누른 단추의 codeKey, null = 합쳐서)와 `other: string | null`(select로 고른 codeKey, 보는 중에만). `other`가 있고 지금 목록에 있으면 choice = `{ kind: 'rx', code: other }`, 단추는 모두 `aria-pressed` 거짓. 단추를 누르면 `other = null`. 목록에서 빠진 `other`는 없는 것으로 본다(AC-2307.5, select 값도 '').
- 그 의원이 고른 처방이 없으면: `other`가 없을 때 select·안내만(표 없음), 있으면 그 처방 표.
### ① RxMonthOnceSection
- 카드가 표를 그릴 때만 `onceDoctorsView(input.days, choice, range, today, order)`. 이름(미지정 뺌) 2명 이상이면 아래 글들 다음에 `<section>`(h3 "원장님별") — 머리 줄 + 원장님 줄. 줄 모양은 지금 표 줄과 같은 격자(150px · 96px · 나머지), 1회 칸은 지금 `OnceCell` 모양(막대 14px, 기간 합계라 진한 색).
- 새 prop `order: readonly string[]`(기본 []). StatsSections가 비트 칸 원장님별 환자·매출 표(`bitState(bit).doctors`가 표일 때 `rows`의 label)를 준다.
- 보는 중(`useReadOnly()`)이면 단추 다음(고른 처방이 없으면 고른 처방 없음 상자 자리)에 [다른 처방 보기] select + 안내 한 줄(시안 2판 `?s=admin`).
### ② OnceDoctorsSection (새 파일 `sections/OnceDoctorsSection.tsx`)
- `{ input, order, active }`. 고른 처방 읽기는 ① 카드의 `useMonthOncePicks`를 내보내 쓰되 `{ waitActive: true }`로 처음 active가 참이 될 때까지 읽지 않는다(AC-2306.6). ① 카드의 동작(처음 그릴 때 읽기)은 그대로다.
- 단추·설명·상태 상자·[다시 읽기]·[다른 처방 보기]·글 모양은 ① 카드와 같은 것을 쓴다(같은 파일에서 상수·작은 부품을 내보내 함께 쓴다 — 글을 두 벌 두지 않는다).
- 표: `role="table"`, 격자 `150px repeat(n, minmax(0,1fr))`, 원장님 칸은 막대(시안 `.dc .track` 높이) + 굵은 수 · 비율 + 아래 작은 글. 합계 줄은 막대 없이 굵은 줄.
### StatsSections
- 원장님별 Panel: 지금 `StatsCard`(원장님별) 다음에 `!uis && bitShown !== undefined && doctorsTab(bitShown).kind === 'ready'`일 때 `<OnceDoctorsSection input={input} order={order} active={tab === 'doctors'} />`.
- 환자 Panel: 지금 `RxMonthOnceSection`에 `order`를 더한다.
- `order`는 한 곳에서 `useMemo`로 만든다(비트 칸이 없거나 원장님 한 분이면 []).

## 4. 보는 중 처방 골라 보기 (REQ-2308, TASK-4 · TASK-5)
- `RxPickerSection.tsx`만 고친다(`useRxPicks`·`RxPickSearch`·저장소는 그대로). `readOnly = useReadOnly()`.
- 보는 중 고르기: `const [viewPicks, setViewPicks] = useState<readonly RxPick[] | null>(null)`. 쓰는 고르기 `shown = readOnly && viewPicks !== null ? viewPicks : picks` — `lines`·`rows`·칩·표·`RxPickAgain`·`RxPickOnce`가 모두 `shown`에서 나온다(지금 `picks` 자리).
- 보는 중 손잡이: 넣기/다시 누름 = codeKey가 같은 줄이 있으면 빼고 없으면 끝에 더함(목록 줄 `{ code, name }` 그대로 — 목록은 이미 `isSavableLine`으로 거름), 칩 빼기 = 그 codeKey 뺌, [모두 지우기] = []. 처음 바꿀 때 `viewPicks`가 null이면 지금 `picks`에서 시작한다. 그래프 열림 잊기(`forget`·`forgetAll`)는 지금과 같다. `useRxPicks`의 `toggle`·`remove`·`clear`는 부르지 않는다.
- 찾기 칸: 지금 `<WriteOnly>` 감싸개를 빼고, 보는 중이 아니면 지금 손잡이, 보는 중이면 위 손잡이를 준다. `disabled={state !== 'ready'}` 그대로. 보는 중이면 찾기 칸 바로 아래 `<p className="mt-2 text-small text-st-muted">` ④ 글(③ [다른 처방 보기] 안내 줄과 같은 모양 — ③은 `DESC = 'text-small text-st-muted'`. 화면 확인 뒤 고침: 처음엔 `text-ink-2`로 적어 ③보다 진했다). [다시 저장] 오류 카드는 `<WriteOnly>` 그대로(보는 중엔 저장하지 않으니 나오지도 않음).
- admin-view AC-8008.1의 '처방 고르기(넣기·빼기·비우기) 없음'은 이 명세가 바꾼다: 보는 중에도 보이고 저장하지 않는다. 그 시험(`viewMode.test.tsx` 'AC-8008.1: 처방 카드 묶음별 추세에 [묶음 고치기]가 없고, 처방 골라 보기는 …')은 합친 뒤 TASK-5가 이 명세 AC로 고쳐 쓴다(TASK-4 폴더에는 아직 Phase 1의 viewMode.test 고침이 없고, TASK-3도 같은 파일을 고치므로 Phase를 나눔).

- (전체 시험 고침, TASK-7) ② 카드 표 감싸개 위 간격과 ①·② [다른 처방 보기] 상자(`OTHER_BOX`) 위 간격은 간격 단계 안의 `mt-3`이다(`classes.test.ts` AC-204.6 규칙 — `mt-2.5` 금지).

## 시안과 다른 곳
- 제목 수준: 시안은 카드 안 h3·칸 h4로 그렸지만 앱은 카드 제목이 h2(`StatsCard`)라 ② 카드 제목은 h2, ① 칸 제목은 h3이다.
- ① 칸 자리: 시안은 합계·아래 글 바로 다음. 앱은 못 센 날 글·고르기 바뀜 글이 있으면 그 다음이다(카드 글끼리 붙여 둠).
- ② 원장님 칸이 하나도 없는 상태(시안에 없음): "이 기간에 원장님별로 나눌 신환이 없어요." 상자, 못 센 날·원장님 몫 전이면 그 글만.
- ② 원장님 몫 전 상태: 시안은 모든 원장님 칸을 그렸지만 앱은 아는 달에서 신환이 있는 원장님만 칸으로 둔다(기간 전체가 원장님 몫 전이면 칸이 없고 원장님 몫 전 글만).
- 원장님 한 분 글: 시안 글 대신 앱의 지금 원장님별 탭 한 줄(DOCTORS_SINGLE)을 그대로 둔다(그 글은 이 기능이 바꾸지 않는다).
- [다른 처방 보기] 목록이 비는 때(시안에 없음): select를 두지 않는다.
- REQ-2308(보는 중 처방 골라 보기)은 시안이 없다 — 사용자 "시안없이 해". 찾기 칸은 그 병원 화면 부품 그대로, 안내 줄은 ③ 안내 줄과 같은 모양(작은 글·옅은 색).

## 결정과 트레이드오프
- **한 분 몫**: 원장님별 환자·매출 표의 신환(doctorStats)은 첫 내원일에 두 분께 접수하면 두 분 다 센다. 1회 신환은 비율이라 한 사람을 두 번 세면 합이 병원 숫자와 달라져, 그날 첫 접수 줄 한 분 몫으로 정했다. 두 표의 원장님 신환이 드물게 다를 수 있다.
- **이름 없는 진료의 → 진료의 미지정**: 진료의 코드는 서버로 보내지 않는다(달 줄 sections와 같은 규칙). 화면 원장님별 표는 코드를 이름 대신 보이지만 이 카드는 미지정에 넣는다.
- **모든 처방 줄에 원장님 몫**: 관리자 [다른 처방 보기]가 아무 처방이나 원장님별로 보려면 필요하다(사용자 요청). 크기는 신환 있는 줄에만이라 보통 날 2~9KB(위 어림). 넘치면 처방 줄 원장님 칸을 먼저 뺀다(지금 있는 `again`보다 먼저).
- **원장님 몫을 처방 줄·pickOnce 안에 둠**: 검사가 '원장님 합 = 그 줄(합친) 숫자'를 맞춰 볼 수 있다.
- **열쇠 판 2로 다시 세기(SQL 없음)**: 새 표시 칸을 데스크 RPC에 더하려면 SQL(함수 모양 바꿈)이 필요하다. 열쇠를 바꾸면 지금 (라)·데스크 RPC 그대로 12달을 한 번 다시 센다. 값: 배포 뒤 첫 열기에 비트 약 13달치 읽기 한 번(고르기를 바꿀 때와 같은 양). 그동안 지금 카드 [고른 처방 합쳐서]는 지난 달이 '–' + 고르기 바뀜 글로 보인다.
- **[다른 처방 보기]는 보는 중에만, 쓰지 않음**: 그 의원 고르기(`stats_rx_picks`)를 관리자가 바꾸지 않는다(보는 중은 읽기만, admin-view). 고름은 카드 안 React 상태뿐이다.
- **보는 중 처방 골라 보기는 그 칸 안 상태뿐**: 관리자가 그 의원 고르기를 바꾸면 그 의원 화면·저절로 올리기(고른 처방 열쇠)가 바뀌므로 쓰지 않는다. 다른 카드에 넘기지도 않는다(1회 신환 카드는 자기 [다른 처방 보기]가 있다).
- **② 고른 처방 읽기는 탭을 열 때부터**: 원장님별 탭을 열지 않으면 읽지 않아 통계 화면 처음 열기의 읽기 수가 늘지 않는다.

## 위험 / 미해결 질문
- 배포 직후 ~ (라) 다시 세기가 끝날 때까지(뒤에서 몇 분, 창을 닫으면 다음 날 처음 열기): 지금 '1회 신환 환자' 카드 [고른 처방 합쳐서]가 지난 달 '–' + 고르기 바뀜 글, 원장님 칸은 '–' + 원장님 몫 전 글. 처방 하나 보기 달 숫자는 그대로다. 사용자에게 미리 알린다.
- **고른 처방이 없는 의원**: 열쇠가 없어 판 2로 다시 세지 않는다. 오늘(12-04) rx-month-once 배포 뒤 이 배포 전에 이미 (라)로 다시 센 달은 처방 줄 `onceDoctors`가 없어, 관리자 [다른 처방 보기]의 원장님 나눔만 그 달 '원장님 몫 전'이다(달 표 숫자는 보임). 오늘 그 사이에 웹앱을 열지 않은 의원은 아직 `monthOnceTo`가 없어 (라)가 새 코드로 다시 세므로 괜찮다. 고치는 길: 그 의원 PC에서 기간을 [비트에서 불러오기], 또는 그 의원이 처방을 하나라도 고르면 다음 날 다시 센다.
- 관리자가 보는 다른 의원은 그 의원 PC가 배포 뒤 웹앱을 열어 다시 셀 때까지 원장님 몫 전으로 보인다.
- 끝난 달이 하나도 할 달이 아닌 의원(처음 쓰는 달)은 이번 달 앞 날들이 말일 지나 (라)가 볼 때까지 원장님 몫 전이다(드묾).
- 64KB를 넘어 처방 줄 원장님 칸을 뺀 날은 열쇠가 같아 다시 세지 않는다 → 그 날이 든 달은 처방 하나 보기([다른 처방 보기] 포함)의 원장님 칸이 원장님 몫 전으로 남고, 원장님 몫 전 글의 "다시 불러오면 보여요"가 그 달엔 맞지 않는다(다시 불러와도 같은 크기라 또 빠짐 — 큰 날만, 지금 monthOnce를 뺀 날과 같은 성질). [고른 처방 합쳐서] 원장님 칸은 `again`까지 빼도 넘는 아주 큰 날에만 빠진다.
- treat-week(같은 날 진행, ADR-064)도 `plan.ts`·`runUpload.ts`·`validate.ts`(inj page)·`StatsScreen.tsx`·`StatsScreen.test.tsx`·`viewMode.test.tsx`·`AutoUpload.test.tsx`를 고친다. 이 기능은 `plan.ts`·`runUpload.ts`·`StatsScreen.tsx`를 고치지 않고, 나머지는 새 함수·새 describe 묶음·지금 줄 몇 개 바꿈으로만 고친다. 합칠 때 겹침을 손으로 푼다.
- 시험의 고른 처방 열쇠가 `groupKey(codes)`로 박힌 곳(AutoUpload.test·RxMonthOnceSection.test·viewMode.test·StatsScreen.test)은 `pickKeyOf(codes)`로 바꿔야 한다(tasks.md에 주인을 정함).

## 시험 계획
- TASK-1: onceDoctor.test(차례·null 시·이름 없음·p<0·접수 줄 없음), aggregate.test(doctorOf 없음 = 지금과 깊게 같음, 있음 = 모든 처방 줄 합·pickOnce 합·picks 빔에도 처방 줄 칸·차례·0 항목 없음·두 고른 처방 한 번·말일 경계·주달 칸 없음), jobs.test(extra 있음/없음 × picks 있음/null/monthOnce 없음 → aggregate 넷째 인자, 날 줄에 두 칸이 실린 실제 모양, view·memory 그대로).
- TASK-2: toDayPayloads.test(옮김·이름 바꿈·합침·차례·없음), validate.test(받기·거절 표·돌려준 값), stats.test(줄이는 차례 셋·줄인 줄 검사 지남), pickSet.test(pickKeyOf·pickSetOf 열쇠), AutoUpload.test(실리는 열쇠가 판 2).
- TASK-3: onceDoctorsView.test(none·합쳐서·처방 하나·missing 세 갈래·old 네 갈래·이번 달·차례·합계·비율 버림·같은 날 뒤 줄·어제까지·otherRxOptions), RxMonthOnceSection.test(칸 있음/없음·단추 바꿈·old 글·글자 그대로·보는 중 select 다섯 가지), OnceDoctorsSection.test(글 차례·칸 세 모양·합계·빈 칸·상태 넷·읽기 때·늦은 답·보는 중 select), viewMode.test(보는 중 ①·② 같은 카드·select·쓰기 없음), StatsScreen.test·PeriodSummary.test(탭 카드 차례·제목 수·읽기 수).
- TASK-4: RxPickerSection.test(보는 중 아님 = 지금 그대로·안내 줄 없음 · 보는 중 찾기 칸·안내 글자 그대로·처음 = 저장한 고르기 · 넣기·다시 누름·칩 빼기·모두 지우기가 표·칩·재방문·횟수 묶음을 바꾸고 쓰기 함수 셋을 부르지 않음 · 읽는 중 막힘 · 읽기 실패 오류 카드 · 내렸다 다시 그리면 저장한 고르기). `useReadOnly`는 흉내(vi.mock)로 바꾼다.
- TASK-5(합친 뒤): viewMode.test(보는 중 처방 골라 보기에 글 칸·안내 줄이 있고, 넣고 빼도 쓰기 함수(WRITES)를 부르지 않으며, 1회 신환 카드 고른 처방은 그대로).
- 마지막: 전체 시험·lint·build, 합성 자료 화면(ssk-screen-check) PC 너비 1440·1024로 시안 상태 여덟(pt·pt-rx·dr·dr-rx·missing·old·one·admin)과 견줌.
