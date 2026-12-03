# 설계: 다른 병원 통계 통째 보기 (stats-snapshot)

> 요구사항: `requirements.md` (REQ-4201 ~ REQ-4206) · 시안: `docs/mockups/stats-snapshot/index.html` 1판(승인 a5468785)
> 새 ADR: ADR-061(아래 '기록'). 바뀌는 ADR: ADR-032(신환 1명당) · ADR-046(보는 중 예약 숫자) · ADR-047(관리자 읽기 함수) · ADR-048(저절로 올리기 마지막 할 일)

## 흐름

```
[그 병원 비트 PC · 앱을 그날 처음 연 브라우저 · AutoUpload(원장 길/데스크 길)]
  지금 일: 매출 → 통계 조각 → 주사치료 현황(inj-week)
  + snap-day  (firstToday · (q7d,bit) 표시가 없음/서명 바뀜/as_of < 어제)
      stats.rows(dayRead: 오늘−180일이 든 달 1일 ~ 어제) → Worker requestLoad(keep)
      이번 달 m → q90d → q30d: requestSections + requestSplit → keyRows → saveSnapshots
      답의 report → reportRow → saveSnapshots (all/report);  q7d 맨 끝(표시 줄)
  + snap-month (firstToday · (q12m,bit) 표시가 없음/서명 바뀜/as_of < 지난달 말일)
      stats.rows(monthRead: 이번 달−23달 1일 ~ 지난달 말일) → Worker requestLoad(keep)
      지난 11달 m 열쇠(옛 달부터) → q12m 섹션으로 wideRow(all/wide) → q12m 맨 끝(표시 줄)
      걸리거나 실패한 열쇠는 건너뛰고 이어 함 · 'old-helper'면 남은 snap 일 모두 그만
        │  (합계만: 묶음·원장님 이름·처방 코드·수·금액. 차트번호·환자 번호·환자별 날짜 없음)
        ▼
  Supabase 표 stats_snapshots (RLS 내 병원 · 보는 중 정책 둘 · 데스크는 정의자 함수 둘)
        ▲
[관리자 '보는 의원' 통계 탭 · 읽기만]
  keyOfChoice(고른 기간) → useSavedSnapshot([열쇠, 'all']) → composeSnapshot
    → bit / split / doctorLines.asked / report 에 넣어 그 병원 화면과 같은 칸
    → 상태 줄 '비트 자료' · 경고 카드 · 빈 상자 글(SnapshotBoxContext)
  예약 탭: readAdminRows('calendar_slots') → admin_calendar_rows(이름·차트번호 없음, rebook 표시는 DB가 셈) → 다시 예약 · 예약 빈자리
```

## 공유 약속

다섯 작업이 글자 그대로 따른다. TASK-2가 아닌 작업은 아래 TASK-2 파일의 뼈대를 자기 작업 폴더에 똑같이 만들어 쓴다(tasks.md).

```ts
// ── src/types/snapshot.ts (TASK-2, 새 파일) ─────────────────────
import type { ClinicReportNumbers } from './clinicReport'
import type { DoctorBreakdown, SunapRates } from './sunap'
import type { BitSectionsView, DoctorLines, DoctorRxView, DoctorsView, DropoffLine, MonthValue, PatientMix, PeriodValue, RxSplit, RxSplitView, StatsChecks, VisitHours } from './stats'

export type SnapshotMonthKey = 'm01' | 'm02' | 'm03' | 'm04' | 'm05' | 'm06' | 'm07' | 'm08' | 'm09' | 'm10' | 'm11' | 'm12'
export type SnapshotQuickKey = 'q7d' | 'q30d' | 'q90d' | 'q12m'
export type SnapshotKey = SnapshotQuickKey | SnapshotMonthKey | 'all'
export type SnapshotPart = 'bit' | 'split' | 'rx' | 'wide' | 'report'
/** 센 기간. all은 from~to = 읽은 범위, prevFrom·prevTo null */
export type SnapshotSpan = { from: string; to: string; prevFrom: string | null; prevTo: string | null }

export type SnapshotBitBody = {
  v: 1
  mix: { all: PatientMix; new: PatientMix }
  hours: VisitHours
  doctors: DoctorsView
  sunap: SunapRates | null
  sunapDoctors: DoctorBreakdown | null
  period: PeriodValue | null
  checks: StatsChecks
}
export type SnapshotSplitBody = { v: 1; split: RxSplit | null }
export type SnapshotRxBody = { v: 1; doctorRx: DoctorRxView; lines: DoctorLines }
export type SnapshotWideBody = { v: 1; dropoff: DropoffLine[] | null; values: MonthValue[] | null }
export type SnapshotReportBody = { v: 1; daily: [ClinicReportNumbers]; monthly: [ClinicReportNumbers, ClinicReportNumbers] }
export type SnapshotBodies = { bit: SnapshotBitBody; split: SnapshotSplitBody; rx: SnapshotRxBody; wide: SnapshotWideBody; report: SnapshotReportBody }

/** 저장·읽기 한 줄. asOf = 자료 끝 날 'YYYY-MM-DD' */
export type SnapshotRow = {
  [P in SnapshotPart]: { key: SnapshotKey; part: P; asOf: string; span: SnapshotSpan; sig: string; body: SnapshotBodies[P] }
}[SnapshotPart]
export type SavedSnapshotRow = SnapshotRow & { updatedAt: string }
/** 저장 표시(몸 없음) */
export type SnapshotMark = { key: SnapshotKey; part: SnapshotPart; asOf: string; sig: string; span: SnapshotSpan; updatedAt: string }

/** 보는 쪽이 고른 기간 → 읽을 열쇠 */
export type SnapshotWant = { kind: 'key'; key: Exclude<SnapshotKey, 'all'>; month: string | null } | { kind: 'custom' } | { kind: 'old' }
export type SnapshotReady = {
  kind: 'ready'
  key: Exclude<SnapshotKey, 'all'>
  bit: Extract<BitSectionsView, { kind: 'ready' }>
  split: Extract<RxSplitView, { kind: 'split' }> | null
  lines: DoctorLines | null
  checks: StatsChecks
  updatedAt: string
  asOf: string
  stale: boolean
}
export type SnapshotKeyState = { kind: 'none' } | { kind: 'custom' } | { kind: 'old' } | SnapshotReady
export type SavedReport = { numbers: { daily: ClinicReportNumbers[]; monthly: ClinicReportNumbers[] }; updatedAt: string; asOf: string; stale: boolean }
export type ComposedSnapshot = { key: SnapshotKeyState; report: SavedReport | null }
```

```ts
// ── src/types/db.ts (TASK-2) ── 표 줄(snake_case, supabase/migrations/20261204000000_stats_snapshots.sql 기준)
export type StatsSnapshotRow = {
  hospital_id: string; period_key: string; part: string; as_of: string
  span: { from: string; to: string; prevFrom: string | null; prevTo: string | null }
  sig: string; body: Record<string, unknown>; updated_at: string
}

// ── src/lib/payload/validate.ts (TASK-2, 파일 끝 새 묶음 '── 통계 통째 저장본(stats-snapshot) ──') ──
export const SNAPSHOT_PART_BYTES: Readonly<Record<SnapshotPart, number>> // { bit: 131_072, split: 262_144, rx: 1_048_576, wide: 65_536, report: 32_768 }
export function validateSnapshotRow(value: unknown): SnapshotRow | null

// ── src/lib/snapshot/keys.ts (TASK-2, 새 파일, 순수 · lib/analytics/dates만 부름) ──
export const SNAPSHOT_KEYS: readonly SnapshotKey[] // q7d, q30d, q90d, q12m, m01 … m12, all
export const DAY_QUICK_KEYS: readonly SnapshotQuickKey[] // q7d, q30d, q90d
export function isSnapshotKey(value: unknown): value is SnapshotKey
export function monthKeyOf(month: string): SnapshotMonthKey // 'YYYY-MM' → 'mMM'
export function ringMonths(today: string): string[] // 이번 달 − 11 ~ 이번 달, 옛 달부터 12개
export function lastMonthEnd(today: string): string
export function dayRead(today: string): DateRange // { from: monthRange(monthOf(addDays(today, -180))).from, to: addDays(today, -1) }
export function monthRead(today: string): DateRange // { from: monthRange(addMonths(monthOf(today), -23)).from, to: lastMonthEnd(today) }
export function isDayRow(key: SnapshotKey, part: SnapshotPart, today: string): boolean
export function isStale(key: SnapshotKey, part: SnapshotPart, asOf: string, today: string): boolean

// ── src/components/stats/snapshot/spans.ts (TASK-2, 새 파일) ──
export type SnapshotJob = { key: Exclude<SnapshotKey, 'all'>; range: StatsRange; span: SnapshotSpan }
export function snapshotJobs(today: string, kind: 'day' | 'month'): SnapshotJob[]
export function keyOfChoice(choice: StatsChoice, today: string): SnapshotWant

// ── src/components/stats/snapshot/forSave.ts (TASK-2, 새 파일) ──
export function snapshotSig(rx: readonly RxGroupDef[], sunap: StatsSunapGroups | null, lines: DoctorLines): string
export function linesOfSaved(saved: readonly SavedDoctorLine[]): DoctorLines
export function foldRegions(mix: PatientMix): PatientMix
export function keyRows(a: { job: SnapshotJob; asOf: string; sig: string; sections: BitSectionsView; split: RxSplitView; checks: StatsChecks; lines: DoctorLines }): SnapshotRow[]
export function reportRow(a: { read: DateRange; sig: string; report: StatsLoaded['report'] }): SnapshotRow | null // asOf = read.to
export function wideRow(a: { read: DateRange; sig: string; sections: BitSectionsView }): SnapshotRow | null // asOf = read.to

// ── src/components/stats/snapshot/compose.ts (TASK-2, 새 파일) ──
export function composeSnapshot(rows: readonly SavedSnapshotRow[], want: SnapshotWant, today: string): ComposedSnapshot

// ── src/lib/storage/snapshots.ts (TASK-2, 새 파일) ──
export class SnapshotStoreError extends Error { readonly code: ErrorCode } // 'E-STATS-SAVE-FAILED' | 'E-STATS-READ-FAILED'
type Deps = { client?: Pick<SupabaseClient, 'from' | 'rpc'> }
export function saveSnapshots(rows: readonly SnapshotRow[], opts?: { desk?: boolean }, deps?: Deps): Promise<{ saved: number }>
export function readSnapshots(keys: readonly SnapshotKey[], deps?: Deps): Promise<SavedSnapshotRow[]>
export function readSnapshotMarks(opts?: { desk?: boolean }, deps?: Deps): Promise<SnapshotMark[]>
```

```ts
// ── src/lib/autoUpload/plan.ts (TASK-3) ──
export type UploadTask =
  | { kind: 'revenue'; range: DateRange }
  | { kind: 'stats'; part: UploadPart }
  | { kind: 'inj-week'; months: string[]; read: DateRange }
  | { kind: 'snap-day'; read: DateRange }
  | { kind: 'snap-month'; read: DateRange }
// PlanInput에 더함(없으면 통째 저장 일 없음)
snap?: { sig: string; marks: readonly SnapshotMark[] } | null
export function snapshotTasks(today: string, snap: { sig: string; marks: readonly SnapshotMark[] }): UploadTask[] // 표시 줄 (q7d,bit)·(q12m,bit)만 본다. firstToday 판단은 uploadPlan이 한다

// ── src/components/autoUpload/runUpload.ts (TASK-3) ── UploadAccess에 더함(선택 — 없으면 통째 저장 일 없음)
readSnapshotMarks?(): Promise<SnapshotMark[]>
readDoctorLines?(): Promise<SavedDoctorLine[]>
saveSnapshots?(rows: readonly SnapshotRow[]): Promise<unknown>

// ── src/components/stats/sections/BitEmpty.tsx (TASK-4) ──
export type SnapshotBox = { title: string; text: string } | 'reading'
export const SnapshotBoxContext: React.Context<SnapshotBox | null> // null = 지금 그대로

// ── src/components/stats/sections/ReportSection.tsx (TASK-4) ── ReportData에 더함
saved?: { stamp: string; day: string; asOf: string } // stamp '12월 3일 08:52', day = 저장한 날(asOf + 1), asOf = 자료 끝 날

// ── src/components/stats/tabs/statsTabs.ts (TASK-4) ──
export type SnapshotItemState = { kind: 'ok' | 'stale'; updatedAt: string; asOf: string } | { kind: 'none' | 'custom' | 'old' | 'fail' }
export function snapshotItem(state: SnapshotItemState): StatusItem

// ── src/components/stats/useSavedSnapshot.ts (TASK-4) ──
export type SavedSnapshotState = { kind: 'off' } | { kind: 'reading' } | { kind: 'fail' } | ({ kind: 'done' } & ComposedSnapshot)
export function useSavedSnapshot(enabled: boolean, want: SnapshotWant, today: string): SavedSnapshotState

// ── src/types/calendar.ts (TASK-5) ──
export type CalSlotMark = { charted: boolean; rebook: boolean }
// CalSlotRow에 더함: mark?: CalSlotMark   (관리자 줄은 chart null + mark)
// ── src/lib/storage/adminRows.ts (TASK-5) ── ADMIN_ROW_KINDS에 'calendar_slots'(21개), 함수 'admin_calendar_rows'
// ── src/components/stats/calendarCounts.ts (TASK-5) ──
export function calendarSlotRows(rows: readonly AdminRow[]): CalSlotRow[]
export function calendarAllDayRows(rows: readonly AdminRow[]): CalAllDay[] // memo는 늘 null
```

## 1. DB (TASK-1, TASK-5)

### 1-1. `20261204000000_stats_snapshots.sql` (inj-save SQL 꼴 그대로)

```sql
-- 머리 주석: 실행(SQL Editor에 전체 붙여 한 번, 사용자 OK 뒤) · 먼저 auth.sql·desk_accounts.sql(my_desk_hospital_id)·admin_view.sql(admin_view_hospital_id)·
-- stats_doctor_lines.sql · 관문(이 파일 먼저 → 사이트. 없으면 저절로 올리기는 표시 읽기 실패로 통째 저장 일만 빠지고 보는 의원은 읽기 실패 상자) ·
-- 무엇을 왜(ADR-061) · 권한 · 데스크 함수 검사 차례(42501 → 22023)
create or replace function public.my_hospital_id() ...   -- C1 글자 그대로
create table if not exists public.stats_snapshots (
  hospital_id uuid not null default public.my_hospital_id() references public.hospitals (id) on delete cascade,
  period_key text not null check (period_key ~ '^(q7d|q30d|q90d|q12m|m(0[1-9]|1[0-2])|all)$'),
  part text not null check (part in ('bit', 'split', 'rx', 'wide', 'report')),
  as_of date not null check (as_of >= date '2020-01-01'),
  span jsonb not null,
  sig text not null check (sig ~ '^s[0-9a-f]{16}$'),
  body jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (hospital_id, period_key, part),
  constraint stats_snapshots_pair_check check (((period_key = 'all') = (part in ('wide', 'report'))) is true),
  constraint stats_snapshots_span_check check ((jsonb_typeof(span) = 'object' and octet_length(span::text) <= 256) is true),
  constraint stats_snapshots_body_check check ((
    jsonb_typeof(body) = 'object' and body -> 'v' = '1'::jsonb
    and octet_length(body::text) <= case part when 'bit' then 131072 when 'split' then 262144 when 'rx' then 1048576
                                              when 'wide' then 65536 else 32768 end) is true));
-- ② RLS·권한: revoke all from public, anon, authenticated · grant select · grant insert/update (period_key, part, as_of, span, sig, body)
-- ③ 정책: "내 병원 통째 저장본 읽기/넣기/고치기"(my_hospital_id) + "관리자 보는 의원 읽기" + restrictive "보는 중에는 그 의원만 · 쓰기 없음"
-- ④ 트리거 stats_snapshots_keep_newer (before update):
--      if new.sig = old.sig and new.as_of < old.as_of then return old; end if; new.updated_at := now(); return new;
--    revoke all on function … from public, anon, authenticated
-- ⑤ desk_snapshot_marks() returns table (period_key text, part text, as_of date, sig text, span jsonb, updated_at timestamptz)
--      stable security definer search_path '' · v_hospital := my_desk_hospital_id(); null 또는 admin_view_hospital_id() not null → 42501 ·
--      order by period_key, part
--    desk_upsert_snapshots(p_rows jsonb) returns void · 42501 → (null·배열 아님) 22023 ·
--      insert … select v_hospital, r.* from jsonb_to_recordset(p_rows) as r(period_key text, part text, as_of date, span jsonb, sig text, body jsonb)
--      on conflict (hospital_id, period_key, part) do update set period_key, part, as_of, span, sig, body = excluded.*
--    revoke all … grant execute to authenticated
-- ⑥ stats_doctor_lines: drop policy if exists "데스크 만든 줄 읽기"; create policy … for select to authenticated
--      using (hospital_id = (select public.my_desk_hospital_id()))
```

넣는 한 줄이 1MB(rx)까지라 원장 upsert·데스크 함수는 열쇠 하나(칸 셋)씩 부른다(TASK-3). 표 줄 수는 병원마다 많아야 50줄이다(열쇠 고리, 지우기 없음).

### 1-2. `20261204010000_admin_calendar_slots.sql` (admin_uis_rows 꼴)

```sql
create or replace function public.admin_calendar_rows(p_kind text, p_hospital_ids uuid[], p_from date, p_to date)
returns table (hospital_id uuid, "row" jsonb) language plpgsql stable security definer set search_path = ''
as $$
declare v_ids uuid[];
begin
  if not exists (select 1 from public.admins a where a.user_id = (select auth.uid())) then
    raise exception 'not an admin' using errcode = '42501';
  end if;
  if p_kind is distinct from 'calendar_slots' or p_from is null or p_to is null
     or coalesce(cardinality(p_hospital_ids), 0) not between 1 and 30 or p_from > p_to or p_to - p_from >= 400 then
    raise exception 'bad arguments' using errcode = '22023';
  end if;
  select coalesce(array_agg(h.id), '{}') into v_ids from public.hospitals h where h.id = any (p_hospital_ids) and h.status = 'approved';
  return query
    select a.hospital_id, jsonb_build_object(
             'day', a.day, 'staff_id', a.staff_id, 'staff_name', a.staff_name, 'kind_id', a.kind_id, 'kind_name', a.kind_name,
             'status', a.status, 'auto', a.auto, 'start_min', a.start_min, 'len_min', a.len_min,
             'charted', coalesce(a.chart, '') <> '',
             'rebook', coalesce(a.chart, '') <> '' and exists (
               select 1 from public.calendar_appts b
                where b.hospital_id = a.hospital_id and b.staff_id is not distinct from a.staff_id and b.chart = a.chart
                  and b.status <> 'cancel' and b.day between a.day + 1 and least(a.day + 14, p_to)))
      from public.calendar_appts a
     where a.hospital_id = any (v_ids) and a.day between p_from and p_to
     order by a.hospital_id, a.day, a.id;
end;
$$;
revoke all on function public.admin_calendar_rows(text, uuid[], date, date) from public, anon, authenticated;
grant execute on function public.admin_calendar_rows(text, uuid[], date, date) to authenticated;
```

rebook 규칙은 `lib/calendar/rebook.ts`의 지금 셈(같은 차트번호·같은 시행자(없음끼리 한 묶음)·취소 아님·+1~+14일·읽은 기간 안)과 같다. 대상 고르기('왔음'·오늘 − 14일까지)는 앱이 한다. 차트번호는 함수 밖으로 나가지 않는다.

## 2. 공용 (TASK-2)

- **기간 열쇠**(`lib/snapshot/keys.ts`): 날짜 셈은 `lib/analytics/dates.ts`만. `isDayRow`: q7d·q30d·q90d 칸, `monthKeyOf(monthOf(today))` 칸, (all, report). `isStale`: 매일 줄 `asOf < addDays(today, -1)`, 달마다 줄 `asOf < lastMonthEnd(today)`.
- **기간**(`spans.ts`): 'day' = 빠른 셋 + 이번 달(오늘이 1일이면 없음), 'month' = `ringMonths(today)`의 앞 11달 + q12m. 달 기간은 `rangeOf(today, { kind: 'month', unit: 'day', month }, false)` — 통계 화면의 달 고르기와 같다(끝 = 어제 또는 말일, 견줄 기간 = 바로 전 달). span.to = min(current.to, 읽은 끝)이라 q12m의 이번 달 날은 비고 지난 11달은 다 찬다. `keyOfChoice`는 해·직접 날짜 → custom, 고리보다 옛 달 → old.
- **검사**(`validate.ts` 끝 새 묶음): 지금 파일의 `exactly`·`isCount`·`listOf`·`isCode`·`isText`·`sunapOf`·`dropoffLineOf`·`GROUP_ID`·`MAX_GROUPS`·`MAX_DOCTORS`·`MIN_REGION_PATIENTS`를 그대로 쓰고, 새 검사(`snapMixOf`·`snapHoursOf`·`snapDoctorsOf`·`snapBreakdownOf`·`snapPeriodValueOf`·`snapMonthValueOf`·`snapSplitOf`·`snapDoctorRxOf`·`snapLinesOf`·`snapReportSetOf`)를 이 묶음 안에만 둔다. 지금 함수는 고치지 않는다(rx-month-once가 같은 파일 앞쪽을 고친다). 한도: 연령대 20줄 · 보험 100줄 · 동네 두 목록 20줄씩(보통 10 + 그 밖·동 없음·주소 없음) · 원장님 100 · 처방 줄 2,000 · 달 칸 30 · 신환 1명당 줄 50 · values 25달 · laCodes 500(도우미 `StatsReport.cs` MaxLaCodes — 500번째까지 넣고 501번째에서 멈춤) · notes 20. 크기는 지금 `jsonbBytes(body)`(`src/lib/payload/jsonbText.ts`, DB `octet_length(body::text)`와 같은 셈 — uisarang AC-8808.2 꼴)이고 한도 N바이트 몸은 지나고 N + 1바이트 몸은 걸린다(시험으로 경계를 본다).
- **보고 글 검사**(`snapReportTextOf`): 보고 벌의 notes·financeUnconfirmedReason·(ok false) reason은 `isText`(100자)를 쓰지 않고 300자 이하 · 제어 글자 없음 · `hasPrivateShape` 아님으로 본다. 도우미 notes는 104·106자가 넘는 글이 있다(`helper/src/Precheck.Core/Stats/StatsReport.cs` Notes.Add). 시험은 그 파일의 Notes.Add 글을 그대로 옮겨 만든 벌이 지나는지 본다. financeUnconfirmed는 참/거짓만 받는다.
- **저장 줄**(`forSave.ts`): `keyRows`는 BitSectionsView ready에서 doctorRx·dropoff·values를 뺀 칸을 bit 몸으로, doctorRx를 rx 몸으로 나눈다(dropoff·values는 메모리 전체 값이라 열쇠마다 같다 → all/wide 한 줄). 동네 접기 숫자 꼴은 `patientMix.ts`의 '그 밖' 라벨과 같은 세 자리 쉼표. sig 글 = `JSON.stringify({ rx: rx.map((g) => g.id), block: sunap?.block.id ?? null, pt: sunap?.pt.id ?? null, lines })`(묶음 열쇠가 처방·빼는 처방·조건을 이미 해시함), FNV-1a 64(treatmentView `groupKey`와 같은 상수)를 `s` + 16자로.
- **읽은 줄 합치기**(`compose.ts`): AC-4202.8. 같은 열쇠 split·rx 줄은 asOf·span·sig가 bit 줄과 모두 같을 때만(예: rx가 1MB를 넘어 그날 저장하지 못하면 앞날 rx 줄이 남는다 — 쓰지 않음), all wide 줄은 sig가 같을 때만 쓴다. 시험: 앞날 남은 rx 줄이 있으면 doctorRx·lines가 없다. 보고 숫자는 저장한 그대로 두고 화면이 저장한 날을 '오늘'로 삼아 고른다(REQ-4205).
- **저장소**(`snapshots.ts`): `injWeeks.ts` 꼴. 읽기는 `select('period_key, part, as_of, span, sig, body, updated_at').in('period_key', keys)`를 1,000줄씩, 표시는 body 없이. 줄 변환 `{ key: period_key, part, asOf: as_of, span, sig, body, updatedAt: updated_at }` 뒤 `validateSnapshotRow`(updatedAt은 따로 붙임).

## 3. 저절로 올리기 (TASK-3)

- **계획**: `uploadPlan`은 `firstToday && input.snap`이면 `snapshotTasks(today, snap)`를 주사치료 현황 일 뒤에 붙인다. 할 일을 정하는 표시는 둘뿐이다 — 각 일이 맨 끝에 저장하는 줄. snap-day = (q7d, bit) 표시가 없음 · sig 다름 · as_of < 어제, snap-month = (q12m, bit) 표시가 없음 · sig 다름 · as_of < 지난달 말일. 다른 줄(q30d·m 열쇠·all 등)이 걸리거나 저장에 실패해도 그 표시로는 할 일을 만들지 않아, 6달 읽기는 하루 한 번(firstToday), 2년 읽기는 q12m이 저장되면 그 달에 다시 하지 않는다. 시험(plan.snapshot.test.ts): 다른 줄 표시가 없거나 오래돼도 표시 줄이 지금 것이면 할 일 없음 · 표시 줄 셋 갈래(없음·sig·as_of)마다 할 일 하나 · firstToday 아니면 없음 · snap null이면 없음 · 차례.
- **읽기**(`readAll`): 지금 다섯 읽기와 함께 `access.readSnapshotMarks?.()`·`access.readDoctorLines?.()`를 `.catch(() => null)`로. 셋(표시·만든 줄·묶음) 다 있으면 `snap = { sig: snapshotSig(groups.rx, groups.sunap, linesOfSaved(lines)), marks }`, 아니면 null. 만든 줄(`linesOfSaved`)은 일 안에서도 쓴다.
- **일**: inj-week 가지와 같은 읽기(`bridge.stream('stats.rows', read)` → `requestLoad(… keep: true, groups: groups.rx, sunap: groups.sunap)`) 뒤 quality를 보지 않는다(checks를 bit 줄에 실음). 열쇠마다 `requestSections(worker, { from: span.from, to: span.to, previous: span.prevFrom === null ? null : { from: span.prevFrom, to: span.prevTo! }, sunap: groups.sunap, lines })`·`requestSplit(worker, { from: span.from, to: span.to })`를 `guard`로 묻고 `keyRows` 줄이 있으면 `access.saveSnapshots(rows)`. 저장은 열쇠 하나씩(1MB 한도 줄이 있어 한 요청에 몰지 않는다). 차례: snap-day = 이번 달 m(1일 빼고) → q90d → q30d → all report(`reportRow`) → q7d, snap-month = 지난 11달 m(옛 달부터) → all wide(q12m 섹션 답으로 `wideRow`) → q12m. 섹션 답이 ready가 아님 · 줄이 검사에 걸림(`keyRows` [] · `reportRow`/`wideRow` null) · 저장 실패(`E-STATS-SAVE-FAILED`)인 열쇠는 건너뛰고 다음 열쇠로 간다(마지막 표시 줄도 그래도 해 본다). 열쇠 사이마다 `deps.now() - startedAt >= RUN_MS`면 남은 열쇠(표시 줄 포함)를 두고 멈춘다. 섹션 답이 'old-helper'면 그 일을 끝내고 이 세션의 남은 snap 일도 건너뛴다(같은 비트 자료라 다시 읽어도 같다). 시험(runUpload.snapshot.test.ts): 가운데 열쇠 저장 실패·검사 걸림에도 표시 줄이 맨 끝에 저장됨 · old-helper면 두 번째 snap 일의 비트 읽기가 없음 · 한도 넘김 · 확인 필요 자료도 저장.
- **오류**: 열쇠 안 저장 실패는 위처럼 건너뛰고 할 일의 오류 번호(조각 오류 `E-STATS-SAVE-FAILED`, `CHUNK_ONLY`)로만 남긴다. 앞 통계 일이 `E-BIT-DATA-UNSURE`로 멈추면 지금은 `break`인데, 이 경우만 `onlySnap = true`로 두고 고리를 이어 통째 저장 일만 한다(마지막 알림 오류 그대로). 다른 멈춤은 지금 그대로 `break`.
- **길**(`AutoUpload.tsx`): OWNER `readSnapshotMarks: () => readSnapshotMarks()`·`readDoctorLines: () => readDoctorLines()`·`saveSnapshots: (rows) => saveSnapshots(rows)`, DESK `readSnapshotMarks({ desk: true })`·`readDoctorLines()`(TASK-1 데스크 읽기 정책)·`saveSnapshots(rows, { desk: true })`. 지금 `AutoUpload.test.tsx`가 새 모듈을 흉내 내지 않아 망가지면 그 파일에 `vi.mock('@/lib/storage/snapshots', …)` 한 줄만 더한다.

## 4. 보는 의원 화면 (TASK-4)

- **읽기**: `enabled = readOnly && !uis && loads === 0 && clinic.state === 'ready'`. `want = keyOfChoice(choice, today)` · `snap = useSavedSnapshot(enabled, want, today)`. 훅은 열쇠 목록(`want.kind === 'key' ? [want.key, 'all'] : ['all']`)·today가 바뀔 때 다시 읽고 늦은 답은 버린다(useSavedInjWeek 꼴).
- **넣기**(StatsScreen): `ready = snap.kind === 'done' && snap.key.kind === 'ready' ? snap.key : null`.
  - `bit = loads > 0 ? (지금) : ready ? ready.bit : snap.kind === 'reading' ? 'waiting' : null`
  - `split = ready?.split ?? shownSums?.split ?? answered?.view ?? null` · `sums = ready ? undefined : shownSums`
  - `doctorLines.asked = loads === 0 && ready ? ready.lines : bitAnswered?.lines ?? null`
  - `report = loads > 0 ? report : snap.kind === 'done' && snap.report ? { numbers: snap.report.numbers, loadedAt: clockOf(new Date(snap.report.updatedAt)), closedToday: false, saved: { stamp: stampOf(snap.report.updatedAt), day: addDays(snap.report.asOf, 1), asOf: snap.report.asOf } } : null`
  - `clockOf`는 StatsScreen.tsx 72줄의 파일 안 상수(`const clockOf = (date: Date) => CLOCK.format(date)`)이고 `stampOf`는 `tabs/statsTabs.ts`에서 내보낸 것이다(이미 있음).
- **상태 줄**: 보는 중·의사랑 아님이면 `[savedItem(…), …(item === null ? [] : [snapshotItem(item)])]`. item: ready → ok/stale(updatedAt·asOf), done의 none·custom·old → 그대로, fail → fail, off·reading → 없음. 글은 AC-4204.3 그대로이고 날은 `stampOf`·`longDate`(sections/parts.tsx, 'M월 D일').
- **빈 상자**: `SnapshotBoxContext.Provider`를 `BitLoadContext.Provider` 안에 둔다. 값 = 보는 중이 아니거나 loads > 0이면 null. 그 밖에는 [보고] 탭이면 reading → 'reading', fail → 실패 상자, report 있음 → null, 없음 → none 상자. 다른 탭이면 reading → 'reading', fail → 실패 상자, none·custom·old → 그 상자, ready → null. `BitEmpty`는 값이 'reading'이면 아무것도 그리지 않고, 상자면 그 제목·글(단추 없음), null이면 지금 그대로. 상자 글 넷과 경고 글은 새 파일 `components/stats/snapshot/viewTexts.ts` 한 곳.
- **경고 카드**: `components/stats/snapshot/SnapshotCheckCard.tsx` — `IncompleteCard`와 같은 바탕(`bg-warning-soft`)·role status, 아이콘은 시안대로 상태 줄의 'part' 반달 그림(`tabs/StatusLine.tsx`의 `ToneIcon`을 내보내 `tone="part"`, 경고 색 `text-warning`)이다(공용 Icon 'stop' 아님). StatusLine 바로 아래.
- **보고**(ReportSection): `report.saved`가 있으면 오늘 = `saved.day`, 단추에서 'today'와 숫자 없는 단추를 빼고, 처음 = 'yesterday'(고른 기간 보고가 있으면 그것), 'month' 날짜 줄 = `${longDate(from)} – ${longDate(saved.asOf)}`, 글 아래 안내 줄 `${saved.stamp} 저장한 숫자예요. 오늘 보고는 그 병원 비트 PC에서만 볼 수 있어요.`(시안 .repnote — 작은 흐린 글).
- **주석**: StatsScreen 53줄 "처방별 신환·재진과 보고 문장은 이 화면에서 비트로 불러온 뒤에만 있다(서버에 저장하지 않는다)" → 보는 중에는 저장본(stats-snapshot)을 쓴다고 고친다.

## 5. 예약 탭 (TASK-5)

- `adminRows.ts`: `functionOf` = uis 둘 → `admin_uis_rows`, `calendar_slots` → `admin_calendar_rows`, 그 밖 → `admin_rows`.
- `calendarCounts.ts`: `calendarSlotRows`는 `lib/storage/calendar.ts` toSlot과 같은 칸 규칙(시행자 둘 함께 null 허용, 종류 id·이름 길이, 상태·auto, start_min·len_min 정수)에 charted·rebook 참/거짓을 보고 틀린 줄은 뺀다 → `{ day, staffId, staffName, kindId, kindName, status, auto, start, len, chart: null, mark: { charted, rebook } }`. `calendarAllDayRows`는 toAllDay 칸 규칙, memo는 늘 null.
- `useStatsCalendar.ts`: 보는 중이면 `readViewedSlots(id, from, today)` = `Promise.all([readAdminRows('calendar_slots', [id], from, today).then(calendarSlotRows), readAdminRows('calendar_allday', [id], span.from, span.to).then(calendarAllDayRows)])`. `AdminRowsError.missing`이면 slots를 주지 않고(지금처럼), 그 밖 실패는 slots 'failed'. 보는 중이 아니면 지금 그대로.
- `rebook.ts`: 대상 = `shownStatus(row) === 'came' && (row.mark ? row.mark.charted : !!row.chart) && day ≤ today − 14`, 다시 예약 = `row.mark ? row.mark.rebook : (지금 찾기)`.
- `CalendarSection.tsx`: `rebookShown = !useReadOnly()`를 없애 늘 보인다(머리 주석의 보는 중 숨김 문장도 고침).
- `viewKey.ts`: `VIEW_READ_RPCS`에 `'admin_calendar_rows'`.
- admin-view AC-8008.2의 '보는 중 다시 예약·예약 빈자리 숨김'은 이 기능이 바꾼다(ADR-046 바뀜). 그 숨김을 보던 `viewMode.test.tsx` 시험은 TASK-4가 지우고, 새 동작은 TASK-5의 `viewMode.calendar.test.tsx`가 본다(두 작업이 같은 시험 파일을 고치지 않게).

## 결정과 트레이드오프
- **열쇠 고리 표 하나**: 기간마다·칸마다 한 줄이라 병원마다 50줄을 넘지 않는다. 달 번호 고리(m01~m12)는 한 해 뒤 같은 줄을 덮어 지울 일이 없다. 대신 몸의 span으로 어느 해 달인지 본다.
- **칸 다섯으로 나눔**: 원장님별 진료(rx)가 커서(1MB 한도) 다른 칸과 나누고, 메모리 전체 값(dropoff·values)과 기간 없는 보고 숫자는 all 한 줄씩. 한 열쇠의 칸 셋은 한 요청이라 같이 바뀐다.
- **매일 6달 · 달마다 2년**: 매일 2년을 읽으면 아침 첫 열기가 길어진다(사용자 결정). 그래서 q12m은 이번 달 날이 없고, wide는 2년 메모리 값이다(그 병원 화면의 값은 불러온 범위마다 다르다 — 가장 긴 범위를 고름).
- **화면 값 그대로 저장**: Worker 답을 그대로 두면 관리자 화면이 같은 칸 코드로 그린다. 새 셈 코드가 없다. 대신 모양 검사가 길다(칸마다 정확히).
- **신환 1명당**: 5명 미만 조합은 Worker가 이미 '그 밖'으로 합친 값 그대로(사용자 "그대로 보기"). 동네만 5명 미만 접기(지금 달 칸 규칙과 같은 뜻), 보험·연령대는 이름이 사람을 가리키지 않아 그대로.
- **확인 필요도 저장**: 지금 통계 저장은 확인 필요면 저장하지 않지만 통째 저장은 경고와 함께 둔다(사용자). 그래서 앞 일이 `E-BIT-DATA-UNSURE`로 멈춰도 통째 저장 일은 한다.
- **firstToday에만**: 5분 한도에 빠지면 다음 날 이어 한다(주사치료 현황과 같음). 실패가 계속돼도 하루 한 번만 읽는다.
- **보는 중만 읽음**: 그 병원 비트 없는 PC에서도 읽을 수 있지만 상태 줄·빈 상자 흐름이 달라 이번에는 하지 않는다.
- **빈 상자는 문맥 하나**: 칸마다 빈 상자 갈래가 달라(bitState·RxSplit·Dropoff·PatientValue·Report) BitEmpty 한 곳에서 글을 바꾼다.
- **rebook을 DB가**: 차트번호를 관리자에게 주지 않으려고 같은 규칙을 SQL로 옮긴다. 두 규칙이 어긋나면 AC-4206.3 시험과 RLS 시험이 잡는다.

## 기록 (TASK-2가 docs/ADR.md에 씀)
- **ADR-061: 통계 통째 저장본 — 비트 PC가 기간 단추·달마다 비트 칸 결과를 `stats_snapshots`에 저절로 두고 관리자 보는 의원이 그 병원 화면과 같이 본다**. 맥락(사용자 2026-12-03 밤 두 말) · 결정(표·열쇠·칸·한도, 매일/달마다 일정과 읽는 범위, sig·새것 유지 트리거, 오래됨 규칙, 확인 필요 경고와 저장, 신환 1명당·동네 접기 — 저장본은 동네(시·동) 5명 미만 줄만 '그 밖'으로 접고 보험·연령대 5명 미만 줄은 그대로 둔다(그 병원 화면과 같게, 이름이 사람을 가리키지 않음), 데스크 함수 둘과 만든 줄 읽기, 보는 중만 읽음, 예약 다시 예약·빈자리 — `admin_calendar_rows`는 `calendar_counts`처럼 예약 한 건마다 이름 없는 한 줄(시행자·종류·상태·시작·길이·다시 예약 표시, 환자 이름·차트번호·메모 없음)을 주고 다시 예약 표시는 DB 안에서 센다) · 이유(ADR-020 지키며 비트 없는 곳에서 볼 길은 집계를 서버에 두는 것뿐, Worker 답 그대로라 화면 코드 재사용) · 대안(stats_months에 칸 — 필수 칸·트리거 얽힘 / 매일 2년 읽기 — 아침 첫 열기 길어짐 / 원격 불러오기 — 길 없음) · 트레이드오프(저장 때 숫자, q12m 이번 달 없음, 원장님별 작은 수가 서버에, 데스크가 저장본을 쓸 수 있음(ADR-049와 같은 위험), 하루 두 번 더 비트를 읽음).
- ADR-032 · ADR-046 · ADR-047 · ADR-048 끝에 `**바뀜(ADR-061)**:` 한 줄씩: 신환 1명당 기간·달 합계를 저장본에 둠 / 보는 중 예약 다시 예약·빈자리는 이름·차트번호 없이 DB가 센 표시만 / `admin_calendar_rows` 정의자 함수 하나 더 / 마지막 할 일 둘(snap-day·snap-month).
- `src/types/clinicReport.ts` 머리 주석 2줄 "도우미가 읽은 그대로이고 서버로 보내지 않는다(금액·보고 글은 화면 메모리에만 …)" → 보고 글은 화면 메모리에만 두고, 숫자 벌은 저절로 올리기가 통째 저장본(stats-snapshot all/report)에 둔다고 고침.

## 위험 / 미해결 질문
- **실제 크기 모름**: rx 1MB·bit 128KB 한도는 어림이다. 이 PC 비트로 12개월 원장님별 진료 크기를 재기 전(진료 뒤)이라, 넘으면 그 칸만 저장하지 않는다(AC-4202.7). 합친 뒤 실제로 재서 한도를 고칠 수 있다.
- **아침 첫 열기 시간**: 매일 약 7달 한 번 + 달 첫날 23달 한 번 더 읽는다. 5분 한도에 빠지면 다음 날 이어 하고, 관리자 화면에는 오래됨 안내가 보인다.
- **rx-month-once와 같은 파일**: `src/lib/payload/validate.ts`(이 기능은 파일 끝 새 묶음만), `src/lib/autoUpload/plan.ts`·`src/components/autoUpload/runUpload.ts`(새 할 일 두 종류와 그 가지만, 시험은 새 파일 `plan.snapshot.test.ts`·`runUpload.snapshot.test.ts`), `src/types/db.ts`(새 형 하나), `src/components/stats/StatsScreen.tsx`(이 기능은 보는 중 저장본 넣기·상태 줄·상자 문맥·경고 카드), `src/components/stats/viewMode.test.tsx`(이 기능은 저장본 흉내·상자 글·예약 부름 수), `src/components/autoUpload/AutoUpload.tsx`·`AutoUpload.test.tsx`(이 기능은 OWNER·DESK 세 칸과 흉내 한 줄), `src/workers/statsClient.ts`(이 기능은 고치지 않음 — 부르기만). migration 이름은 겹치지 않는다(이 기능 20261204000000·20261204010000, rx-month-once 데스크 SQL 20261204020000_rx_month_once_desk.sql). rx-month-once가 날 payload 처방 줄에 칸을 더하면 저장본 몸에는 영향이 없다(저장본은 날 payload를 담지 않음). `StatsSections.tsx`·`aggregate.ts`는 이 기능이 고치지 않는다. 먼저 합친 쪽 뒤에 다른 쪽이 다시 합치며 같은 함수 안을 겹쳐 고치지 않게 한다.
- **rebook SQL 속도**: 12달 예약 줄마다 14일 안을 찾는다. `calendar_appts`의 (hospital_id, day) 색인을 쓰고 새 색인은 만들지 않는다. 느리면 따로 고친다.
- **2년 메모리의 wide**: 그 병원 화면의 몇 번까지 받나·신환 1명당 달 값은 불러온 범위마다 다르다. 관리자에게는 2년 값이 보인다.
- 열린 질문: 없음(사용자 결정 모두 반영). 크기 한도 조정은 실제로 잰 뒤 정한다.
