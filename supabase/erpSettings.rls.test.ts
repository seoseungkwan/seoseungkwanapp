import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

// ERP 마감 코드 설정 DB: 표 erp_settings(비트 설정 bit · 의사랑 설정 uis, 병원마다 한 줄) (erp-tab REQ-11403, design.md 3절).
// revisitSettings.rls.test.ts와 같은 방법: 진짜 Postgres(PGlite, WASM)에서 운영자가 SQL Editor에 붙일 migration 파일을
// **지금 모든 migration**(파일 이름 차례) → 이 파일 → 이 파일 그대로 돌린다. 실제 Supabase에는 붙지 않는다.
// Supabase가 미리 갖춘 것(역할·auth·storage)만 흉내 내고, 요청 머리(PostgREST의 request.headers)는 set_config로 흉내 낸다.
// 병원·사람·메일·설정 값은 모두 지어낸 것이다(환자 자료는 없다)
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const read = (rel: string) => readFileSync(fileOf(rel), 'utf-8')
const FILE_NAME = '20261212100000_erp_settings.sql'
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
const DENIED = { code: '42501' }

// ── 이 파일이 더하는 것(design.md 3절) ─────────────────────────────────────
const TABLE = 'erp_settings'
const LIMIT = 65536 // bit · uis jsonb 글 모양 바이트 한도(칸마다)
const OWN_POLICIES = ['내 병원 ERP 설정 읽기', '내 병원 ERP 설정 넣기', '내 병원 ERP 설정 고치기']
const VIEW_POLICY = '관리자 보는 의원 읽기' // 이 표에는 없다(보기 ×)
const GUARD_POLICY = '보는 중에는 그 의원만 · 쓰기 없음'
const WRITE_COLUMNS = ['bit', 'uis']
const TZ = 'timestamp with time zone'
const MY_HOSPITAL = expect.stringMatching(/^(public\.)?my_hospital_id\(\)$/)

// 정책 글자(빈칸을 하나로 줄여 견줌, adminView.rls.test.ts와 같다)
const MINE_QUAL = /^\(hospital_id = \( SELECT (public\.)?my_hospital_id\(\) AS my_hospital_id\)\)$/
const GUARD_QUAL =
  /^\(\(\( SELECT (public\.)?admin_view_hospital_id\(\) AS admin_view_hospital_id\) IS NULL\) OR \(hospital_id = \( SELECT (public\.)?admin_view_hospital_id\(\) AS admin_view_hospital_id\)\)\)$/
const GUARD_CHECK = /^\(\( SELECT (public\.)?admin_view_hospital_id\(\) AS admin_view_hospital_id\) IS NULL\)$/

// ── 심는 값(모두 지어낸 것) ─────────────────────────────────────────────
const AT = '2026-11-20T01:00:00.000Z'
const OLD = '2026-01-02T03:04:05.000Z' // 운영자가 트리거 없이 심는 옛 고친 시각
// 처음 저장하는 빈 설정 모양과 고른 설정 모양(types/erp.ts BitErpSettings · UisErpSettings, 코드는 지어낸 것)
const EMPTY_ETC = { etc1: '', etc2: '', etc3: '', etc4: '' }
const NO_RULE = { prefixes: [], codes: [] }
const B1 = { v: 1, picks: {}, etcNames: EMPTY_ETC, reservations: {}, amounts: { carm: NO_RULE, sono: NO_RULE }, excludes: {}, overlap: 'both' }
const B2 = {
  v: 1,
  picks: { carm: ['FAKE1'], manual: ['FAKE2', 'FAKE 3'], etc1: ['FAKE4'] },
  etcNames: { ...EMPTY_ETC, etc1: '가짜줄' },
  reservations: { injection: ['3'], manual: ['7'] },
  amounts: { carm: { prefixes: ['FK'], codes: ['FAKE1'] }, sono: NO_RULE },
  excludes: { manual: [{ code: 'FAKE2', with: ['FAKE9'], all: false }] },
  overlap: 'carm',
}
const U1 = { v: 1, counts: {}, sales: {}, etcNames: EMPTY_ETC }
const U2 = { v: 1, counts: { carm: ['GAJJA1'] }, sales: { etc1: ['GAJJA2'] }, etcNames: { ...EMPTY_ETC, etc1: '가짜줄' } }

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

/** 지금 역할로 supabase-js upsert(…, { onConflict: 'hospital_id' }) — PostgREST는 보낸 칸만 넣고 보낸 칸만 DO UPDATE SET에 둔다 */
function upsert(row: Row) {
  const keys = Object.keys(row)
  const columns = keys.join(', ')
  const set = keys.map((c) => `${c} = excluded.${c}`).join(', ')
  return db.query<Row>(
    `insert into public.${TABLE} (${columns}) select ${columns} from json_populate_record(null::public.${TABLE}, $1::json)
     on conflict (hospital_id) do update set ${set}`,
    [JSON.stringify(row)],
  )
}

/** 운영자가 줄 하나(RLS·칸 권한을 건너뛴다) */
async function put(row: Row) {
  await operator()
  await send(row)
}

/** 운영자가 트리거 없이 고친다(DB가 정하는 칸에 옛 값을 심으려고) */
async function quiet(sql: string, params: unknown[] = []) {
  await operator()
  await db.exec(`set session_replication_role = replica`)
  try {
    await db.query(sql, params)
  } finally {
    await db.exec(`set session_replication_role = origin`)
  }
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

/** 운영자가 병원마다 erp_settings 줄 하나씩(HA·HB·HC·HR — HF는 없음) */
async function seedSettings() {
  for (const h of [HA, HB, HC, HR]) await put({ hospital_id: h, bit: B1, uis: U1 })
}

/** 지금 역할로 그 표의 줄이 어느 병원 것인지(병원 글자, 줄마다) */
async function labels() {
  return (await rows(`select hospital_id from public.${TABLE}`)).map((r) => LABEL[String(r.hospital_id)] ?? '?').sort()
}

/** 운영자 눈으로 본 erp_settings 줄 */
async function dumpOwn() {
  await operator()
  return rows(`select hospital_id, bit, uis, updated_at from public.${TABLE} order by 1`)
}

/** 운영자 눈으로 본 한 병원 줄(bit·uis·updated_at이 옛 시각보다 뒤인지) */
async function settingsOf(hospital: string) {
  await operator()
  return rows(`select bit, uis, updated_at > $2::timestamptz as touched from public.${TABLE} where hospital_id = $1`, [hospital, OLD])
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

// 이 파일이 손댈 수 있는 것 전부: public 표의 칸·제약·권한(표·칸)·트리거·색인, 모든 정책, public 함수
async function shapeOf(target: PGlite) {
  await target.exec('reset role; reset request.jwt.claims; reset request.headers')
  const q = async (sql: string) => (await target.query<Row>(sql)).rows
  return {
    columns: await q(
      `select table_name, column_name, data_type, is_nullable, column_default from information_schema.columns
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
const squash = (value: unknown) => String(value ?? '').replace(/\s+/g, ' ')
const constraintOf = (shape: Shape, name: string) => shape.constraints.find((c) => bare(c.tbl) === TABLE && c.conname === name)

/** 이 파일이 더한 것(표 erp_settings와 그 칸·제약·권한·색인·정책·트리거)을 뺀 모양. 함수는 하나도 더하지 않으므로 그대로 견준다 */
function withoutThis(shape: Shape): Shape {
  return {
    columns: shape.columns.filter((c) => c.table_name !== TABLE),
    constraints: shape.constraints.filter((c) => bare(c.tbl) !== TABLE),
    access: shape.access.filter((a) => a.relname !== TABLE),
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
  // 두 번째 실행이 지우거나 바꾸지 않는지 볼 줄(고른 비트 설정 · 빈 의사랑 칸 · 옛 고친 시각). 파일이 아직 없으면 표가 없다 — 빈 목록으로 두어 그 시험만 실패하게
  await put({ hospital_id: HA, bit: B2 }).catch(() => undefined)
  await quiet(`update public.${TABLE} set updated_at = $1`, [OLD]).catch(() => undefined)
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

describe('AC-11403.6 파일 · 사슬 · 두 번 붙여도 되는 문장', SLOW, () => {
  it('AC-11403.6: 시험 사슬은 이 파일보다 앞인 migration 모두이고, 이 파일이 있으며 줄 끝이 LF이고 머리 주석에 무엇·실행·먼저·두 번·관문·명세 번호가 있다', () => {
    for (const name of [
      '20261028000000_auth.sql',
      '20261030000000_precheck_settings.sql',
      '20261124000000_admin_view.sql',
      '20261201100000_revisit_settings.sql',
      '20261210100000_memo_auto.sql',
      '20261210100000_stats_stay_codes.sql',
    ]) {
      expect(CHAIN_NAMES).toContain(name)
    }
    expect(MIGRATION).not.toBe('')
    expect(MIGRATION).not.toContain('\r')
    const lines = MIGRATION.split('\n')
    const head = lines.slice(0, lines.findIndex((line) => !/^(--|\s*$)/.test(line))).join('\n')
    for (const word of [
      TABLE,
      'erp-tab',
      'REQ-11403',
      '운영자가 Supabase 관리 화면 → SQL Editor에 이 파일 전체를 붙여 한 번 실행한다',
      '20261028000000_auth.sql',
      '20261030000000_precheck_settings.sql',
      '20261124000000_admin_view.sql',
      '두 번 붙여 넣어도 그대로다',
      '이 파일을 먼저 붙여 넣고 그다음 사이트에 올린다',
      '환자 정보는 없다',
    ]) {
      expect(head, word).toContain(word)
    }
  })

  it('AC-11403.6: 두 번 돌려도 되는 문장만 쓴다(표는 if not exists, 제약·정책·트리거는 지우고 다시, 함수는 만들지 않음)', () => {
    const count = (pattern: RegExp) => (TOP.match(pattern) ?? []).length
    expect(count(/create\s+table\s+if\s+not\s+exists\s+public\.erp_settings\b/gi)).toBe(1)
    expect(TOP).not.toMatch(/create\s+table\s+(?!if\s+not\s+exists)/i)
    expect(TOP).not.toMatch(/create\s+(unique\s+)?index\b/i)
    expect(TOP).not.toMatch(/create\s+(or\s+replace\s+)?function/i)
    expect(TOP).not.toMatch(/\bdo\s+\$\$/i)
    expect(TOP).not.toMatch(/add\s+column\b/i)
    expect(TOP).not.toMatch(/^\s*(drop\s+(?!policy\s+if\s+exists|trigger\s+if\s+exists)|truncate|delete|update|insert)\b/im)
    expect(TOP).not.toMatch(/alter\s+default\s+privileges/i)
    // 제약을 더하기 전에 늘 같은 이름을 지운다
    const added = [...TOP.matchAll(/alter\s+table\s+(\S+)\s+add\s+constraint\s+(\S+)/gi)]
    expect(added.map(([, , name]) => name)).toEqual(['erp_settings_bit_ok', 'erp_settings_uis_ok'])
    for (const [, table, name] of added) expect(TOP, `${table} ${name}`).toMatch(new RegExp(`alter\\s+table\\s+${table.replace('.', '\\.')}\\s+drop\\s+constraint\\s+if\\s+exists\\s+${name};`, 'i'))
    // 정책을 만들기 전에 늘 같은 이름을 지운다
    const policies = [...TOP.matchAll(/create\s+policy\s+"([^"]+)"\s+on\s+(\S+)/gi)]
    expect(policies).toHaveLength(4)
    for (const [, name, table] of policies) expect(TOP, `${table} ${name}`).toContain(`drop policy if exists "${name}" on ${table}`)
    // 트리거를 만들기 전에 늘 같은 이름을 지운다
    const triggers = [...TOP.matchAll(/create\s+trigger\s+(\S+)\s+[\s\S]*?\s+on\s+(\S+)/gi)]
    expect(triggers).toHaveLength(1)
    for (const [, name, table] of triggers) expect(TOP, `${table} ${name}`).toContain(`drop trigger if exists ${name} on ${table}`)
    // 고치는 표·권한·정책은 새 표 하나뿐
    for (const [, target] of TOP.matchAll(/^\s*alter\s+table\s+(\S+)/gim)) expect(target).toBe('public.erp_settings')
    for (const [, target] of TOP.matchAll(/^\s*(?:revoke|grant)\s+[^;]*?\s+on\s+table\s+(\S+)/gim)) expect(target).toBe('public.erp_settings')
    for (const [, , table] of policies) expect(table).toBe('public.erp_settings')
    expect(TOP).not.toMatch(/\bon\s+function\b/i)
  })

  it('AC-11403.6: 두 번째 실행 뒤 표·칸·제약·정책·권한·함수·트리거 모양과 줄이 첫 실행 뒤와 같다(이미 있던 줄 그대로 · 고친 시각도 그대로)', () => {
    expect(second).toEqual(first)
    expect(secondRows).toEqual(firstRows)
    expect(firstOwn).toHaveLength(1)
    expect(firstOwn[0]).toMatchObject({ hospital_id: HA, bit: B2, uis: null })
    expect(new Date(String(firstOwn[0]?.updated_at)).toISOString()).toBe(OLD)
    expect(secondOwn).toEqual(firstOwn)
  })

  it('AC-11403.6: 이 파일 전에 있던 줄(병원·관리자·데스크·보기 줄)은 그대로다', () => {
    expect(MIGRATION).not.toBe('')
    expect(firstRows).toEqual(preRows)
  })

  it('AC-11403.6: 새 표 erp_settings 밖의 표·칸·제약·색인·트리거·정책·권한·함수는 하나도 바뀌지 않는다(더하기만)', () => {
    expect(withoutThis(first)).toEqual(withoutThis(before))
    expect(withoutThis(second)).toEqual(withoutThis(before))
    // 새 표는 정말 생겼다(빈 파일로 이 시험만 통과하지 않게)
    expect(first.access.map((a) => a.relname)).toContain(TABLE)
    expect(before.access.map((a) => a.relname)).not.toContain(TABLE)
  })
})

describe('AC-11403.1·AC-11403.2 표 모양 · 권한 · 정책 · 트리거', SLOW, () => {
  it('AC-11403.2: RLS를 켜고, 기본 권한을 public·anon·authenticated 모두에서 먼저 거둔 뒤 필요한 것만 준다', () => {
    expect(TOP).toMatch(/alter\s+table\s+public\.erp_settings\s+enable\s+row\s+level\s+security\s*;/i)
    const revoke = TOP.search(/revoke\s+all\s+on\s+table\s+public\.erp_settings\s+from\s+public\s*,\s*anon\s*,\s*authenticated\s*;/i)
    const grant = TOP.search(/\bgrant\s/i)
    expect(revoke).toBeGreaterThan(-1)
    expect(grant).toBeGreaterThan(revoke)
    // 공용 함수(my_hospital_id·touch_updated_at·admin_view_hospital_id)는 부르기만 하고 만들기·바꾸기·지우기·권한은 손대지 않는다
    const SHARED = '(my_hospital_id|touch_updated_at|admin_view_hospital_id|admin_view_key)\\b'
    expect(SQL).not.toMatch(new RegExp(`(create(\\s+or\\s+replace)?|alter|drop)\\s+function\\s+public\\.${SHARED}`, 'i'))
    expect(SQL).not.toMatch(new RegExp(`on\\s+function\\s+public\\.${SHARED}`, 'i'))
  })

  it('AC-11403.1: erp_settings 칸은 hospital_id(기본 내 병원)·bit(비어도 됨)·uis(비어도 됨)·updated_at(기본 지금)이고 열쇠는 병원, 병원을 지우면 같이 지워진다', () => {
    expect(first.columns.filter((c) => c.table_name === TABLE).map((c) => [c.column_name, c.data_type, c.is_nullable, c.column_default])).toEqual([
      ['hospital_id', 'uuid', 'NO', MY_HOSPITAL],
      ['bit', 'jsonb', 'YES', null],
      ['uis', 'jsonb', 'YES', null],
      ['updated_at', TZ, 'NO', 'now()'],
    ])
    // PG18은 not null도 pg_constraint에 따로 적는다 → 기본 키·바깥 키·검사만 본다
    const defs = first.constraints.filter((c) => bare(c.tbl) === TABLE && !/^NOT NULL /.test(String(c.def))).map((c) => squash(c.def))
    expect(defs).toEqual(
      expect.arrayContaining([
        'PRIMARY KEY (hospital_id)',
        expect.stringMatching(/^FOREIGN KEY \(hospital_id\) REFERENCES (public\.)?hospitals\(id\) ON DELETE CASCADE$/),
      ]),
    )
    expect(defs).toHaveLength(4) // 기본 키 · 바깥 키 · bit · uis
  })

  it('AC-11403.1: 병원 줄을 지우면 그 병원 설정 줄도 지워진다(다른 병원 줄은 그대로)', async () => {
    await put({ hospital_id: HF, bit: B1 })
    await put({ hospital_id: HB, uis: U2 })
    await operator()
    await db.query(`delete from public.hospitals where id = $1`, [HF])
    expect((await dumpOwn()).map((r) => r.hospital_id)).toEqual([HB])
  })

  it('AC-11403.1·AC-11403.2: RLS 켜짐 · anon·PUBLIC 권한 없음 · authenticated는 표 읽기와 bit·uis 두 칸 넣기·고치기만(hospital_id·updated_at 칸 권한 없음, 지우기 없음)', async () => {
    const access = first.access.find((t) => t.relname === TABLE)
    expect(access?.relrowsecurity).toBe(true)
    const acl = (access?.acl as string[] | null) ?? []
    expect(acl.filter((item) => item.startsWith('anon=') || item.startsWith('='))).toEqual([])
    expect(acl.filter((item) => item.startsWith('authenticated=')).map((item) => item.replace(/^authenticated=([^/]*)\/.*$/, '$1'))).toEqual(['r'])
    await operator()
    for (const column of ['hospital_id', 'bit', 'uis', 'updated_at']) {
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
        can_update: WRITE_COLUMNS.includes(column),
      })
    }
    const [table] = await rows(
      `select has_table_privilege('authenticated', $1, 'DELETE') as can_delete,
              has_table_privilege('authenticated', $1, 'TRUNCATE') as can_truncate,
              has_table_privilege('anon', $1, 'DELETE') as anon_delete`,
      [`public.${TABLE}`],
    )
    expect(table).toEqual({ can_delete: false, can_truncate: false, anon_delete: false })
  })

  it("AC-11403.2·AC-11403.3: 정책은 내 병원 읽기·넣기·고치기 셋과 restrictive '보는 중에는 그 의원만 · 쓰기 없음' 하나뿐이다(지우기 정책·보는 의원 읽기 정책 없음)", () => {
    const mine = first.policies.filter((p) => p.schemaname === 'public' && p.tablename === TABLE)
    expect(mine.map((p) => p.policyname).sort()).toEqual([...OWN_POLICIES, GUARD_POLICY].sort())
    expect(mine.some((p) => p.cmd === 'DELETE')).toBe(false)
    expect(mine.some((p) => p.policyname === VIEW_POLICY)).toBe(false)
    const byName = (name: string) => mine.find((p) => p.policyname === name)
    expect(byName(OWN_POLICIES[0])).toMatchObject({ cmd: 'SELECT', permissive: 'PERMISSIVE', roles: ['authenticated'] })
    expect(squash(byName(OWN_POLICIES[0])?.qual)).toMatch(MINE_QUAL)
    expect(byName(OWN_POLICIES[1])).toMatchObject({ cmd: 'INSERT', permissive: 'PERMISSIVE', roles: ['authenticated'], qual: null })
    expect(squash(byName(OWN_POLICIES[1])?.with_check)).toMatch(MINE_QUAL)
    expect(byName(OWN_POLICIES[2])).toMatchObject({ cmd: 'UPDATE', permissive: 'PERMISSIVE', roles: ['authenticated'] })
    expect(squash(byName(OWN_POLICIES[2])?.qual)).toMatch(MINE_QUAL)
    expect(squash(byName(OWN_POLICIES[2])?.with_check)).toMatch(MINE_QUAL)
    expect(byName(GUARD_POLICY)).toMatchObject({ cmd: 'ALL', permissive: 'RESTRICTIVE', roles: ['authenticated'] })
    expect(squash(byName(GUARD_POLICY)?.qual)).toMatch(GUARD_QUAL)
    expect(squash(byName(GUARD_POLICY)?.with_check)).toMatch(GUARD_CHECK)
  })

  it('AC-11403.1: 고친 때 트리거는 erp_settings_touch(고치기 전 · 줄마다 · touch_updated_at) 하나이고, 원장이 bit만 · uis만 고쳐도 updated_at이 지금으로 바뀐다', async () => {
    const triggers = first.triggers.filter((t) => bare(t.tbl) === TABLE)
    expect(triggers.map((t) => t.tgname)).toEqual(['erp_settings_touch'])
    expect(squash(triggers[0]?.def)).toMatch(
      /^CREATE TRIGGER erp_settings_touch BEFORE UPDATE ON (public\.)?erp_settings FOR EACH ROW EXECUTE FUNCTION (public\.)?touch_updated_at\(\)$/,
    )
    await put({ hospital_id: HA, bit: B1, uis: U1 })
    await quiet(`update public.${TABLE} set updated_at = $1`, [OLD])
    expect(await settingsOf(HA)).toEqual([{ bit: B1, uis: U1, touched: false }])
    await become(A)
    expect(await outcome(() => db.query(`update public.${TABLE} set bit = $1::jsonb`, [JSON.stringify(B2)]))).toBe('ok 1')
    expect(await settingsOf(HA)).toEqual([{ bit: B2, uis: U1, touched: true }])
    await quiet(`update public.${TABLE} set updated_at = $1`, [OLD])
    await become(A)
    expect(await outcome(() => db.query(`update public.${TABLE} set uis = $1::jsonb`, [JSON.stringify(U2)]))).toBe('ok 1')
    expect(await settingsOf(HA)).toEqual([{ bit: B2, uis: U2, touched: true }])
  })
})

describe('AC-11403.4 bit · uis 제약(비었거나 · 객체 · v = 1 · 65,536바이트)', SLOW, () => {
  it.each(WRITE_COLUMNS)('AC-11403.4: 제약 erp_settings_%s_ok는 빈 칸이거나 묶음 전체가 IS TRUE일 때만 지나고 65536바이트를 본다', (column) => {
    // bit는 Postgres 형 이름이기도 해서 제약 글에 따옴표("bit")가 붙어 나온다 → 떼고 견준다
    const def = squash(constraintOf(first, `erp_settings_${column}_ok`)?.def).replaceAll('"', '')
    expect(def).toMatch(new RegExp(`^CHECK \\(\\(\\(${column} IS NULL\\) OR \\(\\(.*\\) IS TRUE\\)\\)\\)$`))
    expect(def).toContain(`jsonb_typeof(${column})`)
    expect(def).toContain('65536')
    expect(def).not.toContain(column === 'bit' ? 'uis' : 'bit')
  })

  it.each([
    ['bit', '빈 비트 설정', B1],
    ['bit', '고른 비트 설정', B2],
    ['bit', '모르는 칸이 더 있는 물건(안 모양 검사는 앱 lib/erp/settings.ts)', { v: 1, extra: 'x' }],
    ['uis', '빈 의사랑 설정', U1],
    ['uis', '고른 의사랑 설정', U2],
  ])('AC-11403.4: %s 칸에 %s이면 들어간다', async (column, _what, value) => {
    await become(A)
    expect(await outcome(() => send({ [column]: value }))).toBe('ok 1')
    expect((await settingsOf(HA))[0]).toMatchObject({ bit: null, uis: null, [column]: value })
  })

  it('AC-11403.4: 빈 칸(아직 저장 안 함)은 넣기·고치기 모두 된다', async () => {
    await become(A)
    expect(await outcome(() => db.query(`insert into public.${TABLE} (bit, uis) values (null, null)`))).toBe('ok 1')
    expect(await settingsOf(HA)).toEqual([{ bit: null, uis: null, touched: true }])
    await become(A)
    expect(await outcome(() => upsert({ bit: B1 }))).toBe('ok 1')
    expect(await outcome(() => db.query(`update public.${TABLE} set bit = null`))).toBe('ok 1')
    expect(await settingsOf(HA)).toEqual([{ bit: null, uis: null, touched: true }])
  })

  const BAD: [string, unknown][] = [
    ['v 칸이 없는 물건', {}],
    ['v 없이 다른 칸만', { overlap: 'both' }],
    ['v가 2', { v: 2 }],
    ['v가 0', { v: 0 }],
    ['v가 null', { v: null }],
    ['v가 1.5', { v: 1.5 }],
    ['v가 참', { v: true }],
    ['배열', [{ v: 1 }]],
    ['글자', 'v'],
    ['숫자', 1],
    ['참거짓', true],
    ['jsonb null', null],
  ]
  it.each(WRITE_COLUMNS.flatMap((column) => BAD.map(([what, value]) => [column, what, value] as const)))(
    'AC-11403.4: %s 칸이 %s이면 23514로 막힌다(NULL로 빠져나가지 않음)',
    async (column, _what, value) => {
      await become(A)
      expect(await outcome(() => db.query(`insert into public.${TABLE} (${column}) values ($1::jsonb)`, [JSON.stringify(value)]))).toBe('error 23514')
      expect(await dumpOwn()).toEqual([])
    },
  )

  it.each(WRITE_COLUMNS)('AC-11403.4: %s jsonb 글 모양이 65,536바이트면 들어가고 1바이트라도 넘으면(한글은 3바이트로 셈) 23514다', async (column) => {
    await operator()
    const bytes = async (value: unknown) => Number((await rows(`select octet_length($1::jsonb::text) as n`, [JSON.stringify(value)]))[0].n)
    const base = await bytes({ v: 1, memo: '' })
    const exact = { v: 1, memo: 'x'.repeat(LIMIT - base) }
    const over = { v: 1, memo: 'x'.repeat(LIMIT - base + 1) }
    const hangul = { v: 1, memo: '가'.repeat(Math.ceil((LIMIT - base + 1) / 3)) }
    expect(await bytes(exact)).toBe(LIMIT)
    expect(await bytes(over)).toBe(LIMIT + 1)
    expect(await bytes(hangul)).toBeGreaterThan(LIMIT)
    expect(hangul.memo.length + base).toBeLessThan(LIMIT) // 글자 수로는 한도 안
    await become(A)
    expect(await outcome(() => send({ [column]: over }))).toBe('error 23514')
    expect(await outcome(() => send({ [column]: hangul }))).toBe('error 23514')
    expect(await outcome(() => send({ [column]: exact }))).toBe('ok 1')
  })

  it('AC-11403.4: 고치기·upsert도 같은 제약을 받는다', async () => {
    await put({ hospital_id: HA, bit: B1, uis: U1 })
    await become(A)
    for (const column of WRITE_COLUMNS) {
      expect(await outcome(() => db.query(`update public.${TABLE} set ${column} = '{}'::jsonb`)), column).toBe('error 23514')
      expect(await outcome(() => db.query(`update public.${TABLE} set ${column} = '{"v": 2}'::jsonb`)), column).toBe('error 23514')
      expect(await outcome(() => db.query(`update public.${TABLE} set ${column} = 'null'::jsonb`)), column).toBe('error 23514')
      expect(await outcome(() => upsert({ [column]: { etcNames: EMPTY_ETC } })), column).toBe('error 23514')
    }
    expect(await settingsOf(HA)).toEqual([{ bit: B1, uis: U1, touched: true }])
  })
})

describe('AC-11403.1 원장 내 병원 줄 넣기·읽기·고치기 (PostgREST upsert)', SLOW, () => {
  it('AC-11403.1: 승인된 원장이 bit만 보내 넣으면 hospital_id = 내 병원 · uis = 빈 칸 · updated_at = 지금이 되고, 읽으면 그 줄이 보인다', async () => {
    await become(A)
    expect(await outcome(() => send({ bit: B2 }))).toBe('ok 1')
    expect(await rows(`select hospital_id, bit, uis, updated_at > now() - interval '1 minute' as fresh from public.${TABLE}`)).toEqual([
      { hospital_id: HA, bit: B2, uis: null, fresh: true },
    ])
    await become(B)
    expect(await outcome(() => send({ uis: U2 }))).toBe('ok 1')
    expect(await rows(`select hospital_id, bit, uis from public.${TABLE}`)).toEqual([{ hospital_id: HB, bit: null, uis: U2 }])
  })

  it('AC-11403.1: 병원마다 한 줄이다(같은 병원 두 번째 넣기는 23505)', async () => {
    await become(A)
    expect(await outcome(() => send({ bit: B1 }))).toBe('ok 1')
    expect(await outcome(() => send({ uis: U1 }))).toBe('error 23505')
    expect(await dumpOwn()).toHaveLength(1)
  })

  it('AC-11403.1·AC-11403.5: bit만 upsert하면 uis가 그대로이고, uis만 upsert하면 bit가 그대로다(서로 덮어쓰지 않는다)', async () => {
    await become(A)
    // 줄이 없을 때: bit만 → 넣기(uis는 빈 칸)
    expect(await outcome(() => upsert({ bit: B1 }))).toBe('ok 1')
    expect(await settingsOf(HA)).toEqual([{ bit: B1, uis: null, touched: true }])
    // 있을 때: uis만 → bit 그대로
    await quiet(`update public.${TABLE} set updated_at = $1`, [OLD])
    await become(A)
    expect(await outcome(() => upsert({ uis: U2 }))).toBe('ok 1')
    expect(await settingsOf(HA)).toEqual([{ bit: B1, uis: U2, touched: true }])
    // bit만 → uis 그대로
    await quiet(`update public.${TABLE} set updated_at = $1`, [OLD])
    await become(A)
    expect(await outcome(() => upsert({ bit: B2 }))).toBe('ok 1')
    expect(await settingsOf(HA)).toEqual([{ bit: B2, uis: U2, touched: true }])
    // 줄이 없을 때 uis만 → 넣기(bit는 빈 칸)
    await become(B)
    expect(await outcome(() => upsert({ uis: U1 }))).toBe('ok 1')
    expect(await settingsOf(HB)).toEqual([{ bit: null, uis: U1, touched: true }])
    expect((await dumpOwn()).map((r) => r.hospital_id)).toEqual([HA, HB])
  })

  it('AC-11403.1: hospital_id·updated_at을 보내면 넣기·고치기 모두 칸 권한 없음(42501)이다', async () => {
    await become(A)
    expect(await outcome(() => send({ hospital_id: HA, bit: B1 }))).toBe('error 42501')
    expect(await outcome(() => send({ bit: B1, updated_at: AT }))).toBe('error 42501')
    expect(await outcome(() => upsert({ hospital_id: HA, bit: B1 }))).toBe('error 42501')
    expect(await outcome(() => send({ bit: B1 }))).toBe('ok 1')
    expect(await outcome(() => db.query(`update public.${TABLE} set hospital_id = $1`, [HB]))).toBe('error 42501')
    expect(await outcome(() => db.query(`update public.${TABLE} set updated_at = $1`, [AT]))).toBe('error 42501')
    expect((await dumpOwn()).map((r) => r.hospital_id)).toEqual([HA])
  })

  it('AC-11403.1: 지우기는 아무에게도 권한이 없다(원장·관리자·데스크·대기 42501, anon 42501)', async () => {
    await seedSettings()
    for (const user of [A, B, F, K, C, R, E]) {
      await become(user)
      expect(await outcome(() => db.query(`delete from public.${TABLE}`)), user).toBe('error 42501')
    }
    await becomeAnon()
    expect(await outcome(() => db.query(`delete from public.${TABLE}`))).toBe('error 42501')
    expect(await dumpOwn()).toHaveLength(4)
  })
})

describe('AC-11403.2 남의 병원 · 데스크 · 승인 대기·거절 · 병원 없음 · 로그인 안 함', SLOW, () => {
  it('AC-11403.2: 원장은 자기 병원 줄만 보고, 데스크·승인 대기·거절·병원 없음은 자기 병원 줄이 있어도 한 줄도 못 본다', async () => {
    await seedSettings()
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
    await becomeAnon()
    await expect(rows(`select * from public.${TABLE}`)).rejects.toMatchObject(DENIED)
  })

  it('AC-11403.2: 다른 병원 원장은 남의 병원 줄을 넣지도(hospital_id 칸 권한 없음) 고치지도(0줄) 못하고, upsert는 제 병원 줄만 바꾼다', async () => {
    await seedSettings()
    const beforeRows = await dumpOwn()
    await become(F)
    expect(await outcome(() => send({ hospital_id: HA, bit: B2 }))).toBe('error 42501')
    expect(await outcome(() => db.query(`update public.${TABLE} set bit = null where hospital_id = $1`, [HA]))).toBe('ok 0')
    expect(await outcome(() => db.query(`update public.${TABLE} set uis = $1::jsonb`, [JSON.stringify(U2)]))).toBe('ok 0')
    expect(await dumpOwn()).toEqual(beforeRows)
    // F의 upsert는 F 병원 줄(없으면 새로)만 — 남의 병원 줄은 그대로
    await become(F)
    expect(await outcome(() => upsert({ bit: B2 }))).toBe('ok 1')
    const after = await dumpOwn()
    expect(after.filter((r) => r.hospital_id !== HF)).toEqual(beforeRows)
    expect(after.filter((r) => r.hospital_id === HF)).toEqual([expect.objectContaining({ hospital_id: HF, bit: B2, uis: null })])
  })

  it.each([
    ['데스크', K],
    ['승인 대기 원장', C],
    ['거절된 원장', R],
    ['병원 없는 사용자', E],
  ])('AC-11403.2: %s — 넣기·upsert가 막히고(42501) 고치기는 0줄이다', async (_who, user) => {
    await seedSettings()
    const beforeRows = await dumpOwn()
    await become(user)
    expect(await outcome(() => send({ bit: B2 }))).toBe('error 42501')
    expect(await outcome(() => upsert({ bit: B2 }))).toBe('error 42501')
    expect(await outcome(() => upsert({ uis: U2 }))).toBe('error 42501')
    expect(await outcome(() => db.query(`update public.${TABLE} set bit = null`))).toBe('ok 0')
    expect(await dumpOwn()).toEqual(beforeRows)
  })

  it('AC-11403.2: 로그인 안 한 사람(anon)은 읽기·넣기·고치기 모두 권한 없음(42501)이다', async () => {
    await seedSettings()
    const beforeRows = await dumpOwn()
    await becomeAnon()
    expect(await outcome(() => db.query(`select * from public.${TABLE}`))).toBe('error 42501')
    expect(await outcome(() => send({ bit: B2 }))).toBe('error 42501')
    expect(await outcome(() => db.query(`update public.${TABLE} set bit = null`))).toBe('error 42501')
    expect(await dumpOwn()).toEqual(beforeRows)
  })
})

describe('AC-11403.3 관리자가 다른 의원을 보는 중(보기 ×)', SLOW, () => {
  it('AC-11403.3: 보는 중이면 보는 의원 줄도 내 줄도 안 보이고, 보는 중이 아니면 자기 줄만 그대로 보인다', async () => {
    await seedSettings()
    await become(A, VIEWING)
    expect(await labels()).toEqual([])
    await become(A)
    expect(await labels()).toEqual(['A'])
    // 남의 열쇠를 머리에 실어도 보는 중이 아니다(B는 관리자가 아님)
    await become(B, VIEWING)
    expect(await labels()).toEqual(['B'])
    await become(E, VIEWING)
    expect(await labels()).toEqual([])
  })

  it('AC-11403.3: 보는 중에는 넣기·upsert가 막히고(42501) 고치기는 0줄이다(줄 그대로)', async () => {
    // 내 병원 줄이 없을 때 넣기
    await become(A, VIEWING)
    expect(await outcome(() => send({ bit: B2 }))).toBe('error 42501')
    expect(await outcome(() => upsert({ uis: U2 }))).toBe('error 42501')
    expect(await dumpOwn()).toEqual([])
    // 줄이 있을 때
    await seedSettings()
    const beforeRows = await dumpOwn()
    await become(A, VIEWING)
    expect(await outcome(() => upsert({ bit: B2 }))).toBe('error 42501')
    expect(await outcome(() => upsert({ uis: U2 }))).toBe('error 42501')
    expect(await outcome(() => db.query(`update public.${TABLE} set bit = null`))).toBe('ok 0')
    expect(await outcome(() => db.query(`update public.${TABLE} set bit = null where hospital_id = $1`, [HB]))).toBe('ok 0')
    expect(await dumpOwn()).toEqual(beforeRows)
    // 보기를 멈추면(머리 없음) 내 병원 줄을 다시 쓴다
    await become(A)
    expect(await outcome(() => upsert({ bit: B2 }))).toBe('ok 1')
    expect((await settingsOf(HA))[0]).toMatchObject({ bit: B2, uis: U1 })
  })

  it('AC-11403.3: 끝난 보기 열쇠·12시간 지난 열쇠로는 보는 중이 아니다(자기 줄만)', async () => {
    await seedSettings()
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
