# 설계: 주사치료 현황 저장본 보기 (inj-save)

## 흐름
```
[모으기 ①] 통계 탭 readParts ─ keepAt 조각 data.save 성공 ─▶ (기다리지 않음) collectInjPages(useStatsWorker.injWeek, 기본 묶음, {newest: 13})
[모으기 ②] 저절로 올리기 session ─ 마지막 할 일 'inj-week' ─▶ stats.rows(read) → requestLoad(keep) → collectInjPages(requestInjWeek, 기본 묶음, {months: 3달})
        │ InjWeekPage[](원장님 이름·숫자만)
        ▼
saveRowsOf → saveInjWeeks(원장: 표 upsert · 데스크: desk_upsert_inj_weeks) ─▶ stats_inj_weeks (트리거: 덜 채운 줄은 더 채운 줄을 못 덮음)
                                                                                     │ RLS 내 병원 · 관리자 보는 의원 읽기
[보기] StatsScreen(loads 0 · [보고] 탭 · 의사랑 아님) ─ useSavedInjWeek ─ readInjWeeks ◀───┘
        └▶ StatsSections ─ InjWeekSection(saved) ─ savedAsk(rows) → 지금 카드 흐름(달 ◀▶ · 최근 3달 · 종이 두 장 · 인쇄)
```
환자 자료는 Worker 밖으로 나가지 않는다. 화면·저절로 올리기·서버로 오는 것은 InjWeekView(원장님 이름·달·날짜 칸·숫자)와 묶음 이름·열쇠 해시뿐이다(inj-week AC-8401.5 그대로).

## 공유 약속 (Phase 1 다섯 작업이 같이 쓰는 이름 — 글자 그대로)
TASK-2가 아래 파일을 만든다. TASK-1·3·4·5는 이 모양을 믿고 짠다. 그 작업 폴더에서 아래와 **글자 그대로 같은** 임시 파일(뼈대)을 만들어 컴파일·시험해도 되지만 커밋하지 않는다(합칠 때 TASK-2 것이 들어간다).

### `src/types/injWeek.ts` 더함 (지금 형은 그대로)
```ts
import type { ErrorCode } from './errors'

/** 묻기 함수: Worker 묻기(useStatsWorker.injWeek)와 저장본 묻기(savedAsk)가 같은 모양. InjWeekSection의 InjWeekAsk와 같다 */
export type InjWeekAskFn = (request: { months: readonly string[]; group: string }) => Promise<InjWeekView>
/** 기본 주사 묶음: key = groupKey(codes, 묶음), name = 묶음 이름 */
export type InjGroup = { key: string; name: string }
/** 저장본 몸 = stats_inj_weeks.page (장 + 판 번호 + 저장할 때 쓴 묶음 이름) */
export type InjWeekSaveBody = InjWeekPage & { v: 1; group: string }
/** 보내는 줄. hospital_id·updated_at은 DB가 정한다 */
export type InjWeekSaveRow = { month: string; grp: string; loaded_to: string; page: InjWeekSaveBody }
/** 읽은 저장본 한 달. savedAt = updated_at(ISO 글자 그대로) */
export type InjWeekSaved = { month: string; group: string; savedAt: string; page: InjWeekPage }
/** 저장 표시(값 없음): 달 · 묶음 열쇠 · 그 달 안 불러온 끝 날(YYYY-MM-DD) */
export type InjWeekMark = { month: string; grp: string; loadedTo: string }
/** 저장본 카드 입력. who: 보는 중 = 'admin', 아니면 'clinic' */
export type InjWeekSavedView = {
  who: 'admin' | 'clinic'
  state: { kind: 'ready'; rows: InjWeekSaved[] } | { kind: 'failed'; code: ErrorCode }
}
/** [보고] 탭 카드 입력(StatsScreen → StatsSections → InjWeekSection). saved가 있으면 저장본 카드이고 ask·loads·loadedOn은 쓰지 않는다 */
export type InjWeekCardInput = { ask: InjWeekAskFn; loads: number; loadedOn: string; saved?: InjWeekSavedView }
```

### `src/types/db.ts` 더함
```ts
// 주사치료 현황 저장본(spec inj-save REQ-8201). 기준은 supabase/migrations/20261203100000_stats_inj_weeks.sql
export type StatsInjWeekRow = { hospital_id: string; month: string; grp: string; loaded_to: string; page: unknown; updated_at: string }
```

### `src/lib/payload/validate.ts` 더함
```ts
export function validateInjWeekSave(value: unknown): InjWeekSaveBody | null
```

### `src/lib/storage/injWeeks.ts` (새 파일)
```ts
import type { SupabaseClient } from '@supabase/supabase-js'
import type { InjWeekMark, InjWeekSaved, InjWeekSaveRow } from '@/types/injWeek'

type Client = Pick<SupabaseClient, 'from' | 'rpc'>
/** 원장: stats_inj_weeks upsert(onConflict 'hospital_id,month') · desk: rpc('desk_upsert_inj_weeks', { p_rows }). 실패 StorageError('E-STATS-SAVE-FAILED') */
export async function saveInjWeeks(rows: readonly InjWeekSaveRow[], deps?: { client?: Client; desk?: boolean }): Promise<{ saved: number }>
/** 내 병원(보는 중이면 보는 의원) 저장본 전부, 달 오래된 차례. 실패 StorageError('E-STATS-READ-FAILED') */
export async function readInjWeeks(deps?: { client?: Pick<SupabaseClient, 'from'> }): Promise<InjWeekSaved[]>
/** from·to = YYYY-MM-DD. 원장: 표 select month, grp, loaded_to · desk: rpc('desk_inj_week_marks', { p_from, p_to }). 실패 StorageError('E-STATS-READ-FAILED') */
export async function readInjWeekMarks(from: string, to: string, deps?: { client?: Client; desk?: boolean }): Promise<InjWeekMark[]>
```
`StorageError`는 `@/lib/storage/stats`의 것을 쓴다(새 번호 없음).

### `src/components/stats/report/injWeekSaved.ts` (새 파일, React 없음)
```ts
import type { InjGroup, InjWeekAskFn, InjWeekPage, InjWeekSaved, InjWeekSaveRow } from '@/types/injWeek'
import type { StatsRxGroup } from '@/types/rxGroups'

export const INJ_SAVE_MAX_BYTES = 65_536 // 표 check와 같은 한도(jsonbBytes로 잼)
export const TAB_SAVE_MONTHS = 13 // 통계 탭 한 번에 저장하는 가장 새 달 수
export function defaultInjGroup(groups: readonly StatsRxGroup[]): InjGroup | null
export function saveRowsOf(pages: readonly InjWeekPage[], group: InjGroup): InjWeekSaveRow[]
export function collectInjPages(
  ask: InjWeekAskFn,
  group: string,
  pick: { newest: number } | { months: readonly string[] },
  alive?: () => boolean,
): Promise<InjWeekPage[]>
export function savedAsk(rows: readonly InjWeekSaved[]): InjWeekAskFn
```

### `InjWeekSection` 새 prop (TASK-3)
```ts
export type InjWeekAsk = InjWeekAskFn // 지금 이름은 그대로 내보낸다
type Props = { ask: InjWeekAsk; loads: number; loadedOn: string; hospitalName: string; groups: readonly StatsRxGroup[]; onEditGroups(): void; saved?: InjWeekSavedView }
```
`StatsSections`의 prop은 `injWeek?: InjWeekCardInput`이고 `<InjWeekSection key={injWeek.saved === undefined ? 'live' : 'saved'} … saved={injWeek.saved} />`로 넘긴다(바뀌면 카드 상태를 새로 시작).

### `useSavedInjWeek` (TASK-4)
```ts
// src/components/stats/useSavedInjWeek.ts
export function useSavedInjWeek(enabled: boolean): InjWeekSavedView['state'] | null // null = 꺼짐 또는 읽는 중
```

### 저절로 올리기 더함 (TASK-5)
```ts
// src/lib/autoUpload/plan.ts
export type UploadTask = { kind: 'revenue'; range: DateRange } | { kind: 'stats'; part: UploadPart } | { kind: 'inj-week'; months: string[]; read: DateRange }
export type PlanInput = { /* 지금 칸 그대로 */ inj?: { key: string; marks: readonly InjWeekMark[] } | null }
// src/components/autoUpload/runUpload.ts
export type UploadAccess = { /* 지금 여덟 그대로 */ readInjMarks(from: string, to: string): Promise<InjWeekMark[]>; saveInjWeeks(rows: readonly InjWeekSaveRow[]): Promise<unknown> }
export type UploadGroups = { rx: readonly RxGroupDef[]; sunap: StatsSunapGroups | null; inj: InjGroup | null }
```

## 1. DB `supabase/migrations/20261203100000_stats_inj_weeks.sql` (TASK-1)
머리 주석: 무엇·왜(REQ-8201) · 실행(SQL Editor, 사용자 OK 뒤) · 먼저(20261028000000_auth.sql·20261118100000_desk_accounts.sql(my_desk_hospital_id)·20261124000000_admin_view.sql(admin_view_hospital_id)) · 두 번 붙여도 그대로 · 관문(이 파일 먼저, 그다음 사이트) · 환자 자료 없음.
```sql
-- my_hospital_id(): C1 글자 그대로 다시 만든다(20261202100000_stats_doctor_lines.sql와 같음)
create table if not exists public.stats_inj_weeks (
  hospital_id uuid not null default public.my_hospital_id() references public.hospitals (id) on delete cascade,
  month text not null check (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  grp text not null check (grp ~ '^t[0-9a-f]{16}$'),
  loaded_to date not null,
  page jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (hospital_id, month),
  constraint stats_inj_weeks_loaded_to_check check (to_char(loaded_to, 'YYYY-MM') = month),
  constraint stats_inj_weeks_page_check check ((
    jsonb_typeof(page) = 'object'
    and page -> 'v' = '1'::jsonb
    and page #> '{month,month}' = to_jsonb(month)
    and page #>> '{month,to}' = to_char(loaded_to, 'YYYY-MM-DD')
    and octet_length(page::text) <= 65536
  ) is true)
);
alter table public.stats_inj_weeks enable row level security;
revoke all on table public.stats_inj_weeks from public, anon, authenticated;
grant select on table public.stats_inj_weeks to authenticated;
grant insert (month, grp, loaded_to, page), update (month, grp, loaded_to, page) on table public.stats_inj_weeks to authenticated;
-- 정책(지우고 다시 만듦): '내 병원 주사 저장본 읽기'(select using hospital_id = (select public.my_hospital_id())) · '… 넣기'(insert with check 같음)
--   · '… 고치기'(update using·with check 같음) · '관리자 보는 의원 읽기' · restrictive '보는 중에는 그 의원만 · 쓰기 없음'(admin_view.sql ⑤ 글자 그대로). 지우기 정책 없음

-- 채움 차례 트리거(AC-8201.4). 트리거 함수는 누구에게도 실행 권한 없음
create or replace function public.stats_inj_weeks_keep_fuller() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.grp = old.grp and
     (new.loaded_to, coalesce(jsonb_typeof(new.page -> 'previous') = 'object', false), coalesce(jsonb_typeof(new.page -> 'fees') = 'array', false))
   < (old.loaded_to, coalesce(jsonb_typeof(old.page -> 'previous') = 'object', false), coalesce(jsonb_typeof(old.page -> 'fees') = 'array', false)) then
    return old;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.stats_inj_weeks_keep_fuller() from public, anon, authenticated;
drop trigger if exists stats_inj_weeks_keep_fuller on public.stats_inj_weeks;
create trigger stats_inj_weeks_keep_fuller before update on public.stats_inj_weeks for each row execute function public.stats_inj_weeks_keep_fuller();

-- 데스크 함수 둘(ADR-049 꼴, desk_upload.sql의 desk_stats_month_marks·desk_upsert_stats_months와 같은 검사 차례)
-- desk_inj_week_marks(p_from date, p_to date) returns table (month text, grp text, loaded_to date) stable security definer
--   v_hospital := my_desk_hospital_id(); null 또는 admin_view_hospital_id() 있음 → 42501; p_from·p_to null·p_from > p_to·3,700일 넘음 → 22023;
--   month between to_char(p_from,'YYYY-MM') and to_char(p_to,'YYYY-MM') 줄의 세 칸만, 달 차례
-- desk_upsert_inj_weeks(p_rows jsonb) returns void security definer
--   같은 42501 → p_rows null·배열 아님 → 22023 → insert (hospital_id, month, grp, loaded_to, page) select v_hospital, r.* from jsonb_to_recordset(p_rows)
--   as r(month text, grp text, loaded_to date, page jsonb) on conflict (hospital_id, month) do update set month, grp, loaded_to, page = excluded.*
-- 둘 다 revoke all from public, anon, authenticated → grant execute to authenticated
```
- 트리거는 정의자 함수 쓰기에도 걸린다(데스크 길도 덜 채운 줄이 못 덮음). 시각은 트리거가 정한다(넣을 때는 기본값 now()).
- 시험 `supabase/statsInjWeeks.rls.test.ts`: statsDoctorLines.rls.test.ts(사슬 = 이 파일보다 앞 migration 전부, PGlite, 두 번 붙임 모양 비교)와 deskUpload.rls.test.ts(데스크·보는 중 역할 흉내)를 본뜬다.

## 2. 공용 (TASK-2)
- `validateInjWeekSave`(AC-8202.1): 열쇠 정확(`exactly`) · `isText`(연락처 모양 거부) · `isCount` · 금액 `Number.isSafeInteger`. 원장님·fates·fees 줄 100개까지(`MAX_DOCTORS`). 주차 4~6. `previous.month` = 앞 달, `previous.to` = 그 달 말일. 묶음 이름 1~30자(`RX_GROUP_NAME_MAX`). 날짜는 `dates.ts`.
- `saveInjWeeks`(AC-8202.2): 줄마다 검사 · `page.month.month === month` · `page.month.to === loaded_to` · `jsonbBytes(page) <= INJ_SAVE_MAX_BYTES`(못 넘은 줄은 뺌) → 남은 줄이 없으면 `{ saved: 0 }`(요청 없음). 한 번에 다 보낸다(13줄 × 64KB 안). 원장 `from('stats_inj_weeks').upsert(rows, { onConflict: 'hospital_id,month' })`, 데스크 `rpc('desk_upsert_inj_weeks', { p_rows: rows })`.
- `readInjWeeks`(AC-8202.3): `select('month, grp, loaded_to, page, updated_at').order('month')`(stats.ts `readAllPages`로 쪽 나눔). 몸 검사 + 줄과 달·끝 날 맞음 → `{ month, group: body.group, savedAt: updated_at, page: { month, previous, fates, fees } }`.
- `readInjWeekMarks`(AC-8202.4): 원장 `select('month, grp, loaded_to').gte('month', monthOf(from)).lte('month', monthOf(to))`, 데스크 rpc. 줄 모양 검사(달·해시·날짜 모양) 실패 → 던짐.
- `defaultInjGroup`(AC-8202.5): `groups.filter(codes.length > 0)` 가운데 `name.includes('주사')` 첫 것 ?? 첫 것 → `{ key: groupKey(g.codes, g), name: g.name }`. 지금 InjWeekSection의 `defaultGroup`과 같은 규칙(TASK-3이 이것으로 바꾼다).
- `collectInjPages`(AC-8202.6): newest → `ask({ months: [], group })`가 ready면 `available.slice(-N).reverse()`를 한 달씩. months → 그대로 한 달씩. 묻기마다 앞과 답을 받은 뒤 `alive?.() === false`면 그 답을 쓰지 않고 `[]`.
- `savedAsk`(AC-8202.7): 달 차례 rows로 답한다. 기본 달 = `page.month.to === page.month.last`인 가장 새 달 ?? 가장 새 달. rows가 비면 `{ kind: 'none' }`(카드는 rows 0이면 묻지 않는다).

## 3. 통계 탭 (TASK-4)
- 모으기(AC-8203.1~3): `readParts`에서 `i === plan.keepAt`인 조각의 Worker load를 **보내기 전에** `injSeq.current += 1`(ref)하고 그 값을 `seq`로 잡는다. 그 조각 `data.save`가 참이면 `void saveTabInjWeeks(seq)`(await 없음):
  `defaultInjGroup(groups.groups)` 없으면 끝 → `collectInjPages(injWeek, g.key, { newest: TAB_SAVE_MONTHS }, () => injSeq.current === seq)` → 장이 있으면 `saveInjWeeks(saveRowsOf(pages, g))` → 모든 실패 `.catch(() => {})`. 확인 필요·저장 실패 조각은 여기까지 오지 않는다(지금 return 길).
- 읽기(AC-8205.1): `useSavedInjWeek(loads === 0 && clinic.state === 'ready' && !uis && tab === 'report')`(병원 정보 읽는 중에는 의사랑인지 몰라 읽지 않음). 거짓→참이 될 때마다 `readInjWeeks()` 한 번, 실패는 `{ kind: 'failed', code: errorCodeOf(e) }`. who = `useViewing() !== null ? 'admin' : 'clinic'`.
- 카드 입력: `loads > 0 && loadedOn !== null` → `{ ask: injWeek, loads, loadedOn }`(지금 그대로) · 아니면 읽은 state가 있으면 `{ ask: injWeek, loads: 0, loadedOn: '', saved: { who, state } }` · 아니면 undefined(카드 없음). 값은 `InjWeekCardInput` 형 변수로 만들어 넘긴다.

## 4. 저장본 카드 (TASK-3)
- `saved`가 있으면: ask = `useMemo(() => savedAsk(rows))`, 지금 묻기 effect·달 ◀▶·최근 3달·종이·인쇄를 그대로 쓴다. 묶음 고르기는 `<select disabled title="저장할 때 쓴 묶음이에요">` 옵션 하나(고른 달 저장본 `group`). `noGroup`·`outside` 상자와 [묶음 고치기]는 그리지 않는다. 저장본 모드는 `groups`를 보지 않는다 — 묶음 열쇠는 상수(`'saved'`)이고 `noGroup`은 늘 거짓이다(묶음이 없는 의원도 저장본을 그린다).
- 글(시안 그대로): 설명 꼬리 · 안내 한 줄(RANGE 자리) · 저장 없음 상자 — AC-8205.2·8205.4·8205.6. 시각 글 셋은 `injWeekText.ts`에 순수 함수로: `savedStamp(iso) → 'YYYY-MM-DD HH:mm'` · `savedClock(iso) → 'M월 D일 HH:mm'` · `savedMonths(months) → '2026년 9월 ~ 11월'`(해 다르면 양쪽 해, 한 달이면 하나). 한국 시각은 `Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', hourCycle: 'h23' })` 부품으로 짠다.
- 종이 머리(AC-8205.5): `InjPaperContext`에 `savedAt?: string`('YYYY-MM-DD HH:mm')을 더하고 있으면 `right[1]` = `${savedAt} 저장`, 없으면 지금 `${loadedOn} 불러옴`. 장마다 그 달 저장본의 savedAt을 넣는다(최근 3달이면 장마다 다를 수 있음).
- 읽기 실패(AC-8205.7): 제목·설명 + ErrorCard, 고르기 줄 없음.

## 5. 저절로 올리기 (TASK-5)
- 표시 읽기: `readAll`의 `Promise.all`에 `access.readInjMarks(first(Y달 − 2), fill.to).catch(() => null)`을 더한다(실패해도 다른 읽기·할 일은 그대로, AC-8204.2). `uploadGroupsOf`에 `inj: defaultInjGroup(rows)`.
- 할 일(AC-8204.1): `uploadPlan`이 지금 목록을 sort한 **뒤** 끝에 붙인다. Y = `fill.to`, M = [Y달−2, Y달−1, Y달], read = { from: (Y달−3)-01, to: Y }. due = 그날 처음(`throughDay === null || throughDay < Y`) ∧ M 가운데 하나라도 (표시 없음 ∨ grp ≠ key ∨ loadedTo < min(말일, Y)). 시험: 같은 날 두 번째 열기(throughDay = Y)에 표시가 옛것이어도 inj-week 할 일이 없고, 다른 할 일도 없으면 `readAll`이 null.
- 돌기(AC-8204.4·8204.5): 지금 `for (const task of tasks)` 안 새 가지. `guard(bridge.stream('stats.rows', task.read))` → `guard(requestLoad(worker, { streamId, from, to, today, closeToday: false, keep: true, groups: groups.rx, sunap: groups.sunap }))` → quality가 valid가 아니면 `TaskError('E-BIT-DATA-UNSURE')` → `collectInjPages((req) => guard(requestInjWeek(worker, req)), groups.inj.key, { months: task.months })` → 장이 있으면 `access.saveInjWeeks(saveRowsOf(pages, groups.inj))`. 오류는 지금 catch(`codeOf` · `CHUNK_ONLY`) 그대로.
- `AutoUpload.tsx`: OWNER `readInjMarks: (from, to) => readInjWeekMarks(from, to)` · `saveInjWeeks: (rows) => saveInjWeeks(rows)`, DESK는 둘 다 `{ desk: true }`.

## 결정과 트레이드오프
- 새 표(stats_months 칸이 아님): 달 줄은 payload·partial·source가 필수라 PATCH만 되고(그 달 줄이 없으면 0줄), 고치면 통계 '저장 시각'이 바뀌고, '완전한 줄' 트리거와 데스크 함수·시험이 얽힌다. 새 표는 자기 시각·자기 채움 규칙·자기 크기 한도를 가진다(ADR-059).
- 기본 주사 묶음 하나만: 장 하나 약 7.7KB(원장님 4명 · 6주 · 앞 달 · 2장, jsonb 글자) — 묶음 전부면 5~10배 크기·Worker 시간이고 아무도 고르지 않은 종이다.
- 저장 표시에 grp를 넣어 '묶음이 바뀐 달'도 다시 할 일로 본다(안 그러면 다 끝난 달은 옛 묶음 숫자로 남음).
- 통계 탭은 13달까지: 24달 조각이면 달마다 Worker가 범위 전체를 한 번 훑어(injWeekMore) 몇 초가 걸린다. 달마다 따로 물어 다른 묻기(처방별·세 칸·카드)가 사이에 끼어든다.
- 저절로 올리기는 비트 읽기가 하루 한 번(약 120일) 더 든다(ADR-048 트레이드오프). 늘 마지막이라 5분 한도에 먼저 빠지고, 표시가 그대로라 다음 열기에 다시 한다.
- 시각은 서버 updated_at(트리거가 now())이라 PC 시계와 상관없다. 덮지 않은 저장은 시각도 옛 것 그대로다.

## 위험 / 미해결 질문
- 관문: SQL을 먼저 붙인다. 안 붙인 동안 — 통계 탭 저장 실패는 조용히 버리고, 저절로 올리기는 표시 읽기 실패로 inj-week 할 일만 없고(AC-8204.2), 저장본 카드는 읽기 실패 오류 카드다.
- 옛 도우미(extra 없음)·검사 탈락·저장 실패면 저장되지 않고, 저절로 올리기는 그날 처음 열 때 한 번만 120일을 다시 읽는다(AC-8204.3, 그 의원 도우미를 올리면 사라짐).
- 저절로 올리기 표시는 previous·fees가 있는지 보지 않는다. 통계 탭 13달 저장의 가장 오래된 달(앞 달 없이 저장)은 세 달 창을 벗어나면 그대로 남는다(전월 대비 칸만 비고 숫자는 맞음).
- 원장님별 신환 행방·진료비가 몇 명 단위로 작을 수 있다 — 지금 달 줄 sections.doctors처럼 원장님 이름·합계만이고 환자는 없다.
- 데스크 세션이 그 병원 저장본을 쓸 수 있다(ADR-049와 같은 '위험', 읽기는 못 함).
- 시험 영향: `StatsScreen.test.tsx`(storage 흉내 더함)·`viewMode.test.tsx`(보는 중 [보고] 탭이 저장본을 읽음 — `@/lib/storage/injWeeks` 흉내), `plan.test.ts`·`runUpload.test.ts`·`AutoUpload.test.tsx`(access·groups 새 칸), `InjWeekSection.test.tsx`·`injWeekText.test.ts`.
