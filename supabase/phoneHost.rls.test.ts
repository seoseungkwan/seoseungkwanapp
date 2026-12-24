import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

// 늘 연결의 병원 확인 함수 phone_host_mine DB 시험 (specs/phone-always AC-19702.4 · AC-19702.9). helperSeen.rls.test.ts와 같은 방법:
// 진짜 Postgres(PGlite)에서 지금 모든 migration → 이 파일 한 번 더. 실제 Supabase에는 붙지 않고 사람 · 메일은 지어낸 것이다
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const FILE_NAME = '20261224130000_phone_host_mine.sql'
const PATH = fileOf(`./migrations/${FILE_NAME}`)
const MIGRATION = existsSync(PATH) ? readFileSync(PATH, 'utf-8') : ''
const ALL = readdirSync(fileOf('./migrations/')).filter((name) => name.endsWith('.sql')).sort()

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
// boss = 관리자이자 승인된 원장, chief = 자기 병원이 없는 관리자, owner · other = 승인된 원장, desk = owner 병원 데스크
const USERS = { boss: uid('a0'), chief: uid('a9'), owner: uid('a1'), other: uid('b1'), waiting: uid('c1'), desk: uid('d1'), nobody: uid('e1') } as const
type Who = keyof typeof USERS
const STATUS: Partial<Record<Who, string>> = { boss: 'approved', owner: 'approved', other: 'approved', waiting: 'pending' }
const hospital = (who: Who) => `10000000-0000-4000-8000-${USERS[who].slice(-12)}`
const VIEW = '30000000-0000-4000-8000-000000000001'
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
/** 함수 답 또는 오류 번호 */
async function mine(mark: string | null): Promise<unknown> {
  try {
    return (await db.query<{ v: unknown }>('select public.phone_host_mine($1) as v', [mark])).rows[0]?.v
  } catch (error) {
    return (error as { code?: string }).code
  }
}
const bind = async (who: Who, mark: string | null) => {
  await operator()
  await db.query('insert into public.auto_upload_status (hospital_id, bit_mark) values ($1, $2)', [hospital(who), mark])
}

/** 있는 함수 · 정책 · 표 권한 */
const shape = async () =>
  (
    await db.query<{ line: string }>(`
      select 'fn ' || p.oid::regprocedure::text || ' ' || md5(pg_get_functiondef(p.oid)) || ' ' || coalesce(p.proacl::text, '') as line
        from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
      union all select 'pol ' || tablename || ' ' || policyname || ' ' || coalesce(qual, '') || ' ' || coalesce(with_check, '') from pg_policies
      union all select 'acl ' || c.relname || ' ' || coalesce(c.relacl::text, '') from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
      order by 1`)
  ).rows.map((row) => row.line)

let before: string[] = []
let first: string[] = []
let second: string[] = []
beforeAll(async () => {
  db = new PGlite()
  await db.exec(MOCK)
  for (const name of ALL) {
    if (name === '20261122000000_multi_admin.sql') await db.exec(`insert into auth.users (id, email, raw_app_meta_data) values ('${OP}', 'op@fake.test', '{"providers": ["google"]}'); insert into public.admins (user_id) values ('${OP}');`)
    if (name === FILE_NAME) before = await shape()
    await db.exec(readFileSync(fileOf(`./migrations/${name}`), 'utf-8'))
    if (name === FILE_NAME) {
      first = await shape()
      await db.exec(MIGRATION)
      second = await shape()
    }
  }
}, 180_000)
afterAll(() => db?.close())
beforeEach(async () => {
  await operator()
  await db.exec('truncate auth.users cascade')
  for (const who of Object.keys(USERS) as Who[]) {
    await db.query('insert into auth.users (id, email) values ($1, $2)', [USERS[who], `${who}@fake.test`])
    if (STATUS[who] === undefined) continue
    await db.query(`insert into public.hospitals (id, owner_id, name, applicant_name, email, status) values ($1, $2, '가짜의원', '홍길동', $3, $4)`, [hospital(who), USERS[who], `${who}@fake.test`, STATUS[who]])
  }
  await db.query('insert into public.admins (user_id) values ($1), ($2)', [USERS.boss, USERS.chief])
  await db.query(`insert into public.hospital_members (hospital_id, email) values ($1, 'desk@fake.test')`, [hospital('owner')])
  await db.query('insert into public.admin_views (id, user_id, hospital_id) values ($1, $2, $3)', [VIEW, USERS.boss, hospital('other')])
})

describe('REQ-19702 이 PC에 등록한 병원의 계정인가', () => {
  it('AC-19702.9: 있던 함수 · 정책 · 권한은 그대로이고 읽기만 하는 함수 하나만 더하며, 두 번 돌려도 같다', async () => {
    expect(MIGRATION).not.toBe('')
    expect(first.filter((line) => !before.includes(line)).map((line) => line.split(' ').slice(0, 2).join(' '))).toEqual(['fn phone_host_mine(text)'])
    expect(before.filter((line) => !first.includes(line))).toEqual([])
    expect(second).toEqual(first)
    expect((await db.query(`select provolatile, prosecdef, proconfig from pg_proc where proname = 'phone_host_mine'`)).rows).toEqual([{ provolatile: 's', prosecdef: true, proconfig: ['search_path=""'] }])
  })

  it('AC-19702.9: 로그인한 사람만 부른다', async () => {
    const can = async (role: string) => (await db.query<{ v: boolean }>(`select has_function_privilege('${role}', 'public.phone_host_mine(text)', 'execute') as v`)).rows[0]?.v
    expect([await can('anon'), await can('authenticated')]).toEqual([false, true])
    await become('anon')
    expect(await mine(MINE)).toBe('42501')
  })

  it('AC-19702.9: 관리자이면서 자기 병원이 있는 계정도 원장 계정과 똑같이 참이다(묶인 표시가 같거나 아직 없음)', async () => {
    for (const who of ['owner', 'boss'] as const) {
      await become(who)
      expect([who, await mine(MINE)]).toEqual([who, true])
      await bind(who, MINE)
      await become(who)
      expect([who, await mine(MINE)]).toEqual([who, true])
    }
  })

  it('AC-19702.4 · AC-19702.9: 그 병원에 묶인 비트 표시와 다르거나 표시 없이 부르면 거짓이다. 관리자도 같다', async () => {
    for (const who of ['owner', 'boss'] as const) {
      await bind(who, MINE)
      await become(who)
      expect([who, await mine(OTHERS), await mine(null)]).toEqual([who, false, false])
    }
    await become('other')
    expect(await mine('표시 아님')).toBe('22023')
  })

  it('AC-19702.9: 다른 의원을 보는 중 · 자기 병원 없는 관리자 · 데스크 · 승인 전 · 병원 없음 · 숨긴 병원은 거절이다', async () => {
    await operator()
    await db.query('insert into public.hidden_hospitals (hospital_id) values ($1)', [hospital('other')])
    await become('boss', true)
    expect(await mine(MINE)).toBe('42501')
    for (const who of ['chief', 'desk', 'waiting', 'nobody', 'other'] as const) {
      await become(who)
      expect([who, await mine(MINE)]).toEqual([who, '42501'])
    }
  })

  it('AC-19702.9: 아무것도 적지 않는다(도우미 현황 · 비트 표시)', async () => {
    await become('boss')
    expect(await mine(MINE)).toBe(true)
    await operator()
    expect((await db.query('select (select count(*)::int from public.helper_seen) as seen, (select count(*)::int from public.auto_upload_status) as marks')).rows).toEqual([{ seen: 0, marks: 0 }])
  })
})
