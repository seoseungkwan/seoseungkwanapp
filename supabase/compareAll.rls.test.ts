import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { calendarCountRows } from '@/components/stats/calendarCounts'
import { blankSources } from '@/components/stats/board/collect'
import { collectRx } from '@/components/stats/board/collect/rx'
import { OPS_PREV_STAYS, OPS_STAYS } from '@/components/stats/board/fixtures/ops'
import { ptPeriod, ptSaved, ptSources } from '@/components/stats/board/fixtures/patients'
import { PEOPLE_PERIODS, peopleSources } from '@/components/stats/board/fixtures/people'
import { OCT_PERIOD, retentionSources, WIDE_DROPOFF } from '@/components/stats/board/fixtures/retention'
import { revenueTotals } from '@/components/stats/board/fixtures/revenue'
import { RX_TOTALS } from '@/components/stats/board/fixtures/rx'
import { summaryPeriod, summaryTotals } from '@/components/stats/board/fixtures/summary'
import { BOARD_TOTALS_TABS, type BoardTotals, type BoardTotalsTab } from '@/lib/analytics/board'
import { addDays, addMonths, monthOf, monthRange } from '@/lib/analytics/dates'
import { monthTrend, rateSummary } from '@/lib/calendar/counts'
import { validateDayPayload, validateSnapshotRow } from '@/lib/payload/validate'
import type { ApptAuto, ApptStatus, CalCountRow } from '@/types/calendar'
import type { DayPayload } from '@/types/payload'

// 의원 비교에 통계 전부 — 관리자 읽기 함수 둘 admin_snapshot_rows · admin_compare_rows와 자르기 도우미 compare_board_cut
// (spec compare-all REQ-12501~12504, design.md §4). adminCalendarSlots.rls.test.ts와 같은 방법: 진짜 Postgres(PGlite, WASM)에서
// 운영자가 SQL Editor에 붙일 migration 파일을 **지금 모든 migration**(파일 이름 차례) → 이 파일 → 이 파일 그대로 돌린다.
// 실제 Supabase에는 붙지 않는다. Supabase가 미리 갖춘 것(역할·auth·storage)만 흉내 낸다.
// 병원·사람·메일·예약 이름·차트번호·메모·직원·원장님 이름과 숫자는 모두 지어낸 것이다(환자 자료는 없다)
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const read = (rel: string) => readFileSync(fileOf(rel), 'utf-8')
const FILE_NAME = '20261212000000_compare_all.sql'
// 지금 모든 migration(이 파일보다 앞 이름), 파일 이름 차례
const CHAIN_NAMES = readdirSync(fileOf('./migrations/'))
  .filter((name) => name.endsWith('.sql') && name < FILE_NAME)
  .sort()
const PATH = fileOf(`./migrations/${FILE_NAME}`)
// 파일이 아직 없으면 빈 글자로 돌아, 시험마다 '함수가 없다'로 실패한다(무엇이 빠졌는지 시험별로 보인다)
const MIGRATION = existsSync(PATH) ? readFileSync(PATH, 'utf-8') : ''
// 그 뒤 자르기 도우미를 고친 파일(신환 재방문 요일 칸, fresh-weekday AC-16603.1) — 이 파일 두 번 뒤에 넣는다
const WEEKDAY_CUT = read('./migrations/20261219100000_compare_cut_weekday.sql')
// 주석을 뺀 SQL 글자, 그리고 함수 몸통($$ … $$)까지 뺀 글자(맨 위 문장만 본다)
const SQL = MIGRATION.split('\n')
  .map((line) => line.replace(/--.*$/, ''))
  .join('\n')
const TOP = SQL.replace(/\$\$[\s\S]*?\$\$/g, "''")

const SUPABASE_MOCK = `
  create role anon nologin;
  create role authenticated nologin;
  grant usage on schema public to anon, authenticated;
  -- Supabase는 public에 새로 만든 표·함수·순서표에 anon·authenticated 모든 권한을 준다(migration이 거둬야 한다)
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;
  alter default privileges in schema public grant all on sequences to anon, authenticated;

  create schema auth;
  grant usage on schema auth to anon, authenticated;
  create table auth.users (
    id uuid primary key,
    email text,
    last_sign_in_at timestamptz,
    raw_app_meta_data jsonb not null default '{}',
    email_confirmed_at timestamptz
  );
  create function auth.jwt() returns jsonb language sql stable
    as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(auth.jwt() ->> 'sub', '')::uuid $$;
`

// Supabase Storage가 갖춘 것(앞 migration이 바구니 줄과 정책을 더한다). foldername은 Supabase 정의와 같은 뜻
const STORAGE_MOCK = `
  create schema storage;
  grant usage on schema storage to anon, authenticated;
  create table storage.buckets (
    id text primary key,
    name text not null,
    owner uuid,
    created_at timestamptz default now(),
    updated_at timestamptz default now(),
    public boolean default false,
    file_size_limit bigint,
    allowed_mime_types text[]
  );
  create table storage.objects (
    id uuid primary key default gen_random_uuid(),
    bucket_id text references storage.buckets (id),
    name text not null,
    owner uuid default auth.uid(),
    created_at timestamptz default now(),
    updated_at timestamptz default now(),
    metadata jsonb,
    unique (bucket_id, name)
  );
  alter table storage.buckets enable row level security;
  alter table storage.objects enable row level security;
  grant select, insert, update, delete on table storage.buckets, storage.objects to anon, authenticated;
  create function storage.foldername(name text) returns text[] language plpgsql as $$
  declare _parts text[];
  begin
    select string_to_array(name, '/') into _parts;
    return _parts[1:array_length(_parts, 1) - 1];
  end $$;
`

// 관리자 여럿 migration은 붙이기 전에 주 관리자 후보(구글로 들어온 관리자) 하나를 본다 — 운영자 계정을 흉내 낸다(시험 데이터에서는 지워진다)
const OP = '00000000-0000-4000-8000-0000000000ff'
const MULTI_ADMIN_SEED = `
  insert into auth.users (id, email, raw_app_meta_data) values ('${OP}', 'op@fake.test', '{"providers": ["google"]}');
  insert into public.admins (user_id) values ('${OP}');
`

const A = '00000000-0000-4000-8000-0000000000a1' // 관리자, 승인된 병원 HA 원장
const B = '00000000-0000-4000-8000-0000000000b1' // 승인된 병원 HB 원장(관리자 아님)
const V = '00000000-0000-4000-8000-0000000000b2' // 승인된 병원 HV 원장(저장본 변형만)
const D = '00000000-0000-4000-8000-0000000000b3' // 승인된 병원 HD 원장(날 숫자 800일치만)
const C = '00000000-0000-4000-8000-0000000000c1' // 승인 대기 병원 HC 원장
const R = '00000000-0000-4000-8000-0000000000e1' // 거절된 병원 HR 원장
const K = '00000000-0000-4000-8000-0000000000d9' // HB의 데스크(병원 줄 없음)
const E = '00000000-0000-4000-8000-0000000000e9' // 병원 줄도 데스크 줄도 없음
const USERS = [A, B, V, D, C, R, K, E]
const hospitalOf = (user: string) => `10000000-0000-4000-8000-${user.slice(-12)}`
const HA = hospitalOf(A)
const HB = hospitalOf(B)
const HV = hospitalOf(V)
const HD = hospitalOf(D)
const HC = hospitalOf(C)
const HR = hospitalOf(R)
const NOWHERE = '10000000-0000-4000-8000-000000000999' // 없는 병원
const STATUS: Record<string, 'approved' | 'pending' | 'rejected'> = { [A]: 'approved', [B]: 'approved', [V]: 'approved', [D]: 'approved', [C]: 'pending', [R]: 'rejected' }
const emailOf = (user: string) => `u${user.slice(-2)}@fake.test`

type Row = Record<string, unknown>
const SLOW = { timeout: 120_000 }
const NOT_ADMIN = { code: '42501', message: 'not an admin' }
const NO_RIGHT = { code: '42501' } // 실행 권한이 없음(permission denied for function …)
const BAD = { code: '22023', message: 'rows not allowed' }
const UNKNOWN = { code: '22023', message: 'unknown kind' }

// ── 이 파일이 더하는 것(design.md §4) ────────────────────────────────────
const SNAP_FN = 'admin_snapshot_rows(uuid[],text,text)'
const COMPARE_FN = 'admin_compare_rows(text,uuid[],date,date)'
const CUT_FN = 'compare_board_cut(jsonb,text,boolean)'
const NEW_FNS = [SNAP_FN, COMPARE_FN, CUT_FN]
const KINDS = [
  'day_lite', 'day_groups', 'rx_codes', 'rx_picks', 'appt_days', 'ad_costs', 'group_goals', 'doctor_goals', 'material_costs', 'work_plans', 'work_changes', 'work_leaves',
] as const
type Kind = (typeof KINDS)[number]
const PERIOD_KEYS = ['q7d', 'q30d', 'q90d', 'q12m', 'ytd', 'm01', 'm02', 'm03', 'm04', 'm05', 'm06', 'm07', 'm08', 'm09', 'm10', 'm11', 'm12']
const MONTH_KEYS = PERIOD_KEYS.filter((key) => key.startsWith('m'))
const PERIOD_BOARDS = [...BOARD_TOTALS_TABS.map((tab) => `board:${tab}`), 'board:names']
const MONTH_BOARDS = ['board:retention', 'board:rx', 'board:people', 'board:ops']

// ── 알아볼 가짜 글(답에 나오면 안 되는 것) ─────────────────────────────────
const SECRET = {
  patient: '표시환자이름',
  chart: '9182736450',
  memo: '표시예약메모',
  therapist: '표시시행자',
  mark: '㉿',
  staff: '표시직원이름',
  phone: ['010', '9182', '7364'].join(''),
  address: '표시주소',
  account: '918273-64-5566',
  staffMemo: '표시직원메모',
  changeMemo: '표시근무메모',
  leaveMemo: '표시휴가메모',
  person: '표시사람이름',
  item: '표시물품이름',
  vendor: '표시거래처',
  category: '표시분류',
}
const DOCTORS = ['원장 A', '원장 B'] // 저장본 시험 자료(fixtures/people.ts)의 원장님 이름

// ── 날 숫자 ──────────────────────────────────────────────────────────────
const FROM = '2026-01-01'
const TO = '2026-11-30'
const G1 = 't0123456789abcdef'
const G2 = 'tfedcba9876543210'
const FILL_CODES = ['AA01', 'BB02', 'CC03', 'MM07', 'PP09', 'SS11', 'ZZ99']

/** 모든 선택 칸이 찬 날 줄. 같은 코드가 대소문자를 바꿔 나오고(5일째부터 소문자) 이름도 바뀐다. 이름이 빈 코드도 있다 */
function dayPayload(day: string, i: number): DayPayload {
  const dosu = i >= 5 ? 'ds060' : 'DS060'
  const rx: DayPayload['rx'] = [
    { code: dosu, name: i < 3 ? '도수 옛 이름' : `도수 새 이름 ${i % 4}`, type: i < 3 ? '옛 종류' : '이학', patients: 6 + (i % 3), newPatients: 2, returning: 4, once: 0, monthOnce: 1, onceDoctors: [{ name: DOCTORS[0]!, newPatients: 2, once: 1 }] },
    { code: '641900010', name: '', type: '', patients: 3, newPatients: 1, returning: 1 },
    ...FILL_CODES.filter((_, k) => (i + k) % 2 === 0).map((code, k) => ({ code, name: `${code} 이름 ${i}`, type: '주사', patients: 1 + k, newPatients: 0, returning: 1 })),
  ]
  return {
    schemaVersion: 2,
    quality: 'valid',
    day,
    partial: false,
    totals: { patients: 40 + (i % 5), newPatients: 3, first90: 2, returning: 35 + (i % 5), unknown: 0 },
    rx,
    groups: [
      { id: G1, patients: 6 + (i % 3), newPatients: 2, returning: 4 },
      { id: G2, patients: 3, newPatients: 1, returning: 1 },
    ],
    revisit: { cohort: 2, within7: 1, within14: 1, within30: 2, after30: 0 },
    again: { ready: [true, false, false], rx: [{ code: dosu, starts: 2, back: [1, null, null], more: [1, null, null] }] },
    sunap: { visits: 40, first_n: 3, d90_n: 2, ret_n: 35, block_n: 6, pt_n: 20, first_block: 1, d90_block: 1, ret_block: 4 },
    monthOnceTo: monthRange(monthOf(day)).to,
    pickOnce: { key: G1, newPatients: 2, once: 1, doctors: [{ name: DOCTORS[1]!, newPatients: 2, once: 1 }] },
  }
}
const daysOf = (from: string, n: number) => Array.from({ length: n }, (_, i) => dayPayload(addDays(from, i), i))
const SEED_DAYS = daysOf('2026-11-01', 12)
const LONG_FROM = addDays(TO, -800) // 801일치(800일 한도를 하나 넘는 날까지 줄이 있다)
const LONG_DAYS = daysOf(LONG_FROM, 801)

// ── 저장본 ──────────────────────────────────────────────────────────────
type Json = Record<string, unknown>
const clone = <T>(value: T): T => structuredClone(value)

/** 일곱 탭이 다 찬 합계(통계 탭 시험 자료에서). 시행자 나눔과 놓친 환자는 여기서 채운다 */
function fullTotals(): BoardTotals {
  const people = clone(peopleSources(PEOPLE_PERIODS.last).totals!.people!)
  people.staff = [{ staff: SECRET.therapist, n: 12, amount: 840_000, groups: { [G1]: 8, [G2]: 4 } }]
  // 이 시험 자료 기간에는 놓친 환자가 없어 그 칸만 채운다
  const retention = clone(retentionSources(OCT_PERIOD, { third: true }).totals!.retention!)
  retention.lost = { all: { [G1]: 3 }, byDoc: { 'd:D1': { [G1]: 3 } } }
  const visits = { n: 3, wd: [1, 1, 0, 0, 0, 1, 0], mn: [[1, 53, 1], [2, 57, 1], [6, 143, 1]] }
  const hour = { n: 1, wd: [1, 0, 0, 0, 0, 0, 0], hr: [[1, 8, 1]] }
  return clone({
    v: 1,
    summary: summaryTotals(),
    revenue: revenueTotals('q30d').revenue,
    patients: ptSources(ptPeriod('q30d')).totals!.patients,
    retention,
    rx: RX_TOTALS,
    people,
    ops: {
      arrivals: { open: [1, 1, 0, 0, 0, 1, 0], all: visits, byDoc: { 'd:01': visits }, byRx: { [G1]: hour, 'code:MM042': hour }, byDocRx: { 'd:01': { [G1]: hour } } },
      prevArrivals: { open: [0, 1, 0, 0, 0, 0, 0], all: visits, byDoc: { 'd:01': visits }, byRx: { [G1]: 1 }, byDocRx: { 'd:01': { [G1]: 1 } } },
      appts: { visits: 50, booked: 40, noshow: 3, lost: 49_000, lead: [10, 9, 8, 7, 6] },
      prevAppts: { visits: 45, booked: 30, noshow: 2, lost: null, lead: [6, 6, 6, 6, 6] },
      stays: OPS_STAYS,
      prevStays: OPS_PREV_STAYS,
    },
  } as unknown as BoardTotals)
}
const FULL = fullTotals()

/** 앞 기간 칸(prev…)을 모두 null로 */
function withoutPrev(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutPrev)
  if (typeof value !== 'object' || value === null) return value
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, /^prev/.test(key) ? null : withoutPrev(item)]))
}
function changed(change: (totals: BoardTotals) => void): BoardTotals {
  const totals = clone(FULL)
  change(totals)
  return totals
}
/** AC-12502.3의 board 몸 변형: 다 참 · 앞 기간 없음 · 머문 시간 칸이 없는 옛 줄 · 부위 칸 null · 탭 안 빈 칸 · 세지 못한 탭 */
const VARIANTS: [string, BoardTotals][] = [
  ['일곱 탭이 다 참', FULL],
  ['앞 기간 없음', withoutPrev(FULL) as BoardTotals],
  [
    '머문 시간 칸이 없는 옛 줄',
    changed((t) => {
      delete t.ops!.stays
      delete t.ops!.prevStays
    }),
  ],
  [
    '부위 칸이 null',
    changed((t) => {
      t.rx!.all.dx = null
      for (const set of Object.values(t.rx!.byDoc)) set.dx = null
    }),
  ],
  [
    '탭 안의 빈 칸',
    changed((t) => {
      t.summary!.week = null
      t.people!.long = null
      t.retention!.follow = {}
      t.rx!.cohort = null
      t.ops!.arrivals = null
      t.ops!.appts = null
      t.ops!.stays = null
    }),
  ],
  [
    '요일 칸이 없는 옛 줄',
    changed((t) => {
      delete t.retention!.freshWd
    }),
  ],
  ['탭을 모두 세지 못함', { v: 1, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null, ops: null }],
]

// design.md §4-3 '남기는 것 · 비우는 것 · 빈 모양' 표를 그대로 옮긴 기대 값(SQL과 따로 적는다)
const NO_SPLIT = { byRx: {}, byDoc: {}, byDocRx: {} }
const NO_PAIRS = { base: {}, pairs: {} }
const NO_PEER = { visits: null, newPatients: null, revenuePerVisit: null, revisit30: null, onceRate: null, perDay: null }
type Pair<T> = { cur: T; prev: T | null }
const both = <T,>(pair: Pair<T>, cut: (one: T) => unknown) => ({ cur: cut(pair.cur), prev: pair.prev === null ? null : cut(pair.prev) })
const mapValues = <T,>(record: Record<string, T>, cut: (one: T) => unknown) => Object.fromEntries(Object.entries(record).map(([key, one]) => [key, cut(one)]))

const PERIOD_CUT: { [T in BoardTotalsTab]: (tab: NonNullable<BoardTotals[T]>) => unknown } = {
  summary: (t) => ({ ...t, docs: [] }),
  revenue: (t) => ({ ...t, ...NO_SPLIT }),
  patients: (t) => ({ ...t, ...NO_SPLIT, doc: { all: t.doc.all, byDoc: {} } }),
  retention: (t) => ({
    ...t,
    fresh: both(t.fresh, (one) => ({ ...one, ...NO_SPLIT })),
    again: both(t.again, (one) => ({ ...one, byDoc: {} })),
    gaps: { ...t.gaps, byDoc: {} },
    dropoff: { ...t.dropoff, byDoc: {} },
    follow: mapValues(t.follow, (one) => ({ ...one, ...NO_SPLIT })),
    fates: both(t.fates, (one) => ({ ...one, byRx: {} })),
    lost: { ...t.lost, byDoc: {} },
    keep: { cur: t.keep.cur, prev: t.keep.prev === null ? null : { ...t.keep.prev, byDoc: {}, byGrp: {} } },
    // 요일 칸(fresh-weekday AC-16603.1): 원장님 나눔만 비운다. 옛 줄에는 만들지 않는다
    ...(t.freshWd === undefined ? {} : { freshWd: both(t.freshWd, (one) => ({ ...one, byDoc: {} })) }),
  }),
  rx: (t) => ({ ...t, byDoc: {} }),
  people: (t) => ({ docs: t.docs, rx: {}, long: t.long, hours: { docs: t.hours.docs, rx: {} }, once: { all: t.once.all, rx: {} }, inj: t.inj, staff: [] }),
  ops: (t) => ({ ...t, arrivals: t.arrivals === null ? null : { ...t.arrivals, ...NO_SPLIT }, prevArrivals: t.prevArrivals === null ? null : { ...t.prevArrivals, ...NO_SPLIT } }),
}
const MONTH_CUT = {
  retention: (t: NonNullable<BoardTotals['retention']>) => ({
    fresh: { cur: { all: { n: 0, d7: 0, d14: 0, d30: 0, later: 0 }, ...NO_SPLIT }, prev: null },
    again: { cur: { all: {}, byDoc: {} }, prev: null },
    gaps: { all: {}, byDoc: {} },
    dropoff: { all: [], byDoc: {} },
    follow: mapValues(t.follow, (one) => ({ ...one, ...NO_SPLIT })),
    fates: { cur: { all: [], byRx: {} }, prev: null },
    flow: t.flow,
    cohort: t.cohort,
    lost: { all: {}, byDoc: {} },
    keep: { cur: { all: { n: 0, kept: 0 }, byDoc: {}, byGrp: {} }, prev: null },
    comeBack: { cur: { n7: 0, k7: 0, n14: 0, k14: 0, n30: 0, k30: 0 }, prev: null },
  }),
  rx: (t: NonNullable<BoardTotals['rx']>) => ({ cohort: t.cohort, all: { lines: {}, plain: t.all.plain, together: NO_PAIRS, flow: NO_PAIRS, dx: null }, byDoc: {} }),
  people: (t: NonNullable<BoardTotals['people']>) => ({ docs: t.docs, rx: {}, long: null, hours: { docs: [], rx: {} }, once: { all: t.once.all, rx: {} }, inj: t.inj, staff: [] }),
  ops: (t: NonNullable<BoardTotals['ops']>) => ({ arrivals: null, prevArrivals: null, appts: t.appts, prevAppts: null }),
}
const NAMES_CUT = {
  summary: (t: NonNullable<BoardTotals['summary']>) => ({ peer: NO_PEER, week: null, docs: t.docs }),
  people: (t: NonNullable<BoardTotals['people']>) => ({ docs: t.docs, rx: {}, long: null, hours: { docs: [], rx: {} }, once: { all: [], rx: {} }, inj: [], staff: [] }),
}
/** 그 조각으로 와야 하는 합계 */
function cutOf(totals: BoardTotals, part: string, months: boolean): Json {
  const rules = (part === 'board:names' ? NAMES_CUT : months ? MONTH_CUT : PERIOD_CUT) as Partial<Record<BoardTotalsTab, (tab: unknown) => unknown>>
  const tabs = BOARD_TOTALS_TABS.map((tab) => {
    const picked = part === 'board:names' ? rules[tab] !== undefined : part === `board:${tab}`
    return [tab, !picked || totals[tab] === null ? null : rules[tab]!(totals[tab])]
  })
  return { v: 1, ...Object.fromEntries(tabs) }
}

const AS_OF = '2026-12-04'
const SIG = 's0123456789abcdef'
const ALL_SPAN = { from: '2025-01-01', to: '2026-12-04', prevFrom: null, prevTo: null }
/** 그 열쇠로 맞는 센 기간(오늘 2026-12-05 기준, m12는 작년 12월) */
function spanOf(key: string) {
  if (key === 'all') return ALL_SPAN
  if (key.startsWith('m')) {
    const month = `${key === 'm12' ? '2025' : '2026'}-${key.slice(1)}`
    const { from, to } = monthRange(month)
    const prev = monthRange(addMonths(month, -1))
    return { from, to, prevFrom: prev.from, prevTo: prev.to }
  }
  if (key === 'ytd') return { from: '2026-01-01', to: TO, prevFrom: '2025-01-01', prevTo: '2025-11-30' }
  return { from: '2026-11-05', to: '2026-12-04', prevFrom: '2026-10-06', prevTo: '2026-11-04' }
}
const PEOPLE_SRC = peopleSources(PEOPLE_PERIODS.last)
// Block 전환 아홉 칸은 앱 검사에 맞는 값으로(세 나눔의 합 = 내원)
const RATES = { visits: 10, first_n: 2, d90_n: 1, ret_n: 7, block_n: 3, pt_n: 4, first_block: 1, d90_block: 0, ret_block: 2 }
const BIT_BODY = { ...PEOPLE_SRC.bit!, sunap: RATES, sunapDoctors: { rows: DOCTORS.map((label, k) => ({ code: `0${k + 1}`, label, rates: RATES })), total: RATES } }
const RX_BODY = { v: 1, doctorRx: PEOPLE_SRC.doctorRx, lines: PEOPLE_SRC.lines }
const SPLIT_BODY = { v: 1, split: ptSaved(ptPeriod('q30d').range, ptPeriod('q30d').prev).split }
const WIDE_BODY = { v: 1, dropoff: WIDE_DROPOFF, values: null }
const REPORT_BODY = { v: 1, daily: [], monthly: [], note: '표시보고숫자' }
type SnapSeed = { key: string; part: string; body: unknown }
/** 달마다 다른 값이 되게 흐름 칸 하나를 달 번호로 바꾼 board 몸 */
const monthBody = (key: string) => ({ v: 1, totals: changed((t) => void (t.ops!.appts = { ...t.ops!.appts!, noshow: Number(key.slice(1)) })) })
const SNAPS: SnapSeed[] = [
  { key: 'm11', part: 'bit', body: BIT_BODY },
  { key: 'm11', part: 'split', body: SPLIT_BODY },
  { key: 'm11', part: 'rx', body: RX_BODY },
  ...MONTH_KEYS.map((key) => ({ key, part: 'board', body: monthBody(key) })),
  { key: 'q30d', part: 'bit', body: BIT_BODY },
  { key: 'q30d', part: 'rx', body: RX_BODY },
  { key: 'q30d', part: 'board', body: { v: 1, totals: FULL } },
  { key: 'all', part: 'wide', body: WIDE_BODY },
  { key: 'all', part: 'report', body: REPORT_BODY },
]

// ── 심기(운영자 = superuser, RLS를 건너뛴다) ───────────────────────────────
let db: PGlite // 지금 사슬 → 이 파일 → 이 파일
type Shape = Awaited<ReturnType<typeof shapeOf>>
let before: Shape
let first: Shape
let second: Shape
let preCounts: Record<string, number>
let postCounts: Record<string, number>

async function migrate(target: PGlite) {
  await target.exec(SUPABASE_MOCK)
  await target.exec(STORAGE_MOCK)
  for (const name of CHAIN_NAMES) {
    if (name === '20261122000000_multi_admin.sql') await target.exec(MULTI_ADMIN_SEED)
    await target.exec(read(`./migrations/${name}`))
  }
}
async function operator() {
  await db.exec('reset role; reset request.jwt.claims; reset request.headers')
}
/** 그 사용자로 로그인한 것처럼(JWT의 sub·email) */
async function become(user: string) {
  await operator()
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: user, email: emailOf(user) })])
  await db.exec('set role authenticated')
}
async function becomeAnon() {
  await operator()
  await db.exec('set role anon')
}
async function rows(sql: string, params: unknown[] = []) {
  return (await db.query<Row>(sql, params)).rows
}

async function putDays(h: string, days: readonly DayPayload[]) {
  await db.query(
    `insert into public.stats_days (hospital_id, day, partial, source, payload)
     select $1, (p ->> 'day')::date, (p ->> 'partial')::boolean, 'bit', p from jsonb_array_elements($2::jsonb) as p`,
    [h, JSON.stringify(days)],
  )
}
async function putSnaps(h: string, snaps: readonly SnapSeed[]) {
  for (const { key, part, body } of snaps) {
    await db.query(`insert into public.stats_snapshots (hospital_id, period_key, part, as_of, span, sig, body) values ($1, $2, $3, $4, $5, $6, $7)`, [
      h,
      key,
      part,
      AS_OF,
      JSON.stringify(spanOf(key)),
      SIG,
      JSON.stringify(body),
    ])
  }
}

type Appt = { day: string; kind: [string, string]; status?: ApptStatus; auto?: ApptAuto; moved?: boolean; times?: number }
const KIND_DOSU: [string, string] = ['dosu', '도수']
const KIND_INJ: [string, string] = ['inj', '주사']
// 같은 날 · 같은 종류가 상태 · 도착 표시 · 날짜 바꿈마다 갈린다. times = 똑같은 예약이 몇 건인지
const APPTS: Appt[] = [
  { day: '2026-11-04', kind: KIND_INJ, status: 'came' },
  { day: '2026-10-02', kind: KIND_DOSU, status: 'auto', auto: 'noshow', times: 2 },
  { day: '2026-10-02', kind: KIND_DOSU, status: 'auto', auto: 'came', times: 3 },
  { day: '2026-10-02', kind: KIND_DOSU, status: 'auto' },
  { day: '2026-10-02', kind: KIND_DOSU, status: 'auto', moved: true },
  { day: '2026-10-02', kind: KIND_DOSU, status: 'cancel' },
  { day: '2026-10-02', kind: KIND_INJ, status: 'auto', auto: 'came' },
  { day: '2026-11-04', kind: KIND_DOSU, status: 'noshow', moved: true, times: 2 },
  { day: '2026-11-04', kind: ['dosu', '도수60'], status: 'came', times: 4 }, // 종류 이름을 바꾼 뒤
  { day: '2026-11-04', kind: KIND_DOSU, status: 'came' },
  { day: '2026-12-01', kind: KIND_DOSU, status: 'came' }, // 기간 밖
]
const PICKS = [
  ['ds060', '도수치료 60분'], ['ZZ99', '신경차단'], ['AA01', '체외충격파'], ['MM07', '물리치료'], ['BB02', '주사 나'], ['CC03', ''], ['SS11', '주사 사'], ['641900010', '주사약'],
] as const
const AD_MONTHS = ['2026-01', '2026-02', '2026-04', '2026-05', '2026-07', '2026-09', '2026-10', '2026-11']
const GOAL_GROUPS = Array.from({ length: 8 }, (_, i) => `t${String(9 - i).repeat(16)}`)
const DOCTOR_GOALS = ['2026-08', '2026-09', '2026-10', '2026-11'].flatMap((month) => DOCTORS.map((doctor, k) => ({ month, doctor, visits: 300 + k, new_patients: k === 0 ? 20 : null, revenue: 30_000_000 })))
const WEEK = Array.from({ length: 7 }, (_, i) => (i < 5 ? { s: 540, e: 1080, ls: 780, le: 840 } : null))
const staffId = (h: string, n: number) => `5000000${n}-0000-4000-8000-${h.slice(-12)}`
const STAFF = [1, 2, 3, 4]

/** 한 병원의 모든 종류를 여덟 줄 넘게 */
async function seedHospital(h: string) {
  await putDays(h, SEED_DAYS)
  await putSnaps(h, SNAPS)
  for (const [code, name] of PICKS) await db.query(`insert into public.stats_rx_picks (hospital_id, code, name) values ($1, $2, $3)`, [h, code, name])
  for (const a of APPTS) {
    for (let i = 0; i < (a.times ?? 1); i += 1) {
      await db.query(
        `insert into public.calendar_appts (hospital_id, day, start_min, len_min, name, chart, staff_id, staff_name, staff_mark, kind_id, kind_name, memo, status, auto, orig_day, orig_start, g_title, g_note)
         values ($1, $2, 600, 30, $3, $4, 's1', $5, $6, $7, $8, $9, $10, $11, $12, $13, $3, $9)`,
        [h, a.day, SECRET.patient, SECRET.chart, SECRET.therapist, SECRET.mark, a.kind[0], a.kind[1], SECRET.memo, a.status ?? 'auto', a.auto ?? null, a.moved ? addDays(a.day, -1) : null, a.moved ? 540 : null],
      )
    }
  }
  for (const [i, month] of AD_MONTHS.entries()) await db.query(`insert into public.stats_ad_costs (hospital_id, month, amount) values ($1, $2, $3)`, [h, month, 900_000 + i])
  for (const [i, grp] of GOAL_GROUPS.entries()) await db.query(`insert into public.stats_group_goals (hospital_id, grp, weekly) values ($1, $2, $3)`, [h, grp, 10 + i])
  for (const g of DOCTOR_GOALS) {
    await db.query(`insert into public.stats_doctor_goals (hospital_id, month, doctor, visits, new_patients, revenue) values ($1, $2, $3, $4, $5, $6)`, [h, g.month, g.doctor, g.visits, g.new_patients, g.revenue])
  }
  const [category] = await rows(`insert into public.inventory_categories (hospital_id, name) values ($1, $2) returning id`, [h, SECRET.category])
  const item = (name: string, bitCode: string | null, price: number | null, hidden = false) =>
    db.query(`insert into public.inventory_items (hospital_id, category_id, name, unit, vendor, unit_price, bit_code, hidden) values ($1, $2, $3, '개', $4, $5, $6, $7)`, [h, category!.id, name, SECRET.vendor, price, bitCode, hidden])
  for (const [i, code] of ['pt01', 'IJ01', 'SW01', 'ab10', 'AB11', 'zz90', '641900010', 'MT01'].entries()) await item(`${SECRET.item}${i}`, code, 100 * (i + 1))
  await item(`${SECRET.item}숨김`, 'HID1', 999_001, true)
  await item(`${SECRET.item}단가없음`, 'NOP1', null)
  await item(`${SECRET.item}코드없음`, null, 999_002)
  for (const n of STAFF) {
    const id = staffId(h, n)
    await db.query(
      `insert into public.staff_members (id, hospital_id, name, job, employment, hired_on, phone, address, bank, account_no, memo)
       values ($1, $2, $3, '물리치료사', 'regular', '2024-01-02', $4, $5, '표시은행', $6, $7)`,
      [id, h, `${SECRET.staff}${n}`, SECRET.phone, SECRET.address, SECRET.account, SECRET.staffMemo],
    )
    for (const from of ['2026-06-01', '2024-01-02']) {
      await db.query(`insert into public.staff_week_plans (hospital_id, staff_id, from_day, week, sat_rotation) values ($1, $2, $3, $4, $5)`, [h, id, from, JSON.stringify(WEEK), n % 2 === 0 ? '1-3' : 'every'])
    }
    await db.query(`insert into public.staff_day_changes (hospital_id, staff_id, day, start_min, end_min, lunch_from, lunch_to, memo) values ($1, $2, '2026-11-09', 600, 900, 720, 780, $3)`, [h, id, SECRET.changeMemo])
    await db.query(`insert into public.staff_day_changes (hospital_id, staff_id, day, memo) values ($1, $2, '2026-11-03', $3)`, [h, id, SECRET.changeMemo])
    const leave = (day: string, kind: string, part: string | null, paid: boolean) =>
      db.query(`insert into public.staff_leaves (hospital_id, group_id, staff_id, day, kind, part, paid, memo) values ($1, gen_random_uuid(), $2, $3, $4, $5, $6, $7)`, [h, id, day, kind, part, paid, SECRET.leaveMemo])
    await leave('2026-11-20', 'maternity', null, true)
    await leave('2026-11-10', 'unpaid', null, false)
    await leave('2026-11-12', 'half', 'am', true) // 반차 — 오지 않는다
  }
  await db.query(`insert into public.sunap_edits (hospital_id, work_date, chart, field, value) values ($1, '2026-11-09', $2, 'note', $3)`, [h, SECRET.chart, JSON.stringify(SECRET.memo)])
}

/** 사용자·병원·관리자·데스크와 모든 자료. 시험은 읽기만 한다(바꾸는 시험은 HV 저장본 하나와 예약 종류 null 하나뿐) */
async function seed() {
  await operator()
  await db.exec('truncate auth.users cascade')
  for (const user of USERS) {
    await db.query('insert into auth.users (id, email) values ($1, $2)', [user, emailOf(user)])
    const status = STATUS[user]
    if (status === undefined) continue
    await db.query(`insert into public.hospitals (id, owner_id, name, applicant_name, email, status) values ($1, $2, '표시의원이름', $3, $4, $5)`, [hospitalOf(user), user, SECRET.person, emailOf(user), status])
  }
  await db.query('insert into public.admins (user_id) values ($1)', [A])
  await db.query(`insert into public.hospital_members (hospital_id, email) values ($1, $2)`, [HB, emailOf(K)])
  for (const h of [HB, HA, HC, HR]) await seedHospital(h)
  await putSnaps(HV, [...['q30d', 'm11'].map((key) => ({ key, part: 'board', body: { v: 1, totals: FULL } }))])
  await putDays(HD, LONG_DAYS)
}

// 이 파일이 손댈 수 있는 것 전부: public 표의 칸·제약·권한(표·칸·순서표)·트리거·색인, 모든 정책, public 함수
async function shapeOf(target: PGlite) {
  await target.exec('reset role; reset request.jwt.claims; reset request.headers')
  const q = async (sql: string) => (await target.query<Row>(sql)).rows
  return {
    columns: await q(
      `select table_name, column_name, data_type, udt_name, is_nullable, column_default from information_schema.columns
       where table_schema = 'public' order by 1, ordinal_position`,
    ),
    constraints: await q(
      `select conrelid::regclass::text as tbl, conname, pg_get_constraintdef(oid) as def from pg_constraint
       where connamespace = 'public'::regnamespace order by 1, 2`,
    ),
    access: await q(
      `select c.relname, c.relrowsecurity, (select array_agg(item::text order by item::text) from unnest(c.relacl) item) as acl,
              (select array_agg(a.attname || ':' || coalesce(a.attacl::text, '') order by a.attnum) from pg_attribute a
                where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped) as columns
       from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'S') order by 1`,
    ),
    indexes: await q(`select tablename, indexname, indexdef from pg_indexes where schemaname = 'public' order by 1, 2`),
    policies: await q(
      `select schemaname, tablename, policyname, cmd, permissive, roles::text[] as roles, qual, with_check from pg_policies order by 1, 2, 3`,
    ),
    triggers: await q(
      `select tgrelid::regclass::text as tbl, tgname, pg_get_triggerdef(oid) as def from pg_trigger where not tgisinternal order by 1, 2`,
    ),
    functions: await q(
      `select p.oid::regprocedure::text as fn, pg_get_functiondef(p.oid) as def, p.prosecdef as definer, p.proconfig as config,
              p.provolatile as volatile, l.lanname as lang, pg_get_function_result(p.oid) as result,
              (select array_agg(item::text order by item::text) from unnest(p.proacl) item) as acl
       from pg_proc p join pg_language l on l.oid = p.prolang where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' order by 1`,
    ),
  }
}
/** 모든 표(public · auth)의 줄 수 */
async function tableCounts(): Promise<Record<string, number>> {
  await operator()
  const tables = await rows(`select schemaname, tablename from pg_tables where schemaname in ('public', 'auth') order by 1, 2`)
  const counts: Record<string, number> = {}
  for (const { schemaname, tablename } of tables) {
    const [found] = await rows(`select count(*)::int as n from ${schemaname as string}.${tablename as string}`)
    counts[`${schemaname as string}.${tablename as string}`] = found!.n as number
  }
  return counts
}

const bare = (name: unknown) => String(name).replace(/^public\./, '')
const fnOf = (shape: Shape, fn: string) => shape.functions.find((f) => bare(f.fn) === fn)
const aclHas = (acl: unknown, role: string) => ((acl as string[] | null) ?? []).some((item) => item.startsWith(`${role}=`) && /=[^/]*X/.test(item))
/** 이 파일이 더한 것(함수 셋)을 뺀 모양 */
const withoutThis = (shape: Shape): Shape => ({ ...shape, functions: shape.functions.filter((f) => !NEW_FNS.includes(bare(f.fn))) })

// ── 부르기(지금 역할로). tail = 쪽 나누기 ──────────────────────────────────
type Answer = { hospital_id: string; row: Json }
const uuids = (ids: readonly string[] | null) => (ids === null ? null : `{${ids.join(',')}}`)
const snapshotRows = async (ids: readonly string[] | null, key: string | null, part: string | null, tail = '') =>
  (await rows(`select hospital_id, "row" from public.admin_snapshot_rows($1::uuid[], $2, $3) ${tail}`, [uuids(ids), key, part])) as unknown as Answer[]
const compareRows = async (kind: string | null, ids: readonly string[] | null, from: string | null = FROM, to: string | null = TO, tail = '') =>
  (await rows(`select hospital_id, "row" from public.admin_compare_rows($1, $2::uuid[], $3::date, $4::date) ${tail}`, [kind, uuids(ids), from, to])) as unknown as Answer[]
const rowsOnly = (found: readonly Answer[]) => found.map((one) => one.row)
const totalsOf = (one: Answer) => (one.row.body as { totals: Json }).totals
/** 앱이 저장본 줄을 받는 길과 같은 검사(lib/storage/snapshots.ts savedOf) */
const checkSnap = ({ row }: Answer) => validateSnapshotRow({ key: row.period_key, part: row.part, asOf: row.as_of, span: row.span, sig: row.sig, body: row.body })
const keysOf = (row: Json) => Object.keys(row).sort()

beforeAll(async () => {
  db = await PGlite.create()
  await migrate(db)
  await seed()
  before = await shapeOf(db)
  preCounts = await tableCounts()
  await operator()
  await db.exec(MIGRATION)
  first = await shapeOf(db)
  await db.exec(MIGRATION)
  second = await shapeOf(db)
  await db.exec(WEEKDAY_CUT)
  postCounts = await tableCounts()
}, 300_000)

afterAll(async () => {
  await db.close()
})

describe('AC-12501.1 파일 · 사슬 · 두 번 붙여도 되는 문장 · 함수 셋만 더함', SLOW, () => {
  it('AC-12501.1: 시험 사슬은 이 파일보다 앞인 migration 모두이고, 머리 주석에 실행 · 먼저 · 두 번 · 관문 · 무엇을 왜 · 권한 · 명세 번호가 있다', () => {
    for (const name of [
      '20261103000000_rx_picks.sql',
      '20261117010000_calendar.sql',
      '20261121000000_staff.sql',
      '20261121100000_inventory.sql',
      '20261124000000_admin_view.sql',
      '20261204000000_stats_snapshots.sql',
      '20261206000000_stats_board.sql',
      '20261210100000_stats_stay_codes.sql',
    ]) {
      expect(CHAIN_NAMES).toContain(name)
    }
    expect(MIGRATION).not.toBe('')
    expect(MIGRATION).not.toContain('\r')
    expect(MIGRATION.endsWith('\n')).toBe(true)
    const lines = MIGRATION.split('\n')
    const head = lines.slice(0, lines.findIndex((line) => !/^(--|\s*$)/.test(line))).join('\n')
    for (const word of [
      'admin_snapshot_rows',
      'admin_compare_rows',
      'compare_board_cut',
      'compare-all',
      'REQ-12501',
      '실행: 운영자가 Supabase 관리 화면 → SQL Editor에 이 파일 전체를 붙여 한 번 실행한다',
      '20261028000000_auth.sql',
      '20261124000000_admin_view.sql',
      '20261204000000_stats_snapshots.sql',
      '20261206000000_stats_board.sql',
      '두 번 붙여 넣어도 그대로다',
      '관문: 이 파일을 먼저 붙여 넣고 그다음 사이트에 올린다',
      '무엇을 왜',
      '권한:',
    ]) {
      expect(head, word).toContain(word)
    }
  })

  it('AC-12501.1: 맨 위 문장은 함수 셋 바꿔 쓰기 · 권한 거두기 · 주기뿐이고 psql 전용 명령이 없다', () => {
    const statements = TOP.split(';')
      .map((one) => one.replace(/\s+/g, ' ').trim())
      .filter((one) => one !== '')
    const made = statements.flatMap((one) => /^create or replace function public\.(\w+)\(/i.exec(one)?.[1] ?? [])
    expect([...made].sort()).toEqual(['admin_compare_rows', 'admin_snapshot_rows', 'compare_board_cut'])
    for (const one of statements) expect(one).toMatch(/^(create or replace function|revoke all on function|grant execute on function) public\.(admin_compare_rows|admin_snapshot_rows|compare_board_cut)\s?\(/i)
    for (const line of MIGRATION.split('\n')) expect(line).not.toMatch(/^\s*\\/)
    // 거둔 뒤 준다. 자르기 도우미는 거두기만
    for (const fn of ['admin_compare_rows', 'admin_snapshot_rows', 'compare_board_cut']) {
      const revoke = statements.findIndex((one) => new RegExp(`^revoke all on function public\\.${fn}\\s?\\([^)]*\\) from public, anon, authenticated$`, 'i').test(one))
      const grant = statements.findIndex((one) => new RegExp(`^grant execute on function public\\.${fn}\\s?\\([^)]*\\) to authenticated$`, 'i').test(one))
      expect(revoke, fn).toBeGreaterThan(-1)
      if (fn === 'compare_board_cut') expect(grant).toBe(-1)
      else expect(grant, fn).toBeGreaterThan(revoke)
    }
  })

  it('AC-12501.1: 이어 두 번 돌려도 모양이 같고, 함수 셋 말고는 표 · 칸 · 제약 · 색인 · 정책 · 트리거 · 권한 · 다른 함수(admin_rows 포함) 글과 줄 수가 앞과 같다', () => {
    for (const fn of NEW_FNS) {
      expect(fnOf(before, fn), fn).toBeUndefined()
      expect(fnOf(first, fn), fn).toBeDefined()
    }
    expect(first.functions).toHaveLength(before.functions.length + 3)
    expect(second).toEqual(first)
    expect(withoutThis(first)).toEqual(before)
    expect(fnOf(first, 'admin_rows(text,uuid[],date,date)')).toEqual(fnOf(before, 'admin_rows(text,uuid[],date,date)'))
    expect(fnOf(before, 'admin_rows(text,uuid[],date,date)')).toBeDefined()
    expect(postCounts).toEqual(preCounts)
  })
})

describe('AC-12501.2 문지기 — 관리자만', SLOW, () => {
  it('AC-12501.2: 두 읽기 함수는 plpgsql · 정의자 · 안정 · search_path 빔 · 답 (hospital_id, row)이고 authenticated만 실행 권한이 있다. 자르기 도우미는 정의자가 아니고 아무도 실행 권한이 없다', () => {
    for (const fn of [SNAP_FN, COMPARE_FN]) {
      const found = fnOf(first, fn)
      expect(found, fn).toMatchObject({ lang: 'plpgsql', definer: true, volatile: 's', result: 'TABLE(hospital_id uuid, "row" jsonb)', config: ['search_path=""'] })
      expect(aclHas(found?.acl, 'authenticated'), fn).toBe(true)
      expect(aclHas(found?.acl, 'anon'), fn).toBe(false)
      expect(aclHas(found?.acl, ''), fn).toBe(false) // PUBLIC
    }
    const cut = fnOf(first, CUT_FN)
    expect(cut).toMatchObject({ definer: false, volatile: 'i', result: 'jsonb', config: ['search_path=""'] })
    expect(cut?.acl).not.toBeNull() // null이면 기본값(PUBLIC 실행)이다
    for (const role of ['authenticated', 'anon', '']) expect(aclHas(cut?.acl, role), role).toBe(false)
  })

  it('AC-12501.2: 원장 · 데스크 · 대기 · 거절 · 병원 없음은 어떤 인자로 불러도 42501 not an admin이다(틀린 인자보다 먼저)', async () => {
    for (const user of [B, K, C, R, E]) {
      await become(user)
      await expect(snapshotRows([HB], 'm11', 'bit'), user).rejects.toMatchObject(NOT_ADMIN)
      await expect(snapshotRows([], 'nope', 'split'), user).rejects.toMatchObject(NOT_ADMIN)
      await expect(snapshotRows(null, null, null), user).rejects.toMatchObject(NOT_ADMIN)
      for (const kind of KINDS) await expect(compareRows(kind, [HB]), `${user} ${kind}`).rejects.toMatchObject(NOT_ADMIN)
      await expect(compareRows('nope', [HB]), user).rejects.toMatchObject(NOT_ADMIN)
      await expect(compareRows(null, null, null, null), user).rejects.toMatchObject(NOT_ADMIN)
    }
  })

  it('AC-12501.2: 로그인은 했지만 사람을 알 수 없는 요청(sub 없음)도 막고, anon은 두 함수를 부를 권한이 없다', async () => {
    await operator()
    await db.exec('set role authenticated')
    await expect(snapshotRows([HB], 'm11', 'bit')).rejects.toMatchObject(NOT_ADMIN)
    await expect(compareRows('day_lite', [HB])).rejects.toMatchObject(NOT_ADMIN)
    await becomeAnon()
    await expect(snapshotRows([HB], 'm11', 'bit')).rejects.toMatchObject(NO_RIGHT)
    await expect(snapshotRows([HB], 'm11', 'bit')).rejects.toThrow(/permission denied for function admin_snapshot_rows/)
    await expect(compareRows('day_lite', [HB])).rejects.toThrow(/permission denied for function admin_compare_rows/)
  })

  it('AC-12501.2: 자르기 도우미는 관리자 · 원장 · 데스크 · anon 누구도 바로 부를 수 없다', async () => {
    const call = () => rows(`select public.compare_board_cut('{"v":1}'::jsonb, 'summary', false) as cut`)
    for (const user of [A, B, K]) {
      await become(user)
      await expect(call(), user).rejects.toThrow(/permission denied for function compare_board_cut/)
      await expect(call(), user).rejects.toMatchObject(NO_RIGHT)
    }
    await becomeAnon()
    await expect(call()).rejects.toThrow(/permission denied for function compare_board_cut/)
  })
})

describe('AC-12501.3 틀린 인자', SLOW, () => {
  const many = Array.from({ length: 31 }, (_, i) => `20000000-0000-4000-8000-${String(i).padStart(12, '0')}`)

  it('AC-12501.3: 의원 목록이 null · 0곳 · 31곳이거나 기간 열쇠 · 조각 이름 · 둘의 짝이 정해 둔 것 밖이면 22023이다', async () => {
    await become(A)
    for (const [ids, key, part] of [
      [null, 'm11', 'bit'],
      [[], 'm11', 'bit'],
      [many, 'm11', 'bit'],
      ...[null, '', 'm00', 'm13', 'm1', 'M11', 'q31d', 'this', 'm11 ', 'm11\n', "m11' or 'a' = 'a"].map((key) => [[HA], key, 'bit']),
      ...[null, '', 'split', 'report', 'board', 'board:', 'board:split', 'board:report', 'board:v', 'board:staff', 'BIT', 'wide', 'names', 'bit,rx'].map((part) => [[HA], 'm11', part]),
      ...['split', 'report', 'bit', 'rx', 'board:summary', 'board:names', 'board'].map((part) => [[HA], 'all', part]),
      ...['bit', 'rx', 'wide', 'split', 'report', 'board', 'board:names', 'board:summary', 'board:revenue', 'board:patients'].map((part) => [[HA], 'months', part]),
    ] as [string[] | null, string | null, string | null][]) {
      await expect(snapshotRows(ids, key, part), `${ids?.length} ${key} ${part}`).rejects.toMatchObject(BAD)
    }
    await expect(snapshotRows(many.slice(0, 30), 'm11', 'bit')).resolves.toEqual([])
    for (const key of PERIOD_KEYS) for (const part of ['bit', 'rx', ...PERIOD_BOARDS]) await expect(snapshotRows([NOWHERE], key, part), `${key} ${part}`).resolves.toEqual([])
    for (const part of MONTH_BOARDS) await expect(snapshotRows([NOWHERE], 'months', part), part).resolves.toEqual([])
    await expect(snapshotRows([NOWHERE], 'all', 'wide')).resolves.toEqual([])
  })

  it('AC-12501.3: 종류마다 의원 목록 · 날짜(null · 거꾸로 · 한도 넘음)가 틀리면 22023 rows not allowed, 모르는 종류는 22023 unknown kind다', async () => {
    await become(A)
    for (const kind of KINDS) {
      const limit = kind === 'day_lite' ? 800 : 400
      for (const [ids, from, to] of [
        [null, FROM, TO],
        [[], FROM, TO],
        [many, FROM, TO],
        [[HA], null, TO],
        [[HA], FROM, null],
        [[HA], TO, FROM],
        [[HA], FROM, addDays(FROM, limit)],
      ] as [string[] | null, string | null, string | null][]) {
        await expect(compareRows(kind, ids, from, to), `${kind} ${ids?.length} ${from}~${to}`).rejects.toMatchObject(BAD)
      }
      await expect(compareRows(kind, many.slice(0, 30), FROM, addDays(FROM, limit - 1)), kind).resolves.toEqual([])
    }
    await expect(compareRows(null, [HA])).rejects.toMatchObject(BAD)
    for (const kind of ['', 'nope', 'DAY_LITE', 'stats_days', 'calendar_counts', 'staff_members', 'work_leaves ']) await expect(compareRows(kind, [HA]), kind).rejects.toMatchObject(UNKNOWN)
  })
})

describe('AC-12501.4 승인된 의원 줄만', SLOW, () => {
  it('AC-12501.4: 승인 · 대기 · 거절 · 없는 병원이 섞인 목록이면 승인된 의원 줄만 온다(대기 · 거절 의원에도 같은 줄이 있다)', async () => {
    await operator()
    for (const h of [HC, HR]) {
      for (const table of ['stats_days', 'stats_snapshots', 'stats_rx_picks', 'calendar_appts', 'stats_ad_costs', 'stats_group_goals', 'stats_doctor_goals', 'inventory_items', 'staff_week_plans', 'staff_day_changes', 'staff_leaves']) {
        expect((await rows(`select count(*)::int as n from public.${table} where hospital_id = $1`, [h]))[0]!.n, `${table} ${h}`).toBeGreaterThan(0)
      }
    }
    await become(A)
    const mixed = [HR, NOWHERE, HB, HC, HA, HB]
    const seen = (found: readonly Answer[]) => [...new Set(found.map((one) => one.hospital_id))]
    for (const kind of KINDS) {
      expect(seen(await compareRows(kind, mixed)), kind).toEqual([HA, HB])
      expect(await compareRows(kind, [HC, HR, NOWHERE]), kind).toEqual([])
    }
    for (const [key, part] of [['m11', 'bit'], ['m11', 'rx'], ['q30d', 'board:names'], ['all', 'wide'], ['months', 'board:ops']] as const) {
      expect(seen(await snapshotRows(mixed, key, part)), `${key} ${part}`).toEqual([HA, HB])
      expect(await snapshotRows([HC, HR, NOWHERE], key, part), `${key} ${part}`).toEqual([])
    }
    // 같은 의원을 두 번 적어도 줄은 한 번
    expect(await snapshotRows([HB, HB], 'm11', 'bit')).toHaveLength(1)
  })
})

/** 두 함수의 모든 종류 · 모든 조각 답(이름 → 줄들). 승인 안 된 의원도 목록에 넣는다 */
async function everyAnswer(): Promise<Record<string, Answer[]>> {
  await become(A)
  const ids = [HA, HB, HC, HR, HV, HD]
  const answers: Record<string, Answer[]> = {}
  for (const kind of KINDS) answers[`compare|${kind}`] = await compareRows(kind, ids)
  for (const key of ['m11', 'q30d']) for (const part of ['bit', 'rx', ...PERIOD_BOARDS]) answers[`snapshot|${key}|${part}`] = await snapshotRows(ids, key, part)
  for (const part of MONTH_BOARDS) answers[`snapshot|months|${part}`] = await snapshotRows(ids, 'months', part)
  answers['snapshot|all|wide'] = await snapshotRows(ids, 'all', 'wide')
  return answers
}

describe('AC-12501.5 읽기만', SLOW, () => {
  it('AC-12501.5: 관리자가 모든 종류 · 모든 조각을 부른 뒤에도 admin_views와 모든 표의 줄 수가 앞과 같다', async () => {
    const start = await tableCounts()
    const answers = await everyAnswer()
    for (const [name, found] of Object.entries(answers)) expect(found.length, name).toBeGreaterThan(0)
    const end = await tableCounts()
    expect(Object.keys(start)).toContain('public.admin_views')
    expect(end['public.admin_views']).toBe(0)
    expect(end).toEqual(start)
  })
})

describe('AC-12502.1 저장본 조각 하나씩', SLOW, () => {
  it('AC-12502.1: bit · rx · wide는 그 줄 하나만 저장본 칸 일곱(몸 그대로)으로 온다', async () => {
    for (const [key, part, body] of [['m11', 'bit', BIT_BODY], ['m11', 'rx', RX_BODY], ['all', 'wide', WIDE_BODY]] as const) {
      await become(A)
      const found = await snapshotRows([HB], key, part)
      expect(found).toHaveLength(1)
      const { row, hospital_id } = found[0]!
      expect(hospital_id).toBe(HB)
      expect(keysOf(row)).toEqual(['as_of', 'body', 'part', 'period_key', 'sig', 'span', 'updated_at'])
      expect(row).toMatchObject({ period_key: key, part, as_of: AS_OF, span: spanOf(key), sig: SIG })
      expect(row.body).toEqual(JSON.parse(JSON.stringify(body)))
      expect(checkSnap(found[0]!), part).not.toBeNull()
      await operator()
      const [saved] = await rows(`select to_jsonb(updated_at) as t from public.stats_snapshots where hospital_id = $1 and period_key = $2 and part = $3`, [HB, key, part])
      expect(row.updated_at).toBe(saved!.t)
    }
  })

  it('AC-12502.1: split · report 칸은 어떤 조각 이름으로도 오지 않는다', async () => {
    const answers = await everyAnswer()
    for (const [name, found] of Object.entries(answers)) {
      if (!name.startsWith('snapshot|')) continue
      for (const { row } of found) expect(['bit', 'rx', 'wide', 'board'], name).toContain(row.part)
    }
    const text = JSON.stringify(answers)
    expect(text).not.toContain('표시보고숫자')
    expect(text).not.toContain('"invalidCodes"') // split 몸에만 있는 칸
    expect(JSON.stringify(SPLIT_BODY)).toContain('"invalidCodes"')
  })
})

describe('AC-12502.2 board에서 고른 탭만 · 이름 조각', SLOW, () => {
  it('AC-12502.2: 시험 몸은 일곱 탭이 다 차 있고 앱 검사를 지난다(비우는 칸이 정말 차 있다)', () => {
    for (const [name, totals] of VARIANTS) {
      expect(validateSnapshotRow({ key: 'q30d', part: 'board', asOf: AS_OF, span: spanOf('q30d'), sig: SIG, body: { v: 1, totals } }), name).not.toBeNull()
    }
    for (const tab of BOARD_TOTALS_TABS) expect(FULL[tab], tab).not.toBeNull()
    expect(filledSplits(FULL)).toEqual(
      expect.arrayContaining([
        'revenue.byRx', 'revenue.byDoc', 'revenue.byDocRx', 'patients.byRx', 'patients.byDoc', 'patients.byDocRx', 'patients.doc.byDoc',
        'retention.fresh.cur.byRx', 'retention.fresh.prev.byDoc', 'retention.fresh.cur.byDocRx', 'retention.again.cur.byDoc', 'retention.gaps.byDoc', 'retention.dropoff.byDoc',
        'retention.fates.cur.byRx', 'retention.lost.byDoc', 'retention.keep.cur.byDoc', 'retention.keep.cur.byGrp', 'retention.keep.prev.byDoc', 'retention.keep.prev.byGrp',
        'rx.byDoc', 'people.staff', 'ops.arrivals.byDoc', 'ops.arrivals.byRx', 'ops.arrivals.byDocRx', 'ops.prevArrivals.byDoc', 'ops.prevArrivals.byRx', 'ops.prevArrivals.byDocRx',
      ]),
    )
    expect(filledSplits(FULL).filter((path) => /^retention\.follow\.\d{4}-\d{2}\.by(Rx|Doc|DocRx)$/.test(path)).length).toBeGreaterThan(0)
    for (const list of [FULL.summary!.docs, FULL.people!.docs, FULL.people!.hours.docs, FULL.people!.once.all, FULL.people!.inj]) expect(list.length).toBeGreaterThan(0)
    for (const record of [FULL.people!.rx, FULL.people!.hours.rx, FULL.people!.once.rx, FULL.rx!.all.lines]) expect(Object.keys(record).length).toBeGreaterThan(0)
  })

  it("AC-12502.2: 'board:revenue'는 totals.revenue만 차고 나머지 여섯 탭은 null이다. 탭 일곱 모두 §4-3 표대로 남기고 비운다", async () => {
    await become(A)
    const [revenue] = await snapshotRows([HB], 'q30d', 'board:revenue')
    expect(revenue!.row).toMatchObject({ period_key: 'q30d', part: 'board', as_of: AS_OF, sig: SIG })
    expect(keysOf(revenue!.row)).toEqual(['as_of', 'body', 'part', 'period_key', 'sig', 'span', 'updated_at'])
    expect(keysOf(revenue!.row.body as Json)).toEqual(['totals', 'v'])
    for (const tab of BOARD_TOTALS_TABS) {
      const found = await snapshotRows([HB], 'q30d', `board:${tab}`)
      expect(found, tab).toHaveLength(1)
      const totals = totalsOf(found[0]!)
      for (const other of BOARD_TOTALS_TABS) expect(totals[other] === null, `${tab} → ${other}`).toBe(other !== tab)
      expect(totals, tab).toEqual(cutOf(FULL, `board:${tab}`, false))
    }
  })

  it("AC-12502.2: 'board:names'는 summary · people의 docs만 저장본 그대로이고 나머지 칸은 빈 모양이다", async () => {
    await become(A)
    const found = await snapshotRows([HB], 'q30d', 'board:names')
    expect(found).toHaveLength(1)
    const totals = totalsOf(found[0]!)
    expect(totals).toEqual(cutOf(FULL, 'board:names', false))
    expect((totals.summary as Json).docs).toEqual(FULL.summary!.docs)
    expect((totals.people as Json).docs).toEqual(FULL.people!.docs)
    expect(BOARD_TOTALS_TABS.filter((tab) => totals[tab] !== null)).toEqual(['summary', 'people'])
  })
})

describe('AC-12502.3 조각 열둘이 모두 앱의 저장본 검사를 지남', SLOW, () => {
  it.each(VARIANTS)('AC-12502.3: %s — 탭 일곱 · 이름 · 달 조각 넷이 validateSnapshotRow를 지나고 §4-3 표와 같다', async (_name, totals) => {
    await operator()
    await db.query(`update public.stats_snapshots set body = $2 where hospital_id = $1 and part = 'board'`, [HV, JSON.stringify({ v: 1, totals })])
    await become(A)
    let seen = 0
    for (const [key, part] of [...PERIOD_BOARDS.map((part) => ['q30d', part]), ...MONTH_BOARDS.map((part) => ['months', part])] as [string, string][]) {
      const found = await snapshotRows([HV], key, part)
      expect(found, `${key} ${part}`).toHaveLength(1)
      const checked = checkSnap(found[0]!)
      expect(checked, `${key} ${part}`).not.toBeNull()
      expect(checked!.body, `${key} ${part}`).toEqual(found[0]!.row.body)
      expect(totalsOf(found[0]!), `${key} ${part}`).toEqual(cutOf(totals, part, key === 'months'))
      seen += 1
    }
    expect(seen).toBe(12)
  })

  it("AC-12502.3: 옛 줄에 없는 머문 시간 칸을 만들지 않는다('도우미 옛 판'을 알아보게), 있는 줄은 그대로 준다", async () => {
    const opsKeys = async (totals: BoardTotals) => {
      await operator()
      await db.query(`update public.stats_snapshots set body = $2 where hospital_id = $1 and part = 'board'`, [HV, JSON.stringify({ v: 1, totals })])
      await become(A)
      return keysOf(totalsOf((await snapshotRows([HV], 'q30d', 'board:ops'))[0]!).ops as Json)
    }
    expect(await opsKeys(VARIANTS[2]![1])).toEqual(['appts', 'arrivals', 'prevAppts', 'prevArrivals'])
    expect(await opsKeys(FULL)).toEqual(['appts', 'arrivals', 'prevAppts', 'prevArrivals', 'prevStays', 'stays'])
  })
})

describe('AC-16603.1 요일 칸: 기간 조각은 원장님 나눔만 비우고 달 조각은 뺀다', SLOW, () => {
  it('AC-16603.1: 병원 전체 요일 칸은 그대로, 원장님 나눔은 빈 칸, 달 조각에는 없음, 옛 줄은 그대로 없음', async () => {
    const retentionOf = async (totals: BoardTotals, key: string) => {
      await operator()
      await db.query(`update public.stats_snapshots set body = $2 where hospital_id = $1 and part = 'board'`, [HV, JSON.stringify({ v: 1, totals })])
      await become(A)
      return totalsOf((await snapshotRows([HV], key, 'board:retention'))[0]!).retention as Json
    }
    const wd = FULL.retention!.freshWd!
    expect(Object.keys(wd.cur.all).length).toBeGreaterThan(0)
    expect(Object.keys(wd.cur.byDoc).length).toBeGreaterThan(0)
    expect((await retentionOf(FULL, 'q30d')).freshWd).toEqual({ cur: { all: wd.cur.all, byDoc: {} }, prev: wd.prev === null ? null : { all: wd.prev.all, byDoc: {} } })
    expect(await retentionOf(FULL, 'months')).not.toHaveProperty('freshWd')
    const old = changed((t) => {
      delete t.retention!.freshWd
    })
    expect(await retentionOf(old, 'q30d')).not.toHaveProperty('freshWd')
  })
})

describe('AC-12502.4 달 조각', SLOW, () => {
  it("AC-12502.4: 열쇠 'months'는 m01~m12 board 줄마다 그 달 카드가 쓰는 칸만 준다(q · ytd 줄과 다른 칸 줄은 없음)", async () => {
    await become(A)
    for (const part of MONTH_BOARDS) {
      const found = await snapshotRows([HB], 'months', part)
      expect(found.map((one) => one.row.period_key), part).toEqual(MONTH_KEYS)
      for (const one of found) {
        expect(one.row.part).toBe('board')
        expect(checkSnap(one), `${one.row.period_key as string} ${part}`).not.toBeNull()
        expect(totalsOf(one), `${one.row.period_key as string} ${part}`).toEqual(cutOf(monthBody(one.row.period_key as string).totals, part, true))
      }
    }
    // 재방문: 지난달 신환 · 달마다 흐름 · 첫 내원 달마다만
    const [january] = await snapshotRows([HB], 'months', 'board:retention')
    const retention = totalsOf(january!).retention as Json
    expect(retention.flow).toEqual(FULL.retention!.flow)
    expect(retention.cohort).toEqual(FULL.retention!.cohort)
    expect(Object.keys(retention.follow as Json).length).toBeGreaterThan(0)
  })

  it("AC-12502.4: 한 달 열쇠(m11)로 같은 탭을 부르면 달 조각이 아니라 기간 조각이 온다", async () => {
    await become(A)
    for (const part of MONTH_BOARDS) {
      const [one] = await snapshotRows([HB], 'm11', part)
      expect(totalsOf(one!), part).toEqual(cutOf(monthBody('m11').totals, part, false))
    }
  })

  it('AC-12502.4: months에 summary · revenue · patients를 부르면 22023이다', async () => {
    await become(A)
    for (const part of ['board:summary', 'board:revenue', 'board:patients']) await expect(snapshotRows([HB], 'months', part), part).rejects.toMatchObject(BAD)
  })
})

/** 차 있는 나눔 칸 자리(byRx · byDoc · byDocRx · byGrp · staff 가운데 빈 것이 아닌 것) */
function filledSplits(value: unknown, path: string[] = []): string[] {
  if (typeof value !== 'object' || value === null) return []
  return Object.entries(value).flatMap(([key, item]) => {
    const at = [...path, key]
    const mine = ['byRx', 'byDoc', 'byDocRx', 'byGrp', 'staff'].includes(key)
    if (mine && typeof item === 'object' && item !== null && Object.keys(item).length > 0) return [at.join('.')]
    return filledSplits(item, at)
  })
}

describe('AC-12502.5 나눔 칸은 비고 몸은 작아짐', SLOW, () => {
  it('AC-12502.5: 어떤 조각이든 시행자 나눔과 비교가 쓰지 않는 나눔 칸은 비어 오고(예약 지킴의 원장님별 · 치료별만 남김) 글자 수가 통째 몸보다 작다', async () => {
    await become(A)
    const whole = JSON.stringify(FULL).length
    for (const [key, part] of [...PERIOD_BOARDS.map((part) => ['q30d', part]), ...MONTH_BOARDS.map((part) => ['months', part])] as [string, string][]) {
      for (const one of await snapshotRows([HB], key, part)) {
        const totals = totalsOf(one)
        const kept = part === 'board:retention' && key !== 'months' ? ['retention.keep.cur.byDoc', 'retention.keep.cur.byGrp'] : []
        expect(filledSplits(totals).sort(), `${key} ${part}`).toEqual(kept)
        const people = totals.people as { rx: Json; hours: { rx: Json }; once: { rx: Json }; staff: unknown[] } | null
        if (people !== null) expect([people.rx, people.hours.rx, people.once.rx, people.staff], `${key} ${part}`).toEqual([{}, {}, {}, []])
        expect(JSON.stringify(totals).length, `${key} ${part}`).toBeLessThan(whole)
      }
    }
  })
})

describe('AC-12503.1 · AC-12503.2 날 숫자', SLOW, () => {
  const lite = (day: DayPayload) => {
    const { again, sunap, monthOnceTo, pickOnce, ...rest } = day
    void [again, sunap, monthOnceTo, pickOnce]
    return { ...rest, rx: [], groups: [] }
  }

  it('AC-12503.1: day_lite는 800일까지 날마다 한 줄이고 처방 · 묶음은 빈 목록, 선택 칸 넷은 없으며 앱의 날 줄 검사를 지난다. 801일이면 22023이다', async () => {
    for (const day of [LONG_DAYS[0]!, LONG_DAYS[7]!, ...SEED_DAYS]) expect(validateDayPayload(day)).not.toBeNull()
    await become(A)
    const from = addDays(LONG_FROM, 1)
    const found = await compareRows('day_lite', [HD], from, TO)
    expect(found).toHaveLength(800)
    expect(found.map((one) => one.row.day)).toEqual(LONG_DAYS.slice(1).map((day) => day.day))
    for (const [i, { row }] of found.entries()) {
      expect(keysOf(row)).toEqual(['day', 'partial', 'payload', 'source', 'updated_at'])
      expect(row.payload).toEqual(lite(LONG_DAYS[i + 1]!))
      expect(validateDayPayload(row.payload), String(row.day)).not.toBeNull()
    }
    expect(found[0]!.row).toMatchObject({ partial: false, source: 'bit' })
    await expect(compareRows('day_lite', [HD], LONG_FROM, TO)).rejects.toMatchObject(BAD)
  })

  it('AC-12503.2: day_groups는 400일까지 day_lite에 groups만 더해 온다. 401일이면 22023이다', async () => {
    await become(A)
    const from = addDays(TO, -399)
    const groups = await compareRows('day_groups', [HD], from, TO)
    const plain = await compareRows('day_lite', [HD], from, TO)
    expect(groups).toHaveLength(400)
    const savedGroups = new Map(LONG_DAYS.map((day) => [day.day, day.groups]))
    expect(groups).toEqual(plain.map((one) => ({ ...one, row: { ...one.row, payload: { ...(one.row.payload as Json), groups: savedGroups.get(one.row.day as string) } } })))
    for (const { row } of groups) expect(validateDayPayload(row.payload), String(row.day)).not.toBeNull()
    await expect(compareRows('day_groups', [HD], addDays(TO, -400), TO)).rejects.toMatchObject(BAD)
  })
})

describe('AC-12503.3 처방 코드 합', SLOW, () => {
  it('AC-12503.3: 코드(대소문자를 합침)마다 그 기간 합 한 줄과 가장 새 날의 이름 · 종류가 오고, 앱이 같은 날들을 더한 값과 같다', async () => {
    for (const [from, to] of [['2026-11-01', '2026-11-12'], ['2026-11-01', '2026-11-04'], ['2026-11-03', '2026-11-08']] as const) {
      await become(A)
      const found = rowsOnly(await compareRows('rx_codes', [HB], from, to))
      for (const row of found) expect(keysOf(row)).toEqual(['code', 'name', 'new_patients', 'patients', 'returning', 'type'])
      const days = SEED_DAYS.filter((day) => day.day >= from && day.day <= to)
      // 앱 셈: 통계 탭 '진료·처방' 모으기(collectRx)의 코드 합과 이름
      const app = collectRx({ ...blankSources(summaryPeriod({ range: { from, to } })), days: [...days] }).saved!.codes
      const upper = (code: unknown) => String(code).toUpperCase()
      expect(
        found
          .map((row) => ({ key: `code:${upper(row.code)}`, name: row.name === '' ? row.code : row.name, count: row.patients, newCount: row.new_patients, returningCount: row.returning }))
          .sort((a, b) => (a.key < b.key ? -1 : 1)),
      ).toEqual(app.map(({ key, name, count, newCount, returningCount }) => ({ key, name, count, newCount, returningCount })).sort((a, b) => (a.key < b.key ? -1 : 1)))
      // 종류 · 글자는 가장 새 날 것, 차례는 대문자 코드
      const last = new Map(days.flatMap((day) => day.rx.map((line) => [upper(line.code), line])))
      for (const row of found) expect(row).toMatchObject({ code: last.get(upper(row.code))!.code, name: last.get(upper(row.code))!.name, type: last.get(upper(row.code))!.type })
      expect(found.map((row) => upper(row.code))).toEqual([...last.keys()].sort())
    }
  })

  it('AC-12503.3: 모양이 틀린 처방 줄(목록 아님 · 코드 없음 · 숫자 아님)이 저장된 의원이 있어도 오류 없이 그 줄만 빼고 더한다', async () => {
    const good = { code: 'OK01', name: '성한 줄', type: '주사', patients: 2, newPatients: 1, returning: 1 }
    const days = [[5, null, 'ds060', { ...good, code: 3 }, { ...good, code: 'BAD1', patients: '2명' }, { ...good, code: 'BAD2', returning: null }, good], '처방', null, { code: 'x' }, [good]]
    await operator()
    for (const [i, rx] of days.entries()) {
      const day = addDays('2026-11-01', i)
      await db.query(`insert into public.stats_days (hospital_id, day, partial, source, payload) values ($1, $2, false, 'bit', $3)`, [HV, day, JSON.stringify({ ...dayPayload(day, i), rx })])
    }
    try {
      await become(A)
      const found = await compareRows('rx_codes', [HV, HB])
      expect(found.filter((one) => one.hospital_id === HV).map((one) => one.row)).toEqual([{ code: 'OK01', name: '성한 줄', type: '주사', patients: 4, new_patients: 2, returning: 2 }])
      expect(found.filter((one) => one.hospital_id === HB)).toEqual(await compareRows('rx_codes', [HB]))
    } finally {
      await operator()
      await db.query('delete from public.stats_days where hospital_id = $1', [HV])
    }
  })
})

describe('AC-12503.4 예약 건수', SLOW, () => {
  it('AC-12503.4: 날 · 종류 · 상태 · 도착 표시 · 날짜 바꿈마다 건수만 오고, calendar_counts 줄로 센 달마다 · 종류마다 숫자와 같다', async () => {
    await become(A)
    const found = rowsOnly(await compareRows('appt_days', [HB]))
    for (const row of found) expect(keysOf(row)).toEqual(['auto', 'day', 'kind_id', 'kind_name', 'moved', 'n', 'status'])
    const inside = APPTS.filter((a) => a.day <= TO)
    expect(found).toHaveLength(inside.length)
    expect(found).toContainEqual({ day: '2026-10-02', kind_id: 'dosu', kind_name: '도수', status: 'auto', auto: 'came', moved: false, n: 3 })
    expect(found).toContainEqual({ day: '2026-11-04', kind_id: 'dosu', kind_name: '도수', status: 'noshow', auto: null, moved: true, n: 2 })
    expect(found).toContainEqual({ day: '2026-11-04', kind_id: 'dosu', kind_name: '도수60', status: 'came', auto: null, moved: false, n: 4 })
    // 건수 줄을 한 건 한 줄로 되풀이해 지금 셈 함수에 넣은 값 = 지금 관리자 예약 줄(admin_rows calendar_counts)로 센 값
    const spread = found.flatMap((row) =>
      Array.from({ length: row.n as number }, (): CalCountRow => ({
        day: row.day as string,
        staffId: null,
        staffName: null,
        kindId: row.kind_id as string,
        kindName: row.kind_name as string,
        status: row.status as ApptStatus,
        auto: row.auto as ApptAuto,
        origDay: row.moved === true ? (row.day as string) : null,
        gMoved: false,
      })),
    )
    const raw = await rows(`select hospital_id, "row" from public.admin_rows('calendar_counts', $1::uuid[], $2::date, $3::date)`, [uuids([HB]), FROM, TO])
    const single = calendarCountRows(raw.map((one) => ({ hospitalId: String(one.hospital_id), row: one.row as Json })))
    expect(spread).toHaveLength(single.length)
    const months = ['2026-09', '2026-10', '2026-11']
    expect(monthTrend(spread, months)).toEqual(monthTrend(single, months))
    const kinds = (list: readonly CalCountRow[]) => rateSummary(list).byKind.map(({ id, total, cancel, moved, noshow }) => ({ id, total, cancel, moved, noshow }))
    expect(kinds(spread)).toEqual(kinds(single))
    expect(kinds(spread).map((one) => one.id).sort()).toEqual(['dosu', 'inj'])
  })
})

describe('AC-12503.5 작은 표', SLOW, () => {
  it('AC-12503.5: 처방 고르기 · 광고비 · 묶음 목표 · 원장님 목표는 정해 둔 칸만 정해 둔 차례로 온다', async () => {
    await become(A)
    expect(rowsOnly(await compareRows('rx_picks', [HB]))).toEqual(PICKS.map(([code, name]) => ({ code, name })))
    expect(rowsOnly(await compareRows('ad_costs', [HB]))).toEqual(AD_MONTHS.map((month, i) => ({ month, amount: 900_000 + i })))
    expect(rowsOnly(await compareRows('ad_costs', [HB], '2026-10-15', '2026-11-02'))).toEqual([{ month: '2026-10', amount: 900_006 }, { month: '2026-11', amount: 900_007 }])
    expect(rowsOnly(await compareRows('group_goals', [HB]))).toEqual(GOAL_GROUPS.map((grp, i) => ({ grp, weekly: 10 + i })).reverse())
    expect(rowsOnly(await compareRows('doctor_goals', [HB]))).toEqual(DOCTOR_GOALS)
    expect(rowsOnly(await compareRows('doctor_goals', [HB], '2026-11-01', '2026-11-30'))).toEqual(DOCTOR_GOALS.slice(-2))
    // 날을 보지 않는 종류는 기간을 바꿔도 같다
    for (const kind of ['rx_picks', 'group_goals', 'material_costs', 'work_plans']) expect(await compareRows(kind, [HB], '2020-01-01', '2020-01-01'), kind).toEqual(await compareRows(kind, [HB]))
  })

  it('AC-12503.5: 재고 단가는 숨기지 않은 · 단가와 비트 코드가 있는 물품만 코드와 단가로 온다', async () => {
    await become(A)
    const found = rowsOnly(await compareRows('material_costs', [HB]))
    expect(found).toEqual([
      { bit_code: '641900010', unit_price: 700 },
      { bit_code: 'ab10', unit_price: 400 },
      { bit_code: 'AB11', unit_price: 500 },
      { bit_code: 'IJ01', unit_price: 200 },
      { bit_code: 'MT01', unit_price: 800 },
      { bit_code: 'pt01', unit_price: 100 },
      { bit_code: 'SW01', unit_price: 300 },
      { bit_code: 'zz90', unit_price: 600 },
    ])
  })

  it('AC-12503.5: 근무표 · 그날 바꿈 · 휴가는 직원 번호와 날 · 시각만 오고 반차 휴가는 오지 않는다', async () => {
    await become(A)
    expect(rowsOnly(await compareRows('work_plans', [HB]))).toEqual(
      STAFF.flatMap((n) => ['2024-01-02', '2026-06-01'].map((from_day) => ({ staff_id: staffId(HB, n), from_day, week: WEEK, sat_rotation: n % 2 === 0 ? '1-3' : 'every' }))),
    )
    expect(rowsOnly(await compareRows('work_changes', [HB]))).toEqual(
      STAFF.flatMap((n) => [
        { staff_id: staffId(HB, n), day: '2026-11-03', start_min: null, end_min: null, lunch_from: null, lunch_to: null },
        { staff_id: staffId(HB, n), day: '2026-11-09', start_min: 600, end_min: 900, lunch_from: 720, lunch_to: 780 },
      ]),
    )
    expect(rowsOnly(await compareRows('work_leaves', [HB]))).toEqual(STAFF.flatMap((n) => ['2026-11-10', '2026-11-20'].map((day) => ({ staff_id: staffId(HB, n), day }))))
    expect(rowsOnly(await compareRows('work_leaves', [HB], '2026-11-11', '2026-11-15'))).toEqual([])
    expect(await compareRows('work_changes', [HB], '2026-11-04', '2026-11-30')).toHaveLength(STAFF.length)
  })
})

describe('AC-12503.6 쪽으로 나눠 읽어도 겹치거나 빠지지 않음', SLOW, () => {
  // 줄 하나를 꼭 집는 열쇠(design.md §4-2 차례). rx_picks는 고른 차례가 답에 없어 코드로 겹침만 본다
  const KEY_OF: Record<Kind, (row: Json) => unknown[]> = {
    day_lite: (r) => [r.day],
    day_groups: (r) => [r.day],
    rx_codes: (r) => [String(r.code).toUpperCase()],
    rx_picks: (r) => [String(r.code).toUpperCase()],
    appt_days: (r) => [r.day, r.kind_id, r.kind_name, r.status, r.auto, r.moved],
    ad_costs: (r) => [r.month],
    group_goals: (r) => [r.grp],
    doctor_goals: (r) => [r.month, r.doctor],
    material_costs: (r) => [String(r.bit_code).toUpperCase()],
    work_plans: (r) => [r.staff_id, r.from_day],
    work_changes: (r) => [r.staff_id, r.day],
    work_leaves: (r) => [r.staff_id, r.day],
  }
  // null은 끝(Postgres 기본 차례)
  const compare = (a: unknown, b: unknown) => (a === b ? 0 : a === null ? 1 : b === null ? -1 : (a as string) < (b as string) ? -1 : 1)
  const byKeys = (a: unknown[], b: unknown[]) => a.map((one, i) => compare(one, b[i])).find((found) => found !== 0) ?? 0
  async function paged(page: (tail: string) => Promise<Answer[]>) {
    const all: Answer[] = []
    for (;;) {
      const found = await page(`limit 3 offset ${all.length}`)
      all.push(...found)
      if (found.length < 3) return all
    }
  }

  it('AC-12503.6: 종류 열둘을 세 줄씩 끊어 읽어도 한 번에 읽은 줄과 차례까지 같고, 차례가 줄 하나를 꼭 집는다(예약 종류가 null인 줄 포함)', async () => {
    const ids = [HB, HA]
    await operator()
    // 종류 id가 빈 예약(지금 표는 막지만 함수는 null이어도 한 줄로 묶어 끝에 둔다)
    await db.exec('alter table public.calendar_appts alter column kind_id drop not null')
    const added = await rows(
      `insert into public.calendar_appts (hospital_id, day, start_min, len_min, name, staff_id, staff_name, staff_mark, kind_id, kind_name, status)
       select h, d, 600, 30, $1, 's1', $2, $3, null, '도수', s
         from unnest($4::uuid[]) h, unnest(array['2026-10-02', '2026-11-04']::date[]) d, unnest(array['came', 'came', 'cancel']) s returning id`,
      [SECRET.patient, SECRET.therapist, SECRET.mark, uuids(ids)],
    )
    try {
      await become(A)
      for (const kind of KINDS) {
        const whole = await compareRows(kind, ids)
        for (const h of ids) expect(whole.filter((one) => one.hospital_id === h).length, kind).toBeGreaterThan(7)
        expect(await paged((tail) => compareRows(kind, ids, FROM, TO, tail)), kind).toEqual(whole)
        const keys = whole.map((one) => [one.hospital_id, ...KEY_OF[kind](one.row)])
        expect(new Set(keys.map((key) => JSON.stringify(key))).size, kind).toBe(keys.length)
        if (kind !== 'rx_picks') expect(keys, kind).toEqual([...keys].sort(byKeys))
      }
      const blank = rowsOnly(await compareRows('appt_days', [HB])).filter((row) => row.kind_id === null)
      expect(blank.map(({ day, status, n }) => [day, status, n])).toEqual([['2026-10-02', 'came', 2], ['2026-10-02', 'cancel', 1], ['2026-11-04', 'came', 2], ['2026-11-04', 'cancel', 1]])
    } finally {
      await operator()
      await db.query('delete from public.calendar_appts where id = any ($1::uuid[])', [uuids(added.map((one) => String(one.id)))])
      await db.exec('alter table public.calendar_appts alter column kind_id set not null')
    }
  })

  it("AC-12503.6: admin_snapshot_rows의 'months'도 세 줄씩 끊어 읽은 것이 한 번에 읽은 것과 같다", async () => {
    await become(A)
    const ids = [HB, HA]
    for (const part of MONTH_BOARDS) {
      const whole = await snapshotRows(ids, 'months', part)
      expect(whole.map((one) => `${one.hospital_id} ${one.row.period_key as string}`)).toEqual([HA, HB].flatMap((h) => MONTH_KEYS.map((key) => `${h} ${key}`)))
      expect(await paged((tail) => snapshotRows(ids, 'months', part, tail)), part).toEqual(whole)
    }
  })
})

describe('AC-12504.1 · AC-12504.2 답에 개인정보가 없음', SLOW, () => {
  it('AC-12504.1: 모든 종류 · 모든 조각의 답 글자에 환자 이름 · 차트번호 · 전화 · 메모 · 직원 이름 · 시행자 이름 · 휴가 종류 · 물품 이름이 없다', async () => {
    // 가짜 글이 정말 DB에 있다
    await operator()
    const [planted] = await rows(
      `select (select count(*)::int from public.calendar_appts where name = $1 and chart = $2 and memo = $3 and staff_name = $4) as appts,
              (select count(*)::int from public.staff_members where name like $5 and phone = $6) as staff,
              (select count(*)::int from public.staff_leaves where memo = $7 and kind in ('maternity', 'unpaid', 'half')) as leaves,
              (select count(*)::int from public.stats_snapshots where part = 'board' and body #>> '{totals,people,staff,0,staff}' = $4) as cuts,
              (select count(*)::int from public.sunap_edits where chart = $2) as edits`,
      [SECRET.patient, SECRET.chart, SECRET.memo, SECRET.therapist, `${SECRET.staff}%`, SECRET.phone, SECRET.leaveMemo],
    )
    for (const [name, n] of Object.entries(planted!)) expect(n, name).toBeGreaterThan(0)
    const answers = await everyAnswer()
    expect(Object.keys(answers)).toHaveLength(12 + 2 * 10 + 4 + 1)
    for (const [name, found] of Object.entries(answers)) {
      const text = JSON.stringify(found)
      expect(found.length, name).toBeGreaterThan(0)
      for (const word of [...Object.values(SECRET), '표시의원이름', '표시은행', '@fake.test', 'maternity', 'unpaid', '"half"', '"paid"', '"memo"', '"chart"', '"staff_name"', '"phone"', '물리치료사']) {
        expect(text.includes(word), `${name} → ${word}`).toBe(false)
      }
    }
    // 종류 · 조각마다 답 줄의 칸은 정해 둔 것뿐
    const columns = Object.fromEntries(Object.entries(answers).map(([name, found]) => [name, [...new Set(found.flatMap((one) => Object.keys(one.row)))].sort()]))
    const DAY = ['day', 'partial', 'payload', 'source', 'updated_at']
    const SNAP = ['as_of', 'body', 'part', 'period_key', 'sig', 'span', 'updated_at']
    expect(columns).toEqual({
      ...Object.fromEntries(Object.keys(answers).filter((name) => name.startsWith('snapshot|')).map((name) => [name, SNAP])),
      'compare|day_lite': DAY,
      'compare|day_groups': DAY,
      'compare|rx_codes': ['code', 'name', 'new_patients', 'patients', 'returning', 'type'],
      'compare|rx_picks': ['code', 'name'],
      'compare|appt_days': ['auto', 'day', 'kind_id', 'kind_name', 'moved', 'n', 'status'],
      'compare|ad_costs': ['amount', 'month'],
      'compare|group_goals': ['grp', 'weekly'],
      'compare|doctor_goals': ['doctor', 'month', 'new_patients', 'revenue', 'visits'],
      'compare|material_costs': ['bit_code', 'unit_price'],
      'compare|work_plans': ['from_day', 'sat_rotation', 'staff_id', 'week'],
      'compare|work_changes': ['day', 'end_min', 'lunch_from', 'lunch_to', 'staff_id', 'start_min'],
      'compare|work_leaves': ['day', 'staff_id'],
    })
  })

  it('AC-12504.2: 원장님 이름은 저장본(bit · rx · board의 원장님 표)과 doctor_goals.doctor에만 있다', async () => {
    const places = (value: unknown, path: string[] = []): string[] => {
      if (typeof value === 'string') return DOCTORS.some((name) => value.includes(name)) ? [path.filter((key) => !/^\d+$/.test(key)).join('.')] : []
      if (typeof value !== 'object' || value === null) return []
      return Object.entries(value).flatMap(([key, item]) => [...(DOCTORS.some((name) => key.includes(name)) ? [[...path, '(열쇠)'].join('.')] : []), ...places(item, [...path, key])])
    }
    // 날 숫자의 원장님 몫(onceDoctors · pickOnce)에도 이름이 있지만 답에는 없다
    expect(places(SEED_DAYS).length).toBeGreaterThan(0)
    const answers = await everyAnswer()
    const found = Object.fromEntries(
      Object.entries(answers).flatMap(([name, list]) => {
        const where = [...new Set(list.flatMap((one) => places(one.row)))].sort()
        return where.length === 0 ? [] : [[name.replace(/^snapshot\|(m11|q30d)\|/, 'snapshot|기간|'), where]]
      }),
    )
    const people = ['docs.name', 'hours.docs.name', 'inj.sum.doctors.name', 'inj.weeks.doctors.name', 'long.docs.name', 'once.all.docs.name'].map((at) => `body.totals.people.${at}`)
    expect(found).toEqual({
      'compare|doctor_goals': ['doctor'],
      'snapshot|기간|bit': ['body.doctors.rows.label', 'body.sunapDoctors.rows.label'],
      'snapshot|기간|rx': ['body.doctorRx.doctors'],
      'snapshot|기간|board:retention': ['body.totals.retention.fates.cur.all.name', 'body.totals.retention.fates.prev.all.name'],
      'snapshot|기간|board:people': people,
      'snapshot|기간|board:names': ['body.totals.people.docs.name'],
      'snapshot|months|board:people': people.filter((at) => !/\.(hours|long)\./.test(at)),
    })
  })
})
