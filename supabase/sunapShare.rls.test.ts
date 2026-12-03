import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

// 수납일지 고친 칸 함께 보기 DB(spec sunap-share REQ-1101, design.md 3절, ADR-062): 고친 칸 하나마다 한 줄 sunap_edits ·
// 처음 마감 때 굳힌 그날 한 줄 sunap_fixed · 트리거 함수 둘(sunap_share_touch·sunap_share_prune).
// googleLink.rls.test.ts·sunap.rls.test.ts와 같은 방법: 진짜 Postgres(PGlite, WASM)에서 운영자가 SQL Editor에 붙일 migration 파일을
// **이 파일보다 앞 모든 migration**(파일 이름 차례) → 이 파일 → 이 파일 그대로 돌린다. 실제 Supabase에는 붙지 않는다.
// Supabase가 미리 갖춘 것(역할·auth·storage)만 흉내 내고, 요청 머리(PostgREST의 request.headers)는 set_config로 흉내 낸다.
// 90일 지우기는 DB의 한국 오늘을 세어 오늘−91·−90일 줄을 심어 본다. 병원·사람·메일·차트번호·금액·비고는 모두 지어낸 것이다
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const read = (rel: string) => readFileSync(fileOf(rel), 'utf-8')
const FILE_NAME = '20261203300000_sunap_share.sql'
// 이 파일보다 앞 이름의 migration 모두, 파일 이름 차례
const CHAIN_NAMES = readdirSync(fileOf('./migrations/'))
  .filter((name) => name.endsWith('.sql') && name < FILE_NAME)
  .sort()
const PATH = fileOf(`./migrations/${FILE_NAME}`)
// 파일이 아직 없으면 빈 글자로 돌아, 시험마다 '표·칸·함수가 없다'로 실패한다(무엇이 빠졌는지 시험별로 보인다)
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
const C = '00000000-0000-4000-8000-0000000000c1' // 승인 대기 병원 HC 원장
const R = '00000000-0000-4000-8000-0000000000e1' // 거절된 병원 HR 원장
const K = '00000000-0000-4000-8000-0000000000d9' // HA의 데스크(병원 줄 없음)
const E = '00000000-0000-4000-8000-0000000000e9' // 병원 줄도 데스크 줄도 없음
const USERS = [A, B, C, R, K, E]
const hospitalOf = (user: string) => `10000000-0000-4000-8000-${user.slice(-12)}`
const HA = hospitalOf(A)
const HB = hospitalOf(B)
const HC = hospitalOf(C)
const HR = hospitalOf(R)
const STATUS: Record<string, 'approved' | 'pending' | 'rejected'> = { [A]: 'approved', [B]: 'approved', [C]: 'pending', [R]: 'rejected' }
const EMAIL: Record<string, string> = {
  [A]: 'a-admin@fake.test',
  [B]: 'b-clinic@fake.test',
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

// ── 이 파일이 더하는 것(design.md 3절) ─────────────────────────────────────
const EDITS = 'sunap_edits'
const FIXED = 'sunap_fixed'
const NEW_TABLES = [EDITS, FIXED] as const
type NewTable = (typeof NEW_TABLES)[number]
const NEW_FUNCTIONS = ['sunap_share_touch()', 'sunap_share_prune()']
// PostgREST upsert의 onConflict(design.md 6절)
const CONFLICT: Record<NewTable, string> = { sunap_edits: 'hospital_id, work_date, chart, field', sunap_fixed: 'hospital_id, work_date' }
// 사용자가 보낼 수 있는 칸(넣기·고치기 같음). hospital_id·updated_at은 칸 권한이 없다
const WRITE: Record<NewTable, string[]> = { sunap_edits: ['work_date', 'chart', 'field', 'value'], sunap_fixed: ['work_date', 'late', 'fixed'] }
const FIELDS = ['cash', 'card', 'transfer', 'unpaid', 'block', 'pt', 'rsv', 'note'] as const
const MONEY = ['cash', 'card', 'transfer', 'unpaid'] as const
const OWNER_POLICY: Record<NewTable, string> = { sunap_edits: '승인된 내 병원 수납 고친 칸만', sunap_fixed: '승인된 내 병원 수납 고정값만' }
const DESK_POLICY: Record<NewTable, string> = { sunap_edits: '데스크 수납 고친 칸', sunap_fixed: '데스크 수납 고정값' }
const GUARD_POLICY = '보는 중에는 그 의원만 · 쓰기 없음'

// 칸 [이름, 타입, 비울 수 있음, 기본값] (design.md 3절)
const TZ = 'timestamp with time zone'
const MY_CLINIC = expect.stringMatching(/^(public\.)?my_clinic_hospital_id\(\)$/)
const COLUMNS: Record<NewTable, unknown[][]> = {
  sunap_edits: [
    ['hospital_id', 'uuid', 'NO', MY_CLINIC],
    ['work_date', 'date', 'NO', null],
    ['chart', 'text', 'NO', null],
    ['field', 'text', 'NO', null],
    ['value', 'jsonb', 'YES', null],
    ['updated_at', TZ, 'NO', 'now()'],
  ],
  sunap_fixed: [
    ['hospital_id', 'uuid', 'NO', MY_CLINIC],
    ['work_date', 'date', 'NO', null],
    ['late', 'boolean', 'NO', 'false'],
    ['fixed', 'jsonb', 'NO', "'{}'::jsonb"],
    ['updated_at', TZ, 'NO', 'now()'],
  ],
}
const PRIMARY: Record<NewTable, string> = {
  sunap_edits: 'PRIMARY KEY (hospital_id, work_date, chart, field)',
  sunap_fixed: 'PRIMARY KEY (hospital_id, work_date)',
}

// 정책 글자(빈칸을 하나로 줄여 견줌, revisitSync.rls.test.ts와 같다)
const MINE_QUAL = /^\(hospital_id = \( SELECT (public\.)?my_hospital_id\(\) AS my_hospital_id\)\)$/
const DESK_QUAL = /^\(hospital_id = \( SELECT (public\.)?my_desk_hospital_id\(\) AS my_desk_hospital_id\)\)$/
const GUARD_QUAL =
  /^\(\(\( SELECT (public\.)?admin_view_hospital_id\(\) AS admin_view_hospital_id\) IS NULL\) OR \(hospital_id = \( SELECT (public\.)?admin_view_hospital_id\(\) AS admin_view_hospital_id\)\)\)$/
const GUARD_CHECK = /^\(\( SELECT (public\.)?admin_view_hospital_id\(\) AS admin_view_hospital_id\) IS NULL\)$/

// ── 심는 값(모두 지어낸 것) ─────────────────────────────────────────────
const OLD = '2026-01-02T03:04:05.000Z' // 운영자가 트리거 없이 심는 옛 고친 시각
const CHART = '10231'
const CHART2 = '10232'
const FIXED_MAP = { [CHART]: 'inj', [CHART2]: 'unknown', '10233': 'none', '10234': 'kab12cd' }

let db: PGlite // 지금 사슬 → 이 파일 → 이 파일
let TODAY = '' // DB의 한국 오늘(YYYY-MM-DD)
type Shape = Awaited<ReturnType<typeof shapeOf>>
type Own = Awaited<ReturnType<typeof dumpOwn>>
let before: Shape
let first: Shape
let second: Shape
let firstOwn: Own
let secondOwn: Own

/** 한국 오늘에서 n일 뒤(앞이면 음수) 날 글자 */
function day(offset: number) {
  const d = new Date(`${TODAY}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + offset)
  return d.toISOString().slice(0, 10)
}
// 장부가 여는 날(오늘−62일 안) — 90일 지우기에 걸리지 않는다
const DAY = () => day(-1)
const DAY2 = () => day(-2)

/** 표마다 사용자가 보내는 한 줄(병원 칸 없이) */
function rowOf(table: NewTable, extra: Row = {}): Row {
  return table === EDITS
    ? { work_date: DAY(), chart: CHART, field: 'cash', value: 15000, ...extra }
    : { work_date: DAY(), late: false, fixed: FIXED_MAP, ...extra }
}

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

type Actor = 'owner' | 'desk' | 'other' | 'pending' | 'rejected' | 'none' | 'anon' | 'viewer'
async function act(actor: Actor) {
  if (actor === 'owner') await become(A)
  else if (actor === 'desk') await become(K)
  else if (actor === 'other') await become(B)
  else if (actor === 'pending') await become(C)
  else if (actor === 'rejected') await become(R)
  else if (actor === 'none') await become(E)
  else if (actor === 'anon') await becomeAnon()
  else await become(A, VIEWING)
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
function send(table: string, row: Row) {
  const columns = Object.keys(row).join(', ')
  return db.query<Row>(`insert into public.${table} (${columns}) select ${columns} from json_populate_record(null::public.${table}, $1::json)`, [
    JSON.stringify(row),
  ])
}

/** 지금 역할로 supabase-js upsert(body, { onConflict }) — 보낸 칸만 넣고, 겹치면 보낸 칸만 SET에 쓴다(hospital_id는 보내지 않는다) */
function upsert(table: NewTable, body: Row[]) {
  const keys = Object.keys(body[0] ?? {})
  const list = keys.join(', ')
  return db.query<Row>(
    `insert into public.${table} (${list}) select ${list} from json_populate_recordset(null::public.${table}, $1::json)
     on conflict (${CONFLICT[table]}) do update set ${keys.map((c) => `${c} = excluded.${c}`).join(', ')}`,
    [JSON.stringify(body)],
  )
}

/** 운영자가 줄 하나(RLS·칸 권한을 건너뛴다. 제약·트리거는 돈다 — 운영자는 병원이 없어 지우기 트리거가 아무것도 안 한다) */
async function put(table: NewTable, hospital: string, extra: Row = {}) {
  await operator()
  await send(table, { hospital_id: hospital, ...rowOf(table), ...extra })
}

/** 사용자·병원·관리자·데스크·보기 줄(운영자). 병원 줄을 따라 두 표 줄이 함께 비워진다 */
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

/** 운영자가 두 표에 그 병원 줄을 하나씩(모든 병원) */
async function seedAll(hospitals: string[] = [HA, HB, HC, HR]) {
  for (const hospital of hospitals) {
    await put(EDITS, hospital)
    await put(FIXED, hospital)
  }
}

/** 지금 역할로 그 표의 줄이 어느 병원 것인지(병원 글자, 줄마다) */
async function labels(table: string) {
  return (await rows(`select hospital_id from public.${table}`)).map((r) => LABEL[String(r.hospital_id)] ?? '?').sort()
}

/** 운영자 눈으로 본 두 표 전체(바뀌지 않았는지 견줄 때) */
async function dumpOwn() {
  await operator()
  return {
    edits: await rows(
      `select hospital_id, work_date::text as day, chart, field, value, updated_at::text as at from public.${EDITS} order by 1, 2, 3, 4`,
    ),
    fixed: await rows(`select hospital_id, work_date::text as day, late, fixed, updated_at::text as at from public.${FIXED} order by 1, 2`),
  }
}

/** 운영자 눈으로 본 그 병원 줄의 날짜(두 표, 날짜 차례) */
async function daysOf(hospital: string) {
  await operator()
  return {
    edits: (await rows(`select work_date::text as d from public.${EDITS} where hospital_id = $1 order by 1`, [hospital])).map((r) => r.d),
    fixed: (await rows(`select work_date::text as d from public.${FIXED} where hospital_id = $1 order by 1`, [hospital])).map((r) => r.d),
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
      `select conrelid::regclass::text as tbl, conname, contype, pg_get_constraintdef(oid) as def from pg_constraint
       where connamespace = 'public'::regnamespace order by 1, 2`,
    ),
    access: await q(
      `select c.relname, c.relrowsecurity, c.relforcerowsecurity, (select array_agg(item::text order by item::text) from unnest(c.relacl) item) as acl,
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
const runsAs = (acl: unknown, role: string) => ((acl as string[] | null) ?? []).some((item) => item.startsWith(`${role}=`) && /=[^/]*X/.test(item))
const isNewTable = (name: unknown) => (NEW_TABLES as readonly string[]).includes(bare(name))

beforeAll(async () => {
  db = await PGlite.create()
  TODAY = String((await rows(`select ((now() at time zone 'Asia/Seoul')::date)::text as d`))[0].d)
  await migrate(db)
  await resetData()
  before = await shapeOf(db)
  await db.exec(MIGRATION)
  first = await shapeOf(db)
  // 첫 실행 뒤 두 표에 줄을 심는다(고친 칸 줄의 고친 시각은 옛 값 — 고치면 트리거가 바꾸므로 넣을 때 적는다).
  // 두 번째 실행이 줄을 그대로 두는지 본다. 파일이 없으면 그 시험만 실패하게
  for (const hospital of [HA, HB]) {
    await put(EDITS, hospital, { updated_at: OLD }).catch(() => undefined)
    await put(FIXED, hospital).catch(() => undefined)
  }
  firstOwn = await dumpOwn().catch(() => ({ edits: [], fixed: [] }))
  await db.exec(MIGRATION)
  second = await shapeOf(db)
  secondOwn = await dumpOwn().catch(() => ({ edits: [], fixed: [] }))
}, 300_000)

afterAll(async () => {
  await db.close()
})

// 시험마다 빈 표에서 시작한다. 운영자(superuser)는 RLS를 건너뛴다
beforeEach(async () => {
  await resetData()
}, 60_000)

describe('AC-1101.1 파일 · 사슬 · 두 번 실행 · 표 모양', SLOW, () => {
  it('AC-1101.1: 시험 사슬은 이 파일보다 앞인 migration 모두이고, 이 파일이 있으며 줄 끝이 LF이고 머리 주석에 무엇·실행·먼저·두 번·관문·명세 번호가 있다', () => {
    for (const name of ['20261028000000_auth.sql', '20261116000000_sunap.sql', '20261118100000_desk_accounts.sql', '20261124000000_admin_view.sql']) {
      expect(CHAIN_NAMES, name).toContain(name)
    }
    expect(CHAIN_NAMES).not.toContain(FILE_NAME)
    expect(MIGRATION).not.toBe('')
    expect(MIGRATION).not.toContain('\r')
    const lines = MIGRATION.split('\n')
    const head = lines.slice(0, lines.findIndex((line) => !/^(--|\s*$)/.test(line))).join('\n')
    for (const word of [
      ...NEW_TABLES,
      'sunap_share_touch',
      'sunap_share_prune',
      'REQ-1101',
      'ADR-062',
      '운영자가 Supabase 관리 화면 → SQL Editor에 이 파일 전체를 붙여 한 번 실행한다',
      '20261118100000_desk_accounts.sql',
      '20261124000000_admin_view.sql',
      '두 번 붙여 넣어도 그대로다',
      '이 파일을 먼저 붙여 넣고 그다음 사이트에 올린다',
      '90일',
    ]) {
      expect(head, word).toContain(word)
    }
  })

  it('AC-1101.1: 두 번 돌려도 되는 문장만 쓴다(표는 if not exists, 함수·트리거는 or replace, 정책은 지우고 다시, 표·줄 지우기 없음)', () => {
    for (const table of NEW_TABLES) {
      expect((TOP.match(new RegExp(`create\\s+table\\s+if\\s+not\\s+exists\\s+public\\.${table}\\b`, 'gi')) ?? []).length, table).toBe(1)
    }
    expect(TOP).not.toMatch(/create\s+table\s+(?!if\s+not\s+exists)/i)
    expect(TOP).not.toMatch(/create\s+(unique\s+)?index\s+(?!if\s+not\s+exists)/i)
    expect(TOP).not.toMatch(/create\s+function/i)
    expect(TOP).not.toMatch(/create\s+(constraint\s+)?trigger/i)
    expect(TOP).not.toMatch(/^\s*(drop\s+(?!policy\s+if\s+exists)|truncate|delete)\b/im)
    // 앞 migration의 함수는 다시 만들지 않는다(글자·권한 그대로)
    expect(SQL).not.toMatch(/function\s+public\.(my_hospital_id|my_desk_hospital_id|my_clinic_hospital_id|admin_view_hospital_id)\b/i)
    // 이 파일은 새 표 둘만 고친다
    for (const [, target] of TOP.matchAll(/^\s*alter\s+table\s+(\S+)/gim)) expect(NEW_TABLES.map((t) => `public.${t}`)).toContain(target)
    // 정책을 만들기 전에 늘 같은 이름을 지운다
    const created = [...TOP.matchAll(/create\s+policy\s+"([^"]+)"\s+on\s+(\S+)/gi)]
    expect(created).toHaveLength(6)
    for (const [, name, table] of created) expect(TOP, `${table} ${name}`).toContain(`drop policy if exists "${name}" on ${table};`)
  })

  it.each(NEW_TABLES)('AC-1101.1: %s 표 권한은 public·anon·authenticated 모두 거둔 뒤에만 준다', (table) => {
    const revoke = TOP.search(new RegExp(`revoke all on table public\\.${table} from public, anon, authenticated;`))
    expect(revoke).toBeGreaterThanOrEqual(0)
    const grants = [...TOP.matchAll(new RegExp(`^grant [^;]+ on table public\\.${table} to [^;]+;`, 'gm'))]
    expect(grants.length).toBeGreaterThan(0)
    for (const grant of grants) expect(grant.index).toBeGreaterThan(revoke)
  })

  it('AC-1101.1: 두 번째 실행 뒤 표·칸·제약·정책·권한·함수·트리거 모양과 이미 있던 줄(고친 시각까지)이 첫 실행 뒤와 같다', () => {
    expect(second).toEqual(first)
    expect(firstOwn.edits).toHaveLength(2)
    expect(firstOwn.fixed).toHaveLength(2)
    for (const row of firstOwn.edits) expect(String(row.at)).toMatch(/^2026-01-02 /)
    expect(secondOwn).toEqual(firstOwn)
  })

  it('AC-1101.1: 앞 표·칸·제약·정책·권한·함수·트리거는 그대로이고 새 표 둘·함수 둘만 더해진다', () => {
    const drop = (shape: Shape) => ({
      columns: shape.columns.filter((c) => !isNewTable(c.table_name)),
      constraints: shape.constraints.filter((c) => !isNewTable(c.tbl)),
      access: shape.access.filter((t) => !isNewTable(t.relname)),
      indexes: shape.indexes.filter((i) => !isNewTable(i.tablename)),
      policies: shape.policies.filter((p) => !isNewTable(p.tablename)),
      triggers: shape.triggers.filter((t) => !isNewTable(t.tbl)),
      functions: shape.functions.filter((f) => !NEW_FUNCTIONS.includes(bare(f.fn))),
    })
    expect(drop(first)).toEqual(before)
    expect(first.access.filter((t) => isNewTable(t.relname)).map((t) => t.relname)).toEqual([...NEW_TABLES])
    expect(first.functions.filter((f) => NEW_FUNCTIONS.includes(bare(f.fn))).map((f) => bare(f.fn)).sort()).toEqual([...NEW_FUNCTIONS].sort())
  })

  it.each(NEW_TABLES)('AC-1101.1: 새 표 %s는 design.md 3절 칸이고 RLS 켜짐·anon·PUBLIC 권한 없음·authenticated는 읽기와 정해 둔 칸만이다', async (table) => {
    expect(first.columns.filter((c) => c.table_name === table).map((c) => [c.column_name, c.data_type, c.is_nullable, c.column_default])).toEqual(
      COLUMNS[table],
    )
    const access = first.access.find((t) => t.relname === table)
    expect(access?.relrowsecurity).toBe(true)
    const acl = (access?.acl as string[] | null) ?? []
    expect(acl.filter((item) => item.startsWith('anon=') || item.startsWith('='))).toEqual([])
    expect(acl.filter((item) => item.startsWith('authenticated=')).map((item) => item.replace(/^authenticated=([^/]*)\/.*$/, '$1'))).toEqual(['r'])
    for (const column of ((access?.columns as string[] | null) ?? []).map((c) => c.replace(/:.*$/, ''))) {
      const [privilege] = await rows(
        `select has_column_privilege('anon', $1, $2, 'SELECT') as anon_read,
                has_column_privilege('anon', $1, $2, 'INSERT') as anon_insert,
                has_column_privilege('anon', $1, $2, 'UPDATE') as anon_update,
                has_column_privilege('authenticated', $1, $2, 'SELECT') as can_read,
                has_column_privilege('authenticated', $1, $2, 'INSERT') as can_insert,
                has_column_privilege('authenticated', $1, $2, 'UPDATE') as can_update`,
        [`public.${table}`, column],
      )
      expect(privilege, `${table}.${column}`).toEqual({
        anon_read: false,
        anon_insert: false,
        anon_update: false,
        can_read: true,
        can_insert: WRITE[table].includes(column),
        can_update: WRITE[table].includes(column),
      })
    }
    for (const privilege of ['DELETE', 'TRUNCATE', 'TRIGGER', 'REFERENCES']) {
      const [found] = await rows(
        `select has_table_privilege('anon', $1, $2) as anon, has_table_privilege('authenticated', $1, $2) as auth`,
        [`public.${table}`, privilege],
      )
      expect(found, `${table} ${privilege}`).toEqual({ anon: false, auth: false })
    }
  })

  it.each(NEW_TABLES)('AC-1101.1: %s 기본 키는 design.md 3절이고, 바깥 키는 병원 표 하나(지우면 함께 지움)뿐이다', (table) => {
    const keys = first.constraints.filter((c) => bare(c.tbl) === table && ['p', 'f', 'u'].includes(String(c.contype)))
    expect(keys.map((c) => [c.contype, c.def]).sort()).toEqual([
      ['f', expect.stringMatching(/^FOREIGN KEY \(hospital_id\) REFERENCES (public\.)?hospitals\(id\) ON DELETE CASCADE$/)],
      ['p', PRIMARY[table]],
    ])
  })

  it.each(NEW_TABLES)("AC-1101.1: %s 정책은 원장·데스크(내 병원) 둘과 restrictive '보는 중에는 그 의원만 · 쓰기 없음' 하나뿐이다(보는 관리자 읽기 없음)", (table) => {
    const mine = first.policies.filter((p) => p.schemaname === 'public' && p.tablename === table)
    expect(mine.map((p) => p.policyname).sort()).toEqual([OWNER_POLICY[table], DESK_POLICY[table], GUARD_POLICY].sort())
    const owner = mine.find((p) => p.policyname === OWNER_POLICY[table])
    expect(owner).toMatchObject({ cmd: 'ALL', permissive: 'PERMISSIVE', roles: ['authenticated'] })
    expect(squash(owner?.qual)).toMatch(MINE_QUAL)
    expect(squash(owner?.with_check)).toMatch(MINE_QUAL)
    const desk = mine.find((p) => p.policyname === DESK_POLICY[table])
    expect(desk).toMatchObject({ cmd: 'ALL', permissive: 'PERMISSIVE', roles: ['authenticated'] })
    expect(squash(desk?.qual)).toMatch(DESK_QUAL)
    expect(squash(desk?.with_check)).toMatch(DESK_QUAL)
    const guard = mine.find((p) => p.policyname === GUARD_POLICY)
    expect(guard).toMatchObject({ cmd: 'ALL', permissive: 'RESTRICTIVE', roles: ['authenticated'] })
    expect(squash(guard?.qual)).toMatch(GUARD_QUAL)
    expect(squash(guard?.with_check)).toMatch(GUARD_CHECK)
  })

  it('AC-1101.1: 트리거는 표마다 고친 시각(before update · 줄마다)과 90일 지우기(after insert · 문장마다) 둘뿐이다', () => {
    const fn = (name: string) => `EXECUTE FUNCTION (public\\.)?${name}\\(\\)`
    for (const table of NEW_TABLES) {
      const defs = first.triggers.filter((t) => bare(t.tbl) === table).map((t) => [t.tgname, squash(t.def)])
      expect(defs, table).toEqual([
        [`${table}_prune`, expect.stringMatching(new RegExp(`AFTER INSERT ON public\\.${table} FOR EACH STATEMENT ${fn('sunap_share_prune')}$`))],
        [`${table}_touch`, expect.stringMatching(new RegExp(`BEFORE UPDATE ON public\\.${table} FOR EACH ROW ${fn('sunap_share_touch')}$`))],
      ])
    }
  })

  it('AC-1101.1: 트리거 함수 둘은 plpgsql·search_path 비움이고 지우기만 정의자 권한이며, public·anon·authenticated 누구도 부르지 못한다', () => {
    for (const [name, definer] of [
      ['sunap_share_touch()', false],
      ['sunap_share_prune()', true],
    ] as const) {
      const f = fnOf(first, name)
      expect(f, name).toMatchObject({ lang: 'plpgsql', result: 'trigger', definer, config: ['search_path=""'] })
      for (const role of ['anon', 'authenticated', '']) expect(runsAs(f?.acl, role), `${name} ${role || 'PUBLIC'}`).toBe(false)
    }
  })

  it('AC-1101.1: 병원 줄을 지우면 두 표의 그 병원 줄도 지워지고 다른 병원 줄은 그대로다', async () => {
    await seedAll([HA, HB])
    await operator()
    await db.query('delete from public.hospitals where id = $1', [HA])
    expect(await labels(EDITS)).toEqual(['B'])
    expect(await labels(FIXED)).toEqual(['B'])
  })
})

describe('AC-1101.2 권한 — 원장·데스크는 내 병원 줄, 나머지는 0줄·거부, 지우기 없음', SLOW, () => {
  it.each(NEW_TABLES)('AC-1101.2: %s 읽기 — 원장·데스크는 내 병원 줄, 다른 병원은 자기 줄, 대기·거절·병원 없음은 0줄, anon은 거부(42501)다', async (table) => {
    await seedAll()
    const seen: Record<string, string[] | string> = {}
    for (const actor of ['owner', 'desk', 'other', 'pending', 'rejected', 'none', 'anon'] as Actor[]) {
      await act(actor)
      try {
        seen[actor] = await labels(table)
      } catch (error) {
        seen[actor] = `error ${(error as { code?: string }).code}`
      }
    }
    expect(seen).toEqual({ owner: ['A'], desk: ['A'], other: ['B'], pending: [], rejected: [], none: [], anon: 'error 42501' })
  })

  it('AC-1101.2: 원장이 고친 칸을 upsert(onConflict hospital_id,work_date,chart,field)로 넣고 같은 칸을 다시 보내면 그 줄 하나가 바뀐다', async () => {
    await become(A)
    expect(
      await outcome(() =>
        upsert(EDITS, [
          { work_date: DAY(), chart: CHART, field: 'cash', value: 15000 },
          { work_date: DAY(), chart: CHART, field: 'note', value: '가짜 비고' },
          { work_date: DAY(), chart: CHART2, field: 'block', value: true },
        ]),
      ),
    ).toBe('ok 3')
    expect(
      await outcome(() =>
        upsert(EDITS, [
          { work_date: DAY(), chart: CHART, field: 'cash', value: 20000 },
          { work_date: DAY(), chart: CHART2, field: 'block', value: null },
        ]),
      ),
    ).toBe('ok 2')
    expect(await rows(`select hospital_id, work_date::text as day, chart, field, value from public.${EDITS} order by chart, field`)).toEqual([
      { hospital_id: HA, day: DAY(), chart: CHART, field: 'cash', value: 20000 },
      { hospital_id: HA, day: DAY(), chart: CHART, field: 'note', value: '가짜 비고' },
      { hospital_id: HA, day: DAY(), chart: CHART2, field: 'block', value: null },
    ])
  })

  it('AC-1101.2: 원장이 고정값을 upsert(onConflict hospital_id,work_date)로 넣고 다시 보내면 그날 줄 하나가 바뀐다', async () => {
    await become(A)
    expect(await outcome(() => upsert(FIXED, [{ work_date: DAY(), late: false, fixed: FIXED_MAP }]))).toBe('ok 1')
    expect(await outcome(() => upsert(FIXED, [{ work_date: DAY(), late: true, fixed: { [CHART]: 'visit' } }]))).toBe('ok 1')
    expect(await rows(`select hospital_id, work_date::text as day, late, fixed from public.${FIXED}`)).toEqual([
      { hospital_id: HA, day: DAY(), late: true, fixed: { [CHART]: 'visit' } },
    ])
  })

  it.each(NEW_TABLES)('AC-1101.2: 데스크가 %s에 넣은 줄의 hospital_id는 그 병원(HA)이고, 원장이 넣은 줄을 데스크가 upsert로 고친다(줄 하나)', async (table) => {
    await become(K)
    expect(await outcome(() => upsert(table, [rowOf(table)]))).toBe('ok 1')
    await operator()
    expect((await rows(`select hospital_id from public.${table}`)).map((r) => r.hospital_id)).toEqual([HA])
    await become(A)
    const change = table === EDITS ? { value: 777 } : { late: true }
    expect(await outcome(() => upsert(table, [rowOf(table, change)]))).toBe('ok 1')
    await become(K)
    expect(await outcome(() => upsert(table, [rowOf(table, table === EDITS ? { value: 888 } : { late: false })]))).toBe('ok 1')
    await operator()
    const found = await rows(`select hospital_id, ${table === EDITS ? 'value' : 'late'} as v from public.${table}`)
    expect(found).toEqual([{ hospital_id: HA, v: table === EDITS ? 888 : false }])
  })

  it.each(NEW_TABLES)('AC-1101.2: 다른 병원 원장은 %s에서 HA 줄을 못 보고 고쳐도 0줄이며, 같은 열쇠 upsert는 자기 병원 줄만 만든다', async (table) => {
    await put(table, HA)
    const before = await dumpOwn()
    await become(B)
    expect(await rows(`select * from public.${table} where hospital_id = $1`, [HA])).toEqual([])
    const set = table === EDITS ? `value = '1'::jsonb` : 'late = true'
    expect(await outcome(() => db.query(`update public.${table} set ${set}`))).toBe('ok 0')
    expect(await outcome(() => db.query(`update public.${table} set ${set} where hospital_id = $1`, [HA]))).toBe('ok 0')
    expect(await outcome(() => upsert(table, [rowOf(table)]))).toBe('ok 1')
    await operator()
    const after = await dumpOwn()
    const key = table === EDITS ? 'edits' : 'fixed'
    expect(after[key].filter((r) => r.hospital_id === HA)).toEqual(before[key])
    expect(after[key].filter((r) => r.hospital_id === HB)).toHaveLength(1)
  })

  it.each(['pending', 'rejected', 'none'] as Actor[])('AC-1101.2: %s 사용자는 두 표에 넣지 못하고(42501) 고쳐도 0줄이며 줄은 그대로다', async (actor) => {
    await seedAll()
    const before = await dumpOwn()
    await act(actor)
    for (const table of NEW_TABLES) {
      expect(await outcome(() => send(table, rowOf(table))), `${table} 넣기`).toBe('error 42501')
      expect(await outcome(() => upsert(table, [rowOf(table, { work_date: DAY2() })])), `${table} upsert`).toBe('error 42501')
      expect(await outcome(() => db.query(`update public.${table} set work_date = $1`, [DAY2()])), `${table} 고치기`).toBe('ok 0')
    }
    expect(await dumpOwn()).toEqual(before)
  })

  it('AC-1101.2: anon은 두 표 모두 읽기·넣기·고치기·지우기가 권한 없음(42501)이고 줄은 그대로다', async () => {
    await seedAll()
    const before = await dumpOwn()
    await becomeAnon()
    for (const table of NEW_TABLES) {
      expect(await outcome(() => db.query(`select * from public.${table}`)), `${table} 읽기`).toBe('error 42501')
      expect(await outcome(() => send(table, rowOf(table))), `${table} 넣기`).toBe('error 42501')
      expect(await outcome(() => db.query(`update public.${table} set work_date = $1`, [DAY2()])), `${table} 고치기`).toBe('error 42501')
      expect(await outcome(() => db.query(`delete from public.${table}`)), `${table} 지우기`).toBe('error 42501')
    }
    expect(await dumpOwn()).toEqual(before)
  })

  it.each(['owner', 'desk', 'other', 'pending', 'rejected', 'none', 'viewer'] as Actor[])(
    'AC-1101.2: %s는 두 표 어느 줄도 지울 수 없다(지우기 권한 없음 → 42501)',
    async (actor) => {
      await seedAll()
      const before = await dumpOwn()
      await act(actor)
      for (const table of NEW_TABLES) {
        expect(await outcome(() => db.query(`delete from public.${table}`)), `${table}`).toBe('error 42501')
        expect(await outcome(() => db.query(`delete from public.${table} where work_date = $1`, [DAY()])), `${table} 날짜`).toBe('error 42501')
      }
      expect(await dumpOwn()).toEqual(before)
    },
  )
})

describe('AC-1101.3 값 제약', SLOW, () => {
  const edit = (field: string, value: unknown, extra: Row = {}) => ({ work_date: DAY(), chart: CHART, field, value, ...extra })

  it('AC-1101.3: 칸마다 맞는 값은 들어간다(금액 0·99,999,999 · 참/거짓 · 예약 none·inj·visit·etc·k+6자 · 비고 1자·100자 · 차트 1자·20자)', async () => {
    const goods: Row[] = [
      ...MONEY.flatMap((field) => [edit(field, 0, { chart: `m0-${field}` }), edit(field, 99_999_999, { chart: `m9-${field}` })]),
      edit('block', true),
      edit('block', false, { chart: CHART2 }),
      edit('pt', true),
      edit('pt', false, { chart: CHART2 }),
      ...['none', 'inj', 'visit', 'etc', 'kab12cd', 'k000000'].map((kind, i) => edit('rsv', kind, { chart: `r${i}` })),
      edit('note', '가'),
      edit('note', '가'.repeat(100), { chart: CHART2 }),
      edit('cash', 1, { chart: '1' }),
      edit('cash', 1, { chart: '가'.repeat(20) }),
    ]
    for (const good of goods) {
      await become(A)
      expect(await outcome(() => send(EDITS, good)), JSON.stringify(good).slice(0, 80)).toBe('ok 1')
    }
    await operator()
    expect(await rows(`select count(*)::int as n from public.${EDITS}`)).toEqual([{ n: goods.length }])
  })

  it.each(FIELDS)('AC-1101.3: 값이 null(지운 칸)이면 %s 칸이어도 들어간다', async (field) => {
    await become(A)
    expect(await outcome(() => send(EDITS, edit(field, null)))).toBe('ok 1')
    await operator()
    expect(await rows(`select field, value from public.${EDITS}`)).toEqual([{ field, value: null }])
  })

  it.each(['name', '', 'CASH', 'memo', 'phone'])('AC-1101.3: 칸 이름 %j는 여덟 칸 밖이라 거부(23514)된다(값이 null이어도)', async (field) => {
    await become(A)
    expect(await outcome(() => send(EDITS, edit(field, 1)))).toBe('error 23514')
    expect(await outcome(() => send(EDITS, edit(field, null)))).toBe('error 23514')
  })

  const badMoney: [string, unknown][] = [
    ['−1', -1],
    ['100000000', 100_000_000],
    ['1.5', 1.5],
    ['글자 "1000"', '1000'],
    ['참', true],
  ]
  it.each(MONEY.flatMap((field) => badMoney.map(([name, value]) => [field, name, value] as const)))(
    'AC-1101.3: 금액 칸 %s에 %s는 거부(23514)된다',
    async (field, _name, value) => {
      await become(A)
      expect(await outcome(() => send(EDITS, edit(field, value)))).toBe('error 23514')
    },
  )

  it.each([
    ['block', 'true'],
    ['pt', 'true'],
    ['block', 1],
    ['pt', 0],
  ] as const)('AC-1101.3: %s 칸에 %j(참/거짓 아님)는 거부(23514)된다', async (field, value) => {
    await become(A)
    expect(await outcome(() => send(EDITS, edit(field, value)))).toBe('error 23514')
  })

  it.each(['unknown', 'kabc', 'k1234567', 'INJ', 'Kab12cd', '', 1, true] as const)('AC-1101.3: 예약 칸에 %j는 거부(23514)된다', async (value) => {
    await become(A)
    expect(await outcome(() => send(EDITS, edit('rsv', value)))).toBe('error 23514')
  })

  it.each([
    ['빈 글', ''],
    ['101자', '가'.repeat(101)],
    ['숫자', 5],
    ['참', true],
  ] as const)('AC-1101.3: 비고 칸에 %s는 거부(23514)된다', async (_name, value) => {
    await become(A)
    expect(await outcome(() => send(EDITS, edit('note', value)))).toBe('error 23514')
  })

  it.each([
    ['빈 글', ''],
    ['21자', '1'.repeat(21)],
    ['탭', '102\t31'],
    ['줄바꿈', '10231\n'],
    ['제어 문자', '10\u000131'],
  ] as const)('AC-1101.3: 차트번호가 %s이면 거부(23514)된다', async (_name, chart) => {
    await become(A)
    expect(await outcome(() => send(EDITS, edit('cash', 1, { chart })))).toBe('error 23514')
  })

  it('AC-1101.3: 고칠 때도 같은 제약이다(금액 글자·예약 unknown·비고 101자 → 23514)', async () => {
    await put(EDITS, HA)
    await become(A)
    expect(await outcome(() => db.query(`update public.${EDITS} set value = '"1000"'::jsonb`))).toBe('error 23514')
    expect(await outcome(() => db.query(`update public.${EDITS} set field = 'rsv', value = '"unknown"'::jsonb`))).toBe('error 23514')
    expect(await outcome(() => db.query(`update public.${EDITS} set field = 'note', value = to_jsonb(repeat('가', 101))`))).toBe('error 23514')
    expect(await outcome(() => db.query(`update public.${EDITS} set field = 'note', value = to_jsonb(repeat('가', 100))`))).toBe('ok 1')
  })

  it.each([
    ['배열', []],
    ['글자', 'inj'],
    ['숫자', 1],
  ] as const)('AC-1101.3: 고정값 fixed가 객체가 아니면(%s) 거부(23514)된다', async (_name, fixed) => {
    await become(A)
    expect(await outcome(() => send(FIXED, { work_date: DAY(), late: false, fixed }))).toBe('error 23514')
  })

  it('AC-1101.3: 고정값 fixed가 60,001바이트면 거부(23514)되고 60,000바이트는 들어간다', async () => {
    await operator()
    const [{ n }] = await rows(`select octet_length('{"c": ""}'::jsonb::text) as n`)
    const sized = (bytes: number) => ({ c: 'a'.repeat(bytes - (n as number)) })
    expect(await rows(`select octet_length($1::jsonb::text) as n`, [JSON.stringify(sized(60_001))])).toEqual([{ n: 60_001 }])
    await become(A)
    expect(await outcome(() => send(FIXED, { work_date: DAY(), late: false, fixed: sized(60_001) }))).toBe('error 23514')
    expect(await outcome(() => send(FIXED, { work_date: DAY(), late: false, fixed: sized(60_000) }))).toBe('ok 1')
  })
})

describe('AC-1101.4 고친 시각 updated_at · 보낼 수 없는 칸', SLOW, () => {
  const fresh = (table: NewTable) => rows(`select updated_at > now() - interval '1 minute' and updated_at <= now() as fresh from public.${table}`)

  it.each(NEW_TABLES)('AC-1101.4: %s에 넣으면 DB가 지금 시각을 적는다', async (table) => {
    await become(K)
    expect(await outcome(() => upsert(table, [rowOf(table)]))).toBe('ok 1')
    await operator()
    expect(await fresh(table)).toEqual([{ fresh: true }])
  })

  it.each(NEW_TABLES)('AC-1101.4: %s를 upsert로 고치거나 그냥 고쳐도 고친 시각이 새로 적힌다', async (table) => {
    await put(table, HA, { updated_at: OLD })
    await operator()
    expect(await rows(`select updated_at = $1::timestamptz as old from public.${table}`, [OLD])).toEqual([{ old: true }])
    await become(A)
    expect(await outcome(() => upsert(table, [rowOf(table, table === EDITS ? { value: 1 } : { late: true })]))).toBe('ok 1')
    await operator()
    expect(await fresh(table)).toEqual([{ fresh: true }])
    await db.query(`update public.${table} set updated_at = $1`, [OLD])
    await become(K)
    expect(await outcome(() => db.query(`update public.${table} set work_date = work_date`))).toBe('ok 1')
    await operator()
    expect(await fresh(table)).toEqual([{ fresh: true }])
  })

  it.each(NEW_TABLES.flatMap((table) => (['owner', 'desk'] as Actor[]).map((actor) => [table, actor] as const)))(
    'AC-1101.4: %s — %s는 updated_at·hospital_id를 넣거나 고칠 수 없다(칸 권한 없음 → 42501)',
    async (table, actor) => {
      await put(table, HA)
      const before = await dumpOwn()
      await act(actor)
      expect(await outcome(() => send(table, rowOf(table, { work_date: DAY2(), updated_at: OLD }))), '넣기 updated_at').toBe('error 42501')
      expect(await outcome(() => send(table, rowOf(table, { work_date: DAY2(), hospital_id: HA }))), '넣기 hospital_id').toBe('error 42501')
      expect(await outcome(() => upsert(table, [{ ...rowOf(table), updated_at: OLD }])), 'upsert updated_at').toBe('error 42501')
      expect(await outcome(() => upsert(table, [{ ...rowOf(table), hospital_id: HA }])), 'upsert hospital_id').toBe('error 42501')
      expect(await outcome(() => db.query(`update public.${table} set updated_at = $1`, [OLD])), '고치기 updated_at').toBe('error 42501')
      expect(await outcome(() => db.query(`update public.${table} set hospital_id = $1`, [HB])), '고치기 hospital_id').toBe('error 42501')
      expect(await dumpOwn()).toEqual(before)
    },
  )
})

describe('AC-1101.5 90일 지우기', SLOW, () => {
  /** 운영자가 HA·HB 두 표에 오늘−91·−90일 줄을 심는다 */
  async function seedOld() {
    for (const hospital of [HA, HB]) {
      for (const offset of [-91, -90]) {
        await put(EDITS, hospital, { work_date: day(offset) })
        await put(FIXED, hospital, { work_date: day(offset) })
      }
    }
  }

  it('AC-1101.5: 시험 날짜가 맞다 — 오늘−90일은 한국 오늘에서 90일 앞이고 운영자가 심은 줄은 지워지지 않는다', async () => {
    await seedOld()
    expect(TODAY).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    const [{ gap }] = await rows(`select ((now() at time zone 'Asia/Seoul')::date - $1::date) as gap`, [day(-90)])
    expect(gap).toBe(90)
    expect(await daysOf(HA)).toEqual({ edits: [day(-91), day(-90)], fixed: [day(-91), day(-90)] })
  })

  it.each([
    ['데스크', 'desk', EDITS],
    ['원장', 'owner', FIXED],
  ] as const)('AC-1101.5: %s가 %s에 넣으면 내 병원의 오늘−91일 줄만 두 표에서 지워지고 오늘−90일 줄·다른 병원 줄은 남는다', async (_who, actor, table) => {
    await seedOld()
    await act(actor)
    expect(await outcome(() => send(table, rowOf(table)))).toBe('ok 1')
    const mine = await daysOf(HA)
    expect(mine.edits).toEqual(table === EDITS ? [day(-90), DAY()] : [day(-90)])
    expect(mine.fixed).toEqual(table === FIXED ? [day(-90), DAY()] : [day(-90)])
    expect(await daysOf(HB)).toEqual({ edits: [day(-91), day(-90)], fixed: [day(-91), day(-90)] })
  })

  it.each(NEW_TABLES)('AC-1101.5: %s upsert가 이미 있는 줄만 고쳐도(넣는 줄 0) 지우기가 돈다', async (table) => {
    await seedOld()
    await put(table, HA)
    await become(A)
    expect(await outcome(() => upsert(table, [rowOf(table, table === EDITS ? { value: 2 } : { late: true })]))).toBe('ok 1')
    expect(await daysOf(HA)).toEqual({
      edits: table === EDITS ? [day(-90), DAY()] : [day(-90)],
      fixed: table === FIXED ? [day(-90), DAY()] : [day(-90)],
    })
    expect((await daysOf(HB)).edits).toEqual([day(-91), day(-90)])
  })

  it('AC-1101.5: 넣지 못한 사람(승인 대기·보는 관리자)은 아무 줄도 지우지 못한다', async () => {
    await seedOld()
    const before = await dumpOwn()
    for (const actor of ['pending', 'viewer'] as Actor[]) {
      await act(actor)
      for (const table of NEW_TABLES) expect(await outcome(() => send(table, rowOf(table))), `${actor} ${table}`).toBe('error 42501')
    }
    expect(await dumpOwn()).toEqual(before)
  })

  it.each(['owner', 'desk', 'anon'] as Actor[])('AC-1101.5: %s는 지우기·고친 시각 함수를 바로 부를 수 없다(42501)', async (actor) => {
    await seedOld()
    const before = await dumpOwn()
    for (const fn of NEW_FUNCTIONS) {
      await act(actor)
      expect(await outcome(() => db.query(`select public.${fn}`)), fn).toBe('error 42501')
    }
    expect(await dumpOwn()).toEqual(before)
  })
})

describe('AC-1101.6 관리자가 다른 의원을 보는 중', SLOW, () => {
  it('AC-1101.6: 시험 머리가 맞다 — 보는 중이면 admin_view_hospital_id()가 HB, 아니면 null이다', async () => {
    await become(A, VIEWING)
    expect(await rows(`select public.admin_view_hospital_id() as h`)).toEqual([{ h: HB }])
    await become(A)
    expect(await rows(`select public.admin_view_hospital_id() as h`)).toEqual([{ h: null }])
  })

  it.each(NEW_TABLES)('AC-1101.6: 보는 중이면 %s의 보는 의원 줄도 내 병원 줄도 0줄이고, 넣기·upsert는 거부(42501)·고치기는 0줄이다', async (table) => {
    await seedAll([HA, HB])
    const before = await dumpOwn()
    await become(A, VIEWING)
    expect(await labels(table)).toEqual([])
    expect(await outcome(() => send(table, rowOf(table, { work_date: DAY2() })))).toBe('error 42501')
    expect(await outcome(() => upsert(table, [rowOf(table)]))).toBe('error 42501')
    const set = table === EDITS ? `value = '1'::jsonb` : 'late = true'
    expect(await outcome(() => db.query(`update public.${table} set ${set}`))).toBe('ok 0')
    expect(await outcome(() => db.query(`update public.${table} set ${set} where hospital_id = $1`, [HB]))).toBe('ok 0')
    expect(await dumpOwn()).toEqual(before)
  })

  it.each(NEW_TABLES)('AC-1101.6: 보는 중이 아니면 같은 관리자(HA 원장)가 %s의 내 병원 줄을 읽고 upsert한다(정책이 아무것도 바꾸지 않음)', async (table) => {
    await seedAll([HA, HB])
    await become(A)
    expect(await labels(table)).toEqual(['A'])
    expect(await outcome(() => upsert(table, [rowOf(table, table === EDITS ? { value: 3 } : { late: true })]))).toBe('ok 1')
    expect(await outcome(() => send(table, rowOf(table, { work_date: DAY2() })))).toBe('ok 1')
    expect(await labels(table)).toEqual(['A', 'A'])
  })
})
