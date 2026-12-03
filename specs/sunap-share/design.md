# 설계: 수납일지 고친 칸을 다른 비트 PC에서도 보기 · [저장] 단추 (sunap-share)

## 1. 흐름
```
[이 PC] 칸 고침 → SunapScreen → sunap.worker edit → store.save(그날 edits + unsent) → ledger + outbox(보낼 칸)
          useSunapShare: outbox ─(1초 안)→ lib/storage/sunapShare saveSunapCells ─→ Supabase sunap_edits(칸마다 한 줄, 나중 값이 이김)
                         되면 → Worker share-done → unsent에서 뺌(store.save)
[다른 PC] 그날 열기·[비트에서 다시 불러오기]·30초마다:
          useSunapShare: listSunapShare(sunap_edits + sunap_fixed) + loadSunapDay(sunap_days)
                         → onServerDay(마감 칩) + Worker merge → mergeShared → store.save → ledger(노란 칸) + merged(N) + outbox
[마감하기] sync(보내기 + 받기·합치기) → Worker close → saveSunapFixed(sunap_fixed) → closeSunapDay(sunap_days)
[마감 풀기] reopenSunapDay → Worker reopen (지금 그대로, sunap_fixed는 남김)
```
- 환자 이름·접수 시각·내원 구분·처방코드·비트 금액·예약 메모는 Worker 밖으로 나가지 않는다(장부 보기 `ledger`는 지금처럼 화면 안에서만 그린다). 서버로 가는 것은 차트번호 + 고친 칸 이름 + 고친 값, 그리고 마감 고정값(차트번호 → 예약 종류)·늦은 마감뿐이다.
- 울타리(ADR-020) 그대로: 보낼 칸 고르기·합치기 규칙은 `lib/sunap/share.ts`(환자 자료 구역), Worker는 그 규칙과 PC 저장만, Supabase 읽고 쓰기는 `components/sunap/useSunapShare.ts` → `lib/storage/sunapShare.ts`다. 마감 숫자(`closeSunapDay`)를 Worker `closed` 답으로 받아 화면이 올리는 지금 길과 같다.
- 도우미·확장·명령 표는 바뀌지 않는다: PC 저장 `sunap` 칸은 도우미가 객체인지만 본다(`WorkStore.RequireObject`). 새 열쇠 `unsent`는 Worker만 읽고 쓴다.

## 2. 시안과 다른 곳 · 시안에 없는 글(기본값)
- 시안 그대로: 날짜 줄 `… [설정] · 상태 글 · [저장] · [마감하기]`, 상태 글 셋, 알림 `저장했어요. 병원의 다른 비트 PC에서도 보여요.`, 자물쇠 줄, 실패 상자, 다른 PC 알림 줄(실패 상자 다음 · '예약 종류 모름' 줄 앞). 저장 중 [저장]은 `aria-busy`·`aria-disabled`.
- 실패 상자 모양은 지금 `Problem`(role=alert, 빨강 바탕, 앞 문장 빨강 진한 글자), 다른 PC 알림 줄은 지금 `Banner tone="info"`(예약 종류 모름 줄과 같은 꼴). 짧은 알림은 지금 `components/library/ShortNotice`(`useShortNotice`·`ShortNotice`, 2.6초)를 그대로 쓴다(고치지 않음).
- 기본값 1 — 상태 글이 없는 때: 서버에 그날 고친 칸 줄이 하나도 없고 이 화면이 보낸 적도 없으면(`idle`) 상태 글을 그리지 않는다. [저장]은 그대로 있다.
- 기본값 2 — `고친 칸 저장됨 · {HH:MM}`의 시각: 그날 고친 칸이 서버에 마지막으로 저장된 때(받기·보내기에서 본 DB `updated_at` 중 가장 늦은 때, 한국 시각 24시간). 그래서 다른 PC에서 열면 그 PC가 저장한 때가 보인다(시안 `?s=other`의 18:47).
- 기본값 3 — 비고가 개인정보 모양일 때 짧은 알림(시안에 없음): `비고에 전화번호·주민번호 같은 글자가 있어 그 비고는 이 PC에만 저장했어요.`(지출 칸의 `전화번호·주민번호 같은 글자가 있어 저장하지 않았어요.`와 같은 말투). 저절로 보낸 칸에 그런 비고가 있었을 때만 뜬다.
- 기본값 4 — 다른 PC 알림 줄은 그날을 불러온 뒤 첫 받기에서만 정한다(N = 이 PC 장부에 있는 줄에서 값이 새로 생기거나 바뀐 칸 수, 지운 칸은 세지 않음). 30초 받기는 조용히 합치고 줄을 바꾸지 않는다. 다음 불러오기 때 사라진다. 마감한 날에도 N이 있으면 보인다.
- 기본값 5 — 저절로 다시 보내기: 보내기가 실패하면 30초 받기 뒤 Worker가 다시 보내는 `outbox`로 저절로 다시 보낸다. 그동안 상태 글은 `서버에 저장 못 함`(깜빡이지 않게)이고, [저장]을 누를 때만 `저장 중…`이 된다.
- 기본값 6 — 창이 가려져 있으면(`document.visibilityState === 'hidden'`) 30초 받기를 건너뛰고, 다시 보이면 바로 한 번 받는다.
- 마감한 날: 상태 글·[저장]·실패 상자를 그리지 않는다(시안 '마감한 날은 지금처럼 고칠 수 없어 [저장]도 없음'). 보낼 칸이 남아 있으면 조용히 보낸다.
- 휴대폰 전용 모양은 만들지 않는다(날짜 줄은 지금처럼 줄바꿈).

## 3. 서버 표 (`supabase/migrations/20261203300000_sunap_share.sql`, 사용자가 SQL Editor에 붙여 넣음)
- 먼저 들어가 있어야 하는 것: `20261028000000_auth.sql`(hospitals) · `20261116000000_sunap.sql` · `20261118100000_desk_accounts.sql`(`my_desk_hospital_id()`·`my_clinic_hospital_id()`) · `20261124000000_admin_view.sql`(`admin_view_hospital_id()`). 함수 `my_hospital_id()` 등은 다시 만들지 않는다. 두 번 붙여 넣어도 그대로(표는 없을 때만, 함수는 바꿔 쓰고, 권한은 거두고 다시 주고, 정책은 지우고 다시 만든다).
- 파일 이름은 운영 갈래의 마지막 migration(`20261203200000_auto_upload_inj_group.sql`) 뒤 차례다.

```sql
-- 고친 칸 하나마다 한 줄. value null = 지운 칸(되돌림도 다른 PC에 퍼지게 줄을 남긴다)
create table if not exists public.sunap_edits (
  hospital_id uuid not null default public.my_clinic_hospital_id() references public.hospitals (id) on delete cascade,
  work_date date not null,
  chart text not null check (char_length(chart) between 1 and 20 and chart !~ '[[:cntrl:]]'),
  field text not null check (field in ('cash', 'card', 'transfer', 'unpaid', 'block', 'pt', 'rsv', 'note')),
  value jsonb check (
    value is null
    or (field in ('cash', 'card', 'transfer', 'unpaid') and jsonb_typeof(value) = 'number' and (value #>> '{}') ~ '^[0-9]{1,8}$')
    or (field in ('block', 'pt') and jsonb_typeof(value) = 'boolean')
    or (field = 'rsv' and jsonb_typeof(value) = 'string' and (value #>> '{}') ~ '^(none|inj|visit|etc|k[a-z0-9]{6})$')
    or (field = 'note' and jsonb_typeof(value) = 'string' and char_length(value #>> '{}') between 1 and 100)
  ),
  updated_at timestamptz not null default now(),
  primary key (hospital_id, work_date, chart, field)
);
-- 하루 한 줄: 처음 마감 때 굳힌 예약 종류(차트번호 → none·unknown·종류 id)와 늦은 마감. 마감을 풀어도 남는다
create table if not exists public.sunap_fixed (
  hospital_id uuid not null default public.my_clinic_hospital_id() references public.hospitals (id) on delete cascade,
  work_date date not null,
  late boolean not null default false,
  fixed jsonb not null default '{}'::jsonb check (jsonb_typeof(fixed) = 'object' and octet_length(fixed::text) <= 60000),
  updated_at timestamptz not null default now(),
  primary key (hospital_id, work_date)
);
```
- 금액 모양 `^[0-9]{1,8}$` = 0~99,999,999 정수(장부 `MAX_WON`과 같다, 1.5·1e3·글자는 거부). 예약 모양은 `lib/sunap/kinds.ts` `isHandKind`와 같다. `fixed` 항목 모양(종류 글자)은 DB가 아니라 앱(저장 함수·Worker)이 본다.
- 트리거 함수 둘(`set search_path = ''`, `public`·`anon`·`authenticated` 실행 권한 모두 거둠 — 트리거만 부른다):
  - `sunap_share_touch()`(invoker, 두 표 `before update` 줄마다): `new.updated_at := now()`. 넣을 때는 기본값 `now()`.
  - `sunap_share_prune()`(정의자 — 사용자에게 지우기 권한이 없다, 두 표 `after insert` 문장마다): `v_hospital := public.my_clinic_hospital_id()`, null이면 아무것도 안 함. `v_cutoff := ((now() at time zone 'Asia/Seoul')::date - 90)`. 두 표에서 `hospital_id = v_hospital and work_date < v_cutoff`인 줄이 있을 때만 지운다(`calendar_appts_prune`·`gcal_fixes_prune`과 같은 꼴, 지우는 줄은 부른 사람 병원 것뿐).
- 보관 90일 까닭: 장부는 오늘−62일까지만 연다(`LEDGER_DAYS`). 그보다 이른 날은 서버 숫자 화면이라 고친 칸을 읽지 않는다. 62일 + 한 달 여유로 90일(예약 탭 1년보다 짧게 — 필요한 만큼만 둔다). 예약 탭처럼 확장 기능·예약 작업 없이 넣을 때 지운다.
- 권한: 두 표 RLS 켬, `revoke all … from public, anon, authenticated` 뒤
  - `sunap_edits`: `select`, `insert (work_date, chart, field, value)`, `update (work_date, chart, field, value)`(upsert가 보낸 칸을 모두 SET에 쓴다 — `sunap_days`와 같은 까닭). 지우기 없음.
  - `sunap_fixed`: `select`, `insert (work_date, late, fixed)`, `update (work_date, late, fixed)`. 지우기 없음.
  - `hospital_id`·`updated_at`은 칸 권한이 없어 DB가 정한다.
- 정책(표마다, `(select …)`로 문장마다 한 번):
  - 원장 `"승인된 내 병원 수납 고친 칸만"` / `"승인된 내 병원 수납 고정값만"`: `for all to authenticated using/with check (hospital_id = (select public.my_hospital_id()))`
  - 데스크 `"데스크 수납 고친 칸"` / `"데스크 수납 고정값"`: 같은 꼴로 `my_desk_hospital_id()`(desk_accounts.sql의 '데스크 …' 정책과 같다)
  - 관리자 보기 ×(예약 줄 `calendar_appts`·`gcal_*`와 같다): restrictive `"보는 중에는 그 의원만 · 쓰기 없음"`(admin_view.sql 글 그대로). `"관리자 보는 의원 읽기"`는 더하지 않는다 → 보는 중이면 0줄·쓰기 거부. `admin_rows`는 바꾸지 않는다.
- 시험 `supabase/sunapShare.rls.test.ts`: 본보기 `supabase/googleLink.rls.test.ts`(앞 migration 모두를 PGlite로 돌림, 원장·데스크·다른 병원·승인 대기·관리자 보기 머리)·`supabase/sunap.rls.test.ts`. 90일 지우기는 시험 안에서 한국 오늘을 세어 오늘−91·−90일 줄을 심어 본다.

## 4. PC 저장 (`work-YYYY-MM.dat`의 `sunap` 칸, 새 열쇠 `unsent`)
```ts
// src/types/sunap.ts 더함
export const SHARE_FIELDS = ['cash', 'card', 'transfer', 'unpaid', 'block', 'pt', 'rsv', 'note'] as const
export type SunapEditField = (typeof SHARE_FIELDS)[number] // keyof SunapEdit와 같다
export type SunapShareValue = number | boolean | string | null // null = 지운 칸
export type SunapShareCell = { chart: string; field: SunapEditField; value: SunapShareValue }
export type SunapFixedDay = { late: boolean; fixed: { [chart: string]: RsvKind } }
export const SHARE_CHART_MAX = 20
export const SHARE_CELLS_MAX = 3000
export type SunapLocalDay = {
  edits?: { [chart: string]: SunapEdit }
  closedAt?: string
  late?: boolean
  fixed?: { [chart: string]: RsvKind }
  unsent?: { [chart: string]: SunapEditField[] } // 이 PC가 고쳤거나 되돌렸는데 서버가 아직 받았다고 하지 않은 칸
}
```
- `unsent`를 PC에 두는 까닭: 인터넷이 끊긴 채 고치고 창을 닫아도, 다시 열 때 서버의 옛 값이 이 PC의 고친 값을 덮지 않고 이 PC 값을 보낸다('이 PC에는 저장돼 있어요'가 참이 되게).
- `readLocalDay`(Worker)는 `unsent`를 받는다: 객체, 값은 `SHARE_FIELDS` 안 이름의 배열(겹침 없음). 아니면 `E-STORE-BROKEN`. `withDay`·`closeLocal`·`reopenLocal`은 지금처럼 다른 열쇠를 그대로 둔다.

## 5. 규칙 `src/lib/sunap/share.ts` [환자 자료 구역, 순수 함수]
```ts
export function isShareChart(chart: string): boolean // 1~20자
export function shareValue(field: SunapEditField, value: SunapShareValue | undefined): { value: SunapShareValue; held: boolean }
export function withUnsent(before: SunapLocalDay, after: SunapLocalDay, chart: string): SunapLocalDay
export function outboxCells(local: SunapLocalDay, all: boolean): { cells: SunapShareCell[]; held: number }
export type ShareServer = { cells: readonly SunapShareCell[]; closedAt: string | null; fixed: SunapFixedDay | null }
export type BitValues = ReadonlyMap<string, Pick<LedgerRow, LedgerEditedField>> // 이 PC 장부의 비트 값(Worker session.bit)
export function mergeShared(local: SunapLocalDay, server: ShareServer, bit: BitValues): { local: SunapLocalDay; changed: boolean; taken: number; needFixed: boolean }
export function ackShared(local: SunapLocalDay, cells: readonly SunapShareCell[]): SunapLocalDay
```
- `shareValue`: 비고이고 `privacyProblem(value)`(`@/lib/worklog/notes`, 지출·예약 메모와 같은 검사)이면 `{value: null, held: true}`, 아니면 값 그대로(undefined → null).
- `withUnsent`(AC-1102.1): 그 차트 `SHARE_FIELDS`마다 앞뒤 값(`edits[chart]?.[field]`)을 견줘 다른 칸을 `unsent[chart]`에 더한다(차례 = SHARE_FIELDS, 겹침 없음).
- `outboxCells`(AC-1102.2): 차례 = `unsent`/`edits`의 차트 열쇠 차례(앞에 나온 것 먼저) → SHARE_FIELDS. `all`이면 값 있는 모든 칸 + `unsent`의 값 없는 칸. `isShareChart`가 아니면 뺀다(그 칸은 그 PC에만).
- `mergeShared`(AC-1102.3·1102.4) 차례: ① 서버 칸마다 (가)~(라) ② 이 PC 값 칸 중 서버에 같은 (차트, 칸) 줄이 없는 칸 → `unsent` ③ `closedAt` ④ `fixed`/`late`·`needFixed`. 지울 때·같아짐 지울 때 빈 차트 열쇠·빈 `edits`는 `applyEdit`처럼 뺀다. 이 PC 장부에 없는 차트의 서버 칸도 PC 저장에 둔다(다시 불러오면 보인다, `taken`에는 안 셈).
- 서버 값이 이 PC 값보다 '새것'인지 시각으로 견주지 않는다: 서버 줄은 서버에 닿은 차례대로 덮이고(나중 저장이 이김), 이 PC는 아직 안 보낸 칸(`unsent`)만 지킨다. 그래서 PC 시계가 틀려도 결과가 같다.
- `ackShared`(AC-1102.5): 같음 = `shareValue(field, 지금 값).value === 보낸 value`.

## 6. 저장 함수 `src/lib/storage/sunapShare.ts`
```ts
export type SunapShareRead = { cells: SunapShareCell[]; fixed: SunapFixedDay | null; savedAt: string | null }
export async function listSunapShare(client: Client, ymd: string): Promise<SunapShareRead>
export async function saveSunapCells(client: Client, ymd: string, cells: readonly SunapShareCell[]): Promise<{ savedAt: string | null; blocked: number }>
export async function saveSunapFixed(client: Client, ymd: string, fixed: SunapFixedDay): Promise<void>
```
- 본보기 `src/lib/storage/sunap.ts`(같은 `send`·`failIfOffline` 꼴, 오류는 거기 `SunapStorageError`를 불러 쓴다). 표 이름·칸 목록 상수는 이 파일에만.
- `listSunapShare`: `from('sunap_edits').select('chart,field,value,updated_at').eq('work_date', day)` + `from('sunap_fixed').select('late,fixed,updated_at').eq('work_date', day).maybeSingle()`. 칸 줄 검사는 DB 제약과 같은 모양(금액 0~99,999,999 정수 · 참/거짓 · `isHandKind` · 비고 1~100자 · null) + `isShareChart`. 답이 목록이 아니면 빈 목록으로 보이지 않고 failed.
- `saveSunapCells`: `upsert(rows, { onConflict: 'hospital_id,work_date,chart,field' }).select('updated_at')`. 몸통은 정해 둔 넷만 새로 만든다(`{...cell}` 금지).
- `saveSunapFixed`: `upsert({ work_date, late, fixed }, { onConflict: 'hospital_id,work_date' })`. 항목 모양은 `isFixedKind`.
- 마감 줄(`sunap_days`)은 지금 `loadSunapDay`·`closeSunapDay`·`reopenSunapDay`를 그대로 쓴다.
- E2E는 더하지 않는다: E2E에는 비트 PC(도우미)가 없어 장부가 열리지 않는다. 대신 이 시험이 보내는 몸통 열쇠·값을 글자 그대로 보고(이름 칸 없음), Worker 시험이 `outbox`에 이름·시각이 없음을 본다.

## 7. Worker 메시지 (`src/workers/sunap/messages.ts`·`read.ts`·`handler.ts`)
```ts
export type SunapMergeMessage = { type: 'merge'; ask: number; day: string; cells: SunapShareCell[]; closedAt: string | null; fixed: SunapFixedDay | null }
export type SunapScreenMessage =
  | SunapLoadMessage
  | { type: 'edit'; chart: string; patch: SunapPatch }
  | { type: 'close'; now: number }
  | { type: 'reopen' }
  | SunapMergeMessage
  | { type: 'share-done'; day: string; cells: SunapShareCell[] }
  | { type: 'share-all'; ask: number }
export type SunapOp = 'load' | 'edit' | 'close' | 'reopen' | 'merge' | 'share-done' | 'share-all'
export type SunapOutbox = { day: string; cells: SunapShareCell[]; fixed: SunapFixedDay | null; held: number }
export type SunapWorkerMessage =
  | ({ type: 'ledger' } & SunapLedgerView)
  | { type: 'closed'; day: string; totals: SunapTotals; late: boolean; fixed: SunapFixedDay['fixed'] }
  | { type: 'merged'; ask: number; day: string; taken: number }
  | ({ type: 'outbox'; ask: number | null } & SunapOutbox)
  | { type: 'error'; op: SunapOp; code: string; ask?: number }
```
- 일 줄(`queue`/`pump`)에 `merge`·`ack`·`all` 일을 더한다. `merge`·`ack`는 PC 값이 바뀔 때만 `store.save`를 보내고(지금 저장 줄 그대로 — 답이 온 뒤에만 메모리에 넣음), 안 바뀌면 저장 없이 바로 답한다. `all`은 저장 없이 앞 일이 끝난 뒤의 PC 값으로 답한다.
- `edit` 일: `nextLocal` = `withUnsent(local, applyEdit(…), chart)`. 저장 답 뒤 `ledger` → `outbox`.
- `load`: 장부 뒤 `outbox`. `close`: 저장 답 뒤 `ledger` → `closed`(fixed 포함) → `outbox`. `reopen`: `ledger` → `outbox`.
- 받는 값 검사(`read.ts`): `readShareCells`(배열 ≤ `SHARE_CELLS_MAX`, 칸마다 `isShareChart`·`SHARE_FIELDS`·값 모양은 `readEdit`와 같은 규칙 또는 null, 같은 (차트, 칸) 두 번 없음) · `readFixedDay`(null 또는 `{late: boolean, fixed: {차트: isFixedKind}}`). 틀리면 그 일의 `error`(ask 실음), 받은 글은 싣지 않는다.
- `share-done`이 지금 날이 아니면 버린다(그 날 `unsent`는 PC에 남아 다음에 그날을 열 때 다시 보낸다).

## 8. 화면 훅
### 8-1. `useSunapWorker` 더함 (`src/components/sunap/useSunapWorker.ts`)
```ts
export type SunapClosed = { day: string; totals: SunapTotals; late: boolean; fixed: SunapFixedDay['fixed'] }
export type SunapMergeInput = { day: string; cells: SunapShareCell[]; closedAt: string | null; fixed: SunapFixedDay | null }
export type SunapWorkerApi = {
  // 지금 것 그대로: view · loading · loadedAt · error · load · edit · close · reopen
  outbox: SunapOutbox | null // Worker가 저절로 보낸(ask null) 지금 날의 가장 새 것
  merge(input: SunapMergeInput): Promise<{ taken: number } | SunapFailure>
  shareAll(): Promise<SunapOutbox | SunapFailure>
  shareDone(day: string, cells: SunapShareCell[]): void
}
```
- ask는 훅 안 숫자(1부터). 같은 ask의 답·오류만 그 약속을 푼다. `load`로 날이 바뀌면 기다리던 merge·shareAll은 `{code:'E-BRIDGE-REJECTED'}`로 풀고 `outbox`를 비운다.

### 8-2. `useSunapShare` (새, `src/components/sunap/useSunapShare.ts`)
```ts
export const SHARE_SEND_MS = 1_000
export const SHARE_POLL_MS = 30_000
export const SHARE_SAVED_TEXT = '저장했어요. 병원의 다른 비트 PC에서도 보여요.'
export const SHARE_PRIVATE_TEXT = '비고에 전화번호·주민번호 같은 글자가 있어 그 비고는 이 PC에만 저장했어요.'
export type ShareStatus = 'idle' | 'saving' | 'saved' | 'failed'
export type SunapShareApi = { status: ShareStatus; savedAt: string | null; others: number; save(): Promise<void>; sync(): Promise<boolean> }
export function useSunapShare(input: {
  day: string
  api: Pick<SunapWorkerApi, 'view' | 'loadedAt' | 'outbox' | 'merge' | 'shareAll' | 'shareDone'>
  hold: boolean // 마감·풀기 중
  onServerDay(closed: SunapDay | null): void // 받은 마감 줄(지금 useServerDay.setClosed)
  say(text: string): void // 짧은 알림
}): SunapShareApi
```
- 받기 한 번 = `Promise.all([listSunapShare(c, day), loadSunapDay(c, day)])` → (마감 줄이 있으면 `onServerDay(마감 줄)`) → `api.merge({day, cells, closedAt: 마감 줄?.closedAt ?? null, fixed})` → (마감 줄이 없으면 merge가 풀린 뒤 `onServerDay(null)`) → `savedAt` 갱신. client는 `supabaseBrowser()`. 이 차례라야 화면의 '이 PC에는 마감으로 적혔지만 서버에는 아직 올라가지 않았어요' 띠(PC 마감 + 서버 마감 전)가 다른 PC의 마감·풀기를 받을 때 잠깐도 뜨지 않는다.
- 때: (1) `api.loadedAt`이 바뀌고 `api.view?.day === day`일 때 바로(첫 받기 → `others` = taken) (2) `SHARE_POLL_MS`마다(가려진 창·받는 중·hold면 건너뜀) (3) 다시 보이면 바로 (4) `save()`·`sync()` 안.
- 세대 숫자: hold가 켜지면 하나 늘린다. 배경 받기는 시작 때 세대를 적고, 답이 왔을 때 세대가 다르거나 hold면 합치지 않는다. `sync()`의 받기는 늘 합친다.
- 보내기: `api.outbox`가 바뀌면 칸·고정값이 있을 때 타이머(`SHARE_SEND_MS`) → 그때의 가장 새 outbox 칸으로 `saveSunapCells(c, outbox.day, cells)` → 고정값이 있으면 `saveSunapFixed` → `api.shareDone(outbox.day, cells)`. 한 번에 하나씩, 보내는 중에 새 outbox가 오면 끝난 뒤 다시. 고정값은 보낼 때까지 쥔다. `held > 0`이고 [저장]이 아닌 보내기가 되면 `say(SHARE_PRIVATE_TEXT)`.
- 상태(AC-1105.5): `failed`는 되는 보내기가 올 때까지 남는다. `saving`은 failed가 아닐 때 기다림·보내는 중, 그리고 [저장] 중(failed여도). 끝나면 `savedAt`이 있으면 `saved`, 없으면 `idle`. 날이 바뀌면 `idle`·`savedAt` null·`others` 0이고 앞 날 보내기 결과는 지금 날 상태를 바꾸지 않는다.
- `save()`(AC-1105.6): 받기·합치기 → `api.shareAll()` → 칸·고정값 보내기 → `shareDone` → `say(SHARE_SAVED_TEXT)`. 실패 → `failed`.
- `sync()`(AC-1105.8): 타이머를 지우고 기다리던 outbox를 지금 보낸 뒤 받기·합치기. [마감하기]만 부른다.

## 9. 화면 (`src/components/sunap/SunapScreen.tsx`·새 `ShareParts.tsx`)
- `LedgerView`에서 `const { notice, say } = useShortNotice()`, `const share = useSunapShare({ day, api, hold: busy, onServerDay: server.setClosed, say })`.
- `ShareParts.tsx`: `ShareStatusText({status, savedAt})`(role=status, `saved` `고친 칸 저장됨 · {savedAt}` · `saving` `저장 중…` · `failed` `text-negative font-semibold` `서버에 저장 못 함` · `idle` 없음), `ShareFailed()`(Problem 꼴), `ShareOthers({count})`(Banner info 꼴). 환자 값이 없어 `rows` 울타리 밖이다.
- 날짜 줄 차례: 불러온 시각 → [비트에서 다시 불러오기](마감 전) → [설정] → `!closed`면 상태 글 + [저장](`ds.button.secondary`) → [마감 풀기](closed) → [마감하기](!serverClosed). [저장] `disabled` = 장부 없음·`api.loading`·`busy`, `aria-busy`·`aria-disabled` = `status === 'saving'`.
- 자물쇠 줄 바로 아래: `!closed && status === 'failed'` → `ShareFailed`, `others > 0` → `ShareOthers`, 그 뒤는 지금 차례(설정 오류·마감 상자·오류 카드·마감 띠·예약 종류 모름·묶음 안내).
- 화면 맨 끝에 `<ShortNotice notice={notice} />`.
- 서버 숫자 화면(`ServerNumbers`·`RemoteView`)과 보는 중(`ServerOnly`)은 그대로다(새 훅을 부르지 않는다).

## 10. 마감·풀기
```ts
async function closeDay() {
  if (busy || view === null) return
  setBusy(true); setProblem(null)
  try {
    if (!(await share.sync())) return setProblem({ kind: 'close-upload' })
    const result = await api.close()
    if ('code' in result) return setProblem({ kind: 'code', code: codeOf(result.code, 'E-STORE-FAILED') })
    try {
      await saveSunapFixed(supabaseBrowser(), result.day, { late: result.late, fixed: result.fixed })
      await closeSunapDay(supabaseBrowser(), result.day, result.totals, result.late)
      server.setClosed({ day: result.day, closedAt: new Date().toISOString(), late: result.late, totals: result.totals })
    } catch {
      setProblem({ kind: 'close-upload' })
    }
  } finally { setBusy(false) }
}
```
- `sync()`의 받기·합치기로 다른 PC가 먼저 굳힌 `fixed`·`late`를 이 PC가 받은 뒤 닫으므로(`closeLocal`은 `fixed`가 있으면 그대로 둠) 두 PC의 고정값이 같다.
- 마감·풀기 상태의 기준은 서버 `sunap_days`다: 받기마다 `closedAt`을 Worker에 넘겨 PC 마감 표시를 서버에 맞춘다. 그래서 이 PC 마감 숫자 올리기가 실패하면 다음 받기 때 이 PC도 '마감 전'으로 돌아가고, [마감하기]를 다시 누르면 된다(지금 '마감 숫자를 서버에 올리지 못했어요 … [마감하기]를 다시 눌러 주세요' 글과 같은 길).
- `sunap_fixed`는 마감을 풀어도 지우지 않는다(`reopenLocal`이 `fixed`·`late`를 남기는 것과 같다).

## 11. ADR-062 글 · CLAUDE.md 예외 줄
첫 묶음은 `docs/ADR.md` 맨 끝에, 둘째 묶음은 `CLAUDE.md` 아키텍처 규칙의 `- 예외 (ADR-057)` 줄 바로 다음에 글자 그대로 넣는다.

```
### ADR-062: 수납일지 고친 칸 함께 보기 — 장부에서 고친 칸을 차트번호와 함께 서버에 둬 그 의원의 다른 비트 PC가 합쳐 본다 (환자 개인정보 예외 · 이름은 두지 않음)
- 맥락: 수납일지 장부(specs/sunap-ilji)는 비트에서 읽은 줄에 직원이 고친 칸(금액 넷·Block·물리치료·다음 예약 직접 고름·비고)과 마감 표시를 그 PC 도우미 저장(DPAPI 암호화)에만 둬서, 의원의 다른 비트 PC에서 같은 날을 열면 고친 칸이 안 보였다. 2026-12-03 사용자: 수납일지에 [저장] 단추를 만들어 "다른pc에서도 볼수있게"(도우미가 있는 의원 안 비트 PC, 고칠 때마다 저절로 + [저장]). 이것은 "환자 개인정보는 의원 PC 밖으로 나가지 않는다"(ADR-020·021)에 부딪힌다. 예약 탭(ADR-030)처럼 이 표 둘에만 예외를 연다.
- 결정: 고친 칸 하나마다 한 줄(`sunap_edits`: 날짜·차트번호·칸 이름·값, 되돌린 칸은 값 없는 줄로 남겨 다른 PC에서도 지워지게)과 처음 마감 때 굳힌 예약 종류·늦은 마감(`sunap_fixed`: 날짜·`late`·차트번호 → 종류)을 서버에 둔다. 환자 이름·전화·주민번호·접수 시각·내원 구분·처방코드·비트 금액·예약 메모는 두지 않는다. 비고가 전화·주민번호·메일 모양이면 그 비고는 보내지 않고(서버 칸은 비움) 그 PC에만 둔다. 보낼 칸 고르기·합치기는 환자 자료 구역 Worker가 하고 화면(`lib/storage/sunapShare.ts`)이 Supabase와 주고받는다(울타리 ADR-020 그대로, 도우미·확장 새 판 없음). 같은 칸을 두 PC가 고치면 서버에 나중에 닿은 값이 이긴다. 마감·마감 풀기는 `sunap_days`가 기준이다. 읽기·쓰기는 RLS로 그 병원 원장·데스크만(관리자 다른 의원 보기 없음, 지우기 권한 없음)이고, 날짜가 한국 오늘−90일보다 이른 줄은 넣을 때 DB가 지운다. 다른 PC는 수납일지를 열어 둔 동안 30초마다 받는다(Realtime 없음, CSP 그대로).
- 대안: (가) 지금처럼 그 PC에만 — 다른 PC에서 안 보인다. (나) 이름까지 서버에 — 비트 PC끼리는 이름을 비트에서 읽으므로 필요 없고 폰·집 보기는 사용자가 고르지 않았다 → 버림. (다) 도우미끼리 의원 안 네트워크로 주고받기 — 도우미 새 판·방화벽·PC 찾기가 필요하다 → 버림. (라) 하루 한 줄 jsonb — 칸마다 나중 값이 이기게 하기 어렵고 한 PC가 다른 PC의 고침을 덮는다 → 버림.
- 결과: 차트번호와 고친 금액·Block·물리치료·예약 종류·비고가 의원 밖(Supabase 서울)에 90일까지 남는다(계정이 털리면 보인다 → 구글 로그인·관리자 승인 그대로). 비고의 개인정보는 모양 검사로만 막는다(환자 이름은 거르지 못한다). 열어 둔 PC마다 30초에 읽기 세 번이 는다. 인터넷이 끊기면 그 PC에만 저장되고 [저장]이나 다음 받기 때 보낸다. 마감 상태는 30초 안에 다른 PC에 맞춰진다.
```

```
- 예외 (ADR-062): 수납일지 고친 칸 함께 보기(`specs/sunap-share`)만 — 장부에서 직원이 고친 칸(금액 넷·Block·물리치료·직접 고른 다음 예약·비고)과 마감 고정값(예약 종류·늦은 마감)을 차트번호와 함께 서버(`sunap_edits`·`sunap_fixed`, RLS 그 병원 원장·데스크, 관리자 보기 없음)에 둬 그 의원의 다른 비트 PC가 합쳐 본다. 이름·전화·주민번호·처방코드·비트 금액은 두지 않고, 비고가 개인정보 모양이면 그 비고는 그 PC에만 둔다. 보낼 칸·합치기는 Worker가 하고 화면이 Supabase와 주고받는다(울타리 그대로). 90일 지난 줄은 넣을 때 DB가 지운다
```
- 문서 시험 `src/sunapShareDocs.test.ts`(본보기 `src/revisitDocs.test.ts`)는 이 절의 두 묶음을 읽어 견준다. 운영 갈래에 ADR-059·060·061이 있으므로 '앞 번호 목록'을 고정하지 않고 '062 앞은 작고 뒤는 크다'로 본다.

## 12. ARCHITECTURE DB 표 두 줄
`docs/ARCHITECTURE.md` DB 표의 `sunap_settings` 줄 바로 다음에 글자 그대로 넣는다.
```
| `sunap_edits` | 수납일지 고친 칸 하나마다 한 줄: `work_date`·`chart`(1~20자)·`field`(`cash`·`card`·`transfer`·`unpaid`·`block`·`pt`·`rsv`·`note`)·`value`(jsonb, 칸마다 모양 제약, null = 되돌린 칸)·`updated_at`(DB가 적음). 이름 없음. 원장·데스크가 읽기·upsert만(지우기 없음), 관리자 보기 없음. 한국 오늘−90일보다 이른 줄은 넣을 때 DB가 지운다. 저장은 `lib/storage/sunapShare.ts` (ADR-062, specs/sunap-share) |
| `sunap_fixed` | 수납일지 처음 마감 때 굳힌 그날 한 줄: `work_date`·`late`(늦은 마감)·`fixed`(차트번호 → 예약 종류 jsonb, 60,000바이트까지)·`updated_at`. 마감을 풀어도 남는다. 권한·지우기는 `sunap_edits`와 같다 (ADR-062, specs/sunap-share) |
```

## 13. 결정과 트레이드오프
- 칸마다 한 줄(서버가 닿은 차례로 덮음) + 이 PC의 `unsent`: '나중에 저장한 값이 이김'을 칸 단위로 지키고, 끊긴 동안 고친 값을 잃지 않는다. 대가: 고칠 때마다 PC 저장이 한 번 더(서버가 받았다는 답 뒤 `unsent` 지움).
- 지운 칸은 null 줄로 남긴다: [비트 값으로 되돌리기]가 다른 PC에 퍼지고, 서버 줄이 아예 없는 칸(이 기능 전에 고친 칸)만 '이 PC에만 있는 칸'으로 보고 올린다.
- 받기는 그날 줄 전부(하루 수십~수백 줄)를 읽는다. 시각 기준 '그 뒤만 받기'는 거래가 늦게 끝나면 빠질 수 있어 쓰지 않는다.
- 마감 상태는 `sunap_days` 하나를 기준으로 한다(새 표에 마감 칸을 두지 않음): 두 곳이 어긋날 일이 없다.
- 비트 이름은 서버에 두지 않으므로 다른 PC는 자기 비트에서 읽은 줄에 차트번호로 고친 칸을 붙인다. 그 PC 비트 읽기에 아직 없는 차트(늦게 온 환자)의 고친 칸은 PC 저장에만 두고 다시 불러오면 보인다.

## 14. 위험
- 두 PC가 거의 같은 때 마감하면 나중 것이 `sunap_days`·`sunap_fixed`를 덮는다(나중 저장이 이김, 숫자는 그 PC 장부로 센 값).
- 다른 PC가 마감하는 사이 이 PC가 고친 칸은 마감 뒤 서버에 닿을 수 있다(마감 숫자에는 안 들어감 — 장부 칸과 마감 숫자가 조금 다를 수 있음). [마감하기]는 먼저 이 PC의 기다리던 칸을 보내고 받은 뒤 닫아 이 PC 쪽 경우는 막는다.
- 칸을 고치는 중(입력 칸 열림)에 받기가 장부를 다시 그리면 입력이 흔들릴 수 있다 → 지금 `LedgerRows`의 고치기 판은 그 줄 상태로 열려 있으므로 그대로 둔다. 화면 확인 때 본다.
- 배포 순간 열려 있던 옛 화면은 `unsent` 열쇠가 든 PC 저장을 `E-STORE-BROKEN`으로 볼 수 있다 → 새로고침하면 된다(드묾).
- `privacyProblem`은 환자 이름을 거르지 못한다(비고에 이름을 적으면 서버로 간다) — 지출·예약 메모와 같은 한계, ADR-062 결과에 적음.

## 15. 사용자 단계
1. 시안 승인 끝(2026-12-03). 명세 승인은 사용자가 `/sdd approve sunap-share`를 입력한다.
2. 관문: 배포 전에 `supabase/migrations/20261203300000_sunap_share.sql`을 Supabase SQL Editor에 붙여 넣는다(일꾼·Claude는 실제 Supabase에 붙지 않는다). 표 없이 사이트를 올리면 [저장]·저절로 저장이 '서버에 저장 못 함'이 되고 [마감하기]도 고정값 저장에서 막혀 '마감 숫자를 서버에 올리지 못했어요'가 된다(장부 보기·고치기는 그 PC에 그대로 된다). 이 파일만 먼저 붙인 동안 옛 사이트는 그대로 돈다(새 표를 읽지 않음).
3. 도우미·크롬 확장 설치는 없다.
