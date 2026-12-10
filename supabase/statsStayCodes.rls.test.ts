import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

// 통계 '환자가 머문 시간' 고른 처방 코드 DB: 표 stats_stay_codes(병원이 고른 볼 코드 view · 뺄 코드 skip)와
// 트리거 함수 stats_stay_codes_cap(한 병원 한 종류 30개) (new-stay REQ-10904, design.md '설정 표').
// statsDoctorLines.rls.test.ts와 같은 방법: 진짜 Postgres(PGlite, WASM)에서 운영자가 SQL Editor에 붙일 migration 파일을
// **지금 모든 migration**(파일 이름 차례) → 이 파일 → 이 파일 그대로 돌린다. 실제 Supabase에는 붙지 않는다.
// Supabase가 미리 갖춘 것(역할·auth·storage)만 흉내 내고, 요청 머리(PostgREST의 request.headers)는 set_config로 흉내 낸다.
// 병원·사람·메일·처방 코드는 모두 지어낸 것이다(환자 자료는 없다)
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const read = (rel: string) => readFileSync(fileOf(rel), 'utf-8')
const FILE_NAME = '20261210100000_stats_stay_codes.sql'
// 지금 모든 migration(이 파일보다 앞 이름), 파일 이름 차례
const CHAIN_NAMES = readdirSync(fileOf('./migrations/'))
  .filter((name) => name.endsWith('.sql') && name < FILE_NAME)
  .sort()
const PATH = fileOf(`./migrations/${FILE_NAME}`)
// 파일이 아직 없으면 빈 글자로 돌아, 시험마다 '표·정책·제약이 없다'로 실패한다(무엇이 빠졌는지 시험별로 보인다)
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
const F = '00000000-0000-4000-8000-0000000000f1' // 승인된 병원 HF 원장, 관리자 아님
const C = '00000000-0000-4000-8000-0000000000c1' // 승인 대기 병원 HC 원장
const R = '00000000-0000-4000-8000-0000000000e1' // 거절된 병원 HR 원장
const K = '00000000-0000-4000-8000-0000000000d9' // HA의 데스크(병원 줄 없음)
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
const LABEL: Record<string, string> = { [HA]: 'A', [HB]: 'B', [HF]: 'F', [HC]: 'C', [HR]: 'R' }
const VIEW_KEY = '30000000-0000-4000-8000-000000000001' // A가 HB를 보는 보기 줄(운영자가 심음)
const VIEW_KEY_X = '30000000-0000-4000-8000-000000000002' // X가 HA를 보는 보기 줄(운영자가 심음)
const viewHeader = (key: string) => JSON.stringify({ 'x-ssk-view': key })
const VIEWING = viewHeader(VIEW_KEY)

type Row = Record<string, unknown>
const SLOW = { timeout: 120_000 }

// ── 이 파일이 더하는 것(design.md '설정 표') ─────────────────────────────────
const TABLE = 'stats_stay_codes'
const CAP_NAME = 'stats_stay_codes_cap'
const CAP_FN = `${CAP_NAME}()`
const OWN_POLICIES = ['내 병원 고른 코드 읽기', '내 병원 고른 코드 넣기', '내 병원 고른 코드 지우기']
const DESK_POLICY = '데스크 고른 코드 읽기'
const VIEW_POLICY = '관리자 보는 의원 읽기'
const GUARD_POLICY = '보는 중에는 그 의원만 · 쓰기 없음'
const COLUMNS = ['hospital_id', 'kind', 'code', 'created_at']
const WRITE_COLUMNS = ['kind', 'code']
const LIMIT = 30 // 한 병원 한 종류
const MY_HOSPITAL = expect.stringMatching(/^(public\.)?my_hospital_id\(\)$/)
// 여러 브랜치가 같이 쓰는 함수(cross-branch C1). 20261202100000_stats_doctor_lines.sql과 글자가 같아야 한다
const C1 = [
  "create or replace function public.my_hospital_id() returns uuid language sql stable security definer set search_path = ''",
  "  as $$ select h.id from public.hospitals h where h.owner_id = (select auth.uid()) and h.status = 'approved' $$;",
  'revoke execute on function public.my_hospital_id() from public, anon;',
  'grant execute on function public.my_hospital_id() to authenticated;',
].join('\n')

// 정책 글자(빈칸을 하나로 줄여 견줌, statsDoctorLines.rls.test.ts·statsSnapshots.rls.test.ts와 같다)
const MINE_QUAL = /^\(hospital_id = \( SELECT (public\.)?my_hospital_id\(\) AS my_hospital_id\)\)$/
const DESK_QUAL = /^\(hospital_id = \( SELECT (public\.)?my_desk_hospital_id\(\) AS my_desk_hospital_id\)\)$/
const VIEW_QUAL = /^\(hospital_id = \( SELECT (public\.)?admin_view_hospital_id\(\) AS admin_view_hospital_id\)\)$/
const GUARD_QUAL =
  /^\(\(\( SELECT (public\.)?admin_view_hospital_id\(\) AS admin_view_hospital_id\) IS NULL\) OR \(hospital_id = \( SELECT (public\.)?admin_view_hospital_id\(\) AS admin_view_hospital_id\)\)\)$/
const GUARD_CHECK = /^\(\( SELECT (public\.)?admin_view_hospital_id\(\) AS admin_view_hospital_id\) IS NULL\)$/

// ── 심는 값(모두 지어낸 것) ─────────────────────────────────────────────
const VIEW_CODE = { kind: 'view', code: 'AA154' }
const SKIP_CODE = { kind: 'skip', code: 'PT101' }
const AT = '2026-01-02T03:04:05.000Z' // 운영자가 심는 옛 시각(지금보다 앞)
const codesOf = (n: number, prefix = 'RX') => Array.from({ length: n }, (_, at) => `${prefix}${at}`)

let db: PGlite // 지금 사슬 → 이 파일 → 이 파일
type Shape = Awaited<ReturnType<typeof shapeOf>>
type Old = Awaited<ReturnType<typeof dumpOld>>
let before: Shape
let first: Shape
let second: Shape
let preRows: Old
let firstRows: Old
let secondRows: Old
let firstOwn: Row[]
let secondOwn: Row[]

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

/** 문장 하나의 결과: 'ok <바뀐 줄 수>' 또는 'error <오류 번호>' */
async function outcome(run: () => Promise<{ affectedRows?: number }>) {
  try {
    const result = await run()
    return `ok ${result.affectedRows ?? 0}`
  } catch (error) {
    return `error ${(error as { code?: string }).code ?? '?'}`
  }
}

/** 지금 역할로 줄 하나 넣기(PostgREST 모양: json 줄을 표 모양으로 풀어 보낸 칸만) */
function send(row: Row) {
  const columns = Object.keys(row).join(', ')
  return db.query<Row>(`insert into public.${TABLE} (${columns}) select ${columns} from json_populate_record(null::public.${TABLE}, $1::json)`, [
    JSON.stringify(row),
  ])
}

/** 지금 역할로 한 종류 코드 여럿을 한 문장에 넣기 */
function sendMany(kind: string, codes: string[]) {
  return db.query<Row>(`insert into public.${TABLE} (kind, code) select $1, unnest($2::text[])`, [kind, codes])
}

/** 운영자가 줄 하나(RLS·칸 권한을 건너뛴다. 제약·트리거는 돈다) */
async function put(row: Row) {
  await operator()
  await send(row)
}

/** 사용자·병원·관리자·데스크·보기 줄(운영자). 병원 줄을 따라 표 줄이 함께 비워진다 */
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

/** 운영자가 병원마다 고른 코드 하나씩(HA·HB·HC·HR — HF는 없음) */
async function seedCodes() {
  for (const h of [HA, HB, HC, HR]) await put({ hospital_id: h, ...VIEW_CODE })
}

/** 지금 역할로 그 표의 줄이 어느 병원 것인지(병원 글자, 줄마다) */
async function labels() {
  return (await rows(`select hospital_id from public.${TABLE}`)).map((r) => LABEL[String(r.hospital_id)] ?? '?').sort()
}

/** 운영자 눈으로 본 stats_stay_codes 줄(병원 · 넣은 차례 · 코드) */
async function dumpOwn() {
  await operator()
  return rows(`select hospital_id, kind, code, created_at from public.${TABLE} order by hospital_id, created_at, code`)
}

/** 운영자 눈으로 본 한 병원 한 종류 줄 수 */
async function countOf(hospital: string, kind: string) {
  await operator()
  const [row] = await rows(`select count(*)::int as n from public.${TABLE} where hospital_id = $1 and kind = $2`, [hospital, kind])
  return Number(row.n)
}

/** 이 파일 전에도 있던 줄(운영자) — 이미 있던 줄이 그대로인지 */
async function dumpOld() {
  await operator()
  return {
    hospitals: await rows(`select id, owner_id, status from public.hospitals order by 1`),
    admins: await rows(`select user_id from public.admins order by 1`),
    members: await rows(`select hospital_id, email from public.hospital_members order by 1, 2`),
    views: await rows(`select id, user_id, hospital_id, ended_at from public.admin_views order by 1`),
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
      `select conrelid::regclass::text as tbl, conname, contype, pg_get_constraintdef(oid) as def from pg_constraint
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
const squash = (value: unknown) => String(value ?? '').replace(/\s+/g, ' ')
const fnOf = (shape: Shape, fn: string) => shape.functions.find((f) => bare(f.fn) === fn)
// 실행 권한 목록(proacl)에서 그 역할('' = PUBLIC)이 실행(X)할 수 있나
const runsAs = (acl: unknown, role: string) => ((acl as string[] | null) ?? []).some((item) => item.startsWith(`${role}=`) && /=[^/]*X/.test(item))

/** 이 파일이 더한 것(표 stats_stay_codes와 그 칸·제약·권한·색인·정책·트리거, 트리거 함수)을 뺀 모양. C1 함수는 그대로 견준다 */
function withoutThis(shape: Shape): Shape {
  return {
    columns: shape.columns.filter((c) => c.table_name !== TABLE),
    constraints: shape.constraints.filter((c) => bare(c.tbl) !== TABLE),
    access: shape.access.filter((a) => a.relname !== TABLE),
    indexes: shape.indexes.filter((i) => i.tablename !== TABLE),
    policies: shape.policies.filter((p) => p.tablename !== TABLE),
    triggers: shape.triggers.filter((t) => bare(t.tbl) !== TABLE),
    functions: shape.functions.filter((f) => bare(f.fn) !== CAP_FN),
  }
}

beforeAll(async () => {
  db = await PGlite.create()
  await migrate(db)
  await resetData()
  before = await shapeOf(db)
  preRows = await dumpOld()
  await db.exec(MIGRATION)
  first = await shapeOf(db)
  firstRows = await dumpOld()
  // 두 번째 실행이 지우거나 바꾸지 않는지 볼 줄. 파일이 아직 없으면 표가 없다 — 빈 목록으로 두어 그 시험만 실패하게
  await put({ hospital_id: HA, ...VIEW_CODE, created_at: AT }).catch(() => undefined)
  await put({ hospital_id: HB, ...SKIP_CODE, created_at: AT }).catch(() => undefined)
  firstOwn = await dumpOwn().catch(() => [])
  await db.exec(MIGRATION)
  second = await shapeOf(db)
  secondRows = await dumpOld()
  secondOwn = await dumpOwn().catch(() => [])
}, 300_000)

afterAll(async () => {
  await db.close()
})

// 시험마다 빈 표에서 시작한다. 운영자(superuser)는 RLS를 건너뛴다
beforeEach(async () => {
  await resetData()
}, 60_000)

describe('AC-10904.5 파일 · 사슬 · 두 번 붙여도 되는 문장', SLOW, () => {
  it('AC-10904.5: 시험 사슬은 이 파일보다 앞인 migration 모두이고, 이 파일이 있으며 줄 끝이 LF이고 머리 주석에 무엇·실행·먼저·두 번·관문·명세 번호가 있다', () => {
    for (const name of [
      '20261028000000_auth.sql',
      '20261118100000_desk_accounts.sql',
      '20261124000000_admin_view.sql',
      '20261202100000_stats_doctor_lines.sql',
      '20261204000000_stats_snapshots.sql',
    ]) {
      expect(CHAIN_NAMES, name).toContain(name)
    }
    expect(CHAIN_NAMES).not.toContain(FILE_NAME)
    expect(MIGRATION).not.toBe('')
    expect(MIGRATION).not.toContain('\r')
    const lines = MIGRATION.split('\n')
    const head = lines.slice(0, lines.findIndex((line) => !/^(--|\s*$)/.test(line))).join('\n')
    for (const word of [
      TABLE,
      CAP_NAME,
      'new-stay',
      'REQ-10904',
      '운영자가 Supabase 관리 화면 → SQL Editor에 이 파일 전체를 붙여 한 번 실행한다',
      '20261028000000_auth.sql',
      '20261118100000_desk_accounts.sql',
      '20261124000000_admin_view.sql',
      '두 번 붙여 넣어도 그대로다',
      '이 파일을 먼저 붙여 넣고 그다음 사이트에 올린다',
      '환자',
      '54000',
    ]) {
      expect(head, word).toContain(word)
    }
  })

  it('AC-10904.5: 두 번 돌려도 되는 문장만 쓴다(표는 if not exists, 함수·트리거는 or replace, 정책은 지우고 다시, 표·줄 지우기 없음)', () => {
    const count = (pattern: RegExp) => (TOP.match(pattern) ?? []).length
    expect(count(/create\s+table\s+if\s+not\s+exists\s+public\.stats_stay_codes\b/gi)).toBe(1)
    expect(TOP).not.toMatch(/create\s+table\s+(?!if\s+not\s+exists)/i)
    expect(TOP).not.toMatch(/create\s+(unique\s+)?index\b/i)
    expect(TOP).not.toMatch(/create\s+(constraint\s+)?trigger\b/i)
    expect(count(/create\s+or\s+replace\s+trigger\s+stats_stay_codes_cap\s+before\s+insert\s+on\s+public\.stats_stay_codes\b/gi)).toBe(1)
    expect(count(/create\s+or\s+replace\s+trigger\b/gi)).toBe(1)
    expect(TOP).not.toMatch(/\bdo\s+''/i)
    expect(TOP).not.toMatch(/add\s+(column|constraint)\b/i)
    expect(TOP).not.toMatch(/^\s*(drop\s+(?!policy\s+if\s+exists)|truncate|delete|update|insert)\b/im)
    expect(TOP).not.toMatch(/alter\s+default\s+privileges/i)
    // 함수는 공용 my_hospital_id()를 C1 글자 그대로, 그리고 새 트리거 함수 하나만 만든다(다른 공용 함수는 만들지도 바꾸지도 않는다)
    expect(MIGRATION).toContain(C1)
    expect(TOP).not.toMatch(/create\s+function\b/i)
    expect([...TOP.matchAll(/create\s+(?:or\s+replace\s+)?function\s+(\S+?)\(/gi)].map(([, fn]) => fn)).toEqual([
      'public.my_hospital_id',
      `public.${CAP_NAME}`,
    ])
    expect(SQL).not.toMatch(/(alter|drop)\s+function\b/i)
    for (const [, target] of TOP.matchAll(/\bon\s+function\s+(\S+?)\(/gi)) expect(['public.my_hospital_id', `public.${CAP_NAME}`]).toContain(target)
    // 정책을 만들기 전에 늘 같은 이름을 지운다
    const policies = [...TOP.matchAll(/create\s+policy\s+"([^"]+)"\s+on\s+(\S+)/gi)]
    expect(policies).toHaveLength(6)
    for (const [, name, table] of policies) expect(TOP, `${table} ${name}`).toContain(`drop policy if exists "${name}" on ${table};`)
    // 고치는 표·권한·정책은 새 표뿐
    for (const [, target] of TOP.matchAll(/^\s*alter\s+table\s+(\S+)/gim)) expect(target).toBe(`public.${TABLE}`)
    for (const [, target] of TOP.matchAll(/^\s*(?:revoke|grant)\s+[^;]*?\s+on\s+table\s+(\S+)/gim)) expect(target).toBe(`public.${TABLE}`)
    expect(TOP).not.toMatch(/\bon\s+sequence\b/i)
    for (const [, , table] of policies) expect(table).toBe(`public.${TABLE}`)
  })

  it('AC-10904.2: RLS를 켜고, 기본 권한을 public·anon·authenticated 모두에서 먼저 거둔 뒤 필요한 것만 주며, 트리거 함수 권한은 거두기만 한다', () => {
    expect(TOP).toMatch(/alter\s+table\s+public\.stats_stay_codes\s+enable\s+row\s+level\s+security\s*;/i)
    const revoke = TOP.search(/revoke\s+all\s+on\s+table\s+public\.stats_stay_codes\s+from\s+public\s*,\s*anon\s*,\s*authenticated\s*;/i)
    expect(revoke).toBeGreaterThan(-1)
    const grants = [...TOP.matchAll(/\bgrant\s+[^;]*\bon\s+table\s+public\.stats_stay_codes\b[^;]*;/gi)]
    expect(grants).toHaveLength(2)
    for (const grant of grants) expect(grant.index).toBeGreaterThan(revoke)
    expect(TOP).toMatch(/revoke\s+all\s+on\s+function\s+public\.stats_stay_codes_cap\(\)\s+from\s+public\s*,\s*anon\s*,\s*authenticated\s*;/i)
    expect(TOP).not.toMatch(/grant\s+[^;]*\bon\s+function\s+public\.stats_stay_codes_cap\b/i)
  })
})

describe('AC-10904.1 표 모양 · 기본값 · 한 코드 한쪽', SLOW, () => {
  it('AC-10904.1: 칸은 hospital_id(기본 내 병원)·kind·code·created_at(기본 지금)뿐이다(환자 칸 없음)', () => {
    expect(
      first.columns
        .filter((c) => c.table_name === TABLE)
        .map((c) => [c.column_name, c.data_type, c.udt_name, c.is_nullable, c.column_default, c.is_identity]),
    ).toEqual([
      ['hospital_id', 'uuid', 'uuid', 'NO', MY_HOSPITAL, 'NO'],
      ['kind', 'text', 'text', 'NO', null, 'NO'],
      ['code', 'text', 'text', 'NO', null, 'NO'],
      ['created_at', 'timestamp with time zone', 'timestamptz', 'NO', 'now()', 'NO'],
    ])
  })

  it('AC-10904.1: 제약은 기본 키(hospital_id, code)·병원 바깥 키(지우면 같이)·kind·code 검사뿐이고, 색인은 기본 키 하나다', () => {
    // PG18은 not null도 pg_constraint에 따로 적는다 → 기본 키·바깥 키·검사만 본다
    const defs = first.constraints.filter((c) => bare(c.tbl) === TABLE && c.contype !== 'n').map((c) => squash(c.def))
    expect(defs).toHaveLength(4)
    expect(defs).toEqual(
      expect.arrayContaining([
        'PRIMARY KEY (hospital_id, code)',
        expect.stringMatching(/^FOREIGN KEY \(hospital_id\) REFERENCES (public\.)?hospitals\(id\) ON DELETE CASCADE$/),
        expect.stringMatching(/^CHECK \(\(kind = ANY \(ARRAY\['view'::text, 'skip'::text\]\)\)\)$/),
        expect.stringMatching(/char_length\(code\).*40.*cntrl/),
      ]),
    )
    expect(first.indexes.filter((i) => i.tablename === TABLE).map((i) => i.indexdef)).toEqual([
      expect.stringMatching(/^CREATE UNIQUE INDEX \S+ ON public\.stats_stay_codes USING btree \(hospital_id, code\)$/),
    ])
  })

  it('AC-10904.1: 승인된 원장이 kind·code만 보내 넣으면 hospital_id = 내 병원 · created_at은 DB가 정한다', async () => {
    await become(A)
    expect(await outcome(() => send(VIEW_CODE))).toBe('ok 1')
    const [row] = await rows(`select hospital_id, kind, code, created_at > now() - interval '1 minute' as fresh from public.${TABLE}`)
    expect(row).toEqual({ hospital_id: HA, ...VIEW_CODE, fresh: true })
  })

  it('AC-10904.1: 한 코드는 한쪽에만 있다 — 같은 병원에 같은 코드를 다른 쪽·같은 쪽으로 또 넣으면 23505, 다른 병원은 같은 코드를 넣는다', async () => {
    await become(A)
    expect(await outcome(() => send(VIEW_CODE))).toBe('ok 1')
    expect(await outcome(() => send({ kind: 'skip', code: VIEW_CODE.code }))).toBe('error 23505')
    expect(await outcome(() => send(VIEW_CODE))).toBe('error 23505')
    await become(B)
    expect(await outcome(() => send({ kind: 'skip', code: VIEW_CODE.code }))).toBe('ok 1')
    expect((await dumpOwn()).map(({ hospital_id, kind, code }) => [LABEL[String(hospital_id)], kind, code])).toEqual([
      ['A', 'view', 'AA154'],
      ['B', 'skip', 'AA154'],
    ])
  })

  it('AC-10904.1: 다른 쪽으로 옮기기는 지우고 다시 넣는다(다시 넣은 줄은 새 시각)', async () => {
    await put({ hospital_id: HA, ...VIEW_CODE, created_at: AT })
    await become(A)
    expect(await outcome(() => db.query(`delete from public.${TABLE} where code = $1`, [VIEW_CODE.code]))).toBe('ok 1')
    expect(await outcome(() => send({ kind: 'skip', code: VIEW_CODE.code }))).toBe('ok 1')
    const [row] = await rows(`select kind, code, created_at > $1::timestamptz as later from public.${TABLE}`, [AT])
    expect(row).toEqual({ kind: 'skip', code: VIEW_CODE.code, later: true })
  })

  it('AC-10904.1: 병원 줄을 지우면 그 병원 고른 코드도 지워진다(다른 병원 줄은 그대로)', async () => {
    await put({ hospital_id: HF, ...VIEW_CODE })
    await put({ hospital_id: HB, ...SKIP_CODE })
    await operator()
    await db.query(`delete from public.hospitals where id = $1`, [HF])
    expect((await dumpOwn()).map((r) => r.hospital_id)).toEqual([HB])
  })
})

describe('AC-10904.1 칸 제약(종류 view·skip · 코드 1~40자 · 제어 문자 없음)', SLOW, () => {
  it.each([
    ['볼 코드 1자', { kind: 'view', code: 'A' }],
    ['뺄 코드 40자', { kind: 'skip', code: 'X'.repeat(40) }],
    ['코드 40글자(한글)', { kind: 'view', code: '가'.repeat(40) }],
    ['13자리 의약품 표준코드', { kind: 'skip', code: ['880612', '1012345'].join('') }],
    ['빈칸이 든 코드', { kind: 'view', code: 'PT 101' }],
  ])('AC-10904.1: %s이면 들어간다', async (_what, row) => {
    await become(A)
    expect(await outcome(() => send(row))).toBe('ok 1')
    expect(await rows(`select kind, code from public.${TABLE}`)).toEqual([row])
  })

  it.each([
    ['종류가 모르는 값', { ...VIEW_CODE, kind: 'all' }],
    ['종류가 대문자', { ...VIEW_CODE, kind: 'VIEW' }],
    ['종류가 빈 글자', { ...VIEW_CODE, kind: '' }],
    ['종류가 원장님 줄 종류', { ...VIEW_CODE, kind: 'fresh' }],
    ['코드가 빈 글자', { ...VIEW_CODE, code: '' }],
    ['코드가 41자', { ...VIEW_CODE, code: 'X'.repeat(41) }],
    ['코드가 41글자(한글)', { ...VIEW_CODE, code: '가'.repeat(41) }],
    ['코드에 줄바꿈', { ...VIEW_CODE, code: 'AA\n154' }],
    ['코드에 탭', { ...VIEW_CODE, code: 'AA\t154' }],
    ['코드에 제어 문자(U+0001)', { ...VIEW_CODE, code: 'AA\u0001154' }],
    ['코드에 DEL', { ...VIEW_CODE, code: 'AA\u007f154' }],
  ])('AC-10904.1: %s이면 23514로 막힌다', async (_what, row) => {
    await become(A)
    expect(await outcome(() => send(row))).toBe('error 23514')
    expect(await dumpOwn()).toEqual([])
  })

  it.each(['kind', 'code'])('AC-10904.1: %s 칸을 비우면(SQL NULL) not null로 막힌다(23502)', async (column) => {
    await become(A)
    expect(await outcome(() => send({ ...VIEW_CODE, [column]: null }))).toBe('error 23502')
    expect(await dumpOwn()).toEqual([])
  })
})

describe('AC-10904.1 한 병원 한 종류 30개(54000) · 트리거 함수', SLOW, () => {
  it('AC-10904.1: 트리거는 30개 한도 하나뿐이다(before insert · 줄마다 · stats_stay_codes_cap)', () => {
    const defs = first.triggers.filter((t) => bare(t.tbl) === TABLE).map((t) => [t.tgname, squash(t.def)])
    expect(defs).toEqual([
      [CAP_NAME, expect.stringMatching(/BEFORE INSERT ON public\.stats_stay_codes FOR EACH ROW EXECUTE FUNCTION (public\.)?stats_stay_codes_cap\(\)$/)],
    ])
  })

  it('AC-10904.1: stats_stay_codes_cap은 부른 사람 권한·plpgsql·search_path 비움 트리거 함수이고 아무에게도 실행 권한이 없다', () => {
    const f = fnOf(first, CAP_FN)
    expect(f).toMatchObject({ lang: 'plpgsql', result: 'trigger', definer: false, config: ['search_path=""'] })
    for (const role of ['anon', 'authenticated', '']) expect(runsAs(f?.acl, role), role || 'PUBLIC').toBe(false)
    expect(squash(f?.def)).toContain('54000')
  })

  it.each([
    ['원장', () => become(A)],
    ['anon', () => becomeAnon()],
  ])('AC-10904.1: %s는 stats_stay_codes_cap을 바로 부를 수 없다(42501)', async (_who, act) => {
    await act()
    expect(await outcome(() => db.query(`select public.${CAP_FN}`))).toBe('error 42501')
  })

  it('AC-10904.1: 한 종류에 30개면 그 종류 넣기는 54000이고, 다른 종류·다른 병원은 넣으며, 하나를 지우면 다시 넣는다', async () => {
    await become(A)
    expect(await outcome(() => sendMany('view', codesOf(LIMIT - 1)))).toBe(`ok ${LIMIT - 1}`)
    expect(await outcome(() => send({ kind: 'view', code: 'LAST' }))).toBe('ok 1')
    expect(await countOf(HA, 'view')).toBe(LIMIT)

    await become(A)
    expect(await outcome(() => send({ kind: 'view', code: 'MORE' }))).toBe('error 54000')
    expect(await countOf(HA, 'view')).toBe(LIMIT)
    // 뺄 코드는 따로 30개까지
    await become(A)
    expect(await outcome(() => sendMany('skip', codesOf(LIMIT, 'PT')))).toBe(`ok ${LIMIT}`)
    expect(await outcome(() => send({ kind: 'skip', code: 'PTMORE' }))).toBe('error 54000')
    expect(await countOf(HA, 'skip')).toBe(LIMIT)

    await become(B)
    expect(await outcome(() => send({ kind: 'view', code: 'MORE' }))).toBe('ok 1')

    await become(A)
    expect(await outcome(() => db.query(`delete from public.${TABLE} where code = 'RX0'`))).toBe('ok 1')
    expect(await outcome(() => send({ kind: 'view', code: 'MORE' }))).toBe('ok 1')
    expect(await countOf(HA, 'view')).toBe(LIMIT)
    expect(await countOf(HB, 'view')).toBe(1)
  })

  it('AC-10904.1: 한 문장에 31개를 넣어도 54000이고 한 줄도 남지 않는다', async () => {
    await become(A)
    expect(await outcome(() => sendMany('view', codesOf(LIMIT + 1)))).toBe('error 54000')
    expect(await countOf(HA, 'view')).toBe(0)
  })

  it('AC-10904.1: 운영자가 넣어도 31번째는 54000이다(트리거는 RLS와 상관없이 돈다)', async () => {
    for (const code of codesOf(LIMIT)) await put({ hospital_id: HF, kind: 'skip', code })
    await operator()
    expect(await outcome(() => send({ hospital_id: HF, kind: 'skip', code: 'MORE' }))).toBe('error 54000')
    expect(await countOf(HF, 'skip')).toBe(LIMIT)
  })
})

describe('AC-10904.2 권한(RLS · 표 · 칸)', SLOW, () => {
  it('AC-10904.2: RLS가 켜져 있고 anon·PUBLIC 표 권한이 없으며 authenticated는 표 읽기·지우기만 있다(고치기·비우기 없음)', async () => {
    const access = first.access.find((t) => t.relname === TABLE)
    expect(access?.relrowsecurity).toBe(true)
    const acl = (access?.acl as string[] | null) ?? []
    expect(acl.filter((item) => item.startsWith('anon=') || item.startsWith('='))).toEqual([])
    await operator()
    const granted = await rows(
      `select grantee, privilege_type from information_schema.role_table_grants
       where table_schema = 'public' and table_name = $1 and grantee in ('PUBLIC', 'anon', 'authenticated')
       order by grantee, privilege_type`,
      [TABLE],
    )
    expect(granted).toEqual([
      { grantee: 'authenticated', privilege_type: 'DELETE' },
      { grantee: 'authenticated', privilege_type: 'SELECT' },
    ])
    for (const [privilege, auth] of [
      ['DELETE', true],
      ['UPDATE', false],
      ['TRUNCATE', false],
      ['TRIGGER', false],
      ['REFERENCES', false],
    ] as const) {
      const [found] = await rows(`select has_table_privilege('anon', $1, $2) as anon, has_table_privilege('authenticated', $1, $2) as auth`, [
        `public.${TABLE}`,
        privilege,
      ])
      expect(found, privilege).toEqual({ anon: false, auth })
    }
  })

  it('AC-10904.2: 칸 권한 — authenticated는 모든 칸 읽기와 kind·code 두 칸 넣기만, 고치기는 아무 칸도 없고 anon은 아무것도 없다', async () => {
    await operator()
    for (const column of COLUMNS) {
      const [privilege] = await rows(
        `select has_column_privilege('anon', $1, $2, 'SELECT') as anon_read,
                has_column_privilege('anon', $1, $2, 'INSERT') as anon_insert,
                has_column_privilege('anon', $1, $2, 'UPDATE') as anon_update,
                has_column_privilege('authenticated', $1, $2, 'SELECT') as can_read,
                has_column_privilege('authenticated', $1, $2, 'INSERT') as can_insert,
                has_column_privilege('authenticated', $1, $2, 'UPDATE') as can_update`,
        [`public.${TABLE}`, column],
      )
      expect(privilege, column).toEqual({
        anon_read: false,
        anon_insert: false,
        anon_update: false,
        can_read: true,
        can_insert: WRITE_COLUMNS.includes(column),
        can_update: false,
      })
    }
  })

  it("AC-10904.2: 정책은 내 병원 읽기·넣기·지우기 셋, '데스크 고른 코드 읽기', '관리자 보는 의원 읽기', restrictive '보는 중에는 그 의원만 · 쓰기 없음'뿐이다(고치기 정책 없음)", () => {
    const mine = first.policies.filter((p) => p.schemaname === 'public' && p.tablename === TABLE)
    expect(mine.map((p) => p.policyname).sort()).toEqual([...OWN_POLICIES, DESK_POLICY, VIEW_POLICY, GUARD_POLICY].sort())
    expect(mine.some((p) => p.cmd === 'UPDATE')).toBe(false)
    const byName = (name: string) => mine.find((p) => p.policyname === name)
    expect(byName(OWN_POLICIES[0])).toMatchObject({ cmd: 'SELECT', permissive: 'PERMISSIVE', roles: ['authenticated'], with_check: null })
    expect(squash(byName(OWN_POLICIES[0])?.qual)).toMatch(MINE_QUAL)
    expect(byName(OWN_POLICIES[1])).toMatchObject({ cmd: 'INSERT', permissive: 'PERMISSIVE', roles: ['authenticated'], qual: null })
    expect(squash(byName(OWN_POLICIES[1])?.with_check)).toMatch(MINE_QUAL)
    expect(byName(OWN_POLICIES[2])).toMatchObject({ cmd: 'DELETE', permissive: 'PERMISSIVE', roles: ['authenticated'], with_check: null })
    expect(squash(byName(OWN_POLICIES[2])?.qual)).toMatch(MINE_QUAL)
    expect(byName(DESK_POLICY)).toMatchObject({ cmd: 'SELECT', permissive: 'PERMISSIVE', roles: ['authenticated'], with_check: null })
    expect(squash(byName(DESK_POLICY)?.qual)).toMatch(DESK_QUAL)
    expect(byName(VIEW_POLICY)).toMatchObject({ cmd: 'SELECT', permissive: 'PERMISSIVE', roles: ['authenticated'], with_check: null })
    expect(squash(byName(VIEW_POLICY)?.qual)).toMatch(VIEW_QUAL)
    expect(byName(GUARD_POLICY)).toMatchObject({ cmd: 'ALL', permissive: 'RESTRICTIVE', roles: ['authenticated'] })
    expect(squash(byName(GUARD_POLICY)?.qual)).toMatch(GUARD_QUAL)
    expect(squash(byName(GUARD_POLICY)?.with_check)).toMatch(GUARD_CHECK)
  })
})

describe('AC-10904.3 원장 · 데스크 · 승인 대기·거절·병원 없음 · anon', SLOW, () => {
  it.each([
    ['hospital_id', { ...VIEW_CODE, hospital_id: HA }],
    ['created_at', { ...VIEW_CODE, created_at: AT }],
  ])('AC-10904.3: %s 칸을 보내 넣으면 칸 권한 없음(42501)이다', async (_column, row) => {
    await become(A)
    expect(await outcome(() => send(row))).toBe('error 42501')
    expect(await dumpOwn()).toEqual([])
  })

  it.each(COLUMNS)('AC-10904.3: %s 칸 고치기(update)는 원장에게도 권한 없음(42501)이다', async (column) => {
    await seedCodes()
    const beforeRows = await dumpOwn()
    await become(A)
    expect(await outcome(() => db.query(`update public.${TABLE} set ${column} = ${column}`))).toBe('error 42501')
    expect(await dumpOwn()).toEqual(beforeRows)
  })

  it('AC-10904.3: 원장은 자기 병원 줄을 코드로 지운다(다른 줄·다른 병원 같은 코드는 그대로)', async () => {
    await seedCodes()
    await put({ hospital_id: HA, ...SKIP_CODE })
    await become(A)
    expect(await outcome(() => db.query(`delete from public.${TABLE} where code = $1`, [VIEW_CODE.code]))).toBe('ok 1')
    expect((await dumpOwn()).map(({ hospital_id, code }) => `${LABEL[String(hospital_id)]} ${code}`).sort()).toEqual([
      'A PT101',
      'B AA154',
      'C AA154',
      'R AA154',
    ])
  })

  it('AC-10904.3: 원장은 자기 병원 줄만, 데스크는 데스크 병원 줄만 읽고, 승인 대기·거절·대기 병원 데스크·병원 없음은 한 줄도 못 본다', async () => {
    await seedCodes()
    const seen: Record<string, string[]> = {}
    for (const [name, user] of [
      ['A', A],
      ['B', B],
      ['F', F],
      ['K', K],
      ['J', J],
      ['X', X],
      ['C', C],
      ['R', R],
      ['E', E],
    ] as const) {
      await become(user)
      seen[name] = await labels()
    }
    expect(seen).toEqual({ A: ['A'], B: ['B'], F: [], K: ['A'], J: [], X: ['B'], C: [], R: [], E: [] })
  })

  it('AC-10904.3: 다른 병원 원장은 남의 병원 줄을 지우지 못한다(0줄)', async () => {
    await seedCodes()
    const beforeRows = await dumpOwn()
    await become(F)
    expect(await outcome(() => db.query(`delete from public.${TABLE} where code = $1`, [VIEW_CODE.code]))).toBe('ok 0')
    expect(await outcome(() => db.query(`delete from public.${TABLE}`))).toBe('ok 0')
    expect(await dumpOwn()).toEqual(beforeRows)
  })

  it.each([
    ['데스크', K],
    ['대기 병원 데스크 메일', J],
    ['승인 대기 원장', C],
    ['거절된 원장', R],
    ['병원 없는 사용자', E],
  ])('AC-10904.3: %s은 넣기가 막히고(42501) 지우기는 0줄이다', async (_who, user) => {
    await seedCodes()
    const beforeRows = await dumpOwn()
    await become(user)
    expect(await outcome(() => send(SKIP_CODE))).toBe('error 42501')
    expect(await outcome(() => db.query(`delete from public.${TABLE}`))).toBe('ok 0')
    expect(await dumpOwn()).toEqual(beforeRows)
  })

  it('AC-10904.3: 로그인 안 한 사람(anon)은 읽기·넣기·고치기·지우기 모두 권한 없음(42501)이다', async () => {
    await seedCodes()
    const beforeRows = await dumpOwn()
    await becomeAnon()
    expect(await outcome(() => db.query(`select * from public.${TABLE}`))).toBe('error 42501')
    expect(await outcome(() => send(VIEW_CODE))).toBe('error 42501')
    expect(await outcome(() => db.query(`update public.${TABLE} set code = 'XX'`))).toBe('error 42501')
    expect(await outcome(() => db.query(`delete from public.${TABLE}`))).toBe('error 42501')
    expect(await dumpOwn()).toEqual(beforeRows)
  })
})

describe('AC-10904.3 관리자가 다른 의원을 보는 중(보기 ○ · 쓰기 없음)', SLOW, () => {
  it('AC-10904.3: 보는 중이면 보는 의원 줄만 보이고(내 줄은 숨김), 보는 중이 아니면 자기 줄만 보인다', async () => {
    await seedCodes()
    await become(A, VIEWING)
    expect(await labels()).toEqual(['B'])
    await become(A)
    expect(await labels()).toEqual(['A'])
    // 데스크이면서 관리자인 X가 HA를 보는 중이면 HA 줄만(데스크 병원 HB 줄은 숨김)
    await become(X, viewHeader(VIEW_KEY_X))
    expect(await labels()).toEqual(['A'])
    // 남의 열쇠를 머리에 실어도 보는 중이 아니다(B·E는 관리자가 아님)
    await become(B, VIEWING)
    expect(await labels()).toEqual(['B'])
    await become(E, VIEWING)
    expect(await labels()).toEqual([])
  })

  it('AC-10904.3: 보는 중에는 넣기가 막히고(42501) 지우기는 보는 의원 줄도 내 줄도 0줄이다(줄 그대로)', async () => {
    await seedCodes()
    const beforeRows = await dumpOwn()
    await become(A, VIEWING)
    expect(await outcome(() => send(SKIP_CODE))).toBe('error 42501')
    expect(await outcome(() => db.query(`delete from public.${TABLE} where code = $1`, [VIEW_CODE.code]))).toBe('ok 0')
    expect(await outcome(() => db.query(`delete from public.${TABLE}`))).toBe('ok 0')
    expect(await outcome(() => db.query(`update public.${TABLE} set code = 'XX'`))).toBe('error 42501')
    expect(await dumpOwn()).toEqual(beforeRows)
    // 보기를 멈추면(머리 없음) 내 병원 줄을 다시 쓴다
    await become(A)
    expect(await outcome(() => send(SKIP_CODE))).toBe('ok 1')
    expect(await outcome(() => db.query(`delete from public.${TABLE} where code = $1`, [VIEW_CODE.code]))).toBe('ok 1')
  })

  it('AC-10904.3: 내 병원 한 종류가 30개여도 보는 중 넣기는 한도(54000)가 아니라 권한 없음(42501)이다', async () => {
    for (const code of codesOf(LIMIT)) await put({ hospital_id: HA, kind: 'view', code })
    await become(A, VIEWING)
    expect(await outcome(() => send({ kind: 'view', code: 'MORE' }))).toBe('error 42501')
    expect(await countOf(HA, 'view')).toBe(LIMIT)
  })

  it('AC-10904.3: 끝난 보기 열쇠·12시간 지난 열쇠로는 보는 중이 아니다(자기 줄만)', async () => {
    await seedCodes()
    await operator()
    await db.query(`update public.admin_views set ended_at = now() where id = $1`, [VIEW_KEY])
    await become(A, VIEWING)
    expect(await labels()).toEqual(['A'])
    await operator()
    await db.query(`update public.admin_views set ended_at = null, started_at = now() - interval '13 hours' where id = $1`, [VIEW_KEY])
    await become(A, VIEWING)
    expect(await labels()).toEqual(['A'])
  })
})

describe('AC-10904.5 두 번 돌려도 같음 · 이 표 밖은 안 바뀜', SLOW, () => {
  it('AC-10904.5: 두 번째 실행이 오류 없이 끝나고, 표·칸·제약·정책·권한·트리거·함수 모양과 줄이 첫 실행 뒤와 같다(이미 있던 줄·시각 그대로)', () => {
    expect(second).toEqual(first)
    expect(secondRows).toEqual(firstRows)
    expect(firstOwn).toHaveLength(2)
    expect(firstOwn.map(({ hospital_id, kind, code }) => ({ hospital_id, kind, code }))).toEqual([
      { hospital_id: HA, ...VIEW_CODE },
      { hospital_id: HB, ...SKIP_CODE },
    ])
    for (const row of firstOwn) expect(new Date(String(row.created_at)).toISOString()).toBe(AT)
    expect(secondOwn).toEqual(firstOwn)
  })

  it('AC-10904.5: 이 파일 전에 있던 줄(병원·관리자·데스크·보기 줄)은 그대로다', () => {
    expect(firstRows).toEqual(preRows)
  })

  it('AC-10904.5: 새 표 stats_stay_codes·트리거 함수 밖의 표·칸·제약·색인·트리거·정책·권한·함수는 하나도 바뀌지 않는다(C1 다시 만들기도 글자·권한 그대로)', () => {
    expect(withoutThis(first)).toEqual(withoutThis(before))
    expect(withoutThis(second)).toEqual(withoutThis(before))
    // 새 표와 트리거 함수는 정말 생겼다(빈 파일로 이 시험만 통과하지 않게)
    expect(first.access.map((a) => a.relname)).toContain(TABLE)
    expect(before.access.map((a) => a.relname)).not.toContain(TABLE)
    expect(fnOf(first, CAP_FN)).toBeDefined()
    expect(fnOf(before, CAP_FN)).toBeUndefined()
  })
})
