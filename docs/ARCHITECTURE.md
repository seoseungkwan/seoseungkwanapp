# 아키텍처

> 근거: `plan.md` §0·§4·§5·§6. 부딪히면 plan.md가 이긴다. **(예정)** = 아직 없는 폴더·표.

## 디렉토리 구조
```
src/
├── app/                 # 페이지(App Router). page.tsx = 랜딩(섹션은 components/landing/)
│   ├── globals.css      # 디자인 토큰 한 곳(`:root`), Tailwind `@theme inline`(토큰을 var()로만), 모션 줄이기 규칙 (docs/UI_GUIDE.md, ADR-019)
│   ├── fonts/           # Pretendard 1.3.9 정적 subset 세 굵기(400·500·600) woff2 + OFL.txt. layout.tsx가 next/font/local로 낸다 (ADR-019)
│   ├── (app)/<기능 주소>/page.tsx  # 화면이 아직 없는 탭(/staff 등)의 준비 중 화면 = components/common/NotReadyScreen + notReadyFeatures. 기능 명세가 진짜 화면으로 바꿀 때 shell/menu.ts·dashboard/briefing/features.ts·common/notReadyFeatures.ts를 같이 고친다(맞춤은 (app)/tabFrame.test.tsx, specs/tab-frame)
│   ├── (app)/patients/page.tsx # 환자 탭 = components/patients/PatientsEntry (specs/patients)
│   ├── (app)/forms/page.tsx    # 서식 탭 = components/forms/FormsScreen (specs/forms)
│   ├── (app)/inventory/page.tsx # 재고 탭 = components/inventory/InventoryScreen (specs/inventory)
│   ├── (app)/notices/          # 고시·공지 탭: page.tsx = 글 목록(components/notices/list + 내 낱말 keywords) · ?id=<uuid>면 글 화면(detail), week/page.tsx = 주간 모음(week) (specs/notices)
│   ├── (demo)/demo/            # 체험판 화면 나무: layout(DemoGate + 앱 틀) · [...path](주소 → 화면 표) · not-found. 로그인 안 한 사람의 체험 쿠키를 보고 middleware가 바꿔 그린다. 세션 · 쿠키를 읽지 않고 DB는 `demo_tabs`만 읽는다 (specs/demo, ADR-086)
│   └── api/ai/          # 유일한 서버 경로 (§5). forms/route.ts = 서식 AI 정리 `POST /api/ai/forms`(적은 글을 Claude로 보내는 예외, ADR-028). forms/guide/route.ts = 환자 안내문 AI 정리 `POST /api/ai/forms/guide`, forms/guide/picture/route.ts = 환자 안내문 AI 그림 `POST /api/ai/forms/guide/picture`(도형·색 이름·숫자로만 받음) (ADR-028 덧붙임, specs/forms-guide). forms/background/route.ts = 휴진 안내 AI 배경 `POST /api/ai/forms/background`(적은 말을 OpenAI 그림 AI로 보내는 예외, 부르기는 openaiImage.ts, ADR-029, specs/forms-themes). inventory/invoice/route.ts = 재고 거래명세서 사진 읽기 `POST /api/ai/inventory/invoice`, inventory/columns/route.ts = 재고 엑셀 칸 맞춤 `POST /api/ai/inventory/columns`(사진·엑셀 머리 줄을 Claude로 보내는 예외, 사진은 claude.ts가 한 장 붙여 보냄, ADR-034, specs/inventory)
│       └── notices/     # 고시·공지 서버 쪽(파일마다 import 'server-only'): collect/route.ts = 자동 모으기 `GET /api/ai/notices/collect`(Vercel Cron 아홉 식, CRON_SECRET만, 모으기 계정으로 씀, ADR-036) · ask/route.ts = 묻기 `POST /api/ai/notices/ask`(ADR-038) · 사이트 읽기(fetchSite·sources/)·붙임 글자(attachText)·묶기·요약·일괄 처리 (specs/notices)
├── lib/
│   ├── parsers/         # [환자 구역] 파일 읽기. bit/ = 비트 '환자별 소모 통계'
│   ├── analytics/       # [환자 구역] 세기(aggregate)·요약(compare)·날짜(dates.ts)
│   ├── payload/         # [환자 구역] 저장 모양(toMonthPayload·toDayPayloads)·검사(validate.ts)
│   ├── patients/        # [환자 구역] 환자 탭 계산(F/U·정기 주사 명단, 원본 양지바른 옮김) — specs/patients
│   ├── errors.ts        # 오류 문구 한 곳 (§8)
│   ├── revenue/         # 매출 계산(집계만 다뤄 환자 구역이 아니다): summary.ts·treatments.ts·sync.ts(빈 날 31일 덩어리 읽기) (specs/revenue, specs/stats-revenue)
│   ├── storage/         # 검사한 숫자만 저장. revenue.ts = sales_days·sales_codes, rxGroups.ts = rx_groups (specs/revenue). stats.ts = stats_months·stats_days·stats_coverage (specs/stats). dashDays.ts = dash_days, 대시보드만 (specs/dash-save). statsRxGroups.ts = stats_rx_groups (specs/treatment-trend). formNotices.ts = form_notices (specs/forms). formGuides.ts = form_guides (specs/forms-guide). formBackgrounds.ts = form_backgrounds 표 + Storage form-backgrounds 그림(내 배경, specs/forms-themes). 2026-11-14 바뀜: revenue.ts는 save_revenue_range로 sales_days·sales_day_codes를 저장하고, rxGroups.ts(매출 탭 묶음 저장)는 지웠다(표 rx_groups는 남김, specs/stats-revenue). inventory.ts = 재고 표 일곱 + Storage inventory-photos 명세서 사진(specs/inventory)
│   │   └── worklogDays.ts  # 업무일지 하루 읽기·저장(Supabase, 바뀐 칸만)
│   ├── worklog/         # 업무일지 합계·칸 글자 읽기·날짜·개인정보 모양 검사·자동 저장. 환자 구역이 아니다
│   ├── forms/           # 서식 순수 함수. 휴진 안내: 카드 검사·날짜 글(notice)·테마 23개(themes)·배치(layout)·AI 글과 답 검사(ai)·그림 파일(png) (specs/forms). 환자 안내문: 칸 검사(guide)·배치(guideLayout)·AI 글과 답·숫자 검사(guideAi)·AI 그림 검사(guideDrawing) (specs/forms-guide). 휴진 안내 AI 배경: 고른 그림 값·테마 그림 1·2(themes)·적은 말·프롬프트·줄 검사(background)·강조색(accent)·그림 읽기(backgroundImage, 브라우저) (specs/forms-themes). 환자 구역이 아니다(구역에서는 analytics/dates·payload/validate만 불러 쓴다)
│   ├── inventory/       # 재고 순수 함수: 이름 맞추기(names)·쓴 양과 달별(usage)·챙길 것(alerts)·차례(order)·비트 코드 목록(bitCodes)·AI 질문과 답 검사(ai)·엑셀 양식과 미리 보기(excel). 환자 구역이 아니다 (specs/inventory)
│   ├── gcal/            # 예약 맞춤, fetch는 client.ts만 (ADR-053·054, specs/google-link)
│   ├── gsheet/          # 수납 넣기 계획·돌리기, 환자 자료 없음 (ADR-052, specs/google-link)
│   ├── schedule/        # 일정 탭 순수 함수: 반복 펼치기·칸 자리(expand)·오른쪽 칸 값과 저장 계획(draft)·글자와 보기 기간(text). React·supabase·저장소·네트워크 없음, 환자 구역 아님. 저장은 lib/storage/schedule.ts (ADR-069, specs/schedule)
│   ├── erp/             # ERP 마감 탭 순수 함수: 코드 설정 읽기 · 검사(settings) · 칸 계획(bitCells · uisCells) · 목록(bitList · uisList) · 엑셀(excel) · ERP 창에 넘기는 쪽지(job · fillJob). 날짜별 집계만 다뤄 환자 구역이 아니다. 의사랑 엑셀 읽기는 환자 구역 lib/parsers/uisarang/erp · workers/erpUis.worker.ts (ADR-076, specs/erp-tab)
│   ├── mediai/          # MediAi: 메뉴얼 파일 읽기(read/, 브라우저 안에서만) · 꼭지 나누기(split) · 찾기(text · vec · rank) · 물음 글(prompt) · 답 검사(check) · 로컬 AI(ollama, `fetch`는 이 파일만 · `http://127.0.0.1:11434`만) · 질문을 가져다 답하는 일(engine) · 병원 숫자를 물은 글 읽기와 답 글(numbers/, AI 없이 순수 함수, specs/mediai-numbers). 환자 구역이 아니지만 console · 브라우저 저장소를 쓰지 않는다 (ADR-079, specs/mediai)
│   └── folder/          # (예정) 비트 폴더 핸들만 브라우저 저장소에 (§5)
├── components/<화면>/  # 화면 컴포넌트. 앱 화면은 Tailwind 클래스(ui/classes.ts), landing/ = 랜딩(CSS Module)
│   ├── common/LogoMark.tsx  # 로고 마크 한 곳(병원 십자 C③, 고정 두 색). 랜딩·앱 틀·인증 틀이 같이 쓴다 (ADR-018)
│   ├── dashboard/briefing/  # 대시보드 브리핑(날짜 줄·큰 문장·연결 순서)·지금 바로 쓸 수 있어요·기능 목차(features.ts). 서버 컴포넌트(폰 아래 단추 StickyConnect만 클라이언트), 자료를 읽지 않고 연결 상태도 판정하지 않는다 (specs/tab-frame)
│   ├── dashboard/inventory/ # 대시보드 재고 칸(InventoryAlertCard). 챙길 것이 있을 때만 그리고, 읽을 때 처음 분류를 넣지 않는다 (specs/inventory)
│   ├── stats/board/     # 통계 탭 틀(StatsBoard)·카드 틀(BoardCard)·그림(viz)·항목 목록 하나(registry: 탭·묶음·카드·위 4칸·보고 틀)·모으기(collect: 화면 자료 → 탭마다 합계 slice)·모델(models: slice + 거르기 → CardModel, 순수)·특수 부품(custom)·보고 탭(report)·받는 HTML(export). 통계 화면(StatsScreen)은 useBoardSources(지금 훅 값 + 새 표 넷 · Worker board 합계 → BoardSources)와 renderCard(registry 항목 + BoardData + MODELS → BoardCard)로 잇는다. 카드 수는 registry에서만 읽는다 (ADR-065, specs/stats-board)
│   ├── dashboard/summary/   # 대시보드 오늘 하루 분석·기간별 흐름·원장님 보고 문장(계산은 view.ts). 자료 읽는 자리는 source.ts 하나이고 지금은 늘 자료 없음 — 통계 명세가 진짜 읽기로 바꾼다 (specs/tab-frame)
│   ├── revenue/         # 통계 매출 칸(stats/sections/RevenueSection)이 쓰는 매출 부품: 숫자 칸 줄·안내 줄·증감 글·급여 표·세 겹 막대·순위 막대(RevenueParts·RevenueSplit·MonthBars·TreatmentBars), 금액 글(money.ts), 보기 타입(types.ts). 매출 탭 화면은 지웠다 (specs/revenue, specs/stats-revenue)
│   ├── ai-report/       # AI 리포트 탭 화면(AiReportScreen·ReportBody·UsageAside·RedoDialog)과 서버 경로 `GET/POST /api/ai/report`를 부르는 reportClient. 달·읽기·분석 상태는 화면에만 둔다 (specs/ai-report-screen)
│   ├── schedule/        # 일정 탭 화면(ScheduleScreen·도구 줄·월/주/일 보기·오른쪽 칸·반복/지우기 확인 창). 예약 탭(components/calendar)은 import하지 않고 모양만 옮김, 색은 예약 색판 토큰을 인라인 색 변수로, 폭 접두사 클래스 없음(PC 화면만) (ADR-069, specs/schedule)
│   ├── erp/             # ERP 마감 탭 화면(ErpScreen): 비트 목록(bit) · 의사랑 엑셀 놓기(uis) · 날짜별 표와 복사 · 엑셀(list) · 코드 설정(settings) · [ERP에 채우기] 창(fill). 도우미는 HelperGate 하나로만 잇고(바로 잇기), 서버에 닿는 곳은 useErpSettings 하나. 폭 접두사 클래스 없음(PC 화면만) (ADR-076, specs/erp-tab)
│   ├── mediai/          # MediAi 탭 화면(MediaiScreen): 물어보기(AskView) · 메뉴얼 관리(BookView, 관리자만). `stats/`는 통계 89개를 물은 글을 읽고(`read`) 답을 만드는 순수 함수(`answer`는 물었을 때만 `import()`, 병원 자료를 읽는 파일은 `load` 하나, specs/mediai-stats). `dx/`는 처방에 맞는 상병을 물은 글을 읽고(`read`) SAM점검 Worker의 표로 답한다(`answer`도 `import()`로만, specs/mediai-dx). `computer/`는 AI 컴퓨터에 띄워 두는 작은 창(앱 틀 없는 `app/(mediai)/mediai/computer`). 답과 원문은 글자로만 그림, 폭 접두사 클래스 없음(PC 화면만) (ADR-079, specs/mediai)
│   ├── inventory/       # 재고 탭 화면(InventoryScreen, 도구 넷: 목록·세기·들어온 기록·달별)과 엑셀 넣기·비트 코드 고르기·사진 줄이기(photo.ts)·두 AI 경로를 부르는 invoiceClient·columnsClient (specs/inventory)
│   ├── worklog/         # 업무일지 화면. 엑셀 양식 `sheet.module.css`는 앱 화면의 유일한 CSS Module (docs/UI_GUIDE.md '업무일지 양식')
│   ├── forms/           # 서식 화면(FormsScreen·NoticeList·NoticeEditor·PreviewPanel, 상태는 formsState)과 안내문 SVG(Poster). 그림 안의 테마 색·글꼴 PosterPretendard 700·900은 앱 토큰 예외 (ADR-028, docs/UI_GUIDE.md '토큰'). 환자 안내문: SVG(GuidePoster)·그림 16개와 AI 그림(guidePictures)·로고색 한 곳(guideColors)·화면(GuideWorkspace·GuideEditor, 상태는 guideState) (specs/forms-guide). 휴진 안내 '배경' 칸: ThemePicker·hook useBackgrounds·상태 backgroundState (specs/forms-themes). 그 아래 '글자 색' 칸: AccentPicker (specs/forms-accent)
│   ├── patients/rows/   # [울타리] 환자 줄 화면(props로만). JSX는 되고 네트워크·console·브라우저 저장소·supabase·lib/auth·lib/storage는 못 쓴다. components/patients·app/(app)/patients 전체는 오류 보고 패키지(@sentry·@vercel/analytics·@vercel/speed-insights)도 못 쓴다 — specs/patients
│   ├── charts/          # 차트 부품(숫자 글자·KPI·Sparkline·쌓은 막대·범례·순위 막대·줄 안 막대). 서버에서 그리는 순수 부품, 토큰 클래스만, 자료 모양은 `@/types/analysis` (specs/b2b-redesign)
│   └── preview/         # 대시보드 미리보기 + 예시 자료(sample.ts). 랜딩 히어로·로그인 오른쪽이 같이 쓴다. 실제 자료를 읽지 않는다
├── workers/             # [환자 구역] Web Worker(analyze.worker.ts)와 실행기
├── types/               # 공용 타입
├── testing/             # 시험 도우미(boxes.ts: 그린 마크업에서 상자 안 상자 찾기). 앱 화면이 쓰지 않는다
└── guardrails.test.ts   # 환자 구역 ESLint 규칙 시험
fixtures/                # 가짜 비트 파일·생성기. 실제 파일은 .gitignore로 막음
e2e/                     # E2E. Playwright 시험 `*.spec.ts` + Vitest `*.test.ts`(config.test.ts·lib/). `npm run e2e` (ADR-017)
google-code/             # 구글 코드 두 벌·시험 (ADR-054, specs/google-link)
supabase/*.sql           # 시험 계정·처음 관리자 SQL(SQL 편집기에 붙여 넣음). 시험은 supabase/setup-sql.test.ts
public/                  # fake-sample/ · poster/(서식 안내문: themes/ 테마 그림 46장(테마 23개마다 <열쇠>.svg·<열쇠>-2.svg, specs/forms-themes) · fonts/ Pretendard Bold·Black subset + OFL.txt, specs/forms)
specs/<기능ID>/          # SDD 명세·TDD 기록
```
- [환자 구역] 네 곳과 `lib/patients`(환자 탭 계산)는 `eslint.config.mjs`가 네트워크·console·브라우저 저장소·React/Next/supabase/auth/storage import를 막는다. 시험 파일도 같다
- 의사랑 엑셀 읽기 `lib/parsers/uisarang/`·`workers/uisarang.worker.ts`도 환자 구역이다(위 울타리 그대로). 아래쪽 표의 차트번호·이름·주민번호·전화·주소는 Worker 안에서 나이 띠로만 바뀌고, 파일 이름도 Worker·서버로 가지 않는다 (ADR-056, specs/uisarang-upload)
- (예정, 청구 사전점검 ADR-016·020·021) `lib/bridge`(비트 자료 통로)·`lib/precheck`(청구 계산)도 환자 구역이다. 환자 줄을 그리는 `components/claim/rows`·`components/patients/rows`(환자 줄 울타리)는 네트워크·저장소·console·supabase를 못 쓴다. 저장소 밖에 `extension/`(크롬 확장)·`helper/`(윈도우 도우미, C#)·`.github/workflows/helper.yml`이 생긴다 — `specs/precheck/design.md` 3절
- 도우미 두 길(ADR-072, `specs/helper-direct/design.md`): 크롬에 확장이 보이면 확장 길(ADR-016), 없으면 `lib/bridge/client.ts`가 `HELPER_URL`(`helperUrl.ts` ← `commands.json` `directUrl`)로 도우미 창구에 웹소켓을 연다(봉투·명령 표·답 모양은 같음). 크롬 허용 창은 비트 PC 연결 화면에서만 띄우고, 뒤에서 도는 화면은 허용됐을 때만 연다(`lib/helperLink/`, 구역 밖). 도우미 쪽: `helper/src/Precheck.Core/Direct/`(손잡기·프레임·세션) · `Precheck.Core/Update/`(알림 파일·판 비교·서명·zip 검사·상태·공개 열쇠 `UpdateKey.cs`) · `Precheck.Windows/Serve/`(창구 127.0.0.1:47613·하나만·창 없이 다시 켜기)·`LoopbackPeer.cs`(같은 윈도 사용자)·`AutoStart.cs`(시작 프로그램·호스트 등록 고침) · `Precheck.Windows/Update/`(받기·바꾸기·되돌리기). 새 판 알림 파일은 `public/helper-update/latest.json`(로그인 없이 보임), CSP `connect-src`에 `ws://127.0.0.1:47613` 하나
- `lib/supabase/`(연결), `lib/auth/`(문지기·가입·관리자), `components/{auth,shell,dashboard,admin,common}/`, `supabase/migrations/`(2026-12-12부터 Claude가 실행 도구로 넣음) — `specs/auth/design.md`
- 화면 컴포넌트 폴더: `src/components/<화면>/`. 페이지(`app/`)는 섹션을 놓기만 한다
- 서식(휴진 안내): `components/forms/`(화면·안내문 SVG) · `lib/forms/`(순수 함수) · `lib/storage/formNotices.ts`(저장) · `public/poster/`(테마 그림·글꼴) · `app/api/ai/forms/`(AI 정리, ADR-028) — `specs/forms/design.md` 1절. 서식 두 폴더는 환자 자료 구역·브라우저 저장소를 쓰지 않는다(`src/lib/forms/rules.test.ts`)
- 서식(환자 안내문): 같은 두 폴더 · `lib/storage/formGuides.ts`(저장, `form_guides`) · `app/api/ai/forms/guide/`(AI 정리, 그 아래 `picture/`는 AI 그림, ADR-028 덧붙임) — `specs/forms-guide/design.md` 1절. 휴진 안내 표·경로(`form_notices`·`app/api/ai/forms/route.ts`)는 그대로다
- 서식(휴진 안내 AI 배경·내 배경): 같은 두 폴더 · `app/api/ai/forms/background/`(AI 배경, OpenAI 그림 AI, ADR-029) · `lib/storage/formBackgrounds.ts`(저장, `form_backgrounds` 표 + Storage `form-backgrounds`) · migration `supabase/migrations/20261115020000_form_backgrounds.sql` — `specs/forms-themes/design.md` 1절. 고른 그림은 `form_notices.theme` 한 칸에 담는다(테마·그림 2·`bg-<id>`)
- 예약 탭(구글 캘린더 대신): `components/calendar/`(화면, 그 아래 `rows/`는 예약표 울타리) · `lib/calendar/`(환자 구역, 칸 놓기·경고·도착·수 세기 순수 함수) · `workers/calendar.worker.ts`(비트 찾기·도착·비트 예약 칸) · `lib/storage/calendar.ts`(저장, 표 넷) · migration `supabase/migrations/20261117010000_calendar.sql` — 환자 이름·차트번호를 서버에 두는 예외(ADR-030), `specs/clinic-calendar/design.md`
- 재고 탭: `components/inventory/`(화면) · `components/dashboard/inventory/`(대시보드 재고 칸) · `lib/inventory/`(순수 함수, 환자 구역 아님) · `lib/storage/inventory.ts`(저장, 표 일곱 + Storage `inventory-photos`) · `app/api/ai/inventory/`(명세서 사진 읽기 `invoice`·엑셀 칸 맞춤 `columns`, ADR-034) · migration `supabase/migrations/20261121100000_inventory.sql` — 사이트 올리기 전에 Supabase SQL Editor에 붙여 한 번 실행하고 Storage `inventory-photos`가 Private(공개 아님)인지 본다(안 붙이면 재고 탭은 읽기 실패 카드). 원장만 쓴다(데스크 정책 없음) — `specs/inventory/design.md`
- 고시·공지 탭: `components/notices/`(list·detail·week·keywords 화면, 글은 글자 노드로만·바깥 링크는 `safeLink`만) · `components/shell/NoticeBadge.tsx`(탭 옆 안 읽은 수, 원장만) · `components/dashboard/notices/`(대시보드 경고·칸) · `lib/notices/`(화면 글자·환자 정보 모양 검사·내 낱말, 순수) · `lib/storage/notices.ts`(읽기·쓰기, RLS) · `app/api/ai/notices/`(모으기·묻기) · migration `supabase/migrations/20261121000000_notices.sql`·`20261121000001_notice_keywords.sql` — 바깥 사이트 읽기·공용 표·바깥 글과 질문을 Claude로 보내는 예외(ADR-036~038), `specs/notices/design.md`
- 공지사항 탭: 관리자가 쓰고 모든 의원 원장이 읽음(데스크 없음) — `components/announce/`(목록·글 읽기·쓰기 화면, 글은 글자 노드로만, `live/`는 켜 둔 동안 확인과 뜨는 창) · `components/shell/AnnounceBadge.tsx`(탭 옆 안 읽은 수) · `lib/announce/`(줄 세우기·글자·검사·창 차례 순수 함수, 앱 상태 `live.ts`) · `lib/storage/announce.ts`(정의자 함수·Storage `announce`) · migration `supabase/migrations/20261205100000_announce.sql` — 사이트 올리기 전에 SQL Editor에 붙여 한 번 실행하고 Storage `announce`가 Private인지 본다. 공용 표·60초마다 묻기(ADR-065·066), `specs/announce/design.md`
- 입지 분석 탭(관리자만): `components/location/`(화면 부품은 props·콜백만, `clients.ts`가 같은 origin 서버 경로를 부름) · `lib/location/`(좌표·점수·위험 신호·비용 등 순수 함수, 환자 구역 아님) · `lib/storage/location.ts`(표 여섯 + Storage `location-photos`) · `app/api/ai/location/`(바깥 자료 `query`·열쇠 상태 `keys`, Claude 안 부름) · `public/location/`(동 경계·정류장·역 좌표 정적 파일) · migration `supabase/migrations/20261122000000_location.sql` — 사이트 올리기 전에 SQL Editor에 붙여 한 번 실행하고 Storage `location-photos`가 Private인지 본다. 서버가 바깥 공개 자료를 대신 부르고 카카오 결과는 저장하지 않는 예외(ADR-043~045), `specs/location/design.md`
- 저절로 올리기: 원장 계정 비트 PC 탭이 지금 통계 저장 길로 매출·통계를 뒤에서 올림(ADR-048) — 채울 기간 셈·상태 글 `lib/autoUpload/`(순수, 환자 구역 아님) · 의원 쪽 `lib/storage/autoUpload.ts` · 관리자 쪽 `lib/auth/adminSync.ts` · migration `supabase/migrations/20261124010000_admin_sync.sql`(`20261124000000_admin_view.sql` 다음에 붙임), `specs/admin-view/design.md` '저절로 올리기 DB'
- 관리자 의원 비교(ADR-047·ADR-077): 화면 `components/admin/compare/`(ComparePage — 고르기 하나를 네 칸이 함께 봄). 옛 세 표(의원 순위 · 직군별 월급 · 매출·환자 수)는 `useCompareData` → `lib/admin/compare/`(load 종류 열둘 · rank · sales · pay · uis, 순수), '통계 나란히 보기'(통계 탭 카드 89개)는 `compare/stats/`: `plan`(탭마다 읽을 조각) → `useCompareStats`(`lib/storage/adminRows` · `lib/storage/compareRows`, 세 의원씩 · 화면을 닫을 때까지 기억) → `source`(받은 줄 → 통계 탭 `BoardSources`) → 통계 탭 collect · models 그대로 → `cells/`(카드마다 표 한 칸 값) · `rows`(줄 · 가운데값 · 높낮이) → `StatsTable` · `OpenRow`. 카드가 `registry`에 늘면 `cells/`에 칸 정의도 하나 쓴다 · migration `supabase/migrations/20261212000000_compare_all.sql`, `specs/compare-all/design.md`
- ERP 마감 탭: `components/erp/`(화면) · `lib/erp/`(순수 함수) · `lib/storage/erpSettings.ts`(코드 설정 한 줄) · 저장소 밖 폴더 `erp-fill/`(ERP 화면에 넣는 채우기 프로그램 → `scripts/build-erp-fill.mjs`가 한 파일로 묶어 도우미 `Precheck.Core/Erp/erp-fill.js`에 실음) · 도우미 `Precheck.Core/Closing/`(비트 세기 `closing.*`) · `Precheck.Core/Erp/` · `Precheck.Windows/Erp/`(`erp.open` → `--erp` 하나 더 켜 크롬 · 엣지 창을 관으로 다룸). 흐름: 비트(도우미) 또는 의사랑 엑셀(Worker) → 날짜별 칸 값 → 목록 · 복사 · 엑셀 → [ERP에 채우기] 쪽지 → 도우미 → ERP 창에서 사람이 확인 → 채우기 · 저장. 만든 숫자는 서버에 저장하지 않는다 · migration `supabase/migrations/20261212110000_erp_settings.sql` (ADR-076, `specs/erp-tab/design.md`)
- MediAi 탭: 병원 메뉴얼을 넣어 두고 물으면 우리 컴퓨터의 로컬 AI가 답함(원장 · 관리자, 데스크 없음) — `components/mediai/`(화면) · `lib/mediai/`(파일 읽기 · 찾기 · 답) · `lib/storage/mediai.ts`(함수 부르기 · 꼭지 읽기, 실패는 `MediaiError` 번호 하나) · `tools/mediai-pc/`(AI 컴퓨터 켜기 파일) · migration `supabase/migrations/20261213100000_mediai.sql`. 흐름: 질문 `mediai_ask` → AI 컴퓨터 창이 3초마다 `mediai_next`로 하나씩 가져감 → 같은 컴퓨터의 Ollama → `mediai_answer` → 화면이 `mediai_my`로 봄. 서버 경로가 없고 AI 컴퓨터로 들어오는 길도 없다. 병원 숫자를 물은 글은 보내지 않고 브라우저에서 `lib/mediai/numbers/`(질문 읽기 · 답 글)와 `lib/storage/mediaiNumbers.ts`(원장은 RLS, 관리자는 `admin_rows`)로 바로 답한다. 통계 89개를 물은 글은 관리자만 `components/mediai/stats/`(의원 비교의 `comparePlan` 읽기 + `consulting_board` → 통계 탭과 같은 카드 셈 → 글)로 답한다 (ADR-079, `specs/mediai/design.md` · `specs/mediai-numbers/design.md` · `specs/mediai-stats/design.md` · `specs/mediai-chat/design.md`). 대화(ADR-090, `specs/mediai-chat`): 앞 대화는 화면 메모리에만 두고 `lib/mediai/chat/`(순수 함수: `turn` 길 고르기 · `follow` 이어 묻기 · `calc` 셈과 계산 검사 · `understand` 알아듣기 글)가 차례마다 길을 고른다. 숫자 · 통계 · 상병 · 가격의 짧은 이어 묻기는 코드가 잇고, 메뉴얼 · 가격 차례의 알아들은 질문만 앞 대화(`context`, 600자)로 질문과 함께 서버에 두며 AI 컴퓨터가 알아들은 말(`heard`, 300자)을 돌려준다. 숫자 질문으로 알아들으면 바꾼 질문 글(`route`)만 돌려주고 화면이 다시 읽는다. `specs/mediai-stats` AC-13502.2의 '누적 · 누계 · 통산 되묻기' 단서는 견주는 말 · `달마다`가 함께 있으면 쓰지 않는다(`specs/mediai-chat` AC-13903.6, ADR-090)
- 컨설팅 탭(관리자만, ADR-083): 주소 `app/(app)/consulting/`(종합상황실 + 여덟) → `components/consulting/`(`provider.tsx`가 의원들 자료를 한 번 읽어 기억 · `ConsultingNav` · `ConsultingFrame` · 공용 `parts/` · 화면마다 폴더 하나) → `lib/consulting/`(순수 셈: 지표 · 기간 · 나눠 보기 · 신호 · 예상 · 같은 조건 · 진료 과정 · 시뮬레이터 · 벤치마킹 · 성과 · 보고서) · 읽기 `lib/storage/consulting.ts` · 기록 `consultingNotes.ts` · 파일 `consultingFiles.ts`. 통계 카드는 의원 비교의 카드 셈과 그림을 그대로 쓴다. AI 다듬기 서버 경로 `app/api/ai/consulting/`, 보내는 글 · 검사 `lib/ai/consulting/`(순수) — `specs/consulting/design.md`
- 체험판(로그인 없이, ADR-086): `middleware.ts`가 `lib/demo/route.ts`로 길을 정함 → `app/(demo)/demo/` → `components/demo/`(`DemoGate` = 통로를 바꿔 끼운 뒤에만 그림 · `paths.ts` = 주소와 탭 이름 · `screens.tsx` = 주소마다 진짜 화면 부품, 화면마다 따로 받음 · `useDemo.ts`) → `lib/demo/`(이름표 `mode.ts` · 설치 `install.ts` · 응답기와 지어낸 자료). 진짜 화면이 가져다 쓰는 것은 `lib/demo/mode.ts`와 `useDemo`뿐이다. 보일 탭은 틀이 `lib/demo/tabs.server.ts`로 읽어 `AppShell hiddenTabs`로 준다(목록 · 셈은 `components/shell/demoTabs.ts`, 새 탭을 더하면 여기에도 — SQL에는 넣지 않는다, 줄이 없어야 꺼진 채 시작한다). 앱에 화면(`(app)/…/page.tsx`)을 더하면 `paths.ts` · `screens.tsx`에도 더한다(`screens.test.tsx`가 견줌)
- SAM점검(청구 탭 안쪽 메뉴): `app/(app)/claim/sam` → `components/claim/sam/`(화면 · 상태 `useSam`) · 환자 줄 `components/claim/rows/Sam*.tsx` · `NoticeRows.tsx`(울타리) · Worker `workers/sam.worker.ts`(입구 `samClient.ts`, 일 `samJobs.ts`) · 환자 구역 `lib/precheck/sam/`(읽기 parse · 엔진 자료 month · 쓸 규칙 rules · 점검 check · 처방별 상병 needs · 부위 sites · 병원 짝 pairs · 통보서 notice · 엑셀 excel) · 약 상병표 `lib/precheck/sam/dxNeeds.json` · 설정 `lib/storage/samSettings.ts`. 도우미 없이 된다 (ADR-081, specs/sam-check). 도우미가 있으면 청구 파일을 찾아 준다(ADR-082): 화면 `useSamFolder` → `samLane`(차례 → 잇기 → 일 하나 → 닫기) → 도우미 `Precheck.Core/Sam/`(`sam.latest`) → 조각은 통로 포트로 Worker(`samPort.ts`) → 검사 `lib/precheck/sam/folder.ts`
- 데스크 계정은 매출·통계를 정의자 함수로 쓰기만 한다(값 못 읽음, ADR-049) — 데스크로 켜진 비트 PC의 저절로 올리기가 데스크 병원(`my_desk_hospital_id()`)의 계획·잡기·보고, 날짜·참거짓만 주는 표시 넷, 쓰기 넷(`desk_*` 열하나)을 부른다. 표·정책·기본값은 그대로 · migration `supabase/migrations/20261124020000_desk_upload.sql`(`20261124010000_admin_sync.sql` 다음에 붙임), `specs/admin-view/design.md` '데스크 계정 올리기'

## 패턴
- 서버 코드는 `app/api/ai/` 하나. 나머지는 브라우저 + Supabase RLS (§0). 예외: 인증(콜백·middleware·페이지 guard)은 세션과 내 줄, 관리자만 보는 탭 목록, 보는 의원 한 줄(ADR-046)만 읽는다. 체험판 틀은 세션 없이 `demo_tabs`만 읽는다 (ADR-004·ADR-042·ADR-046·ADR-086)
- 같은 효과면 코드 대신 DB 제약. 예: 급여 `final` 잠금, 승인 DB 함수
- 통계: 원래 숫자는 `aggregate`, 비율·'집계 중' 판정은 `compare`, 저장 모양은 `payload` (`specs/stats-core/design.md`)
- 통계 탭 카드: 모으기(collect) → 모델(model) → 그리기(BoardCard) 셋으로 나눈다. 그리기 입력은 합계 slice뿐이라 앱 화면 · 보고 미리 보기 · 받는 HTML이 같은 모델 · 그리기 코드를 쓴다. 차트번호 · 환자 이름 · 환자별 날짜는 slice에 넣지 않는다 (ADR-065, `specs/stats-board/design.md`)
- 저장은 세기 숫자만. 비율은 읽을 때 계산한다
- 날짜는 `lib/analytics/dates.ts` 한 곳에서 한국 날짜로. 시험도 `TZ=Asia/Seoul`
- 오류 카드는 '무엇이 · 어떻게 고치나 · 번호'. 문구는 `lib/errors.ts` (§8)
- Server/Client Component: 기본은 Server. 값이 바뀌거나 브라우저 API가 필요한 부분만 `'use client'`로 작게 뗀다(예: 랜딩 히어로 차트). 움직임 로직은 순수 함수로 떼어 시험한다

## 데이터 흐름
```
[통계] 파일 끌어다 놓기 → Worker: parse → aggregate → compare → 화면
       화면 → toMonthPayload·toDayPayloads + 덮은 기간 → validate → lib/storage/stats.ts → stats_months·stats_days·stats_coverage
[매출] 통계 매출 칸 · `sales_day_codes`: 통계 [비트에서 불러오기] → 통계 조각 저장 뒤 같은 연결로 비트 PC 도우미 읽기(`revenue.days`, 빈 날만 31일 덩어리) → 확장 → lib/bridge → 집계만 → lib/storage(save_revenue_range) → sales_days·sales_day_codes(날마다 처방별 금액). 옛 달 합계 sales_codes는 읽기만 한다. 매출 탭은 없앴고 /revenue는 /stats로 넘긴다 (2026-11-14 바뀜, specs/stats-revenue)
[통계 탭] 비트 PC: [이 기간 불러오기] → Worker(진료 줄은 Worker 메모리에만) → 섹션 답 + board 합계(예약 탭 예약 여섯 칸도 Worker로만) ─┐
         다른 PC · 관리자 보는 중: stats_snapshots(고른 열쇠 + all + 달 열쇠 board 줄) → composeSnapshot ─────────────┤
         + 저장 숫자(stats_days · sales_days) · 예약 수 · 목표 · 새 표 넷(stats_ad_costs · stats_doctor_goals · stats_group_goals · stats_peer_medians)
         → useBoardSources → BoardSources → collectAll → BoardData(합계 slice) → 모델 → 카드 · 보고 미리 보기 · 받는 HTML(slice + 보기 꾸러미) · PDF(인쇄 창, body.board-print)
         비슷한 병원 가운데값: 정의자 함수 stats_peer_medians(열쇠)가 다른 승인 병원 board 줄 peer 숫자의 가운데값 · 병원 수만 준다(5곳 미만이면 0줄, 이름 · id 없음) (ADR-066)
[입력] 직원·급여·일일마감·보고 → 브라우저 → Supabase(RLS)
[재고] 목록·세기·입고 확인·엑셀 넣기 → lib/storage/inventory.ts → Supabase(RLS 원장만) · DB 함수(지금 수량을 저장 순서로 맞춤)
       명세서 사진 → 브라우저가 줄임(JPEG, 긴 변 1,600px) → app/api/ai/inventory/invoice: 승인 확인 → DB에서 물품 이름·단위 → Claude API(사진 + 번호 목록)
       → 답 검사 → 확인 화면에서 고치기 → [저장]만 사진을 Storage inventory-photos에 올림 → save_inventory_receipt → 맞춘 이름 기억 (ADR-034)
       엑셀: 양식이면 AI 없이 / 아니면 머리 줄 + 앞 줄 5개 → 개인정보 모양 검사(화면·서버) → app/api/ai/inventory/columns → 칸 맞춤
       → 브라우저가 모든 줄 읽기 → 미리 보기 → [넣기]
       비트 코드: stats_months의 payload->rx(이미 저장된 처방 코드·이름·환자 수) → 고르기 → inventory_items 넣기 (서버 경로·Claude로 가지 않음)
[업무일지] 칸 입력 → 자동 저장(800ms, 바뀐 칸만, 막는 모양 칸 뺌) → worklog_days(RLS). 화면은 60초마다·다시 보일 때 다시 읽는다
[AI]   [AI 분석] → app/api/ai: 승인 확인 → DB 집계 읽기(stats_months 세 달 + stats_rx_groups 묶음 이름, specs/ai-report-stats) → validate → Claude API
       → 답 검사(근거 숫자는 앱이 채움) → ai_reports 저장(그 달 덮어씀) → ai_usage 기록 → 화면(글자로만) (ADR-024)
[서식] 대충 적은 글(500자까지) → 개인정보 모양 검사(화면·서버) → app/api/ai/forms: 승인 확인 → Claude API(<memo>, effort low)
       → 답 검사 → 카드 → 화면에서 고치기 → form_notices(RLS, 달·카드·테마·글자 색 accent만). 적은 글은 저장·로그하지 않는다 (ADR-028)
       환자 안내문: 적은 글 → app/api/ai/forms/guide → 답 검사(메모에 없는 숫자면 버림) → 칸 → 화면에서 고치기 → form_guides(RLS)
       AI 그림: 그릴 것(20자까지) → app/api/ai/forms/guide/picture(effort medium) → 도형·색 이름·숫자 검사 → 앱이 그림 (ADR-028 덧붙임)
       AI 배경: 적은 말(30자까지) → 개인정보 모양 검사(화면·서버) → app/api/ai/forms/background: 승인 확인 → 하루 한도(take_ai_image, 20장)
       → OpenAI 그림 AI(고정 프롬프트 + 적은 말) → JPEG base64 → 브라우저가 강조색·작은 그림 → 미리보기
       → [내 배경으로 저장]만 form_backgrounds(RLS) + Storage form-backgrounds → 안내문 theme = bg-<id> (ADR-029)
[고시·공지] Vercel Cron(한국 07시대 + 09~23시대 두 시간마다) → GET /api/ai/notices/collect(CRON_SECRET) → 모으기 계정 로그인(anon 열쇠 + 비밀번호)
       → 심평원 공지·심사기준·복지부 RSS(정해 둔 주소만) → 고시 번호로 묶기 → 붙임 글자 → Claude 요약(바로 또는 일괄) → 공용 표(notices 등) (ADR-036~038)
       ② 규칙 살피기(일괄 결과 거두기 바로 뒤): 규칙표 판 날짜 뒤에 올라온 고시가 근거인 점검 규칙마다 새 고시 글 + 규칙 JSON → Claude(effort high) → 앱 검사를 지난 판만 rule_changes(공용 표), 못 지나면 '사람이 봐야 함' (ADR-040)
       청구 화면 → RLS로 살아 있는 판 읽기(rule_changes − 내 병원 되돌림 rule_change_marks) → Worker 설정 묶음 ruleUpdates → Worker가 다시 검사·합쳐 진료일에 맞는 판으로 점검(네트워크 없음)
       화면(/notices · ?id= · /notices/week) → lib/storage/notices.ts → RLS(승인된 원장만). 읽음·별표·메모·규칙 확인 → notice_marks, 내 낱말 → notice_keywords
       [묻기] 질문(1~300자) → 환자 정보 모양 검사(화면·서버) → POST /api/ai/notices/ask → 하루 20번 표(take_notice_ask) → DB의 글 + 질문 → Claude → 답(글자로만, 저장 안 함)
[입지 분석] 관리자 화면 → components/location/clients.ts → POST /api/ai/location/query: 관리자 확인 → 정해 둔 종류·칸 → 정해 둔 host(공공데이터포털·카카오 로컬, 열쇠는 서버 환경 변수)
       → 답 읽기 → 화면(카카오 답은 볼 때만) · 후보 저장 = 고른 점·적은 글 + 공공 자료 숫자(그날 값) → lib/storage/location.ts → location_*(RLS 내 병원 + admins 줄)
       지도: 카카오 지도 SDK(NEXT_PUBLIC_KAKAO_MAP_KEY, /location만 CSP·Referrer 넓힘) · 대시보드가 열릴 때 30일 지난 후보의 새 경쟁 의원 확인 → location_events (ADR-043~045)
[백업] [백업 내려받기] → 브라우저가 내 병원 모든 표 읽기 → JSON 파일 하나
[청구] (예정) 도우미(비트 DB·화면) → 확장 → lib/bridge(풀지 않음) → Worker → 화면(보기 모양, PC 메모리만)
       고친 메모·완료 표시 → 도우미가 그 PC에 암호화 저장. 서버에는 건수(정수)·설정만 (ADR-020·021)
[도우미 통로] 확장 길: 페이지 ─chrome.runtime 포트─ 확장 ─네이티브 메시징─ 도우미(크롬이 켬) (확장이 보이는 의원, ADR-016)
       바로 잇기: 페이지 ─WebSocket ws://127.0.0.1:47613─ 도우미 창구 모드(--serve, 윈도 켤 때 켬) (확장 없음, ADR-072)
       창구는 루프백만 듣고 Origin·Host·같은 윈도 사용자를 본다. 두 길 모두 → lib/bridge → Worker (PC 안)
[도우미 새 판] 도우미 창구 모드 ─https─ n-medi.vercel.app/helper-update/latest.json → github.com 릴리스 zip
       → SHA-256 · RSA 서명(UpdateKey.cs) · zip 항목 검사 → 웹 연결 없고 쉴 때 *.old로 바꾸기 → 새 도우미 30초 안 준비 안 되면 되돌림·24시간 건너뜀 (ADR-072)
[수납일지 시트] 비트 DB ──읽기만──> 도우미 0.14.0 ──HTTPS(주소 HMAC 확인)──> 수납 구글 코드 ──> 그 달 '일일 수납일지' 파일 · 웹앱 브라우저에는 숫자만(넣은 줄 수·결과) ──> Supabase gsheet_runs(숫자)·gsheet_months(파일 id)·gsheet_settings(설정) (ADR-052)
[예약 캘린더] 웹앱 브라우저 (lib/gcal) <──fetch(text/plain, 비밀 글자)──> 예약 구글 코드 ──> 고른 캘린더 하나 · 로그인한 사용자 권한(RLS) ──> Supabase calendar_appts(+g_* 칸)·calendar_allday·gcal_*(연결·상태·고쳐야 할 것·지움 줄·off 날) (ADR-053)
```
- 환자 줄·차트번호·파일 이름은 Worker 밖으로 나가지 않는다. 차트번호는 메모리 안 번호로만 쓴다 (§4)
- 예외는 청구·환자 연락 화면뿐이다: 일을 하려면 PC 화면에 환자 줄(차트번호·이름·전화)을 보여야 한다. 그 줄은 화면 줄 울타리 안에서만 그리고 서버·저장소·로그로 가지 않는다 (ADR-020)
- 서버로 가는 것: 통계·매출 집계, 재고(거래명세서 사진 포함), 직원 이름·직종·금액, 일일마감·보고 내용, 병원 이름 (§4)
- Claude API로 가는 것: 서버가 DB에서 꺼낸 집계와 인건비 총액뿐. 직원 이름·개인별 급여는 안 보낸다 (§2-3). 예외는 둘이다. 서식 AI 정리: 사용자가 적은 글(500자까지, 전화·주민번호·메일 모양이면 안 보냄)과 오늘 날짜. 환자 안내문은 적은 글, AI 그림은 그릴 것(20자까지)만 보낸다 (ADR-028). 재고 탭: 거래명세서 사진 한 장(브라우저가 줄인 JPEG)과 서버가 DB에서 읽은 물품 이름·단위, 엑셀 머리 줄과 앞 줄 5개(칸마다 40자, 전화·주민번호·메일 모양이면 안 보냄, 앱 양식 엑셀은 부르지 않음). 환자 정보는 보내지 않는다 (ADR-034)
- OpenAI 그림 AI로 가는 것: 휴진 안내 AI 배경의 고정 프롬프트와 적은 말(30자까지, 전화·주민번호·메일 모양이면 안 보냄)뿐이다. 병원·환자·안내문 카드·사용자 정보는 보내지 않는다. 서버만 부르므로 CSP는 그대로다 (ADR-029)
- 고시·공지도 예외다: 심평원·복지부 공개 글(본문·붙임)과 묻기 질문(300자까지, 환자 정보 모양이면 안 보냄)을 Claude로 보낸다. 병원·사용자·환자 정보는 보내지 않는다. 사이트·Claude는 서버만 부르므로 CSP는 그대로다 (ADR-038)
- 채팅 입력에 전화·주민번호·메일 모양이 있으면 보내지 않는다. 처방명은 '데이터'로 감싼다 (§6-2)
- AI 경로 로그에는 오류 번호·경로만 남긴다 (§8)

## DB 표 (§5)
모든 표에 `hospital_id`를 둔다(§0). 모든 표에 RLS.
예외: 고시·공지 공용 표(`notices`·`notice_posts`·`notice_sources`·`notice_weeks`)와 `notice_collectors`·`notice_runs`는 병원과 상관없어 `hospital_id` 없이 한 벌이다 (ADR-037) · 관리자만 보는 탭 `tab_access`와 체험판에 보이는 탭 `demo_tabs`도 병원과 상관없는 한 벌이다 (ADR-042·ADR-086) · 자료실 `library_files`도 모든 의원이 같이 보는 한 벌이다 (ADR-051) · 공지사항 `announcements`·`announcement_files`·`announcement_reads`도 모든 의원이 같이 보는 한 벌이다(읽음 줄은 계정마다, ADR-065) · MediAi 메뉴얼 `mediai_docs`·`mediai_sections`·`mediai_state`도 모든 의원이 같이 쓰는 한 벌이다 (ADR-079)
병원별 표에는 보기 정책 둘(ADR-046): permissive `관리자 보는 의원 읽기`(보는 의원 줄 select) + restrictive `보는 중에는 그 의원만 · 쓰기 없음`(보는 중이면 그 의원 줄만·쓰기 모두 실패). 예약 줄(`calendar_appts`)·환자·청구 표는 restrictive만(보는 중 아무 줄도 안 보임). 보는 중이 아니면 둘 다 아무것도 바꾸지 않는다. 새 병원별 표 migration도 둘을 더한다(`supabase/adminView.rls.test.ts` AC-8002.8이 잡는다). 목록·까닭은 `specs/admin-view/design.md` '병원별 표'

| 표 | 내용 |
|---|---|
| `hospitals` | 병원 이름·신청자 이름·연락처·이메일·상태(가입 신청 줄). 요양기관번호는 받지 않는다(2026-10-28 사용자) |
| `admins` | 관리자 줄(`user_id`·`is_owner` 주 관리자 표시, 참인 줄은 하나). 처음 한 줄(운영자)은 SQL 편집기로(`first-admin.sql`) 넣고 `20261122000000_multi_admin.sql`이 주 관리자로 표시한다. 그 뒤는 관리자가 가입 승인 화면 '승인' 탭에서 승인된 원장 계정을 정하고 뺀다 — 정의자 함수 `set_admin`·`admin_hospitals`(관리자만, 자기 자신·주 관리자는 못 바꿈). 사용자 표 권한은 내 줄 읽기뿐 (ADR-041·ADR-042, specs/multi-admin) |
| `tab_access` | 관리자만 보는 탭(공용 표, `hospital_id` 없음): `path`(탭 주소, `/dashboard`·`/settings`·`/admin` 빼고)·`admin_only`. 줄 없는 탭 = 관리자만. 읽기는 로그인한 사람 모두, 쓰기는 정의자 함수 `set_tab_access`(주 관리자만). 관리자가 아닌 계정의 메뉴·주소만 막고 RLS는 그대로 (ADR-042, specs/multi-admin) |
| `demo_tabs` | 체험판에 보이는 탭(공용 표, `hospital_id` 없음): `path`(탭 주소, `/dashboard`·`/admin` 빼고)·`shown`. 줄 없는 탭 = 꺼짐. 읽기는 로그인 안 한 사람도, 쓰기는 정의자 함수 `set_demo_tabs`(주 관리자만) (ADR-086, specs/demo) |
| `library_files` | 자료실 파일 한 줄(공용 표, `hospital_id` 없음 — 모든 의원이 같은 한 벌): 올릴 때의 파일 이름 `file_name`(1~200자, 하나만 — 판 묶기·받을 때 저장 이름)·보이는 이름 `name`·분류 `category`(`install`·`guide`·`other`)·설명 `description`(60자까지)·바구니 이름 `storage_path`(uuid, 하나만)·크기 `size`(0~52,428,800바이트)·올린 관리자 `uploaded_by`·`created_at`. 읽기는 승인된 의원의 원장·데스크·관리자, 넣기(`uploaded_by` = 자기 id)·지우기는 관리자만, 고치기 권한 없음. 파일은 Storage `library`. migration `20261125000000_library.sql` (ADR-051, specs/library) |
| `announcements` | 공지사항 글 한 줄(공용 표, `hospital_id` 없음): `id`·제목 `title`(1~80자, 앞뒤 빈칸 없음)·내용 `body`(1~5,000자, 빈칸만은 안 됨)·맨 위 고정 `pinned`·글쓴 관리자 `author_id`(계정이 지워지면 비움)·`created_at`·고친 때 `edited_at`. 표 권한·정책이 없고 정의자 함수로만: 목록 `announce_list`(승인된 원장·관리자, 고정 먼저·새 글부터 500개, 계정마다 안 읽음 표시)·안 읽은 id `announce_unread`·새 글과 고치기 `announce_save`·지우기 `announce_delete`(관리자만, 다른 의원 보는 중 42501)·읽은 의원 `announce_read_clinics`(관리자만). 데스크는 빈 답. migration `20261205100000_announce.sql` (ADR-065, specs/announce) |
| `announcement_files` | 공지 붙은 파일 한 줄: 글 `announcement_id`(글을 지우면 함께)·원래 파일 이름 `name`(1~255자)·바구니 이름 `path`(uuid, 하나만)·크기 `size`(0~52,428,800바이트)·`created_at`. 한 글에 5개까지(`announce_save`가 세어 23514). 파일은 Storage `announce`. 표 권한·정책 없음(정의자 함수로만). migration `20261205100000_announce.sql` (ADR-065, specs/announce) |
| `announcement_reads` | 계정마다 공지 읽음 한 줄: 글·`user_id`·처음 읽은 때 `read_at`(글·계정을 지우면 함께). 넣기는 `announce_mark_read`(승인된 원장만, 다른 의원 보는 중 42501, 이미 있으면 그대로)뿐. 가입(승인) 전에 올린 글과 자기 글은 줄 없이 읽은 글로 본다. 표 권한·정책 없음. migration `20261205100000_announce.sql` (ADR-065·066, specs/announce) |
| `admin_views` | 관리자가 다른 의원을 본 기록 = 보기 줄: `id`(이 브라우저의 보기 열쇠)·`user_id`·`hospital_id`·`started_at`·`ended_at`. 열쇠는 끝나지 않은 12시간 안 줄일 때만 통한다. 표 권한·정책이 없고 정의자 함수 `start_admin_view`·`stop_admin_view`·`my_admin_view`·`admin_view_log`(최근 30일, 관리자만)로만 다룬다. 지우지 않는다, 보인 의원에는 알리지 않는다 (ADR-046, specs/admin-view) |
| `hospital_regions` | 관리자가 정한 의원 지역 한 줄: `hospital_id`·`sido`(17개 시·도 이름, null = '지역 모름'으로 정함)·`updated_at`. 줄이 없으면 앱이 병원 정보 주소에서 읽는다. 표 권한·정책이 없고 `set_hospital_region`·`admin_view_hospitals`(관리자만)로만. 의원 비교 숫자는 정의자 함수로 읽는다(관리자만, 승인된 병원, 이름·연락처·차트번호 없는 칸): 옛 세 표는 `admin_rows`(의사랑은 `admin_uis_rows`), '통계 나란히 보기'는 `admin_compare_rows`(날 숫자 · 작은 표) · `admin_snapshot_rows`(저장본 조각)까지 (ADR-047·ADR-077, specs/admin-view · specs/compare-all) |
| `auto_upload_plans` | 저절로 올리기 채울 기간 한 줄: `hospital_id`·`months`(1·2·3·6·12·24·36·60·120달, 줄이 없으면 2달)·`updated_at`. 표 권한·정책이 없고(함수로만) 관리자만 정의자 함수 `set_auto_upload_months`로 바꾼다(줄여도 매출·통계 줄은 지우지 않음). 의원 쪽은 `my_auto_upload_plan`으로 자기 병원 채울 기간·다 올라온 날 두 칸만 읽는다 (ADR-048, specs/admin-view) |
| `auto_upload_status` | 저절로 올리기 상태 한 줄: `through_day`(다 올라온 날)·`filled_from`(채운 가장 이른 달 1일)·`last_ok_at`·`error_code`(오류 번호만)·`error_at`·`bit_mark`(처음 올린 비트 PC 요양기관번호 SHA-256, 번호 글자 없음)·`lease_by`·`lease_until`(잡음 7분). 표 권한·정책이 없고(함수로만) 승인된 원장의 탭이 `claim_auto_upload`·`report_auto_upload`로 자기 병원 줄만 쓰며(보는 중·데스크는 막힘), 관리자만 `admin_auto_upload_list`로 읽는다(잡음·표시 칸 없음). 의원 비교 달 고르기의 가장 이른 달은 `admin_compare_first_month` (ADR-048, specs/admin-view) |
| `hospital_members` | 병원의 데스크 메일 한 줄: `id`·`hospital_id`·`email`(소문자·앞뒤 빈칸 없는 메일 모양 3~254자, 표 전체에서 하나)·`role`('desk'뿐)·`created_at`. 표 권한·정책이 없고 정의자 함수(`add_desk_member`·`desk_members`·`remove_desk_member`·`my_desk`)로만 다룬다. 데스크는 `my_desk_hospital_id()`와 '데스크 …' 정책이 연 표(`worklog_days`·`sunap_*`·`calendar_*` 표 권한대로, `worklog_settings`·`stats_rx_groups`·`calendar_rev` 읽기)만 쓴다. 그 일곱 표의 `hospital_id` 기본값·예약 트리거 둘은 `my_clinic_hospital_id()` (ADR-031, specs/desk-feedback) |
| `stats_months` · `stats_days` · `stats_coverage` | 통계 월 숫자 · 일 숫자(폰에서 '어제' 보기용. 칸: `month` 또는 `day`·`partial`·`source`·`payload`·`updated_at`, 완전한 줄은 덜 덮인 줄로 안 바뀌는 트리거) · 불러온 기간 한 줄씩(칸: `from_day`·`to_day`·`source`·`created_at`, 넣기만) |
| `dash_days` | 비트 PC 대시보드가 비트에서 읽은 날 줄(칸: `day`·`partial`·`payload`(통계 날 줄과 같은 모양)·`updated_at`). 통계 날 줄이 없거나 덜 끝난 날(오늘 등)만 두고, 대시보드만 `stats_days`와 합쳐 읽는다(통계 · 컨설팅 · 의원 비교는 안 읽음). 읽기는 그 병원 원장 + 관리자 보기, 쓰기는 정의자 함수 `save_dash_days`로만(올림 상태의 `bit_mark`와 같은 비트일 때만) (specs/dash-save) |
| `rx_groups` | 치료 묶음. 칸: 이름·코드 목록·순서. 즐겨찾기는 아직 없음. 매출 탭 묶음. 통계 처방별 추세는 따로 `stats_rx_groups`를 쓴다 (specs/revenue) |
| `stats_rx_picks` | 통계 처방 골라 보기에서 고른 처방 한 줄씩. 칸: `hospital_id`·`code`·`name`·`pick_order`. 낱개 처방이라 묶음 표(`rx_groups`)와 따로 둔다. 넣기·읽기·지우기만, 고치기 없음 (specs/rx-picker) |
| `stats_rx_groups` | 통계 처방별 추세의 묶음. 칸: `id`·`hospital_id`·`name`·`codes`·`sort_order`·`updated_at`. 저장은 `save_stats_rx_groups`로 목록 통째(새 묶음 넣기·고치기·빠진 묶음 지우기). 처방 하나는 한 묶음에만 든다(대소문자 무시, 저장이 끝날 때 DB가 검사). 매출 탭 묶음(`rx_groups`)과 따로 둔다. 더한 칸: 빼는 처방 `out_codes`(코드 목록, 그날 하나라도 받은 환자는 그 묶음에서 뺀다)·넣는 처방마다 조건 `cond`(`[{ code, unless }]`, 그날 `unless` 가운데 하나라도 받으면 그 넣는 처방으로는 세지 않는다). 두 칸은 칸 검사(`stats_rx_group_parts_ok`)를 지나야 하고, '한 묶음에만'은 넣는 처방에만 써서 빼는 처방·조건 처방은 다른 묶음의 넣는 처방이어도 된다. 두 칸 없이 저장하는 옛 탭은 고친 줄의 두 칸을 그대로 둔다(specs/group-exclude) (specs/treatment-trend) |
| `sales_days` | 일 매출 집계. 칸은 specs/revenue design.md 6절 |
| `sales_codes` | 달별 처방 코드 집계(코드·이름·건수·금액). 칸은 specs/revenue design.md 6절 |
| `sales_day_codes` | 날마다 처방 코드 집계(날·코드·건수·금액). 통계 매출 칸의 치료별 매출이 쓴다. 저장은 `save_revenue_range`(날 줄과 한 트랜잭션), 코드별 합은 `sales_code_totals`. `sales_days.day_codes`가 그날 이 줄이 있는지 적는다 (specs/stats-revenue) |
| `inventory_categories` · `inventory_items` | 재고 분류(이름 1~20자·차례) · 물품(분류·이름 1~40자·단위 하나·최소 수량·지금 수량 `qty`·마지막 센 수와 시각·가장 빠른 유통기한 `expiry`·거래처·단가·비트 코드 `bit_code`(병원 안에서 대소문자 없이 하나)·차례·안 씀 `hidden`·주문함 `ordered_at`). 이름은 병원 안에서 하나. 물품은 지우지 않고 숨기고, 물품이 있는 분류는 못 지운다. 지금 수량은 칸 권한이 없고 DB 함수만 고친다(저장 순서 규칙). 원장만 읽고 쓴다(데스크 정책 없음) (ADR-034, specs/inventory) |
| `inventory_counts` · `inventory_count_lines` | 세기(센 날 하나씩) · 세기 줄(물품마다 센 수·저장 시각). 읽기만, 쓰기는 DB 함수 `save_inventory_count`로만(날짜는 마지막 세기 날~한국 오늘, 같은 날은 덮어씀) (specs/inventory) |
| `inventory_receipts` · `inventory_receipt_lines` | 입고(명세서 날짜·거래처·사진 자리 `photo_path`·저장 시각) · 입고 줄(물품·수량·단가·금액). 읽기만, 쓰기는 DB 함수 `save_inventory_receipt`·`update_inventory_receipt`·`delete_inventory_receipt`로만. 저장하면 지금 수량에 더하고, 단가를 적은 줄은 물품 단가를 바꾸고, 주문함을 푼다 (specs/inventory) |
| `inventory_aliases` | 명세서에서 읽은 이름 → 물품(맞춘 이름을 기억해 다음엔 자동). 넣기·읽기·고치기·지우기 (specs/inventory) |
| `staff_members` | 직원 한 사람: 이름(1~20자)·직종(여섯, '기타'면 직접 적은 직종)·근무 형태(`regular`·`contract`·`part`)·주 근무시간(0~80, 0.5 단위)·입사일·퇴사일·연락처·생일·주소·은행·계좌번호·예약 시행자 id(병원 안 한 사람)·메모·올해 이미 쓴 연차(0~50)와 그 기간 시작일. 주민번호 칸 없음. 병원·이름·입사일 하나. 지우기는 퇴사일 + 3년이 지난 사람만. 표 열 개 모두 RLS `my_hospital_id()`(원장만), 데스크 정책 없음 (ADR-039, specs/staff) |
| `staff_week_plans` | 기본 근무 한 판: 직원·시작일·요일 7칸 `week`(jsonb, 1,000바이트까지, 안 모양은 앱 `checkWeek`)·토요일 격주 `sat_rotation`(`every`·`1-3`·`2-4`). 직원·시작일 하나 (specs/staff) |
| `staff_day_changes` | 바뀐 날 한 줄: 근무 시작·끝·점심(분, 10분 단위, 점심은 근무 안) 또는 쉼(모두 비움)·메모(50자). 직원·날 하나 (specs/staff) |
| `staff_overtime` | 더 일한 시간: 직원·날·종류(`extended`·`night`·`holiday`)·분(30분 단위 30~1440). 직원·날·종류 하나 (specs/staff) |
| `staff_leaves` | 휴가 하루 한 줄: 묶음 `group_id`·직원·날·종류(`annual`·`half`·`family`·`sick`·`maternity`·`unpaid`)·반차 오전·오후·유급(병가만 고름)·메모. 고치기 없음(묶음을 지우고 다시 넣음). 예약 시행자와 이어진 직원이면 트리거(`staff_leave_link`)가 `calendar_allday` 휴무 줄을 넣고, 연결을 바꾸면 `staff_member_relink`가 다시 맞춘다 (ADR-039, specs/staff) |
| `staff_settings` | 병원 직원 설정 한 줄: 연차 기준 `leave_basis`(`hire`·`jan1`)·못 쓴 연차 `leftover`(`pay`·`carry`)·급여 항목 `pay_items`(jsonb 배열 30개·4,000바이트까지, 기본 기본급·연장수당·식대·인센티브·상여). 지우기 없음 (specs/staff) |
| `staff_incentive_rules` | 사람마다 인센티브 규칙: 이름·방식(`per_case`·`fixed` 금액, `percent` 0~100)·차례 (specs/staff) |
| `staff_pay_lines` | 달·사람마다 급여 줄: 항목 금액 `amounts`(jsonb 객체)·그때 인센티브 규칙과 실적 `incentives`·조정(±1억)·조정 까닭. 직원을 지우면 `staff_id`만 비워 남는다(달별 인건비 그대로). 잠금 없음, 지우기 없음 (ADR-039, specs/staff) |
| `staff_pay_months` | 병원·달마다 한 줄: 병원 부담분·저장한 날·지난달 금액 가져온 날. 지우기 없음 (specs/staff) |
| `staff_files` | 직원 파일 한 줄: 서류(`doc`, 직원마다 PDF·JPEG·PNG 20개까지) 또는 세무사 파일(`tax`, 달마다 PDF·ZIP·XLSX·XLS·JPEG·PNG 20개까지)·이름·경로(`<병원 id>/doc/<직원 id>/…`·`<병원 id>/tax/<YYYY-MM>/…`)·크기·종류. 고치기 없음. 파일은 Storage `staff-files` (specs/staff) |
| `worklog_days` | 업무일지 하루 한 줄: 인원 2·수입 8·지출 4칸은 글자, 비고 5·업무사항 1·항목 이름 12칸 · 업무사항 글씨 크기 `memo_font_pt`(8·9·10·11·12·14·16pt, 기본 11, specs/worklog-memo-font) · 현금 시재(장수 8칸·그날 시재·환불/미수입금 현금 표시·차이 이유, specs/worklog-cash-float) |
| `worklog_settings` | 병원 업무일지 설정 한 줄: 시재 금액 `cash_float`(기본 300,000원) (specs/worklog-cash-float) |
| `sunap_days` | 수납일지 마감한 날 한 줄: `work_date`·`closed_at`·`late`(늦은 마감)와 합계 숫자 24칸(내원·구분·Block·물리치료·예약·결제별 건수·금액, 0~10억 정수). 환자 줄은 없다(장부는 접수 PC 도우미 저장). 다시 마감하면 덮어쓰고 마감 풀기는 지운다. 저장은 `lib/storage/sunap.ts` (specs/sunap-ilji) |
| `sunap_spends` | 수납일지 그날 지출 한 줄: 종류(`cash`·`card`·`etc`·`parking`)·내용(1~50자, 개인정보 모양은 앱이 안 보냄)·금액(0~1억). 넣기·읽기·고치기(종류·내용·금액)·지우기 (specs/sunap-ilji) |
| `sunap_settings` | 병원 수납일지 설정 한 줄: Block·물리치료 묶음 id(`block_group`·`pt_group`, 통계 처방 묶음, 바깥 키 없음 = 지워지면 안 고름)·예약 메모 말 `rsv_words`(jsonb 객체, 4,000바이트 미만). 지우기 없음 (specs/sunap-ilji) |
| `sunap_edits` | 수납일지 고친 칸 하나마다 한 줄: `work_date`·`chart`(1~20자)·`field`(`cash`·`card`·`transfer`·`unpaid`·`block`·`pt`·`rsv`·`note`)·`value`(jsonb, 칸마다 모양 제약, null = 되돌린 칸)·`updated_at`(DB가 적음). 이름 없음. 원장·데스크가 읽기·upsert만(지우기 없음), 관리자 보기 없음. 한국 오늘−90일보다 이른 줄은 넣을 때 DB가 지운다. 저장은 `lib/storage/sunapShare.ts` (ADR-062, specs/sunap-share) |
| `sunap_fixed` | 수납일지 처음 마감 때 굳힌 그날 한 줄: `work_date`·`late`(늦은 마감)·`fixed`(차트번호 → 예약 종류 jsonb, 60,000바이트까지)·`updated_at`. 마감을 풀어도 남는다. 권한·지우기는 `sunap_edits`와 같다 (ADR-062, specs/sunap-share) |
| `calendar_settings` | 병원 예약 탭 설정 한 줄: 종류 `kinds`·시행자 `staff`(jsonb 배열, 8,000바이트 미만, 안 모양은 앱이 `checkCalendarSettings`로 봄)·보이는 시간 `open_hour`(5~12)·`close_hour`(12~24)·`sunday`. 지우기 없음 (specs/clinic-calendar) |
| `calendar_appts` | 예약 한 줄: 날짜·시작(분, 10분 칸)·길이(5~240분)·환자 이름(1~20자)·차트번호(숫자 10자리까지, 신환은 비움)·시행자·종류(id와 그때 이름)·메모(100자)·상태(`auto`·`came`·`noshow`·`cancel`)·도착 자동 `auto`(비트 PC가 정함)·처음 자리 `orig_day`·`orig_start`(트리거만 적음). 전화·성별·나이·생일 칸 없음. 넣을 때마다 한국 오늘 − 1년보다 이른 예약·종일 줄을 트리거가 지운다 (ADR-030, specs/clinic-calendar) |
| `calendar_allday` | 예약 탭 종일 한 줄: 메모(1~20자) 또는 시행자 휴무(같은 날 같은 시행자 하나). 고치기 없음(지우고 다시 넣음) (specs/clinic-calendar). 반차 `part`(`am`·`pm`, 휴무 줄만)·휴가 줄 `leave_id`(`staff_leaves`, 함께 지워짐)는 직원 휴가 트리거만 쓴다(사용자 넣기 칸 그대로) (ADR-039, specs/staff) |
| `calendar_rev` | 병원마다 예약 바뀜 숫자 한 줄. 위 세 표가 바뀔 때마다 트리거(`calendar_bump`)만 늘리고 사용자는 읽기만 한다. 화면이 5초마다 읽어 바뀌면 다시 읽는다 (specs/clinic-calendar) |
| `clinic_profiles` | 병원 정보 한 줄: `display_name`(1~50자)·`phone`(숫자 9~11자)·`address`(100자)·`honorific`(원장님·대표원장님·선생님)·`hours`(월~일 7칸, 분)·`closed_dates`·`staff`(원장님·직원, 예약 시행자를 합침, 12,000바이트까지)·`logo_path`·`updated_at`. 원장만 넣고 고치고 데스크는 읽기만, 지우기 없음. 넣고 고치면 `calendar_bump`로 rev가 오른다. 처음 실행 때 예약 설정 시행자를 옮긴다. `claim_hospital_settings.input_mode`(null·code·date, 원장만 고침)도 같은 SQL `20261119000000_clinic_profile.sql` (ADR-033, specs/clinic-profile) |
| `contacts_companies` · `contacts_people` · `contacts_equipment` · `contacts_repairs` | 주소록: 업체(분류 `supplier`·`repair`·`agency`·`other`, 이름 1~40자 병원 안에서 하나, 대표 전화·하는 일·품목·주소·홈페이지·사업자번호·계좌·사이트 아이디·사이트 비밀번호·메모) · 담당자(이름 1~20자 업체 안에서 하나, 휴대폰·맡은 일) · 장비(이름·일련번호, 겹침 제약 없음, 들여온 날·무상 수리 끝나는 날) · 수리 기록(날짜·내용 1~200자·비용 0~9,999,999,999원 또는 비움). 바깥 키는 (`hospital_id`, 부모 id) 둘로 걸어 남의 병원 부모 밑에 못 달고, 업체를 지우면 담당자·장비·수리 기록이, 장비를 지우면 그 수리 기록이 함께 지워진다. 원장만(`my_hospital_id()`) 읽고 넣고 고치고 지우며 데스크 정책은 없다. 엑셀 넣기는 부른 사람 권한 함수 `contacts_import(jsonb)` 한 번(한 트랜잭션, 엑셀로는 지우지 않음). 사이트 비밀번호·계좌는 잠그지 않고 글자로 둔다. SQL `20261121000000_contacts.sql` (ADR-035, specs/contacts) |
| `ai_usage` | 달별 토큰·비용 |
| `ai_reports` | 달별 AI 리포트(병원·달마다 하나, 다시 분석하면 덮어씀)·만들 때 쓴 숫자의 지문. 쓰기는 DB 함수로만 (ADR-024) |
| `form_notices` | 서식 휴진 안내 한 줄: 연·월·카드(1~4장, jsonb)·테마. 대충 적은 글은 두지 않는다. 칸은 specs/forms design.md 8절 (ADR-028). 테마 칸은 고른 그림 값(null·`auto-2`·`<열쇠>`·`<열쇠>-2`·`bg-<내 배경 id>`, 40자까지)이다 (specs/forms-themes design.md 2절). 글자 색 칸 `accent`는 null(자동) 또는 `#` + 소문자 16진수 6자리다 (specs/forms-accent design.md 2절) |
| `form_guides` | 서식 환자 안내문 한 줄: 안내문 칸·고른 그림·AI로 그린 그림을 `content`(jsonb 객체, 16,000바이트까지) 하나에 담는다. 안 모양은 앱이 `checkGuideValue`로 본다. 대충 적은 글은 두지 않는다. 칸은 specs/forms-guide design.md 7절 (ADR-028 덧붙임) |
| `form_backgrounds` | 서식 휴진 안내 '내 배경' 한 장: 적은 말 `words`(1~30자)·강조색 `accent`·작은 그림 `thumb`(120×170 JPEG base64, 16,000자까지)·그림 자리 `path`(`<병원 id>/<id>.jpg`, DB가 만듦). 큰 그림은 Storage `form-backgrounds`에만. 넣기(세 칸만)·읽기·지우기, 고치기 없음. 화면은 30장까지. 칸은 specs/forms-themes design.md 8-1절 (ADR-029) |
| `ai_image_days` | 병원·한국 날짜마다 AI 배경 장 수(0~20). 표 권한·정책이 없고 DB 함수 `take_ai_image()`로만 센다(하루 20장, 보내기 전에) (ADR-029) |
| `notices` · `notice_posts` · `notice_sources` · `notice_weeks` | 고시·공지 공용 표(`hospital_id` 없음): 묶음 한 줄(제목·종류·올린 날·고시 번호·본문과 붙임 글자 각 20,000자·관련 여부·AI 요약·점검 규칙 연결·요약 상태) · 출처 글(두 사이트 https 주소·붙임 링크) · 출처 상태(확인·성공·멈춘 시각, 지난 글 채우기) · 주간 모음(월요일마다 꼭 알 것 0~3개). 읽기는 승인된 원장과 모으기 계정, 넣기·고치기는 모으기 계정만, 지우기 없음 (ADR-037, specs/notices) |
| `notice_collectors` · `notice_runs` | 모으기 계정 허용 목록(SQL 편집기로만 넣음) · 모으기 실행 기록(건수·토큰·비용 숫자만, 관리자·모으기 계정만 읽음) (ADR-036·037) |
| `notice_marks` | 병원마다 글 하나에 표시 한 줄: 읽음·별표·메모(500자, 환자 정보 모양은 앱이 안 보냄)·메모 시각·규칙 확인 시각. 내 병원 줄만 읽고 넣고 고친다(지우기 없음, 데스크 못 봄) (specs/notices) |
| `notice_ask_days` · `notice_ask_holds` | 묻기 횟수: 병원·한국 날짜마다 받은 표 수(0~20)와 끝나지 않은 표. 표 권한 없이 DB 함수(`take_notice_ask`·`end_notice_ask`·`notice_ask_left`)로만 센다. AI가 실패하면 표를 돌려준다 (ADR-038) |
| `notice_keywords` · `notice_keyword_hits` | 내 낱말(병원마다 30개, 1~20자, 띄어쓰기·영문 대소문자만 다른 낱말은 하나만, 넣기·지우기만) · 글마다 맞은 낱말(정의자 트리거만 씀, 읽기만). migration `20261121000001_notice_keywords.sql` (specs/notices 15절) |
| `location_settings` · `location_candidates` · `location_listings` · `location_notes` · `location_photos` · `location_events` | 입지 분석: 설정(병원마다 한 줄, 점수 설정 `score_rule` jsonb 4,000바이트까지·DB 검사 함수 `location_score_rule_ok`로 모양·범위만 봄, 지금 의원 체외충격파 값, 지우기 없음) · 후보(고른 점 위도 33~39·경도 124~132, 이름 1~40자, 적은 주소 글 100자, 범위 300·500·700·1,000·1,500·2,000·3,000m, 상태 다섯, 층·넓이·간판·위반 건축물 고름, 비용·협상표·점검표·다 함 jsonb, 그날 값 `snapshot` 65,536바이트까지, 마지막 알림 확인 날) · 매물(링크 https만, 넓이·층·보증금·월세·권리금·관리비 원 정수, 중개사 = 주소록 업체) · 날짜별 메모 · 사진 줄(`<병원 id>/<후보 id>/<uuid>.jpg`, 후보마다 30줄, 트리거) · 새 경쟁 의원 알림(개업·폐업·같은 줄 한 번·본 시각만 고침). 바깥 키는 (`hospital_id`, 부모 id) 둘로, 후보를 지우면 메모·사진 줄·알림이 함께 지워지고 매물은 후보 칸만, 업체를 지우면 매물의 중개사 칸만 빈다. 관리자만(`my_hospital_id()` + `admins` 줄) 읽고 쓰며 데스크 정책은 없다. 카카오 결과는 두지 않는다. migration `20261122000000_location.sql` (ADR-043~045, specs/location) |
| gcal_links · gcal_state · gcal_fixes · gcal_deletes · gcal_off_days · gsheet_settings · gsheet_months · gsheet_runs | 구글 캘린더·시트 잇기(ADR-052~054) |
| `uis_periods` | 의사랑 의원이 올린 엑셀의 기간 숫자 한 줄: `kind`(`rx` 처방 코드별 처방량·총액 — 하루·월~일 한 주·1일~말일 한 달, `age` 나이대 수 — 하루)·`from_day`·`to_day`·`payload`(jsonb 객체, `v` = 1, 262,144바이트까지, 안 모양은 앱 `lib/payload/uisarang`)·`updated_at`. 환자 칸 없음. 원장 내 병원 읽기·넣기·고치기(upsert), 지우기 없음, 보는 중 정책 둘. 관리자 비교는 정의자 함수 `admin_uis_rows`(`uis_periods`·`clinic_emr`). migration `20261127000000_uisarang_upload.sql` (ADR-056) |
| `stats_snapshots` | 통계 통째 저장본 한 줄: 병원 + 기간 열쇠(`q7d`·`q30d`·`q90d`·`q12m`·`m01`~`m12`·`ytd` 올해 누적(1월 1일 ~ 지난달 말일, 1월엔 없음)·`all`) + 칸(`bit`·`split`·`rx`·`wide`·`report`·`board` 합계). 몸은 Worker가 화면에 주는 합계 그대로이고 차트번호 · 환자 번호 · 환자별 날짜는 없다. 원장 내 병원 읽기·넣기·고치기, 보는 중 정책 둘, 데스크는 정의자 함수로 쓰기만, 지우기 없음. 의원 비교는 정의자 함수 `admin_snapshot_rows`가 고른 칸 · board 탭 조각만 잘라 준다(ADR-077) (ADR-061, specs/stats-snapshot · specs/stats-board) |
| `stats_report_templates` | 통계 보고 탭 틀 저장: `hospital_id`·`tpl`(정해 둔 틀 여섯)·`items`(카드 항목 열쇠 목록, 100개까지)·`updated_at`. 고른 목록 자체는 화면 상태다 (specs/stats-board) |
| `stats_ad_costs` · `stats_doctor_goals` · `stats_group_goals` | 통계 카드 입력 셋: 달마다 광고비(원) · 달마다 원장님 목표(원장님 이름 열쇠, 내원 · 신환 · 매출) · 처방 묶음 주 목표(통계 묶음 열쇠 groupKey). 네 표 모두 RLS 내 병원 + 관리자 보는 중 읽기 + 보는 중 쓰기 막음, 기본 권한 회수 뒤 필요한 것만 (specs/stats-board) |
| `schedule_events` | 일정 탭 일정 한 줄(= 한 번짜리 일정 또는 반복 묶음 하나, 원장 계정 = 의원 하나의 팀장 업무 일정, 환자 칸 없음): `title`(1~50자, 앞뒤 빈칸·제어 문자 없음)·`start_day`·`end_day`(31일까지)·`all_day`·`start_min`·`end_min`(0시부터 분, 하루 종일이면 비움, 시간 일정은 하루 안 5분 단위 00:00~24:00·끝 > 시작)·`repeat`(`none`·`week`·`month`)·`repeat_until`(끝, 비움 = 끝없음)·`skip_days`(뺀 회차 날 500개까지)·`color`(여섯)·`memo`(500자)·`created_at`·`updated_at`(고칠 때 DB가 적음). 한 의원 5,000줄(트리거 `schedule_events_cap`, 54000). 원장 내 병원(`my_hospital_id()`)만 읽기·넣기·고치기·지우기, 데스크 정책 없음, 보는 중 정책은 restrictive만(보기 ×). '이 일정만'·'앞으로 모두'는 부른 사람 권한 함수 `schedule_change(p_id, p_day, p_scope, p_event)` 한 번. migration `20261206100000_schedule.sql` (ADR-069, specs/schedule) |
| `claim_memo_books` | 그 의원 지난 메모 한 장(병원마다 한 줄, 원장 계정이 청구 [자료 불러오기]를 하면 화면이 저절로 올림): `hospital_id`(기본 `my_hospital_id()`, 열쇠)·`book`(jsonb 객체, 1,000,000바이트까지 — 서로 다른 환자 2명 이상에게 쓴 같은 메모 글(500자까지, 글 안 연도 든 날짜는 `{날짜}`)과 늘 함께 나온 처방 코드·이름·진료 수·환자 수, 1명뿐인 글은 개수만, 이름·차트번호·진료 날짜·내원번호 없음, 안 모양은 앱이 `checkMemoBook`으로 봄)·`memo_visits`(0~200,000)·`period_from`·`period_to`(이력 기간, from ≤ to)·`updated_at`. 승인된 원장 내 병원 읽기·넣기·고치기(지우기 없음), 데스크·다른 병원 0줄. 청구 표 가운데 이 표만 보기 정책 둘(`관리자 보는 의원 읽기` + restrictive)이라 관리자가 보는 중 그 의원 줄을 읽는다(쓰기는 막힘). 보는 중 관리자 병원 문구 저장은 정의자 함수 `admin_save_hospital_phrases(p_phrases)`(관리자이고 보는 의원일 때만 그 의원 `claim_hospital_settings.phrases`만, 브라우저 거르기 `VIEW_READ_RPCS`에 둠). migration `20261208100000_memo_book.sql` (ADR-070, specs/memo-book) |
| `claim_memo_auto` | 청구메모 설정 저절로 맞추기 기록(병원마다 한 줄, 원장 계정이 청구 [자료 불러오기]를 하면 화면이 Worker가 준 틀 글·숫자·칸 고침만 씀): `hospital_id`(기본 `my_hospital_id()`, 열쇠)·`auto_on`(기본 참, 줄 없음 = 켬)·`origin`(칸 주인, jsonb 객체)·`changes`(바뀜 기록 — 무엇·전·뒤 틀 글·근거 수·칸 고침)·`blocked`(되돌려 다시 배우지 않을 열쇠)·`pending`(다음 불러오기에 넣을 것)·`asks`(원장님께 묻는 것)(넷 다 jsonb 배열)·`last_eval`(마지막으로 잰 것, jsonb 객체 또는 비움)·`months`(달마다 숫자, jsonb 객체)·`updated_at`(고칠 때 DB가 적음, 앱 쓰기는 이 값으로 CAS). 일곱 jsonb 칸 글자 합 1,000,000바이트까지(앱은 900,000으로 자름), 틀 글은 서로 다른 환자 2명 이상·진료 3번 이상에서 나온 것만이고 이름·차트번호·진료 날짜·차트 원문 없음, 안 모양은 앱이 `checkMemoAuto`로 봄. 승인된 원장 내 병원 읽기·넣기·고치기(지우기 없음), 데스크·다른 병원 0줄, 보기 정책 둘(`관리자 보는 의원 읽기` + restrictive)이라 관리자가 보는 중 그 의원 줄을 읽는다(쓰기는 막힘). 보는 중 관리자 쓰기는 정의자 함수 `admin_save_memo_auto(p_phrases, p_auto)`(관리자이고 보는 의원일 때만 그 의원 `claim_hospital_settings.phrases`와 이 표 `auto_on`·`origin`·`changes`·`blocked`·`pending`·`asks`만, 브라우저 거르기 `VIEW_READ_RPCS`에 둠), 관리자 승인 탭 숫자는 정의자 함수 `admin_memo_auto_list()`(관리자만, 승인된 병원마다 숫자만 — 이번 한국 달 저절로 바뀐 수·되돌린 수·답 안 한 물음 수). 주 관리자 병원 줄은 migration이 끔(`auto_on = false`)으로 만든다(있으면 그대로). migration `20261210100000_memo_auto.sql` (ADR-071, specs/memo-auto) |
| `erp_settings` | ERP 마감 탭 코드 설정(병원마다 한 줄, 원장 계정): `hospital_id`(기본 `my_hospital_id()`, 열쇠) · `bit`(비트: 줄마다 셀 처방 코드 · 예약 메모 · 같이 받은 진료 규칙) · `uis`(의사랑: 줄마다 건수 코드 · 매출 코드). 둘 다 jsonb이고 저장한 적 없으면 null = 처음 한 번. RLS 내 병원 원장만(데스크 · 관리자 보는 중 없음), 숫자 · 환자 칸 없음 (ADR-076, specs/erp-tab) |
| `mediai_docs` | MediAi 메뉴얼 하나(공용 표, `hospital_id` 없음): `name`(1~200자) · `kind`(`file` = 올린 파일, `note` = '직접 적은 답', 안 빠진 것은 하나) · 넣은 관리자 `created_by` · `created_at` · 빠진 때 `gone_at`(줄을 지우지 않음). 올린 파일은 보관하지 않고 글만 꼭지로 둔다. 승인된 원장 · 관리자(`mediai_can()`, 다른 의원 보는 중 아님)가 안 빠진 것만 읽고(`created_by`는 못 읽음), 쓰기는 관리자만 정의자 함수로: `mediai_put_doc`(넣기 · 바꾸기 한 번에) · `mediai_drop_doc` · `mediai_docs_list`. migration `20261213100000_mediai.sql` (ADR-079, specs/mediai) |
| `mediai_sections` | MediAi 꼭지(메뉴얼을 나눈 글): `doc_id` · `ord`(차례) · `title`(1~120자) · `body`(1~1,000자) · 찾기 값 `vec`(int8 1,024칸의 base64, 아직이면 비움 — 사용자는 못 읽음) · `gone_at`. 안 빠진 것은 모두 5,000개까지. 읽기는 `mediai_docs`와 같다. 찾기 값은 AI 컴퓨터 창이 `mediai_index` · `mediai_set_vecs`로 채우고, 직접 적은 답은 `mediai_write_answer` · `mediai_notes` · `mediai_note_save`(고치면 새 꼭지가 생기고 옛 꼭지는 빠짐)로 다룬다 (ADR-079, specs/mediai) |
| `mediai_questions` | MediAi 질문 한 줄: `user_id` · `hospital_id`(병원 없는 관리자는 비움) · `text`(2~300자, 주민번호 모양은 DB도 거부) · `state`(`wait`·`work`·`done`·`gone`) · `kind`(`answer`·`none`·`check`·`ask`) · `answer` · `cites`(근거 꼭지 id와 문장, 4개까지) · `created_at`·`taken_at`·`done_at`·`left_at`(담당자에게 남김)·`closed_at`(답 적음 · 치움)·`wiped_at`. 질문 글은 답이 적히거나 거둬지면 바로, 답 글과 근거 문장은 5분 뒤 빈 글이 된다(줄 · 꼭지 id는 남음). [담당자에게 남기기]는 화면이 글을 다시 보낼 때만 적히고 닫을 때 빈다. 한 사람 하루 200번. 표 권한 · 정책이 없고 정의자 함수로만: 묻는 사람 `mediai_ask` · `mediai_my` · `mediai_drop` · `mediai_leave` · `mediai_top`(자기 질문만, 자주 묻는 것은 꼭지 제목만), 관리자 `mediai_next` · `mediai_answer` · `mediai_left_list`(병원 이름들 · 횟수) · `mediai_left_close` (ADR-079, specs/mediai) |
| `mediai_state` | MediAi 상태 한 줄(`id` = 1): AI 컴퓨터가 마지막으로 살아 있던 때 `seen_at`(30초 안이면 켜짐, `mediai_on`) · 메뉴얼이 바뀔 때마다 느는 판 번호 `ver`. 표 권한 · 정책 없음(함수로만) (ADR-079, specs/mediai) |
| `sam_check_settings` | SAM점검 병원 설정(병원마다 한 줄, 원장 계정): `hospital_id`(기본 `my_hospital_id()`, 열쇠) · `pairs`(병원이 더한 처방-상병 짝 `{code, dx[], mode}`) · `cuts`(통보서에서 깎인 처방 `{code, reason, dx3, n, amt, day}`). 둘 다 jsonb 배열, 글자 합 400,000바이트까지. RLS 내 병원 원장만(데스크 · 관리자 보는 중 없음), 이름 · 명세서 번호 · 진료일 없음. migration `20261213200000_sam_check.sql` (ADR-081, specs/sam-check) |
| 함수 `stats_peer_medians(p_key)` | 비슷한 병원 가운데값(정의자 함수): 부르는 병원(보는 중이면 보는 의원)을 뺀 다른 승인 병원의 같은 열쇠 board 줄 peer 숫자 칸마다 `percentile_disc(0.5)`와 병원 수. 5곳 미만이면 0줄. 병원 이름 · id는 주지 않는다. 실행은 authenticated만. migration `20261206000000_stats_board.sql` (ADR-066) |
| `consulting_clinics` · `consulting_costs` | 컨설팅 의원 정보(의원마다 한 줄: 담당자 · 개원일 · 상권 · 원장 · 베드 · 진료실 수 · 메모) · 달마다 비용(의원 · 달 한 줄: 임대료 · 관리비 · 이자 · 리스 · 재료비 · 외주비 · 기타 · 원장 급여 · 직원 급여, 원, 빈칸 = 모름). 아홉 표 모두 RLS `admins` 줄이 있는 사람만(병원 원장 · 데스크 없음), 만든 사람 · 때는 DB가 적음. migration `20261213300000_consulting.sql` (ADR-083, specs/consulting) |
| `consulting_visits` · `consulting_tasks` · `consulting_logs` | 방문 · 미팅 기록(날 · 만난 분 · 요약 · 요청 · 고른 비교 조건) · 개선 과제(문제 · 요청 · 과제, 담당 · 중요도 · 기한 · 상태 · 지표와 목표 · 시행일 · 결과) · 과제 기록(만듦 · 상태 · 기한 · 담당이 바뀌면 트리거가 남김, 사람은 메모만 더함, 고치기 · 지우기 없음). migration `20261213300000_consulting.sql` (ADR-083, specs/consulting) |
| `consulting_savings` · `consulting_scenarios` · `consulting_reports` | 달마다 실제로 확인한 절감액(과제 · 달 한 줄) · 저장한 시뮬레이션(지금 값과 가정) · 저장한 보고서(달 · 종류 · 글과 근거). migration `20261213300000_consulting.sql` (ADR-083, specs/consulting) |
| `consulting_files` | 컨설팅 붙임 파일 줄(이름 · 크기 · 올린 때, 의원 · 방문 · 과제에 이음). 파일은 비공개 바구니 `consulting-files`(한 파일 20MB, 이름 `<uuid>` 하나), 관리자만 올리고 받고 지움. migration `20261213300000_consulting.sql` (ADR-083, specs/consulting) |
| 함수 `consulting_series` · `consulting_facts` · `consulting_board` · `consulting_months` · `consulting_inj` | 컨설팅 읽기(정의자 함수, 관리자가 아니면 42501): 날마다 숫자 · 직원과 설정 · 통계 저장본 한 벌 · 달 저장본 · 주사 주차. 승인된 의원만, 한 번에 30곳까지, 환자 · 직원 이름 · 연락처 · 메모 없음. migration `20261213300000_consulting.sql` (ADR-083, specs/consulting) |

- Storage 버킷 `form-backgrounds`(내 배경 큰 그림, 공개 아님, 한 파일 3,000,000바이트·`image/jpeg`만). `storage.objects` 정책은 첫 폴더가 내 병원 id인 것만 읽기·지우기, 올리기는 거기에 더해 이름이 내 `form_backgrounds` 줄의 `path`와 같을 때만이다(고치기 없음). 버킷과 정책은 migration `20261115020000_form_backgrounds.sql`이 만든다 (ADR-029)
- Storage 버킷 `clinic-logos`(병원 로고, 공개 아님, 한 파일 1,000,000바이트·`image/png`만): 첫 폴더가 내 병원 id인 것만 원장이 읽기·지우기, 올리기는 거기에 더해 이름이 내 `clinic_profiles.logo_path`와 같을 때만(고치기 없음, 다른 병원 못 함). 데스크는 자기 병원 폴더 읽기만(`20261212120000_desk_logo.sql`, header-logo). migration `20261119000000_clinic_profile.sql` (ADR-033)
- Storage 버킷 `inventory-photos`(재고 거래명세서 사진, 공개 아님, 한 파일 3,000,000바이트·`image/jpeg`만, 이름 `<병원 id>/<uuid>.jpg`): 첫 폴더가 내 병원 id인 것만 원장이 읽기·올리기·지우기(고치기 없음, 데스크·다른 병원 못 함). [저장]한 입고만 올리고 입고를 지우면 사진도 지운다. migration `20261121100000_inventory.sql` (ADR-034)
- Storage 버킷 `staff-files`(직원 서류·세무사 파일, 공개 아님, 한 파일 10,000,000바이트·PDF·JPEG·PNG·ZIP·XLSX·XLS만): 첫 폴더가 내 병원 id인 것만 원장이 읽기·지우기, 올리기는 거기에 더해 같은 이름의 내 `staff_files` 줄이 먼저 있을 때만(고치기 없음, 데스크·다른 병원 못 함). migration `20261121000000_staff.sql` (ADR-039)
- Storage 버킷 `location-photos`(입지 분석 현장 사진, 공개 아님, 한 파일 3,000,000바이트·`image/jpeg`만, 이름 `<병원 id>/<후보 id>/<uuid>.jpg`): 첫 폴더가 내 병원 id이고 관리자(`admins` 줄)인 것만 읽기·올리기·지우기(고치기 없음, 관리자 아닌 원장·데스크·다른 병원 못 함). 후보를 지우면 앱이 파일도 지운다. migration `20261122000000_location.sql` (ADR-045)
- Storage 버킷 `library`(자료실 파일, 공개 아님, 한 파일 52,428,800바이트(50MB)·형식 제한 없음, 이름 `<uuid>` 하나(폴더 없음 — 원래 파일 이름은 `library_files.file_name`)): 승인된 의원의 원장·데스크·관리자가 읽기(받기), 관리자만 올리기(uuid 모양 이름만)·지우기(고치기 없음). 모든 의원이 같은 한 벌. 옛 버킷 `install-files`(설치 파일 보관함, `20261117000000_install_files.sql`·`20261119200000_desk_install_files.sql`)는 지우지 않고 남지만 앱은 더 읽지 않는다. migration `20261125000000_library.sql` (ADR-051)
- Storage 버킷 `announce`(공지사항 붙은 파일, 공개 아님, 한 파일 52,428,800바이트(50MB)·형식 제한 없음, 이름 `<uuid>` 하나(폴더 없음 — 원래 파일 이름은 `announcement_files.name`)): 승인된 원장·관리자가 읽기(받기), 관리자만 올리기(uuid 모양 이름만)·지우기(고치기 없음). 데스크는 못 읽는다. 모든 의원이 같은 한 벌. migration `20261205100000_announce.sql` (ADR-065)
- 통계 출처(`stats_days`·`stats_coverage`의 `source`)는 셋: `bit`(비트 도우미)·`file`(파일 끌어다 놓기)·`uisarang`(의사랑 엑셀 올리기, ADR-056). `stats_months`는 `bit`·`file`뿐이다(의사랑은 달 줄을 쓰지 않는다)
- 금액은 원 단위 정수. 반올림하지 않고 원 미만은 항목마다 버린다. 합계는 항목 합. %는 소수 둘째 자리까지
- 퇴사자는 숨기고, 퇴사 3년 뒤에만 지울 수 있다(임금대장 3년 보존, §6-3, 지워도 달별 급여 줄은 이름 없이 남음). 주민번호는 저장하지 않고 계좌는 저장한다(원장만, ADR-039)
- 백업 목록(`lib/backup/tables.ts`)에 `sales_days`·`sales_codes`·`rx_groups`를 넣는다(`rx_groups`는 총괄이 손으로 만든 유일한 자료). `stats_rx_picks`: `lib/backup/tables.ts`가 생기면 이 표도 넣는다. `stats_rx_groups`(손으로 만든 자료, 통계 처방별 추세 묶음, specs/treatment-trend)도 넣는다

## 인증·승인 흐름 (§2-1, §5, §6-4)
```
랜딩 → [구글로 시작하기] → (처음만) 가입 신청 → 승인 대기 → 관리자 승인 → 대시보드
                                                    └→ 거절(되돌릴 수 있음)
```
- 계정 1개 = 병원 1개. 예외는 데스크 계정(ADR-031): 원장이 설정에서 더한 데스크 구글 메일(병원마다 5개까지)로 로그인하면 가입 승인 없이 그 병원의 데스크다. 로그인 메일(JWT의 email)로 맞추고 사용자 id는 적지 않는다. 이미 병원 가입 신청이 있는 메일은 데스크가 될 수 없고, 데스크 메일은 가입 신청을 못 한다. 페이지 문지기는 내 병원 줄이 없을 때 `my_desk()`만 읽는다(쓰지 않음)
- 승인·거절은 DB 함수 하나가 한다. `admins` 표에 있는 사람만 상태를 바꿀 수 있다. service role 키는 없다
- 관리자는 여럿일 수 있다. 관리자가 가입 승인 화면에서 승인된 원장 계정을 관리자로 정하고 뺀다(권한은 모두 같음, 자기 자신·주 관리자는 못 뺌, ADR-041). 주 관리자는 설정에서 관리자만 보는 탭을 고르고, 앱 틀이 관리자가 아닌 계정의 메뉴에서 빼고 주소를 대시보드로 돌린다(ADR-042)
- 관리자는 다른 승인된 의원 화면을 읽기만 하며 볼 수 있다(ADR-046): 관리자 탭에서 의원을 고르면 `start_admin_view`가 본 기록 한 줄과 보기 열쇠를 주고, 브라우저가 열쇠를 세션 쿠키 `ssk_view`에 두어 요청 머리 `x-ssk-view`로 보낸다. RLS가 그 의원 줄만 주고 쓰기를 모두 막는다(예약·환자·청구 표는 안 보임). 앱 틀은 보기 쿠키가 있을 때만 `my_admin_view()`(보는 의원 id·이름)를 읽는다(쓰지 않음)
- AI 경로도 '승인된 사용자'인지 다시 확인한다
- 자동 로그아웃은 없다. 로그아웃은 사용자가 [로그아웃]을 직접 누른다(ADR-058). 화면 위쪽 띠에 로그인한 구글 계정을 보인다

## 상태 관리
- 브라우저 저장소에는 폴더 핸들만 둔다 (§5). 환자 구역은 브라우저 저장소를 쓰지 않는다
- AI 리포트는 달마다 저장(ADR-024), 채팅·월간 PDF는 저장하지 않는다(채팅은 새로 고침하면 사라짐, 월간 PDF는 열 때마다 새로 만듦). 2026-11-01 전 줄은 "채팅 기록·월간 보고서는 저장하지 않는다"였고, AI 리포트만 바뀌었다
- 입력값 임시 저장은 없다. 저장에 실패하면 값을 화면에 두고 [다시 저장]을 보인다 (§8)
- 그 밖의 화면 상태 관리 방식: 미정 — 첫 화면 작업 때 정함
