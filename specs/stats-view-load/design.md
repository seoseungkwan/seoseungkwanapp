# 설계: 통계 '지금 보는 기간' — 오래된 기간은 그 앞뒤만 읽기 (stats-view-load)

> 바탕: `specs/stats-load-range/design.md`. 순수 모듈 `loadPlan.ts`의 계획만 좁히고, 화면은 두 줄만 바뀐다. 저장 모양·Worker·도우미·서버는 그대로다.

## 1. `src/components/stats/loadPlan.ts`
```ts
export type LoadPlan = { span: LoadSpan; whole: DateRange; parts: LoadPart[]; keepAt: number; past: boolean }

export function planLoad(today, range, span): LoadPlan {
  // 지금 계획을 먼저 만들고
  const whole = { from: first === null ? range.load.from : earlier(range.load.from, first), to: today }
  const parts = partsOf(whole, today)
  // 'view' · 조각 둘 이상 · current.to < parts[0].save.from 이면 지난 기간 계획
  if (span === 'view' && parts.length > 1 && compareYmd(range.current.to, parts[0].save.from) < 0) return pastPlan(today, range)
  return { span, whole, parts, keepAt: keepIndex(today, range, parts), past: false }
}

function pastPlan(today, range): LoadPlan {
  const whole = { from: range.load.from, to: lastOf(monthOf(range.current.to)) }
  const readTo = earlier(addDays(whole.to, NEIGHBOR_DAYS), today)
  const parts = diffDays(whole.from, readTo) + 1 <= MAX_READ_DAYS ? [{ save: whole, read: { from: whole.from, to: readTo } }] : splitParts(whole, readTo)
  return { span: 'view', whole, parts, keepAt: keepIndex(today, range, parts), past: true }
}

function splitParts(whole: DateRange, newestReadTo = whole.to): LoadPart[]   // 가장 새 조각 read 끝만 newestReadTo, 나머지 그대로
export function savedEnd(plan: LoadPlan, today: string, closeToday: boolean): string   // past면 whole.to, 아니면 lastDayOf(today, closeToday)
export function doneText(plan, savedTo)   // past면 둘째 줄 `이제 위쪽 기간 고르기에서 ${monthsLabel(plan.whole)}을 볼 수 있어요.`
```
- 읽는 끝 31일: 지금 옛 조각과 같은 이웃 여유다. 지금 보는 기간의 끝 근처 날도 30일 창(신환 재방문 뒤 30일)을 다 담는다
- save 끝은 늘 달 말일이다(달 줄은 달마다 덮어쓰므로 반쪽 달로 덮지 않는다, stats-load-range 규칙 그대로)
- `loadHint`·`timeText`·`stoppedText`·`progressText`·`partSave`는 바뀌지 않는다(whole·parts를 그대로 쓴다)
- `monthsLabel(whole)`은 늘 '월'로 끝나 조사는 '을'이다

## 2. `src/components/stats/StatsScreen.tsx`
- `readParts`: `if (i === 0 && !plan.past) setReport(...)` — 지난 기간 계획은 보고 문장을 건드리지 않는다
- `loadFromBit`: `readParts(plan, 0, closeToday, savedEnd(plan, today, closeToday))`. 매출은 지금처럼 `syncRevenue(plan.whole, closeToday)`(좁힌 whole)
- `closeToday`는 지금처럼 첫 조각에 간다. 지난 기간 계획의 read 끝은 오늘보다 앞이라 Worker의 끝난 마지막 날(`earlier(to, …)`)이 read 끝이 되어 값에 영향이 없다

## 3. 결정과 맞바꿈
- **조건을 '나눠 읽기 + 가장 새 조각 밖'으로 좁힘**: 800일 이하로 오늘까지 한 번에 읽히는 기간(예: 2024년 12월을 2026년 12월에 봄)은 오늘까지 읽어야 after30이 숫자로 남는다. 가장 새 조각과 겹치는 기간도 그 부분 after30이 숫자다. 그래서 그런 경우는 지금 그대로 둔다 → 사용자에게 말한 "잃는 숫자 없음"이 그대로 맞다
- **dropoff**: 좁힌 read는 save 끝 뒤 31일만 더 읽어 마지막 두세 달의 dropoff(석 달 지켜본 값)가 빠진다. 지금 '전체 기간' 나눠 읽기의 옛 조각도 같다(stats-load-range 기본값). 관리자 비교 숫자뿐이고 자동 올리기가 다시 채운다
- **보고 문장**: 보고 숫자는 read 끝날 기준이라 지난 기간 읽기에서는 쓰지 않는다

## 4. 위험
- 전에 오늘까지 한 번에 읽어 after30을 숫자로 저장한 달을 이 읽기가 null로 덮을 수 있다. 그런 달은 지금 계획으로도 옛 조각이라 null로 덮인다(stats-load-range 기본값 169줄과 같은 결정)

## 5. 문서 줄
- 없음

## 6. 기본값
- 새 화면 글은 AC-8902.3 둘째 줄 하나뿐이다(조각 둘 이상인 지난 기간 읽기 — 5년 직접 날짜 같은 긴 기간에서만 보인다). 시안은 따로 만들지 않고 지금 끝난 상자(docs/mockups/stats-load-range #result) 모양 그대로 글만 바꾼다
