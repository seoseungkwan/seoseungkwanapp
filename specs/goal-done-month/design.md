# 설계: 통계 끝난 달 목표 카드 — 그 달 목표 읽기

## 1. 읽을 날 — `useStatsGoals.ts` `goalDayOf(range, today)`(새, 순수)
- `monthOf(range.from)`의 `monthRange`가 range와 같고 그 끝날이 오늘보다 앞이면 그 끝날, 아니면 today. 모으기 `finishedMonth`와 같은 셈(compareYmd)
- 의원 비교 `source.ts` goalsOf와 같은 생각: 끝난 달이면 '오늘'을 그 달 말일로 두어 모으기가 그 달 결과를 낸다(하루 매출 창도 그 날 앞 56일)

## 2. 잇기 — `StatsScreen.tsx`
- `useStatsGoals(today, …)` 부르기를 보기 계획(`plan.period`)을 얻은 다음으로 옮기고 `useStatsGoals(goalDayOf(period.range, today), data.revision + revenueSyncs)`로 부른다. `goals`는 useBoardSources에만 간다
- 카드 [목표 적기]는 카드 부품(custom/summary.tsx GoalForm)이 `data.month`로 스스로 저장하고, 끝나지 않은 기간에서만 보인다 — 바뀌지 않는다
- 화면 모양 · 글은 바뀌지 않는다(시안 없음). 서버 · DB · 도우미 그대로

## 3. 보고 · 받기 — 기간마다 맞는 목표
- `goalDayOf`는 순수 파일 `board/goalDay.ts`에 두고 useStatsGoals.ts가 다시 내보낸다(sources.ts가 React · supabase 없이 쓴다)
- `useStatsGoals(day: string | null, revision)` — day가 null이면 읽지 않고 null을 돌려준다
- StatsScreen: 오늘 목표(`useStatsGoals(today)`)는 늘 읽고, 끝난 달이면 그 달 목표를 하나 더 읽는다(`goalDay === today ? null : goalDay`). 판에는 끝난 달 것(없으면 오늘 것)을 `goals`로, 끝난 달 것을 쓸 때만 오늘 것을 `goalsNow`로 준다(BoardSources · BoardSourceParts의 고를 수 있는 칸, useBoardSources가 그대로 넘긴다)
- `reportSources(main, period, own)`: 다른 기간이면 `goals`를 그 기간에 맞춘다 — own.goals가 있으면 그것, 아니면 `goalDayOf(period.range, period.today)`가 main.goals의 날이면 main.goals, goalsNow의 날이면 goalsNow, 둘 다 아니면 null(못 읽음). 받기(exportSources)의 최근 30일 · 올해 누적도 이 길이다
- ReportPane: 보고 기간의 날이 main.goals · main.goalsNow 어느 날과도 다를 때만(판은 이번 달 · 보고는 지난달) 그 날로 읽어(다시 읽기 번호 = loads) own.goals로 준다

## 4. 꼬리표 — `board/format.ts` periodTag('goalMonth')
- 지금 규칙(지난달 · this · m 열쇠이고 partial 아님)에 더해, 보는 기간이 한 달 첫날 ~ 말일 그대로이고 말일이 `period.today`보다 앞이면 그 달 이름. 60(원장님별 목표)도 같은 꼬리표다 — 그 카드도 보는 기간 끝 달 목표를 센다(collect/people.ts goalsOf)
