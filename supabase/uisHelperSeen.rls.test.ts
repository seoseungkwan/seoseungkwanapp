import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

// 의사랑 병원의 도우미 판과 마지막 연결 때(uis_helper_seen) DB 시험 (specs/uis-helper-status REQ-20501). helperSeen.rls.test.ts와 같은 방법:
// 진짜 Postgres(PGlite)에서 지금 모든 migration → 이 파일 한 번 더. 실제 Supabase에는 붙지 않고 사람 · 메일은 지어낸 것이다
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const FILE_NAME = '20261225110000_uis_helper_seen.sql'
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
// boss = 관리자이자 의사랑 병원 원장, owner = 의사랑 원장, moved = 가입은 비트 · 병원 정보에서 의사랑으로 바꾼 원장, left = 거꾸로 비트로 바꾼 원장, bit = 비트 원장, desk = owner 병원 데스크
const USERS = { boss: uid('a0'), owner: uid('a1'), moved: uid('a2'), left: uid('a3'), bit: uid('b1'), waiting: uid('c1'), desk: uid('d1'), nobody: uid('e1') } as const
type Who = keyof typeof USERS
const CLINICS: Partial<Record<Who, { status: string; emr: string }>> = {
  boss: { status: 'approved', emr: 'uisarang' },
  owner: { status: 'approved', emr: 'uisarang' },
  moved: { status: 'approved', emr: 'bit' },
  left: { status: 'approved', emr: 'uisarang' },
  bit: { status: 'approved', emr: 'bit' },
  waiting: { status: 'pending', emr: 'uisarang' },
}
const hospital = (who: Who) => `10000000-0000-4000-8000-${USERS[who].slice(-12)}`
const VIEW = '30000000-0000-4000-8000-000000000001'

let db: PGlite
const operator = () => db.exec('reset role; reset request.jwt.claims; reset request.headers')
async function become(who: Who | 'anon', viewing = false) {
  await operator()
  if (who === 'anon') return db.exec('set role anon')
  me = who
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: USERS[who], email: `${who}@fake.test` })])
  if (viewing) await db.query(`select set_config('request.headers', $1, false)`, [JSON.stringify({ 'x-ssk-view': VIEW })])
  await db.exec('set role authenticated')
}
/** 함수 답 하나 또는 오류 번호 */
async function call(sql: string, params: unknown[] = []): Promise<unknown> {
  try {
    return (await db.query<{ v: unknown }>(`select ${sql} as v`, params)).rows[0]?.v
  } catch (error) {
    return (error as { code?: string }).code
  }
}
/** 이어진 병원(p_hospital_id)은 따로 주지 않으면 그 사람 병원 */
let me: Who = 'owner'
const note = (version: string | null, linked: string | null = hospital(me)) => call('public.note_uis_helper_seen($1, $2)', [version, linked])
const read = async (sql: string, params: unknown[] = []) => {
  await operator()
  return (await db.query<Record<string, unknown>>(sql, params)).rows
}
/** 적힌 줄: [병원, 판] */
const seen = async () => (await read('select hospital_id, version from public.uis_helper_seen order by hospital_id')).map((row) => [row.hospital_id, row.version])
/** 때를 옛날로 돌려 둔다(다시 적으면 지금으로 바뀌는지 보려고) */
const age = () => read(`update public.uis_helper_seen set seen_at = now() - interval '5 days' returning 1`)
const fresh = async () => (await read(`select seen_at > now() - interval '1 minute' as now from public.uis_helper_seen order by hospital_id`)).map((row) => row.now)

/** 이 파일 말고 있던 함수 · 정책 · 표 권한 */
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
    const clinic = CLINICS[who]
    if (clinic === undefined) continue
    await db.query(`insert into public.hospitals (id, owner_id, name, applicant_name, email, status, emr) values ($1, $2, '가짜의원', '홍길동', $3, $4, $5)`, [hospital(who), USERS[who], `${who}@fake.test`, clinic.status, clinic.emr])
  }
  await db.query(`insert into public.clinic_profiles (hospital_id, emr, hours) values ($1, 'uisarang', '[{}, {}, {}, {}, {}, {}, {}]'), ($2, 'bit', '[{}, {}, {}, {}, {}, {}, {}]')`, [hospital('moved'), hospital('left')])
  await db.query('insert into public.admins (user_id) values ($1)', [USERS.boss])
  await db.query(`insert into public.hospital_members (hospital_id, email) values ($1, 'desk@fake.test')`, [hospital('owner')])
  await db.query('insert into public.admin_views (id, user_id, hospital_id) values ($1, $2, $3)', [VIEW, USERS.boss, hospital('owner')])
})

describe('REQ-20501 의사랑 도우미 판과 마지막 연결 때', () => {
  it('AC-20501.1: 있던 함수 · 정책 · 권한은 그대로이고 표 하나와 함수 둘만 더하며, 두 번 돌려도 같다', () => {
    expect(MIGRATION).not.toBe('')
    expect(first.filter((line) => !before.includes(line)).map((line) => line.split(' ').slice(0, 2).join(' '))).toEqual([
      'acl uis_helper_seen',
      'fn admin_clinic_helpers()',
      'fn note_uis_helper_seen(text,uuid)',
    ])
    expect(before.filter((line) => !first.includes(line))).toEqual([])
    expect(second).toEqual(first)
  })

  it('AC-20501.1: 칸은 셋뿐이고 병원마다 한 줄이며, 병원이 지워지면 함께 지워진다. 아무도 표를 바로 읽거나 쓰지 못한다', async () => {
    expect((await read(`select column_name, data_type, is_nullable from information_schema.columns where table_schema = 'public' and table_name = 'uis_helper_seen' order by ordinal_position`)).map((row) => Object.values(row))).toEqual([
      ['hospital_id', 'uuid', 'NO'],
      ['version', 'text', 'NO'],
      ['seen_at', 'timestamp with time zone', 'NO'],
    ])
    expect(await read(`select c.relrowsecurity as rls, (select count(*)::int from pg_policies where tablename = 'uis_helper_seen') as policies from pg_class c where c.oid = 'public.uis_helper_seen'::regclass`)).toEqual([{ rls: true, policies: 0 }])
    await become('owner')
    await note('1.2.0')
    for (const who of ['anon', 'owner', 'boss'] as const) {
      await become(who)
      for (const sql of ['select * from public.uis_helper_seen', `update public.uis_helper_seen set version = '9.9.9'`, `insert into public.uis_helper_seen (hospital_id, version) values ('${hospital('moved')}', '1.0.0')`, 'delete from public.uis_helper_seen']) {
        expect([who, sql, await db.query(sql).then(() => 'ok', (error: { code?: string }) => error.code)]).toEqual([who, sql, '42501'])
      }
    }
    expect(await seen()).toEqual([[hospital('owner'), '1.2.0']])
    await db.query('delete from public.hospitals where id = $1', [hospital('owner')])
    expect(await seen()).toEqual([])
  })

  it('AC-20501.2: 의사랑 원장이 적으면 자기 병원 한 줄에 판과 지금 때가 적히고 돌려주는 것이 없다. 다시 적으면 그 줄이 바뀐다', async () => {
    await become('owner')
    expect(await note('1.1.0')).toBe('')
    expect(await seen()).toEqual([[hospital('owner'), '1.1.0']])
    await age()
    expect(await fresh()).toEqual([false])
    await become('owner')
    expect(await note('1.2.0')).toBe('')
    expect(await seen()).toEqual([[hospital('owner'), '1.2.0']])
    expect(await fresh()).toEqual([true])
  })

  it('AC-20501.2: 관리자를 겸한 의사랑 원장과, 병원 정보에서 의사랑으로 바꾼 병원도 자기 병원에 적힌다', async () => {
    for (const who of ['boss', 'moved'] as const) {
      await become(who)
      expect([who, await note('1.2.0')]).toEqual([who, ''])
    }
    expect(await seen()).toEqual([[hospital('boss'), '1.2.0'], [hospital('moved'), '1.2.0']])
  })

  it('AC-20501.2: 이미 적힌 때보다 먼저 시작한 부름은 새 판을 덮지 않는다(늦게 처리된 옛 부름)', async () => {
    await become('owner')
    await note('1.2.0')
    await read(`update public.uis_helper_seen set seen_at = now() + interval '1 minute' returning 1`)
    await become('owner')
    expect(await note('1.1.0')).toBe('')
    expect(await seen()).toEqual([[hospital('owner'), '1.2.0']])
  })

  it('AC-20501.3: 준 병원이 지금 로그인한 병원과 다르거나 없으면 거절이다(다른 탭에서 계정을 바꾼 경우)', async () => {
    await become('owner')
    for (const linked of [hospital('moved'), hospital('bit'), null]) expect([linked, await note('1.2.0', linked)]).toEqual([linked, '42501'])
    expect(await seen()).toEqual([])
  })

  it('AC-20501.3: 비트 병원 · 비트로 바꾼 병원 · 승인 전 · 병원 없음 · 데스크 · 보는 중 · 숨긴 병원은 거절이고 줄이 바뀌지 않는다', async () => {
    for (const who of ['bit', 'left', 'waiting', 'nobody', 'desk'] as const) {
      await become(who)
      expect([who, await note('1.2.0')]).toEqual([who, '42501'])
    }
    await become('desk')
    expect(await note('1.2.0', hospital('owner'))).toBe('42501')
    await become('boss', true)
    expect([await note('1.2.0'), await note('1.2.0', hospital('owner'))]).toEqual(['42501', '42501'])
    await operator()
    await db.query('insert into public.hidden_hospitals (hospital_id) values ($1)', [hospital('owner')])
    await become('owner')
    expect(await note('1.2.0')).toBe('42501')
    expect(await seen()).toEqual([])
  })

  it('AC-20501.3: 실행 권한 — 로그인 안 한 사람은 두 함수 모두 못 부르고, 표는 아무 권한도 없다', async () => {
    const can = async (role: string) =>
      Object.values(
        (await read(`select has_function_privilege('${role}', 'public.note_uis_helper_seen(text,uuid)', 'execute') as note,
          has_function_privilege('${role}', 'public.admin_clinic_helpers()', 'execute') as list,
          has_table_privilege('${role}', 'public.uis_helper_seen', 'select, insert, update, delete, truncate, references, trigger') as any_table`))[0]!,
      )
    expect(await can('anon')).toEqual([false, false, false])
    expect(await can('authenticated')).toEqual([true, true, false])
  })

  it('AC-20501.4: 판 번호 모양이 아니면 거절이고 줄이 바뀌지 않는다', async () => {
    await become('owner')
    for (const version of ['', null, '1.2', '1.2.0.1', 'v1.2.0', '1.2.0 ', '1.2.0\n', '홍길동', `${'9'.repeat(10)}.0.0`]) expect([version, await note(version)]).toEqual([version, '22023'])
    expect(await seen()).toEqual([])
  })

  it('AC-20501.5: 관리자는 승인된 병원마다 지금 쓰는 프로그램과 의사랑 판 · 때를 읽는다. 의사랑이 아니거나 적힌 줄이 없으면 판과 때가 비어 있다', async () => {
    for (const who of ['owner', 'moved'] as const) {
      await become(who)
      await note('1.2.0')
    }
    // 전에 의사랑이던 병원에 남은 줄은 보이지 않는다
    await read(`insert into public.uis_helper_seen (hospital_id, version) values ($1, '1.1.0') returning 1`, [hospital('left')])
    await become('boss')
    const { rows } = await db.query<Record<string, unknown>>('select * from public.admin_clinic_helpers()')
    expect(Object.keys(rows[0]!)).toEqual(['hospital_id', 'emr', 'version', 'seen_at'])
    expect(rows.map((row) => [row.hospital_id, row.emr, row.version, row.seen_at !== null])).toEqual([
      [hospital('boss'), 'uisarang', null, false],
      [hospital('owner'), 'uisarang', '1.2.0', true],
      [hospital('moved'), 'uisarang', '1.2.0', true],
      [hospital('left'), 'bit', null, false],
      [hospital('bit'), 'bit', null, false],
    ])
  })

  it('AC-20501.5: 관리자가 아니면 거절이다', async () => {
    for (const who of ['owner', 'bit', 'desk', 'nobody'] as const) {
      await become(who)
      expect([who, await call('(select count(*) from public.admin_clinic_helpers())')]).toEqual([who, '42501'])
    }
  })
})
