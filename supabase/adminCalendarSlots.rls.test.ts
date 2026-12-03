import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { calendarSlotRows } from '@/components/stats/calendarCounts'
import { addDays } from '@/lib/analytics/dates'
import { rebookRates } from '@/lib/calendar/rebook'
import type { ApptAuto, ApptStatus, CalSlotRow } from '@/types/calendar'

// 관리자 예약 다시 예약·빈자리 읽기 함수 admin_calendar_rows('calendar_slots') (spec stats-snapshot REQ-4206 AC-4206.1·AC-4206.2·AC-4206.3,
// design.md '1-2', ADR-061). uisarangUpload.rls.test.ts·autoUploadInjGroup.rls.test.ts와 같은 방법: 진짜 Postgres(PGlite, WASM)에서
// 운영자가 SQL Editor에 붙일 migration 파일을 **지금 모든 migration**(파일 이름 차례) → 이 파일 → 이 파일 그대로 돌린다.
// 실제 Supabase에는 붙지 않는다. Supabase가 미리 갖춘 것(역할·auth·storage)만 흉내 내고, 요청 머리(PostgREST의 request.headers)는
// set_config로 흉내 낸다. 병원·사람·메일·예약 이름·차트번호·메모·시행자는 모두 지어낸 것이다(환자 자료는 없다)
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const read = (rel: string) => readFileSync(fileOf(rel), 'utf-8')
const FILE_NAME = '20261204010000_admin_calendar_slots.sql'
// 지금 모든 migration(이 파일보다 앞 이름), 파일 이름 차례
const CHAIN_NAMES = readdirSync(fileOf('./migrations/'))
  .filter((name) => name.endsWith('.sql') && name < FILE_NAME)
  .sort()
const PATH = fileOf(`./migrations/${FILE_NAME}`)
// 파일이 아직 없으면 빈 글자로 돌아, 시험마다 '함수가 없다'로 실패한다(무엇이 빠졌는지 시험별로 보인다)
const MIGRATION = existsSync(PATH) ? readFileSync(PATH, 'utf-8') : ''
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
  -- 앞 migration이 보는 칸(마지막 로그인·주 관리자 고르기의 로그인 방법)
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
const B = '00000000-0000-4000-8000-0000000000b1' // 승인된 다른 병원 HB 원장(관리자 A가 보는 의원), 관리자 아님
const F = '00000000-0000-4000-8000-0000000000f1' // 승인된 병원 HF 원장(예약 없음), 관리자 아님
const C = '00000000-0000-4000-8000-0000000000c1' // 승인 대기 병원 HC 원장
const R = '00000000-0000-4000-8000-0000000000e1' // 거절된 병원 HR 원장
const K = '00000000-0000-4000-8000-0000000000d9' // HA의 데스크(병원 줄 없음)
const E = '00000000-0000-4000-8000-0000000000e9' // 병원 줄도 데스크 줄도 없음
const USERS = [A, B, F, C, R, K, E]
const hospitalOf = (user: string) => `10000000-0000-4000-8000-${user.slice(-12)}`
const HA = hospitalOf(A)
const HB = hospitalOf(B)
const HC = hospitalOf(C)
const HR = hospitalOf(R)
const NOWHERE = '10000000-0000-4000-8000-000000000999' // 없는 병원
const STATUS: Record<string, 'approved' | 'pending' | 'rejected'> = { [A]: 'approved', [B]: 'approved', [F]: 'approved', [C]: 'pending', [R]: 'rejected' }
const EMAIL: Record<string, string> = {
  [A]: 'a-admin@fake.test',
  [B]: 'b-clinic@fake.test',
  [F]: 'f-clinic@fake.test',
  [C]: 'c-clinic@fake.test',
  [R]: 'r-clinic@fake.test',
  [K]: 'desk-a@fake.test',
  [E]: 'e-user@fake.test',
}
const LABEL: Record<string, string> = { [HA]: 'A', [HB]: 'B', [HC]: 'C', [HR]: 'R' }
const VIEW_KEY = '30000000-0000-4000-8000-000000000001' // A가 HB를 보는 보기 줄(운영자가 심음)
const VIEWING = JSON.stringify({ 'x-ssk-view': VIEW_KEY })

type Row = Record<string, unknown>
const SLOW = { timeout: 120_000 }
const DENIED = { code: '42501' }
const BAD = { code: '22023' }

// ── 이 파일이 더하는 것(design.md '1-2') ─────────────────────────────────
const FN_NAME = 'admin_calendar_rows'
const FN = `${FN_NAME}(text,uuid[],date,date)`
const KIND = 'calendar_slots'
// 답 row의 칸(AC-4206.1): 이름·차트번호·메모·전화 칸이 없다
const ROW_KEYS = ['auto', 'charted', 'day', 'kind_id', 'kind_name', 'len_min', 'rebook', 'staff_id', 'staff_name', 'start_min', 'status']
// 다른 공용 함수(다시 만들거나 바꾸지 않는다)
const SHARED = '(my_hospital_id|my_clinic_hospital_id|my_desk_hospital_id|touch_updated_at|admin_view_hospital_id|admin_view_key|admin_rows|admin_uis_rows)\\b'

// ── 심는 예약(모두 지어낸 것) ───────────────────────────────────────────
const FROM = '2026-10-01'
const TO = '2026-11-30' // 앱이 부를 때 p_to = 오늘
const NAME = '가짜환자'
const MEMO = '가짜메모 다음 주 다시'
const STAFF: Record<string, [string, string]> = { s1: ['김치료', '김'], s2: ['박치료', '박'] }
// tag = kind_id(줄을 알아보는 꼬리표). staff null = 시행자 없음(google-link AC-8503.3)
type Appt = { h: string; day: string; chart: string | null; tag: string; staff?: string | null; status?: ApptStatus; auto?: ApptAuto; start?: number; len?: number }
let seq = 0
const idOf = () => `40000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`

/** 운영자가 예약 한 줄(id는 넣은 차례로 커진다 — 같은 날 줄은 넣은 차례가 id 차례) */
async function putAppt(a: Appt) {
  const staff = a.staff === undefined ? 's1' : a.staff
  const [staffName, staffMark] = staff === null ? [null, null] : STAFF[staff]!
  await operator()
  await db.query(
    `insert into public.calendar_appts (id, hospital_id, day, start_min, len_min, name, chart, staff_id, staff_name, staff_mark, kind_id, kind_name, memo, status, auto)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, '도수', $12, $13, $14)`,
    [idOf(), a.h, a.day, a.start ?? 600, a.len ?? 30, NAME, a.chart, staff, staffName, staffMark, a.tag, MEMO, a.status ?? 'came', a.auto ?? null],
  )
}

// 다시 예약 갈래(HA, 시행자 s1이 기본). 'x' 꼬리표 줄은 앞 줄의 뒤따르는 예약이다
const CASES: Appt[] = [
  { h: HA, day: '2026-09-28', chart: '91016', tag: 'out-before' }, // 기간 앞 — 답에 없다
  { h: HA, day: '2026-10-01', chart: '91001', tag: 'r1' },
  { h: HA, day: '2026-10-05', chart: '91001', tag: 'r1x', status: 'auto' }, // 4일 뒤
  { h: HA, day: '2026-10-02', chart: '91002', tag: 'r2' },
  { h: HA, day: '2026-10-16', chart: '91002', tag: 'r2x', status: 'noshow' }, // 14일 뒤 · 안 옴도 취소가 아니다
  { h: HA, day: '2026-10-03', chart: '91003', tag: 'r3' },
  { h: HA, day: '2026-10-18', chart: '91003', tag: 'r3x', status: 'auto' }, // 15일 뒤 — 아님
  { h: HA, day: '2026-10-04', chart: '91004', tag: 'r4' },
  { h: HA, day: '2026-10-05', chart: '91004', tag: 'r4x', status: 'cancel' }, // 취소 — 아님
  { h: HA, day: '2026-10-06', chart: '91005', tag: 'r5' },
  { h: HA, day: '2026-10-06', chart: '91005', tag: 'r5x', status: 'auto', start: 900 }, // 같은 날 — 아님
  { h: HA, day: '2026-10-08', chart: '91006', tag: 'r6' },
  { h: HA, day: '2026-10-09', chart: '91006', tag: 'r6x', staff: 's2', status: 'auto' }, // 다른 시행자 — 아님
  { h: HA, day: '2026-10-10', chart: '91007', tag: 'r7', staff: null },
  { h: HA, day: '2026-10-12', chart: '91007', tag: 'r7x', staff: null, status: 'auto' }, // 시행자 없음끼리 — 다시 예약
  { h: HA, day: '2026-10-10', chart: '91008', tag: 'r8', staff: null },
  { h: HA, day: '2026-10-11', chart: '91008', tag: 'r8x', status: 'auto' }, // 시행자 없음 → s1 — 아님
  { h: HA, day: '2026-10-20', chart: null, tag: 'r9' }, // 차트번호 없음(신환)
  { h: HA, day: '2026-10-21', chart: null, tag: 'r9x', status: 'auto' },
  { h: HA, day: '2026-10-22', chart: '91010', tag: 'ra', status: 'cancel' }, // 제 상태와 상관없이 뒤 예약이 있으면 표시
  { h: HA, day: '2026-10-24', chart: '91010', tag: 'rax', status: 'auto' },
  { h: HA, day: '2026-10-25', chart: '91012', tag: 'rc' }, // 같은 차트번호·시행자 id가 다른 병원에만 — 아님
  { h: HA, day: '2026-10-26', chart: '91013', tag: 'rd' },
  { h: HA, day: '2026-10-27', chart: '91014', tag: 'rdx', status: 'auto' }, // 다른 차트번호 — 아님
  { h: HA, day: '2026-10-28', chart: '91015', tag: 're' },
  { h: HA, day: '2026-10-27', chart: '91015', tag: 'rex' }, // 앞선 날 — re는 아님, rex는 다시 예약(하루 뒤 re)
  { h: HA, day: '2026-11-25', chart: '91011', tag: 'rb' },
  { h: HA, day: '2026-12-02', chart: '91011', tag: 'rbx', status: 'auto' }, // p_to 뒤 — p_to 11-30이면 아님, 12-05이면 다시 예약
  { h: HB, day: '2026-10-26', chart: '91012', tag: 'b1', status: 'auto' },
  { h: HB, day: '2026-11-02', chart: '92001', tag: 'b2' },
  { h: HB, day: '2026-11-09', chart: '92001', tag: 'b2x', staff: 's2', status: 'auto', auto: 'came' },
  { h: HC, day: '2026-10-05', chart: '93001', tag: 'c1' },
  { h: HR, day: '2026-10-05', chart: '94001', tag: 'x1' },
]
// p_to = TO일 때 HA 줄마다 [charted, rebook]
const HA_MARKS: Record<string, [boolean, boolean]> = {
  r1: [true, true],
  r1x: [true, false],
  r2: [true, true],
  r2x: [true, false],
  r3: [true, false],
  r3x: [true, false],
  r4: [true, false],
  r4x: [true, false],
  r5: [true, false],
  r5x: [true, false],
  r6: [true, false],
  r6x: [true, false],
  r7: [true, true],
  r7x: [true, false],
  r8: [true, false],
  r8x: [true, false],
  r9: [false, false],
  r9x: [false, false],
  ra: [true, true],
  rax: [true, false],
  rc: [true, false],
  rd: [true, false],
  rdx: [true, false],
  re: [true, false],
  rex: [true, true],
  rb: [true, false],
}

let db: PGlite // 지금 사슬 → 이 파일 → 이 파일
type Shape = Awaited<ReturnType<typeof shapeOf>>
type Old = Awaited<ReturnType<typeof dumpOld>>
let before: Shape
let first: Shape
let second: Shape
let preRows: Old
let firstRows: Old
let secondRows: Old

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

/** 그 사용자로 로그인한 것처럼(JWT의 sub·email). headers = PostgREST가 넘기는 요청 머리 JSON 글자 */
async function become(user: string, headers: string | null = null) {
  await operator()
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: user, email: EMAIL[user] })])
  if (headers !== null) await db.query(`select set_config('request.headers', $1, false)`, [headers])
  await db.exec('set role authenticated')
}

async function becomeAnon() {
  await operator()
  await db.exec('set role anon')
}

async function rows(sql: string, params: unknown[] = []) {
  return (await db.query<Row>(sql, params)).rows
}

/** 사용자·병원·관리자·데스크·보기 줄(운영자). 병원 줄을 따라 예약 줄이 함께 비워진다 */
async function resetData() {
  await operator()
  await db.exec('truncate auth.users cascade')
  for (const user of USERS) {
    await db.query('insert into auth.users (id, email) values ($1, $2)', [user, EMAIL[user]])
    const status = STATUS[user]
    if (status === undefined) continue
    await db.query(`insert into public.hospitals (id, owner_id, name, applicant_name, email, status) values ($1, $2, '가짜의원', '홍길동', $3, $4)`, [
      hospitalOf(user),
      user,
      EMAIL[user],
      status,
    ])
  }
  await db.query('insert into public.admins (user_id) values ($1)', [A])
  await db.query(`insert into public.hospital_members (hospital_id, email) values ($1, $2)`, [HA, EMAIL[K]])
  await db.query(`insert into public.admin_views (id, user_id, hospital_id) values ($1, $2, $3)`, [VIEW_KEY, A, HB])
}

async function seedCases() {
  for (const appt of CASES) await putAppt(appt)
}

/** 이 파일 전에도 있던 줄(운영자) — 이미 있던 줄이 그대로인지 */
async function dumpOld() {
  await operator()
  return {
    appts: await rows(`select * from public.calendar_appts order by id`),
    allday: await rows(`select * from public.calendar_allday order by id`),
    hospitals: await rows(`select id, owner_id, status from public.hospitals order by 1`),
    admins: await rows(`select user_id from public.admins order by 1`),
    views: await rows(`select id, user_id, hospital_id, ended_at from public.admin_views order by 1`),
  }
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

const bare = (name: unknown) => String(name).replace(/^public\./, '')
const fnOf = (shape: Shape, fn: string) => shape.functions.find((f) => bare(f.fn) === fn)
const aclHas = (acl: unknown, role: string) => ((acl as string[] | null) ?? []).some((item) => item.startsWith(`${role}=`) && /=[^/]*X/.test(item))

/** 이 파일이 더한 것(함수 admin_calendar_rows)을 뺀 모양 */
function withoutThis(shape: Shape): Shape {
  return { ...shape, functions: shape.functions.filter((f) => bare(f.fn) !== FN) }
}

/** 관리자 예약 읽기(지금 역할로) */
async function calendarRows(kind: string | null, ids: readonly string[] | null, from: string | null, to: string | null) {
  return rows(`select hospital_id, "row" from public.${FN_NAME}($1, $2::uuid[], $3::date, $4::date)`, [
    kind,
    ids === null ? null : `{${ids.join(',')}}`,
    from,
    to,
  ])
}

const tagOf = (r: Row) => (r.row as Row).kind_id as string
const marksOf = (found: Row[]) =>
  Object.fromEntries(found.map((r) => [tagOf(r), [(r.row as Row).charted, (r.row as Row).rebook]]))

beforeAll(async () => {
  db = await PGlite.create()
  await migrate(db)
  await resetData()
  // 이 파일 전에 있던 예약·종일 줄(운영자) — 붙여도 그대로인지 본다
  await seedCases()
  await operator()
  await db.query(`insert into public.calendar_allday (hospital_id, day, type, memo) values ($1, '2026-10-07', 'memo', '가짜 종일 메모')`, [HA])
  before = await shapeOf(db)
  preRows = await dumpOld()
  await db.exec(MIGRATION)
  first = await shapeOf(db)
  firstRows = await dumpOld()
  await db.exec(MIGRATION)
  second = await shapeOf(db)
  secondRows = await dumpOld()
}, 300_000)

afterAll(async () => {
  await db.close()
})

// 시험마다 예약 갈래를 다시 심는다. 운영자(superuser)는 RLS를 건너뛴다
beforeEach(async () => {
  await resetData()
  await seedCases()
}, 60_000)

describe('AC-4206.2 파일 · 사슬 · 두 번 붙여도 되는 문장 · 더하기만', SLOW, () => {
  it('AC-4206.2: 시험 사슬은 이 파일보다 앞인 migration 모두이고, 이 파일이 있으며 줄 끝이 LF이고 머리 주석에 실행·먼저·두 번·관문·무엇을 왜·권한·명세 번호가 있다', () => {
    for (const name of [
      '20261028000000_auth.sql',
      '20261117010000_calendar.sql',
      '20261124000000_admin_view.sql',
      '20261126000000_google_link.sql',
    ]) {
      expect(CHAIN_NAMES).toContain(name)
    }
    expect(MIGRATION).not.toBe('')
    expect(MIGRATION).not.toContain('\r')
    expect(MIGRATION.endsWith('\n')).toBe(true)
    const lines = MIGRATION.split('\n')
    const head = lines.slice(0, lines.findIndex((line) => !/^(--|\s*$)/.test(line))).join('\n')
    for (const word of [
      FN_NAME,
      KIND,
      'calendar_appts',
      'stats-snapshot',
      'REQ-4206',
      'ADR-061',
      '실행: 운영자가 Supabase 관리 화면 → SQL Editor에 이 파일 전체를 붙여 한 번 실행한다',
      '20261028000000_auth.sql',
      '20261117010000_calendar.sql',
      '20261124000000_admin_view.sql',
      '20261126000000_google_link.sql',
      '20261204000000_stats_snapshots.sql',
      '두 번 붙여 넣어도 그대로다',
      '관문: 이 파일을 먼저 붙여 넣고 그다음 사이트에 올린다',
      '무엇을 왜',
      '권한:',
      '환자 이름·차트번호·메모',
    ]) {
      expect(head, word).toContain(word)
    }
  })

  it('AC-4206.2: 두 번 돌려도 되는 문장만 쓴다(함수 하나를 바꿔 쓰기, 권한은 거둔 뒤 다시) · 표·정책·트리거·다른 함수는 건드리지 않는다', () => {
    const count = (pattern: RegExp) => (TOP.match(pattern) ?? []).length
    const made = [...TOP.matchAll(/create\s+(?:or\s+replace\s+)?function\s+(\S+?)\(/gi)].map(([, fn]) => fn)
    expect(made).toEqual([`public.${FN_NAME}`])
    expect(count(/create\s+or\s+replace\s+function\b/gi)).toBe(1)
    expect(SQL).not.toMatch(/(alter|drop)\s+function\b/i)
    expect(SQL).not.toMatch(new RegExp(`(create(\\s+or\\s+replace)?|alter|drop)\\s+function\\s+public\\.${SHARED}`, 'i'))
    expect(SQL).not.toMatch(new RegExp(`on\\s+function\\s+public\\.${SHARED}`, 'i'))
    for (const [, target] of TOP.matchAll(/\bon\s+function\s+(\S+?)\(/gi)) expect(target).toBe(`public.${FN_NAME}`)
    expect(TOP).not.toMatch(/create\s+table\b/i)
    expect(TOP).not.toMatch(/create\s+(unique\s+)?index\b/i)
    expect(TOP).not.toMatch(/create\s+policy\b/i)
    expect(TOP).not.toMatch(/create\s+(or\s+replace\s+)?(constraint\s+)?trigger\b/i)
    expect(TOP).not.toMatch(/\balter\s+table\b/i)
    expect(TOP).not.toMatch(/\bon\s+table\b/i)
    expect(TOP).not.toMatch(/\bdo\s+''/i)
    expect(TOP).not.toMatch(/^\s*(drop|truncate|delete|update|insert)\b/im)
    expect(TOP).not.toMatch(/alter\s+default\s+privileges/i)
    // 권한: 먼저 public·anon·authenticated 모두에서 거둔 뒤 authenticated에만 실행
    const revoke = TOP.search(
      /revoke\s+all\s+on\s+function\s+public\.admin_calendar_rows\s*\(\s*text\s*,\s*uuid\[\]\s*,\s*date\s*,\s*date\s*\)\s+from\s+public\s*,\s*anon\s*,\s*authenticated\s*;/i,
    )
    const grant = TOP.search(/grant\s+execute\s+on\s+function\s+public\.admin_calendar_rows\s*\(\s*text\s*,\s*uuid\[\]\s*,\s*date\s*,\s*date\s*\)\s+to\s+authenticated\s*;/i)
    expect(revoke).toBeGreaterThan(-1)
    expect(grant).toBeGreaterThan(revoke)
    expect(count(/\bgrant\b/gi)).toBe(1)
  })

  it('AC-4206.2: 두 번째 실행 뒤 표·칸·제약·정책·권한·함수·트리거 모양과 줄이 첫 실행 뒤와 같다', () => {
    expect(fnOf(first, FN)).toBeDefined()
    expect(second).toEqual(first)
    expect(secondRows).toEqual(firstRows)
  })

  it('AC-4206.2: 새 함수 밖의 표·칸·제약·색인·트리거·정책·권한·함수는 하나도 바뀌지 않고, 이미 있던 예약·종일 줄도 그대로다', () => {
    expect(fnOf(first, FN)).toBeDefined()
    expect(withoutThis(first)).toEqual(withoutThis(before))
    expect(firstRows).toEqual(preRows)
    expect(preRows.appts).toHaveLength(CASES.length)
  })
})

describe('AC-4206.2 함수 모양 · 권한 · 인자', SLOW, () => {
  it('AC-4206.2: 함수는 plpgsql · 정의자 · 안정 · search_path 빔 · 답 (hospital_id, row)이고 authenticated만 부른다(PUBLIC·anon 못 부름)', () => {
    const found = fnOf(first, FN)
    expect(found, FN).toBeDefined()
    expect(found?.lang).toBe('plpgsql')
    expect(found?.definer).toBe(true)
    expect(found?.volatile).toBe('s')
    expect(found?.result).toBe('TABLE(hospital_id uuid, "row" jsonb)')
    expect(found?.config).toEqual(['search_path=""'])
    expect(aclHas(found?.acl, 'authenticated')).toBe(true)
    expect(aclHas(found?.acl, 'anon')).toBe(false)
    expect(((found?.acl as string[] | null) ?? []).some((item) => item.startsWith('='))).toBe(false)
  })

  it('AC-4206.2: 관리자가 아니면 42501이다(원장·데스크·대기·거절·병원 없음·보는 의원 원장 — 틀린 인자보다 먼저), anon은 실행 권한이 없다', async () => {
    for (const user of [B, F, K, C, R, E]) {
      await become(user)
      await expect(calendarRows(KIND, [HA, HB], FROM, TO), user).rejects.toMatchObject(DENIED)
      await expect(calendarRows('nope', [], null, null), user).rejects.toMatchObject(DENIED)
      await expect(calendarRows(null, null, null, null), user).rejects.toMatchObject(DENIED)
    }
    await become(B, VIEWING)
    await expect(calendarRows(KIND, [HB], FROM, TO)).rejects.toMatchObject(DENIED)
    await becomeAnon()
    await expect(calendarRows(KIND, [HA], FROM, TO)).rejects.toMatchObject(DENIED)
  })

  it("AC-4206.2: 종류가 'calendar_slots'가 아니거나 날짜 null·뒤바뀜·400일 이상·병원 0곳·30곳 넘음이면 관리자에게도 22023이다", async () => {
    await become(A)
    const ids = [HA]
    const many = Array.from({ length: 31 }, (_, i) => `20000000-0000-4000-8000-${String(i).padStart(12, '0')}`)
    for (const [kind, hospitals, from, to] of [
      ['calendar_counts', ids, FROM, TO],
      ['calendar_allday', ids, FROM, TO],
      ['uis_periods', ids, FROM, TO],
      ['CALENDAR_SLOTS', ids, FROM, TO],
      ['', ids, FROM, TO],
      [null, ids, FROM, TO],
      [KIND, [], FROM, TO],
      [KIND, many, FROM, TO],
      [KIND, null, FROM, TO],
      [KIND, ids, null, TO],
      [KIND, ids, FROM, null],
      [KIND, ids, TO, FROM],
      [KIND, ids, FROM, addDays(FROM, 400)],
    ] as [string | null, string[] | null, string | null, string | null][]) {
      await expect(calendarRows(kind, hospitals, from, to), `${kind} ${hospitals?.length} ${from}~${to}`).rejects.toMatchObject(BAD)
    }
    // 끝 − 시작 = 399(400일)·병원 30곳은 된다
    expect((await calendarRows(KIND, ids, FROM, addDays(FROM, 399))).length).toBeGreaterThan(0)
    await expect(calendarRows(KIND, many.slice(0, 30), FROM, TO)).resolves.toEqual([])
  })
})

describe('AC-4206.1 예약 줄마다 이름 없는 칸 · 다시 예약 표시', SLOW, () => {
  it('AC-4206.1: 승인된 의원의 기간 안 예약 줄만 (병원, 날, id) 차례로 주고, row는 열한 칸뿐이다(이름·차트번호·메모·전화 칸 없음)', async () => {
    await become(A)
    const found = await calendarRows(KIND, [NOWHERE, HR, HC, HB, HA], FROM, TO)
    const inside = CASES.filter((c) => (c.h === HA || c.h === HB) && c.day >= FROM && c.day <= TO)
    // 넣은 차례 = id 차례이므로 (병원, 날, 넣은 차례)로 줄 세운 꼬리표
    const expected = inside
      .map((c, i) => ({ c, i }))
      .sort((x, y) => (x.c.h === y.c.h ? (x.c.day === y.c.day ? x.i - y.i : x.c.day < y.c.day ? -1 : 1) : x.c.h < y.c.h ? -1 : 1))
      .map(({ c }) => `${LABEL[c.h]} ${c.day} ${c.tag}`)
    expect(found.map((r) => `${LABEL[String(r.hospital_id)]} ${(r.row as Row).day} ${tagOf(r)}`)).toEqual(expected)
    for (const r of found) expect(Object.keys(r.row as Row).sort()).toEqual(ROW_KEYS)
    const text = JSON.stringify(found)
    for (const word of [NAME, '가짜메모', '9100', '9200', '"name"', '"chart"', '"memo"', 'staff_mark', '"id"']) expect(text, word).not.toContain(word)
    // 한 줄 모양 그대로
    expect(found.find((r) => tagOf(r) === 'b2x')).toEqual({
      hospital_id: HB,
      row: {
        day: '2026-11-09',
        staff_id: 's2',
        staff_name: '박치료',
        kind_id: 'b2x',
        kind_name: '도수',
        status: 'auto',
        auto: 'came',
        start_min: 600,
        len_min: 30,
        charted: true,
        rebook: false,
      },
    })
    expect(found.find((r) => tagOf(r) === 'r7x')?.row).toMatchObject({ staff_id: null, staff_name: null, charted: true })
  })

  it('AC-4206.1: charted = 차트번호 있음, rebook = charted이고 같은 병원·같은 시행자(둘 다 없음 포함)·같은 차트번호의 취소 아닌 다른 예약이 +1 ~ +14일 안이고 p_to 이하', async () => {
    await become(A)
    expect(marksOf(await calendarRows(KIND, [HA], FROM, TO))).toEqual(HA_MARKS)
    // HB: 같은 차트번호라도 다른 시행자 → 아님(제 병원 줄만 본다 — HA의 91012 rc와 섞이지 않음)
    expect(marksOf(await calendarRows(KIND, [HB], FROM, TO))).toEqual({ b1: [true, false], b2: [true, false], b2x: [true, false] })
  })

  it('AC-4206.1: 뒤 예약이 p_to 뒤면 다시 예약이 아니고, p_to를 늘려 그 예약이 들면 다시 예약이다', async () => {
    await become(A)
    expect(marksOf(await calendarRows(KIND, [HA], '2026-11-20', TO))).toEqual({ rb: [true, false] })
    expect(marksOf(await calendarRows(KIND, [HA], '2026-11-20', '2026-12-05'))).toEqual({ rb: [true, true], rbx: [true, false] })
  })

  it('AC-4206.1: 기간을 좁히면 그 기간 줄만 오고(첫날 앞 줄 없음), 뒤 예약도 p_to까지만 본다', async () => {
    await become(A)
    const found = await calendarRows(KIND, [HA], '2026-10-02', '2026-10-05')
    expect(marksOf(found)).toEqual({ r2: [true, false], r3: [true, false], r4: [true, false], r1x: [true, false], r4x: [true, false] })
  })

  it('AC-4206.1: 승인되지 않은 병원·없는 병원만 고르면 빈 목록이고, 보는 중(요청 머리)이어도 답은 같다', async () => {
    await become(A)
    expect(await calendarRows(KIND, [HC, HR, NOWHERE], FROM, TO)).toEqual([])
    const plain = await calendarRows(KIND, [HB, HA], FROM, TO)
    await become(A, VIEWING)
    expect(await calendarRows(KIND, [HB, HA], FROM, TO)).toEqual(plain)
  })
})

describe('AC-4206.3 DB 표시로 센 다시 예약 = 차트번호로 센 다시 예약', SLOW, () => {
  it('AC-4206.3: 같은 예약 줄을 차트번호로 센 rebookRates와 admin_calendar_rows 표시 줄(calendarSlotRows, 차트번호 없음)로 센 rebookRates가 같다', async () => {
    for (const h of [HA, HB]) {
      await operator()
      const own = await rows(
        `select day::text as day, staff_id, staff_name, kind_id, kind_name, status, auto, start_min, len_min, chart
           from public.calendar_appts where hospital_id = $1 and day between $2 and $3 order by day, id`,
        [h, FROM, TO],
      )
      const byChart: CalSlotRow[] = own.map((r) => ({
        day: r.day as string,
        staffId: r.staff_id as string | null,
        staffName: r.staff_name as string | null,
        kindId: r.kind_id as string,
        kindName: r.kind_name as string,
        status: r.status as ApptStatus,
        auto: r.auto as ApptAuto,
        start: r.start_min as number,
        len: r.len_min as number,
        chart: r.chart as string | null,
      }))
      await become(A)
      const marked = calendarSlotRows((await calendarRows(KIND, [h], FROM, TO)).map((r) => ({ hospitalId: String(r.hospital_id), row: r.row as Row })))
      expect(marked).toHaveLength(byChart.length)
      expect(marked.every((r) => r.chart === null && r.mark !== undefined)).toBe(true)
      expect(rebookRates(marked, TO)).toEqual(rebookRates(byChart, TO))
    }
    // 시행자 s1: 대상(왔음·차트번호·11-16까지) 가운데 r1·r2·rex가 다시 예약
    await become(A)
    const marked = calendarSlotRows((await calendarRows(KIND, [HA], FROM, TO)).map((r) => ({ hospitalId: String(r.hospital_id), row: r.row as Row })))
    expect(rebookRates(marked, TO).find((rate) => rate.staffId === 's1')).toMatchObject({ rebooked: 3 })
  })
})
