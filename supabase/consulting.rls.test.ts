import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { ptPeriod, ptSources } from '@/components/stats/board/fixtures/patients'
import { PEOPLE_PERIODS, peopleSources } from '@/components/stats/board/fixtures/people'
import { OCT_PERIOD, retentionSources } from '@/components/stats/board/fixtures/retention'
import { revenueTotals } from '@/components/stats/board/fixtures/revenue'
import { RX_TOTALS } from '@/components/stats/board/fixtures/rx'
import { summaryTotals } from '@/components/stats/board/fixtures/summary'
import type { BoardTotals } from '@/lib/analytics/board'
import { addDays, addMonths, monthRange } from '@/lib/analytics/dates'
import { validateSnapshotRow } from '@/lib/payload/validate'

// 컨설팅 DB(spec consulting REQ-13202·13203, design.md §2·§3): 기록 표 아홉 · 비공개 바구니 consulting-files · 관리자 읽기 함수 다섯.
// compareAll.rls.test.ts와 같은 방법: 진짜 Postgres(PGlite, WASM)에서 운영 DB에 넣을 migration 파일을
// **이 파일보다 앞 모든 migration**(파일 이름 차례) → 이 파일 → 이 파일 그대로 돌린다. 실제 Supabase에는 붙지 않는다.
// Supabase가 미리 갖춘 것(역할·auth·storage)만 흉내 내고, 요청 머리(PostgREST의 request.headers)는 set_config로 흉내 낸다.
// 사람·병원·메일·예약·직원·원장님 이름과 숫자는 모두 지어낸 것이다(환자 자료는 없다)
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const read = (rel: string) => readFileSync(fileOf(rel), 'utf-8')
const FILE_NAME = '20261213300000_consulting.sql'
const CHAIN_NAMES = readdirSync(fileOf('./migrations/'))
  .filter((name) => name.endsWith('.sql') && name < FILE_NAME)
  .sort()
const PATH = fileOf(`./migrations/${FILE_NAME}`)
// 파일이 아직 없으면 빈 글자로 돌아, 시험마다 '표·함수·바구니가 없다'로 실패한다(무엇이 빠졌는지 시험별로 보인다)
const MIGRATION = existsSync(PATH) ? readFileSync(PATH, 'utf-8') : ''
// 주석과 함수 몸통($$ … $$)을 뺀 글자(맨 위 문장만 본다)
const TOP = MIGRATION.split('\n')
  .map((line) => line.replace(/--.*$/, ''))
  .join('\n')
  .replace(/\$\$[\s\S]*?\$\$/g, "''")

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

// Supabase Storage가 갖춘 것(앞 migration이 바구니 줄과 정책을 더한다). RLS는 켜져 있고 anon·authenticated는 표 권한이 모두 있다(막는 것은 정책뿐)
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

// ── 사람과 의원 ──────────────────────────────────────────────────────────
const A = '00000000-0000-4000-8000-0000000000a1' // 관리자, 승인된 의원 HA 원장
const G = '00000000-0000-4000-8000-0000000000a2' // 또 다른 관리자, 승인된 의원 HG 원장
const B = '00000000-0000-4000-8000-0000000000b1' // 승인된 의원 HB 원장(관리자 아님) — 자료가 다 찬 의원
const D = '00000000-0000-4000-8000-0000000000b3' // 승인된 의원 HD 원장(날 숫자 801일치)
const C = '00000000-0000-4000-8000-0000000000c1' // 승인 대기 의원 HC 원장
const R = '00000000-0000-4000-8000-0000000000e1' // 거절된 의원 HR 원장
const K = '00000000-0000-4000-8000-0000000000d9' // HB의 데스크(병원 줄 없음)
const E = '00000000-0000-4000-8000-0000000000e9' // 병원 줄도 데스크 줄도 없음
const USERS = [A, G, B, D, C, R, K, E]
const OUTSIDERS: [string, string][] = [['다른 의원 원장', B], ['승인 대기 원장', C], ['거절된 원장', R], ['데스크', K], ['병원 없는 사람', E]]
const hospitalOf = (user: string) => `10000000-0000-4000-8000-${user.slice(-12)}`
const HA = hospitalOf(A)
const HG = hospitalOf(G)
const HB = hospitalOf(B)
const HD = hospitalOf(D)
const HC = hospitalOf(C)
const HR = hospitalOf(R)
const NOWHERE = '10000000-0000-4000-8000-000000000999' // 없는 의원
const STATUS: Record<string, 'approved' | 'pending' | 'rejected'> = { [A]: 'approved', [G]: 'approved', [B]: 'approved', [D]: 'approved', [C]: 'pending', [R]: 'rejected' }
const VIEW_KEY = '20000000-0000-4000-8000-0000000000a1' // A가 HB를 보는 중인 열쇠
const emailOf = (user: string) => `u${user.slice(-2)}@fake.test`

type Row = Record<string, unknown>
type Json = Record<string, unknown>
const SLOW = { timeout: 120_000 }
const NOT_ADMIN = { code: '42501', message: 'not an admin' }
const NO_RIGHT = { code: '42501' }
const BAD = { code: '22023', message: 'rows not allowed' }
const pause = () => new Promise((done) => setTimeout(done, 5)) // 시각 두 개가 같은 밀리초에 들지 않게

// ── 이 파일이 더하는 것 ───────────────────────────────────────────────────
const BUCKET = 'consulting-files'
const MAX_FILE = 20_971_520
const READ_FNS = [
  'consulting_series(uuid[],date,date)',
  'consulting_facts(uuid[],date,date)',
  'consulting_board(uuid,text)',
  'consulting_months(uuid[])',
  'consulting_inj(uuid)',
]
const INNER_FNS = ['consulting_ids(uuid[])', 'consulting_touch()', 'consulting_task_log()']
/** 표마다 authenticated가 넣고 고칠 수 있는 칸. 만든 사람·시각 칸은 어디에도 없다 */
const COLUMNS: Record<string, { insert: string[]; update: string[]; remove: boolean }> = {
  consulting_clinics: {
    insert: ['hospital_id', 'manager', 'opened_on', 'district', 'doctors', 'beds', 'rooms', 'memo'],
    update: ['hospital_id', 'manager', 'opened_on', 'district', 'doctors', 'beds', 'rooms', 'memo'],
    remove: true,
  },
  consulting_costs: {
    insert: ['hospital_id', 'month', 'rent', 'mgmt', 'interest', 'lease', 'material', 'outsourcing', 'other', 'doctor_pay', 'staff_pay', 'note'],
    update: ['hospital_id', 'month', 'rent', 'mgmt', 'interest', 'lease', 'material', 'outsourcing', 'other', 'doctor_pay', 'staff_pay', 'note'],
    remove: true,
  },
  consulting_visits: {
    insert: ['id', 'hospital_id', 'kind', 'status', 'day', 'next_day', 'title', 'attendee', 'summary', 'requests', 'state'],
    update: ['kind', 'status', 'day', 'next_day', 'title', 'attendee', 'summary', 'requests', 'state'],
    remove: true,
  },
  consulting_tasks: {
    insert: ['id', 'hospital_id', 'visit_id', 'kind', 'category', 'title', 'detail', 'owner', 'priority', 'due', 'status', 'done_on', 'metric', 'target', 'started_on', 'verdict', 'verdict_note', 'shared'],
    update: ['visit_id', 'kind', 'category', 'title', 'detail', 'owner', 'priority', 'due', 'status', 'done_on', 'metric', 'target', 'started_on', 'verdict', 'verdict_note', 'shared'],
    remove: true,
  },
  consulting_logs: { insert: ['hospital_id', 'task_id', 'kind', 'note'], update: [], remove: false },
  consulting_savings: {
    insert: ['task_id', 'hospital_id', 'month', 'amount', 'note'],
    update: ['task_id', 'hospital_id', 'month', 'amount', 'note'],
    remove: true,
  },
  consulting_files: { insert: ['id', 'hospital_id', 'task_id', 'visit_id', 'name', 'mime', 'size'], update: [], remove: true },
  consulting_scenarios: { insert: ['id', 'hospital_id', 'name', 'body', 'result'], update: ['name', 'body', 'result'], remove: true },
  consulting_reports: { insert: ['id', 'hospital_id', 'month', 'audience', 'title', 'ai', 'body'], update: [], remove: true },
}
const TABLES = Object.keys(COLUMNS)

// ── 알아볼 가짜 글(읽기 함수 답에 나오면 안 되는 것) ─────────────────────────
const PHONE = ['010', '9182', '7364'].join('')
const SECRET = {
  patient: '표시환자이름',
  chart: '9182736450',
  apptMemo: '표시예약메모',
  therapist: '표시시행자',
  mark: '㉿',
  staff: '표시직원이름',
  jobOther: '표시직종글',
  phone: PHONE,
  birthday: '1987-03-29',
  address: '표시직원주소',
  bank: '표시은행',
  account: '918273-64-5566',
  staffMemo: '표시직원메모',
  payMemo: '표시급여조정글',
  roster: '표시병원직원', // 병원 정보 직원 목록의 원장님 아닌 사람
  alldayMemo: '표시종일메모',
  clinicAddress: '표시의원주소',
  clinicName: '표시의원이름',
  applicant: '표시신청자',
}

// ── 날 숫자 씨앗(HB·HC·HR에 같은 줄) ─────────────────────────────────────
const FROM = '2026-10-01'
const TO = '2026-11-30'
const dayPayload = (day: string, rest: Json): Json => ({
  schemaVersion: 2,
  quality: 'valid',
  day,
  partial: false,
  rx: [{ code: 'DS060', name: '도수', type: '이학', patients: 3, newPatients: 1, returning: 2 }],
  groups: [],
  ...rest,
})
const STATS: Json[] = [
  dayPayload('2026-11-03', { partial: true, totals: { patients: 41, newPatients: 4, first90: 2, returning: 35, unknown: 2 } }), // 재방문 칸 없음
  dayPayload('2026-11-02', { totals: { patients: 50, newPatients: 5, first90: 3, returning: 42, unknown: 0 }, revisit: { cohort: 5, within7: 1, within14: 2, within30: 3, after30: 0 } }),
  dayPayload('2026-12-01', { totals: { patients: 9, newPatients: 9, first90: 0, returning: 0, unknown: 0 } }), // 기간 밖
]
const PAID = { cash: 0, card: 0, transfer: 0, receivable_in: 0 }
const SALES: Row[] = [
  { day: '2026-11-04', visits: null, new_patients: null, return_visits: null, unconfirmed: true, split_unconfirmed: false, rough_total: 1_234_567 },
  { day: '2026-11-02', visits: 50, new_patients: 5, return_visits: 45, total: 3_000_000, insurer: 1_000_000, noncovered: 900_000, copay: 800_000, other_total: 300_000, ...PAID, unconfirmed: false, split_unconfirmed: false },
  { day: '2026-11-03', visits: 41, new_patients: 4, return_visits: 37, total: 2_500_000, ...PAID, unconfirmed: false, split_unconfirmed: true },
  { day: '2026-12-01', visits: 9, new_patients: 9, return_visits: 0, total: 1, ...PAID, unconfirmed: false, split_unconfirmed: true },
]
const SUNAP: Row[] = [
  { work_date: '2026-11-03', visits: 41, first_n: 4, d90_n: 2, ret_n: 35, block_n: 6, pt_n: 20, rsv_first: 3, rsv_d90: 1, first_block: 2, d90_block: 1, ret_block: 3, unpaid_n: 1, unpaid_won: 15_000, cash_won: 77 },
  { work_date: '2026-11-02', visits: 50 },
  { work_date: '2026-09-30', visits: 1 },
]
const COVERS = [
  ['2026-11-20', '2026-12-31'],
  ['2025-12-01', '2026-11-05'],
  ['2025-01-01', '2026-09-30'],
  ['2026-12-01', '2026-12-31'],
]
type Appt = { day: string; kind: [string, string]; status?: string; auto?: string; moved?: 'app' | 'google'; times?: number }
const APPTS: Appt[] = [
  { day: '2026-11-04', kind: ['inj', '주사'], status: 'came' },
  { day: '2026-11-02', kind: ['dosu', '도수'], status: 'auto', auto: 'came', times: 3 },
  { day: '2026-11-02', kind: ['dosu', '도수'], status: 'auto', auto: 'noshow', times: 2 },
  { day: '2026-11-02', kind: ['dosu', '도수'], status: 'came', auto: 'noshow' }, // 사람이 정한 것이 이긴다
  { day: '2026-11-02', kind: ['dosu', '도수'], status: 'noshow', auto: 'came', moved: 'app' },
  { day: '2026-11-02', kind: ['dosu', '도수'], status: 'cancel', auto: 'came', moved: 'google' },
  { day: '2026-11-02', kind: ['dosu', '도수'], status: 'auto' }, // 아직 모름
  { day: '2026-11-02', kind: ['dosu', '도수60'], status: 'came' }, // 종류 이름을 바꾼 뒤
  { day: '2026-12-01', kind: ['dosu', '도수'], status: 'came' },
]
const SERIES_HB = {
  sales: [
    ['2026-11-02', 50, 5, 45, 3_000_000, 1_000_000, 900_000, 800_000, 300_000, false, false, null],
    ['2026-11-03', 41, 4, 37, 2_500_000, null, null, null, null, false, true, null],
    ['2026-11-04', null, null, null, null, null, null, null, null, true, false, 1_234_567],
  ],
  stats: [
    ['2026-11-02', false, 50, 5, 42, 0, 3, 5, 1, 2, 3],
    ['2026-11-03', true, 41, 4, 35, 2, 2, null, null, null, null],
  ],
  sunap: [
    ['2026-11-02', 50, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    ['2026-11-03', 41, 4, 2, 35, 6, 20, 3, 1, 2, 1, 3, 1, 15_000],
  ],
  appts: [
    ['2026-11-02', 'dosu', '도수', 9, 4, 3, 1, 2],
    ['2026-11-02', 'dosu', '도수60', 1, 1, 0, 0, 0],
    ['2026-11-04', 'inj', '주사', 1, 1, 0, 0, 0],
  ],
  covers: [
    ['2025-12-01', '2026-11-05'],
    ['2026-11-20', '2026-12-31'],
  ],
}
const EMPTY_SERIES = { sales: [], stats: [], sunap: [], appts: [], covers: [] }

// ── 의원 정보 씨앗 ────────────────────────────────────────────────────────
const rid = (n: number, h: string) => `${String(n).repeat(8)}-0000-4000-8000-${h.slice(-12)}`
const HOURS = [...Array.from({ length: 6 }, () => ({ open: 540, close: 1080, lunchFrom: 780, lunchTo: 840 })), null]
const WEEK = Array.from({ length: 7 }, (_, i) => (i < 5 ? { s: 540, e: 1080, ls: 780, le: 840 } : null))
const PAY_ITEMS = [{ id: 'base', name: '기본급', kind: 'amount', base: true, removedFrom: null }]
const INCENTIVES = [{ ruleId: null, name: '도수 건당', method: 'per_case', unitAmount: 5000, percent: null, count: 10, sales: null }]
const ROSTER = [
  { id: 'doc2', name: '원장 나', role: 'doctor', mark: '나', color: 'blue', calendar: false },
  { id: 'pt1', name: SECRET.roster, role: 'staff', mark: '표', color: 'pink', calendar: true },
  { id: 'doc1', name: '원장 가', role: 'doctor', mark: '가', color: 'lime', calendar: true },
]
const factsOf = (h: string) => ({
  joined_on: '2026-01-02',
  emr: 'other',
  hours: HOURS,
  closed_dates: ['2026-11-16'],
  doctors: [
    { id: 'doc2', name: '원장 나' },
    { id: 'doc1', name: '원장 가' },
  ],
  members: [
    { id: rid(1, h), job: '물리치료사', employment: 'regular', weekly_hours: 40, hired_on: '2024-01-02', left_on: null },
    { id: rid(2, h), job: '기타', employment: 'part', weekly_hours: 20.5, hired_on: '2025-03-04', left_on: '2026-10-31' },
  ],
  pay: [
    { month: '2026-10', staff_id: rid(1, h), amounts: { base: 2_900_000 }, incentives: [], adjust: 0 },
    { month: '2026-11', staff_id: rid(1, h), amounts: { base: 3_000_000 }, incentives: INCENTIVES, adjust: -10_000 },
  ],
  pay_items: PAY_ITEMS,
  employer: [['2026-10', 310_000]],
  plans: [
    { staff_id: rid(1, h), from_day: '2024-01-02', week: WEEK, sat_rotation: 'every' },
    { staff_id: rid(1, h), from_day: '2026-06-01', week: WEEK, sat_rotation: '1-3' },
  ],
  groups: [
    { id: rid(4, h), name: '블락', codes: ['MM042'], out_codes: [], cond: [], sort_order: 0 },
    { id: rid(3, h), name: '도수', codes: ['DS060', 'DS030'], out_codes: ['DS000'], cond: [], sort_order: 1 },
  ],
  sunap: { block_group: rid(4, h), pt_group: null },
  goals: [{ month: '2026-11', visits: 1200, new_patients: null, revenue: 90_000_000 }],
  ads: [{ month: '2026-10', amount: 700_000 }],
  offs: [
    ['2026-11-10', 'doc1', null],
    ['2026-11-12', 'doc2', null],
  ],
  saves: [
    ['m10', '2026-12-04'],
    ['m11', '2026-12-04'],
    ['q30d', '2026-12-04'],
  ],
})
/** 자료가 하나도 없는 의원(병원 정보 줄도 없음) — EMR은 가입 때 것 */
const EMPTY_FACTS = {
  joined_on: '2026-01-02',
  emr: 'uisarang',
  hours: null,
  closed_dates: null,
  doctors: [],
  members: [],
  pay: [],
  pay_items: null,
  employer: [],
  plans: [],
  groups: [],
  sunap: null,
  goals: [],
  ads: [],
  offs: [],
  saves: [],
}

// ── 통계 저장본 ──────────────────────────────────────────────────────────
const G1 = 't0123456789abcdef'
const G2 = 'tfedcba9876543210'
const G_OLD = 't00000000000000ff'
const AS_OF = '2026-12-04'
const SIG = 's0123456789abcdef'
function fullTotals(): BoardTotals {
  const people = structuredClone(peopleSources(PEOPLE_PERIODS.last).totals!.people!)
  people.staff = [{ staff: SECRET.therapist, n: 12, amount: 840_000, groups: { [G1]: 8 } }]
  return structuredClone({
    v: 1,
    summary: summaryTotals(),
    revenue: revenueTotals('q30d').revenue,
    patients: ptSources(ptPeriod('q30d')).totals!.patients,
    retention: retentionSources(OCT_PERIOD, { third: true }).totals!.retention!,
    rx: RX_TOTALS,
    people,
    ops: null,
  } as unknown as BoardTotals)
}
const FULL = fullTotals()
const plain = (value: unknown) => JSON.parse(JSON.stringify(value)) as Json
/** 세지 못한 탭이 모두 null인 몸 */
const NONE: BoardTotals = { v: 1, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null, ops: null }
function spanOf(key: string) {
  if (key === 'all') return { from: '2025-01-01', to: AS_OF, prevFrom: null, prevTo: null }
  if (!key.startsWith('m')) return { from: '2026-11-05', to: '2026-12-04', prevFrom: '2026-10-06', prevTo: '2026-11-04' }
  const month = `2026-${key.slice(1)}`
  const prev = monthRange(addMonths(month, -1))
  const { from, to } = monthRange(month)
  return { from, to, prevFrom: prev.from, prevTo: prev.to }
}
const SNAPS: [key: string, part: string, body: unknown][] = [
  ['m11', 'board', { v: 1, totals: FULL }],
  ['m10', 'board', { v: 1, totals: NONE }],
  ['q30d', 'board', { v: 1, totals: FULL }],
  ['all', 'wide', { v: 1, dropoff: [], values: null }],
]

// ── 주사 저장본: 묶음 둘이 스무 달치, 옛 묶음 하나는 오래된 달만 ────────────────
const INJ_LAST = '2026-11'
const injPage = (month: string, grp: string) => ({
  v: 1,
  group: grp === G1 ? '블락' : '도수',
  month: { month, to: monthRange(month).to, doctors: [{ name: '원장 가', n: 3 }] },
  previous: null,
  fates: [],
  fees: null,
})
const INJ: { month: string; grp: string }[] = [
  ...Array.from({ length: 20 }, (_, i) => addMonths(INJ_LAST, -i)).flatMap((month) => [
    { month, grp: G2 },
    { month, grp: G1 },
  ]),
  { month: addMonths(INJ_LAST, -15), grp: G_OLD },
]

// ── 심기(운영자 = superuser, RLS를 건너뛴다) ───────────────────────────────
let db: PGlite // 앞 사슬 → 이 파일 → 이 파일
type Shape = Awaited<ReturnType<typeof shapeOf>>
let before: Shape
let first: Shape
let second: Shape
let preCounts: Record<string, number>
let postCounts: Record<string, number>
let preBuckets: Row[]
let postBuckets: Row[]
let firstNotes: Record<string, Row[]> | null = null
let secondNotes: Record<string, Row[]> | null = null

async function operator() {
  await db.exec('reset role; reset request.jwt.claims; reset request.headers')
}
/** 그 사용자로 로그인한 것처럼(JWT의 sub·email). headers = 요청 머리 */
async function become(user: string, headers: Json | null = null) {
  await operator()
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: user, email: emailOf(user) })])
  if (headers !== null) await db.query(`select set_config('request.headers', $1, false)`, [JSON.stringify(headers)])
  await db.exec('set role authenticated')
}
async function becomeAnon() {
  await operator()
  await db.exec('set role anon')
}
async function rows(sql: string, params: unknown[] = []) {
  return (await db.query<Row>(sql, params)).rows
}
/** 'ok 바뀐 줄 수' 또는 'error 번호' */
async function outcome(run: () => Promise<{ affectedRows?: number }>) {
  try {
    return `ok ${(await run()).affectedRows ?? 0}`
  } catch (error) {
    return `error ${(error as { code?: string }).code ?? '?'}`
  }
}
/** 지금 역할로 그 표에 줄 하나(적은 칸만) */
function put(table: string, row: Row) {
  const columns = Object.keys(row)
    .map((name) => `"${name}"`)
    .join(', ')
  return db.query(`insert into ${table} (${columns}) select ${columns} from json_populate_record(null::${table}, $1::json)`, [JSON.stringify(row)])
}

async function seedClinic(h: string) {
  for (const row of STATS) await put('public.stats_days', { hospital_id: h, day: row.day, partial: row.partial, source: 'bit', payload: row })
  for (const row of SALES) await put('public.sales_days', { hospital_id: h, ...row })
  for (const row of SUNAP) await put('public.sunap_days', { hospital_id: h, ...row })
  for (const [from_day, to_day] of COVERS) await put('public.stats_coverage', { hospital_id: h, from_day, to_day, source: 'bit' })
  for (const a of APPTS) {
    for (let i = 0; i < (a.times ?? 1); i += 1) {
      await put('public.calendar_appts', {
        hospital_id: h,
        day: a.day,
        start_min: 600,
        len_min: 30,
        name: SECRET.patient,
        chart: SECRET.chart,
        staff_id: 'pt1',
        staff_name: SECRET.therapist,
        staff_mark: SECRET.mark,
        kind_id: a.kind[0],
        kind_name: a.kind[1],
        memo: SECRET.apptMemo,
        status: a.status ?? 'auto',
        auto: a.auto ?? null,
        orig_day: a.moved === 'app' ? addDays(a.day, -1) : null,
        orig_start: a.moved === 'app' ? 540 : null,
        g_moved: a.moved === 'google',
        g_title: SECRET.patient,
        g_note: SECRET.apptMemo,
      })
    }
  }
  await put('public.clinic_profiles', {
    hospital_id: h,
    display_name: SECRET.clinicName,
    phone: SECRET.phone,
    address: SECRET.clinicAddress,
    honorific: '원장님',
    hours: HOURS,
    closed_dates: ['2026-11-16'],
    staff: ROSTER,
    emr: 'other',
  })
  const facts = factsOf(h)
  for (const [i, m] of facts.members.entries()) {
    await put('public.staff_members', {
      ...m,
      hospital_id: h,
      name: `${SECRET.staff}${i}`,
      job_other: m.job === '기타' ? SECRET.jobOther : null,
      phone: SECRET.phone,
      birthday: SECRET.birthday,
      address: SECRET.address,
      bank: SECRET.bank,
      account_no: SECRET.account,
      memo: SECRET.staffMemo,
    })
  }
  for (const line of [...facts.pay, { month: '2026-09', staff_id: rid(1, h), amounts: { base: 1 }, incentives: [], adjust: 0 }]) {
    await put('public.staff_pay_lines', { hospital_id: h, ...line, adjust_memo: SECRET.payMemo, adjust_reason: 'other' })
  }
  await put('public.staff_settings', { hospital_id: h, pay_items: PAY_ITEMS })
  for (const [month, employer_cost] of [['2026-10', 310_000], ['2026-11', null], ['2026-09', 5]]) await put('public.staff_pay_months', { hospital_id: h, month, employer_cost })
  for (const plan of [...facts.plans].reverse()) await put('public.staff_week_plans', { hospital_id: h, ...plan })
  for (const group of [...facts.groups].reverse()) await put('public.stats_rx_groups', { hospital_id: h, ...group })
  await put('public.sunap_settings', { hospital_id: h, ...facts.sunap })
  for (const goal of [...facts.goals, { month: '2026-12', visits: 1, new_patients: 1, revenue: 1 }]) await put('public.stats_goals', { hospital_id: h, ...goal })
  for (const ad of [...facts.ads, { month: '2026-09', amount: 1 }]) await put('public.stats_ad_costs', { hospital_id: h, ...ad })
  for (const [day, staff_id, staff_name] of [
    ['2026-11-12', 'doc2', '원장 나'],
    ['2026-11-10', 'doc1', '원장 가'],
    ['2026-11-11', 'pt1', SECRET.therapist],
    ['2026-12-01', 'doc1', '원장 가'],
  ]) {
    await put('public.calendar_allday', { hospital_id: h, day, type: 'off', staff_id, staff_name })
  }
  await put('public.calendar_allday', { hospital_id: h, day: '2026-11-10', type: 'memo', memo: SECRET.alldayMemo })
  for (const [period_key, part, body] of SNAPS) await put('public.stats_snapshots', { hospital_id: h, period_key, part, as_of: AS_OF, span: spanOf(period_key), sig: SIG, body })
  for (const { month, grp } of INJ) await put('public.stats_inj_weeks', { hospital_id: h, month, grp, loaded_to: monthRange(month).to, page: injPage(month, grp) })
}

async function seed() {
  await operator()
  await db.exec('truncate auth.users cascade')
  for (const user of USERS) {
    await db.query('insert into auth.users (id, email) values ($1, $2)', [user, emailOf(user)])
    if (STATUS[user] === undefined) continue
    await put('public.hospitals', {
      id: hospitalOf(user),
      owner_id: user,
      name: SECRET.clinicName,
      applicant_name: SECRET.applicant,
      email: emailOf(user),
      status: STATUS[user],
      emr: user === A ? 'uisarang' : 'bit',
      created_at: '2026-01-01T16:00:00Z', // 한국 날짜로는 1월 2일
    })
  }
  await db.query('insert into public.admins (user_id) values ($1), ($2)', [A, G])
  await db.query('insert into public.hospital_members (hospital_id, email) values ($1, $2)', [HB, emailOf(K)])
  await db.query('insert into public.admin_views (id, user_id, hospital_id) values ($1, $2, $3)', [VIEW_KEY, A, HB])
  for (const h of [HB, HC, HR]) await seedClinic(h)
  // HD: 날 줄만 801일치(끝 날 = TO)
  await db.query(
    `insert into public.stats_days (hospital_id, day, partial, source, payload)
     select $1, d::date, false, 'bit', jsonb_build_object('schemaVersion', 2, 'day', d::date::text, 'partial', false, 'totals', jsonb_build_object('patients', 7))
       from generate_series($2::date - 800, $2::date, interval '1 day') d`,
    [HD, TO],
  )
}

// 이 파일이 손댈 수 있는 것 전부: public 표의 칸·제약·권한(표·칸·순서표)·트리거·색인, 모든 정책(storage 포함), public 함수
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
    policies: await q(`select schemaname, tablename, policyname, cmd, permissive, roles::text[] as roles, qual, with_check from pg_policies order by 1, 2, 3`),
    triggers: await q(`select tgrelid::regclass::text as tbl, tgname, pg_get_triggerdef(oid) as def from pg_trigger where not tgisinternal order by 1, 2`),
    functions: await q(
      `select p.oid::regprocedure::text as fn, pg_get_functiondef(p.oid) as def, p.prosecdef as definer, p.proconfig as config,
              p.provolatile as volatile, l.lanname as lang, pg_get_function_result(p.oid) as result,
              (select array_agg(item::text order by item::text) from unnest(p.proacl) item) as acl
       from pg_proc p join pg_language l on l.oid = p.prolang where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' order by 1`,
    ),
  }
}
const bare = (name: unknown) => String(name).replace(/^public\./, '')
const isMine = (name: unknown) => /^consulting_/.test(bare(name))
const isMyPolicy = (p: Row) => isMine(p.tablename) || (p.schemaname === 'storage' && /^컨설팅 /.test(String(p.policyname)))
/** 이 파일이 더한 것(consulting_ 이름)을 뺀 모양 */
const withoutThis = (shape: Shape): Shape => ({
  columns: shape.columns.filter((c) => !isMine(c.table_name)),
  constraints: shape.constraints.filter((c) => !isMine(c.tbl)),
  access: shape.access.filter((c) => !isMine(c.relname)),
  indexes: shape.indexes.filter((c) => !isMine(c.tablename)),
  policies: shape.policies.filter((p) => !isMyPolicy(p)),
  triggers: shape.triggers.filter((t) => !isMine(t.tbl)),
  functions: shape.functions.filter((f) => !isMine(f.fn)),
})
const fnOf = (shape: Shape, fn: string) => shape.functions.find((f) => bare(f.fn) === fn)
const runsAs = (acl: unknown, role: string) => ((acl as string[] | null) ?? []).some((item) => item.startsWith(`${role}=`) && /=[^/]*X/.test(item))

/** 이 파일 표를 뺀 모든 표(public · auth)의 줄 수 */
async function otherCounts(): Promise<Record<string, number>> {
  await operator()
  const counts: Record<string, number> = {}
  for (const { schemaname, tablename } of await rows(`select schemaname, tablename from pg_tables where schemaname in ('public', 'auth') order by 1, 2`)) {
    if (isMine(tablename)) continue
    counts[`${schemaname}.${tablename}`] = (await rows(`select count(*)::int as n from ${schemaname}.${tablename}`))[0]!.n as number
  }
  return counts
}
async function notesDump(): Promise<Record<string, Row[]>> {
  await operator()
  const dump: Record<string, Row[]> = {}
  for (const table of TABLES) dump[table] = await rows(`select to_jsonb(t) as row from public.${table} t order by to_jsonb(t)::text`)
  return dump
}

// ── 기록 줄 ─────────────────────────────────────────────────────────────
const visitId = (h: string) => `a0000000-0000-4000-8000-${h.slice(-12)}`
const taskId = (h: string) => `b0000000-0000-4000-8000-${h.slice(-12)}`
const NEW_ID = 'c0000000-0000-4000-8000-000000000001'
const visitRow = (h: string, id = visitId(h)): Row => ({
  id,
  hospital_id: h,
  kind: 'visit',
  status: 'done',
  day: '2026-12-01',
  next_day: '2026-12-20',
  title: '첫 방문',
  attendee: '원장님',
  summary: '신환 줄어듦',
  requests: '예약 보기',
  state: { from: '2026-11-01' },
})
const taskRow = (h: string, id = taskId(h)): Row => ({
  id,
  hospital_id: h,
  visit_id: visitId(h),
  kind: 'task',
  category: 'fresh',
  title: '신환 예약 안내',
  detail: '데스크 안내 글',
  owner: '실장',
  priority: 'high',
  due: '2026-12-31',
  status: 'open',
  done_on: null,
  metric: 'fresh',
  target: 12.5,
  started_on: '2026-12-02',
  verdict: null,
  verdict_note: null,
  shared: false,
})
/** 표마다 넣을 줄(주어도 되는 칸 전부) · 고칠 칸 하나. 방문·과제는 미리 심은 것과 다른 번호 */
const PROBES: Record<string, { row: (h: string) => Row; set: [string, unknown] }> = {
  consulting_clinics: {
    row: (h) => ({ hospital_id: h, manager: '김담당', opened_on: '2019-03-04', district: '역세권', doctors: 2, beds: 20, rooms: 4, memo: '주차 좁음' }),
    set: ['manager', '이담당'],
  },
  consulting_costs: {
    row: (h) => ({ hospital_id: h, month: '2026-11', rent: 9_000_000, mgmt: 0, interest: null, lease: 1, material: 2, outsourcing: 3, other: 4, doctor_pay: 5, staff_pay: null, note: '계약서' }),
    set: ['rent', 8_000_000],
  },
  consulting_visits: { row: (h) => visitRow(h, NEW_ID), set: ['title', '고친 제목'] },
  consulting_tasks: { row: (h) => taskRow(h, NEW_ID), set: ['title', '고친 제목'] },
  consulting_logs: { row: (h) => ({ hospital_id: h, task_id: taskId(h), kind: 'note', note: '통화함' }), set: ['note', '고친 글'] },
  consulting_savings: { row: (h) => ({ task_id: taskId(h), hospital_id: h, month: '2026-11', amount: 500_000, note: '소모품' }), set: ['amount', 400_000] },
  consulting_files: {
    row: (h) => ({ id: NEW_ID, hospital_id: h, task_id: taskId(h), visit_id: visitId(h), name: '견적서.pdf', mime: 'application/pdf', size: 1234 }),
    set: ['name', '바꾼 이름.pdf'],
  },
  consulting_scenarios: { row: (h) => ({ id: NEW_ID, hospital_id: h, name: '야간진료', body: { night: 2 }, result: { profit: 1 } }), set: ['name', '야간 두 번'] },
  consulting_reports: { row: (h) => ({ id: NEW_ID, hospital_id: h, month: '2026-11', audience: 'owner', title: '11월 보고서', ai: false, body: { v: 1 } }), set: ['title', '고친 보고서'] },
}
const keyOf = (table: string, h: string): [string, unknown] => {
  const row = PROBES[table]!.row(h)
  if (row.id !== undefined) return ['id', row.id]
  return table === 'consulting_logs' ? ['note', row.note] : ['hospital_id', h]
}
const insertRow = (table: string, h: string, extra: Row = {}) => put(`public.${table}`, { ...PROBES[table]!.row(h), ...extra })
const updateRow = (table: string, h: string, [column, value] = PROBES[table]!.set) => {
  const [key, at] = keyOf(table, h)
  return db.query(`update public.${table} set "${column}" = $1 where "${key}" = $2`, [value, at])
}
const deleteRow = (table: string, h: string) => {
  const [key, at] = keyOf(table, h)
  return db.query(`delete from public.${table} where "${key}" = $1`, [at])
}
const countOf = async (table: string, where = 'true', params: unknown[] = []) => (await rows(`select count(*)::int as n from public.${table} where ${where}`, params))[0]!.n as number

/** 기록 표를 비우고 의원마다 방문 하나 · 과제 하나를 운영자가 심는다 */
async function resetNotes(hospitals: readonly string[] = [HA, HB]) {
  await operator()
  await db.exec(`truncate ${TABLES.map((table) => `public.${table}`).join(', ')} restart identity cascade`)
  for (const h of hospitals) {
    await put('public.consulting_visits', visitRow(h))
    await put('public.consulting_tasks', taskRow(h))
  }
}

// ── 읽기 함수 부르기(지금 역할로) ──────────────────────────────────────────
type Answer = { hospital_id: string; row: Json }
type Ids = readonly (string | null)[] | null
const uuids = (ids: Ids) => (ids === null ? null : `{${ids.map((id) => id ?? 'null').join(',')}}`)
const call = async (sql: string, params: unknown[]) => (await rows(sql, params)) as unknown as Answer[]
const series = (ids: Ids, from: string | null = FROM, to: string | null = TO) =>
  call(`select hospital_id, "row" from public.consulting_series($1::uuid[], $2::date, $3::date)`, [uuids(ids), from, to])
const facts = (ids: Ids, from: string | null = FROM, to: string | null = TO) =>
  call(`select hospital_id, "row" from public.consulting_facts($1::uuid[], $2::date, $3::date)`, [uuids(ids), from, to])
const board = (id: string | null, key: string | null) => call(`select hospital_id, "row" from public.consulting_board($1::uuid, $2)`, [id, key])
const months = (ids: Ids) => call(`select hospital_id, "row" from public.consulting_months($1::uuid[])`, [uuids(ids)])
const inj = (id: string | null) => call(`select hospital_id, "row" from public.consulting_inj($1::uuid)`, [id])
/** 다섯 함수를 맞는 인자로 한 번씩 */
const FIVE = [() => series([HB]), () => facts([HB]), () => board(HB, 'm11'), () => months([HB]), () => inj(HB)]
/** 다섯 함수의 답 전부(승인 안 된 의원도 목록에 넣는다) */
async function everyAnswer() {
  const all = [HA, HG, HB, HD, HC, HR]
  const answers: Record<string, Answer[]> = { series: await series(all), facts: await facts(all), months: await months(all) }
  for (const h of all) {
    answers[`inj ${h}`] = await inj(h)
    for (const key of ['m10', 'm11', 'q30d']) answers[`board ${h} ${key}`] = await board(h, key)
  }
  return answers
}

beforeAll(async () => {
  db = await PGlite.create()
  await db.exec(SUPABASE_MOCK)
  await db.exec(STORAGE_MOCK)
  for (const name of CHAIN_NAMES) {
    if (name === '20261122000000_multi_admin.sql') await db.exec(MULTI_ADMIN_SEED)
    await db.exec(read(`./migrations/${name}`))
  }
  await seed()
  before = await shapeOf(db)
  preCounts = await otherCounts()
  preBuckets = await rows('select * from storage.buckets order by id')
  await db.exec(MIGRATION)
  first = await shapeOf(db)
  // 첫 실행 뒤 표마다 줄을 넣고 바구니 설정을 바꿔 둔다. 두 번째 실행이 줄을 그대로 두고 바구니만 되돌리는지 본다(파일이 없으면 그 시험만 실패하게)
  try {
    await resetNotes()
    await become(A)
    for (const table of TABLES) await insertRow(table, HB)
    await operator()
    await db.exec(`update storage.buckets set public = true, file_size_limit = 1, allowed_mime_types = '{image/png}' where id = '${BUCKET}'`)
    firstNotes = await notesDump()
  } catch {
    firstNotes = null
  }
  await operator()
  await db.exec(MIGRATION)
  second = await shapeOf(db)
  postCounts = await otherCounts()
  postBuckets = await rows('select * from storage.buckets order by id')
  try {
    secondNotes = await notesDump()
  } catch {
    secondNotes = null
  }
}, 300_000)

afterAll(async () => {
  await db.close()
})

describe('AC-13202.1 파일 · 사슬 · 두 번 실행', SLOW, () => {
  it('AC-13202.1: 파일은 LF이고 머리 주석에 실행 · 먼저 넣을 것 · 두 번 · 관문 · 권한 · 명세 번호가 있다', () => {
    expect(MIGRATION).not.toBe('')
    expect(MIGRATION).not.toContain('\r')
    expect(MIGRATION.endsWith('\n')).toBe(true)
    const lines = MIGRATION.split('\n')
    const head = lines.slice(0, lines.findIndex((line) => !/^--/.test(line))).join('\n')
    for (const word of ['spec consulting REQ-13202·REQ-13203', '실행:', '먼저', '두 번 붙여 넣어도 그대로다', '관문:', '무엇을 왜', '권한:']) expect(head, word).toContain(word)
    for (const line of lines) expect(line).not.toMatch(/^\s*\\/) // psql 전용 명령 없음
  })

  it('AC-13202.1: 맨 위 문장은 모두 컨설팅 이름만 만들거나 바꾼다(다른 표 · 정책 · 함수를 건드리는 문장이 없다)', () => {
    const statements = TOP.split(';')
      .map((one) => one.replace(/\s+/g, ' ').trim())
      .filter((one) => one !== '')
    expect(statements.length).toBeGreaterThan(50)
    const list = String.raw`public\.consulting_\w+(?:, ?public\.consulting_\w+)*`
    const allowed = [
      /^create table if not exists public\.consulting_\w+ \(/,
      /^create index if not exists consulting_\w+ on public\.consulting_\w+ \(/,
      /^alter table public\.consulting_\w+ enable row level security$/,
      new RegExp(`^revoke all on (table|sequence) ${list} from public, anon, authenticated$`),
      /^revoke all on function public\.consulting_\w+\([^)]*\) from public, anon, authenticated$/,
      new RegExp(`^grant [a-z_, ()]+ on table ${list} to authenticated$`),
      /^grant execute on function public\.consulting_(series|facts|board|months|inj)\([^)]*\) to authenticated$/,
      /^drop policy if exists "컨설팅 [^"]+" on (public\.consulting_\w+|storage\.objects)$/,
      /^create policy "컨설팅 [^"]+" on (public\.consulting_\w+|storage\.objects) for (all|select|insert|delete) to authenticated /,
      /^create or replace function public\.consulting_\w+\(/,
      /^create or replace trigger consulting_\w+ (before|after) [a-z ]+ on public\.consulting_\w+ for each row execute function public\.consulting_\w+\(\)$/,
      /^insert into storage\.buckets \([^)]*\) values \('consulting-files', /,
    ]
    for (const one of statements) expect(allowed.some((shape) => shape.test(one)), one.slice(0, 160)).toBe(true)
  })

  it('AC-13202.1: 표 아홉 · 함수 여덟 · 정책 열셋(표 열 · 바구니 셋)이 늘고, 다른 표 · 칸 · 제약 · 색인 · 정책 · 트리거 · 권한 · 함수 글은 하나도 안 바뀐다', () => {
    const tables = (shape: Shape) => new Set(shape.columns.map((c) => c.table_name))
    expect([...tables(first)].filter((name) => !tables(before).has(name)).sort()).toEqual([...TABLES].sort())
    const added = first.functions.map((f) => bare(f.fn)).filter((fn) => fnOf(before, fn) === undefined)
    expect(added.sort()).toEqual([...READ_FNS, ...INNER_FNS].sort())
    expect(first.functions).toHaveLength(before.functions.length + 8)
    expect(first.policies).toHaveLength(before.policies.length + 13)
    expect(before.policies.filter(isMyPolicy)).toEqual([])
    expect(before.policies.length).toBeGreaterThan(100)
    expect(withoutThis(first)).toEqual(before)
    for (const p of first.policies.filter(isMyPolicy)) expect(Buffer.byteLength(String(p.policyname)), String(p.policyname)).toBeLessThanOrEqual(63)
  })

  it('AC-13202.1: 두 번째 실행은 모양을 하나도 바꾸지 않고, 있던 표의 줄 수 · 다른 바구니 · 컨설팅 줄(만든 사람 · 시각까지)도 그대로다. 바구니 설정만 되돌린다', () => {
    expect(first.access.filter((t) => isMine(t.relname)).length).toBeGreaterThan(9) // 표 아홉과 기록 번호 순서표
    expect(second).toEqual(first)
    expect(postCounts).toEqual(preCounts)
    expect(postBuckets.filter((b) => b.id !== BUCKET)).toEqual(preBuckets)
    expect(postBuckets.find((b) => b.id === BUCKET)).toMatchObject({ name: BUCKET, public: false, file_size_limit: MAX_FILE, allowed_mime_types: null })
    expect(firstNotes).not.toBeNull()
    for (const table of TABLES) expect(firstNotes![table]!.length, table).toBeGreaterThan(0)
    expect(secondNotes).toEqual(firstNotes)
  })

  it('AC-13202.1: 컨설팅 표에는 보는 중 restrictive 정책이 없고 정책 열 개가 모두 admins 줄만 본다', () => {
    const mine = first.policies.filter((p) => p.schemaname === 'public' && isMine(p.tablename))
    expect(mine).toHaveLength(10)
    for (const p of mine) {
      expect(p).toMatchObject({ permissive: 'PERMISSIVE', roles: ['authenticated'] })
      for (const text of [p.qual, p.with_check]) {
        if (text !== null) expect(String(text), String(p.policyname)).toMatch(/EXISTS \( SELECT 1\s+FROM (public\.)?admins a\s+WHERE \(a\.user_id = \( SELECT auth\.uid\(\) AS uid\)\)\)/)
      }
    }
    expect(
      mine
        .filter((p) => p.tablename === 'consulting_logs')
        .map((p) => p.cmd)
        .sort(),
    ).toEqual(['INSERT', 'SELECT'])
    expect(mine.filter((p) => p.tablename !== 'consulting_logs').map((p) => p.cmd)).toEqual(Array.from({ length: 8 }, () => 'ALL'))
  })
})

describe('AC-13202.2 관리자의 읽기 · 넣기 · 고치기 · 지우기', SLOW, () => {
  beforeEach(() => resetNotes())

  it('AC-13202.2: 권한은 정해 둔 칸만이다 — RLS 켜짐, anon · PUBLIC은 아무 권한 없음, 만든 사람 · 시각 칸은 넣지도 고치지도 못하고 기록 번호 순서표도 닫혀 있다', async () => {
    await operator()
    for (const table of TABLES) {
      expect(first.access.find((t) => t.relname === table), table).toMatchObject({ relrowsecurity: true })
      const has = async (role: string, privilege: string) => (await rows(`select has_table_privilege($1, $2, $3) as ok`, [role, `public.${table}`, privilege]))[0]!.ok
      for (const privilege of ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) {
        expect(await has('anon', privilege), `anon ${table} ${privilege}`).toBe(false)
        const open = privilege === 'SELECT' || (privilege === 'DELETE' && COLUMNS[table]!.remove)
        expect(await has('authenticated', privilege), `authenticated ${table} ${privilege}`).toBe(open) // 넣기·고치기는 칸마다만
      }
      const columns = await rows(
        `select column_name as name, has_column_privilege('authenticated', $1, column_name, 'INSERT') as ins, has_column_privilege('authenticated', $1, column_name, 'UPDATE') as upd,
                has_column_privilege('anon', $1, column_name, 'SELECT, INSERT, UPDATE, REFERENCES') as anon
           from information_schema.columns where table_schema = 'public' and table_name = $2`,
        [`public.${table}`, table],
      )
      const named = (flag: string) =>
        columns
          .filter((c) => c[flag])
          .map((c) => c.name)
          .sort()
      expect(named('ins'), table).toEqual([...COLUMNS[table]!.insert].sort())
      expect(named('upd'), table).toEqual([...COLUMNS[table]!.update].sort())
      expect(named('anon'), table).toEqual([])
    }
    for (const role of ['anon', 'authenticated']) {
      expect((await rows(`select has_sequence_privilege($1, 'public.consulting_logs_id_seq', 'USAGE, SELECT, UPDATE') as ok`, [role]))[0]!.ok, role).toBe(false)
    }
  })

  it('AC-13202.2: 관리자 둘 모두 자기 의원이든 남의 의원이든 표마다 넣고 · 읽고 · 고치고 · 지운다. 파일 줄 · 보고서는 고치기, 기록은 고치기 · 지우기가 없다', async () => {
    for (const user of [A, G]) {
      for (const h of [HA, HB]) {
        for (const table of TABLES) {
          const name = `${user.slice(-2)} ${h.slice(-2)} ${table}`
          await resetNotes()
          await become(user)
          expect(await outcome(() => insertRow(table, h)), `${name} 넣기`).toBe('ok 1')
          const [key, at] = keyOf(table, h)
          const found = await rows(`select to_jsonb(t) as row from public.${table} t where "${key}" = $1`, [at])
          expect(found, name).toHaveLength(1)
          expect(found[0]!.row, name).toMatchObject(PROBES[table]!.row(h))
          const saved = found[0]!.row as Row
          for (const by of ['created_by', 'updated_by']) if (by in saved) expect(saved[by], `${name} ${by}`).toBe(user)
          expect(await outcome(() => updateRow(table, h)), `${name} 고치기`).toBe(COLUMNS[table]!.update.length > 0 ? 'ok 1' : 'error 42501')
          expect(await outcome(() => deleteRow(table, h)), `${name} 지우기`).toBe(COLUMNS[table]!.remove ? 'ok 1' : 'error 42501')
        }
      }
    }
  })

  it('AC-13202.2: 만든 사람 · 만든 시각 · 고친 사람 · 고친 시각 칸을 적어 넣거나 고치면 42501이다', async () => {
    const tried: string[] = []
    for (const table of TABLES) {
      const columns = first.columns.filter((c) => c.table_name === table).map((c) => String(c.column_name))
      for (const column of ['created_by', 'created_at', 'updated_by', 'updated_at', 'at', 'before', 'after'].filter((name) => columns.includes(name))) {
        const value = column.endsWith('_by') ? B : column === 'before' || column === 'after' ? 'open' : '2020-01-01T00:00:00Z'
        await resetNotes()
        await become(A)
        expect(await outcome(() => insertRow(table, HB, { [column]: value })), `${table}.${column} 넣기`).toBe('error 42501')
        expect(await outcome(() => insertRow(table, HB)), table).toBe('ok 1')
        expect(await outcome(() => updateRow(table, HB, [column, value])), `${table}.${column} 고치기`).toBe('error 42501')
        tried.push(`${table}.${column}`)
      }
    }
    expect(tried).toHaveLength(22)
  })

  it('AC-13202.2: 같은 열쇠로 다시 넣으면 고쳐진다(upsert) — 의원 정보 · 비용 · 절감. 고친 시각이 새로 찍히고 고친 사람은 마지막에 고친 관리자다', async () => {
    const KEYS: Record<string, string> = { consulting_clinics: 'hospital_id', consulting_costs: 'hospital_id, month', consulting_savings: 'task_id, month' }
    for (const [table, key] of Object.entries(KEYS)) {
      const columns = Object.keys(PROBES[table]!.row(HB))
      const [column, value] = PROBES[table]!.set
      const upsert = (row: Row) =>
        db.query(
          `insert into public.${table} (${columns.join(', ')}) select ${columns.join(', ')} from json_populate_record(null::public.${table}, $1::json)
           on conflict (${key}) do update set ${columns.map((name) => `${name} = excluded.${name}`).join(', ')}`,
          [JSON.stringify(row)],
        )
      const saved = async () => (await rows(`select to_jsonb(t) as row from public.${table} t`))[0]!.row as Row
      await become(A)
      expect(await outcome(() => upsert(PROBES[table]!.row(HB))), table).toBe('ok 1')
      const old = await saved()
      await pause()
      await become(G)
      expect(await outcome(() => upsert({ ...PROBES[table]!.row(HB), [column]: value })), table).toBe('ok 1')
      const now = await saved()
      expect(now[column], table).toBe(value)
      expect(await countOf(table), table).toBe(1)
      expect(new Date(String(now.updated_at)).getTime(), table).toBeGreaterThan(new Date(String(old.updated_at)).getTime())
      if ('updated_by' in now) expect([old.updated_by, now.updated_by], table).toEqual([A, G])
    }
  })

  it('AC-13202.2: 방문 · 과제 · 시뮬레이션도 고치면 고친 시각이 새로 찍히고 만든 사람 · 만든 시각은 그대로다', async () => {
    for (const table of ['consulting_visits', 'consulting_tasks', 'consulting_scenarios']) {
      await resetNotes()
      await become(A)
      await insertRow(table, HB)
      const saved = async () => (await rows(`select to_jsonb(t) as row from public.${table} t where id = $1`, [NEW_ID]))[0]!.row as Row
      const old = await saved()
      await pause()
      await become(G)
      expect(await outcome(() => updateRow(table, HB)), table).toBe('ok 1')
      const now = await saved()
      expect(new Date(String(now.updated_at)).getTime(), table).toBeGreaterThan(new Date(String(old.updated_at)).getTime())
      expect([now.created_by, now.created_at], table).toEqual([A, old.created_at])
    }
  })

  it('AC-13202.2: 과제는 끝난 상태와 끝난 날이 짝이어야 하고(23514), 다른 의원 방문에는 이을 수 없다(23503)', async () => {
    await become(A)
    const task = (extra: Row) => outcome(() => insertRow('consulting_tasks', HB, extra))
    expect(await task({ status: 'done', done_on: null })).toBe('error 23514')
    expect(await task({ status: 'open', done_on: '2026-12-10' })).toBe('error 23514')
    expect(await task({ visit_id: visitId(HA) })).toBe('error 23503')
    expect(await task({ visit_id: null })).toBe('ok 1')
    const edit = (set: string) => outcome(() => db.query(`update public.consulting_tasks set ${set} where id = $1`, [NEW_ID]))
    expect(await edit(`status = 'done'`)).toBe('error 23514')
    expect(await edit(`status = 'done', done_on = date '2026-12-10'`)).toBe('ok 1')
    expect(await edit(`status = 'doing'`)).toBe('error 23514')
    expect(await edit(`status = 'doing', done_on = null`)).toBe('ok 1')
    expect(await edit(`visit_id = '${visitId(HA)}'`)).toBe('error 23503')
    // 절감 · 파일 · 메모도 그 의원의 과제 · 방문에만 이어진다
    expect(await outcome(() => insertRow('consulting_savings', HB, { task_id: taskId(HA) }))).toBe('error 23503')
    expect(await outcome(() => insertRow('consulting_logs', HB, { task_id: taskId(HA) }))).toBe('error 23503')
    expect(await outcome(() => insertRow('consulting_files', HB, { task_id: taskId(HA) }))).toBe('error 23503')
    expect(await outcome(() => insertRow('consulting_files', HB, { visit_id: visitId(HA) }))).toBe('error 23503')
  })

  it('AC-13202.2: 정해 둔 범위 밖 값은 23514이고, 비용의 빈 칸(모름)은 0과 다르게 남는다', async () => {
    await become(A)
    const WRONG: [string, Row][] = [
      ['consulting_clinics', { opened_on: 'infinity' }],
      ['consulting_clinics', { opened_on: '1959-12-31' }],
      ['consulting_clinics', { manager: '' }],
      ['consulting_clinics', { beds: -1 }],
      ['consulting_costs', { month: '2026-13' }],
      ['consulting_costs', { rent: -1 }],
      ['consulting_visits', { kind: 'mail' }],
      ['consulting_visits', { title: '' }],
      ['consulting_visits', { state: [] }],
      ['consulting_visits', { state: { text: 'x'.repeat(65_536) } }],
      ['consulting_tasks', { category: 'nope' }],
      ['consulting_tasks', { status: 'done', done_on: 'infinity' }],
      ['consulting_tasks', { target: 'NaN' }],
      ['consulting_logs', { note: '' }],
      ['consulting_savings', { month: '2026-1' }],
      ['consulting_files', { size: 0 }],
      ['consulting_files', { size: MAX_FILE + 1 }],
      ['consulting_scenarios', { body: [] }],
      ['consulting_reports', { audience: 'all' }],
      ['consulting_reports', { body: { text: 'x'.repeat(131_072) } }],
    ]
    for (const [table, extra] of WRONG) expect(await outcome(() => insertRow(table, HB, extra)), `${table} ${JSON.stringify(extra).slice(0, 60)}`).toBe('error 23514')
    expect(await outcome(() => insertRow('consulting_files', HB, { size: MAX_FILE }))).toBe('ok 1')
    expect(await outcome(() => insertRow('consulting_costs', HB))).toBe('ok 1')
    expect((await rows('select mgmt, interest, staff_pay from public.consulting_costs'))[0]).toEqual({ mgmt: 0, interest: null, staff_pay: null })
  })

  it('AC-13202.2: 방문을 지우면 과제 · 파일은 남고 이음만 비며, 과제를 지우면 기록 · 절감은 함께 지워지고 파일은 남는다', async () => {
    await become(A)
    await insertRow('consulting_files', HB)
    await insertRow('consulting_savings', HB)
    await insertRow('consulting_logs', HB)
    expect(await outcome(() => db.query('delete from public.consulting_visits where id = $1', [visitId(HB)]))).toBe('ok 1')
    expect((await rows('select visit_id, hospital_id from public.consulting_tasks where id = $1', [taskId(HB)]))[0]).toEqual({ visit_id: null, hospital_id: HB })
    expect((await rows('select visit_id, task_id from public.consulting_files'))[0]).toEqual({ visit_id: null, task_id: taskId(HB) })
    expect(await countOf('consulting_logs', 'task_id = $1', [taskId(HB)])).toBe(2)
    expect(await outcome(() => db.query('delete from public.consulting_tasks where id = $1', [taskId(HB)]))).toBe('ok 1')
    expect(await countOf('consulting_logs', 'task_id = $1', [taskId(HB)])).toBe(0)
    expect(await countOf('consulting_savings')).toBe(0)
    expect((await rows('select visit_id, task_id, hospital_id from public.consulting_files'))[0]).toEqual({ visit_id: null, task_id: null, hospital_id: HB })
    expect(await countOf('consulting_tasks', 'id = $1', [taskId(HA)])).toBe(1)
  })

  it('AC-13202.2: 만든 관리자 계정이 지워져도 줄은 남고 만든 사람만 빈다. 의원이 지워지면 그 의원 줄만 함께 지워진다', async () => {
    const X = '00000000-0000-4000-8000-0000000000f7'
    const HX = hospitalOf(X)
    await operator()
    await db.query('insert into auth.users (id, email) values ($1, $2)', [X, emailOf(X)])
    await put('public.hospitals', { id: HX, owner_id: X, name: '잠깐의원', applicant_name: '홍길동', email: emailOf(X), status: 'approved' })
    await db.query('insert into public.admins (user_id) values ($1)', [X])
    await put('public.consulting_visits', visitRow(HX))
    await put('public.consulting_tasks', taskRow(HX))
    await become(X)
    for (const table of TABLES) await insertRow(table, HB)
    await put('public.consulting_savings', { task_id: taskId(HX), hospital_id: HX, month: '2026-11', amount: 1 })
    await put('public.consulting_files', { id: 'c0000000-0000-4000-8000-000000000002', hospital_id: HX, task_id: taskId(HX), visit_id: visitId(HX), name: 'a', mime: 'b', size: 1 })
    await operator()
    // 계정을 지우면 그 계정의 의원(HX)도 함께 지워진다(hospitals.owner_id cascade)
    expect(await outcome(() => db.query('delete from auth.users where id = $1', [X]))).toBe('ok 1')
    for (const table of TABLES) {
      expect(await countOf(table, 'hospital_id = $1', [HX]), `${table} HX`).toBe(0)
      expect(await countOf(table, 'hospital_id = $1', [HB]), `${table} HB`).toBeGreaterThan(0)
      const by = first.columns.find((c) => c.table_name === table && ['created_by', 'updated_by'].includes(String(c.column_name)))
      if (by !== undefined) expect(await countOf(table, `"${by.column_name}" = $1`, [X]), `${table} ${by.column_name}`).toBe(0)
    }
  })
})

describe('AC-13202.3 관리자 아닌 사람', SLOW, () => {
  beforeEach(async () => {
    await resetNotes()
    await become(A)
    for (const table of TABLES) await insertRow(table, HB)
  })

  it.each(OUTSIDERS)('AC-13202.3: %s은(는) 표 아홉에서 한 줄도 못 보고, 넣기는 42501, 고치기 · 지우기는 0줄(권한 없는 표는 42501)이다', async (_who, user) => {
    const keep = await notesDump()
    for (const h of [HB, STATUS[user] === undefined ? HA : hospitalOf(user)]) {
      for (const table of TABLES) {
        await become(user)
        const name = `${table} ${h.slice(-2)}`
        expect(await countOf(table), name).toBe(0)
        const fresh = PROBES[table]!.row(h).id === undefined ? {} : { id: 'c0000000-0000-4000-8000-000000000009' }
        expect(await outcome(() => insertRow(table, h, fresh)), `${name} 넣기`).toBe('error 42501')
        expect(await outcome(() => updateRow(table, h)), `${name} 고치기`).toBe(COLUMNS[table]!.update.length > 0 ? 'ok 0' : 'error 42501')
        expect(await outcome(() => deleteRow(table, h)), `${name} 지우기`).toBe(COLUMNS[table]!.remove ? 'ok 0' : 'error 42501')
      }
    }
    expect(await notesDump()).toEqual(keep)
  })

  it('AC-13202.3: anon은 표 아홉 모두 읽기 · 쓰기 권한이 없고(42501), 로그인은 했지만 사람을 알 수 없는 요청도 한 줄을 못 본다', async () => {
    const keep = await notesDump()
    for (const table of TABLES) {
      await becomeAnon()
      await expect(countOf(table), table).rejects.toThrow(new RegExp(`permission denied for table ${table}`))
      for (const run of [() => insertRow(table, HB), () => updateRow(table, HB), () => deleteRow(table, HB)]) expect(await outcome(run), table).toBe('error 42501')
      await operator()
      await db.exec('set role authenticated')
      expect(await countOf(table), table).toBe(0)
      expect(await outcome(() => insertRow(table, HA)), table).toBe('error 42501')
    }
    expect(await notesDump()).toEqual(keep)
  })

  it('AC-13202.3: 관리자에서 빠진 사람은 바로 못 본다(자기가 적은 줄도)', async () => {
    await operator()
    await db.query('delete from public.admins where user_id = $1', [A])
    try {
      await become(A)
      for (const table of TABLES) expect(await countOf(table), table).toBe(0)
      expect(await outcome(() => insertRow('consulting_clinics', HA))).toBe('error 42501')
    } finally {
      await operator()
      await db.query('insert into public.admins (user_id) values ($1)', [A])
    }
  })
})

describe('AC-13202.4 과제 기록', SLOW, () => {
  beforeEach(() => resetNotes())
  const logs = () => rows(`select kind, before, after, note, created_by, hospital_id from public.consulting_logs where task_id = $1 order by id`, [NEW_ID])
  const edit = (set: string) => outcome(() => db.query(`update public.consulting_tasks set ${set} where id = $1`, [NEW_ID]))

  it('AC-13202.4: 만들면 처음 상태가, 상태 · 기한 · 담당을 바꾸면 전 · 뒤가 바꾼 사람과 함께 쌓인다. 다른 칸이나 같은 값은 쌓이지 않는다', async () => {
    await become(A)
    await insertRow('consulting_tasks', HB)
    const made = { kind: 'created', before: null, after: 'open', note: null, created_by: A, hospital_id: HB }
    expect(await logs()).toEqual([made])
    expect(await edit(`title = '새 제목', detail = null, priority = 'low', metric = null, target = null, status = 'open', due = due, owner = owner`)).toBe('ok 1')
    expect(await logs()).toEqual([made])
    await become(G)
    expect(await edit(`status = 'done', done_on = date '2026-12-12', due = null, owner = '부장'`)).toBe('ok 1')
    expect(await edit(`due = date '2027-01-15', owner = null`)).toBe('ok 1')
    const by = { note: null, created_by: G, hospital_id: HB }
    expect(await logs()).toEqual([
      made,
      { kind: 'status', before: 'open', after: 'done', ...by },
      { kind: 'due', before: '2026-12-31', after: null, ...by },
      { kind: 'owner', before: '실장', after: '부장', ...by },
      { kind: 'due', before: null, after: '2027-01-15', ...by },
      { kind: 'owner', before: '부장', after: null, ...by },
    ])
  })

  it('AC-13202.4: 관리자도 기록을 고치거나 지울 수 없고, 메모만 더한다(지어낸 바뀜 기록은 막힘)', async () => {
    await become(A)
    await insertRow('consulting_tasks', HB)
    const note = (extra: Row) => outcome(() => put('public.consulting_logs', { hospital_id: HB, task_id: NEW_ID, kind: 'note', note: '통화함', ...extra }))
    for (const kind of ['created', 'status', 'due', 'owner']) expect(await note({ kind, note: null }), kind).toBe('error 42501')
    expect(await note({ before: 'open' })).toBe('error 42501')
    expect(await note({ after: 'done' })).toBe('error 42501')
    expect(await note({ note: null })).toBe('error 23514')
    expect(await note({ note: 'x'.repeat(1001) })).toBe('error 23514')
    expect(await note({})).toBe('ok 1')
    expect((await logs()).map((l) => [l.kind, l.note, l.created_by])).toEqual([
      ['created', null, A],
      ['note', '통화함', A],
    ])
    for (const sql of [
      `update public.consulting_logs set note = '고침'`,
      'update public.consulting_logs set at = now()',
      'delete from public.consulting_logs',
      'truncate public.consulting_logs',
    ]) {
      expect(await outcome(() => db.query(sql)), sql).toBe('error 42501')
    }
    expect(await logs()).toHaveLength(2)
  })
})

describe('AC-13202.5 바구니 consulting-files', SLOW, () => {
  const U1 = 'd0000000-0000-4000-8000-000000000001'
  const U2 = 'd0000000-0000-4000-8000-000000000002'
  const upload = (name: string) => outcome(() => db.query('insert into storage.objects (bucket_id, name) values ($1, $2)', [BUCKET, name]))
  const stored = async () => (await rows('select name from storage.objects where bucket_id = $1 order by name', [BUCKET])).map((r) => r.name)
  beforeEach(async () => {
    await operator()
    await db.exec('truncate storage.objects')
  })

  it('AC-13202.5: 바구니는 공개가 아니고 한 파일 20MB까지이며, 정책은 읽기 · 올리기 · 지우기 셋뿐이다(고치기 없음)', async () => {
    await operator()
    expect(await rows('select name, public, file_size_limit, allowed_mime_types from storage.buckets where id = $1', [BUCKET])).toEqual([
      { name: BUCKET, public: false, file_size_limit: MAX_FILE, allowed_mime_types: null },
    ])
    const mine = first.policies.filter((p) => p.schemaname === 'storage' && `${p.qual ?? ''} ${p.with_check ?? ''}`.includes(`'${BUCKET}'::text`))
    expect(mine.map((p) => p.cmd).sort()).toEqual(['DELETE', 'INSERT', 'SELECT'])
    for (const p of mine) expect(p).toMatchObject({ tablename: 'objects', permissive: 'PERMISSIVE', roles: ['authenticated'] })
  })

  it('AC-13202.5: 관리자는 소문자 uuid 이름으로만 올리고, 읽고, 지운다(다른 관리자가 올린 것도). 이름은 못 바꾼다', async () => {
    await become(A)
    expect(await upload(U1)).toBe('ok 1')
    for (const bad of ['견적서.pdf', `${U2}.pdf`, `x/${U2}`, U2.toUpperCase(), ` ${U2}`, `${U2}\n`, '']) expect(await upload(bad), JSON.stringify(bad)).toBe('error 42501')
    await become(G)
    expect(await stored()).toEqual([U1])
    expect(await outcome(() => db.query('update storage.objects set name = $1 where bucket_id = $2', [U2, BUCKET]))).toBe('ok 0')
    expect(await outcome(() => db.query('delete from storage.objects where bucket_id = $1 and name = $2', [BUCKET, U1]))).toBe('ok 1')
    expect(await stored()).toEqual([])
  })

  it('AC-13202.5: 원장 · 대기 · 거절 · 데스크 · 병원 없는 사람 · anon은 올리지도 · 보지도 · 지우지도 못한다', async () => {
    await become(A)
    expect(await upload(U1)).toBe('ok 1')
    for (const [who, user] of [...OUTSIDERS, ['anon', null] as const]) {
      if (user === null) await becomeAnon()
      else await become(user)
      expect(await upload(U2), who).toBe('error 42501')
      expect(await stored(), who).toEqual([])
      expect(await outcome(() => db.query('delete from storage.objects where bucket_id = $1', [BUCKET])), who).toBe('ok 0')
    }
    await operator()
    expect(await stored()).toEqual([U1])
  })
})

describe('AC-13203.1 읽기 함수 다섯의 답', SLOW, () => {
  it('AC-13203.1: consulting_series는 의원마다 한 줄, 표마다 날 차례 배열이고 칸 차례가 정해 둔 그대로다(모르는 값은 null, 사람이 정한 도착이 먼저, 기간 밖 없음)', async () => {
    await become(A)
    const found = await series([HB, HA])
    expect(found.map((one) => one.hospital_id)).toEqual([HA, HB])
    expect(found[0]!.row).toEqual(EMPTY_SERIES)
    expect(found[1]!.row).toEqual(SERIES_HB)
  })

  it('AC-13203.1: consulting_series는 800일까지 주고, 801일째 줄은 기간을 하루 옮겨야 온다', async () => {
    await become(A)
    const start = addDays(TO, -800)
    const [whole] = await series([HD], addDays(start, 1), TO)
    const days = whole!.row.stats as unknown[][]
    expect(days).toHaveLength(800)
    expect(days[0]).toEqual([addDays(start, 1), false, 7, null, null, null, null, null, null, null, null])
    expect(days.map((d) => d[0])).toEqual(Array.from({ length: 800 }, (_, i) => addDays(start, i + 1)))
    const [oldest] = await series([HD], start, start)
    expect((oldest!.row.stats as unknown[][])[0]![0]).toBe(start)
  })

  it('AC-13203.1: consulting_facts는 design.md §3-2의 칸만, 차례대로, 기간의 달만 준다. 병원 정보 줄이 없는 의원은 가입 때 EMR과 빈 값이다', async () => {
    await become(A)
    const found = await facts([HB, HA])
    expect(found.map((one) => one.hospital_id)).toEqual([HA, HB])
    expect(found[0]!.row).toEqual(EMPTY_FACTS)
    expect(found[1]!.row).toEqual(factsOf(HB))
  })

  it('AC-13203.1: consulting_board는 admin_snapshot_rows와 같은 칸이고 원장님별 · 치료별 나눔까지 저장본 그대로이며 앱 검사를 지난다(시행자 목록만 빔)', async () => {
    await become(A)
    const found = await board(HB, 'm11')
    expect(found).toHaveLength(1)
    const { hospital_id, row } = found[0]!
    expect(hospital_id).toBe(HB)
    expect(Object.keys(row).sort()).toEqual(['as_of', 'body', 'part', 'period_key', 'sig', 'span', 'updated_at'])
    expect(row).toMatchObject({ period_key: 'm11', part: 'board', as_of: AS_OF, span: spanOf('m11'), sig: SIG })
    expect(row.body).toEqual(plain({ v: 1, totals: { ...FULL, people: { ...FULL.people!, staff: [] } } }))
    expect(validateSnapshotRow({ key: row.period_key, part: row.part, asOf: row.as_of, span: row.span, sig: row.sig, body: row.body })).not.toBeNull()
    expect((await board(HB, 'm10'))[0]!.row.body).toEqual(plain({ v: 1, totals: NONE }))
    expect(await board(HB, 'm09')).toEqual([]) // 저장본 없음
    expect(await board(HA, 'm11')).toEqual([])
  })

  it('AC-13203.1: consulting_months는 의원마다 한 줄, 달 저장본마다 흐름에 쓰는 칸만 준다(세지 못한 탭은 null, 저장본 없는 의원은 빈 목록)', async () => {
    await become(A)
    const found = await months([HB, HA])
    expect(found.map((one) => one.hospital_id)).toEqual([HA, HB])
    expect(found[0]!.row).toEqual({ months: [] })
    const none = { docs: null, doc_keys: null, fresh: { all: null, byDoc: null }, keep: null, flow: null, lines: null, mix: null }
    expect(found[1]!.row).toEqual(
      plain({
        months: [
          { period_key: 'm10', as_of: AS_OF, span: spanOf('m10'), ...none },
          {
            period_key: 'm11',
            as_of: AS_OF,
            span: spanOf('m11'),
            docs: FULL.people!.docs,
            doc_keys: FULL.summary!.docs,
            fresh: { all: FULL.retention!.fresh.cur.all, byDoc: FULL.retention!.fresh.cur.byDoc },
            keep: FULL.retention!.keep.cur.all,
            flow: FULL.retention!.flow,
            lines: FULL.rx!.all.lines,
            mix: FULL.revenue!.all.mix,
          },
        ],
      }),
    )
    for (const list of [FULL.people!.docs, FULL.summary!.docs]) expect(list.length).toBeGreaterThan(0)
    for (const value of [FULL.retention!.flow, FULL.retention!.keep.cur.all, FULL.revenue!.all.mix, FULL.rx!.all.lines]) expect(value).toBeTruthy()
  })

  it('AC-13203.1: consulting_inj는 묶음마다 최근 13달을 새 달부터 준다(묶음이 여럿이어도 13달이 줄지 않고, 오래된 달만 있는 옛 묶음은 없다)', async () => {
    await become(A)
    const found = await inj(HB)
    for (const { hospital_id, row } of found) {
      expect(hospital_id).toBe(HB)
      expect(Object.keys(row).sort()).toEqual(['grp', 'loaded_to', 'month', 'page'])
    }
    const recent = Array.from({ length: 13 }, (_, i) => addMonths(INJ_LAST, -i))
    expect(found.map(({ row }) => [row.month, row.grp])).toEqual(
      recent.flatMap((month) => [
        [month, G1],
        [month, G2],
      ]),
    )
    expect(found[0]!.row).toEqual({ month: INJ_LAST, grp: G1, loaded_to: '2026-11-30', page: injPage(INJ_LAST, G1) })
    expect(await inj(HA)).toEqual([])
  })
})

describe('AC-13203.2 관리자만', SLOW, () => {
  it('AC-13203.2: 다섯 함수는 plpgsql · 정의자 · 안정 · search_path 빔 · 답 (hospital_id, row)이고 authenticated만 실행 권한이 있다. 안쪽 함수 셋은 아무도 없다', () => {
    for (const fn of READ_FNS) {
      const found = fnOf(first, fn)
      expect(found, fn).toMatchObject({ lang: 'plpgsql', definer: true, volatile: 's', result: 'TABLE(hospital_id uuid, "row" jsonb)', config: ['search_path=""'] })
      expect([runsAs(found?.acl, 'authenticated'), runsAs(found?.acl, 'anon'), runsAs(found?.acl, '')], fn).toEqual([true, false, false])
    }
    for (const fn of INNER_FNS) {
      const found = fnOf(first, fn)
      expect(found, fn).toMatchObject({ config: ['search_path=""'] })
      expect(found?.acl, fn).not.toBeNull() // null이면 기본값(PUBLIC 실행)이다
      for (const role of ['authenticated', 'anon', '']) expect(runsAs(found?.acl, role), `${fn} ${role}`).toBe(false)
    }
  })

  it.each(OUTSIDERS)('AC-13203.2: %s은(는) 맞는 인자든 틀린 인자든 42501 not an admin이다', async (_who, user) => {
    await become(user)
    const wrong = [
      () => series([]),
      () => series(null, null, null),
      () => series([HB], TO, FROM),
      () => facts([]),
      () => facts(null, null, null),
      () => facts([HB], '2020-01-01', TO),
      () => board(null, null),
      () => board(HB, 'nope'),
      () => months([]),
      () => months(null),
      () => inj(null),
    ]
    for (const run of [...FIVE, ...wrong]) await expect(run(), run.toString()).rejects.toMatchObject(NOT_ADMIN)
  })

  it('AC-13203.2: 사람을 알 수 없는 요청(sub 없음)도 막고, anon은 부를 권한이 없다', async () => {
    await operator()
    await db.exec('set role authenticated')
    for (const run of FIVE) await expect(run(), run.toString()).rejects.toMatchObject(NOT_ADMIN)
    await becomeAnon()
    for (const run of FIVE) {
      await expect(run(), run.toString()).rejects.toMatchObject(NO_RIGHT)
      await expect(run(), run.toString()).rejects.toThrow(/permission denied for function consulting_/)
    }
  })

  it('AC-13203.2: 관문 함수 · 트리거 함수는 관리자도 바로 부를 수 없다', async () => {
    for (const user of [A, B, null]) {
      if (user === null) await becomeAnon()
      else await become(user)
      for (const sql of [`select public.consulting_ids('{${HB}}'::uuid[])`, 'select public.consulting_touch()', 'select public.consulting_task_log()']) {
        await expect(rows(sql), sql).rejects.toThrow(/permission denied for function consulting_/)
      }
    }
  })
})

describe('AC-13203.3 틀린 인자 · 승인된 의원만', SLOW, () => {
  const many = Array.from({ length: 31 }, (_, i) => `20000000-0000-4000-8000-${String(i).padStart(12, '0')}`)

  it('AC-13203.3: 의원 0곳(null · 빈 목록 · null뿐) · 31곳이면 22023이고 30곳은 된다', async () => {
    await become(A)
    for (const ids of [null, [], [null], many] as Ids[]) {
      for (const run of [() => series(ids), () => facts(ids), () => months(ids)]) await expect(run(), `${JSON.stringify(ids)?.slice(0, 20)} ${run}`).rejects.toMatchObject(BAD)
    }
    for (const run of [() => board(null, 'm11'), () => inj(null)]) await expect(run(), run.toString()).rejects.toMatchObject(BAD)
    for (const run of [() => series(many.slice(1)), () => facts(many.slice(1)), () => months(many.slice(1))]) expect(await run(), run.toString()).toEqual([])
  })

  it('AC-13203.3: 날짜가 null · 뒤바뀜 · 800일 넘음이면 22023이고, 딱 800일은 된다', async () => {
    await become(A)
    for (const ask of [series, facts]) {
      const WRONG: [string | null, string | null][] = [
        [null, TO],
        [FROM, null],
        [TO, FROM],
        [addDays(TO, -800), TO],
      ]
      for (const [from, to] of WRONG) await expect(ask([HB], from, to), `${from}~${to}`).rejects.toMatchObject(BAD)
      expect(await ask([HB], addDays(TO, -799), TO)).toHaveLength(1)
      expect(await ask([HB], TO, TO)).toHaveLength(1)
    }
  })

  it('AC-13203.3: 모르는 기간 열쇠는 22023이다', async () => {
    await become(A)
    for (const key of [null, '', 'all', 'm00', 'm13', 'm1', 'M11', 'q31d', 'm11 ', 'm11\n', 'months', "m11' or 'a' = 'a"]) await expect(board(HB, key), JSON.stringify(key)).rejects.toMatchObject(BAD)
    for (const key of ['q7d', 'q30d', 'q90d', 'q12m', 'ytd', 'm01', 'm12']) expect(await board(HB, key), key).toHaveLength(key === 'q30d' ? 1 : 0)
  })

  it('AC-13203.3: 대기 · 거절 · 없는 의원은 빠지고(같은 자료가 있어도) 같은 의원을 두 번 적어도 줄은 한 번이다', async () => {
    await operator()
    for (const h of [HC, HR]) {
      for (const table of ['stats_days', 'sales_days', 'sunap_days', 'calendar_appts', 'staff_members', 'stats_snapshots', 'stats_inj_weeks']) {
        expect(await countOf(table, 'hospital_id = $1', [h]), `${table} ${h}`).toBeGreaterThan(0)
      }
    }
    await become(A)
    const mixed = [HR, NOWHERE, HB, HC, HA, HB, null]
    for (const ask of [series, facts, months]) {
      expect((await ask(mixed)).map((one) => one.hospital_id)).toEqual([HA, HB])
      expect(await ask([HC, HR, NOWHERE])).toEqual([])
    }
    for (const h of [HC, HR, NOWHERE]) {
      expect(await board(h, 'm11')).toEqual([])
      expect(await inj(h)).toEqual([])
    }
  })
})

describe('AC-13203.4 개인정보 없음', SLOW, () => {
  it('AC-13203.4: 다섯 함수의 답 전체를 글로 펴도 환자 이름 · 차트번호 · 메모 · 전화, 직원 이름 · 연락처 · 계좌, 시행자 이름 · 의원 이름이 하나도 없다', async () => {
    // 찾는 글이 정말 자료에 들어 있다(빈 자료로 통과하지 않게)
    await operator()
    const saved: Row[][] = []
    for (const table of ['calendar_appts', 'calendar_allday', 'staff_members', 'staff_pay_lines', 'clinic_profiles', 'hospitals', 'stats_snapshots']) {
      saved.push(await rows(`select to_jsonb(t) as row from public.${table} t where ${table === 'hospitals' ? 'id' : 'hospital_id'} = $1`, [HB]))
    }
    const source = JSON.stringify(saved)
    for (const [name, value] of Object.entries(SECRET)) expect(source.includes(value), name).toBe(true)
    await become(A)
    const text = JSON.stringify(await everyAnswer())
    expect(text.length).toBeGreaterThan(50_000)
    for (const [name, value] of Object.entries(SECRET)) expect(text.includes(value), name).toBe(false)
    for (const user of USERS) expect(text.includes(emailOf(user)), emailOf(user)).toBe(false)
    expect(text).toContain('원장 가') // 원장님 이름은 통계 저장본과 같이 온다
  })

  it('AC-13203.4: 저장본의 시행자 나눔(people.staff)은 어느 기간이든 늘 빈 목록이다(저장된 줄에는 있다)', async () => {
    await operator()
    const held = await rows(
      `select jsonb_array_length(body #> '{totals,people,staff}') as n from public.stats_snapshots where hospital_id = $1 and period_key in ('m11', 'q30d') and part = 'board'`,
      [HB],
    )
    expect(held.map((r) => r.n)).toEqual([1, 1])
    await become(A)
    for (const key of ['m11', 'q30d']) {
      const body = (await board(HB, key))[0]!.row.body as { totals: { people: { staff: unknown; docs: unknown[] } } }
      expect(body.totals.people.staff, key).toEqual([])
      expect(body.totals.people.docs.length, key).toBeGreaterThan(0)
    }
    expect(JSON.stringify(await months([HB]))).not.toContain('"staff"')
  })

  it('AC-13203.4: 원장님 휴무에는 병원 정보의 원장님만 있고 다른 직원의 쉬는 날은 없다', async () => {
    await operator()
    expect(await countOf('calendar_allday', `hospital_id = $1 and type = 'off' and staff_id = 'pt1'`, [HB])).toBe(1)
    await become(A)
    expect((await facts([HB]))[0]!.row.offs).toEqual([
      ['2026-11-10', 'doc1', null],
      ['2026-11-12', 'doc2', null],
    ])
  })
})

describe('AC-13203.5 다른 의원을 보는 중', SLOW, () => {
  it('AC-13203.5: 보는 중(x-ssk-view)이어도 다섯 함수의 답이 같고, 부른 뒤 아무 표도 바뀌지 않는다', async () => {
    const start = await otherCounts()
    await become(A)
    const normal = await everyAnswer()
    await become(A, { 'x-ssk-view': VIEW_KEY })
    expect((await rows('select public.admin_view_hospital_id() as h'))[0]!.h).toBe(HB) // 정말 보는 중이다
    expect(await everyAnswer()).toEqual(normal)
    expect(await otherCounts()).toEqual(start)
  })

  it('AC-13203.5: 보는 중에도 컨설팅 기록은 보는 의원이든 다른 의원이든 읽고 쓴다', async () => {
    for (const table of TABLES) {
      for (const h of [HA, HB]) {
        await resetNotes()
        await become(A, { 'x-ssk-view': VIEW_KEY })
        expect(await outcome(() => insertRow(table, h)), `${table} ${h.slice(-2)}`).toBe('ok 1')
        expect(await countOf(table), table).toBeGreaterThan(0)
        if (COLUMNS[table]!.update.length > 0) expect(await outcome(() => updateRow(table, h)), table).toBe('ok 1')
        if (COLUMNS[table]!.remove) expect(await outcome(() => deleteRow(table, h)), table).toBe('ok 1')
      }
    }
  })
})
