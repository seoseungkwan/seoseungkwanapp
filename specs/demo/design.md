# 설계: 로그인 없이 써 보는 체험판

## 개요
- 진짜 화면(`app/(app)`)과 그 문지기(guard · RLS · API 로그인 검사)는 한 글자도 바꾸지 않는다. 체험은 로그인 우회가 아니라 **따로 만든 화면 나무**다(CLAUDE.md '인증 우회 길을 만들지 않는다').
- 로그인 안 한 사람에게 체험 쿠키가 있으면 middleware가 `/dashboard` 같은 주소를 안에서 `/demo/dashboard`로 바꿔 그린다(주소 글자는 그대로 → 메뉴 · 링크 · `usePathname`이 그대로 돈다).
- 체험용 나무는 같은 화면 부품을 쓰되, 그리기 전에 브라우저 통로 넷(`fetch` · `chrome.runtime` · `WebSocket` · 저장소/창끼리 신호)을 가짜로 바꿔 끼운다. 화면 부품 · `lib/bridge` · Worker는 바꾸지 않는다(예외 둘: `SunapTab.tsx`의 첫 칸, 청구 [비트에 입력] 단추).

## 1. 쿠키와 길 (TASK-1)
- `src/lib/demo/mode.ts`(순수): `DEMO_COOKIE='ssk_demo'` · `isDemoCookie(value)`(값이 정확히 `1`) · `readDemo(cookieText)` · `demoCookie()` · `clearDemoCookie()` · `DEMO_HOSPITAL={ id:'00000000-0000-4000-8000-0000000000de', name:'샘플정형외과의원 · 체험판' }` · `DEMO_EMAIL` · `DEMO_USER_ID`.
- `src/lib/demo/route.ts`(순수): `decideDemo({ path, signedIn, demo })` → `{ kind:'none' }` | `{ kind:'pass' }` | `{ kind:'rewrite', to }` | `{ kind:'redirect', to }` | `{ kind:'drop' }`.
  - 로그인함 + 쿠키 → `drop`(쿠키 지우고 같은 주소로 307). 로그인함 + `/demo…` → redirect `/dashboard`.
  - 로그인 안 함 + 쿠키: `/` · `/auth/callback` · `/api/…`는 none(지금 판정). 정해 둔 정적 파일(`public/` 아래 확장자 있는 파일: `/poster/…` · `/contacts/…` · `/staff/…` 등, `/api/`는 아님)은 `pass`(문지기를 거치지 않고 그대로 준다 — 로그인한 사람이 받던 공개 파일이며 비밀값 · 자료 없음). 목록은 `public/` 폴더에서 시험이 견준다. 막힌 주소(AC-14001.3)와 `/demo…` 직접 열기는 redirect `/dashboard`. 그 밖의 앱 주소는 rewrite `/demo<path>`(쿼리 그대로).
  - 로그인 안 함 + 쿠키 없음 + `/demo…` → redirect `/login`.
- `src/middleware.ts`: `updateSession` 뒤 `decideDemo`를 먼저 보고 none이면 지금 `decideRoute`. `decideRoute`(gate.ts)는 바꾸지 않는다. rewrite도 세션 쿠키 · 캐시 금지 머리를 옮긴다.
- `src/app/auth/callback/route.ts`: 성공 응답에 쿠키 지우기 한 줄.
- `next.config.ts` · `lib/csp.ts`: `buildCsp`에 `demo` 선택(connect-src `'self'`만, frame-src 없음). `headers()` 맨 뒤에 `source:'/:path*', has:[{ type:'cookie', key:'ssk_demo', value:'1' }]` 한 줄 — 뒤에 온 것이 이긴다(주소별 머리보다 뒤). 머리 시험 셋(location · sunap · mediai)의 세는 도구는 `has`가 있는 줄을 쿠키가 있을 때만 센다.
- `components/auth/LoginCard.tsx`: 단추와 안내 한 줄. 누르면 `document.cookie = demoCookie()` → `location.assign('/dashboard')`. [구글로 시작하기]는 시작하기 전에 체험 쿠키를 지운다.
- `components/auth/SignOutButton.tsx`: 체험이면 체험 저장(`sessionStorage`의 `ssk-demo:`로 시작하는 열쇠) · 쿠키를 지우고 `/login`으로(supabase 로그아웃은 부르지 않음).

## 2. 체험용 화면 나무 (TASK-2)
- `src/app/(demo)/demo/layout.tsx`: 서버에서 읽는 것은 체험판에 보이는 탭 목록 하나뿐이다(10절). 탭 이름 틀은 진짜와 같고 병원 이름은 `DEMO_HOSPITAL.name`. `<DemoGate><AppShell hospitalName email isAdmin={false} desk={false} hiddenTabs={숨긴 탭} viewing={null}>…`.
- `src/app/(demo)/demo/[...path]/page.tsx`: 경로 → 화면 표(`src/components/demo/screens.tsx`). 진짜 page.tsx가 주는 것과 같은 props(`todayInKorea()`, 검색 값 풀기 포함)로 같은 화면 부품을 그린다. 표에 없으면 진짜와 같은 not-found.
- 빠짐 막기: 시험이 `app/(app)`의 page.tsx 목록과 화면 표를 견준다(관리자 화면만 뺌). 화면마다의 `metadata.title`과 안쪽 틀(`staff/layout.tsx`의 제목 · 직원 메뉴)도 표에 넣고 함께 견준다. 새 탭이 생겼는데 표에 없으면 시험이 떨어진다.
- `src/components/demo/DemoGate.tsx`('use client'): 켤 때 `import('@/lib/demo/install')` → `installDemo()` → 끝난 뒤 children. 기다리는 동안은 지금 `(app)/loading.tsx` 모양. 실패하면 지금의 오류 카드.
  - 처음 HTML부터 체험인 문서에서만 설치한다(`useSyncExternalStore`의 서버 스냅숏으로 hydrate인지 가리고, 처음 그릴 때 한 번만 정해 붙들어 둔다 — 새로 열기가 되풀이되지 않게). 쓰던 진짜 창에서 이동해 온 것이면 설치하지 않고 `location.reload()`(AC-14003.8).
  - 창으로 돌아올 때(focus · visibilitychange · pageshow) 쿠키가 없으면 `location.reload()`(AC-14003.7).
  - `DemoContext`는 `src/components/demo/useDemo.ts`에 두고 TASK-0이 먼저 만든다. `DemoContext`(참)를 준다 — `useDemo()`.

## 3. 통로 바꿔 끼우기 (TASK-3, `src/lib/demo/install.ts`)
`installDemo()`는 한 번만 돌고, 순서대로:
1. `localStorage`를 메모리 저장소로, `BroadcastChannel`을 이름 앞에 `ssk-demo:`를 붙인 것으로 바꾼다(`Object.defineProperty`). `navigator.locks`도 이름 앞에 `ssk-demo:`. `indexedDB`는 쓰면 던지는 것으로.
2. `window.chrome`을 `{ runtime: demoRuntime }`으로(진짜 `chrome.runtime`을 가린다). 바꿀 수 없으면 던진다 → DemoGate 오류.
3. `WebSocket`을 가짜로: 도우미 주소(`HELPER_URL`)면 7절 도우미가 '바로 잇기' 모양 hello로 답한다(ERP 마감은 `route:'direct'`라 이 길만 쓴다). 다른 주소는 바로 닫힌다. `navigator.permissions.query`의 로컬 네트워크 이름은 `granted`로 답한다.
4. `window.fetch`를 응답기로: Supabase origin → `rest.ts`, `/api/` → `ai.ts`, 같은 origin의 정적 파일 · 화면 읽기(`_next` · RSC · `public/` 파일)만 진짜 fetch, 나머지는 실패 응답. RSC 읽기 전에는 체험 쿠키를 다시 보고, 없으면 그 주소로 `location.assign`(AC-14003.7). 미리 읽기(prefetch)면 옮기지 않고 지금 주소를 새로 연다.
5. 문서의 링크 누름(capture)과 `window.open`: Supabase 파일 주소(`createSignedUrl`이 만든 `…/storage/v1/…`)면 막고 `files.ts`의 가짜 파일을 Blob으로 내려받는다(AC-14003.9). 다른 사이트로 가는 보통 링크(심평원 글 등)는 사람이 누른 새 창이라 그대로 둔다.
- 진짜 함수는 이 파일 안 변수로만 남고 밖으로 내지 않는다.
- `lib/supabase/browser.ts`: **`installDemo()`가 끝났다는 표시**(`mode.ts`의 `markDemoInstalled()` · `isDemoInstalled()`, 창 안 변수)가 있으면 — 쿠키로 가리지 않는다(로그인 화면을 열어 둔 채 다른 창에서 체험을 시작해도 구글 로그인이 되게) — `createBrowserClient(url, anonKey, { global:{ fetch: (…a) => window.fetch(…a) }, cookies: 메모리 쿠키(가짜 세션), isSingleton:false })`. 진짜 세션 쿠키를 읽지도 쓰지도 않는다. 이 파일은 `lib/demo`의 `mode.ts`만 정적 import한다(AC-14003.6).

## 4. 저장 응답기 (TASK-3)
- `src/lib/demo/store.ts`: 표 이름 → 줄 배열. 처음 값은 자료 묶음(5절)이 만들고, 더한 · 고친 · 지운 줄만 열쇠별로 `sessionStorage` `ssk-demo:<표>`에 적고, 켤 때 처음 값 위에 얹는다(한도 5MB에 안 걸리게 표를 통째로 적지 않는다. 날짜가 바뀌었으면 버리고 새로). 적기가 실패하면 메모리에만.
- `src/lib/demo/rest.ts`: supabase-js가 보내는 PostgREST 요청을 푼다 — `GET/HEAD/POST/PATCH/DELETE /rest/v1/<표>`, `select`(칸 고르기 · `표(칸)` 끼워 읽기 · 별칭), 거르기(eq neq gt gte lt lte in is like ilike not or), `order` `limit` `offset` `Range`, `Prefer`(return · count · resolution=merge/ignore-duplicates · `on_conflict`), `Accept: application/vnd.pgrst.object+json`(single · maybeSingle의 406). `POST /rest/v1/rpc/<함수>`는 함수 표. `/storage/v1/…`는 올리기 · 받기 · 지우기 · 목록 · 서명 주소(답은 `/object/sign/<바구니>/<경로>?token=demo` 꼴 — storage-js가 앞에 origin을 붙이므로 3절 5번이 잡는다. data URL을 주지 않는다. 지금 서명 주소를 쓰는 곳은 [받기]뿐이다: `announce.ts` · `library.ts` · 관리자용 `consultingFiles.ts`). `/auth/v1/…`는 가짜 세션.
- 표마다 규칙(`TableRule`): 기본 열쇠 · 겹침 열쇠 · 기본값 · 손볼 일(트리거 흉내). DB의 `default` · `updated_at` · 묶인 줄 지우기를 흉내 낸다.

## 5. 자료 묶음 약속 (`src/lib/demo/types.ts`, TASK-0이 만들고 뒤 TASK가 채움)
```ts
export type DemoPack = {
  /** 표 → 처음 줄 */
  tables?: (w: DemoWorld) => Record<string, Row[]>
  rules?: Record<string, TableRule>
  rpc?: Record<string, (args: Record<string, unknown>, db: DemoDb, w: DemoWorld) => unknown>
  /** 비트 명령 → 답(작은 답 또는 조각으로 보낼 글) */
  bit?: Partial<Record<CommandName, (args: Record<string, unknown>, db: DemoDb, w: DemoWorld) => BitAnswer>>
  ai?: Record<string, (req: AiRequest, db: DemoDb, w: DemoWorld) => Response | Promise<Response>>
  files?: (w: DemoWorld) => Record<string, DemoFile>
}
```
- 묶음은 `src/lib/demo/packs/<이름>/index.ts`가 `pack` 하나를 내보낸다. `src/lib/demo/packs/index.ts`가 묶음 여섯을 모은다(수입지출 `cashbook`은 만드는 사이 운영에 더해져 TASK-11이 넣는다. 나머지 다섯은 TASK-3이 빈 묶음 다섯을 미리 만든다 → 뒤 TASK는 자기 폴더만 고친다).
- 묶음에 색 값(`#RRGGBB`)을 새로 적지 않는다(`theme.test.ts`). 이미 있는 색 상수를 가져다 쓴다.
- `gcal_links` · `gsheet_settings` · `gsheet_months`는 비워 '연결 전'으로 둔다(AC-14005.4).
- 등록 안 된 표는 빈 표, 등록 안 된 rpc는 `null` 성공이 아니라 404(시험에서 드러나게).

## 6. 한 줄기 자료 (TASK-4, `src/lib/demo/world/`)
- `DemoWorld` 타입은 TASK-0의 `types.ts`에 있고, TASK-0이 `world/index.ts`에 작은 빈 세계를 돌려주는 `makeWorld(today)` 뼈대를 둔다(TASK-3은 이것으로 시험). TASK-4가 그 안을 채운다.
- `makeWorld(today)`: 씨앗 고정 난수로 24달의 의원 하루하루를 만든다 — 환자(차트번호 · 이름 `김○하` · 성별 · 생일 · 동네 · 보험), 접수(날짜 · 시각 · 원장님 셋 · 신환/90일초진/재진), 처방(코드 · 이름 · 값 · 수량), 상병, 차트 글, 수납(현금 · 카드 · 이체 · 미수), 다음 예약. 하루 60~110명, 토요일은 적게, 일요일 쉼.
- 값은 계산된 한 줄기에서만 나온다: 표(`stats_days` · `sales_days` · `stats_months` …)와 비트 원본 답이 모두 이 세계를 센 것이다(AC-14006.3).
- 크기: 환자 6,000명 안팎, 만들기 1초 안(Worker 없이). 필요할 때 달 단위로 늦게 만든다.
- 처방 코드 · 상병 · 점검에 걸릴 만한 예(빠진 부위, 겹친 처방 등)를 일부러 조금 넣는다.

## 7. 비트 흉내 (TASK-3 뼈대, 뒤 TASK가 명령 채움)
- `src/lib/demo/helper/runtime.ts`: `ChromeRuntimeLike` 모양. `connect` → 가짜 포트가 봉투를 받아 도우미와 같은 봉투로 답한다(`hello`는 `LATEST_HELPER` · 확장 최신 판, 조각은 256KB씩 · `seq` · `count` · `bytes` · `sha256`은 진짜로 셈). 답 모양은 `lib/bridge/protocol.ts`의 검사를 그대로 지나야 한다.
- `bit.input`은 거절 답. `revisit.push`는 `lib/revisit/reply.ts` `readPushReply`를 지나는 예시 숫자로(`more`는 false), `erp.open`은 보낸 것처럼 예시 답으로 답한다(아무 데도 보내지 않고 창을 열지 않음. 채우기 창은 `useDemo()`면 '열었어요' 대신 `OPENED_DEMO` 글을 보인다). 나머지는 묶음의 `bit`.
- `store.load` · `store.save`는 체험 저장소에 달 파일을 둔다(고치던 메모 · 완료 표시 · 장부가 남게).

## 7-1. 수납일지 첫 칸 (TASK-7)
- `components/gsheet/SunapTab.tsx`: `useDemo()`가 참이면 처음 고른 칸이 [웹앱 수납일지]다. 체험이 아니면 지금처럼 [구글 시트]다.

## 8. 청구 [비트에 입력] 막기 (TASK-6)
- 청구 메모 확인 화면의 그 단추만 `useDemo()`가 참이면 `disabled`이고 곁에 `체험판에서는 비트에 넣지 않아요.`. 다른 청구 동작은 그대로.

## 9. 문서
- `docs/ADR.md` ADR-086('세션 · DB를 읽지 않는다'와 'CLAUDE.md 예외 줄을 두지 않는다'는 10절에 맞게 고친다. 체험판은 따로 만든 나무 · 통로 바꿔 끼우기 · 왜 로그인 우회가 아닌가), `docs/ARCHITECTURE.md` 폴더 줄, `docs/UI_GUIDE.md` 로그인 단추 한 줄.
- `CLAUDE.md`: CRITICAL 줄은 그대로 두고 '예외 (ADR-086)' 한 줄만 더한다 — 체험용 나무의 서버가 공용 표 `demo_tabs` 하나를 로그인 정보 없이 읽는 것(10절). 그 밖에는 환자 자료 · 서버 경로 · 인증 규칙을 풀지 않는다. 새 탭을 더할 때 체험 화면 표도 더하라는 말은 `screens.test.tsx`가 떨어지며 알린다.

## 10. 체험판에 보이는 탭 고르기 (REQ-14009, TASK-12~14)
- DB `supabase/migrations/20261214230000_demo_tabs.sql`: 표 `demo_tabs(path text primary key, shown boolean not null)`, RLS, 모든 권한을 거둔 뒤 `select`만 `anon` · `authenticated`에, 정책 `using (true)`. 로그인 안 한 사람이 읽는 첫 표다 — 탭 주소와 참거짓뿐이고 체험판을 열면 누구나 보는 것과 같은 내용이다. 쓰기는 정의자 함수 `set_demo_tabs`(`set_tab_access`와 같은 모양: `admins.is_owner` 확인 · `search_path = ''` · `authenticated`만 실행)로만. 저장된 줄을 지우지 않는다.
- `tab_access`에 칸을 더하지 않는 까닭: 그 표는 로그인한 사람만 읽고, 일정 · 공지사항 · 자료실 · 설정 줄이 없으며, 줄이 없을 때의 뜻도 다르다.
- `src/components/shell/demoTabs.ts`(순수): `DEMO_TAB_MENU`(열아홉, 탭 띠 → [더보기] 차례) · `toDemoTabRows(data)`(모양이 틀리면 null) · `hiddenDemoTabs(rows)`(줄이 없거나 `shown` 거짓인 탭. 환자가 숨으면 `/kakao`도) · `isHiddenDemoPath(pathname, hidden)`(`currentMenuLabel`로 자리 찾기 → `/claim/setup`은 설정).
- `src/lib/storage/tabAccess.ts`: `readDemoTabs()` · `saveDemoTabs(shown, hidden)`(`rpc('set_demo_tabs')` 한 번).
- `src/components/settings/TabAccessSettings.tsx`: 지금 칸의 확인 · 읽기 · 체크 · 저장 · 오류를 안쪽 부품 하나(`TabChecks`)로 두고 `TabAccessSettings` · `DemoTabsSettings` 두 칸이 글 · 탭 목록 · 읽기 · 저장만 달리해 쓴다. 지금 칸의 모양 · 동작은 그대로다. `SettingsPage.tsx`는 맨 아래에 한 줄. 주 관리자 확인은 칸마다 한 번씩 한다(한 줄 읽기).
- `src/lib/demo/tabs.server.ts`(`server-only`): 쿠키를 보지 않는 `createClient(url, anonKey, { auth: { persistSession:false, autoRefreshToken:false, detectSessionInUrl:false } })`로 `demo_tabs`의 `path, shown`을 한 번 읽는다. 쓰지 않는다. 실패 · 모양 틀림은 `DemoTabsReadError`로 던진다(원래 글은 cause에만) → 뿌리 `error.tsx`. `supabaseServer()`는 요청 쿠키(로그인 · 보기 열쇠)를 보므로 쓰지 않는다.
- 앱 틀은 숨긴 탭 목록(`hiddenTabs`) 하나만 받고, 로그인한 사람과 다른 점 넷은 `useDemo()`가 참일 때만이다 → 로그인한 사람의 메뉴 · 목차 · 막기 코드는 지금 길 그대로다.
  - `TabBar` · `MoreMenu`: 늘 보이던 자료실 · 공지사항도 숨긴다. 판에 남은 것이 없으면 [더보기]를 그리지 않는다.
  - `TabGate`: 판정을 `isHiddenDemoPath`로 한다(지금 `isHiddenPath`는 일정 · 공지사항 · 자료실 · 설정을 늘 연다).
  - `components/mediai/useAsk.ts`: 통계 · 청구가 숨었는지(`numbersHidden` · `dxHidden`)를 체험에서는 늘 거짓으로 본다 — 숫자가 모두 지어낸 값이라 막을 까닭이 없고, '관리자만' 글은 체험에서 사실이 아니다.
  - 대시보드 기능 목차: `live/BitDashboard.tsx`가 체험이면 `useHiddenTabs()`, 아니면 빈 목록을 `hidden`으로 `DashboardHome` → `FeatureIndex`에 넘기고(`briefing` 폴더는 `shell`을 가져오지 않는다 — 지금 시험이 막는다), `FeatureIndex`가 그 탭을 칸과 개수 글에서 뺀다. 남은 칸이 없으면 목차를 그리지 않는다.
- 화면 안의 다른 링크(대시보드 재고 알림 · AI 리포트 · 통계, 청구의 설정 링크 등)는 그대로 두고, 누르면 대시보드로 돌아간다.
- 순서: SQL을 먼저 넣고 사이트를 올린다(표가 없으면 체험판 전체가 오류 화면이다).
- 목록은 문서를 새로 열 때 한 번 읽는다(화면 안 이동에서는 틀이 다시 그려지지 않는다 — 진짜 앱 틀과 같다). 담아 두지(cache) 않아 저장하면 다음에 여는 사람부터 바로 바뀐다.
- 브라우저 시험(`e2e/demo.spec.ts`)은 `http://127.0.0.1:3199`에 작은 가짜 저장소를 띄워 이 표 하나만 답한다. 저장소 주소는 빌드할 때 박히므로 그 주소로 빌드한 때만 돌고, 다른 주소(`npm run e2e`의 진짜 저장소)로 빌드했으면 까닭을 적어 건너뛴다 — 진짜 표를 읽으면 주 관리자가 탭을 하나만 꺼도 떨어진다.

## 결정과 트레이드오프
- 다른 주소의 정적 사이트: 사용자가 같은 주소를 원했다. 시험 계정 하나를 모두가 쓰기: 비트가 없어 화면이 비고, 서로 적은 것이 섞인다.
- 진짜 guard에 체험 길을 넣기: 코드는 적지만 인증 우회가 된다 → 따로 만든 나무를 고름.
- 화면 부품마다 가짜를 넣기 대신 통로 넷만 바꿔 끼움: 새 탭이 생겨도 자료만 채우면 되고, 진짜 화면 코드가 그대로 돈다.

## 위험 / 미해결 질문
- 새 기능이 새 표 · 명령을 쓰면 체험판 그 자리가 빈다. 화면 표 시험(2절)과 브라우저 확인(TASK-10)이 잡는다.
- 체험에서 사람이 진짜 환자 이름을 적을 수 있다: 그 창의 `sessionStorage`에만 있고 창을 닫으면 사라지며 바깥으로 나가지 않는다.
