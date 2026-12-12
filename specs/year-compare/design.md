# 설계: 최근 12달은 작년 같은 날까지만 견주기

## 1. 작년 같은 날 (`src/lib/snapshot/keys.ts`)
- `yearAgoEnd(to)`: `to`가 달 말일이면 작년 그 달 말일, 아니면 `addMonthsToDay(to, -12)`. 화면 · 저장 · 할 일 · 합치기가 모두 이 함수 하나를 쓴다.

## 2. 화면 기간 (`src/components/stats/board/periods.ts`)
- 최근 12달의 `prev` · `yoy` = { 작년 첫날, `yearAgoEnd(range.to)` }. 이름 `작년 같은 때`. `statsRange('12m')`은 그대로 둔다(매출 카드가 온전한 달만 남기는 셈의 바탕).

## 3. 저장 (`src/components/stats/snapshot/spans.ts`)
- q12m 일의 `span.prevTo` = `yearAgoEnd(span.to)`. 다른 열쇠는 그대로.

## 4. 다시 저장 (`src/lib/autoUpload/plan.ts`)
- 표시가 지금 것인지 보는 `freshMark`가 q12m이면 `span.prevTo === yearAgoEnd(span.to)`도 본다(저장된 줄 자신의 끝 날로 — PC 시계가 늦어도 새 저장본을 옛것으로 보지 않는다). 할 일(`snapshotTasks`)과 이어 하기(`snapKeySaved`)가 같은 함수를 쓰므로 q12m만 다시 저장한다.
- 저장 판 번호(`SAVE_VERSION`)는 올리지 않는다: 올리면 모든 칸을 다시 읽고 저장한다.

## 5. 옛 저장본 (`src/components/stats/snapshot/compose.ts`)
- q12m bit 줄의 `prevTo`가 다르면 합계(board)의 앞 기간 칸(이름이 `prev`이거나 `prev`로 시작하는 열쇠)을 null로 바꿔 준다(앞 기간을 다 읽지 못했을 때와 같은 모양). 두 화면이 같은 `composeSnapshot`을 지난다. 환자 구성의 지난 명은 지금 화면이 쓰지 않아 그대로 둔다.

## 6. 받는 HTML (`src/components/stats/board/export/ReportView.tsx`)
- 최근 12달도 올해 누적처럼 비교를 `prev` 하나로 묶고 단추를 하나만 둔다.

## 결정과 트레이드오프
- 큰 의원(2년 읽기가 안 되는 곳)은 q12m을 저장하지 않으므로 다시 저장도 없다. 옛 줄이 남아 있으면 AC-12901.4로 견주지 않는다.

## 위험 / 미해결 질문
- 병원마다 한 번 2년치를 더 읽는다(뒤에서, 5분 한도 안).
