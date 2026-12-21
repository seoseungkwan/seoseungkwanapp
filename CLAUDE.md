# 프로젝트: 병원 업무 도구 (서비스 이름 미정, 임시 이름)

정형외과 의원 총괄의 반복 업무(환자 통계·AI 분석·매출·재고·급여·일일마감·보고)를 웹사이트 하나에서 처리한다. 당분간 혼자 쓰는 MVP다.
문서 순서: `plan.md`(부딪히면 이것이 이긴다) → `docs/PRD.md` → `docs/ARCHITECTURE.md` · `docs/ADR.md`

## 기술 스택
- Next.js 15.5 (App Router) · React 19.1 — 파일럿과 같은 버전
- TypeScript strict · 경로 별칭 `@/*` → `src/*`
- 시험: Vitest 4 (node 환경, `TZ=Asia/Seoul`). E2E 도구: `@playwright/test` 1.64.1 (`npm run e2e`, `npm test`와 따로, ADR-017)
- 파일 읽기: SheetJS `xlsx` 0.20.3 (CDN 패키지)
- Supabase(서울, 무료 플랜) · 구글 OAuth · Vercel · Claude API — 패키지는 쓰는 기능에서 넣는다
- 스타일링: 앱 화면은 Tailwind CSS v4(`@theme inline`은 토큰을 `var()`로만 가리킴, 반복 모양은 `components/ui/classes.ts`), 랜딩은 CSS Modules(`*.module.css`). 토큰은 `src/app/globals.css` — `:root`(어두운 값)와 밝은 울타리 `[data-paper]` · 인쇄 블록(ADR-019 · ADR-093). 글꼴은 `next/font/local`의 Pretendard (ADR-014·ADR-015·ADR-019)
- 청구 사전점검(ADR-016): 크롬 확장 Manifest V3(`extension/`, 웹스토어 비공개 등록, 권한은 `nativeMessaging`만) · 네이티브 메시징 도우미 C#/.NET Framework 4.8(`helper/`, 윈도우 기본 탑재. 비트의 .NET Framework DLL을 그대로 불러 쓰려고. FlaUI·DPAPI). 확장이 없으면 도우미 창구 모드(`--serve`, 윈도 시작 프로그램)가 `ws://127.0.0.1:47613`으로 사이트와 바로 잇고, 서명한 새 판(`/helper-update/latest.json` → GitHub 릴리스 zip)을 스스로 받아 바뀐다(ADR-072). 도우미는 GitHub Actions 윈도우 빌드(`.github/workflows/helper.yml`, exe 서명 없음 · 판 zip은 비밀값 `HELPER_SIGN_KEY`로 서명)로 만든다. 플랫폼과 상관없는 부분(`Precheck.Core`, netstandard2.0)은 이 서버에서 .NET 10 SDK로 시험한다(`dotnet test`, vitest 감싸개 `helper/tests/*.dotnet.test.ts`로 부름)

## 아키텍처 규칙
- CRITICAL: 환자 개인정보는 의원 PC 밖으로 나가지 않는다. 환자 파일은 브라우저 Web Worker 안에서만 읽고 계산한다. 비트 자료는 도우미 → 확장 → `lib/bridge` → Worker로만 오고(확장이 없으면 도우미 → `ws://127.0.0.1:47613`(PC 안) → `lib/bridge` → Worker, ADR-072), 고치던 메모·완료 표시·정기 주사 기록은 도우미가 그 PC에 암호화해 둔다. 서버·Claude API에는 집계 숫자만 간다(청구는 건수 표의 숫자와 설정만, ADR-021). 읽는 칸·차트번호·파일 이름 규칙은 `plan.md §4`
- CRITICAL: `lib/parsers`·`lib/analytics`·`lib/payload`·`lib/precheck`·`lib/sunap`·`lib/calendar`·`lib/bridge`·`workers`는 환자 자료 구역이다. 네트워크·console·브라우저 저장소·React/Next/supabase/auth import를 쓰지 않는다. `lib/bridge`(비트 자료 통로)는 정해 둔 확장 ID 상수로만 확장과 말하고, `HELPER_URL` 상수로만 도우미 창구와 말하고(`client.ts`의 `new WebSocket(HELPER_URL)` 한 자리, ADR-072), 받은 조각을 바로 Worker로 넘긴다. 환자 줄을 그리는 `components/claim/rows`·`components/patients/rows`·`components/calendar/rows`도 네트워크·저장소·console·supabase를 못 쓴다. `eslint.config.mjs`가 막고 `src/guardrails.test.ts`가 증명한다. 이 규칙을 풀지 않는다 (ADR-020)
- CRITICAL: 서버 코드는 `app/api/ai/` 하나뿐이다. 나머지는 브라우저 + Supabase RLS. 예외는 인증뿐이다: 로그인 콜백·middleware·페이지 guard(`*.server.ts`)는 세션과 내 병원·관리자·데스크 줄, 병원 정보 이름, 관리자만 보는 탭 목록(공용 표 `tab_access`), 관리자가 이 브라우저에서 보는 의원(보기 쿠키가 있을 때 `my_admin_view()` 한 줄)만 읽고 쓰지 않는다 (ADR-004·ADR-031·ADR-033·ADR-042·ADR-046)
- CRITICAL: AI 경로는 브라우저가 보낸 숫자를 쓰지 않는다. 서버가 DB에서 읽어 `validate.ts`로 검사한 집계만 보낸다. 답은 글자로만 그린다(HTML 금지) (`plan.md §6-2`)
- 예외 (ADR-028): 서식 AI 정리(`app/api/ai/forms`, 환자 안내문은 그 아래 `guide`·AI 그림 `guide/picture`)만 사용자가 적은 글을 Claude로 보낸다 — 500자까지, 전화·주민번호·메일 모양이면 보내지 않고, 저장·로그하지 않는다(AI 그림의 '그릴 것'만 20자까지이고 그림 이름으로 안내문과 함께 저장). AI 그림은 도형·색 이름·숫자로만 받아 앱이 그린다. 안내문 그림 안의 색·글꼴 700·900은 `components/forms` 안에서만 쓴다(휴진 안내 테마 색은 `lib/forms/themes.ts`, 환자 안내문 로고색은 `components/forms/guideColors.ts`에 둔다)
- 예외 (ADR-029): 휴진 안내 AI 배경(`app/api/ai/forms/background`)만 사용자가 적은 짧은 말(30자까지, 개인정보 모양 거부)을 OpenAI 그림 AI로 보낸다. 열쇠 `OPENAI_API_KEY`는 서버 환경 변수에만, 하루 20장, 저장은 고른 그림만(`form_backgrounds`·Storage `form-backgrounds`)
- 예외 (ADR-030): 예약 탭만 환자 이름·차트번호를 서버(calendar_appts, RLS 내 병원)에 둔다 — 전화·성별·나이·생일·비트 접수 목록·비트 예약은 두지 않고, 비트에서 온 값은 비트 PC가 정한 도착 표시(auto) 하나만 적는다. 이름·메모는 개인정보 모양이면 안 보내고, 지난 예약은 1년 뒤 DB가 지운다
- 예외 (ADR-034): 재고 탭 AI(`app/api/ai/inventory/invoice`·`columns`)만 거래명세서 사진 한 장(브라우저가 줄인 JPEG)과 서버가 읽은 물품 이름·단위, 엑셀 머리 줄·앞 줄 5개(칸마다 40자, 개인정보 모양 거부, 앱 양식이면 부르지 않음)를 Claude로 보낸다. 환자 정보는 보내지 않고 요청·답은 저장·로그하지 않는다. 사진은 [저장]한 입고만 비공개 Storage `inventory-photos`(내 병원 폴더)에 둔다. 재고 표·사진은 원장만(데스크 없음)
- 예외 (ADR-036~038): 고시·공지(`specs/notices`)만 — 모으기 경로 `GET /api/ai/notices/collect`(Vercel Cron, `CRON_SECRET`만 받고 문지기 공개 경로 한 칸)가 심평원·복지부 공개 글을 읽어 모으기 전용 계정(`notice_collectors`, 비밀번호는 서버 환경 변수)으로 `hospital_id` 없는 공용 표(`notices`·`notice_posts`·`notice_sources`·`notice_weeks`)에 쓴다. 바깥 공개 글(본문·붙임)과 묻기의 사용자 질문(300자까지, 환자 정보 모양이면 안 보냄, 병원마다 하루 20번, 저장·로그 안 함)을 Claude로 보낸다. 답은 글자로만 그린다
- 예외 (ADR-040): 점검 규칙 저절로 바꾸기(`specs/rule-auto`)만 — 모으기 경로가 새 고시 글과 그 고시를 근거로 둔 점검 규칙 JSON을 Claude로 보내고, 검사를 지난 새 규칙 판을 공용 표 `rule_changes`(병원 칸 없음, 모으기 계정만 씀)에 쓴다. 청구 화면이 RLS로 읽어 Worker 설정 묶음에 실어 보내고 Worker가 진료일에 맞는 판으로 점검한다. 병원마다 되돌림은 `rule_change_marks`. 환자 자료 구역 울타리는 그대로다
- 예외 (ADR-043~045): 입지 분석(`specs/location`, 관리자만)만 — 서버 경로 `app/api/ai/location/`(`POST query`·`GET keys`, Claude는 부르지 않음)이 관리자를 확인한 뒤 정해 둔 host 넷(공공데이터포털 셋·카카오 로컬)만 대신 부른다(8초 — 아주 느린 비급여만 60초, 경로 `maxDuration` 120초). 열쇠 `DATA_GO_KR_KEY`·`KAKAO_REST_KEY`는 서버 환경 변수에만, 서버는 DB에 쓰지 않고 아무것도 담아 두지 않는다. 카카오 지도 JavaScript 키 `NEXT_PUBLIC_KAKAO_MAP_KEY`는 사이트 잠금된 공개 키라 비밀값이 아니고, `/location`만 CSP(카카오 origin)·`Referrer-Policy: strict-origin-when-cross-origin`을 넓힌다. 카카오 결과(주소 글·좌표·장소·거리)는 저장하지 않고, 공공 자료 숫자와 공공 자료의 좌표·이름(심평원 의원 좌표·주소, 좌표 파일의 역 좌표, 동 경계 파일의 행정동 이름)만 후보를 저장한 날의 값으로 굳힌다(표 `location_*` 여섯·비공개 Storage `location-photos`, RLS 내 병원 + `admins` 줄)
- 예외 (ADR-046·047): 다른 의원 보기·의원 비교(`specs/admin-view`, 관리자만)만 — 관리자가 고른 승인된 의원의 줄을 **읽기만** 한다. 보기 열쇠(세션 쿠키 `ssk_view` → 요청 머리 `x-ssk-view`)로 RLS가 그 의원 줄만 주고 쓰기를 모두 막는다. 예약 줄(`calendar_appts`)·환자·청구 표는 보지 않고 예약은 이름·차트번호·메모 없는 숫자 칸만. 볼 때마다 `admin_views`에 남기고 관리자만 읽는다. 의원 비교는 정의자 함수 `admin_rows`·`admin_compare_rows`·`admin_snapshot_rows`(이름·연락처·차트번호 없는 칸, 뒤 둘은 ADR-077)로 읽는다
- 예외 (ADR-052): 수납일지 구글 시트(`specs/google-link`)만 — 비트 PC 청구 도우미가 비트를 읽어 그 병원 구글 계정 '일일 수납일지' 구글 코드로 이름·차트번호·기호·금액을 바로 보낸다(`script.google.com`만). 그 구글 코드 주소·함께 쓸 직원 메일·비밀 글자는 그 PC 도우미에만(DPAPI) 두고, 주소·메일은 그 PC에 뜬 도우미 확인 창에서 사람이 [바꾸기]를 눌러야 바뀐다. 브라우저·Worker·서버에는 숫자(넣은 줄 수·기록)만 온다. 시트는 `/sunap` 틀로만 띄운다(`frame-src https://docs.google.com`)
- 예외 (ADR-053): 예약 구글 캘린더(`specs/google-link`)만 — 예약 줄(이름·차트번호·종류·시행자·메모)을 그 병원 구글 계정의 고른 캘린더 하나와 브라우저가 구글 코드로 양쪽 맞춘다(`lib/gcal/client.ts`만 `fetch`, connect-src `script.google.com`·`script.googleusercontent.com`). 지난 1년 구글 예약을 `calendar_appts`로 가져온다(1년 지우기 그대로). 비밀 글자는 `gcal_links`(그 병원 원장·데스크만 읽음). 도착은 구글에 보내지 않는다
- 예외 (ADR-057): 리비짓 넣기(`specs/revisit-sync`)만 — '리비짓 사용'을 켠 의원의 비트 PC 청구 도우미가 비트를 읽어 그 의원 리비짓(`api.re-visit.kr`만)으로 이름·휴대폰·주민번호 앞 7자리·성별·생일·차트번호·마지막 내원일·보험·꼬리표를 바로 보낸다(주민번호 뒤 6자리·주소·집 전화·메모는 보내지 않음). 리비짓 열쇠는 그 PC에 뜬 도우미 창에서만 넣고 DPAPI로만 둔다. 꼬리표 판정은 환자 자료 구역 Worker가 하고 `차트번호 → 꼬리표` 표만 통로로 도우미에 준다. 브라우저·서버에는 숫자(넣은 수·기록)와 꼬리표 규칙만 온다
- 예외 (ADR-062): 수납일지 고친 칸 함께 보기(`specs/sunap-share`)만 — 장부에서 직원이 고친 칸(금액 넷·Block·물리치료·직접 고른 다음 예약·비고)과 마감 고정값(예약 종류·늦은 마감)을 차트번호와 함께 서버(`sunap_edits`·`sunap_fixed`, RLS 그 병원 원장·데스크, 관리자 보기 없음)에 둬 그 의원의 다른 비트 PC가 합쳐 본다. 이름·전화·주민번호·처방코드·비트 금액은 두지 않고, 비고가 개인정보 모양이면 그 비고는 그 PC에만 둔다. 보낼 칸·합치기는 Worker가 하고 화면이 Supabase와 주고받는다(울타리 그대로). 90일 지난 줄은 넣을 때 DB가 지운다
- 예외 (ADR-070): 그 의원 지난 메모(`specs/memo-book`)만 — 청구 [자료 불러오기] 때 Worker가 12개월 이력의 비트 청구메모를 같은 글끼리 묶어, 서로 다른 환자 2명 이상에게 쓴 글(500자까지, 글 안 연도 든 날짜는 {날짜})과 늘 함께 나온 처방 코드 · 이름 · 진료 수 · 환자 수만 서버(`claim_memo_books`, 병원마다 한 줄, RLS 그 병원 원장 + 관리자 보기 읽기)에 둔다. 이름 · 차트번호 · 진료 날짜 · 내원번호는 두지 않고, 1명뿐인 글은 개수만, 전화 · 주민번호 · 메일 모양이나 불러온 환자 이름 · 차트번호가 든 글은 뺀다. 관리자는 보는 중 정의자 함수 `admin_save_hospital_phrases`(관리자 · 보기 확인)로 그 의원 병원 문구(phrases)만 저장한다
- 예외 (ADR-071): 메모 설정 저절로 맞추기(`specs/memo-auto`)만 — 청구 [자료 불러오기] 때 Worker가 우리 메모와 비트에 들어간 메모를 견줘 만든 병원 문구 고침과, 칸 주인(사람 · 프로그램) · 바뀜 기록(무엇 · 전 · 뒤 틀 글 · 근거 수) · 막은 열쇠 · 다음에 넣을 것 · 물음 · 잰 숫자 · 달마다 숫자를 서버(`claim_memo_auto`, 병원마다 한 줄, RLS 그 병원 원장 + 관리자 보기 읽기)에 둔다. 틀 글은 서로 다른 환자 2명 이상 · 진료 3번 이상에서 나온 것만이고 이름 · 차트번호 · 진료 날짜 · 차트 원문은 두지 않으며, 전화 · 주민번호 · 메일 모양이나 불러온 환자 이름 · 차트번호가 든 글은 뺀다. `phrases`에는 새 칸을 더하지 않는다. 관리자는 보는 중 정의자 함수 `admin_save_memo_auto`로 그 의원 병원 문구와 이 표 몇 칸만 쓰고, 목록 숫자는 `admin_memo_auto_list`(숫자만)로 읽는다
- 예외 (ADR-075): 카톡알림(`specs/kakao-alimtalk`)만 — 예약 줄 트리거가 보낼 줄(`kakao_msgs`: 이름·차트번호·오실 날·종류·문구·상태, RLS 그 병원 원장·데스크, 관리자 보기 없음)을 만든다. 환자 전화번호는 서버에 두지 않고 비트 PC 도우미가 비트에서 읽어 가린 글만 화면에 준다(신환이 적은 번호는 그 PC DPAPI에만). 환자 탭에서 만든 줄은 차트번호만 둔다. 시험판은 도우미가 그 PC에 저장된 시험 번호로만 솔라피(`api.solapi.com`만) 문자 · 알림톡을 보낸다(하루 10건, 이름 가운데 가림). 솔라피 열쇠는 도우미 창에서만 넣고 DPAPI로만 둔다. 1년 지난 줄은 DB가 지운다
- 예외 (ADR-089): 환자에게 카톡 보내기(`specs/kakao-fu-send`)만 — 원장이 '환자에게 보내기'를 켠 의원에서 환자 탭 명단(F/U · 예약 문자 · 구글 예약 · 정기 주사)의 체크한 분에게만, 사람이 확인 창에서 누르면 비트 PC 도우미가 비트에서 이름 · 휴대폰을 읽어 솔라피(`api.solapi.com`만)로 알림톡을 보낸다. 서버에는 차트번호 · 날 · 문구 · 명단 종류 · 결과만 둔다. 켜는 조건 · 하루 한도 · 첫날 5명 · 밤 9시~아침 8시 · 한 날 한 번은 DB 함수가 막고, 저절로 나가는 카톡 · 문자 대신 보내기는 없다
- 예외 (ADR-076): ERP 마감일지 채우기(`specs/erp-tab`)만 — 비트 PC 청구 도우미가 센 집계(환자 이름 · 차트번호 없음)나 Worker가 읽은 의사랑 엑셀 합계를, 날짜별 칸 값과 병원 이름만 담아 도우미가 따로 연 크롬(없으면 엣지) 창의 그 병원 ERP 마감일지에 넣는다. ERP 로그인은 그 창에서 사람이 하고, 사람이 [덮어쓰고 저장 시작]을 눌러야 넣고 저장한다. 도우미는 로그인 칸 · 쿠키 · 저장 자리를 읽지 않고(부를 수 있는 관 명령을 정해 둔 목록으로 막음) 포트를 열지 않으며, 칸 값을 파일 · 기록 · 명령 줄에 남기지 않는다. 서버에는 병원이 고른 처방 코드(`erp_settings`, 병원마다 한 줄, RLS 그 병원 원장)만 둔다
- 예외 (ADR-095): ERP 자동 마감(`specs/erp-auto`, 웹앱과 따로 도는 exe, 의사랑 먼저)만 — 사람이 누르지 않아도 정한 시각에 PC를 2분 안 쓰면 ERP 마감일지를 채우고 저장한다(ADR-076 '사람이 [덮어쓰고 저장 시작]'의 예외, 2026-12-19 사용자 "자동으로 erp에 업로드 되어야하고 내가 시간지정할 수있게도 해"). 환자 엑셀은 설치 때 UAC 한 번으로 적은 예약 작업의 높은 권한 일꾼(`ErpAutoAgent.exe`) 안에서만, 관리자만 여는 폴더(`%ProgramData%\Seoseungkwan\ErpAuto\out`)에서 읽고 읽은 바로 뒤 지운다. 보통 권한 트레이(`ErpAuto.exe`)로는 합계 숫자 · 번호만 간다(관 명령 여섯, 경로 · 글 없음. 사람이 고른 기간별처방통계 엑셀은 환자 정보가 없어 트레이가 코드 · 이름 · 총투여량 · 총액만 읽음). 의사랑 · ERP 비밀번호는 두지 않고, 의사랑에서는 통계 화면의 보통 단추만 정해 둔 이름으로 누르며 의사랑 안에 쓰지 않는다(아래쪽 표 엑셀 때 의사랑이 묻는 개인정보 다운로드 사유 칸에 정해 둔 사실 글 하나만 넣음). 네트워크는 브라우저의 ERP 사이트와 트레이의 새 판 확인(`erp-auto-channel`)뿐이고 일꾼은 네트워크가 없다. 기록에는 날짜 · 결과 · 칸 수만. 같이 있으면 세지 않을 처방(REQ-17024)을 넣었거나 치료별 신환 · 신환주사(REQ-17025)를 세는 회차에만 일꾼이 기간별처방통계의 환자 줄 표에서 그 코드의 차트번호 · 내원일 · 총투여량만 읽어 세고(신환은 같은 회차의 내원일별환자현황까지만 메모리에 두고 맞춰 봄) 바로 버리며, 트레이로는 뺄 수와 줄마다의 합계 수만 간다
- 예외 (ADR-079): MediAi(`specs/mediai`)만 — 병원 업무 메뉴얼 글(환자 정보 없음)을 병원 칸 없는 공용 표(`mediai_docs`·`mediai_sections`, 관리자만 씀, 승인된 원장·관리자가 읽음)에 두고, 질문(300자까지, 전화·주민번호·메일 모양이면 안 보냄, 답이 적히면 질문 글을 바로 비우고 남기기를 누른 글만 다시 받아 둠)을 `mediai_questions`에 쌓는다. 대화(`specs/mediai-chat`, ADR-092)는 화면 메모리에만 두고, 메뉴얼 · 가격 차례의 앞 질문 글(600자)과 알아들은 말(300자)만 질문과 같이 두어 같은 때 지우며, 숫자 질문과 그 앞 대화는 보내지 않는다. AI 컴퓨터 한 대에 띄운 관리자 창 `/mediai/computer`가 질문을 가져다 같은 컴퓨터의 로컬 AI(`http://127.0.0.1:11434`, 이 주소만 이 경로 CSP `connect-src`에 더함)로 답해 돌려준다. AI 회사로 보내지 않고 질문·답·메뉴얼 글을 로그·브라우저 저장소에 남기지 않는다. 답은 글자로만 그린다. 가격은 물은 항목과 금액이 같은 표 줄 · 문장에 있을 때만 코드가 읽어 답한다(계산만 제 주어 없는 이어지는 문장 예외, mediai-chat AC-13905.2 ④). 인사 · 병원 숫자 · 통계 89개(관리자만)를 적은 글은 AI 컴퓨터로도 서버로도 보내지 않고 화면의 코드가 이미 저장된 집계를 읽어 답한다(`specs/mediai-numbers` · `specs/mediai-stats`, 통계는 의원 비교와 같은 읽기 + `consulting_board`, 읽는 파일은 `components/mediai/stats/load.ts` 하나). 처방에 있어야 할 상병을 물은 글도 보내지 않고 SAM점검의 점검 Worker 표로 답한다(`specs/mediai-dx`, 청구 탭이 가려진 계정은 빼고, 상병을 들고 물어도 처방은 권하지 않음)
- SAM점검(ADR-081, `specs/sam-check`): 청구 파일(SAM) · 통보서는 `workers/sam.worker.ts` 안에서만 읽고, 주민번호는 사람을 가르는 데만 쓰고 Worker 밖으로 내지 않는다. 도우미가 있으면 심평원 송신 프로그램 폴더(`HIRA\DDMD\sam\in`)에서 파일을 찾아 고르게 한다(ADR-082, 바이트는 도우미 → 통로 → Worker로만, 웹은 주소를 주지도 받지도 않음). 서버에는 병원이 더한 처방-상병 짝과 깎인 처방(코드 · 까닭 · 주상병 앞 세 자리 · 건수 · 금액 · 넣은 날), 청구 점검에서 안 보는 규칙 번호(`hidden_rules`, `specs/claim-easy`)만 둔다(`sam_check_settings`, RLS 그 병원 원장, 관리자 보기 없음). 있어야 할 상병을 보일 때는 "환자에게 실제로 있는 상병일 때만"을 늘 함께 보인다
- 실사 대비(ADR-090, `specs/audit-ready`): 여러 달 청구는 `workers/audit.worker.ts` 안에서만 읽고, 걸린 환자 줄 · 표시 · 산 약 엑셀은 화면 메모리에만 둔다(서버 · 도우미에 저장하지 않음). 서버에는 서류 · 통보 뒤 할 일 표시(`audit_prep`, RLS 그 병원 원장, 관리자 보기 없음)와 원장이 더한 볼 것 · 들은 사례(ADR-091, `specs/audit-own`, `audit_own`, 조건 · 코드 · 글만)만 둔다. 자진신고서는 인쇄 · 엑셀만이고 보내지 않는다. 통보를 받은 뒤 차트를 고치게 돕는 기능은 만들지 않는다
- 예외 (ADR-083): 컨설팅 탭(`specs/consulting`, 관리자만)만 — 승인된 의원의 집계를 정의자 함수 다섯(`consulting_series` · `consulting_facts` · `consulting_board` · `consulting_months` · `consulting_inj`)으로 **읽기만** 한다(환자 이름 · 차트번호 · 연락처 · 메모, 직원 이름 없음). 부장이 적는 방문 · 과제 · 비용 · 보고서는 표 `consulting_*` 아홉과 비공개 Storage `consulting-files`(RLS `admins` 줄만, 의원 원장 · 데스크는 못 봄)에 두고 개인정보 모양이면 저장하지 않는다. 셈은 `lib/consulting`(순수, 네트워크 · React · supabase 금지)에서만 하고 값마다 실제 · 보정 · 추정을 붙인다. [AI로 다듬기](`app/api/ai/consulting`)는 의원 · 달 · 종류만 받아 서버가 다시 읽어 지은 보고서 글과 합계만 보내며 의원 이름 · 원장님 이름 · 적은 메모는 보내지 않는다
- 예외 (ADR-086): 체험판(`specs/demo`)만 — 체험 화면 틀(`app/(demo)/demo/layout.tsx` → `lib/demo/tabs.server.ts`)이 로그인하지 않은 사람에게도 공용 표 `demo_tabs`(탭 주소 · 보임 참거짓, 병원 칸 없음, 누구나 읽기 · 저장은 주 관리자만 정의자 함수 `set_demo_tabs`)를 세션 · 쿠키 없이 읽어 주 관리자가 끈 탭을 뺀다. 체험 나무가 서버에서 읽는 것은 이것 하나이고, 나머지 자료는 모두 브라우저 안 지어낸 값이다. 로그인 안 한 사람에게 여는 표를 더하지 않는다
- 의원 삭제(ADR-085, `specs/clinic-remove`): 주 관리자만 정의자 함수 `admin_delete_hospital`로 원장 로그인 계정을 지우고, 의원 번호가 든 모든 줄이 외래 키로 함께 지워진다. **의원 번호 칸이 있는 새 표는 반드시 `hospitals(id) on delete cascade`로 잇고**(시험이 막는다), 의원 폴더를 쓰는 새 바구니는 `HOSPITAL_FILE_BUCKETS`와 '삭제한 의원 파일' 정책에 더한다
- 날짜 계산은 `lib/analytics/dates.ts` 한 곳(한국 날짜). 오류 문구는 `lib/errors.ts` 한 곳('무엇이 · 어떻게 고치나 · 번호')
- 금액은 원 단위 정수다. 반올림하지 않고 원 미만은 항목마다 버린다. 합계는 항목 금액의 합 (`plan.md §5`)
- 같은 효과면 코드 대신 DB 제약. 자동 계산보다 직접 입력 + 조정 칸 (`plan.md §0`)
- `plan.md §10`(2차로 미룬 것)은 사용자가 다시 꺼내기 전에는 만들지 않는다

## 보안 규칙
- CRITICAL: 비밀값(Supabase 키·`ANTHROPIC_API_KEY`·토큰)은 `.env.local`과 서버 환경 변수에만 둔다. 커밋·로그·출력·채팅 붙여넣기를 하지 않는다. `NEXT_PUBLIC_*`에 비밀값을 넣지 않는다. service role 키는 두지 않는다 (`plan.md §5`)
- CRITICAL: DB 표는 모두 RLS를 켠다. 기본 권한을 먼저 모두 회수(revoke)한 뒤 필요한 것만 준다(Supabase는 새 표에 `anon`·`authenticated` 권한을 기본으로 준다). 사용자는 자기 권한·승인 상태·소유자를 바꿀 수 없다. 이 규칙은 시험으로 증명한다
- CRITICAL: 앱 코드에 시험용 로그인·인증 우회 길을 만들지 않는다. E2E 로그인은 시험 코드가 세션 쿠키를 넣는다. 시험 계정은 `.env.local`에만
- CRITICAL: 실제 환자 파일(비트 내보내기)은 커밋하지 않는다. 시험은 `fixtures/`의 가짜 파일만 쓴다
- 로그인 콜백 등 리디렉트는 정해 둔 같은 origin의 고정 경로로만 보낸다(열린 리디렉트 금지). 오류 내용은 화면·응답에 그대로 보이지 않는다
- CSP·보안 헤더는 파일럿 것을 옮기고 `media-src 'self'`만 더한다 (`plan.md §6-1`). `connect-src`는 `'self'`와 꼭 필요한 origin만(와일드카드 금지), `object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'`
- 개인정보는 필요한 것만 읽고, 서버로 보내는 값은 정해 둔 모양만. 보내는 요청과 저장된 값에 금지 자료가 없는지 E2E로 확인한다
- AI 경로는 오류 번호·경로만 로그에 남긴다. 요청 내용·숫자는 남기지 않는다 (`plan.md §8`)
- 시험 산출물(trace·네트워크 로그·스크린샷)에 쿠키·토큰을 남기지 않는다(Playwright를 쓰면 `trace: 'off'`)

## 개발 프로세스
- CRITICAL: 새 기능은 `/sdd`로 명세(`specs/<기능ID>/`)를 쓰고 승인된 뒤에만 구현한다 (SDD). 승인은 사용자가 `/sdd approve <기능ID>`를 입력하거나, 사용자가 `SDD-AUTO-ON`으로 켠 저장소에서 `harness-reviewer` 명세 검토 PASS 뒤 `sdd approve <기능ID>`로 자동 기록한다 (2026-10-30 사용자 결정)
- CRITICAL: 테스트를 먼저 쓰고 실패(RED)를 확인한 뒤 구현한다 (TDD, `/tdd`). 테스트 이름에 AC ID(AC-001.1 등)를 넣는다
- CRITICAL: 화면은 클릭 목업을 사용자가 승인한 뒤에만 구현한다. 승인 전에는 화면 코드를 만들지 않는다 (`plan.md §3·§9`)
- 커밋 메시지는 conventional commits (`feat(stats-core): …`처럼 기능 ID를 scope로)

## 명령어
npm run dev        # 개발 서버
npm run build      # 프로덕션 빌드
npm run start      # 빌드한 앱 실행
npm run lint       # ESLint (환자 자료 구역 울타리 포함)
npm run test       # Vitest 전체
npm run e2e        # E2E (Playwright, 실제 Supabase + 시험 계정, .env.local 필요)
npm run e2e:env    # .env.local에 E2E 값 넣기 (입력 숨김, 사용자가 직접 실행)
npx vitest run <파일>  # 시험 파일 하나
npm run fixtures   # 가짜 비트 파일 다시 만들기
