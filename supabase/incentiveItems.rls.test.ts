import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

// 인센티브 치료 항목 DB(spec incentive-items REQ-13801, design.md 1절): staff_settings.care_items 칸 · 제약 · 권한, 급여 줄 인센티브 크기.
// clinicRemove.rls.test.ts와 같은 방법: 진짜 Postgres(PGlite, WASM)에서 **앞 모든 migration** → 이 파일 → 이 파일(두 번)을 돌린다. 실제 Supabase에는 붙지 않는다.
// 사람 · 병원 · 메일은 모두 지어낸 것이다
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const read = (rel: string) => readFileSync(fileOf(rel), 'utf-8')
const FILE_NAME = '20261214400000_incentive_items.sql'
const CHAIN_NAMES = readdirSync(fileOf('./migrations/'))
  .filter((name) => name.endsWith('.sql') && name < FILE_NAME)
  .sort()
const PATH = fileOf(`./migrations/${FILE_NAME}`)
// 파일이 아직 없으면 빈 글자로 돌아, 시험마다 '칸이 없다'로 실패한다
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

const A = '00000000-0000-4000-8000-0000000000a1' // 의원 HA 원장
const B = '00000000-0000-4000-8000-0000000000b1' // 의원 HB 원장
const C = '00000000-0000-4000-8000-0000000000c1' // 승인 대기 HC
const K = '00000000-0000-4000-8000-0000000000d9' // HA의 데스크
const hospitalOf = (user: string) => `10000000-0000-4000-8000-${user.slice(-12)}`
const emailOf = (user: string) => `u${user.slice(-2)}@fake.test`
const STAFF = '30000000-0000-4000-8000-0000000000a1'
const SLOW = { timeout: 180_000 }

type Row = Record<string, unknown>
let db: PGlite
let before: Row[] = []
let after: Row[] = []
let firstShape: Row[] = []
let secondShape: Row[] = []

async function operator() {
  await db.exec('reset role; reset request.jwt.claims; reset request.headers')
}
async function become(user: string) {
  await operator()
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: user, email: emailOf(user) })])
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
const KINDS = [{ id: 'k1', name: '충격파', staff: [STAFF], items: [{ id: 'i1', name: '2000타', price: 50000, rates: { [STAFF]: 10 } }] }]
// 화면(PostgREST upsert, onConflict hospital_id)이 보내는 것과 같은 모양: care_items 한 칸만
const saveCare = (value: unknown) =>
  outcome('insert into public.staff_settings (care_items) values ($1::jsonb) on conflict (hospital_id) do update set care_items = excluded.care_items', [JSON.stringify(value)])
const shapeOf = async () =>
  rows(`select conrelid::regclass::text as tbl, conname as name, pg_get_constraintdef(oid) as def from pg_constraint
          where conrelid in ('public.staff_settings'::regclass, 'public.staff_pay_lines'::regclass)
        union all
        select attrelid::regclass::text, attname::text, coalesce(attacl::text, '') from pg_attribute
          where attrelid in ('public.staff_settings'::regclass, 'public.staff_pay_lines'::regclass) and attnum > 0 and not attisdropped
        union all
        select tablename::text, policyname::text, coalesce(qual, '') || coalesce(with_check, '') from pg_policies where tablename in ('staff_settings', 'staff_pay_lines')
        order by 1, 2`)

const SETTINGS_BEFORE = 'select hospital_id, leave_basis, leftover, pay_items from public.staff_settings order by 1'
const LINES_BEFORE = 'select month, staff_id, amounts, incentives, adjust from public.staff_pay_lines order by 1, 2'
const ENTRY = { ruleId: null, name: '고정 수당', method: 'fixed', unitAmount: 100000, percent: null, count: null, sales: null }

beforeAll(async () => {
  db = await PGlite.create()
  await db.exec(SUPABASE_MOCK)
  await db.exec(STORAGE_MOCK)
  for (const name of CHAIN_NAMES) {
    if (name === '20261122000000_multi_admin.sql') await db.exec(MULTI_ADMIN_SEED)
    await db.exec(read(`./migrations/${name}`))
  }
  for (const [user, status] of [[A, 'approved'], [B, 'approved'], [C, 'pending']] as const) {
    await db.query('insert into auth.users (id, email) values ($1, $2)', [user, emailOf(user)])
    await db.query(`insert into public.hospitals (id, owner_id, name, applicant_name, email, status) values ($1, $2, $3, '가짜신청자', $4, $5)`, [
      hospitalOf(user), user, `가짜병원${user.slice(-2)}`, emailOf(user), status,
    ])
  }
  await db.query('insert into auth.users (id, email) values ($1, $2)', [K, emailOf(K)])
  await db.query('insert into public.hospital_members (hospital_id, email) values ($1, $2)', [hospitalOf(A), emailOf(K)])
  // 이 SQL 앞에 이미 있던 설정 · 직원 · 급여 줄
  await db.query(`insert into public.staff_settings (hospital_id, leave_basis, leftover) values ($1, 'jan1', 'carry')`, [hospitalOf(A)])
  await db.query(`insert into public.staff_members (id, hospital_id, name, job, employment, weekly_hours, hired_on) values ($1, $2, '가짜직원', '물리치료사', 'regular', 40, '2025-01-06')`, [STAFF, hospitalOf(A)])
  await db.query(`insert into public.staff_pay_lines (hospital_id, month, staff_id, amounts, incentives) values ($1, '2026-11', $2, '{"base": 100}', $3::jsonb)`, [
    hospitalOf(A), STAFF, JSON.stringify([ENTRY]),
  ])
  before = [...(await rows(SETTINGS_BEFORE)), ...(await rows(LINES_BEFORE))]
  await db.exec(MIGRATION)
  firstShape = await shapeOf()
  await become(A)
  await saveCare(KINDS)
  await operator()
  await db.exec(MIGRATION)
  secondShape = await shapeOf()
  after = [...(await rows(SETTINGS_BEFORE)), ...(await rows(LINES_BEFORE))]
}, 300_000)
afterAll(async () => {
  await db?.close()
})
beforeEach(operator)

describe('AC-13801.1: 항목 표 칸', SLOW, () => {
  it('AC-13801.1: 있던 설정 · 급여 줄은 그대로이고 새 칸의 기본은 빈 목록이다', async () => {
    expect(after).toEqual(before)
    const [col] = await rows(`select data_type, is_nullable, column_default from information_schema.columns where table_name = 'staff_settings' and column_name = 'care_items'`)
    expect(col).toEqual({ data_type: 'jsonb', is_nullable: 'NO', column_default: `'[]'::jsonb` })
  })
  it('AC-13801.1: 원장이 자기 병원 줄에 넣고 고친다(줄이 있어도 없어도). 다른 칸은 안 바뀐다', async () => {
    await become(A)
    expect(await saveCare(KINDS)).toBe('ok 1')
    expect(await rows('select leave_basis, leftover, care_items from public.staff_settings')).toEqual([{ leave_basis: 'jan1', leftover: 'carry', care_items: KINDS }])
    await become(B)
    expect(await saveCare([])).toBe('ok 1')
    expect(await rows('select hospital_id, leave_basis, care_items from public.staff_settings')).toEqual([{ hospital_id: hospitalOf(B), leave_basis: 'hire', care_items: [] }])
  })
})

describe('AC-13801.2: 다른 사람은 막힌다', SLOW, () => {
  it('AC-13801.2: 다른 병원 원장은 못 보고 못 고친다', async () => {
    await become(B)
    expect(await rows('select 1 from public.staff_settings where hospital_id = $1', [hospitalOf(A)])).toEqual([])
    expect(await outcome(`update public.staff_settings set care_items = '[]' where hospital_id = $1`, [hospitalOf(A)])).toBe('ok 0')
    expect(await outcome(`insert into public.staff_settings (hospital_id, care_items) values ($1, '[]')`, [hospitalOf(A)])).toBe('error 42501')
  })
  it.each([['승인 대기', C], ['데스크', K]])('AC-13801.2: %s는 읽지도 쓰지도 못한다', async (_, user) => {
    await become(user)
    expect(await rows('select 1 from public.staff_settings')).toEqual([])
    expect(await saveCare([])).toMatch(/^error /)
  })
  it('AC-13801.2: 로그인 안 한 사람은 표를 못 연다', async () => {
    await db.exec('set role anon')
    expect(await outcome('select care_items from public.staff_settings')).toBe('error 42501')
    expect(await saveCare([])).toBe('error 42501')
  })
})

describe('AC-13801.3: 항목 표 크기', SLOW, () => {
  it('AC-13801.3: 배열이 아니거나 종류 11개 이상이거나 60,000바이트를 넘으면 거절한다', async () => {
    await become(A)
    expect(await saveCare({})).toBe('error 23514')
    expect(await saveCare('글자')).toBe('error 23514')
    expect(await saveCare(Array.from({ length: 11 }, () => ({})))).toBe('error 23514')
    expect(await saveCare(Array.from({ length: 10 }, () => ({})))).toBe('ok 1')
    expect(await saveCare(['x'.repeat(60_000)])).toBe('error 23514')
    expect(await saveCare(['x'.repeat(59_000)])).toBe('ok 1')
  })
})

describe('AC-13801.4: 급여 줄 인센티브 크기', SLOW, () => {
  it('AC-13801.4: 4,000바이트를 넘어도 40,000바이트까지 저장되고, 그 위와 배열 아닌 값은 거절된다', async () => {
    await become(A)
    const save = (value: unknown) => outcome(`update public.staff_pay_lines set incentives = $1::jsonb where month = '2026-11'`, [JSON.stringify(value)])
    expect(await save(Array.from({ length: 100 }, (_, i) => ({ ...ENTRY, method: 'priced', itemId: `i${i}`, group: '도수치료' })))).toBe('ok 1')
    expect(await save(['x'.repeat(39_000)])).toBe('ok 1')
    expect(await save(['x'.repeat(40_000)])).toBe('error 23514')
    expect(await save({})).toBe('error 23514')
  })
})

describe('AC-13801.5: 두 번 실행', SLOW, () => {
  it('AC-13801.5: 두 번째 실행 뒤 제약 · 칸 권한 · 정책이 같고 넣어 둔 항목 표도 그대로다', async () => {
    expect(MIGRATION).not.toBe('')
    expect(secondShape).toEqual(firstShape)
    expect(secondShape.filter((r) => r.name === 'staff_settings_care_items_check' || r.name === 'staff_pay_lines_incentives_check')).toHaveLength(2)
    const defs = secondShape.filter((r) => String(r.def).includes('octet_length((incentives)'))
    expect(defs).toHaveLength(1)
  })
})
