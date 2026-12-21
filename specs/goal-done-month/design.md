# 설계: 통계 끝난 달 목표 카드 — 그 달 목표 읽기

## 1. 읽을 날 — `useStatsGoals.ts` `goalDayOf(range, today)`(새, 순수)
- `monthOf(range.from)`의 `monthRange`가 range와 같고 그 끝날이 오늘보다 앞이면 그 끝날, 아니면 today. 모으기 `finishedMonth`와 같은 셈(compareYmd)
- 의원 비교 `source.ts` goalsOf와 같은 생각: 끝난 달이면 '오늘'을 그 달 말일로 두어 모으기가 그 달 결과를 낸다(하루 매출 창도 그 날 앞 56일)

## 2. 잇기 — `StatsScreen.tsx`
- `useStatsGoals(today, …)` 부르기를 보기 계획(`plan.period`)을 얻은 다음으로 옮기고 `useStatsGoals(goalDayOf(period.range, today), data.revision + revenueSyncs)`로 부른다. `goals`는 useBoardSources에만 간다
- 카드 [목표 적기]는 카드 부품(custom/summary.tsx GoalForm)이 `data.month`로 스스로 저장하고, 끝나지 않은 기간에서만 보인다 — 바뀌지 않는다
- 화면 모양 · 글은 바뀌지 않는다(시안 없음). 서버 · DB · 도우미 그대로
