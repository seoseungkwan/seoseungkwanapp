import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

// 실사 대비에 더한 항목 · 사례 DB: 표 audit_own (specs/audit-own AC-15606.1). auditPrep.rls.test.ts와 같은 방법:
// 진짜 Postgres(PGlite)에서 지금 모든 migration → 이 파일 → 이 파일. 실제 Supabase에는 붙지 않고 사람 · 메일은 지어낸 것이다
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const FILE_NAME = '20261218060000_audit_own.sql'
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
const ITEMS = [{ id: 'own-a1', kind: 'code', codes: [{ code: 'MM131', name: '가상 처방' }] }]
const TABLE = 'public.audit_own'

let db: PGlite
const shape = async () =>
  (await db.query(`select column_name, data_type, is_nullable, column_default from information_schema.columns where table_name = 'audit_own' order by 1`)).rows.concat(
    (await db.query(`select policyname, cmd, permissive, qual, with_check from pg_policies where tablename = 'audit_own' order by 1`)).rows,
    (await db.query(`select conname, pg_get_constraintdef(oid) def from pg_constraint where conrelid = '${TABLE}'::regclass order by 1`)).rows,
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
const insert = (items: unknown = ITEMS, cases: unknown = []) => tryRun(`insert into ${TABLE} (items, cases) values ($1, $2)`, [JSON.stringify(items), JSON.stringify(cases)])
const seen = async () => (await db.query<{ hospital_id: string }>(`select hospital_id from ${TABLE}`)).rows.map((row) => row.hospital_id)

let first: unknown[] = []
let second: unknown[] = []
let kept: unknown[] = []
beforeAll(async () => {
  db = new PGlite()
  await db.exec(MOCK)
  for (const name of CHAIN) {
    if (name === '20261122000000_multi_admin.sql') await db.exec(`insert into auth.users (id, email, raw_app_meta_data) values ('${OP}', 'op@fake.test', '{"providers": ["google"]}'); insert into public.admins (user_id) values ('${OP}');`)
    await db.exec(readFileSync(fileOf(`./migrations/${name}`), 'utf-8'))
  }
  await db.exec(MIGRATION)
  first = await shape()
  await db.exec(`insert into auth.users (id, email) values ('${uid('99')}', 'x@fake.test'); insert into public.hospitals (id, owner_id, name, applicant_name, email, status) values ('${uid('98')}', '${uid('99')}', '가짜의원', '홍길동', 'x@fake.test', 'approved');`)
  await db.query(`insert into ${TABLE} (hospital_id, items) values ($1, $2)`, [uid('98'), JSON.stringify(ITEMS)])
  await db.exec(MIGRATION)
  second = await shape()
  kept = (await db.query(`select items from ${TABLE}`)).rows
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

describe('더한 항목 · 사례 저장 표', () => {
  it('AC-15606.1: 두 번 실행해도 모양과 자료가 그대로다', () => {
    expect(first.length).toBeGreaterThan(5)
    expect(second).toEqual(first)
    expect(kept).toEqual([{ items: ITEMS }])
  })

  it('AC-15606.1: 승인된 원장은 자기 의원 줄만 넣고 읽고 고친다', async () => {
    await become('other')
    expect(await insert()).toBe('ok 1')
    await become('owner')
    expect(await insert()).toBe('ok 1')
    expect(await seen()).toEqual([hospital('owner')])
    expect(await tryRun(`update ${TABLE} set items = '[]'`)).toBe('ok 1')
    await operator()
    expect((await db.query(`select items from ${TABLE} where hospital_id = $1`, [hospital('other')])).rows).toEqual([{ items: ITEMS }])
  })

  it('AC-15606.1: 의원 번호와 고친 때는 보낼 수 없고, 고치면 고친 때가 바뀐다', async () => {
    await become('owner')
    expect(await tryRun(`insert into ${TABLE} (hospital_id, items) values ($1, '[]')`, [hospital('other')])).toBe('error 42501')
    expect(await insert()).toBe('ok 1')
    expect(await tryRun(`update ${TABLE} set updated_at = now()`)).toBe('error 42501')
    const at = async () => String((await db.query<{ at: string }>(`select updated_at::text as at from ${TABLE}`)).rows[0].at)
    const before = await at()
    await tryRun(`update ${TABLE} set cases = '[]'`)
    expect(await at()).not.toBe(before)
  })

  it.each(['waiting', 'desk', 'nobody', 'anon'] as const)('AC-15606.1: %s은(는) 아무것도 못 한다', async (who) => {
    await db.query(`insert into ${TABLE} (hospital_id) values ($1), ($2)`, [hospital('owner'), hospital('waiting')])
    await become(who)
    expect(await insert()).toMatch(/^error/)
    if (who === 'anon') expect(await tryRun(`select * from ${TABLE}`)).toBe('error 42501')
    else {
      expect(await seen()).toEqual([])
      expect(await tryRun(`update ${TABLE} set items = '[]'`)).toBe('ok 0')
    }
  })

  it('AC-15606.1: 관리자 보기로는 읽지도 쓰지도 못하고, 지우기는 누구도 못 한다', async () => {
    await db.query(`insert into ${TABLE} (hospital_id) values ($1), ($2)`, [hospital('owner'), hospital('other')])
    await become('owner', true)
    expect(await seen()).toEqual([])
    expect(await tryRun(`update ${TABLE} set items = '[]'`)).toBe('ok 0')
    await operator()
    await db.exec(`delete from ${TABLE}`)
    await become('owner', true)
    expect(await insert()).toBe('error 42501')
    await become('owner')
    expect(await insert()).toBe('ok 1')
    expect(await tryRun(`delete from ${TABLE}`)).toBe('error 42501')
  })

  it('AC-15606.1: 의원을 지우면 함께 지워진다', async () => {
    await db.query(`insert into ${TABLE} (hospital_id) values ($1), ($2)`, [hospital('owner'), hospital('other')])
    await db.query('delete from public.hospitals where id = $1', [hospital('other')])
    expect(await seen()).toEqual([hospital('owner')])
  })

  it('AC-15606.2: 목록 모양이 아니거나 너무 크면 받지 않는다', async () => {
    await become('owner')
    expect(await insert({})).toBe('error 23514')
    expect(await insert([], 'x')).toBe('error 23514')
    expect(await insert(['x'.repeat(200_000)], ['x'.repeat(200_000)])).toBe('error 23514')
    expect(await insert(['x'.repeat(190_000)], ['x'.repeat(190_000)])).toBe('ok 1')
  })
})
