# 설계: 로그인 오른쪽 '숫자로 보는 우리 의원' 슬라이드쇼 + 자동 로그아웃 없앰

기준 시안: `docs/mockups/login-numbers/index.html`(승인 2026-12-02 "좋아"). 글자·값·차례는 시안 그대로다.

## 파일
| 파일 | 하는 일 |
|---|---|
| `src/components/auth/numbers/data.ts` | 예시 자료(12달 내원, 6달 신환·합계, 6달 매출, 처방 다섯, 요일×시간, 재방문 넷)와 장 이름·시간 상수. 증감 % 계산 함수(반올림 소수 첫째). 화면 글은 이 값에서 만든다 |
| `src/components/auth/numbers/Slides.tsx` | 여섯 장 그리기(훅 없음, 받는 것: 없음). 장 머리(작은 글·제목·큰 숫자·칩·아래 글) + 그래프. 큰 숫자 칸은 `data-to`(끝 값)를 갖고 글은 끝 값으로 그린다 |
| `src/components/auth/numbers/NumbersShow.tsx` | `'use client'`. 상자·머리·아래 줄(2판: 진행 칸 없음), 지금 장·멈춤 상태, 타이머(requestAnimationFrame으로 흐른 시간 누적), 숫자 올리기 |
| `src/components/auth/LoginAside.tsx` | `<DashboardPreview />` → `<NumbersShow />` |
| `src/app/globals.css` | `ln-*` 움직임 규칙(아래), 2판 큰 화면 키우기 `.ln-zoom` |
| `src/components/auth/AuthFrame.tsx` | 2판: 오른쪽 aside 안 560px 칸에 `ln-zoom`을 붙인다(AC-9801.3) |

## 상태와 시간
- `cur`(0~5), `paused`(사람이 [멈추기]), `hold`(마우스 올림·초점 안·탭 가려짐), `reduce`(matchMedia `(prefers-reduced-motion: reduce)`, 처음 그린 뒤 읽음).
- 흐른 시간 `elapsed`는 ref. rAF마다 `!paused && !hold && !reduce`면 더한다(2판: 진행 칸이 없어 채움 폭도 없다). 4,000ms(2판, 처음 6,500ms)가 되면 `go(cur + 1)`.
- `go(i)`: `(i + 6) % 6`, `elapsed = 0`, 앞 장은 `ln-out`(왼쪽으로 빠짐) 뒤 450ms(2판, 처음 650ms)에 뗀다. 새 장은 `ln-on` 다음 한 프레임 뒤 `ln-go`(그래프 움직임 시작).
- 숫자 올리기: 장이 바뀌면 그 장 `[data-to]` 칸을 rAF로 0 → 끝 값(700ms, 2판 — 처음 1,100ms, ease-out cubic), 끝에서 끝 값. 모션 줄이기면 하지 않는다(처음부터 끝 값).
- 서버 그림(첫 HTML)은 1장이 `ln-on ln-go`인 끝 모습이다(스크립트 전에도 읽힌다). 브라우저에서 `reduce`가 아니면 첫 프레임에 1장을 다시 들여 움직인다.
- 지금 장이 아닌 장은 `inert`.

## 움직임(globals.css, `ln-*`만)
- `.ln-slide`: `opacity 0; translate 28px 0; visibility hidden` → `.ln-on`: `opacity 1; translate 0` (opacity 450ms·translate 600ms `cubic-bezier(.2,.7,.2,1)`), `.ln-out`: `translate -28px 0`
- `.ln-line`(선 그래프 svg): `clip-path: inset(0 100% 0 0)` → `.ln-go .ln-line`: `inset(0 -2% 0 0)` 1.5s, 지연 .25s
- `.ln-dot`·`.ln-tip`: 1.7s·1.9s 뒤 나타남, `.ln-go .ln-dot::after`: `animation: ln-pulse 1.8s ease-out 2.1s infinite`, `@keyframes ln-pulse { 0% { opacity: .6; transform: scale(.6); } 100% { opacity: 0; transform: scale(1.8); } }`
- `.ln-bar`: `height 0` → `.ln-go .ln-bar`: `height: var(--h)` 800ms, 지연 `var(--d)`; `.ln-val`: 막대 위 글 투명 → 나타남(지연 `var(--d)` + .6s)
- `.ln-fill`(비율 띠·가로 막대): `width 0` → `var(--w)`
- `.ln-seg`(도넛 조각): `stroke-dasharray: 0 100` → `var(--p) 100` 700ms, 지연 `var(--d)`
- `.ln-cell`(요일×시간 칸): `opacity 0; scale .6` → `opacity: var(--a); scale 1`, 지연 `var(--d)`
- `.ln-fade`(범례 줄·평균선): 투명 → 나타남, 지연 `var(--d)`
- 어느 규칙에도 `!important`가 없다 → 모션 줄이기 전역 끄기(`*, *::before, *::after { animation/transition: none !important }`)가 모두 멈춘다.
- `@keyframes`는 지금 다섯에 `ln-pulse` 하나가 는다(globals.test.ts 목록을 고친다).
- 2판 빠르기(AC-9805.4): 위 시간들을 약 0.6배로 줄인다 — 장 들어오기 opacity 300ms·translate 400ms(지연 60ms, 숨김 400ms 뒤), 선 .9s(.15s 뒤), 끝 점 250ms 1s 뒤, 끝 점 글 200ms 1.15s 뒤, `ln-pulse 1.4s ease-out 1.3s infinite`, 막대·폭 500ms, 도넛 450ms, 칸·나타나기 250ms, 값 글 200ms. 지연은 Slides.tsx의 `--d` 값을 그대로 두고 CSS에서 `calc(var(--d) * .6)`로 줄인다(값 글은 `calc(var(--d) * .6 + .35s)`) — 부품 파일은 고치지 않는다.

## 큰 화면 키우기 (2판, AC-9801.3)
- 큰 모니터(1920)에서 슬라이드쇼가 오른쪽 칸(960px) 안 560px만 써서 작게 보인다. 부품 안 크기 값(글자·그래프 높이·간격)을 하나하나 바꾸지 않고, 오른쪽 칸 내용 전체에 CSS `zoom`을 준다 — 글자·그래프·간격·움직이는 거리가 같은 비율로 커지고, `zoom`은 차지하는 자리에도 들어가 넘치지 않는다.
- globals.css `@layer components` 밖 `@media`(폭·높이 둘 다) 다섯: `(min-width: 1280px) and (min-height: 700px)` 1.05 · `1440·760` 1.2 · `1600·820` 1.3 · `1800·900` 1.5 · `2200·1100` 1.8. `.ln-zoom { zoom: … }` 하나씩. 높이 조건은 1920×1080 모니터의 브라우저 보이는 높이(약 940px)에서 1.5배가 되고, 노트북(1536×730쯤)처럼 낮은 화면에서는 한 단계 작게 해 세로로 넘치지 않게 한 값이다(소개 문장 + 상자 약 530px × 배율 + 위아래 64px).
- AuthFrame aside 안 칸 `w-full max-w-140`에 `ln-zoom`만 더한다. 1024px 미만은 지금처럼 aside가 숨는다. 모션 줄이기와 상관없이 크기는 같다(움직임이 아니다).

## 색·글자
- 색은 토큰만: 선·지금 달 막대 `accent`, 재진 `chart-3`, 지난 달 매출 막대 `chart-2`, 도넛 `cat-1`~`cat-5`, 칸 `accent` + 투명도, 증감 칩 `ds.chip.positive`·`ds.chip.negative`, 장 이름 칩 `ds.chip.accent`. svg 안 색은 `var(--…)`.
- 글자: 작은 머리 caption muted, 제목 body semibold ink-2, 큰 숫자 display-m(32/40) bold, 단위 lead semibold ink-2, 아래 글 small muted, 그래프 글 caption.
- 시안과 다르게 하는 점(글자·차례·값은 같다). 앱 글자·간격·모양 규칙 시험(AC-203.3·AC-407.1·AC-202.4 등)과 UI_GUIDE를 지키려고 가장 가까운 단계로 맞춘다:
  - 글자: 그래프 글 11px → caption 12px, 단위 15px → lead 16px, 2장 숫자 28px → metric·그 단위 14px → body, 도넛 가운데 22px → title(20/28), 굵기 700 → semibold(600, 글꼴에 700 없음), 흐린 글자 faint → muted
  - 간격: 10·14·5px → 허락된 가장 가까운 단계(장 안 여백·사이 12px, 막대 사이 12px, 범례 6px)
  - 모양: 1장 선 아래 그라데이션 → 옅은 accent 면, 그림자 고리(1장 끝 점·5장 가장 붐비는 칸) → outline, 휴진 빗금 → svg 선 하나, 알약·작은 둥글기 → rounded-control/rounded-float, 막대 윗모서리·범례 네모는 각짐
  - CSS 자리: 바뀜(transition)은 `@layer components`, 깜빡임(`ln-pulse`)과 `@keyframes`는 기존 `prefers-reduced-motion: no-preference` 블록 안(AC-202.4) → globals.test의 그 블록 확인(AC-4417.3·4)을 넓힌다
  - 시간: 3장 비율 띠 0.8초(시안 0.9), 6장 평균선 0.35초(시안 0.4), 4장 범례 줄은 미끄러짐 없이 나타나기만
  - 멈춤: 키보드 초점(:focus-visible)일 때만 멈추고 상자 안을 마우스로 누르면 풀린다(마우스로 [다음 장]을 누르고 빼면 다시 넘어감). 손가락으로 톡 친 뒤 따라오는 mouseenter로는 멈추지 않는다(마지막 pointerdown이 touch면 무시)
  - 계산용 예시 값 둘을 더 둔다: 10월 재방문율 65.9%(→ `▲ 2.1%p`), 10월 주사 비중 21%(→ `3%p 늘었어요`)
  - 지금이 아닌 진행 칸에는 `aria-current`를 붙이지 않는다(2판에서 진행 칸을 없앰, AC-9802.2)
- 상자 높이: 장 칸 376px 고정(시안), 1024px 폭에서도 넘치지 않는다(시안 사진 확인).

## 자동 로그아웃 없앰 (REQ-9806)
- `src/app/(app)/layout.tsx`: `<IdleLogout />`와 import를 뺀다(주석의 '+ IdleLogout'도). AppShell만 돌려준다.
- 지운다: `src/components/shell/IdleLogout.tsx`·`IdleLogout.test.tsx`, `src/lib/auth/idle.ts`·`idle.test.ts`.
- 시험 고침: `layout.test.tsx` AC-010.1 시험 → AC-9806.1(붙이지 않음, 흉내 줄 지움), `notFound.test.tsx`의 IdleLogout 흉내 줄 지움, `classes.test.ts` AC-221.2 검사 목록에서 IdleLogout.tsx 줄 뺌.
- 주석만 고침: `worklogSession.ts`('IdleLogout의 /login 이동' → '로그아웃 뒤 /login 이동'), `frameReload.ts`('30분 자동 로그아웃 뒤' → '로그아웃 뒤'), `KstClock.tsx`(자동 로그아웃 '움직임' 줄 뺌).
- 문서: `docs/ADR.md`에 ADR-058(결정: 자동 로그아웃 없음 · 이유: 사용자 결정 2026-12-02, 진료 중 자리를 비웠다 돌아오면 다시 로그인해야 해 불편 · 트레이드오프: 켜 둔 PC 앞에 누가 앉으면 웹앱 화면을 볼 수 있다 → 구글 로그인·관리자 승인·직접 [로그아웃]·윈도 화면 잠금에 맡긴다. ADR-030·035의 '30분 자동 로그아웃 그대로' 줄은 이 ADR로 바뀐다), `docs/ARCHITECTURE.md`(자동 로그아웃 줄 두 곳), `docs/UI_GUIDE.md`(ds.layer 쓰임 목록에서 '자동 로그아웃 1분 전 안내' 뺌).
- `plan.md` §6 보안 4번: 자동 로그아웃 줄을 'ADR-058로 없앰(사용자 2026-12-02) · 자리를 비울 때는 [로그아웃]이나 윈도 화면 잠금'으로 바꾼다. 구글 계정 표시·2단계 인증 줄은 그대로. `docs/UI_GUIDE.md`의 떠 있는 층 목록 세 곳(그림자·rounded-float·ds.layer)에서 '1분 전 안내'를 뺀다(맨 위 'ui-90이 대체하는 옛 기준' 기록 줄은 지난 기록이라 그대로).
- 시험: 새 `src/lib/auth/noIdleLogout.test.ts`가 AC-9806.2·AC-9806.3·AC-9806.4(파일 없음·글자 없음·문서)를 본다.

## 랜딩 개인정보 약속 글 (REQ-9807)
- `src/components/landing/PrivacySection.tsx` 약속 넷째 줄의 title·desc 글자만 바꾼다(모양·차례 그대로). 시험은 `src/components/landing/bottom.test.tsx`의 약속 글 목록을 AC-9807.1로 고친다.
- `src/app/page.test.tsx`의 시안 글자(`mockupLanding()`)에서 옛 제목 `승인한 사람만, 공용 PC도 안심`·옛 설명 `구글 로그인 뒤 관리자가 승인한 계정만 들어와요. 30분 동안 움직임이 없으면 자동으로 로그아웃해요.`를 새 두 글로 바꿔 넣고 견준다(바꿔 넣을 옛 글이 시안에 꼭 있어야 한다는 확인도 함께). 시험 이름에 AC-9807.2.

## 문서 (AC-9801.2)
- `docs/UI_GUIDE.md`: '움직임' 아래 `### 로그인 숫자 슬라이드쇼 (예외, 사용자 2026-12-02, specs/login-numbers)` 절, '하지 마라'·'움직임'의 `@keyframes` 목록에 `ln-pulse`, 미리보기 절(DashboardPreview는 랜딩만)과 인증 화면 두 칸 설명(`LoginAside` = 소개 한 줄 + `NumbersShow`)을 고친다. 시험은 `src/components/auth/numbers/guide.test.ts`.

## 위험
- jsdom에는 matchMedia·rAF 시간이 없다 → 시험에서 matchMedia를 흉내 내고, `vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'performance', 'setTimeout', 'Date'] })`로 시간을 민다.
- 로그인 오른쪽 시험(LoginCard.test.tsx AC-214.3)은 DashboardPreview를 기대한다 → 이 기능의 AC-9801.1로 고친다.
