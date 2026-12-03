# 설계: 주차별 주사치료 현황 (inj-week)

## 흐름
```
[보고] 탭 InjWeekSection ──ask({months, group})──▶ useStatsWorker.injWeek ─▶ statsClient.requestInjWeek
        ▲                                                                       │ { type:'inj-week', streamId, months, group }
        │ InjWeekView(이름·숫자만)                                                ▼
        └──────────── 'inj-week-result' ◀── createStatsHost.injWeek ◀── injWeekJob(bit, req) ◀── injWeek(…) [lib/analytics]
```
환자 자료는 Worker 밖으로 나가지 않는다. 답에는 원장님 이름·달·날짜 칸·숫자만 있다(AC-8401.5).

## 1. 계산 `src/lib/analytics/injWeek.ts` [환자 자료 구역]
```ts
export type InjWeekInput = {
  range: DateRange                       // bit.range (불러온 범위)
  month: string                          // 'YYYY-MM'
  rows: readonly Pick<ConsumptionRow, 'patient' | 'date' | 'rxCode'>[]
  visits: readonly Pick<VisitLine, 'p' | 'd' | 'doc'>[]
  days: readonly Pick<PatientDay, 'patient' | 'date' | 'firstVisit'>[]
  doctors: ReadonlyMap<string, string | null>
  doctorDays: readonly DoctorDay[]       // {d, doc, amount}
  group: RxGroupDef
}
export function injWeekMonth(input: InjWeekInput): InjWeekMonth
export function injWeekMonths(range: DateRange): { available: string[]; fallback: string | null }
```
- 환자·날 = room-rx `seenDays`와 같은 규칙(접수 줄 p ≥ 0 → 가장 작은 null 아닌 doc, 진료 줄 → 코드 대문자). `doctorRx.ts`에서 `seenDays`와 `Seen`을 export하고 `seenDays`의 첫 인자를 `Pick<DoctorRxInput, 'visits' | 'rows'>`로 좁혀 함께 쓴다(동작·doctorRx 결과 그대로).
- 그 달 ∩ 불러온 범위 안 환자·날만 센다. 신환 = `days`에서 (patient, date)가 firstVisit인 키 집합에 있음.
- 주차 = `weeksOf(month)`: 1일부터 토요일(weekdayOf = 6)까지 자르고 다음 일요일부터 이어 간다. `dates.ts`의 `addDays`·`weekdayOf`·`compareYmd`만 쓴다.
- 진료비 = `doctorDays` 중 그 칸 날짜 안 줄의 합(수납 진료의 `doc`은 문자열). 원장님 열쇠 = doc 코드 | null(접수 진료의 없음). 이름 = `doctors.get(doc) || doc`, null은 `NO_DOCTOR`(doctorStats).
- `injWeekMonths(range)`: available = 1일이 범위 안인 달(끝 쪽 덜 불러옴 허용), fallback = 범위 안에 다 들어간 마지막 달, 없으면 available 마지막(비면 null).
- 원장님 차례 = 그 달 환자·날 수 내림, 같으면 이름 오름(AC-8401.5).
- 진료일수(원장님) = 그 원장님 환자·날이 있는 날 수, 병원 = 어느 환자·날이든 있는 날 수.

## 2. 타입 `src/types/injWeek.ts`
```ts
export type InjCell = { days: number; fresh: number; freshInj: number; again: number; againInj: number; amount: number }
export type InjWeekSpan = { from: string; to: string; loaded: boolean }
export type InjWeekMonth = {
  month: string                // 'YYYY-MM'
  from: string; to: string     // 그 달 안 불러온 첫·끝 날
  last: string                 // 그 달 말일
  weeks: InjWeekSpan[]
  doctors: { name: string; weeks: (InjCell | null)[]; total: InjCell }[]
  total: InjCell               // 병원 합(days = 병원 진료일수)
}
export type InjWeekPage = { month: InjWeekMonth; previous: InjWeekMonth | null }
export type InjWeekView =
  | { kind: 'none' } | { kind: 'old-helper' } | { kind: 'no-group' }
  | { kind: 'ready'; range: DateRange; available: string[]; pages: InjWeekPage[] }
export type StatsInjWeekRequest = { type: 'inj-week'; streamId: string; months: string[]; group: string }
```
- `src/types/stats.ts`: `StatsWorkerRequest`에 `StatsInjWeekRequest`, `StatsWorkerMessage`에 `{ type: 'inj-week-result'; streamId: string; view: InjWeekView }`를 더한다.

## 3. Worker `src/workers/stats/jobs.ts` · `src/workers/stats.worker.ts`
- `injWeekJob(bit, { months, group })`: none/old-helper/no-group(`bit.groups`에 id 없음) → 그 kind. 아니면 `injWeekMonths(bit.range)`로 available·fallback, 묻은 달(비면 [fallback], fallback null이면 []) 가운데 available에 있는 달마다 `{ month: injWeekMonth(…), previous: 앞 달이 범위 안에 다 들어가면 injWeekMonth(앞 달) 아니면 null }`.
- `createStatsHost`에 `injWeek(request)`: 답 `{ type: 'inj-week-result', streamId, view }`, 예외면 `{ type: 'failed', streamId, code: 'E-ANALYZE-FAILED' }`. worker 파일은 `message.type === 'inj-week'`를 넘긴다.

## 4. 통로 `src/workers/statsClient.ts` · `src/components/stats/useStatsWorker.ts`
- `requestInjWeek(worker, { months, group }, opts)` — 묶음 열쇠(글자)와 달 글자만 싣는다(`streamId: inj-week-N`). `ask`로 `inj-week-result`만 받는다.
- `useStatsWorker()` 돌려주는 값에 `injWeek({ months, group })`를 더한다.

## 5. 글자·계산 보기 `src/components/stats/report/injWeekText.ts` (React 없음)
```ts
export const INJ_THIN = 10
export function injPaper(page: InjWeekPage, ctx: { hospitalName: string; groupName: string; loadedOn: string; note: string }): InjPaperView
```
- `InjPaperView` = 머리 글 셋, 요약 칸 여섯 `{ label, value, delta }`, 원장님 표(줄마다 칸 글자·흐림 표시), 총평 줄들, 나란히 표(둘 이상일 때), 그래프 넷(`{ name, series: (number|null)[][], ticks: string[3], top, weeks: string[] }`), 계산 글. 시안 `paper()`의 규칙 그대로(AC-8403.1~8)이되 원장님 전월 대비는 앞 달의 **같은 이름** 줄과 견준다(시안 JS는 순번으로 짝지었음). 나눌 수 0 → `–`. 대비 글은 `{ text, dir: 'up'|'down'|'same'|null }`로 돌려 화면이 색만 입힌다.
- 금액 글 `N,NNN원`(원 미만 버림), 주사율 `N.N%`, 만 원 눈금 `N만`. 날짜 글은 `dates.ts`·기존 `format` 도움 함수를 쓴다.

## 6. 화면
- `src/components/stats/report/InjWeekPaper.tsx`: `InjPaperView`를 시안 `.paper` 모양(화면은 `min-height`로 A4 가로 비율, 내용이 길면 늘어남 · `overflow` 숨기지 않음, 글자 10~11px, 표 선)으로 그린다. `<article data-print-inj="">`. 색 토큰은 globals.css `st-*`·cat 색만.
- `src/components/stats/report/InjWeekSection.tsx`: 카드(제목·설명·고르기 줄·직접 쓰는 칸·종이들·종이 아래 글·상자 둘·실패 시 `ErrorCard`). 상태: `ask`·`loads`(새 불러오기마다 바뀌는 수)·`loadedOn`(마지막 불러오기가 끝난 한국 날짜)·`groups`(StatsRxGroup, 이름 → `groupKey(codes, group)`)·`onEditGroups`. 묶음이 0개면 묻지 않고 no-group 상자. 고른 달·묶음·[이 달만/최근 3달]은 화면 상태(저장 안 함).
- [인쇄]: `document.documentElement.dataset.printMode = 'inj-week'` → `window.print()` → `afterprint`에서 지움. `<style>` 인쇄 규칙(AC-8404.1):
  ```css
  @media print {
    @page inj-week { size: A4 landscape; margin: 8mm; }
    html[data-print-mode="inj-week"] body *:not([data-print-inj], [data-print-inj] *, :has([data-print-inj])) { display: none !important; }
    html[data-print-mode="inj-week"] :has([data-print-inj]) { margin:0; padding:0; border:0; box-shadow:none; background:none; gap:0; max-width:none; }
    html[data-print-mode="inj-week"] [data-print-inj] { page: inj-week; break-after: page; width: auto; min-height: 0; aspect-ratio: auto; height: auto; overflow: visible; box-shadow: none; border: 0; print-color-adjust: exact; }
  }
  ```
- `src/components/stats/report/MonthlyReport.tsx` PRINT_CSS: 감추기 선택자 규칙 세 줄(`body:has(…)`·`[data-print-report]`) 앞에 `html:not([data-print-mode="inj-week"])`를 붙인다(AC-8404.2). `@page { size: A4 portrait … }`는 선택자를 붙일 수 없으니 그대로 두고, 새 종이는 이름 있는 쪽 `@page inj-week`가 덮는다. 표시가 있으면 월간 보고서 종이도 위 규칙으로 숨는다.
- `src/components/stats/sections/StatsSections.tsx`: Props에 `injWeek?: { ask(req): Promise<InjWeekView>; loads: number; loadedOn: string }`. [보고] Panel의 StatsCard 안 `MonthlyReportSection` 아래에, `!uis && injWeek`일 때 `<InjWeekSection … onEditGroups={() => onJump({ tab: 'rx', inner: GROUP_TREND })} />`.
- `src/components/stats/StatsScreen.tsx`: `useStatsWorker()`의 `injWeek`, 지금 `sections` 다시 묻기에 쓰는 불러오기 수(`loads`), `setLoads`와 같은 때 적어 둔 `todayInKorea()` 날짜(`loadedOn`)를 넘긴다. `loads === 0`(비트로 불러온 적 없음)이면 넘기지 않는다.

## 결정
- 계산 단위는 room-rx와 같은 환자·날(재진 = 건이 아니라 환자·날). PDF의 '재진수'와 뜻이 가장 가깝고, '원장님별 진료' 숫자와 맞는다.
- 진료비는 수납 기준(doctorDays) — 이미 '원장님별 환자·매출'에 쓰는 숫자. 접수 진료의로 다시 나누기는 범위 밖.
- 새 Worker 메시지로 둔다(sections 답에 싣지 않음): 고른 달이 통계 위 기간과 따로 움직이고, 달·묶음을 바꿀 때만 센다.
- 인쇄는 이름 있는 쪽(`@page inj-week`)으로 가로를 쓰고, 월간 보고서 규칙은 표시로 비킨다.

## 위험
- 불러온 범위가 24달을 넘어 나눠 읽기면 Worker에 남은 조각만 센다(`keepAt`) — available이 그 조각 범위라 화면이 그 밖의 달을 고르지 못한다(AC-8402.6 상자).
- 환자·날 한 번 훑기 × 묻은 달 수(최대 3 + 앞 달 3) — 메모리 안 계산이라 짧다.
- 브라우저마다 `@page` 이름 있는 쪽 지원이 다르다(크롬·엣지 지원). 의원 PC는 크롬.
