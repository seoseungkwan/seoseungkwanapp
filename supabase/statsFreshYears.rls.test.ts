import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

// 신환 1년 저장본 DB: 표 stats_fresh_years(specs/fresh-year AC-21903.7). claimMorning.rls.test.ts와 같은 방법:
// 진짜 Postgres(PGlite)에서 지금 모든 migration → 이 파일 → 이 파일. 실제 Supabase에는 붙지 않고 사람 · 메일은 지어낸 것이다
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const FILE_NAME = '20261227030000_stats_fresh_years.sql'
const PATH = fileOf(`./migrations/${FILE_NAME}`)
const MIGRATION = existsSync(PATH) ? readFileSync(PATH, 'utf-8') : ''
const CHAIN = readdirSync(fileOf('./migrations/')).filter((name) => name.endsWith('.sql') && name < FILE_NAME).sort()

const MOCK = `
  create role anon nologin;
  create role authenticated nologin;
  grant usage on schema public to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;
  alter default privileges in schema public grant all on sequences to anon, authenticated;
  create schema auth;
  grant usage on schema auth to anon, authenticated;
  create table auth.users (id uuid primary key, email text, last_sign_in_at timestamptz, raw_app_meta_data jsonb not null default '{}', email_confirmed_at timestamptz);
  create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt() ->> 'sub', '')::uuid $$;
  create schema storage;
  grant usage on schema storage to anon, authenticated;
  create table storage.buckets (id text primary key, name text not null, owner uuid, created_at timestamptz default now(), updated_at timestamptz default now(), public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id), name text not null, owner uuid default auth.uid(), created_at timestamptz default now(), updated_at timestamptz default now(), metadata jsonb, unique (bucket_id, name));
  alter table storage.buckets enable row level security;
  alter table storage.objects enable row level security;
  grant select, insert, update, delete on table storage.buckets, storage.objects to anon, authenticated;
  create function storage.foldername(name text) returns text[] language sql as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
`
const uid = (n: string) => `00000000-0000-4000-8000-0000000000${n}`
const OP = uid('ff')
const USERS = { owner: uid('a1'), other: uid('b1'), waiting: uid('c1'), desk: uid('d1'), nobody: uid('e1') } as const
type Who = keyof typeof USERS
const hospital = (who: Who) => `10000000-0000-4000-8000-${USERS[who].slice(-12)}`
const VIEW = '30000000-0000-4000-8000-000000000001' // owner(관리자)가 other 의원을 보는 중
const BODY = { v: 1, from: '2024-12', to: '2026-11', names: {}, months: [] }
const TABLE = 'public.stats_fresh_years'

let db: PGlite
const shape = async () =>
  (await db.query(`select column_name, data_type, is_nullable, column_default from information_schema.columns where table_name = 'stats_fresh_years' order by 1`)).rows.concat(
    (await db.query(`select policyname, cmd, permissive, qual, with_check from pg_policies where tablename = 'stats_fresh_years' order by 1`)).rows,
    (await db.query(`select conname, pg_get_constraintdef(oid) def from pg_constraint where conrelid = '${TABLE}'::regclass order by 1`)).rows,
    (await db.query(`select tgname from pg_trigger where tgrelid = '${TABLE}'::regclass and not tgisinternal order by 1`)).rows,
    (await db.query(`select grantee, privilege_type, column_name from information_schema.column_privileges where table_name = 'stats_fresh_years' and grantee in ('anon', 'authenticated', 'PUBLIC') order by 1, 2, 3`)).rows,
  )
const operator = () => db.exec('reset role; reset request.jwt.claims; reset request.headers')
async function become(who: Who | 'anon', viewing = false) {
  await operator()
  if (who === 'anon') return db.exec('set role anon')
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: USERS[who], email: `${who}@fake.test` })])
  if (viewing) await db.query(`select set_config('request.headers', $1, false)`, [JSON.stringify({ 'x-ssk-view': VIEW })])
  await db.exec('set role authenticated')
}
const tryRun = async (sql: string, params: unknown[] = []) => {
  try {
    return `ok ${(await db.query(sql, params)).affectedRows ?? 0}`
  } catch (error) {
    return `error ${(error as { code?: string }).code}`
  }
}
// 앱이 보내는 것과 같은 꼴(PostgREST upsert onConflict 'hospital_id', 몸만)
const save = (body: unknown = BODY) => tryRun(`insert into ${TABLE} (body) values ($1) on conflict (hospital_id) do update set body = excluded.body`, [JSON.stringify(body)])
const seed = async (...who: Who[]) => {
  await operator()
  for (const one of who) await db.query(`insert into ${TABLE} (hospital_id, body, updated_at) values ($1, $2, '2026-01-01')`, [hospital(one), JSON.stringify(BODY)])
}
const rows = async () => (await db.query(`select hospital_id from ${TABLE} order by 1`)).rows

let first: unknown[] = []
let second: unknown[] = []
beforeAll(async () => {
  db = new PGlite()
  await db.exec(MOCK)
  for (const name of CHAIN) {
    if (name === '20261122000000_multi_admin.sql') await db.exec(`insert into auth.users (id, email, raw_app_meta_data) values ('${OP}', 'op@fake.test', '{"providers": ["google"]}'); insert into public.admins (user_id) values ('${OP}');`)
    await db.exec(readFileSync(fileOf(`./migrations/${name}`), 'utf-8'))
  }
  await db.exec(MIGRATION)
  first = await shape()
  await db.exec(MIGRATION)
  second = await shape()
}, 180_000)
afterAll(() => db?.close())
beforeEach(async () => {
  await operator()
  await db.exec('truncate auth.users cascade')
  for (const who of Object.keys(USERS) as Who[]) {
    await db.query('insert into auth.users (id, email) values ($1, $2)', [USERS[who], `${who}@fake.test`])
    if (who === 'desk' || who === 'nobody') continue
    await db.query(`insert into public.hospitals (id, owner_id, name, applicant_name, email, status) values ($1, $2, '가짜의원', '홍길동', $3, $4)`, [hospital(who), USERS[who], `${who}@fake.test`, who === 'waiting' ? 'pending' : 'approved'])
  }
  await db.query('insert into public.admins (user_id) values ($1)', [USERS.owner])
  await db.query(`insert into public.hospital_members (hospital_id, email) values ($1, 'desk@fake.test')`, [hospital('owner')])
  await db.query('insert into public.admin_views (id, user_id, hospital_id) values ($1, $2, $3)', [VIEW, USERS.owner, hospital('other')])
})

describe('신환 1년 저장본', () => {
  it('AC-21903.7: 두 번 넣어도 모양 · 정책 · 권한이 그대로이고, 로그인한 사람에게 읽기와 몸 칸 쓰기만 준다', () => {
    expect(second).toEqual(first)
    const grants = (first as { grantee?: string; privilege_type?: string; column_name?: string }[]).filter(({ grantee }) => grantee !== undefined)
    expect(grants.map(({ grantee, privilege_type, column_name }) => `${grantee} ${privilege_type} ${column_name}`)).toEqual([
      'authenticated INSERT body',
      'authenticated SELECT body',
      'authenticated SELECT hospital_id',
      'authenticated SELECT updated_at',
      'authenticated UPDATE body',
    ])
  })

  it('AC-21903.7: 승인된 원장은 내 의원 한 줄만 넣고 고치고 읽는다. 시각은 서버가 정한다', async () => {
    await seed('other')
    await become('owner')
    expect(await save()).toBe('ok 1')
    expect(await save({ ...BODY, names: { a: '주사' } })).toBe('ok 1')
    expect(await rows()).toEqual([{ hospital_id: hospital('owner') }])
    expect((await db.query(`select updated_at > now() - interval '1 minute' as fresh, body -> 'names' as names from ${TABLE}`)).rows).toEqual([{ fresh: true, names: { a: '주사' } }])
    expect(await tryRun(`insert into ${TABLE} (hospital_id, body) values ($1, $2)`, [hospital('other'), JSON.stringify(BODY)])).toBe('error 42501')
    expect(await tryRun(`update ${TABLE} set updated_at = now()`)).toBe('error 42501')
    expect(await tryRun(`delete from ${TABLE}`)).toBe('error 42501')
    await operator()
    expect((await db.query(`select body from ${TABLE} where hospital_id = $1`, [hospital('other')])).rows).toEqual([{ body: BODY }])
  })

  it('AC-21903.7: 몸은 객체 · v 1 · 128KB까지만', async () => {
    await become('owner')
    for (const body of [null, [], 1, {}, { v: 2 }, { v: '1' }, { v: 1, names: 'ㄱ'.repeat(45_000) }]) expect(await save(body)).toMatch(/^error 23(514|502)$/)
    expect(await save({ v: 1, names: 'a'.repeat(100_000) })).toBe('ok 1')
  })

  it.each(['waiting', 'desk', 'nobody', 'anon'] as const)('AC-21903.7: %s은(는) 읽지도 넣지도 고치지도 못한다', async (who) => {
    await seed('owner', 'waiting')
    await become(who)
    expect(await save()).toMatch(/^error/)
    expect(await tryRun(`update ${TABLE} set body = body`)).toBe(who === 'anon' ? 'error 42501' : 'ok 0')
    expect(await tryRun(`select body from ${TABLE}`)).toBe(who === 'anon' ? 'error 42501' : 'ok 0')
  })

  it('AC-21903.7: 관리자가 다른 의원을 보는 중에는 그 의원 줄을 읽기만 한다', async () => {
    await seed('owner', 'other')
    await become('owner', true)
    expect(await rows()).toEqual([{ hospital_id: hospital('other') }])
    expect(await save()).toBe('error 42501')
    expect(await tryRun(`update ${TABLE} set body = body`)).toBe('ok 0')
  })

  it('AC-21903.7: 의원을 지우면 함께 지워진다', async () => {
    await seed('owner', 'other')
    await db.query('delete from public.hospitals where id = $1', [hospital('other')])
    expect(await rows()).toEqual([{ hospital_id: hospital('owner') }])
  })
})
