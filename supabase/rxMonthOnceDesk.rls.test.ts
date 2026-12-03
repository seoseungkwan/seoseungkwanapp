import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

// 1회 신환 환자 데스크 DB: 고른 처방 표(stats_rx_picks)에 데스크 읽기 정책 "데스크 고른 처방 읽기" 하나와
// 통계 날 표시 함수 desk_stats_day_marks에 칸 둘(month_once_to·pick_key) (spec rx-month-once REQ-4305, design.md '6. 데스크 SQL').
// autoUploadInjGroup.rls.test.ts·deskUpload.rls.test.ts와 같은 방법: 진짜 Postgres(PGlite, WASM)에서 운영자가 SQL Editor에 붙일 migration 파일을
// **지금 모든 migration**(파일 이름 차례) → 이 파일 → 이 파일 그대로 돌린다. 실제 Supabase에는 붙지 않는다.
// Supabase가 미리 갖춘 것(역할·auth·storage)만 흉내 내고, 요청 머리(PostgREST의 request.headers)는 set_config로 흉내 낸다.
// 병원·사람·메일·처방 코드·고른 처방 열쇠·숫자는 모두 지어낸 것이다(환자 자료는 없다)
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const read = (rel: string) => readFileSync(fileOf(rel), 'utf-8')
const FILE_NAME = '20261204020000_rx_month_once_desk.sql'
// 지금 모든 migration(이 파일보다 앞 이름), 파일 이름 차례
const CHAIN_NAMES = readdirSync(fileOf('./migrations/'))
  .filter((name) => name.endsWith('.sql') && name < FILE_NAME)
  .sort()
const PATH = fileOf(`./migrations/${FILE_NAME}`)
// 파일이 아직 없으면 빈 글자로 돌아, 시험마다 '정책·칸이 없다'로 실패한다(무엇이 빠졌는지 시험별로 보인다)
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
const C = '00000000-0000-4000-8000-0000000000c1' // 승인 대기 병원 HC 원장
const K = '00000000-0000-4000-8000-0000000000d9' // HA의 데스크(병원 줄 없음) — 비트 PC가 데스크로 켜진 쪽
const J = '00000000-0000-4000-8000-0000000000c9' // 승인 대기 병원 HC의 데스크 메일(대기라 데스크 아님)
const X = '00000000-0000-4000-8000-0000000000b9' // 관리자이면서 HB의 데스크(병원 줄 없음) — 데스크 보는 중 시험
const E = '00000000-0000-4000-8000-0000000000e9' // 병원 줄도 데스크 줄도 없음
const USERS = [A, B, C, K, J, X, E]
const hospitalOf = (user: string) => `10000000-0000-4000-8000-${user.slice(-12)}`
const HA = hospitalOf(A)
const HB = hospitalOf(B)
const HC = hospitalOf(C)
const STATUS: Record<string, 'approved' | 'pending'> = { [A]: 'approved', [B]: 'approved', [C]: 'pending' }
const EMAIL: Record<string, string> = {
  [A]: 'a-admin@fake.test',
  [B]: 'b-clinic@fake.test',
  [C]: 'c-clinic@fake.test',
  [K]: 'desk-a@fake.test',
  [J]: 'desk-c@fake.test',
  [X]: 'desk-x@fake.test',
  [E]: 'e-user@fake.test',
}
const VIEW_KEY = '30000000-0000-4000-8000-000000000001' // A가 HB를 보는 보기 줄(운영자가 심음)
const VIEW_KEY_X = '30000000-0000-4000-8000-000000000002' // X가 HA를 보는 보기 줄(운영자가 심음)
const viewHeader = (key: string) => JSON.stringify({ 'x-ssk-view': key })
const VIEWING = viewHeader(VIEW_KEY)
const VIEWING_X = viewHeader(VIEW_KEY_X)

// 고른 처방(운영자가 심음, 고른 차례). 코드·이름은 지어낸 것
const PICKS: [string, string, string][] = [
  [HA, 'FAKEPT1', '가짜 물리치료'],
  [HB, 'FAKEINJ2', '가짜 주사'],
  [HA, 'FakeShock', '가짜 충격파'],
  [HC, 'FAKEINJ3', '가짜 주사'],
]
const HA_PICKS = [
  [HA, 'FAKEPT1'],
  [HA, 'FakeShock'],
]
const HB_PICKS = [[HB, 'FAKEINJ2']]

// 고른 처방 열쇠(t + 16진수 16자리, 지어낸 값)
const KEY_A = 't0123456789abcdef'
const KEY_B = 'tfedcba9876543210'

type Row = Record<string, unknown>
const SLOW = { timeout: 120_000 }
const DENIED = { code: '42501' }
const BAD = { code: '22023' }

// ── 이 파일이 더하거나 바꾸는 것(design.md '6. 데스크 SQL') ─────────────────────────
const TABLE = 'stats_rx_picks'
const POLICY = '데스크 고른 처방 읽기'
const FN = 'desk_stats_day_marks'
const FN_SIG = `${FN}(date,date)`
const OLD_RESULT = 'TABLE(day date, partial boolean, has_sunap boolean)'
const NEW_RESULT = 'TABLE(day date, partial boolean, has_sunap boolean, month_once_to text, pick_key text)'
// 부르지도 다시 만들지도 않는 앞 파일 함수
const UNTOUCHED = [
  'my_desk_hospital_id',
  'my_hospital_id',
  'admin_view_hospital_id',
  'desk_upload_plan',
  'desk_sales_marks',
  'desk_stats_month_marks',
  'desk_stats_coverage',
  'desk_upsert_stats_days',
  'desk_upsert_stats_months',
  'desk_add_stats_coverage',
]

/** 누가: user null = 로그인 안 함(anon). headers = PostgREST가 넘기는 요청 머리 JSON 글자 */
type Who = { label: string; user: string | null; headers: string | null }
const WHO: Who[] = [
  { label: '관리자이자 원장 A', user: A, headers: null },
  { label: '원장 B', user: B, headers: null },
  { label: '관리자 A가 HB를 보는 중', user: A, headers: VIEWING },
  { label: '관리자이자 HB 데스크 X가 HA를 보는 중', user: X, headers: VIEWING_X },
  { label: '대기 병원 원장 C', user: C, headers: null },
  { label: '대기 병원 데스크 메일 J', user: J, headers: null },
  { label: '병원도 데스크도 없는 E', user: E, headers: null },
  { label: 'E가 남의 보기 열쇠를 실음', user: E, headers: VIEWING },
  { label: 'HA 데스크 K', user: K, headers: null },
  { label: '관리자이자 HB 데스크 X(보는 중 아님)', user: X, headers: null },
  { label: 'HA 데스크 K가 남의 보기 열쇠를 실음(관리자 아님 → 데스크 병원)', user: K, headers: VIEWING },
  { label: '로그인 안 함(anon)', user: null, headers: null },
]
const WHO_LABELS = WHO.map((who) => who.label)

const plusDays = (ymd: string, n: number) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

// 함수 지키기를 견줄 기간(맞음 · 거꾸로 · null 둘 · 3,701일 · 3,700일 — 양 끝 포함)
const RANGES: [string | null, string | null][] = [
  ['2026-10-01', '2026-11-30'],
  ['2026-11-02', '2026-11-01'],
  [null, '2026-11-01'],
  ['2026-11-01', null],
  ['2016-01-01', plusDays('2016-01-01', 3700)],
  ['2016-01-01', plusDays('2016-01-01', 3699)],
]

let db: PGlite // 지금 사슬 → 이 파일 → 이 파일
type Shape = Awaited<ReturnType<typeof shapeOf>>
type Old = Awaited<ReturnType<typeof dumpOld>>
type Reads = Record<string, unknown>
let before: Shape
let first: Shape
let second: Shape
let preRows: Old
let firstRows: Old
let secondRows: Old
let picksBefore: Reads
let picksFirst: Reads
let picksSecond: Reads
let marksBefore: Reads
let marksFirst: Reads
let marksSecond: Reads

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

async function act(who: Who) {
  if (who.user === null) await becomeAnon()
  else await become(who.user, who.headers)
}

async function rows(sql: string, params: unknown[] = []) {
  return (await db.query<Row>(sql, params)).rows
}

/** 줄 또는 오류 번호 */
async function outcome(run: () => Promise<unknown>) {
  try {
    return { rows: await run() }
  } catch (error) {
    return { code: (error as { code?: unknown }).code }
  }
}

/** 운영자가 그 표에 줄 하나(json → 표 모양) */
async function put(table: string, row: Row) {
  const columns = Object.keys(row).join(', ')
  await db.query(`insert into ${table} (${columns}) select ${columns} from json_populate_record(null::${table}, $1::json)`, [JSON.stringify(row)])
}

/** 사용자·병원·관리자·데스크·보기 줄(운영자). 병원 줄을 따라 고른 처방·날 줄이 함께 비워진다 */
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
  await db.query('insert into public.admins (user_id) values ($1), ($2)', [A, X])
  for (const [h, user] of [
    [HA, K],
    [HC, J],
    [HB, X],
  ]) {
    await db.query(`insert into public.hospital_members (hospital_id, email) values ($1, $2)`, [h, EMAIL[user]])
  }
  await db.query(`insert into public.admin_views (id, user_id, hospital_id) values ($1, $2, $3), ($4, $5, $6)`, [VIEW_KEY, A, HB, VIEW_KEY_X, X, HA])
}

// 통계 날 줄(lib/storage/stats.ts saveStats가 보내는 칸에서 source를 뺀 것). extra = payload에 더할 열쇠
const dayRow = (day: string, partial: boolean, extra: Row = {}) => ({ day, partial, payload: { schemaVersion: 2, day, partial, totals: { visits: 7 }, ...extra } })
const rxLine = (code: string, newPatients: number, monthOnce: number) => ({ code, name: '가짜 처방', type: '기타', patients: 9, newPatients, returning: 9 - newPatients, monthOnce })

/** 운영자가 고른 처방 넷(HA 둘 · HB 하나 · HC 하나)과 날 줄 여섯(HA 다섯 — 차례를 섞어 넣음 · HB 하나) */
async function seed() {
  await operator()
  for (const [h, code, name] of PICKS) {
    await db.query(`insert into public.stats_rx_picks (hospital_id, code, name) values ($1, $2, $3)`, [h, code, name])
  }
  // 모양이 틀린 값: 셈 끝 날이 숫자 · pickOnce가 글자
  await put('public.stats_days', { hospital_id: HA, source: 'bit', ...dayRow('2026-11-02', false, { monthOnceTo: 20261130, pickOnce: 'x' }) })
  // 셈 끝 날 + 고른 처방 합친 숫자 + 수납 합계
  await put('public.stats_days', {
    hospital_id: HA,
    source: 'bit',
    ...dayRow('2026-10-30', false, {
      sunap: { block: 2 },
      rx: [rxLine('FAKEPT1', 3, 1)],
      monthOnceTo: '2026-10-31',
      pickOnce: { key: KEY_A, newPatients: 3, once: 1 },
    }),
  })
  // 옛 줄(새 칸 없음)
  await put('public.stats_days', { hospital_id: HA, source: 'bit', ...dayRow('2026-11-01', true) })
  // 셈 끝 날만(고른 처방 없음)
  await put('public.stats_days', { hospital_id: HA, source: 'bit', ...dayRow('2026-10-31', false, { monthOnceTo: '2026-10-31' }) })
  // 모양이 틀린 값: 날짜가 아닌 글자 · 열쇠가 배열
  await put('public.stats_days', { hospital_id: HA, source: 'bit', ...dayRow('2026-11-03', false, { monthOnceTo: 'not-a-day', pickOnce: { key: ['t1'] } }) })
  // 다른 병원
  await put('public.stats_days', {
    hospital_id: HB,
    source: 'bit',
    ...dayRow('2026-10-30', false, { monthOnceTo: '2026-10-29', pickOnce: { key: KEY_B, newPatients: 1, once: 0 } }),
  })
}

/** 지금 역할로 고른 처방 읽기(병원 id · 코드, 고른 차례) */
const readPicks = async () => (await rows(`select hospital_id::text as h, code from public.${TABLE} order by pick_order`)).map((r) => [r.h, r.code])

/** 지금 역할로 날 표시(앞 세 칸) */
const oldMarks = (from: string | null, to: string | null) =>
  rows(`select day::text as day, partial, has_sunap from public.${FN}($1::date, $2::date)`, [from, to])

/** 지금 역할로 날 표시(다섯 칸) */
const newMarks = (from: string | null, to: string | null) =>
  rows(`select day::text as day, partial, has_sunap, month_once_to, pick_key from public.${FN}($1::date, $2::date)`, [from, to])

/** 누구마다 고른 처방 읽기 결과 */
async function picksByWho() {
  const out: Reads = {}
  for (const who of WHO) {
    await act(who)
    out[who.label] = await outcome(readPicks)
  }
  await operator()
  return out
}

/** 누구마다 · 기간마다 날 표시(앞 세 칸) 결과 */
async function marksByWho() {
  const out: Reads = {}
  for (const who of WHO) {
    for (const [from, to] of RANGES) {
      await act(who)
      out[`${who.label} ${from}~${to}`] = await outcome(() => oldMarks(from, to))
    }
  }
  await operator()
  return out
}

/** 이 파일 전에도 있던 줄(운영자) — 이미 있던 줄이 그대로인지 */
async function dumpOld() {
  await operator()
  return {
    hospitals: await rows(`select id, owner_id, status from public.hospitals order by 1`),
    admins: await rows(`select user_id from public.admins order by 1`),
    members: await rows(`select hospital_id, email from public.hospital_members order by 1, 2`),
    views: await rows(`select id, user_id, hospital_id, ended_at from public.admin_views order by 1`),
    picks: await rows(`select hospital_id, code, name, pick_order from public.${TABLE} order by pick_order`),
    days: await rows(`select hospital_id, day::text as day, partial, source, payload from public.stats_days order by 1, 2`),
  }
}

// 이 파일이 손댈 수 있는 것 전부: public 표의 칸·제약·권한(표·칸·순서표)·트리거·색인, 모든 정책, public 함수
async function shapeOf(target: PGlite) {
  await target.exec('reset role; reset request.jwt.claims; reset request.headers')
  const q = async (sql: string) => (await target.query<Row>(sql)).rows
  return {
    columns: await q(
      `select table_name, column_name, data_type, udt_name, is_nullable, column_default, is_identity, identity_generation
       from information_schema.columns where table_schema = 'public' order by 1, ordinal_position`,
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
              pg_get_function_identity_arguments(p.oid) as args,
              (select array_agg(item::text order by item::text) from unnest(p.proacl) item) as acl
       from pg_proc p join pg_language l on l.oid = p.prolang where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' order by 1`,
    ),
  }
}

const bare = (name: unknown) => String(name).replace(/^public\./, '')
const fnName = (fn: unknown) => bare(fn).replace(/\(.*$/, '')
const squash = (value: unknown) => String(value ?? '').replace(/\s+/g, ' ').trim()
const aclHas = (acl: unknown, role: string) => ((acl as string[] | null) ?? []).some((item) => item.startsWith(`${role}=`) && /=[^/]*X/.test(item))
const fnOf = (shape: Shape, fn: string) => shape.functions.find((f) => bare(f.fn) === fn)
const policyOf = (shape: Shape, table: string, name: string) => shape.policies.filter((p) => p.tablename === table && p.policyname === name)

/** 이 파일이 더하거나 바꾼 것(새 정책 하나, 날 표시 함수)을 뺀 모양 */
function withoutThis(shape: Shape): Shape {
  return {
    ...shape,
    policies: shape.policies.filter((p) => !(p.tablename === TABLE && p.policyname === POLICY)),
    functions: shape.functions.filter((f) => fnName(f.fn) !== FN),
  }
}

beforeAll(async () => {
  db = await PGlite.create()
  await migrate(db)
  await resetData()
  await seed()
  before = await shapeOf(db)
  preRows = await dumpOld()
  picksBefore = await picksByWho()
  marksBefore = await marksByWho()
  await db.exec(MIGRATION)
  first = await shapeOf(db)
  firstRows = await dumpOld()
  picksFirst = await picksByWho()
  marksFirst = await marksByWho()
  await db.exec(MIGRATION)
  second = await shapeOf(db)
  secondRows = await dumpOld()
  picksSecond = await picksByWho()
  marksSecond = await marksByWho()
}, 300_000)

afterAll(async () => {
  await db.close()
})

// 시험마다 같은 사람·고른 처방·날 줄에서 시작한다. 운영자(superuser)는 RLS를 건너뛴다
beforeEach(async () => {
  await resetData()
  await seed()
}, 60_000)

describe('AC-4305.3 파일 · 사슬 · 두 번 붙여도 되는 문장', SLOW, () => {
  it('AC-4305.3: 시험 사슬은 이 파일보다 앞인 migration 모두이고, 이 파일이 있으며 줄 끝이 LF이고 머리 주석에 무엇·실행·먼저·두 번·관문·명세 번호가 있다', () => {
    for (const name of [
      '20261103000000_rx_picks.sql',
      '20261118100000_desk_accounts.sql',
      '20261124000000_admin_view.sql',
      '20261124020000_desk_upload.sql',
    ]) {
      expect(CHAIN_NAMES).toContain(name)
    }
    expect(MIGRATION).not.toBe('')
    expect(MIGRATION).not.toContain('\r')
    expect(MIGRATION.endsWith('\n')).toBe(true)
    const lines = MIGRATION.split('\n')
    const head = lines.slice(0, lines.findIndex((line) => !/^(--|\s*$)/.test(line))).join('\n')
    for (const word of [
      TABLE,
      POLICY,
      FN,
      'month_once_to',
      'pick_key',
      'rx-month-once',
      'REQ-4305',
      '운영자가 Supabase 관리 화면 → SQL Editor에 이 파일 전체를 붙여 한 번 실행한다',
      '20261103000000_rx_picks.sql',
      '20261118100000_desk_accounts.sql',
      '20261124000000_admin_view.sql',
      '20261124020000_desk_upload.sql',
      '두 번 붙여 넣어도 그대로다',
      '이 파일을 먼저 붙여 넣고 그다음 사이트에 올린다',
      '환자 자료는 들어가지 않는다',
    ]) {
      expect(head, word).toContain(word)
    }
  })

  it('AC-4305.3: 두 번 돌려도 되는 문장만 쓴다 — 정책은 지우고 다시 만들고, 함수는 지우고 바꿔 쓰며, 지우기는 그 둘뿐이다', () => {
    const count = (pattern: RegExp) => (TOP.match(pattern) ?? []).length
    const dropPolicy = /drop\s+policy\s+if\s+exists\s+"데스크 고른 처방 읽기"\s+on\s+public\.stats_rx_picks\s*;/i
    const createPolicy =
      /create\s+policy\s+"데스크 고른 처방 읽기"\s+on\s+public\.stats_rx_picks\s+for\s+select\s+to\s+authenticated\s+using\s*\(\s*hospital_id\s*=\s*\(\s*select\s+public\.my_desk_hospital_id\(\)\s*\)\s*\)\s*;/i
    const dropFn = /drop\s+function\s+if\s+exists\s+public\.desk_stats_day_marks\s*\(\s*date\s*,\s*date\s*\)\s*;/i
    const createFn = /create\s+or\s+replace\s+function\s+public\.desk_stats_day_marks\s*\(\s*p_from\s+date\s*,\s*p_to\s+date\s*\)/i
    expect(count(new RegExp(dropPolicy.source, 'gi'))).toBe(1)
    expect(count(new RegExp(createPolicy.source, 'gi'))).toBe(1)
    expect(count(new RegExp(dropFn.source, 'gi'))).toBe(1)
    expect(count(new RegExp(createFn.source, 'gi'))).toBe(1)
    expect(TOP.search(dropPolicy)).toBeLessThan(TOP.search(createPolicy))
    expect(TOP.search(dropFn)).toBeLessThan(TOP.search(createFn))
    // 정책·함수 만들기는 이 둘뿐
    expect(count(/create\s+policy\b/gi)).toBe(1)
    expect(count(/create\s+(or\s+replace\s+)?function\b/gi)).toBe(1)
    // 맨 위 지우기 문장은 위 둘뿐(표·줄 지우기·비우기 없음)
    const drops = [...TOP.matchAll(/^\s*drop\b[^;]*;/gim)].map(([text]) => squash(text))
    expect(drops).toEqual([
      'drop policy if exists "데스크 고른 처방 읽기" on public.stats_rx_picks;',
      'drop function if exists public.desk_stats_day_marks(date, date);',
    ])
    expect(TOP).not.toMatch(/create\s+(unique\s+)?(table|index|view|sequence|type|schema)\b/i)
    expect(TOP).not.toMatch(/create\s+(constraint\s+)?trigger\b/i)
    expect(TOP).not.toMatch(/^\s*(alter|truncate|delete|update|insert)\b/im)
    expect(TOP).not.toMatch(/\bon\s+table\b/i)
    expect(TOP).not.toMatch(/alter\s+default\s+privileges/i)
    expect(TOP).not.toMatch(/row\s+level\s+security/i)
    expect(TOP).not.toMatch(/\bdo\s+''/i)
    // 권한 문장은 날 표시 함수에만
    for (const [, target] of TOP.matchAll(/^\s*(?:revoke|grant)\s+[^;]*?\s+on\s+function\s+public\.(\w+)/gim)) expect(target).toBe(FN)
    // 앞 파일 함수는 부르지(정책·함수 몸 밖에서) 다시 만들지 않는다
    for (const name of UNTOUCHED) expect(TOP, name).not.toMatch(new RegExp(`function\\s+public\\.${name}\\b`))
    for (const name of UNTOUCHED.filter((n) => n.startsWith('desk_'))) expect(SQL, name).not.toMatch(new RegExp(`\\b${name}\\b`))
  })

  it('AC-4305.2 · AC-4305.3: 날 표시 함수는 다시 만든 뒤 먼저 public·anon·authenticated 모두에서 거두고 authenticated에만 실행을 준다', () => {
    const create = TOP.search(/create\s+or\s+replace\s+function\s+public\.desk_stats_day_marks\(/i)
    const revoke = TOP.search(/revoke\s+all\s+on\s+function\s+public\.desk_stats_day_marks\(\s*date\s*,\s*date\s*\)\s+from\s+public\s*,\s*anon\s*,\s*authenticated\s*;/i)
    const grant = TOP.search(/grant\s+execute\s+on\s+function\s+public\.desk_stats_day_marks\(\s*date\s*,\s*date\s*\)\s+to\s+authenticated\s*;/i)
    expect(create).toBeGreaterThan(-1)
    expect(revoke).toBeGreaterThan(create)
    expect(grant).toBeGreaterThan(revoke)
  })
})

describe('AC-4305.1 정책 "데스크 고른 처방 읽기"', SLOW, () => {
  it('AC-4305.1: stats_rx_picks에 읽기(select)·authenticated·허용(permissive) 정책 하나가 더해지고, 조건은 데스크 통계 묶음 읽기와 같은 my_desk_hospital_id()다', () => {
    expect(policyOf(before, TABLE, POLICY)).toEqual([])
    const [policy, ...rest] = policyOf(first, TABLE, POLICY)
    expect(rest).toEqual([])
    expect(policy).toMatchObject({ schemaname: 'public', cmd: 'SELECT', permissive: 'PERMISSIVE', roles: ['authenticated'], with_check: null })
    const [groups] = policyOf(first, 'stats_rx_groups', '데스크 통계 묶음 읽기')
    expect(groups?.qual).toMatch(/my_desk_hospital_id\(\)/)
    expect(policy.qual).toBe(groups.qual)
    // 표 RLS는 켜진 그대로, 표 권한도 그대로
    const access = (shape: Shape) => shape.access.find((a) => a.relname === TABLE)
    expect(access(first)?.relrowsecurity).toBe(true)
    expect(access(first)).toEqual(access(before))
  })

  it('AC-4305.1: 데스크는 이 파일 전에는 0줄이고 뒤에는 자기 병원 고른 처방만 읽으며(고른 차례), 그 밖의 누구도 읽는 줄이 바뀌지 않는다', () => {
    expect(Object.keys(picksBefore)).toEqual(WHO_LABELS)
    const expected: Record<string, { before: unknown; after: unknown }> = {
      '관리자이자 원장 A': { before: HA_PICKS, after: HA_PICKS },
      '원장 B': { before: HB_PICKS, after: HB_PICKS },
      '관리자 A가 HB를 보는 중': { before: HB_PICKS, after: HB_PICKS },
      // 데스크 정책이 HB 줄을 허용해도 보는 중에는 그 의원(HA)만
      '관리자이자 HB 데스크 X가 HA를 보는 중': { before: HA_PICKS, after: HA_PICKS },
      '대기 병원 원장 C': { before: [], after: [] },
      '대기 병원 데스크 메일 J': { before: [], after: [] },
      '병원도 데스크도 없는 E': { before: [], after: [] },
      'E가 남의 보기 열쇠를 실음': { before: [], after: [] },
      'HA 데스크 K': { before: [], after: HA_PICKS },
      '관리자이자 HB 데스크 X(보는 중 아님)': { before: [], after: HB_PICKS },
      'HA 데스크 K가 남의 보기 열쇠를 실음(관리자 아님 → 데스크 병원)': { before: [], after: HA_PICKS },
      '로그인 안 함(anon)': { before: DENIED, after: DENIED },
    }
    for (const label of WHO_LABELS) {
      const { before: was, after } = expected[label]
      const wrap = (value: unknown) => (Array.isArray(value) ? { rows: value } : value)
      expect(picksBefore[label], `${label} 전`).toEqual(wrap(was))
      expect(picksFirst[label], `${label} 뒤`).toEqual(wrap(after))
    }
  })

  it('AC-4305.1: 데스크 K는 다른 병원 줄을 골라 읽어도 0줄이다', async () => {
    await become(K)
    expect(await rows(`select code from public.${TABLE} where hospital_id = $1`, [HB])).toEqual([])
    await become(K)
    expect(await rows(`select code from public.${TABLE} where hospital_id = $1`, [HC])).toEqual([])
    await become(X)
    expect(await rows(`select code from public.${TABLE} where hospital_id = $1`, [HA])).toEqual([])
  })

  it.each([
    ['HA 데스크 K', K],
    ['관리자이자 HB 데스크 X', X],
  ])('AC-4305.1: %s는 넣기 42501(병원 칸을 적어도) · 고치기 42501 · 지우기 0줄(자기 병원·다른 병원)이고 줄은 그대로다', async (_label, user) => {
    const keep = (await dumpOld()).picks
    const own = user === K ? HA : HB
    await become(user)
    await expect(rows(`insert into public.${TABLE} (code, name) values ('FAKENEW', '새 처방')`)).rejects.toMatchObject(DENIED)
    await become(user)
    await expect(rows(`insert into public.${TABLE} (hospital_id, code, name) values ($1, 'FAKENEW', '새 처방')`, [own])).rejects.toMatchObject(DENIED)
    await become(user)
    await expect(rows(`update public.${TABLE} set name = '바꾼 이름'`)).rejects.toMatchObject(DENIED)
    await become(user)
    expect(await rows(`delete from public.${TABLE} where hospital_id = $1 returning code`, [own])).toEqual([])
    await become(user)
    expect(await rows(`delete from public.${TABLE} returning code`)).toEqual([])
    expect((await dumpOld()).picks).toEqual(keep)
  })

  it('AC-4305.1: 원장 A는 지금처럼 자기 병원 줄을 넣고 지우며, 넣은 줄의 병원은 HA다', async () => {
    await become(A)
    await rows(`insert into public.${TABLE} (code, name) values ('FAKENEW', '새 처방')`)
    await become(A)
    expect(await rows(`delete from public.${TABLE} where code = 'FAKEPT1' returning code`)).toEqual([{ code: 'FAKEPT1' }])
    await become(A)
    expect(await rows(`delete from public.${TABLE} where hospital_id = $1 returning code`, [HB])).toEqual([])
    expect((await dumpOld()).picks.map((p) => [p.hospital_id, p.code])).toEqual([[HB, 'FAKEINJ2'], [HA, 'FakeShock'], [HC, 'FAKEINJ3'], [HA, 'FAKENEW']])
    // 넣은 줄은 데스크 K에게도 보인다
    await become(K)
    expect(await readPicks()).toEqual([
      [HA, 'FakeShock'],
      [HA, 'FAKENEW'],
    ])
  })

  it('AC-4305.1: 보는 중인 관리자(X가 HA를 봄)는 지금처럼 넣기 42501 · 지우기 0줄이다', async () => {
    const keep = (await dumpOld()).picks
    await become(X, VIEWING_X)
    await expect(rows(`insert into public.${TABLE} (code, name) values ('FAKENEW', '새 처방')`)).rejects.toMatchObject(DENIED)
    await become(X, VIEWING_X)
    expect(await rows(`delete from public.${TABLE} returning code`)).toEqual([])
    expect((await dumpOld()).picks).toEqual(keep)
  })
})

describe('AC-4305.2 함수 desk_stats_day_marks(p_from, p_to)', SLOW, () => {
  it('AC-4305.2: 답 모양이 다섯 칸(day · partial · has_sunap · month_once_to text · pick_key text)이 되고, 언어·정의자·변동성·search_path·인자·권한은 그대로다', () => {
    const was = fnOf(before, FN_SIG)
    const now = fnOf(first, FN_SIG)
    expect(was?.result).toBe(OLD_RESULT)
    expect(now?.result).toBe(NEW_RESULT)
    expect(now?.lang).toBe('plpgsql')
    expect(now?.definer).toBe(true)
    expect(now?.volatile).toBe('s')
    expect(now?.config).toEqual(['search_path=""'])
    expect(now?.args).toBe('p_from date, p_to date')
    for (const key of ['lang', 'definer', 'volatile', 'config', 'args', 'acl'] as const) expect(now?.[key], key).toEqual(was?.[key])
    // 같은 이름 함수는 하나뿐(옛 모양이 남지 않음)
    expect(first.functions.filter((f) => fnName(f.fn) === FN)).toHaveLength(1)
  })

  it('AC-4305.2: authenticated만 부른다 — PUBLIC·anon 실행 권한 없음, anon이 부르면 42501', async () => {
    const acl = fnOf(first, FN_SIG)?.acl
    expect(aclHas(acl, 'authenticated')).toBe(true)
    expect(aclHas(acl, 'anon')).toBe(false)
    expect(((acl as string[] | null) ?? []).some((item) => item.startsWith('='))).toBe(false)
    await becomeAnon()
    await expect(newMarks('2026-10-01', '2026-11-30')).rejects.toMatchObject(DENIED)
  })

  it('AC-4305.2: 데스크 K는 HA 날마다 month_once_to = payload monthOnceTo · pick_key = payload pickOnce.key(없으면 null)를 날 차례로 받는다(모양이 틀린 값도 글자로)', async () => {
    await become(K)
    expect(await newMarks('2026-10-01', '2026-11-30')).toEqual([
      { day: '2026-10-30', partial: false, has_sunap: true, month_once_to: '2026-10-31', pick_key: KEY_A },
      { day: '2026-10-31', partial: false, has_sunap: false, month_once_to: '2026-10-31', pick_key: null },
      { day: '2026-11-01', partial: true, has_sunap: false, month_once_to: null, pick_key: null },
      { day: '2026-11-02', partial: false, has_sunap: false, month_once_to: '20261130', pick_key: null },
      { day: '2026-11-03', partial: false, has_sunap: false, month_once_to: 'not-a-day', pick_key: '["t1"]' },
    ])
    await become(K)
    expect(await newMarks('2026-11-01', '2026-11-01')).toEqual([{ day: '2026-11-01', partial: true, has_sunap: false, month_once_to: null, pick_key: null }])
    await become(K)
    expect(await newMarks('2026-12-01', '2026-12-31')).toEqual([])
    await become(K)
    const [raw] = await rows(`select * from public.${FN}('2026-10-01', '2026-11-30')`)
    expect(Object.keys(raw)).toEqual(['day', 'partial', 'has_sunap', 'month_once_to', 'pick_key'])
  })

  it('AC-4305.2: HB 데스크 X는 HB 줄만 받는다', async () => {
    await become(X)
    expect(await newMarks('2026-10-01', '2026-11-30')).toEqual([
      { day: '2026-10-30', partial: false, has_sunap: false, month_once_to: '2026-10-29', pick_key: KEY_B },
    ])
  })

  it('AC-4305.2: 새 두 칸 밖에는 금액·환자 수·payload 글자가 없다', async () => {
    await become(K)
    const answers = await rows(`select * from public.${FN}('2026-01-01', '2026-12-31')`)
    expect(answers).toHaveLength(5)
    for (const row of answers) {
      for (const [key, value] of Object.entries(row)) {
        if (key === 'month_once_to' || key === 'pick_key') expect(value === null || typeof value === 'string', key).toBe(true)
        else expect(value === null || typeof value === 'boolean' || value instanceof Date, key).toBe(true)
      }
    }
    const all = JSON.stringify(answers.map((row) => Object.values(row)))
    for (const word of ['newPatients', 'once', 'FAKEPT1', 'totals', 'visits', 'sunap', 'block', 'schemaVersion', 'rx']) {
      expect(all, word).not.toContain(word)
    }
  })

  it('AC-4305.2: 앞 세 칸 값·날 차례·지키기(데스크 아님·보는 중 42501, 틀린 기간·3,700일 넘음 22023, anon 42501)는 누구·어느 기간이든 이 파일 전과 같다', () => {
    expect(Object.keys(marksBefore)).toHaveLength(WHO.length * RANGES.length)
    expect(marksFirst).toEqual(marksBefore)
    // 같다는 것이 빈 비교가 아니게: 몇 가지를 직접 본다
    const key = (label: string, [from, to]: [string | null, string | null]) => `${label} ${from}~${to}`
    expect(marksFirst[key('HA 데스크 K', RANGES[0])]).toEqual({
      rows: [
        { day: '2026-10-30', partial: false, has_sunap: true },
        { day: '2026-10-31', partial: false, has_sunap: false },
        { day: '2026-11-01', partial: true, has_sunap: false },
        { day: '2026-11-02', partial: false, has_sunap: false },
        { day: '2026-11-03', partial: false, has_sunap: false },
      ],
    })
    expect(marksFirst[key('HA 데스크 K가 남의 보기 열쇠를 실음(관리자 아님 → 데스크 병원)', RANGES[0])]).toEqual(marksFirst[key('HA 데스크 K', RANGES[0])])
    expect(marksFirst[key('관리자이자 HB 데스크 X(보는 중 아님)', RANGES[0])]).toEqual({ rows: [{ day: '2026-10-30', partial: false, has_sunap: false }] })
    for (const range of RANGES.slice(1, 5)) expect(marksFirst[key('HA 데스크 K', range)], String(range)).toEqual(BAD)
    expect(marksFirst[key('HA 데스크 K', RANGES[5])]).toEqual({ rows: [] })
    for (const label of [
      '관리자이자 원장 A',
      '원장 B',
      '관리자 A가 HB를 보는 중',
      '관리자이자 HB 데스크 X가 HA를 보는 중',
      '대기 병원 원장 C',
      '대기 병원 데스크 메일 J',
      '병원도 데스크도 없는 E',
      'E가 남의 보기 열쇠를 실음',
      '로그인 안 함(anon)',
    ]) {
      // 데스크가 아니면 기간이 틀려도 42501이 먼저다
      for (const range of RANGES) expect(marksFirst[key(label, range)], `${label} ${String(range)}`).toEqual(DENIED)
    }
  })
})

describe('AC-4305.3 두 번 돌려도 같음 · 이 정책·함수 밖은 안 바뀜', SLOW, () => {
  it('AC-4305.3: 두 번째 실행이 오류 없이 끝나고, 칸·제약·정책·권한·트리거·함수 모양과 줄·읽기 결과가 첫 실행 뒤와 같다', () => {
    expect(second).toEqual(first)
    expect(secondRows).toEqual(firstRows)
    expect(picksSecond).toEqual(picksFirst)
    expect(marksSecond).toEqual(marksFirst)
    expect(policyOf(second, TABLE, POLICY)).toHaveLength(1)
    expect(fnOf(second, FN_SIG)?.result).toBe(NEW_RESULT)
  })

  it('AC-4305.3: 이 파일 전에 있던 줄(병원·관리자·데스크·보기·고른 처방·날 줄)은 그대로다', () => {
    expect(preRows.picks).toHaveLength(PICKS.length)
    expect(preRows.days).toHaveLength(6)
    expect(firstRows).toEqual(preRows)
  })

  it('AC-4305.3: 새 정책과 날 표시 함수 밖의 표·칸·제약·색인·트리거·정책·권한·함수(stats_rx_picks의 원장·보는 중 정책, 다른 데스크 함수 포함)는 하나도 바뀌지 않는다', () => {
    expect(withoutThis(first)).toEqual(withoutThis(before))
    expect(withoutThis(second)).toEqual(withoutThis(before))
    // stats_rx_picks 정책은 지금 다섯(원장 셋 · 보는 의원 읽기 · 보는 중 제한) + 새 하나
    const names = (shape: Shape) =>
      shape.policies
        .filter((p) => p.tablename === TABLE)
        .map((p) => p.policyname)
        .sort()
    expect(names(first)).toEqual([...names(before), POLICY].sort())
    expect(names(before)).toEqual(['관리자 보는 의원 읽기', '내 병원 고른 처방 넣기', '내 병원 고른 처방 읽기', '내 병원 고른 처방 지우기', '보는 중에는 그 의원만 · 쓰기 없음'].sort())
    for (const name of UNTOUCHED) {
      const was = before.functions.filter((f) => fnName(f.fn) === name)
      expect(was, name).toHaveLength(1)
      expect(first.functions.filter((f) => fnName(f.fn) === name)).toEqual(was)
    }
    // 새 함수는 없다(날 표시 함수만 바뀜)
    expect(first.functions.map((f) => f.fn)).toEqual(before.functions.map((f) => f.fn))
  })
})
