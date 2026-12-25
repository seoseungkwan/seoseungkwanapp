import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

// 컴퓨터끼리 연락 표시 맞추기 서버 표 contact_share_heads · contact_share_items (specs/account-share REQ-20903, design.md 6절).
// claimShare.rls.test.ts와 같은 방법: 진짜 Postgres(PGlite)에서 지금 모든 migration → 이 파일 → 이 파일. 실제 Supabase에는 붙지 않는다.
// 사람 · 메일은 지어낸 것이고 잠긴 글은 아무 뜻 없는 base64다
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const FILE_NAME = '20261225160000_contact_share.sql'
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

const KID = 'AAECAwQFBgcICQoLDA0ODw=='
const KID2 = 'EBESExQVFhcYGRobHB0eHw=='
const IV = 'AAECAwQFBgcICQoL'
const IV2 = 'BAECAwQFBgcICQoL'
const IV3 = 'CAECAwQFBgcICQoL'
const BODY = 'c2VhbGVkIGJ5dGVzIHNlYWxlZCBieXRlcw=='
const WRAPS = { '2026-10/1': { iv: IV, body: BODY } }
const ITEM = 'a'.repeat(64)
const MARK = 'f'.repeat(64)
const TABLES = "('contact_share_heads', 'contact_share_items')"

type Row = Record<string, unknown>
let db: PGlite
let current: { who: Who | 'anon' | null; viewing: boolean } = { who: null, viewing: false }

const rows = async (sql: string, params: unknown[] = []) => (await db.query<Row>(sql, params)).rows
const tryRun = async (sql: string, params: unknown[] = []) => {
  try {
    await db.query(sql, params)
    return 'ok'
  } catch (error) {
    return `error ${(error as { code?: string }).code}`
  }
}
async function operator() {
  current = { who: null, viewing: false }
  await db.exec('reset role; reset request.jwt.claims; reset request.headers')
}
async function become(who: Who | 'anon', viewing = false) {
  await operator()
  current = { who, viewing }
  if (who === 'anon') return db.exec('set role anon')
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: USERS[who], email: `${who}@fake.test` })])
  if (viewing) await db.query(`select set_config('request.headers', $1, false)`, [JSON.stringify({ 'x-ssk-view': VIEW })])
  await db.exec('set role authenticated')
}
/** 운영자로 읽고(또는 넣고) 앞 사람으로 돌아간다 */
async function peek(sql: string, params: unknown[] = []) {
  const { who, viewing } = current
  await operator()
  const out = await rows(sql, params)
  if (who !== null) await become(who, viewing)
  return out
}
const start = async (kid = KID, wraps: unknown = WRAPS) => (await rows('select * from public.contact_share_start($1, $2::jsonb, $3)', [kid, JSON.stringify(wraps), MARK]))[0]
const tryStart = (kid = KID, wraps: unknown = WRAPS, mark: string | null = MARK) => tryRun('select * from public.contact_share_start($1, $2::jsonb, $3)', [kid, JSON.stringify(wraps), mark])
/** 화면이 보내는 그대로의 upsert(PostgREST onConflict hospital_id,item) */
const put = (item = ITEM, { kid = KID, day = '', iv = IV, body = BODY, prev = null as string | null } = {}) =>
  tryRun(
    `insert into public.contact_share_items (kid, item, marked_on, iv, body, prev) values ($1, $2, coalesce(nullif($3, '')::date, (now() at time zone 'Asia/Seoul')::date), $4, $5, $6)
     on conflict (hospital_id, item) do update set kid = excluded.kid, item = excluded.item, marked_on = excluded.marked_on, iv = excluded.iv, body = excluded.body, prev = excluded.prev`,
    [kid, item, day, iv, body, prev],
  )
const count = async (table: string) => Number((await peek(`select count(*)::int as n from public.${table}`))[0]?.n)
const dayAgo = async (days: number) => String((await peek(`select ((now() at time zone 'Asia/Seoul')::date - $1::int)::text as d`, [days]))[0]?.d)

const shape = async () =>
  [
    await rows(`select table_name, column_name, data_type, is_nullable, column_default from information_schema.columns where table_schema = 'public' and table_name in ${TABLES} order by 1, 2`),
    await rows(`select conrelid::regclass::text as tbl, conname, pg_get_constraintdef(oid) as def from pg_constraint
                 where conrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace and relname in ${TABLES}) order by 1, 2`),
    await rows(`select tablename, policyname, cmd, permissive, roles::text[] as roles, qual, with_check from pg_policies where tablename in ${TABLES} order by 1, 2`),
    await rows(`select tablename, indexname, indexdef from pg_indexes where tablename in ${TABLES} order by 1, 2`),
    await rows(`select table_name, grantee, column_name, privilege_type from information_schema.role_column_grants where table_name in ${TABLES} order by 1, 2, 3, 4`),
    await rows(`select relname, relrowsecurity from pg_class where relname in ${TABLES} order by 1`),
    await rows(`select tgname, pg_get_triggerdef(oid) as def from pg_trigger where not tgisinternal and tgrelid in (select oid from pg_class where relname in ${TABLES}) order by 1`),
    await rows(`select p.oid::regprocedure::text as fn, pg_get_functiondef(p.oid) as def, p.proacl::text[] as acl from pg_proc p
                 where p.pronamespace = 'public'::regnamespace and p.proname like 'contact_share%' order by 1`),
  ].flat()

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
  for (const who of ['owner', 'other', 'waiting'] as const) await db.query('insert into public.auto_upload_status (hospital_id, bit_mark) values ($1, $2)', [hospital(who), MARK])
  await db.query(`insert into public.hospital_members (hospital_id, email) values ($1, 'desk@fake.test')`, [hospital('owner')])
  await db.query('insert into public.admin_views (id, user_id, hospital_id) values ($1, $2, $3)', [VIEW, USERS.owner, hospital('other')])
})

describe('REQ-20903 표 · 권한', () => {
  it('AC-20903.1: 두 번 돌려도 같고, 두 표 모두 RLS가 켜져 있으며 anon은 아무 권한이 없다', async () => {
    expect(first.length).toBeGreaterThan(0)
    expect(second).toEqual(first)
    expect(await rows(`select relname, relrowsecurity from pg_class where relname in ${TABLES} order by 1`)).toEqual([
      { relname: 'contact_share_heads', relrowsecurity: true },
      { relname: 'contact_share_items', relrowsecurity: true },
    ])
    const grants = await rows(`select table_name, grantee, privilege_type, string_agg(column_name, ',' order by column_name) as cols from information_schema.role_column_grants
      where table_name in ${TABLES} and grantee in ('anon', 'authenticated', 'PUBLIC') group by 1, 2, 3 order by 1, 2, 3`)
    expect(grants).toEqual([
      { table_name: 'contact_share_heads', grantee: 'authenticated', privilege_type: 'SELECT', cols: 'hospital_id,kid,updated_at,wraps' },
      { table_name: 'contact_share_heads', grantee: 'authenticated', privilege_type: 'UPDATE', cols: 'wraps' },
      { table_name: 'contact_share_items', grantee: 'authenticated', privilege_type: 'INSERT', cols: 'body,item,iv,kid,marked_on,prev' },
      { table_name: 'contact_share_items', grantee: 'authenticated', privilege_type: 'SELECT', cols: 'body,hospital_id,item,iv,kid,marked_on,prev,updated_at' },
      { table_name: 'contact_share_items', grantee: 'authenticated', privilege_type: 'UPDATE', cols: 'body,item,iv,kid,marked_on,prev' },
    ])
    expect(await rows(`select table_name from information_schema.role_table_grants where table_name in ${TABLES} and (grantee in ('anon', 'PUBLIC') or privilege_type in ('DELETE', 'TRUNCATE'))
      and grantee in ('anon', 'authenticated', 'PUBLIC')`)).toEqual([])
    await become('anon')
    expect(await tryRun('select * from public.contact_share_heads')).toBe('error 42501')
    expect(await tryRun('select * from public.contact_share_items')).toBe('error 42501')
    expect(await tryStart()).toBe('error 42501')
  })

  it('AC-20903.1: 이름 · 차트번호 · 내원번호 · 풀린 글이 들 칸이 없고, 잠긴 모양이 아니면 받지 않는다', async () => {
    const columns = await rows(`select table_name, string_agg(column_name, ',' order by column_name) as cols from information_schema.columns where table_schema = 'public' and table_name in ${TABLES} group by 1 order by 1`)
    expect(columns).toEqual([
      { table_name: 'contact_share_heads', cols: 'hospital_id,kid,updated_at,wraps' },
      { table_name: 'contact_share_items', cols: 'body,hospital_id,item,iv,kid,marked_on,prev,updated_at' },
    ])
    await become('owner')
    await start()
    expect(await put()).toBe('ok')
    for (const [item, bad] of [['0000000101', {}], [ITEM, { iv: '글' }], [ITEM, { body: '{"memo":"글"}' }], [ITEM, { body: 'AAAA' }], [ITEM, { body: 'A'.repeat(4_004) }], [ITEM, { prev: '앞 글' }]] as const) expect(await put(item, bad)).toBe('error 23514')
    expect(await tryRun(`update public.contact_share_heads set wraps = '[]'::jsonb`)).toBe('error 23514')
    expect(await tryRun(`update public.contact_share_heads set wraps = jsonb_build_object('a', repeat('x', 12001))`)).toBe('error 23514')
  })

  it('AC-20903.1 · AC-20901.8: 승인된 원장과 데스크는 자기 병원 줄만 읽고 쓰고, 병원 번호 · 고친 때는 정하지 못한다', async () => {
    await become('owner')
    await start()
    expect(await put()).toBe('ok')
    expect(await rows('select kid, wraps from public.contact_share_heads')).toEqual([{ kid: KID, wraps: WRAPS }])
    // 같은 병원 데스크도 같은 줄을 읽고 고치고 넣는다(AC-20901.8). 열쇠는 원장이 만든 그 하나다
    await become('desk')
    expect(await rows('select kid from public.contact_share_heads')).toEqual([{ kid: KID }])
    expect((await start(KID2)).kid).toBe(KID)
    expect(await tryRun('update public.contact_share_heads set wraps = wraps')).toBe('ok')
    expect(await put(ITEM, { iv: IV2, prev: IV })).toBe('ok')
    expect(await rows('select iv from public.contact_share_items')).toEqual([{ iv: IV2 }])
    expect(await tryRun('delete from public.contact_share_items')).toBe('error 42501')
    await become('other')
    expect(await rows('select * from public.contact_share_heads')).toEqual([])
    expect(await rows('select * from public.contact_share_items')).toEqual([])
    await start(KID2)
    expect(await put(ITEM, { kid: KID2 })).toBe('ok')
    expect(await tryRun(`insert into public.contact_share_items (hospital_id, kid, item, marked_on, iv, body) values ($1, $2, $3, now(), $4, $5)`, [hospital('owner'), KID, 'b'.repeat(64), IV, BODY])).toBe('error 42501')
    expect(await tryRun('update public.contact_share_items set updated_at = now()')).toBe('error 42501')
    expect(await tryRun('delete from public.contact_share_items')).toBe('error 42501')
    expect(await tryRun('update public.contact_share_heads set kid = $1', [KID])).toBe('error 42501')
    expect(await peek('select hospital_id, kid from public.contact_share_items order by 1')).toEqual([
      { hospital_id: hospital('owner'), kid: KID },
      { hospital_id: hospital('other'), kid: KID2 },
    ])
  })

  it('AC-20903.1: 승인 전 · 병원 없음 · 다른 의원을 보는 관리자는 읽지도 쓰지도 못한다', async () => {
    await become('owner')
    await start()
    await put()
    await become('other')
    await start(KID2)
    await put(ITEM, { kid: KID2 })
    for (const [who, viewing] of [['waiting', false], ['nobody', false], ['owner', true]] as const) {
      await become(who, viewing)
      expect(await rows('select * from public.contact_share_heads'), who).toEqual([])
      expect(await rows('select * from public.contact_share_items'), who).toEqual([])
      expect(await put('c'.repeat(64)), who).not.toBe('ok')
      expect(await tryStart(), who).toBe('error 42501')
      await rows(`update public.contact_share_heads set wraps = '{}'::jsonb`)
    }
    expect(await peek('select wraps from public.contact_share_heads')).toEqual([{ wraps: WRAPS }, { wraps: WRAPS }])
    expect(await count('contact_share_items')).toBe(2)
  })
})

describe('REQ-20903 시작 · 지우기', () => {
  it('AC-20903.3: 먼저 만든 열쇠 하나만 남고 나중에 부른 쪽은 그 줄을 받는다', async () => {
    await become('owner')
    expect(await start()).toMatchObject({ kid: KID, wraps: WRAPS })
    expect(await start(KID2, { '2026-10/2': { iv: IV, body: BODY } })).toMatchObject({ kid: KID, wraps: WRAPS })
    expect(await count('contact_share_heads')).toBe(1)
  })

  it('AC-20903.3: 45일 넘게 고치지 않은 열쇠면 잠긴 줄을 지우고 새 열쇠로 바꾼다. 그 전에는 그대로다', async () => {
    await become('owner')
    await start()
    await put()
    await become('other')
    await start()
    await put()
    const age = (days: number) => peek(`update public.contact_share_heads set updated_at = now() - make_interval(days => $1::int) where hospital_id = $2 returning kid`, [days, hospital('owner')])
    await peek('alter table public.contact_share_heads disable trigger user')
    try {
      await become('owner')
      await age(44)
      expect((await start(KID2)).kid).toBe(KID)
      expect(await count('contact_share_items')).toBe(2)
      await age(46)
      expect((await start(KID2)).kid).toBe(KID2)
    } finally {
      await peek('alter table public.contact_share_heads enable trigger user')
    }
    expect(await peek('select hospital_id from public.contact_share_items')).toEqual([{ hospital_id: hospital('other') }])
  })

  it('AC-20903.3: 옛 열쇠로 잠근 줄은 받지 않고, 자리를 고치면 고친 때가 바뀐다', async () => {
    await become('owner')
    await start()
    expect(await put(ITEM, { kid: KID2 })).toBe('error 23503')
    await peek('alter table public.contact_share_heads disable trigger user')
    await peek(`update public.contact_share_heads set updated_at = now() - interval '30 days'`)
    await peek('alter table public.contact_share_heads enable trigger user')
    expect(await tryRun(`update public.contact_share_heads set wraps = wraps where kid = $1`, [KID])).toBe('ok')
    expect((await peek(`select updated_at > now() - interval '1 minute' as fresh from public.contact_share_heads`))[0]?.fresh).toBe(true)
  })

  it('AC-20903.4: 표시한 지 120일 넘은 줄은 그 병원이 새 줄을 넣을 때 그 병원 것만 지운다', async () => {
    const [old, edge] = [await dayAgo(121), await dayAgo(120)]
    for (const who of ['owner', 'other'] as const) {
      await become(who)
      await start()
      await peek('alter table public.contact_share_items disable trigger user')
      await put('1'.repeat(64), { day: old })
      await put('2'.repeat(64), { day: edge })
      await peek('alter table public.contact_share_items enable trigger user')
    }
    await become('owner')
    await put('3'.repeat(64))
    const left = await peek('select hospital_id, substr(item, 1, 1) as n from public.contact_share_items order by 1, 2')
    expect(left.filter((row) => row.hospital_id === hospital('owner')).map((row) => row.n)).toEqual(['2', '3'])
    expect(left.filter((row) => row.hospital_id === hospital('other')).map((row) => row.n)).toEqual(['1', '2'])
  })

  it('AC-20903.2: 올리는 쪽이 본 줄이 지금 줄일 때만 바꾼다. 그새 바뀐 줄은 그대로고 바꾼 줄만 돌려준다', async () => {
    await become('owner')
    await start()
    expect(await put()).toBe('ok')
    const swap = (iv: string, prev: string | null, day = '') =>
      rows(
        `insert into public.contact_share_items (kid, item, marked_on, iv, body, prev) values ($1, $2, coalesce(nullif($3, '')::date, (now() at time zone 'Asia/Seoul')::date), $4, $5, $6)
         on conflict (hospital_id, item) do update set kid = excluded.kid, marked_on = excluded.marked_on, iv = excluded.iv, body = excluded.body, prev = excluded.prev returning item`,
        [KID, ITEM, day, iv, BODY, prev],
      )
    expect(await swap(IV2, null)).toEqual([])
    expect(await swap(IV2, IV)).toEqual([{ item: ITEM }])
    expect(await swap(IV3, IV)).toEqual([])
    expect(await peek('select iv from public.contact_share_items')).toEqual([{ iv: IV2 }])
    expect(await swap(IV3, null, await dayAgo(1))).toEqual([])
    expect(await swap(IV3, IV2, await dayAgo(1))).toEqual([{ item: ITEM }])
  })

  it('AC-20903.3: 비트 표시가 이 병원에 묶인 것과 같을 때만 시작한다. 묶인 것이 없거나 보내지 않거나 다르면 거절한다', async () => {
    await become('owner')
    expect(await tryStart(KID, WRAPS, null)).toBe('error 42501')
    expect(await tryStart(KID, WRAPS, 'e'.repeat(64))).toBe('error 42501')
    await peek('update public.auto_upload_status set bit_mark = null where hospital_id = $1', [hospital('owner')])
    expect(await tryStart()).toBe('error 42501')
    expect(await tryStart(KID, WRAPS, null)).toBe('error 42501')
    await peek('delete from public.auto_upload_status where hospital_id = $1', [hospital('owner')])
    expect(await tryStart()).toBe('error 42501')
    expect(await count('contact_share_heads')).toBe(0)
    await peek('insert into public.auto_upload_status (hospital_id, bit_mark) values ($1, $2)', [hospital('owner'), MARK])
    expect(await tryStart()).toBe('ok')
  })

  it('AC-20903.4: 같은 줄을 다시 올리면 한 줄이 바뀌고 고친 때가 새로워진다', async () => {
    await become('owner')
    await start()
    await put()
    const before = (await peek('select updated_at from public.contact_share_items'))[0]?.updated_at as Date
    await new Promise((done) => setTimeout(done, 5))
    expect(await put(ITEM, { body: 'b3RoZXIgYnl0ZXMgb3RoZXIgYnl0ZXMgIQ==', iv: IV2, prev: IV })).toBe('ok')
    const after = await peek('select body, updated_at from public.contact_share_items')
    expect(after).toHaveLength(1)
    expect((after[0]!.updated_at as Date).getTime()).toBeGreaterThan(before.getTime())
  })

  it('AC-20903.4: 병원을 지우면 두 표 줄이 함께 지워진다', async () => {
    await become('owner')
    await start()
    await put()
    await peek('delete from public.hospitals where id = $1', [hospital('owner')])
    expect([await count('contact_share_heads'), await count('contact_share_items')]).toEqual([0, 0])
    const keys = await peek(`select conrelid::regclass::text as tbl, pg_get_constraintdef(oid) as def from pg_constraint where contype = 'f' and conrelid in (select oid from pg_class where relname in ${TABLES}) and confrelid = 'public.hospitals'::regclass order by 1`)
    expect(keys.map((row) => [row.tbl, /ON DELETE CASCADE/.test(String(row.def))])).toEqual([['contact_share_heads', true], ['contact_share_items', true]])
  })
})
