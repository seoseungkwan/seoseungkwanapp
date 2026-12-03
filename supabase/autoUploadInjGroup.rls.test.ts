import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

// 주사치료 현황 저장 묶음 고르기 DB: auto_upload_plans에 칸 inj_group(고른 처방 묶음 id, 지우면 null)과
// 정의자 함수 둘 auto_upload_inj_group()·set_auto_upload_inj_group(uuid, uuid) (spec inj-group REQ-8301, design.md '1. DB').
// statsInjWeeks.rls.test.ts와 같은 방법: 진짜 Postgres(PGlite, WASM)에서 운영자가 SQL Editor에 붙일 migration 파일을
// **지금 모든 migration**(파일 이름 차례) → 이 파일 → 이 파일 그대로 돌린다. 실제 Supabase에는 붙지 않는다.
// 데스크·보는 중 역할은 statsInjWeeks.rls.test.ts처럼 흉내 낸다. Supabase가 미리 갖춘 것(역할·auth·storage)만 흉내 내고,
// 요청 머리(PostgREST의 request.headers)는 set_config로 흉내 낸다.
// 병원·사람·메일·묶음 이름·처방 코드는 모두 지어낸 것이다(환자 자료는 없다)
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const read = (rel: string) => readFileSync(fileOf(rel), 'utf-8')
const FILE_NAME = '20261203200000_auto_upload_inj_group.sql'
// 지금 모든 migration(이 파일보다 앞 이름), 파일 이름 차례
const CHAIN_NAMES = readdirSync(fileOf('./migrations/'))
  .filter((name) => name.endsWith('.sql') && name < FILE_NAME)
  .sort()
const PATH = fileOf(`./migrations/${FILE_NAME}`)
// 파일이 아직 없으면 빈 글자로 돌아, 시험마다 '칸·함수가 없다'로 실패한다(무엇이 빠졌는지 시험별로 보인다)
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
const F = '00000000-0000-4000-8000-0000000000f1' // 승인된 병원 HF 원장(계획 줄 없음), 관리자 아님
const C = '00000000-0000-4000-8000-0000000000c1' // 승인 대기 병원 HC 원장
const R = '00000000-0000-4000-8000-0000000000e1' // 거절된 병원 HR 원장
const K = '00000000-0000-4000-8000-0000000000d9' // HA의 데스크(병원 줄 없음) — 비트 PC가 데스크로 켜진 쪽
const J = '00000000-0000-4000-8000-0000000000c9' // 승인 대기 병원 HC의 데스크 메일(대기라 데스크 아님)
const X = '00000000-0000-4000-8000-0000000000b9' // 관리자이면서 HB의 데스크(병원 줄 없음) — 데스크 보는 중 시험
const E = '00000000-0000-4000-8000-0000000000e9' // 병원 줄도 데스크 줄도 없음
const USERS = [A, B, F, C, R, K, J, X, E]
const hospitalOf = (user: string) => `10000000-0000-4000-8000-${user.slice(-12)}`
const HA = hospitalOf(A)
const HB = hospitalOf(B)
const HF = hospitalOf(F)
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
  [J]: 'desk-c@fake.test',
  [X]: 'desk-x@fake.test',
  [E]: 'e-user@fake.test',
}
const VIEW_KEY = '30000000-0000-4000-8000-000000000001' // A가 HB를 보는 보기 줄(운영자가 심음)
const VIEW_KEY_X = '30000000-0000-4000-8000-000000000002' // X가 HA를 보는 보기 줄(운영자가 심음)
const viewHeader = (key: string) => JSON.stringify({ 'x-ssk-view': key })
const VIEWING = viewHeader(VIEW_KEY)

// 처방 묶음(운영자가 심음, 모두 지어낸 이름·코드)
const GA1 = '20000000-0000-4000-8000-0000000000a1' // HA '주사'
const GA2 = '20000000-0000-4000-8000-0000000000a2' // HA 'block'
const GA0 = '20000000-0000-4000-8000-0000000000a0' // HA '빈 묶음'(처방 없음)
const GB1 = '20000000-0000-4000-8000-0000000000b1' // HB 'C-arm 주사'
const GB2 = '20000000-0000-4000-8000-0000000000b2' // HB 'block'
const GC1 = '20000000-0000-4000-8000-0000000000c1' // HC(대기) '주사'
const NOGROUP = '20000000-0000-4000-8000-000000000999' // 없는 묶음
const GROUPS: [string, string, string, string[], number][] = [
  [GA1, HA, '주사', ['FAKEINJ1'], 0],
  [GA2, HA, 'block', ['FAKEBLK1'], 1],
  [GA0, HA, '빈 묶음', [], 2],
  [GB1, HB, 'C-arm 주사', ['FAKECARM'], 0],
  [GB2, HB, 'block', ['FAKEBLK2'], 1],
  [GC1, HC, '주사', ['FAKEINJ3'], 0],
]

type Row = Record<string, unknown>
// 시각을 세션 시간대와 상관없이 UTC ISO 글자로(AT와 같은 모양)
const UTC_TEXT = `to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`
const AT = '2026-11-20T01:00:00.000Z' // 옛 고친 시각(운영자가 심음)
const SLOW = { timeout: 120_000 }
const DENIED = { code: '42501' }
const BAD = { code: '22023' }

// ── 이 파일이 더하는 것(design.md '1. DB') ─────────────────────────────────
const TABLE = 'auto_upload_plans'
const COLUMN = 'inj_group'
const FK = 'auto_upload_plans_inj_group_fkey'
const READ_FN = 'auto_upload_inj_group'
const SET_FN = 'set_auto_upload_inj_group'
const NEW_FUNCTION_NAMES = [READ_FN, SET_FN]
// [이름(인자), 언어, 정의자인가, 변동성(s 안정·v 바뀜), 답 모양]. 모두 search_path 빔
const NEW_FUNCTIONS: [string, string, boolean, string, string][] = [
  [`${READ_FN}()`, 'sql', true, 's', 'uuid'],
  [`${SET_FN}(uuid,uuid)`, 'plpgsql', true, 'v', 'void'],
]
// 바꾸지 않는 지금 함수(AC-8301.5)
const UNTOUCHED = ['my_auto_upload_plan', 'desk_upload_plan', 'admin_auto_upload_list', 'set_auto_upload_months']

let db: PGlite // 지금 사슬 → 이 파일 → 이 파일
type Shape = Awaited<ReturnType<typeof shapeOf>>
type Old = Awaited<ReturnType<typeof dumpOld>>
let before: Shape
let first: Shape
let second: Shape
let preRows: Old
let firstRows: Old
let secondRows: Old
let firstPlans: Row[]
let secondPlans: Row[]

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

/** 사용자·병원·관리자·데스크·보기 줄(운영자). 병원 줄을 따라 묶음·계획·상태 줄이 함께 비워진다 */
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

/** 운영자가 처방 묶음 여섯(HA 셋 · HB 둘 · HC 하나) */
async function seedGroups() {
  await operator()
  for (const [id, h, name, codes, order] of GROUPS) {
    await db.query(`insert into public.stats_rx_groups (id, hospital_id, name, codes, sort_order) values ($1, $2, $3, $4::text[], $5)`, [
      id,
      h,
      name,
      codes,
      order,
    ])
  }
}

/** 운영자가 계획 줄 하나(at이 없으면 지금) */
async function seedPlan(hospital: string, months: number, group: string | null, at: string | null = null) {
  await operator()
  await db.query(
    `insert into public.${TABLE} (hospital_id, months, ${COLUMN}, updated_at) values ($1, $2, $3, coalesce($4::timestamptz, now()))`,
    [hospital, months, group, at],
  )
}

/** 운영자 눈으로 본 계획 줄 전부(병원 차례). fresh = updated_at이 1분 안 */
async function plans() {
  await operator()
  return rows(
    `select hospital_id, months, ${COLUMN}, ${UTC_TEXT} as updated_at, updated_at > now() - interval '1 minute' as fresh
       from public.${TABLE} order by hospital_id`,
  )
}

/** 운영자 눈으로 본 한 병원 계획 줄(없으면 undefined) */
async function planOf(hospital: string) {
  return (await plans()).find((p) => p.hospital_id === hospital)
}

/** 운영자 눈으로 본 상태 줄 전부 */
async function statuses() {
  await operator()
  return rows(`select hospital_id, through_day::text as through_day, error_code, ${UTC_TEXT} as updated_at from public.auto_upload_status order by 1`)
}

/** 지금 역할로 고른 묶음 읽기 */
async function readChoice() {
  const [row] = await rows(`select public.${READ_FN}() as id`)
  return row.id
}

/** 지금 역할로 고른 묶음 바꾸기 */
const setChoice = (hospital: string | null, group: string | null) => rows(`select public.${SET_FN}($1::uuid, $2::uuid)`, [hospital, group])

/** 이 파일 전에도 있던 줄(운영자) — 이미 있던 줄이 그대로인지 */
async function dumpOld() {
  await operator()
  return {
    hospitals: await rows(`select id, owner_id, status from public.hospitals order by 1`),
    admins: await rows(`select user_id from public.admins order by 1`),
    members: await rows(`select hospital_id, email from public.hospital_members order by 1, 2`),
    views: await rows(`select id, user_id, hospital_id, ended_at from public.admin_views order by 1`),
    groups: await rows(`select id, hospital_id, name, codes from public.stats_rx_groups order by 1`),
    plans: await rows(`select hospital_id, months, ${UTC_TEXT} as updated_at from public.${TABLE} order by 1`),
    statuses: await rows(`select hospital_id, through_day::text as through_day, error_code from public.auto_upload_status order by 1`),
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
const squash = (value: unknown) => String(value ?? '').replace(/\s+/g, ' ')
const aclHas = (acl: unknown, role: string) => ((acl as string[] | null) ?? []).some((item) => item.startsWith(`${role}=`) && /=[^/]*X/.test(item))
const fnOf = (shape: Shape, fn: string) => shape.functions.find((f) => bare(f.fn) === fn)

/** 이 파일이 더한 것(칸 inj_group과 그 바깥 키·칸 권한 자리, 새 함수 둘)을 뺀 모양 */
function withoutThis(shape: Shape): Shape {
  return {
    columns: shape.columns.filter((c) => !(c.table_name === TABLE && c.column_name === COLUMN)),
    constraints: shape.constraints.filter((c) => !(bare(c.tbl) === TABLE && c.conname === FK)),
    access: shape.access.map((a) =>
      a.relname === TABLE ? { ...a, columns: ((a.columns as string[] | null) ?? []).filter((item) => !item.startsWith(`${COLUMN}:`)) } : a,
    ),
    indexes: shape.indexes,
    policies: shape.policies,
    triggers: shape.triggers,
    functions: shape.functions.filter((f) => !NEW_FUNCTION_NAMES.includes(fnName(f.fn))),
  }
}

beforeAll(async () => {
  db = await PGlite.create()
  await migrate(db)
  await resetData()
  // 이 파일 전에 있던 계획·상태 줄(운영자) — 붙여도 그대로인지 본다
  await operator()
  await db.query(`insert into public.${TABLE} (hospital_id, months, updated_at) values ($1, 6, $2), ($3, 12, $2)`, [HA, AT, HB])
  await db.query(`insert into public.auto_upload_status (hospital_id, through_day, error_code) values ($1, '2026-12-01', 'E-AUTO-OTHER-BIT')`, [HA])
  await seedGroups()
  before = await shapeOf(db)
  preRows = await dumpOld()
  await db.exec(MIGRATION)
  first = await shapeOf(db)
  firstRows = await dumpOld()
  // 두 번째 실행이 고른 묶음을 지우거나 바꾸지 않는지 볼 값. 파일이 아직 없으면 칸이 없다 — 빈 목록으로 두어 그 시험만 실패하게
  await operator()
  await db.query(`update public.${TABLE} set ${COLUMN} = $1 where hospital_id = $2`, [GA2, HA]).catch(() => undefined)
  firstPlans = await plans().catch(() => [])
  await db.exec(MIGRATION)
  second = await shapeOf(db)
  secondRows = await dumpOld()
  secondPlans = await plans().catch(() => [])
}, 300_000)

afterAll(async () => {
  await db.close()
})

// 시험마다 묶음만 있고 계획·상태 줄은 없는 데서 시작한다. 운영자(superuser)는 RLS를 건너뛴다
beforeEach(async () => {
  await resetData()
  await seedGroups()
}, 60_000)

describe('AC-8301.5 파일 · 사슬 · 두 번 붙여도 되는 문장', SLOW, () => {
  it('AC-8301.5: 시험 사슬은 이 파일보다 앞인 migration 모두이고, 이 파일이 있으며 줄 끝이 LF이고 머리 주석에 무엇·실행·먼저·두 번·관문·명세 번호가 있다', () => {
    for (const name of [
      '20261105000100_stats_rx_groups.sql',
      '20261118100000_desk_accounts.sql',
      '20261124000000_admin_view.sql',
      '20261124010000_admin_sync.sql',
      '20261203100000_stats_inj_weeks.sql',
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
      COLUMN,
      READ_FN,
      SET_FN,
      'inj-group',
      'REQ-8301',
      '운영자가 Supabase 관리 화면 → SQL Editor에 이 파일 전체를 붙여 한 번 실행한다',
      '20261105000100_stats_rx_groups.sql',
      '20261118100000_desk_accounts.sql',
      '20261124000000_admin_view.sql',
      '20261124010000_admin_sync.sql',
      '두 번 붙여 넣어도 그대로다',
      '이 파일을 먼저 붙여 넣고 그다음 사이트에 올린다',
      '환자 자료는 들어가지 않는다',
    ]) {
      expect(head, word).toContain(word)
    }
  })

  it('AC-8301.5: 두 번 돌려도 되는 문장만 쓴다(칸은 add column if not exists, 함수는 바꿔 쓰기) · 다른 표·지금 함수는 건드리지 않는다', () => {
    const count = (pattern: RegExp) => (TOP.match(pattern) ?? []).length
    expect(
      count(
        /alter\s+table\s+public\.auto_upload_plans\s+add\s+column\s+if\s+not\s+exists\s+inj_group\s+uuid\s+references\s+public\.stats_rx_groups\s*\(\s*id\s*\)\s+on\s+delete\s+set\s+null\s*;/gi,
      ),
    ).toBe(1)
    expect(count(/add\s+column\b/gi)).toBe(1)
    expect(TOP).not.toMatch(/add\s+column\s+(?!if\s+not\s+exists)/i)
    expect(TOP).not.toMatch(/create\s+table\b/i)
    expect(TOP).not.toMatch(/create\s+(unique\s+)?index\b/i)
    expect(TOP).not.toMatch(/create\s+policy\b/i)
    expect(TOP).not.toMatch(/create\s+(or\s+replace\s+)?(constraint\s+)?trigger\b/i)
    expect(TOP).not.toMatch(/\bdo\s+''/i)
    expect(TOP).not.toMatch(/add\s+constraint\b/i)
    expect(TOP).not.toMatch(/^\s*(drop|truncate|delete|update|insert)\b/im)
    expect(TOP).not.toMatch(/alter\s+default\s+privileges/i)
    expect(TOP).not.toMatch(/row\s+level\s+security/i)
    // 함수는 새 함수 둘만, 모두 바꿔 쓰기(create or replace)
    const made = [...TOP.matchAll(/create\s+(?:or\s+replace\s+)?function\s+(\S+?)\(/gi)].map(([, fn]) => fn)
    expect(made.sort()).toEqual(NEW_FUNCTION_NAMES.map((name) => `public.${name}`).sort())
    expect(count(/create\s+or\s+replace\s+function\b/gi)).toBe(2)
    expect(SQL).not.toMatch(/(alter|drop)\s+function\b/i)
    for (const [, target] of TOP.matchAll(/\bon\s+function\s+(\S+?)\(/gi)) {
      expect(NEW_FUNCTION_NAMES.map((name) => `public.${name}`)).toContain(target)
    }
    // 고치는 표는 auto_upload_plans 하나, 표 권한은 건드리지 않는다
    for (const [, target] of TOP.matchAll(/^\s*alter\s+table\s+(\S+)/gim)) expect(target).toBe('public.auto_upload_plans')
    expect(TOP).not.toMatch(/\bon\s+table\b/i)
    // 지금 함수(my_auto_upload_plan·desk_upload_plan·admin_auto_upload_list·set_auto_upload_months)는 부르지도 다시 만들지도 않는다
    for (const name of UNTOUCHED) expect(SQL, name).not.toMatch(new RegExp(`\\b${name}\\b`))
  })

  it('AC-8301.2 · AC-8301.3: 새 함수 둘은 먼저 public·anon·authenticated 모두에서 거둔 뒤 authenticated에만 실행을 준다', () => {
    for (const [fn] of NEW_FUNCTIONS) {
      const name = fnName(fn)
      const revoke = TOP.search(
        new RegExp(`revoke\\s+all\\s+on\\s+function\\s+public\\.${name}\\([^)]*\\)\\s+from\\s+public\\s*,\\s*anon\\s*,\\s*authenticated\\s*;`, 'i'),
      )
      const grant = TOP.search(new RegExp(`grant\\s+execute\\s+on\\s+function\\s+public\\.${name}\\([^)]*\\)\\s+to\\s+authenticated\\s*;`, 'i'))
      expect(revoke, name).toBeGreaterThan(-1)
      expect(grant, name).toBeGreaterThan(revoke)
    }
  })
})

describe('AC-8301.1 칸 inj_group · 표 권한·정책·RLS 그대로', SLOW, () => {
  it('AC-8301.1: auto_upload_plans 칸은 hospital_id·months·updated_at 그대로이고 끝에 inj_group uuid(null 됨, 기본값 없음)가 더해진다', () => {
    const shapeOfTable = (shape: Shape) =>
      shape.columns.filter((c) => c.table_name === TABLE).map((c) => [c.column_name, c.data_type, c.is_nullable, c.column_default])
    expect(shapeOfTable(first)).toEqual([...shapeOfTable(before), [COLUMN, 'uuid', 'YES', null]])
    expect(shapeOfTable(before).map(([name]) => name)).toEqual(['hospital_id', 'months', 'updated_at'])
  })

  it('AC-8301.1: 바깥 키 하나 — stats_rx_groups(id)를 가리키고 그 묶음을 지우면 null(on delete set null)이며, 다른 제약은 그대로다', () => {
    const mine = (shape: Shape) => shape.constraints.filter((c) => bare(c.tbl) === TABLE && !/^NOT NULL /.test(String(c.def)))
    const added = mine(first).filter((c) => !mine(before).some((b) => b.conname === c.conname))
    expect(added.map((c) => [c.conname, squash(c.def)])).toEqual([
      [FK, expect.stringMatching(/^FOREIGN KEY \(inj_group\) REFERENCES (public\.)?stats_rx_groups\(id\) ON DELETE SET NULL$/)],
    ])
    expect(mine(first).filter((c) => c.conname !== FK)).toEqual(mine(before))
  })

  it('AC-8301.1: 없는 묶음 id는 운영자도 넣지 못한다(바깥 키 23503)', async () => {
    await seedPlan(HA, 2, null)
    await operator()
    await expect(db.query(`update public.${TABLE} set ${COLUMN} = $1 where hospital_id = $2`, [NOGROUP, HA])).rejects.toMatchObject({ code: '23503' })
    expect((await planOf(HA))?.[COLUMN]).toBeNull()
  })

  it('AC-8301.1: RLS 켜짐 · PUBLIC·anon·authenticated 표·칸 권한 없음 · 정책 없음이 그대로다', async () => {
    const access = first.access.find((t) => t.relname === TABLE)
    expect(access?.relrowsecurity).toBe(true)
    expect(access?.acl).toEqual(before.access.find((t) => t.relname === TABLE)?.acl)
    expect(((access?.acl as string[] | null) ?? []).filter((item) => /^(anon|authenticated)?=/.test(item))).toEqual([])
    expect(first.policies.filter((p) => p.tablename === TABLE)).toEqual([])
    await operator()
    for (const role of ['anon', 'authenticated']) {
      for (const privilege of ['SELECT', 'INSERT', 'UPDATE']) {
        const [{ ok }] = await rows(`select has_column_privilege($1, $2, $3, $4) as ok`, [role, `public.${TABLE}`, COLUMN, privilege])
        expect(ok, `${role} ${privilege}`).toBe(false)
      }
    }
  })

  it.each([
    ['관리자이자 원장 A', A],
    ['원장 B', B],
    ['데스크 K', K],
  ])('AC-8301.1: %s가 auto_upload_plans를 바로 읽거나 inj_group을 고치면 42501이다(함수로만)', async (_label, user) => {
    await seedPlan(HA, 2, GA1)
    const keep = await plans()
    await become(user)
    await expect(rows(`select ${COLUMN} from public.${TABLE}`)).rejects.toMatchObject(DENIED)
    await become(user)
    await expect(rows(`update public.${TABLE} set ${COLUMN} = null`)).rejects.toMatchObject(DENIED)
    expect(await plans()).toEqual(keep)
  })
})

describe('AC-8301.2 읽기 함수 auto_upload_inj_group()', SLOW, () => {
  it.each(NEW_FUNCTIONS)('AC-8301.2 · AC-8301.3: 함수 %s 언어 %s · 정의자 %s · 변동성 %s · 답 %s, search_path 빔, authenticated만 부름(PUBLIC·anon 없음)', (fn, lang, definer, volatile, result) => {
    const found = fnOf(first, fn)
    expect(found, fn).toBeDefined()
    expect(found?.lang).toBe(lang)
    expect(found?.definer).toBe(definer)
    expect(found?.volatile).toBe(volatile)
    expect(found?.result).toBe(result)
    expect(found?.config).toEqual(['search_path=""'])
    expect(aclHas(found?.acl, 'authenticated')).toBe(true)
    expect(aclHas(found?.acl, 'anon')).toBe(false)
    expect(((found?.acl as string[] | null) ?? []).some((item) => item.startsWith('='))).toBe(false)
  })

  it('AC-8301.2 · AC-8301.3: anon은 두 함수 어느 것도 부르지 못한다(42501)', async () => {
    await seedPlan(HA, 2, GA1)
    await becomeAnon()
    await expect(readChoice()).rejects.toMatchObject(DENIED)
    await becomeAnon()
    await expect(setChoice(HA, GA2)).rejects.toMatchObject(DENIED)
    expect((await planOf(HA))?.[COLUMN]).toBe(GA1)
  })

  it.each([
    ['원장 A(내 병원 HA)', A, null, GA2],
    ['원장 B(내 병원 HB)', B, null, GB1],
    ['HA 데스크 K', K, null, GA2],
    ['관리자 A가 HB를 보는 중', A, VIEWING, GB1],
    ['관리자이자 HB 데스크 X(보는 중 아님 → 데스크 병원)', X, null, GB1],
    ['관리자이자 HB 데스크 X가 HA를 보는 중', X, viewHeader(VIEW_KEY_X), GA2],
    ['X가 틀린 머리(보는 중 아님 → 데스크 병원)', X, viewHeader('not-a-key'), GB1],
    ['원장 B가 남의 보기 열쇠를 실음(관리자 아님 → 내 병원)', B, VIEWING, GB1],
    ['계획 줄 없는 원장 F', F, null, null],
    ['계획 줄이 있는 대기 병원 원장 C', C, null, null],
    ['거절된 병원 원장 R', R, null, null],
    ['대기 병원 데스크 메일 J', J, null, null],
    ['병원도 데스크도 없는 E', E, null, null],
    ['E가 남의 보기 열쇠를 실음', E, VIEWING, null],
  ])('AC-8301.2: %s → 그 병원 계획 줄의 inj_group(없으면 null)', async (_label, user, headers, expected) => {
    await seedPlan(HA, 6, GA2)
    await seedPlan(HB, 2, GB1)
    await seedPlan(HC, 2, GC1)
    await seedPlan(HR, 2, null)
    await become(user, headers)
    expect(await readChoice()).toBe(expected)
  })

  it('AC-8301.2: 계획 줄이 있어도 고른 묶음이 없으면(null) null이고, 끝난 보기 열쇠·12시간 지난 열쇠로는 보는 중이 아니다(내 병원)', async () => {
    await seedPlan(HA, 6, null)
    await seedPlan(HB, 2, GB2)
    await become(A)
    expect(await readChoice()).toBeNull()
    await operator()
    await db.query(`update public.admin_views set ended_at = now() where id = $1`, [VIEW_KEY])
    await become(A, VIEWING)
    expect(await readChoice()).toBeNull()
    await operator()
    await db.query(`update public.admin_views set ended_at = null, started_at = now() - interval '13 hours' where id = $1`, [VIEW_KEY])
    await become(A, VIEWING)
    expect(await readChoice()).toBeNull()
    await operator()
    await db.query(`update public.admin_views set started_at = now() where id = $1`, [VIEW_KEY])
    await become(A, VIEWING)
    expect(await readChoice()).toBe(GB2)
  })
})

describe('AC-8301.3 고르기 함수 set_auto_upload_inj_group(p_hospital_id, p_group_id)', SLOW, () => {
  it('AC-8301.3: 줄이 없으면 months 2로 새 줄 · 있으면 inj_group만 바뀌고 updated_at = 지금, null이면 고른 묶음 없음(줄은 남음)', async () => {
    expect(await plans()).toEqual([])
    await become(A)
    await setChoice(HB, GB2)
    expect(await plans()).toEqual([{ hospital_id: HB, months: 2, [COLUMN]: GB2, updated_at: expect.any(String), fresh: true }])
    await become(B)
    expect(await readChoice()).toBe(GB2)
    await become(A)
    await setChoice(HB, GB1)
    expect((await planOf(HB))?.[COLUMN]).toBe(GB1)
    await become(A)
    await setChoice(HB, null)
    expect(await plans()).toEqual([{ hospital_id: HB, months: 2, [COLUMN]: null, updated_at: expect.any(String), fresh: true }])
    await become(B)
    expect(await readChoice()).toBeNull()
  })

  it('AC-8301.3: 있던 계획 줄은 months·상태 줄 그대로 inj_group과 updated_at만 바뀌고, 다른 병원 줄은 생기지도 바뀌지도 않는다', async () => {
    await become(A)
    await rows('select public.set_auto_upload_months($1, $2)', [HA, 12])
    await operator()
    await db.query(`update public.${TABLE} set updated_at = $1 where hospital_id = $2`, [AT, HA])
    await seedPlan(HF, 3, null, AT)
    await db.query(`insert into public.auto_upload_status (hospital_id, through_day, error_code, updated_at) values ($1, '2026-12-01', 'E-AUTO-OTHER-BIT', $2)`, [HA, AT])
    const keepStatus = await statuses()
    expect((await planOf(HA))?.updated_at).toBe(AT)
    await become(A)
    await setChoice(HA, GA2)
    expect(await plans()).toEqual([
      { hospital_id: HA, months: 12, [COLUMN]: GA2, updated_at: expect.any(String), fresh: true },
      { hospital_id: HF, months: 3, [COLUMN]: null, updated_at: AT, fresh: false },
    ])
    expect(await statuses()).toEqual(keepStatus)
  })

  it('AC-8301.3: 다른 의원을 보는 중인 관리자 A와 병원 없는 관리자 X도 바꾼다(관리자 확인만)', async () => {
    await become(A, VIEWING)
    await setChoice(HB, GB2)
    await become(X)
    await setChoice(HA, GA1)
    await become(X, viewHeader(VIEW_KEY_X))
    await setChoice(HF, null)
    expect((await plans()).map((p) => [p.hospital_id, p.months, p[COLUMN]])).toEqual([
      [HA, 2, GA1],
      [HB, 2, GB2],
      [HF, 2, null],
    ])
  })

  it.each([
    ['병원이 null', null, GA1],
    ['병원과 묶음이 모두 null', null, null],
    ['승인 대기 병원 HC(그 병원 묶음)', HC, GC1],
    ['승인 대기 병원 HC(묶음 없음)', HC, null],
    ['거절된 병원 HR', HR, null],
    ['없는 병원', NOWHERE, null],
    ['다른 병원 HA의 묶음을 HB에', HB, GA1],
    ['처방이 빈 묶음', HA, GA0],
    ['없는 묶음', HA, NOGROUP],
  ])('AC-8301.3: %s이면 22023이고 계획 줄은 그대로다', async (_label, hospital, group) => {
    await seedPlan(HA, 6, GA1, AT)
    const keep = await plans()
    await become(A)
    await expect(setChoice(hospital, group)).rejects.toMatchObject(BAD)
    expect(await plans()).toEqual(keep)
  })

  it.each([
    ['원장 B(자기 병원이어도)', B],
    ['원장 F', F],
    ['데스크 K', K],
    ['대기 원장 C', C],
    ['거절된 원장 R', R],
    ['대기 병원 데스크 메일 J', J],
    ['병원 없는 E', E],
  ])('AC-8301.3: 관리자가 아닌 %s는 42501이다(인자가 틀려도 이것이 먼저)', async (_label, user) => {
    await seedPlan(HB, 6, GB1, AT)
    const keep = await plans()
    for (const [hospital, group] of [
      [HB, GB2],
      [HA, GA1],
      [null, null],
      [HB, GA1],
      [HC, GC1],
      [NOWHERE, NOGROUP],
    ] as [string | null, string | null][]) {
      await become(user)
      await expect(setChoice(hospital, group), `${hospital} ${group}`).rejects.toMatchObject(DENIED)
    }
    // 남의 보기 열쇠를 실어도 관리자가 아니다
    await become(user, VIEWING)
    await expect(setChoice(HB, GB2)).rejects.toMatchObject(DENIED)
    expect(await plans()).toEqual(keep)
  })
})

describe('AC-8301.4 고른 묶음을 지우면 null', SLOW, () => {
  it('AC-8301.4: 원장이 save_stats_rx_groups로 고른 묶음을 빼면 inj_group이 null이 되고 months·다른 병원 고른 묶음은 그대로다', async () => {
    await become(A)
    await setChoice(HA, GA2)
    await become(A)
    await setChoice(HB, GB2)
    await become(A)
    await rows(`select public.save_stats_rx_groups($1::jsonb)`, [
      JSON.stringify([
        { id: GA1, name: '주사', codes: ['FAKEINJ1'], sort_order: 0 },
        { id: GA0, name: '빈 묶음', codes: [], sort_order: 1 },
      ]),
    ])
    await operator()
    expect((await rows(`select id from public.stats_rx_groups where hospital_id = $1 order by id`, [HA])).map((r) => r.id)).toEqual([GA0, GA1])
    expect((await plans()).map((p) => [p.hospital_id, p.months, p[COLUMN]])).toEqual([
      [HA, 2, null],
      [HB, 2, GB2],
    ])
    await become(A)
    expect(await readChoice()).toBeNull()
  })

  it('AC-8301.4: 고른 묶음의 처방·이름을 고쳐도(같은 id) 그대로이고, 묶음 줄을 바로 지워도 null이 된다', async () => {
    await become(A)
    await setChoice(HA, GA2)
    await become(A)
    await rows(`select public.save_stats_rx_groups($1::jsonb)`, [
      JSON.stringify([
        { id: GA1, name: '주사', codes: ['FAKEINJ1'], sort_order: 0 },
        { id: GA2, name: 'block 새 이름', codes: ['FAKEBLK1', 'FAKEBLK9'], sort_order: 1 },
        { id: GA0, name: '빈 묶음', codes: [], sort_order: 2 },
      ]),
    ])
    expect((await planOf(HA))?.[COLUMN]).toBe(GA2)
    await become(A)
    await rows(`delete from public.stats_rx_groups where id = $1`, [GA2])
    expect((await planOf(HA))?.[COLUMN]).toBeNull()
  })
})

describe('AC-8301.5 두 번 돌려도 같음 · 이 칸·함수 밖은 안 바뀜', SLOW, () => {
  it('AC-8301.5: 두 번째 실행이 오류 없이 끝나고, 칸·제약·정책·권한·트리거·함수 모양과 줄이 첫 실행 뒤와 같다(고른 묶음·시각 그대로)', () => {
    expect(second).toEqual(first)
    expect(secondRows).toEqual(firstRows)
    expect(firstPlans.map((p) => [p.hospital_id, p.months, p[COLUMN], p.updated_at])).toEqual([
      [HA, 6, GA2, AT],
      [HB, 12, null, expect.any(String)],
    ])
    expect(secondPlans).toEqual(firstPlans)
  })

  it('AC-8301.5: 이 파일 전에 있던 줄(병원·관리자·데스크·보기·묶음·계획·상태 줄)은 그대로다', () => {
    expect(preRows.plans).toHaveLength(2)
    expect(preRows.statuses).toHaveLength(1)
    expect(firstRows).toEqual(preRows)
  })

  it('AC-8301.5: 칸 inj_group과 새 함수 둘 밖의 표·칸·제약·색인·트리거·정책·권한·함수(my_auto_upload_plan·desk_upload_plan·admin_auto_upload_list·set_auto_upload_months 포함)는 하나도 바뀌지 않는다', () => {
    expect(withoutThis(first)).toEqual(withoutThis(before))
    expect(withoutThis(second)).toEqual(withoutThis(before))
    for (const name of UNTOUCHED) {
      const was = before.functions.filter((f) => fnName(f.fn) === name)
      expect(was, name).toHaveLength(1)
      expect(first.functions.filter((f) => fnName(f.fn) === name)).toEqual(was)
    }
    // 칸과 새 함수 둘은 정말 생겼다(빈 파일로 이 시험만 통과하지 않게)
    expect(first.columns.some((c) => c.table_name === TABLE && c.column_name === COLUMN)).toBe(true)
    expect(before.columns.some((c) => c.table_name === TABLE && c.column_name === COLUMN)).toBe(false)
    const added = first.functions.map((f) => fnName(f.fn)).filter((name) => !before.functions.some((b) => fnName(b.fn) === name))
    expect(added.sort()).toEqual([...NEW_FUNCTION_NAMES].sort())
  })
})
