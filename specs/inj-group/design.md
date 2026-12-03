# 설계: 주사치료 현황 저장 묶음 병원마다 고르기 (inj-group)

## 흐름
```
[고르기] 관리자 보는 의원 [보고] 탭 ─ StatsScreen useInjGroupPick ─ readInjGroupChoice ─ rpc auto_upload_inj_group() ─┐
         InjWeekSection(saved.pick) ─ 칸 바꿈 ─ pick.choose(id) ─ saveInjGroupChoice ─ rpc set_auto_upload_inj_group ─▶ auto_upload_plans.inj_group
                                                                                                                         │
[저장 ①] 통계 탭 saveTabInjWeeks ─ readInjGroupChoice ─ saveInjGroup(groups.groups, chosen) ─▶ 지금 모으기(inj-save)    ◀┤
[저장 ②] 저절로 올리기 readGroups ─ readInjGroupChoice(원장·데스크 같음) ─ uploadGroupsOf(rows, settings, chosen).inj ◀──┘
         └ 할 일 짜기(uploadPlan)는 그대로: 표시 grp ≠ 새 열쇠 → inj-week 할 일 → 트리거가 grp 다른 줄을 늘 덮음
```
서버로 더 가는 것은 묶음 id 하나(`stats_rx_groups.id`)뿐이다. 환자 자료·장 계산은 inj-save 그대로다.

## 공유 약속 (Phase 1 네 작업이 같이 쓰는 이름 — 글자 그대로)
TASK-2가 아래 파일을 만들거나 고친다. TASK-1·3·4는 이 모양을 믿고 짠다. 그 작업 폴더에서 아래와 **글자 그대로 같은** 임시 뼈대를 만들어 컴파일·시험해도 되지만 커밋하지 않는다(합칠 때 TASK-2 것이 들어간다).

### `src/types/injWeek.ts` 바꿈·더함
```ts
import type { StatsRxGroup } from './rxGroups'

/** 읽은 저장본 한 달. grp = 그 줄의 묶음 열쇠(inj-group AC-8302.4로 더함) */
export type InjWeekSaved = { month: string; grp: string; group: string; savedAt: string; page: InjWeekPage }
/** 관리자 보는 의원 카드의 저장 묶음 고르기(inj-group REQ-8304). 그 병원 화면에는 없다 */
export type InjWeekPick = {
  groups: readonly StatsRxGroup[] // 보는 의원 처방 묶음(useStatsRxGroups.groups 그대로 — 카드가 id 있고 처방 든 것만 고른다)
  chosen: string | null // 고른 묶음 id(auto_upload_plans.inj_group), 없으면 null
  choose(id: string): Promise<boolean> // 성공 true · 실패 false(던지지 않음)
}
/** 저장본 카드 입력. pick은 who === 'admin'일 때만 */
export type InjWeekSavedView = {
  who: 'admin' | 'clinic'
  state: { kind: 'ready'; rows: InjWeekSaved[] } | { kind: 'failed'; code: ErrorCode }
  pick?: InjWeekPick
}
```

### `src/types/errors.ts` · `src/lib/errors.ts` 더함
```ts
// ErrorCode에 'E-INJ-GROUP-SAVE-FAILED'
'E-INJ-GROUP-SAVE-FAILED': { what: '저장할 주사 묶음을 바꾸지 못했어요', fix: '인터넷 연결을 확인하고 다시 골라 주세요' },
```

### `src/lib/storage/injGroup.ts` (새 파일)
```ts
import type { SupabaseClient } from '@supabase/supabase-js'

type Client = Pick<SupabaseClient, 'rpc'>
/** rpc('auto_upload_inj_group'): 읽을 병원(보는 의원 → 내 병원 → 데스크 병원)의 고른 묶음 id(소문자 uuid) 또는 null. 실패 StorageError('E-STATS-READ-FAILED') */
export async function readInjGroupChoice(deps?: { client?: Client }): Promise<string | null>
/** rpc('set_auto_upload_inj_group', { p_hospital_id, p_group_id }) — 관리자만. 실패 StorageError('E-INJ-GROUP-SAVE-FAILED') */
export async function saveInjGroupChoice(hospitalId: string, groupId: string | null, deps?: { client?: Client }): Promise<void>
```
`StorageError`는 `@/lib/storage/stats`의 것이고 그 파일의 번호 목록에 `'E-INJ-GROUP-SAVE-FAILED'`를 더한다.

### `src/components/stats/report/injWeekSaved.ts` 더함 (지금 내보내기는 그대로)
```ts
/** 저장 묶음 줄: 처방이 든 묶음 가운데 id === chosen, 없으면 기본 규칙(이름에 '주사' → 처방이 든 첫 묶음), 없으면 null */
export function injGroupChoice(groups: readonly StatsRxGroup[], chosen: string | null): StatsRxGroup | null
/** 저장 묶음의 { key: groupKey(codes, 묶음), name }, 없으면 null */
export function saveInjGroup(groups: readonly StatsRxGroup[], chosen: string | null): InjGroup | null
// defaultInjGroup(groups) = saveInjGroup(groups, null)로 바꿔 쓴다(밖 동작 같음)
```

### `src/lib/supabase/viewKey.ts`
`VIEW_READ_RPCS` 끝에 `'auto_upload_inj_group'`, `'set_auto_upload_inj_group'`을 더한다(차례: 지금 목록 뒤).

### TASK-4가 만드는 것(다른 작업은 쓰지 않음)
```ts
// src/components/stats/useInjGroupPick.ts
export function useInjGroupPick(enabled: boolean, hospitalId: string | null, groups: readonly StatsRxGroup[]): InjWeekPick | 'reading' | null
// src/components/autoUpload/runUpload.ts
export function uploadGroupsOf(rows: readonly StatsRxGroup[], settings: Pick<SunapSettings, 'blockGroup' | 'ptGroup'>, injChosen?: string | null): UploadGroups
```
`InjWeekSection` prop은 바뀌지 않는다(`saved?: InjWeekSavedView` 안의 `pick`으로 받는다).

## 1. DB `supabase/migrations/20261203200000_auto_upload_inj_group.sql` (TASK-1)
머리 주석: 무엇·왜(REQ-8301) · 실행(SQL Editor, 사용자 OK 뒤) · 먼저(20261105000100_stats_rx_groups.sql·20261118100000_desk_accounts.sql·20261124000000_admin_view.sql·20261124010000_admin_sync.sql) · 두 번 붙여도 그대로 · 관문(이 파일 먼저, 그다음 사이트 — 안 붙인 동안 읽기는 실패 → 기본 규칙, 고르기는 오류 줄) · 환자 자료 없음.
```sql
alter table public.auto_upload_plans
  add column if not exists inj_group uuid references public.stats_rx_groups (id) on delete set null;

-- 읽을 병원: 보는 의원 → 내 병원(원장) → 데스크 병원. 값은 묶음 id 하나뿐
create or replace function public.auto_upload_inj_group()
returns uuid language sql stable security definer set search_path = ''
as $$
  select p.inj_group from public.auto_upload_plans p
   where p.hospital_id = coalesce(public.admin_view_hospital_id(), public.my_hospital_id(), public.my_desk_hospital_id())
$$;

create or replace function public.set_auto_upload_inj_group(p_hospital_id uuid, p_group_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.admins a where a.user_id = (select auth.uid())) then
    raise exception 'not an admin' using errcode = '42501';
  end if;
  if p_hospital_id is null
     or not exists (select 1 from public.hospitals h where h.id = p_hospital_id and h.status = 'approved')
     or (p_group_id is not null and not exists (
           select 1 from public.stats_rx_groups g
            where g.id = p_group_id and g.hospital_id = p_hospital_id and cardinality(g.codes) > 0)) then
    raise exception 'inj group not allowed' using errcode = '22023';
  end if;
  insert into public.auto_upload_plans (hospital_id, inj_group) values (p_hospital_id, p_group_id)
  on conflict (hospital_id) do update set inj_group = excluded.inj_group, updated_at = now();
end;
$$;

revoke all on function public.auto_upload_inj_group() from public, anon, authenticated;
revoke all on function public.set_auto_upload_inj_group(uuid, uuid) from public, anon, authenticated;
grant execute on function public.auto_upload_inj_group() to authenticated;
grant execute on function public.set_auto_upload_inj_group(uuid, uuid) to authenticated;
```
- 지금 함수(`my_auto_upload_plan`·`desk_upload_plan`)의 답 모양을 바꾸지 않는다: `returns table`을 바꾸려면 지우고 다시 만들어야 해 권한이 풀리고, 옛 migration을 다시 붙이면 어긋난다. 작은 읽기 함수 하나를 더한다.
- 보는 중 정의자 쓰기를 DB가 막지 않는 것은 ADR-046 트레이드오프 그대로이고, 이 함수는 관리자 확인이 먼저라 의원·데스크는 못 쓴다.
- 시험 `supabase/autoUploadInjGroup.rls.test.ts`: adminSync.rls.test.ts·deskUpload.rls.test.ts·statsInjWeeks.rls.test.ts(사슬 = 이 파일보다 앞 migration 전부, PGlite, 역할·보기 열쇠 흉내, 두 번 붙임 모양 비교)를 본뜬다.

## 2. 공용 (TASK-2)
- `readInjGroupChoice`: `attempt`로 감싸 클라이언트 만들기 실패도 StorageError로(던지는 곳은 Promise 안). 답 `string`(uuid 모양) → 소문자, `null` → null, 그 밖 → 실패.
- `saveInjGroupChoice`: 인자 그대로 rpc. 답은 보지 않는다.
- `injGroupChoice`: `const choices = groups.filter((g) => g.codes.length > 0)` → `chosen !== null`이면 `choices.find((g) => g.id === chosen)` → 없으면 `choices.find(name.includes('주사')) ?? choices[0] ?? null`.
- `readInjWeeks`: 지금 읽는 grp를 `InjWeekSaved.grp`로 싣는다.
- `VIEW_READ_RPCS` 두 이름 더함 — `viewKey.test.ts`의 목록 시험을 같이 고친다.

## 3. 카드 (TASK-3, `InjWeekSection.tsx`)
- `saved.who === 'admin' && saved.pick !== undefined`일 때만 바뀐다. 옵션 = `pick.groups.filter((g) => g.id !== null && g.codes.length > 0)`, 값 묶음 = `injGroupChoice(옵션, 보이는 chosen)`. 보이는 chosen = 고르는 중이면 방금 고른 id, 아니면 `pick.chosen`.
- 칸: `<select value={값 묶음.id} title="고르면 다음 저장부터 그 묶음으로 세어요" disabled={고르는 중}>`(지금 label '주사 묶음' 그대로). 옵션이 없으면 지금 `묶음 없음` 잠긴 칸.
- 바꿈: `busy` 상태 → `await pick.choose(id)` → 참이면 끝(새 `pick.chosen`이 내려옴), 거짓이면 보이는 chosen을 되돌리고 `failed` 표시(다음 바꿈에서 지움).
- 안내 줄(AC-8304.3): 값 묶음이 null이면(옵션 없음) 없음. 아니면 저장본이 있을 때 `groupKey(값 묶음.codes, 값 묶음) !== 고른 달 저장본.grp`, 저장본이 없을 때 `pick.chosen !== null`. 글 `` `다음 저장부터 '${이름}' 묶음으로 세어요 · 그 병원 비트 PC가 웹앱을 처음 여는 날 저장돼요` `` · 모양 `basis-full text-caption text-accent-strong`(시안 `.pending`). 실패 줄은 같은 자리 `basis-full text-caption text-negative` + `role="status"`, 글 = `${what}. ${fix}. 오류 번호 E-INJ-GROUP-SAVE-FAILED`(`errorInfo`로).
- 저장 없음(관리자): 지금은 고르기 줄을 숨기는데, pick이 있으면 고르기 줄에 '주사 묶음' 칸(+안내·실패 줄)만 그리고 그 아래 저장 없음 상자.
- 그 병원·읽기 실패·비트를 불러온 탭: 지금 그대로.

## 4. 통계 화면 · 저절로 올리기 (TASK-4)
- `useInjGroupPick(enabled, hospitalId, groups)`: 꺼짐·hospitalId null → null. 켜질 때마다 `readInjGroupChoice()` 한 번(실패 → chosen null), 읽는 동안 `'reading'`. `choose(id)` = `saveInjGroupChoice(hospitalId, id)` → 성공이면 chosen = id 상태 → true, 실패 → false. 돌려주는 `{ groups, chosen, choose }`는 `useMemo`(choose는 `useCallback`)로 같은 값이면 같은 객체다(카드 입력 memo가 그릴 때마다 바뀌지 않게).
- StatsScreen: `const pick = useInjGroupPick(savedInj !== null && injWho === 'admin', viewing?.hospitalId ?? null, groups.groups)`. 카드 입력(injCard): 저장본 길에서 관리자이면 `pick === 'reading' || groups.state === 'reading'` 동안 undefined(카드 없음), 다 되면 `saved: { who, state, pick }`. 그 병원은 지금 그대로(pick 없음).
- `saveTabInjWeeks`: 맨 앞 `const chosen = await readInjGroupChoice()`(실패하면 던져 지금 `.catch(() => undefined)`가 조용히 버림 = 이번 저장 없음) → `saveInjGroup(groups.groups, chosen)`(지금 `defaultInjGroup` 자리). 나머지 그대로.
- 저절로 올리기: `AutoUpload.tsx` readGroups = `Promise.all([listStatsRxGroups(), loadSunapSettings(supabaseBrowser()), readInjGroupChoice().then((id) => ({ ok: true as const, id }), () => ({ ok: false as const }))])` → `const g = uploadGroupsOf(rows, settings, pick.ok ? pick.id : null)`, 읽기 실패면 `{ ...g, inj: null }`(이번 열기 inj-week 할 일 없음). `runUpload.ts` `uploadGroupsOf`의 셋째 인자(기본 null) → `inj: saveInjGroup(rows, injChosen ?? null)`. `plan.ts`·session은 바꾸지 않는다.

## 결정과 트레이드오프
- 고른 것을 `auto_upload_plans`에 둔다: 관리자가 병원마다 정하는 저절로 올리기 설정 표(months와 같은 자리, 정의자 함수로만)라 새 표·정책이 필요 없다. id로 둬서 그 병원이 묶음 처방을 고쳐도 고른 것이 남고, 지우면 FK가 null로 돌린다(같은 효과면 DB 제약).
- 읽기 함수 하나로 원장·데스크·관리자 보는 중을 모두 받는다 — 데스크도 묶음 줄은 이미 읽으니 id 하나를 줘도 값(매출·통계)은 열리지 않는다.
- 안내 줄은 열쇠로 견준다(이름이 아님): 묶음 처방을 고친 경우도 저절로 올리기 할 일(grp ≠ 열쇠)과 같은 때에 보인다.
- 고른 즉시 다시 세지 않는다: 계산은 그 병원 PC Worker에서만 한다(ADR-020). 다음 열기에 최근 3달이 바뀌고, 그보다 옛 달은 그 병원 통계 탭 불러오기 때 바뀐다.

## 위험 / 미해결 질문
- 관문: SQL을 먼저 붙인다. 안 붙인 동안 — 읽기 rpc 실패 → 주사치료 현황 저장이 멈춘다(통계 탭 저장 없음 · 저절로 올리기 inj-week 할 일 없음, 다른 일은 그대로), 관리자 고르기 → 실패 줄. 붙인 뒤 잠깐의 읽기 실패도 그 한 번만 저장을 건너뛴다(고른 묶음 장을 기본 묶음으로 덮지 않음).
- 고른 달이 3달보다 옛 달이면 안내 줄이 다음 통계 탭 불러오기까지 남는다(글 '처음 여는 날'은 최근 3달 기준). 사진 보낼 때 알린다.
- 시험 영향: `viewKey.test.ts`(목록), `injWeekSaved.test.ts`·`InjWeekSection.test.tsx`·`StatsScreen.test.tsx`·`useSavedInjWeek.test.ts`(InjWeekSaved 시험 자료에 grp), `injWeeks.test.ts`(읽기 답에 grp), `runUpload.test.ts`·`AutoUpload.test.tsx`(셋째 인자·읽기 흉내), `viewMode.test.tsx`(보는 중 고른 묶음 읽기 흉내), `errors.test.ts`.
