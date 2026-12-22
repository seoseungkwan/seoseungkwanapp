import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

// 대시보드 날 줄의 오늘 매출 합계(dash_days.sales · sales_at) DB 시험 (specs/dash-money REQ-18701). quietUpload.rls.test.ts와 같은 방법:
// 진짜 Postgres(PGlite)에서 지금 모든 migration, 이 파일은 두 번. 실제 Supabase에는 붙지 않고 사람 · 메일 · 열쇠 · 금액은 지어낸 것이다
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const FILE_NAME = '20261222200000_dash_sales.sql'
const PATH = fileOf(`./migrations/${FILE_NAME}`)
const MIGRATION = existsSync(PATH) ? readFileSync(PATH, 'utf-8') : ''
const BEFORE = readdirSync(fileOf('./migrations/')).filter((name) => name.endsWith('.sql') && name < FILE_NAME).sort()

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
const USERS = { boss: uid('a0'), owner: uid('a1'), other: uid('b1'), waiting: uid('c1'), desk: uid('d1') } as const
type Who = keyof typeof USERS
const STATUS: Partial<Record<Who, string>> = { boss: 'approved', owner: 'approved', other: 'approved', waiting: 'pending' }
const hospital = (who: Who) => `10000000-0000-4000-8000-${USERS[who].slice(-12)}`
const VIEW = '30000000-0000-4000-8000-000000000001' // boss가 other 의원을 보는 중
const MINE = 'a'.repeat(64)
const OTHERS = 'b'.repeat(64)
const KEY = '1'.padStart(64, '0')
const sha = (text: string) => createHash('sha256').update(text).digest('hex')

let db: PGlite
let today = ''
const operator = () => db.exec('reset role; reset request.jwt.claims; reset request.headers')
async function become(who: Who | 'anon', viewing = false) {
  await operator()
  if (who === 'anon') return db.exec('set role anon')
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: USERS[who], email: `${who}@fake.test` })])
  if (viewing) await db.query(`select set_config('request.headers', $1, false)`, [JSON.stringify({ 'x-ssk-view': VIEW })])
  await db.exec('set role authenticated')
}
const SALES = { total: 7_290_000, pay: 4_060_000, non: 3_230_000 }
type Row = { day: string; partial: boolean; payload: unknown; sales?: unknown }
/** 오늘 날 줄. sales를 주지 않으면 칸 자체가 없다(옛 화면이 보내는 모양) */
const row = (patients: number, ...sales: [unknown?]): Row => ({
  day: today,
  partial: true,
  payload: { schemaVersion: 2, day: today, partial: true, totals: { patients } },
  ...(sales.length > 0 ? { sales: sales[0] } : {}),
})
async function call(sql: string, params: unknown[]): Promise<unknown> {
  try {
    return (await db.query<{ v: unknown }>(`select ${sql} as v`, params)).rows[0]!.v
  } catch (error) {
    return (error as { code?: string }).code
  }
}
// 저장하는 두 길: 로그인한 원장 · 올리기 열쇠(로그인 없음)
const PATHS = {
  원장: async (mark: string | null, rows: Row[]) => (await become('owner'), call('public.save_dash_days($1, $2::jsonb)', [mark, JSON.stringify(rows)])),
  열쇠: async (mark: string | null, rows: Row[], key = KEY) => (await become('anon'), call('public.key_save_dash_days($1, $2, $3::jsonb)', [key, mark, JSON.stringify(rows)])),
}
type Saved = { patients: number; sales: unknown; at: string | null }
const saved = async (): Promise<Saved[]> => {
  await operator()
  return (await db.query<Saved>(`select (payload #>> '{totals,patients}')::int as patients, sales, sales_at::text as at from public.dash_days order by hospital_id, day`)).rows
}
/** 이 파일이 바꾸면 안 되는 것: 두 칸 말고 모든 칸 · 정책 · 권한 · 다른 함수, 그리고 두 함수의 권한과 설정 */
const shape = async () =>
  (
    await db.query<{ line: string }>(`
      select 'col ' || table_name || '.' || column_name || ' ' || data_type as line from information_schema.columns where table_schema = 'public' and not (table_name = 'dash_days' and column_name in ('sales', 'sales_at'))
      union all select 'pol ' || tablename || ' ' || policyname || ' ' || cmd || ' ' || roles::text || ' ' || coalesce(qual, '') || ' ' || coalesce(with_check, '') from pg_policies
      union all select 'fn ' || p.oid::regprocedure::text || ' ' || md5(p.prosrc) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and p.proname not in ('save_dash_days', 'key_save_dash_days')
      union all select 'set ' || p.oid::regprocedure::text || ' ' || p.prosecdef || ' ' || coalesce(p.proconfig::text, '') || ' ' || coalesce(p.proacl::text, '') from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
      union all select 'acl ' || c.relname || ' ' || c.relrowsecurity || ' ' || coalesce(c.relacl::text, '') from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
      union all select 'con ' || conrelid::regclass::text || ' ' || pg_get_constraintdef(oid) from pg_constraint where connamespace = 'public'::regnamespace and conname <> 'dash_days_sales_check'
      order by 1`)
  ).rows.map(({ line }) => line)
const added = async () =>
  (
    await db.query<{ line: string }>(`
      select column_name || ' ' || data_type || ' ' || is_nullable as line from information_schema.columns where table_name = 'dash_days' and column_name in ('sales', 'sales_at')
      union all select 'con ' || conname from pg_constraint where conrelid = 'public.dash_days'::regclass and conname like '%sales%'
      order by 1`)
  ).rows.map(({ line }) => line)

let shapes: string[][] = []
const news: string[][] = []
let kept: Saved[] = []
beforeAll(async () => {
  db = new PGlite()
  await db.exec(MOCK)
  for (const name of BEFORE) {
    if (name === '20261122000000_multi_admin.sql') await db.exec(`insert into auth.users (id, email, raw_app_meta_data) values ('${OP}', 'op@fake.test', '{"providers": ["google"]}'); insert into public.admins (user_id) values ('${OP}');`)
    await db.exec(readFileSync(fileOf(`./migrations/${name}`), 'utf-8'))
  }
  today = String((await db.query<{ d: string }>(`select (now() at time zone 'Asia/Seoul')::date::text as d`)).rows[0]!.d)
  await db.exec(`insert into auth.users (id, email) values ('${uid('99')}', 'x@fake.test');
    insert into public.hospitals (id, owner_id, name, applicant_name, email, status) values ('${uid('98')}', '${uid('99')}', '가짜의원', '홍길동', 'x@fake.test', 'approved');`)
  await db.query('insert into public.dash_days (hospital_id, day, partial, payload) values ($1, $2, true, $3)', [uid('98'), today, JSON.stringify(row(7).payload)])
  shapes = [await shape()]
  for (let i = 0; i < 2; i += 1) {
    await db.exec(MIGRATION)
    shapes.push(await shape())
    news.push(await added())
  }
  if (news[0]!.length > 0) kept = await saved()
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
  await db.query(`insert into public.auto_upload_status (hospital_id, through_day, bit_mark) values ($1, '2026-12-09', $2)`, [hospital('owner'), MINE])
  await db.query(`insert into public.upload_keys (hospital_id, kind, key_hash, created_by) values ($1, 'bit', $2, $3)`, [hospital('owner'), sha(KEY), USERS.owner])
})

describe('dash_days에 두 칸 더하기', () => {
  it('AC-18701.1: sales · sales_at 두 칸과 검사 하나만 더해지고, 있던 줄 · 칸 · 정책 · 권한 · 다른 함수는 그대로이며 두 번 넣어도 같다', () => {
    expect(news[0]).toEqual(['con dash_days_sales_check', 'sales jsonb YES', 'sales_at timestamp with time zone YES'])
    expect(news[1]).toEqual(news[0])
    expect(shapes[0]!.length).toBeGreaterThan(100)
    expect(shapes[1]).toEqual(shapes[0])
    expect(shapes[2]).toEqual(shapes[0])
    expect(kept).toEqual([{ patients: 7, sales: null, at: null }])
  })
})

describe.each(['원장', '열쇠'] as const)('저장: %s 길', (path) => {
  const save = PATHS[path]

  it('AC-18701.2: sales가 있으면 그 값과 받은 때를 적고, 다시 오면 새 값으로 바꾼다', async () => {
    expect(await save(MINE, [row(30, SALES)])).toBe(true)
    const [first] = await saved()
    expect(first).toEqual({ patients: 30, sales: SALES, at: expect.any(String) })
    const next = { total: 8_000_000, pay: null, non: null }
    expect(await save(MINE, [row(33, next)])).toBe(true)
    const [second] = await saved()
    expect(second).toMatchObject({ patients: 33, sales: next })
    expect(Date.parse(second!.at!)).toBeGreaterThan(Date.parse(first!.at!))
  })

  it('AC-18701.2: sales가 없거나 null인 줄은 환자 수만 바꾸고 전에 받은 매출과 때는 그대로 둔다', async () => {
    expect(await save(MINE, [row(30)])).toBe(true)
    expect(await saved()).toEqual([{ patients: 30, sales: null, at: null }])
    await save(MINE, [row(31, SALES)])
    const [{ at }] = (await saved()) as [Saved]
    expect(await save(MINE, [row(32)])).toBe(true)
    expect(await save(MINE, [row(34, null)])).toBe(true)
    expect(await saved()).toEqual([{ patients: 34, sales: SALES, at }])
  })

  it('AC-18701.2: 환불이 많은 날의 음수 총액과 0원도 그대로 적는다', async () => {
    for (const total of [-120_000, 0]) {
      expect(await save(MINE, [row(3, { total, pay: null, non: null })])).toBe(true)
      expect((await saved())[0]!.sales).toEqual({ total, pay: null, non: null })
    }
  })

  it('AC-18701.3: 칸이 모자라거나 · 모르는 칸이 섞이거나 · 정수가 아니면 거절이고 줄은 그대로다', async () => {
    await save(MINE, [row(30, SALES)])
    const before = await saved()
    const bad: unknown[] = [
      {},
      [],
      '729',
      729,
      { total: 1 },
      { total: 1, pay: 1 },
      { ...SALES, name: '지어낸이름' },
      { ...SALES, total: null },
      { ...SALES, total: '7290000' },
      { ...SALES, total: 1.5 },
      { ...SALES, pay: '글자' },
      { ...SALES, non: 0.1 },
      { ...SALES, non: { a: 1 } },
      { ...SALES, total: 1e15 },
    ]
    for (const sales of bad) expect([sales, await save(MINE, [row(99, sales)])]).toEqual([sales, '23514'])
    expect(await saved()).toEqual(before)
  })

  it('AC-18701.3: 오늘이 아닌 날에 실린 sales는 거절이고, sales 없는 지난 날 줄은 지금처럼 저장된다', async () => {
    await operator()
    const past = String((await db.query<{ d: string }>(`select ($1::date - 1)::text as d`, [today])).rows[0]!.d)
    const old = (patients: number, ...sales: [unknown?]): Row => ({ ...row(patients, ...sales), day: past, payload: { schemaVersion: 2, day: past, partial: true, totals: { patients } } })
    expect(await save(MINE, [old(30)])).toBe(true)
    expect(await save(MINE, [old(99, SALES)])).toBe('22023')
    expect(await save(MINE, [old(99, SALES), row(99, SALES)])).toBe('22023')
    expect(await saved()).toEqual([{ patients: 30, sales: null, at: null }])
    expect(await save(MINE, [old(31), row(40, SALES)])).toBe(true)
    expect((await saved()).map(({ patients, sales }) => [patients, sales])).toEqual([[31, null], [40, SALES]])
  })

  it('AC-18701.4: 다른 의원 비트 표시면 거짓이고 저장하지 않는다', async () => {
    expect([await save(OTHERS, [row(1, SALES)]), await save(null, [row(1, SALES)])]).toEqual([false, false])
    expect(await saved()).toEqual([])
  })
})

describe('누가 저장하고 읽나', () => {
  it('AC-18701.4: 틀린 열쇠 · 보는 중 · 데스크 · 승인 전 · 로그인 없음은 저장하지 못한다', async () => {
    expect(await PATHS.열쇠(MINE, [row(1, SALES)], '2'.padStart(64, '0'))).toBe('42501')
    const direct = () => call('public.save_dash_days($1, $2::jsonb)', [MINE, JSON.stringify([row(1, SALES)])])
    for (const who of ['desk', 'waiting'] as const) {
      await become(who)
      expect([who, await direct()]).toEqual([who, false])
    }
    await become('anon')
    expect(await direct()).toBe('42501')
    expect(await saved()).toEqual([])
  })

  it('AC-18701.4: 관리자는 비트 표시가 맞아도 다른 의원을 보는 중에는 저장하지 못하고, 보기를 끝내면 자기 의원에 저장한다', async () => {
    // 비트 표시 때문에 막힌 것이 아님을 가르려고 관리자 의원과 보는 의원에 같은 표시를 둔다
    for (const who of ['boss', 'other'] as const) await db.query(`insert into public.auto_upload_status (hospital_id, through_day, bit_mark) values ($1, '2026-12-09', $2)`, [hospital(who), MINE])
    const direct = (patients: number, sales: unknown) => call('public.save_dash_days($1, $2::jsonb)', [MINE, JSON.stringify([row(patients, sales)])])
    await become('boss')
    expect(await direct(5, SALES)).toBe(true)
    const before = await saved()
    expect(before).toEqual([{ patients: 5, sales: SALES, at: expect.any(String) }])
    await become('boss', true)
    expect(await direct(99, { ...SALES, total: 1 })).toBe(false)
    expect(await saved()).toEqual(before)
  })

  it('AC-18701.4: sales는 그 병원 원장과 보는 중인 관리자에게만 읽히고, 아무도 함수 밖에서 고치지 못한다', async () => {
    for (const who of ['owner', 'other'] as const)
      await db.query('insert into public.dash_days (hospital_id, day, partial, payload, sales, sales_at) values ($1, $2, true, $3, $4, now())', [hospital(who), today, JSON.stringify(row(5).payload), JSON.stringify(SALES)])
    const mine = async () => (await db.query<{ h: string }>('select hospital_id as h from public.dash_days where sales is not null')).rows.map(({ h }) => h)
    await become('owner')
    expect(await mine()).toEqual([hospital('owner')])
    await expect(db.query('update public.dash_days set sales = null')).rejects.toMatchObject({ code: '42501' })
    await become('boss', true)
    expect(await mine()).toEqual([hospital('other')])
    for (const who of ['desk', 'waiting', 'boss'] as const) {
      await become(who)
      expect([who, await mine()]).toEqual([who, []])
    }
    await become('anon')
    await expect(mine()).rejects.toMatchObject({ code: '42501' })
  })
})
