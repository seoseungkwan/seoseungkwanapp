import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

// 이 PC 비트가 이 병원 것인지 답하는 DB 함수 is_my_bit (specs/dash-save REQ-13701). samCheck.rls.test.ts와 같은 방법:
// 진짜 Postgres(PGlite)에서 지금 모든 migration → 이 파일 → 이 파일. 실제 Supabase에는 붙지 않고 사람 · 메일 · 비트 표시는 지어낸 것이다
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const FILE_NAME = '20261214110000_is_my_bit.sql'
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
// owner = 관리자이자 승인된 원장, other = 승인된 다른 병원 원장
const USERS = { owner: uid('a1'), other: uid('b1'), waiting: uid('c1'), refused: uid('c9'), desk: uid('d1'), nobody: uid('e1') } as const
type Who = keyof typeof USERS
const STATUS: Partial<Record<Who, string>> = { owner: 'approved', other: 'approved', waiting: 'pending', refused: 'rejected' }
const hospital = (who: Who) => `10000000-0000-4000-8000-${USERS[who].slice(-12)}`
const VIEW = '30000000-0000-4000-8000-000000000001' // owner(관리자)가 other 의원을 보는 중
const MINE = 'a'.repeat(64)
const OTHERS = 'b'.repeat(64)

let db: PGlite
const operator = () => db.exec('reset role; reset request.jwt.claims; reset request.headers')
async function become(who: Who | 'anon', viewing = false) {
  await operator()
  if (who === 'anon') return db.exec('set role anon')
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: USERS[who], email: `${who}@fake.test` })])
  if (viewing) await db.query(`select set_config('request.headers', $1, false)`, [JSON.stringify({ 'x-ssk-view': VIEW })])
  await db.exec('set role authenticated')
}
/** is_my_bit의 답 또는 오류 번호 */
async function ask(mark: string | null): Promise<unknown> {
  try {
    return (await db.query<{ same: unknown }>('select public.is_my_bit($1) as same', [mark])).rows[0]!.same
  } catch (error) {
    return (error as { code?: string }).code
  }
}
/** 운영자가 올림 상태 줄을 심는다(저절로 올리기가 잡은 모양) */
async function bind(who: Who, mark: string | null) {
  await operator()
  await db.query(`insert into public.auto_upload_status (hospital_id, through_day, bit_mark, error_code) values ($1, '2026-12-09', $2, 'E-AUTO-UPLOAD')`, [hospital(who), mark])
}
const statusRows = async () => {
  await operator()
  return (await db.query(`select to_jsonb(s) as line from public.auto_upload_status s order by s.hospital_id`)).rows
}
/** 이 파일이 바꾸면 안 되는 것: public의 표 칸 · 정책 · 함수(is_my_bit 빼고)의 정의와 권한 */
const shape = async () =>
  (
    await db.query<{ line: string }>(`
      select 'col ' || table_name || '.' || column_name || ' ' || data_type as line from information_schema.columns where table_schema = 'public'
      union all select 'pol ' || tablename || ' ' || policyname || ' ' || coalesce(qual, '') || ' ' || coalesce(with_check, '') from pg_policies
      union all select 'fn ' || p.oid::regprocedure::text || ' ' || md5(pg_get_functiondef(p.oid)) || ' ' || coalesce(p.proacl::text, '')
        from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and p.proname <> 'is_my_bit'
      union all select 'acl ' || c.relname || ' ' || coalesce(c.relacl::text, '') from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
      order by 1`)
  ).rows.map((row) => row.line)
const itself = async () =>
  (
    await db.query(`select pg_get_functiondef(oid) as def, proacl::text as acl, prosecdef, provolatile, proconfig::text as config
                      from pg_proc where pronamespace = 'public'::regnamespace and proname = 'is_my_bit'`)
  ).rows as { def: string; acl: string; prosecdef: boolean; provolatile: string; config: string }[]

let before: string[] = []
let after: string[] = []
let first: unknown[] = []
beforeAll(async () => {
  db = new PGlite()
  await db.exec(MOCK)
  for (const name of CHAIN) {
    if (name === '20261122000000_multi_admin.sql') await db.exec(`insert into auth.users (id, email, raw_app_meta_data) values ('${OP}', 'op@fake.test', '{"providers": ["google"]}'); insert into public.admins (user_id) values ('${OP}');`)
    await db.exec(readFileSync(fileOf(`./migrations/${name}`), 'utf-8'))
  }
  before = await shape()
  await db.exec(MIGRATION)
  first = await itself()
  await db.exec(MIGRATION)
  after = await shape()
}, 180_000)
afterAll(() => db?.close())
beforeEach(async () => {
  await operator()
  await db.exec('truncate auth.users cascade')
  for (const who of Object.keys(USERS) as Who[]) {
    await db.query('insert into auth.users (id, email) values ($1, $2)', [USERS[who], `${who}@fake.test`])
    if (STATUS[who] === undefined) continue
    await db.query(`insert into public.hospitals (id, owner_id, name, applicant_name, email, status) values ($1, $2, '가짜의원', '홍길동', $3, $4)`, [
      hospital(who),
      USERS[who],
      `${who}@fake.test`,
      STATUS[who],
    ])
  }
  await db.query('insert into public.admins (user_id) values ($1)', [USERS.owner])
  await db.query(`insert into public.hospital_members (hospital_id, email) values ($1, 'desk@fake.test')`, [hospital('owner')])
  await db.query('insert into public.admin_views (id, user_id, hospital_id) values ($1, $2, $3)', [VIEW, USERS.owner, hospital('other')])
})

describe('is_my_bit: 이 PC 비트가 이 병원 것인지', () => {
  it('AC-13701.1: 묶인 표시와 같으면 참, 다르거나 표시가 없으면 거짓이고 다른 병원 표시로는 참이 되지 않는다', async () => {
    await bind('owner', MINE)
    await bind('other', OTHERS)
    await become('owner')
    expect([await ask(MINE), await ask(OTHERS), await ask(null), await ask('')]).toEqual([true, false, false, false])
    await become('other')
    expect([await ask(MINE), await ask(OTHERS)]).toEqual([false, true])
  })

  it('AC-13701.1: 묶인 표시가 없는 병원은 번호 없는 비트(null)에만 참, 올림 상태 줄이 없으면 늘 거짓이다', async () => {
    await bind('owner', null)
    await become('owner')
    expect([await ask(null), await ask(MINE)]).toEqual([true, false])
    await become('other')
    expect([await ask(null), await ask(OTHERS)]).toEqual([false, false])
  })

  it('AC-13701.2: 데스크 · 승인 전 · 거절 · 병원 없음은 거짓이고 anon은 부르지 못한다', async () => {
    for (const who of ['owner', 'waiting', 'refused'] as const) await bind(who, MINE)
    for (const who of ['desk', 'waiting', 'refused', 'nobody'] as const) {
      await become(who)
      expect([who, await ask(MINE), await ask(null)]).toEqual([who, false, false])
    }
    await become('anon')
    expect(await ask(MINE)).toBe('42501')
  })

  it('AC-13701.2: 다른 의원을 보는 중이면 내 표시로도 그 의원 표시로도 거짓이다', async () => {
    await bind('owner', MINE)
    await bind('other', OTHERS)
    await become('owner', true)
    expect([await ask(MINE), await ask(OTHERS)]).toEqual([false, false])
  })

  it('AC-13701.3: 두 번 실행해도 함수가 그대로이고(정의자 · 안정 · search_path 빔 · authenticated만) 다른 것은 바뀌지 않는다', async () => {
    const [fn, ...more] = await itself()
    expect(more).toEqual([])
    expect(first).toEqual([fn])
    expect(fn).toMatchObject({ prosecdef: true, provolatile: 's', config: '{"search_path=\\"\\""}' })
    expect(fn!.acl).toMatch(/authenticated=X/)
    expect(fn!.acl).not.toMatch(/anon=|[{,]=X/)
    expect(before.length).toBeGreaterThan(100)
    expect(after).toEqual(before)
  })

  it('AC-13701.3: 여러 번 물어도 올림 상태 줄(표시 · 잡음 · 오류 번호)이 그대로다', async () => {
    await bind('owner', MINE)
    const kept = await statusRows()
    await become('owner')
    for (const mark of [MINE, OTHERS, null]) await ask(mark)
    expect(await statusRows()).toEqual(kept)
  })
})
