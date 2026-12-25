import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

// 로그인하지 않은 의사랑 PC가 올리기 열쇠로 도우미 판 적기 DB 시험 (specs/uis-helper-status REQ-20504). uisHelperSeen.rls.test.ts와 같은 방법:
// 진짜 Postgres(PGlite)에서 지금 모든 migration → 이 파일 한 번 더. 실제 Supabase에는 붙지 않고 사람 · 메일 · 열쇠는 지어낸 것이다
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const FILE_NAME = '20261225150000_uis_key_helper_seen.sql'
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
// owner · other = 의사랑 병원, left = 가입은 의사랑 · 병원 정보에서 비트로 바꾼 병원, bit = 비트 병원
const USERS = { owner: uid('a1'), other: uid('a2'), left: uid('a3'), bit: uid('b1') } as const
type Who = keyof typeof USERS
const hospital = (who: Who) => `10000000-0000-4000-8000-${USERS[who].slice(-12)}`
const keyOf = (n: number) => n.toString(16).padStart(64, '0')
const sha = (text: string) => createHash('sha256').update(text).digest('hex')
const KEY = keyOf(1)

let db: PGlite
const operator = () => db.exec('reset role; reset request.jwt.claims')
const read = async (sql: string, params: unknown[] = []) => {
  await operator()
  return (await db.query<Record<string, unknown>>(sql, params)).rows
}
/** 로그인하지 않은 채 열쇠로 적기: 함수 답(void = 빈 글) 또는 오류 번호 */
async function note(key: string | null, version: string | null): Promise<unknown> {
  await operator()
  await db.exec('set role anon')
  try {
    return (await db.query<{ v: unknown }>('select public.uis_key_helper_seen($1, $2) as v', [key, version])).rows[0]?.v
  } catch (error) {
    return (error as { code?: string }).code
  }
}
const plant = (who: Who, key: string, kind = 'uis') =>
  read('insert into public.upload_keys (hospital_id, kind, key_hash, created_by) values ($1, $2, $3, $4) returning 1', [hospital(who), kind, sha(key), USERS[who]])
/** 적힌 줄: [병원, 판, 방금 적힘] */
const seen = async () =>
  (await read(`select hospital_id, version, seen_at > now() - interval '1 minute' as fresh from public.uis_helper_seen order by hospital_id`)).map((row) => [row.hospital_id, row.version, row.fresh])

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
    await db.query(`insert into public.hospitals (id, owner_id, name, applicant_name, email, status, emr) values ($1, $2, '가짜의원', '홍길동', $3, 'approved', $4)`, [hospital(who), USERS[who], `${who}@fake.test`, who === 'bit' ? 'bit' : 'uisarang'])
  }
  await db.query(`insert into public.clinic_profiles (hospital_id, emr, hours) values ($1, 'bit', '[{}, {}, {}, {}, {}, {}, {}]')`, [hospital('left')])
})

describe('REQ-20504 로그인하지 않은 의사랑 PC의 판 적기', () => {
  it('AC-20504.1: 있던 함수 · 정책 · 권한은 그대로이고 함수 하나만 더하며, 두 번 돌려도 같다', () => {
    expect(MIGRATION).not.toBe('')
    expect(first.filter((line) => !before.includes(line)).map((line) => line.split(' ').slice(0, 2).join(' '))).toEqual(['fn uis_key_helper_seen(text,text)'])
    expect(before.filter((line) => !first.includes(line))).toEqual([])
    expect(second).toEqual(first)
  })

  it('AC-20504.1: 열쇠의 병원 줄에만 판과 지금 때가 적히고 돌려주는 것이 없다. 다시 적으면 그 줄이 바뀐다', async () => {
    await plant('owner', KEY)
    await plant('other', keyOf(2))
    expect(await note(KEY, '1.1.0')).toBe('')
    expect(await seen()).toEqual([[hospital('owner'), '1.1.0', true]])
    await read(`update public.uis_helper_seen set seen_at = now() - interval '5 days' returning 1`)
    expect(await note(keyOf(2), '1.2.0')).toBe('')
    expect(await seen()).toEqual([[hospital('owner'), '1.1.0', false], [hospital('other'), '1.2.0', true]])
    expect(await note(KEY, '1.2.0')).toBe('')
    expect(await seen()).toEqual([[hospital('owner'), '1.2.0', true], [hospital('other'), '1.2.0', true]])
  })

  it('AC-20504.1: 이미 적힌 때보다 먼저 시작한 부름은 새 판을 덮지 않는다(늦게 처리된 옛 부름)', async () => {
    await plant('owner', KEY)
    await note(KEY, '1.2.0')
    await read(`update public.uis_helper_seen set seen_at = now() + interval '1 minute' returning 1`)
    expect(await note(KEY, '1.1.0')).toBe('')
    expect((await seen()).map(([, version]) => version)).toEqual(['1.2.0'])
  })

  it('AC-20504.1: 받는 것은 열쇠와 판뿐이고, 로그인하지 않은 사람에게 여는 것은 이 함수 하나이며 표는 여전히 못 읽고 못 쓴다', async () => {
    expect(await read(`select pg_get_function_identity_arguments(oid) as args, pg_get_function_result(oid) as result, prosecdef, proconfig from pg_proc where proname = 'uis_key_helper_seen'`)).toEqual([
      { args: 'p_key text, p_version text', result: 'void', prosecdef: true, proconfig: ['search_path=""', 'statement_timeout=8s'] },
    ])
    const can = async (role: string) =>
      Object.values(
        (await read(`select has_function_privilege('${role}', 'public.uis_key_helper_seen(text,text)', 'execute') as by_key,
          has_function_privilege('${role}', 'public.uis_key_hospital(text)', 'execute') as inner_fn,
          has_table_privilege('${role}', 'public.uis_helper_seen', 'select, insert, update, delete, truncate, references, trigger') as any_table`))[0]!,
      )
    // 모두(public)에게 남은 권한은 위 두 역할만 봐서는 드러나지 않는다
    expect((await read(`select case when a.grantee = 0 then 'public' else pg_get_userbyid(a.grantee) end as who from pg_proc p, aclexplode(p.proacl) a where p.proname = 'uis_key_helper_seen' and a.grantee <> p.proowner order by 1`)).map((row) => row.who)).toEqual(['anon', 'authenticated'])
    expect(await can('anon')).toEqual([true, false, false])
    expect(await can('authenticated')).toEqual([true, false, false])
    expect(await read(`select has_function_privilege('anon', 'public.note_uis_helper_seen(text,uuid)', 'execute') as note, has_function_privilege('anon', 'public.admin_clinic_helpers()', 'execute') as list`)).toEqual([{ note: false, list: false }])
  })

  it('AC-20504.2: 틀린 · 끊긴 · 비트 종류 열쇠와 열쇠 없음은 거절이고 줄이 생기지 않는다', async () => {
    await plant('owner', KEY)
    await read('update public.upload_keys set revoked_at = now() returning 1')
    await plant('owner', keyOf(4), 'bit')
    for (const key of [KEY, keyOf(4), keyOf(3), sha(KEY), '', null]) expect([key, await note(key, '1.2.0')]).toEqual([key, '42501'])
    expect(await seen()).toEqual([])
  })

  it('AC-20504.2: 숨긴 병원 · 승인이 풀린 병원 · 지금 의사랑을 쓰지 않는 병원의 열쇠는 거절이고 줄이 생기지 않는다', async () => {
    const keys: [Who, string][] = [['owner', keyOf(5)], ['other', keyOf(6)], ['left', keyOf(7)], ['bit', keyOf(8)]]
    for (const [who, key] of keys) await plant(who, key)
    await read('insert into public.hidden_hospitals (hospital_id) values ($1) returning 1', [hospital('owner')])
    await read(`update public.hospitals set status = 'pending' where id = $1 returning 1`, [hospital('other')])
    for (const [who, key] of keys) expect([who, await note(key, '1.2.0')]).toEqual([who, '42501'])
    expect(await seen()).toEqual([])
  })

  it('AC-20504.2: 판 번호 모양이 아니면 거절이고 줄이 바뀌지 않는다', async () => {
    await plant('owner', KEY)
    await note(KEY, '1.2.0')
    for (const version of ['', null, '1.2', '1.2.0.1', 'v1.2.0', '1.2.0 ', '1.2.0\n', '홍길동', `${'9'.repeat(10)}.0.0`]) expect([version, await note(KEY, version)]).toEqual([version, '22023'])
    expect(await seen()).toEqual([[hospital('owner'), '1.2.0', true]])
  })
})
