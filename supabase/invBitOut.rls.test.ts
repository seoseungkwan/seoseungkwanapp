import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

// 재고에 비트 처방으로 나간 양 DB(spec inv-bit-out TASK-3, design.md 4절): sales_day_codes.qty · sales_days.day_qty 칸, 두 저장 함수가 그 칸을 저장,
// 데스크 표시 desk_sales_qty_marks, 재고 읽기 inventory_bit_use · inventory_bit_days (REQ-17702 · REQ-17703).
// auditOwn.rls.test.ts와 같은 방법: 진짜 Postgres(PGlite, WASM)에서 지금 모든 migration → 이 파일 → 이 파일. 실제 Supabase에는 붙지 않고
// Supabase가 미리 갖춘 것(역할 · auth · storage)만 흉내 낸다. 병원 · 사람 · 메일 · 처방 코드 · 숫자는 모두 지어낸 것이다
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const read = (rel: string) => readFileSync(fileOf(rel), 'utf-8')
const FILE_NAME = '20261221140000_inv_bit_out.sql'
const PATH = fileOf(`./migrations/${FILE_NAME}`)
// 파일이 아직 없으면 빈 글자로 돌아, 시험마다 '칸 · 함수가 없다'로 실패한다
const MIGRATION = existsSync(PATH) ? readFileSync(PATH, 'utf-8') : ''
const CHAIN = readdirSync(fileOf('./migrations/')).filter((name) => name.endsWith('.sql') && name < FILE_NAME).sort()
// 주석을 뺀 글자, 그리고 함수 몸통($$ … $$)까지 뺀 글자(맨 위 문장만 본다)
const SQL = MIGRATION.replace(/--.*$/gm, '')
const TOP = SQL.replace(/\$\$[\s\S]*?\$\$/g, "''")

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
const json = (value: unknown) => (value === null || value === undefined ? null : JSON.stringify(value))

// 함수 부르기(날짜 · 숫자는 글자로 받아 견준다)
const saveRange = (fn: 'save_revenue_range' | 'desk_save_revenue_range', from: string, to: string, days: unknown, codes: unknown) =>
  rows(`select public.${fn}($1::date, $2::date, $3::jsonb, $4::jsonb)`, [from, to, json(days), json(codes)])
const bitUse = (from: string | null, to: string | null) =>
  rows(`select day::text as day, code, qty::text as qty from public.inventory_bit_use($1::date, $2::date)`, [from, to])
const bitDays = async (from: string | null, to: string | null) =>
  (await rows(`select day::text as day from public.inventory_bit_days($1::date, $2::date)`, [from, to])).map((row) => row.day)
const qtyMarks = (from: string | null, to: string | null) =>
  rows(`select day::text as day, day_qty from public.desk_sales_qty_marks($1::date, $2::date)`, [from, to])

/** 운영자 눈으로 본 그 병원 날 줄 표시와 코드 줄 */
async function salesOf(h: string) {
  await operator()
  const days = await rows(`select day::text as day, day_codes, day_qty, rough_total, total from public.sales_days where hospital_id = $1 order by day`, [h])
  const codes = await rows(`select day::text as day, code, count, amount::text as amount, qty::text as qty from public.sales_day_codes where hospital_id = $1 order by day, code`, [h])
  return { days, codes }
}

// 매출 날 줄(lib/storage/revenue.ts가 보내는 칸)
const dayRow = (day: string) => ({
  day,
  visits: 10,
  new_patients: 2,
  return_visits: 8,
  total: 100000,
  insurer: 60000,
  noncovered: 10000,
  copay: 30000,
  other_total: 0,
  cash: 20000,
  card: 70000,
  transfer: 10000,
  receivable_in: 0,
  unconfirmed: false,
  split_unconfirmed: false,
  rough_total: null,
})
const DEC = ['2026-12-01', '2026-12-02', '2026-12-03'].map(dayRow)
const four = (day: string, code: string, count = 2, amount: number | null = 4000) => ({ day, code, count, amount })
const five = (day: string, code: string, qty: number | null, count = 2, amount: number | null = 4000) => ({ day, code, count, amount, qty })

/** 표 · 칸 · 함수 모양(두 번 붙여도 같은지, 이 파일이 무엇을 바꿨는지) */
async function shapeOf() {
  await operator()
  const q = async (sql: string) => (await db.query<Row>(sql)).rows
  return {
    columns: await q(`select table_name, column_name, data_type, is_nullable, column_default from information_schema.columns
                       where table_schema = 'public' and table_name in ('sales_days', 'sales_day_codes') order by 1, 2`),
    constraints: await q(`select conrelid::regclass::text as t, conname, contype::text as kind, pg_get_constraintdef(oid) as def from pg_constraint
                           where conrelid in ('public.sales_days'::regclass, 'public.sales_day_codes'::regclass) order by 1, 2`),
    policies: await q(`select tablename, policyname, cmd, permissive, roles::text, qual, with_check from pg_policies
                        where tablename in ('sales_days', 'sales_day_codes') order by 1, 2`),
    tableAcl: await q(`select relname, relacl::text as acl, relrowsecurity from pg_class where oid in ('public.sales_days'::regclass, 'public.sales_day_codes'::regclass) order by 1`),
    columnAcl: await q(`select attrelid::regclass::text as t, attname, attacl::text as acl from pg_attribute
                         where attrelid in ('public.sales_days'::regclass, 'public.sales_day_codes'::regclass) and attnum > 0 and not attisdropped order by 1, 2`),
    functions: await q(`select p.proname, pg_get_function_identity_arguments(p.oid) as args, pg_get_function_result(p.oid) as result, p.prosecdef,
                               p.provolatile, p.proconfig as config, p.proacl::text as acl, md5(p.prosrc) as src
                          from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                         where n.nspname = 'public' and p.proname in ('save_revenue_range', 'desk_save_revenue_range', 'desk_sales_qty_marks',
                               'desk_sales_marks', 'inventory_bit_use', 'inventory_bit_days') order by 1`),
  }
}
type Shape = Awaited<ReturnType<typeof shapeOf>>
let before: Shape
let first: Shape
let second: Shape
let oldLines: Row[] = []
let filledLines: Row[] = []
let keptLines: Row[] = []
let firstError: unknown = null
let secondError: unknown = null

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
  // 이 파일 전에 저장돼 있던 옛 줄(옛 도우미 · 옛 웹)
  await db.exec(`insert into auth.users (id, email) values ('${uid('99')}', 'x@fake.test');
    insert into public.hospitals (id, owner_id, name, applicant_name, email, status) values ('${uid('98')}', '${uid('99')}', '가짜의원', '홍길동', 'x@fake.test', 'approved');
    insert into public.sales_days (hospital_id, day, unconfirmed, split_unconfirmed, day_codes) values ('${uid('98')}', '2026-11-30', true, false, true);
    insert into public.sales_day_codes (hospital_id, day, code, count, amount) values ('${uid('98')}', '2026-11-30', 'INJ01', 3, 9000);`)
  try {
    await db.exec(MIGRATION)
  } catch (error) {
    firstError = error
  }
  first = await shapeOf()
  oldLines = await rows(`select to_jsonb(s) - 'fetched_at' as line from public.sales_days s union all select to_jsonb(c) - 'fetched_at' from public.sales_day_codes c order by 1`)
  // 한 번 붙인 뒤 새 칸에 값을 넣고 한 번 더 붙인다(값 그대로). 파일이 없거나 틀리면 시험마다 실패로 보이게 여기서는 멈추지 않는다
  try {
    await db.exec(`update public.sales_days set day_qty = true where hospital_id = '${uid('98')}';
      update public.sales_day_codes set qty = 1.5 where hospital_id = '${uid('98')}';`)
    filledLines = await rows(`select to_jsonb(s) - 'fetched_at' as line from public.sales_days s union all select to_jsonb(c) - 'fetched_at' from public.sales_day_codes c order by 1`)
    await db.exec(MIGRATION)
  } catch (error) {
    secondError = error
  }
  second = await shapeOf()
  keptLines = await rows(`select to_jsonb(s) - 'fetched_at' as line from public.sales_days s union all select to_jsonb(c) - 'fetched_at' from public.sales_day_codes c order by 1`)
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
}, 60_000)

/** 운영자가 그 병원에 물품(비트 코드)과 날 줄 · 코드 줄을 넣는다 */
async function seedUse(h: string, items: { code: string | null; hidden?: boolean }[], codes: [string, string, number | null][], qtyDays: string[] = []) {
  await operator()
  const [category] = await rows(`insert into public.inventory_categories (hospital_id, name) values ($1, '약품') returning id`, [h])
  for (const [i, item] of items.entries()) {
    await db.query(`insert into public.inventory_items (hospital_id, category_id, name, unit, bit_code, hidden) values ($1, $2, $3, '병', $4, $5)`, [
      h,
      category.id,
      `가짜 물품 ${i}`,
      item.code,
      item.hidden ?? false,
    ])
  }
  for (const [day, code, qty] of codes) {
    await db.query(`insert into public.sales_day_codes (hospital_id, day, code, count, amount, qty) values ($1, $2, $3, 1, 1000, $4)`, [h, day, code, qty])
  }
  for (const day of qtyDays) {
    await db.query(`insert into public.sales_days (hospital_id, day, unconfirmed, split_unconfirmed, day_codes, day_qty) values ($1, $2, true, false, true, true)
                    on conflict (hospital_id, day) do update set day_qty = true`, [h, day])
  }
}

describe('AC-17702.6 파일 · 두 번 붙이기', SLOW, () => {
  it('AC-17702.6: 파일이 있고 줄 끝이 LF이며, 머리 주석에 무엇 · 실행 · 차례 · 두 번 · 관문 · 권한 · 명세 번호가 있다', () => {
    expect(MIGRATION).not.toBe('')
    expect(MIGRATION).not.toContain('\r')
    const lines = MIGRATION.split('\n')
    const head = lines.slice(0, lines.findIndex((line) => !/^(--|\s*$)/.test(line))).join('\n')
    for (const word of [
      'inv-bit-out',
      'REQ-17702',
      'REQ-17703',
      '운영자가 Supabase 관리 화면 → SQL Editor에 이 파일 전체를 붙여 한 번 실행한다',
      '20261115000000_sales_day_rough.sql',
      '20261124020000_desk_upload.sql',
      '두 번 붙여 넣어도 그대로다',
      '이 파일을 먼저 붙여 넣고 그다음 사이트에 올린다',
      '권한',
      'desk_sales_qty_marks',
      'inventory_bit_use',
      'inventory_bit_days',
    ]) {
      expect(head, word).toContain(word)
    }
  })

  it('AC-17702.6: 두 번 돌려도 되는 문장만 쓴다(칸은 if not exists, 함수는 or replace, 지우는 말은 제약 · 정책만)', () => {
    expect(TOP).not.toMatch(/\bdrop\s+(?!constraint\s+if\s+exists|policy\s+if\s+exists)/i)
    expect(SQL).not.toMatch(/drop\s+function/i)
    expect(TOP).not.toMatch(/create\s+table/i)
    expect(TOP).not.toMatch(/create\s+function/i)
    expect(TOP).not.toMatch(/^\s*(truncate|delete|update|insert)\b/im)
    expect(TOP).not.toMatch(/alter\s+default\s+privileges/i)
    for (const [, rest] of TOP.matchAll(/alter\s+table\s+public\.\w+\s+add\s+column\s+([^;]*)/gi)) expect(rest).toMatch(/^if\s+not\s+exists\b/i)
    expect((TOP.match(/create\s+or\s+replace\s+function/gi) ?? []).length).toBe(5)
  })

  it('AC-17702.6: 처음 붙일 때 오류가 없고, 두 번 붙여도 모양(칸 · 제약 · 정책 · 권한 · 함수)과 줄(새 칸 값 포함)이 그대로다', () => {
    expect(firstError).toBeNull()
    expect(secondError).toBeNull()
    expect(second).toEqual(first)
    expect(filledLines).toHaveLength(2)
    expect(keptLines).toEqual(filledLines)
  })

  it('AC-17702.3·AC-17702.6: 이미 있던 줄은 qty null · day_qty 거짓이 되고 다른 칸은 그대로다', () => {
    expect(oldLines).toHaveLength(2)
    const [codeLine, dayLine] = oldLines.map((row) => row.line as Row).sort((x, y) => Object.keys(x).length - Object.keys(y).length)
    expect(codeLine).toMatchObject({ day: '2026-11-30', code: 'INJ01', count: 3, amount: 9000, qty: null })
    expect(dayLine).toMatchObject({ day: '2026-11-30', day_codes: true, day_qty: false, unconfirmed: true })
  })

  it('AC-17702.3: 두 저장 함수는 지금 글(20261115000000 · 20261124020000)에 qty · day_qty 자리만 더했다(나머지는 글자 그대로)', () => {
    const block = (sql: string, name: string) => {
      const found = new RegExp(`create or replace function public\\.${name}\\([\\s\\S]*?\\$\\$;`).exec(sql)
      expect(found, name).not.toBeNull()
      return found![0].replace(/--.*$/gm, '').replace(/\s+/g, ' ').trim()
    }
    const DAY_QTY = "(p_day_codes is not null and not exists (select 1 from jsonb_array_elements(p_day_codes) e where not (e ? 'qty')))"
    const back = (text: string) =>
      text
        .replace(', rough_total, day_qty)', ', rough_total)')
        .replace(`, r.rough_total, ${DAY_QTY} from`, ', r.rough_total from')
        .replace(', rough_total = excluded.rough_total, day_qty = excluded.day_qty;', ', rough_total = excluded.rough_total;')
        .replace('count, amount, qty)', 'count, amount)')
        .replace('c.count, c.amount, c.qty from', 'c.count, c.amount from')
        .replace('amount bigint, qty numeric);', 'amount bigint);')
    for (const [name, base] of [
      ['save_revenue_range', '20261115000000_sales_day_rough.sql'],
      ['desk_save_revenue_range', '20261124020000_desk_upload.sql'],
    ]) {
      const now = block(MIGRATION, name)
      expect(now, name).toContain(DAY_QTY)
      expect(now, name).toContain('day_qty = excluded.day_qty')
      expect(now, name).toContain('qty numeric')
      expect(back(now), name).toBe(block(read(`./migrations/${base}`), name))
    }
  })
})

describe('AC-17702.6 칸 · 제약 · 권한 · 새 함수', SLOW, () => {
  it('AC-17702.6: qty는 numeric(null 됨), day_qty는 boolean not null default false이고 다른 칸은 그대로다', () => {
    const added = first.columns.filter((c) => !before.columns.some((b) => b.table_name === c.table_name && b.column_name === c.column_name))
    expect(added).toEqual([
      { table_name: 'sales_day_codes', column_name: 'qty', data_type: 'numeric', is_nullable: 'YES', column_default: null },
      { table_name: 'sales_days', column_name: 'day_qty', data_type: 'boolean', is_nullable: 'NO', column_default: 'false' },
    ])
    expect(first.columns.filter((c) => !added.includes(c))).toEqual(before.columns)
  })

  it('AC-17702.6: 제약은 qty null 또는 0 이상 10억 이하 하나만 더했다(day_qty not null이 Postgres 판에 따라 제약 줄로 보이는 것은 빼고)', () => {
    const added = first.constraints.filter((c) => !before.constraints.some((b) => b.conname === c.conname))
    const checks = added.filter((c) => c.kind !== 'n')
    expect(checks).toHaveLength(1)
    expect(checks[0]).toMatchObject({ t: 'sales_day_codes', conname: 'sales_day_codes_qty_check', kind: 'c' })
    expect(String(checks[0].def)).toMatch(/qty IS NULL/i)
    for (const c of added.filter((c) => c.kind === 'n')) expect(c, String(c.conname)).toMatchObject({ t: 'sales_days', def: 'NOT NULL day_qty' })
    expect(first.constraints.filter((c) => !added.includes(c))).toEqual(before.constraints)
  })

  it.each([
    ['음수', -1],
    ['작은 음수', -0.001],
    ['10억 넘음', 1_000_000_000.001],
  ])('AC-17702.6: qty가 %s면 제약이 막는다(23514)', async (_label, qty) => {
    await operator()
    expect(await codeOf(() => db.query(`insert into public.sales_day_codes (hospital_id, day, code, count, qty) values ($1, '2026-12-01', 'INJ01', 1, $2)`, [HA, qty]))).toBe('23514')
  })

  it.each([0, 0.2, 63.5, 1_000_000_000, null])('AC-17702.6: qty %j는 넣을 수 있다', async (qty) => {
    await operator()
    expect(await codeOf(() => db.query(`insert into public.sales_day_codes (hospital_id, day, code, count, qty) values ($1, '2026-12-01', 'INJ01', 1, $2)`, [HA, qty]))).toBeNull()
  })

  it('AC-17702.6: 칸 권한은 qty 넣기, day_qty 넣기 · 고치기만 더했고 표 권한 · RLS 정책은 그대로다', async () => {
    expect(first.tableAcl).toEqual(before.tableAcl)
    expect(first.policies).toEqual(before.policies)
    const old = first.columnAcl.filter((c) => !(c.attname === 'qty' || c.attname === 'day_qty'))
    expect(old).toEqual(before.columnAcl)
    await operator()
    const can = async (table: string, column: string, privilege: string, role = 'authenticated') =>
      (await rows(`select has_column_privilege($1, $2, $3, $4) as ok`, [role, table, column, privilege]))[0].ok
    expect(await can('public.sales_day_codes', 'qty', 'INSERT')).toBe(true)
    expect(await can('public.sales_day_codes', 'qty', 'UPDATE')).toBe(false)
    expect(await can('public.sales_days', 'day_qty', 'INSERT')).toBe(true)
    expect(await can('public.sales_days', 'day_qty', 'UPDATE')).toBe(true)
    for (const [table, column] of [
      ['public.sales_day_codes', 'qty'],
      ['public.sales_days', 'day_qty'],
    ]) {
      for (const privilege of ['SELECT', 'INSERT', 'UPDATE']) expect(await can(table, column, privilege, 'anon'), `${table}.${column} ${privilege}`).toBe(false)
    }
  })

  it.each([
    ['desk_sales_qty_marks', 'p_from date, p_to date', 'TABLE(day date, day_qty boolean)', true],
    ['inventory_bit_use', 'p_from date, p_to date', 'TABLE(day date, code text, qty numeric)', false],
    ['inventory_bit_days', 'p_from date, p_to date', 'TABLE(day date)', false],
  ] as const)('AC-17702.6: %s는 정한 모양 · 안정 · search_path 빔이고 authenticated만 부른다(PUBLIC · anon 못 부름)', async (name, args, result, definer) => {
    const fn = first.functions.find((f) => f.proname === name)
    expect(fn).toMatchObject({ args, result, prosecdef: definer, provolatile: 's', config: ['search_path=""'] })
    await operator()
    const can = async (role: string) => (await rows(`select has_function_privilege($1, $2, 'execute') as ok`, [role, `public.${name}(date, date)`]))[0].ok
    expect(await can('anon')).toBe(false)
    expect(await can('authenticated')).toBe(true)
    expect(String(fn?.acl)).not.toMatch(/(^|[{,])=X/) // PUBLIC 실행 없음
    await become('anon')
    expect(await codeOf(() => rows(`select * from public.${name}('2026-12-01', '2026-12-02')`))).toBe('42501')
  })

  it('AC-17702.6: 두 저장 함수의 정의자 여부 · search_path · 실행 권한은 그대로다', () => {
    for (const name of ['save_revenue_range', 'desk_save_revenue_range', 'desk_sales_marks']) {
      const was = before.functions.find((f) => f.proname === name)
      const now = first.functions.find((f) => f.proname === name)
      expect(now, name).toMatchObject({ args: was?.args, result: was?.result, prosecdef: was?.prosecdef, provolatile: was?.provolatile, config: was?.config, acl: was?.acl })
    }
    expect(first.functions.find((f) => f.proname === 'desk_sales_marks')?.src).toBe(before.functions.find((f) => f.proname === 'desk_sales_marks')?.src)
  })
})

describe('AC-17702.3 원장 저장(save_revenue_range): qty · day_qty', SLOW, () => {
  it('AC-17702.3: 모든 코드 줄에 qty 열쇠가 있으면 qty가 들어가고 그 범위 날마다 day_qty 참(코드 줄 없는 날도)', async () => {
    await become('a')
    await saveRange('save_revenue_range', '2026-12-01', '2026-12-03', DEC, [five('2026-12-01', 'INJ01', 0.6), five('2026-12-01', 'PAT02', null, 3, null), five('2026-12-03', 'INJ01', 1_000_000_000)])
    const { days, codes } = await salesOf(HA)
    expect(days.map((d) => [d.day, d.day_codes, d.day_qty])).toEqual([
      ['2026-12-01', true, true],
      ['2026-12-02', true, true],
      ['2026-12-03', true, true],
    ])
    expect(codes).toEqual([
      { day: '2026-12-01', code: 'INJ01', count: 2, amount: '4000', qty: '0.6' },
      { day: '2026-12-01', code: 'PAT02', count: 3, amount: null, qty: null },
      { day: '2026-12-03', code: 'INJ01', count: 2, amount: '4000', qty: '1000000000' },
    ])
  })

  it('AC-17702.3: 칸 넷(qty 열쇠 없음)이면 qty null · day_qty 거짓이고 다른 칸은 지금과 같다', async () => {
    await become('a')
    await saveRange('save_revenue_range', '2026-12-01', '2026-12-03', DEC, [four('2026-12-01', 'INJ01'), four('2026-12-02', 'INJ01', 1, null)])
    const { days, codes } = await salesOf(HA)
    expect(days).toEqual(DEC.map((d) => ({ day: d.day, day_codes: true, day_qty: false, rough_total: null, total: 100000 })))
    expect(codes).toEqual([
      { day: '2026-12-01', code: 'INJ01', count: 2, amount: '4000', qty: null },
      { day: '2026-12-02', code: 'INJ01', count: 1, amount: null, qty: null },
    ])
  })

  it('AC-17702.3: qty 열쇠가 없는 줄이 하나라도 섞이면 day_qty 거짓(있는 줄의 qty는 들어간다)', async () => {
    await become('a')
    await saveRange('save_revenue_range', '2026-12-01', '2026-12-03', DEC, [five('2026-12-01', 'INJ01', 2), four('2026-12-02', 'INJ01')])
    const { days, codes } = await salesOf(HA)
    expect(days.map((d) => d.day_qty)).toEqual([false, false, false])
    expect(codes.map((c) => c.qty)).toEqual(['2', null])
  })

  it('AC-17702.3: 코드 줄 null(옛 도우미)이면 day_qty 거짓, 빈 목록(처방 없는 기간)이면 참', async () => {
    await become('a')
    await saveRange('save_revenue_range', '2026-12-01', '2026-12-03', DEC, null)
    expect((await salesOf(HA)).days.map((d) => [d.day_codes, d.day_qty])).toEqual([
      [false, false],
      [false, false],
      [false, false],
    ])
    await become('a')
    await saveRange('save_revenue_range', '2026-12-01', '2026-12-03', DEC, [])
    expect((await salesOf(HA)).days.map((d) => [d.day_codes, d.day_qty])).toEqual([
      [true, true],
      [true, true],
      [true, true],
    ])
  })

  it('AC-17702.3: 다시 저장하면 고치기로 day_qty가 바뀐다(참 → 거짓 → 참)', async () => {
    await become('a')
    await saveRange('save_revenue_range', '2026-12-01', '2026-12-03', DEC, [five('2026-12-01', 'INJ01', 1)])
    await saveRange('save_revenue_range', '2026-12-01', '2026-12-03', DEC, [four('2026-12-01', 'INJ01')])
    expect((await salesOf(HA)).days.map((d) => d.day_qty)).toEqual([false, false, false])
    await become('a')
    await saveRange('save_revenue_range', '2026-12-02', '2026-12-02', [dayRow('2026-12-02')], [five('2026-12-02', 'INJ01', 3)])
    expect((await salesOf(HA)).days.map((d) => d.day_qty)).toEqual([false, true, false])
  })

  it('AC-17702.3·AC-17702.6: qty가 음수 · 10억 넘음이면 제약이 막고 아무것도 바뀌지 않는다', async () => {
    await become('a')
    await saveRange('save_revenue_range', '2026-12-01', '2026-12-03', DEC, [five('2026-12-01', 'INJ01', 1)])
    const kept = await salesOf(HA)
    for (const qty of [-1, 1_000_000_001]) {
      await become('a')
      expect(await codeOf(() => saveRange('save_revenue_range', '2026-12-01', '2026-12-03', DEC, [five('2026-12-01', 'INJ01', qty)]))).toBe('23514')
      expect(await salesOf(HA)).toEqual(kept)
    }
  })

  it('AC-17702.3: 다른 병원 줄은 바뀌지 않는다', async () => {
    await become('b')
    await saveRange('save_revenue_range', '2026-12-01', '2026-12-01', [dayRow('2026-12-01')], [four('2026-12-01', 'INJ01')])
    await become('a')
    await saveRange('save_revenue_range', '2026-12-01', '2026-12-01', [dayRow('2026-12-01')], [five('2026-12-01', 'INJ01', 5)])
    expect((await salesOf(HB)).days.map((d) => d.day_qty)).toEqual([false])
    expect((await salesOf(HB)).codes.map((c) => c.qty)).toEqual([null])
  })
})

describe('AC-17702.3·AC-17702.5 데스크 저장 · 표시', SLOW, () => {
  it('AC-17702.3: 데스크 저장(desk_save_revenue_range)도 qty · day_qty를 데스크 병원에 같은 규칙으로', async () => {
    await become('desk')
    await saveRange('desk_save_revenue_range', '2026-12-01', '2026-12-03', DEC, [five('2026-12-01', 'INJ01', 0.25), five('2026-12-02', 'PAT02', null)])
    const { days, codes } = await salesOf(HA)
    expect(days.map((d) => [d.day, d.day_qty])).toEqual([
      ['2026-12-01', true],
      ['2026-12-02', true],
      ['2026-12-03', true],
    ])
    expect(codes.map((c) => [c.code, c.qty])).toEqual([
      ['INJ01', '0.25'],
      ['PAT02', null],
    ])
    await become('desk')
    await saveRange('desk_save_revenue_range', '2026-12-01', '2026-12-03', DEC, [four('2026-12-01', 'INJ01')])
    expect((await salesOf(HA)).days.map((d) => d.day_qty)).toEqual([false, false, false])
  })

  it('AC-17702.5: desk_sales_qty_marks는 데스크 병원 날마다 날짜와 day_qty만 날 차례로 준다', async () => {
    await become('desk')
    await saveRange('desk_save_revenue_range', '2026-12-01', '2026-12-02', DEC.slice(0, 2), [five('2026-12-01', 'INJ01', 1)])
    await saveRange('desk_save_revenue_range', '2026-12-03', '2026-12-03', DEC.slice(2), [four('2026-12-03', 'INJ01')])
    await become('b')
    await saveRange('save_revenue_range', '2026-12-01', '2026-12-01', [dayRow('2026-12-01')], [five('2026-12-01', 'INJ01', 1)])
    await become('desk')
    expect(await qtyMarks('2026-11-01', '2026-12-31')).toEqual([
      { day: '2026-12-01', day_qty: true },
      { day: '2026-12-02', day_qty: true },
      { day: '2026-12-03', day_qty: false },
    ])
    expect(await qtyMarks('2026-12-02', '2026-12-02')).toEqual([{ day: '2026-12-02', day_qty: true }])
  })

  it('AC-17702.5: 원장 · 승인 대기 · 아무도 아님은 42501, 기간이 없거나 거꾸로거나 3,700일 넘으면 22023', async () => {
    for (const who of ['a', 'waiting', 'nobody'] as const) {
      await become(who)
      expect(await codeOf(() => qtyMarks('2026-12-01', '2026-12-02')), who).toBe('42501')
    }
    await become('desk')
    expect(await codeOf(() => qtyMarks('2016-11-27', '2026-12-31'))).toBeNull() // 3,687일
    expect(await codeOf(() => qtyMarks('2016-11-14', '2026-12-31'))).toBeNull() // 3,700일
    expect(await codeOf(() => qtyMarks('2016-11-13', '2026-12-31'))).toBe('22023') // 3,701일
    expect(await codeOf(() => qtyMarks('2026-12-02', '2026-12-01'))).toBe('22023')
    expect(await codeOf(() => qtyMarks(null, '2026-12-01'))).toBe('22023')
  })
})

describe('AC-17703.1 inventory_bit_use: 읽을 병원의 이어진 물품 코드만', SLOW, () => {
  beforeEach(async () => {
    // HA: INJ01(이어짐) · pat02(소문자로 이어짐) · OLD9(숨긴 물품에 이어짐) · ZZZ(이어지지 않음) · HB의 코드 BBB
    await seedUse(HA, [{ code: 'INJ01' }, { code: 'pat02' }, { code: 'OLD9', hidden: true }, { code: null }], [
      ['2026-12-02', 'INJ01', 1.5],
      ['2026-12-01', 'PAT02', 2],
      ['2026-12-01', 'INJ01', 0.2],
      ['2026-12-01', 'OLD9', 4],
      ['2026-12-01', 'ZZZ', 7],
      ['2026-12-01', 'BBB', 8],
      ['2026-12-03', 'INJ01', null],
      ['2026-11-30', 'INJ01', 9],
    ])
    await seedUse(HB, [{ code: 'BBB' }, { code: 'INJ01' }], [
      ['2026-12-01', 'BBB', 3],
      ['2026-12-01', 'INJ01', 6],
    ])
  })

  it('AC-17703.1: 기간 안 · 총투여량 있는 줄만 날 · 코드 차례로(대소문자 상관없이, 숨긴 물품 포함), 칸은 day · code · qty뿐', async () => {
    await become('a')
    const got = await rows(`select * from public.inventory_bit_use('2026-12-01', '2026-12-03')`)
    expect(Object.keys(got[0]).sort()).toEqual(['code', 'day', 'qty'])
    expect(await bitUse('2026-12-01', '2026-12-03')).toEqual([
      { day: '2026-12-01', code: 'INJ01', qty: '0.2' },
      { day: '2026-12-01', code: 'OLD9', qty: '4' },
      { day: '2026-12-01', code: 'PAT02', qty: '2' },
      { day: '2026-12-02', code: 'INJ01', qty: '1.5' },
    ])
  })

  it('AC-17703.1: 다른 병원 줄은 안 보이고, 다른 병원은 자기 이어진 코드만 본다', async () => {
    await become('b')
    expect(await bitUse('2026-11-01', '2026-12-31')).toEqual([
      { day: '2026-12-01', code: 'BBB', qty: '3' },
      { day: '2026-12-01', code: 'INJ01', qty: '6' },
    ])
  })

  it('AC-17703.1: 관리자가 HA를 보는 중이면 HA 줄을 읽는다(read_hospital_id), 아니면 자기 병원(줄 없음)', async () => {
    await become('admin', true)
    expect((await bitUse('2026-12-01', '2026-12-01')).map((r) => r.code)).toEqual(['INJ01', 'OLD9', 'PAT02'])
    await become('admin')
    expect(await bitUse('2026-12-01', '2026-12-01')).toEqual([])
  })

  it.each(['desk', 'waiting', 'nobody'] as const)('AC-17703.1: %s는 오류 없이 아무 줄도 못 본다(RLS)', async (who) => {
    await become(who)
    expect(await bitUse('2026-11-01', '2026-12-31')).toEqual([])
  })

  it('AC-17703.1: 400일까지 되고, 기간이 없거나 거꾸로거나 400일 넘으면 22023', async () => {
    await become('a')
    expect(await codeOf(() => bitUse('2025-11-28', '2026-12-31'))).toBeNull() // 399일
    expect(await codeOf(() => bitUse('2025-11-27', '2026-12-31'))).toBeNull() // 400일
    expect(await codeOf(() => bitUse('2025-11-26', '2026-12-31'))).toBe('22023') // 401일
    expect(await codeOf(() => bitUse('2026-12-02', '2026-12-01'))).toBe('22023')
    expect(await codeOf(() => bitUse(null, '2026-12-01'))).toBe('22023')
    expect(await codeOf(() => bitUse('2026-12-01', null))).toBe('22023')
  })
})

describe('AC-17703.2 inventory_bit_days: 읽을 병원의 올라온 날만', SLOW, () => {
  beforeEach(async () => {
    await seedUse(HA, [{ code: 'INJ01' }], [], ['2026-12-03', '2026-12-01', '2026-11-29'])
    await operator()
    await db.query(`insert into public.sales_days (hospital_id, day, unconfirmed, split_unconfirmed, day_codes, day_qty) values ($1, '2026-12-02', true, false, true, false)`, [HA])
    await seedUse(HB, [], [], ['2026-12-02'])
  })

  it('AC-17703.2: 기간 안 day_qty 참인 날만 날 차례(거짓인 날 · 다른 병원 날 없음)', async () => {
    await become('a')
    expect(await bitDays('2026-11-30', '2026-12-31')).toEqual(['2026-12-01', '2026-12-03'])
    await become('b')
    expect(await bitDays('2026-11-30', '2026-12-31')).toEqual(['2026-12-02'])
  })

  it('AC-17703.2: 보는 중이면 보는 의원 날, 데스크 · 승인 대기는 빈 목록', async () => {
    await become('admin', true)
    expect(await bitDays('2026-11-01', '2026-12-31')).toEqual(['2026-11-29', '2026-12-01', '2026-12-03'])
    for (const who of ['desk', 'waiting'] as const) {
      await become(who)
      expect(await bitDays('2026-11-01', '2026-12-31'), who).toEqual([])
    }
  })

  it('AC-17703.2: 400일까지 되고, 기간이 없거나 거꾸로거나 400일 넘으면 22023', async () => {
    await become('a')
    expect(await codeOf(() => bitDays('2025-11-27', '2026-12-31'))).toBeNull()
    expect(await codeOf(() => bitDays('2025-11-26', '2026-12-31'))).toBe('22023')
    expect(await codeOf(() => bitDays('2026-12-02', '2026-12-01'))).toBe('22023')
    expect(await codeOf(() => bitDays(null, null))).toBe('22023')
  })
})
