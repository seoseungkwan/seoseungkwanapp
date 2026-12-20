# 설계: 시안 B 그대로 — 배치 · 움직임 · 장식

## 개요
- 값 · 자리의 근거는 `notes/gap.md`(시안 2028줄을 다 읽고 1440 사진과 견준 보고서)다. 이 문서는 거기서 **무엇을 고르고 무엇을 빼는지**와, 일꾼끼리 겹치지 않게 하는 **이음매(모양 이름 · `data-*` 표시 · CSS 변수)**를 정한다
- 움직임 · 장식은 ui-glow와 같은 방식이다: 화면은 `data-*` 표시와 숫자 CSS 변수만 달고, 모양은 `globals.css`의 정한 선택자에만 있다. class에는 그라데이션 · 흐림 · 빛 그림자를 쓰지 않는다
- 새 움직임은 모두 `@media (prefers-reduced-motion: no-preference)` 안에만 있다. 움직임 줄이기면 시작하지 않는다(지금 전역 끄기 그대로)
- 화면마다 바뀌는 것은 class · 자리 · `data-*`뿐이다. 자료 읽기 · 저장 · 기능 함수는 고치지 않는다(자리를 옮기려고 부품을 나누는 것은 괜찮다)

## §1 바뀌는 토큰 · 글자 (TASK-1)
| 이름 | 값 | 쓰는 곳 |
|---|---|---|
| `body` 자간 | `-0.018em` | 본문 전체 |
| 제목 자간(`h1`~`h3`, `.text-display*` · `.text-title` · `.text-subtitle`) | `-0.035em` | 제목 |
| `--text-headline` | `clamp(40px, 3.46vw, 62px)` · 줄 1.23 | `PageHeadline` 기본(대시보드 · 통계 · 청구 · 다른 탭) |
| `--text-headline-page` | `32px` | 예약 · 내 일정 머리말 |
| `--text-login` | `clamp(58px, 5.08vw, 87px)` | 로그인 큰 제목 |
| `--text-metric` | `clamp(34px, 2.65vw, 45px)` | 숫자 카드 숫자 |
| `--field` | `#1C1C21` | 입력 칸 · 단추 바탕(ui-glow의 '입력은 surface' 결정을 시안 값으로 바꿈) |
| `--hover` | `#222229` | 올렸을 때 바탕 · 표 줄 올림 |
| `--well` | `#0F0F13` | 나눔 단추 홈 |
| `--tag` · `--tag-ink` | `#25252D` · `#CCCCD9` | 보통 꼬리표 |
| `--toast-bg` · `--toast-edge` | `#27272E` · `#47474E` | 알림 띠 |
| `--tip-bg` | `#24242C` | 그래프 말풍선 |
| `--alert` | `#C32E40` | 안 읽은 수 네모 |
| 입력 높이 | 35px(`min-h-[35px]`), 단추 36px | `ds.input` |
- 나머지 색 토큰은 ui-glow 값 그대로다(`notes/gap.md` 1-0: 같음)

## §2 움직임 · 장식 (TASK-1이 `globals.css`에 모두 쓴다)
### 움직임 표 — 새 `@keyframes` 40개(지금 12개 + 40 = 52)
값(시간 · 곡선 · 지연 · 처음 값)은 `notes/gap.md` §2 표의 같은 번호 줄을 그대로 쓴다. 곡선 기본은 `--ease`(cubic-bezier(.19,.8,.22,1)).

| 키프레임 | gap # | 트는 표시 (화면이 단다) | 쓰는 묶음 |
|---|---|---|---|
| `ui-fade` | 2 | `[data-fade]` | 공통 |
| `ui-grow` | 4 | `[data-grow]` + `--i` | 차트 · 대시보드 |
| `ui-pop` | 5 | `[data-pop]` | 공통(토스트 그림 · 꼬리표) |
| `ui-slide` | 6 | `[data-slide]` | 로그인 미리보기 |
| `ui-glint` | 7 | `[data-glint]` (뼈대 반짝임, `::after`) | 대시보드 |
| `ui-lift` | 10 | `[data-leaving] [data-lift]` | 로그인 |
| `ui-cross` | 11 | `[data-veil][data-on]` | 로그인 |
| `ui-pulse` | 12 | `[data-pulse]` (끝 점 고리, `::after`) | 로그인 · 차트 |
| `ui-stretch` | 13 | `[data-stretch]` + `--i` | 차트 |
| `ui-gather` | 14 | `[data-veil][data-on] [data-ray]` + `--dx` · `--dy` | 로그인 |
| `ui-progress` · `ui-trail` | 16 · 17 | `[data-progress]` (채움 `--to`, 0~1) · `[data-progress][data-loading]` 빛 꼬리 | 앱 틀 |
| `ui-roam` | 18 | `[data-roam]` | 로그인 |
| `ui-word-light` | 21 | `[data-word-light]` (`::after`) | 로그인 |
| `ui-type` · `ui-caret` | 22 · 23 | `[data-type]` + `--chars` (`::after` 커서). 다시 그릴 때는 `[data-settled] [data-type]`이면 멈춤 | 공통(PageHeadline) |
| `ui-depart` · `ui-arrive` | 24 · 25 | `[data-depart]` · `[data-arrive]` + `--shift`(±90px) | 앱 틀 |
| `ui-drop` · `ui-nav-in` · `ui-tab-in` · `ui-run-in` | 26 · 27 · 28 · 34 | `[data-enter] [data-app-header]` · `[data-enter] [data-tabbar]` · `[data-enter] [data-tab]` + `--i` · `[data-enter] [data-runner]` | 앱 틀(첫 진입) |
| `ui-expand` · `ui-dissolve` · `ui-mark-in` | 29 · 30 · 31 | `[data-veil][data-on] [data-expand]` + `--vx --vy --sx --sy` · `[data-leaving] [data-dissolve]` · `[data-veil][data-on] [data-mark]` | 로그인 |
| `ui-sheen` | 32 | `[data-sheen]:hover::after` | 공통(주 단추) |
| `ui-breath` | 33 | `[data-breath]` (`::after` 고리) | 공통(출처 점) |
| `ui-fill` · `ui-trace` | 35 · 36 | `[data-fill]` · `[data-trace]` (+ `--draw-at`) | 차트 · 로그인 |
| `ui-tip` | 37 | `[data-tip]` | 차트 |
| `ui-slot` | 38 | `[data-slot]` + `--col` · `--row` | 예약 |
| `ui-ring-fill` | 40 | `[data-ring]` + `--from` · `--to`(0~1) | 청구 |
| `ui-fold` · `ui-flip` · `ui-verify` · `ui-checked` | 41 · 42 · 43 · 44 | `[data-fold]` · `[data-flip]` · `[data-verify]` · `[data-checked]` | 청구(줄) |
| `ui-ring-wave` · `ui-bloom` · `ui-halo` | 45 · 46 · 47 | `[data-done] [data-ring]` · `[data-done]::before` · `[data-done]::after` | 청구 |
| `ui-toast` | 48 | `[data-toast]` (그림은 `[data-toast] [data-pop]`) | 공통 |
- 지금 있는 `ui-rise`는 지연을 `--rise-delay`(ms 숫자)로도 받는다: `[data-rise]`의 `animation-delay: var(--rise-delay, <지금 단계 값>)`. 창(`[role="dialog"][aria-modal="true"]`)은 열 때 `ui-rise` .26s를 받는다
- 지금 있는 `ui-draw`는 시작을 `--draw-at`으로 받는다(기본 .38s)
- 만들지 않는 것: `rewind` · `press` · `tap`(시안 도구), `place`(끌기 — 새 기능)

### 장식 선택자 목록(그라데이션 · 흐림 · 빛 · text-shadow는 여기만)
ui-glow 여섯(`[data-loadbar]` · `[data-qband]` · `[data-login-glow]` · `[data-drift]` · 탭 밑줄 · 머리 띠 `::before`)에 더해:
`[data-progress]` · `[data-current]`(탭 글자 빛) · `[data-sheen]` · `[data-track]`(마우스 빛: `radial-gradient(190px at var(--mx) var(--my), …)` 테두리 + 안쪽, `[data-track]:hover`에서 .18s) · `[data-featured]`(숫자 카드 `linear-gradient(130deg, surface 40%, accent-soft)`) · `[data-scrim]`(흐림 4px) · `[data-roam]` · `[data-veil]` · `[data-expand]` · `[data-arrival]`(들어온 뒤 덮개, motion-smooth AC-17401.3 — 판과 같은 그라데이션) · `[data-ray]` · `[data-word-light]` · `[data-line-grad]`(차트 선 그라데이션은 SVG `<linearGradient>`라 CSS 밖 — 차트 안 `defs`는 허용 목록에 이름 적음) · `[data-glint]` · `[data-done]` · `[data-ring]`(conic) · `[data-toast]`(그림자) · `[data-tip]`(그림자)
- 정확한 선택자 글은 TASK-1이 쓰고, 시험(`motionCss.test.ts` · `adrUiGlow.test.ts`)이 이 목록을 핀으로 박는다

### 인라인 CSS 변수 (화면이 `style`로 줄 수 있는 것)
`--i` · `--col` · `--row` · `--chars` · `--rise-delay` · `--draw-at` · `--shift` · `--from` · `--to` · `--mx` · `--my` · `--vx` · `--vy` · `--sx` · `--sy` · `--dx` · `--dy` — 값은 숫자 · px · ms · % · vw · vh만(색 없음). `uiGlowSweep.test.ts`의 인라인 색 검사가 이 이름들을 받아들이고, 다른 인라인 색은 지금처럼 막는다

## §3 ds 모양 표 (TASK-1이 `classes.ts`에)
값은 `notes/gap.md` 1-6 ~ 1-9의 시안 칸이다. 이름이 이미 있으면 값을 바꾸고(앱 전체가 저절로 시안 모양이 된다), 없으면 더한다.
| 이름 | 시안 값 |
|---|---|
| `ds.button.*` | 최소 36px · 좌우 14px · 모서리 7px · **13px 600** · `line-strong` 테두리 · `field` 바탕 · `ink-2` 글자, 올리면 `hover` 바탕 · `accent-rim` 테두리 · 강조 글자, 누르면 `scale(.968)` |
| `ds.button.primary` | `action` 바탕 · 흰 글자, 올리면 `action-hover` · 1px 위로(빛 · 빛줄기는 `data-sheen`) |
| `ds.button.compact` | 30px · 좌우 10px |
| `ds.iconButton` (새) | 33×33 · 투명 · 올리면 `hover` 바탕 · 강조 글자 |
| `ds.link` (새, `textButton` 값도 같게) | 강조 13px 600 · 5px 3px · 올리면 밑줄 4px 띄움 |
| `ds.chip.*` | **테두리 없음** · 12px 500 · 4px 8px · 모서리 5px. 보통 `tag`/`tag-ink`, 강조 `accent-soft`/강조, 좋음 · 주의 · 나쁨은 그 뜻 옅은 바탕 + 그 뜻 글자 |
| `ds.seg` (새: `track` · `item` · `on`) | 홈 `well` 바탕 · 1px `line` · 모서리 8px · 안 여백 3px · 사이 2px. 단추 28px · 모서리 5px · 13px `muted`. 눌린 것 `accent-soft` 바탕 · 강조 600 |
| `ds.tabs.pill` (새) | 34px · 모서리 10px · 이름 옆 작은 수(`muted` 12px) · 눌린 것 `accent-soft` + 강조, 줄 아래 `line-strong` 선 |
| `ds.input` | `field` 바탕 · `line-strong` 테두리 · 모서리 6px · 7px 10px · 최소 35px · 초점 2px 강조 테두리 3px 띄움 |
| `ds.table.*` | 머리 칸 `field` 바탕 칠함 · `ink-2` 13px 500 · 칸 12px 14px · 아래 `line` 선 · 마지막 줄 선 없음 · 줄 올림 `hover` |
| `ds.panel*` | 바탕 `surface` · 1px `line` · 모서리 11px · 안 여백 22px 24px. 제목 줄 최소 30px · 아래 17px · 제목 19px 600(앞 그림 21px 자리) |
| `ds.edge.positive` · `negative` · `attention` (새) | 카드 테두리를 그 뜻 테두리 토큰으로(`--positive-edge` 등) |
| `ds.metric` (새) | 숫자 카드: 모서리 10px · 안 여백 20px clamp(14px,1.4vw,25px) · 숫자 `--text-metric` · featured는 `accent-rim` 테두리 + 숫자 강조(바탕은 `data-featured`) |
| `ds.listLine` (새) | 10px 0 · 아래 `line` 선 · 올리면 `hover` · 왼쪽 굵은 이름 · 오른쪽 `muted` 값 |
| `ds.insight` (새) | 생각 상자: `q-bg` 바탕 · `q-edge` 테두리 · 모서리 card |
| `ds.layer` | 창: 모서리 14px · `line-strong` 테두리 · `surface` 바탕 · 23px 25px 25px (그림자 `shadow-float` 그대로) |
| `ds.tone.scrim` | `bg-canvas/60`(흐림은 `data-scrim`) |

## §4 공용 조각 (TASK-1이 `src/components/ui/`에)
- `Toast.tsx`: `{ text, tone: 'ok'|'info', onDone }` → 화면 아래 34px 가운데, `role="status"` · `aria-live="polite"` · `data-toast`, 앞에 ✓(초록) / i(주황) 그림 `data-pop`, 2100ms 뒤 `onDone`. 바탕 `toast-bg` · 테두리 `toast-edge` · 모서리 13px · 14px 500
- `PointerGlow.tsx`: 문서에 `pointermove` 하나를 걸고 `closest('[data-track]')`의 `--mx` · `--my`를 적는다(rAF로 한 번에). 떠나면 지운다. 저장소 · 네트워크 · console 없음
- `MetricCard.tsx`: `{ label, value, unit?, sub?, delta?: { text, tone }, spark?: number[], featured?, edge?: 'positive'|'negative'|'attention', delay? }` → `ds.metric` + `data-track` + `data-rise`(`--rise-delay`) + 숫자는 `CountUp`. `spark`가 없거나 두 점보다 적으면 작은 선을 그리지 않는다. 작은 선은 오른쪽 11% · 아래 21px · 너비 36% · 높이 30px, 굵기 2 · `data-draw`
- `PageHeadline.tsx`: 작은 윗글에 `data-type` · `style={{'--chars': 글자 수}}`, 머리말 `--text-headline`(variant `page`면 `--text-headline-page`), 오른쪽 칸 `flex-col items-end gap-2`, 아래 여백 23px. 지금 props는 그대로
- 로고 판 규칙(TASK-2가 `src/lib/forms/logoTone.ts`에 순수 함수로): `fitLogo`가 남긴 그림에서 투명도 0.5 넘는 점의 평균 밝기(0~1, 0.2126R+0.7152G+0.0722B)가 **0.42 아래**면 `dark` → 어두운 작은 판, 아니면 판 없이

## §5 화면마다 차례 (위에서 아래)
아래 표의 '앱 것 → 자리'는 `notes/gap.md` 해당 절의 '[추론]' 표를 **결정으로 채택**한 것이다. 표에 없는 앱 칸은 지금 자리에서 시안 카드 모양만 입힌다(빼지 않는다).

### 로그인 (TASK-3) — `notes/gap.md` 3-1
1. 맨 위 온 너비 줄: 31px 표시(링크 "처음 화면으로 가기" 그대로) + "통증 의원 관리자를 위한 AI 업무 도구"
2. 두 칸 45% / 49%: 왼쪽 eyebrow → 큰 제목 두 줄(`--text-login`, `ui-reveal`) → 앞글 → **나란한** [구글로 시작하기](주, `data-sheen`) [로그인 없이 체험해 보기 →] → "처음 가입하면 관리자 승인 후 이용할 수 있어요." / 오른쪽 미리보기 카드(머리 줄 오른쪽에 '예시 데이터' 꼬리표, 6장 6.5초, 아래 점 줄 — 지금 점 22px)
3. 기능 카드 세 장(`data-track`): 체험판 둘러보기(초록 테두리, 누르면 체험 들어가기와 같은 일, 글 "지어낸 자료로 모든 화면을 눌러 볼 수 있어요. 설치도 필요 없어요.") · 청구메모 자동입력(빨강 테두리) · 환자 알림톡 '연동 예정'(주황 테두리, 종 그림). 둘째 · 셋째 카드 설명 글은 시안 글
4. 온 너비 Q 띠 "환자 정보는 안전한가요?" + 지금 답 글 + 방패 그림
- 들어가는 장면 차례 · 시간은 gap 3-1 '들어가는 장면'의 시안 줄 그대로. 앱은 다른 레이아웃으로 옮겨 가므로(①안): 로그인이 470ms까지 그리고 `sessionStorage.setItem('nmedi-enter','1')` 뒤 지금과 같은 곳으로 간다. 앱 틀(TASK-2)이 첫 그림에 그 표시를 읽고 지운다
- 지금 로그인 숫자 슬라이드쇼(`auth/numbers`)는 미리보기 카드 안 장으로 그대로 쓴다

### 대시보드 (TASK-4) — `notes/gap.md` 3-2
1. 머리말("오늘 환자는 N명이에요." — 지금 글 그대로) / 오른쪽 세로 칸 = 출처 꼬리표(`data-breath` 점) · 읽은 시각 · [비트에서 다시 읽기]
2. 알림 줄(있을 때만): RereadAlert · SavedRefreshAlert · UnreadableNote · LocationAlert — 온 너비, `ds.edge.attention`
3. "오늘 하루" 카드 제목 줄 오른쪽에 날짜 고르기(DateControl)
4. 숫자 카드 여섯(`MetricCard`, 격자 `1.17fr repeat(4,1fr) 1.25fr`, 사이 13px, 첫 칸 featured = 오늘 환자 수, 마지막 칸 = 지난주 같은 요일 대비 늘고 준 테두리). 작은 선 = 기간별 흐름에 이미 있는 최근 7일 같은 숫자(없으면 없음)
5. Q 띠(RuleAlert) — 숫자 카드 **아래**
6. 두 칸 `1.67fr / 1fr`: 왼쪽 = 보고 문장 카드 · 환자 수 추이 카드(지금 쌓은 막대 그대로 — 신환/재진 나눔을 지킴, `data-grow`, 기간 단추는 제목 줄 오른쪽 `ds.seg`, 달 넘기기 · 직접 날짜는 그 옆 compact, [표로 보기]는 아래 `ds.link`, "통계에서 보기 →"는 제목 줄 끝) / 오른쪽 = 재고 카드(주의 테두리) · 무상 수리 카드(머리말 밑 두 줄을 옮김) · 고시 · 공지 카드(목록 줄)
7. AI 경영 리포트 온 너비(생각 상자 `ds.insight`)
8. 기간별 흐름의 나머지(재방문율 · 요일별 · 처방 상위 + [묶음 고치기]) 두 칸 격자 카드
9. 삭감 예방 사전점검 카드
10. 기능 목차 — 46px 단추 격자
- 등장 지연(`--rise-delay`): 숫자 160 + i·83ms, Q 띠 540, 보고 590, 흐름 640, 재고 690, 무상 수리 740, 나머지 790 + i·50ms
- 읽는 중 뼈대(DashboardSkeleton)는 이 배치의 카드 자리 모양 + `data-glint`. 다시 읽기가 끝나면 `Toast` "다시 읽었어요"(✓)
- 연결 전 화면(DashboardHome)은 지금 칸 그대로, 시안 카드 모양만

### 통계 (TASK-5) — `notes/gap.md` 3-3
1. 머리말 / 오른쪽 세로 칸 = 기간 글 · 비교 글 · 주 단추 [이 기간 불러오기](`data-sheen`)
2. 거르기 카드 하나 `minmax(540px,1.3fr) / minmax(390px,1fr)`: 왼쪽 보는 기간 · 비교 기간 `ds.seg` + 달력 · 직접 날짜 / 오른쪽(왼쪽 선) 오늘 진료 끝 체크칸 · compact [이 기간 불러오기] · `ds.link` [더 불러오기] · 설명 글. 기간 카드 안에 따로 있던 단추는 머리말 주 단추가 같은 일을 한다(같은 함수)
3. 작은 탭 `ds.tabs.pill` + 수, 오른쪽 끝 요약 글
4. 요약 줄: 왼쪽 "요약" + 수 / 오른쪽 BoardToc의 묶음 링크 모두 + [모두 접기] — 옆 막대 없앰
5. 요약 숫자 카드 넷(`MetricCard`, 늘고 준 테두리 · 작은 선)
6. 보드 카드들: 두 칸 격자, 카드 제목 줄 오른쪽 ? · ··· 은 `ds.iconButton`, 묶음 [접기]는 `ds.link`
- 그래프(`components/charts/**` · 통계 보드 그림): gap 1-10 시안 값. `RateLineChart`는 늘린 그림을 그만두고 실제 px 좌표로 그려 선 긋기를 한다

### 예약 · 내 일정 (TASK-6) — `notes/gap.md` 3-4
- 머리: eyebrow "예약 · 주 보기" · 제목 32px(날짜 범위 강조) · 바로 옆 ‹ › [오늘] / 오른쪽 일/주/월 `ds.seg` · 예약 설정 `ds.iconButton`(지금 링크와 같은 곳) · [+ 예약 더하기]
- 범례 두 줄 그대로("예약을 빈칸으로 끌어 옮기세요"는 넣지 않는다 — 끌기 없음)
- 이 주 합계: 예약표 카드 안 맨 위 줄, [시행자·종류별 ▾] 펼치면 그 줄 아래
- 예약 칸: 옅은 색 바탕 + 왼쪽 3px 색 줄, 첫 줄 이름 · 차트번호, 둘째 줄 종류 · 분. `data-slot` + `--col`(요일 차례) · `--row`(min(시각 칸,20))
- 시행자 줄 · 끌어 옮기기는 만들지 않는다
- 내 일정 · 구글 캘린더 설정 머리도 같은 모양

### 청구 (TASK-7) — `notes/gap.md` 3-5
- 머리말 / 오른쪽 세로 칸 "메모 설정 파일" [파일 올리기] · [지금 설정 받기](`ds.link`)
- ClaimNav → `ds.seg`, 오른쪽 날짜 고르기
- 단계 줄 26px 동그라미 + 선
- 1단계: 거르기 꼬리표 수 → 둘씩 숫자 상자(누르면 그 거르기, 눌린 상자는 `accent-rim`), 아래 규칙 거르기 · 찾기 한 줄, 환자 표 + 자세히 그대로, [엑셀 내려받기] · 처방별 필요 상병은 표 카드 제목 줄 오른쪽, [다음: 메모 확인]은 카드 아래 오른쪽 주 단추
- 2단계: 위 칸(`linear-gradient`는 `data-featured`) = 동그라미 진행 53px(`data-ring`, 완료/전체) + 제목 + 거르기 `ds.seg`(전체 · 미완료 · 완료) + 상태 줄 · [비트 메모 전체 불러오기] [처음 학습] [비트에 입력], 그 위 설정 바뀜 띠(주의 테두리), 위 칸 둘째 줄 입력 방식 · 날짜 범위. 사람 목록 + 자세히는 지금 짜임, 목록 줄은 시안 확인 표 줄 모양. 한 사람이 완료로 바뀌면 그 줄에 `data-checked`(.68s) + ✓ `data-verify`, 모두 완료면 위 칸 `data-done`
- 머리말 글은 지금 `memo/headline.ts`의 left/done 글이 시안 글과 같은지 보고, 다르면 §7 표대로
- SAM점검 · 실사 대비: §6 규칙

## §6 다른 탭 (TASK-8 · TASK-9) — `notes/gap.md` §4 표
1. 머리말은 지금 글 그대로 `PageHeadline`(크기만 §1)
2. 탭 안 나눔(테두리 단추 줄 · 밑줄 탭 · 알약 섞임) → `ds.tabs.pill`(수가 이미 있으면 수 붙임)
3. 숫자 줄(나눔선 한 줄 · 숫자 칸 묶음) → `MetricCard` 격자. 첫 칸 featured는 그 화면의 대표 숫자 하나
4. 목록 → `ds.listLine`, 넓은 표 → `ds.table` 칠한 머리
5. 알림 띠 → `Toast`(화면마다 만든 `fixed bottom-… left-1/2` 상자는 없앰)
6. 주 단추는 머리말 오른쪽 세로 칸으로 옮길 수 있으면 옮긴다(같은 함수)
7. 밝은 울타리(`PAPER_ROOTS`)는 그대로. 업무일지는 위 단추 줄만
8. 카드에 `data-track`, 처음 그릴 때 `data-rise` 차례

## §7 바뀐 글 (이것 말고는 글이 바뀌지 않는다)
| 곳 | 전 | 뒤 |
|---|---|---|
| 위쪽 띠 시계 | `… HH:MM (KST)` | `… HH:MM (한국 시간)` |
| 위쪽 띠 체험판 | 이름 뒤 " · 체험판" 글자 | 이름 뒤 '체험판' 강조 꼬리표(같은 낱말) |
| 로그인 둘째 · 셋째 기능 카드 설명 | 지금 짧은 글 | 시안 `login()` 카드 설명 글 그대로 |
| 로그인 첫 기능 카드 | (없음) | 제목 "체험판 둘러보기" + 체험 단추 아래에 있던 설명 글(옮김) |
| 대시보드 다시 읽기 끝 | (없음) | 알림 띠 "다시 읽었어요" |
| 청구 2단계 머리말 | 지금 글(다르면) | "확인할 메모가 N건 남았어요." / "모든 메모를 확인했어요." |

## §8 시안과 다른 곳 (남는 것)
- 시안 도구(화면 바꾸기 줄 · 색 고르기 · [다시 보기] · 둘러보기 손가락)는 없다
- 예약 시행자 줄 · 끌어 옮기기(`place`)는 새 기능이라 없다
- 대시보드 환자 수 추이는 쌓은 막대 그대로(신환/재진 나눔을 지킴)
- 탭 줄 탭 수는 앱 그대로(시안보다 셋 많음). 1440에서 한 줄에 안 들어가면 TASK-2가 좌우 여백을 줄인다(탭을 더보기로 옮기지 않는다)
- 시안 예시 숫자 · 예시 글 없음. 작은 선 자료가 없으면 작은 선 없음
- 탭을 옮길 때 나감(`depart`)은 옮기기를 기다리지 않고 함께 시작한다(빨리 열림 — ui-90 그대로)

## §9 울타리 · 시험
- 환자 줄 폴더(`claim/rows` · `patients/rows` · `calendar/rows` · `sunap/rows`)는 class · `data-*` · §2 CSS 변수만 바꾼다. 움직임 시작 · 끝은 CSS가 하고 타이머를 넣지 않는다
- 시험: 모양 이름 · 표시 · 차례는 렌더 시험(Testing Library)과 소스 AST로, 움직임 · 장식은 `globals.css` 글 시험으로, 기능 그대로는 TASK-10의 사진 훑기 단추 목록 견주기로
- 시험이 class 글을 박은 옛 시험은 그 폴더 주인이 함께 고친다(뜻은 그대로, 글만)
