# 설계: 주차별 치료 현황 묶음 이름 · 원장님별 치료율 장

## 개요
- 글자(`injWeekText.ts`): 요약 칸·원장님 표 제목·총평·그래프 이름에 `{g}`(= `ctx.groupName`)를 넣고, 보기에 `guide`(읽는 법 한 줄)를 더한다. 새 장이 쓸 작은 도움 함수를 내보낸다.
- 새 순수 모듈(`injRate.ts`): 고른 묶음 장 + 묶음별 그 달 `InjWeekMonth`로 '원장님별 치료율' 보기를 만든다.
- 그리기(`InjWeekPaper.tsx`): 읽는 법 줄, `InjRatePaper`, 장 수에 +1.
- 카드(`InjWeekSection.tsx`): '함께 볼 묶음' 단추 무리, 그 묶음들을 같은 달로 더 묻기(비트 = `ask`, 저장본 = `savedAsk`), 달마다 원장님별 치료율 장, 종이 아래 글.
- 셈·Worker·저장본 몸·서버·SQL·도우미는 바꾸지 않는다. 인쇄 규칙(`PRINT_CSS`)·`fitPapers`도 그대로(새 장도 `[data-print-inj]` article이라 제 쪽·제 배율).

## 공유 약속

### `src/components/stats/report/injWeekText.ts` (TASK-1)
```ts
export type InjPaperView = { …지금 칸…; guide: string }   // AC-2562.1
/** 1장 머리 띠 둘째 꼬리표와 같은 달 범위 글: '2026.10.01 ~ 2026.10.31' (+ ' (14일까지)') */
export function injMonthRange(m: InjWeekMonth): string
/** 머리 띠 오른쪽 두 줄(1장과 같음) */
export function injBandRight(ctx: InjPaperContext): [string, string]
/** 비율 글(1장과 같은 꼴: '67.9%', null이면 '–') */
export function injPct(v: number | null): string
/** 1장과 같은 원장님 색(그 달 원장님 차례, 없으면 원장님 수) */
export function injColorOf(m: InjWeekMonth, name: string): number
```
- 안의 `band`·`pct`·`colorOf`는 이 넷을 써서 같은 값을 낸다(글 그대로).

### `src/components/stats/report/injRate.ts` (TASK-2, 새 파일)
```ts
export type InjRateGroup = { name: string; month: InjWeekMonth | null }   // month = 그 묶음의 그 달(없으면 null)
export type InjRateCell = { text: string; sub: string | null }            // '67.9%' · '57/84' | '–' · null
export type InjRateRow = { name: string; color: number; total: boolean; cells: InjRateCell[] } // cells = 묶음마다 [신환, 재진] 차례로 2×묶음 수
export type InjRateView = {
  band: InjBand
  title: '원장님별 치료율'
  sub: '신환·재진 가운데 그날 그 묶음을 받은 비율'
  groups: string[]                 // 묶음 이름(첫째 = 고른 묶음)
  rows: InjRateRow[]               // 원장님 줄들 + 마지막 병원 전체
  note: string                     // AC-2563.4 표 아래 글(계산 줄은 없음)
}
/** base = 고른 묶음의 그 달 장, groups = [고른 묶음(month = base.month), …함께 볼 묶음] */
export function injRates(base: InjWeekPage, groups: readonly InjRateGroup[], ctx: InjPaperContext): InjRateView
```
- 원장님 줄 차례·색(AC-2563.2): `base.month.doctors` 차례(색 = `injColorOf(base.month, 이름)`), 그다음 다른 묶음 달에만 있는 이름(색 = 앞 줄 수부터 하나씩).
- 칸(AC-2563.3): 원장님 칸 = 그 묶음 달 `doctors.find(name).total`, 병원 전체 = 그 묶음 달 `total`. 분자/분모 글은 `toLocaleString('ko-KR')`.

### `src/components/stats/report/InjWeekPaper.tsx` (TASK-3)
```ts
export function injSheetCount(view: Pick<InjPaperView, 'rooms'>): number  // 나눔 아니면 3, 나눔이면 1 + ⌈rooms ÷ 4⌉ + 3
export function InjRatePaper({ view, rate }: { view: InjPaperView; rate: InjRateView }): JSX.Element // 쪽 번호 = `${N} / ${N}`
```
- 읽는 법 줄(AC-2562.2): `<p data-part="guide" className="rounded-st-sm bg-st-canvas px-3 py-1.5 text-st-ink-2" style={size(10)}>`를 첫 원장님 표 앞에(나눔이면 첫 표 장의 BODY 맨 앞).
- `InjRatePaper`: `PAPER`·`PAPER_STYLE`·`Band` 그대로, 바닥은 `Foot`의 선·쪽 번호만(계산 글 없음), BODY 안에 `Head`(절 제목 + 작은 글) · 표 · 표 아래 글(`text-st-muted`, size 9.5). 표: `tabular-nums`, 머리 첫 줄 `원장님`(rowSpan 2) + 묶음 이름 `colSpan 2`, 둘째 줄 `신환`·`재진`; 몸 줄마다 `Dot` + 이름, 칸은 비율(굵게) 아래 작은 글(`text-st-muted`, size 9); 병원 전체 줄은 굵고 위 선. 칸 머리 바탕은 원장님 표와 같은 `bg-accent-soft`.
- `pageNo`는 그대로 `injSheetCount`를 쓰므로 1장·2장 쪽 번호 오른쪽 수가 함께 는다.

### `src/components/stats/report/InjWeekSection.tsx` (TASK-4)
- 상태 `extra: string[] | null`(rowKey 목록, null = 처음 규칙). 처음 규칙 = 고른 묶음을 뺀 처방 든 묶음 앞 셋. 고른 묶음을 바꾸면 `null`로.
- 단추 무리: `<div role="group" aria-label="함께 볼 묶음">` + 라벨 글 `함께 볼 묶음` + 묶음마다 `<button aria-pressed>`(고르기 줄 `TOOLS` 안, '인쇄할 달' 뒤). 셋 눌림이면 안 눌린 단추 `aria-disabled="true"`.
- 더 묻기: 종이가 있을 때(`pages.length > 0`) 눌린 묶음마다 같은 달 목록으로 묻는다 — 비트 불러옴 `ask({ months, group: 열쇠 })`, 저장본 `savedAsk(rows.filter(r => r.grp === 열쇠))`(줄이 없으면 묻지 않고 없음). 답(`ready`의 pages, 그 밖·실패는 없음)을 열쇠 → 달 → `InjWeekMonth`로 둔다. 같은 (version, 열쇠, 달들)은 다시 묻지 않는다.
- 그리기: 달마다 `InjWeekPaper` → `InjComparePaper` → `InjRatePaper(view, injRates(page, [{ name: 고른 묶음 이름, month: page.month }, …눌린 묶음 { name, month: 답에서 그 달 | null }], ctxOf(page)))`.
- 종이 아래 글(AC-2565.3): `printCaption`의 한 달 글만 `(주차별 현황 · 원장님 비교 · 원장님별 치료율)`로.

## 데이터 흐름
- 비트 불러옴: Worker `injWeek`(묶음마다 이미 셈) ← 묶음 하나씩 묻기. 저장본: 처방 든 묶음마다 이미 저장된 `stats_inj_weeks` 줄(treat-week) ← `savedAsk`. 서버 쓰기 없음.

## 결정과 트레이드오프
- '진료실별' = 지금 표의 원장님(접수 진료의)별(사용자 확인 없음 — 지금 표와 같은 기준이라 고름, 다르면 다음에).
- 함께 볼 묶음 최대 셋(표 칸 9개까지 A4 가로 한 장에 넉넉). 처음 = 묶음 차례 앞 셋(물금 묶음 이름을 모르므로 이름 맞추기 안 함, 단추로 바꿈). 고른 것은 저장하지 않는다(카드 React 상태).
- '치료' 글은 treat-week 사용자 결정 그대로 두고 묶음 이름만 더한다('치료율'은 받침 없는 '료' 뒤라 '율'이 맞음).
- 원장님별 치료율 장은 원장님 수와 상관없이 늘 한 장(원장님 많아도 줄만 는다 — 15명 넘으면 넘칠 수 있음, 지금 받아들임).

- 신환 따라가기(treat-cohort)는 원장님 5명 이하면 이 장 아래에 붙고(제목 `… 원장님별 치료율 · 신환 따라가기`), 6명 이상이면 따로 한 장이다 — treat-cohort 명세에서 정한다. 시안 `docs/mockups/treat-rate/`(mock3).

## 위험 / 미해결 질문
- 비트 불러옴에서 묶음을 더 물으면 Worker 셈이 묶음 수만큼 는다(달 하나 묶음 하나 수십 ms~수백 ms 짐작). 
- 다른 창이 같은 때 report 폴더를 고치는지 배포 때 다시 본다.
