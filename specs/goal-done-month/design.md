# 설계: 통계 끝난 달 목표 카드 — 그 달 목표 읽기

## 1. 읽을 날 — `useStatsGoals.ts` `goalDayOf(range, today)`(새, 순수)
- `monthOf(range.from)`의 `monthRange`가 range와 같고 그 끝날이 오늘보다 앞이면 그 끝날, 아니면 today. 모으기 `finishedMonth`와 같은 셈(compareYmd)
- 의원 비교 `source.ts` goalsOf와 같은 생각: 끝난 달이면 '오늘'을 그 달 말일로 두어 모으기가 그 달 결과를 낸다(하루 매출 창도 그 날 앞 56일)

## 2. 잇기 — `StatsScreen.tsx`
- `useStatsGoals(today, …)` 부르기를 보기 계획(`plan.period`)을 얻은 다음으로 옮기고 `useStatsGoals(goalDayOf(period.range, today), data.revision + revenueSyncs)`로 부른다. `goals`는 useBoardSources에만 간다
- 카드 [목표 적기]는 카드 부품(custom/summary.tsx GoalForm)이 `data.month`로 스스로 저장하고, 끝나지 않은 기간에서만 보인다 — 바뀌지 않는다
- 화면 모양 · 글은 바뀌지 않는다(시안 없음). 서버 · DB · 도우미 그대로

## 3. 보고 칸 — `StatsScreen.tsx` ReportPane
- `useStatsGoals(day: string | null, revision)` — day가 null이면 읽지 않고 null을 돌려준다
- ReportPane: `goalDayOf(보고 기간.range, today)`가 판 목표의 날(`main.goals?.today`)과 다를 때만 그 날로 읽고(다시 읽기 번호 = loads), 보고 바탕(`base`)의 `goals`를 그것으로 바꾼 뒤 reportSources로 넘긴다. 같거나 판 목표가 없으면 판 것 그대로

## 4. 꼬리표 — `board/format.ts` periodTag('goalMonth')
- 지금 규칙(지난달 · this · m 열쇠이고 partial 아님)에 더해, 보는 기간이 한 달 첫날 ~ 말일 그대로이고 말일이 `period.today`보다 앞이면 그 달 이름. 60(원장님별 목표)도 같은 꼬리표다 — 그 카드도 보는 기간 끝 달 목표를 센다(collect/people.ts goalsOf)
