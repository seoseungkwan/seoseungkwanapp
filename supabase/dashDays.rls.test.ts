import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

// 대시보드 날 줄 DB: 표 dash_days와 저장 함수 save_dash_days (specs/dash-save REQ-13701). samCheck.rls.test.ts와 같은 방법:
// 진짜 Postgres(PGlite)에서 지금 모든 migration → 이 파일 → 이 파일. 실제 Supabase에는 붙지 않고 사람 · 메일 · 비트 표시 · 숫자는 지어낸 것이다
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const FILE_NAME = '20261214110000_dash_days.sql'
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
const tryRun = async (sql: string, params: unknown[] = []) => {
  try {
    return `ok ${(await db.query(sql, params)).affectedRows ?? 0}`
  } catch (error) {
    return `error ${(error as { code?: string }).code}`
  }
}
type Line = { day: string; partial: boolean; payload: Record<string, unknown> }
const line = (day: string, patients = 10, partial = false, over: Record<string, unknown> = {}): Line => ({ day, partial, payload: { schemaVersion: 2, day, partial, totals: { patients }, ...over } })
/** save_dash_days의 답 또는 오류 번호 */
async function save(mark: string | null, rows: unknown): Promise<unknown> {
  try {
    return (await db.query<{ saved: unknown }>('select public.save_dash_days($1, $2) as saved', [mark, JSON.stringify(rows)])).rows[0]!.saved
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
/** 지금 사용자 눈에 보이는 줄: [병원, 날, 덜 끝남, 환자 수] */
const seen = async () =>
  (await db.query<{ line: unknown[] }>(`select jsonb_build_array(hospital_id, day, partial, payload -> 'totals' -> 'patients') as line from public.dash_days order by hospital_id, day`)).rows.map((row) => row.line)
const all = async () => {
  await operator()
  return seen()
}
/** 이 파일이 바꾸면 안 되는 것: public의 표 칸 · 정책 · 함수의 정의와 권한 · 표 권한(새 표 · 새 함수 빼고) */
const shape = async () =>
  (
    await db.query<{ line: string }>(`
      select 'col ' || table_name || '.' || column_name || ' ' || data_type as line from information_schema.columns where table_schema = 'public' and table_name <> 'dash_days'
      union all select 'pol ' || tablename || ' ' || policyname || ' ' || coalesce(qual, '') || ' ' || coalesce(with_check, '') from pg_policies where tablename <> 'dash_days'
      union all select 'fn ' || p.oid::regprocedure::text || ' ' || md5(pg_get_functiondef(p.oid)) || ' ' || coalesce(p.proacl::text, '')
        from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and p.proname <> 'save_dash_days'
      union all select 'acl ' || c.relname || ' ' || coalesce(c.relacl::text, '') from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname <> 'dash_days'
      order by 1`)
  ).rows.map((row) => row.line)
/** 새 표와 새 함수의 모양 · 권한 */
const itself = async () =>
  (
    await db.query(`
      select 'fn ' || pg_get_functiondef(p.oid) || ' ' || p.proacl::text as line from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'save_dash_days'
      union all select 'rel ' || c.relrowsecurity || ' ' || c.relacl::text from pg_class c where c.oid = to_regclass('public.dash_days')
      union all select 'pol ' || policyname || ' ' || cmd || ' ' || roles::text || ' ' || coalesce(qual, '') || ' ' || coalesce(with_check, '') from pg_policies where tablename = 'dash_days'
      union all select 'con ' || pg_get_constraintdef(oid) from pg_constraint where conrelid = to_regclass('public.dash_days')
      order by 1`)
  ).rows

let today = ''
const ago = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10)

let before: string[] = []
let after: string[] = []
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
  today = String((await db.query<{ d: string }>(`select (now() at time zone 'Asia/Seoul')::date::text as d`)).rows[0]!.d)
  before = await shape()
  await db.exec(MIGRATION)
  first = await itself()
  await db.exec(`insert into auth.users (id, email) values ('${uid('99')}', 'x@fake.test');
    insert into public.hospitals (id, owner_id, name, applicant_name, email, status) values ('${uid('98')}', '${uid('99')}', '가짜의원', '홍길동', 'x@fake.test', 'approved');`)
  if (first.length > 0) await db.query(`insert into public.dash_days (hospital_id, day, partial, payload) values ($1, $2, false, $3)`, [uid('98'), today, JSON.stringify(line(today, 7).payload)])
  await db.exec(MIGRATION)
  second = await itself()
  after = await shape()
  if (first.length > 0) kept = await seen()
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

describe('save_dash_days: 이 병원 비트가 읽은 날 줄만 저장', () => {
  it('AC-13701.1: 묶인 표시와 같으면 내 병원 줄로 넣고, 다시 부르면 새 숫자로 바꾼다', async () => {
    await bind('owner', MINE)
    await become('owner')
    expect(await save(MINE, [line(ago(1), 20), line(today, 5, true)])).toBe(true)
    expect(await save(MINE, [line(today, 9, true)])).toBe(true)
    expect(await save(MINE, [])).toBe(true)
    expect(await all()).toEqual([
      [hospital('owner'), ago(1), false, 20],
      [hospital('owner'), today, true, 9],
    ])
  })

  it('AC-13701.1: 끝나지 않은 줄은 끝난 줄로 바뀌지만, 끝난 줄은 끝나지 않은 줄로 바뀌지 않는다', async () => {
    await bind('owner', MINE)
    await become('owner')
    await save(MINE, [line(ago(1), 3, true)])
    await save(MINE, [line(ago(1), 20)])
    expect(await save(MINE, [line(ago(1), 4, true)])).toBe(true)
    expect(await all()).toEqual([[hospital('owner'), ago(1), false, 20]])
  })

  it('AC-13701.1: 번호 없는 비트(null)는 묶인 표시가 없는 병원에만 저장한다', async () => {
    await bind('owner', null)
    await become('owner')
    expect([await save(MINE, [line(today)]), await save(null, [line(today)])]).toEqual([false, true])
  })

  it('AC-13701.2: 표시가 다르거나 한쪽만 null이거나 올림 상태 줄이 없으면 거짓이고 저장하지 않는다', async () => {
    await bind('owner', MINE)
    await become('owner')
    expect([await save(OTHERS, [line(today)]), await save(null, [line(today)]), await save('', [line(today)])]).toEqual([false, false, false])
    await become('other')
    expect([await save(null, [line(today)]), await save(MINE, [line(today)])]).toEqual([false, false])
    expect(await all()).toEqual([])
  })

  it('AC-13701.2: 데스크 · 승인 전 · 거절 · 병원 없음 · 보는 중은 거짓이고 anon은 부르지 못한다', async () => {
    for (const who of ['owner', 'waiting', 'refused'] as const) await bind(who, MINE)
    await bind('other', OTHERS)
    for (const who of ['desk', 'waiting', 'refused', 'nobody'] as const) {
      await become(who)
      expect([who, await save(MINE, [line(today)]), await save(null, [line(today)])]).toEqual([who, false, false])
    }
    await become('owner', true)
    expect([await save(MINE, [line(today)]), await save(OTHERS, [line(today)])]).toEqual([false, false])
    await become('anon')
    expect(await save(MINE, [line(today)])).toBe('42501')
    expect(await all()).toEqual([])
  })

  it('AC-13701.3: 목록이 아니거나 · 100개 넘거나 · 기간 밖 날이거나 · 몸통 검사에 걸리면 오류이고 하나도 저장하지 않는다', async () => {
    await bind('owner', MINE)
    await become('owner')
    const good = line(ago(1))
    const bad: [string, unknown, string][] = [
      ['목록 아님', { a: 1 }, '22023'],
      ['null', null, '22023'],
      ['101개', Array.from({ length: 101 }, () => good), '22023'],
      ['내일', [good, line(ago(-1))], '22023'],
      ['101일 앞', [good, line(ago(101))], '22023'],
      ['날 없음', [good, { partial: false, payload: {} }], '22023'],
      ['옛 모양 판', [good, line(today, 1, false, { schemaVersion: 1 })], '23514'],
      ['날이 다름', [good, line(today, 1, false, { day: ago(1) })], '23514'],
      ['partial이 다름', [good, line(today, 1, false, { partial: true })], '23514'],
      ['너무 큼', [good, line(today, 1, false, { note: 'x'.repeat(70_000) })], '23514'],
    ]
    for (const [name, rows, code] of bad) expect([name, await save(MINE, rows)]).toEqual([name, code])
    expect(await all()).toEqual([])
    await become('owner')
    expect(await save(MINE, [line(ago(100)), good])).toBe(true)
  })
})

describe('dash_days: 읽기는 내 병원 · 보는 의원만, 쓰기는 함수로만', () => {
  beforeEach(async () => {
    await operator()
    for (const who of ['owner', 'other', 'waiting'] as const)
      await db.query('insert into public.dash_days (hospital_id, day, partial, payload) values ($1, $2, true, $3)', [hospital(who), today, JSON.stringify(line(today, 5, true).payload)])
  })

  it('AC-13701.4: 원장은 자기 병원 줄만, 보는 중인 관리자는 보는 의원 줄만 읽는다', async () => {
    await become('owner')
    expect((await seen()).map(([id]) => id)).toEqual([hospital('owner')])
    await become('other')
    expect((await seen()).map(([id]) => id)).toEqual([hospital('other')])
    await become('owner', true)
    expect((await seen()).map(([id]) => id)).toEqual([hospital('other')])
  })

  it('AC-13701.4: 데스크 · 승인 전 · 거절 · 병원 없음은 한 줄도 못 읽고 anon은 막힌다', async () => {
    for (const who of ['desk', 'waiting', 'refused', 'nobody'] as const) {
      await become(who)
      expect([who, await seen()]).toEqual([who, []])
    }
    await become('anon')
    expect(await tryRun('select * from public.dash_days')).toBe('error 42501')
  })

  it.each(['owner', 'desk', 'anon'] as const)('AC-13701.4: %s은(는) 함수 밖에서 넣기 · 고치기 · 지우기를 못 한다', async (who) => {
    await become(who)
    expect(await tryRun('insert into public.dash_days (hospital_id, day, partial, payload) values ($1, $2, false, $3)', [hospital('owner'), ago(1), JSON.stringify(line(ago(1)).payload)])).toBe('error 42501')
    expect(await tryRun('update public.dash_days set partial = false')).toBe('error 42501')
    expect(await tryRun('delete from public.dash_days')).toBe('error 42501')
  })
})

describe('파일을 두 번 실행', () => {
  it('AC-13701.5: 새 표 · 함수의 모양과 저장된 줄이 그대로이고(정의자 · search_path 빔 · authenticated만) 다른 것은 바뀌지 않는다', async () => {
    expect(first.length).toBeGreaterThanOrEqual(4)
    expect(second).toEqual(first)
    expect(kept).toEqual([[uid('98'), today, false, 7]])
    expect(before.length).toBeGreaterThan(100)
    expect(after).toEqual(before)
    const [fn] = (await db.query<{ def: string; acl: string }>(`select pg_get_functiondef(oid) as def, proacl::text as acl from pg_proc where proname = 'save_dash_days'`)).rows
    expect(fn!.def).toMatch(/SECURITY DEFINER/)
    expect(fn!.def).toMatch(/SET search_path TO ''/)
    expect(fn!.acl).toMatch(/authenticated=X/)
    expect(fn!.acl).not.toMatch(/anon=|[{,]=X/)
  })

  it('AC-13701.5: 저장해도 올림 상태 줄(표시 · 잡음 · 오류 번호)과 통계 날 줄은 그대로다', async () => {
    await bind('owner', MINE)
    await db.query(`insert into public.stats_days (hospital_id, day, partial, source, payload) values ($1, $2, true, 'bit', $3)`, [hospital('owner'), today, JSON.stringify(line(today, 2, true).payload)])
    const stats = async () => (await db.query('select to_jsonb(s) as line from public.stats_days s')).rows
    const [status, saved] = [await statusRows(), await stats()]
    await become('owner')
    expect([await save(MINE, [line(today, 9, true)]), await save(OTHERS, [line(today)])]).toEqual([true, false])
    expect(await statusRows()).toEqual(status)
    expect(await stats()).toEqual(saved)
  })
})
