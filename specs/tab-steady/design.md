# 설계: 탭 줄 자리 고정

## 개요
- 지금 앱 틀은 1280 폭 감싸개(`max-w-7xl`)마다 넓힘 class `lg:group-has-[[data-wide-page]]/app:max-w-none`를 붙여, 앱 안에 `data-wide-page`가 있으면 모두 함께 넓어진다. 이 class를 위쪽 띠 안쪽(`AppShell`) · 탭 줄 감싸개 · 탭 줄(`TabBar`) · 보는 의원 띠 안쪽(`ViewBand`)에서 뺀다. 본문 안쪽(`AppShell` main 첫 자식)에는 그대로 둔다
- class 하나씩만 빼므로 1024px 미만 · 1280 화면은 그리는 것이 같다. 좌우 24px은 1280 상자 안쪽 여백이라, 창 너비가 1280px을 넘는 순간부터 넓은 화면에서만 위쪽 줄이 가운데에 남는다

## 구성 요소 / 인터페이스
1. `src/components/shell/AppShell.tsx`
   - 위쪽 띠 안쪽 div: 넓힘 class만 뺀다
   - 본문 안쪽 div: 그대로
   - 머리 설명 주석의 '감싸개 넷이 같이 1280 제한을 풀어 왼쪽 끝이 맞는다'를 '본문 안쪽만 푼다, 위쪽 띠 · 보는 의원 띠 · 탭 줄은 늘 1280 가운데(tab-steady)'로 고친다
2. `src/components/shell/TabBar.tsx`: 탭 줄 감싸개 · 탭 줄 div에서 넓힘 class만 뺀다
3. `src/components/shell/ViewBand.tsx`: 안쪽 div에서 넓힘 class만 뺀다. 머리 주석의 '(넓은 화면이면 함께 풀린다)'를 '(넓은 화면에서도 1280 그대로, tab-steady)'로 고친다
   - `TabBar.tsx`의 탭 줄 감싸개 · 탭 줄 주석도 '넓은 화면에서도 1280 가운데'를 더한다
4. 넓은 화면 여섯(`CalendarScreen` · `MemoPanel` · `SunapTab` · `ErpScreen` · `ScheduleScreen` · `ConsultingFrame`)은 고치지 않는다

## 데이터 흐름
- 없음(class만 바뀜)

## 결정과 트레이드오프
- 시안 1안(사용자 "1"): 창이 1280px보다 넓으면, 넓은 화면 여섯에서 본문 왼쪽 · 오른쪽 끝(창 끝에서 24px)과 위쪽 띠 · 탭 줄 · [더보기]의 왼쪽 · 오른쪽 끝(가운데 1280 안)이 어긋난다. 탭 줄이 옮겨 다니지 않는 것을 앞에 둔다(시안 `?s=a`에서 [더보기]도 1280 안)
- [더보기] 판은 `MoreMenu`의 relative 감싸개(탭 줄 감싸개 안) 기준으로 놓이므로 늘 [더보기] 단추 아래 같은 자리에 열린다

## 시험
- `src/components/shell/tabSteady.test.tsx`(새): AC-17001.1~.3 — 실제 `AppShell`(보는 의원 있음 · 없음, 보는 중에도 보이는 /sunap)을 넓은 화면 표시가 든 본문과 함께 그려, 감싸개마다 class 모음을 글자 그대로 견준다
- `src/components/shell/shell.test.tsx`의 AC-4801.2 시험은 새 기대(넓힘 class는 본문 안쪽 하나)로 고치고 AC-17001.3 번호를 함께 단다. 1280 감싸개가 넷인 것은 그대로 견준다
- AC-17001.4: `tabSteady.test.tsx`가 여섯 화면 소스에 뿌리의 `data-wide-page` 표시 글이 그대로 있는지 읽어 견준다. 언제 다는지는 각 화면의 옛 시험이 그대로 돈다

## 바뀌는 옛 기준
| 옛 기준 | 옛 내용 → 새 내용 | 새 기준 |
|---|---|---|
| claim-memo-fit AC-4801.2 | 1280 감싸개 넷(위쪽 띠 안쪽 · 탭 줄 감싸개 · 탭 줄 · 본문 안쪽)이 모두 넓어진다 → 본문 안쪽 하나만 넓어진다 | AC-17001.1, AC-17001.3 |
| claim-memo-fit 배경 2번 | 메모 칸이 있으면 위쪽 띠 · 탭 줄 · 본문 셋이 같이 넓어진다 → 본문만 넓어진다 | AC-17001.1, AC-17001.3 |
| dashboard-ux AC-2702.4 | [더보기] 판 오른쪽 끝 = 본문 오른쪽 정렬선 → 넓은 화면 여섯에서 창이 1280px보다 넓으면 [더보기] · 판은 가운데 1280 끝에 남는다(1280 화면은 그대로) | AC-17001.1 |
| admin-view(ViewBand 머리 주석) | 보는 의원 띠도 넓은 화면이면 함께 풀린다 → 늘 1280 | AC-17001.2 |
