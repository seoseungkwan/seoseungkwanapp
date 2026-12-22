import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

// 병원별 도우미 판과 마지막 연결 때(helper_seen) DB 시험 (specs/helper-status REQ-18401). quietUpload.rls.test.ts와 같은 방법:
// 진짜 Postgres(PGlite)에서 지금 모든 migration → 이 파일 한 번 더. 실제 Supabase에는 붙지 않고 사람 · 메일 · 열쇠는 지어낸 것이다
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const FILE_NAME = '20261222160000_helper_seen.sql'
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
// boss = 관리자이자 승인된 원장, owner · other = 승인된 원장, desk = owner 병원 데스크
const USERS = { boss: uid('a0'), owner: uid('a1'), other: uid('b1'), waiting: uid('c1'), desk: uid('d1'), nobody: uid('e1') } as const
type Who = keyof typeof USERS
const STATUS: Partial<Record<Who, string>> = { boss: 'approved', owner: 'approved', other: 'approved', waiting: 'pending' }
const hospital = (who: Who) => `10000000-0000-4000-8000-${USERS[who].slice(-12)}`
const VIEW = '30000000-0000-4000-8000-000000000001'
const MINE = 'a'.repeat(64)
const OTHERS = 'b'.repeat(64)
const keyOf = (n: number) => n.toString(16).padStart(64, '0')
const sha = (text: string) => createHash('sha256').update(text).digest('hex')
const KEY = keyOf(1)
const OTHER_KEY = keyOf(2)

let db: PGlite
const operator = () => db.exec('reset role; reset request.jwt.claims; reset request.headers')
async function become(who: Who | 'anon', viewing = false) {
  await operator()
  if (who === 'anon') return db.exec('set role anon')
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
const note = (version: string | null, mark: string | null = null) => call('public.note_helper_seen($1, $2)', [version, mark])
const noteByKey = (key: string | null, version: string | null) => call('public.key_helper_seen($1, $2)', [key, version])
const read = async (sql: string, params: unknown[] = []) => {
  await operator()
  return (await db.query<Record<string, unknown>>(sql, params)).rows
}
/** 적힌 줄: [병원, 판]. 때는 아래 fresh로 본다 */
const seen = async () => (await read('select hospital_id, version from public.helper_seen order by hospital_id')).map((row) => [row.hospital_id, row.version])
/** 때를 옛날로 돌려 둔다(다시 적으면 지금으로 바뀌는지 보려고) */
const age = () => read(`update public.helper_seen set seen_at = now() - interval '5 days' returning 1`)
const fresh = async () => (await read(`select seen_at > now() - interval '1 minute' as now from public.helper_seen order by hospital_id`)).map((row) => row.now)
const plant = async (who: Who, key: string, kind = 'bit') => {
  await operator()
  await db.query('insert into public.upload_keys (hospital_id, kind, key_hash, created_by) values ($1, $2, $3, $4)', [hospital(who), kind, sha(key), USERS[who]])
}
const bind = async (who: Who, mark: string) => {
  await operator()
  await db.query('insert into public.auto_upload_status (hospital_id, bit_mark) values ($1, $2)', [hospital(who), mark])
}
const hide = async (who: Who) => {
  await operator()
  await db.query('insert into public.hidden_hospitals (hospital_id) values ($1)', [hospital(who)])
}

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
    if (STATUS[who] === undefined) continue
    await db.query(`insert into public.hospitals (id, owner_id, name, applicant_name, email, status) values ($1, $2, '가짜의원', '홍길동', $3, $4)`, [hospital(who), USERS[who], `${who}@fake.test`, STATUS[who]])
  }
  await db.query('insert into public.admins (user_id) values ($1)', [USERS.boss])
  await db.query(`insert into public.hospital_members (hospital_id, email) values ($1, 'desk@fake.test')`, [hospital('owner')])
  await db.query('insert into public.admin_views (id, user_id, hospital_id) values ($1, $2, $3)', [VIEW, USERS.boss, hospital('other')])
})

describe('REQ-18401 도우미 판과 마지막 연결 때', () => {
  it('AC-18401.1: 있던 함수 · 정책 · 권한은 그대로이고 표 하나와 함수 셋만 더하며, 두 번 돌려도 같다', () => {
    expect(MIGRATION).not.toBe('')
    expect(first.filter((line) => !before.includes(line)).map((line) => line.split(' ').slice(0, 2).join(' '))).toEqual([
      'acl helper_seen',
      'fn admin_helper_seen_list()',
      'fn key_helper_seen(text,text)',
      'fn note_helper_seen(text,text)',
    ])
    expect(before.filter((line) => !first.includes(line))).toEqual([])
    expect(second).toEqual(first)
  })

  it('AC-18401.1: 칸은 셋뿐이고 병원마다 한 줄이며, 병원이 지워지면 함께 지워진다. 아무도 표를 바로 읽거나 쓰지 못한다', async () => {
    expect((await read(`select column_name, data_type, is_nullable from information_schema.columns where table_schema = 'public' and table_name = 'helper_seen' order by ordinal_position`)).map((row) => Object.values(row))).toEqual([
      ['hospital_id', 'uuid', 'NO'],
      ['version', 'text', 'NO'],
      ['seen_at', 'timestamp with time zone', 'NO'],
    ])
    expect(await read(`select c.relrowsecurity as rls, (select count(*)::int from pg_policies where tablename = 'helper_seen') as policies from pg_class c where c.oid = 'public.helper_seen'::regclass`)).toEqual([{ rls: true, policies: 0 }])
    await plant('owner', KEY)
    await become('anon')
    await noteByKey(KEY, '0.30.0')
    for (const who of ['anon', 'owner', 'boss'] as const) {
      await become(who)
      for (const sql of ['select * from public.helper_seen', `update public.helper_seen set version = '9.9.9'`, `insert into public.helper_seen (hospital_id, version) values ('${hospital('other')}', '1.0.0')`, 'delete from public.helper_seen']) {
        expect([who, sql, await db.query(sql).then(() => 'ok', (error: { code?: string }) => error.code)]).toEqual([who, sql, '42501'])
      }
    }
    expect(await seen()).toEqual([[hospital('owner'), '0.30.0']])
    await db.query('delete from public.hospitals where id = $1', [hospital('owner')])
    expect(await seen()).toEqual([])
  })

  it('AC-18401.1: 실행 권한 — 로그인 안 한 사람은 열쇠 함수 하나만, 표는 아무 권한도 없다(함수 안 검사와 따로 본다)', async () => {
    const can = async (role: string) =>
      Object.values(
        (await read(`select has_function_privilege('${role}', 'public.note_helper_seen(text,text)', 'execute') as note,
          has_function_privilege('${role}', 'public.key_helper_seen(text,text)', 'execute') as by_key,
          has_function_privilege('${role}', 'public.admin_helper_seen_list()', 'execute') as list,
          has_table_privilege('${role}', 'public.helper_seen', 'select, insert, update, delete, truncate, references, trigger') as any_table`))[0]!,
      )
    expect(await can('anon')).toEqual([false, true, false, false])
    expect(await can('authenticated')).toEqual([true, true, true, false])
  })

  it('AC-18401.2: 원장 · 데스크가 적으면 자기 병원 한 줄에 판과 지금 때가 적히고, 다시 적으면 그 줄이 바뀐다', async () => {
    await become('owner')
    expect(await note('0.28.0')).toBe(true)
    expect(await seen()).toEqual([[hospital('owner'), '0.28.0']])
    expect(await fresh()).toEqual([true])
    await age()
    await become('desk')
    expect(await note('0.30.0')).toBe(true)
    expect(await seen()).toEqual([[hospital('owner'), '0.30.0']])
    expect(await fresh()).toEqual([true])
  })

  it('AC-18401.2: 관리자 계정 · 보는 중 · 승인 전 · 병원 없음 · 숨긴 병원 · 로그인 안 함은 거절이고 줄이 바뀌지 않는다', async () => {
    await hide('other')
    for (const who of ['boss', 'waiting', 'nobody', 'other', 'anon'] as const) {
      await become(who)
      expect([who, await note('0.30.0')]).toEqual([who, '42501'])
    }
    await become('boss', true)
    expect(await note('0.30.0')).toBe('42501')
    expect(await seen()).toEqual([])
  })

  it('AC-18401.3: 묶인 비트 표시와 다르거나 표시 없이 부르면 거짓이고 적지 않으며, 묶인 표시가 없는 병원은 적는다', async () => {
    await bind('owner', MINE)
    await become('owner')
    expect(await note('0.30.0', OTHERS)).toBe(false)
    expect(await note('0.30.0', null)).toBe(false)
    expect(await seen()).toEqual([])
    await become('owner')
    expect(await note('0.30.0', MINE)).toBe(true)
    await become('other')
    expect(await note('0.18.2', null)).toBe(true)
    expect(await seen()).toEqual([[hospital('owner'), '0.30.0'], [hospital('other'), '0.18.2']])
    await become('other')
    expect(await note('0.18.2', '표시 아님')).toBe('22023')
  })

  it('AC-18401.4: 로그인 없이 살아 있는 비트 열쇠로 적으면 그 열쇠의 병원 줄에만 적히고 돌려주는 것이 없다', async () => {
    await plant('owner', KEY)
    await plant('other', OTHER_KEY)
    await become('anon')
    expect(await noteByKey(KEY, '0.30.0')).toBe('')
    expect(await seen()).toEqual([[hospital('owner'), '0.30.0']])
    await age()
    await become('anon')
    expect(await noteByKey(OTHER_KEY, '0.30.1')).toBe('')
    expect(await seen()).toEqual([[hospital('owner'), '0.30.0'], [hospital('other'), '0.30.1']])
    expect(await fresh()).toEqual([false, true])
    expect(await read(`select pg_get_function_identity_arguments(oid) as args, pg_get_function_result(oid) as result, proconfig from pg_proc where proname = 'key_helper_seen'`)).toEqual([
      { args: 'p_key text, p_version text', result: 'void', proconfig: ['search_path=""', 'statement_timeout=8s'] },
    ])
  })

  it('AC-18401.4: 틀린 · 끊긴 · 의사랑 종류 · 숨긴 병원 열쇠와 열쇠 없음은 거절이고 줄이 생기지 않는다', async () => {
    await plant('owner', KEY)
    await db.query('update public.upload_keys set revoked_at = now()')
    await plant('owner', keyOf(4), 'uis')
    await plant('other', OTHER_KEY)
    await hide('other')
    await become('anon')
    for (const key of [KEY, keyOf(4), OTHER_KEY, keyOf(3), '', null]) expect([key, await noteByKey(key, '0.30.0')]).toEqual([key, '42501'])
    expect(await seen()).toEqual([])
  })

  it('AC-18401.5: 판 번호 모양이 아니면 두 함수 모두 거절이고 줄이 바뀌지 않는다', async () => {
    await plant('owner', KEY)
    const bad = ['', null, '0.30', '0.30.0.1', 'v0.30.0', '0.30.0 ', '0.30.0\n', '홍길동', `${'9'.repeat(10)}.0.0`]
    for (const version of bad) {
      await become('anon')
      expect([version, await noteByKey(KEY, version)]).toEqual([version, '22023'])
      await become('owner')
      expect([version, await note(version)]).toEqual([version, '22023'])
    }
    expect(await seen()).toEqual([])
  })

  it('AC-18401.6: 관리자는 승인된 병원의 적힌 줄만 읽고, 관리자가 아니거나 로그인하지 않으면 거절이다', async () => {
    await plant('owner', KEY)
    await plant('other', OTHER_KEY)
    await become('anon')
    await noteByKey(KEY, '0.30.0')
    await noteByKey(OTHER_KEY, '0.28.0')
    const list = async () => (await db.query<Record<string, unknown>>('select * from public.admin_helper_seen_list()')).rows
    await become('boss')
    const rows = await list()
    expect(rows.map((row) => [Object.keys(row), row.hospital_id, row.version, row.seen_at instanceof Date])).toEqual([
      [['hospital_id', 'version', 'seen_at'], hospital('owner'), '0.30.0', true],
      [['hospital_id', 'version', 'seen_at'], hospital('other'), '0.28.0', true],
    ])
    await operator()
    await db.query(`update public.hospitals set status = 'rejected' where id = $1`, [hospital('other')])
    await become('boss')
    expect((await list()).map((row) => row.hospital_id)).toEqual([hospital('owner')])
    for (const who of ['owner', 'desk', 'nobody', 'anon'] as const) {
      await become(who)
      expect([who, await list().catch((error: { code?: string }) => error.code)]).toEqual([who, '42501'])
    }
  })
})
