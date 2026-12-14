import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

// 카톡알림 5차 DB(spec kakao-alimtalk AC-11328.4, design.md 3-9): 원장이 더한 문구 지우기 권한과 정책 하나.
// kakaoTalk.rls.test.ts와 같은 방법: 진짜 Postgres(PGlite, WASM)에 앞 모든 migration → 이 파일 → 이 파일. 실제 Supabase에는 붙지 않는다.
// 사람 · 차트번호 · 병원은 모두 지어낸 것이다
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const read = (rel: string) => readFileSync(fileOf(rel), 'utf-8')
const FILE_NAME = '20261215100000_kakao_template_delete.sql'
const CHAIN_NAMES = readdirSync(fileOf('./migrations/'))
  .filter((name) => name.endsWith('.sql') && name < FILE_NAME)
  .sort()
const PATH = fileOf(`./migrations/${FILE_NAME}`)
// 파일이 아직 없으면 빈 글자로 돌아, '지울 권한이 없다'로 실패한다
const MIGRATION = existsSync(PATH) ? readFileSync(PATH, 'utf-8') : ''
// 주석과 함수 몸통($$ … $$)을 뺀 글자(맨 위 문장만 본다)
const TOP = MIGRATION.split('\n')
  .map((line) => line.replace(/--.*$/, ''))
  .join('\n')
  .replace(/\$\$[\s\S]*?\$\$/g, "''")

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
  create schema storage;
  grant usage on schema storage to anon, authenticated;
  create table storage.buckets (
    id text primary key, name text not null, owner uuid, created_at timestamptz default now(), updated_at timestamptz default now(),
    public boolean default false, file_size_limit bigint, allowed_mime_types text[]
  );
  create table storage.objects (
    id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id), name text not null,
    owner uuid default auth.uid(), created_at timestamptz default now(), updated_at timestamptz default now(), metadata jsonb,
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
const OP = '00000000-0000-4000-8000-0000000000ff'
const MULTI_ADMIN_SEED = `
  insert into auth.users (id, email, raw_app_meta_data) values ('${OP}', 'op@fake.test', '{"providers": ["google"]}');
  insert into public.admins (user_id) values ('${OP}');
`

const A = '00000000-0000-4000-8000-0000000000a1' // 관리자이자 병원 HA 원장
const B = '00000000-0000-4000-8000-0000000000b1' // 다른 병원 HB 원장(관리자가 보는 의원)
const K = '00000000-0000-4000-8000-0000000000d9' // HA의 데스크
const hospitalOf = (user: string) => `10000000-0000-4000-8000-${user.slice(-12)}`
const HA = hospitalOf(A)
const HB = hospitalOf(B)
const EMAIL: Record<string, string> = { [A]: 'a-admin@fake.test', [B]: 'b-clinic@fake.test', [K]: 'desk-a@fake.test' }
const VIEW_KEY = '30000000-0000-4000-8000-000000000001'
const VIEWING = JSON.stringify({ 'x-ssk-view': VIEW_KEY })
type Row = Record<string, unknown>
const SLOW = { timeout: 120_000 }

let db: PGlite
type Shape = Awaited<ReturnType<typeof shapeOf>>
let before: Shape
let first: Shape
let second: Shape

async function operator() {
  await db.exec('reset role; reset request.jwt.claims; reset request.headers')
}
async function become(user: string, headers: string | null = null) {
  await operator()
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: user, email: EMAIL[user] })])
  if (headers !== null) await db.query(`select set_config('request.headers', $1, false)`, [headers])
  await db.exec('set role authenticated')
}
type Actor = 'owner' | 'desk' | 'other' | 'viewer' | 'anon'
const ACTORS: readonly Actor[] = ['owner', 'desk', 'other', 'viewer', 'anon']
async function act(actor: Actor) {
  if (actor === 'anon') {
    await operator()
    await db.exec('set role anon')
  } else if (actor === 'viewer') await become(A, VIEWING)
  else await become({ owner: A, desk: K, other: B }[actor])
}
async function rows(sql: string, params: unknown[] = []) {
  return (await db.query<Row>(sql, params)).rows
}
/** 문장 하나의 결과: 'ok <바뀐 줄 수>' 또는 'error <오류 번호>' */
async function outcome(sql: string, params: unknown[] = []) {
  try {
    return `ok ${(await db.query(sql, params)).affectedRows ?? 0}`
  } catch (error) {
    return `error ${(error as { code?: string }).code ?? '?'}`
  }
}
async function seedClinics() {
  await operator()
  await db.exec('truncate auth.users cascade')
  for (const user of [A, B, K]) {
    await db.query('insert into auth.users (id, email) values ($1, $2)', [user, EMAIL[user]])
    if (user === K) continue
    await db.query(`insert into public.hospitals (id, owner_id, name, applicant_name, email, status) values ($1, $2, '가짜의원', '홍길동', $3, 'approved')`, [hospitalOf(user), user, EMAIL[user]])
  }
  await db.query('insert into public.admins (user_id) values ($1)', [A])
  await db.query(`insert into public.hospital_members (hospital_id, email) values ($1, 'desk-a@fake.test')`, [HA])
  await db.query(`insert into public.admin_views (id, user_id, hospital_id) values ($1, $2, $3)`, [VIEW_KEY, A, HB])
  for (const user of [A, B]) {
    await become(user)
    await rows('select public.kakao_start()')
  }
}
async function setSettings(patch: Row, hospital = HA) {
  await operator()
  const keys = Object.keys(patch)
  await db.query(`update public.kakao_settings set ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')} where hospital_id = $1`, [hospital, ...keys.map((k) => patch[k])])
}
/** 더한 문구 하나(운영자가 넣음) */
async function addTemplate(id: string, hospital = HA) {
  await operator()
  await db.query(`insert into public.kakao_templates (hospital_id, id, name, body, sort) values ($1, $2, '더한 문구', '{환자명}님', 5)`, [hospital, id])
}
async function addMsg(template: string, state: string, hospital = HA) {
  await operator()
  await db.query(
    `insert into public.kakao_msgs (hospital_id, person, chart, day, stage, template, due_at, state) values ($1, $2, '7', (now() at time zone 'Asia/Seoul')::date + 1, 'one', $3, now() + interval '1 hour', $4)`,
    [hospital, 'c:7', template, state],
  )
}
const idsOf = async (hospital = HA) => {
  await operator()
  return (await rows('select id from public.kakao_templates where hospital_id = $1 order by sort, id', [hospital])).map((row) => row.id)
}
const drop = (id: string, hospital = HA) => outcome('delete from public.kakao_templates where hospital_id = $1 and id = $2', [hospital, id])
const BUILTIN = ['ok', 'pre', 'day', 'inj', 'late', 'fu']

async function shapeOf(target: PGlite) {
  await target.exec('reset role; reset request.jwt.claims; reset request.headers')
  const q = async (sql: string) => (await target.query<Row>(sql)).rows
  return {
    columns: await q(
      `select table_name, column_name, data_type, is_nullable, column_default, is_generated from information_schema.columns
       where table_schema = 'public' order by 1, ordinal_position`,
    ),
    constraints: await q(
      `select conrelid::regclass::text as tbl, conname, contype, pg_get_constraintdef(oid) as def from pg_constraint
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
              (select array_agg(item::text order by item::text) from unnest(p.proacl) item) as acl
       from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' order by 1`,
    ),
  }
}

beforeAll(async () => {
  db = await PGlite.create()
  await db.exec(SUPABASE_MOCK)
  for (const name of CHAIN_NAMES) {
    if (name === '20261122000000_multi_admin.sql') await db.exec(MULTI_ADMIN_SEED)
    await db.exec(read(`./migrations/${name}`))
  }
  before = await shapeOf(db)
  await db.exec(MIGRATION)
  first = await shapeOf(db)
  await db.exec(MIGRATION)
  second = await shapeOf(db)
}, 300_000)

afterAll(async () => {
  await db.close()
})

beforeEach(async () => {
  await seedClinics()
  await addTemplate('more1')
}, 60_000)

describe('AC-11328.4 더한 문구 지우기 권한', SLOW, () => {
  it('AC-11328.4: 파일이 있고 줄 끝이 LF이며 저장된 줄을 지우거나 표를 바꾸는 문장이 없다. 두 번 돌려도 그대로다', () => {
    expect(MIGRATION).not.toBe('')
    expect(MIGRATION).not.toContain('\r')
    expect(TOP).not.toMatch(/delete\s+from|truncate|drop\s+(table|column|function)|alter\s+table|\bdo\s+''/i)
    expect(second).toEqual(first)
  })

  it('AC-11328.4: 바뀌는 것은 문구 표의 지우기 권한(로그인한 사람만)과 지우기 정책 하나뿐이다', () => {
    for (const part of ['columns', 'constraints', 'indexes', 'triggers', 'functions'] as const) expect(first[part], part).toEqual(before[part])
    const added = first.policies.filter((p) => !before.policies.some((old) => JSON.stringify(old) === JSON.stringify(p)))
    expect(added.map((p) => [p.tablename, p.cmd, p.permissive, p.roles])).toEqual([['kakao_templates', 'DELETE', 'PERMISSIVE', ['authenticated']]])
    expect(first.policies).toHaveLength(before.policies.length + 1)
    const changed = first.access.filter((t, at) => JSON.stringify(t) !== JSON.stringify(before.access[at]))
    expect(changed.map((t) => t.relname)).toEqual(['kakao_templates'])
    const acl = (shape: Shape) => (shape.access.find((t) => t.relname === 'kakao_templates')?.acl as string[]).filter((one) => !one.startsWith('postgres='))
    expect(acl(before)).toEqual(['authenticated=r/postgres'])
    expect(acl(first)).toEqual(['authenticated=rd/postgres'])
  })

  it('AC-11328.4: 원장은 자기 병원의 더한 문구를 지운다. 데스크 · 다른 병원 · 보는 중은 0줄, anon은 거부다', async () => {
    const found: Record<string, string> = {}
    for (const actor of [...ACTORS].reverse()) {
      await act(actor)
      found[actor] = await drop('more1')
    }
    expect(found).toEqual({ owner: 'ok 1', desk: 'ok 0', other: 'ok 0', viewer: 'ok 0', anon: 'error 42501' })
    expect(await idsOf()).toEqual(BUILTIN)
  })

  it('AC-11328.4: 관리자가 보는 의원의 문구도 지우지 못한다', async () => {
    await addTemplate('more2', HB)
    await act('viewer')
    expect(await drop('more2', HB)).toBe('ok 0')
    expect(await idsOf(HB)).toContain('more2')
  })

  it('AC-11328.4: 기본 문구 여섯은 원장도 지우지 못한다', async () => {
    await act('owner')
    for (const id of BUILTIN) expect(await drop(id), id).toBe('ok 0')
    expect(await outcome('delete from public.kakao_templates')).toBe('ok 1') // 모두 지우려 해도 더한 것만
    expect(await idsOf()).toEqual(BUILTIN)
  })

  it.each(['pre', 'day'])('AC-11328.4: 진료 종류의 %s 칸에 고른 문구는 지우지 못하고, 바꾸면 지워진다. 다른 병원이 같은 번호를 골라 둔 것은 상관없다', async (stage) => {
    await setSettings({ kind_map: JSON.stringify({ ther30: { pre: null, day: 'day', [stage]: 'more1' } }) })
    await act('owner')
    expect(await drop('more1')).toBe('ok 0')
    await setSettings({ kind_map: JSON.stringify({ ther30: { pre: null, day: 'day' }, more1: { pre: 'pre', day: 'day' } }) })
    await setSettings({ kind_map: JSON.stringify({ ther30: { pre: 'more1', day: 'more1' } }) }, HB)
    await act('owner')
    expect(await drop('more1')).toBe('ok 1')
  })

  it.each([
    ['wait', 'ok 0'],
    ['going', 'ok 0'],
    ['rec', 'ok 1'],
    ['arrived', 'ok 1'],
    ['fail', 'ok 1'],
    ['cancel', 'ok 1'],
  ])('AC-11328.4: 그 문구를 쓰는 줄이 %s이면 %s — 기록은 그대로 남는다', async (state, result) => {
    await addMsg('more1', state)
    await act('owner')
    expect(await drop('more1')).toBe(result)
    await operator()
    expect(await rows('select template, state from public.kakao_msgs')).toEqual([{ template: 'more1', state }])
  })

  it('AC-11328.4: 다른 병원의 대기 줄이 같은 번호를 쓰는 것은 상관없다', async () => {
    await addMsg('more1', 'wait', HB)
    await act('owner')
    expect(await drop('more1')).toBe('ok 1')
  })
})
