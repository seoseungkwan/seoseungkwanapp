# 설계: 통계에서 비교할 하루 · 한 주 · 한 달 고르기

> 기능 ID: `stats-compare` · 요구사항 `requirements.md`(REQ-12601~12612) · 시안 `docs/mockups/stats-compare/`(승인 2026-12-12).
> SQL · 새 표 · 서버 경로 · 새 패키지 · 도우미 새 판 없음. 환자 자료 구역 울타리 그대로(`lib/analytics/board/rebase.ts`는 합계만 다루는 순수 함수).

## 1. 흐름

```
[ViewPick 상태]  단위 + 여러 날(PeriodPick · cmp) + 하루/주/달(보는 값 · 빠른 고르기 · 직접 고른 값)
   ▼ viewPick.ts (순수)
[ViewPlan]  choice(StatsView) · want · period(BoardPeriod, prev = 고른 상대) · askPrev · savedPrev · base{ period, choice, want } | null
   ├─ 지금 훅들: useStatsData(choice) · useStatsRevenue(range) · useStatsSunap(range) · sections · split   ← previous가 고른 상대라 저절로 따라온다
   ├─ useBaseAnswers(base): 비교할 쪽 board 합계 · 세 칸 · 처방별 · 저장본 · 매출
   ├─ useBoardSources: A 합계(Worker는 askPrev로 물음) → 견준 상대가 다르면 rebaseTotals(A, B)
   └─ baseBoard: reportSources(A 자료, B 기간, B 것) → collectAll → BoardData.base
[cardModel]  models/index.ts 한 자리 → data.base가 있고 view 카드면 pairCard(지금 모델, B 모델)
[BoardCard · SummaryRow · GroupBlock · Viz]  새 그림 종류만 더 그린다
```

- 핵심: **비교할 쪽은 '그 기간을 보는 쪽으로 골랐을 때와 같은 자료 모으기 · 같은 카드 모델'을 한 번 더 돌린 것**이다. 카드마다 비교 식을 새로 쓰지 않는다.
- `BoardData.base`는 통계 탭 화면 자료에만 붙인다. 보고 탭(`reportSources`) · 받는 HTML(`collectAll(sources)`) · 의원 비교에는 없다 → 짝짓기도 없다(REQ-12611). 받는 HTML의 보는 기간은 고른 상대와 견준 숫자라 비교 단추도 그 이름 하나다(`period.span · vs`가 있으면, AC-12611.4). 보고 탭이 같은 날들을 원래 상대와 볼 때 비트 칸은 화면 자료 것을 그대로 쓴다(그 날들만 센 값, `reportSources`).

## 2. 파일

| 파일 | 일 |
|---|---|
| `src/types/statsBoard.ts` | `BoardPeriod.span?` · `vs?`, `Viz` 새 종류와 선택 칸(§3) |
| `src/components/stats/periodPick.ts` | `StatsAgainst` · `StatsView` 타입 |
| `src/components/stats/view.ts` | `StatsRange.against?` · `rangeOf`가 against를 앎 · `readSpan` 앞뒤 |
| `src/components/stats/useStatsData.ts` · `useStatsSunap.ts` · `useStatsRevenue.ts` · `loadPlan.ts` · `board/sources.ts` | 읽을 범위(§5) |
| `src/components/stats/board/viewPick.ts` **새** | 고르기 상태 · 날짜 규칙 · 이름 · ViewPlan · 안내 줄(순수) |
| `src/components/stats/board/periods.ts` | `josa` '은' · 닫는 괄호 떼기 · `periodText`(span) |
| `src/lib/analytics/board/rebase.ts` **새** | `rebaseTotals(now, base, keepRetention)` |
| `src/components/stats/board/pairCard.ts` **새** | 카드 짝짓기 · 그림 짝 · 꼬리 글 · 까닭 |
| `src/components/stats/board/pairViz.ts` **새** | 막대 이름 맞추기 · 날마다 → 요일/7일 묶기 |
| `src/components/stats/board/models/index.ts` | `cardModel` 끝에서 `pairCard` |
| `src/components/stats/board/viz/{Viz,Charts,Blocks}.tsx` · `viz/Pair.tsx` **새** | 그림 |
| `src/components/stats/board/PeriodLine.tsx` | 두 줄 · 안내 줄 |
| `src/components/stats/board/SpanPicker.tsx` **새** | ◀ 날짜 ▶ · 달력 |
| `src/components/stats/board/useBaseBoard.ts` **새** | 비교할 쪽 묻기 · 자료 |
| `src/components/stats/board/useBoardSources.ts` | `askPrev` · `savedPrev` · `baseTotals` 받기 |
| `src/components/stats/board/{SummaryRow,GroupBlock}.tsx` | 위 칸 ▲▼ |
| `src/components/stats/StatsScreen.tsx` | 잇기 |

## 3. 타입

```ts
// types/statsBoard.ts
BoardPeriod += { span?: 'day' | 'week' | 'month'   // 있으면 짝 비교
                 vs?: 'year' }                     // 여러 날 · 작년 같은 때
Viz += { kind: 'pair'; wide?: true; legend?: string[]
         rows: { name: string; value: number | null; text: string; parts?: number[] }[] }   // [비교할 쪽, 보는 쪽] 차례
Viz bars  += { prev?: { name: string; nowName: string; values: (number | null)[] } }
Viz stack += { prev?: { name: string; values: (number | null)[] } }
Viz hbars += { pairNames?: [prev: string, now: string] } · rows[] += { prev?: { value: number; text: string } | null }

// periodPick.ts
export type StatsAgainst = { kind: 'against'; of: StatsChoice; base: { from: string; to: string; name: string } }
export type StatsView = StatsChoice | StatsAgainst        // StatsChoice는 그대로(옛 고르기 판이 씀)

// view.ts
StatsRange += { against?: true }

// board/collect/index.ts
export type BoardBase = { data: BoardData | null; name: string; nowName: string; lack: BaseLack | null }
export type BaseLack = 'reading' | 'closed' | 'load' | 'away' | 'merge' | 'far'
BoardData += { base?: BoardBase }
```

`collectAll`은 base를 만들지 않는다. 화면(`useBaseBoard`)이 다 만든 뒤 `{ ...data, base }`로 붙인다.

## 4. viewPick.ts

```ts
export type SpanUnit = 'day' | 'week' | 'month'
export type ViewUnit = 'many' | SpanUnit
export type SpanRel = 'prev' | 'week' | 'year'          // week는 하루만
export type SpanPick = { a: string; rel: SpanRel | null; b: string | null }   // 값: 하루 ymd · 주 월요일 ymd · 달 YYYY-MM
export type ViewPick = { unit: ViewUnit; pick: PeriodPick; cmp: 'prev' | 'year'; day: SpanPick; week: SpanPick; month: SpanPick }
export type SpanClock = { today: string; open: (day: string) => boolean }
export type SpanSide = { value: string; range: DateRange; name: string; long: string }
export type SpanSides = { a: SpanSide; b: SpanSide; cut: boolean }

openDays(rows: readonly { day: string; totals: { patients: number } }[], hours: WeekHours | null): (day: string) => boolean
startView(clock): ViewPick
setUnit · setMany(pick) · setCmp · setA(view, value, clock) · setB · setRel · stepValue(unit, value, dir, not, clock): string | null
relValue(unit, a, rel, clock): string | null      // 2020-01-01 앞이면 null(단추 막힘)
sidesOf(view, clock): SpanSides                    // 하루·주·달만
monthGrid(unit, shown, view, side, clock)          // 달력 칸(값 · 글 · 막힘 · 흐림 · a/b 표시)
viewPlan(view, clock): ViewPlan
spanNotes(input): { tone: 'warn' | 'info'; text: string }[]   // 글 안 [이 기간 불러오기]는 화면이 굵게
```

- `open` 판정(AC-12602.1): 저장된 날이 있으면 첫 ~ 마지막 저장 날 사이는 '환자 1명 이상 줄이 있음', 그 밖과 저장된 날이 없을 때는 `hours`의 그 요일 진료(없으면 일요일만 쉼).
- 어제 = `addDays(today, -1)`. `last.week` = 어제의 월요일, `last.month` = 어제의 달.
- 자르기(AC-12602.3): 시안 `sides()` 그대로 — `n = min(센 날 수 A, 센 날 수 B)`, 각 끝 = min(첫날 + n, 제 말일).
- `viewPlan`:
  - 여러 날 · 바로 앞, 그리고 최근 12달 · 올해 누적: `choice = statsChoiceOf(pick)` · `period = boardPeriod(pick)` · `want = wantOf(pick)` · base 없음. **이 기능 앞과 같은 값**(AC-12605.3).
  - 여러 날 · 작년: `natural = boardPeriod(pick)`, `prev = natural.yoy`(null이면 바로 앞으로), `period = { ...natural, prev, prevName: '작년 같은 때', yoy: null, vs: 'year' }`, `choice = against(of, prev)`, `askPrev = savedPrev = natural.prev`, base = 합계만(`pair: false`).
  - 하루 · 주: `key 'custom'`, `choice = against({custom, unit:'day', A}, B)`, `want = { kind: 'custom' }`, `askPrev = B`, `savedPrev = null`, base `pair: true`.
  - 달: A 범위가 `boardPeriod({key:'mYYYY-MM'})`의 범위와 같으면 key · want가 그 달, `savedPrev` = 그 기간의 natural prev. 아니면 하루 · 주와 같다. base want도 B로 같은 규칙.
  - `period.partial` = 여러 날은 지금 규칙, 하루 · 주 · 달은 늘 거짓('아직 세는 중' 꼬리표 대신 안내 줄).
  - base period = `{ key, name: B 이름, range: B, prev: null, prevName: '', yoy: null, partial: false, savedAt: null, today, span }`.
  - base choice = `against(B, B 자신)` — 매출 · 날 숫자를 B만 읽는다.

## 5. 읽을 범위
- `rangeOf(today, against)` = `rangeOf(of)`에서 `previous = base(이름 · why = 이름)`, `lastYear = null`, `against = true`, `load.from` = 두 쪽 첫날 가운데 앞 날이 든 달 1일. `finishedCohort` · `period` · `grain` · `bucket`은 그대로.
- `readSpan` = `{ from: min(previous.from, lastYear.from, current.from), to: max(current.to, previous.to) }`. 지금 쓰는 기간은 비교가 늘 앞이라 값이 같다.
- `spanOf(period)` · `boardCover(period)`도 min/max. `loadPlan`에서 '지금 보는 기간 끝'을 쓰는 자리는 `readSpan(range).to`로 본다.
- `useStatsSunap`: `range.against`면 `previous` 범위도 따로 한 번 더 읽어 잇는다(겹치는 날은 하나).
- `useStatsRevenue`: `enabled?: boolean`(기본 참). 거짓이면 읽지 않고 `state: 'reading'`.
- 예약은 `boardWithAppts`를 쪽마다 부른다(비교할 쪽은 `previous: null`) → 저절로 두 토막.

## 6. rebase.ts

`rebaseTotals(now, base, keepRetention = false)`: `now`의 비교 칸을 `base`의 '지금' 값으로 바꾼 새 합계. `base`가 null이면 모두 null.

| 칸 | 바꾸는 값 |
|---|---|
| ops `prevArrivals` · `prevAppts` · `prevStays` | base ops의 같은 '지금' 값 |
| patients 범위마다 `prev` | base 같은 열쇠 범위의 지금 수 |
| retention `fresh · again · fates · keep · comeBack`의 `prev` | base의 `cur`(keepRetention이면 그대로) |
| revenue 범위마다 `prev` · `prevMix` | base 범위의 rev · visits · days · wdDays · mix |
| rx 줄마다 `prevVisits` | base 같은 처방의 내원 |
| summary docs `prev` | base 같은 원장님의 `now` |

- 기준 시험: 같은 가짜 줄로 `rebaseTotals(computeBoard(A, prev null), computeBoard(B, prev null))`이 `computeBoard(A, prev B)`와 **깊이 같다**. 모양이 다르면(한쪽에만 있는 열쇠 · 줄 차례 · 줄 수 제한) `computeBoard` 쪽 규칙을 따른다. 저장본에서 줄 수가 잘려 알 수 없는 값은 null이다(0으로 적지 않음).

## 7. useBaseBoard.ts · useBoardSources.ts

```ts
useBaseAnswers({ base, loads, board, sections, split, sunapDefs, lines, snapOn, months, today }): BaseAnswers
  // { settled, totals, fromWorker, bit, split, lines, checks, revenue }
baseBoard(main: BoardSources, base, answers, own): BoardData | null     // 순수: reportSources + collectAll
```
- Worker 답이 있으면 그것, 없으면(불러온 범위 밖 · 안 불러옴) B가 저장본 달일 때 저장본(합계 = `months[달]`, 비트 칸 = 둘째 `useSavedSnapshot`). 둘 다 없으면 totals null.
- 물은 열쇠(`loads|from|to|today`)가 지금과 다른 답은 버린다(AC-12607.3).
- `reportSources`의 `own`에 `bit? · checks? · split? · lines?`를 더한다(없으면 지금처럼 비움). `doctors`는 A 것 그대로(원장님 차례가 두 쪽 같게).
- 하루 · 주 · 달만 `BoardData.base`를 붙인다. 여러 날 · 작년은 합계만 rebase에 쓴다.
- `useBoardSources` 입력에 `askPrev` · `savedPrev` · `baseTotals` · `keepRetention`. 합계를 Worker에서 얻었으면 askPrev, 저장본이면 savedPrev가 견준 상대다. 그것이 `period.prev`와 다를 때만 `rebaseTotals`. 세 입력이 없으면(의원 비교 · 옛 부름) 지금과 같다.
- `lack` 차례: 하루 B가 쉰 날 → `closed` · 답 기다림 → `reading` · B 합계 있음 → null · 의사랑 → `merge` · 불러올 수 있음 → 두 쪽 첫 달 1일 ~ 오늘이 800일을 넘으면 `far`, 아니면 `load` · 그 밖 → `away`.

## 8. pairCard.ts

`pairCard(item, now, was, data)` — `now.kind !== 'ok'`면 그대로.
- 기간이 정해진 카드 가운데 날 숫자를 있는 대로 모으는 c71 · c77은 비교할 쪽으로 읽은 옛 며칠을 빼고 센다(`collect/ops.ts` `steadyDays`, AC-12608.7).
0. 매출 카드(c1 · c3 · c4 · c5 · c8 · c10 · c11 · c15, 저장된 매출 날 숫자로 셀 때)는 두 쪽이 다 저장되지 않았으면(`slices.revenue.days.main === null`) `salesGap`이 참이고 was를 null로 넘긴다 — 모델이 일부러 견주지 않은 것을 짝짓기가 되살리지 않는다(AC-12608.3). 위 네 칸(`SummaryRow`)도 같은 함수를 쓴다.
1. 하루 · 주의 c17 · c37은 까닭 글(AC-12610.1).
2. `was`가 ok이고 두 쪽 `num`이 같은 단위로 있으면: `delta = now.delta ?? 차이`. 방향은 `item.lowerIsBetter`.
3. 작은 카드이고 num이 있고 그림이 null · spark면 `viz = pair`, `alt = null`. `was` 값이 없으면 `–`. 꼬리 글에서 ` · `로 나눈 조각 가운데 `{비교 이름} `으로 시작하는 것을 뺀다.
4. 그 밖 그림은 `pairViz(now.viz, was.viz, …)`: bars(날마다 c2 → 묶기, 그 밖 → 이름 맞추기) · hbars(이름 맞추기) · stack(c19만) · tabs(이름 같은 탭마다). c25 하루는 시간별 탭의 그림만. 못 맞추면 그대로.
5. 꼬리 글: num이 없고 `was.phrase`가 있으면(스스로 비교하는 카드 빼고) 한 줄 더함. c19는 `{이름}: {그쪽 compare}` 두 줄. 비교할 쪽 값이 없으면 까닭 한 줄(`reading`이면 없음).
- `pairValue(now, was)`: 위 네 칸 · 접힌 줄용(같은 2번 규칙).

이름 맞추기: A 차례를 지키고 B에만 있는 이름을 뒤에 더한다. 모두 요일 이름이면 월~일 차례로 놓는다. 한쪽에 없으면 null.
묶기(`daySlots(span, A, B)`): 주 = 첫날부터 i번째(글 = 요일), 달 = 7일씩(`1–7일` … 마지막이 하루면 `29일`), 하루 = 하나(글 ''). 칸 값은 그 날들의 합이고 모든 날이 null이면 null. 그림의 칸 수가 그 쪽 날 수와 다르면 묶지 않는다.

## 9. 화면
- `PeriodLine`: 흰 상자 하나에 두 줄 + 안내 줄. 이름표 폭을 같게(시안 `.pcap`), 첫 줄 오른쪽 끝에 칩 · 의사랑 상태 · [이 기간 불러오기]. 색 · 글자 크기는 `globals.css` 토큰만.
- `SpanPicker`: `◀ [긴 이름 ▾] ▶`, 달력은 `role="dialog"`. 연 채 화면을 옮기지 않고, 여는 쪽이 오른쪽에 붙어도 1024에서 잘리지 않는다. 초점 · Esc 규칙은 AC-12603.3.
- 새 그림: `PairBars`(작은 카드 두 줄 · 하루 c19 넓은 두 줄), `BarsChart` · `StackChart`의 회색 짝 막대(왼쪽 회색 · 오른쪽 파랑, 칸 14개까지 값 글), `HBarsBlock` 줄 아래 얇은 회색 줄. 모두 화면 읽기 글(AC-12609.6)이 있다. 눈금은 두 쪽을 함께 본다.

## 10. 보안 · 성능
- 고른 날은 React 상태에만. 새 요청은 이미 있는 읽기(날 숫자 · 매출 · 마감한 날 · 저장본 · 예약)뿐이고 RLS 그대로다.
- Worker 묻기는 비교할 쪽 하나가 더해진다(board · sections · split). 답은 합계뿐이다.
- 자료를 모두 다시 세는 것은 고른 기간 · 답이 바뀔 때만(useMemo).

## 11. ADR
ADR-078: 비교할 쪽은 같은 카드 셈을 한 번 더 돌려 짝짓는다(카드마다 비교 식을 쓰지 않음 · 저장본 비교 칸은 바꿔 끼움 · SQL 없음). 합칠 때 번호가 겹치면 다음 번호로 옮긴다.
