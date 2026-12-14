# 설계: 카톡알림 (kakao-alimtalk)

## 1. 개요
- 예약 탭의 예약 줄(`calendar_appts`)이 바뀌면 **DB 트리거**가 '보낼 줄'(`kakao_msgs`)을 맞춘다. 웹·구글 맞추기·다른 PC 어느 길로 바뀌어도 같다
- 시각이 된 줄은 방식 'rec'이면 DB 함수가 '기록만'으로 바꾸고 끝난다. 'me'이면 보내는 PC 브라우저의 조용한 부품 `KakaoAuto`가 한 줄씩 차지해 그 PC 도우미에 시키고, 도우미가 **자기에게 저장된 시험 번호로만** 솔라피 문자를 보낸다
- 환자 번호로 보내는 길은 어디에도 없다(표의 mode 검사 'rec'|'me', 도우미 `send`에 받는 번호 칸 없음). 서버 시계(Cron)·서버 코드·솔라피 SDK도 없다
- 전화번호는 서버에 없다. 화면의 가린 번호는 비트 PC 도우미가 차트번호로 비트에서 읽어 준다
- 새 크롬 확장은 필요 없다(3-5). 도우미는 0.21.0

## 2. 데이터 흐름
```
예약 저장(웹·구글·다른 PC) → calendar_appts → [트리거 kakao_appts_*] → kakao_replan → kakao_msgs(wait · cancel)
                                              └ 실패해도 예약 저장은 그대로, plan_failed_at만
예약 더하기 판 [저장] → addAppt → kakao_after_save(appt, 확정 안내, 보내지 않기 단계)
                       └ 신환 번호 → 예약 Worker 통로 → 도우미 keep(그 PC DPAPI)
환자 탭 [카톡 보내기] → kakao_add_one(오실 날, 보낼 때, [{chart, template}])
앱 틀 KakaoAuto: kakao_tick(pc) 5분마다 → 'rec' 시각 된 줄 = 기록만 · 'me' 늦은 줄 정리
  'me' + 이 PC = 보내는 PC: kakao_claim(pc) → Worker → 도우미 send → kakao_report, 한 줄씩 1분마다 이어서
카톡알림 화면: kakao_msgs·kakao_templates·kakao_settings 읽기(RLS) + 비트 PC면 도우미 people(차트 100개씩) → 가린 번호·이름
```
서버로 가는 것: 차트번호·이름(이미 예약 탭 예외 ADR-030에 있는 것)·오실 날·시각·종류·문구·상태. 전화·생일·원장님이 쓴 말·열쇠는 안 간다.

## 3. 구성 요소 / 인터페이스

### 3-1. 모양 `src/types/kakao.ts` · 순수 계산 `src/lib/kakao/*`
```ts
export type KakaoMode = 'rec' | 'me'
export type KakaoStage = 'ok' | 'pre' | 'day' | 'one' | 'test'
export type KakaoState = 'wait'|'going'|'rec'|'sent'|'arrived'|'fail'|'unsure'|'late'|'held'|'cancel'|'skip'
export type KakaoMsg = { id; person; chart: string|null; name: string|null; day; stage; start: number|null; kinds: string|null; template: string; dueAt; state: KakaoState; why: string|null; type: 'SMS'|'LMS'|null; code: string|null; doneAt: string|null; apptId: string|null }
export type KakaoTemplate = { id; name; body; solapiId: string|null; builtin: boolean; sort: number }
export type KakaoSettings = { enabled; mode: KakaoMode; preAt; dayAt; confirmDefault; dayLimit; kindMap: Record<string, { pre: string|null; day: string|null }>; pcTag; seenAt; pausedDay; resumedDay }
export type KakaoPerson = { chart: string; name: string; mask: string; kind: 'm'|'t'|'n' }
```
- `template.ts`: `DEFAULT_TEMPLATES`(시안 TM 여섯 글 그대로, SQL 씨앗과 시험이 견줌) · `slotsOf` · `checkTemplate` · `fillTemplate(body, values, {keepName})`(조각 배열 `{text, filled}`로 — 화면이 글자로 그린다) · `fillForHelper`(`{환자명}`만 남김)
- `when.ts`: `dueLabel`·`apptLabel`(`12월 15일 (화) 10:00`) · `isPast` — 날짜는 `lib/analytics/dates.ts`만
- `view.ts`: 묶음 나누기 · 요약 네 칸 · 기록 요약(숫자·쓴 돈) · 상태 → 칩·설명(4절) · `maskName`(화면 미리 보기용)
- `reply.ts`(통로 답 검사): `readKakaoReply(do, json)` — 정확한 칸만, 글자에 `01\d{8,9}`(줄표·빈칸 뺀 뒤)가 있으면 거절. 환자 값이 지나므로 `workers/kakao` 안에 두지 않고 여기 두되 네트워크·console 없음(시험이 import를 본다)

### 3-2. SQL `supabase/migrations/20261212100000_kakao_alimtalk.sql`
머리 주석·두 번 실행 가능·권한 거두기는 `20261203300000_sunap_share.sql`·`20261201200000_revisit_sync.sql`과 같은 모양.
```sql
kakao_settings(hospital_id uuid pk → hospitals on delete cascade, enabled bool = true,
  mode text = 'rec' check (mode in ('rec','me')), pre_at time = '20:00', day_at time = '08:00' -- 둘 다 06:00~22:00
  confirm_default bool = true, day_limit int = 300 check 1..1000, kind_map jsonb = '{}' check object ≤ 8KB,
  pc_tag text check '^[0-9a-f]{16}$', seen_at timestamptz, paused_day date, resumed_day date,
  plan_failed_at timestamptz, replanned_at timestamptz, created_at)
kakao_templates(hospital_id, id text check '^[a-z0-9]{1,20}$', name 1~20, body 1~1000, solapi_id ≤60 null, builtin bool, sort, pk(hospital_id,id)) -- 20개까지
kakao_msgs(id uuid pk, hospital_id, person text ≤30, chart text null, name text ≤20 null, day date, stage text check 다섯,
  start_min smallint null, kinds text ≤100 null, template text, appt_id uuid null(외래 열쇠 없음), due_at timestamptz, due_day date,
  state text = 'wait' check 열하나, why text null, mode text null, msg_type text null check ('SMS','LMS'), code text null check '^E-[A-Z0-9-]{1,40}$',
  claimed_at, done_at, created_at,
  constraint kakao_msgs_one unique (hospital_id, person, day, stage))   -- 두 번 안 감
색인: (hospital_id, due_at) where state in ('wait','going') · (hospital_id, due_day desc)
```
- 사람 열쇠 `person`: 차트번호 있으면 `c:` + btrim(chart)에서 앞자리 0을 뗀 것(비트·엑셀이 `0123`·`123`으로 다르게 주어도 한 분), 없으면 `n:` + btrim(name). 시험 문자는 `t:` + id 앞 12자, 이름·차트 null
- 권한: 세 표 모두 authenticated에 select. 원장만 `update (mode, pre_at, day_at, confirm_default, day_limit, kind_map)` on settings, `insert (id, name, body, solapi_id, sort)`·`update (name, body, solapi_id, sort)` on templates. `kakao_msgs`는 직접 쓰기 없음. 정책: 원장(`my_hospital_id()`)·데스크(`my_desk_hospital_id()`, 읽기만) + restrictive `보는 중에는 그 의원만 · 쓰기 없음`(보기 ×, 예약 줄과 같음)

안쪽 함수(누구도 실행 권한 없음, 모두 `security definer set search_path = ''`):
- `kakao_replan(p_hospital, p_persons text[], p_days date[])` — (사람, 날) 짝마다. 살아 있는 예약 = `status='auto' and auto is null and not g_gone`
  1. 설정 줄이 없거나 꺼짐이면 끝. 오늘(서울)보다 이른 날은 건너뜀
  2. 살아 있는 예약이 있으면: 이른 시작, 종류 쉼표, 그 예약 id, 단계마다 문구 = `kind_map`(이른 예약부터 null 아닌 첫 값, 종류 칸이 없으면 `pre`·`day`). 문구가 있고 줄이 없으면 `due_at > now()`일 때만 insert(`on conflict do nothing`). `wait`면 시각·종류·문구·예약 id만 고침(`due_at` 그대로). `cancel`이고 `due_at > now()`면 `wait`로. 그 밖(`skip`·끝난 상태)은 그대로. 문구가 없어진 단계(종류가 `보내지 않음`)의 대기 줄은 `cancel`/`kind`. 같은 사람·날의 `one` 대기 줄은 `cancel`/`appt`
  3. 없으면 `pre`·`day`·`ok` 대기 줄을 `cancel`로, why = 남은 예약의 `cancel|came|noshow|gone`, 줄이 없으면 그 예약이 다른 날에 있으면 `moved`, 지워졌으면 `cancel`
- `kakao_rekey(...)` — 같은 예약·같은 날에 사람 열쇠만 바뀌고(신환 → 차트번호) 옛 사람의 다른 산 예약이 없으며 새 열쇠 줄이 없으면 열쇠·차트·이름만 바꾼다. replan보다 먼저
- `kakao_settle(p_hospital)` — `due_at <= now()`인 줄을 이른 차례로: going 10분 넘음 → `unsure` · 어제 이전 대기 줄 중 그날이 `paused_day`면 `held` · 'rec'이면 그날 끝난 수 < 한도(또는 `resumed_day`=그날)일 때 `rec`(done_at = due_at), 한도면 `paused_day` · 'me'이면 2시간 넘음 → `late`, 오늘 시험 문자 10건이면 `rec`/`me-cap` · 1년 지난 줄 지움 · 병원 줄 하나를 `for update`로 잡아 나란히 안 돈다

트리거 셋 `kakao_appts_ins|upd|del` — **after … for each statement**, 전이 표(`new_rows`·`old_rows`)로 바뀐 (사람, 날)만 모은다. upd는 `(day, start_min, name, chart, kind_id, kind_name, status, auto, g_gone)`이 다른 줄만, 셋 다 `day >= 오늘`만. 병원은 줄의 `hospital_id`(여럿이면 병원마다). 몸통은 `begin … exception when others then update kakao_settings set plan_failed_at = now() … end` 안이라 예약 저장을 막지 않는다(그 update도 안쪽 exception).

| RPC(authenticated만) | 누가 | 하는 일 |
|---|---|---|
| `kakao_start()` | 원장 | 설정·문구 여섯(`on conflict do nothing`, 3-7) + 오늘 이후 예약 replan |
| `kakao_tick(p_pc text)` | 둘 다 | p_pc = pc_tag면 `seen_at`; `plan_failed_at`이 있거나 `replanned_at`이 1시간 넘었으면 앞 14일 replan; settle. 설정 줄을 json으로 돌려줌(없으면 null) |
| `kakao_skip(p_id, p_skip bool)` | 둘 다 | wait ↔ skip(되돌리기는 due_at 전만) |
| `kakao_after_save(p_appt, p_confirm bool, p_skip text[])` | 둘 다 | 그 예약 (사람, 날)에 `ok` 줄(due = now, 이미 있으면 그대로) + pre·day를 skip/wait로, 끝에 settle |
| `kakao_add_one(p_day, p_when 'pre'\|'day'\|'now', p_items jsonb)` | 둘 다 | 200개까지, `{chart ^[0-9]{1,10}$, template}`. 산 예약·이미 있는 `one`(cancel·skip 제외)은 뺌. `{made, appt, again}` |
| `kakao_resume()` | 둘 다 | `resumed_day` = 오늘, `paused_day` null, settle |
| `kakao_link(p_pc)` | 원장 | pc_tag·seen_at. 다른 PC에서 넣으면 그 PC로 옮겨짐 |
| `kakao_claim(p_pc, p_test bool)` | 둘 다 | mode 'me'·enabled·pc_tag 같음·멈춤 아님·오늘 시험 문자 < 10일 때만. `for update skip locked`로 하나를 `going`(mode 'me'). p_test면(원장) `test` 줄을 만들어 바로 차지. 줄 + 문구 body를 json, 없으면 null |
| `kakao_report(p_id, p_pc, p_arrived bool, p_type, p_code)` | 둘 다 | `going`·`unsure`만 → `arrived`·`sent`·`fail`, 안 보냄 + `E-KAKAO-NET`이면 `unsure`(code도 남김). 부르는 쪽은 안 보냈으면(`sent: false`) `p_type`을 null로 준다 |

모두 병원 = `coalesce(my_hospital_id(), my_desk_hospital_id())`, 없거나 `admin_view_hospital_id()`가 있으면 42501, 틀린 값 22023.

**예약 저장에 미치는 것:** 안 켠 의원은 설정 한 줄 찾기(기본 열쇠)로 끝난다. 켠 의원 한 건 저장은 사람·날 1~2짝이라 색인 읽기 몇 번 + upsert 2줄이다. 구글 1년 가져오기는 묶음(문장)마다 한 번 돌고 지난 날은 먼저 걸러진다. `calendar_appts`를 고치지 않아 구글 맞추기의 `g_wait_at` 견주기·예약 `rev`가 그대로다. 잠그는 줄은 자기 병원 `kakao_msgs`뿐이고 (person, day, stage) 차례로 잡아 엇갈린 잠금을 피한다.

### 3-3. 저장 층 `src/lib/storage/kakao.ts`
`loadKakao()`(설정·문구, 설정 없으면 null) · `startKakao` · `tickKakao(pc|null)` · `listKakaoDue(to)` · `listKakaoLog(from, to)`(1,000줄씩 나눠) · `listDayPeople(day)`(그날 산 예약·`one` 줄의 차트번호 — 환자 탭이 견줌) · `saveKakaoSettings(patch)` · `saveKakaoTemplate` · `afterSave` · `addOne` · `skip` · `resume` · `linkPc` · `claim` · `report`. 답은 모양 검사 뒤 실패면 `KakaoStorageError('offline'|'failed')`.

### 3-4. 화면
- `src/app/(app)/kakao/page.tsx` → `components/kakao/KakaoScreen.tsx`(안 탭·시험 중 띠·role·시작) · `useKakao.ts`(읽기·1분마다 다시 읽기) · `useKakaoHelper.ts`(화면 통로 `useBridge` + `kakao.worker` → `people`·`status`·`link`·`ping`)
- `panes/{WaitPane,LogPane,TemplatePane,SettingsPane}.tsx`, `panes/settings/{ModeCard,TimeCard,SolapiCard,SafeCard}.tsx`, 공통 `TalkBubble.tsx`(채운 조각을 `<mark>`로)
- 환자 줄: `components/kakao/rows/{WaitRows,LogRows}.tsx`(울타리 안, props로만)
- 예약 탭: `components/calendar/KakaoBox.tsx`(AddPanel이 받는 `kakao` 자리 하나) + `CalendarScreen` 저장 뒤 `afterSave`·`keep`. 통로는 예약 Worker가 쥔 하나뿐이라 `workers/calendar/handler.ts`에 `kakao` 답 넘기기를 더한다
- 환자 탭: `components/patients/KakaoPanel.tsx` + `rows/KakaoPickRows.tsx` + 고르기 `src/lib/patients/kakaoPick.ts`(명단 보기 모양에서 그날 줄 · 까닭 · 문구 id). 이름·전화는 Worker가 이미 준 보기 모양이라 도우미를 더 부르지 않는다
- `components/kakao/auto/KakaoAuto.tsx`: 앱 틀이 늘 그리는 빈 부품. 20초 뒤 첫 차례, 설정 없으면 30분마다만 다시 봄. 'me'이면 `bitLane`의 `wantBackground`·`waitBackground`(쉬는 화면이 비켜 줌, 저절로 올리기와 같음) → `navigator.locks 'ssk-kakao'` → `status`(이 PC가 보내는 PC인가, 10분 기억) → claim·send·report를 줄이 없을 때까지. 보는 중이면 시작 안 함

### 3-5. 통로 — 확장 새 판이 필요한가 (코드로 확인)
- 확장 0.6.0 `extension/src/relay.ts checkRequest`는 봉투와 **명령 이름**만 본다(`Object.hasOwn(commands.commands, cmd)`). 이름표는 확장을 만들 때 묶이므로 새 이름 `kakao.*`은 `E-BRIDGE-REJECTED`다. args는 도우미가 자기 명령 표로 본다
- 확장이 있으면 통로는 늘 확장 길이다(AC-10804.1). 확장이 있는 채 `kakao`만 창구로 보내는 길은 그 규칙과 '연결 하나' 규칙을 풀어야 해서 고르지 않았다
- **고름:** 있는 이름 `contact.targets`에 kind `kakao` + 선택 칸 `ask`(json 객체)를 더한다(예약 탭 `calfind`·`calday`, 리비짓 `lastvisit`과 같은 길). 확장 새 판·확장 지우기 모두 필요 없고 확장 길·바로 잇기에서 똑같이 된다. 답은 조각으로 Worker에 가고 Worker가 검사해 화면에 준다
- 값: 읽기 이름으로 보내기(`send`)를 한다는 어색함. 도우미 `KakaoCommands`가 `ask`를 스스로 정확히 검사하고, 쓰는 길이 시험 번호뿐이라 받아들인다. 실제 발송 기능 때 확장이 사라졌으면 `kakao.*` 이름으로 옮긴다

`ask` (from·to = 오늘, `v`는 늘 1):
```
{do:'status'} · {do:'link'} · {do:'ping'}
{do:'people', charts: string[≤100], appts: uuid[≤100]}
{do:'keep', appt: uuid, phone: '01012345678' | null}          // null = 지우기
{do:'send', id: uuid, text: '…{환자명}…' ≤1200자, name?: ≤20자 | chart?: 숫자}   // 받는 번호 칸 없음
```
답 `{v:1, kind:'kakao', do, …}`: status·link `{linked, saved?, pcTag, sender, test, sentToday}`(번호는 가린 글 | null) · ping `{ok, code}` · people `{people:[[chart,name,mask,kind]], kept:[[appt,mask]]}` · keep `{ok}` · send `{sent, arrived, type, code}`. 거절(열쇠·돈·한도)은 오류가 아니라 `code`로 온다(통로 오류와 가르려고).

### 3-6. 도우미 0.21.0
`Precheck.Core/Kakao/`: `KakaoAsk`(검사) · `KakaoCommands`(여섯 일) · `KakaoStores`(`RevisitFile`·`IProtector` 본보기: `kakao-key.dat` entropy `Kakao.key.v1`, `kakao-sent.dat` 오늘 보낸 줄 id·수, `kakao-phones.dat` 예약 id → 번호·넣은 날) · `KakaoPhones`(꼴·가리기·종류) · `KakaoSql`(차트 100칸 `@c00~@c99` — 차트번호·이름·휴대폰·집 전화, `LTRIM(RTRIM())`로 앞 빈칸 맞춤 · 읽기만) · `SolapiUrls`·`SolapiAuth`·`SolapiApi` · `KakaoKeyForm`·`KakaoPrompt` · `KakaoPorts`·`KakaoErrors`·`KakaoServices`
- 경로 셋: `POST /messages/v4/send-many/detail`(`{messages:[{to, from, text, type}], allowDuplicates:false}`) · `GET /messages/v4/list?groupId=…&limit=1`(도착) · `GET /cash/v1/balance`(시험)
- `send` 차례: ask 검사 → 열쇠 → 같은 줄 번호(`E-KAKAO-AGAIN`) → 오늘 10건(`E-KAKAO-LIMIT`) → 이름 채우고 가림(`김○늘`, 두 글자 `김○`, 차트만 오면 비트에서 이름, 못 찾으면 `○○`) → **보낸 기록 먼저 저장** → POST → 2초마다 20초까지 도착 보기
- `Precheck.Windows/{SolapiHttpTransport,KakaoKeyWindow}.cs`(Revisit 것과 같은 모양, STA·한 번에 하나·10분), `Precheck.Helper/Commands/KakaoHelperServices.cs`, `Program.cs` 잇기(`ContactCommands.RegisterTargets(dispatcher, services, kakao)`)

### 3-7. 3차 (정기 주사 골라 보내기 · 완료 · 문구 고치기 · 환자 탭 안으로, 2026-12-12)
**SQL** `supabase/migrations/20261212120000_kakao_late.sql`(앞 파일은 고치지 않는다, 두 번 돌려도 그대로, 예약 탭 표 · 트리거는 안 건드림)
- `kakao_start()`를 같은 몸통에 문구 하나(`late`, `지난 예정일 안내`, builtin, sort 3 — `inj`와 같은 차례값이라 id 차례로 바로 뒤)를 더해 다시 만든다. 이미 켠 의원에는 `insert … select … from kakao_settings … on conflict do nothing`(문구가 이미 20개인 의원은 건너뜀 — 미리 보기는 앱의 처음 글로 보이고 보내기는 22023)
- 단계에 `late`를 더한다(`kakao_msgs_stage_check`·`kakao_msgs_no_name`을 새 목록으로 갈아 끼움 — 표 · 줄 · 고유 열쇠는 그대로). 예정일 전 안내 `one`과 열쇠가 달라 예정일이 지난 뒤 한 번 더 보낼 수 있다. 예약 트리거의 다시 맞추기는 지난 날을 건너뛰므로 `late` 줄을 건드리지 않는다
- `kakao_add_late(p_send date, p_when 'pre'|'day'|'now', p_items jsonb)` → `{made, appt, again}`. 항목 `{chart ^[0-9]{1,10}$, day YYYY-MM-DD(오늘 − 730 ~ 오늘 + 366), template}` 200개까지. `now`면 p_send는 null이어야 하고 보낼 때 = now(), 아니면 `p_send`(오늘·내일) + 설정의 전날·당일 시각이 now()보다 뒤여야 한다. `day` 칸 = 예정일이라 `{예약일시}`와 고유 열쇠가 그 예정일이고, 단계는 예정일이 오늘보다 앞이면 `late` 아니면 `one`이다(같은 예정일 · 같은 단계로 두 번 안 감). 한 사람 한 줄(먼저 온 것), 그날 산 예약이 있으면 뺌, 겹침·되살림·끝의 settle은 `kakao_add_one`과 같다. `kakao_who(false)` → `kakao_lock`, 권한은 public·anon·authenticated 거둔 뒤 authenticated만 execute

**셈** `when.ts`: `nextDue(stage, times, now)` → `{day, at}`(그 시각의 다음 차례: 오늘 또는 내일) · `sentDay('2026-12-14')` → `12월 14일`. `view.ts`: `listDay(msg)` = 오실 날이 보낼 날(한국)보다 앞이면 보낼 날, 아니면 오실 날 — `waitDay` · `waitGroups`가 이것으로 고른다. `src/lib/patients/recallSend.ts`(환자 자료 구역): 고른 줄 → 사람마다 한 줄 · 지난/앞으로 · 휴대폰 아님 수 · 서버로 갈 항목. `kakaoPick.ts`에서 정기 주사 갈래는 뺀다(F/U만)

**저장 층** `addLate(send, items)`(send = `{when:'now'}` | `{when:'pre'|'day', day}`) · `saveKakaoBody(id, body)`(미리 보기의 [문구 고치기] — 글 칸만 보내 다른 PC가 바꾼 이름 · 번호를 덮지 않는다)

**Worker** 새 메시지 `{type:'recall-mark', keys, on, today}`(r| 열쇠만, 1,000개까지, 하나라도 모르는 열쇠면 모두 거절, 저장 한 번 — `revisit-mark`와 같은 길, 답은 열쇠마다 `marked`). `RecallRow.contactedOn`(표시한 날, 저장된 값 그대로 — 새 자리 없음). 카톡알림 물음 `{type:'kakao', ticket, do, targets}`도 환자 Worker가 받는다(`workers/kakao/answer.ts`, 예약 Worker와 같은 방식)

**화면**
- `components/kakao/TalkPreview.tsx` = `TalkBubble` + [문구 고치기](원장, `saveBody`가 있을 때만). `WaitPane` · `KakaoPanel` · `RecallKakao`가 쓴다. 글 칸 · 칸 넣기는 `components/kakao/BodyEditor.tsx`로 뽑아 `TemplatePane`과 함께 쓴다
- `components/patients/RecallKakao.tsx`(카톡 보내기 칸) · `rows/RecallRows.tsx`(고르기 · 보냄 칸) · `RecallTool.tsx`(띠 · 완료). 이름이 든 미리 보기 제목은 `rows/` 안에서 그린다
- `useKakaoHelper(worker)`를 둘로 나눈다: `useKakaoHelperOn(link, worker)`(통로를 받아 씀) + 지금 이름(자기 통로를 엶). `KakaoScreen`(데스크 `/kakao`)은 자기 Worker · 통로, `KakaoTool`(환자 탭)은 `PatientsEntry`가 쥔 통로 · 환자 Worker. 판 · 안 탭은 같은 부품이고 주소 만드는 함수만 다르다
- 숨김은 `shell/menu.ts` 한 곳: `adminOnlyTabs`는 `/kakao`와 `/patients`(`accessPath`) 줄이 둘 다 거짓일 때만 카톡알림을 보인다. 설정 목록에는 줄이 없고 [저장]이 둘을 같은 값으로 보낸다. `shell/role.tsx`의 `HiddenTabsProvider` · `useHiddenTabs()`(AppShell이 본문을 감쌈)로 환자 탭 도구 줄도 안다. `/kakao` 페이지는 `KakaoGate`: 데스크면 `KakaoScreen`, 원장이면 환자 탭 주소로 `replace`
- 카톡알림 도구는 열려 있는 동안만 붙인다(다른 도구로 가면 떼고, 다시 열면 새로 읽는다 — 지금 `/kakao`를 오갈 때와 같다). 떠날 때 환자 탭의 카톡 설정 · 문구(`useKakaoSetup`)를 다시 읽는다

### 3-8. 4차 (진짜 카톡 잇기 — 시험 번호로만, 2026-12-13)
시안 `?s=ka0|ka|kat|katno`(승인 2026-12-13 "좋아"). 환자에게 보내기는 여전히 없다.

모양(`src/types/kakao.ts`)
```ts
export type KakaoSmsType = 'SMS' | 'LMS' | 'ATA'
export type KakaoTalkLink = { channelId: string; vars: Record<string, KakaoSlot>; title: string | null; sub: string | null } // vars: 솔라피 빈칸 이름('#{ }' 뺀 글) → 우리 칸
// KakaoTemplate에 talk: KakaoTalkLink | null, KakaoSettings에 channelId · channelName: string | null
export type SolapiChannel = { id: string; name: string; searchId: string }
export type SolapiTemplate = { id: string; channelId: string; name: string; state: 'ok' | 'wait' | 'reject' | 'off'; content: string; title: string | null; sub: string | null }
// ask: { do: 'talks' } → { channels, templates }
// ask: { do: 'talk'; id; channel; template; vars: [빈칸 이름, 값][]; name? | chart? } → send와 같은 답(type 'ATA')
```
- `vars` 값에 `{환자명}`이 남아 있으면 도우미가 가린 이름으로 채운다(문자와 같은 길). 나머지 칸은 웹이 채운다(`fillForHelper`)
- 이은 문구의 `body`는 솔라피 글의 `#{빈칸}`을 짝지은 `{우리 칸}`으로 바꾼 글이다 → 지금 미리 보기 · 채우기 코드가 그대로 된다. 실제로 나가는 글은 솔라피가 `templateId` + 빈칸 값으로 만든다(글을 보내지 않아 어긋날 수 없다). 천 자가 넘으면 고를 수 없다
- 순수 셈 `src/lib/kakao/talk.ts`: `blanksOf(content)`(빈칸 이름 차례대로, 겹치면 하나) · `autoMap(blanks)`(이름이 같은 것만) · `toBody(content, vars)` · `templateMark(template, solapi)`('ok'|'noblank'|'wait'|'none') · `talkVars(template, values)`
- `sendAsk`(settings/model.ts) 한 자리가 이은 문구면 `talk`, 아니면 `send`를 만든다

도우미 0.23.0
- `KakaoKey.Sender`는 빈 글을 받는다(카톡만). 파일 판(v:1)은 그대로, 빈 글이면 `status.sender` null. `KakaoKeyForm.CanTest`는 보내는 번호가 비었거나 발신번호 꼴
- 창 글: 안내 둘째 줄 `카톡만 보낼 열쇠면 보내는 번호를 비워 두세요. 문자까지 보낼 열쇠면 허용 IP에 이 PC 인터넷 주소를 꼭 넣어 주세요.`, 칸 이름 `보내는 번호 (문자까지 보낼 때만)`
- `SolapiUrls`에 더하는 것(글자 그대로): `GET /kakao/v2/channels?limit=100` · `GET /kakao/v2/templates?limit=100[&startKey=…]`(목록, 2쪽까지) · `GET /kakao/v2/templates?templateId=…&limit=1`(보내기 직전 한 개). 채널 · 문구 번호 꼴 `^[A-Za-z0-9_-]{1,64}$`
- 답 읽기: 채널 `channelList[]{channelId, searchId, channelName?}`(이름이 없으면 searchId), 문구 `templateList[]{templateId, channelId, name, status, content, emphasizeType, emphasizeTitle, emphasizeSubtitle, isHidden, buttons}`. `APPROVED` → ok, `PENDING`·`INSPECTING` → wait, `REJECTED` → reject, 숨김 · 그림(IMAGE) · 목록(ITEM_LIST) 강조 · 모르는 상태 → off. 이름 · 글이 비거나 글이 1,000자를 넘으면 off
- `SolapiApi.SendTalk(key, channelId, templateId, vars)`: ① 그 문구를 다시 읽어 ok이고 채널이 같으며 빈칸 이름이 보낼 값과 꼭 같은지 본다(아니면 보내지 않고 `E-KAKAO-TEMPLATE`) ② `POST /messages/v4/send-many/detail` 한 번: `{"messages":[{"to": 시험 번호, "type":"ATA", "kakaoOptions":{"pfId": 채널 번호, "templateId", "variables":{"#{이름}": 값}, "disableSms":true[, "title": 강조 제목][, "buttons": 문구에 있던 단추 그대로]}}], "allowDuplicates":false, "strict":true}` — `from` · `text` 없음. 강조 제목은 `emphasizeType`이 `TEXT`일 때만(1055 · 1059), 제목의 빈칸도 채운다. 단추는 `buttonName·buttonType·linkMo·linkPc·linkAnd·linkIos` 글자 칸만 옮긴다(1046) ③ 도착 보기는 문자와 같은 `Watch`(답의 `messageList`는 messageId 열쇠 객체, `statusCode`로만 판단)
- 출처(2026-12-13): solapi.com/developers/api/messages · msgstatus, 공식 SDK(solapi-nodejs `kakaoOption.ts` · `kakaoAlimtalkTemplate.ts`, solapi-kotlin). 보내기 칸 이름은 `channelId`가 아니라 `pfId`다
- 상태 번호 → `E-KAKAO-TALK`: 1041·1042·1043·1046·1055·1057·1059·3101·3103·3104·3105·3106·3107. 돈 · 열쇠 · 발신번호는 있던 그대로
- 열쇠에 필요한 권한: `message:send-ata` · `kakao:read` · `message:read` · `cash:read`(solapi.com/developers/api/authority, 2026-12-13). 알림톡만이면 허용 IP가 필요 없다

SQL `20261213110000_kakao_talk.sql`
- `alter table … add column if not exists`: `kakao_settings.channel_id text`(꼴 검사) · `channel_name text`(≤40), `kakao_templates.talk jsonb`(객체, 4,096바이트 이하, `solapi_id`와 함께 있거나 함께 없음). 원장 update · insert 칸 권한에 더함
- `kakao_msgs_msg_type_check`를 `('SMS','LMS','ATA')`로 바꿈, `kakao_report`도 같은 셋
- `kakao_claim`은 답에 `solapi_id` · `talk`를 더함(모양은 그대로, 부르는 쪽이 모르면 무시), `kakao_claim_talk(p_pc text, p_template text)`는 원장만 · 그 문구가 이어졌을 때만 시험 줄을 만든다
- 전에 손으로 적은 `solapi_id`(talk 없음)는 null로 비운다(시험판에서 쓰인 적 없음)
- 하루 10건 셈(`kakao_settle` · `kakao_claim` · `kakao_claim_talk`)에서 `E-KAKAO-TEMPLATE`이고 종류가 없는 줄을 뺀다(2026-12-13 독립 검토). 도우미도 그 줄은 세지 않는다
- 되돌리기: 도우미를 0.22.0으로 되돌리면 보내는 번호가 빈 열쇠 파일을 못 읽어 열쇠를 다시 넣어야 한다

### 3-9. 5차 (더한 문구 지우기 · 같은 이름 가르기, 2026-12-15)
사용자가 [문구 더하기]로 만든 문구를 지우려 했고, 솔라피에 이름이 같은 통과 문구가 둘이라 잘못 이었다. 새 화면이 아니라 있는 문구 탭에 단추 하나 · 글 한 토막을 더한다.
- SQL `20261215100000_kakao_template_delete.sql`: 표 · 함수는 그대로, `kakao_templates`에 `grant delete` + 지우기 정책 하나. 정책이 내 병원 · `not builtin` · `kind_map`에 없음 · `wait`/`going` 줄이 쓰지 않음을 함께 본다(같은 효과면 코드 대신 DB 규칙). 보는 중은 있던 restrictive 정책과 `my_hospital_id()`로 막힌다. 기본 여섯은 `kakao_start`가 다시 넣으므로 지우지 않는다
- 기록 줄(`kakao_msgs.template`)은 외래 열쇠가 아니라 글이고 기록 화면은 문구를 찾지 않아, 지워도 기록은 그대로다
- 저장 층 `deleteKakaoTemplate(id): Promise<boolean>`: 지운 줄을 돌려받아 1줄이면 참. 0줄이면 그 문구를 다시 읽어 이미 없으면 참, 아직 있으면 거짓(쓰는 중)
- `useKakao`에 `dropTemplate(id)`, `TemplatePane`에 `onDrop(id)`. 확인 창은 있는 `cashbook/parts/AskDelete`를 그대로 쓴다
- 없앤 종류: `kind_map`에는 예약 설정에서 없앤 종류의 칸이 남는다. 아래 표에 없어 사람이 바꿀 수 없으므로 `KindWords`가 읽은 종류(`onKinds`)에 없는 칸만 지우기 직전에 처음 문구(`pre`/`day`)로 바꿔 저장한다. 종류를 아직 못 읽었으면 모두 쓰는 중으로 본다
- 남은 일(환자에게 보내기를 열기 전): 다른 PC가 옛 `kind_map`을 통째로 저장하면 지운 문구 번호가 되살아날 수 있다(1분 안, 그 카톡은 안 나가고 `늦음`). `kakao_plan`이 없는 문구면 처음 문구를 쓰게 한다
- 같은 이름 가르기: `talk.ts`의 `solapiHint(template, all)` — 이름이 같은 다른 문구의 글에 (공백을 뺀 채) 들어 있지 않은 첫 문장(줄과 마침표로 나눔). 글 → 강조 제목 → 작은 제목 차례로 찾고 없으면 빈 글
- 되돌리기: `revoke delete on table public.kakao_templates from authenticated`와 정책 빼기. 저장된 자료는 바뀌지 않는다

## 4. 상태 → 결과 · 설명
| 상태 | 칩 | 설명 |
|---|---|---|
| rec | `기록만` | `시험 중이라 보내지 않았어요` (why `me-cap`: `시험은 하루 10건까지라 기록만 남겼어요`) |
| sent · arrived | `문자 보냄` · `문자 도착` | `시험 문자 · 45원`(SMS 18원) |
| fail | `실패` | `errorInfo(code)`의 `{what}. {fix}` |
| unsure | `확인 못 함` | `보냈는지 확인하지 못했어요. 다시 보내지 않았어요` |
| late | `늦음` | `보낼 시각에서 2시간이 지나 보내지 않았어요` |
| held | `멈춤` | `하루 한도로 멈춰서 보내지 않았어요` |
| skip | `보내지 않음` | `보내지 않기를 눌렀어요` |
| cancel | `취소함` | cancel `예약을 취소해서 같이 취소했어요` · moved `예약을 옮겨서 새 날짜로 다시 맞췄어요` · came `이미 오셔서 보내지 않았어요` · noshow `안 오신 예약이라 보내지 않았어요` · gone `구글 캘린더에서 지워져서 취소했어요` · appt `예약이 생겨서 예약 안내로 보내요` · kind `이 종류는 보내지 않기로 했어요` |

`문구` 칸: ok `확정 안내` · pre `전날 안내` · day `당일 안내` · one `예정일 안내` · late `지난 예정일 안내` · test `시험`.

## 5. 결정과 트레이드오프
- **트리거에서 만들기** ↔ 화면에서 만들기: 구글 맞추기·다른 PC가 바꿔도 빠지지 않는 쪽. 값은 예약 저장에 일이 조금 붙는 것(3-2)
- **문장마다 + 전이 표** ↔ 줄마다: 구글 가져오기 수백 줄에서 한 번만 돈다
- **사람·날·단계 고유 열쇠**: 같은 날 시간만 바뀌면 이미 나간 전날 안내는 다시 안 간다(당일 안내가 새 시각). 두 번 가는 것보다 낫다
- **차지 → 보내기 → 적기**, 모르면 안 보냄: 빠짐보다 두 번 감이 나쁘다. 도우미도 줄 번호를 먼저 적어 이중으로 막는다
- **카톡알림을 처음 연 때부터 켜짐**: 시안에 켜기 단추가 없다. 새 탭은 관리자만 보이는 규칙이라 다른 의원은 저절로 켜지지 않는다. 주 관리자가 설정에서 `환자`를 푼 채 [저장]하면 그때부터 다른 의원에도 보인다(AC-11301.1)

## 6. 시험
- SQL: `supabase/kakao.rls.test.ts`(PGlite, 앞 migration 모두 → 이 파일 → 한 번 더). `now()`는 못 바꾸므로 날짜를 오늘 기준으로 심고, 시각 경계는 `pre_at`·`due_at`을 심어 본다(시험 주인 권한)
- 도우미: 가짜 전송·가짜 시계·가짜 보호기. 서명은 알려진 HMAC 값으로 견줌. 열쇠·전체 번호가 답·예외 글에 없음을 모든 길에서 본다
- 웹: 저장 층 가짜 client, Worker handler 가짜 포트, 화면은 서버 그리기 + jsdom

## 7. 오류 번호 (`lib/errors.ts`)
| 번호 | 무엇이 | 어떻게 |
|---|---|---|
| E-KAKAO-NOKEY | 이 PC에 솔라피 열쇠가 없어요 | 카톡알림 › 설정에서 [열쇠 넣기]를 눌러 주세요 |
| E-KAKAO-KEY | 솔라피가 열쇠를 받아 주지 않아요 | 솔라피에서 열쇠의 권한과 허용 IP를 확인하고 [열쇠 바꾸기]를 눌러 주세요 |
| E-KAKAO-MONEY | 솔라피에 남은 돈이 없어요 | 충전한 뒤 다시 보내 주세요 |
| E-KAKAO-SENDER | 보내는 번호가 솔라피에 등록되지 않았어요 | 솔라피에서 발신번호를 등록해 주세요 |
| E-KAKAO-NET | 솔라피에 연결하지 못했어요 | 인터넷 연결을 확인해 주세요 |
| E-KAKAO-FAILED | 보내지 못했어요 | 잠시 뒤 시험 보내기를 다시 해 보세요 |
| E-KAKAO-LIMIT | 시험으로 보내는 것은 하루 10건까지예요 | 내일 다시 보내 주세요 |
| E-KAKAO-AGAIN | 이미 보낸 시험이에요 | 보낸 기록에서 확인해 주세요 |
| E-KAKAO-READ | 카톡알림을 불러오지 못했어요 | 인터넷 연결을 확인하고 [다시 불러오기]를 눌러 주세요 |
| E-KAKAO-SAVE | 카톡알림을 저장하지 못했어요 | 다시 눌러 주세요 |
| E-KAKAO-TALK | 카톡을 보내지 못했어요 | 시험 번호가 카톡을 쓰는 번호인지, 문구 탭에 통과한 문구가 이어져 있는지 확인해 주세요 |
| E-KAKAO-TEMPLATE | 이 문구는 아직 카톡으로 보낼 수 없어요 | 카카오 심사를 통과한 문구를 문구 탭에서 골라 주세요 |

## 8. 문서 글 (TASK-1이 그대로 옮긴다)
### ADR-075: 예약 카톡은 DB가 보낼 줄을 만들고 비트 PC 도우미가 보낸다 — 전화번호는 서버에 없음 · 시험판은 시험 번호로만
**맥락**: 예약 탭 환자에게 예약 전날·당일 안내를 저절로 보내려 한다. 서버 시계는 하루 한 번뿐이고(무료판) 환자 전화번호를 서버에 두지 않기로 했다(2026-12-12 사용자). 사업자등록번호가 없어 실제 발송은 아직 못 한다.
**결정**: 예약 줄 트리거가 보낼 줄 표 `kakao_msgs`를 맞추고 (병원, 사람, 오실 날, 단계) 고유 열쇠로 두 번을 막는다. 이름·차트번호만 두고(ADR-030 범위) 전화는 비트 PC 도우미가 차트번호로 비트에서 읽어 가린 글만 준다. 보내기는 보내는 PC 한 대의 도우미가 솔라피(`api.solapi.com`)로 하며, 시험판은 그 PC에 저장된 시험 번호로만 문자를 보낸다(하루 10건, 서버 방식은 'rec'·'me'뿐). 솔라피 열쇠는 도우미 창에서만 넣고 DPAPI로만 둔다. 크롬 확장 새 판 없이 있는 명령 `contact.targets`의 kind `kakao`로 오간다.
**대안**: 서버가 전화번호를 두고 예약발송(개인정보가 의원 밖에 쌓임) · 화면에서 보낼 줄 만들기(구글 맞추기가 빠짐) · 새 명령 이름(확장 새 판 필요).
**결과**: 보내는 PC가 꺼져 있으면 시험 문자가 안 나간다(2시간 넘으면 안 보냄). 실제 발송은 솔라피 예약발송으로 이 약점을 줄이는 다음 명세에서 연다.

CLAUDE.md `- 예외 (ADR-071)` 줄 다음:
`- 예외 (ADR-075): 카톡알림(`specs/kakao-alimtalk`)만 — 예약 줄 트리거가 보낼 줄(`kakao_msgs`: 이름·차트번호·오실 날·종류·문구·상태, RLS 그 병원 원장·데스크, 관리자 보기 없음)을 만든다. 환자 전화번호는 서버에 두지 않고 비트 PC 도우미가 비트에서 읽어 가린 글만 화면에 준다(신환이 적은 번호는 그 PC DPAPI에만). 환자 탭에서 만든 줄은 차트번호만 둔다. 시험판은 도우미가 그 PC에 저장된 시험 번호로만 솔라피(`api.solapi.com`만) 문자 · 알림톡을 보낸다(하루 10건, 이름 가운데 가림). 솔라피 열쇠는 도우미 창에서만 넣고 DPAPI로만 둔다. 1년 지난 줄은 DB가 지운다`

### ADR-080: 시험 카톡(알림톡)은 솔라피 문구 번호와 빈칸 값으로 보내고, 채널 · 문구는 도우미가 솔라피에서 읽어 고르게 한다
**맥락**: 2026-12-13 사용자 "카톡실제로 보내보자" · "웹앱이랑 어떻게 연동해". 솔라피에 채널과 문구를 올려 카카오 심사를 기다리는 중이다(시안 `docs/mockups/kakao-alimtalk` 4차).
**결정**: 도우미 0.23.0이 저장된 열쇠로 솔라피의 채널 · 문구 목록을 읽기만 해 화면에 주고, 사람이 우리 문구마다 통과한 솔라피 문구 하나와 빈칸 짝을 고른다. 보낼 때는 글이 아니라 문구 번호와 빈칸 값만 보낸다. 받는 번호는 지금처럼 그 PC에 저장된 시험 번호뿐이고 하루 10건 셈을 문자와 같이 쓴다. 보내는 번호가 빈 열쇠(카톡만)를 받는다 — 알림톡만 보내는 열쇠는 솔라피가 허용 IP를 요구하지 않는다.
**대안**: 문구 번호를 손으로 붙여 넣기(번호 · 글이 어긋나기 쉬움) · 채운 글을 통째로 보내기(한 글자만 달라도 카카오가 거절) · 서버에서 보내기(열쇠와 전화번호가 서버에 생김).
**결과**: 이은 문구의 글은 앱에서 못 고친다(솔라피에서 새로 심사). 문자로 대신 보내기는 꺼 둔다. 환자에게 보내기는 여전히 없다 — 내 번호로 받아 보고 리비짓 끄는 날을 정한 뒤 새 명세에서 연다.

## 9. 기본값 (시안에 없거나 시안과 다르게 정한 것)
1. `시험 번호`는 웹에서 적지 못하는 읽기 칸이다(시안은 입력 칸). 바꾸기는 도우미 창([열쇠 바꾸기]) — 웹이 받는 번호를 못 정하게
2. 보내는 PC 이름은 `이 PC`|`다른 PC`(시안 `접수 PC (이 PC)`) — PC 이름을 서버에 두지 않는다. 열쇠가 없을 때 띠는 `아직 연결하지 않았어요` + [열쇠 넣기]
3. `pcoff` 상자의 '바꾸거나 취소한 예약 3건'과 전화 안내 줄은 뺀다(실제 발송 기능 때)
4. 쓴 돈은 솔라피 값표 상수(SMS 18 · LMS 45, 부가세 별도, 2026-12-12 확인)로 센다
5. 명단 '보냄' 저절로 체크는 시험판에서 하지 않는다(실제로 안 나갔는데 보냄이 되면 문자를 빠뜨린다)
6. 빈 화면 `이 날은 보낼 카톡이 없어요. 예약 탭에 예약을 넣으면 여기에 생겨요.` · 기록 빈 화면 `이 기간에는 기록이 없어요.`
7. [번호 넣기]는 보내는 PC에서만 눌리고(아니면 잠김 + `보내는 PC에서 넣을 수 있어요`) 작은 칸이 열려 `keep`으로 간다
8. 카톡알림 끄기 단추는 없다(끄기는 운영자가 `enabled`). 문구 지우기는 5차(3-9)에서 더함. 고르기 판 `지금` = 만들자마자 시각
9. `[{n}명 오늘 20:00에 보내기]`는 고른 때에 따라 `{n}명 12월 15일 08:00에 보내기`·`{n}명 지금 보내기`. 이미 지난 때는 고를 수 없다
10. 문구 검사 글: `이름은 1~20자, 글은 1~1,000자로 적어 주세요` · `쓸 수 없는 칸이 있어요: {…}`
11. 예약이 왔음·안 옴이 되는 '도착 표시(auto)'는 비트 PC 예약 화면이 열려 있을 때만 적힌다 — 그때까지는 대기 줄이 남는다(전날·당일 안내는 그 전에 끝나 영향 없음)
12. 카톡 말풍선 색은 시안 그대로다: 바탕 `#BACEE0` · `알림톡 도착` 줄 `#FEE500` · 채운 칸 `#FFF3B0`. 전용 토큰 `talk-bg`·`talk-head`·`talk-mark`이고 `TalkBubble`만 쓴다
13. 시안에 없어 더한 설정 글: `비트 PC 화면에 도우미 창을 띄웠어요…` · `솔라피와 잘 이어져 있어요` · `1~1,000건으로 적어 주세요` · `보내는 중…`. 하루 건수 칸은 떠나거나 Enter면 저장한다
14. 같은 분의 같은 날 예약을 하나 더 넣으면 앞서 누른 [보내지 않기]는 새로 저장한 판의 고름으로 바뀐다(실제 발송 명세에서 다시 정한다)
15. 환자 탭에서 이미 만든 줄은 시안의 `12월 12일에 보냄`(초록) 대신 `12월 12일 시험 · 환자에게 안 나감` · `12월 14일 20:00 시험 대기`(노랑)다. 2026-12-12 사용자가 기록만인데 실제로 보내진 줄 알고 물었다. 보낼 때와 지금을 견줘 정하고 DB 상태는 더 읽지 않는다. 예약이 있는 분의 칩 · 단추 옆 글도 시안의 `저절로 나가요` 대신 `예약 안내에 있어요` 꼴로 적는다(시험판은 예약 안내도 환자에게 안 나간다)
16. `보낼 카톡`은 **오실 날** 하루를 본다(예약 탭 하루 · 환자 탭 [카톡 보내기]와 같은 날). 셈은 `view.ts`의 `waitDay`(처음 날) · `waitGroups(…, day)` · `waitTiles({…, day})`, 날짜 칸은 `panes/DayPick.tsx`. `useKakao`는 전처럼 앞 7일을 읽고 읽은 끝(`until`)을 알린다 — 그보다 먼 날만 판이 `listKakaoDue(날, 날)`로 읽는다. 확정 안내 · 시험 줄은 만들자마자 처리되므로 처음 날을 정할 때 세지 않는다. SQL 없음
17. 정기 주사 명단은 카톡알림을 안 켠 의원도 고르기 + [완료]다(체크하면 바로 저장되던 것이 [완료]를 눌러야 저장으로 바뀜). 켠 의원과 안 켠 의원의 표가 다르면 시험과 사람이 헷갈린다. 엑셀 파일의 `연락함` 칸 이름은 그대로다
18. 정기 주사 표의 폰 전용 목록은 없앤다(2026-11-21 사용자 '폰은 만들지 말고' · 이 표는 비트 PC에서만 나온다). 좁으면 표 칸만 옆으로 밀린다
19. [완료]가 적는 날은 누른 날(한국 날짜)이다. 명단을 읽은 날이 아니다(자정을 넘겨 켜 둔 창)
20. 같은 분이 두 줄(연골주사 · 비타민D) 골라졌으면 카톡은 예정일이 이른 줄로 한 통이고 [완료]는 고른 줄 모두에 적힌다. 단추의 `{n}명`은 사람 수, 띠의 `{n}명`은 줄 수(지금 머리 요약과 같은 셈)다
21. 카톡 보내기 칸의 `보낼 때` 처음 값은 `지금`이다(시안). 고른 줄을 바꾸면 지난 결과 글은 지운다
22. 예약이 다른 날에 있는 분은 빼지 않는다(사람이 고른 것을 따른다). 같은 날 예약만 뺀다
23. [문구 고치기]에서는 글만 고친다. 이름 · 솔라피 문구 번호 · 새 문구는 `문구` 탭에서 한다
24. 환자 탭에서 카톡알림을 열어도 명단 읽기는 지금처럼 뒤에서 이어진다. 비트 일은 도우미가 차례로 하므로 처음 명단을 읽는 동안은 가린 번호가 늦게 나올 수 있다

## 10. 위험 / 미해결
- 솔라피는 2026-11부터 문자용 열쇠에 **허용 IP**를 요구한다(solapi.com/updates/updates-202611). 의원 인터넷 주소가 바뀌면 시험 문자가 `E-KAKAO-KEY`로 막힌다 — 열쇠 창에 안내 글을 둔다. 실제 발송 명세에서 고정 주소 여부를 먼저 본다
- **시험 문자가 안 나가는 때**: 보내는 PC에서 같은 창의 청구·환자 화면이 비트 연결을 쓰는 동안은 차례를 기다린다. 2시간 안에 못 잡으면 `늦음`
- **사업자등록 없는 솔라피 가입으로 문자가 되는지**는 가입해 봐야 안다(문서에는 발신번호 본인인증). 안 되면 'rec'만으로 쓴다
- **솔라피 거절 번호 표**(잔액·발신번호 미등록)는 TASK-4가 공식 문서 상태 코드 쪽을 읽어 시험에 박는다. 모르는 번호는 `E-KAKAO-FAILED`
- 같은 이름 신환 두 분이 같은 날이면 한 사람으로 본다(이름 열쇠). 차트번호가 생기면 갈린다
- 신환 번호는 적은 PC에만 있다 — 보내는 PC를 바꾸면 다시 적어야 한다
- `지난 예정일 안내`는 카카오가 안내가 아니라 광고로 볼 수 있다 — 실제 발송 명세에서 심사로 확인한다
- 트리거가 예약 표에 붙는 첫 '다른 기능' 일이다. SQL 되돌리기: 트리거 셋만 지우면 예약 탭은 전과 같다(파일 머리 주석에 적음)

## 11. 차례 (배포 때)
SQL(Claude가 `run-sql.mjs`로 넣음, 2026-12-12 사용자 결정) → 도우미 0.21.0 릴리스 → 알림 파일 `latest.json` 옮기기(TASK-16) → 사이트. 도우미가 낮아도 사이트는 돈다(가린 번호·시험 문자만 안 됨). SQL 전에 사이트가 오르면 카톡알림 화면만 `E-KAKAO-READ`, 예약 탭·환자 탭은 카톡 칸 없이 그대로. 3차는 SQL(`20261212120000_kakao_late.sql`) → 사이트(도우미 새 판 없음). SQL만 먼저 들어간 동안 옛 사이트는 문구가 하나 더 보일 뿐이다.

## 12. 다음에 (실제 발송 — 이 명세 아님)
한 통 = 솔라피 한 묶음으로 맡겨 하나씩 취소한다(취소는 묶음 단위 `removeReservationToGroup`). 7일 안에 나갈 것만 미리 맡기고, 예약이 바뀌면 취소 → 다시 맡기기. 지난 `scheduledDate`는 **바로 나가므로** 맡기기 직전에 시각을 다시 본다. 보내는 PC가 꺼진 사이 바뀐 예약 목록('pcoff' 3건), 알림톡 문구 심사 번호(`#{환자명}` 꼴), 실패 때 대체 문자, 채널 잇기, mode 'live' 열기, 리비짓 끄기 차례가 그 명세의 몫이다.
