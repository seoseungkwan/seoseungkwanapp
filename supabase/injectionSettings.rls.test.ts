import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { INJECTION_CODES_MAX, INJECTION_DEFAULTS, INJECTION_WORDS_MAX, INJECTIONS_MAX, checkInjections, injectionsPayload, readInjections } from '../src/lib/patients/injections'
import type { InjectionItem } from '../src/types/patients'

// 정기 주사 설정 DB: 표 injection_settings(병원마다 한 줄) (plan-count REQ-14903, design.md 6절).
// erpSettings.rls.test.ts와 같은 방법: 진짜 Postgres(PGlite, WASM)에서 **앞 모든 migration** → 이 파일 → 이 파일(두 번)을 돌린다. 실제 Supabase에는 붙지 않는다.
// 사람 · 병원 · 메일 · 설정 값은 모두 지어낸 것이다(환자 자료는 없다)
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const read = (rel: string) => readFileSync(fileOf(rel), 'utf-8')
const FILE_NAME = '20261214500000_injection_settings.sql'
const CHAIN_NAMES = readdirSync(fileOf('./migrations/'))
  .filter((name) => name.endsWith('.sql') && name < FILE_NAME)
  .sort()
const PATH = fileOf(`./migrations/${FILE_NAME}`)
// 파일이 아직 없으면 빈 글자로 돌아, 시험마다 '표가 없다'로 실패한다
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

const A = '00000000-0000-4000-8000-0000000000a1' // 관리자이면서 의원 HA 원장
const B = '00000000-0000-4000-8000-0000000000b1' // 의원 HB 원장(관리자가 보는 의원)
const F = '00000000-0000-4000-8000-0000000000f1' // 의원 HF 원장(시험 도중 지우는 의원)
const C = '00000000-0000-4000-8000-0000000000c1' // 승인 대기 HC
const R = '00000000-0000-4000-8000-0000000000e1' // 거절된 HR
const K = '00000000-0000-4000-8000-0000000000d9' // HA의 데스크
const hospitalOf = (user: string) => `10000000-0000-4000-8000-${user.slice(-12)}`
const emailOf = (user: string) => `u${user.slice(-2)}@fake.test`
const [HA, HB, HF] = [A, B, F].map(hospitalOf)
const VIEW_KEY = '30000000-0000-4000-8000-000000000001' // A가 HB를 보는 보기 줄
const VIEWING = JSON.stringify({ 'x-ssk-view': VIEW_KEY })
const OLD = '2026-01-02T03:04:05.000Z'
const TABLE = 'injection_settings'
const LIMIT = 65_536
const SLOW = { timeout: 180_000 }

const ITEMS = injectionsPayload(INJECTION_DEFAULTS)
const MINE = injectionsPayload([{ ...INJECTION_DEFAULTS[1]!, codes: [{ code: 'FAKE1', name: '가짜비타민주' }], months: 4 }])

type Row = Record<string, unknown>
let db: PGlite
let before: Row[] = []
let first: Row[] = []
let second: Row[] = []
let kept: Row[] = []

async function operator() {
  await db.exec('reset role; reset request.jwt.claims; reset request.headers')
}
async function become(user: string, headers: string | null = null) {
  await operator()
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: user, email: emailOf(user) })])
  if (headers !== null) await db.query(`select set_config('request.headers', $1, false)`, [headers])
  await db.exec('set role authenticated')
}
const rows = async (sql: string, params: unknown[] = []) => (await db.query<Row>(sql, params)).rows
async function outcome(sql: string, params: unknown[] = []) {
  try {
    const result = await db.query(sql, params)
    return `ok ${result.affectedRows ?? 0}`
  } catch (error) {
    return `error ${(error as { code?: string }).code}`
  }
}
// 화면(PostgREST upsert, onConflict hospital_id)이 보내는 것과 같은 모양: items 한 칸만
const save = (value: unknown) =>
  outcome(`insert into public.${TABLE} (items) values ($1::jsonb) on conflict (hospital_id) do update set items = excluded.items`, [JSON.stringify(value)])
const seen = () => rows(`select hospital_id, items from public.${TABLE} order by 1`)
async function dump() {
  await operator()
  return seen()
}

/** public 표 모두의 칸 · 제약 · 권한 · 정책 · 트리거 */
const shapeOf = () =>
  rows(`select conrelid::regclass::text as tbl, conname::text as name, pg_get_constraintdef(oid) as def from pg_constraint where connamespace = 'public'::regnamespace
        union all
        select c.relname::text, a.attname::text, format_type(a.atttypid, a.atttypmod) || ' ' || a.attnotnull || ' ' || coalesce(a.attacl::text, '') from pg_attribute a
          join pg_class c on c.oid = a.attrelid where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
        union all
        select relname::text, 'acl', relrowsecurity || ' ' || coalesce(relacl::text, '') from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'
        union all
        select tablename::text, policyname::text, permissive || ' ' || cmd || ' ' || roles::text || ' ' || coalesce(qual, '') || ' / ' || coalesce(with_check, '')
          from pg_policies where schemaname = 'public'
        union all
        select tgrelid::regclass::text, tgname::text, pg_get_triggerdef(oid) from pg_trigger where not tgisinternal
        order by 1, 2, 3`)
const isOwn = (row: Row) => String(row.tbl).replace(/^public\./, '') === TABLE

async function addHospital(user: string, status: string) {
  await db.query('insert into auth.users (id, email) values ($1, $2) on conflict (id) do nothing', [user, emailOf(user)])
  await db.query(`insert into public.hospitals (id, owner_id, name, applicant_name, email, status) values ($1, $2, $3, '가짜신청자', $4, $5)`, [
    hospitalOf(user), user, `가짜병원${user.slice(-2)}`, emailOf(user), status,
  ])
}

beforeAll(async () => {
  db = await PGlite.create()
  await db.exec(SUPABASE_MOCK)
  await db.exec(STORAGE_MOCK)
  for (const name of CHAIN_NAMES) {
    if (name === '20261122000000_multi_admin.sql') await db.exec(MULTI_ADMIN_SEED)
    await db.exec(read(`./migrations/${name}`))
  }
  for (const [user, status] of [[A, 'approved'], [B, 'approved'], [C, 'pending'], [R, 'rejected']] as const) await addHospital(user, status)
  await db.query('insert into public.admins (user_id) values ($1)', [A])
  await db.query('insert into auth.users (id, email) values ($1, $2)', [K, emailOf(K)])
  await db.query('insert into public.hospital_members (hospital_id, email) values ($1, $2)', [HA, emailOf(K)])
  await db.query('insert into public.admin_views (id, user_id, hospital_id) values ($1, $2, $3)', [VIEW_KEY, A, HB])
  before = await shapeOf()
  await db.exec(MIGRATION)
  first = await shapeOf()
  await become(A)
  await save(MINE)
  await operator()
  await db.exec(MIGRATION)
  second = await shapeOf()
  kept = await seen().catch(() => [])
}, 300_000)
afterAll(async () => {
  await db?.close()
})
beforeEach(async () => {
  await operator()
  await db.exec(`delete from public.${TABLE}`).catch(() => undefined)
})

describe('AC-14903.1: 내 병원 한 줄', SLOW, () => {
  it('AC-14903.1: 원장이 items만 보내 넣고 고치면 내 병원 한 줄이고, 병원 번호와 고친 시각은 DB가 채운다', async () => {
    await become(A)
    expect(await save(ITEMS)).toBe('ok 1')
    expect(await seen()).toEqual([{ hospital_id: HA, items: ITEMS }])
    await operator()
    await db.exec(`set session_replication_role = replica; update public.${TABLE} set updated_at = '${OLD}'; set session_replication_role = origin`)
    await become(A)
    expect(await save(MINE)).toBe('ok 1')
    expect(await rows(`select hospital_id, items, updated_at > now() - interval '1 minute' as fresh from public.${TABLE}`)).toEqual([{ hospital_id: HA, items: MINE, fresh: true }])
    // 저장한 것을 앱이 그대로 읽는다
    expect(readInjections(MINE)).toEqual(MINE.items)
  })

  it('AC-14903.1: 다른 병원 줄은 못 보고 못 고친다. 병원 번호 · 시각은 보낼 수 없고 지우기도 없다', async () => {
    await become(A)
    await save(ITEMS)
    await become(B)
    expect(await seen()).toEqual([])
    expect(await outcome(`update public.${TABLE} set items = $1::jsonb where hospital_id = $2`, [JSON.stringify(MINE), HA])).toBe('ok 0')
    expect(await save(MINE)).toBe('ok 1')
    expect(await seen()).toEqual([{ hospital_id: HB, items: MINE }])
    expect(await outcome(`insert into public.${TABLE} (hospital_id, items) values ($1, $2::jsonb)`, [HA, JSON.stringify(MINE)])).toBe('error 42501')
    expect(await outcome(`update public.${TABLE} set hospital_id = $1`, [HA])).toBe('error 42501')
    expect(await outcome(`update public.${TABLE} set updated_at = now()`)).toBe('error 42501')
    expect(await outcome(`delete from public.${TABLE}`)).toBe('error 42501')
    expect(await dump()).toEqual([{ hospital_id: HA, items: ITEMS }, { hospital_id: HB, items: MINE }])
  })

  it.each([['승인 대기', C], ['거절', R]])('AC-14903.1: %s는 0줄이고 쓸 수 없다', async (_, user) => {
    for (const hospital of [HA, hospitalOf(C), hospitalOf(R)]) await db.query(`insert into public.${TABLE} (hospital_id, items) values ($1, $2::jsonb)`, [hospital, JSON.stringify(ITEMS)])
    const all = await dump()
    await become(user)
    expect(await seen()).toEqual([])
    expect(await save(MINE)).toBe('error 42501')
    expect(await outcome(`update public.${TABLE} set items = $1::jsonb`, [JSON.stringify(MINE)])).toBe('ok 0')
    expect(await dump()).toEqual(all)
  })

  it('AC-14903.1: 데스크는 자기 병원 줄을 읽기만 한다(리비짓 저절로 넣기가 데스크 계정으로도 돈다)', async () => {
    for (const hospital of [HA, HB]) await db.query(`insert into public.${TABLE} (hospital_id, items) values ($1, $2::jsonb)`, [hospital, JSON.stringify(ITEMS)])
    const all = await dump()
    await become(K)
    expect(await seen()).toEqual([{ hospital_id: HA, items: ITEMS }])
    expect(await save(MINE)).toBe('error 42501')
    expect(await outcome(`update public.${TABLE} set items = $1::jsonb`, [JSON.stringify(MINE)])).toBe('ok 0')
    expect(await outcome(`delete from public.${TABLE}`)).toBe('error 42501')
    expect(await dump()).toEqual(all)
  })

  it('AC-14903.1: 로그인 안 한 사람은 표를 못 연다', async () => {
    await db.exec('set role anon')
    expect(await outcome(`select * from public.${TABLE}`)).toBe('error 42501')
    expect(await save(ITEMS)).toBe('error 42501')
  })

  it('AC-14903.1: 권한은 표 읽기와 items 넣기 · 고치기뿐이고 정책은 내 병원 셋 · 데스크 읽기 · 보는 중 막기다', async () => {
    const own = first.filter(isOwn)
    const acl = String(own.find((row) => row.name === 'acl')?.def)
    expect(acl).toMatch(/^true /)
    expect(acl).toContain('authenticated=r/')
    expect(acl).not.toContain('anon=')
    const columns = Object.fromEntries(own.filter((row) => ['hospital_id', 'items', 'updated_at'].includes(String(row.name))).map((row) => [row.name, String(row.def)]))
    expect(columns.items).toMatch(/^jsonb true .*authenticated=aw\//)
    expect(columns.hospital_id).toBe('uuid true ')
    expect(columns.updated_at).toBe('timestamp with time zone true ')
    const policies = own.filter((row) => /^(PERMISSIVE|RESTRICTIVE) /.test(String(row.def))).map((row) => `${String(row.def).split(' ').slice(0, 2).join(' ')} ${row.name}`)
    expect(policies.sort()).toEqual(
      ['PERMISSIVE SELECT 내 병원 정기 주사 설정 읽기', 'PERMISSIVE SELECT 데스크 정기 주사 설정 읽기', 'PERMISSIVE INSERT 내 병원 정기 주사 설정 넣기', 'PERMISSIVE UPDATE 내 병원 정기 주사 설정 고치기', 'RESTRICTIVE ALL 보는 중에는 그 의원만 · 쓰기 없음'].sort(),
    )
  })

  const longest = (i: number): InjectionItem => ({
    id: `inj-${i}`.padEnd(40, '0'),
    enabled: true,
    label: `${i}`.padEnd(20, '가'),
    codes: Array.from({ length: INJECTION_CODES_MAX }, (_, k) => ({ code: `C${i}-${k}-`.padEnd(20, 'X'), name: '가'.repeat(60) })),
    words: Array.from({ length: INJECTION_WORDS_MAX }, (_, k) => `${i}${k}`.padEnd(20, '나')),
    times: 10,
    gapDays: 60,
    months: 24,
  })
  it('AC-14903.1: 화면이 받아 주는 가장 큰 설정도 들어간다', async () => {
    const checked = checkInjections(Array.from({ length: INJECTIONS_MAX }, (_, i) => longest(i)))
    if (!checked.ok) throw new Error(checked.text)
    await become(A)
    expect(await save(injectionsPayload(checked.items))).toBe('ok 1')
  })

  it.each([
    ['빈 물건', {}],
    ['v가 2', { v: 2, items: [] }],
    ['items가 배열이 아님', { v: 1, items: {} }],
    ['items가 없음', { v: 1 }],
    ['배열', [ITEMS]],
    ['jsonb null', null],
    ['65,536바이트 넘음', { v: 1, items: ['x'.repeat(LIMIT)] }],
  ])('AC-14903.1: %s이면 23514로 막힌다', async (_, value) => {
    await become(A)
    expect(await save(value)).toBe('error 23514')
    expect(await dump()).toEqual([])
  })

  it('AC-14903.1: items 없이 빈 줄을 만들 수 없다(빈 줄이 정한 값으로 읽히지 않게)', async () => {
    await become(A)
    expect(await outcome(`insert into public.${TABLE} default values`)).toMatch(/^error (23502|42501)$/)
    expect(await dump()).toEqual([])
  })
})

describe('AC-14903.2: 관리자가 다른 의원을 보는 중', SLOW, () => {
  it('AC-14903.2: 보는 중에는 쓰기가 거절되고 줄이 그대로다. 보기를 멈추면 내 병원 줄을 다시 쓴다', async () => {
    for (const hospital of [HA, HB]) await db.query(`insert into public.${TABLE} (hospital_id, items) values ($1, $2::jsonb)`, [hospital, JSON.stringify(ITEMS)])
    const all = await dump()
    await become(A, VIEWING)
    expect(await save(MINE)).toBe('error 42501')
    expect(await outcome(`update public.${TABLE} set items = $1::jsonb`, [JSON.stringify(MINE)])).toBe('ok 0')
    // 보는 의원 줄도 내 줄도 보이지 않는다(환자 탭은 보는 중 없다)
    expect(await seen()).toEqual([])
    expect(await dump()).toEqual(all)
    await become(A)
    expect(await save(MINE)).toBe('ok 1')
    expect(await seen()).toEqual([{ hospital_id: HA, items: MINE }])
  })
})

describe('AC-14903.3: 의원 지우기 · 두 번 실행', SLOW, () => {
  it('AC-14903.3: 의원 줄을 지우면 이 줄도 없어지고 다른 의원 줄은 그대로다', async () => {
    await addHospital(F, 'approved')
    for (const hospital of [HB, HF]) await db.query(`insert into public.${TABLE} (hospital_id, items) values ($1, $2::jsonb)`, [hospital, JSON.stringify(ITEMS)])
    await db.query('delete from public.hospitals where id = $1', [HF])
    expect(await dump()).toEqual([{ hospital_id: HB, items: ITEMS }])
  })

  it('AC-14903.3: 두 번 넣어도 모양과 저장해 둔 줄이 그대로이고, 이 표 밖은 하나도 바뀌지 않는다', () => {
    expect(MIGRATION).not.toBe('')
    expect(MIGRATION).not.toContain('\r')
    expect(first.filter(isOwn).length).toBeGreaterThan(0)
    expect(second).toEqual(first)
    expect(kept).toEqual([{ hospital_id: HA, items: MINE }])
    expect(first.filter((row) => !isOwn(row))).toEqual(before)
  })
})
