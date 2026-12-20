# 요구사항: 움직임 끊김 줄이기

> 기능 ID: `motion-smooth` · 형식: 요구사항은 `### REQ-001: 제목`, 수용 기준은 `- AC-001.1: Given/When/Then`.
> 각 AC 는 테스트 하나 이상으로 검증되어야 하며, 테스트 이름에 AC ID 를 넣는다.

- 만든 날: 2026-12-21
- 근거: 사용자 2026-12-21 "대시보드 화면 나올때 전에 화면 uiux가 살짝 보이는지 확인해바"(REQ-17404 — 재 보니 숫자 직전 회색 뼈대가 0.1초 번쩍임) · "로그인하고 대시보드 넘어가는 에니메이션 … 조금씩 끊기고 깔끔하게 안 넘어가는데 자연스럽게 끊김없이", "통계 첫화면도 숫자가 뚝뚝 끊기면서 올라가네", "전체적인 에니메이션 끊기면서 되는거 개선"
- 바탕: `specs/ui-mockb` 들어가는 장면(design.md §5, notes/gap.md 3-1 — 시안은 470ms에 대시보드를 그리고 700ms에 가림막이 걷힘) · AC-17202.9(앱 틀 첫 진입) · `specs/ui-glow` AC-17108.4(CountUp)
- 잰 것(운영 사이트 체험판, 지어낸 자료, 1440×900, 엣지): `notes/measure.md`

## 배경 / 목표
- 로그인 → 대시보드: 가림막이 화면이 바뀌기 **전에** 걷혀(680ms) 빈 로그인 바탕 → 검은 빈 화면 → 머리 띠 → 본문이 차례로 보였다. 시안처럼 가림막이 다음 화면까지 이어 덮다가 앱 틀이 뜰 때 걷히게 한다
- 새로 켠 브라우저에서 들어가기 단추를 누르면 0.4~0.8초 동안 화면이 한 장도 새로 그려지지 않아 들어가는 장면이 거의 안 보였다. 미리보기의 흐림과 아래 카드들의 커짐이 대부분이었다(빼면 0.1초 아래)
- 숫자 세기(CountUp)는 시계로만 나아가서, 화면이 바쁜 사이(그리기 0.1~1.7초)에 프레임이 늦으면 숫자가 한 번에 뛴다. 늦은 프레임은 조금만 나아가 이어서 세게 한다

## 요구사항

### REQ-17401: 로그인에서 앱으로 끊김 없이 이어 그린다
- AC-17401.1: Given 움직임을 켠 기기, When 로그인 들어가기 가림막이 켜지면(`[data-veil][data-on]`), Then 가림막은 시작 14%(95ms)에 다 덮은 뒤 걷히지 않고 그대로 덮는다(`ui-cross` 680ms, 끝 단계도 opacity 1, `forwards`). 가운데 로고(`[data-veil][data-on] [data-mark]`, `ui-mark-in` 끝 opacity 0)도 `forwards`로 끝 모습을 지켜 다시 보이지 않는다. 덮는 동안 가림막은 누름을 받아(`pointer-events: auto`) 아래 로그인 화면이 눌리지 않는다. 뒤로 가기 캐시로 로그인 화면에 돌아오면(pageshow persisted) 가림막은 그 이벤트 안에서 바로 걷힌다(남아 있던 가림막이 한 프레임도 보이지 않게 — `LoginCard`의 되돌림을 바로 그린다, 되돌리는 내용은 지금과 같다). 판 펼침 · 빛줄기 · 표시 움직임의 시간과 470ms 뒤 이동은 지금과 같다
- AC-17401.2: Given 뿌리 레이아웃(`src/app/layout.tsx`), When 화면 HTML을 그리면, Then `<head>` 안 짧은 글(script) 하나가 sessionStorage `nmedi-enter`가 `1`이고 주소가 앱 틀이 없는 화면(`/` 첫 화면, `/login` · `/pending` · `/signup`과 그 아래)이 아니면 `<html>`에 `data-arriving`을 달고 2초 뒤 스스로 뗀다. 앱 주소에서는 표시를 지우지 않고(앱 틀이 지운다), 앱 틀이 없는 화면에서는 남은 표시(예: 구글 로그인 실패로 돌아옴)를 지운다. 저장소를 못 쓰면 아무것도 하지 않는다. `<body>` 맨 앞에 들어온 뒤 덮개(`data-arrival`, `aria-hidden`)가 하나 있다
- AC-17401.3: Given `globals.css`, When 읽으면, Then `[data-arrival]`은 layer 밖 맨 위 규칙 하나로 평소 opacity 0 · pointer-events none이고 바탕은 로그인 판(`[data-expand]`)과 같은 `radial-gradient(ellipse at center, var(--accent-soft), var(--surface) 72%)`이다. 움직임을 켠 기기 블록 안에서만 `[data-arriving] [data-arrival]`이 opacity 1 · pointer-events auto(덮는 동안 아래 링크가 눌리지 않음)이고 `[data-arrival]`이 `opacity 240ms ease-out` 전환을 가진다 — 움직임 줄이기면 덮개가 보이지 않는다
- AC-17401.4: Given 앱 틀(`ShellRoot`), When 처음 그리면(그리기 전), Then `<html>`의 `data-arriving`을 뗀다(덮개가 240ms에 걷힌다). 막 들어옴 표시가 있든 없든 뗀다. 지금 있는 첫 진입(AC-17202.9 — data-enter를 한 번 달고 표시를 지움, 1.5초 뒤 뗌)은 그대로다

### REQ-17402: 들어가기 단추를 누른 직후 멈추지 않게 한다
- AC-17402.1: Given `globals.css` 움직임 블록, When 읽으면, Then `ui-dissolve` 끝 단계는 `opacity: 0; transform: scale(1.16)`뿐이고(흐림 없음), `ui-lift` 끝 단계는 `opacity: 0; transform: translateY(-12px)`뿐이다(커짐 없음). 트는 선택자 · 시간 · 늦춤은 지금과 같다

### REQ-17403: 숫자 세기가 건너뛰지 않는다
- AC-17403.1: Given `CountUp` · `useCountUp`(움직임 켬), When 프레임이 34ms보다 늦게 오면(화면이 바쁨), Then 그 프레임에는 34ms만큼만 나아가 숫자가 한 번에 뛰지 않고 이어서 센다. 세기 첫 프레임도 같다(그리기 뒤 긴 일이 있어도 처음이 건너뛰지 않음). 프레임이 제때(16ms) 오면 지금처럼 700ms에 정확한 끝값에서 멈춘다 — AC-17108.4의 "700ms 안에"는 "프레임이 제때 오면 700ms에"로 읽는다
- AC-17403.2: Given 세는 중, When 값이 바뀌거나 움직임 줄이기가 켜지면, Then 지금과 같다(바로 전 값에서 다시 셈 · 곧바로 끝값)

### REQ-17404: 뼈대가 번쩍이지 않는다
- AC-17404.1: Given 대시보드 뼈대(`DashboardSkeleton`, 겉 칸에 `data-skeleton`), When 움직임을 켠 기기에서 그려지면, Then 처음 200ms는 보이지 않다가 240ms에 나타난다(`ui-fade 240ms ease-out 200ms backwards`, 움직임을 켠 기기 블록 안). 숫자가 200ms 안에 오면 뼈대는 보이지 않고 바로 숫자 화면이 나온다. 화면 읽기 글(`role=status`)과 배치 · 모양은 그대로이고, 움직임 줄이기면 지금처럼 곧바로 보인다

## 범위 밖
- 화면 글 · 배치 · 색은 바꾸지 않는다. 움직임 이름 · 시간 · 차례도 위에 적은 것 말고는 그대로다
- 로그인 숫자 보기(`NumbersShow`) · 내보낸 판(`stats/board/export`)의 숫자 세기는 건드리지 않는다(재 보니 화면이 한가할 때 돈다)
- 구글 로그인은 바깥(구글) 화면을 다녀오므로 그 사이 화면은 구글 것이다. 돌아온 뒤 첫 그림부터 덮개가 이어진다
- DB · SQL · 도우미 · 확장은 그대로다
