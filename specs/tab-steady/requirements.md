# 요구사항: 탭 줄 자리 고정

> 기능 ID: `tab-steady` · 형식: 요구사항은 `### REQ-001: 제목`, 수용 기준은 `- AC-001.1: Given/When/Then`.
> 각 AC 는 테스트 하나 이상으로 검증되어야 하며, 테스트 이름에 AC ID 를 넣는다.

- 만든 날: 2026-12-20
- 근거: 사용자 "탭이왔다갔다해"(ERP 마감 · 대시보드 화면 사진 둘) → 시안 1안 · 2안 중 "1"
- 시안: `docs/mockups/tab-steady/index.html` `?s=a` (승인 2026-12-20, `notes.md`)
- 바탕: `specs/claim-memo-fit` REQ-4801(넓은 화면이면 앱 틀이 1280 폭을 푼다) · `specs/tab-frame`(앱 틀) · `specs/admin-view`(보는 의원 띠)

## 배경 / 목표
- 넓게 쓰는 화면 여섯(예약 · 청구 메모 칸 · 수납일지 시트 · ERP 마감 · 내 일정 · 컨설팅)이 `data-wide-page`를 달면, 1024px 이상에서 본문뿐 아니라 위쪽 띠 · 보는 의원 띠 · 탭 줄까지 1280 폭 제한을 푼다. 그래서 큰 모니터에서 탭 줄 첫 탭이 화면마다 가운데 ↔ 왼쪽 끝으로 옮겨 다닌다
- 위쪽 띠 · 보는 의원 띠 · 탭 줄은 어느 화면에서든 1280 가운데 그 자리에 둔다. 넓은 화면은 지금처럼 본문만 넓게 쓴다. 1280 화면들은 하나도 바뀌지 않는다

## 요구사항

### REQ-17001: 앱 틀 위쪽은 늘 1280 가운데, 넓힘은 본문만
- AC-17001.1: Given 앱 틀(`AppShell` · `TabBar`)과 넓게 쓰는 화면 표시(`data-wide-page`)가 든 본문, When 그리면, Then 위쪽 띠 안쪽 · 탭 줄 감싸개 · 탭 줄 세 감싸개의 class는 지금 class에서 넓힘 class(`group-has-[[data-wide-page]]`가 든 class)만 뺀 글자 그대로다(보는 의원 있음 · 없음 모두)
- AC-17001.2: Given 다른 의원 보는 중의 보는 의원 띠(`ViewBand`)와 넓게 쓰는 화면 표시가 든 본문, When 그리면, Then 띠 안쪽 감싸개 class는 지금 class에서 넓힘 class만 뺀 글자 그대로(`mx-auto flex h-11 w-full max-w-7xl items-center gap-2 px-6`)다
- AC-17001.3: Given 앱 틀, When 그리면, Then 뿌리는 이름 붙은 묶음 `group/app` 그대로이고, 본문 안쪽 감싸개는 `lg:group-has-[[data-wide-page]]/app:max-w-none`와 지금 class를 그대로 가지며, 앱 틀 안에서 넓힘 class를 가진 것은 이 본문 안쪽 감싸개 하나뿐이다
- AC-17001.4: Given 넓게 쓰는 화면 여섯의 소스(`CalendarScreen` · `MemoPanel` · `SunapTab` · `ErpScreen` · `ScheduleScreen` · `ConsultingFrame`), When 읽으면, Then 뿌리의 `data-wide-page` 표시 글이 지금 그대로 있다. 언제 다는지(청구는 메모 칸이 있을 때, 수납일지는 시트를 띄울 때만)는 각 화면의 옛 시험(청구 메모 칸 · 수납일지 시트 등)이 그대로 증명한다

## 이 명세가 바꾸는 옛 기준
- 넓은 화면에서 위쪽 띠 · 탭 줄 · [더보기]가 본문과 같은 폭이라는 옛 기준은 이 명세가 이긴다. 목록은 `design.md` '바뀌는 옛 기준' 표에 있다

## 범위 밖
- 넓은 화면 여섯의 본문 · 1280 화면들의 본문 · 폰 모양 · 색 · 글자 · 탭 차례 · [더보기] 판
- 어느 화면을 넓게 쓸지(`data-wide-page`를 다는 화면) 바꾸기
