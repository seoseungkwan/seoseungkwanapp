# 요구사항: 빛결 나이트 — 앱 전체 어두운 새 모양

> 기능 ID: `ui-glow` · 형식: 요구사항은 `### REQ-001: 제목`, 수용 기준은 `- AC-001.1: Given/When/Then`.
> 각 AC 는 테스트 하나 이상으로 검증되어야 하며, 테스트 이름에 AC ID 를 넣는다.

- 만든 날: 2026-12-20 (같은 날 독립 검토 둘을 받아 고침)
- 근거: 사용자 "UI ux를 새로운 이용자들에 눈에 끌리게 바꾸고싶어 처음로그인창부터 모든 화면 …" → 시안 A · B 가운데 "코덱스꺼로 바꾸자 서로 나눠서해 업무일지같은 기존 양식들은 그대로하고". 앞서 한 말 "기능은 다 똑같이돼야돼 무조건 안보이거나 없어지는거 절대없고" · 새 화면은 PC만
- 시안: `docs/mockups/ui-glow/b/index.html` 기본 파랑 `?p=1` (승인 2026-12-20, `docs/mockups/ui-glow/notes.md`)
- 바탕: `specs/b2b-redesign`(토큰 · ds · 장식 금지) · `specs/ui-90`(흰 바탕 · 불러오기 줄 · 짧은 반응) · `specs/tab-frame`(앱 틀) · `specs/tab-steady`(위쪽 줄 1280 고정) · `specs/first90`(통계 화면 st-*) · `specs/google-link`(예약 색판) · `specs/login-numbers`(로그인 숫자 슬라이드쇼)
- 새 결정 기록: ADR-093(TASK-1이 `docs/ADR.md`에 적는다)

## 배경 / 목표
- 지금 앱은 흰 바탕 하나이고 규칙(UI_GUIDE 원칙 1 · ADR-019 · 규칙 시험)이 어두운 화면 · 그라데이션 · 빛 · 움직임을 막는다. 승인 시안 B는 거의 검정 바탕에 파랑 강조, 큰 머리말, 짧은 등장 움직임, 로그인의 화려한 움직임을 쓴다
- 목표: 로그인 · 앱 틀 · 모든 탭을 시안 B 모양으로 바꾼다. 랜딩(`/`)도 같은 어두운 토큰을 받고 깨지는 곳만 고친다
- 지키는 것
  - 기능 · 글 · 단추 · 탭 차례와 묶음 · 1280 폭(tab-steady)은 그대로다. 바뀌는 글은 `design.md` '새 글' 표에 적은 것뿐이다
  - 업무일지 같은 기존 양식(종이 · 인쇄 · 서식 · 장부)은 지금 밝은 모양 그대로다(밝은 울타리)
  - 새 폰 모양은 만들지 않는다. 지금 있는 폰 class는 그대로 둔다
  - 움직임 줄이기를 켠 PC에서는 새 움직임이 하나도 돌지 않는다
  - 환자 자료 구역 · 환자 줄 화면 울타리(`eslint.config.mjs` · `src/guardrails.test.ts`)는 그대로다

## 요구사항

### REQ-17101: 어두운 색 토큰
- AC-17101.1: Given `globals.css`, When 읽으면, Then layer 밖 `:root`의 토큰 값은 `design.md` '토큰 표'의 어두운 값 그대로이고(이름마다 한 번씩), 표에 없는 토큰(글자 크기 · 간격 · 글꼴 · 시간 · `--talk-*` · `--xl-*`)은 지금 값 그대로다
- AC-17101.2: Given `globals.css`, When 읽으면, Then 새 토큰(`--raised` · `--canvas-veil` · `--accent-rim` · `--action` · `--action-hover` · `--on-action` · `--glow` · `--elev-glow` · `--tail` · `--positive-edge` · `--negative-edge` · `--warning-edge` · `--q-*` 여섯 · `--cal-<색>-soft` 열둘 · `--r-card`)이 `:root`에 있고, `@theme inline`이 색 · 모서리 · 그림자 이름으로 `var(토큰)`만 가리키며, 실제 Tailwind로 돌리면 `bg-action` · `text-on-action` · `bg-raised` · `border-accent-rim` · `rounded-card` · `shadow-glow` · `bg-cal-sage-soft`가 `var(…)`를 쓴다
- AC-17101.3: Given `globals.css`, When 읽으면, Then `:root`에 `color-scheme: dark`가 있고 `body`는 하나이며 바탕 `var(--canvas)` · 글자 `var(--ink)` · 글꼴 `var(--font-ui)` · `keep-all` · 가로 넘침 clip이다
- AC-17101.4: Given `globals.css`, When 읽으면, Then `--cal-<색>-on` 열둘은 모두 `var(--ink)`이고 `--cal-<색>-soft`는 `color-mix(in srgb, var(--cal-<색>) 24%, var(--surface))`이며, 구글 11색 · 캘린더 기본 색 값은 지금 그대로다. 그리고 `[data-cal-root]` 블록 하나가 `--cal-default-soft`만 같은 식으로 다시 적는다(병원 기본 색을 인라인으로 덮는 화면 뿌리에서 다시 셈하게)

### REQ-17102: 밝은 울타리 — 기존 양식 · 종이 · 인쇄는 지금 밝은 모양 그대로
- AC-17102.1: Given `globals.css`, When 읽으면, Then layer 밖 `[data-paper]` 블록 하나가 '토큰 표'의 밝은 값 칸에 적힌 토큰 전부를 그 값으로 다시 적고(이름 모음이 표와 똑같다) `color-scheme: light`를 가진다. 옛 토큰의 밝은 값은 이 명세 전 `:root` 값과 글자 그대로 같다
- AC-17102.2: Given `globals.css`, When 읽으면, Then `@media print` 안 `:root`가 `[data-paper]`와 같은 이름 · 같은 값을 다시 적고 `color-scheme: light`이며, 인쇄 때 `body` 바탕은 `var(--surface)`(흰색)다
- AC-17102.3: Given `@layer base`, When 읽으면, Then `[data-paper]` 요소는 글자 `var(--ink)` · 바탕 `var(--surface)`를 받고(울타리 안 값), 그 요소의 Tailwind 바탕 · 글자 class가 있으면 그 class가 이긴다
- AC-17102.4: Given `design.md` '밝은 울타리 목록'의 파일들, When TypeScript AST로 읽으면, Then 파일마다 목록에 적힌 뿌리 JSX 요소가 `data-paper` 속성을 가지고, 목록은 `src/components/ui/paperRoots.ts`의 `PAPER_ROOTS`(파일 × 뿌리 이름)에 적혀 있다
- AC-17102.5: Given 밝은 울타리 부품(업무일지 양식 · ERP 마감일지 표 · 월간 보고서 종이 · 컨설팅 발표 장 · 카톡 말풍선), When 지어낸 값으로 그리면, Then 그 묶음의 뿌리 요소가 `data-paper` 속성을 가지고 묶음 안 표 · 칸이 모두 그 아래에 있다
- AC-17102.6: Given 통계 보드 받은 파일(`buildHtml`), When 만들면, Then `<html>`에 `data-paper`가 없어 받은 파일도 앱처럼 어두운 모양으로 열린다(사용자 2026-12-20 "받은파일도 테마 맞추고") — 받은 CSS는 그대로 담고, 받은 파일을 인쇄하면 인쇄 블록의 밝은 값이라 흰 종이다
- AC-17102.7: Given 앱 소스 전체(시험 파일 `*.test.*` 빼고), When AST로 읽으면, Then JSX `data-paper` 속성이 있는 파일은 모두 `PAPER_ROOTS`에 있고, `<`가 든 마크업 글(문자열 · 템플릿 글) 안에는 `data-paper`를 쓰는 곳이 없다(받은 파일도 어두운 모양, AC-17102.6). 속성 이름만 든 글(`'data-paper'`, 예: `darkRules.ts`)은 이 검사의 대상이 아니다
- AC-17102.8: Given 수납일지 화면의 그날 장부 묶음(합계 카드 · 환자 장부 · 원장님별 · 미수 입금 · 지출)과 다른 PC 수납일지 합계 · 지출(사용자가 2026-12-20 미리 보기를 보고 "이것도 테마 맞춰줄수있나"), When 그리면, Then 밝은 울타리 밖에서 어두운 앱 모양으로 그려진다 — `SunapScreen.tsx` · `RemoteView.tsx`에 `data-paper`가 없고, `PAPER_ROOTS` · `PAPER_PARTS`에 `src/components/sunap/` 파일이 없으며, 장부의 켜짐 단추는 `ds.tone.on`, 장부 위 작은 판 가림막은 `ds.tone.scrimSoft`, 체크 표시 글자색은 밝은 채움 칸 위 `text-surface`다. 칸 · 글 · 단추 · 기능은 그대로다
- AC-17102.9: Given 업무일지 화면의 양식 아래 비트 칸 설명 줄과 현금 시재 칸(사용자가 2026-12-20 미리 보기를 보고 "업무일지 양식밑에 시재도"), When 그리면, Then 밝은 울타리는 양식 칸(`sheetArea`) 하나에만 있고 비트 칸 설명 줄 · 현금 시재 칸은 그 밖 어두운 앱 모양이며, `PAPER_PARTS`에 `src/components/worklog/CashFloatBox.tsx`가 없다. 양식 · 칸 · 글 · 단추 · 기능은 그대로다
- AC-17102.10: Given 통계 › 보고 탭의 보고 미리 보기(`stats/board/report/Preview.tsx`, 사용자가 2026-12-20 실제 화면을 보고 "보고 테마 맞추고"), When 그리면, Then 밝은 울타리 밖 어두운 앱 모양이고 `PAPER_ROOTS`에 그 파일이 없다. 카드 · 글 · 단추 · 기능은 그대로이고, [PDF로 받기](인쇄)는 인쇄 블록의 밝은 값이라 흰 종이다

### REQ-17103: 허용하는 장식과 규칙 문서
- AC-17103.1: Given `globals.css`, When 읽으면, Then `gradient(`은 정한 선택자(`[data-loadbar]` · `[data-qband]` · `[data-login-glow]` · `[data-drift]`) 안에만, `backdrop-filter` · `blur(`는 `[data-app-header]::before` 안에만 있고, 그 안 색은 `var(토큰)`뿐이다. 16진수 · `rgb(` · `color-mix(`는 토큰 블록(`:root` · `[data-paper]` · 인쇄 `:root` · `[data-cal-root]`) 밖에 없다
- AC-17103.2: Given `globals.css`, When 읽으면, Then 그림자 값을 가진 선언은 토큰 `--elev-float` · `--st-card-shadow` · `--elev-glow`(와 그 밝은 값)뿐이고, 정한 선택자(`[data-loadbar]` · `[data-tab-runner]`)의 `box-shadow`는 `var(--elev-glow)`만 쓴다
- AC-17103.3: Given 앱 화면 규칙 시험(`ruleBreaks`), When 클래스를 넣으면, Then 모서리는 `rounded-control` · `rounded-float` · `rounded-card` · `rounded-none`(+ 지금 통계 예외), 그림자는 `shadow-float` · `shadow-glow`(+ 지금 통계 예외)만 통과하고, `bg-linear-*` · `bg-radial-*` · `bg-conic-*` · `from-*` · `via-*` · `to-*` · `backdrop-*` · `blur-*`는 지금처럼 잡는다(장식은 class가 아니라 globals.css의 정한 선택자로만 단다)
- AC-17103.4: Given `docs/ADR.md`, When 읽으면, Then ADR-093이 있고 어두운 앱 하나 · 밝은 울타리 · 허용 장식 여섯 · 허용 움직임 이름 · 대비 4.5:1 · 옛 규칙(ADR-019 단일 토큰 블록, UI_GUIDE 원칙 1 · '하지 마라'의 제목 반쪽 색칠 · 숫자 순환)을 어떻게 이기는지 적혀 있다
- AC-17103.5: Given `docs/UI_GUIDE.md`, When 읽으면, Then 원칙 1이 "앱은 어두운 화면 하나, 기존 양식 · 종이 · 인쇄는 밝은 울타리(`data-paper`) 안에서 지금 모양 그대로"로 바뀌고, '하지 마라' 표 · 토큰 · 대비 · 앱 틀 · 움직임 절이 ADR-093과 같은 말을 한다(옛 줄은 지우지 않고 ADR-093이 이긴다고 적는다)
- AC-17103.6: Given 프로젝트 `CLAUDE.md`, When 읽으면, Then 기술 스택의 스타일링 줄이 하나이고 "토큰은 `src/app/globals.css` — `:root`(어두운 값)와 밝은 울타리 `[data-paper]` · 인쇄 블록(ADR-019 · ADR-093)"과 Pretendard를 담는다(precheck AC-034.5 시험이 이 새 글을 본다)

### REQ-17104: 정한 움직임만, 움직임 줄이기면 모두 꺼짐
- AC-17104.1: Given `globals.css`, When 읽으면, Then `@keyframes` 이름은 지금 여섯(`bit-read-bar` · `bit-read-spin` · `st-donut` · `st-rise` · `st-in` · `ln-pulse`)에 `ui-rise` · `ui-draw` · `ui-reveal` · `ui-drift` · `ui-breathe` · `ui-leave` 여섯을 더한 열둘뿐이다
- AC-17104.2: Given `globals.css`, When 읽으면, Then 새 이름을 쓰는 `animation` 선언과 `[data-tab-runner]`의 `transition`은 모두 `@media (prefers-reduced-motion: no-preference)` 블록 안에만 있고, 지금 모션 줄이기 전역 규칙은 그대로다
- AC-17104.3: Given `globals.css`, When 읽으면, Then 등장(`[data-rise]`)은 `ui-rise` 590ms이고 `data-rise="0"`~`"5"`가 0 · 60 · 120 · 180 · 240 · 300ms 늦게 시작하며, 선 긋기(`[data-draw]`)는 `ui-draw` 680ms `backwards` 한 번이고 `stroke-dasharray`는 `ui-draw` keyframes 안에만 있어(끝나면 대시가 남지 않음), 탭 밑줄(`[data-tab-runner]`)은 `transform` · `width` 250ms, 로그인 나가기(`[data-login-root][data-leaving]`)는 `ui-leave` 380ms `forwards`다
- AC-17104.4: Given 실제 Tailwind와 globals.css를 같이 돌린 CSS, When 움직임 줄이기 미디어를 켜고 읽으면, Then 새 선택자의 움직임 선언이 하나도 살아 있지 않다

### REQ-17105: 글자 대비 4.5:1
- AC-17105.1: Given `:root` 어두운 토큰 값, When 대비를 셈하면, Then 글자 토큰(`--ink` · `--ink-2` · `--muted` · `--accent` · `--accent-strong` · `--positive` · `--negative` · `--warning` · `--st-ink` · `--st-ink-2` · `--st-muted` · `--st-warn-ink` · `--st-f90` · `--st-ret` · `--st-ref` · `--st-up` · `--cat-1~5` · `--st-doc-1~12` · `--q-ink` · `--q-mark` · `--q-link`)은 `--canvas` · `--surface` · `--raised` 위에서 모두 4.5:1 이상이다
- AC-17105.2: Given 같은 값, When 셈하면, Then 짝 바탕 위 글자(`design.md` '대비 짝' 표: 칩 넷 · `--on-action`/`--action`·`--action-hover` · `--cal-<색>-on`·`--muted`/`--cal-<색>-soft` · `--leave-<종류>`/`--leave-<종류>-soft` · `--q-ink`·`--q-link`/`--q-bg`·`--q-bg-2` · 열지도 `--st-muted`/`--st-h0` · `--st-ink`/`--st-h1~3` · `--st-warn-ink`/`--st-ref-2`)도 모두 4.5:1 이상이다
- AC-17105.3: Given 뒤집힘 규칙의 밝은 채움 목록(`BRIGHT_FILLS`), When 목록의 색마다 `--surface` 글자와 셈하면, Then 모두 4.5:1 이상이다(4.5 미만인 색은 목록에 넣지 않는다 — 진한 구글 색 `--cal-*` · `--action`은 목록 밖)
- AC-17105.4: Given `[data-paper]` 밝은 값, When 셈하면, Then `--ink` · `--ink-2` · `--muted` · `--accent`가 `--canvas` · `--surface` 위에서 4.5:1 이상이다(지금 모양이 지금처럼 읽힌다)
- AC-17105.5: Given 대비 시험, When `color-mix(in srgb, …)` 값을 만나면, Then 섞은 뒤 색으로 셈하고, 셈 함수 자체가 알려진 짝(흰/검정 21:1 등)을 맞게 낸다

### REQ-17106: 공통 모양(ds) 어두운 판
- AC-17106.1: Given `ds.button`, When 읽으면, Then 기본 단추(`primary` · `primarySmall` · `primaryLarge`)는 `bg-action text-on-action`이고 올리면 `bg-action-hover`와 `shadow-glow`, 보조 · 위험 · 구글 · 보조 큰 단추는 바탕 `bg-raised`에 올리면 테두리 `border-accent-rim`이며, 새 키 `dangerSolid`(크기는 `primary`, `border-transparent bg-negative text-surface`)가 있다. 크기 · 글자 · 누름 1px · 기다림 모양은 그대로다
- AC-17106.2: Given `ds.focusRing`, When 읽으면, Then 지금 2px accent 바깥선에 `focus-visible:shadow-glow`를 더한 글이다
- AC-17106.3: Given `ds.panel` · `ds.layer` · `ds.table.row` · `ds.segment` · `ds.chip`, When 읽으면, Then 패널은 `rounded-card`, 층은 `rounded-float`(값 12px)이고, 표 줄 · 고르기 끈 올림 바탕은 `bg-raised`, 고른 칸은 `bg-accent-soft text-accent-strong` 그대로이며 칩 다섯의 짝 색은 그대로다
- AC-17106.4: Given `ui` 세 키(대시보드 빈 자리), When 읽으면, Then 값은 지금 글 그대로이고 `rounded-card`는 `--r-card`(11px)를 가리킨다
- AC-17106.5: Given `ds.tone`, When 읽으면, Then 어두운 데서 옛 `bg-ink`를 갈음하는 모양 여섯이 '어두운 갈음 표' 그대로 있다(가림막 · 옅은 가림막 · 떠 있는 작은 칸 · 켜짐 · 글자 표지 · 표시 선)
- AC-17106.6: Given 앱 소스의 `ds.<키>.replace(앞, 뒤)` 부르기 전부, When 지금 ds 값과 견주면, Then `앞` 글이 그 ds 값 안에 늘 있다(바꾸기가 소리 없이 아무 일도 안 하는 곳이 없다). 예약 확인 [지우기]는 `replace`가 아니라 `ds.button.dangerSolid`를 쓴다

### REQ-17107: 앱 틀 — 위쪽 띠 · 탭 줄 · 더보기 · 불러오기 줄 · 병원 로고
- AC-17107.1: Given `AppShell`, When 그리면, Then 뿌리와 `main`은 `bg-canvas`이고(`bg-surface` 없음), 위쪽 띠 묶음(sticky 묶음, 자식은 지금처럼 띠와 탭 줄 둘)은 `data-app-header` 표시를 가지며 흐림은 그 묶음 자신이 아니라 `::before`에 있다. 1280 폭 class와 탭 줄 자리(tab-steady AC-17001.1~.3)는 그대로다
- AC-17107.2: Given 탭 줄, When 그리면, Then 탭 글자는 `text-muted`, 지금 탭은 `text-accent font-semibold`이고, 탭 줄 nav의 맨 끝 자식으로 `aria-hidden` 밑줄 하나(`data-tab-runner`, 높이 2px · `bg-accent`)가 옛 `after:` 밑줄이 그려지던 자리(누른 탭 또는 지금 탭, 더보기 안 탭이면 [더보기] 단추) 아래에 그 폭으로 놓이고, 그런 자리가 없으면(`/admin` 등) 숨는다. 탭 링크끼리의 차례 · 이웃(`nextElementSibling`) · 묶음 · 이름 · 링크는 그대로다
- AC-17107.3: Given 탭 줄, When 다른 탭으로 옮기면, Then 밑줄의 `transform` · `width` 인라인 값이 새 자리로 바뀌고(미끄러짐은 globals.css가 250ms), 처음 그릴 때와 창 크기가 바뀔 때는 `data-still`이 붙어 미끄러지지 않고 그 자리에 바로 선다
- AC-17107.4: Given 누른 뒤 경로가 아직 그대로, When 보면, Then 불러오기 줄은 지금처럼 `TabBar` 안에서 그려지되 `aria-hidden` · `data-loadbar`이고 창 맨 위(`fixed inset-x-0 top-0`) 높이 3px이다. 700ms 감속 80% 차오름 · 경로가 바뀌면 사라짐은 지금 그대로다
- AC-17107.5: Given 더보기 판, When 열면, Then 판은 `ds.layer` 모양이고 지금 화면 항목은 `border-accent-rim bg-accent-soft text-accent`다. 항목 · 차례 · 키보드 동작은 그대로다
- AC-17107.6: Given 올린 병원 로고(흰 바탕을 지운 짙은 로고 · 가로로 긴 로고 포함), When 위쪽 띠에 그리면, Then 로고 `img`는 `data-paper` 밝은 판(`rounded-control px-1.5 py-1`, 울타리 흰 바탕) 안에 있어 보이고, 로고가 없거나 다 지워진 로고면 지금처럼 병원 이름 글자다. 이름 글 · 말줄임 · 크기는 그대로다

### REQ-17108: 공통 조각 — 머리말 · Q 띠 · 세는 숫자
- AC-17108.1: Given `PageHeadline`(eyebrow, 머리말 글, size, aside), When 그리면, Then 뿌리는 `data-rise="0"`이고, eyebrow가 있으면 `text-body font-semibold text-accent` 줄(앞에 22×2px 선)로, 머리말은 `h1`(hero = `text-display`, page = `text-display-m`, `font-semibold text-ink`)로, aside는 오른쪽 끝에 그린다. eyebrow가 없거나 머리말 글과 같으면 eyebrow 줄을 그리지 않는다
- AC-17108.2: Given `Accent`, When 그리면, Then `span`이 `text-accent whitespace-nowrap tabular-nums`이다
- AC-17108.3: Given `QBand`(질문, 본문, 칩, 동작, role), When 그리면, Then 뿌리는 `data-qband`이고 `aria-hidden` 글자 "Q"(`text-q-mark`), 질문(`strong`, `text-ink`), 칩(있을 때), 본문(`text-q-ink`), 동작(있을 때, 오른쪽 끝 `text-q-link`)을 이 차례로 그리며, 읽기 프로그램은 질문 → 본문을 읽는다
- AC-17108.4: Given `CountUp`(값, 글 만들기 — 기본은 앱의 `formatCount` 천 단위 쉼표), When 움직임 줄이기가 켜졌으면, Then 처음부터 마지막 값을 그린다. 꺼졌으면 0(또는 바로 전 값)에서 700ms 안에 마지막 값까지 올라가 정확히 마지막 값에서 멈추고, 값이 바뀌면 거기서 다시 센다
- AC-17108.5: Given `CountUp`, When 그리면, Then 눈에 보이는 숫자는 `aria-hidden`이고 같은 자리에 `sr-only` 마지막 값 글이 늘 있다(읽기 프로그램은 세는 중간 숫자를 읽지 않는다)

### REQ-17109: 통계 · 차트 어두운 고침
- AC-17109.1: Given 꺾은선 차트(`RateLineChart`) · 작은 선(`Sparkline`) · 통계 보드 선 차트, When 그리면, Then 실선 주 선(`path` 또는 `polyline`)만 `pathLength="1"`과 `data-draw` 표시를 가지고, `strokeDasharray` · `data-partial`이 있는 선(덜 끝난 구간 점선 등)과 굵기 고정 선(`vectorEffect="non-scaling-stroke"`, 예: `RateLineChart` · 보드 `SparkChart` — 늘려 맞춘 그림에서는 `pathLength` 대시 길이가 화면 길이와 어긋나 긋는 동안 토막 점선처럼 보인다)에는 없고, 그 선은 처음부터 다 보인다. 선 요소의 종류와 좌표(`points` · `d`)는 지금 그대로다
- AC-17109.2: Given 원장님별 막대 · 열지도(`DoctorBars`의 `HEAT_TONE` · `CAT_FILL`), When 읽으면, Then 칸마다 글자 토큰과 바탕 토큰 짝이 '대비 짝' 표나 밝은 채움 목록에 있고(어두운 값 4.5:1 이상), `text-surface`는 밝은 바탕(`st-h4` · `st-h5`)에만 쓴다
- AC-17109.3: Given `src/components/charts/` · `src/components/stats/board/viz/` 소스, When 뒤집힘 규칙(AC-17118.1)을 돌리면, Then 걸리는 것이 없다. 차트 폴더 규칙 시험은 `data-draw` 표시를 `path` · `polyline`에서만 허용하고 그 밖의 움직임 class · 타이머 금지는 그대로다

### REQ-17110: 예약 · 일정 · 휴가 색 — 어두운 옅은 칸 + 색 테두리
- AC-17110.1: Given `CAL_TONES`, When 읽으면, Then 색마다 `fill`(`bg-cal-<색>-soft`) · `on`(`text-cal-<색>-on`) · `edge`(`border-cal-<색>`) · `dot`(`bg-cal-<색>`) 넷을 통째 class 이름으로 가진다
- AC-17110.2: Given 예약 칸(`ApptBlock` · 종일 칸 · 휴대폰 주 목록) · 휴가 색 칸(`LeaveEditor` · `GcalOffResult`), When 그리면, Then 칸 바탕은 옅은 색(`fill` 또는 `var(--cal-<색>-soft)`), 글자는 `on`, 왼쪽 3px 테두리는 진한 색이다. 글자 없는 색 표시(색판 고르기 · 시행자 · 종류 점)만 진한 `dot`이다
- AC-17110.3: Given 내 일정 `colorVars`, When 부르면, Then `{ background: var(--cal-<색>-soft), color: var(--cal-<색>-on), borderLeftColor: var(--cal-<색>) }`를 돌려준다
- AC-17110.4: Given TASK-6 폴더(예약 · 내 일정 · 구글 캘린더 설정 · 직원 휴가)의 인라인 `style`, When 읽으면, Then 소스에 적은 색 글자는 `var(--토큰)`뿐이고(구글 · 병원 · 사용자가 준 색 값은 자료로 그대로 지나감), 한 요소가 `var(--cal-<색>)` 바탕과 `var(--cal-<색>-on)` 글자를 함께 쓰지 않으며, 진한 `var(--cal-<색>)`를 글자색으로 쓰지 않는다(직원 휴가 달력의 구글 휴가 칩은 글자 `text-ink` + 색 점)
- AC-17110.5: Given 병원 기본 색을 인라인 `--cal-default`로 덮는 뿌리 넷(`CalendarScreen` · `GcalSettingsScreen` · `StaffKinds` · `GcalOffResult`), When 그리면, Then 같은 요소에 `data-cal-root`가 있어 `--cal-default-soft`가 그 병원 색으로 셈해진다

### REQ-17111: 랜딩(`/`) 깨지는 곳만 고침
- AC-17111.1: Given 랜딩 CSS 모듈, When 읽으면, Then 기본 단추는 `var(--action)` 바탕 · `var(--on-action)` 글자 · 올리면 `var(--action-hover)`이고, 바탕 `var(--ink)` + 글자 `var(--surface)` 짝(어두운 데서 흰 덩이가 되는 곳)이 없다
- AC-17111.2: Given 랜딩 규칙 시험(AC-212.x · AC-420.x), When 돌리면, Then 새 토큰 넷(`--action` · `--action-hover` · `--on-action` · `--raised`)을 쓰는 것만 더 통과하고 나머지 규칙(장식 없음 · 전환 허용 목록 · 클라이언트 코드 없음)은 그대로다

### REQ-17112: 대시보드 머리말 · Q 띠
- AC-17112.1: Given 대시보드에 그날 숫자가 있음, When 그리면, Then `PageHeadline`(hero) eyebrow "대시보드", 머리말 "오늘 환자는 N명이에요."(고른 날이 오늘) 또는 "M월 D일 환자는 N명이에요."(지난 날)이고 "N명"은 `Accent` + `CountUp`이다. N은 그날 첫 숫자 칸('오늘 환자 수' · '환자 수')과 같은 값이다. 원장님 보고 문장은 지금처럼 `h1`이 아닌 한 단락이다
- AC-17112.2: Given 같은 화면, When 그리면, Then 지금 머리 줄의 상태 칩 · 읽은 시각 · [저장된 숫자 새로고침] · [비트에서 다시 읽기] · [비트 PC 연결 안내]가 모두 그대로 있고(aside), 누르면 지금과 같은 일을 한다
- AC-17112.3: Given 그날 숫자가 없음(연결 전 · 읽는 중 · 실패 · 자료 없음), When 그리면, Then 머리말은 지금 글 그대로다("대시보드" 또는 읽는 중 글)
- AC-17112.4: Given 사람이 봐야 할 점검 규칙 알림, When 그리면, Then 노랑 띠 대신 `QBand` 질문 "어떤 점검 규칙이 바뀌었나요?", 칩 "직접 확인 필요"(`ds.chip.warning` + 경고 아이콘), 본문 `humanBandText` 그대로, 동작 [글 보기](지금 주소 그대로)이고 `role="status"`다. 파랑 '점검 규칙이 바뀌었어요' 띠는 지금 글 · 링크 그대로 어두운 모양만 받는다
- AC-17112.5: Given 대시보드 숫자 화면, When 그리면, Then 머리말 다음 큰 칸들이 차례로 `data-rise="1"`~`"5"`를 가진다(다섯을 넘으면 `"5"`)

### REQ-17113: 통계 머리말
- AC-17113.1: Given 통계에 고른 기간 칸이 있음, When 그리면, Then `PageHeadline`(hero) eyebrow "통계　·　{기간 이름}"(기간 고르기에 지금 보이는 이름), 머리말 "내원은 총 N건이에요."이고 "N건"은 `Accent` + `CountUp`이다
- AC-17113.2: Given 통계 숫자, When N을 셈하면, Then N은 `stats/view.ts`의 순수 함수 `periodVisits(input)`가 고른 기간의 칸 전부(`cellsIn(slotsOf(input, range.current))`)의 `patients`를 더한 값이다. 끝나지 않은 날(오늘처럼 아직 읽는 중인 partial 칸)도 그때까지 읽은 수만큼 넣는다(신환 · 재진 요약 칸과 같은 셈). 평균 요약 칸('하루 평균 내원' 등) 값이 아니며, 시험은 날이 둘 이상인 기간에서 N이 평균 칸 값과 다르고 날 칸의 합과 같음을 본다
- AC-17113.3: Given 칸이 하나도 없음(불러오기 전 · 자료 없는 기간) 또는 `periodVisits`가 `null`, When 그리면, Then 머리말은 지금 글 "통계"이고 eyebrow가 없다
- AC-17113.4: Given 통계 화면, When 그리면, Then 기간 줄 · 불러오기 줄 · [이 기간 불러오기] · 카드 차례(first90 AC-4411.1)는 그대로다

### REQ-17114: 예약 · 내 일정 머리말
- AC-17114.1: Given 예약 화면, When 그리면, Then `PageHeadline`(hero) eyebrow "예약　·　{일|주|월} 보기"(지금 보기), 머리말은 지금 글 그대로("YYYY년 " + 기간 글)이고 기간 글이 `Accent`다. [이전] · [다음] · [오늘] · 보기 고르기 · 그 밖 도구는 그대로 aside에 있다
- AC-17114.2: Given 내 일정 화면, When 그리면, Then `PageHeadline`(page) eyebrow "내 일정　·　{일|주|월} 보기", 머리말은 지금 기간 글 그대로이고 도구는 그대로다
- AC-17114.3: Given 구글 캘린더 설정 화면, When 그리면, Then 머리말은 `PageHeadline`(page)이고 글은 지금 그대로다

### REQ-17115: 청구 머리말
- AC-17115.1: Given 청구 흐름, When 날짜 고르기 · 점검 결과 · 비트에 입력 · 입력 결과 단계를 그리면, Then `PageHeadline`(hero) eyebrow "청구", 머리말은 그 단계 이름이다. 단계를 아직 모르는 때(결정 중 · 연결 확인 중 · 건수만 보기)는 옛 글 "청구" 그대로다. 단계 줄 · 청구 안 메뉴 · 메모 파일 줄 · 그 밖 도구는 그대로다
- AC-17115.2: Given 메모 확인 단계에 메모 보기(`MemoScreenView`)가 왔음, When 불러온 기간의 메모 표(`view.table`)에 메모가 필요한 줄(`hasMemo`가 참이고 `isBlankMemo(text)`가 거짓 — 입력 대상 셈 `lib/precheck/inputTargets.ts`의 `hasText`와 같은 규칙) 가운데 완료되지 않은 줄(`done`이 아님)이 N개(N ≥ 1)면, Then 머리말은 "확인할 메모가 N건 남았어요."이고 "N건"은 `Accent`다. N은 날짜 · 코드 칩 고르기와 상관없이 표 전체에서 세고, 메모 없는 진료(`hasMemo` 거짓 · 빈 글)는 N에 넣지 않는다
- AC-17115.3: Given 메모 확인 단계, When 메모 보기가 왔고 `targets.problem`이 없고 메모가 필요한 줄이 1개 이상이고 그 줄이 모두 완료이며(완료 안 된 줄이 메모 없는 진료뿐이어도 됨) `targets.left`의 `mark` · `manual` · `diff` · `unread` · `held` 묶음에 줄이 없으면, Then 머리말은 "모든 메모를 확인했어요."(`text-positive`, 앞에 체크 아이콘)다
- AC-17115.4: Given 메모 확인 단계, When 메모 보기가 아직 없거나(준비 중 · 실패) N이 0인데 AC-17115.3 조건 하나라도 어긋나면(problem 있음 · 메모가 필요한 줄 0 · 남은 묶음 있음), Then 머리말은 단계 이름 "메모 확인"이다(시험은 경우마다 하나: 준비 중 · N건 · 메모 없는 진료는 N에 안 듦 · 모두 확인 · 메모 없는 진료만 남음(`hasMemo` 거짓 · 빈 글) → 모두 확인 · problem · 메모가 필요한 줄 0 · 남은 묶음 다섯 종류)
- AC-17115.6: Given 메모 확인 단계, When `MemoPanel`이 머리말을 위로 알리면(`onHeadline`), Then 올라가는 값은 `memoHeadline` 결과(`kind`와 숫자 `count`)뿐이고 메모 보기(`MemoScreenView` — 환자 이름 · 차트번호 · 메모 글)는 `MemoPanel` 밖으로 올리지 않는다(시험: 알림 값의 열쇠가 `kind` · `count`뿐)
- AC-17115.5: Given 청구 안 다른 화면(실사 대비 · SAM점검 · 설정 · 이 PC에서 열 수 없음), When 그리면, Then 머리말은 `PageHeadline`(page)이고 글은 지금 그대로다

### REQ-17116: 로그인 화면
- AC-17116.1: Given PC 로그인 화면, When 그리면, Then eyebrow "의원 운영 한눈에 보기", 머리말 두 줄 "오늘의 마감과" · "내일의 예약까지."(뒤 줄 "예약까지."가 `Accent`)이고 줄마다 가림 칸(`data-reveal`) 안에 있으며 `h1`의 읽는 이름은 "오늘의 마감과 내일의 예약까지."다. 설명 두 줄 · 단추 글 · 승인 안내 · 체험 안내는 지금 글 그대로다
- AC-17116.2: Given 로그인 화면, When 그리면, Then 개인정보 칸은 `QBand` 질문 "환자 정보는 안전한가요?"(새 글)과 방패 아이콘이고, 본문은 지금 두 줄 글자 그대로다("환자 개인정보는 병원 PC 밖으로 나가지 않아요" · "환자 파일은 이 브라우저 안에서만 읽고, 서버에는 집계 숫자만 저장해요."). 이 명세는 저장에 관한 새 말을 더하지 않는다
- AC-17116.3: Given 로그인 화면, When 그리면, Then 바탕 빛(`data-login-glow`)과 입자(`data-drift`)는 `aria-hidden` 꾸밈이고, 숫자 슬라이드쇼("숫자로 보는 우리 의원" 칸)는 지금 내용 · 움직임 규칙 그대로이며 카드들이 `data-rise`로 차례로 나온다
- AC-17116.4: Given [로그인 없이 체험해 보기], When 누르면, Then 체험 쿠키는 바로 쓰고 로그인 화면 뿌리(`data-login-root`)에 `data-leaving`이 붙고 400ms 뒤 `/dashboard`로 간다. 움직임 줄이기면 기다리지 않고 바로 간다. 기다리는 동안 두 번 눌러도 한 번만 간다
- AC-17116.5: Given [구글로 시작하기], When 누르면, Then 구글 로그인은 기다림 없이 바로 시작하고 `data-leaving`이 붙는다. 시작이 실패하면 `data-leaving`이 빠지고 지금 오류 카드가 그대로 보인다
- AC-17116.6: Given 나가는 중이던 로그인 화면, When 뒤로 가기로 돌아와 `pageshow`(`persisted`)가 오면, Then `data-leaving`이 빠져 화면이 다시 보이고 체험 단추의 한 번만 막기와 구글 단추 기다림이 풀린다(지금 `pageshow` 풀기와 같은 자리)
- AC-17116.7: Given 앱 안 브라우저 · 좁은 창, When 그리면, Then 지금 안내 · 단추 · 글(`lg:hidden` 쪽 포함)은 그대로이고 새 폰 모양은 없다. 로그인 콜백 주소 · 열린 리디렉트 막기는 바뀌지 않는다

### REQ-17117: 다른 탭 머리말 모양
- AC-17117.1: Given `design.md` '머리말 바꾸는 화면' 목록의 화면(직원 탭 `app/(app)/staff/layout.tsx` 포함), When 그리면, Then 눈에 보이는 탭 머리말 `h1`은 `PageHeadline`(page)로 그려지고 글은 지금 그대로이며 eyebrow는 그 탭 이름(같으면 그리지 않음)이다. 이미 h1 위에 아이콘 + 글 줄이 있는 관리자 화면 셋(가입 승인 `AdminApplications` · 의원 비교 `ComparePage` · `compare/stats/Picks`의 "관리자")은 그 줄이 eyebrow로 들어가(아이콘 · 글 그대로) 탭 이름 eyebrow를 더하지 않는다
- AC-17117.2: Given 눈에 보이는 `h1`이 없거나 `sr-only`인 화면(업무일지 · 수납일지 · 시트 수납일지 · 카톡알림 · 리비짓)과 글 내용 제목(공지 글 · 고시 글 · 보고서 종이 제목), When 그리면, Then 머리말을 새로 만들거나 바꾸지 않는다

### REQ-17118: 어두운 데서 뒤집히는 색이 없음
- AC-17118.1: Given 뒤집힘 규칙(`darkBreaks`), When 소스를 넣으면, Then 아래를 잡는다 — `bg-ink`와 `bg-ink/<n>`(앞말 포함, `bg-ink-2`는 아님), 밝은 채움(`BRIGHT_FILLS`) 없이 쓴 `text-surface`, 밝은 채움과 함께 쓴 `text-ink` · `text-ink-2` · `text-st-ink`, 글자 class와 함께 쓴 진한 `bg-cal-<색>`. `fill-surface` · `stroke-surface` · `border-surface`(오려 낸 모양) · `ds.checkboxMark`는 통과한다. 건너뛰는 것은 `data-paper` 속성을 가진 JSX 요소 아래의 JSX와, 부르는 쪽이 넘긴 건너뛸 파일 목록(`classTextsOf`의 `skipFiles`, 기본 빈 목록 — Phase 3 · 4 훑기는 `PAPER_PARTS`를 넘김)뿐이다
- AC-17118.2: Given 앱 화면 소스, When 폴더 묶음마다 뒤집힘 규칙을 돌리면, Then 걸리는 것이 없다(Phase 2 · 3은 각 TASK가 맡은 폴더만, Phase 4는 앱 전체)
- AC-17118.3: Given 앱 화면 소스 전체(Phase 4), When 인라인 `style`의 색을 보면, Then 소스에 적은 색 글자는 `var(--토큰)`뿐이고 `color-mix(` · `rgb(` · 16진수가 없다. 구글 · 병원 · 사용자가 준 색 값은 자료로 지나간다(서식 글씨 색 · 병원 로고 색 · 구글 캘린더 색). 환자 예정 칸 `NextDays`의 인라인 섞은 색은 단계 class(`bg-accent/<n>`)로 옮긴다
- AC-17118.4: Given 옛 `bg-ink` 자리(가림막 · 떠 있는 작은 칸 · 켜짐 · 글자 표지 · 표시 선), When 그리면, Then 각 자리는 `ds.tone`의 그 종류 모양을 쓴다('어두운 갈음 표')

### REQ-17119: 기능 · 글 · 울타리는 그대로
- AC-17119.1: Given 이 명세 전의 화면 시험, When 전체 시험을 돌리면, Then 바뀐 단언은 class 글을 박은 줄과 '새 글' 표의 글을 박은 줄뿐이고, 나머지 단언(보이는 글 · 단추 · 링크 · 이동 · 저장 · 개인정보 울타리)은 그대로 통과한다
- AC-17119.2: Given 탭 줄 · 더보기 · 경로 권한, When 그리면, Then 탭 차례 · 묶음 · 이름 · 숨김 규칙(tab-tidy · tab-steady · noTabLost 시험)은 그대로 통과한다
- AC-17119.3: Given 환자 자료 구역과 환자 줄 화면 폴더(`eslint.config.mjs`가 정한 곳 전부, 겹친 `**/rows/**` 포함), When 이 명세의 고침을 보면, Then 그 파일들에는 class · 인라인 style 색 · `data-*` 표시(그 class · 색 값을 고르는 식 포함)만 바뀌고 import · 네트워크 · 저장소 · console이 더해지지 않으며, `npm run lint`와 `src/guardrails.test.ts`가 그대로 통과한다

## 이 명세가 바꾸는 옛 기준
- 흰 바탕 하나 · 장식 금지 · 움직임 금지 · 토큰 블록 하나 · 머리 `h1` 글 같은 옛 기준은 이 명세(ADR-093)가 이긴다. 목록은 `design.md` '바뀌는 옛 기준' 표에 있다

## 범위 밖
- 새 폰 모양 · 밝은 판(밝은/어두운 고르기 단추) · 탭마다 다른 색(`?p=2`) · 다른 색감(`?p=3..10`)
- 밝은 울타리 안 양식의 모양 · 글 · 크기(지금 그대로)
- 로그인 개인정보 글의 뜻 바꾸기(지금 글 그대로 둔다)
- 시안 B의 예시 숫자 · 예시 카드 · 시안에만 있는 기능(타자 효과 · 추적광 · 예약 낙하 · 완료 빛 · 카드 확대 · 시안 고르기 단추)
- 카카오 지도 · 구글 시트 · 구글 캘린더 같은 바깥 화면 안쪽 모양
- 도우미(C#) · 확장 · DB · 운영 SQL(없음) · CSP · 로그인 · 체험판 막는 규칙
