# 설계: 다른 컴퓨터가 넣은 학습 메모를 다시 넣자고 하지 않기

## 1. `lib/precheck/memoCompare.ts` visitMemos (순수, 환자 자료 구역)
- `MemoSource.learned?: ReadonlyMap<string, { text: string; unfinished: boolean }>`: 학습을 쓰지 않은 진료에 학습을 썼다면 나왔을 글과 그 확인 표시. 없으면 지금과 같다
- `compareMemo`(도우미와 같은 답)는 그대로다. 다름이고 고친 글이 아닐 때 두 가지를 차례로 본다
  1. 빈 줄만 다름(memo-blank-choice AC-18803.1): 지금 그대로, `gapOnly`
  2. `hasMemo`이고 공백뿐인 줄을 뺀 학습 글이 비트 글과 같음: `같음`, 글은 비트 글(LF), `unfinished`는 학습 글의 것, `learnedInBit`
- 메모가 필요 없는 진료(`hasMemo` 거짓)는 보지 않는다: 우리가 넣을 일이 없던 진료라 비트 글은 우리 것이 아니다

## 2. `workers/precheck/jobs.ts`
- `currentViews`가 메모 보기를 만들 때 `learnCache`에서 학습을 쓰지 않았고(`eligible` 거짓) 쓰인 학습이 있는 진료의 학습 글을 모아 둔다(보기와 함께 버리고 다시 만든다). `memoRows`가 `visitMemos`에 `learned`로 넘긴다
- 목록 · 묶음(`buildBatch`) · 폰 목록(`phoneBatch`) · 날짜별 건수(`postDayCounts`) · 복사 · 고치기는 모두 `memoRows` 한 곳을 읽으므로 같은 판단이다
- `seenOf`: `learnedInBit`도 `gapOnly`처럼 본 비트 글을 `replaces`로 싣는다. 전에는 '다름'이라 실리던 보호가 그대로 남는다. 보내는 글이 비트 글 그대로라 도우미의 쓰기 직전 비교(C# MemoMatcher)도 같음이다
- 학습 꼬리표(`withLearnMarks`)는 보이는 글이 학습 글 그대로일 때 붙는다: 넣은 컴퓨터(완료 글이 학습 글)와 같은 모양이 된다
- `memoViewsOf`의 '비트 메모가 있으면 학습을 쓰지 않는다'(AC-9302.5)는 그대로다

## 3. 받아들이는 것
- 넣은 뒤 그 학습을 고치거나 끄면 다시 '다름'이다. 넣은 컴퓨터는 완료 표시로 알고 다른 컴퓨터는 모른다(범위 밖)
- 직원이 손으로 쓴 글이 우연히 학습 글과 같아도 같음이다. 넣을 글이 이미 있는 것이라 맞다
