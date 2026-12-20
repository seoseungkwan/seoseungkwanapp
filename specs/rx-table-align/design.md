# 설계: 처방 골라 보기 표 머리 글 맞추기

## 1. 바꾸는 곳
- `src/components/stats/board/custom/rx.tsx` `FallbackTable`의 `<th>` 하나: `table.lefts.includes(i) ? ds.table.th : ds.table.th.replace('text-left', 'text-right')`
- 같은 판 `revenue.tsx`가 이미 쓰는 방법이다. `ds.<키>.replace(앞, …)`의 앞 글은 `ds` 값 안에 있어야 한다는 시험(classes.test AC-17106.6)을 지킨다(`text-left`는 `ds.table.th` 안에 있다)
- `people.tsx`처럼 `text-right`를 덧붙이지 않는다 — `text-left`와 둘이 함께 남으면 어느 쪽이 이길지 CSS 차례에 맡기게 된다

## 2. 시험
- `rx.test.tsx`: 고른 처방 표와 fallback 표에서 머리 칸 class — 코드 · 이름은 `text-left`, 나머지는 `text-right`이고 `text-left`가 없다
