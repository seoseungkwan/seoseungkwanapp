# 설계: 주차별 치료 현황 인쇄 나눠 담기

## 개요
- 그리는 쪽(`InjWeekPaper.tsx`)만 장을 나눈다. 보기 만들기(`injWeekText.ts`)는 숫자·글 그대로이고 고정 쪽 번호 칸 `no`만 뺀다. 카드(`InjWeekSection.tsx`)는 종이 아래 글을 장 수로 고친다.
- 인쇄 규칙 `PRINT_CSS`(이름 있는 쪽 `inj-week`, `[data-print-inj]`마다 `break-after: page` · `zoom: var(--inj-zoom)`)와 `fitPapers`(장마다 `--inj-zoom = max(0.75, min(1, 1040/폭, 700/높이))`)는 그대로다. 장이 따로 `article`이면 장마다 새 쪽·제 배율이 된다.
- 시안 하네스(`~/.claude/state/handoff/treat-print-harness`, `proposal/InjWeekPaper.tsx`)가 바꾼 안 그대로다. 잰 값은 `docs/mockups/treat-print/notes.md`.

## 구성 요소 / 인터페이스

### 공유 약속 (`src/components/stats/report/InjWeekPaper.tsx`)
```ts
/** 나눔 기준: 원장님(1장 표) 수가 이만큼 이상이면 1장·2장을 나눈다 */
export const SPLIT_FROM = 3
/** 나눈 1장의 원장님 표 장 하나에 넣는 표 수 */
export const ROOMS_PER_SHEET = 4
/** 그 달 장 수(AC-2553.1): 나눔이 아니면 2, 나눔이면 1 + ⌈rooms ÷ 4⌉ + 2 */
export function injSheetCount(view: Pick<InjPaperView, 'rooms'>): number
export function InjWeekPaper({ view }: { view: InjPaperView }): JSX.Element  // 장 1개 또는 1 + ⌈rooms ÷ 4⌉개(Fragment)
export function InjComparePaper({ view }: { view: InjPaperView }): JSX.Element // 장 1개 또는 2개(Fragment)
```
- 안 함수(내보내지 않음): `split(view) = view.rooms.length >= SPLIT_FROM`, `weekSheets(view) = split ? 1 + ⌈rooms ÷ 4⌉ : 1`, `pageNo(view, n) = \`${n} / ${injSheetCount(view)}\``, `chunks(list, size)`.
- `ChartSvg`에 `wide?: boolean`. 그림판 `NARROW = { W: 250, H: 92, L: 32, B: 14, T: 8 }`(지금 값) · `WIDE = { W: 520, H: 170, L: 36, B: 14, T: 8 }`. 글자 크기 8 · 선 굵기 · 점 반지름 · 막대 폭 상한(14)은 둘이 같다(그림판이 칸 폭과 거의 1:1이라 찍히는 크기가 한 줄 넷과 같음).
- `Charts`에 `square?: boolean` → `ul` 클래스 `list-none grid grid-cols-2 gap-x-6 gap-y-3`(아니면 지금 `list-none grid grid-cols-4 gap-2`), 그래프마다 `wide={square}`.
- 장마다 `<article data-print-inj="" data-sheet=… aria-label=… className={PAPER} style={PAPER_STYLE}>` — `PAPER`·`PAPER_STYLE`·`BODY`·`BODY_2`·`Band`·`Foot`·`Room`·`Review`·`Side`·`Fate`·`Once`·`Fee`는 지금 그대로 쓴다.

| 원장님 수 | 1장 (`InjWeekPaper`) | 2장 (`InjComparePaper`) |
|---|---|---|
| 0~2 | `week`: 띠 · 요약 칸 · 표 전부 · 총평 · 그래프 한 줄 · 계산 줄, `1 / 2` | `compare`: 띠 · 나란히? · 행방 · 1회 · 진료비 · 계산 줄, `2 / 2` |
| 3+ | `summary`: 띠 · 요약 칸 · 총평 · 그래프 2×2 · 계산 줄, `1 / N` → `rooms` × ⌈r÷4⌉: 띠 · 표 넷씩 · 계산 줄, `2 / N`… | `compare-a`: 띠 · 나란히? · 행방 · 계산 줄 → `compare-b`: 띠 · 1회 · 진료비 · 계산 줄 |

### `injWeekText.ts`
- `InjPaperView`의 `no: '1 / 2'`와 `InjComparePaper`(형)의 `no: '2 / 2'`를 지운다. `injPaper`가 넣던 두 `no:` 줄도 지운다. 다른 칸·글은 그대로.

### `InjWeekSection.tsx`
- `CAPTIONS` 표를 지우고 `printCaption(months: number, sheets: number)`(안 함수): 1달 → `[인쇄]를 누르면 이 종이 ${sheets}장(주차별 현황 · 원장님 비교)이 A4 가로로 나와요.`, 2달 이상 → `최근 3달을 고르면 모두 ${sheets}장이 인쇄돼요.`
- 종이 그리기에서 달마다 `view = injPaper(page, ctxOf(page))`를 한 번 만들고, 그 합 `injSheetCount(view)`를 글에 쓴다(그리는 차례는 지금 그대로 `InjWeekPaper` → `InjComparePaper`).

## 데이터 흐름
- 그대로: Worker/저장본 → `pages` → 달마다 `injPaper(page, ctx)` → `InjWeekPaper`·`InjComparePaper`. 달라지는 것은 article 수와 쪽 번호 글, 종이 아래 글뿐이다.

## 결정과 트레이드오프
- 나눔 기준 3명: 2명은 지금 1장 0.929 · 2장 0.877로 한 쪽에 든다(시안 잼). 3명이면 1장이 약 900px로 0.78 근처라 나눈다.
- 한 장에 표 넷: 4명 표 장 높이 776px → 0.902. 다섯째부터 다음 장(5명이면 표 하나만 있는 장 — 맞지만 빈 곳 많음, 받아들임).
- 장 수를 잰 높이가 아니라 원장님 수로 정한다: 시험할 수 있고 화면·인쇄가 같다. 6주 달(표마다 한 줄 더)은 못 잼 — 4명 표 장 약 860px → 약 0.81 짐작(0.75 위).
- 2장 나눔은 고정 두 장(앞: 나란히 · 행방, 뒤: 1회 · 진료비): 5명이면 뒤 장 0.837(시안 잼).
- 원장님 수 기준을 1장·2장이 같이 쓴다(`rooms`와 `doctors`·2장 줄은 모두 `m.doctors`에서 나와 수가 같다).
- 계산 줄은 나눈 장마다 같은 글을 되풀이한다(장 하나만 떼어 봐도 뜻을 알게).

## 위험 / 미해결 질문
- 원장님이 아주 많으면(10명+) 요약 장 그래프 범례가 길어진다 — 지금과 같은 문제, 이번에 다루지 않음.
- 다른 창이 같은 때 `src/components/stats/report`를 고치지 않음을 확인했다(stats-tabs·statsview 갈래, 2026-12-04). 배포 때 운영 판을 합친다.
