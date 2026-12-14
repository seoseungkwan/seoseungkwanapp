import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

// 가입 승인 목록 숨기기 · 의원 삭제 DB(spec clinic-remove REQ-13601~13603, design.md §1).
// consulting.rls.test.ts와 같은 방법: 진짜 Postgres(PGlite, WASM)에서 **앞 모든 migration** → 이 파일 → 이 파일(두 번)을 돌린다. 실제 Supabase에는 붙지 않는다.
// 삭제는 의원 번호가 든 모든 표에 줄을 하나씩 채워 놓고 지운다(채우기만 CHECK를 뺀 사본에서 한다 — 외래 키와 트리거는 운영 그대로).
// 사람 · 병원 · 메일은 모두 지어낸 것이다
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const read = (rel: string) => readFileSync(fileOf(rel), 'utf-8')
const FILE_NAME = '20261214200000_clinic_remove.sql'
const CHAIN_NAMES = readdirSync(fileOf('./migrations/'))
  .filter((name) => name.endsWith('.sql') && name < FILE_NAME)
  .sort()
// 이 파일 뒤에 더해진 migration도 돌린다: 의원 번호 칸이 있는 새 표가 삭제 때 함께 지워지게 이어졌는지 보려고(ADR-085)
const LATER_NAMES = readdirSync(fileOf('./migrations/'))
  .filter((name) => name.endsWith('.sql') && name > FILE_NAME)
  .sort()
const PATH = fileOf(`./migrations/${FILE_NAME}`)
// 파일이 아직 없으면 빈 글자로 돌아, 시험마다 '표 · 함수가 없다'로 실패한다
const MIGRATION = existsSync(PATH) ? readFileSync(PATH, 'utf-8') : ''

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

const OP = '00000000-0000-4000-8000-0000000000ff' // 관리자 여럿 migration이 주 관리자로 정하는 운영자
const MULTI_ADMIN_SEED = `
  insert into auth.users (id, email, raw_app_meta_data) values ('${OP}', 'op@fake.test', '{"providers": ["google"]}');
  insert into public.admins (user_id) values ('${OP}');
`

// ── 사람과 의원 ──────────────────────────────────────────────────────────
const A = '00000000-0000-4000-8000-0000000000a1' // 주 관리자, 의원 HA 원장
const G = '00000000-0000-4000-8000-0000000000a2' // 다른 관리자, 의원 HG 원장
const B = '00000000-0000-4000-8000-0000000000b1' // 지울 의원 HB 원장
const D = '00000000-0000-4000-8000-0000000000b3' // 남을 의원 HD 원장
const C = '00000000-0000-4000-8000-0000000000c1' // 승인 대기 HC
const R = '00000000-0000-4000-8000-0000000000e1' // 거절된 HR
const K = '00000000-0000-4000-8000-0000000000d9' // HB의 데스크
const USERS = [A, G, B, D, C, R, K]
const STATUS: Record<string, string> = { [A]: 'approved', [G]: 'approved', [B]: 'approved', [D]: 'approved', [C]: 'pending', [R]: 'rejected' }
const NAME: Record<string, string> = { [A]: '가짜병원에이', [G]: '가짜병원지', [B]: '가짜병원비', [D]: '가짜병원디', [C]: '가짜병원씨', [R]: '가짜병원알' }
const hospitalOf = (user: string) => `10000000-0000-4000-8000-${user.slice(-12)}`
const [HA, HG, HB, HD, HC, HR] = [A, G, B, D, C, R].map(hospitalOf) as [string, string, string, string, string, string]
const NOWHERE = '10000000-0000-4000-8000-000000000999'
const emailOf = (user: string) => `u${user.slice(-2)}@fake.test`
const NOT_OWNERS: [string, string][] = [['다른 관리자', G], ['지울 의원 원장', B], ['다른 의원 원장', D], ['승인 대기 원장', C], ['데스크', K]]
const NOT_ADMINS = NOT_OWNERS.filter(([, user]) => user !== G)

type Row = Record<string, unknown>
const SLOW = { timeout: 180_000 }
const DENIED = 'error 42501'
const BAD = 'error 22023'
const FNS = ['admin_hidden_hospitals()', 'set_hospital_hidden(uuid,boolean)', 'admin_delete_hospital(uuid,text)', 'deleted_hospital_file(text)']
const BUCKETS = ['form-backgrounds', 'clinic-logos', 'staff-files', 'inventory-photos', 'location-photos']

let db: PGlite
let first: Awaited<ReturnType<typeof shapeOf>>
let second: Awaited<ReturnType<typeof shapeOf>>
let keptHidden: Row[] = []

async function operator() {
  await db.exec('reset role; reset request.jwt.claims; reset request.headers')
}
async function become(user: string) {
  await operator()
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: user, email: emailOf(user) })])
  await db.exec('set role authenticated')
}
async function becomeAnon() {
  await operator()
  await db.exec('set role anon')
}
const rows = async (sql: string, params: unknown[] = []) => (await db.query<Row>(sql, params)).rows
async function outcome(sql: string, params: unknown[] = []) {
  try {
    await db.query(sql, params)
    return 'ok'
  } catch (error) {
    return `error ${(error as { code?: string }).code}`
  }
}
const hide = (id: string | null, on: boolean | null = true) => outcome('select public.set_hospital_hidden($1::uuid, $2::boolean)', [id, on])
const remove = (id: string | null, name: string | null) => outcome('select public.admin_delete_hospital($1::uuid, $2::text)', [id, name])
const hiddenIds = async () => (await rows('select hospital_id from public.admin_hidden_hospitals() order by 1')).map((r) => r.hospital_id)

// 이 파일이 손댈 수 있는 것 전부(표 · 제약 · 권한 · 정책 · 함수)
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

/** public의 보통 표와 칸 */
async function tablesOf() {
  const cols = await rows(
    `select c.table_name, c.column_name, c.data_type, c.udt_name, c.is_generated, c.is_identity from information_schema.columns c
       join pg_tables t on t.schemaname = 'public' and t.tablename = c.table_name where c.table_schema = 'public' order by 1, c.ordinal_position`,
  )
  const map = new Map<string, Row[]>()
  for (const col of cols) map.set(String(col.table_name), [...(map.get(String(col.table_name)) ?? []), col])
  return map
}
/** 의원 번호로 세는 표(지운 기록 표는 일부러 번호가 남는다) */
const clinicTables = async () => [...(await tablesOf())].filter(([name, cols]) => name !== 'deleted_hospitals' && cols.some((c) => c.column_name === 'hospital_id')).map(([name]) => name)
async function countsFor(hospital: string) {
  await operator()
  const out: Record<string, number> = {}
  for (const name of await clinicTables()) out[name] = Number((await rows(`select count(*)::int as n from public."${name}" where hospital_id = $1`, [hospital]))[0]!.n)
  return out
}

/** 칸 모양에 맞는 지어낸 값. uuid는 의원마다 하나라 (의원, 물품) 같은 묶음 외래 키도 서로 맞는다 */
function valueOf(col: Row, user: string, n: number): unknown {
  const name = String(col.column_name)
  const type = String(col.data_type)
  if (name === 'hospital_id') return hospitalOf(user)
  if (['user_id', 'owner_id', 'author_id', 'uploaded_by', 'created_by', 'updated_by', 'deleted_by'].includes(name)) return user
  if (type === 'uuid') return `30000000-0000-4000-8000-${user.slice(-12)}`
  if (type === 'date') return new Date().toISOString().slice(0, 10)
  if (type.startsWith('timestamp')) return new Date().toISOString()
  if (type.startsWith('time')) return '10:00'
  if (type === 'boolean') return true
  if (type === 'jsonb' || type === 'json') return '{}'
  if (type === 'ARRAY') return []
  if (['smallint', 'integer', 'bigint', 'numeric', 'real', 'double precision'].includes(type)) return n
  return `x${user.slice(-2)}${n}`
}
async function put(table: string, row: Row) {
  const keys = Object.keys(row)
  await db.query(`insert into public."${table}" (${keys.map((k) => `"${k}"`).join(', ')}) values (${keys.map((_, i) => `$${i + 1}`).join(', ')})`, keys.map((k) => row[k]))
}
/** 의원 번호가 든 모든 표에 한 줄씩. 채우는 동안만 트리거 · 외래 키를 멈춘다(지울 때는 모두 켜져 있다) */
async function fill(user: string) {
  const tables = await tablesOf()
  await db.exec('set session_replication_role = replica')
  for (const name of await clinicTables()) {
    const cols = tables.get(name)!.filter((c) => c.is_generated === 'NEVER' && c.is_identity === 'NO')
    const row = Object.fromEntries(cols.map((c) => [String(c.column_name), valueOf(c, user, 1)]))
    if (name === 'hidden_hospitals' && user === A) continue
    if (name === 'hospital_members') row.email = user === B ? emailOf(K) : `desk${user.slice(-2)}@fake.test`
    if (name === 'calendar_allday') {
      // 휴가 줄 · 메모 줄은 지울 때 구글 지움 줄을 남기는 트리거가 있다
      await put(name, { ...row, id: `31000000-0000-4000-8000-${user.slice(-12)}`, type: 'memo', staff_id: null, g_event_id: `memo${user.slice(-2)}` })
      row.type = 'off'
      row.part = null
    }
    await put(name, row)
  }
  await db.exec('set session_replication_role = origin')
}

async function seed() {
  await operator()
  await db.exec('set session_replication_role = origin') // 채우다 실패한 시험 뒤에도 외래 키 · 트리거가 켜져 있게
  await db.exec('truncate auth.users cascade; truncate storage.objects')
  if (MIGRATION !== '') await db.exec('truncate public.deleted_hospitals')
  for (const user of USERS) {
    await db.query('insert into auth.users (id, email) values ($1, $2)', [user, emailOf(user)])
    if (STATUS[user] === undefined) continue
    await put('hospitals', { id: hospitalOf(user), owner_id: user, name: NAME[user], applicant_name: '가짜신청자', email: emailOf(user), status: STATUS[user] })
  }
  await db.query('insert into public.admins (user_id, is_owner) values ($1, true), ($2, false)', [A, G])
}
const addFile = (bucket: string, name: string) => db.query('insert into storage.objects (bucket_id, name, owner) values ($1, $2, null)', [bucket, name])
const filesSeen = async () => (await rows('select bucket_id, name from storage.objects order by 1, 2')).map((r) => `${r.bucket_id}:${r.name}`)

beforeAll(async () => {
  db = await PGlite.create()
  await db.exec(SUPABASE_MOCK)
  await db.exec(STORAGE_MOCK)
  for (const name of CHAIN_NAMES) {
    if (name === '20261122000000_multi_admin.sql') await db.exec(MULTI_ADMIN_SEED)
    await db.exec(read(`./migrations/${name}`))
  }
  await db.exec(MIGRATION)
  first = await shapeOf(db)
  await seed()
  if (MIGRATION !== '') await db.query('insert into public.hidden_hospitals (hospital_id) values ($1)', [HD])
  await db.exec(MIGRATION)
  second = await shapeOf(db)
  if (MIGRATION !== '') keptHidden = await rows('select hospital_id from public.hidden_hospitals')
  for (const name of LATER_NAMES) await db.exec(read(`./migrations/${name}`))
  // 모든 표를 한 줄씩 채우려고 CHECK만 뺀다(모양 견주기가 끝난 뒤)
  for (const c of await rows(`select conrelid::regclass::text as tbl, conname from pg_constraint where connamespace = 'public'::regnamespace and contype = 'c' and conrelid <> 0`)) {
    await db.exec(`alter table ${c.tbl} drop constraint if exists "${c.conname}"`)
  }
}, 240_000)
afterAll(async () => {
  await db?.close()
})
beforeEach(seed, 60_000)

describe('REQ-13601 숨기기', () => {
  it('AC-13601.1: 관리자가 숨기면 목록에 들어가고 풀면 빠진다. 두 번 해도 같고 의원 줄은 그대로다', SLOW, async () => {
    const before = await rows('select * from public.hospitals order by id')
    await become(G)
    expect([await hide(HB), await hide(HB), await hide(HC)]).toEqual(['ok', 'ok', 'ok'])
    expect(await hiddenIds()).toEqual([HB, HC])
    await become(A)
    expect(await hiddenIds()).toEqual([HB, HC])
    expect([await hide(HB, false), await hide(HB, false)]).toEqual(['ok', 'ok'])
    expect(await hiddenIds()).toEqual([HC])
    await operator()
    expect(await rows('select * from public.hospitals order by id')).toEqual(before)
  })

  it.each(NOT_ADMINS)('AC-13601.2: %s은 숨긴 목록을 읽지도 바꾸지도 못한다', SLOW, async (_label, user) => {
    await become(user)
    expect(await hide(HD)).toBe(DENIED)
    expect(await outcome('select * from public.admin_hidden_hospitals()')).toBe(DENIED)
  })

  it('AC-13601.2: 로그인 안 한 사람은 네 함수를 못 부르고, 두 표는 누구도 바로 읽고 쓰지 못한다', SLOW, async () => {
    await becomeAnon()
    expect(await hide(HD)).toBe(DENIED)
    expect(await remove(HD, NAME[D]!)).toBe(DENIED)
    expect(await outcome('select * from public.admin_hidden_hospitals()')).toBe(DENIED)
    expect(await outcome(`select public.deleted_hospital_file('x/y')`)).toBe(DENIED)
    for (const act of [becomeAnon, () => become(A), () => become(B)]) {
      await act()
      for (const table of ['hidden_hospitals', 'deleted_hospitals']) {
        expect(await outcome(`select * from public.${table}`), table).toBe(DENIED)
        expect(await outcome(`insert into public.${table} (hospital_id) values ($1)`, [HD]), table).toBe(DENIED)
        expect(await outcome(`delete from public.${table}`), table).toBe(DENIED)
      }
    }
  })

  it('AC-13601.2: 관리자도 내 의원 · 주 관리자 의원 · 없는 의원 · 빈 값은 안 된다', SLOW, async () => {
    await become(G)
    expect([await hide(HG), await hide(HA), await hide(NOWHERE), await hide(null), await hide(HB, null)]).toEqual([BAD, BAD, BAD, BAD, BAD])
    await become(A)
    expect(await hide(HA)).toBe(BAD)
    expect(await hiddenIds()).toEqual([])
  })
})

describe('REQ-13602 삭제', () => {
  it('AC-13602.1: 의원 번호 칸이 있는 표는 모두 의원이 지워질 때 함께 지워지게 이어져 있다', SLOW, async () => {
    await operator()
    const links = await rows(
      `select c.conrelid::regclass::text as tbl, c.confdeltype as how from pg_constraint c
         join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1] and a.attname = 'hospital_id'
        where c.contype = 'f' and c.confrelid = 'public.hospitals'::regclass`,
    )
    const how = new Map(links.map((l) => [String(l.tbl).replace(/^public\./, ''), l.how]))
    // MediAi 질문만 의원이 비고(set null), 사람 칸(cascade)으로 지워진다
    for (const name of await clinicTables()) expect(how.get(name), name).toBe(name === 'mediai_questions' ? 'n' : 'c')
    expect((await clinicTables()).length).toBeGreaterThan(60)
  })

  it('AC-13602.1: 모든 표가 찬 승인된 의원을 지우면 로그인 계정 · 의원 · 모든 줄이 없어지고 다른 의원은 그대로다', SLOW, async () => {
    for (const user of [B, D]) await fill(user)
    const full = await countsFor(HB)
    for (const [name, n] of Object.entries(full)) expect(n, name).toBeGreaterThan(0)
    const other = await countsFor(HD)
    await become(A)
    await db.query('select public.admin_delete_hospital($1::uuid, $2::text)', [HB, NAME[B]])
    for (const [name, n] of Object.entries(await countsFor(HB))) expect(n, name).toBe(0)
    expect(await countsFor(HD)).toEqual(other)
    expect((await rows('select id from auth.users order by id')).map((r) => r.id)).toEqual([...USERS].filter((u) => u !== B).sort())
    expect((await rows('select id from public.hospitals order by id')).map((r) => r.id)).toEqual([HA, HG, HD, HC, HR].sort())
    // 사람 칸으로 이어진 줄도 남지 않는다
    for (const [name, cols] of await tablesOf()) {
      if (cols.some((c) => c.column_name === 'user_id')) expect(await rows(`select 1 from public."${name}" where user_id = $1`, [B]), name).toEqual([])
    }
  })

  it('AC-13602.1: 대기 · 거절 의원과 다른 관리자의 의원도 지워진다', SLOW, async () => {
    await become(A)
    expect([await remove(HC, NAME[C]!), await remove(HR, ` ${NAME[R]} `), await remove(HG, NAME[G]!)]).toEqual(['ok', 'ok', 'ok'])
    await operator()
    expect((await rows('select id from public.hospitals order by id')).map((r) => r.id)).toEqual([HA, HB, HD].sort())
    expect((await rows('select user_id from public.admins')).map((r) => r.user_id)).toEqual([A])
  })

  it.each(NOT_OWNERS)('AC-13602.2: %s은 지우지 못하고 아무것도 없어지지 않는다', SLOW, async (_label, user) => {
    await become(user)
    expect(await remove(HD, NAME[D]!)).toBe(DENIED)
    expect(await remove(HB, NAME[B]!)).toBe(DENIED)
    await operator()
    expect(await rows('select id from public.hospitals')).toHaveLength(6)
    expect(await rows('select id from auth.users')).toHaveLength(USERS.length)
    expect(await rows('select * from public.deleted_hospitals')).toEqual([])
  })

  it('AC-13602.3: 내 의원 · 없는 의원 · 다른 이름 · 빈 이름은 거절되고 아무것도 없어지지 않는다', SLOW, async () => {
    await become(A)
    const tries = [await remove(HA, NAME[A]!), await remove(NOWHERE, NAME[B]!), await remove(HB, NAME[D]!), await remove(HB, ''), await remove(HB, null), await remove(null, NAME[B]!)]
    expect(tries).toEqual([BAD, BAD, BAD, BAD, BAD, BAD])
    await operator()
    expect(await rows('select id from public.hospitals')).toHaveLength(6)
    expect(await rows('select id from auth.users')).toHaveLength(USERS.length)
    expect(await rows('select * from public.deleted_hospitals')).toEqual([])
  })

  it('AC-13602.6: 이미 지운 의원을 주 관리자가 다시 부르면 오류 없이 끝나고 아무것도 바뀌지 않는다. 다른 사람은 거절된다', SLOW, async () => {
    await become(A)
    expect(await remove(HB, NAME[B]!)).toBe('ok')
    await operator()
    const snap = async () => ({ gone: await rows('select * from public.deleted_hospitals'), hospitals: await rows('select id from public.hospitals order by id'), users: await rows('select id from auth.users order by id') })
    const before = await snap()
    await become(A)
    expect(await remove(HB, NAME[B]!)).toBe('ok')
    for (const user of [G, D, C]) {
      await become(user)
      expect(await remove(HB, NAME[B]!)).toBe(DENIED)
    }
    await operator()
    expect(await snap()).toEqual(before)
  })

  it('AC-13602.4: 지운 기록에는 의원 번호 · 지운 사람 · 때만 남는다', SLOW, async () => {
    await become(A)
    expect(await remove(HB, NAME[B]!)).toBe('ok')
    await operator()
    const left = await rows('select * from public.deleted_hospitals')
    expect(left).toHaveLength(1)
    expect(Object.keys(left[0]!).sort()).toEqual(['deleted_at', 'deleted_by', 'hospital_id'])
    expect(left[0]).toMatchObject({ hospital_id: HB, deleted_by: A })
  })

  it('AC-13602.5: 두 번 실행해도 모양이 같고 이미 있던 줄은 그대로다', SLOW, () => {
    expect(MIGRATION).not.toBe('')
    expect(second).toEqual(first)
    expect(keptHidden).toEqual([{ hospital_id: HD }])
    for (const fn of FNS) {
      const made = second.functions.find((f) => String(f.fn).replace(/^public\./, '') === fn)
      expect(made, fn).toBeDefined()
      expect(made!.definer, fn).toBe(true)
      // 삭제만 문장 시간 제한 60초(자료가 많은 의원)
      expect(made!.config, fn).toEqual(fn.startsWith('admin_delete_hospital') ? ['search_path=""', 'statement_timeout=60s'] : ['search_path=""'])
    }
  })
})

describe('REQ-13603 삭제한 의원의 파일', () => {
  const OTHER = ['install-files', 'library-files', 'consulting-files']
  beforeEach(async () => {
    await operator()
    await db.query(`insert into storage.buckets (id, name) select x, x from unnest($1::text[]) x on conflict (id) do nothing`, [OTHER])
    for (const h of [HB, HD]) for (const bucket of BUCKETS) await addFile(bucket, `${h}/${bucket === 'staff-files' ? 'contract/' : ''}a.jpg`)
    for (const bucket of OTHER) await addFile(bucket, `${HB}/a.jpg`)
  }, 60_000)

  it('AC-13603.1: 지우기 전에는 안 보이고, 지운 뒤에는 주 관리자가 그 의원 파일만 읽고 지운다', SLOW, async () => {
    const dead = BUCKETS.map((b) => `${b}:${HB}/${b === 'staff-files' ? 'contract/' : ''}a.jpg`).sort()
    const alive = BUCKETS.map((b) => `${b}:${HD}/${b === 'staff-files' ? 'contract/' : ''}a.jpg`)
    await become(A)
    for (const name of [...dead, ...alive]) expect(await filesSeen()).not.toContain(name)
    expect(await remove(HB, NAME[B]!)).toBe('ok')
    const seen = (await filesSeen()).filter((name) => BUCKETS.some((b) => name.startsWith(`${b}:`)))
    expect(seen).toEqual(dead)
    await db.query('delete from storage.objects where bucket_id = any ($1::text[])', [BUCKETS])
    await operator()
    const left = await filesSeen()
    for (const name of dead) expect(left).not.toContain(name)
    for (const name of alive) expect(left).toContain(name)
  })

  it('AC-13603.1: 다른 바구니의 파일은 이 정책으로 열리지 않고, 주 관리자가 아니면 지운 의원 파일도 못 본다', SLOW, async () => {
    await become(A)
    expect(await remove(HB, NAME[B]!)).toBe('ok')
    const mine = second.policies.filter((p) => p.schemaname === 'storage' && String(p.policyname).startsWith('삭제한 의원 파일'))
    expect(mine.map((p) => p.cmd).sort()).toEqual(['DELETE', 'SELECT'])
    for (const p of mine) {
      expect(p.roles).toEqual(['authenticated'])
      for (const bucket of OTHER) expect(String(p.qual)).not.toContain(bucket)
      for (const bucket of BUCKETS) expect(String(p.qual)).toContain(bucket)
    }
    for (const user of [G, D, C, K]) {
      await become(user)
      expect((await filesSeen()).filter((name) => BUCKETS.some((b) => name.startsWith(`${b}:${HB}/`)))).toEqual([])
      expect(await rows(`select public.deleted_hospital_file($1) as ok`, [`${HB}/a.jpg`])).toEqual([{ ok: false }])
    }
    await become(A)
    expect(await rows(`select public.deleted_hospital_file($1) as dead, public.deleted_hospital_file($2) as alive, public.deleted_hospital_file('') as none`, [`${HB}/a.jpg`, `${HD}/a.jpg`])).toEqual([
      { dead: true, alive: false, none: false },
    ])
  })
})
