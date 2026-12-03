# 설계: 주차별 치료 현황 (아무 묶음 · 묶음마다 저장 · 1회 신환)

## 흐름
```
[셈] Worker injWeekMonth ─ 칸마다 once(1회 신환) 더함 ─▶ 장(InjWeekPage) ─▶ 종이 글(injPaper) ─▶ InjWeekPaper(1장 요약 7·표 14칸·총평 / 2장 '1회 신환 환자')
[저장 ①] 저절로 올리기(그 병원 비트 PC, 그날 처음 열기)
   readGroups ─ uploadGroupsOf(rows, settings, chosen) = { …, inj: 저장 묶음, injOthers: 나머지 처방 든 묶음 }
   uploadPlan(inj = { key, others, marks }) ─ (달, 열쇠)마다 표시 확인 ─▶ inj-week 할 일 { months, read, jobs: [{ key, months }] }
   runUpload ─ 비트 4달 한 번 읽기·Worker 남김 ─ jobs 차례로 묶음마다 할 달만 묻기 ─ saveInjWeeks(그 묶음 줄) ─ 묶음 사이 5분 한도 확인
[저장 ②] 통계 탭 비트 불러오기: 지금 그대로(저장 묶음 하나 · 가장 새 13달)
[표] stats_inj_weeks 열쇠 (hospital_id, month) → (hospital_id, month, grp)   ← SQL 하나(사용자가 붙여 넣음)
[보기] 저장본 카드 ─ readInjWeeks(모든 묶음 줄) + readInjGroupChoice(처음 묶음) + 처방 묶음
   '치료 묶음' 칸 = 처방 든 묶음 · 고르면 rows.filter(grp === 열쇠) → savedAsk → 바로 다시 그림(서버 쓰기 없음)
```
서버로 더 가는 것은 같은 모양의 장(원장님 이름·합계 숫자 + 칸마다 `once` 수)이 묶음 수만큼 더 많아지는 것뿐이다. 환자 번호·날짜는 Worker 밖으로 나가지 않는다.

## 공유 약속 (Phase 1 작업이 같이 쓰는 이름 — 글자 그대로)
각 작업은 아래 모양을 믿고 짠다. 자기 파일이 아닌 아래 파일은 그 작업 폴더에서 **글자 그대로 같은** 임시 뼈대를 만들어 컴파일·시험해도 되지만 커밋하지 않는다(커밋 전 `git status`에 자기 Files만 남긴다). 합치면 주인 작업의 것이 들어간다.

### `src/types/injWeek.ts` (TASK-2)
```ts
/**
 * 한 칸(주차·원장님 합·병원 합). once = 1회 신환 — 신환 치료(freshInj) 가운데 그날 다음 날부터 그 달 안 불러온 날까지
 * 그 묶음을 다시 받지 않은 환자·날 수(treat-week AC-1903.1). 1회 신환을 세기 전 옛 저장본에는 없다
 */
export type InjCell = { days: number; fresh: number; freshInj: number; again: number; againInj: number; amount: number; once?: number }

// InjWeekPick 형은 지운다(카드 고르기는 보기만 바꾸고 서버에 쓰지 않는다 — treat-week REQ-1907)
/** 저장본 카드 입력. chosen = 처음 보일 묶음 id(관리자가 전에 고른 묶음, auto_upload_plans.inj_group). 없으면 null과 같다 */
export type InjWeekSavedView = {
  who: 'admin' | 'clinic'
  state: { kind: 'ready'; rows: InjWeekSaved[] } | { kind: 'failed'; code: ErrorCode }
  chosen?: string | null
}
```
다른 형(`InjWeekSaved`·`InjGroup`·`InjWeekMark`·`InjWeekSaveRow` …)은 그대로다.

### `src/components/stats/report/injWeekSaved.ts` (TASK-5) 더함
```ts
/** 저장 묶음 밖 처방 든 묶음의 { key: groupKey(codes, 묶음), name } — 목록 차례, 열쇠가 같은 묶음은 처음 것만, 저장 묶음 열쇠는 뺌. 저장 묶음이 없으면 [] */
export function otherInjGroups(groups: readonly StatsRxGroup[], chosen: string | null): InjGroup[]
```
`savedAsk(rows)`는 그대로다 — **부르는 쪽이 한 묶음(grp)의 줄만 넘긴다**(주석만 고침).

### `src/lib/autoUpload/plan.ts` · `src/components/autoUpload/runUpload.ts` (TASK-8, 다른 작업은 쓰지 않음)
```ts
// plan.ts
/** 주차별 치료 현황 할 일의 묶음 하나: 열쇠와 다시 셀 달(M 가운데 오래된 차례) */
export type InjJob = { key: string; months: string[] }
// UploadTask의 inj-week: { kind: 'inj-week'; months: string[]; read: DateRange; jobs: InjJob[] }
// PlanInput.inj?: { key: string; others?: readonly string[]; marks: readonly InjWeekMark[] } | null
// runUpload.ts
export type UploadGroups = { rx: readonly RxGroupDef[]; sunap: StatsSunapGroups | null; inj: InjGroup | null; injOthers?: readonly InjGroup[]; picks?: PickSet | null }
```

### `src/components/stats/useInjGroupPick.ts` (TASK-7, 다른 작업은 쓰지 않음)
```ts
/** 'off' = 꺼짐, 'reading' = 고른 묶음을 읽는 중, { chosen } = 읽음(실패면 null). scope가 바뀌면 다시 읽는다 */
export function useInjGroupPick(enabled: boolean, scope: string): { chosen: string | null } | 'reading' | 'off'
```
`InjWeekSection` prop은 바뀌지 않는다(`saved?: InjWeekSavedView` 안의 `chosen`으로 받는다). `injPaper(page, ctx)` 모양도 그대로다(돌려주는 `InjPaperView`에 칸이 더해질 뿐).

## 1. DB `supabase/migrations/20261204100000_stats_inj_weeks_grp.sql` (TASK-1)
머리 주석: 무엇·왜(treat-week REQ-1902, ADR-064 — 묶음마다 저장, 사용자 2026-12-04 "내가 원하는 치료를 그렇게 볼수있게") · 실행(SQL Editor, 사용자 OK 뒤에만) · 먼저(20261203100000_stats_inj_weeks.sql과 그 앞 모두) · 두 번 붙여도 그대로(열쇠는 다를 때만 바꾸고, 함수는 같은 글로 바꿔 쓰고, 권한은 거두고 다시 줌, 있던 줄·저장 시각 그대로) · 관문(이 파일과 사이트 올리기를 붙여서 한다 — 사이에는 옛 사이트의 `onConflict 'hospital_id,month'` 또는 새 사이트의 `'hospital_id,month,grp'`가 42P10으로 조용히 실패해 저장만 하루 늦고, 읽기·다른 기능은 그대로) · 환자 자료 없음(칸 그대로).
```sql
-- ① 열쇠: (hospital_id, month) → (hospital_id, month, grp). 이미 그 모양이면 그대로(두 번 붙여도 다시 만들지 않음)
do $$
begin
  if (select array_agg(a.attname::text order by k.ord)
        from pg_constraint c
        cross join lateral unnest(c.conkey) with ordinality as k(attnum, ord)
        join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum
       where c.conrelid = 'public.stats_inj_weeks'::regclass and c.contype = 'p')
     is distinct from array['hospital_id', 'month', 'grp'] then
    alter table public.stats_inj_weeks drop constraint if exists stats_inj_weeks_pkey;
    alter table public.stats_inj_weeks add constraint stats_inj_weeks_pkey primary key (hospital_id, month, grp);
  end if;
end;
$$;

-- ② 권한 다시 확인(지금과 같은 글): RLS 켬 · 다 거둠 · 읽기와 네 칸 넣기·고치기만
alter table public.stats_inj_weeks enable row level security;
revoke all on table public.stats_inj_weeks from public, anon, authenticated;
grant select on table public.stats_inj_weeks to authenticated;
grant insert (month, grp, loaded_to, page), update (month, grp, loaded_to, page) on table public.stats_inj_weeks to authenticated;

-- ③ 데스크 표시: 달 차례, 같은 달은 grp 차례(검사·답 모양은 지금 그대로)
create or replace function public.desk_inj_week_marks(p_from date, p_to date)
returns table (month text, grp text, loaded_to date)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_hospital uuid := public.my_desk_hospital_id();
begin
  if v_hospital is null or public.admin_view_hospital_id() is not null then
    raise exception 'desk upload not allowed' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from + 1 > 3700 then
    raise exception 'bad range' using errcode = '22023';
  end if;
  return query
    select w.month, w.grp, w.loaded_to
      from public.stats_inj_weeks w
     where w.hospital_id = v_hospital and w.month between to_char(p_from, 'YYYY-MM') and to_char(p_to, 'YYYY-MM')
     order by w.month, w.grp;
end;
$$;

-- ④ 데스크 넣기·고치기: 같은 (달, grp)만 고친다(검사 차례는 지금 그대로)
create or replace function public.desk_upsert_inj_weeks(p_rows jsonb)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_hospital uuid := public.my_desk_hospital_id();
begin
  if v_hospital is null or public.admin_view_hospital_id() is not null then
    raise exception 'desk upload not allowed' using errcode = '42501';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'bad rows' using errcode = '22023';
  end if;
  insert into public.stats_inj_weeks (hospital_id, month, grp, loaded_to, page)
    select v_hospital, r.month, r.grp, r.loaded_to, r.page
      from jsonb_to_recordset(p_rows) as r(month text, grp text, loaded_to date, page jsonb)
  on conflict (hospital_id, month, grp) do update set
    loaded_to = excluded.loaded_to, page = excluded.page;
end;
$$;

revoke all on function public.desk_inj_week_marks(date, date) from public, anon, authenticated;
revoke all on function public.desk_upsert_inj_weeks(jsonb) from public, anon, authenticated;
grant execute on function public.desk_inj_week_marks(date, date) to authenticated;
grant execute on function public.desk_upsert_inj_weeks(jsonb) to authenticated;
```
- 칸 검사(64KB 한도 포함)·정책 다섯·채움 차례 트리거(`new.grp = old.grp` 조건은 이제 늘 참 — 그대로 둔다)·`my_hospital_id()`는 건드리지 않는다.
- 시험 `supabase/statsInjWeeksGrp.rls.test.ts`: `statsInjWeeks.rls.test.ts` 꼴(PGlite, 사슬 = 이 파일보다 앞 이름의 migration 전부 → 이 파일 → 이 파일, 역할·보기 열쇠 흉내). 넣기 **전에** 옛 열쇠로 줄 몇 개를 넣고 넣은 뒤 그대로인지 본다. 열쇠 칸(`pg_constraint`), 두 grp 함께, 원장 upsert 새 conflict·옛 conflict 42P10, 트리거(덜 채운 줄), 데스크 함수 둘(차례·검사·다른 grp 그대로), 65,537바이트 몸 거절, 권한·정책·함수 권한 모양, 두 번 붙임 모양 같음.
- 옛 시험 `statsInjWeeks.rls.test.ts`·`autoUploadInjGroup.rls.test.ts`는 사슬이 자기 파일 앞까지라 바뀌지 않는다.

## 2. Worker 셈 (TASK-2, `lib/analytics/injWeek.ts`)
- `Tally`에 `once` 더함, `cellOf`는 늘 `once`를 싣는다(병원 합 = 원장님 합의 합).
- `seen`(그 달 안 불러온 날의 seenDays)을 만든 뒤, 환자마다 그 묶음을 받은 날 목록 `injDays: Map<p, string[]>`(groups[0] === true인 날)을 만든다. 신환 치료 환자·날 (p, d)는 `injDays.get(p)`에 d보다 늦은 날이 없으면 1회 신환이고 `cellsOf(doc, d)`의 두 칸(그 달·그 주)에 `once++`.
- 집계 중 표시는 장에 따로 두지 않는다 — 종이가 `month.to < month.last`로 단다. `jobs.ts`는 바꾸지 않는다(같은 `injWeekMonth`가 그 달·앞 달을 센다).
- 환자 자료 구역 규칙 그대로(네트워크·저장소·React 없음). 결과에는 수만 있다.

## 3. 저장본 검사 (TASK-3, `lib/payload/validate.ts`)
- `injCellOf`만: `exactly(value, INJ_CELL_KEYS, ['once'])`, `once`가 있으면 `isCount(once) && once <= freshInj`가 아니면 null, 결과 칸에는 있을 때만 `once`를 넣는다. 파일의 다른 곳(날 payload 등 — rx-once-doctor가 고침)은 건드리지 않는다. 새 시험은 새 파일 `validate.injOnce.test.ts`.

## 4. 종이 (TASK-4, `injWeekText.ts` · `InjWeekPaper.tsx`)
- 글자 바꿈은 REQ-1901 표 그대로. `ROOM_COLUMNS` 상수 → `roomColumns(partial)`(열넷). `FOOT2` 상수 → 묶음 이름을 받는 함수.
- 셈: `onceRate = (c) => (c.once === undefined ? null : rate(c.once, c.freshInj))`. `pct(null)` = `–`, `pp(null, …)` = `–`라 옛 장은 저절로 `–`다. 1회 신환 수 칸은 `c.once === undefined ? '–' : formatCount(c.once)`.
- 요약 칸 셋째(AC-1904.1): 집계 중이면 `{ label: '병원 1회 신환율 (집계 중)', value, delta: { text: '– (이번 달은 말일 뒤에 굳어요)', dir: null } }`, 아니면 `pp(now, before, false)`.
- 표 주차 줄 새 칸: `{ text: 수 }`, `rateTd(onceRate(cell), cell.freshInj < INJ_THIN || partial)`. 총합 줄: `{ text: 수 }`, `{ text: pct(onceRate(t)) }`.
- 총평 병원 줄(AC-1904.3): `[ \`병원: 신환치료율 ${pct} \`, pp(신환), \` · 1회 신환율 ${pct(once)}${partial ? '(집계 중)' : ' '}\`, ...(partial ? [] : [pp(once, 앞 달 once)]), \` · 재진치료율 ${pct} \`, … ]`.
- 2장 새 형:
```ts
/** 2장 1회 신환 환자 한 줄: 쌓은 막대 둘(1회 · 다시 받음, 폭 0~1, 8% 이상인 칸만 글) · 큰 1회 신환율 · 명수 줄 */
export type InjOnceRow = {
  name: string
  color: number
  parts: { kind: 'once' | 'again'; width: number; label: string | null }[]
  big: string
  bigLabel: string
  note: string
}
// InjComparePaper에 더함(fate 다음): once: { title: string; sub: string; rows: InjOnceRow[]; empty: string | null; note: string }
```
  줄 = `m.doctors` 차례(원장님 합 칸), 폭 = 수 ÷ 신환 치료(0이면 0), 글 % = `sharePct`, 큰 글 = `pct(onceRate(t))`, 병원 = `pct(onceRate(m.total))`. `m.total.once === undefined`이면 rows `[]`·empty = 옛 저장본 글, `m.doctors.length === 0`이면 empty = `이달 신환이 없어요.`.
- `InjWeekPaper.tsx`: 요약 격자 `grid-cols-6` → `grid-cols-7`. 새 `Once` 칸은 `Fate`와 같은 줄 모양(`grid-cols-[110px_1fr_96px]`, `Who`, 큰 글, 명수 줄), 1회 조각 = `DOT[color]` + 흰 글, 다시 받음 조각 = 새 글자 그대로 목록 `SOFT = ['bg-cat-1/28', … 'bg-cat-5/28']` + `text-st-ink-2`(시안 `color-mix(… 28%, white)`과 같은 색 — 종이 바탕이 흰색). `InjComparePaper`에서 `Fate` 다음·`Fee` 앞.

- (검토 보탬) 저장본 검사(TASK-3): `once`는 한 장 안의 모든 칸(주차 칸·원장님 합·병원 합)에 **다 있거나 다 없어야** 한다. 섞이면 그 장을 거절한다(막대 폭이 NaN이 되지 않게). 종이 글은 `m.total.once === undefined`면 1회 칸을 모두 '–'로 그린다.

## 5. 저장소·묶음 목록 (TASK-5)
- `lib/storage/injWeeks.ts`: 원장 upsert `onConflict: 'hospital_id,month,grp'`. `readInjWeeks`는 `.order('month').order('grp')`(쪽 나눠 읽기가 같은 달 여러 줄에서 흔들리지 않게). `readInjWeekMarks` 원장 길도 `.order('grp')`를 더한다. 주석의 '13줄'·'달 줄' 글을 묶음 수에 맞게 고친다.
- `injWeekSaved.ts`: `otherInjGroups` 더함(공유 약속). `injGroupChoice`·`saveInjGroup`·`defaultInjGroup`·`collectInjPages`·`saveRowsOf`·`TAB_SAVE_MONTHS`는 그대로.

## 6. 카드 (TASK-6, `InjWeekSection.tsx`)
- 글: `TITLE`·`LEAD`·`EMPTY_TITLE`·`NO_GROUP_TEXT`·label `치료 묶음`(REQ-1901). 새 글: `UNSAVED_TITLE(name)` = `'${name}' 묶음은 아직 저장되지 않았어요`, `UNSAVED_TEXT: Record<Who, string>`(AC-1907.3), `SAVED_NO_GROUP_TEXT`(AC-1907.5). 지움: `SAVED_GROUP`·`PICK_TITLE`·`pendingText`·`PICK_FAILED*`·`PENDING`·`PICK_FAIL`·`SAVED_KEY`, `pick`·`choosing`·`pickFailed` 상태.
- 묶음: `choices = groups.filter(codes.length > 0)`(지금과 같음). 처음 묶음 = 비트 불러옴은 지금 `defaultInjGroup` 길, 저장본은 `injGroupChoice(choices, saved.chosen ?? null)`. `chosen = choices.find(rowKey === picked) ?? 처음 묶음`, `key = chosen ? groupKey(chosen.codes, chosen) : null` — 저장본도 이 열쇠를 묻기 열쇠로 쓴다.
- 저장본: `groupRows = rows.filter((row) => row.grp === key)`(memo), `fromSaved = savedAsk(groupRows)`, `version` = groupRows의 `달@저장 시각`. `pickedRow`·`ctxOf`·안내 한 줄의 달 목록은 **groupRows에서만** 찾는다(같은 달에 다른 묶음 줄이 있다).
- 묶음을 바꾸면(저장본): 고른 달이 groupRows 달에 없으면 고른 달을 null로 두어 달 목록 없이 묻는다(savedAsk 기본 달, AC-1907.2). 비트 불러옴은 지금처럼 달 그대로.
- 그리는 차례(저장본): 읽기 실패 → 오류 카드(지금) · 줄 0 → 저장 없음(관리자만 칸 하나 고르기 줄, AC-1907.4) · choices 0 → AC-1907.5 · groupRows 0 → AC-1907.3 · 그 밖 → 지금 고르기 줄 + 종이(칸만 누를 수 있게).
- `InjWeekSection.test.tsx`의 inj-save AC-8205.3(누를 수 없는 묶음 칸·`저장할 때 쓴 묶음이에요`)·inj-group AC-8304.1~8304.4(`pick`·'다음 저장부터'·실패 줄) 시험은 이 명세 AC로 바꾼다(지우거나 고쳐 씀). 저장본 시험 자료는 줄마다 grp가 있고, 묶음 목록(`groups` prop)에 그 grp와 같은 열쇠의 묶음을 넣는다.

## 7. 통계 화면 (TASK-7)
- `useInjGroupPick(enabled, scope)`: 공유 약속. 지금 파일을 고쳐 쓴다(choose·`saveInjGroupChoice`·`hospitalId`·`groups` 인자 없앰). 차례 번호로 늦은 답을 버리는 지금 꼴 그대로.
- StatsScreen: `const injPick = useInjGroupPick(savedInj !== null, viewing?.hospitalId ?? '')`. 카드 입력(저장본 길): `injPick === 'off' || injPick === 'reading' || groupsReading`이면 undefined, 아니면 `saved: { who: injWho, state: savedInj, chosen: injPick.chosen }`(관리자·그 병원 같음). `saveTabInjWeeks`는 바꾸지 않는다(AC-1908.3은 시험만 더함).
- 시험: `StatsScreen.test.tsx`의 `INJ` 상수는 TASK-7에서 그대로 두고 합친 뒤 TASK-10이 `'주차별 치료 현황'`으로 바꾼다. 저장본 카드 시험의 고른 묶음 읽기 흉내. `viewMode.test.tsx`의 `toEqual(saved)`에서 `pick` → `chosen`(그 병원 길도 `chosen: null`), AC-8304.5 시험은 AC-1908.2로 고쳐 씀. `useInjGroupPick.test.ts`는 새 모양으로 고쳐 씀.

## 8. 저절로 올리기 (TASK-8)
- `plan.ts` `injTask(inj, yesterday)`: M(지금과 같음) · 열쇠 목록 `unique([inj.key, ...(inj.others ?? [])])` · 표시 Map 열쇠 `${month}|${grp}` · 할 달 = 표시가 없거나 `compareYmd(loadedTo, earlier(말일, 어제)) < 0` · jobs가 비면 null. 놓는 자리·firstToday 조건은 그대로.
- `runUpload.ts`: `uploadGroupsOf`가 `injOthers: otherInjGroups(rows, injChosen)`를 더함. `readAll`: `inj = groups?.inj && injMarks !== null ? { key: groups.inj.key, others: (groups.injOthers ?? []).map((g) => g.key), marks: injMarks } : null`. inj-week 실행:
```ts
const named = [groups.inj!, ...(groups.injOthers ?? [])]
// 읽기·Worker 남김은 지금 그대로 한 번
for (const job of task.jobs) {
  if (halted || deps.now() - startedAt >= RUN_MS) break
  const group = named.find((g) => g.key === job.key)
  if (group === undefined) continue
  const pages = await collectInjPages((request) => guard(requestInjWeek(worker, request)), job.key, { months: job.months })
  if (pages.length > 0) await access.saveInjWeeks(saveRowsOf(pages, group))
}
```
- `AutoUpload.tsx`는 바꾸지 않는다(고른 묶음 읽기 실패면 지금처럼 `inj: null` → inj-week 할 일 없음). `runUpload.snapshot.test.ts`는 `injOthers`가 없는 묶음을 쓰므로 그대로다.
- 시험: `plan.test.ts`의 inj-week 할 일 기대값(`INJ_TASK` 등)에 `jobs`, `runUpload.test.ts`의 `uploadGroupsOf` 정확 비교에 `injOthers`, inj-week 실행 시험의 묻기·저장 모양. `AutoUpload.test.tsx`는 깨지는 것만 고친다(묶음 하나면 jobs 하나라 지금 기대와 같다).

## 9. 문서 (TASK-9)
- `docs/ADR.md`: ADR-064 새로(맥락·결정·이유·대안·트레이드오프), ADR-059 끝 `**바뀜(ADR-064)**: 장은 묶음마다 — 열쇠 (hospital_id, month, grp), 저절로 올리기가 처방 든 묶음마다 최근 3달(ADR-059 대안의 '묶음 전부 저장'을 이제 고름), 칸에 1회 신환 수`, ADR-060 끝 `**바뀜(ADR-064)**: 고른 묶음은 저장본 카드의 처음 묶음·저절로 올리기 맨 앞·통계 탭 13달 묶음이다. 카드 고르기는 보기만 바꾸고 고른 묶음을 바꾸지 않는다(화면에서 바꾸는 곳 없음)`.
- `docs/UI_GUIDE.md` 575줄의 `'주차별 주사치료 현황' 종이` → `'주차별 치료 현황' 종이`.

## 결정과 트레이드오프
- **저장 양**: 저절로 올리기 = 처방이 든 묶음 수 × 최근 3달(첫날 한 번에 다 하고, 그 뒤로는 날마다 이번 달 줄만 묶음마다 다시 — (달, 묶음) 표시로 할 달만 묻는다). 통계 탭 = 지금처럼 저장 묶음 하나 × 13달. 통계 탭까지 묶음마다 세면 불러오기 뒤 화면 Worker가 묻기 수십 번(묶음 × 달)으로 바빠져 사용자가 기간을 바꿀 때 늦어진다. 그래서 다른 묶음의 13달 기록은 없다(최근 3달 + 쌓이는 달) — 저장본 카드는 그 묶음이 저장된 달만 고른다.
- 줄 수: 묶음 10개면 하루 첫 열기 묶음 10번 저장(달마다 3~5KB 장), 읽기는 모든 줄(묶음 × 쌓인 달). 1년이면 묶음 10개 × 12달 ≈ 130줄 · 수백 KB — 저장본 카드를 열 때 한 번 읽는다.
- 카드 고르기는 보기만: 이제 모든 묶음이 저장되므로 고른 묶음(관리자 설정)은 '처음 보일 묶음'과 저장 차례 맨 앞일 뿐이다. 고를 때마다 서버에 쓰면 관리자가 둘러보기만 해도 그 병원 설정이 바뀌고 실패 줄이 다시 필요하다. 시안(관리자 '고르는 즉시 그 묶음 종이')과 맞다.
- 표 열쇠를 바꾼다(새 표가 아님): 옛 줄이 그대로 그 grp 줄이 되고, 정책·트리거·데스크 함수 꼴을 그대로 쓴다. 트리거의 '묶음이 다르면 늘 덮음' 길은 이제 오지 않는다.
- 1회 신환은 Worker가 장을 셀 때 같이 센다(환자 자료 구역 안). 서버에는 칸마다 수 하나(`once`)만 더 간다. 옛 장은 칸이 없어 `–`.
- 묶음 처방을 고치면 열쇠가 바뀌어 그 묶음은 다음 저장까지 '아직 저장되지 않았어요'이고, 옛 열쇠 줄은 남지만 보이지 않는다(정리는 범위 밖).

## 위험 / 미해결 질문
- 관문: SQL과 사이트 올리기 사이에는 저장만 조용히 실패한다(옛·새 conflict 열쇠가 없음 → 42P10). 읽기와 다른 기능은 그대로이고 표시가 그대로라 다음 날 다시 한다. 붙여 넣은 직후 바로 올린다.
- 저절로 올리기 시간: 배포 뒤 첫 열기에 묶음 × 3달을 묻는다(묶음 10개면 30번). Worker 안 계산이라 수 초~수십 초로 보지만, 5분 한도를 넘으면 남은 묶음은 다음 날이고 그 뒤 통째 저장 일(snap-day·snap-month)도 그날은 빠진다. 사진·검사 때 이 PC 비트로 걸린 시간을 재어 알린다.
- 1장 표가 열넷 칸이 되어 A4 가로 폭(1120px)에서 좁다 — 화면 사진으로 넘침을 본다(넘치면 칸 안쪽 여백만 줄임).
- 읽는 줄 수가 묶음 × 달로 쌓인다(지우기 없음). 수백 줄을 넘으면 달 범위 읽기로 바꿀 것을 다음에 본다.
- ADR 번호: rx-once-doctor가 같은 때 ADR을 더하면 번호가 겹칠 수 있다 — 나중에 합치는 쪽이 번호를 올린다.
- 공유 파일: `plan.ts`·`runUpload.ts`·`StatsScreen.tsx`·`validate.ts`는 rx-once-doctor도 고친다. 이 명세는 inj 길·inj 검사만 작게 고치고 새 시험은 새 파일(`validate.injOnce.test.ts`)에 둔다.

## 12. 검토 고침 — 처방 묶음 읽기 실패 (TASK-11, AC-1907.7 · AC-1908.4)
- 최종 검토: 저장본 길은 처방 묶음이 `'reading'`일 때만 기다려, `'read-failed'`면 `groups`가 비어 `chosen` 없음 → '처방 묶음이 없어요' 상자(거짓, 저장본을 가림)가 된다.
- `src/types/injWeek.ts` `InjWeekSavedView`에 `retry?: () => void`를 더한다(카드 입력 전용, 저장하지 않는 값).
- `StatsScreen.tsx` `injCard`: 저장본·고른 묶음을 읽었고 `groups.state === 'read-failed'`면 `saved = { who, state: { kind: 'failed', code: 'E-STATS-GROUP-READ-FAILED' }, chosen: injPick.chosen, retry: groups.reread }`. `'reading'`이면 지금처럼 카드 없음. 저장본 읽기 자체가 실패했으면(`savedInj.kind === 'failed'`) 그 오류가 이긴다 — 지금처럼 그 코드의 오류 카드, `retry` 없음(AC-8205.7).
- `InjWeekSection.tsx` 저장본 읽기 실패 칸(AC-8205.7): `saved.retry`가 있으면 오류 카드 아래 `<button type="button" className={ds.button.secondarySmall}>다시 읽기</button>`(누르면 `saved.retry()`). 없으면 지금 그대로.
- 오류 문구는 `E-STATS-GROUP-READ-FAILED` 그대로('[다시 읽기]를 눌러 주세요' — 이제 같은 카드에 단추가 있다).

