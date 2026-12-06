# 설계: 일정 탭 (schedule)

> requirements.md(REQ-10101~10111)를 어떻게 만드는지. 화면 글자·자리·모양은 시안(`docs/mockups/schedule/index.html`·`notes.md`)이 이긴다.
> 서버 코드 없음(ADR-004): 브라우저 + Supabase(RLS 표 하나 · 부른 사람 권한 함수 하나)만. 환자 정보와 상관없다(원장이 적은 자기 업무 일정, 개인정보 모양은 앱이 안 보냄) → 환자 자료 구역 밖.
> 본보기: 예약 탭(`components/calendar`의 CalendarToolbar·rows/TimeGrid·MonthGrid·AddPanel Drawer·DetailPanel — 모양만 옮김, import 안 함), 예약 저장(`lib/storage/calendar.ts`의 오류 종류·1,000줄 나눠 읽기), 주소록 표(`contacts.sql`), 수납 함께 보기 표(`sunap_share.sql`의 보는 중 restrictive), 공지사항 탭 자리(`ANNOUNCE_TAB`).
> **PC 화면만**: 새 화면 코드에 폭 접두사 클래스(`sm:`·`md:`·`lg:`·`xl:`·`max-*:`)를 쓰지 않는다. 월·주·일 판은 최소 폭 900px + 감싸개 `overflow-x: auto`.

## 1. 흐름
- 열기: `/schedule` → `ScheduleScreen` → 한국 날짜 오늘(`todayInKorea`)이 든 달의 월 보기 → `viewRange(view, anchor)`로 기간 → `listSchedule(client, from, to)` → `occurrences(events, from, to)`로 펼쳐 보기에 넘김
- 다시 읽기: 기간이 바뀔 때 · 저장 뒤 · `visibilitychange`로 다시 보일 때(기본값 11). 늦게 온 앞 답은 차례 번호로 버린다. 5초 묻기·Realtime 없음
- 추가: 빈 칸·[일정 추가] → `blankDraft` → 오른쪽 칸 → [저장] → `savePlan` = `add` → `addSchedule` (표 insert)
- 고치기: 일정 → 보기 칸 → [고치기] → `draftOf(occ)` → [저장] → 반복 아님이면 `update` → `updateSchedule`(표 update) / 반복이면 반복 확인 창 → `change` → `changeSchedule`(rpc `schedule_change`)
- 지우기: 보기 칸 [지우기] → 반복 아님이면 지우기 확인 창 → `deleteSchedule`(표 delete) / 반복이면 반복 확인 창 → `changeSchedule(…, null)`
- 되면: 칸·창 닫기 → 다시 읽기 → 짧은 알림(`plan.notice`). 실패면 칸·창은 그대로, 단추 줄 위 빨간 글
- 막기: 데스크는 `DeskGate`(지금 그대로, `/schedule`은 데스크 주소가 아님) · 관리자 보는 중은 탭 숨김 + `ViewGate`가 `/dashboard`로(`VIEW_HIDDEN_TABS`) + RLS restrictive(0줄·쓰기 거부) + `readOnlyFetch`가 POST·PATCH·DELETE를 막음(`schedule_change`는 `VIEW_READ_RPCS`에 없음, viewKey.ts 그대로)
- CSP 그대로(Supabase origin만)

## 2. SQL (`supabase/migrations/20261206100000_schedule.sql`, 사용자가 SQL Editor에 붙여 넣음)
머리 주석(contacts·sunap_share와 같은 차례): 무엇(표 `schedule_events`·함수 `schedule_change`·트리거 함수 `schedule_events_cap`, spec schedule REQ-10101, ADR-069) · 실행(운영자가 Supabase 관리 화면 → SQL Editor에 이 파일 전체를 붙여 한 번 실행한다) · 먼저(20261028000000_auth.sql `hospitals`·`my_hospital_id()` · 20261030000000_precheck_settings.sql `touch_updated_at()` · 20261124000000_admin_view.sql `admin_view_hospital_id()` — 지금 모든 migration 뒤에 붙인다, 이 함수들은 다시 만들지 않는다) · 두 번(표·색인은 없을 때만, 함수는 바꿔 쓰고, 트리거는 `create or replace trigger`, 권한은 거두고 다시 주고, 정책은 지우고 다시 만든다, 이미 있던 줄은 그대로) · 관문(이 파일을 먼저 붙이고 그다음 사이트 — 표가 없으면 일정 탭이 '불러오지 못했어요'. 옛 사이트는 새 표를 안 읽어 그대로) · 무엇을 왜(원장 계정 = 의원 하나의 팀장 업무 일정, 환자 칸 없음, 개인정보 모양은 앱이 안 보냄) · 권한(아래). 줄 끝 LF. SQL은 Write 도구로 쓴다. **실제 Supabase에 붙여 넣지 않는다(사용자가 함)**

### 표 `public.schedule_events` (`create table if not exists`)
| 칸 | 모양 |
|---|---|
| `id` | uuid primary key default gen_random_uuid() |
| `hospital_id` | uuid not null default public.my_hospital_id() references public.hospitals (id) on delete cascade |
| `title` | text not null check (char_length(title) between 1 and 50 and title = btrim(title) and title !~ '[[:cntrl:]]') |
| `start_day` · `end_day` | date not null |
| `all_day` | boolean not null default true |
| `start_min` · `end_min` | smallint (하루 종일이면 null) |
| `repeat` | text not null default 'none' check (repeat in ('none', 'week', 'month')) |
| `repeat_until` | date (null = 끝없음) |
| `skip_days` | date[] not null default '{}' |
| `color` | text not null default 'peacock' check (color in ('peacock', 'sage', 'banana', 'tomato', 'grape', 'graphite')) |
| `memo` | text not null default '' check (char_length(memo) <= 500) |
| `created_at` · `updated_at` | timestamptz not null default now() |

표 제약(이름을 붙여 시험이 이름으로 찾는다):
- `schedule_events_days`: `end_day >= start_day and end_day - start_day <= 30`
- `schedule_events_time`: `(all_day and start_min is null and end_min is null) or (not all_day and start_day = end_day and start_min between 0 and 1435 and end_min between 5 and 1440 and start_min % 5 = 0 and end_min % 5 = 0 and end_min > start_min)`
- `schedule_events_until`: `repeat_until is null or (repeat <> 'none' and repeat_until >= start_day)`
- `schedule_events_skips`: `cardinality(skip_days) <= 500 and array_position(skip_days, null) is null and (repeat <> 'none' or cardinality(skip_days) = 0)`
- 색인 `schedule_events_hospital_start` on (hospital_id, start_day)

트리거:
- `schedule_events_touch` before update for each row → 지금 있는 `public.touch_updated_at()`(함수는 바꾸지 않는다, stats_board와 같음)
- `schedule_events_cap` before insert for each row → 새 함수 `public.schedule_events_cap()`(security invoker, search_path ''): `new.hospital_id`가 있고 `(select count(*) from public.schedule_events s where s.hospital_id = new.hospital_id) >= 5000`이면 `raise exception … using errcode = '54000'`. 부른 사람 권한이라 RLS 안의 자기 의원 줄만 센다(보는 중이면 0이라 지나가고 RLS가 42501). `revoke all on function … from public, anon, authenticated`(트리거만 부름)

권한:
- `alter table … enable row level security` → `revoke all on table public.schedule_events from public, anon, authenticated`
- `grant select, delete on table public.schedule_events to authenticated`
- `grant insert (title, start_day, end_day, all_day, start_min, end_min, repeat, color, memo) on table public.schedule_events to authenticated`
- `grant update (title, start_day, end_day, all_day, start_min, end_min, repeat, repeat_until, skip_days, color, memo) on table public.schedule_events to authenticated` — `repeat_until`·`skip_days`는 `schedule_change`(부른 사람 권한)가 쓰므로 고치기 권한만 있고 넣기 권한은 없다(새 줄은 늘 끝없음·뺀 날 없음). `id`·`hospital_id`·`created_at`·`updated_at`은 칸 권한이 없어 DB가 정한다

정책(`drop policy if exists` → `create policy`, `(select …)`로 문장마다 한 번):
- `"내 병원 일정"` for all to authenticated using (hospital_id = (select public.my_hospital_id())) with check (hospital_id = (select public.my_hospital_id()))
- `"보는 중에는 그 의원만 · 쓰기 없음"` as restrictive for all to authenticated using ((select public.admin_view_hospital_id()) is null or hospital_id = (select public.admin_view_hospital_id())) with check ((select public.admin_view_hospital_id()) is null) — admin_view.sql 글 그대로. `"관리자 보는 의원 읽기"`는 더하지 않는다(예약 줄과 같은 '보기 ×'). 관리자가 보는 의원은 자기 의원이 아니라(`start_admin_view`가 거절) 보는 동안 자기 줄도 0줄
- 데스크 정책 없음(`my_desk_hospital_id()`를 쓰지 않는다) → 데스크·대기·거절·병원 없는 사용자는 `my_hospital_id()`가 null이라 0줄

### 함수 `public.schedule_change(p_id uuid, p_day date, p_scope text, p_event jsonb default null) returns uuid`
`language plpgsql security invoker set search_path = ''` → `revoke all on function … from public, anon, authenticated` → `grant execute … to authenticated`. 부른 사람 권한이라 RLS·칸 권한이 그대로 걸리고, 함수 하나 = 문장 하나라 오류면 모두 되돌려진다.
1. `p_scope`가 'one'·'future'가 아니거나 `p_day`가 null이거나 `p_event`가 null도 객체도 아니면 22023
2. `select * … where id = p_id for update` — 없으면(남의 줄·보는 중 포함) P0002
3. 반복 안 함이거나, `p_day`가 회차가 아니면 22023. 회차 = `p_day >= start_day` · (`repeat_until` null 또는 `p_day <= repeat_until`) · `p_day <> all(skip_days)` · 매주면 `(p_day - start_day) % 7 = 0`, 매달이면 n = 두 날의 달 차이일 때 `(start_day + make_interval(months => n))::date = p_day`(PostgreSQL이 달 끝으로 맞춘다 = 기본값 5)
4. 새 줄 칸 = `p_event`의 `title`·`start_day`·`end_day`·`all_day`·`start_min`·`end_min`·`repeat`·`color`·`memo`(`->>`로 읽어 형 바꿈, `memo`는 없으면 ''). 형이 틀리면 그 형 오류, 표 제약에 어긋나면 그 제약 오류(23514·23502)

| 범위 | 경우 | 하는 일 | 돌려줌 |
|---|---|---|---|
| `one` | 새 값 없음 | 뺀 날이 이미 500개면 54000. `skip_days` = 기존 + `p_day`(날짜 차례) | 그 줄 id |
| `one` | 새 값 있음 | 위와 같이 빼고, 새 값으로 줄 하나 insert(`repeat` = 'none' 고정) | 새 줄 id |
| `future` | `p_day = start_day`, 새 값 없음 | 그 줄 delete | 그 줄 id |
| `future` | `p_day = start_day`, 새 값 있음 | 그 줄을 새 값으로 update. `skip_days` = 새 시작 날 = 옛 시작 날이고 새 반복 = 옛 반복일 때만 그대로, 아니면 '{}'. `repeat_until` = 새 반복이 'none'이 아니고 옛 끝 ≥ 새 시작 날일 때만 그대로, 아니면 null | 그 줄 id |
| `future` | `p_day > start_day`, 새 값 없음 | `repeat_until` = `p_day - 1`, `skip_days` = `p_day`보다 앞 날만 | 그 줄 id |
| `future` | `p_day > start_day`, 새 값 있음 | 위와 같이 끊고, 새 값으로 줄 insert(새 값의 반복 그대로, 끝없음·뺀 날 없음) | 새 줄 id |

### 시험 (`supabase/schedule.rls.test.ts`)
- `sunapShare.rls.test.ts`·`contacts.rls.test.ts`처럼 PGlite + Supabase 흉내(역할·auth·요청 머리 `set_config('request.headers', …)`) → 이 파일보다 이름이 앞인 모든 migration(이름 차례) → 이 파일 두 번
- 사람(모두 지어낸 메일): 원장 A(승인, 의원 HA) · A의 데스크 · 원장 B(승인, HB) · 대기 원장 · 거절 원장 · 병원 없는 사용자 · 관리자 C(승인 원장 HC + admins 줄) · anon. 보는 중 = C가 `start_admin_view(HA)`로 받은 열쇠를 `x-ssk-view` 머리에
- 병원 없는 사람의 넣기는 contacts 시험처럼 `42501` 또는 `23502`(먼저 걸리는 것)
- 5,000줄은 `insert … select generate_series`로 A로서 넣는다(시간이 들면 SLOW 묶음)
- AC-10101.10은 앞뒤 `pg_policies`·`pg_get_functiondef`·`information_schema.column_privileges` 견주기 + 주석 뺀 SQL에 `my_hospital_id`·`admin_view_hospital_id`·`touch_updated_at`를 만드는 글이 없음

## 3. 모양 (`src/types/schedule.ts`)
```ts
export const SCHEDULE_COLORS = ['peacock', 'sage', 'banana', 'tomato', 'grape', 'graphite'] as const
export type ScheduleColor = (typeof SCHEDULE_COLORS)[number]
export type ScheduleRepeat = 'none' | 'week' | 'month'
export type ScheduleView = 'day' | 'week' | 'month'
export type ScheduleEvent = {           // 표 한 줄(묶음 하나)
  id: string; title: string; startDay: string; endDay: string; allDay: boolean
  startMin: number | null; endMin: number | null
  repeat: ScheduleRepeat; repeatUntil: string | null; skipDays: string[]
  color: ScheduleColor; memo: string
}
export type Occurrence = { key: string; event: ScheduleEvent; day: string; endDay: string; span: number } // key = `${id}@${day}`
export type Draft = {                   // 오른쪽 칸 값. 하루 종일이어도 숨은 시각을 쥔다(체크를 끄면 되살림)
  title: string; startDay: string; endDay: string; allDay: boolean
  startMin: number; endMin: number; repeat: ScheduleRepeat; color: ScheduleColor; memo: string
}
export type ScheduleFields = {          // 보내는 칸 아홉(넣기·고치기·schedule_change 새 값 같음)
  title: string; start_day: string; end_day: string; all_day: boolean
  start_min: number | null; end_min: number | null; repeat: ScheduleRepeat; color: ScheduleColor; memo: string
}
export type ChangeScope = 'one' | 'future'
```

## 4. 순수 함수 (`src/lib/schedule/` — React·Next·supabase·`lib/storage`·네트워크·저장소·console 없음)
쓰는 것: `@/lib/analytics/dates`(addDays·diffDays·compareYmd·weekdayOf·weekStartOf·addMonthsToDay·todayInKorea), `@/lib/calendar/layout`의 `layoutDay`, `@/lib/worklog/notes`의 `privacyProblem`(셋 다 고치지 않음 — 지금 시험이 예약·업무일지 동작을 지킨다).

### `expand.ts` — 펼치기·자리
- `occurrences(events: readonly ScheduleEvent[], from: string, to: string): Occurrence[]` — 반복 안 함은 시작 날 하나. 매주는 시작 날 + 7k, 매달은 `addMonthsToDay(startDay, k)`(늘 묶음 시작 날에서 세어 밀리지 않음). 회차 끝 = 회차 + (endDay − startDay). 기간과 겹치고(`day ≤ to` · `endDay ≥ from`) · `day ≥ startDay` · `repeatUntil` 이하 · `skipDays`에 없는 것만. 첫 k는 `from − span`에서 바로 셈(앞에서 한 칸씩 돌지 않음)
- `byDay(a, b)` — 하루 종일 먼저 → span 긴 것 → day 이른 것 → startMin 이른 것 → title `localeCompare(…, 'ko')` → key
- `weekLanes(occ, weekStart, maxLanes?)` → `{ placed: { key, s, e, lane, cutLeft, cutRight }[]; more: number[] }` — 그 주(7일)와 겹치는 회차를 `byDay` 차례로 비어 있는 가장 낮은 줄에. `maxLanes`가 있으면 그 줄부터는 `placed`에서 빼고 덮는 날마다 `more[i]`에 센다(시안 weekRowHtml)
- `dayList(occ, day)` — 그날을 덮는 회차, `byDay` 차례(`+N개 더` 판·일정 수)
- `timedPlaces(occ, day)` → `Map<key, { col, cols, span }>` — 그날 시작하는 시간 일정만 `layoutDay({ key, start: startMin, len: endMin − startMin })`

### `draft.ts` — 칸·저장 계획
- `addStart(day, today, nowMin)` — 오늘이면 `min(ceil((nowMin + 1) / 60) × 60, 1380)`, 아니면 540
- `addDay(view, anchor, today)` — 월 보기이고 보는 달(해·달)이 오늘 달이 아니면 그달 1일, 아니면 anchor
- `blankDraft(day, startMin, allDay)` — 시작·끝 날 = day, 시각 = allDay면 540~600, 아니면 startMin~min(startMin + 60, 1440), 반복 'none', 색 'peacock', 빈 제목·메모
- `draftOf(occ)` — 시작 날 = occ.day, 끝 날 = occ.endDay, 하루 종일이면 숨은 시각 540~600
- `parseTime(text)` → 분 | `'format'` | `'step'` — 빈칸 뺌, `H`·`HH`·`HMM`·`HHMM`·`H:MM`·`HH:MM`, 0:00~24:00(24:00만 분 0), 5분 단위 아니면 'step'(시안 parseTime)
- `setStart(draft, min)` — 길이를 지켜 끝도 옮김(시작은 1435까지, 끝은 1440까지) · `setEnd(draft, min)` → draft | `'order'`(끝 ≤ 시작)
- `setDates(draft, { start } | { end })` — 시작을 바꾸면 길이 그대로 끝도, 끝은 시작보다 앞이면 시작, 시작 + 30일보다 뒤면 시작 + 30일. 끝 > 시작이면 `allDay = true`
- `draftProblems(draft)` → `{ title?: true; time?: 'format' | 'step' | 'order'; privacyTitle?: true; privacyMemo?: true }` · `canSave(problems)`
- `toFields(draft)` → `ScheduleFields` — trim, 하루 종일이면 시각 null, 시간 일정이면 end_day = start_day
- `savePlan(original: Occurrence | null, draft, scope?)` → `{ kind: 'add' } | { kind: 'update'; id } | { kind: 'change'; id; day; scope }` + `notice`(짧은 알림 글 — 저장했어요·고쳤어요·이 일정만 고쳤어요·앞으로의 … 고쳤어요). 반복 묶음인데 scope가 없으면 `{ kind: 'ask' }`(반복 확인 창을 열라는 뜻)
- `deletePlan(occ, scope?)` → `{ kind: 'delete'; id } | { kind: 'change'; id; day; scope }` + `notice` | `{ kind: 'ask' }`
- `koreaNow(now: Date)` → `{ day, min }`(한국 날짜·0시부터 분)

### `text.ts` — 글자·기간
- `viewRange(view, anchor)` → `{ from, to }` — 월: 그달 1일의 `weekStartOf` ~ 말일이 든 주의 일요일 · 주: `weekStartOf(anchor)` + 6 · 일: anchor
- `step(view, anchor, dir)` — 일 ±1 · 주 ±7 · 월은 (해·달 ±1)의 1일
- `periodLabel(view, anchor)` · `dayLabel(day)` = `{M}월 {D}일 ({요일})` · `rangeText(a, b)` · `durText(min)` · `hm(min)` · `barRange(day, endDay)`(`{D}~{D}일` | `{M}/{D}~{M}/{D}`)
- `repeatText(repeat, startDay)` = `안 함` | `매주 {요일}요일` | `매달 {D}일` · `repeatHint(draft)` · `dateHint(draft)` · `timeHint(draft)`(`{길이} · 1430처럼 쳐도 돼요 · 5분 단위`) · `timeError(kind)`
- `itemLabel(occ)` — 말풍선·화면 읽기(`{제목} · …`) · `blockTime(occ)` · `detailRows(occ)` → 날짜·시간·반복·색·메모 글
- `scopeHints(occ, act: 'edit' | 'delete')` → `{ title, sub, one, future }` — `future`의 `과`/`와`는 요일이 화·수·토면 `와`(시안 `'월목금일'.includes`)
- `deleteSummary(occ)` — 지우기 창 둘째 줄
- `COLOR_NAMES: Record<ScheduleColor, string>` = 공작·세이지·바나나·토마토·포도·흑연 · `colorVars(color)` → `{ background: 'var(--cal-{c})', color: 'var(--cal-{c}-on)' }`(인라인 style — 예약 `CAL_TONES` 클래스는 빌리지 않는다, 토큰만 같이 씀)
- 시험 자료 `src/lib/schedule/schedule.test.data.ts`(지어낸 팀장 일정, 오늘 2026-12-07 10:40 — 시안 BASE와 같은 줄) — Phase 2 시험도 이것을 읽는다(고치지 않음)

## 5. 저장 함수 (`src/lib/storage/schedule.ts`)
- `class ScheduleStorageError extends Error { kind: 'offline' | 'failed' | 'full' }` — 메시지에 Supabase 글·입력값 없음. offline = `navigator.onLine === false` 또는 응답 status 0, full = 코드 54000, 그 밖 failed(예약 `CalendarStorageError`와 같은 모양)
- `listSchedule(client, from, to)` → `ScheduleEvent[]` — `.from('schedule_events').select(칸 열둘).lte('start_day', to).or(\`end_day.gte.${from},repeat.neq.none\`).order('start_day').order('id').range()` 1,000줄씩 끝까지. 모양 틀린 줄(색·반복·날짜·시각)은 버린다
- `addSchedule(client, draft)` → `ScheduleEvent | 'blocked'` — insert `toFields(draft)` → `.select().single()`
- `updateSchedule(client, id, draft)` → `ScheduleEvent | 'blocked'` — update `toFields(draft)` `.eq('id', id)` → 0줄이면 failed
- `changeSchedule(client, id, day, scope, draft | null)` → `string | 'blocked'` — rpc `schedule_change` `{ p_id, p_day, p_scope, p_event: draft ? toFields(draft) : null }`
- `deleteSchedule(client, id)` → void — delete `.eq('id', id)`
- `'blocked'` = 제목·메모가 `privacyProblem`이면 네트워크 없이(화면은 칸 아래 빨간 글이라 보통 오지 않음)
- console·브라우저 저장소 없음. client는 인자(시험은 가짜 client)

## 6. 화면 (`src/components/schedule/`, 시안 그대로 — 앱 토큰·`components/ui/classes.ts`·인라인 색 변수만, 폭 접두사 클래스 없음)
- `icons.tsx` — 시안 `ICON`의 left·right·plus·close·check·tick(Phase 1, 두 Phase 2 TASK가 같이 씀)
- `ScheduleToolbar.tsx` — `{ view, anchor, onToday, onStep(dir), onView(v), onAdd }`. [오늘]·[‹]·[›](ghost 아이콘 단추, 화면 읽기 '이전/다음 달·주·날')·h1 `periodLabel` | `segment` 묶음(aria-label `보기`, aria-pressed)·[일정 추가](primary + plus)
- `MonthView.tsx` — `{ anchor, today, occs, onOpen(occ), onAdd(day), onGoDay(day), onAddButton }`. 주마다 `weekLanes(…, 3)`. 칸 빈 곳 = `onAdd(day)`, 숫자 = `onGoDay`, `+N개 더` = `MorePopover` 열기(안의 상태). 빈 달 카드
- `MorePopover.tsx` — role="dialog" aria-label `{dayLabel} 일정`, 폭 288px, `dayList` 차례, [닫기]·판 밖 누름·Esc, [이날 크게 보기] = `onGoDay`, [이날 일정 추가] = `onAdd(day)`
- `TimeView.tsx` — `{ mode: 'week' | 'day', days, today, nowMin, occs, draftBox: { day, startMin, endMin, editing } | null, onOpen, onAdd(day, startMin), onAddAllDay(day), onGoDay, onAddButton }`. 머리·하루 종일 줄(`weekLanes` 줄 제한 없음)·시간 표(0~24시, 60px/시, 높이 600px 안에서만 위아래, 처음·보기 바뀔 때 08:00 맨 위)·지금 선(오늘 열)·빈 시간 누름(30분 칸, 0~1410)·마우스 `+ HH:MM`·`timedPlaces` 칸(오른쪽 12px 비움, 최소 16px)·draft 점선·빈 주 카드
- `items.tsx` — 월 일정 줄(`MonthItem`)·하루 종일 막대(`AllDayBar`, 잘린 쪽 모서리)·시간 칸(`TimeBlock`), 모두 `itemLabel`을 title·aria-label로
- `EventForm.tsx` — 통제 칸 `{ draft, mode: 'add' | 'edit', repeating, busy, error, onChange(draft), onSave, onCancel }`. 시간 글 칸은 자기 글을 쥐고 칸을 떠날 때 `parseTime` → `setStart`/`setEnd`, 30분마다 datalist. 날짜 칸 `max` = 시작 + 30일
- `EventDetail.tsx` — `{ occ, onEdit, onDelete }`, 초점 [고치기]
- `EventDrawer.tsx` — 오른쪽 칸 틀(폭 460px, role="dialog" aria-modal, 뒤 흐림·Esc·[닫기], 바쁠 때 안 닫힘, 탭 키 안에서 돎) + 안의 Form/Detail + 확인 창 열기. `{ state: { kind: 'add' | 'edit'; draft; occ? } | { kind: 'detail'; occ }, onDraftChange, onEdit(occ), onClose, onRun(plan) → Promise<'ok' | ScheduleStorageError['kind'] | 'blocked'> }` — `savePlan`/`deletePlan`이 `ask`면 `RepeatDialog`, 반복 아닌 지우기는 `DeleteDialog`
- `RepeatDialog.tsx` — alertdialog, 라디오 둘(처음 '이 일정만'), [취소]·[저장]|[지우기], 바쁠 때 잠김, 실패 빨간 글
- `DeleteDialog.tsx` — alertdialog 폭 400px, 초점 [취소], 실패 빨간 글
- `useSchedule.ts` — client(`@/lib/supabase/client`), 기간 읽기·차례 번호·다시 보일 때·오류 상태
- `ScheduleScreen.tsx` — `data-wide-page=""` 뿌리, 보기·anchor·오늘/지금(1분마다 `koreaNow`) 상태, Toolbar + (불러오기 실패 카드 | Month | Time) + Drawer, 짧은 알림(`components/library/ShortNotice`의 `useShortNotice`·`ShortNotice`, 2.6초)
- 창 조각은 `components/library/dialogBits`(`useReturnFocus`·`useEscape`·`keepTabInside`)를 그대로 쓴다(고치지 않음)
- `src/app/(app)/schedule/page.tsx` — `export const metadata = { title: '일정' }`, `<ScheduleScreen />`

오류 글은 화면 부품에 상수로 둔다(예약 CalendarScreen과 같은 길, `lib/errors.ts` E- 번호 안 더함): 저장 실패 셋(offline·failed·full)·지우기 실패 둘·개인정보 한 줄·불러오기 실패 한 줄 — requirements.md '화면 글자'.

## 7. 메뉴 · 탭 (`src/components/shell/`)
- `menu.ts`: `MenuLabel`에 `'일정'`, `MenuPath`·`MenuHref`에 `'/schedule'`, `export const SCHEDULE_TAB: MenuItem = { label: '일정', path: '/schedule', href: '/schedule', ready: true, primary: false }` — MENU 밖(`ANNOUNCE_TAB`과 같은 길). `currentMenuLabel`의 보는 목록에 더함. `DESK_PATHS`·`DESK_TABS`·`isDeskPath`·`TAB_ACCESS_MENU`·`adminOnlyTabs`·`isHiddenPath`는 그대로
- `TabBar.tsx`: `OWNER_TABS = [...PRIMARY_MENU, SCHEDULE_TAB, ANNOUNCE_TAB]`, `TABS`(누른 탭 찾기)에 더함, `NEVER_HIDDEN`에는 넣지 않는다(보는 중 숨김이 걸려야 함). 배지 없음. `MoreMenu` 그대로
- `viewPaths.ts`: `VIEW_HIDDEN_TABS = ['/claim', '/patients', '/calendar', '/schedule']` — AppShell의 숨김 합치기·ViewGate가 그대로 쓴다(두 파일 고치지 않음)
- 탭 띠를 고정한 지금 시험들(아래 tasks.md TASK-3 Files)을 새 차례로 맞추고, 새 시험은 `scheduleTab.test.tsx` 한 파일에
- 1024px에서 넘치지 않음은 시안이 쟀다(남는 폭 약 180px). 마무리 화면 확인에서 다시 본다

## 8. 결정 (`docs/ADR.md`에 명세와 함께 더함 — 승인 때 바뀌면 같이 고친다)
- ADR-069: 일정은 의원(= 원장 계정) 것인 RLS 표 하나, 반복은 줄 하나(끝·뺀 날 배열)를 화면이 펼침, '이 일정만'·'앞으로 모두'는 부른 사람 권한 함수 한 번, 관리자 보기 ×·데스크 ×. 대안: 회차마다 줄(끝없는 반복 불가·줄 폭증), `auth.uid()` 주인 칸(plan.md §0·보기 틀과 어긋남, 원장 계정 = 의원 하나라 같은 뜻), 정의자 함수로만(RLS로 충분), 예외 표 따로(뺀 날 배열로 충분)

## 9. 위험
- 매달 29~31일 반복은 짧은 달에 마지막 날로 보인다 — 시안 도움 글이 알린다. SQL 회차 검사(`make_interval`)와 화면 펼치기(`addMonthsToDay`)가 같은 규칙인지 RLS 시험(1월 31일 → 2월 28일 '이 일정만')과 순수 함수 시험이 함께 증명
- 화면이 보는 기간보다 넓게 읽는다(끝난 반복 묶음도 읽음) — 한 의원 5,000줄 한도라 무겁지 않다
- 같은 계정을 두 PC에서 켜면 다른 PC 고침은 다시 보일 때·기간을 바꿀 때 보인다(범위 밖: 몇 초 안에 보이기). 이미 지운 회차를 '이 일정만'으로 또 고치면 22023 → '저장하지 못했어요' 뒤 다시 읽으면 맞는다
- 탭 띠를 고정한 시험이 많다(셸·레이아웃·탭 틀) — TASK-3 Files에 모두 넣었다. 다른 갈래가 탭을 더하면 합칠 때 차례만 맞춘다
- `docs/UI_GUIDE.md`는 "예약 색판은 예약 탭만"이라 적혀 있다 → TASK-2가 일정 탭 여섯 색을 더한다(시안 notes.md가 짚음)

## 10. 배포 순서 · 사용자 단계 (배포·합치기는 사용자가 말할 때만)
1. 사용자: `/sdd approve schedule`(시안 승인 뒤)
2. 모두 합친 뒤 배포 전: 사용자가 `supabase/migrations/20261206100000_schedule.sql`을 SQL Editor에 붙여 Run → Claude가 밖에서 확인(ssk-supabase-sql `check-table.sh schedule_events` → `401`·`42501`이면 들어감, `404`·`PGRST205`면 아직)
3. 사이트 배포(ssk-deploy). 도우미·확장 새 판 없음
4. 원장 계정으로 일정 하나 넣고·반복 하나 '이 일정만' 고쳐 본다(관리자 보기로는 탭이 없어야 함)
