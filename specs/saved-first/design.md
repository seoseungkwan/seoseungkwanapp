# 설계: 비트 PC도 저장된 통계를 바로 보기

## 1. 저장본 켜기 (`StatsScreen.tsx`)
- `snapOn`(저장본으로 그림)을 `(unloadable || loadable) && !uis && loads === 0 && clinic.state === 'ready'`로 넓힌다. 연결 확인 중(`connecting`)은 지금처럼 꺼짐. 보고 탭만 쓰던 `snapList`는 없앤다(`snapOn`이 덮는다).
- 저장본 상자(`snapNote`)는 `unloadable`일 때만 그린다. 비트 PC는 카드마다 있는 [이 기간 불러오기] 글이 맡는다.
- 오래됨 안내 줄의 `staleRest(who)`는 `loadable`이면 뺀다. 새 글자는 없다.
- 불러오기 범위는 바뀌지 않는다: `planLoad`는 cover의 첫날만 쓰고, 첫날은 저장본이어도 같다(`partsOf`의 from).
- `ReportPane`의 `base`는 그대로 둔다(같은 값을 다시 넣을 뿐이다).
- 매출 기간(AC-12701.5, 독립 검토에서 나옴): `board/periods.ts`의 `savedSales(pick, period)`가 저장본으로 그릴 때의 매출 `{ range, lastDay }`를 준다 — 올해 누적은 끝을 `period.range.to`로 줄인 직접 날짜 범위(비교 기간 길이도 같이 줄어듦), 최근 12달은 끝난 날을 `period.range.to`로(`mainPair`가 온전한 달만 견줌), 그 밖은 어제까지. `useStatsRevenue` · `useBoardSources`가 이 값을 쓴다. 그래서 `snapOn`~`period` 묶음을 매출 훅 앞으로 옮긴다. 전부터 보는 중 · 비트 PC가 아닌 기기에 있던 어긋남도 함께 없어진다. 보고 탭은 달 · 직접 날짜만 골라 해당 없다. 받는 HTML(`board/sources.ts` `exportSources`)의 저장본 기간도 `savedSales`를 쓴다.

## 2. 다시 읽기 신호 (`lib/snapshot/savedSignal.ts`)
- `SNAPSHOTS_SAVED = 'ssk-snapshots-saved'`, `tellSnapshotsSaved()` = `window.dispatchEvent(new Event(...))`, `onSnapshotsSaved(run)` = 듣고 끊는 함수를 돌려준다.
- `AutoUpload`는 저장 함수 넷(`saveRevenue` · `saveStats` · `saveInjWeeks` · `saveSnapshots`)을 감싸 하나라도 성공했는지 적고, run이 끝난 `.then`에서 저장한 것이 있고 `controller.signal.aborted`가 아니면 낸다. 열쇠마다가 아니라 run마다 한 번이라 읽기가 늘지 않는다.
- `StatsScreen`은 `snapOn`일 때 같은 신호에서 `data.reread()` · `revenue.refresh()`를 부른다(AC-12702.3). `refresh`는 `useStatsRevenue`의 조용한 다시 읽기다: 읽기 열쇠(key)를 바꾸지 않아 앞 숫자가 그대로 보이고, 실패하면 앞 숫자를 둔다. [다시 읽기]의 `reread`는 지금 그대로다.
- `useSavedSnapshot`은 켜져 있을 때만 듣고, 신호 수를 읽기 effect의 의존에 더한다. `ask`에는 넣지 않아 앞 줄이 그대로 보인다. 다시 읽기 실패는 같은 `ask`의 앞 줄이 있으면 버린다.

## 결정과 트레이드오프
- 화면을 열 때 비트를 저절로 읽는 방법은 쓰지 않는다: 큰 병원은 몇 분이 걸리고 진료 중 비트에 부담이다. 저장본은 같은 숫자를 바로 보인다(어제까지).

## 위험 / 미해결 질문
- 그날 처음 열면 저장본이 하루 전 것일 수 있다 → 안내 줄이 날짜를 말하고, 저절로 올리기가 끝나면 REQ-12702로 바뀐다.
