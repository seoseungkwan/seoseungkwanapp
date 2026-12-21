# 설계: 처방 골라 보기 — 작년 같은 달과도 견주기

## 1. 언제 칸을 붙이나 — `board/yearAgo.ts`(새, 순수)
- `yearAgoOf(period: BoardPeriod): DateRange | null` — 달 하나를 보는지(`span === 'month'`, 또는 `span` 없고 `vs !== 'year'`이며 key가 `this` · `last` · `m…`)이고 `period.yoy`가 있으며 `period.prev`의 첫날이 `period.yoy` 첫날과 다르면(같으면 이미 작년 같은 달 — 윤년 2월은 끝날만 다르다) `period.yoy`, 아니면 null
- 모델(43)은 `ctx.cmp === 'prev' && yearAgoOf(period) !== null`일 때만 칸을 붙인다. 통계 화면은 같은 함수로 읽을 범위를 정한다(한 곳에서 정해 두 쪽이 어긋나지 않게)

## 2. 모델 — `models/rx.ts` rxPicker
- 칸을 붙이는 조건: 위 조건 + 원장님을 안 골랐고(`ctx.doc === null`) 저장된 날 줄로 센 작년 숫자가 있을 때(`slice.saved.yoyVisits !== null`). 머리에 `'작년 같은 달보다'`, 줄 끝에 `deltaText(line.count, line.yoy)`(그 처방 작년 0건이면 null → 표가 '–')
- 고른 처방 부품(`custom/rx.tsx`)의 0건 줄은 머리 칸 수에 맞춰 null을 채운다

## 3. 한 달 보기 — `viewPick.ts` spanPlan
- `unit === 'month'`이면 `period.yoy = yearBefore(a.range)`(periods.ts의 `yearBefore`를 내보낸다 — 여러 날 최근 n일과 같은 열두 달 앞 규칙, 2-29 → 2-28)
- 그 밖의 칸은 그대로다. 다른 카드 모델은 `ctx.cmp === 'yoy'`일 때만 yoy를 쓰고 통계 판은 늘 'prev'라 화면이 바뀌지 않는다

## 4. 읽기 — `useYearAgoDays.ts`(새)
- `useYearAgoDays(range: DateRange | null, revision: number): readonly DayPayload[]` — useWideDays와 같은 길(열쇠 `from|to|revision`, 읽기마다 따로 표(객체)를 두어 마지막 읽기가 아닌 답은 버림 — A→B→A도, 실패 · 읽는 중이면 빈 줄). range가 null이면 읽지 않고 빈 줄
- `withYearAgoDays(days, rows)` — 보고 자료처럼 `days` 배열에 더할 때: days가 null이면 null, 줄이 없으면 그대로, 있으면 같은 날은 days가 이기게 합쳐 날 차례
- `withYearAgo(wide: WideDays, rows): WideDays` — 줄이 없으면 wide 그대로(같은 객체), 있으면 `days: [...rows, ...wide.days]`. sources의 mergeDays가 같은 날은 뒤 값(넓은 읽기 · 불러온 날)으로 덮는다
- StatsScreen: `const yearAgo = useYearAgoDays(period.span === 'month' ? yearAgoOf(period) : null, wideRevision)` → `useBoardSources({ …, wide: withYearAgo(wide, yearAgo) })`(useMemo). 여러 날 달 고르기는 useStatsData readStored가 `range.lastYear`를 이미 읽는다. 달력 쉰 날(clock)은 지금 wide 그대로
- ReportPane: 보고 기간이 보는 기간과 다르면 `useYearAgoDays(yearAgoOf(보고 기간), loads)`를 읽어 바탕 `days`에 `withYearAgoDays`로 더한 뒤 reportSources로 넘긴다([HTML로 받기]도 이 sources를 쓴다)

## 4-1. 의원 비교 — `admin/compare/stats/plan.ts` · `source.ts`
- plan 'rx' 탭: `yearAgoOf(period)`가 있으면 그 범위 `rx_codes` 조각과, `unread(그 범위, [base, before])`의 `day_lite` 조각을 더한다
- source build: `daysOf(tables, [period.range, period.prev, yearAgoOf(period)])` — 작년 같은 날들 처방 합을 그 날들 마지막 날 줄에 넣는다

## 5. 시험
- models/rx.test.ts: 11월(RX_PERIOD_LAST) 일곱 칸 · 값 · 작년 줄 없음 '–' · 원장님 '–' · 최근 30일 · 보고 yoy · 작년 같은 때(vs year) 여섯 칸
- custom/rx.test.tsx: 0건 줄 일곱 칸
- viewPick.test.ts: 한 달 보기 yoy(이번 달 · 다 찬 달 · 2월 29일), 하루 · 한 주 null, 나머지 칸 그대로
- yearAgo.test.ts: 조건 표
- useYearAgoDays.test.ts: 읽기 · 안 읽음 · 다시 읽기 · 늦은 답 · 실패 · withYearAgo
