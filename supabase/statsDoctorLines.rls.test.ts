import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

// 통계 '원장님별 진료' 만든 줄 DB: 표 stats_doctor_lines(병원이 처방 코드로 만든 신환 재방문 줄 fresh · 총투여량 줄 dose) (room-rx REQ-9904, design.md '저장').
// revisitSettings.rls.test.ts와 같은 방법: 진짜 Postgres(PGlite, WASM)에서 운영자가 SQL Editor에 붙일 migration 파일을
// **지금 모든 migration**(파일 이름 차례) → 이 파일 → 이 파일 그대로 돌린다. 실제 Supabase에는 붙지 않는다.
// Supabase가 미리 갖춘 것(역할·auth·storage)만 흉내 내고, 요청 머리(PostgREST의 request.headers)는 set_config로 흉내 낸다.
// 병원·사람·메일·줄 이름·처방 코드는 모두 지어낸 것이다(환자 자료는 없다)
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const read = (rel: string) => readFileSync(fileOf(rel), 'utf-8')
const FILE_NAME = '20261202100000_stats_doctor_lines.sql'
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
const B = '00000000-0000-4000-8000-0000000000b1' // 승인된 다른 병원 HB 원장(관리자가 보는 의원), 관리자 아님
const F = '00000000-0000-4000-8000-0000000000f1' // 승인된 병원 HF 원장, 관리자 아님
const C = '00000000-0000-4000-8000-0000000000c1' // 승인 대기 병원 HC 원장
const R = '00000000-0000-4000-8000-0000000000e1' // 거절된 병원 HR 원장
const K = '00000000-0000-4000-8000-0000000000d9' // HA의 데스크(병원 줄 없음)
const E = '00000000-0000-4000-8000-0000000000e9' // 병원 줄도 데스크 줄도 없음
const USERS = [A, B, F, C, R, K, E]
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
  [E]: 'e-user@fake.test',
}
const LABEL: Record<string, string> = { [HA]: 'A', [HB]: 'B', [HF]: 'F', [HC]: 'C', [HR]: 'R' }
const VIEW_KEY = '30000000-0000-4000-8000-000000000001' // A가 HB를 보는 보기 줄(운영자가 심음)
const VIEWING = JSON.stringify({ 'x-ssk-view': VIEW_KEY })

type Row = Record<string, unknown>
const SLOW = { timeout: 120_000 }

// ── 이 파일이 더하는 것(design.md '저장') ─────────────────────────────────
const TABLE = 'stats_doctor_lines'
const SEQUENCE_NAME = 'stats_doctor_lines_line_order_seq'
const SEQUENCE = `public.${SEQUENCE_NAME}`
const OWN_POLICIES = ['내 병원 만든 줄 읽기', '내 병원 만든 줄 넣기', '내 병원 만든 줄 지우기']
const VIEW_POLICY = '관리자 보는 의원 읽기'
const GUARD_POLICY = '보는 중에는 그 의원만 · 쓰기 없음'
const COLUMNS = ['hospital_id', 'id', 'kind', 'name', 'codes', 'line_order', 'created_at']
const WRITE_COLUMNS = ['kind', 'name', 'codes']
const MY_HOSPITAL = expect.stringMatching(/^(public\.)?my_hospital_id\(\)$/)
// 여러 브랜치가 같이 쓰는 함수(cross-branch C1). 20261103000000_rx_picks.sql과 글자가 같아야 한다
const C1 = [
  "create or replace function public.my_hospital_id() returns uuid language sql stable security definer set search_path = ''",
  "  as $$ select h.id from public.hospitals h where h.owner_id = (select auth.uid()) and h.status = 'approved' $$;",
  'revoke execute on function public.my_hospital_id() from public, anon;',
  'grant execute on function public.my_hospital_id() to authenticated;',
].join('\n')

// 정책 글자(빈칸을 하나로 줄여 견줌, adminView.rls.test.ts와 같다)
const MINE_QUAL = /^\(hospital_id = \( SELECT (public\.)?my_hospital_id\(\) AS my_hospital_id\)\)$/
const VIEW_QUAL = /^\(hospital_id = \( SELECT (public\.)?admin_view_hospital_id\(\) AS admin_view_hospital_id\)\)$/
const GUARD_QUAL =
  /^\(\(\( SELECT (public\.)?admin_view_hospital_id\(\) AS admin_view_hospital_id\) IS NULL\) OR \(hospital_id = \( SELECT (public\.)?admin_view_hospital_id\(\) AS admin_view_hospital_id\)\)\)$/
const GUARD_CHECK = /^\(\( SELECT (public\.)?admin_view_hospital_id\(\) AS admin_view_hospital_id\) IS NULL\)$/

// ── 심는 값(모두 지어낸 것) ─────────────────────────────────────────────
const LINE = { kind: 'fresh', name: '주사', codes: ['AA154', 'BB200'] }
const DOSE = { kind: 'dose', name: 'BB200', codes: ['BB200'] }
const AT = '2026-11-20T01:00:00.000Z'
const SOME_ID = '20000000-0000-4000-8000-000000000001'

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

/** 운영자가 줄 하나(RLS·칸 권한을 건너뛴다) */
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
  await db.query('insert into public.admins (user_id) values ($1)', [A])
  await db.query(`insert into public.hospital_members (hospital_id, email) values ($1, 'desk-a@fake.test')`, [HA])
  await db.query(`insert into public.admin_views (id, user_id, hospital_id) values ($1, $2, $3)`, [VIEW_KEY, A, HB])
}

/** 운영자가 병원마다 만든 줄 하나씩(HA·HB·HC·HR — HF는 없음) */
async function seedLines() {
  for (const h of [HA, HB, HC, HR]) await put({ hospital_id: h, ...LINE })
}

/** 지금 역할로 그 표의 줄이 어느 병원 것인지(병원 글자, 줄마다) */
async function labels() {
  return (await rows(`select hospital_id from public.${TABLE}`)).map((r) => LABEL[String(r.hospital_id)] ?? '?').sort()
}

/** 운영자 눈으로 본 stats_doctor_lines 줄(만든 차례) */
async function dumpOwn() {
  await operator()
  return rows(`select hospital_id, id, kind, name, codes, line_order, created_at from public.${TABLE} order by line_order`)
}

/** 운영자 눈으로 본 한 병원의 줄 id(만든 차례) */
async function idsOf(hospital: string) {
  await operator()
  return (await rows(`select id from public.${TABLE} where hospital_id = $1 order by line_order`, [hospital])).map((r) => String(r.id))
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
const squash = (value: unknown) => String(value ?? '').replace(/\s+/g, ' ')

/** 이 파일이 더한 것(표 stats_doctor_lines와 그 칸·제약·권한·순서표·색인·정책)을 뺀 모양. 함수(C1 다시 만들기)는 그대로 견준다 */
function withoutThis(shape: Shape): Shape {
  return {
    columns: shape.columns.filter((c) => c.table_name !== TABLE),
    constraints: shape.constraints.filter((c) => bare(c.tbl) !== TABLE),
    access: shape.access.filter((a) => a.relname !== TABLE && a.relname !== SEQUENCE_NAME),
    indexes: shape.indexes.filter((i) => i.tablename !== TABLE),
    policies: shape.policies.filter((p) => p.tablename !== TABLE),
    triggers: shape.triggers.filter((t) => bare(t.tbl) !== TABLE),
    functions: shape.functions,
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
  await put({ hospital_id: HA, ...LINE }).catch(() => undefined)
  await put({ hospital_id: HB, ...DOSE }).catch(() => undefined)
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

describe('AC-9904.1 파일 · 사슬 · 두 번 붙여도 되는 문장', SLOW, () => {
  it('AC-9904.1: 시험 사슬은 이 파일보다 앞인 migration 모두이고, 이 파일이 있으며 줄 끝이 LF이고 머리 주석에 무엇·실행·먼저·두 번·관문·명세 번호가 있다', () => {
    for (const name of [
      '20261028000000_auth.sql',
      '20261103000000_rx_picks.sql',
      '20261124000000_admin_view.sql',
      '20261201100000_revisit_settings.sql',
      '20261201200000_revisit_sync.sql',
    ]) {
      expect(CHAIN_NAMES).toContain(name)
    }
    expect(MIGRATION).not.toBe('')
    expect(MIGRATION).not.toContain('\r')
    const lines = MIGRATION.split('\n')
    const head = lines.slice(0, lines.findIndex((line) => !/^(--|\s*$)/.test(line))).join('\n')
    for (const word of [
      TABLE,
      'room-rx',
      'REQ-9904',
      '운영자가 Supabase 관리 화면 → SQL Editor에 이 파일 전체를 붙여 한 번 실행한다',
      '20261028000000_auth.sql',
      '20261124000000_admin_view.sql',
      '두 번 붙여 넣어도 그대로다',
      '이 파일을 먼저 붙여 넣고 그다음 사이트에 올린다',
    ]) {
      expect(head, word).toContain(word)
    }
  })

  it('AC-9904.1: 두 번 돌려도 되는 문장만 쓴다(표는 if not exists, 정책은 지우고 다시, 함수는 C1 글자 그대로 하나만)', () => {
    const count = (pattern: RegExp) => (TOP.match(pattern) ?? []).length
    expect(count(/create\s+table\s+if\s+not\s+exists\s+public\.stats_doctor_lines\b/gi)).toBe(1)
    expect(TOP).not.toMatch(/create\s+table\s+(?!if\s+not\s+exists)/i)
    expect(TOP).not.toMatch(/create\s+(unique\s+)?index\b/i)
    expect(TOP).not.toMatch(/create\s+trigger\b/i)
    expect(TOP).not.toMatch(/\bdo\s+''/i)
    expect(TOP).not.toMatch(/add\s+(column|constraint)\b/i)
    expect(TOP).not.toMatch(/^\s*(drop\s+(?!policy\s+if\s+exists)|truncate|delete|update|insert)\b/im)
    expect(TOP).not.toMatch(/alter\s+default\s+privileges/i)
    // 함수는 공용 my_hospital_id() 하나를 C1 글자 그대로만 다시 만든다(다른 공용 함수는 만들지도 바꾸지도 않는다)
    expect(MIGRATION).toContain(C1)
    expect([...TOP.matchAll(/create\s+(?:or\s+replace\s+)?function\s+(\S+?)\(/gi)].map(([, fn]) => fn)).toEqual(['public.my_hospital_id'])
    expect(SQL).not.toMatch(/(alter|drop)\s+function\b/i)
    for (const [, target] of TOP.matchAll(/\bon\s+function\s+(\S+?)\(/gi)) expect(target).toBe('public.my_hospital_id')
    // 정책을 만들기 전에 늘 같은 이름을 지운다
    const policies = [...TOP.matchAll(/create\s+policy\s+"([^"]+)"\s+on\s+(\S+)/gi)]
    expect(policies).toHaveLength(5)
    for (const [, name, table] of policies) expect(TOP, `${table} ${name}`).toContain(`drop policy if exists "${name}" on ${table}`)
    // 고치는 표·권한·정책은 새 표와 그 순서표뿐
    for (const [, target] of TOP.matchAll(/^\s*alter\s+table\s+(\S+)/gim)) expect(target).toBe('public.stats_doctor_lines')
    for (const [, target] of TOP.matchAll(/^\s*(?:revoke|grant)\s+[^;]*?\s+on\s+table\s+(\S+)/gim)) expect(target).toBe('public.stats_doctor_lines')
    for (const [, target] of TOP.matchAll(/^\s*(?:revoke|grant)\s+[^;]*?\s+on\s+sequence\s+(\S+)/gim)) expect(target).toBe(SEQUENCE)
    for (const [, , table] of policies) expect(table).toBe('public.stats_doctor_lines')
  })

  it('AC-9904.2: RLS를 켜고, 기본 권한을 public·anon·authenticated 모두에서 먼저 거둔 뒤 필요한 것만 주며, 순서표 권한도 거둔다', () => {
    expect(TOP).toMatch(/alter\s+table\s+public\.stats_doctor_lines\s+enable\s+row\s+level\s+security\s*;/i)
    const revoke = TOP.search(/revoke\s+all\s+on\s+table\s+public\.stats_doctor_lines\s+from\s+public\s*,\s*anon\s*,\s*authenticated\s*;/i)
    const grant = TOP.search(/\bgrant\s+[^;]*\bon\s+table\s+public\.stats_doctor_lines\b/i)
    expect(revoke).toBeGreaterThan(-1)
    expect(grant).toBeGreaterThan(revoke)
    expect(TOP).toMatch(/revoke\s+all\s+on\s+sequence\s+public\.stats_doctor_lines_line_order_seq\s+from\s+public\s*,\s*anon\s*,\s*authenticated\s*;/i)
    expect(TOP).not.toMatch(/grant\s+[^;]*\bon\s+sequence\b/i)
  })
})

describe('AC-9904.1 표 모양 · 기본값', SLOW, () => {
  it('AC-9904.1: 칸은 hospital_id(기본 내 병원)·id(uuid)·kind·name·codes(글자 배열)·line_order(identity always)·created_at(기본 지금)뿐이다(환자 칸 없음)', () => {
    expect(
      first.columns
        .filter((c) => c.table_name === TABLE)
        .map((c) => [c.column_name, c.data_type, c.udt_name, c.is_nullable, c.column_default, c.is_identity, c.identity_generation]),
    ).toEqual([
      ['hospital_id', 'uuid', 'uuid', 'NO', MY_HOSPITAL, 'NO', null],
      ['id', 'uuid', 'uuid', 'NO', 'gen_random_uuid()', 'NO', null],
      ['kind', 'text', 'text', 'NO', null, 'NO', null],
      ['name', 'text', 'text', 'NO', null, 'NO', null],
      ['codes', 'ARRAY', '_text', 'NO', null, 'NO', null],
      ['line_order', 'bigint', 'int8', 'NO', null, 'YES', 'ALWAYS'],
      ['created_at', 'timestamp with time zone', 'timestamptz', 'NO', 'now()', 'NO', null],
    ])
  })

  it('AC-9904.1: 제약은 기본 키(id)·병원 바깥 키(지우면 같이)·kind·name·codes 검사 셋이다', () => {
    // PG18은 not null도 pg_constraint에 따로 적는다 → 기본 키·바깥 키·검사만 본다
    const defs = first.constraints.filter((c) => bare(c.tbl) === TABLE && !/^NOT NULL /.test(String(c.def))).map((c) => squash(c.def))
    expect(defs).toHaveLength(5)
    expect(defs).toEqual(
      expect.arrayContaining([
        'PRIMARY KEY (id)',
        expect.stringMatching(/^FOREIGN KEY \(hospital_id\) REFERENCES (public\.)?hospitals\(id\) ON DELETE CASCADE$/),
        expect.stringMatching(/^CHECK \(\(kind = ANY \(ARRAY\['fresh'::text, 'dose'::text\]\)\)\)$/),
        expect.stringMatching(/char_length\(name\).*40/),
        expect.stringMatching(/cardinality\(codes\).*30.*3100/),
      ]),
    )
  })

  it('AC-9904.1: 승인된 원장이 kind·name·codes만 보내 넣으면 hospital_id = 내 병원 · id·line_order·created_at은 DB가 정한다', async () => {
    await become(A)
    expect(await outcome(() => send(LINE))).toBe('ok 1')
    const [row] = await rows(
      `select hospital_id, kind, name, codes, id is not null as has_id, line_order > 0 as ordered,
              created_at > now() - interval '1 minute' as fresh from public.${TABLE}`,
    )
    expect(row).toEqual({ hospital_id: HA, ...LINE, has_id: true, ordered: true, fresh: true })
  })

  it('AC-9904.1: line_order는 넣은 차례로 커진다(이름·코드 글자 차례가 아니다)', async () => {
    await become(A)
    for (const name of ['다', '가', '나']) expect(await outcome(() => send({ ...LINE, name }))).toBe('ok 1')
    const stored = await rows(`select name, line_order from public.${TABLE} order by line_order`)
    expect(stored.map((r) => r.name)).toEqual(['다', '가', '나'])
    const orders = stored.map((r) => Number(r.line_order))
    expect([...orders].sort((x, y) => x - y)).toEqual(orders)
    expect(new Set(orders).size).toBe(3)
  })

  it('AC-9904.1: 병원 줄을 지우면 그 병원 만든 줄도 지워진다(다른 병원 줄은 그대로)', async () => {
    await put({ hospital_id: HF, ...LINE })
    await put({ hospital_id: HB, ...DOSE })
    await operator()
    await db.query(`delete from public.hospitals where id = $1`, [HF])
    expect((await dumpOwn()).map((r) => r.hospital_id)).toEqual([HB])
  })
})

describe('AC-9904.1 칸 제약(종류 · 이름 1~40자 · 코드 1~30개 · 빈 글자·null·제어 문자 없음)', SLOW, () => {
  it.each([
    ['종류 fresh · 이름 1자 · 코드 1개', { kind: 'fresh', name: '주', codes: ['AA154'] }],
    ['종류 dose · 이름 40자', { kind: 'dose', name: '가'.repeat(40), codes: ['AA154'] }],
    ['코드 30개', { kind: 'fresh', name: '많은 줄', codes: Array.from({ length: 30 }, (_, i) => `RX${i}`) }],
    ['코드 30개가 모두 100자(쉼표로 이은 길이 3,029자)', { kind: 'dose', name: '긴 코드', codes: Array.from({ length: 30 }, (_, i) => `${i}`.padStart(100, 'X')) }],
    ['13자리 의약품 표준코드', { kind: 'dose', name: '약', codes: [['880612', '1012345'].join('')] }],
  ])('AC-9904.1: %s이면 들어간다', async (_what, line) => {
    await become(A)
    expect(await outcome(() => send(line))).toBe('ok 1')
    expect(await rows(`select kind, name, codes from public.${TABLE}`)).toEqual([line])
  })

  it.each([
    ['종류가 모르는 값', { ...LINE, kind: 'all' }],
    ['종류가 대문자', { ...LINE, kind: 'FRESH' }],
    ['종류가 빈 글자', { ...LINE, kind: '' }],
    ['이름이 빈 글자', { ...LINE, name: '' }],
    ['이름이 41자', { ...LINE, name: '가'.repeat(41) }],
    ['이름에 줄바꿈', { ...LINE, name: '주\n사' }],
    ['이름에 탭', { ...LINE, name: '주\t사' }],
    ['이름에 제어 문자(U+0001)', { ...LINE, name: '주\u0001사' }],
    ['이름에 DEL', { ...LINE, name: '주\u007f사' }],
    ['코드가 빈 목록', { ...LINE, codes: [] }],
    ['코드가 31개', { ...LINE, codes: Array.from({ length: 31 }, (_, i) => `RX${i}`) }],
    ['코드에 빈 글자', { ...LINE, codes: ['AA154', ''] }],
    ['코드에 null', { ...LINE, codes: ['AA154', null] }],
    ['코드에 줄바꿈', { ...LINE, codes: ['AA\n154'] }],
    ['코드에 탭', { ...LINE, codes: ['AA154', 'BB\t200'] }],
    ['코드를 쉼표로 이은 길이가 3,100자 넘음(104자 30개)', { ...LINE, codes: Array.from({ length: 30 }, (_, i) => `${i}`.padStart(104, 'X')) }],
    ['코드 하나가 3,101자', { ...LINE, codes: ['X'.repeat(3101)] }],
  ])('AC-9904.1: %s이면 23514로 막힌다', async (_what, line) => {
    await become(A)
    expect(await outcome(() => send(line))).toBe('error 23514')
    expect(await dumpOwn()).toEqual([])
  })

  it.each(['kind', 'name', 'codes'])('AC-9904.1: %s 칸을 비우면(SQL NULL) not null로 막힌다(23502)', async (column) => {
    await become(A)
    expect(await outcome(() => send({ ...LINE, [column]: null }))).toBe('error 23502')
    expect(await dumpOwn()).toEqual([])
  })
})

describe('AC-9904.2 권한(RLS · 표 · 칸 · 순서표)', SLOW, () => {
  it('AC-9904.2: RLS가 켜져 있고 anon·PUBLIC 표 권한이 없으며 authenticated는 표 읽기·지우기만 있다(고치기·비우기 없음)', async () => {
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
  })

  it('AC-9904.2: 칸 권한 — authenticated는 모든 칸 읽기와 kind·name·codes 세 칸 넣기만, 고치기는 아무 칸도 없고 anon은 아무것도 없다', async () => {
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

  it('AC-9904.2: 시험의 Supabase 흉내는 새 순서표에 기본 권한을 진짜로 준다(그래서 거둔 것이 증명된다)', async () => {
    await operator()
    await db.exec('create sequence public.mock_probe_seq')
    try {
      expect(await rows(`select has_sequence_privilege('authenticated', 'public.mock_probe_seq', 'USAGE') as ok`)).toEqual([{ ok: true }])
    } finally {
      await db.exec('drop sequence public.mock_probe_seq')
    }
  })

  it.each(['anon', 'authenticated'])('AC-9904.2: 순서표 권한은 %s에게 없고, 그래도 원장 넣기는 된다', async (role) => {
    await operator()
    for (const privilege of ['USAGE', 'SELECT', 'UPDATE']) {
      expect(await rows(`select has_sequence_privilege($1, $2, $3) as ok`, [role, SEQUENCE, privilege])).toEqual([{ ok: false }])
    }
    await become(A)
    expect(await outcome(() => send(LINE))).toBe('ok 1')
  })

  it("AC-9904.2: 정책은 내 병원 읽기·넣기·지우기 셋, '관리자 보는 의원 읽기', restrictive '보는 중에는 그 의원만 · 쓰기 없음'뿐이다(고치기 정책 없음)", () => {
    const mine = first.policies.filter((p) => p.schemaname === 'public' && p.tablename === TABLE)
    expect(mine.map((p) => p.policyname).sort()).toEqual([...OWN_POLICIES, VIEW_POLICY, GUARD_POLICY].sort())
    expect(mine.some((p) => p.cmd === 'UPDATE')).toBe(false)
    const byName = (name: string) => mine.find((p) => p.policyname === name)
    expect(byName(OWN_POLICIES[0])).toMatchObject({ cmd: 'SELECT', permissive: 'PERMISSIVE', roles: ['authenticated'], with_check: null })
    expect(squash(byName(OWN_POLICIES[0])?.qual)).toMatch(MINE_QUAL)
    expect(byName(OWN_POLICIES[1])).toMatchObject({ cmd: 'INSERT', permissive: 'PERMISSIVE', roles: ['authenticated'], qual: null })
    expect(squash(byName(OWN_POLICIES[1])?.with_check)).toMatch(MINE_QUAL)
    expect(byName(OWN_POLICIES[2])).toMatchObject({ cmd: 'DELETE', permissive: 'PERMISSIVE', roles: ['authenticated'], with_check: null })
    expect(squash(byName(OWN_POLICIES[2])?.qual)).toMatch(MINE_QUAL)
    expect(byName(VIEW_POLICY)).toMatchObject({ cmd: 'SELECT', permissive: 'PERMISSIVE', roles: ['authenticated'], with_check: null })
    expect(squash(byName(VIEW_POLICY)?.qual)).toMatch(VIEW_QUAL)
    expect(byName(GUARD_POLICY)).toMatchObject({ cmd: 'ALL', permissive: 'RESTRICTIVE', roles: ['authenticated'] })
    expect(squash(byName(GUARD_POLICY)?.qual)).toMatch(GUARD_QUAL)
    expect(squash(byName(GUARD_POLICY)?.with_check)).toMatch(GUARD_CHECK)
  })
})

describe('AC-9904.2 원장 내 병원 줄 넣기·읽기·지우기 · 고치기 없음', SLOW, () => {
  it.each([
    ['hospital_id', { ...LINE, hospital_id: HA }],
    ['id', { ...LINE, id: SOME_ID }],
    ['created_at', { ...LINE, created_at: AT }],
  ])('AC-9904.2: %s 칸을 보내 넣으면 칸 권한 없음(42501)이다', async (_column, row) => {
    await become(A)
    expect(await outcome(() => send(row))).toBe('error 42501')
    expect(await dumpOwn()).toEqual([])
  })

  it('AC-9904.2: line_order를 직접 넣으면 막힌다(overriding은 42501, 그냥은 generated always가 먼저 428C9)', async () => {
    await become(A)
    expect(
      await outcome(() => db.query(`insert into public.${TABLE} (kind, name, codes, line_order) overriding system value values ('fresh', '주사', '{AA154}', 5)`)),
    ).toBe('error 42501')
    expect(await outcome(() => db.query(`insert into public.${TABLE} (kind, name, codes, line_order) values ('fresh', '주사', '{AA154}', 5)`))).toBe(
      'error 428C9',
    )
    expect(await dumpOwn()).toEqual([])
  })

  it.each(COLUMNS)('AC-9904.2: %s 칸 고치기(update)는 원장에게도 권한 없음(42501)이다', async (column) => {
    await seedLines()
    const beforeRows = await dumpOwn()
    await become(A)
    expect(await outcome(() => db.query(`update public.${TABLE} set ${column} = ${column === 'line_order' ? 'default' : column}`))).toBe('error 42501')
    expect(await dumpOwn()).toEqual(beforeRows)
  })

  it('AC-9904.2: 원장은 자기 병원 줄을 id로 지운다(다른 줄은 그대로)', async () => {
    await seedLines()
    await put({ hospital_id: HA, ...DOSE })
    const [line, dose] = await idsOf(HA)
    await become(A)
    expect(await outcome(() => db.query(`delete from public.${TABLE} where id = $1`, [line]))).toBe('ok 1')
    expect(await idsOf(HA)).toEqual([dose])
    expect((await dumpOwn()).map((r) => LABEL[String(r.hospital_id)]).sort()).toEqual(['A', 'B', 'C', 'R'])
  })

  it('AC-9904.2: 원장은 자기 병원 줄만 보고, 데스크·승인 대기·거절·병원 없음은 자기 병원 줄이 있어도 한 줄도 못 본다', async () => {
    await seedLines()
    const seen: Record<string, string[]> = {}
    for (const [name, user] of [
      ['A', A],
      ['B', B],
      ['F', F],
      ['K', K],
      ['C', C],
      ['R', R],
      ['E', E],
    ] as const) {
      await become(user)
      seen[name] = await labels()
    }
    expect(seen).toEqual({ A: ['A'], B: ['B'], F: [], K: [], C: [], R: [], E: [] })
  })

  it('AC-9904.2: 다른 병원 원장은 남의 병원 줄을 지우지 못한다(0줄)', async () => {
    await seedLines()
    const beforeRows = await dumpOwn()
    const [line] = await idsOf(HA)
    await become(F)
    expect(await outcome(() => db.query(`delete from public.${TABLE} where id = $1`, [line]))).toBe('ok 0')
    expect(await outcome(() => db.query(`delete from public.${TABLE}`))).toBe('ok 0')
    expect(await dumpOwn()).toEqual(beforeRows)
  })

  it.each([
    ['데스크', K],
    ['승인 대기 원장', C],
    ['거절된 원장', R],
    ['병원 없는 사용자', E],
  ])('AC-9904.2: %s은 넣기가 막히고(42501) 지우기는 0줄이다', async (_who, user) => {
    await seedLines()
    const beforeRows = await dumpOwn()
    await become(user)
    expect(await outcome(() => send(LINE))).toBe('error 42501')
    expect(await outcome(() => db.query(`delete from public.${TABLE}`))).toBe('ok 0')
    expect(await dumpOwn()).toEqual(beforeRows)
  })

  it('AC-9904.2: 로그인 안 한 사람(anon)은 읽기·넣기·고치기·지우기 모두 권한 없음(42501)이다', async () => {
    await seedLines()
    const beforeRows = await dumpOwn()
    await becomeAnon()
    expect(await outcome(() => db.query(`select * from public.${TABLE}`))).toBe('error 42501')
    expect(await outcome(() => send(LINE))).toBe('error 42501')
    expect(await outcome(() => db.query(`update public.${TABLE} set name = '바꿈'`))).toBe('error 42501')
    expect(await outcome(() => db.query(`delete from public.${TABLE}`))).toBe('error 42501')
    expect(await dumpOwn()).toEqual(beforeRows)
  })
})

describe('AC-9904.2 관리자가 다른 의원을 보는 중(보기 ○ · 쓰기 없음)', SLOW, () => {
  it('AC-9904.2: 보는 중이면 보는 의원 줄만 보이고(내 줄은 숨김), 보는 중이 아니면 자기 줄만 보인다', async () => {
    await seedLines()
    await become(A, VIEWING)
    expect(await labels()).toEqual(['B'])
    await become(A)
    expect(await labels()).toEqual(['A'])
    // 남의 열쇠를 머리에 실어도 보는 중이 아니다(B·E는 관리자가 아님)
    await become(B, VIEWING)
    expect(await labels()).toEqual(['B'])
    await become(E, VIEWING)
    expect(await labels()).toEqual([])
  })

  it('AC-9904.2: 보는 중에는 넣기가 막히고(42501) 지우기는 보는 의원 줄도 내 줄도 0줄이다(줄 그대로)', async () => {
    await seedLines()
    const beforeRows = await dumpOwn()
    const [mine] = await idsOf(HA)
    const [viewed] = await idsOf(HB)
    await become(A, VIEWING)
    expect(await outcome(() => send(LINE))).toBe('error 42501')
    expect(await outcome(() => db.query(`delete from public.${TABLE} where id = $1`, [viewed]))).toBe('ok 0')
    expect(await outcome(() => db.query(`delete from public.${TABLE} where id = $1`, [mine]))).toBe('ok 0')
    expect(await outcome(() => db.query(`delete from public.${TABLE}`))).toBe('ok 0')
    expect(await outcome(() => db.query(`update public.${TABLE} set name = '바꿈'`))).toBe('error 42501')
    expect(await dumpOwn()).toEqual(beforeRows)
    // 보기를 멈추면(머리 없음) 내 병원 줄을 다시 쓴다
    await become(A)
    expect(await outcome(() => send(DOSE))).toBe('ok 1')
    expect(await outcome(() => db.query(`delete from public.${TABLE} where id = $1`, [mine]))).toBe('ok 1')
  })

  it('AC-9904.2: 끝난 보기 열쇠·12시간 지난 열쇠로는 보는 중이 아니다(자기 줄만)', async () => {
    await seedLines()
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

describe('AC-9904.1 두 번 돌려도 같음 · 이 표 밖은 안 바뀜', SLOW, () => {
  it('AC-9904.1: 두 번째 실행이 오류 없이 끝나고, 표·칸·제약·정책·권한·순서표·함수 모양과 줄이 첫 실행 뒤와 같다(이미 있던 줄 그대로)', () => {
    expect(second).toEqual(first)
    expect(secondRows).toEqual(firstRows)
    expect(firstOwn).toHaveLength(2)
    expect(firstOwn.map(({ hospital_id, kind, name, codes }) => ({ hospital_id, kind, name, codes }))).toEqual([
      { hospital_id: HA, ...LINE },
      { hospital_id: HB, ...DOSE },
    ])
    expect(secondOwn).toEqual(firstOwn)
  })

  it('AC-9904.1: 두 번째 실행 뒤에도 line_order는 이어서 커진다(차례를 처음부터 다시 세지 않는다)', async () => {
    const last = Math.max(...firstOwn.map((r) => Number(r.line_order)))
    await become(A)
    expect(await outcome(() => send(LINE))).toBe('ok 1')
    const [row] = await rows(`select line_order from public.${TABLE}`)
    expect(Number(row.line_order)).toBeGreaterThan(last)
  })

  it('AC-9904.1: 이 파일 전에 있던 줄(병원·관리자·데스크·보기 줄)은 그대로다', () => {
    expect(firstRows).toEqual(preRows)
  })

  it('AC-9904.1: 새 표 stats_doctor_lines 밖의 표·칸·제약·색인·트리거·정책·권한·함수는 하나도 바뀌지 않는다(C1 다시 만들기도 글자·권한 그대로)', () => {
    expect(withoutThis(first)).toEqual(withoutThis(before))
    expect(withoutThis(second)).toEqual(withoutThis(before))
    // 새 표와 순서표는 정말 생겼다(빈 파일로 이 시험만 통과하지 않게)
    expect(first.access.map((a) => a.relname)).toEqual(expect.arrayContaining([TABLE, SEQUENCE_NAME]))
    expect(before.access.map((a) => a.relname)).not.toContain(TABLE)
  })
})
