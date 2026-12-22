import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

// 올리기 열쇠(upload_keys)와 열쇠 길 함수(key_*) DB 시험 (specs/quiet-upload REQ-18201 · REQ-18202). dashDays.rls.test.ts와 같은 방법:
// 진짜 Postgres(PGlite)에서 지금 모든 migration → 이 파일 → 이 파일. 실제 Supabase에는 붙지 않고 사람 · 메일 · 열쇠 · 숫자는 지어낸 것이다
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const FILE_NAME = '20261222130000_quiet_upload.sql'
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
const TAB = uid('77')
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
    const { rows } = await db.query<{ v: unknown }>(`select ${sql} as v`, params)
    return rows.length === 1 ? rows[0]!.v : rows.map((row) => row.v)
  } catch (error) {
    return (error as { code?: string }).code
  }
}
const issue = (key: string, mark: string | null = null, kind = 'bit') => call('public.issue_upload_key($1, $2, $3)', [kind, sha(key), mark])
const read = async (sql: string, params: unknown[] = []) => {
  await operator()
  return (await db.query<Record<string, unknown>>(sql, params)).rows
}
/** 운영자가 살아 있는 열쇠 줄을 심는다 */
const plant = (who: Who, key: string, kind = 'bit') =>
  db.query('insert into public.upload_keys (hospital_id, kind, key_hash, created_by) values ($1, $2, $3, $4)', [hospital(who), kind, sha(key), USERS[who]])

// 열쇠 길 함수마다 옳은 인자(열쇠 말고). 권한 · 거절 훑기에 쓴다
let today = ''
const ago = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10)
const CALLS = (): Record<string, [args: string, params: unknown[]]> => ({
  key_upload_plan: ['', []],
  key_upload_settings: ['', []],
  key_claim_upload: [', $2::uuid, $3', [TAB, MINE]],
  key_report_upload: [', $2::uuid, null, null, null, true', [TAB]],
  key_sales_marks: [', $2::date, $3::date', [ago(3), ago(1)]],
  key_sales_qty_marks: [', $2::date, $3::date', [ago(3), ago(1)]],
  key_stats_day_marks: [', $2::date, $3::date', [ago(3), ago(1)]],
  key_stats_month_marks: [', $2::date, $3::date', [ago(3), ago(1)]],
  key_stats_coverage: [', $2::date, $3::date', [ago(3), ago(1)]],
  key_inj_week_marks: [', $2::date, $3::date', [ago(3), ago(1)]],
  key_snapshot_marks: ['', []],
  key_helper_seen: [', $2', ['0.30.0']],
  ...writes(5, MINE),
})
/** 저장하는 함수마다 옳은 가짜 줄. 숫자 n이 어느 병원의 어느 때 값인지 가른다 */
const writes = (n: number, mark: string): Record<string, [args: string, params: unknown[]]> => ({
  key_save_revenue_range: [', $2::date, $3::date, $4::jsonb, $5::jsonb', [ago(1), ago(1), JSON.stringify([revenueDay(ago(1), n)]), JSON.stringify([{ day: ago(1), code: 'A1', count: n, amount: 1000, qty: 1 }])]],
  key_upsert_stats_months: [', $2::jsonb', [JSON.stringify([{ month: MONTH, partial: false, payload: { schemaVersion: 2, month: MONTH, partial: false, totals: { patients: n } }, sections: null }])]],
  key_upsert_stats_days: [', $2::jsonb', [JSON.stringify([dayRow(ago(1), n)])]],
  key_add_stats_coverage: [', $2::date, $3::date', [ago(n), ago(1)]],
  key_upsert_inj_weeks: [', $2::jsonb', [JSON.stringify([{ month: MONTH, grp: `t${'0'.repeat(16)}`, loaded_to: `${MONTH}-20`, page: { v: 1, month: { month: MONTH, to: `${MONTH}-20` }, n } }])]],
  key_upsert_snapshots: [', $2::jsonb', [JSON.stringify([{ period_key: 'q7d', part: 'bit', as_of: ago(1), span: { from: ago(7), to: ago(1) }, sig: `s${'0'.repeat(16)}`, body: { v: 1, n } }])]],
  key_save_dash_days: [', $2, $3::jsonb', [mark, JSON.stringify([dayRow(today, n, true)])]],
})
const MONTH = '2026-10'
/** 저장하는 표마다 그 병원 줄에서 n을 되읽는 식 */
const STORED: Record<string, string> = {
  sales_days: 'visits',
  sales_day_codes: 'count',
  stats_months: `(payload #>> '{totals,patients}')::int`,
  stats_days: `(payload #>> '{totals,patients}')::int`,
  stats_coverage: 'to_day - from_day + 1',
  stats_inj_weeks: `(page ->> 'n')::int`,
  stats_snapshots: `(body ->> 'n')::int`,
  dash_days: `(payload #>> '{totals,patients}')::int`,
  auto_upload_status: `(now() at time zone 'Asia/Seoul')::date - through_day`,
}
const stored = async (who: Who) => {
  const out: Record<string, unknown[]> = {}
  for (const [table, value] of Object.entries(STORED)) out[table] = (await read(`select ${value} as n from public.${table} where hospital_id = $1 order by 1`, [hospital(who)])).map((row) => row.n)
  return out
}
/** 그 병원 줄 전부(고친 때까지). 하나라도 건드리면 달라진다 */
const whole = async (who: Who) => {
  const out: Record<string, unknown[]> = {}
  for (const table of Object.keys(STORED)) out[table] = await read(`select t::text as line from public.${table} t where hospital_id = $1 order by 1`, [hospital(who)])
  return out
}
const revenueDay = (day: string, visits: number) => ({ day, visits, new_patients: 1, return_visits: 1, total: 1000, insurer: 0, noncovered: 0, copay: 1000, other_total: 0, cash: 0, card: 1000, transfer: 0, receivable_in: 0, unconfirmed: false, split_unconfirmed: false, rough_total: null })
const dayRow = (day: string, patients: number, partial = false) => ({ day, partial, payload: { schemaVersion: 2, day, partial, totals: { patients } } })
const run = (name: string, key: string | null) => {
  const [args, params] = CALLS()[name]!
  return call(`public.${name}($1${args})`, [key, ...params])
}
const NAMES = Object.keys({ key_upload_plan: 0, key_upload_settings: 0, key_claim_upload: 0, key_report_upload: 0, key_sales_marks: 0, key_sales_qty_marks: 0, key_stats_day_marks: 0, key_stats_month_marks: 0, key_stats_coverage: 0, key_inj_week_marks: 0, key_snapshot_marks: 0, key_save_revenue_range: 0, key_upsert_stats_months: 0, key_upsert_stats_days: 0, key_add_stats_coverage: 0, key_upsert_inj_weeks: 0, key_upsert_snapshots: 0, key_save_dash_days: 0, key_helper_seen: 0 })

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
  today = String((await db.query<{ d: string }>(`select (now() at time zone 'Asia/Seoul')::date::text as d`)).rows[0]!.d)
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

describe('표 upload_keys', () => {
  it('AC-18201.1: 해시 · 때 · 만든 사람만 있고, 아무도 바로 못 읽고 못 쓰며, 다시 돌려도 같고, 옛 함수 · 정책 · 권한은 그대로다', async () => {
    const cols = await read(`select column_name as c from information_schema.columns where table_name = 'upload_keys' order by ordinal_position`)
    expect(cols.map((row) => row.c)).toEqual(['id', 'hospital_id', 'kind', 'key_hash', 'created_by', 'created_at', 'last_used_at', 'revoked_at', 'cut_by_hand'])
    await plant('owner', KEY)
    for (const who of ['anon', 'owner', 'desk', 'boss'] as const) {
      await become(who)
      for (const sql of ['select * from public.upload_keys', 'delete from public.upload_keys', `update public.upload_keys set revoked_at = null`, `insert into public.upload_keys (hospital_id, kind, key_hash) values ('${hospital('owner')}', 'bit', '${sha('x')}')`]) {
        await expect(db.query(sql)).rejects.toMatchObject({ code: '42501' })
      }
    }
    expect(second).toEqual(first)
    expect(before.filter((line) => !first.includes(line))).toEqual([])
    await operator()
    await db.query('delete from auth.users where id = $1', [USERS.owner])
    expect(await read('select 1 as n from public.upload_keys')).toEqual([])
  })
})

describe('발급 · 살아 있나 · 끊기', () => {
  it('AC-18201.2: 승인된 원장 · 데스크만 자기 병원 열쇠를 만들고, 관리자 · 보는 중 · 승인 전 · 로그인 안 함 · 숨긴 병원은 거절이다', async () => {
    await become('owner')
    expect(await issue(KEY)).toBe(true)
    await become('desk')
    expect(await issue(OTHER_KEY)).toBe(true)
    expect(await read('select hospital_id, kind, key_hash, created_by, revoked_at from public.upload_keys order by created_at')).toEqual([
      { hospital_id: hospital('owner'), kind: 'bit', key_hash: sha(KEY), created_by: USERS.owner, revoked_at: null },
      { hospital_id: hospital('owner'), kind: 'bit', key_hash: sha(OTHER_KEY), created_by: USERS.desk, revoked_at: null },
    ])
    for (const [who, viewing] of [['boss', false], ['boss', true], ['waiting', false], ['nobody', false], ['anon', false]] as const) {
      await become(who, viewing)
      expect([who, viewing, await issue(keyOf(9))]).toEqual([who, viewing, '42501'])
    }
    await operator()
    await db.query('insert into public.hidden_hospitals (hospital_id) values ($1)', [hospital('other')])
    await become('other')
    expect(await issue(keyOf(9))).toBe('42501')
    await become('owner')
    expect(await call('public.issue_upload_key($1, $2, null)', ['bit', 'not-a-hash'])).toBe('22023')
    expect(await call('public.issue_upload_key($1, $2, null)', ['nope', sha(keyOf(9))])).toBe('22023')
  })

  it('AC-18201.3: 묶인 비트 표시와 다르면(표시를 모를 때도) 비트 열쇠를 만들지 않는다. 의사랑 종류는 비트 표시를 보지 않는다', async () => {
    await db.query('insert into public.auto_upload_status (hospital_id, bit_mark) values ($1, $2)', [hospital('owner'), MINE])
    await become('owner')
    expect(await issue(KEY, OTHERS)).toBe(false)
    expect(await issue(KEY, null)).toBe(false)
    expect(await issue(KEY, MINE)).toBe(true)
    expect(await issue(OTHER_KEY, null, 'uis')).toBe(true)
    expect((await read('select kind from public.upload_keys order by created_at')).map((row) => row.kind)).toEqual(['bit', 'uis'])
  })

  it('AC-18201.4: 살아 있는 열쇠는 병원 · 종류마다 20개까지이고 가장 오래 안 쓴 것부터 끊긴다', async () => {
    await plant('other', keyOf(500))
    await plant('owner', keyOf(501), 'uis')
    for (let n = 100; n < 120; n += 1) await db.query(`insert into public.upload_keys (hospital_id, kind, key_hash, created_at, last_used_at) values ($1, 'bit', $2, now() - interval '30 days', $3)`, [hospital('owner'), sha(keyOf(n)), n === 100 ? new Date().toISOString() : null])
    await db.query(`update public.upload_keys set created_at = now() - interval '60 days' where key_hash = any($1)`, [[sha(keyOf(100)), sha(keyOf(105))]])
    await become('owner')
    expect(await issue(KEY)).toBe(true)
    const dead = await read('select key_hash from public.upload_keys where revoked_at is not null')
    expect(dead).toEqual([{ key_hash: sha(keyOf(105)) }]) // 100은 더 먼저 만들었어도 방금 썼다
    expect(await read('select 1 from public.upload_keys where cut_by_hand')).toEqual([])
  })

  it('AC-18201.5: 열쇠 → 병원은 승인 · 안 숨김 · 안 끊김 · 종류가 맞을 때만이고 바로 부를 수 없다', async () => {
    await plant('owner', KEY)
    const who = (key: string | null, kind: string | null) => call('public.upload_key_hospital($1, $2)', [key, kind])
    expect(await who(KEY, 'bit')).toBe(hospital('owner'))
    for (const [key, kind] of [[KEY, 'uis'], [OTHER_KEY, 'bit'], [sha(KEY), 'bit'], ['', 'bit'], [null, 'bit'], [KEY, null]] as const) expect(await who(key, kind)).toBeNull()
    await db.query('insert into public.hidden_hospitals (hospital_id) values ($1)', [hospital('owner')])
    expect(await who(KEY, 'bit')).toBeNull()
    await db.exec('truncate public.hidden_hospitals')
    await db.query(`update public.hospitals set status = 'rejected' where id = $1`, [hospital('owner')])
    expect(await who(KEY, 'bit')).toBeNull()
    await db.query(`update public.hospitals set status = 'approved' where id = $1`, [hospital('owner')])
    await db.exec('update public.upload_keys set revoked_at = now()')
    expect(await who(KEY, 'bit')).toBeNull()
    for (const role of ['anon', 'owner'] as const) {
      await become(role)
      expect(await who(KEY, 'bit')).toBe('42501')
    }
  })

  it('AC-18201.6: 살아 있나 · 끊기는 자기 병원 것만이고, 끊은 열쇠로는 아무 함수도 되지 않는다', async () => {
    await plant('owner', KEY)
    await plant('other', OTHER_KEY)
    const alive = (key: string) => call('public.upload_key_alive($1, $2)', ['bit', sha(key)])
    await become('desk')
    expect([await alive(KEY), await alive(OTHER_KEY)]).toEqual([true, false])
    await become('boss')
    expect(await alive(KEY)).toBe('42501')
    await become('anon')
    expect([await alive(KEY), await call('public.revoke_upload_keys($1)', ['bit'])]).toEqual(['42501', '42501'])
    await become('owner')
    expect(await call('public.revoke_upload_keys($1)', ['uis'])).toBe(0)
    expect(await call('public.revoke_upload_keys($1)', ['bit'])).toBe(1)
    expect(await alive(KEY)).toBe(false)
    expect(await read('select key_hash from public.upload_keys where cut_by_hand')).toEqual([{ key_hash: sha(KEY) }])
    await become('anon')
    for (const name of NAMES) expect([name, await run(name, KEY)]).toEqual([name, '42501'])
    expect(await run('key_claim_upload', OTHER_KEY)).toBe(true)
  })
})

describe('열쇠 길 함수 key_*', () => {
  it('AC-18202.1: 로그인 없이 열쇠만으로 저장되고 그 열쇠의 병원 줄로만 들어간다', async () => {
    await plant('owner', KEY)
    await plant('other', OTHER_KEY)
    await become('anon')
    expect(await run('key_claim_upload', KEY)).toBe(true)
    for (const name of NAMES) expect([name, String(await run(name, KEY)).startsWith('42') || String(await run(name, KEY)).startsWith('22')]).toEqual([name, false])
    const owned = async (table: string) => (await read(`select distinct hospital_id from public.${table}`)).map((row) => row.hospital_id)
    for (const table of Object.keys(STORED)) expect([table, await owned(table)]).toEqual([table, [hospital('owner')]])
    expect((await read('select key_hash, last_used_at is not null as used from public.upload_keys order by key_hash')).filter((row) => row.used)).toEqual([{ key_hash: sha(KEY), used: true }])
    const signatures = await read(`select pg_get_function_identity_arguments(p.oid) as a from pg_proc p where p.proname like 'key\\_%' and p.pronamespace = 'public'::regnamespace`)
    expect(signatures).toHaveLength(NAMES.length)
    for (const { a } of signatures) expect(a).not.toMatch(/hospital/)
    // 로그인 없는 요청의 기본 시간 한도(3초)는 로그인한 사람(8초)보다 짧다. PostgREST가 함수에 적힌 한도를 쓰므로 데스크 길과 같게 적는다
    const limits = await read(`select proname, proconfig from pg_proc where proname like 'key\\_%' and pronamespace = 'public'::regnamespace`)
    for (const { proname, proconfig } of limits) expect([proname, proconfig]).toEqual([proname, ['search_path=""', 'statement_timeout=8s']])
  })

  it('AC-18202.1: 두 병원에 다른 값이 있어도 저장하는 모든 표에서 그 열쇠의 병원 줄만 바뀐다', async () => {
    await plant('owner', KEY)
    await plant('other', OTHER_KEY)
    const upload = async (key: string, mark: string, n: number) => {
      await become('anon')
      expect(await call('public.key_claim_upload($1, $2::uuid, $3)', [key, TAB, mark])).toBe(true)
      for (const [name, [args, params]] of Object.entries(writes(n, mark))) {
        const got = await call(`public.${name}($1${args})`, [key, ...params])
        expect([name, got === '' || got === null || got === true]).toEqual([name, true])
      }
      expect(await call('public.key_report_upload($1, $2::uuid, $3::date, null, null, true)', [key, TAB, ago(n)])).toBe('')
    }
    const all = (n: number, coverage: number[]) => Object.fromEntries(Object.keys(STORED).map((table) => [table, table === 'stats_coverage' ? coverage : [n]]))

    await upload(KEY, MINE, 11)
    expect(await stored('owner')).toEqual(all(11, [11]))
    expect(Object.values(await stored('other')).flat()).toEqual([])
    const mine = await whole('owner')
    await upload(OTHER_KEY, OTHERS, 22)
    expect(await stored('other')).toEqual(all(22, [22]))
    expect(await whole('owner')).toEqual(mine)
    // 이미 있는 줄을 고칠 때도 같다
    const theirs = await whole('other')
    await upload(KEY, MINE, 33)
    expect(await stored('owner')).toEqual(all(33, [11, 33]))
    expect(await whole('other')).toEqual(theirs)
    // 다른 병원 비트 표시를 실어 보내도 그 병원으로 가지 않는다
    await become('anon')
    expect(await call('public.key_save_dash_days($1, $2, $3::jsonb)', [KEY, OTHERS, JSON.stringify([dayRow(today, 44, true)])])).toBe(false)
    expect(await whole('other')).toEqual(theirs)
  })

  it('AC-18202.2: 틀린 · 의사랑 종류 · 숨긴 병원 열쇠이거나 열쇠가 없으면 모두 거절이고 줄이 바뀌지 않는다', async () => {
    await plant('owner', KEY, 'uis')
    await plant('other', OTHER_KEY)
    await db.query('insert into public.hidden_hospitals (hospital_id) values ($1)', [hospital('other')])
    for (const role of ['anon', 'owner'] as const) {
      await become(role)
      for (const name of NAMES) for (const key of [KEY, OTHER_KEY, keyOf(3), '', null]) expect([name, await run(name, key)]).toEqual([name, '42501'])
    }
    for (const table of Object.keys(STORED)) expect(await read(`select 1 from public.${table}`)).toEqual([])
    expect(await read('select 1 from public.upload_keys where last_used_at is not null')).toEqual([])
  })

  it('AC-18202.3: 병원을 정하는 앞줄 말고는 데스크 함수 · save_dash_days 본문과 글자까지 같다', async () => {
    const bodies = new Map((await read(`select proname, prosrc from pg_proc where pronamespace = 'public'::regnamespace and (proname like 'desk\\_%' or proname like 'key\\_%' or proname = 'save_dash_days')`)).map((row) => [String(row.proname), String(row.prosrc)]))
    // 첫 'end if;' 앞 = 병원을 정하고 거절하는 줄. 그 뒤가 날짜 · 크기 · 비트 표시 · 잡음 검사와 쓰기다
    const rest = (name: string) => {
      const body = bodies.get(name) ?? ''
      return body.slice(body.indexOf('end if;'))
    }
    const pairs = NAMES.filter((name) => name !== 'key_upload_plan' && name !== 'key_upload_settings' && name !== 'key_helper_seen').map((name) => [name, name === 'key_save_dash_days' ? 'save_dash_days' : name.replace(/^key_/, 'desk_')] as const)
    expect(pairs).toHaveLength(16)
    for (const [mine, desk] of pairs) {
      expect(rest(desk).length).toBeGreaterThan(20)
      expect([mine, rest(mine)]).toEqual([mine, rest(desk)])
      const head = bodies.get(mine)!.slice(0, bodies.get(mine)!.indexOf('end if;'))
      expect(head).toContain(`v_hospital uuid := public.upload_key_hospital(p_key, 'bit');`)
      expect(head).toContain('if v_hospital is null')
      expect(head).toContain(`errcode = '42501'`)
      expect(bodies.get(mine)).not.toMatch(/my_(desk_)?hospital_id|auth\.uid/)
    }
  })

  it('AC-18202.4: 읽는 함수의 답 칸은 날짜 · 표시뿐이다(금액 · 인원 · 환자 · 몸 없음)', async () => {
    const out = await read(`select p.proname, pg_get_function_result(p.oid) as r from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'key\\_%' order by 1`)
    expect(Object.fromEntries(out.map((row) => [row.proname, row.r]))).toEqual({
      key_add_stats_coverage: 'void',
      key_claim_upload: 'boolean',
      key_helper_seen: 'void',
      key_inj_week_marks: 'TABLE(month text, grp text, loaded_to date)',
      key_report_upload: 'void',
      key_sales_marks: 'TABLE(day date, day_codes boolean, unconfirmed boolean, has_rough boolean)',
      key_sales_qty_marks: 'TABLE(day date, day_qty boolean)',
      key_save_dash_days: 'boolean',
      key_save_revenue_range: 'void',
      key_snapshot_marks: 'TABLE(period_key text, part text, as_of date, sig text, span jsonb, updated_at timestamp with time zone)',
      key_stats_coverage: 'TABLE(from_day date, to_day date)',
      key_stats_day_marks: 'TABLE(day date, partial boolean, has_sunap boolean, month_once_to text, pick_key text)',
      key_stats_month_marks: 'TABLE(month date, partial boolean, dropoff_as_of date)',
      key_upload_plan: 'TABLE(months smallint, through_day date)',
      key_upload_settings: 'jsonb',
      key_upsert_inj_weeks: 'void',
      key_upsert_snapshots: 'void',
      key_upsert_stats_days: 'void',
      key_upsert_stats_months: 'void',
    })
    // anon은 여전히 표를 하나도 읽지 못한다
    await become('anon')
    for (const table of ['sales_days', 'stats_days', 'stats_months', 'stats_snapshots', 'dash_days', 'calendar_appts', 'stats_rx_groups', 'hospitals']) {
      const got = await db.query(`select * from public.${table}`).then((reply) => reply.rows.length, (error: { code?: string }) => error.code)
      expect([table, got === '42501' || got === 0]).toEqual([table, true])
    }
  })

  it('AC-18202.5: 설정 묶음은 그 병원 설정과 참거짓 셋뿐이다', async () => {
    await plant('owner', KEY)
    await become('anon')
    expect(await run('key_upload_settings', KEY)).toEqual({ rx_groups: [], sunap: null, inj_group: null, picks: [], lines: [], stay: [], has_appts: false, today_fresh: false, today_new: false })
    await operator()
    const group = uid('51')
    for (const who of ['owner', 'other'] as const) {
      const id = who === 'owner' ? group : uid('52')
      await db.query(`insert into public.stats_rx_groups (hospital_id, id, name, codes, sort_order) values ($1, $2, $3, '{A1}', 0)`, [hospital(who), id, `${who} 묶음`])
      await db.query('insert into public.sunap_settings (hospital_id, block_group, pt_group) values ($1, $2, null)', [hospital(who), id])
      await db.query('insert into public.auto_upload_plans (hospital_id, inj_group) values ($1, $2)', [hospital(who), id])
      await db.query(`insert into public.stats_rx_picks (hospital_id, code, name) values ($1, 'B2', '지어낸 처방')`, [hospital(who)])
      await db.query(`insert into public.stats_doctor_lines (hospital_id, id, kind, name, codes) values ($1, $2, 'fresh', '지어낸 줄', '{C3}')`, [hospital(who), id])
      await db.query(`insert into public.stats_stay_codes (hospital_id, kind, code) values ($1, 'view', 'D4')`, [hospital(who)])
    }
    await db.query(`insert into public.dash_days (hospital_id, day, partial, payload) values ($1, $2, true, $3)`, [hospital('owner'), today, JSON.stringify(dayRow(today, 3, true).payload)])
    await become('anon')
    expect(await run('key_upload_settings', KEY)).toEqual({
      rx_groups: [{ id: group, name: 'owner 묶음', codes: ['A1'], out_codes: [], cond: [], sort_order: 0 }],
      sunap: { block_group: group, pt_group: null },
      inj_group: group,
      picks: [{ code: 'B2', name: '지어낸 처방' }],
      lines: [{ id: group, kind: 'fresh', name: '지어낸 줄', codes: ['C3'] }],
      stay: [{ kind: 'view', code: 'D4' }],
      has_appts: false,
      today_fresh: true,
      today_new: true,
    })
    await operator()
    await db.exec(`update public.dash_days set updated_at = now() - interval '9 minutes'`)
    await become('anon')
    expect(await run('key_upload_settings', KEY)).toMatchObject({ today_fresh: true, today_new: false })
    await operator()
    await db.exec(`update public.dash_days set updated_at = now() - interval '61 minutes'`)
    // 예약 탭을 쓰나: 최근 60일이나 앞날의 줄만 본다(다른 병원 줄은 보지 않음)
    const appt = (who: Who, day: string) => db.query(`insert into public.calendar_appts (hospital_id, day, start_min, len_min, name, staff_id, staff_name, staff_mark, kind_id, kind_name) values ($1, $2, 600, 30, '가상환자', 's1', '가상', '가', 'k1', '가상')`, [hospital(who), day])
    await appt('other', today)
    await appt('owner', ago(61))
    await become('anon')
    expect(await run('key_upload_settings', KEY)).toMatchObject({ today_fresh: false, has_appts: false })
    await operator()
    await appt('owner', ago(60))
    await become('anon')
    expect(await run('key_upload_settings', KEY)).toMatchObject({ has_appts: true })
  })

  it('AC-18202.6: 오늘 날 줄은 묶인 비트 표시와 같을 때만 저장된다', async () => {
    await plant('owner', KEY)
    await become('anon')
    expect(await run('key_save_dash_days', KEY)).toBe(false) // 아직 묶인 표시가 없다
    expect(await run('key_claim_upload', KEY)).toBe(true)
    expect(await call('public.key_save_dash_days($1, $2, $3::jsonb)', [KEY, OTHERS, JSON.stringify([dayRow(today, 5, true)])])).toBe(false)
    expect(await run('key_save_dash_days', KEY)).toBe(true)
    expect(await read('select hospital_id, day::text as day from public.dash_days')).toEqual([{ hospital_id: hospital('owner'), day: today }])
  })
})
