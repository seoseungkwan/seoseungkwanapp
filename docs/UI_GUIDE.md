# UI 디자인 가이드

> **기준(2026-11-01 총괄 승인, ui-90)**: 목표는 **화면마다 90점**(10기준 × 10점, 평균이 아니라 화면 하나하나). 시안 `docs/mockups/ui-90/entry/`(들어오는 화면: 랜딩·로그인·가입·대기·거절·404)·`docs/mockups/ui-90/app/`(로그인 뒤 화면: 앱 틀·대시보드·준비 중·청구·설정·가입 승인·오류), 명세 `specs/ui-90/`. 문구는 시안 소스의 글자 그대로다(`specs/ui-90/design.md` '기준 시안과 문구 원천'). 이 줄이 아래 옛 기준보다 먼저이고, 시안과 명세가 다르면 명세가 이긴다(`specs/ui-90/design.md` '시안과 다른 점').
> **ui-90이 대체하는 옛 기준**(옛 명세 파일은 고치지 않는다, 목록은 `specs/ui-90/requirements.md` '배경 / 목표'): tab-frame AC-303.5(폰 메뉴 단추 없음) · AC-303.6·AC-306.6·AC-307.8(`data-page-surface`가 있을 때만 흰 바탕) · AC-305.1·305.2·305.5(준비 중 패널·꾸밈 선·420px·h1 = 기능 이름) · AC-306.2(h1 "…채워집니다") · AC-311.x 가운데 연결 전 빈 그래프 틀 · AC-313.4 가운데 랜딩 규칙 시험 "고치지 않음" · AC-316.1(연결 전 '지금 바로 쓸 수 있어요' 줄) · AC-316.3·316.4 가운데 청구 "사용 가능"과 "준비 중" `faint` / b2b-redesign AC-217.2(오류 화면 = 오류 카드 + 단추 둘) · AC-220.x 가운데 관리자 h1 · AC-216.x 가운데 승인 대기·거절 문구와 신청일 줄 · 랜딩 AC-207~212 가운데 문구·움직임 금지·급여 패널·채팅 칸 · 미리보기 탭 6개(`faint`) / precheck AC-006.5(밖에서 보는 건수 자리) · AC-006.x 가운데 설치·연결 확인의 첫 상태 빨강·[연결 다시 확인]·"앞 단계를 먼저" 되풀이·문구 / auth AC-010.x 자동 로그아웃에 1분 전 안내를 더함. 대시보드 시안 메모 `docs/mockups/dashboard-home/notes.md`는 ui-90이 바꾼 곳에서 ui-90 시안에 진다.
> **이전 기준(2026-10-30 사용자 승인)**: B2B 디자인 개편 시안 `docs/mockups/b2b-redesign/`(게시본 https://claude.ai/artifact/574fyw1mAQmqBw4jWjhr6f, 사용자가 "진행해"로 승인), 명세 `specs/b2b-redesign/`, 결정 ADR-019.
> 움직임 규칙은 2026-10-31 사용자 결정으로 '짧은 반응 허용'(tab-frame)
> 탭·대시보드·준비 중 화면은 tab-frame이 대체한다(`specs/tab-frame/`, 2026-10-31 사용자가 1안 오늘 브리핑을 고름). 기준 시안 `docs/mockups/dashboard-home/`(시안 `index.html` + 모양 값 메모 `notes.md`)
> 랜딩과 앱 화면(로그인·가입 신청·승인 대기·거절·오류·앱 틀·대시보드·관리자)은 이 문서 **한 벌**의 규칙을 같이 쓴다. 값은 `src/app/globals.css`의 `:root` 한 곳에 있다.
> **landing-v2·auth의 모양 값은 기록으로만 남는다**: `specs/landing-v2/`·`docs/mockups/landing-v2/`(ADR-018의 색·글꼴·랜딩 짜임·미리보기), `specs/auth/`·`docs/mockups/auth/`·`docs/mockups/app-redesign/`(높이·색·모서리·굵기), 첫 랜딩 `specs/landing/`·`docs/mockups/landing/`. 동작과 문구는 그대로 유효하다(바뀐 문구는 아래 '문구').
> 예외로 대체된 옛 기준이 있다: 히어로 숫자 순환(옛 landing AC-003.1~AC-004.2), 승인 대기·거절 본문의 [로그아웃](옛 auth AC-005.1·AC-005.3) 등. 전체 목록은 `specs/b2b-redesign/requirements.md` '배경 / 목표'의 "이 명세가 대체하는 옛 기준"이다.
> 시안과 명세가 다르면 명세가 이긴다(`specs/b2b-redesign/design.md` '시안과 다른 점'). 부딪히면 plan.md가 이긴다. 사용자가 따로 줄 UI/UX md 파일(plan.md §12)이 오면 보강한다.

## 원칙
1. 앱은 어두운 화면 하나, 기존 양식 · 종이 · 인쇄는 밝은 울타리(`data-paper`) 안에서 지금 모양 그대로다. 밝은 판 · 다크 모드 고르기 단추는 만들지 않는다 **(사용자, 2026-12-20, `specs/ui-glow`, ADR-093)**
   - 옛 원칙 "밝은 화면만 쓴다. 다크 모드는 만들지 않는다" **(사용자)** — ADR-093이 이긴다(앱 틀 · 탭 · 로그인 · 랜딩은 어두운 값, 양식 · 종이 · 인쇄만 밝은 값)
2. 데이터가 주인공이다. 대시보드와 통계 차트가 중심 그림이고 장식은 없다(Linear의 절제, Stripe 대시보드의 데이터 중심, 토스의 정돈) **(사용자, 2026-10-30)**
3. 상자 대신 선으로 나눈다. 덩어리는 1px 선과 여백으로 나누고, 테두리 상자는 꼭 필요한 곳에 하나만 둔다
4. 색은 중립 회색 + 강조색 파랑 하나다. 상태 색(늘어남·줄어듦·주의)은 글자·기호와 함께만 쓴다. 로고만 예외다
5. 규칙은 한 벌이다. 글자 11단계, 간격 단계, 모서리 두 가지, 그림자 하나만 쓴다. 랜딩과 앱이 같은 토큰을 쓴다
6. 숫자는 고정폭 숫자(`tabular-nums`)라 표·차트에서 자릿수가 맞는다. 보이는 숫자는 반올림하지 않고 버린다(plan.md §5)
7. 숫자를 지어내지 않는다. 예시 숫자는 늘 "예시" 표시와 함께 쓰고, 실제 화면은 자료가 없으면 조용한 빈 상태다
8. 휴대폰과 PC를 모두 맞춘다. 휴대폰은 한 줄 배치와 44px 누름 영역, PC는 12칸이다

## 하지 마라
> ADR-093(`specs/ui-glow`)이 이 표의 몇 줄을 이긴다. 옛 줄은 지우지 않는다. 그라데이션 · 원형 빛 · 유리 효과(흐림) · 빛 그림자는 정한 장식 여섯 `[data-loadbar]` · `[data-qband]` · `[data-login-glow]` · `[data-drift]` · `[data-app-header]`(흐림은 `::before`에만) · `shadow-glow`에서만 이긴다(값은 모두 `var(토큰)`, `globals.css`의 그 선택자 안에만, class로는 여전히 금지). 모서리는 `rounded-card`가 더해진다. 움직임은 아래 '움직임'의 정한 이름에서만 이긴다. '제목 반쪽' 색칠은 머리말의 강조 낱말 하나를 강조색 글자(`text-accent`, 그라데이션 글자는 여전히 금지)로 쓰는 것만, '숫자 순환'은 머리말 숫자 하나가 0에서 마지막 값까지 한 번 세는 것(`CountUp`)만 ADR-093이 이긴다

| 금지 | 이유 |
|------|------|
| 그라데이션(바탕·글자·선), 원형 빛, 격자 바탕, 유리 효과(blur·`backdrop-filter`), `filter` | 장식이다. "AI가 만든 템플릿" 느낌 **(사용자)** |
| 카드 그림자, 떠 있는 카드 | 그림자는 떠 있는 층(계정 메뉴·확인 창·툴팁·[전체 메뉴] 판·건너뛰기 링크)에만 쓴다. 예외는 통계 화면(의원 비교 `src/components/admin/compare/**` · 컨설팅 `src/components/consulting/**` 포함) 카드의 아주 옅은 그림자(`shadow-st-card`) 하나다(아래 '통계 화면(first90)') |
| 상자 안 상자(테두리 상자 안에 또 테두리 상자), 같은 카드 반복 | 같은 상자 반복이 템플릿 티의 첫째 원인이다. 안쪽은 선으로 나눈다 |
| 큰 둥글기(8px 넘는 모서리, 999px 둥근 단추) | 모서리는 4px(조작 요소·패널)와 8px(떠 있는 층)뿐이다. 예외는 대시보드의 비트 읽는 표시 둘(`.bit-read-bar` 2px, `.bit-read-spin` 50%)과 통계 화면(의원 비교 `src/components/admin/compare/**` · 컨설팅 `src/components/consulting/**` 포함 — 카드 14px·작은 칸 8px·스위치와 꼬리표와 바로가기 링크의 둥근 끝, 아래 '통계 화면(first90)')뿐이다(아래 '움직임 › 비트 읽는 표시') |
| 두 번째 글꼴(IBM Plex Sans KR·Space Grotesk 등) | Pretendard 하나만 쓴다 **(사용자, 2026-10-30)** (업무일지 양식 칸은 예외 — 아래 '업무일지 양식') |
| 700 굵기(`font-bold` 등)와 300 이하 굵기 | 글꼴 파일이 400·500·600뿐이라 다른 굵기는 가짜 굵게가 된다 (업무일지 양식 칸은 예외 — 아래 '업무일지 양식'. 급여 명세서 그림도 예외 — ADR-039, `components/staff/pay/PaySlip.tsx` SVG 안의 `SlipPretendard` 700·900만, 아래 '토큰') |
| 지어낸 숫자(예시 표시 없는 숫자), 실제 화면의 예시 숫자 | 믿고 쓰는 데이터 서비스여야 한다. 예시는 랜딩·로그인 미리보기에서만 "예시" 표시와 함께 쓴다 |
| 일러스트·사진·영상, 이모지, 반짝이(✦) 아이콘, "Powered by AI" | 그림 대신 제품 화면을 보여 준다 |
| 장식 애니메이션, 숫자 순환, `animate-*`, `globals.css`의 비트 읽는 표시 둘·통계 화면 셋(`st-donut`·`st-rise`·`st-in`)·로그인 숫자 슬라이드쇼 하나(`ln-pulse`) 밖의 `@keyframes`, '짧은 반응 허용' 밖의 전환 효과 | 움직이는 것은 앱·랜딩·인증 화면 조작 요소의 짧은 반응과 탭 줄의 불러오기 줄, 대시보드의 비트 읽는 표시 둘(`.bit-read-bar`·`.bit-read-spin`), 통계 화면의 정한 움직임(`st-*`, 아래 '통계 화면(first90)'), 로그인 오른쪽 숫자 슬라이드쇼(`ln-*`, 아래 '로그인 숫자 슬라이드쇼')뿐이다(아래 '움직임') |
| 토큰 밖의 색과 값: Tailwind 기본 색(`bg-blue-500`), 대괄호 임의 값(`bg-[#…]`·`p-[10px]`), 화면 소스의 16진수·`rgb(`·`hsl(`·`color-mix(` | 값은 `:root` 한 곳이다. 16진수 색은 `:root`·`LogoMark.tsx`·`GoogleMark.tsx`에만 있다 (업무일지 양식 칸은 예외 — 아래 '업무일지 양식') |
| 제목 반쪽만 색칠, 섹션마다 다른 포인트 색 | 강조색은 하나다 |
| 영문 소제목(SIGN IN·AI ANALYSIS·PRIVACY FIRST 등) | 한국어 페이지다. 대신 넣는 것은 없다 |
| 빨강·초록만으로 좋고 나쁨 가르기 | 화살표와 글자("늘어남"·"줄어듦")를 같이 쓴다 |
| `[서비스 이름]`·`[금액]` 같은 빈칸 글자 | 자연스러운 문구로 바꿨다(아래 '문구') |

## 토큰 (`src/app/globals.css` `:root`)
- ADR-093(`specs/ui-glow`): 토큰 이름은 그대로이고 값만 바뀌었다. layer 밖 `:root`가 어두운 값(`color-scheme: dark`), 밝은 울타리 `[data-paper]`가 이 결정 전 밝은 값을 글자 그대로 다시 적고(`color-scheme: light`), `@media print`의 `:root`가 같은 밝은 값으로 돌아간다. 예약 화면 뿌리 `[data-cal-root]`는 병원 기본 색으로 옅은 바탕 하나만 다시 셈한다. 토큰 블록은 이 넷이고 이름 모음 · 값은 `src/app/theme.test.ts`가 묶는다. 아래 표의 16진수는 밝은 값이다(어두운 값은 `globals.css` `:root`와 `specs/ui-glow/design.md` §1)
- 값은 layer 밖 `:root` 한 곳에 CSS 변수로 둔다(ADR-019). 16진수·`rgb(`·`color-mix(`는 이 블록 밖에 없다(로고·구글 마크 빼고)
- 앱(Tailwind v4)은 `@theme inline`이 이 변수를 `var()`로만 가리킨다. Tailwind 기본 색·모서리·그림자·글자 크기는 `initial`로 지워서 토큰 이름만 클래스가 된다(`text-ink`·`bg-canvas`·`rounded-control`·`shadow-float`·`text-small`). 흰 글자는 `text-surface`
- 랜딩(CSS Modules)은 같은 변수를 `var(--ink)`처럼 바로 쓴다
- 예외(ADR-028): 서식 안내문 그림(`components/forms/Poster.tsx`의 SVG, 테마 색 목록 `lib/forms/themes.ts`, 그림·글꼴 `public/poster/`)은 붙이고 보내는 인쇄물이라 그림 안에서만 테마 강조색·글자색·흰색·그림자와 글꼴 `PosterPretendard` 700·900을 쓴다. 서식 화면의 칸·단추·목록은 이 문서 규칙(토큰·`ds`·400·500·600) 그대로다
- 예외(ADR-039): 급여 명세서 그림(`components/staff/pay/PaySlip.tsx`의 SVG)은 그림 파일·인쇄로 내보내는 종이라 그림 안에서만 글꼴 `SlipPretendard`(서식 안내문과 같은 `public/poster/fonts/` 파일) 700·900을 쓴다. 급여 화면의 칸·단추·표는 이 문서 규칙(토큰·`ds`·400·500·600) 그대로다

### 바탕·선·글자
| 토큰 | 값 | 쓰는 곳 |
|------|------|------|
| `canvas` | `#F7F8FA` | 랜딩 띠(`#ai`·`#privacy`), 로그인 오른쪽, 읽기 전용 칸, 올림(hover) 바탕, 앱 안 브라우저 안내 상자 |
| `surface` | `#FFFFFF` | 앱 본문(바탕 A, 모든 앱 화면), 랜딩 페이지, 위쪽 띠·탭 줄, 인증 화면, 패널, 입력, 떠 있는 층, 주 단추 글자 |
| `line` | `#E5E7EB` | 1px 나눔 선, 패널·층 테두리, 표 줄, 차트 눈금선 |
| `line-strong` | `#D1D5DB` | 보조 단추·입력·체크 상자 테두리, 차트 0 선, 순위 막대의 '그 밖', 단계 연결선 |
| `faint` | `#9CA3AF` | 지난 기간 눈금·범례 표시(`bg-faint`)만. **글자에는 쓰지 않는다**(아래 '대비') |
| `muted` | `#6B7280` | 보조 글, 단위, 표 머리, KPI 이름, 필수·선택 표시, 도움말, 차트 눈금 글자, 아이콘, 값 없음 "–", 미리보기의 지금 아닌 탭, 대시보드 기능 목차의 "준비 중" 상태 글자, 날짜 줄 덧말 앞 "·" |
| `ink-2` | `#374151` | 본문·안내 글, 탭 글자, 글자만 단추, 범례, 오류 번호 줄 |
| `ink` | `#111827` | 제목, 값, 표 값, 지금 탭 글자, 툴팁 바탕, 확인 창 뒤 가림막(36%) |

### 강조
| 토큰 | 값 | 쓰는 곳 |
|------|------|------|
| `accent` | `#2563EB` | 주 단추 바탕, 링크·글자 단추, 지금 탭 밑줄, 초점 고리, 입력 초점 테두리, 체크한 체크 상자, 강조 테두리 단추, 차트(신환 막대·Sparkline·빗금·집계 중 테두리), 가입 단계(지금 단계 바탕·끝난 단계 체크 12px), 랜딩 기능 번호·01 소개 줄("01 · 청구 · 삭감 예방 사전점검"), 준비 중 화면 만들 것 꾸밈 점, 랜딩 AI 약속 앞 점(휴대폰, 4×4) |
| `accent-strong` | `#1D4ED8` | 주 단추 올림, accent 칩 글자, 랜딩 시작 단계 번호 |
| `accent-soft` | `#EAF1FE` | accent 칩 바탕, Sparkline 면, 강조 테두리 단추 올림, 끝난 가입 단계 칸, 랜딩 시작 단계 번호 바탕 |

- 강조색은 위 자리에만 쓴다. 제목·장식 아이콘·섹션 바탕에는 쓰지 않는다
- 주 단추가 파랑이다(예전 ink에서 바뀜). 화면마다 주 단추는 하나만 둔다

### 상태
| 토큰 | 값 | 쓰는 곳 |
|------|------|------|
| `positive` / `positive-soft` | `#15803D` / `#ECF7EF` | 늘어남(화살표·글자), 완료 칩(승인됨·10월 확정됨·늘었어요) |
| `negative` / `negative-soft` | `#C2410C` / `#FDF0EA` | 줄어듦, 오류 카드, 입력 오류, 위험 단추 글자, 거절 칩(승인되지 않음), "여기서 멈춤" |
| `warning` / `warning-soft` | `#B45309` / `#FDF4E3` | 승인 대기 칩, "살펴볼 것" 칩 |

### 차트·항목
| 토큰 | 값 | 쓰는 곳 |
|------|------|------|
| `chart-1`~`chart-5` | `#DBE7FD` · `#B4CDFA` · `#8DB0F4` · `#2563EB` · `#1D4ED8` | 양을 나타내는 파랑 다섯 단계(옅음 → 짙음). 쌓은 막대의 재진은 `chart-3`, 신환은 `accent`(= `chart-4`) |
| `chart-prev` | `#9CA3AF` | 지난 기간(비교 대상) |
| `cat-1`~`cat-5` | `#2563EB` · `#0F766E` · `#B45309` · `#6D28D9` · `#6B7280` | 서로 다른 항목(선·계열)을 색으로 나눌 때 차례대로 쓴다. 통계 '원장님별 진료'(room-rx)가 원장님 색(막대·원장님 단추 색 네모)으로 쓴다: 원장님 차례(진료 건 많은 차례) % 5 + 1 |

### 예약 색판 (`--cal-*`, clinic-calendar · google-link)
예약 탭(`components/calendar`)만 쓴다. 이름은 `types/calendar.ts`의 `CAL_COLORS`(구글 일정 색 11가지, 차례 = 구글 colorId 1~11), 색 고르는 차례는 `components/calendar/colors.ts`(종류 색 → 종류가 '시행자 색 따름'이면 시행자 색 → 목록에 없는 종류·시행자는 캘린더 기본 색). 클래스는 `colors.ts`의 `CAL_TONES`에서만 꺼낸다(ADR-055)

일정 탭(`components/schedule`)도 여섯 색(공작·세이지·바나나·토마토·포도·흑연)을 인라인 색 변수로 쓴다(spec schedule — 이름은 `types/schedule.ts`의 `SCHEDULE_COLORS`, 색은 `lib/schedule/text.ts`의 `colorVars`가 `var(--cal-<이름>)`·`var(--cal-<이름>-on)`으로 준다. `CAL_TONES` 클래스는 빌리지 않는다)

11색 + 캘린더 기본 색이고 아래 표 차례가 `CAL_COLORS`·설정 색판 차례다. 새 시행자 자동 색은 안 쓴 색 가운데 첫 색이다. 글자색은 색마다 `cal-<이름>-on`(검정 = `ink`, 흰 = `#FFFFFF`)

| 토큰 | 값 | 이름 | 글자 |
|------|------|------|------|
| `cal-lavender` | `#7986CB` | 라벤더 | 검정 |
| `cal-sage` | `#33B679` | 세이지 | 검정 |
| `cal-grape` | `#8E24AA` | 포도 | 흰 |
| `cal-flamingo` | `#E67C73` | 플라밍고 | 검정 |
| `cal-banana` | `#F6BF26` | 바나나 | 검정 |
| `cal-tangerine` | `#F4511E` | 귤 | 검정 |
| `cal-peacock` | `#039BE5` | 공작 | 검정 |
| `cal-graphite` | `#616161` | 흑연 | 흰 |
| `cal-blueberry` | `#3F51B5` | 블루베리 | 흰 |
| `cal-basil` | `#0B8043` | 바질 | 흰 |
| `cal-tomato` | `#D50000` | 토마토 | 흰 |
| `cal-default` | `#4285F4`(그 병원 캘린더 기본 색이 있으면 그 값. globals.css에는 같은 색을 `hsl(217.4157 89% 60.7843%)`로 적는다 — 16진수 글은 구글 상표 색이라 GoogleMark.tsx에만) | 캘린더 기본 색 | 검정 |

- 예약 칸·휴무 칩·폰 목록 띠·설정의 색 표시는 색으로 꽉 채운다(`bg-cal-*`), 칸 글은 그 색의 글자색(`text-cal-*-on`)이다. 옅은 바탕(`-soft`)·왼쪽 띠·안쪽 테두리는 없다. 취소 칸은 흰 바탕(`surface`)이다
- 색만으로 뜻을 주지 않는다: 시행자는 칸 글의 `(표시)`(시행자 없는 예약은 표시 없음), 도착은 ✓·!·'취소' 표시가 함께 말한다
- 빗금(안 옴·비트 예약 칸)은 그라데이션이 아니라 SVG 45° 선이다(차트 빗금과 같은 방식)
- 직원·지도 전용 토큰: 직원 탭 휴가 칩(`components/staff/labels.ts`)은 `leave-annual` `#2563EB`·`leave-half` `#0F766E`·`leave-family` `#7C3AED`·`leave-sick` `#DB2777`·`leave-maternity` `#166534`·`leave-unpaid` `#6B7280`과 옅은 바탕 `leave-*-soft`(13% + `surface`), 근무표 바꾼 날 점(`components/staff/schedule/WeekTable.tsx`)은 `staff-dot` `#EA580C`, 입지 분석 지도 둘레 다른 과 의원 점(`components/location/map/KakaoMap.tsx`)은 `map-other` `#A78BFA` 바탕 + `map-other-ring` `#7C3AED`/50 테두리를 쓴다 — 옛 예약 색 값 그대로라 그 화면은 바뀌지 않고, 예약 색판(`cal-*`)은 빌리지 않는다. 클래스 이름은 그 파일에 통째로 적는다

### 카톡 말풍선 (`--talk-*`, kakao-alimtalk)
카톡 미리 보기 말풍선(`components/kakao/TalkBubble.tsx`)만 쓴다. 실제 카톡처럼 보이게 하는 색이라 다른 화면에 쓰지 않는다(승인된 시안 값)

| 토큰 | 값 | 쓰는 곳 |
|------|------|------|
| `talk-bg` | `#BACEE0` | 대화 바탕. 위 글은 `ink-2` |
| `talk-head` | `#FEE500` | `알림톡 도착` 줄. 글은 `ink` |
| `talk-mark` | `#FFF3B0` | 저절로 채운 칸의 칠. 글은 `ink` |

### 대비 (흰 바탕)
- ADR-093: 앱의 어두운 바탕(`--canvas` · `--surface` · `--raised`) 위 글자 토큰과 정한 짝(칩 · 기본 단추 `--on-action`/`--action` · 예약 옅은 칸 · 휴가 칩 · Q 띠 · 열지도)은 모두 4.5:1 이상이다. 밝은 채움(`BRIGHT_FILLS`, `components/ui/darkRules.ts`) 위 글자는 `text-surface`이고 4.5:1 이상인 색만 목록에 든다. `src/app/contrast.test.ts`가 `globals.css` 값(`color-mix` 포함)을 읽어 셈한다. 아래 줄은 밝은 울타리 안(밝은 값)의 대비다
- 글자 색 ink·ink-2·muted·accent·negative·warning은 4.5:1 이상이다. positive는 옅은 바탕 위에서 4.58:1로 겨우 넘는다 → 칩 글자는 500 이상
- `chart-3`(재진 막대)·`chart-prev`·`faint`는 3:1이 안 된다. 차트 값은 늘 글자와 화면 읽기 표로도 준다
- **글자는 `muted` 이상이다.** `faint`는 차트 표시(`bg-faint`)에만 쓰고 글자색으로 쓰지 않는다. 규칙 시험(`components/ui/classes.test.ts`)이 글자색 `text-faint`(변형 앞말 포함)를 잡는다. 값 없음 "–"·날짜 줄 "·"·기능 목차 "준비 중"·미리보기의 지금 아닌 탭은 `muted`다 (ui-90, 총괄 결정)
- 오류 번호 줄("오류 번호 E-…")은 `ink-2`다. `negative-soft` 위에서 `muted`는 4.5:1이 안 된다(4.33:1)

### 대시보드 빈 자리가 쓰는 옛 이름
- 옮기는 동안 둔 옛 이름은 정리 TASK(TASK-23)에서 지웠다. 새 코드는 새 토큰과 `ds`만 쓴다
- 예외는 옛 빈 자리 `src/components/dashboard/DashboardEmpty.tsx`(tab-frame부터 그리지 않지만 남겨 둠)가 아직 쓰는 것뿐이다. 그 파일을 지울 때 함께 지운다
  - `@theme` 별칭 넷: `rounded-card`(`--r-control`) · `text-table`(small) · `text-panel`(subtitle) · `text-title-sm`(title). 값은 새 토큰을 가리킨다
  - 옛 모양 묶음 `ui`(`classes.ts`)의 세 키 `card`·`panel`·`panelTitle`(값 그대로)
- 랜딩 옛 변수(`--ok`·`--danger`·`--accent-tint`·`--field`·`--content-max`)와 나머지 옛 Tailwind 이름(`text-tab`·`text-logo`·`text-kpi*`·`rounded-chip`·`*-ok`·`*-danger`·`*-warn`)은 없다
- 규칙 시험(클래스 규칙·상자 겹침·옛 이름 검사)은 `DashboardEmpty.tsx` 한 파일만 빼고 앱 화면 전체를 본다(대시보드 두 폴더의 새 파일은 저절로 든다, tab-frame AC-313.3). 16진수 색·굵기 검사는 그 파일도 본다

## 글자 (Pretendard 하나)
- 글꼴: Pretendard 1.3.9 정적 subset 세 굵기 400·500·600. `next/font/local`로 우리 쪽에서 낸다(`src/app/fonts/`, 사용 허락 파일 `OFL.txt` 함께) **(사용자, 2026-10-30)**
  - 변수 `--font-pretendard` → 토큰 `--font-ui`(뒤에 'Apple SD Gothic Neo'·'Malgun Gothic'·system-ui)
  - subset 밖의 드문 한글 음절은 시스템 글꼴로 보인다
- 굵기: 본문 400, 이름표·단추·칩 500, 제목·값·지금 탭 600. 이 셋뿐이다
- 숫자는 고정폭(`font-variant-numeric: tabular-nums`, `.app-ui`와 랜딩 `.root`에 둔다). 한글 줄바꿈은 `word-break: keep-all`
- 768px 미만은 `-m` 단계(heading-m·display-m), 이상은 PC 단계를 쓴다

| 단계(`text-*` · `--fs-*`/`--lh-*`) | 크기/줄 | 굵기·자간 | 쓰는 곳 |
|------|------|------|------|
| `caption` | 12/16 | 400~500 | 칩, 툴팁, 도움말·오류 문구, 차트 눈금·기간 글자, 오류 번호, 바닥글 |
| `small` | 13/20 | 400 | 표, 칸 이름(600), KPI 이름, 보조 글, 범례, 작은 단추, 한국 시각 |
| `body` | 14/22 | 400 | 기본 본문, 단추, 탭, 입력(PC), 랜딩 메뉴 링크 |
| `lead` | 16/24 | 400 | 히어로 안내 문장, 휴대폰 입력 글자 |
| `subtitle` | 16/24 | 600, -0.035em | 패널 제목, h3, 앱 띠 의원 이름, 빈 상태 제목 |
| `title` | 20/28 | 600, -0.035em | 앱 페이지 제목(대시보드·관리자·앱 안 없는 주소), 랜딩 기능 01 h3 |
| `card-title` | 19/24 | 600, -0.035em | 카드 제목(`ds.panelTitle`, 시안 B) |
| `heading-m` | 24/32 | 600, -0.035em | 휴대폰 섹션 제목·인증 화면 h1, 작은 KPI 값 |
| `heading` | 28/36 | 600, -0.035em | 랜딩 섹션 제목(h2), 인증 화면 h1 |
| `metric` | clamp(34px, 2.65vw, 45px)/1.3 | 600, -0.035em, 고정폭 | 숫자 카드 숫자(`ds.metric.number`) |
| `headline-page` | 32/40 | 600, -0.035em | 예약 · 내 일정 머리말(`PageHeadline size="page"`) |
| `headline` | clamp(40px, 3.46vw, 62px)/1.23 | 600, -0.035em | 머리말(`PageHeadline size="hero"`, 대시보드 · 통계 · 청구 · 다른 탭) |
| `login` | clamp(58px, 5.08vw, 87px)/1.16 | 600, -0.058em | 로그인 큰 제목 |
| `display-m` | 32/40 | 600, -0.035em | 휴대폰 히어로 제목, 개인정보 "0건" |
| `display` | 48/56 | 600, -0.035em | 히어로 제목, 개인정보 "0건" |

- 자간 토큰(시안 B, ADR-094): `--ls-body`(-0.018em, 앱 뿌리 `.app-ui`의 본문), `--ls-title`(-0.035em, h1~h3 · title · subtitle · card-title), `--ls-heading`(-0.035em, heading·heading-m·metric), `--ls-display`(-0.035em, display·display-m·headline·headline-page), `--ls-login`(-0.058em). 밝은 울타리(`[data-paper]` · 인쇄) 안에서는 이 명세 전 값(본문 · 제목 normal, heading -0.01em, display -0.02em, metric 28/36)이다
- 큰 제목은 `text-wrap: balance`이고 줄바꿈 태그를 넣지 않는다

## 간격
- 단계: 0 · 2 · 4 · 6 · 8 · 12 · 16 · 20 · 24 · 32 · 48 · 64 · 96px
  - Tailwind로는 `0`·`0.5`·`1`·`1.5`·`2`·`3`·`4`·`5`·`6`·`8`·`12`·`16`·`24`와 `px`(1px)다
  - 사용자 표 9단계(4·8·12·16·24·32·48·64·96)에 패널 안쪽 20, 칩·툴팁 안쪽 2·6을 더했다
  - 랜딩 CSS는 이 밖에 `scroll-margin-top`의 72·80과 `%`·`auto`·`var(--gutter*)`만 쓴다
- 대괄호 임의 값(`gap-[10px]`)과 단계 밖 값은 쓰지 않는다. 시안의 9·10·11·14px은 가까운 단계나 고정 높이로 바꿨다
  - 시안 B(ADR-094)는 시안 값 그대로 `0.75`·`1.25`·`1.75`·`2.5`·`2.75`·`3.25`·`3.5`·`3.75`·`4.25`·`5.25`·`5.5`·`5.75`(3·5·7·10·11·13·14·15·17·21·22·23px)와 숫자 카드 안쪽 `px-[clamp(14px,1.4vw,25px)]` 하나를 더한다(`ds`와 공용 조각이 쓴다)
- 높이(단추 32·36·44px, 표 줄 44px 등)는 간격이 아니라 조작 요소 크기다
- 자주 쓰는 자리: 앱 본문 좌우 24(휴대폰 16), 대시보드 덩어리 사이 48(휴대폰 32, 선 하나로 나눔), 패널 안쪽 좌우 20, 폼 칸 사이 20, 랜딩 섹션 위아래 48 → 64 → 96

## 모서리·선·그림자
- 모서리는 두 가지다
  - `rounded-control`(`--r-control` 4px): 단추·입력·체크 상자·칩·패널·오류 카드·미리보기 상자
  - `rounded-float`(`--r-float` 8px): 떠 있는 층(계정 메뉴·확인 창)·툴팁·건너뛰기 링크
  - 그 밖은 `rounded-none`이다
  - 어두운 화면 값(ADR-093 · ADR-094): `--r-control` 7px · `--r-card` 11px(`rounded-card`) · `--r-float` 14px. 시안 B가 더한 것: `rounded-tag`(5px, 꼬리표 · 나눔 단추 알약) · `rounded-input`(6px, 입력) · `rounded-seg`(8px, 나눔 단추 홈) · `rounded-tile`(10px, 숫자 카드 · 작은 탭) · `rounded-toast`(13px, 알림 띠). 밝은 울타리 안에서는 모두 4px(알림 띠 8px)
  - 모서리 안 넘침 자르기는 `overflow-clip`으로 한다. `overflow-hidden` 클래스는 쓰지 않는다: 시험 파일이 '없어야 할 클래스'로 그 글자를 쓰고(Tailwind는 시험 파일을 읽지 않는다) `src/app/theme.test.ts`가 그 클래스가 CSS에 만들어지지 않는 것을 본다. 화면 소스에 쓰면 그 클래스가 만들어져 시험이 깨진다(`overflow-clip`은 같은 자르기이고 스크롤 상자를 만들지 않는다)
- 선: 1px `line`이 기본이고, 조작 요소 테두리는 1px `line-strong`이다
  - 굵은 선은 지금 탭 밑줄(2px `accent`) 하나다(앱 탭·관리자 화면 안 탭·미리보기 탭)
  - 진한 선은 랜딩 비교표 머리 아래와 휴대폰 표 첫 줄 위의 1px `ink`뿐이다
- 그림자: `shadow-float`(`--elev-float`: `0 1px 2px` ink 6% + `0 6px 16px` ink 10%) 하나. 떠 있는 층·툴팁·[전체 메뉴] 판·건너뛰기 링크에만 쓴다. 확인 창 뒤 가림막은 ink 36%

## 칸·폭
- 화면 폭 기준은 768px·1024px 두 개다. 휴대폰 값을 먼저 쓰고 넓어지면서 바꾼다
  - Tailwind: `md:`(768)·`lg:`(1024)·`max-md:`·`max-lg:`만 쓴다. `sm:`·`xl:`은 쓰지 않는다
  - 예외(first90): 통계 화면 파일만 경계 넷 `min-[1100px]:`·`min-[1200px]:`·`max-[1200px]:`·`max-[380px]:`을 쓴다(아래 '통계 화면(first90)')
  - 랜딩 CSS: `@media (min-width: 768px)`·`(min-width: 1024px)`, 숨김 도우미만 `(max-width: 767.98px)`
- 1024px 이상은 12칸이다(칸 사이 24px). 768px 미만은 한 줄이다
  - 랜딩 768~1023px: 두 칸 배치는 위아래로 쌓고, 목록 두 칸(개인정보 약속)은 두 칸 그대로 둔다
  - 앱 화면은 주로 768px에서 휴대폰/PC 모양이 바뀐다. 탭 줄 밀기·로그인 두 칸은 1024px 기준이다
- 랜딩 내용 폭: 1200px(`--w-landing`) + 좌우 24px(`--gutter`, 768px 미만 16px `--gutter-m`)
- 앱 내용 폭: 1280px(`--w-app`, `max-w-7xl`) + 좌우 24px(768px 미만 16px). 위쪽 띠·탭 줄·본문이 같은 감싸개 폭이라 왼쪽 끝이 맞는다
- 인증 화면: 480px 한 칸. 로그인은 1024px 이상에서 두 칸(왼쪽은 반의 80% 폭 칸)이다
- 가로 스크롤은 없다(390·768·1440에서 확인). 넘치는 것은 제 감싸개 안에서만 옆으로 밀린다(앱 탭 줄, 720px 미만의 주소록 두 칸 틀)

## 공통 모양 (`components/ui/classes.ts`의 `ds`)
앱 화면은 반복 모양을 `ds` 묶음에서 가져다 쓴다. 랜딩은 `components/landing/base.module.css`에 같은 종류를 같은 토큰 값으로 둔다(`.btn*`·`.chip*`).

### 단추
| 크기 | 높이 | 좌우 | 글자 |
|------|------|------|------|
| 기본(`primary`·`secondary`·`danger`) | 36px | 14px | small 600 |
| 작은(`…Small`·`compact`) | 30px | 10px | small 600 |
| 큰(`…Large`) | 44px | 20px | body 600 |
| 그림 단추(`ds.iconButton`) | 33×33 | — | 투명 → 올림 `hover` 바탕 · 강조 글자 |
| 글 링크(`ds.link`) | — | 3px(위아래 5px) | small 600 강조 → 올림 밑줄(4px 띄움) |

- 시안 B 값(ADR-094). 아래 '종류' 표의 `raised`/`surface` 바탕은 이제 `field`, 올림 `canvas`·`raised`는 `hover`이고 보조 · 위험 · 글자만 단추는 올리면 강조 글자, 주 단추는 1px 위로 뜬다. 누름은 96.8%(`active:scale-[.968]`), 빛줄기는 화면이 다는 `data-sheen`

- 휴대폰(768px 미만)에서는 모든 단추가 44px다(`max-md:h-11`)

| 종류 | 모양 | 올림 |
|------|------|------|
| 주(`primary`·`primarySmall`·`primaryLarge`) | `accent` 바탕, `surface` 글자 | `accent-strong` 바탕 |
| 보조(`secondary`·`secondarySmall`) | `surface` 바탕, 1px `line-strong`, `ink` 글자 | `canvas` 바탕 |
| 강조 테두리(`accentOutlineSmall`) | `surface` 바탕, 1px `accent`, `accent` 글자 600 | `accent-soft` 바탕 |
| 글자만 기본(`ghost`) | 테두리 투명, `ink-2` 글자, 기본 크기(36px·좌우 16px·body 500, 휴대폰 44px) | `canvas` 바탕 |
| 글자만 작은(`ghostSmall`) | 테두리 투명, `ink-2` 글자, 좌우 8px | `canvas` 바탕 |
| 위험(`danger`) | 보조 모양 + `negative` 글자 | 보조와 같음 |
| 구글(`googleLarge`) | 보조 모양 + 44px, 가운데 정렬, 사이 8px, 600. 안에 `GoogleMark` 18 | 보조와 같음 |
| 글자 단추(`textButton`) | 바탕 없음, `accent` 글자, body 500, 휴대폰 44px 높이 | 밑줄 |

- 모두 `rounded-control`, 줄바꿈 없음, 그림자 없음
- 초점: 2px `accent` 고리, 2px 띄움. 모든 조작 요소가 같다
- 막힘: 40% 흐림 + `not-allowed` 커서. 대시보드에는 아직 없는 기능의 막힌 단추가 없다 — 기능 목차 칸과 탭은 모두 링크이고, 화면이 없는 기능은 그 주소의 준비 중 화면으로 간다. 대시보드에서 막히는 것은 연결 뒤 오늘 자료가 없을 때의 [복사] 하나다(`aria-disabled` + 툴팁 "문장이 생기면 복사할 수 있어요"). 탭 줄에는 막힌 탭·툴팁이 없다
- 기다림(누른 뒤 답을 기다리는 동안): `aria-busy="true"` → 60% 흐림 + `progress` 커서(`aria-busy:opacity-60 aria-busy:cursor-progress`). `disabled`를 쓰지 않아 막힘(40%)과 겹치지 않고, 누름 처리 함수가 기다리는 동안 다시 누름을 무시한다. 글자도 바꾼다("구글로 넘어가는 중…"·"보내는 중…"·"확인 중…")
- 쓰는 곳 예: 관리자 [승인] 강조 테두리 작은 · [거절]·[되돌리기] 보조 작은 / 승인 대기 위 줄 [로그아웃] 글자만 작은 / [가입 신청]·[상태 다시 확인] 주 큰 / 오류 화면 [다시 시도] 주 · [대시보드로] 보조 · [로그아웃] 글자만 기본 / 확인 창 [취소] 보조 · [거절] 위험
- 반응은 `ds` 안에 있다: `ds.button`의 모든 키와 `ds.textButton`이 `transition`(150ms)을 갖고, 단추 키는 막히지도 기다리지도 않을 때만 누름 96.8%(`not-disabled:not-aria-disabled:not-aria-busy:active:scale-[.968]`, 시안 B · ADR-094 — 그 전에는 아래 1px)이다. 화면 파일이 따로 붙이지 않는다(tab-frame 화면 파일이 붙여 둔 같은 클래스는 같은 값이라 그대로 둬도 된다). '움직임 › 짧은 반응 허용'을 따른다

### 칩
- 모두 20px(`h-5`), 좌우 6px, caption 500, `rounded-control`, 1px 테두리, 아이콘(12px)과 글자 사이 4px
- 시안 B(ADR-094): 테두리 없음 · 위아래 4px · 좌우 8px · `rounded-tag`. `neutral`은 `tag` 바탕 · `ink-2` 글자, `accent`는 `accent` 글자(아래 표의 바탕 · 글자색 줄은 그 밖 그대로)

| 종류 | 바탕 / 테두리 / 글자 | 쓰는 곳 |
|------|------|------|
| `neutral` | `canvas` / `line` / `ink-2` | 준비 중, 대기(비트 PC 연결 단계), 없는 주소, 비트 PC 연결 전(대시보드 오늘 하루 분석), 추정, 예시(랜딩 AI 리포트) |
| `accent` | `accent-soft` / 투명 / `accent-strong` | 예시 숫자(미리보기), 확인 중·할 차례(비트 PC 연결 단계), 관리자·주 관리자(가입 승인 표) |
| `positive` | `positive-soft` / 투명 / `positive` | 완료(비트 PC 연결 단계, `Icon check`), 쓸 수 있어요(랜딩 기능 01, `Icon check`), 10월 확정됨, 늘었어요 |
| `negative` | `negative-soft` / 투명 / `negative` | 버전 안 맞음·의원 다름(비트 PC 연결 단계, `Icon x`), 승인되지 않음, 문제가 생겼어요(오류 화면, `Icon stop`) |
| `warning` | `warning-soft` / 투명 / `warning` | 승인 대기, 살펴볼 것 (그대로) |

- 빨강(`negative`)은 진짜 문제(버전 안 맞음·의원 다름·승인되지 않음·오류 화면)에만 쓴다. 비트 PC 연결의 첫 상태와 다시 확인으로 풀리는 실패는 `accent` "할 차례"다

- 관리자 표 줄에는 상태 칩을 두지 않는다(탭이 상태다). '승인' 탭 줄 의원 이름 뒤 `관리자`·`주 관리자` 칩(`accent`)만 둔다(multi-admin)
- 관리자 화면 안 탭의 개수는 칩이 아니라 글자(muted 500)다

### 입력
- `ds.input`(시안 B, ADR-094): 최소 35px(휴대폰 44px), 위아래 7px · 좌우 10px, `field`, 1px `line-strong`, body(휴대폰 16px `text-lead`, 아이폰 확대 방지), `rounded-input`
  - 올림: 테두리 `muted`. 초점: 2px `accent` 테두리(outline) 3px 띄움. 오류(`aria-invalid`): 테두리 `negative`
- `ds.readonly`(읽기 전용 칸): 44px 이상, `canvas`, 1px `line`, `ink-2`. 안쪽에 초점이 오면 `accent` 테두리 + 1px 고리
- `ds.label`: 칸 이름 small 600 ink. 옆 `ds.labelHint` "필수"·"선택" caption 400 muted
- `ds.help`: 도움말 caption muted. `ds.fieldError`: 칸 아래 오류 문구 caption 500 negative
- `ds.checkbox`: 16px, `rounded-control`, 1px `line-strong` → 체크하면 `accent` 바탕 + 흰 체크

### 표
- 머리 칸: 40px, `field` 바탕, small 500 `ink-2`, 아래 1px line(시안 B)
- 몸 칸: 44px, small ink, 아래 1px line. 마지막 줄 아래에는 선이 없다
- 칸 좌우 14px, 첫 칸 왼쪽·끝 칸 오른쪽 24px(카드 안쪽과 맞춤). 숫자 칸은 오른쪽 정렬·고정폭
- 줄무늬·모서리·바깥 테두리가 없다. 줄 올림은 `hover`
- 빈 탭은 머리를 두고 칸 전체를 잇는 한 줄에 안내 문구를 둔다(지금 그대로)

### 패널·떠 있는 층
- `ds.panel`: `surface`, 1px line, `rounded-card`, 그림자 없음
  - `ds.panelHead`(시안 B): 최소 30px, 좌우 24px, 위 22px(휴대폰 16·12). 제목 `ds.panelTitle` card-title(19px) 600 ink, 보조 글 small muted
  - `ds.panelBody`(시안 B): 좌우 24px, 위 17px, 아래 22px(휴대폰 16·8·16)
- `ds.layer`(떠 있는 층: 계정 메뉴·확인 창): `surface`, 1px `line-strong`, `rounded-float`(14px), `shadow-float`. 안쪽 여백은 놓는 자리가 준다
- 시안 B가 더한 모양(ADR-094): 숫자 카드 `ds.metric`(+ 공용 `MetricCard`), 테두리 뜻 `ds.edge.positive`·`negative`·`attention`, 목록 줄 `ds.listLine`, 생각 상자 `ds.insight`, 나눔 단추 `ds.seg`(= `ds.segment`의 알약 모양), 작은 탭 `ds.tabs.pill`, 알림 띠 공용 `Toast`, 가림막 `ds.tone.scrim`은 `canvas` 60% + 흐림 `data-scrim`
- 대시보드(1안 오늘 브리핑)는 패널 상자 없이 흰 바탕 위에서 선으로 나눈다(아래 '대시보드'). 패널 묶음(`panel`·`panelHead`·`panelTitle`·`panelBody`·`count`)과 표의 `tdNum`·`check`, `button.primarySmall`은 대시보드에서 쓰지 않는다. 준비 중 화면도 바깥 상자가 없다(아래 '빈 상태'). `ds.panel` 틀은 앱 안 없는 주소 화면이 쓴다(아래 '오류 카드·확인 창')
  - 비트 PC 연결 화면(`/claim/setup`의 준비 순서·이 PC·이렇게 지켜요)이 패널 묶음과 `button.primarySmall`을 쓴다(`specs/precheck` REQ-034)
- 카드 모양은 없다. 인증 화면·랜딩 목록은 상자 없이 선과 여백으로 나눈다

### 상자 안 상자 금지
- 상자: `aria-hidden` 밖의 `div`·`section`·`article`·`ul`·`ol`·`li`·`dl`·`table`·`aside`·`form` 가운데 네 변 테두리(`border`)를 가진 것. 랜딩은 네 변 테두리를 주는 모듈 클래스도 상자다
- 상자 안에 상자를 두지 않는다. 랜딩은 섹션마다 맨 바깥 상자가 하나 이하다
- 입력란 그림처럼 `aria-hidden`인 조작 요소 그림은 상자가 아니다
- 예: 앱 안 브라우저 안내는 안의 주소 칸이 테두리를 가지므로 바깥 안내 상자에는 테두리를 두지 않는다(canvas 바탕만)
- 시험 도우미: `src/testing/boxes.ts`의 `nestedBoxes`
- 업무일지 종이(`.paper`) 안 엑셀 표의 칸 선은 상자가 아니다(엑셀 칸 선)

## 차트 (`components/charts`)
| 부품 | 그리는 것 |
|------|------|
| `format.ts` | 보이는 숫자 글자. `formatCount`(세 자리 쉼표), `formatRate`(0~1 → %, 소수 첫째 자리 버림), `formatDelta`(증감 글자·방향·화면 읽기 글자), `percentOf`(그리는 위치 %) |
| `scale.ts` | `niceScale`: 눈금 간격과 최대 |
| `KpiStat` | 이름 + Sparkline → 값 + 단위 → 증감 줄 |
| `Sparkline` | 작은 선 그래프(88×28, 작은 것 56×22) |
| `StackedBarChart` | 주별 쌓은 막대(신환·재진, 계열 색 `accent`·`chart-3`·`hatch-warning`, 통계 화면은 `f90`·`ret`·`rough`도) + 화면 읽기 표. `hideZeroTotals`: 합계 0인 칸은 막대 위 글자 없음. 통계 화면 props(`mark`·`motion`·`selected`·`onPick`)는 아래 '통계 화면(first90)' |
| `DonutChart` | 통계 화면 원 조각(내원 구성). 그림은 `aria-hidden`, 값은 부르는 쪽 범례 글(아래 '통계 화면(first90)') |
| `ChartLegend` | 범례(accent 면 · chart-3 면 · 빗금 `hatch` · 구분 없음 빗금 `hatch-warning` · 지난 기간 막대) |
| `RankedBars` | 순위 막대(동네 등) |
| `InlineBar` | 표 줄 안 작은 막대(이번 값 + 지난 기간 눈금) |

- **서버에서 그대로 그린다.** `'use client'`·React 훅·타이머·`animate-*`·`transition*`이 없다. 움직이지 않는다
  - 예외(first90): `DonutChart`·`StackedBarChart`·`InlineBar` 셋만 `motion`을 받으면 `globals.css`의 움직임 이름(`st-*`)을 붙인다. 움직임은 CSS가 하고 차트 안에는 여전히 훅·타이머·`animate-*`·`transition*`이 없다(`charts/rules.test.ts`). 다른 차트 파일은 `st-*`를 붙이지 않는다
- **막대는 HTML이다.** `div`/`span`에 % 높이·폭(inline style)을 주고, 눈금 글자·값 글자는 HTML 글자로 쓴다. 그래서 칸 폭이 바뀌어도 글자는 늘 12px이다
  - inline style은 % 값(0~100, 소수 둘째 자리)뿐이다: 쌓은 막대 `height`·`bottom`, 순위 막대 `width`, 줄 안 막대 `width`·`left`
  - SVG는 Sparkline, 빗금(패턴·id 없이 `<path stroke="currentColor">` 하나, 4px 간격), 화살표, 범례 표시에만 쓴다
- **색은 토큰 클래스로만 준다**(`fill-accent`·`stroke-accent`·`bg-chart-3`·`bg-line-strong`·`bg-faint` …). svg의 `fill`·`stroke` 속성 값은 `currentColor`·`none`뿐이다
  - 신환 `accent`, 재진 `chart-3`, 구분 없음 `warning`(`bg-warning-soft` 바탕 + `text-warning` 빗금), 지난 기간 `faint`(표시만, `bg-faint`), '그 밖'·'주소 없음' `line-strong`
  - Sparkline: 면 `accent-soft` → 선 `accent` 1.5 → 끝점(`accent`, 테두리 `surface`)
- **접근성.** 그림은 모두 `aria-hidden="true"`이고 `role="img"`를 쓰지 않는다
  - 쌓은 막대는 `sr-only` 표가 숫자를 준다(caption "<제목> (<단위>)", 기간 · 계열 · 합계 · 상태)
  - KpiStat·RankedBars는 보이는 글자가 곧 정보다
  - 증감 방향은 화면 읽기 글자("늘어남"·"줄어듦")로도 준다
- **숫자 글자는 버린다**(반올림 안 함, plan.md §5)
  - 비율은 소수 첫째 자리까지 버림(`0.18347` → `18.3`). 부동소수 오차를 막으려고 아주 작은 값을 더한 뒤 자른다
  - 빼기 기호는 U+2212(−), 비율 차이는 `%p`
  - 증감 글자: `17명 (+2.4%)` · `12명 (−2.1%)` · "변화 없음" · "새로 생김" · "집계 중" · "비교할 수 없음". 화살표는 늘어남(positive)·줄어듦(negative)에만, 나머지는 muted
  - 값이 없으면 "–"(`muted`) + "자료 없음"(small muted)이고 Sparkline·증감 줄이 없다
- **눈금.** 간격 = 최대 합계/4 이상인 가장 작은 {1, 2, 2.5, 5}×10ⁿ(1 이상), 최대 = 간격×4(714 → 0·200·400·600·800). 작은 차트(`compact`)는 0·400·800 세 줄만 그린다
  - 가로 눈금선만 있다(0 선 `line-strong`, 나머지 `line`). 세로 선·바깥 테두리가 없다
  - 단위 "(명)"은 위 왼쪽, 눈금·기간 글자는 caption muted 고정폭
- **쌓은 막대.** 첫 계열이 맨 위이고 범례 첫째다. 계열 사이는 2px 띄운다. 막대 폭은 칸의 반, 최대 40px(`compact` 20px)
  - 막대 위 합계는 caption ink-2이고, 마지막 완료 칸만 600 ink다
  - 집계 중·일부 기간 칸은 한 막대로 그리고 빗금(accent 1px 선, 4px 간격 45°) + 1px accent 테두리를 쓴다. 기본 크기에서는 위에 "집계 중"·"일부 기간"을 붙인다
  - 집계 중·일부 기간 칸도 합이 0 이하이면 다 센 0 칸과 똑같이 그린다(테두리·빗금 없음, 높이 0). 막대 위 글은 위 규칙 그대로다(bar-scale AC-5703.1)
  - 구분 없음 조각(`hatch-warning`)은 쌓은 막대의 한 조각이고 `warning-soft` 바탕 + 빗금(warning 1px 선, 같은 간격) + 1px warning 테두리다. 범례 표시도 같은 색이다
  - `hideZeroTotals`를 주면 합계 0인 칸은 막대 위 글자(합계·상태)가 없다. 화면 읽기 표는 그대로다
- **순위 막대.** 값 큰 순(같으면 받은 순서), '그 밖' 항목은 맨 뒤. 막대 높이 10px, 폭은 '그 밖'까지 모든 항목의 최대 값 대비 %. 값 "168명"(small 600), 몫 "23.5%"(small muted, 버림)
- **불러오기.** 폴더 밖에서는 `react` 타입과 `@/types/analysis`의 타입(`Delta`·`BucketState`)만 불러온다. 차트 라이브러리를 쓰지 않는다(새 npm 패키지 없음)
- 차트 툴팁(마우스 올림 상자)은 이번에 없다. 다음 대시보드 명세에서 정한다

## 미리보기 (`components/preview`, 예시)
- `DashboardPreview`는 랜딩 히어로가 쓴다. 차트 부품으로 그린 대시보드 축소판이다. 로그인 오른쪽은 2026-12-02부터 숫자 슬라이드쇼(`NumbersShow`, 아래 '로그인 숫자 슬라이드쇼')다
- 자료는 `sample.ts`의 예시뿐이다(시안 `parts.mjs`의 `WEEKS` 8주, 의원 이름 "예시정형외과의원"). 실제 자료를 읽지 않는다. 증감·비율은 이 예시 자료 파일 안에서만 계산한다
- 짜임: 상자 하나(`surface`·1px line·`rounded-control`·`overflow-clip`) 안에
  1. 위 줄: `LogoMark` 18 + 의원 이름 · 오른쪽 accent 칩 "예시 숫자"
  2. 탭 줄: `<span>` 13개 = 실제 탭 이름(`MENU` 순서, `sample.ts`의 `PREVIEW_TABS`. 미리보기 소스는 `components/shell`을 불러오지 않고 시험이 `MENU`와 견준다). 첫째만 지금 탭, 나머지 `muted`. 한 줄 높이에서 넘치는 탭은 통째로 숨는다(`flex flex-wrap h-9 overflow-clip`, 스크립트 없음)
  3. KPI 4개(작은 `KpiStat`). 768px 이상 4칸, 미만 2×2. 칸 사이 1px 선
  4. "주별 환자 수" + 범례(신환 · 재진 · 집계 중) → 작은 쌓은 막대. 768px 미만은 날짜 글자를 하나 걸러 보인다(`StackedBarChart`의 `thinLabels`, 주지 않으면 지금 그림 그대로)
- 받는 것·누르는 것·이정표가 없다. `a`·`button`·`input`·`select`·`textarea`·`label`·`form`·`header`·`nav`·`main`·`section`·`footer`·`tabindex`를 쓰지 않는다. `'use client'`·타이머도 없다
- 숫자는 늘 위 줄의 "예시 숫자" 칩과 함께 보인다
- 버림 규칙 때문에 시안과 조금 다른 값: 신환 증감 "+3.9%"(시안 +4.0%), 신환율 증감 "0.2%p"(시안 0.3%p)
- 랜딩 섹션 모듈은 미리보기 바깥 자리(`.shot`)만 정하고 안쪽 요소를 고르지 않는다. layer 밖 랜딩 CSS가 Tailwind 클래스를 이기기 때문이다

## 빈 상태
- 실제 화면은 자료가 없으면 조용한 빈 상태다. 예시 숫자·차트·"예시" 칩으로 빈칸을 채우지 않는다. 그림·큰 아이콘을 쓰지 않는다
- 꾸밈 예외가 없다. 빈 그래프 틀·글자 없는 꾸밈 선을 그리지 않는다 (ui-90)
- 대시보드(`/dashboard`): 자료가 없으면(지금은 늘 그렇다) '연결 전' 모양이다. 큰 문장 자리는 연결 안내, 숫자 칸은 "–"(`muted`) + "연결하면 보여요", 기간별 흐름 자리는 그래프 대신 **"연결하면 생기는 것 4가지"**(subtitle 600 + 순서 목록 4개 + 안내 한 줄)다. 빈 그래프 틀·차트 부품을 그리지 않는다. 문구는 시안 `docs/mockups/ui-90/app/gen.py` `dash_body`다(아래 '대시보드')
- 준비 중 화면(화면이 아직 없는 기능 주소, `components/common/NotReadyScreen.tsx`): 바깥 상자(`ds.panel`·네 변 테두리)·꾸밈 선·고정 높이가 없다. 기능별 문구(이름·`title`·소개·만들 것)는 `components/common/notReadyFeatures.ts` 한 곳이다
  - 왼쪽 칸: `neutral` 칩 "준비 중" → h1 = 그 항목의 `title`("통계는 준비 중이에요"처럼 조사까지 자료에 통째로, heading · 휴대폰 heading-m) → 소개(lead `ink-2`, 최대 폭 단계) → [대시보드로 돌아가기](보조 단추 + 왼쪽을 보는 화살표, 휴대폰 전체 폭)
  - 오른쪽 칸: h2 "만들 것"(small 600 muted) + 점 목록(`ul`, 받은 순서, 꾸밈 점 `accent`)
  - 그 아래 전체 폭(위 1px `line`): h2 **"그동안 쓸 수 있어요"** + [비트 PC 연결](`/claim/setup`) "청구 점검을 쓰려면 먼저 해요" · [청구](`/claim`) "삭감 예방 사전점검"(글자 단추 + 화살표)
  - 1024px 이상 12칸(왼쪽 1~6 · 오른쪽 8~12), 768px 미만은 쌓는다(만들 것 위 1px `line`)
  - 청구 연결됨 화면도 같은 모양을 쓴다(`action`에 [비트 PC 연결 다시 확인], `meanwhile={false}`라 "그동안 쓸 수 있어요" 없음)
- 관리자 빈 탭: 표 머리를 두고 한 줄 안내(시안 문구, "대기 중인 신청이 없어요" 등)

## 앱 틀 (붙는 띠 + 탭)
- ADR-093(`specs/ui-glow`): 위쪽 띠 묶음은 `data-app-header` 표시를 달고, 흐림(`backdrop-filter`)과 반투명 바탕은 `globals.css`의 `[data-app-header]::before`에만 있다. 지금 탭 밑줄은 `data-tab-runner` 한 줄이 탭 사이를 미끄러지고(빛 `var(--elev-glow)`), 불러오기 줄은 `data-loadbar`(그라데이션 + 빛)다. 모양은 class가 아니라 이 표시의 선택자에만 있다
- **건너뛰기 링크**: 문서 순서로 첫 조작 요소가 `<a href="#main">본문으로 건너뛰기</a>`다. 평소에는 `sr-only`, 키보드 초점이면 왼쪽 위 띠 위에 보인다(높이 44px, `surface`, 1px `line`, `rounded-float`, `shadow-float`, body 600, 2px `accent` 초점 고리). 본문 `main`은 `id="main"`·`tabIndex={-1}`이다
- **탭 이름**(브라우저 탭): 앱 화면은 "화면 이름 · 의원 이름"(`(app)/layout.tsx`의 `generateMetadata`, 레이아웃과 같은 요청 안 캐시 읽기 `currentMe`). 화면 이름은 대시보드·통계·청구·환자·매출·AI 리포트·서식·비트 PC 연결·가입 승인·업무일지와 준비 중 기능의 이름이고 모두 다르다. 앱 밖은 "화면 이름 · 병원 업무 도구"(뿌리 `title.template`): 처음 화면 "숫자로 보는 우리 의원" · 로그인 · 가입 신청 · 승인 대기 / 가입 승인 안 됨 · 없는 주소 "찾는 화면이 없어요" · 오류 화면 "오류 · 병원 업무 도구"
- 위쪽 띠와 탭 줄이 한 묶음으로 화면 위에 붙어 따라온다(`sticky top-0 z-10`). 위쪽 가로 탭을 그대로 쓴다 **(사용자, 2026-10-30)**
- **위쪽 띠**(`<header>`): `surface`, 아래 1px line, 56px(768px 미만 48px)
  - 왼쪽: 병원 정보에 올린 로고(`HospitalBrand`, 높이 32px·너비 240px 안, 여백은 잘라서). 너비가 높이의 2.5배 이상이면 로고만, 그보다 짧으면 로고 + 의원 이름 **(사용자, 2026-12-12, 시안 `header-logo`)**. 로고가 없거나 읽는 중·실패, 다른 의원 보는 중이면 `LogoMark` 24 + 의원 이름(subtitle 600, 넘치면 말줄임. 768px 미만 body 600)
  - 오른쪽: 한국 시각(`KstClock`, small muted, 768px 미만 숨김) · 계정 단추. 사이 16px
  - `[서비스 이름]`과 세로 구분선이 없다. 서비스 이름이 정해질 때까지 로고 옆에는 의원 이름만 둔다
- **계정 단추**: 작은 보조 단추(32px) 모양에 사람 아이콘 16 + 이메일 + 아래 화살표. 이메일 칸은 768px 이상에서 최대 240px(`md:max-w-60`)이고 그보다 길 때만 말줄임이다. 메뉴는 `ds.layer`, 폭 240px. 768px 미만은 44×44 아이콘 단추(테두리 없음, `aria-label`에 이메일)
  - 메뉴 항목: 관리자만 첫 항목 [가입 승인](`/admin`, 꾸밈 `userCheck` 16 `ink-2`, 숫자·칩 없음) → [로그아웃](꾸밈 `logout`). 관리자 화면은 탭이 아니라 이 항목으로 간다
  - 열면 첫 항목에 초점, ↓↑로 항목 사이를 돈다(끝에서 처음으로). Esc·Tab·바깥 누름은 닫는다. 메뉴 층은 나타날 때만 움직인다('움직임')
- **보는 중 띠**(admin-view, 관리자가 다른 의원을 볼 때 — `ViewBand`): 붙는 묶음 맨 위, 44px, `warning-soft` 바탕 + 아래 1px `line`, 안쪽은 위쪽 띠와 같은 1280 폭·좌우 24px·사이 8px. 눈 아이콘(`eye`) `warning` · `{의원 이름}`(600) `보는 중 · ` `읽기만`(600 `warning`) · 안내 `· 예약·환자·청구 탭과 저장·고치기 단추는 숨겼어요 · 병원 문구는 고칠 수 있어요`(small `ink-2`) · 오른쪽 끝 [내 의원으로](`ds.button.secondarySmall`). 띠가 있으면 묶음이 45px 길어진다(본문 건너뛰기 자리 102 → 147px). 관리자 화면(`/admin`·`/admin/compare`)에서는 띠가 없다. 보는 동안 머리 이름·탭 이름은 보는 의원, 계정 단추·메뉴는 내 메일·내 의원 그대로, 탭 띠에서 청구·환자·예약이 빠진다
- **보는 의원 단추·판**(관리자만, 데스크 없음 — `ViewPicker`): 머리 오른쪽 시계 왼쪽, 눈 아이콘 + `보는 의원` + 아래 화살표, 평소 `ds.button.secondarySmall` · 보는 중 `ds.button.accentOutlineSmall`(켜짐). 판은 계정 메뉴와 같은 `ds.layer`(폭 320·안쪽 4): 제목 `다른 의원 보기`(small 600) · 설명(caption `muted`) · 찾기 칸 36px `의원 이름으로 찾기` · 목록 최대 340px 안에서 내림(위 1px `line`) — 묶음 이름 `내 의원` / `다른 의원 {n}곳`(caption 500 `muted`), 줄 36px = 이름 + 오른쪽 지역(caption `muted`), 지금 보는 의원은 체크 `accent` + `accent-strong` 600, 없으면 `찾는 의원이 없어요`. 고르면 확인 창 없이 바로 바뀐다(새로 연다). 바깥 누름·Esc로 닫힌다. 폰 전용 모양은 따로 없다
- **탭 줄**: 44px(모든 폭), `surface`, 아래 1px line. 1024px 이상에서 위쪽 띠와 같은 폭·여백이다. 첫 탭은 줄 한 곳의 `[&>:first-child]:-ml-3`으로 모든 폭에서 왼쪽으로 12px 당겨, 첫 탭 글자가 로고 왼쪽 끝과 맞는다
  - 순서와 주소(13개, `components/shell/menu.ts`의 `MENU`): 대시보드 `/dashboard` · 통계 `/stats` · 청구 `/claim` · 고시·공지 `/notices` · 환자 `/patients` · 매출 `/revenue` · AI 리포트 `/ai-report` · 서식 `/forms` · 직원 `/staff` · 업무일지 `/worklog` · 재고 `/inventory` · 주소록 `/contacts` · 설정 `/claim/setup`(비트 PC 연결 화면). 관리자 탭과 세로 구분선이 없다(관리자 화면은 계정 메뉴 [가입 승인])
  - 화면이 아직 없는 탭(고시·공지, 직원, 재고)은 그 주소의 준비 중 화면으로 간다(아래 '빈 상태'). `MENU` 항목마다 `ready`가 있고 대시보드·통계·청구·환자·매출·AI 리포트·서식·업무일지·주소록·설정만 `true`다. 기능에 화면이 생기면 `menu.ts`·`components/dashboard/briefing/features.ts`·`components/common/notReadyFeatures.ts`와 그 주소의 페이지를 같이 바꾼다
  - 지금 탭은 `menu.ts`의 `currentMenuLabel`이 정한다: 탭 주소 가운데 가장 길게 맞는 것이 이긴다. `/claim`·`/claim/…`은 [청구], 비트 PC 연결 `/claim/setup`은 [설정](`/claim`보다 길게 맞는다). `/admin`에서는 지금 탭이 없다
  - 탭이 넘치면 어느 폭에서나 탭 띠가 옆으로 밀린다(얇은 스크롤바, 관리자 탭은 1024px에서도 넘친다). 지금 탭과 키보드 초점이 간 탭이 보이게 띠만 민다
- **[전체 메뉴]**(1024px 미만, tab-frame AC-303.5 "메뉴 단추 없음"을 대체, 768px 폭도 같다): 탭 띠 오른쪽 끝, 띠 밖에 단추(44px, 왼쪽 1px `line`, `accent` 600, 꾸밈 `chev`, `aria-expanded`·`aria-controls`). 1024px 이상에서는 보이지 않는다(`lg:hidden`)
  - 누르면 탭 줄 바로 아래 판(`surface`, 아래 1px `line`, `shadow-float`): 머리 "모든 탭 13개" · "준비 중 n개"(small muted, 숫자는 `MENU`에서) → 2칸 목록(`ul`) 링크 13개(`MENU` 순서, 44px). 지금 탭은 `aria-current="page"`(`accent-strong` 600 + 왼쪽 2px `accent` 막대), 준비 중 탭은 `neutral` 칩 "준비 중"
  - 단추를 다시 누름·Esc(초점은 단추로)·판 안 링크 누름·판 밖 누름·경로 바뀜에 닫힌다. 판은 나타날 때만 150ms 흐림 → 보임이고 꺾쇠는 180° 돈다
- **누른 탭 먼저 + 불러오기 줄**: 지금 경로와 다른 탭(또는 [전체 메뉴] 판 링크)을 누르면 그 탭이 바로 지금 탭 모양(`data-pending="true"`)이 되고, 탭 줄 맨 아래에 `aria-hidden` 2px `accent` 불러오기 줄이 차오른다('움직임'). `aria-current`는 경로가 바뀔 때 옮겨지고 그때 `data-pending`과 줄이 사라진다. 지금 탭을 다시 누르면 아무것도 바뀌지 않는다. 불러오는 동안 본문은 `(app)/loading.tsx`(`role="status"` 안 화면 읽기 글자 "화면을 여는 중이에요"만)

| 탭 상태 | 모양 |
|------|------|
| 기본 | 좌우 12px, body 500, `ink-2` |
| 올림 | 글자 `ink`(색 150ms, '움직임') |
| 지금(`aria-current="page"`) · 누른 탭(`data-pending="true"`) | `ink` 600 + 아래 2px `accent` 밑줄(좌우 12px 안쪽) |

- 모든 탭은 링크(`next/link`)다. 준비 중 탭도 기본 모양이다(흐린 글자·누를 수 없는 단추·"준비 중" 툴팁이 없다). 준비 중인지는 [전체 메뉴] 판의 칩, 대시보드 기능 목차의 상태 글자와 준비 중 화면이 알린다

- **본문**(`<main id="main">`): **바탕 A** — 모든 앱 화면이 흰 바탕(`surface`) 한 장이다. 뿌리 `div.app-ui`와 `main`이 `bg-surface`이고 바깥 회색 판(`canvas`)이 없다. 페이지가 `data-page-surface`를 달지 않는다(tab-frame AC-303.6·AC-307.8 대체) (ui-90, 총괄 결정)
  - 1280 감싸개, 좌우 24·위 24·아래 48(768px 미만 16·16·32)은 그대로다

## 대시보드 (`/dashboard`, 1안 오늘 브리핑)
- 기준: ui-90 시안 `docs/mockups/ui-90/app/`(`gen.py` `dash_body`·`STEPS5`·`FEATS`). ui-90이 바꾸지 않은 모양 값(토큰·클래스·글자 단계·간격·칸)은 tab-frame 시안 `docs/mockups/dashboard-home/index.html`과 메모 `docs/mockups/dashboard-home/notes.md`가 기준이다. 짜임·동작은 `specs/tab-frame/design.md` '대시보드 짜임'·'오늘 하루 분석 · 기간별 흐름 · 보고 문장'과 `specs/ui-90/design.md` '대시보드'
- 본문 바탕은 흰색(`surface`) 한 장이다(위 '앱 틀' 바탕 A, 모든 앱 화면이 같다). 패널 상자 없이 덩어리 사이를 위 48px + 1px `line-strong` + 20px(휴대폰 32 + 선 + 16)로 나눈다. 섹션 머리는 h2 title 600 + 옆 보조 글(small muted)
- 보조 글(숫자 칸 아래 글·안내 줄·섹션 옆 글)은 small(13px)이고, 글 덩어리는 최대 폭이 있다(시안 40em에 가장 가까운 4px 단위 폭 단계, 대괄호 값 없음)
- 위에서부터:
  1. **브리핑**: 날짜 줄 → 연결 전이면 큰 문장(h1 "비트 PC를 연결하면 오늘 숫자가 여기에 채워져요") · 안내 · [비트 PC 연결 시작](주 큰 단추, 화면의 주 단추) · 안심 줄, 오른쪽 칸에 연결 순서 5단계(칩·지금 단계 강조 없음). 연결 뒤면 원장님 보고 문장(h1 = 첫 문장) + [복사], 오른쪽 칸에 '지금 바로 쓸 수 있어요'(사전점검 · [비트 PC 연결 다시 확인], 둘째 줄 "…크롬에서 열려요.")
  2. **연결하면 바로 쓸 수 있어요** 한 줄(연결 전만): h2 + 옆 글 "삭감 예방 사전점검은 비트 PC를 연결한 뒤 열려요." 아래 줄 하나에 청구 탭 · 삭감 예방 사전점검 · 설명 · "청구 점검은 비트 PC의 크롬에서 열려요." · [비트 PC 연결부터](`/claim/setup`, 보조 + 꾸밈 화살표)
  3. **오늘 하루 분석**: 숫자 4칸(오늘 환자 수 · 신환 · 재진 · 지난주 같은 요일보다). 연결 전이면 h2 옆 `neutral` 칩 "비트 PC 연결 전", 칸마다 "–"(`muted`) + "연결하면 보여요", 아래 안내 한 줄
  4. **기간별 흐름**: 기간 단추(최근 7·30·90일, 처음 30일, 어제까지. 휴대폰 44px). 연결 전이면 그래프 대신 "연결하면 생기는 것 4가지"(subtitle 600 + 순서 목록 4개, 1024px 이상 4칸·칸 사이 1px `line`, 768px 미만 쌓기 + 안내 한 줄). 연결 뒤면 그래프 넷(환자 수 추이 · 신환 재방문율 · 요일별 환자 수 · 처방 상위)
  5. **기능 목차**: 탭 12개(대시보드 뺌). 옆 글 "n개 가운데 n개는 지금, n개는 연결하면 쓸 수 있어요"(n은 목차 자료에서 센다). 칸 하나 = 링크 하나(테두리 상자 없이 위 1px `line`). 상태 글자(`features.ts`의 `status`):
     - 통계·청구·환자·매출(`connect-first`): 연결 전 "연결 먼저"(`ink-2` 600 + 화살표) · 연결 뒤 "사용 가능"
     - AI 리포트·업무일지·설정(`ready`): "사용 가능"(`accent` + 화살표). AI 리포트 설명은 "지난달·작년 같은 달과 견준 월간 AI 보고"
     - 나머지(`soon`): "준비 중"(`muted`)
  6. 휴대폰 아래 단추(연결 전, 768px 미만만): 위 주 단추가 화면 밖으로 나가면 아래에 붙는 [비트 PC 연결 시작]
- 연결 전·연결 뒤는 자료 읽는 자리(`components/dashboard/summary/source.ts`) 하나로 정하고 판정은 `report != null`이다(`undefined`도 연결 전). 지금은 늘 자료 없음이라 연결 전 모양이다. 대시보드는 확장·도우미 연결 상태를 판정하지 않는다
- 칸: 1024px 이상 12칸(브리핑 왼쪽 1~7 · 오른쪽 9~12), 768~1023px 왼쪽 전체 폭(글 최대 32em) 아래에 오른쪽 칸, 768px 미만 한 줄로 쌓는다. h1은 늘 하나다
- 숫자는 받은 자료에서만 나온다. 자료가 없는 칸은 '빈 상태'대로다(지어낸 숫자 없음)

## 도구 단추 줄 (`components/patients/ToolRow.tsx`)
- 한 탭 안에서 도구를 고르는 줄이다. 기준은 환자 탭 승인 목업 `docs/mockups/patients/index.html`(`.tools`·`.tool`). 공용으로 모으기 전까지 기능 폴더에 둔다
- `<nav aria-label>` 안의 링크 목록이다. 고른 도구는 주소 쿼리로 남아 새로 고쳐도 같은 도구가 열린다. 주소에는 도구 이름만 넣는다
- 사이 8px, 페이지 제목 아래 12px. 단추 아래 도구 자리까지 24px(768px 미만 16px)

| 상태 | 모양 |
|------|------|
| 기본 | 36px(768px 미만 44px), 좌우 16px, 사이 8px, 4px 모서리, 1px `line-strong`, `surface`, body 500 `ink`, 아이콘 16 `ink-2` |
| 올림 | 바탕 `canvas`(색 150ms) |
| 고름(`aria-current="page"`) | 1px `accent`, `accent-soft`, `accent-strong` 600, 아이콘 `accent`. 색만이 아니라 굵기와 `aria-current`로도 보인다 |
| 누름 | 아래 1px |

- 768px 미만: 줄이 본문 좌우 여백까지 옆으로 밀린다(`-mx-4`·`px-4`, 스크롤바 숨김, 위아래 2px은 초점 고리 자리). 줄바꿈하지 않는다

## 환자 (`/patients`)
- 기준: 승인 목업 `docs/mockups/patients/index.html`(승인 기록 `docs/mockups/patients/README.md`). 목업 안의 이름·전화·숫자는 지어낸 예시이고, 화면에는 Worker가 만든 값만 그린다
- 제목(h1 "환자", title 600) → 도구 단추 줄 → 도구 자리. 도구는 **F/U 명단** · **정기 주사 문자 명단** · **문자 문구**이고 주소는 `?tool=followup|recall|messages`다. 없거나 모르는 값이면 F/U 명단이다. 이 탭의 도구 이름은 "재방문"으로 바꾸지 않고 "F/U 명단" 그대로 쓴다 **(사용자, 2026-11-01)**
- 문자 문구 도구는 환자 정보가 없어 어느 연결 상태에서나 같은 자리다. 아래는 두 명단 도구의 자리다

| 상태 | 도구 자리 |
|------|------|
| 확장 없는 곳·휴대폰 | 건수만: h2 "이 PC에서는 남은 건수만 볼 수 있어요" → 남은 수 둘(metric 600 + "명", 칸 사이·위아래 1px `line`, 768px 미만 한 줄씩) → "마지막으로 바뀐 때 …"(한국 시각) → 문자 문구 열기 |
| 건수 줄 없음 | 숫자 없이 "자료 없음"(subtitle 600) + "비트 PC에서 환자 탭을 열면 건수가 생겨요." |
| 건수 못 읽음 | 오류 카드 + [다시 불러오기]. '자료 없음'을 함께 보이지 않는다 |
| 도우미 없음·새 판 필요·끊김 | h2 "비트 PC 연결이 먼저예요" → 점 목록 둘(둘째 줄이 까닭) → [비트 PC 연결](주 큰 단추, `/claim/setup`) → 위 1px `line` 아래 문자 문구 열기 |
| 다른 창 작업 중 | 패널 카드(폭 520px): h2 "비트를 다른 창에서 읽고 있어요"(환자 탭 전용 글, 청구 화면 글을 쓰지 않는다) → [다시 확인](주)·[건수만 보기](보조) → 오류 번호. [건수만 보기]는 그 자리에서 건수만으로 바뀌고 [다시 확인]이 붙는다 |
| 불러오는 중 | 도구 머리(h2 subtitle 600 + 설명 small `muted`) → 위 1px `line` 아래 읽는 중 글 + 진행 "n/전체"(`accent-strong`, 정기 주사는 "n/전체 달") |
| 읽기 실패 | 도구 머리 → 오류 카드(최대 폭 720px) → [다시 불러오기](보조) + "다른 도구는 그대로 쓸 수 있어요." 실패한 종류의 도구에만 보인다 |

- 오류 글은 `lib/errors.ts`에서만 가져온다. 글이 없는 번호(도우미가 새로 준 번호)는 번호만 보인다
- 주소·화면 제목·브라우저 탭 이름에 이름·전화·차트번호를 넣지 않는다. 명단·연락 표시는 브라우저 저장소에 두지 않는다

## SAM점검 (`/claim/sam`, 청구 탭 안쪽 메뉴)
- h1 "청구" 아래 안쪽 메뉴(`ClaimNav`, 모양은 설정 탭 안쪽 메뉴와 같음): 청구메모 `/claim` · SAM점검 `/claim/sam`. 그 아래 안내 한 줄과 단추 묶음(청구 파일 · 통보서 · 처방별 상병)
- **청구 파일**: 도우미가 있으면 '이 컴퓨터의 청구 파일' 표(아직 안 보낸 파일 → 보낸 파일 → 보관된 파일, 안 보낸 파일은 미리 체크, 잠긴 파일은 못 고름)와 주 단추 [고른 파일 점검하기], 없으면 까닭 한 줄 + [다시 찾기] 아래에 차례 세 줄 + 놓는 자리(점선 1px). 시안 `docs/mockups/sam-check/folder.png`. 점검 뒤에는 파일 줄([엑셀 받기]가 주 단추) → 숫자 넷(명세서 · 확인 필요 · 알림 · 걸린 금액) → 왼쪽 까닭 목록, 오른쪽 고른 까닭의 고치는 법 · 근거 · 명세서 표
- **있어야 할 상병 칸**: 고른 까닭이 상병 때문이면 `canvas` 바탕 칸에 코드(600)와 이름을 늘어놓고, 늘 "환자에게 실제로 있는 상병일 때만 넣어 주세요."를 붙인다
- **처방별 상병**: 찾기 표(열 줄씩) → 올린 파일에 나온 처방 → 우리 의원 짝 → 깎인 적 있는 처방. 표의 근거는 "심평원 급여기준 · 식약처 허가사항 · 처방 부위로 맞춘 표 · 처방 이름으로 맞춘 표" 넷 가운데 하나를 꼭 적는다

## AI 리포트 (`/ai-report`)
- 부품은 `components/ai-report/`: `AiReportScreen`(상태·동작, 브라우저) · `ReportBody`(본문) · `UsageAside`(옆 칸) · `RedoDialog`(다시 분석 확인) · `reportClient`(읽기·분석 요청). 페이지(`(app)/ai-report/page.tsx`)는 서버에서 요청 때의 한국 날짜 `today`만 넘긴다(`force-dynamic`). 여백은 앱 틀이 주므로 화면은 여백 틀을 더 두르지 않는다
- 승인 시안: `docs/mockups/ai-report/index.html`(글꼴을 품어 1.1MB라 통째로 읽지 않는다). 명세는 `specs/ai-report-screen`
- 머리: h1 "AI 리포트" + 비교 줄 · 오른쪽에 달 고르기(앞·뒤 단추 사이에 달, 처음 달 `2026-01`) · 리포트가 있을 때만 [다시 분석]("분석 중"과 같은 단추). 숫자가 바뀌었으면 [다시 분석]이 주 단추
- 본문·옆 칸: 1024px 이상 12칸(본문 1~8 · 옆 칸 9~12, 옆 칸 왼쪽 1px `line`), 그보다 좁으면 본문 아래에 옆 칸(위 1px `line-strong`, 768~1023px에서는 옆 칸 안이 두 칸). 옆 칸은 "이번 달 AI 사용량"과 "AI에게 보내는 것"
- 본문 상태(위에 있는 것이 이긴다): 읽는 중 · 읽기 실패(오류 상자 + [다시 읽기]) · 분석 중(리포트 없음/있음) · 통계 없음(`E-AI-NO-DATA`, [통계 탭으로]) · 오류(리포트 없음/있음) · 리포트 있음(덜 찬 숫자·진행 중·숫자 바뀜 안내 상자) · 리포트 없음(빈 화면 [AI 분석])
- 달을 옮겨도 저장하지 않는다: 고른 달은 화면 상태에만 있고 주소에 넣지 않는다. 새로 고치면 지난달로 돌아온다
- 오류 상자는 `ErrorCard`를 쓰고, 답은 글자로만 그린다(HTML 금지)

## 인증 화면
- `AuthFrame` 하나가 틀이다. 어느 모양이든 `<main>`이 하나, `LogoMark`가 하나다. 로고는 처음 화면 링크다(`<a href="/" aria-label="처음 화면으로 가기">`, 누름 영역 44px 이상, 안쪽 초점 고리)
  - **한 칸**(가입 신청·승인 대기·거절·오류): `surface` 바탕, 가운데 480px(768px 미만 좌우 16px). 맨 위 줄 `<header>` 72px(768px 미만 56px)에 `LogoMark` 28 + 오른쪽 `headerEnd`. 로고 왼쪽 끝과 본문 왼쪽 끝이 같다. 띠 테두리가 없다
  - **두 칸**(로그인, 1024px 이상 반반): 왼쪽 `surface`에 반의 80% 폭 칸(위 로고 · 가운데 본문 최대 480px · 아래 소개 줄 caption muted). 오른쪽 `<aside aria-label="미리보기">`(`canvas`, 왼쪽 1px line)에 `LoginAside`(`LoginPreview` 탭 둘 + `FeatureCards`). 본문과 aside는 같은 `.ln-zoom`으로 큰 화면에서 같은 비율로 커진다. 1024px 미만은 한 칸(최대 400px)이고 aside와 소개 줄을 숨기며 로고를 24px로 줄인다
- 카드 상자가 없다(로그인 오른쪽 미리보기는 예외). h1은 heading-m → heading(768), 로그인만 1024px 이상 display
- 문구는 시안 `docs/mockups/ui-90/entry/screens.mjs`(`loginForm`·`loginPC`·`loginPhone`·`signupBody`·`pendingBody`·`rejectedBody`) 그대로다
- 기다리는 단추는 `aria-busy="true"` + 글자 바꿈이다(위 '단추' 기다림): [구글로 시작하기] → "구글로 넘어가는 중…", [가입 신청] → "보내는 중…", [상태 다시 확인] → "확인 중…". 기다리는 동안 다시 눌러도 다시 부르지 않는다
- **로그인**(1024px 미만): h1 "로그인" → 안내 → (오류 카드) → [구글로 시작하기](구글 단추, 전체 폭) → 개인정보 안내 줄(위 1px line, 방패 16) → 승인 안내(small muted)
- **로그인 PC**(1024px 이상, 사용자 2026-12-13, `specs/login-report`): h1 두 줄 "오늘의 마감과 / 내일의 예약까지." → 설명(lead) → (오류 카드) → 파란 구글 단추(`googleLarge` + `lg:` 덧칠, accent 바탕·48px·lead) → 승인 안내(small muted, 단추 바로 아래) → 개인정보 안내 줄. 폭마다 다른 글은 `lg:hidden`·`max-lg:hidden`으로 하나만 보인다
  - 오른쪽 탭 상자 `LoginPreview`(탭 줄 44px + 칸 420px, 두 칸 높이가 같다): [의원 통계](`NumbersShow`, 처음) · [원장님 보고 예시](`numbers/DirectorReport`, 누르면 바로, 움직임 없음). 보고서 글은 예시 자료에서 계산하고 문서 말투("-니다")를 쓴다 — 로그인 화면에서 여기만 예외다
  - 탭 상자 바깥 아래 `FeatureCards` 카드 둘(청구메모 자동입력 · 환자 알림톡 "연동 예정"). 탭·장이 바뀌어도 그대로이고 누르는 것이 아니다
  - 로그인 전 글에 특정 EMR 업체명을 쓰지 않는다
- **로그인 없이 체험해 보기**(`specs/demo`, 시안 `docs/mockups/demo/`): 승인 안내 아래 보조 큰 단추(전체 폭, PC는 구글 단추와 같은 48px · lead) + 설명 한 줄(small muted). 앱 안 브라우저에서도 보인다. 체험 화면은 진짜 화면과 같은 모양이고, 여는 중은 앱의 불러오는 중 뼈대, 통로를 못 바꿨을 때는 한 칸 `AuthFrame` 안 오류 카드(`E-PAGE-FAILED`) + [다시 시도] · [로그아웃]이다
- **설정 '체험판에 보이는 탭'**(`specs/demo`, 시안 `docs/mockups/demo-tabs/`): 주 관리자에게만, 설정 맨 아래 '관리자만 보는 탭' 바로 다음. 두 칸은 같은 부품(`TabChecks`)이고 체크의 뜻만 다르다 — 이 칸의 체크는 '보임'이다
  - 구글 G는 흰 단추에서는 흰 사각형 안에 넣지 않고, PC의 파란 구글 단추에서만 흰 칸 28px 안에 둔다. 앱 안 브라우저 안내 상자는 `canvas` 바탕에 테두리가 없다
- **단계 표시**(`Stepper`, 가입 신청·승인 대기): `<ol aria-label="가입 단계">` 3단계, 사이 연결선(24px·1px `line-strong`, 768px 미만 10px)
  - 끝난 단계: `accent-soft` 칸 + accent 체크, 화면 읽기 "끝남"
  - 지금 단계: `accent` 바탕 흰 번호, 글자 ink 600, `aria-current="step"`
  - 다음 단계: 1px `line-strong` 테두리, muted 번호
- **가입 신청**: 단계 → h1 → 안내 → 폼(칸 사이 20px, 첫 칸 이름 "의원 이름", [가입 신청] 주 큰 단추 전체 폭) → [다른 계정으로 로그인](글자 단추, 폼 밖 아래). 칸 오류 글의 이름표도 "의원 이름"이다(`lib/auth/signup.ts`)
- **승인 대기·거절**: 상태 줄(warning 칩 "승인 대기" 또는 negative 칩 "승인되지 않음" + "<신청일> 신청") → h1 → 안내 → "보낸 신청 내용"(h2 small 600 muted + `<dl>`, 줄마다 96px 이름, 줄 아래 1px line, 신청일 줄 없음) → 주 큰 단추 하나
  - 승인 대기: h1 "신청을 확인하고 있어요", 보낸 신청 내용 4줄(의원 이름·신청자·구글 계정·연락처), [상태 다시 확인]. 누른 뒤 아직 대기면 결과 줄(`role="status"`, `Icon clock` + "아직 승인 전이에요 · <오전|오후 h:mm> 확인", 한국 시각)
  - 거절: h1 "가입이 승인되지 않았어요", 안내 → "관리자 메일: <관리자 메일>"(아래 '문구' 설정값) + [주소 복사](보조 작은, 결과 "복사했어요"/"복사하지 못했어요. …") → 보낸 신청 내용 2줄(의원 이름·구글 계정) → [다른 계정으로 로그인](주 큰)
  - [로그아웃]은 위 줄의 글자만 단추 하나뿐이다 **(사용자, 2026-10-30)**

## 관리자
- h1 위 작은 "관리자" 표시(`Icon userCheck` 14 + small muted) → h1 "가입 승인"(title) → 안내(ink-2, 시안 40em에 가장 가까운 최대 폭 단계) → 화면 안 탭(40px, 아래 1px line): 대기 · 승인 · 거절 + 개수(글자, muted 500). 지금 탭은 ink 600 + 2px accent 밑줄, `aria-selected="true"`
- 동작 칸 맨 끝(clinic-remove): [숨기기](보조 작은 단추) → [삭제](같은 모양에 글자만 `negative`, 주 관리자에게만). 내 의원 · 주 관리자 의원 줄에는 없다. 숨긴 줄은 표 · 개수에서 빠지고, 표 아래 12px [숨긴 의원 N곳 보기]로 펴면 표 맨 아래에 흐리게(동작 칸을 뺀 칸마다 `opacity-60`) [다시 보이기] · [삭제]만 보인다. 삭제 확인 창은 확인 창 모양 + 이름 칸(`ds.field`)이고 의원 이름을 똑같이 적어야 [삭제]가 눌린다. 동작 칸 폭은 승인 탭 352px(표 최소 1904px), 대기 · 거절 탭 280px(표 최소 960px)
- 표는 패널 틀 없이 본문 위에 바로 둔다(`surface`, 위아래 1px line, 모서리 없음). 몸 줄 56px
  - 칸: 신청일(muted 고정폭) · 의원 이름(600) · 신청자 · 이메일(ink-2) · 연락처(ink-2 고정폭) · 동작(오른쪽). 표 머리도 "의원 이름"이다
  - 칸 폭은 정해 둔다(대기 · 거절 표 최소 폭 960px — 더 좁은 화면에서는 표만 옆으로 밀린다). 1024px 이상: 신청일·신청자 120 · 연락처 150 · 동작 280, 글 칸(의원 이름·신청자·이메일)은 넘치면 말줄임 + `title`
  - 768~1023px: 신청일 116 · 신청자 80 · 연락처 136으로 줄이고(동작은 280 그대로), 글 칸은 말줄임 대신 줄바꿈한다(터치·키보드로도 전체 값을 보고 [승인]을 누른다)
  - 동작: 대기 [승인](강조 테두리 작은) · [거절](보조 작은) / 거절 [되돌리기](보조 작은) / 승인 [관리자로 정하기]·[관리자 빼기](보조 작은)·내 줄 `내 계정`(small muted)·남이 보는 주 관리자 줄은 빈칸
- 768px 미만: 표 머리를 숨기고 줄마다 세로로 쌓는다(본문 좌우 끝까지 닿는 띠, 줄 사이 1px line, 안쪽 12px 16px)
  - 의원 이름 + 오른쪽 신청일 → "신청자 · 이메일" → 연락처(비면 "—") + 오른쪽 단추들(44px)
  - 화면 안 탭은 44px

## 오류 카드·확인 창
- **오류 카드**(`ErrorCard`): `negative-soft` 바탕, `rounded-control`, 테두리 없음, 안쪽 12px 16px
  - 아이콘 16px(negative) + 무엇이(small 600 negative) · 어떻게 고치나(small ink-2) · "오류 번호 E-…"(caption `ink-2`, 고정폭)
  - 문구는 `lib/errors.ts` 한 곳이다
- **오류 화면**(`app/error.tsx`, 탭 이름 "오류 · 병원 업무 도구"): 한 칸 `AuthFrame` 안에 위에서부터 `negative` 칩(`Icon stop` 12 + "문제가 생겼어요") → h1 "화면을 열지 못했어요"(`errorInfo('E-PAGE-FAILED').what`, heading-m → heading) → 안내(`.fix`) → "오류 번호 E-PAGE-FAILED"(`ink-2` 이상) · "관리자 메일: <관리자 메일>"(아래 '문구' 설정값) → 단추 줄 셋([다시 시도] 주, 새로 열기 · [대시보드로] 보조, `/dashboard` 링크 · [로그아웃] 글자만 기본 `ds.button.ghost`, 사이 8px, 단추마다 `flex-[1_1_160px]`)
  - 빨간 오류 카드를 쓰지 않는다. h1은 하나다. Next가 넘긴 오류 내용(message·digest·stack)을 그리지 않고 저절로 다른 주소로 보내지 않는다
- **없는 주소 화면**(404, `components/common/NotFoundScreen.tsx`, 탭 이름 "찾는 화면이 없어요"): 열려던 주소는 `RequestedPath`(`usePathname()`의 경로만, 쿼리·해시 없음, 고정폭, `break-all`)가 글자로만 보인다
  - 앱 안(`(app)/[...rest]` → `notFound()` → `(app)/not-found.tsx`, 앱 틀 안): 패널 하나(`ds.panel`) 안에 `neutral` 칩 "없는 주소" → h1 "찾는 화면이 없어요"(title) → "주소가 바뀌었거나 잘못 적힌 것 같아요. 위 탭에서 가려는 화면을 고르거나 대시보드로 가 주세요." → "열려던 주소" + 경로 → [대시보드로 가기](`/dashboard`, 주 큰, 휴대폰 전체 폭). 상자 안 상자가 없다
  - 밖(뿌리 `not-found.tsx`, 한 칸 `AuthFrame`): 칩 "없는 주소" → h1 "찾는 화면이 없어요"(heading-m → heading) → "주소가 바뀌었거나 잘못 적힌 것 같아요. 처음 화면에서 다시 시작해 주세요." → 열려던 주소 → [처음 화면으로](`/`, 주 큰) · [로그인](`/login`, 보조 큰). Supabase·문지기·`fetch`를 쓰지 않는다(로그인 안 한 사람의 없는 주소는 지금처럼 middleware가 `/login`으로 보내므로 안전망이다)
- **확인 창**: `ds.layer`, 폭 400px, 안쪽 24px, 뒤 가림막 ink 36%. [취소] 보조 · [거절] 위험(768px 미만 나란히 반씩 44px)

## 랜딩 짜임
- 스타일링은 CSS Modules다(ADR-014). 값은 `:root` 토큰을 `var()`로만 쓴다. 공통 모양은 `components/landing/base.module.css` 한 곳에 둔다
  - 요소 초기화(`h1`·`p`·`a` 등)는 `@layer base { }` 안에 둔다. 그래야 랜딩에 놓인 Tailwind 부품(미리보기·차트)의 클래스가 이긴다
  - `.root`(surface·ink·`var(--font-ui)`·body 14/22·고정폭 숫자·`keep-all`) · `.wrap`(최대 1200 + 좌우 gutter) · `.grid`(1024px 이상 12칸, 사이 24) · `.sec`(위아래 48 → 64 → 96) · `.secCanvas`(canvas 띠) · 글자 단계(`.tDisplay`·`.tHeading` …) · 단추(`.btn*`) · 칩(`.chip*`)
  - 숨김 도우미: `.pcOnly`(768px 미만 숨김) · `.phoneOnly`(768px 이상 숨김) · `.srOnly`. `display: none`이라 화면 읽기에서도 빠지므로 휴대폰·PC에 다른 문구를 두어도 두 번 읽히지 않는다. `!important`는 이 둘에만 쓴다
  - 쓸 수 있는 값(규칙 시험 `landing/rules.test.ts`): 색 `var(--토큰)`·`transparent`·`currentColor`·`inherit` / 글자 `var(--fs-*)`·`var(--lh-*)`, 굵기 400·500·600, 자간 `0`·`var(--ls-*)` / 모서리 `0`·`var(--r-*)` / 길이는 간격 단계·72·80px·`%`·`auto`·`var(--gutter*)`. `box-shadow`·`filter`·`@keyframes`·`animation`이 없다
  - 전환(`transition`)은 허용 목록(선택자 × 값)에만 있다: `.btn`의 `background-color 150ms, border-color 150ms, color 150ms, opacity 150ms, transform 150ms`(누름 `.btn:active:not(:disabled)`은 `transform: translateY(1px)`, 올림은 주 `accent-strong` · 보조 `canvas`), 메뉴 링크(`SiteHeader.module.css`)·로고 링크의 `color 150ms, opacity 150ms`. `transition: all`·150ms 밖 시간·`transition-delay`·그 밖 선택자의 `transition`은 규칙 시험이 잡는다(ui-90이 tab-frame AC-313.4 "랜딩 규칙 시험 고치지 않음"을 대체)
- 페이지: `.root` 하나 안에 건너뛰기 링크(`<a href="#main">본문으로 건너뛰기</a>`, 첫 조작 요소, 키보드 초점일 때만 보임) → header → `<main id="main">`(섹션 6개) → footer
- 섹션은 6개이고, canvas 띠는 `#ai`·`#privacy` 둘뿐이다. 나머지는 흰 바탕이다

| 섹션 | 바탕 | 칸(1024px 이상) | 내용 |
|------|------|------|------|
| `#top` 히어로 | 흰 | 글 1~5 · 미리보기 6~12 | 소개 줄 · h1 "숫자로 보는 우리 의원" · 안내 · [구글로 시작하기](주 44) [AI 분석 보기](보조 44) · 약속 3줄 → `DashboardPreview` |
| `#ai` | canvas | 글 1~4 · 리포트 5~12 | 머리 "AI 리포트 탭" · h2 · 안내 · 약속 4개(`dl`, 시안 `AI_POINTS`) → AI 리포트 패널("10월 AI 리포트" + `neutral` 칩 "예시" + 항목 3개 `AI_ITEMS`, 위 맞춤). 채팅 칸이 없다 |
| `#ortho` | 흰 | 제목 1~6 · 안내 7~11 | 비교표(PC 표 / 휴대폰 표, 같은 배열 하나에서 그림, 시안 `ORTHO`, "F/U" 대신 "재방문") |
| `#features` | 흰(위 1px line) | 01 1~6 · 목록 8~12 | h2 "매일 하던 일을 한곳에 모아요" · 안내 → 왼쪽 "01 · 청구 · 삭감 예방 사전점검"(small 600 `accent`) + `positive` 칩(`Icon check` + "쓸 수 있어요") · h3 · 설명 · 사전점검 예시 패널 하나("10월 28일 사전점검" "예시" · "환자 32명 점검" · 표 3줄) / 오른쪽 목록 `ol` 02 환자 통계 · 03 매출·재고 · 04 직원·업무일지(각 `neutral` 칩 "준비 중"). 휴대폰은 01~04 목록 하나(시안 `FEATURES`의 `phone` 글) |
| `#privacy` | canvas | 글 1~8 · 0건 10~12 | 0건 · 흐름 상자(병원 PC · 브라우저 → 서버 → AI 분석) · 약속 4개 |
| `#how` | 흰 | 글 1~5 · 단계 7~12 | h2 · 안내 · [구글로 시작하기] · 3단계 `ol` |

- 히어로 위아래 여백 32/48 → 48/64(768) → 64/96(1024). 장식(격자·원형 빛·반짝이)이 없다
- **위쪽 메뉴**: 위에 붙어 따라온다(`surface`, 아래 1px line, 56 → 64px). 로고 링크(`LogoMark` 24 + 화면 읽기 "맨 위로") · nav(AI 분석 · 기능 · 개인정보 보호 · 시작 방법, 768px 이상, body 500 ink-2, 사이 24) · [구글로 시작하기](주, 32 → 36px)
  - 로고 초점 고리는 안쪽(-2px)이다. 섹션 `scroll-margin-top`은 72 → 80px라 메뉴에 제목이 가리지 않는다
- **바닥글**: 위 1px line, 위아래 24px. `LogoMark` 18 + "통증 의원 관리자를 위한 AI 업무 도구"(caption muted) · 오른쪽 "© 2026". 링크가 없다
- [구글로 시작하기]는 메뉴·히어로·`#how`에 하나씩 3개이고 모두 `/login`으로 간다
- 약속 띠·시작하기 섹션·히어로 숫자 순환·작은 카드는 없다. 약속은 히어로 안 목록이 되었고, 시작하기는 `#how`에 합쳤다
- 랜딩은 아무것도 받지 않는다(입력·폼 없음). 로고 밖 svg는 꾸밈(`aria-hidden`, `currentColor`)이다

## 인센티브 치료 항목 (`/staff/pay?part=incentive`)
- 기준: 승인 시안 `docs/mockups/incentive-items/index.html`, 명세 `specs/incentive-items`. 사람 · 금액은 지어낸 것이다. PC 모양만 둔다(좁으면 표 칸만 옆으로 밀림)
- **이달 실적**: 도구 줄 오른쪽 [인센티브 규칙 고치기](보조) · [치료 항목 · 가격 · % 고치기](주) → 안내 → 치료 종류마다 카드(머리에 종류 이름 · "인센티브 합계", 표는 사람 × 항목, 머리 칸에 항목 이름과 가격, 건수 칸 64px + "건" + 그 사람 %) → '사람별 합계' 카드 → 건당 · 매출의 % · 고정 수당 표(그런 규칙이 있는 사람만)
- 적은 건수 칸은 다른 실적 칸과 같은 노란 칸(`warning-soft`). %를 안 적은 칸은 "% 없음"(`warning`)
- 저장된 달이 지금 항목 표와 다르면 노란 안내 줄과 [지금 항목으로 맞추기]. 누르면 그 줄 안에서 한 번 묻는다
- **고치기**: 종류마다 카드(이름 칸 · [종류 삭제] → 하는 사람 단추 → 항목 표). 칸은 눌러 바로 고치고 나가면 저장한다. 사람 단추는 둥근 끝(`rounded-full`), 켜지면 `accent-soft` 바탕 + `accent` 테두리. 지우기 · 사람 빼기는 그 자리에서 묻는다(`AskRow`)

## 주소록 (`/contacts`)
- 기준: 승인 시안 `docs/mockups/contacts/`(`index.html`·`notes.md`), 명세 `specs/contacts`. 화면은 `components/contacts/ContactsScreen.tsx`(상태) + `parts/`(목록·자세히·판·칸) + `import/`(엑셀 올리기·미리 보기)
- 주소록: 폰 전용 모양 없음(사용자 규칙 2026-11-21), 두 칸 틀 최소 720px은 제 감싸개 안에서 옆으로(`min-w-180` + 감싼 칸 `overflow-x-auto`). 목록 칸은 1024px 미만 300px · 이상 360px, 자세히 두 칸은 1200px 이상. 번호 누르기만 기기로 가른다(터치 = 전화, 마우스 = 복사)

## 휴대폰 (768px 미만)
- 한 줄 배치다. 글자는 `-m` 단계(heading-m·display-m)를 쓴다
- 누름 영역은 44px 이상이다: 단추·입력·탭·계정 단추·글자 단추. 랜딩 메뉴 단추는 32px 모양에 44px 누름 영역(`::after`)을 준다
- 입력 글자는 16px다(아이폰 확대 방지)
- 랜딩 위쪽 메뉴는 한 줄(로고 · 단추)이고 nav를 숨긴다. 메뉴 서랍·햄버거 단추가 없다
- 앱 위쪽 띠는 48px(로고 + 의원 이름, 시각 숨김, 계정은 44×44 아이콘 단추)다. 탭 줄은 옆으로 밀리고 오른쪽 끝에 [전체 메뉴] 단추가 있다(1024px 미만, 위 '앱 틀'). 본문 좌우 16px·위 16px
- 랜딩 글자 단계: 히어로·섹션 안내는 lead(16), 기능 설명은 body(14), 소개 줄은 body 600(14)
- 휴대폰 전용 문구는 `.phoneOnly`, PC 전용은 `.pcOnly`로 둔다(랜딩 기능 목록 짧은 설명, 정형외과 휴대폰 표)
- 휴대폰에서 빠지는 것(예): 히어로 [AI 분석 보기]·약속 목록(한 줄 문구로 바뀜), AI 셋째 근거·약속 설명, 사전점검 예시 패널(01은 목록 첫 줄이 됨), 개인정보 흐름 설명·약속, 시작 단계 설명, 미리보기의 한 줄 밖 탭·Sparkline. 대시보드 휴대폰 모양(접는 연결 순서·아래 단추·숫자 칸 2×2)은 메모 `docs/mockups/dashboard-home/notes.md`를 따른다
- 확인 창 단추는 나란히 반씩 44px다
- 랜딩 390px 전체 높이는 5화면(4,220px) 이하다
- **앱 탭의 나란한 칸**(`phone-text`): 셋 이상 나란한 칸 · 한쪽이 140px 넘게 굳은 칸에는 접는 규칙을 같은 글에 함께 적는다 — 폰 `not-print:max-md:`, 태블릿까지 `not-print:max-lg:`(A4 종이도 768px보다 좁아 `not-print:`를 꼭 붙인다). 여러 칸을 차지하던 `col-span-n`도 함께 접고, 옆으로 미는 칸에는 `relative`(숨은 글이 새지 않게). 접지 않을 까닭이 있으면 `src/app/phoneText.test.tsx`의 `KEEP`에 적는다 — 없으면 시험이 막는다. 'PC 모양만'이라고 적힌 화면도 이 접는 규칙은 된다

## 아이콘·로고
- **아이콘**: `src/components/common/Icon.tsx` 한 곳, 22개(shield·lock·clock·cal·upload·user·chev·check·x·arrow·arrowDown·monitor·server·sigma·doc·stop·copy·userCheck·logout·info·reload·alert). `logout`은 계정 메뉴 [로그아웃]이 쓴다(ui-90 시안 그림). `info`·`reload`는 업무일지 비트 안내 줄·[지금 불러오기]가 쓴다(worklog 비트 표시 시안 그림). `alert`는 업무일지 잘림 안내가 쓴다(worklog-memo-font 시안 그림)
  - viewBox `0 0 16 16`, `fill="none"`, `stroke="currentColor"`, 선 1.5, `aria-hidden="true"`. 크기는 `size`(12·14·16)
  - 꼭 필요한 곳에만 쓴다. 아이콘만 있는 단추에는 `aria-label`을 준다
- **구글 G**: `src/components/common/GoogleMark.tsx`(48×48 viewBox, 상표 네 색). 구글 상표 색은 이 파일에만 있다
- **로고**: `src/components/common/LogoMark.tsx` 하나를 랜딩·앱 틀·인증 틀·미리보기가 같이 쓴다. 병원 십자 C③(둥근 네모 테두리 안에 꽉 찬 둥근 십자) **(사용자, 2026-10-30)**
  - 색은 고정이다: 테두리 `#14C8BA`, 십자 `#6D5DF5`. 강조색 하나 규칙의 **유일한 예외**다
  - 크기: 랜딩 메뉴 24 · 바닥글 18 · 미리보기 18 · 앱 틀 24 · 인증 틀 28(로그인 좁은 화면은 클래스로 24)
  - 빨강은 쓰지 않는다. 적십자 표장은 「대한적십자사 조직법」으로 사용이 제한된다

## 문구
- 문구는 ui-90 시안 소스의 글자 그대로다(HTML 태그·`nw()` 감싸개 빼고, `specs/ui-90/design.md` '기준 시안과 문구 원천'). 시안에 없는 화면 글은 지금 컴포넌트 문구에서 말끝만 맞춘다
- 모든 문구의 말끝은 **"~요"**다. "니다."로 끝나는 문장을 쓰지 않는다 **(총괄, ui-90)**. 연결 뒤 원장님 보고 문장(`dashboard/summary/view.ts`)의 말투는 이번 범위 밖이다
- 우리 쪽은 "병원"이 아니라 **"의원"**("우리 의원", 칸 이름·표 머리 "의원 이름")으로, 전자차트는 **"EMR"**로 쓴다 **(사용자)**. "병원 PC"는 승인된 그대로 둔다
- 이름 하나: 설정 탭 화면·안쪽 메뉴·단추는 **"비트 PC 연결"**이다. "설치·연결 확인"·"[비트 연결]"을 쓰지 않는다. 청구는 연결 전까지 "연결 먼저", 빈 상태 문구는 '연결하면 바로 쓸 수 있어요'
- "F/U" 대신 "재방문"을 쓴다
- 관리자 메일(오류 화면·거절 화면)은 설정값이다: `adminContactEmail()`(`components/common/adminContact.ts`)이 환경 변수 `NEXT_PUBLIC_ADMIN_CONTACT_EMAIL`을 읽고, 앞뒤 빈칸을 뺀 값이 메일 모양(254자 이하)이 아니거나 비었으면 `admin@example.com`을 쓴다. 진짜 개인 메일을 코드·커밋에 적지 않는다(진짜 주소는 총괄이 정해 환경 변수로 넣는다)
- 빈칸은 자연스러운 문구로 바꾼다 **(사용자, 2026-10-30)**
  - `[금액]` → 예시 금액 + "예시" 표시
  - `[직원 A]` → "직원 1"
  - `[지난달]`·`[이번 달]` → "9월"·"10월"
  - `[서비스 이름]` → 숨김(이름이 정해질 때까지 로고 옆에는 의원 이름만)
  - `[이메일 주소]` → 뺌
- "예시" 표시 자리: 랜딩 미리보기 "예시 숫자", 로그인 통계 장마다·보고 예시 "예시 데이터", AI 리포트 "예시" 칩, 비교표 "예시" 줄·"예시 값", 사전점검 예시 패널 "예시"
- 개인정보 문구는 사실만 쓴다(plan.md §4·§6): "환자 개인정보는 절대 병원 PC 밖으로 나가지 않아요", "0건"
- 제목과 랜딩 약속 문구에 줄바꿈 태그를 넣지 않는다

## 움직임
- ADR-094(`specs/ui-mockb`): 시안 B 움직임 40개(`ui-fade` · `ui-grow` · `ui-pop` · `ui-slide` · `ui-glint` · `ui-lift` · `ui-cross` · `ui-pulse` · `ui-stretch` · `ui-gather` · `ui-progress` · `ui-trail` · `ui-roam` · `ui-word-light` · `ui-type` · `ui-caret` · `ui-depart` · `ui-arrive` · `ui-drop` · `ui-nav-in` · `ui-tab-in` · `ui-run-in` · `ui-expand` · `ui-dissolve` · `ui-mark-in` · `ui-sheen` · `ui-breath` · `ui-fill` · `ui-trace` · `ui-tip` · `ui-slot` · `ui-ring-fill` · `ui-fold` · `ui-flip` · `ui-verify` · `ui-checked` · `ui-ring-wave` · `ui-bloom` · `ui-halo` · `ui-toast`)가 더해져 `@keyframes`는 52개다. 트는 표시 · CSS 변수는 `specs/ui-mockb/design.md` §2 표 그대로이고, 모두 아래와 같이 `prefers-reduced-motion: no-preference` 블록 안에만 있다. 아래 ADR-093 줄 · 옛 줄은 이 이름들에서 ADR-094가 이긴다
- ADR-093(`specs/ui-glow`): 정한 움직임 이름은 `ui-rise`(등장, `data-rise`) · `ui-draw`(선 긋기, `data-draw`) · `ui-reveal`(로그인 머리말) · `ui-drift`(로그인 입자) · `ui-breathe`(로그인 바탕 빛) · `ui-leave`(로그인 나가기) 여섯과 탭 밑줄 `[data-tab-runner]`의 미끄러짐 전환이다. 모두 `globals.css`의 `@media (prefers-reduced-motion: no-preference)` 블록 안에만 있고 `!important`가 없다. 움직임 줄이기 기기에서는 하나도 시작하지 않는다(전역 끄기 규칙도 그대로)
- 아래 옛 줄(장식 움직임 · 숫자 순환 없음, 정한 이름 밖 keyframes 없음)은 지우지 않는다. 위 정한 이름과 머리말 숫자 한 번 세기(`CountUp`)에서만 ADR-093이 이긴다
- 장식으로 움직이는 것이 없다. 히어로 숫자 순환·장식 애니메이션·`animate-*`가 없고, `@keyframes`는 아래 '비트 읽는 표시' 둘과 통계 화면 셋(`st-donut`·`st-rise`·`st-in`, 아래 '통계 화면(first90)')·로그인 숫자 슬라이드쇼 하나(`ln-pulse`) 밖에 없다
- 모션 줄이기 전역 규칙(`globals.css`)은 그대로 둔다. 아래 짧은 반응과 비트 읽는 표시, 통계 화면 움직임, 로그인 숫자 슬라이드쇼도 이 규칙이 모두 끈다

### 짧은 반응 허용 (대시보드 1안부터, 사용자 2026-10-31 · 랜딩·인증까지 넓힘, 총괄 ui-90)
- 조작 요소만 누름과 올림에 짧게 반응한다
  - 앱·인증 화면: 단추·글자 단추·탭·[전체 메뉴]·기간 단추·목차 칸·계정 단추·메뉴 항목. 단추 반응은 `ds` 안에 있다(위 '단추')
  - 랜딩: `.btn`(바탕·테두리·글자 색·투명도·누름 1px)과 메뉴 링크·로고 링크(글자 색·투명도)만, 모두 150ms(위 '랜딩 짜임'의 허용 목록)
- 바뀌어도 되는 것: 색(`color`·`background-color`·`border-color`·`text-decoration-color`), 투명도(`opacity`), 작은 옮김(`translate`·`rotate`)
  - 옮김 크기: 누름 아래로 1px(`active:translate-y-px`, 시안 B `ds` 단추는 96.8% 줄임 `active:scale-[.968]`과 주 단추 올림 1px 위로 — ADR-094), 단추 안 화살표 오른쪽 2px(`group-hover:translate-x-0.5`), 접는 칸 꺾쇠 180°, 떠 있는 층이 나타날 때 위 4px(툴팁 아래 2px)에서 제자리
  - 바뀌면 안 되는 것: 크기·높이·폭·여백·글자 크기·그림자 크기. 내용이 펼쳐질 때 높이를 움직이지 않는다
- 시간: 150ms(Tailwind `transition` 기본값 `--default-transition-duration`, 곡선 기본값). 휴대폰 아래 단추가 올라올 때만 200ms(`duration-200`). 120~200ms 밖은 쓰지 않는다(아래 불러오기 줄과 비트 읽는 표시만 예외)
- 클래스: `transition`(기본 속성 목록)과 `duration-200`, 나타남은 `starting:` 변형. `transition-all`·`delay-*`·`ease-*` 임의 곡선·`animate-*`는 쓰지 않는다(비트 읽는 표시도 `animate-*`를 쓰지 않는다)
- 떠 있는 층(계정 메뉴·툴팁·[전체 메뉴] 판)은 나타날 때만 움직이고 닫힐 때는 바로 사라진다
- 그래프(`components/charts`)와 미리보기(`components/preview`)는 움직이지 않는다(통계 화면 차트 셋의 `motion`만 예외 — 아래 '통계 화면(first90)')

### 불러오기 줄 (예외 하나, ui-90)
- 탭을 누른 뒤 경로가 아직 그대로인 동안 탭 줄 맨 아래에 `aria-hidden` 2px `accent` 줄이 왼쪽에서 80%까지 700ms 동안 감속하며 차오른다(`scaleX`, `duration-700 ease-out`). 경로가 바뀌면 150ms에 사라진다(`delay-*` 없음)
- 이 700ms·감속 곡선은 `src/components/shell/LoadBar.tsx` 한 파일에서만 규칙 시험의 예외다. 다른 곳의 같은 클래스는 그대로 잡는다
- 모션 줄이기 기기에서는 전역 규칙으로 움직이지 않는다(그 자리에 서 있다가 사라진다)
- 모션 줄이기(`prefers-reduced-motion: reduce`)를 켠 기기에서는 모두 바로 바뀐다(전역 규칙)

### 비트 읽는 표시 (예외 둘, 사용자 2026-11-01, bit-dashboard AC-601.17)
- 비트 읽기가 3분까지 걸려 멈춘 것처럼 보이므로 대시보드의 이 두 표시만 계속 움직인다. 다른 곳에 쓰지 않는다
- `.bit-read-bar`: 저장 숫자 없이 처음 읽는 중의 막대. 4px `line` 띠 안에서 32% 폭 `accent` 조각이 왼쪽에서 오른쪽으로 1.6초마다 흐른다(왕복 없음, `ease-in-out`). 값이 없는 막대라 진행률을 보이지 않는다. 4px 띠라 띠와 조각의 모서리는 이 표시에서만 2px다
- `.bit-read-spin`: [다시 읽는 중] 단추 안, 글자 앞의 12px 도는 고리(`aria-hidden`). 800ms에 한 바퀴(`linear`). 도는 원이라 모서리는 이 표시에서만 50%다
- 위 2px·50%는 '모서리·선·그림자'의 두 가지(4px·8px) 밖의 값이고, 이 두 표시에만 해당한다. 다른 곳에 쓰지 않는다
- 값은 시안 `docs/mockups/bit-dashboard/css_extra.css`를 따른다. `@keyframes`는 `globals.css`의 이 두 표시에만 쓰고, 클래스는 `ReadStatus.tsx` 한 파일에서만 쓴다. Tailwind `animate-*` 금지는 그대로다(규칙 시험: `globals.test.ts`, `theme.test.ts` AC-202.4, `ui/classes.test.ts`)
- 모션 줄이기 기기에서는 전역 규칙으로 움직이지 않는다. 막대는 `accent` 40%의 전체 폭 띠로 서고(진행률로 읽히지 않게), 도는 고리는 그 자리에 멈춘다

### 로그인 숫자 슬라이드쇼 (예외, 사용자 2026-12-02, specs/login-numbers)
- 로그인 오른쪽 `LoginAside`의 `NumbersShow`(`src/components/auth/numbers/**`)만 움직인다. 예시 데이터 여섯 장이 4초마다 넘어가고, 장이 바뀔 때 큰 숫자가 0에서 끝 값까지 0.7초 올라가며 그래프가 그려진다(2판, 사용자 "너무 느리고" — 그래프 움직임 시간·지연도 약 0.6배). 머리 아래 진행 칸(남은 시간 칸)은 없고, 장은 아래 줄 [앞 장]·[다음 장]으로 넘긴다
- 큰 화면에서는 오른쪽 560px 칸과 왼쪽 본문(AuthFrame)을 `globals.css`의 `.ln-zoom`(CSS `zoom`, 폭·높이 @media 다섯: 1280·700 1.05배 ~ 2200·1100 1.8배)으로 통째로 키운다(2판, 사용자 "크기가 작아"). 움직임이 아니라서 모션 줄이기와 상관없다
- 움직임 클래스는 `globals.css`의 `ln-*`뿐이다(장 들어오기·선 펼치기·막대·폭·도넛 조각·칸 켜짐·나타나기 transition, 끝 점 깜빡임 `@keyframes ln-pulse`). `!important`가 없고, 모션 줄이기면 전역 규칙이 모두 끈다. 그때는 저절로 넘어가지 않고 [멈추기]가 없으며 숫자는 처음부터 끝 값이다
- 마우스를 올리거나 키보드 초점이 상자 안에 있거나 탭이 가려지면 멈춘다. 옆 탭 [원장님 보고 예시]를 보는 동안에도 멈추고, [의원 통계]로 돌아오면 보던 장부터 남은 시간을 잇는다(login-report). 다른 화면에는 이 움직임을 쓰지 않는다

## 통계 화면(first90)
사용자가 통계 화면 새 시안을 승인했다 **(사용자, 2026-11-14)**. 기준 시안은 `docs/mockups/first90/redesign.html`, 명세는 `specs/first90/design.md` 5절(5-1 토큰 · 5-2 규칙 예외 · 5-3 움직임 · 5-4 차트 기반)이다. 이 절의 예외는 아래 파일에만 해당하고, 다른 화면은 이 문서의 일반 규칙 그대로다.

- **예외 파일**: `src/components/stats/**`·`src/components/revenue/**`·`src/components/admin/compare/**`(의원 비교 — 통계 카드를 의원마다 나란히 그려 같은 통계 토큰, admin-view)(시험 파일 빼고)와 차트 넷 `src/components/charts/DonutChart.tsx`·`StackedBarChart.tsx`·`InlineBar.tsx`·`ChartLegend.tsx`(범례 색 표시). 그 밖의 파일(대시보드·미리보기·다른 차트·앱 틀·`src/app/(app)/stats/page.tsx` 포함)이 아래 클래스를 쓰면 규칙 시험이 잡는다
- **토큰**(`globals.css` `:root`에 더함, 지금 토큰 값은 그대로)
  - 바탕·글자·선: `--st-canvas` #F4F6F9 · `--st-ink` #172B4D · `--st-ink-2` #3B4A63 · `--st-muted` #5B6B82 · `--st-line` #E5EAF1 · `--st-line-2` #CBD3DF
  - 계열: 신환은 지금 `--accent`, 90일초진 `--st-f90` #0D9488, 재진 `--st-ret` #6B89BF, 참고 금액 `--st-ref` #B7791F · `--st-ref-2` #E9C98F, 주의 글자 `--st-warn-ink` #975A16. 옅은 노랑은 지금 `--warning-soft`
  - 시간대 칸 여섯 단계: `--st-h0` #F1F4F8 · `--st-h1` #DCE8FC · `--st-h2` #B5CEF8 · `--st-h3` #7FA9F1 · `--st-h4` #3F7BE6 · `--st-h5` #1D4ED8
  - 치료 현황 종이 오름: `--st-up` #C81E1E · `--st-up-soft` #FDECEC — 보고 탭 '주차별 치료 현황' 종이(InjWeekPaper)의 ▲에만 쓴다(그 종이의 ▼은 `--accent-strong`·`--accent-soft`). 한국식 오름 빨강·내림 파랑(2026-12-03 사용자). 다른 통계 칸의 늘어남·줄어듦은 `positive`·`negative` 그대로
  - 모서리·그림자: `--st-r` 14px(768px 미만 12px) · `--st-r-sm` 8px · `--st-card-shadow` `0 1px 2px rgb(23 43 77 / 0.04)`
  - 글자 크기: `--fs-st-15`·`17`·`18`·`22`·`34`·`40`(768px 미만 34 → 28, 40 → 34). 줄 높이 토큰은 없다 — `text-st-*`는 크기만 주므로 쓰는 곳이 `leading-*`을 함께 준다
  - 움직임 시간: `--st-t-toggle` 200ms · `--st-t-period` 300ms · `--st-t-first` 450ms(아래 움직임 규칙만 쓴다)
  - 768px 미만 값은 `globals.css`의 `@media (max-width: 767.98px) { :root { … } }` 한 곳에서만 바꾼다
- **허용 클래스**(예외 파일에서만)
  - 화면 폭 경계 넷: `min-[1100px]:` · `min-[1200px]:` · `max-[1200px]:` · `max-[380px]:`. 다른 경계(`min-[900px]:`·`min-[1280px]:`·`xl:` …)는 그대로 잡는다. Tailwind 4의 `max-[Npx]:`는 `width < N`이라 `max-[1200px]:`는 1200px 미만, `max-[380px]:`는 380px 미만이다(`min-[1200px]:`와 겹치지 않는다)
  - 모서리·그림자: `rounded-st`(카드) · `rounded-st-sm`(작은 칸) · `rounded-full`(스위치·꼬리표·바로가기 링크만) · `shadow-st-card`(카드만)
  - 글자 크기: `text-st-15`·`text-st-17`·`text-st-18`·`text-st-22`·`text-st-34`·`text-st-40`
  - 색: 위 st 색 19개의 `text-st-*`·`bg-st-*`·`border-st-*`(투명도 `/N` 포함). `fill-`·`stroke-`·`ring-`·`outline-` 같은 다른 쓰임은 잡는다 — svg는 `currentColor` + `text-st-*`로 칠한다
  - 움직임 이름 일곱(아래)
- **그대로 금지**(예외 파일에서도): 600 넘는 굵기(`font-bold`·`font-[700]` …)와 300 이하 굵기, 그라데이션(`bg-linear-*`·`from-*` …, 빗금은 svg), `animate-*`, `transition-*`·`duration-*`(200 밖)·`ease-*`·`delay-*`, 지어낸 숫자, 어두운 화면(다크 모드)
- **움직임**(`globals.css`, CSS만). 차트·통계 칸은 이름만 붙인다. 모션 줄이기 기기에서는 전역 끄기가 모두 끄고, 바탕 강조는 아예 없다. 탭·펼치기·단추 묶음은 움직이지 않는다
  - `st-donut`(도넛 svg, 조각은 `seg`): 처음 붙을 때 한 번 450ms, `stroke-dasharray` 0 → 제 길이(`@keyframes st-donut`). 다시 그려도(값만 바뀜) 되풀이하지 않는다
  - `st-move-period`: 기간을 바꾸면 높이·폭·`flex-basis`·`stroke-dasharray`·`stroke-dashoffset`이 300ms `ease-out`. 숫자 글은 바로 바뀐다
  - `st-move-heat`: 시간대 칸 바탕·글자 색 200ms
  - `st-move-toggle`: 스위치 손잡이 옮김(`transform`·`translate`) 200ms
  - `st-rise`: 빗금 막대가 붙을 때 아래에서 솟음(`scaleY` 0 → 1) 200ms(`@keyframes st-rise`)
  - `st-tag-in`: "참고 포함" 꼬리표가 붙을 때 투명도 200ms(`@keyframes st-in`)
  - `st-flash`: 매출 요약 칸 바탕 `accent-soft`. 부르는 쪽이 250ms 동안 붙였다 뗀다. `prefers-reduced-motion: no-preference` 기기에서만 보인다
- **차트 기반**
  - `StackedBarChart`: tone `f90`(`bg-st-f90`)·`ret`(`bg-st-ret`)·`rough`(`bg-st-ref-2` 바탕 + `text-st-ref` 3px 빗금 svg, 8px 간격). 칸 `mark: 'unchecked'` = 막대 대신 점선 칸(`border-dashed border-st-line-2`, `bg-warning-soft`, 칸 높이의 반) + 칸 위 글 "확인 필요"(dense면 글 없음), 값은 눈금·굵은 합계에 넣지 않고 화면 읽기 표는 '–'·"확인 필요"다. `motion`(막대·조각 `st-move-period`, 빗금 조각 `st-rise`) · `selected`(고른 칸 `bg-accent-soft`) · `onPick(key)`(칸이 `tabIndex -1` 단추가 되고 누름·올림에 부름, 막대 위 글은 768px 이상에서만). 고른 칸 상태와 아래 줄 글(`role="status"`)은 부르는 쪽이 갖는다. 새 props를 주지 않으면 마크업이 지금과 한 글자도 같다
  - `InlineBar`: `motion`이면 막대에 `st-move-period`
  - `DonutChart({ slices: { name, value, tone: 'accent' | 'f90' | 'ret' }[], center: [윗줄,아랫줄], motion })`: 둘레 100 원 조각(위부터 시계 방향, 조각 사이 0.6), 가운데 두 줄, PC 160px·휴대폰 124px. 그림은 `aria-hidden`이고 값은 부르는 쪽 범례 글이 준다
  - `stats/trendSeries.ts`의 `trendSeries(known)`: 앎이면 신환(`accent`)·90일초진(`f90`)·재진(`ret`), 모름이면 신환·"재진(90일초진 포함)"(`ret`). 처방 자세히 차트의 `TREND_SERIES`는 그대로다
- **통계 더 보기 자리**(stats-insights, 시안 `docs/mockups/stats-insights`, 사용자 2026-11-18 승인): 새 바로가기 칸은 없다. 요약 자리는 '평소와 다른 것' 카드(맨 위, 견줄 날이 하루도 없으면 없고 있으면 이 카드가 바로가기 '요약' 자리) → 환자 요약 → 매출 요약 → '이번 달 목표' 카드 차례다. 두 카드는 칸 제목이 카드 h2라 h3가 없고, 기간 고르기와 상관없이 오늘 기준이다. 알림 줄 표시(▼ 적음 `negative` · ▲ 많음 `positive` · ! 주의 `warning`)는 색과 함께 문장이 뜻을 말한다. '휴일에 따라'는 진료 운영 카드 맨 끝(원장님별 다음) h3 칸이고 저장된 날이 없으면 없다. 넓은 하루를 읽지 못하면 그 칸마다 오류 카드 + [다시 읽기]
- **규칙 시험**: `ui/classes.test.ts`(파일 × 클래스 예외, 굵기·그라데이션은 예외 파일에서도), `app/theme.test.ts`(토큰·`@theme inline` 이름·휴대폰 값), `app/globals.test.ts`(움직임 이름·키프레임·모션 줄이기), `charts/rules.test.ts`(`st-*`는 차트 셋만)

## 통계 카드 틀 (stats-board)
통계 탭 관점별 정리의 카드 하나 모양이다. 기준 시안은 `docs/mockups/stats-board/index.html`(화면 글은 `notes.md` 97장 표), 명세는 `specs/stats-board/design.md` §8이다. 파일은 `src/components/stats/board/`의 `BoardCard.tsx`(틀) · `Delta.tsx`(변화) · `format.ts`(글자) · `viz/`(그림 열넷 · 표)이고, 통계 화면 예외(위 절) 안에서만 그린다. 새 토큰은 없다 — `--st-*`와 지금 토큰만 쓴다. 휴대폰 모양은 따로 없다(PC 모양 그대로, 넓은 표는 옆으로 밀림).

- **차례**: 제목 줄(제목 · 기간 꼬리표 · 상태 꼬리표 · [?] · […]) → 큰 숫자(또는 한 줄 글) + 변화 → 그림 → 비교 한 줄(`text-caption` `st-muted`, 카드 맨 아래). 칸마다 `data-part`(head · how · headline · viz · compare)
- **카드**: `rounded-st` · `bg-surface` · `px-5 py-4` · `shadow-st-card`(테두리 자리는 투명 1px). 처방 · 원장님으로 나눌 수 없는 카드(dim)는 숨기지 않고 `border-dashed border-st-line-2` · `bg-st-canvas` · 그림자 없음 + 몸(거르기 없는 모델)을 `opacity-40`으로 그리고 꼬리표 '처방별로 나눌 수 없는 항목'(원장님이면 '원장님별로 나눌 수 없는 항목')
- **제목 줄**: 제목 `text-st-15 leading-5.5` 600 `st-ink` `break-keep`(낱말 단위로만 줄바꿈). 꼬리표는 20px `rounded-full` `text-caption`(`data-tag`). 중간 · 큰 카드는 꼬리표가 제목 바로 옆, 작은 카드는 늘 제목 아래 한 줄(`data-row="tags"`) — 옆 카드끼리 제목 줄 모양이 같다
  - 보는 기간을 따름: 회색(`bg-st-h0 text-st-muted`) 기간 이름(최근 30일 · 11월 …)
  - 기간이 정해짐: 노랑(`bg-warning-soft text-st-warn-ink`) 최근 12달 · 이번 주 · 지난달 신환 · 최근 6달 · 최근 5주 · 최근 3년 · 올해 · 다음 달 이름 · 목표 달
  - 집계 중: 노랑 + 점선 테두리(`border-warning`) 600 — 막대 · 작은 선의 마지막 칸이 집계 중이거나 모델 꼬리표에 있을 때 한 번만
  - 처방: 파랑(`bg-accent-soft text-accent-strong`) 600 처방 이름 — 고르기 칸이 없는 카드(작은 카드 · 미리 보기 · 받는 HTML)만
- **단추**: 28px 아이콘 단추 한 덩이(`.acts`)가 제목 줄 오른쪽 위(−8px). 제목 칸은 적어도 6rem이고, 제목 칸과 단추가 한 줄에 안 들어가면 단추 줄이 위 · 제목 줄이 아래로 내려간다(`flex-wrap-reverse`, 제목을 덮거나 한 낱말씩 쪼개지 않는다). 통계 탭 작은 카드는 단추 수와 상관없이 단추 자리 90px. 아이콘은 16px `currentColor`(꾸밈). 누른 상태(`aria-expanded`)는 `accent-soft` 바탕
  - 통계 탭: (작은 카드 깔때기) · [?] · […]
  - 보고 미리 보기: [×] '보고에서 빼기' 자리 28px를 늘 비운다(보고 탭이 틀 밖에 [×]를 그려도 제목을 덮지 않게, `onRemove`를 주면 틀이 그린다)
  - 받는 HTML: 선으로 보기 ↔ 막대로 보기(바꿔 볼 그림이 있을 때) · 표로 보기 ↔ 그래프로 보기 · [?]
- **[?]**: 누르면 제목 줄 아래 `rounded-st-sm bg-st-canvas` 칸에 '어떻게 세나요?'(600) + 그 카드 글, 다시 누르면 접힌다
- **[…] 메뉴**: `ds.layer` 200px, 34px 줄. 표로 보기(그래프로 보기) · 표 복사 · 보고에 넣기(보고에서 빼기). 자료 없는 카드는 보고 항목만, 관리자 보는 중(readOnly)이면 보고 항목이 없다. Esc · 메뉴 밖 누르기로 닫힌다. 알림 글: '표를 복사했어요 · 엑셀에 붙여 넣을 수 있어요' · 실패 '복사하지 못했어요. 표를 길게 눌러 직접 복사해 주세요.' · "'{카드 이름}' 카드를 보고에 넣었어요"(빼면 '…보고에서 뺐어요'). 표 복사는 머리 줄 + 줄마다 탭으로 나눈 글(펼침 코드 줄 포함)
- **처방 고르기**: 처방별 ○ 중간 · 큰 카드는 제목 줄 오른쪽 26px 고르기 칸 '처방 전체'(묶음 / 코드 묶음), 고르면 `border-accent bg-accent-soft` 600. 작은 카드는 깔때기 단추 위 투명 고르기 칸('처방으로 나눠 보기'), 고르면 깔때기가 파랗고 제목 옆 파란 꼬리표. 줄을 누르는 처방 표 카드(처방별 한눈에)는 표 줄이 곧 고르기라 칸이 없다
- **큰 숫자**: `text-metric` 600 `st-ink` + 작은 단위 `text-body` `st-ink-2`. 숫자 칸은 `.cnt`(`data-to` · `data-digits` · `data-unit`). 한 줄 글은 `text-st-15 leading-6` 600
- **변화 한 모양**(`Delta`, 다른 증감 모양을 새로 만들지 않는다): '▲ 50명 +23.4%' · '▼ 50명 −23.4%' · 비율 카드 '▲ 2.1%p' · 같으면 화살표 없이 '– 0'(비율 카드는 '– 0%p') · 앞 값이 0이면 비율 없이 '▲ 12건'. 목록 · 표의 비율 변화 칸은 `pctChange`('+11.1%' · '−9.0%', 버려서 0이면 '– 0'). 좋아짐 `positive` · 나빠짐 `negative` · 같음 `st-ink-2`, 줄면 좋은 카드는 반대. 화살표는 꾸밈이고 숫자 뒤 화면 읽기 글 '늘어남' · '줄어듦'. 카드 안에서는 `text-small` 600
- **숫자 글**(`format.ts` 한 곳): 버림(반올림 안 함) · 세 자리 쉼표 · 빼기 U+2212 · 끝나지 않는 수는 '–'. 만 원은 '1억 2,345만원'. 모델 값은 이미 그 단위다 — '%' 23.5 = 23.5%, '만원' 12345 = 1억 2,345만원
- **그림**: 폭은 viewBox(작은 285 · 중간 456 · 큰 960, 칸 폭에 맞춰 줄어듦 — 폰 · 태블릿에서는 줄이지 않고 카드 폭을 재 그 폭으로 다시 짠다, `viz/chartWidth.ts`), 높이는 작은 48px(작은 카드 그림 자리 `h-12`) · 막대 · 쌓은 막대 · 폭포 중간 188px · 큰 200px · 선 중간 160px · 큰 200px · 도넛 150px(중간 카드는 220px 안). svg는 꾸밈(`aria-hidden`)이고 색은 토큰 글자색 + `currentColor`
  - 여러 줄 색 차례: `accent` · `st-f90` · `st-ret` · `st-ref` · `cat-4` · `st-h3` · `cat-5` · `st-ref-2`, 범례는 10px 네모 + 이름. 막대 하나 색(`bars.color`)은 토큰 이름(`accent` · `positive` · `f90` · `ret` · `ref` · `h4` · `cat-1` …, 모르면 `accent`)
  - 집계 중: 막대 마지막 칸은 같은 그림 안 빗금(6px 45°, `st-h1` 바탕 + `st-h3` 줄) + 점선 테두리 + 투명도 0.7, 작은 선은 마지막 칸 점선
  - 폭포: 처음 · 끝 칸은 합계(`st-h4`), 가운데 칸은 바뀐 값(+ `positive` · − `negative`) 위에 '+420' · '−80'
  - 칸 그림: 여섯 단계 `bg-st-h0`~`bg-st-h5`(h4 · h5 글자는 `surface`), 값 없으면 '–'
  - 카드 안 탭(전체 | 신환 …): 단추 묶음(고른 단추 `accent-soft`), 고른 탭 그림만
- **표**: `text-small`, 머리 줄 32px `st-muted`(위에 붙음), 줄 34px, 이름 칸 왼쪽 · 숫자 칸 오른쪽. 처음 10줄 + '모두 보기 ({n})' ↔ '10줄만 보기'. 머리 칸을 누르면 줄 세우기(이름 칸 가나다 · 숫자 칸 큰 차례부터, 다시 누르면 반대, 빈 칸은 늘 아래). ▸ / ▾ 펼치기(코드 줄). 줄을 누르는 표는 줄이 초점을 받고 Enter · Space로도 누르며 아래에 쓰는 법 한 줄. 고른 처방 줄은 `bg-accent-soft` 600, 나머지 줄은 `st-muted`. 값 칸이 모두 0인 줄은 접는다(모두 0이면 표가 없다)
- **움직임 자리 클래스**(이름만 붙인다, CSS는 TASK-20이 `globals.css`에): 막대 `.gb` · 가로 막대 채움 `.gw` · 선 `.gl`(`pathLength` 1) · 칸 · 점 · 값 글 `.gf` · 큰 숫자 `.cnt`, 차례는 `style="--i:N"`

## 의원 비교 통계 표 (compare-all)
관리자 '의원 비교'의 '통계 나란히 보기' 칸 모양이다. 기준 시안은 `docs/mockups/compare-all/index.html`, 명세는 `specs/compare-all/design.md` §10~§12, 파일은 `src/components/admin/compare/stats/`다. 통계 화면 예외(위 절) 안에서만 그리고 새 토큰은 없다. PC 모양만 있다(폰은 PC 화면 그대로, 표 칸만 옆으로 밀림).

- **고르기**(`Picks`): 지역 · 기간(한 달 / 최근 7 · 30 · 90일 / 최근 12달 / 올해 누적) · 견줄 의원 체크. 새 표와 옛 세 표가 같은 고르기를 본다. 옛 세 표는 달로만 세어 기간이 한 달이 아니면 지난달이고 설명 끝에 '달로만 세는 표라 {달} 숫자예요'가 붙는다
- **표**(`StatsTable`): 왼쪽 이름 칸 · 가운데값 칸 · 의원 칸. 머리 줄은 붙는 띠 아래에 붙고(z 8, 바로가기 띠 z 9 · 앱 머리 줄 z 10 아래) 왼쪽 두 칸은 옆으로 밀어도 남는다. 의원이 많으면 표 칸만 옆으로 밀린다(화면은 안 밀림)
- **의원 칸**: 큰 값 + 작은 글 한 줄. 가장 높은 곳 · 가장 낮은 곳에 글자 꼬리표 '높음' · '낮음'을 단다(색만으로 알리지 않음). 꼬리표 색은 카드마다 정한 방향으로 좋은 쪽 초록 · 아쉬운 쪽 주황 · 좋고 나쁨이 없는 숫자 회색이고, 견주지 않는 카드는 맨 아래 묶음에 꼬리표 없이 둔다
- **빈칸**: 0으로 채우지 않고 '–'와 까닭 한 마디(저장 안 됨 · 의사랑 · 수납일지 없음 …), 까닭 전체 글은 표 아래에 모은다. 저장본이 늦은 의원은 숫자를 흐리게 두고 'n/n까지' 칩을 붙이며 가운데값 · 높낮이에서 뺀다
- **펼친 줄**(`OpenRow`): 그 카드 그림을 의원마다 나란히 그린다. 같은 눈금이면 안내 한 줄을 붙이고 눈금이 없는 그림에는 붙이지 않는다. 좁은 카드라 그림은 선택 칸 `narrow`로 축 이름을 크게 · 겹치지 않게 쓴다

## 컨설팅 (`/consulting`, 관리자만)
여러 의원을 맡은 부장이 쓰는 탭이다. 명세는 `specs/consulting/design.md` §16, 파일은 `src/components/consulting/`다. 통계 화면 예외(위 절) 안에서만 그리고 새 토큰은 없다. PC 모양만 있다(폰은 PC 화면 그대로, 표 칸만 옆으로 밀림).

- **틀**(`ConsultingFrame`): 위 탭 줄 맨 끝 [컨설팅] → 안에서 왼쪽 세로 메뉴(흰 알약이 지금 화면, 업무관리 옆은 늦은 과제 수) + 오른쪽 본문. 화면 아홉: 종합상황실 `/consulting` · 병원 정밀분석 `/consulting/analysis` · 원장님 미팅 `/consulting/meeting` · 환자 진료 과정 `/consulting/journey` · 경영 시뮬레이터 `/consulting/simulator` · 의원 벤치마킹 `/consulting/benchmark` · 업무관리 `/consulting/work` · 성과관리 `/consulting/outcome` · AI 보고서 `/consulting/report`
- **고르기 줄**(`parts/pickers.tsx`): h1 아래 의원 고르기 → 기간 단추 묶음 → 날짜 두 칸 → 무엇과 견줄지. 화면을 옮겨도 고른 의원 · 기간이 남는다. 고르기 칸은 글 길이만큼만 쓴다(`PickSelect`, 줄을 꽉 채우지 않음)
- **칸**(`Panel`): 회색 바탕(`data-st-canvas`) 위 흰 카드. 제목은 짧은 말, 설명은 제목 옆 한 줄. 카드 사이 16px
- **숫자의 꼬리표**: 값이 무엇으로 나왔는지 글자로 적는다 — 실제(꼬리표 없음 또는 '실제') · 보정(조건을 맞춘 값) · 추정(셈으로 짐작한 값). 모르는 값은 0으로 채우지 않고 '–'와 까닭 한 줄이다
- **상태**: 위험 · 주의 · 정상 · 자료 부족을 점 색과 글자로 함께 적는다(색만으로 알리지 않음). 늘고 줄음은 ▲ · ▼와 좋은 쪽 초록 · 아쉬운 쪽 주황
- **위험 신호**(`SignalItem`): 한 줄 제목 + 달라진 값 + 한 달 추정 금액, 누르면 근거 숫자 · 잡은 규칙 · 원장님께 여쭤볼 것 · 제안이 펼쳐진다. 치료나 재방문을 늘리라는 말은 쓰지 않는다
- **발표 화면**(`meeting/Present`): 화면 전체를 덮는 장(표지 → 핵심 숫자 → 왜 달라졌나 → 원장님별 → 치료별 → 같은 조건 → 핵심 문제 → 여쭤볼 것). 화살표로 넘기고 Esc로 끝낸다. 다른 의원 이름 · 부장 메모 · 추정 손익은 여기와 PDF에 나오지 않는다
- **종이**(보고서 · 미팅 PDF): A4 세로, 통계 카드와 같은 인쇄 길(`printReport`). 표지 다음 장부터 본문이고 제목과 글이 장 사이에서 갈라지지 않게 한다. 보고서는 한 가지다(부장용 · 원장님용을 나누지 않음, `phone-text` REQ-21703)
- **폰 · 태블릿**(`phone-text`): 나란한 칸(`grid-cols-2` 이상)에는 접는 규칙을 같은 글에 함께 적는다 — 폰 `not-print:max-md:`, 태블릿까지 `not-print:max-lg:`. A4 종이도 768px보다 좁아 `not-print:`를 꼭 붙인다. 여러 칸을 차지하던 칸은 `col-span-1`도 함께. `phone.test.tsx`가 빠진 곳을 막는다. 긴 금액 카드는 `FormattedMetricCard`의 `fit`

## 업무일지 양식 (엑셀 예외)
사용자가 "엑셀이랑 완전 똑같이"를 골랐다 **(사용자, 2026-10-29)**. 결정 기록은 `docs/ADR.md`의 업무일지 ADR, 기준 시안은 `docs/mockups/worklog/`, 명세는 `specs/worklog/design.md` 2·7·11-1·12·13절이다.

- **예외 범위**: `WorklogSheet`의 표 칸 안만이다. 값은 CSS Module 한 파일(`components/worklog/sheet.module.css`)에 둔다. 날짜 줄·저장 상태·오류 카드는 이 문서의 일반 규칙(`ds`·토큰·Pretendard)을 따르고, 양식 안에는 `ds` 단추·칩·앱 글자 모양을 넣지 않는다
- **색 토큰 넷**: `:root`에 둔다. `@theme inline`에는 넣지 않아 Tailwind 색 이름이 생기지 않는다. 흰 종이는 `--surface`, 흐린 안내 글은 `--muted`, 막힌 칸·"합계에서 빠졌어요"는 앱 토큰 `--negative`·`--negative-soft`다

| 토큰 | 값 | 쓰는 곳 |
|------|------|------|
| `--xl-ink` | `#000000` | 칸 글자, 칸 선 |
| `--xl-lav` | `#CCCCFF` | 연보라 칸 |
| `--xl-gray` | `#D9D9D9` | 회색 칸 |
| `--xl-focus` | `#107C41` | 칸 초점 테두리 |

- **글꼴**: 칸은 굴림(`"Gulim", "굴림", "Apple SD Gothic Neo", sans-serif`), 제목은 맑은 고딕(`"Malgun Gothic", "맑은 고딕", "Apple SD Gothic Neo", sans-serif`)이다. 시스템 글꼴 이름만 쓰고 글꼴 파일을 싣지 않는다. 시안의 구글 글꼴은 쓰지 않는다
- **굵기**: 칸 글자는 700(엑셀 굵게)이다. 굴림은 굵은 글꼴 파일이 없어 윈도우가 굵게 만든다. 엑셀과 같다
- **선**: 칸 선은 1px `--xl-ink`, 표 바깥 선은 2px이다
- **크기**: 엑셀 값(인쇄 pt)을 화면 px로 옮긴 시안 값이다. 표 폭은 PC 689px, 768px 미만과 인쇄는 100%다

| 자리 | PC(px) | 768px 미만(px) | 인쇄(pt) |
|------|------|------|------|
| 칸 글자 | 17 | 11 | 13 |
| 날짜 | 19 | 12 | 14 |
| 업무사항 | 15 | 10 | 11 |
| 지출 비고 | 13 | 9 | 10 |
| 제목 | 43 | 24 | 32 |
| 1행 높이 | 53 | 38 | 39.75 |
| 2행 높이 | 24 | 18 | 18 |
| 3행 높이 | 45 | 30 | 33.75 |
| 4~6행 높이 | 28 | 22 | 21 |
| 7~16행·19~23행 높이 | 40 | 30 | 30 |
| 17·18행 높이 | 20 | 15 | 15 |

- **업무사항 글씨 크기**: 업무사항은 그날 고른 크기(8·9·10·11·12·14·16pt, 기본 11)이고 위 값 × 크기/11이다. 날짜 줄 아래 [가−]·[가+]로 고르고 그날 일지에 저장한다(specs/worklog-memo-font). 휴대폰은 보기만, 인쇄도 같은 크기
- **인쇄**: A4 세로 한 장(`@page` 여백 12mm), 결재 칸 포함이다. 줄 높이 합 634.5pt가 인쇄 높이(273mm, 약 773.9pt) 안에 든다. 앱 틀·날짜 줄·저장 상태·오류 카드는 숨기고, 칸 색은 그대로 찍히게(`print-color-adjust: exact`) 하며, 흐린 안내 글은 투명하다. 업무사항·고친 항목 이름은 찍힌다
- **휴대폰**: 터치 기기는 같은 양식을 화면 폭에 맞춰 보기만 한다. 칸을 고칠 수 없고 업무사항도 보인다 **(사용자, 2026-11-01)**. 좁은 PC 창은 그대로 고칠 수 있다
- **숫자 칸**: 글자도 받는다. 치는 동안은 친 글자 그대로이고, 초점이 나가면 숫자만인 칸은 엑셀 모양으로 보인다. 글이 섞인 칸은 친 글자 그대로다
- **항목 이름**: 수입·지출 항목 이름은 입력 칸이고 그날만 고친다. 다음 날은 기본 이름이다. 고치지 않으면 엑셀과 같은 모양이다
- **"합계에서 빠졌어요"**: 합계에 들어가는 칸이 합계 제외로 읽히면 그 칸 안에 작은 글자(`--negative`)로 보인다. 인쇄에 없다
- **막힌 칸**: 개인정보 모양(전화·주민번호·메일)이 있는 입력 칸은 `--negative` 테두리·`--negative-soft` 바탕이다. 인쇄에 없다
- **규칙 시험**: 지우지 않고 이 예외만 연다(`specs/worklog/design.md` 12절). 다른 화면은 그대로 잡힌다
