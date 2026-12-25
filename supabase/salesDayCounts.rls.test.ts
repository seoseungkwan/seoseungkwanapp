import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

// 날마다 처방 건수를 하루 한 줄로 읽기(spec stats-deep-daily TASK-1, design.md 1절): sales_day_counts (REQ-21302).
// leaveKeep.rls.test.ts와 같은 방법: 진짜 Postgres(PGlite, WASM)에서 지금 모든 migration → 이 파일 → 이 파일. 실제 Supabase에는 붙지 않고
// Supabase가 미리 갖춘 것(역할 · auth · storage)만 흉내 낸다. 병원 · 메일 · 처방 코드 · 숫자는 모두 지어낸 것이다
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const read = (rel: string) => readFileSync(fileOf(rel), 'utf-8')
const FILE_NAME = '20261226020000_sales_day_counts.sql'
const PATH = fileOf(`./migrations/${FILE_NAME}`)
// 파일이 아직 없으면 빈 글자로 돌아, 시험마다 '함수가 없다'로 실패한다
const MIGRATION = existsSync(PATH) ? readFileSync(PATH, 'utf-8') : ''
const CHAIN = readdirSync(fileOf('./migrations/')).filter((name) => name.endsWith('.sql') && name < FILE_NAME).sort()
const TOP = MIGRATION.replace(/--.*$/gm, '').replace(/\$\$[\s\S]*?\$\$/g, "''")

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
// a = 승인된 병원 HA 원장, b = 다른 승인된 병원 HB 원장, admin = 관리자(승인된 병원 HD 원장, HA를 보는 중일 수 있음),
// waiting = 승인 대기 병원 원장, desk = HA의 데스크(병원 줄 없음), nobody = 병원도 데스크도 아님
const USERS = { a: uid('a1'), b: uid('b1'), admin: uid('d1'), waiting: uid('c1'), desk: uid('d9'), nobody: uid('e9') } as const
type Who = keyof typeof USERS
const OWNERS: Who[] = ['a', 'b', 'admin', 'waiting']
const hospital = (who: Who) => `10000000-0000-4000-8000-${USERS[who].slice(-12)}`
const HA = hospital('a')
const HB = hospital('b')
const VIEW = '30000000-0000-4000-8000-000000000001' // admin이 HA를 보는 보기 열쇠
const emailOf = (who: Who) => `${who}@fake.test`

type Row = Record<string, unknown>
const SLOW = { timeout: 120_000 }

let db: PGlite
const operator = () => db.exec('reset role; reset request.jwt.claims; reset request.headers')
async function become(who: Who | 'anon', viewing = false) {
  await operator()
  if (who === 'anon') return db.exec('set role anon')
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: USERS[who], email: emailOf(who) })])
  if (viewing) await db.query(`select set_config('request.headers', $1, false)`, [JSON.stringify({ 'x-ssk-view': VIEW })])
  await db.exec('set role authenticated')
}
const rows = async (sql: string, params: unknown[] = []) => (await db.query<Row>(sql, params)).rows
/** 오류 번호(없으면 null) */
async function codeOf(run: () => Promise<unknown>): Promise<string | null> {
  try {
    await run()
    return null
  } catch (error) {
    return String((error as { code?: unknown }).code ?? 'unknown')
  }
}

/** 이 파일이 만드는 함수와, 건드리지 않아야 할 표의 권한 · 정책 */
async function shapeOf() {
  await operator()
  return {
    functions: await rows(
      `select pg_get_function_identity_arguments(p.oid) as args, pg_get_function_result(p.oid) as result, p.prosecdef as definer, p.provolatile as volatility,
              p.proconfig as config, p.proacl::text as acl, md5(p.prosrc) as src
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'sales_day_counts'`),
    acl: await rows(`select relacl::text as acl, relrowsecurity as rls from pg_class where oid = 'public.sales_day_codes'::regclass`),
    policies: await rows(`select policyname, permissive, cmd, qual, with_check from pg_policies where tablename = 'sales_day_codes' order by 1`),
    others: await rows(`select md5(string_agg(p.oid::regprocedure::text || coalesce(p.proacl::text, '') || p.prosrc, '|' order by p.oid::regprocedure::text)) as sum
                          from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and p.proname <> 'sales_day_counts'`),
  }
}
type Shape = Awaited<ReturnType<typeof shapeOf>>
let before: Shape
let first: Shape
let second: Shape
const errors: unknown[] = []

beforeAll(async () => {
  db = new PGlite()
  await db.exec(MOCK)
  for (const name of CHAIN) {
    if (name === '20261122000000_multi_admin.sql') {
      await db.exec(`insert into auth.users (id, email, raw_app_meta_data) values ('${OP}', 'op@fake.test', '{"providers": ["google"]}'); insert into public.admins (user_id) values ('${OP}');`)
    }
    await db.exec(read(`./migrations/${name}`))
  }
  before = await shapeOf()
  await db.exec(MIGRATION).catch((error: unknown) => errors.push(error))
  first = await shapeOf()
  await db.exec(MIGRATION).catch((error: unknown) => errors.push(error))
  second = await shapeOf()
}, 240_000)
afterAll(() => db?.close())

beforeEach(async () => {
  await operator()
  await db.exec('truncate auth.users cascade')
  for (const who of Object.keys(USERS) as Who[]) {
    await db.query('insert into auth.users (id, email) values ($1, $2)', [USERS[who], emailOf(who)])
    if (!OWNERS.includes(who)) continue
    await db.query(`insert into public.hospitals (id, owner_id, name, applicant_name, email, status) values ($1, $2, '가짜의원', '홍길동', $3, $4)`, [
      hospital(who),
      USERS[who],
      emailOf(who),
      who === 'waiting' ? 'pending' : 'approved',
    ])
  }
  await db.query('insert into public.admins (user_id) values ($1)', [USERS.admin])
  await db.query(`insert into public.hospital_members (hospital_id, email) values ($1, $2)`, [HA, emailOf('desk')])
  await db.query('insert into public.admin_views (id, user_id, hospital_id) values ($1, $2, $3)', [VIEW, USERS.admin, HA])
  for (const [h, day, code, count, amount] of [
    [HA, '2026-09-30', 'AA157', 50, 1000],
    [HA, '2026-10-01', 'MT030', 9, 630_000],
    [HA, '2026-10-01', 'AA157', 61, 700_000],
    [HA, '2026-10-01', '도수.가-1', 2, null],
    [HA, '2026-10-03', 'mt030', 4, 280_000],
    [HA, '2026-10-03', 'MT030', 0, 0],
    [HA, '2026-10-04', 'AA157', 30, 1000],
    [HB, '2026-10-01', 'MT030', 77, 1000],
    [hospital('admin'), '2026-10-02', 'ZZ9', 5, 1000],
    [hospital('waiting'), '2026-10-02', 'ZZ8', 6, 1000],
  ] as const)
    await db.query(`insert into public.sales_day_codes (hospital_id, day, code, count, amount) values ($1, $2, $3, $4, $5)`, [h, day, code, count, amount])
}, 60_000)

const FROM = '2026-10-01'
const TO = '2026-10-03'
const counts = (from: string | null = FROM, to: string | null = TO) => rows(`select day::text as day, counts from public.sales_day_counts(p_from := $1::date, p_to := $2::date)`, [from, to])
const OF_A = [
  { day: '2026-10-01', counts: { AA157: 61, MT030: 9, '도수.가-1': 2 } },
  { day: '2026-10-03', counts: { MT030: 0, mt030: 4 } },
]

describe('AC-21302.1 파일 · 두 번 붙이기 · 권한', SLOW, () => {
  it('AC-21302.1 두 번 붙여도 오류가 없고 함수 하나만 더하며, 표 권한 · 정책 · 다른 함수는 그대로다', () => {
    expect(errors).toEqual([])
    expect(before.functions).toEqual([])
    expect(first.functions).toHaveLength(1)
    expect(second).toEqual(first)
    for (const key of ['acl', 'policies', 'others'] as const) expect(first[key], key).toEqual(before[key])
    expect(first.acl[0]!.rls).toBe(true)
    // 덩어리 밖 문장은 함수 만들기와 권한뿐이다
    expect(TOP.split(';').map((one) => one.trim()).filter((one) => one !== '').map((one) => one.split(/\s+/).slice(0, 2).join(' '))).toEqual(['create or', 'revoke all', 'grant execute'])
  })

  it('AC-21302.1 부른 사람 권한 · 읽기만 · 빈 search_path이고 로그인한 사람만 부른다', async () => {
    const [fn] = first.functions
    expect(fn).toMatchObject({ args: 'p_from date, p_to date', result: 'TABLE(day date, counts jsonb)', definer: false, volatility: 's', config: ['search_path=""'] })
    const may = async (role: string) => (await rows(`select has_function_privilege($1, 'public.sales_day_counts(date,date)', 'execute') as ok`, [role]))[0]!.ok
    await operator()
    expect([await may('anon'), await may('authenticated'), await may('public')]).toEqual([false, true, false])
    await become('anon')
    expect(await codeOf(() => counts())).toBe('42501')
  })
})

describe('AC-21302.1 내 병원 줄만 하루 한 줄로', SLOW, () => {
  it('AC-21302.1 범위 안 날마다 한 줄, 날 차례, 저장된 코드 글자 그대로 건수가 나온다', async () => {
    await become('a')
    expect(await counts()).toEqual(OF_A)
    expect(await counts('2026-10-02', '2026-10-02')).toEqual([])
    expect(await counts('2026-10-05', '2026-10-01')).toEqual([])
    expect(await counts(null, null)).toEqual([])
    // 건수는 표를 바로 센 것과 같다
    const raw = await rows(`select day::text as day, code, count from public.sales_day_codes where day between $1 and $2 order by day, code`, [FROM, TO])
    const flat = OF_A.flatMap((row) => Object.entries(row.counts).map(([code, count]) => `${row.day} ${code} ${count}`))
    expect(flat.sort()).toEqual(raw.map((row) => `${row.day} ${row.code} ${row.count}`).sort())
  })

  it('AC-21302.1 다른 병원은 자기 줄만, 관리자는 보는 중일 때만 그 의원 줄을 본다', async () => {
    await become('b')
    expect(await counts()).toEqual([{ day: '2026-10-01', counts: { MT030: 77 } }])
    await become('admin')
    expect(await counts()).toEqual([{ day: '2026-10-02', counts: { ZZ9: 5 } }])
    await become('admin', true)
    expect(await counts()).toEqual(OF_A)
    // 관리자가 아닌 사람이 그 머리를 붙여도 자기 줄이다
    await become('b', true)
    expect(await counts()).toEqual([{ day: '2026-10-01', counts: { MT030: 77 } }])
  })

  it('AC-21302.1 승인 대기 · 거절 · 데스크 · 병원 없는 사람은 빈 답이다', async () => {
    for (const who of ['waiting', 'desk', 'nobody'] as const) {
      await become(who)
      expect(await counts(), who).toEqual([])
    }
    // 저장된 줄이 있던 병원이 거절되면 그 줄도 나오지 않는다
    await become('b')
    expect(await counts()).toHaveLength(1)
    await operator()
    await db.query(`update public.hospitals set status = 'rejected' where id = $1`, [HB])
    await become('b')
    expect(await counts()).toEqual([])
  })
})
